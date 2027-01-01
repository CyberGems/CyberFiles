import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  Gauge,
  ListChecks,
  MoveRight,
  Pause,
  Pencil,
  Pin,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatFileSize } from '../utils/fileSystem';
import { translations } from '../locales/translations';
import { plural } from '../locales/plural';
import type { Language } from '../locales/translations';
import { intlLocale } from '../locales/languages';
import { localizeOperationError } from '../utils/operationErrors';
import { hasPartialFailures, isRetryableHistoryOperation, matchesOperationDateFilter, type OperationDateFilter } from '../utils/operationHistory';
import { Tooltip } from './Tooltip';
import type { FileMetadataUpdateRequest, NativeFileMetadataRestoreEntry, NativeTransferProgress } from '../utils/nativeFileSystem';
import type { ArchiveExtractionMode } from '../types';

export { TransferDialogs } from './TransferDialogs';

export type TransferKind = 'copy' | 'move' | 'extract' | 'compress' | 'delete' | 'recycle' | 'restore' | 'create' | 'rename' | 'attributes';
export type TransferStatus = 'queued' | 'awaiting-password' | 'running' | 'paused' | 'cancelling' | 'completed' | 'failed' | 'cancelled';

export interface RetryRenameTarget {
  path: string;
  name: string;
}

export interface RetryRestoreItem {
  recycleId: string;
  originalPath: string;
  name: string;
  frontendId?: string;
}

export interface RetryCreateRequest {
  kind: 'folder' | 'text-file' | 'shortcut';
  name: string;
  parentPath: string;
  pane: 'left' | 'right';
  shortcutTarget?: string;
}

/* What the panel needs to replay a failed operation that does not run through
   the transfer queue. Only the remaining failed work is stored, never the
   parts that already succeeded. */
export type TransferRetry =
  | { type: 'rename'; targets: RetryRenameTarget[] }
  | { type: 'restore'; items: RetryRestoreItem[] }
  | { type: 'create'; request: RetryCreateRequest }
  | { type: 'attributes'; update?: FileMetadataUpdateRequest; restoreEntries?: NativeFileMetadataRestoreEntry[] };

export interface TransferOperationView extends NativeTransferProgress {
  kind: TransferKind;
  sourcePaths: string[];
  targetPath: string;
  status: TransferStatus;
  startedAt: number | null;
  finishedAt?: number | null;
  sourcePane?: 'left' | 'right';
  selectionPane?: 'left' | 'right';
  clipboardSequence?: number;
  extractionMode?: ArchiveExtractionMode;
  archiveName?: string;
  undoActionId?: string;
  preserveNames?: boolean;
  resultPath?: string;
  error?: string;
  completedPaths?: string[];
  skipped?: number;
  replaced?: number;
  failures?: Array<{ path: string; error: string }>;
  retry?: TransferRetry;
}

export interface RetryAllProgress {
  active: boolean;
  completed: number;
  total: number;
}

export interface FileOperationModalProps {
  operations: TransferOperationView[];
  hidden?: boolean;
  isOpen?: boolean;
  language: string;
  onClose?: () => void;
  onOpen?: () => void;
  onTogglePause: (jobId: string) => void;
  onCancel: (jobId: string) => void;
  onCancelAll?: () => void;
  onRetry?: (operation: TransferOperationView) => void;
  onRetryAll?: (operations: TransferOperationView[]) => void;
  onCancelRetryAll?: () => void;
  retryAllProgress?: RetryAllProgress | null;
  onNavigateTo?: (path: string) => void;
  onSubmitPassword: (jobId: string, password: string) => void;
  onClearHistory: () => void;
  onRecovery: () => void;
}

const PANEL_OPEN_DELAY_MS = 450;
const PANEL_HOLD_AFTER_FINISH_MS = 3200;

function elapsedLabel(seconds: number): string {
  const wholeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const secs = wholeSeconds % 60;
  return hours > 0
    ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0')
    : minutes + ':' + String(secs).padStart(2, '0');
}

export function displayPath(path: string, language: string = 'es'): string {
  const t = translations[language as Language];
  if (!path) return '';
  if (path === '::recycle-bin::') return t.operations.recycle_bin;
  return path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
}

export function statusLabel(operation: TransferOperationView, language: string): string {
  const t = translations[language as Language];
  switch (operation.status) {
    case 'queued': return t.operations.queued;
    case 'awaiting-password': return t.operations.password_required;
    case 'running': return t.operations.in_progress;
    case 'paused': return t.operations.paused;
    case 'cancelling': return t.operations.cancelling;
    case 'completed': return t.operations.completed;
    case 'failed': return t.operations.failed;
    case 'cancelled': return t.operations.cancelled;
  }
}

export function operationActionLabel(operation: TransferOperationView, language: string): string {
  const t = translations[language as Language];
  const count = operation.sourcePaths.length;
  if (operation.kind === 'extract') return t.operations.extracting_archive;
  if (operation.kind === 'compress') return t.operations.creating_zip_archive;
  if (operation.kind === 'delete') {
    if (count === 0 || operation.sourcePaths[0] === '::recycle-bin::') {
      return t.operations.emptying_recycle_bin;
    }
    return plural(language, count, t.operations.deletingPermanentlyOne, t.operations.deletingPermanently)
      .replace('{count}', String(count));
  }
  if (operation.kind === 'recycle') {
    return plural(language, count, t.operations.movingToRecycleBinOne, t.operations.movingToRecycleBin)
      .replace('{count}', String(count));
  }
  if (operation.kind === 'restore') {
    return plural(language, count, t.operations.restoringOne, t.operations.restoring)
      .replace('{count}', String(count));
  }
  if (operation.kind === 'create') {
    if (operation.archiveName === 'folder') {
      return t.operations.created_folder;
    }
    if (operation.archiveName === 'shortcut') {
      return t.operations.created_shortcut;
    }
    if (operation.archiveName === 'image') {
      return t.operations.pasted_image;
    }
    return t.operations.created_file;
  }
  if (operation.kind === 'rename') {
    return plural(language, count, t.operations.renamingOne, t.operations.renaming)
      .replace('{count}', String(count));
  }
  if (operation.kind === 'attributes') {
    return t.operations.updatingTimestampsAttributes.replace('{count}', String(count));
  }
  if (operation.kind === 'copy') {
    return plural(language, count, t.operations.copyingOne, t.operations.copying)
      .replace('{count}', String(count));
  }
  return plural(language, count, t.operations.movingOne, t.operations.moving)
    .replace('{count}', String(count));
}

export function sourceLabel(operation: TransferOperationView, language: string): string {
  const t = translations[language as Language];
  if (operation.kind === 'extract') {
    return operation.sourcePaths[0]?.split(/[\\/]/).pop() || (t.operations.archive);
  }
  if (operation.kind === 'compress') return operation.archiveName || (t.operations.zip_archive);
  if (operation.sourcePaths[0] === '::recycle-bin::') {
    return t.operations.recycle_bin;
  }
  return operation.sourcePaths.length === 1
    ? operation.sourcePaths[0].split(/[\\/]/).pop() || operation.sourcePaths[0]
    : t.operations.selectedItemsCount.replace('{count}', String(operation.sourcePaths.length));
}

function formatRelativeTime(timestamp: number | null | undefined, language: string): string {
  const t = translations[language as Language];
  if (!timestamp) return '';
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return t.operations.just_now;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t.operations.minutesAgo.replace('{count}', String(diffMin));
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t.operations.hoursAgo.replace('{count}', String(diffHours));
  const date = new Date(timestamp);
  return date.toLocaleTimeString(intlLocale(language), { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(startedAt: number | null | undefined, finishedAt: number | null | undefined, underOneSecond: string): string {
  if (!startedAt || !finishedAt || finishedAt < startedAt) return '';
  const seconds = (finishedAt - startedAt) / 1000;
  if (seconds < 1) return underOneSecond;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const remSecs = Math.round(seconds % 60);
  if (mins < 60) return `${mins}m ${remSecs}s`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
}

type HistoryStatusFilter = 'all' | 'completed' | 'failed' | 'cancelled' | 'partial';
type HistoryKindFilter = 'all' | TransferKind;

function operationSearchText(operation: TransferOperationView, language: string): string {
  const error = operation.error ? localizeOperationError(operation.error, language) ?? operation.error : '';
  const failures = (operation.failures ?? []).flatMap(failure => [
    failure.path,
    failure.error,
    localizeOperationError(failure.error, language) ?? failure.error,
  ]);
  return [
    operationActionLabel(operation, language),
    statusLabel(operation, language),
    ...operation.sourcePaths,
    operation.targetPath,
    operation.resultPath ?? '',
    operation.archiveName ?? '',
    operation.error ?? '',
    error,
    ...(operation.completedPaths ?? []),
    ...failures,
  ].join('\n').toLowerCase();
}

export function FileOperationModal({
  operations,
  hidden = false,
  isOpen = false,
  language,
  onClose = () => {},
  onOpen,
  onTogglePause,
  onCancel,
  onCancelAll,
  onRetry,
  onRetryAll,
  onCancelRetryAll,
  retryAllProgress,
  onNavigateTo,
  onSubmitPassword,
  onClearHistory,
  onRecovery,
}: FileOperationModalProps) {
  const t = translations[language as Language];
  const [isPinned, setIsPinned] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [speedHistory, setSpeedHistory] = useState<number[]>([]);
  const [passwordValues, setPasswordValues] = useState<Record<string, string>>({});
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [copiedErrorJobId, setCopiedErrorJobId] = useState<string | null>(null);
  const [expandedFailuresJobId, setExpandedFailuresJobId] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<HistoryStatusFilter>('all');
  const [historyKindFilter, setHistoryKindFilter] = useState<HistoryKindFilter>('all');
  const [historyDateFilter, setHistoryDateFilter] = useState<OperationDateFilter>('all');

  const panelRef = useRef<HTMLElement>(null);
  const lastSample = useRef<{ time: number; bytes: number } | null>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const wasAutoOpenedRef = useRef(false);

  const activeOperation = operations.find(operation => ['running', 'paused', 'cancelling'].includes(operation.status));
  const activeRef = useRef(activeOperation);
  activeRef.current = activeOperation;

  const pendingCount = operations.filter(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status)).length;
  const queuedOperations = operations.filter(operation => operation.status === 'queued');
  const passwordOperations = operations.filter(operation => operation.status === 'awaiting-password');
  const terminalOperations = operations.filter(operation => ['completed', 'failed', 'cancelled'].includes(operation.status)).slice().reverse();
  const normalizedHistoryQuery = historyQuery.trim().toLowerCase();
  const recentOperations = terminalOperations.filter(operation => {
    if (historyStatusFilter === 'partial') {
      if (!hasPartialFailures(operation)) return false;
    } else if (historyStatusFilter !== 'all' && operation.status !== historyStatusFilter) {
      return false;
    }
    if (historyKindFilter !== 'all' && operation.kind !== historyKindFilter) return false;
    if (!matchesOperationDateFilter(operation, historyDateFilter)) return false;
    if (!normalizedHistoryQuery) return true;
    return operationSearchText(operation, language).includes(normalizedHistoryQuery);
  });
  const retryAllRunning = Boolean(retryAllProgress?.active);
  const retryableHistoryOperations = recentOperations.filter(isRetryableHistoryOperation);
  const firstPasswordOperation = passwordOperations[0];

  const previousPendingCount = useRef(pendingCount);
  const openDelayTimer = useRef<number | null>(null);
  const closeDelayTimer = useRef<number | null>(null);
  const title = t.operations.operations_center;
  const titleId = useId();
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const movedFocusRef = useRef(false);

  useEffect(() => {
    if (!firstPasswordOperation) return;
    wasAutoOpenedRef.current = true;
    onOpen?.();
  }, [firstPasswordOperation?.jobId, onOpen]);

  useEffect(() => {
    if (!firstPasswordOperation || !isOpen) return;
    const frame = window.requestAnimationFrame(() => passwordInputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [firstPasswordOperation?.jobId, firstPasswordOperation?.error, isOpen]);

  useEffect(() => {
    const wasIdle = previousPendingCount.current === 0;
    previousPendingCount.current = pendingCount;

    if (pendingCount > 0) {
      if (closeDelayTimer.current !== null) {
        window.clearTimeout(closeDelayTimer.current);
        closeDelayTimer.current = null;
      }
      if (wasIdle && openDelayTimer.current === null) {
        openDelayTimer.current = window.setTimeout(() => {
          openDelayTimer.current = null;
          wasAutoOpenedRef.current = true;
          onOpen?.();
        }, PANEL_OPEN_DELAY_MS);
      }
      return;
    }

    if (openDelayTimer.current !== null) {
      window.clearTimeout(openDelayTimer.current);
      openDelayTimer.current = null;
    }
    if (isPinned) {
      if (closeDelayTimer.current !== null) {
        window.clearTimeout(closeDelayTimer.current);
        closeDelayTimer.current = null;
      }
      return;
    }
    if (!isOpen || !wasAutoOpenedRef.current || closeDelayTimer.current !== null) return;
    closeDelayTimer.current = window.setTimeout(() => {
      closeDelayTimer.current = null;
      wasAutoOpenedRef.current = false;
      onClose();
    }, PANEL_HOLD_AFTER_FINISH_MS);
  }, [pendingCount, isPinned, isOpen, onClose, onOpen]);

  useEffect(() => () => {
    if (openDelayTimer.current !== null) window.clearTimeout(openDelayTimer.current);
    if (closeDelayTimer.current !== null) window.clearTimeout(closeDelayTimer.current);
  }, []);

  useEffect(() => {
    if (!activeOperation) return;
    setElapsed(0);
    setSpeed(0);
    setSpeedHistory([]);
    lastSample.current = { time: Date.now(), bytes: activeOperation.bytesCopied };
    const timer = window.setInterval(() => {
      const latest = activeRef.current;
      if (!latest) return;
      setElapsed(latest.startedAt ? (Date.now() - latest.startedAt) / 1000 : 0);
      if (!lastSample.current) return;
      const now = Date.now();
      const deltaMs = now - lastSample.current.time;
      if (deltaMs < 850) return;
      const nextSpeed = latest.status === 'paused' ? 0 : Math.max(0, (latest.bytesCopied - lastSample.current.bytes) * 1000 / deltaMs);
      lastSample.current = { time: now, bytes: latest.bytesCopied };
      setSpeed(nextSpeed);
      setSpeedHistory(previous => [...previous.slice(-39), nextSpeed]);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeOperation?.jobId]);

  useEffect(() => {
    if (activeOperation?.status === 'paused' && lastSample.current) {
      lastSample.current = { time: Date.now(), bytes: activeOperation.bytesCopied };
    }
  }, [activeOperation?.status, activeOperation?.bytesCopied]);

  useEffect(() => {
    if (!isOpen || hidden) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, hidden, onClose]);

  useEffect(() => {
    if (!isOpen || hidden) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const statusTrigger = document.getElementById('operations-center-status-trigger');
      if (statusTrigger?.contains(event.target as Node)) return;
      if (!panelRef.current?.contains(event.target as Node)) {
        if (!isPinned) onClose();
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick, true);
  }, [isOpen, hidden, isPinned, onClose]);

  useEffect(() => {
    if (!confirmClearHistory) return;
    const timer = window.setTimeout(() => setConfirmClearHistory(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClearHistory]);

  /* The panel is a non-modal dialog: it can open on its own while an operation
     runs, so an automatic open never steals the focus. A panel opened by the
     user takes it and gives it back when it closes. No focus trap: clicking
     outside closes it, and the app behind stays usable by design. */
  useEffect(() => {
    if (!isOpen || hidden) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (wasAutoOpenedRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && panelRef.current?.contains(active)) return;
      movedFocusRef.current = true;
      panelRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, hidden]);

  useEffect(() => {
    if ((isOpen && !hidden) || !movedFocusRef.current) return;
    movedFocusRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || panelRef.current?.contains(active)) {
      previouslyFocusedRef.current?.focus({ preventScroll: true });
    }
  }, [isOpen, hidden]);

  const copyErrorDetails = async (operation: TransferOperationView) => {
    const errorText = [
      `${operationActionLabel(operation, language)} (${statusLabel(operation, language)})`,
      `${t.operations.from}: ${operation.sourcePaths.map(path => displayPath(path, language)).join(', ')}`,
      `${t.operations.to}: ${displayPath(operation.targetPath, language)}`,
      operation.error ? `${t.operations.failed}: ${localizeOperationError(operation.error, language)}` : '',
      operation.failures && operation.failures.length > 0
        ? `${t.operations.failed_items}\n${operation.failures.map(f => `  - ${displayPath(f.path, language)}: ${localizeOperationError(f.error, language)}`).join('\n')}`
        : '',
    ].filter(Boolean).join('\n');

    try {
      await navigator.clipboard.writeText(errorText);
      setCopiedErrorJobId(operation.jobId);
      window.setTimeout(() => setCopiedErrorJobId(null), 2000);
    } catch {
      // Ignore clipboard write failures
    }
  };

  if (hidden || !isOpen) return null;

  const progress = activeOperation?.totalBytes
    ? Math.min(1, activeOperation.bytesCopied / activeOperation.totalBytes)
    : activeOperation?.totalItems ? Math.min(1, activeOperation.itemsCompleted / activeOperation.totalItems) : 0;
  const percent = Math.round(progress * 100);
  /* While the source is being scanned there is no total to measure against:
     a zero-width bar reads as "stuck", so it slides instead. */
  const isScanning = activeOperation?.phase === 'scanning';
  const isIndeterminate = Boolean(activeOperation) && (isScanning || (!activeOperation?.totalBytes && !activeOperation?.totalItems));
  const remaining = activeOperation && speed > 0 && activeOperation.totalBytes > activeOperation.bytesCopied
    ? (activeOperation.totalBytes - activeOperation.bytesCopied) / speed : null;
  const graphMax = Math.max(1, ...speedHistory);
  const graphPoints = speedHistory.map((sample, index) => {
    const x = speedHistory.length <= 1 ? 0 : index / (speedHistory.length - 1) * 100;
    const y = 42 - sample / graphMax * 36;
    return x + ',' + y;
  }).join(' ');
  const currentItemLabel = activeOperation?.currentItem || activeOperation?.sourcePaths[0] || (t.operations.preparing);
  const remainingLabel = remaining === null ? '—' : elapsedLabel(remaining);

  return createPortal(
    <aside
      className="pointer-events-none fixed inset-0 z-[120] flex items-center justify-center p-3"
      aria-label={title}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="cyberfiles-transfer-panel pointer-events-auto flex max-h-[min(82vh,780px)] w-[min(720px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900/98 text-neutral-100 shadow-2xl shadow-black/80 backdrop-blur-md focus-visible:outline-none"
      >
        <header className="flex items-center gap-3 border-b border-neutral-700/80 bg-neutral-900/90 px-4 py-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-cyan-800/40 bg-cyan-950/70 text-cyan-300">
            <ListChecks className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="flex items-center gap-2 font-semibold text-neutral-100">
              {title}
              {activeOperation && (
                <span className="inline-flex items-center gap-1 rounded-full border border-cyan-700/50 bg-cyan-950/80 px-2 py-0.5 font-mono text-[11px] font-medium text-cyan-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
                  {isIndeterminate ? '…' : `${percent}%`}
                </span>
              )}
            </h2>
            <p className="text-xs text-neutral-400">
              {pendingCount > 0
                ? plural(language, pendingCount, t.operations.pendingCountOne, t.operations.pendingCountMany).replace('{count}', String(pendingCount))
                : (t.operations.no_pending_operations)}
            </p>
          </div>

          <button type="button" className="rounded-md border border-neutral-700 px-2 py-1 text-xs text-cyan-300 hover:bg-neutral-800" onClick={onRecovery}>
            {t.decisions.recovery}
          </button>
          <Tooltip label={isPinned ? (t.operations.unpin_allow_auto_close) : (t.operations.keep_open)} placement="top">
            <button
              type="button"
              aria-label={isPinned ? (t.operations.unpin) : (t.operations.pin_panel)}
              aria-pressed={isPinned}
              onClick={() => setIsPinned(value => !value)}
              className={`grid h-8 w-8 place-items-center rounded-md transition ${isPinned ? 'border border-cyan-700/50 bg-cyan-950/80 text-cyan-300' : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100'}`}
            >
              <Pin className="h-4 w-4" />
            </button>
          </Tooltip>

          {terminalOperations.length > 0 && (
            <Tooltip label={confirmClearHistory ? t.operations.clear_history_confirm : t.operations.clear_operation_history} placement="top">
              <button
                type="button"
                aria-label={confirmClearHistory ? t.operations.clear_history_confirm : t.operations.clear_history}
                onClick={() => {
                  if (!confirmClearHistory) {
                    setConfirmClearHistory(true);
                    return;
                  }
                  setConfirmClearHistory(false);
                  setHistoryQuery('');
                  setHistoryStatusFilter('all');
                  setHistoryKindFilter('all');
                  setHistoryDateFilter('all');
                  onClearHistory();
                }}
                className={`grid h-8 w-8 place-items-center rounded-md transition hover:bg-neutral-800 ${confirmClearHistory ? 'text-rose-300 hover:text-rose-200' : 'text-neutral-400 hover:text-neutral-100'}`}
              >
                {confirmClearHistory ? <Check className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
              </button>
            </Tooltip>
          )}

          <Tooltip label={t.operations.close_esc} placement="top">
            <button
              type="button"
              aria-label={t.operations.close}
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-md text-neutral-400 transition hover:bg-neutral-800 hover:text-neutral-100"
            >
              <X className="h-4 w-4" />
            </button>
          </Tooltip>
        </header>

        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          {/* Status changes only, not every progress tick: the text changes when
              the active operation or its phase does. */}
          <div className="sr-only" role="status" aria-live="polite">
            {activeOperation
              ? `${operationActionLabel(activeOperation, language)}: ${statusLabel(activeOperation, language)}`
              : passwordOperations.length > 0
                ? t.operations.password_required
                : ''}
          </div>
          {activeOperation && (
            <div className="space-y-3 rounded-lg border border-cyan-800/40 bg-neutral-950/60 p-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-cyan-800/40 bg-cyan-950/80 text-cyan-300">
                  {activeOperation.kind === 'extract' || activeOperation.kind === 'compress' ? (
                    <Archive className="h-4 w-4" />
                  ) : activeOperation.kind === 'delete' || activeOperation.kind === 'recycle' ? (
                    <Trash2 className="h-4 w-4" />
                  ) : activeOperation.kind === 'restore' ? (
                    <RotateCcw className="h-4 w-4" />
                  ) : activeOperation.kind === 'create' ? (
                    activeOperation.archiveName === 'folder' ? <FolderPlus className="h-4 w-4" /> : <FilePlus2 className="h-4 w-4" />
                  ) : activeOperation.kind === 'rename' ? (
                    <Pencil className="h-4 w-4" />
                  ) : activeOperation.kind === 'attributes' ? (
                    <SlidersHorizontal className="h-4 w-4" />
                  ) : activeOperation.kind === 'copy' ? (
                    <Copy className="h-4 w-4" />
                  ) : (
                    <MoveRight className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-neutral-100">{operationActionLabel(activeOperation, language)}</div>
                  <div className="truncate text-xs text-neutral-300">{sourceLabel(activeOperation, language)}</div>
                </div>
                <span className="shrink-0 rounded border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-xs font-medium text-neutral-300">
                  {statusLabel(activeOperation, language)}
                </span>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="min-w-0 rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                      {t.operations.from}
                    </span>
                    {onNavigateTo && activeOperation.sourcePaths[0] && (
                      <Tooltip label={t.operations.open_source_folder} placement="top">
                        <button
                          type="button"
                          onClick={() => onNavigateTo(activeOperation.sourcePaths[0])}
                          className="inline-flex items-center gap-1 text-[11px] text-cyan-400 transition-colors hover:text-cyan-300"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span className="text-[10px]">{t.operations.open}</span>
                        </button>
                      </Tooltip>
                    )}
                  </div>
                  <Tooltip label={activeOperation.sourcePaths.map(p => displayPath(p, language)).join('\n')} placement="top">
                    <div className="truncate font-mono text-xs text-neutral-300">
                      {activeOperation.sourcePaths.length > 1
                        ? displayPath(activeOperation.sourcePaths[0], language) + ` (+${activeOperation.sourcePaths.length - 1})`
                        : displayPath(activeOperation.sourcePaths[0], language)}
                    </div>
                  </Tooltip>
                </div>

                <div className="min-w-0 rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                      {activeOperation.kind === 'delete' ? (t.operations.destination) : (t.operations.to)}
                    </span>
                    {onNavigateTo && activeOperation.targetPath && (
                      <Tooltip label={t.operations.open_destination_folder} placement="top">
                        <button
                          type="button"
                          onClick={() => onNavigateTo(activeOperation.targetPath)}
                          className="inline-flex items-center gap-1 text-[11px] text-cyan-400 transition-colors hover:text-cyan-300"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span className="text-[10px]">{t.operations.open}</span>
                        </button>
                      </Tooltip>
                    )}
                  </div>
                  <Tooltip label={activeOperation.targetPath ? displayPath(activeOperation.targetPath, language) : (t.operations.permanent_removal)} placement="top">
                    <div className="truncate font-mono text-xs text-neutral-300">
                      {activeOperation.targetPath ? displayPath(activeOperation.targetPath, language) : (t.operations.permanent_removal)}
                    </div>
                  </Tooltip>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                  <span className="truncate text-neutral-300">
                    <span className="mr-2 text-neutral-500">
                      {activeOperation.phase === 'scanning'
                        ? (t.operations.scanning)
                        : (t.operations.current_item)}
                    </span>
                    {currentItemLabel}
                  </span>
                  <span className="shrink-0 font-mono text-neutral-400">
                    {activeOperation.phase === 'scanning'
                      ? activeOperation.totalItems.toLocaleString() + (t.operations.items_found)
                      : activeOperation.totalItems
                        ? `${activeOperation.itemsCompleted.toLocaleString()} / ${activeOperation.totalItems.toLocaleString()}`
                        : '…'}
                  </span>
                </div>

                {activeOperation.currentFileTotal > 0 && (
                  <div className="mb-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px] text-neutral-400">
                      <span>{t.operations.current_file}</span>
                      <span>{formatFileSize(activeOperation.currentFileBytes)} / {formatFileSize(activeOperation.currentFileTotal)}</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={t.operations.current_file}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(Math.min(100, (activeOperation.currentFileBytes / activeOperation.currentFileTotal) * 100))}
                      className="h-1.5 overflow-hidden rounded-full bg-neutral-800"
                    >
                      <div
                        aria-hidden="true"
                        className="h-full bg-sky-400 transition-[width] duration-150"
                        style={{ width: `${Math.min(100, (activeOperation.currentFileBytes / activeOperation.currentFileTotal) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div
                  role="progressbar"
                  aria-label={operationActionLabel(activeOperation, language)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={isIndeterminate ? undefined : percent}
                  aria-valuetext={isIndeterminate ? t.operations.scanning : undefined}
                  className="h-2.5 overflow-hidden rounded-full border border-neutral-700/50 bg-neutral-800"
                >
                  <div
                    aria-hidden="true"
                    className={isIndeterminate
                      ? 'transfer-progress-indeterminate h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-400 to-cyan-300'
                      : 'h-full rounded-full bg-gradient-to-r from-cyan-500 via-sky-400 to-cyan-300 transition-[width] duration-200'}
                    style={isIndeterminate ? undefined : { width: `${percent}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between font-mono text-[11px] text-neutral-400">
                  <span>{isIndeterminate ? t.operations.scanning : `${percent}%`}</span>
                  <span>
                    {activeOperation.phase === 'scanning'
                      ? (t.operations.found) + formatFileSize(activeOperation.totalBytes)
                      : `${formatFileSize(activeOperation.bytesCopied)} / ${formatFileSize(activeOperation.totalBytes)}`}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-md border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <div className="text-[11px] text-neutral-500">{t.operations.time}</div>
                  <div className="mt-1 font-mono text-neutral-200">{elapsedLabel(elapsed)}</div>
                </div>
                <div className="rounded-md border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <div className="text-[11px] text-neutral-500">{t.operations.speed}</div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-neutral-200">
                    <Gauge className="h-3.5 w-3.5 text-cyan-400" />
                    {formatFileSize(speed)}/s
                  </div>
                </div>
                <div className="rounded-md border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <div className="text-[11px] text-neutral-500">{t.operations.approx_remaining}</div>
                  <div className="mt-1 font-mono text-neutral-200">{remainingLabel}</div>
                </div>
              </div>

              <div className="relative h-14 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950/80 px-2">
                <div className="absolute inset-x-2 top-1/2 border-t border-neutral-800/60" />
                <div className="absolute bottom-1 left-2 font-mono text-[9px] text-neutral-500">
                  {t.operations.real_time_throughput}
                </div>
                <svg aria-hidden="true" viewBox="0 0 100 46" preserveAspectRatio="none" className="h-full w-full">
                  {graphPoints && (
                    <polyline points={graphPoints} fill="none" stroke="rgb(34 211 238)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                  )}
                </svg>
              </div>

              <footer className="flex items-center justify-between border-t border-neutral-800 pt-2.5">
                <span className="text-xs font-medium text-neutral-400">
                  {statusLabel(activeOperation, language)}
                </span>
                <div className="flex gap-2">
                  <Tooltip label={activeOperation.status === 'paused' ? (t.operations.resume_transfer) : (t.operations.pause_transfer)} placement="top">
                    <button
                      type="button"
                      disabled={activeOperation.status === 'cancelling'}
                      onClick={() => onTogglePause(activeOperation.jobId)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-800 px-3 text-xs font-medium text-neutral-200 transition hover:bg-neutral-700 disabled:opacity-50"
                    >
                      {activeOperation.status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      {activeOperation.status === 'paused' ? (t.operations.resume) : (t.operations.pause)}
                    </button>
                  </Tooltip>
                  <Tooltip label={t.operations.cancel_current_operation} placement="top">
                    <button
                      type="button"
                      disabled={activeOperation.status === 'cancelling'}
                      onClick={() => onCancel(activeOperation.jobId)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rose-800/80 bg-rose-950/50 px-3 text-xs font-medium text-rose-200 transition hover:bg-rose-950/80 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t.operations.cancel}
                    </button>
                  </Tooltip>
                </div>
              </footer>
            </div>
          )}

          {passwordOperations.map((operation, index) => (
            <section key={operation.jobId} className="space-y-2 rounded-lg border border-amber-800/70 bg-amber-950/20 p-3" aria-label={t.operations.password_required}>
              <div className="text-sm font-medium text-neutral-100">{t.operations.enter_the_archive_password}</div>
              <div className="truncate font-mono text-xs text-neutral-400">{displayPath(operation.sourcePaths[0] ?? '')}</div>
              <p className="text-xs text-amber-200">{localizeOperationError(operation.error, language) ?? (t.operations.this_archive_is_password_protected)}</p>
              <form
                className="flex gap-2"
                onSubmit={event => {
                  event.preventDefault();
                  const password = passwordValues[operation.jobId] ?? '';
                  if (!password) return;
                  onSubmitPassword(operation.jobId, password);
                  setPasswordValues(previous => ({ ...previous, [operation.jobId]: '' }));
                }}
              >
                <div className="relative min-w-0 flex-1">
                  <input
                    ref={index === 0 ? passwordInputRef : undefined}
                    type={revealedPasswords[operation.jobId] ? 'text' : 'password'}
                    autoComplete="off"
                    value={passwordValues[operation.jobId] ?? ''}
                    onChange={event => setPasswordValues(previous => ({ ...previous, [operation.jobId]: event.target.value }))}
                    placeholder={t.operations.password}
                    aria-label={t.operations.archive_password}
                    className="w-full rounded-md border border-neutral-700 bg-neutral-950 py-2 pl-3 pr-9 text-sm text-neutral-100 outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    aria-label={revealedPasswords[operation.jobId] ? t.operations.hide_password : t.operations.show_password}
                    onClick={() => setRevealedPasswords(previous => ({ ...previous, [operation.jobId]: !previous[operation.jobId] }))}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 transition-colors hover:text-neutral-100"
                  >
                    {revealedPasswords[operation.jobId] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!(passwordValues[operation.jobId] ?? '')}
                  className="rounded-md bg-cyan-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t.operations.retry}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordValues(previous => ({ ...previous, [operation.jobId]: '' }));
                    onCancel(operation.jobId);
                  }}
                  className="rounded-md border border-neutral-700 px-3 py-2 text-xs text-neutral-300 transition hover:bg-neutral-800"
                >
                  {t.operations.cancel}
                </button>
              </form>
            </section>
          ))}

          {queuedOperations.length > 0 && (
            <section className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-950/40 p-3" aria-label={t.operations.queued_operations}>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  {t.operations.queue} ({queuedOperations.length})
                </h3>
                {onCancelAll && queuedOperations.length > 0 && (
                  <Tooltip label={t.operations.cancel_all_queued_operations} placement="top">
                    <button
                      type="button"
                      onClick={onCancelAll}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-400 transition-colors hover:text-rose-300"
                    >
                      <XCircle className="h-3 w-3" />
                      {t.operations.cancel_all}
                    </button>
                  </Tooltip>
                )}
              </div>
              <div className="space-y-1.5">
                {queuedOperations.map(operation => (
                  <div key={operation.jobId} className="flex items-center gap-2.5 rounded-lg border border-neutral-800/90 bg-neutral-900/60 px-3 py-2">
                    <span className="text-cyan-400">
                      {operation.kind === 'extract' || operation.kind === 'compress' ? (
                        <Archive className="h-4 w-4" />
                      ) : operation.kind === 'delete' || operation.kind === 'recycle' ? (
                        <Trash2 className="h-4 w-4" />
                      ) : operation.kind === 'restore' ? (
                        <RotateCcw className="h-4 w-4" />
                      ) : operation.kind === 'create' ? (
                        operation.archiveName === 'folder' ? <FolderPlus className="h-4 w-4" /> : <FilePlus2 className="h-4 w-4" />
                      ) : operation.kind === 'rename' ? (
                        <Pencil className="h-4 w-4" />
                      ) : operation.kind === 'attributes' ? (
                        <SlidersHorizontal className="h-4 w-4" />
                      ) : operation.kind === 'copy' ? (
                        <Copy className="h-4 w-4" />
                      ) : (
                        <MoveRight className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-neutral-200">
                        {operation.kind === 'compress'
                          ? sourceLabel(operation, language)
                          : operation.sourcePaths.length > 1
                            ? `${operation.sourcePaths.length} ${t.operations.items}`
                            : displayPath(operation.sourcePaths[0], language)}
                      </div>
                      <div className="truncate font-mono text-[11px] text-neutral-500">
                        {operation.targetPath
                          ? (t.operations.to_2) + displayPath(operation.targetPath, language)
                          : (t.operations.permanent_removal)}
                      </div>
                    </div>
                    {onNavigateTo && operation.targetPath && (
                      <Tooltip label={t.operations.open_destination_folder} placement="top">
                        <button
                          type="button"
                          aria-label={t.operations.open_destination_folder}
                          onClick={() => onNavigateTo(operation.targetPath)}
                          className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-cyan-300"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip label={t.operations.remove_from_queue} placement="top">
                      <button
                        type="button"
                        aria-label={t.operations.remove_from_queue}
                        onClick={() => onCancel(operation.jobId)}
                        className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                  </div>
                ))}
              </div>
            </section>
          )}

          {terminalOperations.length > 0 && (
            <section className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-950/40 p-3" aria-label={t.operations.recent_operations}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  {t.operations.activity_history} ({recentOperations.length === terminalOperations.length ? recentOperations.length : `${recentOperations.length}/${terminalOperations.length}`})
                </h3>
                {onRetryAll && retryAllRunning && retryAllProgress && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled
                      aria-busy="true"
                      className="inline-flex shrink-0 cursor-default items-center gap-1.5 rounded-md border border-amber-500/30 bg-neutral-950 px-2 py-1 text-[11px] font-medium text-amber-200/80 opacity-70"
                    >
                      <RotateCcw className="h-3.5 w-3.5 animate-spin" />
                      {t.operations.retrying_all_count
                        .replace('{completed}', String(retryAllProgress.completed))
                        .replace('{total}', String(retryAllProgress.total))}
                    </button>
                    {onCancelRetryAll && (
                      <button
                        type="button"
                        onClick={onCancelRetryAll}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-rose-500/50 hover:bg-neutral-800 hover:text-rose-200"
                      >
                        <X className="h-3.5 w-3.5" />
                        {t.operations.cancel_retry_all}
                      </button>
                    )}
                  </div>
                )}
                {onRetryAll && !retryAllRunning && retryableHistoryOperations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onRetryAll(retryableHistoryOperations)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-amber-500/50 hover:bg-neutral-800 hover:text-amber-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t.operations.retry_all_count.replace('{count}', String(retryableHistoryOperations.length))}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="search-field relative min-w-[140px] flex-1 rounded-md">
                  <Search className="search-icon pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="search"
                    value={historyQuery}
                    onChange={event => setHistoryQuery(event.target.value)}
                    placeholder={t.operations.search_history}
                    aria-label={t.operations.search_history}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full py-1.5 pl-8 pr-2 text-xs"
                  />
                  <span className="search-underline" aria-hidden="true" />
                </div>
                <select
                  value={historyStatusFilter}
                  onChange={event => setHistoryStatusFilter(event.target.value as HistoryStatusFilter)}
                  aria-label={t.operations.filter_by_status}
                  className="shrink-0 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-cyan-500"
                >
                  <option value="all">{t.operations.filter_all}</option>
                  <option value="completed">{t.operations.completed}</option>
                  <option value="failed">{t.operations.failed}</option>
                  <option value="partial">{t.operations.filter_partial}</option>
                  <option value="cancelled">{t.operations.cancelled}</option>
                </select>
                <select
                  value={historyKindFilter}
                  onChange={event => setHistoryKindFilter(event.target.value as HistoryKindFilter)}
                  aria-label={t.operations.filter_by_type}
                  className="shrink-0 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-cyan-500"
                >
                  <option value="all">{t.operations.filter_all}</option>
                  <option value="copy">{t.operations.filter_type_copy}</option>
                  <option value="move">{t.operations.filter_type_move}</option>
                  <option value="extract">{t.operations.filter_type_extract}</option>
                  <option value="compress">{t.operations.filter_type_compress}</option>
                  <option value="delete">{t.operations.filter_type_delete}</option>
                  <option value="recycle">{t.operations.filter_type_recycle}</option>
                  <option value="restore">{t.operations.filter_type_restore}</option>
                  <option value="create">{t.operations.filter_type_create}</option>
                  <option value="rename">{t.operations.filter_type_rename}</option>
                  <option value="attributes">{t.operations.filter_type_attributes}</option>
                </select>
                <select
                  value={historyDateFilter}
                  onChange={event => setHistoryDateFilter(event.target.value as OperationDateFilter)}
                  aria-label={t.operations.filter_by_date}
                  className="shrink-0 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200 outline-none focus:border-cyan-500"
                >
                  <option value="all">{t.operations.filter_date_all}</option>
                  <option value="hour">{t.operations.filter_date_hour}</option>
                  <option value="day">{t.operations.filter_date_day}</option>
                  <option value="week">{t.operations.filter_date_week}</option>
                  <option value="month">{t.operations.filter_date_month}</option>
                </select>
              </div>
              {recentOperations.length === 0 && (
                <p className="py-3 text-center text-xs text-neutral-500">{t.operations.no_matching_operations}</p>
              )}
              <div className="space-y-1.5">
                {recentOperations.map(operation => {
                  const isCompleted = operation.status === 'completed';
                  const isFailed = operation.status === 'failed';
                  const targetToNavigate = operation.kind === 'recycle'
                    ? '::recycle-bin::'
                    : operation.kind === 'compress' || operation.kind === 'create' || operation.kind === 'rename' || operation.kind === 'attributes'
                      ? (operation.resultPath || operation.targetPath)
                      : operation.kind === 'restore'
                        ? (operation.completedPaths?.[0] || operation.targetPath)
                        : operation.targetPath;
                  const relativeTime = formatRelativeTime(operation.finishedAt, language);
                  const duration = formatDuration(operation.startedAt, operation.finishedAt, t.operations.under_one_second);
                  const isExpandedFailures = expandedFailuresJobId === operation.jobId;

                  return (
                    <div
                      key={operation.jobId}
                      className={`rounded-lg border px-3 py-2 transition ${
                        isFailed
                          ? 'border-rose-900/50 bg-rose-950/15'
                          : 'border-neutral-800/80 bg-neutral-900/50 hover:bg-neutral-900/80'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className={`shrink-0 ${isCompleted ? 'text-emerald-400' : isFailed ? 'text-rose-400' : 'text-neutral-500'}`}>
                          {isCompleted ? (
                            <Check className="h-4 w-4" />
                          ) : isFailed ? (
                            <AlertCircle className="h-4 w-4" />
                          ) : (
                            <XCircle className="h-4 w-4" />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-medium text-neutral-200">
                              {operation.kind === 'compress'
                                ? operation.resultPath ?? sourceLabel(operation, language)
                                : operation.kind === 'rename' && operation.sourcePaths.length === 1 && operation.resultPath
                                  ? `${t.operations.renamed}: ${operation.sourcePaths[0].split(/[\\/]/).pop() ?? operation.sourcePaths[0]} → ${operation.resultPath.split(/[\\/]/).pop() ?? operation.resultPath}`
                                  : operation.kind === 'delete' || operation.kind === 'recycle' || operation.kind === 'restore' || operation.kind === 'create' || operation.kind === 'rename' || operation.kind === 'attributes'
                                    ? `${operationActionLabel(operation, language)}${operation.sourcePaths.length === 1 && operation.sourcePaths[0] && operation.sourcePaths[0] !== '::recycle-bin::' ? `: ${displayPath(operation.sourcePaths[0], language)}` : ''}`
                                    : operation.sourcePaths.length > 1
                                      ? `${operationActionLabel(operation, language)} (${operation.sourcePaths.length})`
                                      : `${operationActionLabel(operation, language)}: ${displayPath(operation.sourcePaths[0], language)}`}
                            </span>
                            {operation.totalBytes > 0 && (
                              <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                                ({formatFileSize(operation.totalBytes)})
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                            <span className={isFailed ? 'font-medium text-rose-300' : ''}>
                              {statusLabel(operation, language)}
                            </span>
                            {Boolean(operation.skipped || operation.replaced) && (
                              <span>{t.decisions.summary.replace('{done}', String(operation.completedPaths?.length ?? 0))
                                .replace('{skip}', String(operation.skipped ?? 0)).replace('{replace}', String(operation.replaced ?? 0))}</span>
                            )}
                            {relativeTime && <span>· {relativeTime}</span>}
                            {duration && <span>· {t.operations.durationLabel.replace('{duration}', duration)}</span>}
                            {operation.error && (
                              <span className="max-w-[280px] truncate font-mono text-[10px] text-rose-300/90">
                                : {localizeOperationError(operation.error, language)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {onNavigateTo && targetToNavigate && (
                            <Tooltip label={t.operations.open_destination_in_active_pane} placement="top">
                              <button
                                type="button"
                                aria-label={t.operations.open_destination_in_active_pane}
                                onClick={() => onNavigateTo(targetToNavigate)}
                                className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-cyan-300"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}

                          {onRetry && isRetryableHistoryOperation(operation) && (
                            <Tooltip label={t.operations.retry_this_operation} placement="top">
                              <button
                                type="button"
                                aria-label={t.operations.retry_this_operation}
                                onClick={() => onRetry(operation)}
                                className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-amber-300"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}

                          {operation.error && (
                            <Tooltip label={copiedErrorJobId === operation.jobId ? (t.operations.copied) : (t.operations.copy_error_details)} placement="top">
                              <button
                                type="button"
                                aria-label={copiedErrorJobId === operation.jobId ? t.operations.copied : t.operations.copy_error_details}
                                onClick={() => void copyErrorDetails(operation)}
                                className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-neutral-200"
                              >
                                {copiedErrorJobId === operation.jobId ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                              </button>
                            </Tooltip>
                          )}

                          {operation.failures && operation.failures.length > 0 && (
                            <Tooltip label={isExpandedFailures ? (t.operations.hide_failures) : (t.operations.view_detailed_failures)} placement="top">
                              <button
                                type="button"
                                aria-label={isExpandedFailures ? t.operations.hide_failures : t.operations.view_detailed_failures}
                                onClick={() => setExpandedFailuresJobId(prev => prev === operation.jobId ? null : operation.jobId)}
                                className="grid h-7 w-7 place-items-center rounded text-neutral-400 transition hover:bg-neutral-800 hover:text-rose-300"
                              >
                                {isExpandedFailures ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      </div>

                      {isExpandedFailures && operation.failures && operation.failures.length > 0 && (
                        <div className="mt-2.5 space-y-1 border-t border-rose-900/40 pl-6 pt-2 font-mono text-[11px]">
                          <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                            {t.operations.failed_items}
                          </div>
                          <div className="max-h-32 space-y-1 overflow-y-auto">
                            {operation.failures.map((failure, idx) => (
                              <div key={idx} className="flex items-start justify-between gap-2 text-neutral-300">
                                <span className="truncate">{displayPath(failure.path, language)}</span>
                                <span className="shrink-0 font-sans text-[10px] text-rose-400">{localizeOperationError(failure.error, language)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {!activeOperation && passwordOperations.length === 0 && queuedOperations.length === 0 && terminalOperations.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center text-neutral-500">
              <ListChecks className="mb-2 h-8 w-8 text-neutral-700" />
              <p className="text-sm">{t.operations.operation_history_is_empty}</p>
              <p className="mt-1 text-xs text-neutral-600">
                {t.operations.copy_move_and_archive_operations_will_ap}
              </p>
            </div>
          )}
        </div>
      </section>
    </aside>,
    document.body,
  );
}
