/**
 * Decisions made by the Vite dev-server helper.
 *
 * `npm run dev` starts Tauri, which runs this helper as its before-dev command.
 * The helper has to answer two questions: is the port already taken, and is the
 * server on it ours? Getting the second one wrong either reuses a stranger's
 * server (the app loads someone else's page) or kills a working session.
 *
 * The network calls stay in `ensure-vite-dev.mjs`; the checks that classify a
 * response live here so they can be tested without a server.
 */

/**
 * Whether a page served on the dev port belongs to CyberFiles.
 *
 * Both markers come from `index.html`: the application-name meta tag and the
 * Vite client script. A server that answers 200 with an unrelated page must
 * not be treated as ours.
 */
export function isCyberFilesVitePage(html, ok = true) {
  if (!ok || typeof html !== 'string') return false;
  return html.includes('name="application-name" content="CyberFiles"')
    && html.includes('/@vite/client');
}

/**
 * What the helper should do with a port that is already in use.
 *
 * - `free`: nothing is listening, start Vite.
 * - `ours`: a CyberFiles Vite is already there, reuse it and stay alive.
 * - `foreign`: something else owns the port; refuse rather than borrow it.
 */
export function classifyPortState({ inUse, pageLooksLikeCyberFiles }) {
  if (!inUse) return 'free';
  return pageLooksLikeCyberFiles ? 'ours' : 'foreign';
}

/**
 * The command used to start Vite, accounting for how npm invoked the helper.
 *
 * `npmExecpath` and `comSpec` distinguish "key omitted" from "key present but
 * empty" with `in`, not with a default value: destructuring defaults fire on
 * an explicit `undefined`, which made "no npm CLI" indistinguishable from
 * "read the environment". `npm test` runs with `npm_execpath` set, so that
 * conflation left the fallback branches untestable.
 */
export function viteLaunchCommand(options = {}) {
  const npmCli = 'npmExecpath' in options ? options.npmExecpath : process.env.npm_execpath;
  const shell = 'comSpec' in options ? options.comSpec : process.env.ComSpec;
  const execPath = options.execPath ?? process.execPath;
  const platform = options.platform ?? process.platform;
  if (npmCli) return { command: execPath, args: [npmCli, 'run', 'dev:vite-internal'] };
  if (platform === 'win32') {
    return {
      command: shell ?? 'cmd.exe',
      args: ['/d', '/c', 'npm.cmd run dev:vite-internal'],
    };
  }
  return { command: 'npm', args: ['run', 'dev:vite-internal'] };
}
