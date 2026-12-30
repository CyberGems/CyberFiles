#!/usr/bin/env node
/**
 * Static guard for the CyberFiles search-field highlight standard.
 *
 * Every search surface shares the .search-field rules in src/index.css: the
 * border leans toward the active tint, the surface lifts, the icon and caret
 * take the accent and a 2px underline opens from the centre while focused.
 * The accent is --color-cyan-400, which applyAppTint repaints per tint and
 * theme. The guard pins the shared CSS and each of the eight surfaces so a
 * later edit cannot drop back to a one-off focus ring.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const count = (source, needle) => source.split(needle).length - 1;

const failures = [];
const fail = (message) => failures.push(message);
const requireFragments = (file, fragments) => {
  const source = read(file);
  for (const fragment of fragments) {
    if (!source.includes(fragment)) fail(`${file} lost ${fragment}`);
  }
  return source;
};
const forbidFragments = (file, fragments) => {
  const source = read(file);
  for (const fragment of fragments) {
    if (source.includes(fragment)) fail(`${file} still carries ${fragment}`);
  }
};

// Shared rules in src/index.css.
const css = requireFragments('src/index.css', [
  '.search-field {',
  'min-inline-size: min(140px, 100%);',
  'border: 1px solid var(--search-line, var(--color-neutral-700));',
  'background-color: var(--search-bg, var(--color-neutral-950));',
  '.search-field--panel {',
  '--search-bg: var(--color-neutral-900);',
  '.search-field:hover {',
  'var(--color-cyan-400) 30%, var(--color-neutral-700)',
  '.search-field:focus-within {',
  'var(--color-cyan-400) 45%, var(--color-neutral-700)',
  'box-shadow: inset 0 1px 0 color-mix(in srgb, var(--color-cyan-400) 14%, transparent);',
  '.search-field .search-icon {',
  '.search-field:focus-within .search-icon {',
  'color: var(--color-cyan-400);',
  '.search-field input {',
  'caret-color: var(--color-cyan-400);',
  'outline: none;',
  'user-select: text;',
  '.search-field input::-webkit-search-cancel-button,',
  '.search-underline {',
  'background: linear-gradient(',
  'var(--color-cyan-400) 14%, var(--color-cyan-400) 86%,',
  'opacity: 0;',
  'transform: scaleX(0);',
  '.search-field:focus-within .search-underline {',
  'opacity: 1;',
  'transform: scaleX(1);',
  'prefers-reduced-motion: reduce',
]);
for (const old of [
  '.cyberfiles-settings-search::-webkit-search-cancel-button',
  '.cyberfiles-pane-filter input {',
]) {
  if (css.includes(old)) fail(`index.css reintroduced the one-off rule ${old}`);
}

const SURFACES = [
  {
    file: 'src/components/PaneActionBar.tsx',
    fragments: [
      'search-field search-field--panel min-w-0 flex-1 rounded',
      '<Search className="search-icon pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
    ],
    forbid: ['focus:border-cyan-500/60', 'bg-neutral-900 py-1 pl-7'],
  },
  {
    file: 'src/components/FindFilesModal.tsx',
    fragments: [
      'search-field relative flex items-center rounded-lg',
      '<Search className="search-icon w-4 h-4 absolute left-3 pointer-events-none" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
      'onMouseDown={(e) => e.preventDefault()}',
    ],
    forbid: ['focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500'],
  },
  {
    file: 'src/components/FolderIconModal.tsx',
    fragments: [
      'search-field search-field--panel relative flex-1 max-w-xs rounded-lg',
      '<Search className="search-icon absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
      'onMouseDown={e => e.preventDefault()}',
    ],
    forbid: ['focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500'],
  },
  {
    file: 'src/components/FilePane.tsx',
    fragments: [
      'search-field flex items-center rounded-md',
      '<Search className="search-icon ml-2.5 h-3.5 w-3.5" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
    ],
    forbid: ['placeholder:text-neutral-500 focus:border-cyan-600'],
  },
  {
    file: 'src/components/CommandPalette.tsx',
    fragments: [
      'search-field search-field--panel flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3',
      '<Search aria-hidden="true" className="search-icon h-4 w-4" />',
      '<span className="search-underline" aria-hidden="true" />',
    ],
    forbid: ['h-[58px] min-w-0 flex-1 bg-transparent'],
  },
  {
    file: 'src/components/SettingsModal.tsx',
    fragments: [
      'search-field relative rounded-lg',
      '<Search className="search-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden="true" />',
      'cyberfiles-settings-search h-10 w-full py-2 pl-10 pr-36 text-sm',
      '<span className="search-underline" aria-hidden="true" />',
      'onMouseDown={(event) => event.preventDefault()}',
    ],
    forbid: ['focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/40'],
  },
  {
    file: 'src/components/KeyboardShortcutsModal.tsx',
    fragments: [
      'role="search"',
      'search-field flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5',
      '<Search className="search-icon h-4 w-4" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
      'onMouseDown={(event) => event.preventDefault()}',
    ],
    forbid: ['bg-transparent text-sm text-neutral-100 outline-none placeholder:text-neutral-500'],
  },
  {
    file: 'src/components/FileOperationModal.tsx',
    fragments: [
      'search-field relative min-w-[140px] flex-1 rounded-md',
      '<Search className="search-icon pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" aria-hidden="true" />',
      '<span className="search-underline" aria-hidden="true" />',
    ],
    forbid: ['py-1.5 pl-8 pr-2 text-xs text-neutral-100 outline-none'],
  },
];

for (const surface of SURFACES) {
  const source = requireFragments(surface.file, surface.fragments);
  forbidFragments(surface.file, surface.forbid);
  const wrappers = count(source, 'className="search-field');
  if (wrappers !== 1) fail(`${surface.file} expected 1 search wrapper, found ${wrappers}`);
  const icons = count(source, 'search-icon');
  if (icons !== 1) fail(`${surface.file} expected 1 search icon, found ${icons}`);
  const underlines = count(source, 'className="search-underline"');
  if (underlines !== 1) fail(`${surface.file} expected 1 search underline, found ${underlines}`);
}

if (failures.length) {
  console.error('SEARCH HIGHLIGHT FAIL:');
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('SEARCH HIGHLIGHT PASS: shared .search-field rules and 8 surfaces pinned');
