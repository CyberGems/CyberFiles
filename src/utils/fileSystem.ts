import { BatchRenameRule, FileItem, FileType, SortField, SortOrder } from '../types';

export const PORTABLE_PATH_PREFIX = 'mtp:\\';

export function isPortablePath(path?: string | null): boolean {
  if (!path) return false;
  return getPortablePathSegments(path).length > 0;
}

export function getPortablePathSegments(path: string): string[] {
  const trimmed = path.trim();
  if (!trimmed) return [];
  const normalized = trimmed.replace(/\//g, '\\');
  if (!/^mtp:\\/i.test(normalized)) return [];
  const rest = normalized.slice(5).replace(/\\+$/, '');
  if (!rest) return [];
  const segments = rest.split('\\').filter(Boolean);
  if (segments.some(segment => segment === '.' || segment === '..')) return [];
  return segments;
}

export function getPortableDeviceRoot(path: string): string | null {
  const segments = getPortablePathSegments(path);
  return segments.length > 0 ? `${PORTABLE_PATH_PREFIX}${segments[0]}` : null;
}

export function isPortableDeviceRoot(path?: string | null): boolean {
  if (!path) return false;
  return getPortablePathSegments(path).length === 1;
}

export function isPortableStorageRoot(path?: string | null): boolean {
  if (!path) return false;
  return getPortablePathSegments(path).length === 2;
}

export function isPathOnUnavailablePortableDevice(path: string, availablePortableRoots: Set<string>): boolean {
  const root = getPortableDeviceRoot(path);
  return root !== null && !availablePortableRoots.has(root.toLowerCase());
}

/**
 * Windows path helpers live in one place so the UI and the future native
 * adapter use the same rules for roots, descendants and renames.
 */
export function normalizeWindowsPath(path: string): string {
  const trimmed = path.trim();
  if (/^mtp:[\\/]/i.test(trimmed)) {
    const segments = getPortablePathSegments(trimmed);
    if (segments.length > 0) {
      return `${PORTABLE_PATH_PREFIX}${segments.join('\\')}`;
    }
    const rest = trimmed.replace(/\//g, '\\').slice(5).replace(/\\+/g, '\\').replace(/\\+$/, '');
    return rest ? `${PORTABLE_PATH_PREFIX}${rest}` : PORTABLE_PATH_PREFIX;
  }
  const normalized = trimmed.replace(/\//g, '\\');
  const driveRoot = normalized.match(/^([a-zA-Z]:)\\*$/);
  if (driveRoot) return `${driveRoot[1]}\\`;
  if (normalized.startsWith('\\\\') && !normalized.startsWith('\\\\?\\')) {
    const rest = normalized.slice(2).replace(/\\+/g, '\\').replace(/\\+$/, '');
    return rest ? `\\\\${rest}` : '\\\\';
  }
  return normalized.replace(/\\+$/, '') || normalized;
}

export function isWindowsDriveRoot(path: string): boolean {
  return /^[a-zA-Z]:\\$/.test(normalizeWindowsPath(path));
}

/**
 * Canonical storage key for a folder path: normalized, trailing separators
 * removed and lowercased, so style lookups survive case and slash drift.
 */
export function normalizeFolderPathKey(path: string): string {
  return normalizeWindowsPath(path).replace(/[\\/]+$/, '').toLowerCase();
}

/**
 * The path a directory listing should be keyed by.
 *
 * The native backend resolves aliases (8.3 short names, junctions, mapped
 * drives) and reports the canonical root, which can differ from the spelling a
 * pane navigated to. Entries are grouped by their canonical parent, so a pane
 * left on the alias would show an empty folder. When the root differs, the
 * caller adopts `path` and keys everything by `key`.
 */
export function canonicalListingPath(
  requestedPath: string,
  listingRootPath: string | null | undefined,
): { path: string; key: string; changed: boolean } {
  const requestedKey = normalizeFolderPathKey(requestedPath);
  if (!listingRootPath) return { path: requestedPath, key: requestedKey, changed: false };
  const rootKey = normalizeFolderPathKey(listingRootPath);
  if (!rootKey || rootKey === requestedKey) return { path: requestedPath, key: requestedKey, changed: false };
  return { path: listingRootPath, key: rootKey, changed: true };
}

export function isUncPath(path: string): boolean {
  if (!path || path.startsWith('::')) return false;
  return /^\\\\[^\\?]+/.test(normalizeWindowsPath(path));
}

export function isUncServerRoot(path: string): boolean {
  if (!path || path.startsWith('::')) return false;
  return /^\\\\[^\\?]+$/.test(normalizeWindowsPath(path));
}

export function getUncHostRoot(path: string): string | null {
  if (!isUncPath(path)) return null;
  const normalized = normalizeWindowsPath(path);
  const parts = normalized.slice(2).split('\\').filter(Boolean);
  return parts.length > 0 ? `\\\\${parts[0]}` : null;
}

export function normalizeNetworkHostInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith('::') || /^mtp:/i.test(trimmed) || /^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('%')) {
    return null;
  }
  const cleaned = trimmed
    .replace(/\//g, '\\')
    .replace(/^\\+/, '')
    .replace(/\\+/g, '\\')
    .replace(/\\+$/, '');
  if (!cleaned) return null;
  const segments = cleaned.split('\\');
  const host = segments[0];
  if (!host || /[\s<>:"|?*\x00-\x1f]/.test(host)) {
    return null;
  }
  return `\\\\${cleaned}`;
}

export function normalizeDriveLetter(value: string): string {
  return value.trim().replace(/:.*$/, '').toUpperCase();
}

export function getPathDriveLetter(path: string): string | null {
  if (!path || path.startsWith('::')) return null;
  const match = normalizeWindowsPath(path).match(/^([A-Z]):/i);
  return match ? match[1].toUpperCase() : null;
}

export function isPathOnUnavailableDrive(path: string, availableLetters: Set<string>): boolean {
  const letter = getPathDriveLetter(path);
  return letter !== null && !availableLetters.has(letter);
}

const MEDIA_PREVIEW_FOLDER_NAMES = new Set([
  'picture', 'pictures', 'image', 'images', 'photo', 'photos', 'foto', 'fotos', 'imagen', 'imagenes', 'mis imagenes',
  'music', 'musica', 'my music', 'mi musica',
  'video', 'videos', 'my videos', 'mis videos',
]);

export function isMediaPreviewPath(path: string): boolean {
  const normalized = normalizeWindowsPath(path);
  const folderName = normalized.split('\\').filter(Boolean).pop() || '';
  const key = folderName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return MEDIA_PREVIEW_FOLDER_NAMES.has(key);
}

/* Real Pictures/Music/Videos known folders register their paths at runtime,
   so the media default view also covers folders the user renamed, which the
   name check alone cannot detect. */
let knownMediaFolderPaths = new Set<string>();

export function registerKnownMediaFolderPaths(paths: string[]): void {
  knownMediaFolderPaths = new Set(paths.map(normalizeFolderPathKey).filter(Boolean));
}

export function isMediaStylePath(path: string): boolean {
  return isMediaPreviewPath(path) || knownMediaFolderPaths.has(normalizeFolderPathKey(path));
}

export function isSameOrDescendantPath(candidatePath: string, rootPath: string): boolean {
  const candidate = normalizeWindowsPath(candidatePath).toLowerCase().replace(/\\$/, '');
  const root = normalizeWindowsPath(rootPath).toLowerCase().replace(/\\$/, '');
  return candidate === root || candidate.startsWith(`${root}\\`);
}

export function joinWindowsPath(parentPath: string, childName: string): string {
  return `${normalizeWindowsPath(parentPath).replace(/\\$/, '')}\\${childName}`;
}

export function rewritePathPrefix(path: string, oldRoot: string, newRoot: string): string {
  const normalizedPath = normalizeWindowsPath(path);
  const normalizedOldRoot = normalizeWindowsPath(oldRoot);
  if (normalizedPath.toLowerCase() === normalizedOldRoot.toLowerCase()) return normalizeWindowsPath(newRoot);

  const suffix = normalizedPath.slice(normalizedOldRoot.length).replace(/^\\+/, '');
  return suffix ? joinWindowsPath(newRoot, suffix) : normalizeWindowsPath(newRoot);
}

export function getRootItems(items: FileItem[], selectedIds: string[]): FileItem[] {
  const selected = items.filter(item => selectedIds.includes(item.id));
  return selected.filter(item =>
    !selected.some(other =>
      other.id !== item.id &&
      other.isFolder &&
      isSameOrDescendantPath(item.path, other.path)
    )
  );
}

export function getItemsInTree(items: FileItem[], rootPath: string): FileItem[] {
  return items.filter(item => isSameOrDescendantPath(item.path, rootPath));
}

const RESERVED_DEVICE_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

export function isValidFileName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  if (/[\\/:*?"<>|]/.test(trimmed)) return false;
  if (/[. ]$/.test(trimmed)) return false;
  // Mirror validate_child_name in src-tauri/src/main.rs: control characters, the 255
  // UTF-16 unit ceiling and the reserved device names are rejected by the backend too.
  if (/\p{Cc}/u.test(trimmed)) return false;
  if (trimmed.length > 255) return false;
  const deviceStem = trimmed.split('.')[0].trimEnd();
  if (RESERVED_DEVICE_NAMES.test(deviceStem)) return false;
  return true;
}

/* The Windows limit is 255 UTF-16 units per name. A disambiguation suffix is
   appended to the stem, so a name already at the limit has to give up as many
   characters as the suffix needs; otherwise the "free" name this returns is one
   isValidFileName rejects and the create/rename fails with a cryptic error. */
const MAX_FILE_NAME_LENGTH = 255;

export function getUniqueName(desiredName: string, existingNames: Iterable<string>): string {
  const normalizedNames = new Set(Array.from(existingNames, name => name.toLowerCase()));
  if (!normalizedNames.has(desiredName.toLowerCase())) return desiredName;

  const suffix = getFileNameSuffix(desiredName);
  const fullStem = suffix ? desiredName.slice(0, -suffix.length) : desiredName;
  /* Every candidate is built within the ceiling, including the first one: a
     255-unit stem plus " (1)" would otherwise be the name this returns, and
     isValidFileName rejects it. */
  const candidateFor = (index: number) => {
    const marker = ` (${index})`;
    const room = MAX_FILE_NAME_LENGTH - suffix.length - marker.length;
    return `${room > 0 ? fullStem.slice(0, room) : ''}${marker}${suffix}`;
  };
  let index = 1;
  let candidate = candidateFor(index);
  while (normalizedNames.has(candidate.toLowerCase())) {
    index += 1;
    candidate = candidateFor(index);
  }
  return candidate;
}

export function formatFileSize(bytes: number): string {
  /* A negative or NaN total used to index `sizes` with -1 and render "512
     undefined" in the status bar; a positive value below 1 does the same
     because log(0.5) is negative. Sizes are non-negative integers on disk, so
     the index is clamped and anything invalid collapses to zero. */
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
  const i = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1));
  const val = parseFloat((bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1));
  return `${val} ${sizes[i]}`;
}

/* Timestamps reach the sorter as `YYYY-MM-DD HH:mm` strings, but not always
   zero-padded: App.tsx writes `now.slice(0, 16)` for rows it creates, which
   yields `2026-9-22 10:00`, and a string comparison then sorts October before
   September. `Date.parse` rejects those unpadded ISO-like values, so the parts
   are read explicitly and fed to the Date constructor as local time. */
const LOCAL_DATE_TIME_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/;

function modifiedTimeValue(item: FileItem): number {
  if (typeof item.modifiedAtMs === 'number' && Number.isFinite(item.modifiedAtMs)) return item.modifiedAtMs;
  if (!item.modifiedDate) return 0;
  const match = LOCAL_DATE_TIME_RE.exec(item.modifiedDate.trim());
  if (!match) {
    const fallback = Date.parse(item.modifiedDate);
    return Number.isFinite(fallback) ? fallback : 0;
  }
  const [, year, month, day, hour, minute] = match;
  const value = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour ?? 0),
    Number(minute ?? 0),
  ).getTime();
  return Number.isFinite(value) ? value : 0;
}

function getFileNameSuffix(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  return dotIndex > 0 && dotIndex < filename.length - 1 ? filename.slice(dotIndex) : '';
}

const KNOWN_FILE_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'jpe', 'jfif', 'png', 'apng', 'gif', 'webp', 'svg', 'bmp', 'ico', 'cur',
  'avif', 'heic', 'heif', 'tif', 'tiff',
  'rs', 'ts', 'tsx', 'js', 'jsx', 'json', 'jsonl', 'toml', 'html', 'htm', 'xml', 'css', 'py', 'cpp', 'c', 'h', 'cs', 'sql', 'yaml', 'yml', 'csv',
  'txt', 'md', 'markdown', 'log', 'ini', 'cfg', 'env', 'properties', 'sh', 'java', 'go', 'rb', 'php',
  'mp3', 'wav', 'flac', 'ogg', 'aac', 'm4a', 'opus', 'wma', 'aif', 'aiff', 'alac', 'ape',
  'mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'mpeg', 'mpg', 'm4v', 'flv', '3gp', 'ogv',
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'zst', 'cab',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'epub', 'rtf',
  'exe', 'msi', 'bat', 'cmd', 'ps1', 'bin', 'dat', 'iso', 'sys', 'dll',
]);

function isValidIsoDateSegment(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1];
}

export function getFileExtension(filename: string): string {
  const parts = filename.split('.');
  if (parts.length > 1 && parts[0] !== '') {
    const finalPart = parts[parts.length - 1].toLowerCase();
    if (isValidIsoDateSegment(finalPart)) {
      const precedingPart = parts[parts.length - 2].toLowerCase();
      return KNOWN_FILE_EXTENSIONS.has(precedingPart) ? precedingPart : '';
    }
    return finalPart;
  }
  return '';
}

export function detectFileType(name: string, isFolder: boolean): FileType {
  if (isFolder) return 'folder';
  const ext = getFileExtension(name);

  switch (ext) {
    case 'jpg':
    case 'jpeg':
    case 'jpe':
    case 'jfif':
    case 'png':
    case 'apng':
    case 'gif':
    case 'webp':
    case 'svg':
    case 'bmp':
    case 'ico':
    case 'cur':
    case 'avif':
    case 'heic':
    case 'heif':
    case 'tif':
    case 'tiff':
      return 'image';
    case 'rs':
    case 'ts':
    case 'tsx':
    case 'js':
    case 'jsx':
    case 'json':
    case 'jsonl':
    case 'toml':
    case 'html':
    case 'htm':
    case 'xml':
    case 'css':
    case 'py':
    case 'cpp':
    case 'c':
    case 'h':
    case 'cs':
    case 'sql':
    case 'yaml':
    case 'yml':
      return 'code';
    case 'csv':
    case 'txt':
    case 'md':
    case 'markdown':
    case 'log':
    case 'ini':
    case 'cfg':
    case 'env':
    case 'properties':
    case 'sh':
    case 'java':
    case 'go':
    case 'rb':
    case 'php':
      return 'text';
    case 'mp3':
    case 'wav':
    case 'flac':
    case 'ogg':
    case 'aac':
    case 'm4a':
    case 'opus':
    case 'wma':
    case 'aif':
    case 'aiff':
    case 'alac':
    case 'ape':
      return 'audio';
    case 'mp4':
    case 'mkv':
    case 'mov':
    case 'avi':
    case 'webm':
    case 'wmv':
    case 'mpeg':
    case 'mpg':
    case 'm4v':
    case 'flv':
    case '3gp':
    case 'ogv':
      return 'video';
    case 'zip':
    case 'rar':
    case '7z':
    case 'tar':
    case 'gz':
    case 'bz2':
    case 'xz':
    case 'zst':
    case 'cab':
      return 'archive';
    case 'pdf':
    case 'doc':
    case 'docx':
    case 'xls':
    case 'xlsx':
    case 'ppt':
    case 'pptx':
    case 'odt':
    case 'ods':
    case 'odp':
    case 'epub':
    case 'rtf':
      return 'document';
    case 'exe':
    case 'msi':
    case 'bat':
    case 'cmd':
    case 'ps1':
      return 'executable';
    case 'bin':
    case 'dat':
    case 'iso':
    case 'sys':
    case 'dll':
      return 'binary';
    default:
      return 'unknown';
  }
}

const TEXT_PREVIEW_EXTENSIONS = new Set([
  'bat', 'c', 'cfg', 'cmd', 'cpp', 'css', 'csv', 'env', 'go', 'h', 'htm', 'html', 'ini', 'java',
  'js', 'jsx', 'json', 'jsonl', 'log', 'md', 'markdown', 'php', 'properties', 'ps1', 'py', 'rb',
  'rs', 'sh', 'sql', 'toml', 'ts', 'tsx', 'txt', 'xml', 'yaml', 'yml',
]);

const TEXT_PREVIEW_FILENAMES = new Set([
  '.editorconfig', '.env', '.gitattributes', '.gitignore', '.npmrc', 'dockerfile', 'license',
  'makefile', 'readme',
]);

export function isTextPreviewableFile(item: Pick<FileItem, 'name' | 'extension'>): boolean {
  const extension = (item.extension || getFileExtension(item.name)).toLowerCase();
  const filename = item.name.toLowerCase();
  return TEXT_PREVIEW_EXTENSIONS.has(extension) || TEXT_PREVIEW_FILENAMES.has(filename) || filename.startsWith('.env.');
}

export function getParentPath(currentPath: string): string {
  // Handle Windows paths: "C:\Users\Cali\Documents" -> "C:\Users\Cali"
  const normalizedPath = normalizeWindowsPath(currentPath);
  if (isPortablePath(normalizedPath)) {
    const segments = getPortablePathSegments(normalizedPath);
    if (segments.length <= 1) return `${PORTABLE_PATH_PREFIX}${segments[0] ?? ''}`;
    segments.pop();
    return `${PORTABLE_PATH_PREFIX}${segments.join('\\')}`;
  }
  if (/^[a-zA-Z]:\\?$/.test(normalizedPath)) return `${normalizedPath.slice(0, 2)}\\`;

  if (isUncPath(normalizedPath)) {
    const uncParts = normalizedPath.slice(2).split('\\').filter(Boolean);
    if (uncParts.length <= 1) {
      return uncParts.length === 1 ? `\\\\${uncParts[0]}` : normalizedPath;
    }
    uncParts.pop();
    return `\\\\${uncParts.join('\\')}`;
  }

  const normalized = normalizedPath.replace(/\\+$/, '');
  const parts = normalized.split(/\\|\//);
  if (parts.length <= 1) return normalized;
  if (parts.length === 2 && /^[a-zA-Z]:$/.test(parts[0])) return `${parts[0]}\\`;
  parts.pop();
  return parts.join('\\');
}

export function getChildItems(allFiles: FileItem[], folderPath: string): FileItem[] {
  const normFolder = normalizeWindowsPath(folderPath).replace(/\\+$/, '').toLowerCase();

  return allFiles.filter(item => {
    // If the path equals folderPath, don't include itself
    if (item.path.toLowerCase() === normFolder) return false;

    // Find parent of item
    const itemParent = getParentPath(item.path).toLowerCase();
    return itemParent === normFolder;
  });
}

export function sortFiles(items: FileItem[], field: SortField, order: SortOrder): FileItem[] {
  return [...items].sort((a, b) => {
    // Folders always first unless sorting specifically, but standard is folders on top
    if (a.isFolder && !b.isFolder) return -1;
    if (!a.isFolder && b.isFolder) return 1;

    let compare = 0;
    switch (field) {
      case 'name':
        compare = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        break;
      case 'size':
        compare = a.size - b.size;
        break;
      case 'type':
        compare = a.type.localeCompare(b.type)
          || a.extension.localeCompare(b.extension, undefined, { numeric: true, sensitivity: 'base' })
          || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        break;
      case 'modifiedDate':
        compare = modifiedTimeValue(a) - modifiedTimeValue(b);
        break;
      case 'createdDate':
        compare = ((a.createdAtMs ?? Date.parse(a.createdDate ?? '')) || 0) - ((b.createdAtMs ?? Date.parse(b.createdDate ?? '')) || 0);
        break;
      case 'extension':
        compare = a.extension.localeCompare(b.extension);
        break;
      case 'attributes':
        compare = (a.attributes ?? '').localeCompare(b.attributes ?? '')
          || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        break;
      case 'lastOpened':
        compare = (a.lastOpenedAtMs ?? 0) - (b.lastOpenedAtMs ?? 0);
        break;
      default:
        compare = a.name.localeCompare(b.name);
    }

    return order === 'asc' ? compare : -compare;
  });
}

export function applyBatchRenamePreview(items: FileItem[], rule: BatchRenameRule): { original: string; renamed: string; id: string }[] {
  return items.map((item, index) => {
    const ext = item.isFolder ? '' : getFileNameSuffix(item.name);
    const baseName = item.isFolder ? item.name : (ext ? item.name.slice(0, -ext.length) : item.name);
    let newBaseName = baseName;
    let newExt = ext;

    if (rule.mode === 'replace') {
      if (rule.findText) {
        if (rule.useRegex) {
          try {
            const rx = new RegExp(rule.findText, 'g');
            newBaseName = baseName.replace(rx, rule.replaceText);
          } catch {
            newBaseName = baseName;
          }
        } else {
          newBaseName = baseName.replaceAll(rule.findText, rule.replaceText);
        }
      }
    } else if (rule.mode === 'prefix_suffix') {
      newBaseName = `${rule.prefix}${baseName}${rule.suffix}`;
    } else if (rule.mode === 'numbering') {
      const num = rule.startNumber + index * rule.numberStep;
      const padded = String(num).padStart(rule.paddingDigits, '0');
      newBaseName = `${rule.prefix}${baseName}_${padded}${rule.suffix}`;
    } else if (rule.mode === 'case') {
      switch (rule.caseType) {
        case 'lowercase':
          newBaseName = baseName.toLowerCase();
          break;
        case 'uppercase':
          newBaseName = baseName.toUpperCase();
          break;
        case 'titlecase':
          newBaseName = baseName.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
          break;
        case 'kebab':
          newBaseName = baseName.replace(/\s+/g, '-').toLowerCase();
          break;
        case 'camel':
          newBaseName = baseName
            .replace(/(?:^\w|[A-Z]|\b\w)/g, (word, idx) => idx === 0 ? word.toLowerCase() : word.toUpperCase())
            .replace(/\s+/g, '');
          break;
      }
      if (rule.applyToExtension) {
        newExt = rule.caseType === 'uppercase' ? ext.toUpperCase() : ext.toLowerCase();
      }
    }

    return {
      id: item.id,
      original: item.name,
      renamed: `${newBaseName}${newExt}`,
    };
  });
}
