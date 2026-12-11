#!/usr/bin/env node
/**
 * Fails when the recovery commands the frontend invokes are not the ones Rust
 * registers.
 *
 * Every recovery function swallows its errors on purpose, so a renamed command
 * looks like "no recovery to offer" instead of an error, and the loss is only
 * noticed when someone needs the dialog. The detection lives in
 * `recoveryCommands.mjs` so it can be tested; this file reads both sources.
 *
 * Usage: node scripts/check-recovery-commands.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RECOVERY_COMMANDS, checkRecoveryCommands } from './recoveryCommands.mjs';

const root = path.resolve(import.meta.dirname, '..');

const problems = checkRecoveryCommands(
  readFileSync(path.join(root, 'src/utils/recoverySnapshot.ts'), 'utf8'),
  readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8'),
);

if (problems.length > 0) {
  console.error('::error::check-recovery-commands: the recovery contract is broken');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `check-recovery-commands: ${RECOVERY_COMMANDS.length} recovery commands are invoked and registered`,
);
