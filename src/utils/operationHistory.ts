import { RECYCLE_BIN_PATH } from '../types';
import type { ArchiveExtractionMode } from '../types';
import type { TransferKind, TransferOperationView, TransferStatus } from '../components/FileOperationModal';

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

/* The queue can only run archives and filesystem transfers, and delete/recycle
   replay through performDelete. The remaining kinds need data the operation
   record does not keep (rename pairs, Recycle Bin ids, attribute requests), so
   offering retry for them produced a broken run. */
export function isRetryableTransferOperation(operation: Pick<TransferOperationView, 'kind' | 'sourcePaths'>): boolean {
  if (operation.kind === 'copy' || operation.kind === 'move' || operation.kind === 'extract' || operation.kind === 'compress') {
    return true;
  }
  if (operation.kind === 'delete' || operation.kind === 'recycle') {
    const source = operation.sourcePaths[0];
    return source !== RECYCLE_BIN_PATH && source !== LEGACY_RECYCLE_PATH;
  }
  return false;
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
