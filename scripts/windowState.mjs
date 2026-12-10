#!/usr/bin/env node
/**
 * Logic for reading the window state the way the app does.
 *
 * The `cyberfiles-window.json` file stores physical pixels plus the display
 * scale they were measured under, so the raw numbers do not mean what they
 * look like. On a 125% display a 1200-unit window reads 1500, and a file
 * carried from a 150% display holds numbers from a different scale entirely.
 * Reading the file by hand produced a wrong conclusion during the placement
 * work: the file looked broken when it was correct.
 *
 * Everything here is pure so it can be tested. `window-state.mjs` is the CLI
 * that reads the disk and prints the result.
 *
 * The path mirrors `resolve_app_config_directory` in `src-tauri/src/main.rs`:
 * a portable build keeps it in `<exe dir>/CyberFiles_Data/config`, next to a
 * `portable.mode` marker; an installed build uses the roaming application
 * data directory.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const APP_IDENTIFIER = 'com.cybergems.cyberfiles';
export const PORTABLE_MODE_MARKER = 'portable.mode';
export const PORTABLE_DATA_DIRECTORY = 'CyberFiles_Data';
export const STATE_FILE = 'cyberfiles-window.json';

/**
 * Where the state file may live, most specific first.
 *
 * `exists` is injectable so the portable marker can be simulated without a
 * real executable directory.
 */
export function resolveCandidates({
  appData,
  platform = process.platform,
  pluginRoot,
  exists = existsSync,
  home,
} = {}) {
  const candidates = [];
  // Resolve the defaults here, not in the parameter list: a destructured
  // default would read the environment even when the caller passes its own.
  const homeDirectory = home ?? homedir();
  const roaming = appData
    ?? (platform === 'win32' ? join(homeDirectory, 'AppData', 'Roaming') : null);
  if (roaming) candidates.push({ kind: 'installed', path: join(roaming, APP_IDENTIFIER, STATE_FILE) });

  // A portable copy sits next to the executable. The debug build is the one a
  // developer runs; a released portable build would be beside its own binary.
  const debugDirectory = join(pluginRoot, 'src-tauri', 'target', 'debug');
  if (exists(join(debugDirectory, PORTABLE_MODE_MARKER))) {
    candidates.unshift({
      kind: 'portable',
      path: join(debugDirectory, PORTABLE_DATA_DIRECTORY, 'config', STATE_FILE),
    });
  }
  return candidates;
}

/** Trim trailing zeros from a formatted number without dropping integers. */
export function formatNumber(value, digits = 3) {
  return Number.isInteger(value) ? String(value) : value.toFixed(digits).replace(/\.?0+$/, '');
}

/**
 * Turn a parsed state object into what the reader prints.
 *
 * Every value the app would replace on the next launch produces a warning:
 * the app clamps what it reads, so a hand-edited file cannot break a restart,
 * but it can look correct in the meantime.
 */
export function analyzeState(state) {
  const storedScale = state.scaleFactor;
  const usable = Number.isFinite(storedScale) && storedScale > 0;
  const scale = usable ? storedScale : 1;
  const physical = { width: state.width ?? 0, height: state.height ?? 0 };
  const logical = {
    width: Math.round(physical.width / scale),
    height: Math.round(physical.height / scale),
  };

  const warnings = [];
  if (storedScale === undefined) {
    warnings.push('no scaleFactor: the app assumes 1.0, so the stored size is taken as 100% pixels');
  } else if (!usable) {
    warnings.push(
      `scaleFactor ${JSON.stringify(storedScale)} is unusable: the app falls back to the current display scale`,
    );
  } else if (storedScale < 0.5 || storedScale > 4) {
    warnings.push(`scaleFactor ${formatNumber(storedScale)} is outside the usual 0.5-4 range (50%-400%)`);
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

  return {
    monitor: {
      name: state.monitorName ?? null,
      x: state.monitorX ?? null,
      y: state.monitorY ?? null,
      width: state.monitorWidth ?? null,
      height: state.monitorHeight ?? null,
    },
    scaleFactor: scale,
    scaleWasUsable: usable,
    physical,
    logical,
    maximized: Boolean(state.maximized),
    warnings,
  };
}

/** The human-readable report for one resolved file. */
export function formatReport({ path, kind, analysis }) {
  const { monitor, scaleFactor, physical, logical, maximized, warnings } = analysis;
  const lines = [
    `Window state: ${path}`,
    `  kind         ${kind}`,
    `  monitor      ${monitor.name ?? '(none)'}  `
      + `${monitor.width ?? '?'}x${monitor.height ?? '?'} at ${monitor.x ?? '?'},${monitor.y ?? '?'}`,
    `  scale        ${formatNumber(scaleFactor)}  (${Math.round(scaleFactor * 100)}%)`,
    `  physical     ${physical.width}x${physical.height}  (what the file stores)`,
    `  logical      ${logical.width}x${logical.height}  (what you see on screen)`,
    `  maximized    ${maximized ? 'yes' : 'no'}`,
  ];
  for (const warning of warnings) lines.push(`  warning      ${warning}`);
  return lines.join('\n');
}
