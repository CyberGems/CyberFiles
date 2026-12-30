#!/usr/bin/env node
/**
 * Runs the unit tests from the checkout's physical path.
 *
 * tsx only applies the tsconfig `jsx` setting to files that match the
 * tsconfig include patterns. When the repository is opened through a junction
 * (for example C:\CyberGems pointing at E:\CyberGems), Node resolves imported
 * files to the physical path while the tsconfig sits on the junction path.
 * tsx then treats the config as not applicable, falls back to the classic JSX
 * transform, and components that rely on the automatic runtime fail with
 * "React is not defined". Running from the real path keeps both sides on the
 * same path on every checkout, with or without junctions.
 *
 * Usage: node scripts/run-unit-tests.mjs
 */
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { unitTestSpawnPlan } from './unitTestRunner.mjs';

const root = path.resolve(import.meta.dirname, '..');
const realRoot = realpathSync.native(root);
const plan = unitTestSpawnPlan(realRoot);

const child = spawn(plan.command, plan.args, plan.options);

child.once('error', error => {
  console.error('Unable to start the unit test runner:', error.message);
  process.exitCode = 1;
});

child.once('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
