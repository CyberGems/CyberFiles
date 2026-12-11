#!/usr/bin/env node
/**
 * Launches the dev build so it survives the shell that started it.
 *
 * `npm run dev` ties the app to the process that spawned it. When an agent runs
 * it in a background task, the wrapper exiting takes the app and Vite down with
 * it, which looks like a startup failure but is only the parent going away.
 *
 * This spawns the Tauri CLI detached, with its output on disk, and returns as
 * soon as the child is running. The caller then waits for the port and the
 * executable, which is the same check a manual run needs.
 *
 * Usage: node scripts/dev-detached.mjs
 * Prints the PID and the log path, then exits 0.
 */
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import path from 'node:path';
import { devSpawnPlan, launchSucceeded } from './devDetached.mjs';

const root = path.resolve(import.meta.dirname, '..');
const logFile = path.join(root, 'dev-detached.log');
const out = openSync(logFile, 'w');

const plan = devSpawnPlan(root);
const child = spawn(plan.command, plan.args, {
  cwd: plan.options.cwd,
  detached: plan.options.detached,
  stdio: ['ignore', out, out],
  shell: plan.options.shell,
});
child.unref();

if (!launchSucceeded(child)) {
  console.error('dev-detached: could not start the Tauri CLI');
  process.exit(1);
}

console.log(`dev-detached: started tauri dev as PID ${child.pid}`);
console.log(`dev-detached: log at ${path.relative(root, logFile)}`);
