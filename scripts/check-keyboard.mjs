#!/usr/bin/env node
/**
 * Static layer of the Keyboard Everywhere pilot (see ../SUITE-KEYBOARD.md).
 *
 * This is an inventory and drift guard, not behavioral evidence: it proves
 * the documented local shortcuts still exist at their dispatch sites in the
 * global handler (src/App.tsx), that no new two-modifier local chord sneaks
 * in beyond the justified exemptions below, that the Rust global-shortcut
 * registration wiring is present, and that the create/palette dialogs keep
 * their focus and Escape handling. Behavior (focus, traps, restore, disk
 * outcomes) is exercised against the real app in tests/e2e/keyboard.e2e.mjs.
 *
 * Suite scope rule: local shortcuts use one modifier; two modifiers are
 * reserved for system-wide hotkeys. The two former exceptions were removed
 * (CF-KB-001): the Ctrl+Shift+O operations-center alias is gone (Ctrl+J
 * toggles it), and copy path moved from Ctrl+Shift+C to Alt+C.
 *
 * Usage: node scripts/check-keyboard.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const appSource = read('src/App.tsx');
const mainRs = read('src-tauri/src/main.rs');

const problems = [];

// Documented local shortcuts, anchored to exact dispatch fragments in the
// global handler. If a handler is refactored, update its anchor here in the
// same change; a missing anchor means the shortcut moved or disappeared.
const LOCAL_SHORTCUTS = [
  { chord: 'Alt+F4', scope: 'quit', anchors: ["(e.key === 'F4' || e.code === 'F4')"] },
  { chord: 'Ctrl+K', scope: 'command palette toggle', anchors: ["e.key.toLowerCase() === 'k'"] },
  { chord: 'Ctrl+J', scope: 'operations center toggle', anchors: ["e.code === 'KeyJ'"] },
  { chord: 'Tab', scope: 'switch active pane', anchors: ["setActivePane(prev => (prev === 'left' ? 'right' : 'left'))"] },
  { chord: 'Ctrl+A', scope: 'select all visible', anchors: ['handleSelectAllVisible()'] },
  { chord: 'Ctrl+C', scope: 'copy files', anchors: ['handleFileClipboard(undefined, false)'] },
  { chord: 'Alt+C', scope: 'copy path (selection or current folder)', anchors: ['handleCopyPath()'] },
  { chord: 'Ctrl+X', scope: 'cut files', anchors: ['handleFileClipboard(undefined, true)'] },
  { chord: 'Ctrl+V', scope: 'paste files', anchors: ['handlePasteFiles(activePane)'] },
  { chord: 'F5', scope: 'copy to opposite pane', anchors: ['handleCopySelected()'] },
  { chord: 'F6', scope: 'move to opposite pane', anchors: ['handleMoveSelected()'] },
  { chord: 'F2', scope: 'inline rename', anchors: ['handleRenameSelected()'] },
  { chord: 'Alt+Enter', scope: 'Windows properties', anchors: ['handleOpenWindowsProperties(targetItem)'] },
  { chord: 'Ctrl+Enter', scope: 'attributes modal', anchors: ['openAttributesModal()'] },
  { chord: 'Ctrl+R', scope: 'batch rename', anchors: ['setIsBatchRenameOpen(true)'] },
  { chord: 'Ctrl+F', scope: 'instant search', anchors: ['setIsSearchOpen(true)'] },
  { chord: 'F3', scope: 'preview toggle', anchors: ['setPreviewOpen(prev => !prev)'] },
  { chord: 'F7', scope: 'new folder', anchors: ['handleNewFolder()'] },
  { chord: 'F1', scope: 'about', anchors: ['setIsAboutOpen(true)'] },
  { chord: 'Delete', scope: 'delete selected (Shift = permanent)', anchors: ['handleDeleteSelected(undefined, { permanently: e.shiftKey })'] },
  { chord: 'Backspace', scope: 'navigate up', anchors: ['handleNavigateUp()'] },
  { chord: 'Ctrl+T', scope: 'new tab', anchors: ['handleAddTab(activePane)'] },
  { chord: 'Ctrl+W', scope: 'close tab', anchors: ['handleCloseTab(activePane, activeTabIndex)'] },
  { chord: 'Ctrl+Z', scope: 'undo', anchors: ['handleUndoAction(activeItem.id)'] },
  { chord: 'Ctrl+H', scope: 'show hidden files', anchors: ['setShowHiddenFiles(prev => !prev)'] },
  { chord: 'Ctrl+E', scope: 'show extensions', anchors: ['setShowFileExtensions(prev => !prev)'] },
  { chord: 'Ctrl+B', scope: 'flat view', anchors: ['setIsFlatViewConfirmOpen(true)', 'flatView: !tab.flatView'] },
  { chord: 'Ctrl+1..4', scope: 'view modes', anchors: ['handleViewModeChange(mode)'] },
  { chord: 'Ctrl+G', scope: 'relative graphs', anchors: ['setRelativeGraphsEnabled(prev => !prev)'] },
  { chord: 'Ctrl+L', scope: 'locations panel', anchors: ['setSidebarOpen(prev => !prev)'] },
  { chord: 'Alt+1..3', scope: 'layout modes', anchors: ['setLayout(nextLayout)'] },
  { chord: 'Alt+W', scope: 'workspace manager', anchors: ['setIsWorkspaceManagerOpen(true)'] },
  { chord: 'Ctrl+,', scope: 'settings', anchors: ['setIsSettingsOpen(true)'] },
];

for (const shortcut of LOCAL_SHORTCUTS) {
  for (const anchor of shortcut.anchors) {
    if (!appSource.includes(anchor)) {
      problems.push(`${shortcut.chord} (${shortcut.scope}): missing dispatch anchor ${JSON.stringify(anchor)} in src/App.tsx`);
    }
  }
}

// Same-line two-modifier scan (negated guards stripped): the handlers in
// this codebase write chord conditions on one line. Multi-line conditions
// evade this scan, which is a known limitation, not a proof.
const EXEMPTIONS = [
  {
    file: 'FilePane.tsx',
    snippet: 'if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;',
    reason: 'early-return guard, not a binding',
  },
  {
    file: 'FilePane.tsx',
    snippet: 'if (suppressFileClickRef.current || !singleClickOpens || event.ctrlKey || event.metaKey || event.shiftKey || item.recycleBinId) return;',
    reason: 'click guard, not a binding',
  },
  {
    file: 'FilePane.tsx',
    snippet: "if (!mouseGesturesEnabled || event.pointerType !== 'mouse' || event.button !== 2 || event.ctrlKey || event.metaKey || event.shiftKey) return;",
    reason: 'pointer guard, not a binding',
  },
  {
    file: 'externalDrop.ts',
    snippet: 'modifiers: { ctrlKey: boolean; shiftKey: boolean }',
    reason: 'drag-and-drop modifier data type, not a keyboard handler',
  },
  {
    file: 'externalDrop.ts',
    snippet: "if (modifiers.ctrlKey && !modifiers.shiftKey) return 'copy';",
    reason: 'drag-and-drop modifier logic, not a keyboard handler',
  },
  {
    file: 'externalDrop.ts',
    snippet: "if (modifiers.shiftKey && !modifiers.ctrlKey) return 'move';",
    reason: 'drag-and-drop modifier logic, not a keyboard handler',
  },
];

const sourceFiles = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) sourceFiles.push(full);
  }
};
walk(path.join(root, 'src'));

for (const file of sourceFiles) {
  const base = path.basename(file);
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    const normalized = line.replace(/!(e|event)\.(shiftKey|ctrlKey|metaKey|altKey)/g, '');
    if (!/shiftKey/.test(normalized) || !/(ctrlKey|metaKey)/.test(normalized)) return;
    const exempt = EXEMPTIONS.some((entry) => entry.file === base && line.includes(entry.snippet));
    if (!exempt) {
      problems.push(`${path.relative(root, file)}:${index + 1}: possible two-modifier local chord (suite scope rule): ${line.trim()}`);
    }
  });
}

// Global shortcut wiring in Rust: registration at setup/reconfigure and
// release of the previous chord. The chord itself is user-configured, so
// this layer asserts the wiring, not any chord value.
if (!mainRs.includes('tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState}')) {
  problems.push('src-tauri/src/main.rs no longer imports the global-shortcut plugin trait');
}
if (!mainRs.includes('.register(shortcut.as_str())') || !mainRs.includes('.register(target.as_str())')) {
  problems.push('src-tauri/src/main.rs global-shortcut registration sites changed; update the keyboard inventory');
}
if (!mainRs.includes('unregister(previous)')) {
  problems.push('src-tauri/src/main.rs no longer unregisters the previous global shortcut on reconfigure');
}

// Dialog focus anchors the runtime pilot relies on.
const createItemModal = read('src/components/CreateItemModal.tsx');
for (const anchor of ['nameRef.current?.focus()', "event.key === 'Escape'", 'useDialogFocusTrap(panelRef, true)']) {
  if (!createItemModal.includes(anchor)) problems.push(`CreateItemModal lost its focus/Escape anchor ${JSON.stringify(anchor)}`);
}
const filePane = read('src/components/FilePane.tsx');
for (const anchor of ["const SHORTCUTS_GUIDE_KEY = '?';", 'if (event.key === SHORTCUTS_GUIDE_KEY) return;']) {
  if (!filePane.includes(anchor)) {
    problems.push(`src/components/FilePane.tsx no longer lets '?' reach the window shortcuts guide handler (missing ${JSON.stringify(anchor)})`);
  }
}
const palette = read('src/components/CommandPalette.tsx');
for (const anchor of ['function trapTab', 'inputRef.current?.focus()', "event.key === 'Escape'", 'useDialogFocusTrap(dialogRef, true)']) {
  if (!palette.includes(anchor)) problems.push(`CommandPalette lost its focus/trap anchor ${JSON.stringify(anchor)}`);
}
const settingsModal = read('src/components/SettingsModal.tsx');
for (const anchor of ['useDialogFocusTrap(panelRef, isOpen)', "if (isOpen) searchInputRef.current?.focus({ preventScroll: true });", 'closeOnEscape']) {
  if (!settingsModal.includes(anchor)) problems.push(`SettingsModal lost its focus/Escape anchor ${JSON.stringify(anchor)}`);
}
try {
  read('src/hooks/useDialogFocusTrap.ts');
} catch {
  problems.push('src/hooks/useDialogFocusTrap.ts is missing (shared dialog focus trap)');
}

// Shortcuts sheet: the modal owns search, grouped rendering and Escape
// layering, and the shared data table must keep every documented chord.
const shortcutsSheet = read('src/utils/shortcutsSheet.ts');
const sheetChords = [
  '?', 'Alt+M', 'Ctrl+,', 'F1', 'Esc', 'Win+↑', 'Win+↓', 'Alt+F4',
  'Tab', 'Backspace', 'Enter', 'Ctrl+F', 'Ctrl+K', 'Ctrl+L', 'Ctrl+J',
  'Alt+W', 'Alt+1', 'Alt+2', 'Alt+3', 'Ctrl+T', 'Ctrl+W',
  'Ctrl+A', '@space', '@letters', '@arrows', '@shiftArrows', '@shiftHomeEnd',
  'Shift+F10', '@menu', 'F3', 'Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4',
  'Ctrl+=', 'Ctrl+-', 'Ctrl+H', 'Ctrl+E', 'Ctrl+B', 'Ctrl+G',
  'Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'F5', 'F6', 'F2', 'Alt+C', 'Ctrl+R',
  'Ctrl+Enter', 'Alt+Enter', 'F7', '@delete', '@shiftDelete', 'Ctrl+Z',
  'Alt+Shift+F',
];
for (const chord of sheetChords) {
  if (!shortcutsSheet.includes(`'${chord}'`)) {
    problems.push(`src/utils/shortcutsSheet.ts no longer lists the ${chord} shortcut`);
  }
}
const shortcutsModal = read('src/components/KeyboardShortcutsModal.tsx');
for (const anchor of [
  'type="search"',
  'placeholder={sheet.searchPlaceholder}',
  'aria-label={sheet.searchLabel}',
  'aria-label={sheet.clearSearch}',
  '{sheet.noResults}',
  'useDialogFocusTrap(panelRef, isOpen, handleEscape)',
  'filterShortcutGroups(localizedGroups, query)',
  'if (queryRef.current) {',
  'localized.items[entry.id]',
  'resolveShortcutChord(chord, localized.keys)',
  'onCloseRef.current();',
]) {
  if (!shortcutsModal.includes(anchor)) {
    problems.push(`src/components/KeyboardShortcutsModal.tsx lost the shortcuts sheet anchor ${JSON.stringify(anchor)}`);
  }
}

if (problems.length > 0) {
  console.error('::error::check-keyboard: keyboard inventory drift');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Keyboard inventory PASS (${LOCAL_SHORTCUTS.length} local shortcuts, ${sourceFiles.length} source files scanned)`);
