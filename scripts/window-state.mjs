#!/usr/bin/env node
/**
 * Print the window state file the way the app reads it.
 *
 * `cyberfiles-window.json` stores physical pixels plus the display scale, so
 * the raw numbers do not match what is on screen. This prints the path the app
 * would use, the stored size, the on-screen size, and a warning for every
 * value the app would replace on the next launch.
 *
 * Usage:
 *   node scripts/window-state.mjs           read the installed (or portable) copy
 *   node scripts/window-state.mjs --json    machine-readable output
 *
 * The logic lives in `windowState.mjs` so it can be unit tested; this file
 * only reads the disk and writes the result.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeState, formatReport, resolveCandidates } from './windowState.mjs';

const asJson = process.argv.includes('--json');
const candidates = resolveCandidates({
  appData: process.env.APPDATA,
  pluginRoot: join(import.meta.dirname, '..'),
});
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

let state;
try {
  state = JSON.parse(readFileSync(found.path, 'utf8'));
} catch (error) {
  console.error(`window-state: ${found.path} is not valid JSON (${error.message})`);
  process.exit(1);
}

const analysis = analyzeState(state);

if (asJson) {
  console.log(JSON.stringify({
    found: true,
    kind: found.kind,
    path: found.path,
    ...analysis,
  }, null, 2));
} else {
  console.log(formatReport({ path: found.path, kind: found.kind, analysis }));
}
