#!/usr/bin/env node
/**
 * One check for the whole Tauri boundary, in one pass.
 *
 * Command names, payload keys and payload value shapes were three separate
 * scripts that walked the same tree and printed three lines. This reads the
 * sources once and reports the result as a block a reviewer can read, while the
 * three narrower scripts stay available for a focused run.
 *
 * `checkTauriContract` was called `checkTauriContract` before this file existed;
 * the summary prints the same numbers the three lines used to.
 *
 * Usage: node scripts/check-tauri-contract.mjs
 */
import path from 'node:path';
import { checkTauriContract, readFrontendSources, readRustSources } from './tauriContract.mjs';

const root = path.resolve(import.meta.dirname, '..');

const { problems, summary } = checkTauriContract({
  frontend: readFrontendSources(root),
  rust: readRustSources(root),
});

if (problems.length > 0) {
  console.error('::error::check-tauri-contract: the Tauri boundary is broken');
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  A command name or argument must match on both sides of the Tauri boundary.');
  process.exit(1);
}

console.log(
  `check-tauri-contract: ${summary.invoked} commands invoked from the frontend are registered ` +
  `(${summary.registered} in the handler, ${summary.uninvoked.length} not called from src)`,
);
if (summary.uninvoked.length > 0) {
  console.log(`  not called from src: ${summary.uninvoked.join(', ')}`);
}
console.log(
  `  payloads: ${summary.inlinePayloads} compared, ` +
  `${summary.unreadablePayloads} passed as a variable the scan cannot read`,
);
console.log(
  `  value shapes: ${summary.shapesCompared} compared against the Rust type, ` +
  `${summary.shapesSkipped} not decidable from the source`,
);
console.log(`  recovery: ${summary.recoveryCommands} commands invoked and registered`);
console.log(
  `  events: ${summary.eventsEmitted} emitted by Rust, ${summary.eventsListened} listened to ` +
  `(${summary.eventsUnheard.length} emitted with no listener)`,
);
console.log(`  response fields: ${summary.responseStructs} struct pairs agree with their interfaces`);
