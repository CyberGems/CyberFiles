#!/usr/bin/env node
/**
 * Fails when a frontend `invoke` names a command Rust does not register.
 *
 * Nothing at build time checks a command name: `invoke` takes a string and
 * fails at runtime with "command not found". This walks the frontend sources,
 * compares them against the Rust handler, and reports the difference.
 *
 * The detection lives in `commandNames.mjs` so it can be tested; this file
 * reads the tree and prints the summary.
 *
 * Usage: node scripts/check-command-names.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { allInvokedCommands, checkCommandNames, registeredCommands, uninvokedCommands } from './commandNames.mjs';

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

const rustSource = readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8');
const problems = checkCommandNames(sources, rustSource);

if (problems.length > 0) {
  console.error('::error::check-command-names: the Tauri command contract is broken');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const registered = registeredCommands(rustSource) ?? [];
const invoked = allInvokedCommands(sources);
const uninvoked = uninvokedCommands(registered, sources);
console.log(
  `check-command-names: ${invoked.size} commands invoked from the frontend are all registered ` +
  `(${registered.length} in the handler, ${uninvoked.length} not called from src)`,
);
if (uninvoked.length > 0) {
  console.log(`  not called from src: ${uninvoked.join(', ')}`);
}
