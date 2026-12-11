#!/usr/bin/env node
/**
 * Fails when the argument names a frontend `invoke` sends do not match the
 * parameters a Rust `#[tauri::command]` declares.
 *
 * Kept as its own entry point for a focused run. The source loading is shared
 * with the other Tauri checks in `tauriContract.mjs`, so one pass feeds all of
 * them when `check-tauri-contract.mjs` is used instead.
 *
 * Usage: node scripts/check-command-arguments.mjs
 */
import path from 'node:path';
import {
  checkCommandArguments,
  countVariablePayloads,
  inlineInvokePayloads,
  shapeCoverage,
} from './commandArguments.mjs';
import { readFrontendSources, readRustSources } from './tauriContract.mjs';

const root = path.resolve(import.meta.dirname, '..');
const sources = readFrontendSources(root);
const rustSources = readRustSources(root);

const problems = checkCommandArguments(sources, rustSources);

if (problems.length > 0) {
  console.error('::error::check-command-arguments: a payload does not match its Rust signature');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const checked = inlineInvokePayloads(sources).length;
const unreadable = countVariablePayloads(sources);
const { compared, skipped } = shapeCoverage(sources, rustSources);
console.log(
  `check-command-arguments: ${checked} inline payloads match their Rust parameters ` +
  `(${unreadable} calls pass a payload the scan cannot read)`,
);
console.log(
  `  value shapes: ${compared} compared against the Rust type, ${skipped} not decidable from the source`,
);
