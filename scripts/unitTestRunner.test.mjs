import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { unitTestSpawnPlan } from './unitTestRunner.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('the plan runs tsx from the physical checkout path, without a shell', () => {
  const plan = unitTestSpawnPlan('E:/CyberGems/CyberFiles', 'C:/Program Files/nodejs/node.exe');
  assert.equal(plan.command, 'C:/Program Files/nodejs/node.exe');
  assert.deepEqual(plan.args, [
    'E:/CyberGems/CyberFiles/node_modules/tsx/dist/cli.mjs',
    '--test',
    'src/**/*.test.ts',
  ]);
  assert.equal(plan.options.cwd, 'E:/CyberGems/CyberFiles');
  assert.equal(plan.options.shell, false);
  assert.equal(plan.options.stdio, 'inherit');
});

test('the tsx entry the plan names exists in this checkout', () => {
  const plan = unitTestSpawnPlan(root);
  assert.ok(existsSync(plan.args[0]), `${plan.args[0]} must exist; tsx moved or was not installed`);
  assert.equal(path.basename(plan.args[0]), 'cli.mjs');
});
