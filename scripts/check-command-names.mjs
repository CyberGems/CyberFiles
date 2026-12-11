#!/usr/bin/env node
/**
 * Fails when a frontend `invoke` names a command Rust does not register.
 *
 * Nothing at build time checks a command name: `invoke` takes a string and
 * fails at runtime with "command not found". Kept as its own entry point for a
 * focused run; the source loading is shared with the other Tauri checks in
 * `tauriContract.mjs`.
 *
 * Usage: node scripts/check-command-names.mjs
 */
import path from 'node:path';
import { allInvokedCommands, checkCommandNames, registeredCommands, uninvokedCommands } from './commandNames.mjs';
import { readFrontendSources, readRustSources } from './tauriContract.mjs';

const root = path.resolve(import.meta.dirname, '..');
const sources = readFrontendSources(root);
// The name check only needs the handler block, which lives in main.rs.
const rustSource = readRustSources(root).find(source => source.includes('generate_handler!')) ?? '';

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
