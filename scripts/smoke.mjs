import { execFileSync } from 'node:child_process';
// Minimal deterministic smoke check for CyberFiles.
// Verifies that the repo still has its entry points and the core domain vocabulary.
import fs from 'node:fs';
import path from 'node:path';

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

// The global keyboard handler reads a set of modal and tab flags before it acts.
// Each one it reads must also be in its dependency array: the effect captured a
// copy at subscribe time, so a flag read but not listed is the copy from an
// earlier render. That is how the handler could fire while a modal was open
// (fixed in #53), and it is a one-line regression to reintroduce.
const keyboardEffectStart = appSource.indexOf('// Keyboard Shortcuts listener');
const keyboardEffect = keyboardEffectStart === -1
  ? ''
  : appSource.slice(keyboardEffectStart, appSource.indexOf('// Context Menu trigger', keyboardEffectStart));
// The array opener is `}, [` and the body is everything before it. Both halves
// are needed: the body is what reads the flags, the tail is what lists them.
const keyboardArrayAt = keyboardEffect.lastIndexOf('}, [');
const keyboardBody = keyboardArrayAt === -1 ? keyboardEffect : keyboardEffect.slice(0, keyboardArrayAt);
const keyboardDeps = keyboardArrayAt === -1 ? '' : keyboardEffect.slice(keyboardArrayAt);
const keyboardSmoke = [];
if (!keyboardEffect || keyboardArrayAt === -1) {
  keyboardSmoke.push('src/App.tsx no longer has the keyboard shortcuts effect with a dependency array');
} else {
  // The flags the handler reads before invoking an action. Every one of them
  // gates a shortcut while a modal is open.
  const guards = [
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
  for (const guard of guards) {
    const read = new RegExp(`\\b${guard}\\b`).test(keyboardBody);
    if (!read) continue; // a guard that was removed is not this check's problem
    const listed = new RegExp(`(^|[^\\w$.])${guard}([^\\w$]|$)`).test(keyboardDeps);
    if (!listed) {
      keyboardSmoke.push(`the keyboard handler reads ${guard} but its dependency array does not list it`);
    }
  }
}
if (keyboardSmoke.length) {
  console.error('SMOKE FAIL keyboard handler dependencies:');
  for (const problem of keyboardSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS the keyboard handler lists every modal and tab flag it reads');

// A `t.*` message read inside a `useCallback` must be listed in its array, or
// the callback keeps showing the string from the render that created it: a
// toast in the previous language, or a stale message after a wording change.
// The dependency guard checks this with the AST; this asserts the two search
// callbacks by name, so a refactor that renames or inlines them is noticed here
// as well as there.
function useCallbackParts(source, name) {
  const start = source.indexOf(`const ${name} = useCallback(`);
  if (start === -1) return null;
  // The callback body closes with `  }, [` at the start of a line, and the array
  // runs to the following `]);`.
  const bodyEnd = source.indexOf('\n  }, [', start);
  if (bodyEnd === -1) return null;
  const arrayEnd = source.indexOf(']);', bodyEnd);
  if (arrayEnd === -1) return null;
  return {
    body: source.slice(start, bodyEnd),
    deps: source.slice(bodyEnd, arrayEnd + 3),
  };
}

const searchCallbackSmoke = [];
for (const name of ['handleNavigateToFile', 'handlePreviewFileFromSearch']) {
  const parts = useCallbackParts(appSource, name);
  if (!parts) {
    searchCallbackSmoke.push(`src/App.tsx no longer declares ${name} as a useCallback`);
    continue;
  }
  const messages = new Set();
  // `t.core.navigateTo.replace(...)` reads `t.core.navigateTo`; the method call
  // is not part of the message path, so the match stops at the last property.
  for (const match of parts.body.matchAll(/\bt\.[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)) {
    const path = match[0];
    // Drop a trailing `.replace`/`.split`-style method when it is followed by `(`.
    const after = parts.body.slice(match.index + path.length, match.index + path.length + 1);
    messages.add(after === '(' ? path.slice(0, path.lastIndexOf('.')) : path);
  }
  if (messages.size === 0) {
    searchCallbackSmoke.push(`${name} no longer reads a t.* message; update this guard`);
    continue;
  }
  for (const message of messages) {
    if (!parts.deps.includes(message)) {
      searchCallbackSmoke.push(`${name} reads ${message} but its dependency array does not list it`);
    }
  }
}
if (searchCallbackSmoke.length) {
  console.error('SMOKE FAIL search callback messages:');
  for (const problem of searchCallbackSmoke) console.error(` - ${problem}`);
  process.exit(1);
}
console.log('SMOKE PASS the search callbacks list every message they read');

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
