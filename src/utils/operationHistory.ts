import { RECYCLE_BIN_PATH } from '../types';
import type { ArchiveExtractionMode } from '../types';
import type { TransferKind, TransferOperationView, TransferRetry, TransferStatus } from '../components/FileOperationModal';
import type { AttributeChangeAction, FileMetadataUpdateRequest, NativeFileMetadataRestoreEntry } from './nativeFileSystem';

export const OPERATION_HISTORY_STORAGE_KEY = 'cyberfiles_operation_history_v1';
export const OPERATION_BADGES_STORAGE_KEY = 'cyberfiles_operation_badges_v1';
export const MAX_OPERATION_HISTORY_ENTRIES = 100;

const LEGACY_RECYCLE_PATH = '::recycle-bin::';
const TERMINAL_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);
const TRANSFER_KINDS: ReadonlySet<string> = new Set([
  'copy', 'move', 'extract', 'compress', 'delete', 'recycle', 'restore', 'create', 'rename', 'attributes',
]);

export function isTerminalTransferStatus(status: TransferStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

// Failure details may point to an output archive or a nested entry. Only
// replay original inputs, never arbitrary paths from an error message.
export function transferRetrySources(operation: Pick<TransferOperationView, 'kind' | 'sourcePaths' | 'failures' | 'status' | 'completedPaths'>): string[] {
  const { kind, sourcePaths, failures, status, completedPaths } = operation;
  if ((kind !== 'copy' && kind !== 'move') || !failures?.length || !completedPaths?.length) return sourcePaths;
  const failed = new Set(failures.map(item => item.path));
  // A cancelled batch only reports the first interrupted item. The rest
  // of the ordered input was never processed.
  const cancelled = status === 'cancelled'
    ? new Set(failures.filter(item => item.error.includes('TRANSFER_CANCELLED')).map(item => item.path))
    : undefined;
  const interrupted = cancelled ? sourcePaths.findIndex(path => cancelled.has(path)) : -1;
  return sourcePaths.filter((path, index) => failed.has(path) || (interrupted >= 0 && index >= interrupted));
}

/* The queue can only run archives and filesystem transfers, and delete/recycle
   replay through performDelete. The other kinds can only be retried when the
   operation kept the metadata needed to repeat the failed work. */
export function isRetryableTransferOperation(operation: Pick<TransferOperationView, 'kind' | 'sourcePaths' | 'retry' | 'error'>): boolean {
  if (operation.error === 'TRANSFER_INTERRUPTED') return false;
  const retry = operation.retry;
  switch (operation.kind) {
    case 'copy':
    case 'move':
    case 'extract':
    case 'compress':
      return true;
    case 'delete':
    case 'recycle': {
      const source = operation.sourcePaths[0];
      return source !== RECYCLE_BIN_PATH && source !== LEGACY_RECYCLE_PATH;
    }
    case 'rename':
      return retry?.type === 'rename' && retry.targets.length > 0;
    case 'restore':
      return retry?.type === 'restore' && retry.items.length > 0;
    case 'create':
      return retry?.type === 'create';
    case 'attributes':
      return retry?.type === 'attributes'
        && ((retry.update?.paths.length ?? 0) > 0 || (retry.restoreEntries?.length ?? 0) > 0);
    default:
      return false;
  }
}

/* History entries are only retryable once they finished with a failure,
   cancellation, or partial failure; completed work has nothing to replay. */
export function isRetryableHistoryOperation(
  operation: Pick<TransferOperationView, 'kind' | 'sourcePaths' | 'retry' | 'status' | 'failures' | 'error'>,
): boolean {
  if (operation.status !== 'failed' && operation.status !== 'cancelled'
    && !(operation.failures && operation.failures.length > 0)) {
    return false;
  }
  return isRetryableTransferOperation(operation);
}

export function selectRetryableHistoryOperations(operations: TransferOperationView[]): TransferOperationView[] {
  return operations
    .filter(isRetryableHistoryOperation)
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
}

/** A completed operation with recorded failures is a partial success. */
export function hasPartialFailures(operation: Pick<TransferOperationView, 'status' | 'failures'>): boolean {
  return operation.status === 'completed' && Boolean(operation.failures && operation.failures.length > 0);
}

export type OperationDateFilter = 'all' | 'hour' | 'day' | 'week' | 'month';

const DATE_FILTER_WINDOWS: Record<Exclude<OperationDateFilter, 'all'>, number> = {
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
};

export function matchesOperationDateFilter(
  operation: Pick<TransferOperationView, 'finishedAt' | 'startedAt'>,
  filter: OperationDateFilter,
  now = Date.now(),
): boolean {
  if (filter === 'all') return true;
  const timestamp = operation.finishedAt ?? operation.startedAt;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return false;
  return now - timestamp <= DATE_FILTER_WINDOWS[filter];
}

/** Keeps every pending operation and the newest terminal entries up to the cap. */
export function pruneTransferOperations(operations: TransferOperationView[]): TransferOperationView[] {
  const terminalIndexes: number[] = [];
  operations.forEach((operation, index) => {
    if (isTerminalTransferStatus(operation.status)) terminalIndexes.push(index);
  });
  if (terminalIndexes.length <= MAX_OPERATION_HISTORY_ENTRIES) return operations;
  const drop = new Set(terminalIndexes.slice(0, terminalIndexes.length - MAX_OPERATION_HISTORY_ENTRIES));
  return operations.filter((_, index) => !drop.has(index));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function booleanValue(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizeMetadataUpdate(value: unknown): FileMetadataUpdateRequest | undefined {
  if (!isRecord(value)) return undefined;
  const paths = stringList(value.paths).filter(Boolean);
  if (paths.length === 0) return undefined;
  const nullableNumber = (input: unknown) => typeof input === 'number' && Number.isFinite(input) ? input : null;
  const attributeAction = (input: unknown): AttributeChangeAction =>
    input === 'on' || input === 'off' || input === 'toggle' ? input : 'unchanged';
  let copyTime: FileMetadataUpdateRequest['copyTime'] = null;
  if (isRecord(value.copyTime)) {
    const from = value.copyTime.from === 'created' || value.copyTime.from === 'modified' || value.copyTime.from === 'accessed'
      ? value.copyTime.from
      : undefined;
    if (from) {
      copyTime = {
        from,
        toCreated: booleanValue(value.copyTime.toCreated),
        toModified: booleanValue(value.copyTime.toModified),
        toAccessed: booleanValue(value.copyTime.toAccessed),
      };
    }
  }
  let timeOffset: FileMetadataUpdateRequest['timeOffset'];
  if (isRecord(value.timeOffset) && typeof value.timeOffset.amount === 'number' && Number.isFinite(value.timeOffset.amount)) {
    const unit = value.timeOffset.unit === 'seconds' || value.timeOffset.unit === 'minutes' || value.timeOffset.unit === 'hours' || value.timeOffset.unit === 'days'
      ? value.timeOffset.unit
      : undefined;
    if (unit) {
      timeOffset = {
        amount: value.timeOffset.amount,
        unit,
        applyCreated: booleanValue(value.timeOffset.applyCreated),
        applyModified: booleanValue(value.timeOffset.applyModified),
        applyAccessed: booleanValue(value.timeOffset.applyAccessed),
      };
    }
  }
  return {
    paths,
    subfolderDepth: typeof value.subfolderDepth === 'number' && Number.isFinite(value.subfolderDepth) && value.subfolderDepth >= 0
      ? Math.floor(value.subfolderDepth)
      : null,
    includeFiles: booleanValue(value.includeFiles),
    includeFolders: booleanValue(value.includeFolders),
    createdMs: nullableNumber(value.createdMs),
    modifiedMs: nullableNumber(value.modifiedMs),
    accessedMs: nullableNumber(value.accessedMs),
    copyTime,
    timeOffset,
    readOnly: attributeAction(value.readOnly),
    hidden: attributeAction(value.hidden),
    system: attributeAction(value.system),
  };
}

function sanitizeMetadataRestoreEntry(value: unknown): NativeFileMetadataRestoreEntry | undefined {
  if (!isRecord(value) || typeof value.path !== 'string' || !value.path) return undefined;
  if (typeof value.rawAttributes !== 'number' || !Number.isFinite(value.rawAttributes)) return undefined;
  const nullableNumber = (input: unknown) => typeof input === 'number' && Number.isFinite(input) ? input : null;
  return {
    path: value.path,
    createdMs: nullableNumber(value.createdMs),
    modifiedMs: nullableNumber(value.modifiedMs),
    accessedMs: nullableNumber(value.accessedMs),
    rawAttributes: value.rawAttributes,
  };
}

function sanitizeRetry(value: unknown): TransferRetry | undefined {
  if (!isRecord(value)) return undefined;
  if (value.type === 'rename') {
    const targets = Array.isArray(value.targets)
      ? value.targets.flatMap(target => (
        isRecord(target) && typeof target.path === 'string' && target.path && typeof target.name === 'string' && target.name
          ? [{ path: target.path, name: target.name }]
          : []
      ))
      : [];
    return targets.length > 0 ? { type: 'rename', targets } : undefined;
  }
  if (value.type === 'restore') {
    const items = Array.isArray(value.items)
      ? value.items.flatMap(item => (
        isRecord(item) && typeof item.recycleId === 'string' && item.recycleId && typeof item.originalPath === 'string' && typeof item.name === 'string'
          ? [{
            recycleId: item.recycleId,
            originalPath: item.originalPath,
            name: item.name,
            frontendId: typeof item.frontendId === 'string' ? item.frontendId : undefined,
          }]
          : []
      ))
      : [];
    return items.length > 0 ? { type: 'restore', items } : undefined;
  }
  if (value.type === 'create') {
    const request = value.request;
    if (!isRecord(request)) return undefined;
    const kind = request.kind === 'folder' || request.kind === 'text-file' || request.kind === 'shortcut' ? request.kind : undefined;
    const pane = request.pane === 'left' || request.pane === 'right' ? request.pane : undefined;
    if (!kind || !pane || typeof request.name !== 'string' || !request.name || typeof request.parentPath !== 'string' || !request.parentPath) {
      return undefined;
    }
    return {
      type: 'create',
      request: {
        kind,
        name: request.name,
        parentPath: request.parentPath,
        pane,
        shortcutTarget: typeof request.shortcutTarget === 'string' ? request.shortcutTarget : undefined,
      },
    };
  }
  if (value.type === 'attributes') {
    const update = sanitizeMetadataUpdate(value.update);
    const restoreEntries = Array.isArray(value.restoreEntries)
      ? value.restoreEntries.flatMap(entry => {
        const sanitized = sanitizeMetadataRestoreEntry(entry);
        return sanitized ? [sanitized] : [];
      })
      : [];
    if (update && restoreEntries.length > 0) return { type: 'attributes', update, restoreEntries };
    if (update) return { type: 'attributes', update };
    if (restoreEntries.length > 0) return { type: 'attributes', restoreEntries };
    return undefined;
  }
  return undefined;
}

function sanitizeOperation(value: unknown): TransferOperationView | null {
  if (!isRecord(value)) return null;
  const { jobId, kind, status, sourcePaths, targetPath } = value;
  if (typeof jobId !== 'string' || !jobId) return null;
  if (typeof kind !== 'string' || !TRANSFER_KINDS.has(kind)) return null;
  if (typeof status !== 'string' || !TERMINAL_STATUSES.has(status)) return null;
  if (!Array.isArray(sourcePaths) || typeof targetPath !== 'string') return null;

  const phase = value.phase === 'scanning' || value.phase === 'compressing' ? value.phase : 'copying';
  const failures = Array.isArray(value.failures)
    ? value.failures.flatMap(failure => {
      if (!isRecord(failure) || typeof failure.path !== 'string' || typeof failure.error !== 'string') return [];
      return [{ path: failure.path, error: failure.error }];
    })
    : undefined;
  const extractionMode: ArchiveExtractionMode | undefined = value.extractionMode === 'here' || value.extractionMode === 'folder'
    ? value.extractionMode
    : undefined;
  const sourcePane = value.sourcePane === 'left' || value.sourcePane === 'right' ? value.sourcePane : undefined;
  const selectionPane = value.selectionPane === 'left' || value.selectionPane === 'right' ? value.selectionPane : undefined;

  return {
    jobId,
    kind: kind as TransferKind,
    phase,
    currentItem: typeof value.currentItem === 'string' ? value.currentItem : '',
    bytesCopied: finiteNumber(value.bytesCopied),
    totalBytes: finiteNumber(value.totalBytes),
    currentFileBytes: finiteNumber(value.currentFileBytes),
    currentFileTotal: finiteNumber(value.currentFileTotal),
    itemsCompleted: finiteNumber(value.itemsCompleted),
    totalItems: finiteNumber(value.totalItems),
    skipped: finiteNumber(value.skipped),
    replaced: finiteNumber(value.replaced),
    sourcePaths: stringList(sourcePaths),
    targetPath,
    status: status as TransferStatus,
    startedAt: optionalNumber(value.startedAt),
    finishedAt: optionalNumber(value.finishedAt),
    sourcePane,
    selectionPane,
    clipboardSequence: optionalNumber(value.clipboardSequence) ?? undefined,
    extractionMode,
    archiveName: typeof value.archiveName === 'string' ? value.archiveName : undefined,
    undoActionId: typeof value.undoActionId === 'string' ? value.undoActionId : undefined,
    preserveNames: typeof value.preserveNames === 'boolean' ? value.preserveNames : undefined,
    resultPath: typeof value.resultPath === 'string' ? value.resultPath : undefined,
    error: typeof value.error === 'string' ? value.error : undefined,
    completedPaths: Array.isArray(value.completedPaths) ? stringList(value.completedPaths) : undefined,
    failures,
    retry: sanitizeRetry(value.retry),
  };
}

/** Serializes only finished operations, bounded by the history cap. */
export function serializeTransferHistory(operations: TransferOperationView[]): string {
  const terminal = operations.filter(operation => isTerminalTransferStatus(operation.status));
  const bounded = terminal.length > MAX_OPERATION_HISTORY_ENTRIES
    ? terminal.slice(terminal.length - MAX_OPERATION_HISTORY_ENTRIES)
    : terminal;
  return JSON.stringify(bounded);
}

// Persist a small, non-replayable record until the native job reports its
// final result. Never resume a possibly partially completed move on startup.
export function serializeTransferCheckpoint(operations: TransferOperationView[]): string {
  const active = operations.find(item =>
    (item.status === 'running' || item.status === 'paused' || item.status === 'cancelling')
    && ['copy', 'move', 'extract', 'compress'].includes(item.kind));
  if (!active) return serializeTransferHistory(operations);
  const checkpoint: TransferOperationView = {
    jobId: active.jobId, kind: active.kind, startedAt: active.startedAt, finishedAt: null,
    targetPath: active.targetPath, sourcePaths: active.sourcePaths.slice(0, 1),
    phase: 'scanning', currentItem: '', currentFileBytes: 0, currentFileTotal: 0,
    bytesCopied: 0, totalBytes: 0, itemsCompleted: 0, totalItems: active.sourcePaths.length,
    status: 'failed', error: 'TRANSFER_INTERRUPTED',
  };
  return serializeTransferHistory([...operations, checkpoint]);
}

export function readTransferHistory(): TransferOperationView[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(OPERATION_HISTORY_STORAGE_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    const operations = saved
      .map(sanitizeOperation)
      .filter((operation): operation is TransferOperationView => operation !== null);
    return operations.length > MAX_OPERATION_HISTORY_ENTRIES
      ? operations.slice(operations.length - MAX_OPERATION_HISTORY_ENTRIES)
      : operations;
  } catch {
    return [];
  }
}

export function writeTransferHistorySnapshot(snapshot: string): void {
  try {
    window.localStorage.setItem(OPERATION_HISTORY_STORAGE_KEY, snapshot);
  } catch {
    // A full or blocked storage keeps the history in memory for this session.
  }
}

export interface UnreviewedOperationCounts {
  completed: number;
  failed: number;
}

export function readUnreviewedOperationCounts(): UnreviewedOperationCounts {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(OPERATION_BADGES_STORAGE_KEY) || 'null');
    if (!isRecord(saved)) return { completed: 0, failed: 0 };
    const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    return { completed: count(saved.completed), failed: count(saved.failed) };
  } catch {
    return { completed: 0, failed: 0 };
  }
}

export function writeUnreviewedOperationCounts(counts: UnreviewedOperationCounts): void {
  try {
    window.localStorage.setItem(OPERATION_BADGES_STORAGE_KEY, JSON.stringify({
      completed: Math.max(0, Math.floor(counts.completed)),
      failed: Math.max(0, Math.floor(counts.failed)),
    }));
  } catch {
    // The badge counts stay in memory for this session if storage is unavailable.
  }
}
