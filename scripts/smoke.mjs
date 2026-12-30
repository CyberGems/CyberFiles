import { execFileSync } from 'node:child_process';
// Minimal deterministic smoke check for CyberFiles.
// Verifies that the repo still has its entry points and the core domain vocabulary.
import fs from 'node:fs';
import path from 'node:path';
import { hookCallSites, hookEffectRegion, lastArrayArgumentStart, listsDependency, listsMessage, matchingBracket, messagePaths, useCallbackRegion } from './hookRegion.mjs';

// Release workflow hardening (SUITE-SECURITY.md section 6): pinned actions,
// build provenance, SBOM and reusable-workflow pins must stay in place.
execFileSync(process.execPath, ['scripts/check-release-workflow.mjs'], { stdio: 'inherit' });

const APP = path.basename(process.cwd());
const CHECKS = {
  "CyberClock": {
    "files": [
      "src-tauri/tauri.conf.json",
      "src"
    ],
    "keywords": [
      "clock",
      "timer",
      "calendar"
    ]
  },
  "CyberFeeds": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "rss",
      "feed",
      "youtube"
    ]
  },
  "CyberFiles": {
    "files": [
      "src-tauri/tauri.conf.json",
      "src"
    ],
    "keywords": [
      "dual",
      "pane",
      "file"
    ]
  },
  "CyberGo": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "reminder",
      "agenda",
      "task"
    ]
  },
  "CyberLauncher": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "hotkey",
      "launcher",
      "terminal"
    ]
  },
  "CyberManager": {
    "files": [
      "Directory.Build.props",
      "src"
    ],
    "keywords": [
      "process",
      "task manager",
      "compact"
    ]
  },
  "CyberNotes": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "note",
      "folder",
      "floating"
    ]
  },
  "CyberPaste": {
    "files": [
      "src-tauri/tauri.conf.json",
      "frontend"
    ],
    "keywords": [
      "clipboard",
      "history",
      "local"
    ],
    "walk": [
      "frontend",
      "src-tauri",
      "scripts"
    ]
  },
  "CyberSnap": {
    "files": [
      "Directory.Build.props",
      "tests/CyberSnap.ResultTabs.Smoke"
    ],
    "keywords": [
      "capture",
      "annotation",
      "ocr"
    ]
  },
  "CyberTray": {
    "files": [
      "package.json",
      "src"
    ],
    "keywords": [
      "hotspot",
      "tray",
      "shortcut"
    ]
  },
  "CyberViewer": {
    "files": [
      "package.json",
      "main.js"
    ],
    "keywords": [
      "viewer",
      "video",
      "audio"
    ],
    "walk": [
      "."
    ]
  },
  "CyberWall": {
    "files": [
      "Directory.Build.props",
      "src"
    ],
    "keywords": [
      "firewall",
      "mode",
      "connection"
    ]
  }
};
const cfg = CHECKS[APP];
if (!cfg) {
  console.error(`No smoke config for ${APP}`);
  process.exit(1);
}

const problems = [];
for (const rel of cfg.files) {
  if (!fs.existsSync(path.resolve(rel))) problems.push(`missing: ${rel}`);
}

const skip = new Set(['node_modules', 'dist', 'target', 'bin', 'obj', '.git', 'artifacts']);
const exts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cs', '.rs', '.json', '.html', '.css']);
const chunks = [];
function walk(dir, depth = 0) {
  if (depth > 8 || !fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, depth + 1);
    else if (exts.has(path.extname(entry.name))) {
      try { chunks.push(fs.readFileSync(full, 'utf8')); } catch {}
    }
  }
}
for (const dir of cfg.walk ?? ['src', 'tests', 'src-tauri']) walk(dir);
const corpus = chunks.join('\n').toLowerCase();

for (const kw of cfg.keywords) {
  if (!corpus.includes(kw.toLowerCase())) problems.push(`missing keyword: ${kw}`);
}

if (fs.existsSync('package.json')) {
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (!pkg.scripts?.build && !pkg.scripts?.dev && !pkg.scripts?.start) problems.push('package.json has no build/dev/start script');
  } catch (err) {
    problems.push(`invalid package.json: ${err.message}`);
  }
}

if (fs.existsSync('src-tauri/Cargo.toml')) {
  const cargo = fs.readFileSync('src-tauri/Cargo.toml', 'utf8');
  if (!cargo.includes('[package]')) problems.push('src-tauri/Cargo.toml has no [package] section');
}

if (!fs.existsSync('LICENSE')) problems.push('missing: LICENSE');

if (problems.length) {
  console.error(`SMOKE FAIL ${APP}`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}
console.log(`SMOKE PASS ${APP} (${cfg.files.length} paths, ${cfg.keywords.length} keywords)`);

execFileSync(process.execPath, ['scripts/check-github-star.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-light-theme.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-theme-palette.mjs'], { stdio: 'inherit' });
// The same saved-layout bug shipped twice because one normalizer was copied
// instead of imported, and the copy drifted. This keeps it single-owner.
execFileSync(process.execPath, ['scripts/check-shared-normalizers.mjs'], { stdio: 'inherit' });
// The Tauri boundary in one pass: command names, payload keys, payload value
// shapes and the recovery commands. A name or key renamed on one side fails at
// runtime, not at build time, and every recovery function swallows that error.
execFileSync(process.execPath, ['scripts/check-tauri-contract.mjs'], { stdio: 'inherit' });
// React identifies hooks by call order, so a hook after an early return throws
// at runtime, not at build time. `npm run lint` is tsc and this project cannot
// adopt ESLint's react-hooks rules yet, so the order is checked here.
execFileSync(process.execPath, ['scripts/check-react-hooks.mjs'], { stdio: 'inherit' });
// Stale closures: a hook that reads a value its array omits. One documented
// exception is the baseline, so a new one fails instead of joining a list.
execFileSync(process.execPath, ['scripts/check-hook-dependencies.mjs'], { stdio: 'inherit' });
// Explicit `any` turns off type checking wherever it appears. TypeScript has
// no flag to reject it and ESLint cannot run on TypeScript 7 yet, so this
// AST walk over src keeps the cleanup from drifting back.
execFileSync(process.execPath, ['scripts/check-explicit-any.mjs'], { stdio: 'inherit' });
// Static layer of the Keyboard Everywhere pilot: the documented local
// shortcut inventory must still exist at its dispatch sites, and no local
// chord may take a second modifier beyond the recorded findings. The
// runtime half (real key events against the built app) is
// tests/e2e/keyboard.e2e.mjs; it stays out of smoke because it needs the
// e2e build and WebDriver, and smoke must remain fast and deterministic.
execFileSync(process.execPath, ['scripts/check-keyboard.mjs'], { stdio: 'inherit' });
// The suite Help standard: order, names, icons, destinations, the wide flyout
// slot and the no-clipping CSS, checked against every shipped catalog. The
// runtime layout measurement lives in tests/e2e/desktop.e2e.mjs.
execFileSync(process.execPath, ['scripts/check-tray-help.mjs'], { stdio: 'inherit' });
// Every search surface shares one highlight treatment: the .search-field rules
// and the eight pinned surfaces must stay aligned in all three themes.
execFileSync(process.execPath, ['scripts/check-search-highlight.mjs'], { stdio: 'inherit' });
// The release workflow runs these too; keeping them in smoke stops a local
// change that adds a key or bumps a version from reaching a tag unguarded.
execFileSync(process.execPath, ['scripts/check-i18n.cjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-versions.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/sync-languages.mjs', '--check'], { stdio: 'inherit' });

// A file that is both ignored and tracked is always a mistake: the ignore rule
// says it is generated, and git keeps shipping it anyway. Tracking
// `src-tauri/gen/schemas` was undone twice in this suite that way, so this asks
// git for the whole class instead of naming one folder.
const trackedIgnored = execFileSync('git', ['ls-files', '-ci', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split(/\r?\n/)
  .filter(Boolean);
if (trackedIgnored.length) {
  console.error('SMOKE FAIL files are ignored but still tracked:');
  for (const file of trackedIgnored) console.error(` - ${file}`);
  console.error('  Run `git rm -r --cached <path>` for each, so the ignore rule applies.');
  process.exit(1);
}
// The file the query above depends on: if it disappears while nothing is
// tracked, the query stays clean and the next build reintroduces the problem.
if (!fs.existsSync(path.join('src-tauri', '.gitignore'))) {
  console.error('SMOKE FAIL src-tauri/.gitignore is missing, so gen/schemas is not ignored');
  console.error('  Restore it: Tauri writes /target/ and /gen/schemas there.');
  process.exit(1);
}
console.log('SMOKE PASS no ignored file is tracked, and gen/schemas is ignored');

// The renderer must keep mounting outside the Tauri shell so an agent without a
// native window can inspect the interface, and the desktop build must never show
// the browser band. Both halves are one-line regressions that no other check
// would catch, so they are asserted here.
const mainSource = fs.readFileSync('src/main.tsx', 'utf8');
const appSource = fs.readFileSync('src/App.tsx', 'utf8');
const browserSmoke = [];
if (/isTauriDesktop\s*\?\s*<App\s*\/>\s*:\s*<DesktopOnlyNotice/.test(mainSource)) {
  browserSmoke.push('src/main.tsx gates App behind isTauriDesktop, so the browser check cannot render it');
}
if (!/<App\s*\/>/.test(mainSource)) {
  browserSmoke.push('src/main.tsx no longer mounts <App />');
}
if (!/!isTauriDesktop\(\)\s*&&\s*<BrowserPreviewBanner/.test(appSource)) {
  browserSmoke.push('src/App.tsx does not render BrowserPreviewBanner only outside the desktop shell');
}
if (browserSmoke.length) {
  console.error('SMOKE FAIL browser inspection contract:');
  for (const problem of browserSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS the interface renders in a browser and the desktop build never shows the preview band');

// A hook that reads a value must list it in its dependency array: the callback
// captured a copy when it was created, so a value read but not listed is the
// copy from an earlier render. Two surfaces have been wrong once each, the
// global keyboard handler (a modal flag it did not list, #53) and the search
// callbacks (a `t.*` message, #56). The AST guard in
// `scripts/reactHookDependencies.mjs` covers the whole tree; this asserts these
// two by name, so a rename or an inline that moves the region markers is
// reported here as well.
//
// This section is the only one in the file with a `--list` mode: it prints the
// values it looks for, so adding a third callback means knowing whether it is
// already covered before writing a pattern for it.
const hookList = process.argv.includes('--list');
const hookInventory = [];

const hookSmoke = [];

// The flags the keyboard handler reads before it acts, in the order the handler
// checks them. A flag that was removed from the handler is skipped, not
// reported: this follows the code, it does not demand a fixed list.
const keyboardGuards = [
  'activeTabIndex',
  'pendingNetworkAuth',
  'pendingMapNetworkDrive',
  'isCommandPaletteOpen',
  'isOperationsCenterOpen',
  'pendingCreateItem',
  'pendingZipCreation',
  'renameRequest',
  'contextMenuPos',
];
const keyboardRegion = hookEffectRegion(appSource, '// Keyboard Shortcuts listener', '// Context Menu trigger');
if (!keyboardRegion) {
  hookSmoke.push('src/App.tsx no longer has the keyboard shortcuts effect with a dependency array');
} else {
  const checked = [];
  for (const guard of keyboardGuards) {
    if (!new RegExp(`\\b${guard}\\b`).test(keyboardRegion.body)) continue;
    checked.push(guard);
    if (!listsDependency(keyboardRegion.deps, guard)) {
      hookSmoke.push(`the keyboard handler reads ${guard} but its dependency array does not list it`);
    }
  }
  hookInventory.push(`keyboard handler: ${checked.join(', ') || 'no guard flags found'}`);
}

// The two search callbacks read a message each to build their toast.
for (const name of ['handleNavigateToFile', 'handlePreviewFileFromSearch']) {
  const call = useCallbackRegion(appSource, name);
  if (!call) {
    hookSmoke.push(`src/App.tsx no longer declares ${name} as a useCallback with an array`);
    continue;
  }
  const messages = messagePaths(call.body);
  if (messages.size === 0) {
    hookSmoke.push(`${name} no longer reads a t.* message; update this guard`);
    continue;
  }
  for (const message of messages) {
    if (!listsDependency(call.deps, message)) {
      hookSmoke.push(`${name} reads ${message} but its dependency array does not list it`);
    }
  }
  hookInventory.push(`${name}: ${[...messages].join(', ')}`);
}

// Every hook in src that reads a `t.*` message must list that path, or the
// callback keeps the string from the render that created it: a toast in the
// previous language, or a stale message after a wording change. Three ways to
// satisfy it, and no other:
//  - list the message path itself (`t.core.navigateTo`),
//  - list `language`: `useLanguage()` returns it next to `t`, and
//  - list the whole catalog (`t`), which is rebuilt whenever the language is.
// A single message never covers its sibling, so the third rule matches the bare
// object only.
//
// This walks the whole tree instead of naming callbacks, because the two named
// ones were only the first that broke. A ref that carries `t` (`actions.t.x`,
// used by the transfer listener) is not this component's `t`, and
// `messagePaths` keeps it out.
//
// `hookCallSites` finds the calls, so a named declaration, an inline callback
// passed straight to a prop, a destructured result and `React.useMemo` are all
// read the same way. The two loops this replaced each missed a shape: the named
// loop skipped inline hooks, the effect loop only knew `useEffect`.
function sourceFiles(directory, collected = []) {
  for (const entry of fs.readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (fs.statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

/** The name a hook call is declared as, or the hook name for an inline call. */
function hookSiteName(source, site) {
  const before = source.slice(Math.max(0, site.at - 120), site.at);
  const match = before.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:React\.)?$/);
  return match ? match[1] : site.hook;
}

let messageHookCount = 0;
const messageFiles = [];
for (const file of sourceFiles('src')) {
  const source = fs.readFileSync(file, 'utf8');
  if (!/(^|[^\w$.])t\.[A-Za-z_$]/.test(source)) continue;
  const relative = file.split(path.sep).join('/');
  messageFiles.push(relative);

  for (const site of hookCallSites(source)) {
    const arrayAt = lastArrayArgumentStart(source, site.open + 1, site.close);
    if (arrayAt === null) continue;
    const arrayEnd = matchingBracket(source, arrayAt);
    if (arrayEnd === null) continue;
    const messages = messagePaths(source.slice(site.open, arrayAt));
    if (messages.size === 0) continue;
    messageHookCount += 1;
    const deps = source.slice(arrayAt, arrayEnd + 1);
    const name = hookSiteName(source, site);
    for (const message of messages) {
      // The three accepted forms live in `dependencyCoverage.mjs`; this loop
      // only reports which message the hook reads and how it was declared.
      if (!listsMessage(deps, message)) {
        hookSmoke.push(`${relative}:${site.line} ${name} reads ${message} but its dependency array does not list it`);
      }
    }
  }
}
hookInventory.push(
  `${messageHookCount} hooks read a t.* message across ${messageFiles.length} files`,
);

if (hookSmoke.length) {
  console.error('SMOKE FAIL hook dependency arrays:');
  for (const problem of hookSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
if (hookList) {
  console.log('SMOKE LIST hook dependency arrays:');
  for (const entry of hookInventory) console.log(`  ${entry}`);
}
console.log(`SMOKE PASS hook dependency arrays: ${hookInventory.length} surfaces list every value they read`);

// Dropping on the address bar navigates, but a breadcrumb segment inside it is
// an explicit folder destination and must keep copy/move. Both drag resolvers
// carry that guard, and dropping either one silently makes breadcrumb drops
// navigate instead of copying. The rule lives in DOM code no unit test can
// reach, so the two guards are asserted here.
const paneSource = fs.readFileSync('src/components/FilePane.tsx', 'utf8');
const dropHookSource = fs.readFileSync('src/hooks/useExternalFileDrop.ts', 'utf8');
const dropResolutionSmoke = [];
// The pane resolver must bail out for an explicit destination nested in the bar.
const paneGuard = /if \(explicit && bar\.contains\(explicit\)\) return null;/.test(paneSource);
if (!paneGuard) {
  dropResolutionSmoke.push(
    'src/components/FilePane.tsx lost the guard that keeps breadcrumb segments inside the bar as copy/move targets',
  );
}
// The native resolver must do the same, using its own variable names.
const hookGuard =
  /const breadcrumbInsideBar = addressBar[\s\S]{0,200}?hit\.closest<HTMLElement>\('\[data-file-drop-path\], \[data-file-drop-raw-path\]'\)/.test(dropHookSource)
  && /addressBar\.contains\(breadcrumbInsideBar\)/.test(dropHookSource);
if (!hookGuard) {
  dropResolutionSmoke.push(
    'src/hooks/useExternalFileDrop.ts lost the guard that keeps breadcrumb segments inside the bar as copy/move targets',
  );
}
if (dropResolutionSmoke.length) {
  console.error('SMOKE FAIL address bar drop precedence:');
  for (const problem of dropResolutionSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS breadcrumb segments keep copy and move while the empty bar navigates');

// The window state is written by Rust and read by a Node script. Nothing tied
// the two together: renaming the file or a field in `StoredWindowState` would
// leave `npm run window:state` reporting a file that no longer exists, or
// silently printing undefined for a field that moved. The keys are read from
// the Rust struct and compared with the ones the reader expects.
const windowStateSource = fs.readFileSync('scripts/windowState.mjs', 'utf8');
const mainRustSource = fs.readFileSync('src-tauri/src/main.rs', 'utf8');
const windowStateSmoke = [];

// Scope the search to `window_state_path`, or the first `.json` join in the
// file wins (the global shortcut config comes earlier).
const windowStatePathFn = mainRustSource.match(
  /fn window_state_path[\s\S]*?\n\}/,
)?.[0] ?? '';
const fileNameInRust = windowStatePathFn.match(/\.join\("([\w.-]+\.json)"\)/)?.[1];
const fileNameInReader = windowStateSource.match(/export const STATE_FILE = '([^']+)'/)?.[1];
if (!fileNameInRust) {
  windowStateSmoke.push('src-tauri/src/main.rs window_state_path no longer declares a .json file name');
} else if (fileNameInRust !== fileNameInReader) {
  windowStateSmoke.push(
    `the app writes ${fileNameInRust} but scripts/windowState.mjs reads ${fileNameInReader}`,
  );
}

// Every camelCase field the reader prints must exist in the Rust struct, and
// vice versa. Serde renames fields to camelCase, so the comparison is exact.
const structBlock = mainRustSource.match(/struct StoredWindowState \{([\s\S]*?)\n\}/)?.[1];
if (!structBlock) {
  windowStateSmoke.push('src-tauri/src/main.rs no longer has a StoredWindowState struct');
} else {
  const rustFields = new Set(
    [...structBlock.matchAll(/^\s{4}([a-z_]+):/gm)].map(match => match[1]),
  );
  const expected = ['monitor_name', 'monitor_x', 'monitor_y', 'monitor_width', 'monitor_height', 'width', 'height', 'maximized', 'scale_factor'];
  for (const field of expected) {
    if (!rustFields.has(field)) {
      windowStateSmoke.push(`StoredWindowState lost the ${field} field, which the reader depends on`);
    }
  }
  for (const field of rustFields) {
    if (!expected.includes(field)) {
      windowStateSmoke.push(
        `StoredWindowState gained ${field}; add it to the reader and to this guard`,
      );
    }
  }
  // The reader builds the camelCase name from the Rust snake_case one.
  for (const field of ['monitorName', 'scaleFactor']) {
    if (!windowStateSource.includes(field)) {
      windowStateSmoke.push(`scripts/windowState.mjs no longer reads ${field}`);
    }
  }
}

if (windowStateSmoke.length) {
  console.error('SMOKE FAIL window state contract:');
  for (const problem of windowStateSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS the app and the state reader agree on the file name and fields');

// The installer owns the initial Start with Windows opt-in and writes the
// same Run value and command as the app (src-tauri/src/main.rs set_autostart).
const installerSmoke = [];
const nsisConfig = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8')).bundle?.windows?.nsis ?? {};
if (nsisConfig.template !== 'installer.nsi') {
  installerSmoke.push('tauri.conf.json no longer points nsis.template at installer.nsi');
}
const installerTemplate = fs.readFileSync('src-tauri/installer.nsi', 'utf8');
if (!installerTemplate.includes('CYBERFILES_STARTUP_PAGE')) {
  installerSmoke.push('installer.nsi no longer inserts the CYBERFILES_STARTUP_PAGE hook');
}
const installerHook = fs.readFileSync('src-tauri/installer.nsh', 'utf8');
for (const required of [
  '!macro CYBERFILES_STARTUP_PAGE',
  'CYBERFILES_START_WITH_WINDOWS',
  '!define CYBERFILES_RUN_VALUE "CyberFiles"',
  'WriteRegStr HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}"',
  'DeleteRegValue HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}"',
  '--startup',
]) {
  if (!installerHook.includes(required)) {
    installerSmoke.push(`installer.nsh lost the startup registration piece: ${required}`);
  }
}
if (installerSmoke.length) {
  console.error('SMOKE FAIL installer startup contract:');
  for (const problem of installerSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS installer startup page and Run registration wiring');

// Tray Help owns a Keyboard shortcuts item that restores the main window and
// asks the renderer to open the dedicated shortcuts modal. The Rust event and
// the renderer listener are easy to rename on one side only.
const trayShortcutSmoke = [];
const trayMenuSource = fs.readFileSync('src/tray/TrayMenu.tsx', 'utf8');
const helpFlyoutStart = trayMenuSource.indexOf('id="flyout-help"');
const helpFlyoutEnd = trayMenuSource.indexOf('id="flyout-suite"', helpFlyoutStart);
const helpFlyoutSource = helpFlyoutStart >= 0 && helpFlyoutEnd > helpFlyoutStart
  ? trayMenuSource.slice(helpFlyoutStart, helpFlyoutEnd)
  : '';
if (!/runAction\('shortcuts'\)/.test(helpFlyoutSource) || !/\{t\.shortcuts\}/.test(helpFlyoutSource)) {
  trayShortcutSmoke.push('src/tray/TrayMenu.tsx Help flyout lost the localized shortcuts item');
}
if (!/"shortcuts"\s*=>\s*\{\s*reveal_main_window\(&app\);\s*let _ = app\.emit\("tray-open-shortcuts", \(\)\);\s*\}/.test(mainRustSource)) {
  trayShortcutSmoke.push('src-tauri/src/main.rs no longer handles shortcuts by revealing the window and emitting tray-open-shortcuts');
}
if (!/listen\('tray-open-shortcuts', \(\) => setIsShortcutsOpen\(true\)\)/.test(appSource)) {
  trayShortcutSmoke.push('src/App.tsx no longer opens KeyboardShortcutsModal for tray-open-shortcuts');
}
if (trayShortcutSmoke.length) {
  console.error('SMOKE FAIL tray Help shortcuts wiring:');
  for (const problem of trayShortcutSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS tray Help opens the keyboard shortcuts modal');

// Renderer isolation: the CSP must stay set and the opener must stay scoped.
// `csp: null` and `opener:default` both meant any compromised renderer could
// open any URL, so a regression back to either fails here instead of at the
// next security audit. The check reads the config it guards: an empty CSP or
// a missing capability file is a failure, not a pass.
const securitySmoke = [];
const tauriConfig = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const csp = tauriConfig.app?.security?.csp;
if (typeof csp !== 'string' || !csp.trim()) {
  securitySmoke.push('src-tauri/tauri.conf.json app.security.csp is missing or empty');
} else {
  if (!/default-src\s+'self'/.test(csp)) securitySmoke.push('CSP has no default-src \'self\'');
  if (!/script-src\s+'self'/.test(csp)) securitySmoke.push('CSP has no script-src \'self\'');
  if (/'unsafe-eval'/.test(csp)) securitySmoke.push('CSP allows \'unsafe-eval\'');
  if (!/asset:\s+http:\/\/asset\.localhost/.test(csp)) securitySmoke.push('CSP does not allow the asset protocol for previews');
  if (!/frame-src[^;]*asset:/.test(csp)) securitySmoke.push('CSP frame-src does not allow the asset protocol for PDF previews');
}
for (const capability of ['default', 'tray']) {
  const file = `src-tauri/capabilities/${capability}.json`;
  if (!fs.existsSync(file)) {
    securitySmoke.push(`${file} is missing`);
    continue;
  }
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const permissions = parsed.permissions ?? [];
  if (permissions.includes('opener:default')) {
    securitySmoke.push(`${file} still grants opener:default, which allows any URL`);
  }
  const opener = permissions.find(
    (permission) => permission && typeof permission === 'object' && permission.identifier === 'opener:allow-open-url',
  );
  if (!opener || !Array.isArray(opener.allow) || opener.allow.length === 0) {
    securitySmoke.push(`${file} has no scoped opener:allow-open-url permission`);
    continue;
  }
  for (const entry of opener.allow) {
    if (typeof entry?.url !== 'string' || !entry.url.startsWith('https://')) {
      securitySmoke.push(`${file} opener scope entry is not an https URL: ${JSON.stringify(entry)}`);
    }
    if (entry?.url?.endsWith('**') && entry.url.includes('://*')) {
      securitySmoke.push(`${file} opener scope is a wildcard host: ${entry.url}`);
    }
  }
  if (parsed.windows.includes('*')) securitySmoke.push(`${file} grants all windows`);
}
if (securitySmoke.length) {
  console.error('SMOKE FAIL renderer isolation (CSP / opener scope):');
  for (const problem of securitySmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS CSP is set and the opener is scoped to the app hosts');

// Release gate: the release workflow must land as a draft and re-assert
// that state, and the updater manifest must wait for the release's
// `published` event. A `draft: false` here would ship every tag unreviewed,
// and publishing the manifest during the tag push would point the updater
// at assets that are still hidden behind the draft.
const releaseSmoke = [];
const releaseWorkflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
const publishIndex = releaseWorkflow.indexOf('- name: Publish GitHub release');
const guardIndex = releaseWorkflow.indexOf('- name: Force draft state');
if (publishIndex === -1) {
  releaseSmoke.push('.github/workflows/release.yml has no "Publish GitHub release" step');
} else if (!/draft:\s*true/.test(releaseWorkflow.slice(publishIndex, publishIndex + 400))) {
  releaseSmoke.push('the "Publish GitHub release" step does not set draft: true');
}
if (guardIndex === -1) {
  releaseSmoke.push('the release workflow has no "Force draft state" guard');
} else if (!/gh release edit .*--draft/.test(releaseWorkflow.slice(guardIndex, guardIndex + 600))) {
  releaseSmoke.push('the draft guard does not re-assert the state with `gh release edit --draft`');
}
const buildJobStart = releaseWorkflow.indexOf('    name: Build and publish Windows installer');
const manifestJobStart = releaseWorkflow.indexOf('\n  publish_updater_manifest:');
const scanJobStart = releaseWorkflow.indexOf('\n  scan_published_release:');
const buildJob = buildJobStart !== -1 && manifestJobStart > buildJobStart
  ? releaseWorkflow.slice(buildJobStart, manifestJobStart)
  : '';
const manifestJob = manifestJobStart !== -1 && scanJobStart > manifestJobStart
  ? releaseWorkflow.slice(manifestJobStart, scanJobStart)
  : '';
if (!buildJob) {
  releaseSmoke.push('could not locate the release build job');
} else if (buildJob.includes('Publish the updater manifest')) {
  releaseSmoke.push('the tag push job still publishes the updater manifest before the release is published');
}
if (!/^on:\s*\n(?:[\s\S]*?)^  release:\s*\n\s+types:\s*\n\s+-\s+published\s*$/m.test(releaseWorkflow)) {
  releaseSmoke.push('the release workflow does not listen for the release `published` event');
}
if (!manifestJob) {
  releaseSmoke.push('the release workflow has no publish_updater_manifest job');
} else {
  if (!/if:\s*github\.event_name == 'release'/.test(manifestJob)) {
    releaseSmoke.push('the updater manifest job does not require the release event');
  }
  if (!manifestJob.includes('isDraft') || !manifestJob.includes('gh release download')) {
    releaseSmoke.push('the updater manifest job does not verify and download the published release asset');
  }
  if (!manifestJob.includes('contents/latest.json?ref=')) {
    releaseSmoke.push('the updater manifest job does not publish latest.json to the updater branch');
  }
}
if (releaseSmoke.length) {
  console.error('SMOKE FAIL release gate (draft state):');
  for (const problem of releaseSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS release lands as a draft and the updater manifest waits for the published release');
