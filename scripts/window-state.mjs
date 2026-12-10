#!/usr/bin/env node
/**
 * Read the window state file the way the app does.
 *
 * `cyberfiles-window.json` stores physical pixels plus the display scale they
 * were measured under, so the raw numbers do not mean what they look like. On
 * a 125% display a 1200-unit window reads 1500, and a file carried from a 150%
 * display holds numbers from a different scale entirely. Reading the file by
 * hand produced a wrong conclusion during the placement work: the file looked
 * broken when it was correct.
 *
 * This prints the file location, the stored values and the size converted to
 * logical units, so a comparison with what is on screen needs no arithmetic.
 *
 * Usage:
 *   node scripts/window-state.mjs           read the installed copy
 *   node scripts/window-state.mjs --json    machine-readable output
 *
 * The path mirrors `resolve_app_config_directory` in `src-tauri/src/main.rs`:
 * a portable build keeps it in `<exe dir>/CyberFiles_Data/config`, next to a
 * `portable.mode` marker; an installed build uses the roaming application
 * data directory.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const APP_IDENTIFIER = 'com.cybergems.cyberfiles';
const PORTABLE_MODE_MARKER = 'portable.mode';
const PORTABLE_DATA_DIRECTORY = 'CyberFiles_Data';
const STATE_FILE = 'cyberfiles-window.json';

function resolveCandidates() {
  const candidates = [];
  const roaming = process.env.APPDATA
    ?? (process.platform === 'win32' ? join(homedir(), 'AppData', 'Roaming') : null);
  if (roaming) candidates.push({ kind: 'installed', path: join(roaming, APP_IDENTIFIER, STATE_FILE) });

  // A portable copy sits next to the executable: the debug build is the one a
  // developer runs, and the released portable build would be beside its own.
  const debugDirectory = join(import.meta.dirname, '..', 'src-tauri', 'target', 'debug');
  if (existsSync(join(debugDirectory, PORTABLE_MODE_MARKER))) {
    candidates.unshift({
      kind: 'portable',
      path: join(debugDirectory, PORTABLE_DATA_DIRECTORY, 'config', STATE_FILE),
    });
  }
  return candidates;
}

function formatted(value, digits = 3) {
  return Number.isInteger(value) ? String(value) : value.toFixed(digits).replace(/\.?0+$/, '');
}

const asJson = process.argv.includes('--json');
const candidates = resolveCandidates();
const found = candidates.find(candidate => existsSync(candidate.path));

if (!found) {
  if (asJson) {
    console.log(JSON.stringify({ found: false, looked: candidates.map(c => c.path) }, null, 2));
  } else {
    console.log('No window state file yet. Launch CyberFiles once and close it, so the app writes one.');
    for (const candidate of candidates) console.log(`  looked in ${candidate.path}`);
  }
  // A missing file is a normal first-run state, not an error.
  process.exit(0);
}

const raw = readFileSync(found.path, 'utf8');
let state;
try {
  state = JSON.parse(raw);
} catch (error) {
  console.error(`window-state: ${found.path} is not valid JSON (${error.message})`);
  process.exit(1);
}

const scale = Number.isFinite(state.scaleFactor) && state.scaleFactor > 0 ? state.scaleFactor : 1;
const physical = { width: state.width ?? 0, height: state.height ?? 0 };
const logical = {
  width: Math.round(physical.width / scale),
  height: Math.round(physical.height / scale),
};

/* The app clamps every value it reads, so a hand-edited file cannot break the
   restart; it can still look correct while quietly being replaced by defaults
   on the next launch. The checks below say which values will not survive. */
const warnings = [];
const storedScale = state.scaleFactor;
if (storedScale === undefined) {
  warnings.push('no scaleFactor: the app assumes 1.0, so the stored size is taken as 100% pixels');
} else if (!Number.isFinite(storedScale) || storedScale <= 0) {
  warnings.push(`scaleFactor ${JSON.stringify(storedScale)} is unusable: the app falls back to the current display scale`);
} else if (storedScale < 0.5 || storedScale > 4) {
  warnings.push(`scaleFactor ${formatted(storedScale)} is outside the usual 0.5-4 range (50%-400%)`);
}
if (physical.width > (state.monitorWidth ?? Infinity) || physical.height > (state.monitorHeight ?? Infinity)) {
  warnings.push('the size is larger than the saved monitor: the app replaces it with the default size');
}
if (logical.width < 500 || logical.height < 480) {
  warnings.push('the logical size is below the app minimum (500x480): the app raises it on restore');
}
if (!state.monitorName) {
  warnings.push('no monitorName: the app picks the closest monitor by position and size');
}

if (asJson) {
  console.log(JSON.stringify({
    found: true,
    kind: found.kind,
    path: found.path,
    monitor: {
      name: state.monitorName ?? null,
      x: state.monitorX ?? null,
      y: state.monitorY ?? null,
      width: state.monitorWidth ?? null,
      height: state.monitorHeight ?? null,
    },
    scaleFactor: scale,
    physical,
    logical,
    maximized: Boolean(state.maximized),
    warnings,
  }, null, 2));
} else {
  console.log(`Window state: ${found.path}`);
  console.log(`  kind         ${found.kind}`);
  console.log(`  monitor      ${state.monitorName ?? '(none)'}  `
    + `${state.monitorWidth ?? '?'}x${state.monitorHeight ?? '?'} at ${state.monitorX ?? '?'},${state.monitorY ?? '?'}`);
  console.log(`  scale        ${formatted(scale)}  (${Math.round(scale * 100)}%)`);
  console.log(`  physical     ${physical.width}x${physical.height}  (what the file stores)`);
  console.log(`  logical      ${logical.width}x${logical.height}  (what you see on screen)`);
  console.log(`  maximized    ${state.maximized ? 'yes' : 'no'}`);
  for (const warning of warnings) console.log(`  warning      ${warning}`);
}
