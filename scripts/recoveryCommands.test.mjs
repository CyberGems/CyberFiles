import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  RECOVERY_COMMANDS,
  checkRecoveryCommands,
  findMissingCommands,
  invokedCommands,
  registeredCommands,
} from './recoveryCommands.mjs';

const root = path.resolve(import.meta.dirname, '..');

const recoverySource = `
  await runner('write_recovery_snapshot', { data });
  await runner<string | null>('read_recovery_snapshot');
  await runner('clear_recovery_snapshot');
  await invoke<boolean>('claim_webview_boot');
`;

const rustSource = `
    .invoke_handler(tauri::generate_handler![
        greet,
        write_recovery_snapshot,
        read_recovery_snapshot,
        clear_recovery_snapshot,
        claim_webview_boot,
    ])
`;

test('the four recovery commands are found in the module', () => {
  for (const command of RECOVERY_COMMANDS) {
    assert.ok(invokedCommands(recoverySource).includes(command), `${command} must be found`);
  }
});

test('the registered commands are read from the handler block', () => {
  const registered = registeredCommands(rustSource);
  assert.ok(registered);
  assert.ok(registered.includes('write_recovery_snapshot'));
  assert.ok(registered.includes('claim_webview_boot'));
  // Names outside the block do not count: only registration makes a command callable.
  assert.equal(registered.includes('greet'), true);
});

test('a missing handler block is reported, not ignored', () => {
  assert.equal(registeredCommands('fn main() {}'), null);
  const problems = findMissingCommands(['write_recovery_snapshot'], null);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no longer has a generate_handler!/);
});

test('a command Rust does not register is reported by name', () => {
  const problems = findMissingCommands(['write_recovery_snapshot', 'rename_me'], ['write_recovery_snapshot']);
  assert.deepEqual(problems, ['the frontend invokes `rename_me` but Rust does not register it']);
});

test('a command the module stopped invoking is reported', () => {
  // A refactor that drops the call leaves a registered command that never runs.
  const problems = checkRecoveryCommands("runner('write_recovery_snapshot')", rustSource);
  assert.ok(problems.some(problem => problem.includes('no longer invokes `read_recovery_snapshot`')));
});

test('the real module and the real Rust file agree', () => {
  const problems = checkRecoveryCommands(
    readFileSync(path.join(root, 'src/utils/recoverySnapshot.ts'), 'utf8'),
    readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8'),
  );
  assert.deepEqual(problems, []);
});

test('a renamed command in Rust is caught against the real files', () => {
  const rust = readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8');
  // Simulate the rename on the Rust side only, which is the silent failure.
  const renamed = rust.replace('            read_recovery_snapshot,', '            read_recovery_snapshot_v2,');
  const problems = checkRecoveryCommands(
    readFileSync(path.join(root, 'src/utils/recoverySnapshot.ts'), 'utf8'),
    renamed,
  );
  assert.deepEqual(problems, [
    'the frontend invokes `read_recovery_snapshot` but Rust does not register it',
  ]);
});
