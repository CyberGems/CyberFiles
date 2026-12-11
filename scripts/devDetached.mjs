/**
 * Decides how the detached launcher starts the dev build.
 *
 * Kept out of `dev-detached.mjs` so the parts that have caused failures are
 * testable: which script to run, and whether a shell is needed. Both bit this
 * project once already.
 */

/**
 * The spawn arguments for a detached dev run.
 *
 * The Tauri CLI is run through Node and its own entry script. `npm.cmd` would
 * need `shell: true`, which concatenates arguments unescaped (Node warns about
 * it) and inserts a wrapper process that detaching cannot keep alive: the
 * wrapper exits and takes the app with it, which is the failure this script
 * exists to avoid.
 */
export function devSpawnPlan(root, execPath = process.execPath) {
  return {
    command: execPath,
    args: [root + '/node_modules/@tauri-apps/cli/tauri.js', 'dev'],
    options: {
      cwd: root,
      detached: true,
      stdio: 'ignore-and-log',
      shell: false,
    },
  };
}

/** Whether the launcher should report success, given the child it started. */
export function launchSucceeded(child) {
  return Boolean(child && typeof child.pid === 'number' && child.pid > 0 && !child.killed);
}
