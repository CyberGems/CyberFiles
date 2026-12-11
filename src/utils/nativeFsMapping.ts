/**
 * Decisions `nativeFileSystem.ts` makes before and after `invoke`.
 *
 * Almost everything in that module is a thin Tauri call. What is not thin is
 * the translation between the shapes Rust returns and the `FileItem` the
 * listing renders, plus the two path rewrites the Shell needs. Those live here
 * so they can be tested without a desktop window: a wrong attribute string or
 * a missing recycle-bin id breaks a feature in the UI and nothing else would
 * catch it.
 */
import { NETWORK_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH, type FileItem } from '../types';
import { detectFileType, getFileExtension } from './fileSystem';
import { formatLocalDateTime } from './dateTime';

/** One row as Rust's directory listing returns it. */
export interface NativeFolderEntry {
  name: string;
  path: string;
  isFolder: boolean;
  isHidden: boolean;
  isReadOnly?: boolean;
  isSystem?: boolean;
  size: number;
  modifiedMs: number | null;
  createdMs: number | null;
}

/** One row as Rust's recycle bin listing returns it. */
export interface NativeRecycleBinEntry {
  id: string;
  name: string;
  originalPath: string | null;
  isFolder: boolean;
  size: number;
  deletedAtMs: number | null;
}

/**
 * The attribute column: `R` for read-only, `H` for hidden, `S` for system, in
 * that order, and an empty string when the file has none.
 *
 * Order matters because the file pane colours and filters on individual
 * letters, not on set membership.
 */
export function formatAttributes(entry: { isReadOnly?: boolean; isHidden?: boolean; isSystem?: boolean }): string {
  return `${entry.isReadOnly ? 'R' : ''}${entry.isHidden ? 'H' : ''}${entry.isSystem ? 'S' : ''}`;
}

/**
 * Translates a directory listing into `FileItem[]`.
 *
 * The id is derived from the lowercased path rather than an index so that a
 * refresh keeps the selection: two listings of the same folder differ only in
 * the contents, not in the identity of the rows that survived.
 */
export function mapNativeEntries(entries: NativeFolderEntry[]): FileItem[] {
  return entries.map(entry => ({
    id: `native-${encodeURIComponent(entry.path.toLowerCase())}`,
    name: entry.name,
    path: entry.path,
    isFolder: entry.isFolder,
    attributes: formatAttributes(entry),
    type: detectFileType(entry.name, entry.isFolder),
    size: entry.size,
    modifiedDate: formatLocalDateTime(entry.modifiedMs),
    createdDate: formatLocalDateTime(entry.createdMs),
    modifiedAtMs: entry.modifiedMs ?? undefined,
    createdAtMs: entry.createdMs ?? undefined,
    extension: entry.isFolder ? '' : getFileExtension(entry.name),
  }));
}

/**
 * Translates the recycle bin into `FileItem[]`.
 *
 * The id comes from the shell's own recycle id, not from the path: the path is
 * where the file used to live, it is often empty for a deleted folder, and it
 * is not unique once two deleted files shared a location.
 */
export function mapRecycleBinEntries(entries: NativeRecycleBinEntry[]): FileItem[] {
  return entries.map(entry => ({
    id: `recycle-bin-${encodeURIComponent(entry.id.toLowerCase())}`,
    name: entry.name,
    path: entry.originalPath ?? '',
    originalPath: entry.originalPath ?? undefined,
    recycleBinId: entry.id,
    isFolder: entry.isFolder,
    type: detectFileType(entry.name, entry.isFolder),
    size: entry.size,
    modifiedDate: formatLocalDateTime(entry.deletedAtMs),
    modifiedAtMs: entry.deletedAtMs ?? undefined,
    extension: entry.isFolder ? '' : getFileExtension(entry.name),
  }));
}

/**
 * CyberFiles' virtual locations have Shell namespace equivalents, so their rows
 * can hand Explorer's own context menu too. Recents stays out: CyberFiles
 * tracks files it opened itself, not the Windows Recent shell folder.
 */
const VIRTUAL_SHELL_PARSING_NAMES: Record<string, string> = {
  [SYSTEM_HOME_PATH]: '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
  [NETWORK_PATH]: '::{F02C1A0D-BD21-4E75-9E85-5BCB4F52F3BE}',
  [RECYCLE_BIN_PATH]: '::{645FF040-5081-101B-9F08-00AA002F954E}',
};

/**
 * Rewrites the paths a Shell menu call needs: virtual locations become their
 * namespace parsing name, real paths pass through untouched.
 */
export function shellPathsFor(paths: string[]): string[] {
  return paths.map(path => VIRTUAL_SHELL_PARSING_NAMES[path] ?? path);
}

/**
 * Rounds the physical screen coordinates the Shell menu is anchored to.
 *
 * A pointer event reports sub-pixel values; the Shell API takes integers, and
 * a fractional anchor can put the menu one pixel off the cursor.
 */
export function shellMenuPoint(x: number, y: number): { x: number; y: number } {
  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * Anything that is not a folder or a file is `other`, so a new Rust kind cannot
 * make the address bar open something it does not understand.
 */
export function normalizeAddressTargetKind(kind: unknown): 'folder' | 'file' | 'other' {
  return kind === 'folder' || kind === 'file' ? kind : 'other';
}

/**
 * The command and arguments a transfer sends.
 *
 * Copy and move are two Rust commands with the same argument names, and the
 * frontend picks between them from a boolean. The argument keys are camelCase
 * because Tauri renames the Rust parameters: a key here that does not match
 * arrives as a missing argument on the Rust side, and the command fails with a
 * deserialization error that names no field in particular.
 *
 * Pure and exported so the choice can be tested without a desktop window.
 */
export function transferInvocation(
  paths: string[],
  targetPath: string,
  jobId: string,
  moveItems: boolean,
  preserveNames = false,
): { command: 'start_move_operation' | 'start_copy_operation'; args: Record<string, unknown> } {
  return {
    command: moveItems ? 'start_move_operation' : 'start_copy_operation',
    args: { paths, targetPath, jobId, preserveNames },
  };
}

/**
 * The arguments a Shell menu call sends to Rust.
 *
 * `x` and `y` are the rounded point; `paths` is already translated for virtual
 * locations by `shellPathsFor`. Kept next to `shellMenuPoint` so the two halves
 * that build this payload have one home.
 */
export function shellMenuInvocation(paths: string[], x: number, y: number): { paths: string[]; x: number; y: number } {
  return { paths: shellPathsFor(paths), ...shellMenuPoint(x, y) };
}
