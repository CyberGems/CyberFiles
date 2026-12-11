import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { devSpawnPlan, launchSucceeded } from './devDetached.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('the plan runs the Tauri CLI through node, without a shell', () => {
  const plan = devSpawnPlan('C:/CyberGems/CyberFiles', 'C:/Program Files/nodejs/node.exe');
  // `npm.cmd` needs a shell, which unescapes arguments and adds a wrapper the
  // detach cannot keep alive. That wrapper dying was the original failure.
  assert.equal(plan.command, 'C:/Program Files/nodejs/node.exe');
  assert.deepEqual(plan.args, ['C:/CyberGems/CyberFiles/node_modules/@tauri-apps/cli/tauri.js', 'dev']);
  assert.equal(plan.options.shell, false);
  assert.equal(plan.options.detached, true);
  assert.equal(plan.options.cwd, 'C:/CyberGems/CyberFiles');
});

test('the CLI entry the plan names exists in this checkout', () => {
  const plan = devSpawnPlan(root);
  const cli = plan.args[0];
  assert.ok(existsSync(cli), `${cli} must exist; the Tauri CLI moved or was not installed`);
  assert.equal(path.basename(cli), 'tauri.js');
});

test('a child with a PID counts as started, a dead one does not', () => {
  assert.equal(launchSucceeded({ pid: 1234, killed: false }), true);
  assert.equal(launchSucceeded({ pid: 1234 }), true);
  assert.equal(launchSucceeded({ pid: 0 }), false);
  assert.equal(launchSucceeded({ pid: 1234, killed: true }), false);
  assert.equal(launchSucceeded(null), false);
});
