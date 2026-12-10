import type { FileItem, FileType } from '../types';
import { detectFileType, getFileExtension } from './fileSystem';

/* What "recent" means here: files the user actually opened or previewed inside CyberFiles.
   The old recent tab only stamped files from folders that were already loaded, which made it a
   placeholder; this registry is a real, persisted access log. */

export interface RecentEntry {
  path: string;
  name: string;
  size: number;
  modifiedAtMs?: number;
  modifiedDate: string;
  type: FileType;
  extension: string;
  openedAtMs: number;
}

const STORAGE_KEY = 'cyberfiles_recent_files_v1';
const MAX_ENTRIES = 500;

const VALID_FILE_TYPES: ReadonlySet<string> = new Set(['folder', 'image', 'code', 'text', 'audio', 'video', 'archive', 'document', 'executable', 'binary', 'unknown']);

function safeFileType(name: string, candidate: unknown): FileType {
  return typeof candidate === 'string' && VALID_FILE_TYPES.has(candidate) ? (candidate as FileType) : detectFileType(name, false);
}

/* Comparison key for a path: separator-insensitive and case-insensitive.

   `replace(/\//g, '\\')` keeps the string length, so an index found in the key
   is also an index in the original path. That matters for renames, which need
   to rewrite a prefix while keeping the rest of the path untouched. Comparing
   raw strings instead made `C:/Docs` and `C:\Docs` two different files. */
function pathKey(path: string): string {
  return path.replace(/\//g, '\\').toLowerCase();
}

function sanitizeEntries(value: unknown): RecentEntry[] {
  if (!Array.isArray(value)) return [];
  const byPath = new Map<string, RecentEntry>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Partial<RecentEntry>;
    if (typeof entry.path !== 'string' || typeof entry.name !== 'string' || typeof entry.openedAtMs !== 'number') continue;
    if (!Number.isFinite(entry.openedAtMs)) continue;
    const previous = byPath.get(pathKey(entry.path));
    // One row per file: the latest opening wins.
    if (previous && previous.openedAtMs >= entry.openedAtMs) continue;
    byPath.set(pathKey(entry.path), {
      path: entry.path,
      name: entry.name,
      size: typeof entry.size === 'number' ? entry.size : 0,
      modifiedAtMs: typeof entry.modifiedAtMs === 'number' ? entry.modifiedAtMs : undefined,
      modifiedDate: typeof entry.modifiedDate === 'string' ? entry.modifiedDate : '',
      type: safeFileType(entry.name, entry.type),
      extension: typeof entry.extension === 'string' ? entry.extension : getFileExtension(entry.name),
      openedAtMs: entry.openedAtMs,
    });
  }
  return [...byPath.values()]
    .sort((left, right) => right.openedAtMs - left.openedAtMs)
    .slice(0, MAX_ENTRIES);
}

function loadEntries(): RecentEntry[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return sanitizeEntries(saved);
  } catch {
    return [];
  }
}

function saveEntries(entries: RecentEntry[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // A full or blocked storage keeps the session list in memory only.
  }
}

export function entryFromFile(item: FileItem, openedAtMs = Date.now()): RecentEntry {
  return {
    path: item.path,
    name: item.name,
    size: item.size,
    modifiedAtMs: item.modifiedAtMs,
    modifiedDate: item.modifiedDate,
    type: item.type,
    extension: item.extension,
    openedAtMs,
  };
}

export function recordRecentEntry(entries: RecentEntry[], item: FileItem, openedAtMs = Date.now()): RecentEntry[] {
  const key = pathKey(item.path);
  const next = entries.filter(entry => pathKey(entry.path) !== key);
  next.unshift(entryFromFile(item, openedAtMs));
  return sanitizeEntries(next);
}

export function removeRecentEntry(entries: RecentEntry[], path: string): RecentEntry[] {
  const key = pathKey(path);
  return entries.filter(entry => pathKey(entry.path) !== key);
}

export function renameRecentEntries(entries: RecentEntry[], oldPath: string, newPath: string, newName?: string): RecentEntry[] {
  const key = pathKey(oldPath).replace(/\\$/, '');
  return entries.map(entry => {
    const entryKey = pathKey(entry.path).replace(/\\$/, '');
    const isSame = entryKey === key;
    // A rename of `C:\Docs` must not touch `C:\Docs2`: only a real separator
    // makes the entry a descendant.
    const isInside = entryKey.startsWith(`${key}\\`);
    if (!isSame && !isInside) return entry;
    if (isSame) {
      return { ...entry, path: newPath, name: newName ?? newPath.split(/[\\/]/).filter(Boolean).pop() ?? entry.name };
    }
    // `pathKey` keeps the length, so the suffix is taken from the original
    // path and keeps its separators and casing.
    return { ...entry, path: `${newPath}${entry.path.slice(key.length)}` };
  });
}

export function pruneRecentEntries(entries: RecentEntry[], isAlive: (path: string) => boolean): RecentEntry[] {
  return entries.filter(entry => isAlive(entry.path));
}

export function toRecentFileItem(entry: RecentEntry): FileItem {
  return {
    // Path-based id: stable across re-sorts, re-renders and separator drift,
    // so selection survives all three.
    id: `recent:${pathKey(entry.path)}`,
    name: entry.name,
    path: entry.path,
    isFolder: false,
    type: entry.type,
    size: entry.size,
    modifiedDate: entry.modifiedDate,
    modifiedAtMs: entry.modifiedAtMs,
    extension: entry.extension,
    lastOpenedAtMs: entry.openedAtMs,
  };
}

export const recentFileActions = { loadEntries, saveEntries };
