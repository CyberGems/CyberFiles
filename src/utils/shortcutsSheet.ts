/**
 * Single source for the in-app keyboard shortcuts sheet.
 *
 * Every entry points to a label under `shortcutsSheet.items` and every group
 * to a heading under `shortcutsSheet.groups` in the six shipped catalogs.
 * Chords starting with `@` resolve through `shortcutsSheet.keys`, so keys with
 * localized names (Space, Home/End, the context menu key) read naturally in
 * every language. The chords mirror the handlers in `src/App.tsx`,
 * `src/components/FilePane.tsx` and `src/components/WindowTitleBar.tsx`, and
 * the wiki shortcut table.
 */
export type ShortcutKeyName =
  | 'space'
  | 'letters'
  | 'arrows'
  | 'shiftArrows'
  | 'shiftHomeEnd'
  | 'menu'
  | 'delete'
  | 'shiftDelete';

export const SHORTCUTS_SHEET = [
  {
    id: 'window',
    entries: [
      { id: 'openSheet', chords: ['?'] },
      { id: 'moreMenu', chords: ['Alt+M'] },
      { id: 'settings', chords: ['Ctrl+,'] },
      { id: 'about', chords: ['F1'] },
      { id: 'closeLayer', chords: ['Esc'] },
      { id: 'windowGesture', chords: ['Win+↑', 'Win+↓'] },
      { id: 'quit', chords: ['Alt+F4'] },
    ],
  },
  {
    id: 'panes',
    entries: [
      { id: 'switchPane', chords: ['Tab'] },
      { id: 'parentFolder', chords: ['Backspace'] },
      { id: 'openItem', chords: ['Enter'] },
      { id: 'search', chords: ['Ctrl+F'] },
      { id: 'commandPalette', chords: ['Ctrl+K'] },
      { id: 'locations', chords: ['Ctrl+L'] },
      { id: 'operations', chords: ['Ctrl+J'] },
      { id: 'workspaceManager', chords: ['Alt+W'] },
      { id: 'layout', chords: ['Alt+1', 'Alt+2', 'Alt+3'] },
      { id: 'newTab', chords: ['Ctrl+T'] },
      { id: 'closeTab', chords: ['Ctrl+W'] },
    ],
  },
  {
    id: 'selection',
    entries: [
      { id: 'selectAll', chords: ['Ctrl+A'] },
      { id: 'toggleItem', chords: ['@space'] },
      { id: 'typeAhead', chords: ['@letters'] },
      { id: 'moveSelection', chords: ['@arrows'] },
      { id: 'extendSelection', chords: ['@shiftArrows'] },
      { id: 'selectRange', chords: ['@shiftHomeEnd'] },
      { id: 'contextMenu', chords: ['Shift+F10', '@menu'] },
    ],
  },
  {
    id: 'view',
    entries: [
      { id: 'preview', chords: ['F3'] },
      { id: 'viewModes', chords: ['Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4'] },
      { id: 'zoomPreview', chords: ['Ctrl+=', 'Ctrl+-'] },
      { id: 'hiddenItems', chords: ['Ctrl+H'] },
      { id: 'extensions', chords: ['Ctrl+E'] },
      { id: 'flatView', chords: ['Ctrl+B'] },
      { id: 'relativeGraphs', chords: ['Ctrl+G'] },
    ],
  },
  {
    id: 'files',
    entries: [
      { id: 'copy', chords: ['Ctrl+C'] },
      { id: 'cut', chords: ['Ctrl+X'] },
      { id: 'paste', chords: ['Ctrl+V'] },
      { id: 'copyToOther', chords: ['F5'] },
      { id: 'moveToOther', chords: ['F6'] },
      { id: 'rename', chords: ['F2'] },
      { id: 'copyPath', chords: ['Alt+C'] },
      { id: 'batchRename', chords: ['Ctrl+R'] },
      { id: 'attributes', chords: ['Ctrl+Enter'] },
      { id: 'properties', chords: ['Alt+Enter'] },
      { id: 'newFolder', chords: ['F7'] },
      { id: 'delete', chords: ['@delete', '@shiftDelete'] },
      { id: 'undo', chords: ['Ctrl+Z'] },
    ],
  },
  {
    id: 'global',
    entries: [
      { id: 'toggleWindow', chords: ['Alt+Shift+F'] },
    ],
  },
] as const;

export type ShortcutGroupId = (typeof SHORTCUTS_SHEET)[number]['id'];
export type ShortcutItemId =
  (typeof SHORTCUTS_SHEET)[number]['entries'][number]['id'];

export interface ShortcutSheetEntry {
  id: ShortcutItemId;
  label: string;
  chords: string[];
}

export interface ShortcutSheetGroup {
  id: ShortcutGroupId;
  label: string;
  entries: ShortcutSheetEntry[];
}

/** Folds accents and case so `Configuracion` finds `Configuración`. */
export function normalizeShortcutSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Unique whitespace-separated search tokens; an empty or blank query yields none. */
export function shortcutSearchTokens(query: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const token of normalizeShortcutSearch(query).split(' ')) {
    if (!token || seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

/** Every token must appear somewhere in the row's label, chords or group heading. */
export function matchesShortcutSearch(parts: readonly string[], query: string): boolean {
  const tokens = shortcutSearchTokens(query);
  if (tokens.length === 0) return true;
  const haystack = normalizeShortcutSearch(parts.join(' '));
  return tokens.every((token) => haystack.includes(token));
}

export function resolveShortcutChord(
  chord: string,
  keys: Record<ShortcutKeyName, string>,
): string {
  if (!chord.startsWith('@')) return chord;
  const keyName = chord.slice(1) as ShortcutKeyName;
  return keys[keyName] ?? keyName;
}

/** Resolves catalog labels and filters groups and rows for the active query. */
export function filterShortcutGroups(
  groups: readonly ShortcutSheetGroup[],
  query: string,
): ShortcutSheetGroup[] {
  if (shortcutSearchTokens(query).length === 0) return groups.map((group) => ({ ...group }));
  return groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter((entry) =>
        matchesShortcutSearch([group.label, entry.label, ...entry.chords], query),
      ),
    }))
    .filter((group) => group.entries.length > 0);
}
