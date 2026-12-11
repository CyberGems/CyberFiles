#!/usr/bin/env node
/**
 * Fails when the argument names a frontend `invoke` sends do not match the
 * parameters a Rust `#[tauri::command]` declares.
 *
 * The command-name guard proves the command exists; this one proves the payload
 * fits it. A key renamed on either side is a runtime deserialization error that
 * names no field in particular.
 *
 * The comparison lives in `commandArguments.mjs` so it can be tested; this file
 * reads the tree and prints how much of it was actually checked.
 *
 * Usage: node scripts/check-command-arguments.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  checkCommandArguments,
  countVariablePayloads,
  inlineInvokePayloads,
  shapeCoverage,
} from './commandArguments.mjs';

const root = path.resolve(import.meta.dirname, '..');

function walk(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) walk(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

const sources = walk(path.join(root, 'src')).map(file => ({
  file: path.relative(root, file).split(path.sep).join('/'),
  source: readFileSync(file, 'utf8'),
}));

const rustSources = readdirSync(path.join(root, 'src-tauri/src'))
  .filter(file => file.endsWith('.rs'))
  .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));

const problems = checkCommandArguments(sources, rustSources);

if (problems.length > 0) {
  console.error('::error::check-command-arguments: a payload does not match its Rust signature');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const checked = inlineInvokePayloads(sources).length;
const skipped = countVariablePayloads(sources);
const { compared, skipped: unshaped } = shapeCoverage(sources, rustSources);
console.log(
  `check-command-arguments: ${checked} inline payloads match their Rust parameters ` +
  `(${skipped} calls pass a payload the scan cannot read)`,
);
console.log(
  `  value shapes: ${compared} compared against the Rust type, ${unshaped} not decidable from the source`,
);
