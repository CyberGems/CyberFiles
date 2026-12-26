// Desktop end-to-end test for CyberFiles.
//
// It drives the real Tauri application through Microsoft Edge WebDriver
// (Windows/WebView2) and exercises the flows a file manager lives by:
// navigate, open a context menu, create, rename and copy. Assertions read the
// final state from the filesystem and from the app's own persistent store, not
// from the DOM.
//
// How the app is driven: WebDriver's "launch" mode (tauri-driver) does not
// enable the WebView2 DevTools endpoint on a CI service session, and neither
// does WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS. So this test uses Microsoft's
// documented "attach" mode: the app is built once with `npm run build:e2e`,
// which sets `additionalBrowserArgs` to `--remote-debugging-port=0` (wry passes
// those options explicitly), the test launches CyberFiles itself, reads the
// port from DevToolsActivePort in the isolated profile, starts msedgedriver,
// and creates a session with `ms:edgeOptions.debuggerAddress` pointing at it.
//
// Isolation: the app runs against a throwaway profile. `APPDATA` points inside
// a temp directory (the Rust side resolves its config directory from
// `APPDATA`), and `WEBVIEW2_USER_DATA_FOLDER` puts the webview profile there
// too, so neither the user's config nor the user's localStorage is touched.
// The temp directory is removed in `finally`, also when the test fails.
//
// Determinism: CyberFiles has no SQLite database; its persistent store is JSON
// config files plus WebView2 localStorage. The test therefore seeds real state
// instead of rows: files on disk before launch, and inside the session it
// dismisses onboarding with a real Escape key and writes the settings the
// scenario needs before reloading. No network and no user data are involved.
//
// Requirements on the machine:
//   - an E2E debug build:  npm run build:e2e
//   - msedgedriver matching the installed WebView2 runtime (downloaded into
//     src-tauri/target/e2e-tools automatically when it is not on PATH; set
//     MSEDGEDRIVER to use an existing one).

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebDriver, WebDriverError, KEYS, ELEMENT_KEY } from './webdriver.mjs';
import { extractFromZip } from './zip.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const appExe = process.env.CYBERFILES_E2E_APP ?? path.join(repoRoot, 'src-tauri', 'target', 'debug', 'CyberFiles.exe');
const toolsDir = process.env.CYBERFILES_E2E_TOOLS ?? path.join(repoRoot, 'src-tauri', 'target', 'e2e-tools');

const SELECTORS = {
  activePane: '[data-active-pane="true"]',
  addressBar: '.cyberfiles-address-bar',
  pathInput: 'input[data-paste-and-go="true"]',
  fileItem: '[data-file-item][data-file-id]',
  fileName: '[data-file-name]',
  menu: '[role="menu"]',
  menuItem: '[role="menuitem"]',
  dialog: '[role="dialog"]',
  onboarding: 'section[role="dialog"][aria-labelledby="welcome-title"]',
};

const CONFIG_IDENTIFIER = 'com.cybergems.cyberfiles';
const WINDOW_STATE_FILE = 'cyberfiles-window.json';
const RECOVERY_SNAPSHOT_FILE = 'cyberfiles-recovery.json';
const ONBOARDING_STATE_FILE = 'cyberfiles-onboarding.json';

const HELP_LANGUAGES = ['en', 'es', 'de', 'fr', 'it', 'pt'];
const HELP_THEMES = ['cyberfiles', 'gray', 'light'];
const HELP_TRAY_KEYS = [
  'trayMenu.shortcuts',
  'trayMenu.docs',
  'trayMenu.faq',
  'trayMenu.changelog',
  'trayMenu.issues',
  'about.copyDiagnostics',
  null,
  'githubStar.idle',
  'trayMenu.website',
  'trayMenu.donate',
  null,
  'trayMenu.pinTray',
  null,
  'trayMenu.checkUpdates',
  'trayMenu.about',
];
const HELP_MORE_KEYS = [
  'trayMenu.shortcuts',
  'trayMenu.docs',
  'trayMenu.faq',
  'trayMenu.changelog',
  'trayMenu.issues',
  'about.copyDiagnostics',
  null,
  'githubStar.idle',
  'trayMenu.website',
  null,
  'trayMenu.pinTray',
  null,
  'trayMenu.checkUpdates',
  'trayMenu.about',
];

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function log(message) {
  console.log(`[e2e] ${message}`);
}

function fail(message) {
  throw new Error(message);
}

async function waitFor(check, { timeoutMs = 20_000, intervalMs = 200, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function isNoSuchElement(error) {
  return error instanceof WebDriverError && ['no such element', 'stale element reference'].includes(error.value?.error);
}

function isStale(error) {
  return error instanceof WebDriverError && error.value?.error === 'stale element reference';
}

function isNoSuchWindow(error) {
  return error instanceof WebDriverError && error.value?.error === 'no such window';
}

/**
 * The React tree re-renders between a WebDriver find and the command that uses
 * the element, which invalidates the handle. Every interaction that holds an
 * element reference is retried from a fresh lookup instead of failing the run.
 */
async function retryStale(action, { attempts = 6, label = 'interaction' } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      if (!isStale(error)) throw error;
      lastError = error;
      await sleep(150);
    }
  }
  throw new Error(`${label} kept going stale after ${attempts} attempts: ${lastError?.message}`);
}

/** Distinct free ports, claimed at the same time so the OS cannot hand out one twice. */
async function freePorts(count) {
  const servers = [];
  const ports = [];
  try {
    for (let index = 0; index < count; index += 1) {
      const server = net.createServer();
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      ports.push(server.address().port);
    }
    return ports;
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  }
}

/** PIDs of the CyberFiles executable, ours or a pre-existing one. */
function cyberFilesPids() {
  try {
    const output = execFileSync('tasklist', ['/FI', 'IMAGENAME eq CyberFiles.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return [...output.matchAll(/^"CyberFiles\.exe","(\d+)"/gim)].map(match => Number(match[1]));
  } catch {
    return [];
  }
}

function killTree(pid) {
  if (!pid) return;
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // Already gone.
  }
}

/**
 * The suite allows one instance of the app at a time, and the single-instance
 * mutex is machine-wide: a running copy would swallow the test launch. This is
 * the app under work, so its instances are stopped here (AGENTS.md).
 */
async function stopExistingInstances() {
  if (cyberFilesPids().length === 0) return;
  log('stopping the running CyberFiles instance so the test build owns the single-instance lock');
  try {
    execFileSync('taskkill', ['/IM', 'CyberFiles.exe', '/F'], { stdio: 'ignore' });
  } catch {
    // It may have exited between the check and the kill.
  }
  await waitFor(() => cyberFilesPids().length === 0, { timeoutMs: 10_000, label: 'the previous CyberFiles instance to exit' });
}

function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The installed WebView2 runtime version; msedgedriver must match it. */
function detectWebView2Version() {
  const roots = [
    path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'EdgeWebView', 'Application'),
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft', 'EdgeWebView', 'Application'),
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const versions = fs.readdirSync(root).filter(name => /^\d+\.\d+\.\d+\.\d+$/.test(name)).sort(compareVersions);
    if (versions.length > 0) return versions.at(-1);
  }
  try {
    const output = execFileSync('reg', [
      'query',
      'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
      '/v',
      'pv',
    ], { encoding: 'utf8' });
    const match = output.match(/pv\s+REG_SZ\s+([\d.]+)/i);
    if (match) return match[1];
  } catch {
    // Fall through to the explicit error below.
  }
  return null;
}

async function download(url, destination) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  fs.writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
}

/** Text from an HTTP body that may be UTF-8 or UTF-16LE (the msedgedriver endpoints differ). */
async function responseText(response) {
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}

function driverVersion(binary) {
  try {
    return execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** msedgedriver from the env, a version matched to WebView2, or the PATH. */
async function ensureMsedgedriver() {
  if (process.env.MSEDGEDRIVER) {
    if (!fs.existsSync(process.env.MSEDGEDRIVER)) fail(`MSEDGEDRIVER points to a missing file: ${process.env.MSEDGEDRIVER}`);
    log(`msedgedriver version: ${driverVersion(process.env.MSEDGEDRIVER)}`);
    return process.env.MSEDGEDRIVER;
  }

  // A driver on PATH (CI images ship one) may not match the installed WebView2
  // runtime, and a mismatch fails at session creation with a generic
  // "DevToolsActivePort file doesn't exist". The version matched to WebView2
  // wins over whatever happens to be on PATH.
  const version = detectWebView2Version();
  log(`WebView2 runtime: ${version ?? 'not detected'}`);
  if (version) {
    const cached = path.join(toolsDir, `msedgedriver-${version}`, 'msedgedriver.exe');
    try {
      if (fs.existsSync(cached)) {
        log(`msedgedriver version: ${driverVersion(cached)}`);
        return cached;
      }
      log(`downloading msedgedriver for WebView2 ${version}`);
      const candidates = [version];
      try {
        const response = await fetch(`https://msedgedriver.microsoft.com/LATEST_RELEASE_${version.split('.')[0]}`);
        if (response.ok) {
          const latest = (await responseText(response)).trim();
          if (latest && !candidates.includes(latest)) candidates.push(latest);
        }
      } catch {
        // Only the exact version is tried.
      }

      const zipPath = path.join(toolsDir, `edgedriver-${version}.zip`);
      fs.mkdirSync(toolsDir, { recursive: true });
      let lastError = null;
      for (const candidate of candidates) {
        try {
          await download(`https://msedgedriver.microsoft.com/${candidate}/edgedriver_win64.zip`, zipPath);
          const extracted = extractFromZip(zipPath, 'msedgedriver.exe', cached);
          fs.rmSync(zipPath, { force: true });
          if (extracted) {
            log(`msedgedriver version: ${driverVersion(cached)}`);
            return cached;
          }
          lastError = new Error('the archive did not contain msedgedriver.exe');
          log(`msedgedriver ${candidate}: the archive did not contain msedgedriver.exe`);
        } catch (error) {
          lastError = error;
          log(`msedgedriver ${candidate} download failed: ${error.message}`);
        }
      }
      log(`could not download a matching msedgedriver (${lastError?.message ?? 'unknown error'}); falling back to PATH`);
    } catch (error) {
      log(`could not prepare a matching msedgedriver (${error.message}); falling back to PATH`);
    }
  }

  try {
    const found = execFileSync('where', ['msedgedriver.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0]?.trim();
    if (found && fs.existsSync(found)) {
      const driver = driverVersion(found);
      const webViewMajor = version?.split('.')[0];
      const driverMajor = /(\d+)\./.exec(driver)?.[1];
      if (webViewMajor && driverMajor && driverMajor !== webViewMajor) {
        log(`warning: msedgedriver ${driver} does not match WebView2 ${version}; session creation may fail`);
      }
      log(`msedgedriver version: ${driver}`);
      return found;
    }
  } catch {
    // Reported below.
  }
  fail('msedgedriver was not found and could not be downloaded. Set MSEDGEDRIVER to a driver matching the installed WebView2 runtime.');
}

/** Full command lines of the processes with this executable name, for diagnostics. */
function processCommandLines(imageName) {
  try {
    const output = execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='${imageName}'" | Select-Object -ExpandProperty CommandLine`,
    ], { encoding: 'utf8' });
    return output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Starts the app with an isolated profile and a DevTools endpoint, attaches a
 * WebDriver session to it, and selects the main window (the app also has two
 * hidden tray windows).
 */
async function openSession({ profile, drivers, label }) {
  const [driverPort] = await freePorts(1);

  const app = spawn(appExe, [], {
    env: {
      ...process.env,
      APPDATA: profile.appdata,
      WEBVIEW2_USER_DATA_FOLDER: profile.webview2,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const appLog = [];
  const collectApp = chunk => {
    appLog.push(String(chunk));
    if (appLog.length > 200) appLog.shift();
  };
  app.stdout.on('data', collectApp);
  app.stderr.on('data', collectApp);

  const driver = spawn(drivers.msedgedriver, [`--port=${driverPort}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  const driverLog = [];
  const collectDriver = chunk => {
    driverLog.push(String(chunk));
    if (driverLog.length > 200) driverLog.shift();
  };
  driver.stdout.on('data', collectDriver);
  driver.stderr.on('data', collectDriver);

  const webdriver = new WebDriver(`http://127.0.0.1:${driverPort}`);
  let debugPort = 0;
  try {
    // `--remote-debugging-port=0` makes WebView2 choose a port and publish it
    // next to the profile. A missing file means this is not the E2E build (or
    // WebView2 refused the option), so the message names the build command.
    const devtoolsPortFile = path.join(profile.webview2, 'EBWebView', 'DevToolsActivePort');
    try {
      debugPort = await waitFor(() => {
        const port = Number(fs.readFileSync(devtoolsPortFile, 'utf8').split(/\r?\n/)[0]);
        return port > 0 ? port : null;
      }, { timeoutMs: 60_000, label: `${label}: the WebView2 DevTools port (is this the npm run build:e2e binary?)` });
    } catch (error) {
      if (app.exitCode !== null) throw new Error(`the app exited with code ${app.exitCode}`);
      throw error;
    }

    await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`).catch(() => null);
      return response?.ok ? true : false;
    }, { timeoutMs: 30_000, label: `${label}: the WebView2 DevTools endpoint` });

    await waitFor(async () => {
      await webdriver.status();
      return true;
    }, { timeoutMs: 30_000, label: `${label}: msedgedriver to accept connections` });

    await webdriver.newSession({
      'ms:edgeChromium': true,
      browserName: 'webview2',
      'ms:edgeOptions': { debuggerAddress: `127.0.0.1:${debugPort}` },
    });

    // The session attaches to the first webview; the tray windows are also
    // webviews, so switch to the one that renders the main interface.
    await waitFor(async () => {
      const handles = await webdriver.raw('GET', webdriver.path('/window/handles'));
      for (const handle of handles) {
        await webdriver.raw('POST', webdriver.path('/window'), { handle });
        const isMain = await webdriver.execute(`return Boolean(document.querySelector('${SELECTORS.activePane}'));`);
        if (isMain) return true;
      }
      return false;
    }, { timeoutMs: 60_000, label: `${label}: the main window to render` });

    return { webdriver, driver, app, profile, label };
  } catch (error) {
    const appLines = processCommandLines('CyberFiles.exe');
    const webviewLines = processCommandLines('msedgewebview2.exe')
      .filter(line => line.includes('webview-exe-name=CyberFiles'))
      .slice(0, 1)
      .map(line => line.replace(/^".*?msedgewebview2\.exe"\s*/, ''));
    let listening = '';
    try {
      listening = execFileSync('netstat', ['-ano'], { encoding: 'utf8' })
        .split(/\r?\n/).filter(line => line.includes(`:${debugPort}`)).join('\n');
    } catch {
      // No netstat output is fine; this is only a hint.
    }
    killTree(app.pid);
    killTree(driver.pid);
    throw new Error(`${label}: ${error.message}\napp exit code: ${app.exitCode}\napp processes:\n${appLines.join('\n')}\nwebview2 args:\n${webviewLines.join('\n')}\nport ${debugPort}:\n${listening || '(not listening)'}\n--- app output ---\n${appLog.join('').slice(-2000)}\n--- driver output ---\n${driverLog.join('').slice(-2000)}`);
  }
}

async function closeSession(session) {
  if (!session) return;
  try {
    await session.webdriver.deleteSession();
  } catch {
    // Best effort; the app may already be gone.
  }
  killTree(session.driver.pid);
  killTree(session.app.pid);
  await waitFor(() => !cyberFilesPids().includes(session.app.pid), { timeoutMs: 15_000, label: `${session.label}: the app to stop` }).catch(() => {});
}

async function quitApp(session) {
  const { webdriver, app } = session;
  const hasExited = () => app.exitCode !== null || !cyberFilesPids().includes(app.pid);
  // Alt+F4 is the Windows quit gesture the app handles explicitly. The quit
  // command refuses while a transfer is running, so the chord is retried a few
  // times instead of assuming the first one landed.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    // The window can close between two driver commands, so a closed-window
    // error means the quit landed; the process check below decides.
    try {
      await webdriver.execute('document.activeElement?.blur?.(); document.body.focus();');
      await webdriver.performActions([{
        type: 'key',
        id: 'keyboard',
        actions: [
          { type: 'keyDown', value: KEYS.Alt },
          { type: 'keyDown', value: KEYS.F4 },
          { type: 'keyUp', value: KEYS.F4 },
          { type: 'keyUp', value: KEYS.Alt },
        ],
      }]);
      await webdriver.releaseActions();
    } catch (error) {
      if (!isNoSuchWindow(error)) throw error;
    }
    const exited = await waitFor(() => hasExited(), { timeoutMs: 8_000, label: 'the app to quit' }).then(() => true).catch(() => false);
    if (exited) return;
    log(`quit attempt ${attempt} did not close the app; retrying`);
  }
  fail('the app did not quit after Alt+F4, so the clean-quit state could not be verified');
}

async function pressKey(session, key) {
  const { webdriver } = session;
  await webdriver.performActions([{
    type: 'key',
    id: 'keyboard',
    actions: [
      { type: 'keyDown', value: key },
      { type: 'keyUp', value: key },
    ],
  }]);
  await webdriver.releaseActions();
}

async function clickElement(session, element) {
  // Native WebDriver click: it targets the element's in-view center point, so
  // it does not depend on how viewport coordinates map to CSS pixels under
  // display scaling.
  await session.webdriver.click(element);
}

/**
 * Clicks near the left edge of an element through an element-origin pointer
 * action. The address bar needs it: its center can land on a breadcrumb button,
 * which navigates instead of opening the path editor.
 */
async function clickElementLeftEdge(session, element) {
  const rect = await session.webdriver.rect(element);
  await session.webdriver.performActions([{
    type: 'pointer',
    id: 'mouse',
    parameters: { pointerType: 'mouse' },
    actions: [
      { type: 'pointerMove', duration: 0, origin: { [ELEMENT_KEY]: element }, x: Math.round(-(rect.width / 2) + 6), y: 0 },
      { type: 'pointerDown', button: 0 },
      { type: 'pointerUp', button: 0 },
    ],
  }]);
  await session.webdriver.releaseActions();
}

async function rightClickElement(session, element) {
  await session.webdriver.performActions([{
    type: 'pointer',
    id: 'mouse',
    parameters: { pointerType: 'mouse' },
    actions: [
      // An element origin is measured from its in-view center point, so the
      // click lands on the element whatever the display scale factor is.
      { type: 'pointerMove', duration: 0, origin: { [ELEMENT_KEY]: element }, x: 0, y: 0 },
      { type: 'pointerDown', button: 2 },
      { type: 'pointerUp', button: 2 },
    ],
  }]);
  await session.webdriver.releaseActions();
}

/** The row of the active pane whose visible name is `name`. */
async function findFileRow(session, name) {
  const { webdriver } = session;
  const pane = await webdriver.findElement(SELECTORS.activePane);
  const rows = await webdriver.findElementsFrom(pane, SELECTORS.fileItem);
  const stem = name.replace(/\.[^.]+$/, '');
  for (const row of rows) {
    try {
      const labels = await webdriver.findElementsFrom(row, SELECTORS.fileName);
      if (labels.length === 0) continue;
      const label = (await webdriver.text(labels[0])).trim();
      if (label === name || label === stem) return row;
    } catch (error) {
      if (isNoSuchElement(error)) return null;
      throw error;
    }
  }
  return null;
}

async function waitForFileRow(session, name) {
  return waitFor(() => findFileRow(session, name), { label: `${session.label}: the "${name}" row` });
}

async function waitForFileRowGone(session, name) {
  return waitFor(async () => (await findFileRow(session, name)) === null, { label: `${session.label}: the "${name}" row to disappear` });
}

/** What the active pane shows, for a failure that would otherwise be a bare timeout. */
async function paneState(session) {
  return session.webdriver.execute(`
    const pane = document.querySelector('[data-active-pane="true"]');
    const bar = pane?.querySelector('.cyberfiles-address-bar');
    const segments = bar ? [...bar.querySelectorAll('button[data-file-drop-raw-path]')] : [];
    const editing = pane?.querySelector('input[data-paste-and-go]');
    return {
      breadcrumb: segments.at(-1)?.getAttribute('data-file-drop-raw-path') ?? null,
      editing: Boolean(editing),
      input: editing?.value ?? null,
      items: pane?.querySelectorAll('[data-file-item]').length ?? 0,
      rows: [...(pane?.querySelectorAll('[data-file-item] [data-file-name]') ?? [])].map(row => row.textContent).slice(0, 20),
      text: pane?.innerText?.replace(/\s+/g, ' ').slice(0, 400) ?? null,
      dialogs: [...document.querySelectorAll('[role="dialog"]')].map(dialog => dialog.innerText?.slice(0, 120)),
      toasts: [...document.querySelectorAll('[role="status"], [role="alert"]')].map(toast => toast.innerText?.slice(0, 120)),
    };
  `);
}

/**
 * Calls the app's own list_directory command through its IPC, to tell a
 * backend listing problem from a frontend rendering one.
 */
async function nativeListing(session, directory) {
  try {
    return await session.webdriver.execute(`
      const invoke = window.__TAURI_INTERNALS__?.invoke;
      if (!invoke) return { error: 'no __TAURI_INTERNALS__.invoke' };
      try {
        const result = await invoke('list_directory', { path: arguments[0] });
        return {
          root: result.rootPath,
          count: result.entries?.length ?? 0,
          names: (result.entries ?? []).slice(0, 10).map(entry => entry.name),
          counts: result.counts,
        };
      } catch (error) {
        return { error: String(error) };
      }
    `, [directory]);
  } catch (error) {
    return { error: error.message };
  }
}

/**
 * Navigates the active pane and waits for a known row. A single retry absorbs
 * a keystroke lost to a re-render; if both attempts fail, the pane state is
 * reported instead of a bare timeout.
 */
async function navigateAndExpectRow(session, directory, rowName) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await navigateActivePane(session, directory);
    const row = await waitFor(() => findFileRow(session, rowName), { timeoutMs: 30_000, label: `${session.label}: the "${rowName}" row` }).catch(() => null);
    if (row) return row;
    log(`navigation attempt ${attempt} did not list "${rowName}"; retrying`);
  }
  fail(`the active pane did not list "${rowName}" after navigating to ${directory}: pane=${JSON.stringify(await paneState(session))} native=${JSON.stringify(await nativeListing(session, directory))}`);
}

async function navigateActivePane(session, directory) {
  const { webdriver } = session;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await retryStale(async () => {
      const bar = await webdriver.findElement(`${SELECTORS.activePane} ${SELECTORS.addressBar}`);
      await clickElementLeftEdge(session, bar);
    }, { label: 'clicking the address bar' });
    const input = await waitFor(async () => {
      try {
        return await webdriver.findElement(`${SELECTORS.activePane} ${SELECTORS.pathInput}`);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 5_000, label: 'the address bar input' }).catch(() => null);
    if (!input) {
      log(`address bar edit mode did not open on attempt ${attempt}; retrying`);
      continue;
    }
    // Select-all first: a retry must replace the text, not append to it.
    // Ctrl+A is not used because the app handles it globally (select all
    // files in the pane). The keys go to the element found a moment ago: the
    // editor closes on blur, so re-finding it first only widens the gap.
    try {
      // Two calls: WebDriver holds a modifier until the end of the text it is
      // sent with, so Shift from the select-all sequence must be released
      // before the path is typed.
      await webdriver.sendKeys(input, selectAllKeySequence());
      await webdriver.sendKeys(input, `${directory}${KEYS.Enter}`);
      return;
    } catch (error) {
      if (!isStale(error)) throw error;
      log(`address bar input went stale on attempt ${attempt}; retrying`);
    }
  }
  fail(`the address bar editor did not accept the path: ${JSON.stringify(await paneState(session))}`);
}

/** End, then Shift+Home: selects the whole input without the app's Ctrl+A handler seeing it. */
function selectAllKeySequence() {
  return `${KEYS.End}${KEYS.Shift}${KEYS.Home}`;
}

/** Types into the element matched by `css`, re-finding it when a render invalidates it. */
async function typeIntoCss(session, css, chunks, { clear = false, label = css } = {}) {
  const { webdriver } = session;
  await retryStale(async () => {
    const element = await waitFor(async () => {
      try {
        return await webdriver.findElement(css);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label });
    if (clear) await webdriver.clear(element);
    for (const chunk of chunks) await webdriver.sendKeys(element, chunk);
  }, { label: `typing into ${label}` });
}

/** Clicks the element matched by `css`, re-finding it when a render invalidates it. */
async function clickCss(session, css, { label = css } = {}) {
  const { webdriver } = session;
  await retryStale(async () => {
    const element = await waitFor(async () => {
      try {
        return await webdriver.findElement(css);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label });
    await clickElement(session, element);
  }, { label: `clicking ${label}` });
}

/**
 * Settings panel regression: tab switching, live search across the grouped
 * sections, the collapsible Appearance groups, and Escape layering inside the
 * color picker. Runs in the real WebView2 window.
 */
async function checkSettingsPanel(session) {
  const { webdriver } = session;
  // Start from English so the copy assertions are stable after the Help checks.
  await reloadMainInLanguage(session, 'en');
  await webdriver.execute(`localStorage.removeItem('cyberfiles_settings_group_open_v1');`);

  await retryStale(async () => {
    const button = await webdriver.findElement('header.cyberfiles-title-bar button[aria-label="Open settings"]');
    await clickElement(session, button);
  }, { label: 'opening Settings' });
  await waitFor(() => webdriver.execute(`return Boolean(document.querySelector('.cyberfiles-settings-panel'));`), {
    label: 'the Settings panel',
  });

  const tabs = await webdriver.execute(`return [...document.querySelectorAll('.cyberfiles-settings-panel [role="tab"]')].map(tab => tab.id);`);
  const expectedTabs = [
    'settings-tab-general',
    'settings-tab-appearance',
    'settings-tab-navigation',
    'settings-tab-folders',
    'settings-tab-shortcuts',
    'settings-tab-system',
  ];
  if (JSON.stringify(tabs) !== JSON.stringify(expectedTabs)) {
    fail(`Settings tabs changed: ${JSON.stringify(tabs)}`);
  }

  await webdriver.execute(`document.getElementById('settings-tab-appearance')?.click();`);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const appearance = panel?.querySelector('[data-settings-tab-content="appearance"]');
    const general = panel?.querySelector('[data-settings-tab-content="general"]');
    return Boolean(appearance && !appearance.hidden && general?.hidden)
      && document.getElementById('settings-tab-appearance')?.getAttribute('aria-selected') === 'true';
  `), { label: 'the Appearance tab to become active' });

  const groupState = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')].map(heading => {
      const toggle = heading.querySelector('button[aria-controls]');
      return { label: heading.textContent.trim(), expanded: toggle?.getAttribute('aria-expanded') ?? null };
    });
  `);
  const collapsedLabels = groupState.filter(group => group.expanded === 'false').map(group => group.label);
  if (groupState.length !== 4 || !collapsedLabels.includes('Interface') || !collapsedLabels.includes('File list appearance')) {
    fail(`Appearance groups did not render with the expected collapsed defaults: ${JSON.stringify(groupState)}`);
  }

  await webdriver.execute(`document.getElementById('settings-tab-navigation')?.click();`);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return !panel?.querySelector('[data-settings-tab-content="navigation"]')?.hidden
      && document.getElementById('settings-tab-navigation')?.getAttribute('aria-selected') === 'true';
  `), { label: 'the Navigation tab to become active' });
  const navigationGroups = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return [...panel.querySelectorAll('[data-settings-tab-content="navigation"] [data-settings-group-label]')].map(heading => {
      const toggle = heading.querySelector('button[aria-controls]');
      return { label: heading.textContent.trim(), expanded: toggle?.getAttribute('aria-expanded') ?? null };
    });
  `);
  const navigationCollapsed = navigationGroups.filter(group => group.expanded === 'false').map(group => group.label);
  if (navigationGroups.length !== 2
    || !navigationCollapsed.includes('File list interaction')
    || !navigationGroups.some(group => group.label === 'Tabs and navigation' && group.expanded === 'true')) {
    fail(`Navigation groups did not render with the expected collapsed defaults: ${JSON.stringify(navigationGroups)}`);
  }

  await webdriver.execute(`document.getElementById('settings-tab-system')?.click();`);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const system = panel?.querySelector('[data-settings-tab-content="system"]');
    const labels = [...(system?.querySelectorAll('[data-settings-group-label]') ?? [])].map(label => label.textContent.trim());
    return Boolean(system && !system.hidden && labels.includes('Windows integration'))
      && document.getElementById('settings-tab-system')?.getAttribute('aria-selected') === 'true';
  `), { label: 'the System tab and its Windows integration group' });
  const systemGroups = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return [...panel.querySelectorAll('[data-settings-tab-content="system"] [data-settings-group-label]')].map(heading => {
      const toggle = heading.querySelector('button[aria-controls]');
      return { label: heading.textContent.trim(), expanded: toggle?.getAttribute('aria-expanded') ?? null };
    });
  `);
  const systemCollapsed = systemGroups.filter(group => group.expanded === 'false').map(group => group.label);
  if (systemGroups.length !== 3 || !systemCollapsed.includes('Windows integration')) {
    fail(`System groups did not render with the expected collapsed defaults: ${JSON.stringify(systemGroups)}`);
  }

  await webdriver.execute(`document.getElementById('settings-tab-appearance')?.click();`);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return !panel?.querySelector('[data-settings-tab-content="appearance"]')?.hidden
      && document.getElementById('settings-tab-appearance')?.getAttribute('aria-selected') === 'true';
  `), { label: 'the Appearance tab to return' });

  await typeIntoCss(session, '#settings-search', ['Win+E'], { clear: true, label: 'the Settings search field' });
  const searchState = await waitFor(async () => {
    const state = await webdriver.execute(`
      const panel = document.querySelector('.cyberfiles-settings-panel');
      if (!panel) return null;
      const status = [...panel.querySelectorAll('[role="status"]')].map(node => node.textContent.trim()).join(' | ');
      const headings = [...panel.querySelectorAll('[data-settings-search-category-heading]')]
        .filter(node => node.offsetParent !== null)
        .map(node => node.textContent.trim());
      const units = [...panel.querySelectorAll('[data-settings-search-unit]')]
        .filter(unit => !unit.querySelector('[data-settings-search-unit]'))
        .filter(unit => !unit.hasAttribute('data-settings-search-hidden') && unit.offsetParent !== null)
        .map(unit => unit.textContent.trim().replace(/\\s+/g, ' '));
      return { status, headings, units };
    `);
    if (!state) return null;
    return state.units.length === 2 && state.status.includes('2 results') ? state : null;
  }, { timeoutMs: 10_000, label: 'the Win+E search to return the two Windows integration settings' });
  if (searchState.headings.length !== 1 || searchState.headings[0] !== 'System') {
    fail(`the Win+E search showed unexpected categories: ${JSON.stringify(searchState.headings)}`);
  }
  if (!searchState.units.every(text => text.includes('Win+E'))) {
    fail(`the Win+E search returned unrelated settings: ${JSON.stringify(searchState.units)}`);
  }

  await pressKey(session, KEYS.Escape);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return Boolean(panel)
      && document.getElementById('settings-search')?.value === ''
      && !panel.querySelector('[data-settings-search-category-heading]');
  `), { timeoutMs: 8_000, label: 'Escape to clear the Settings search without closing the panel' });

  const expanded = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const heading = [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')]
      .find(node => node.textContent.trim() === 'File list appearance');
    const toggle = heading?.querySelector('button[aria-controls]');
    if (!toggle) return false;
    if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    return true;
  `);
  if (!expanded) fail('the File list appearance group could not be expanded');
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const heading = [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')]
      .find(node => node.textContent.trim() === 'File list appearance');
    return heading?.querySelector('button[aria-controls]')?.getAttribute('aria-expanded') === 'true';
  `), { timeoutMs: 5_000, label: 'the File list appearance group to expand' });

  const openedPicker = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const button = [...panel.querySelectorAll('button[aria-label="Open color picker"]')]
      .find(node => !node.disabled && node.offsetParent !== null);
    if (!button) return false;
    button.closest('[data-settings-search-unit]')?.scrollIntoView({ block: 'center' });
    button.click();
    return true;
  `);
  if (!openedPicker) fail('the color picker trigger is missing from Appearance');

  const picker = await waitFor(async () => {
    const state = await webdriver.execute(`
      const popover = document.querySelector('[data-color-picker-popover]');
      const panel = document.querySelector('.cyberfiles-settings-panel');
      if (!popover || !panel) return null;
      const rect = popover.getBoundingClientRect();
      return {
        visible: getComputedStyle(popover).visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
        inBody: popover.parentElement === document.body,
        inBounds: rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth,
        rect: {
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        },
      };
    `);
    return state?.visible ? state : null;
  }, { timeoutMs: 8_000, label: 'the color picker popover to open visibly' });
  if (!picker.inBody) fail(`the color picker popover is not rendered in a body portal: ${JSON.stringify(picker)}`);
  if (!picker.inBounds) fail(`the color picker popover escaped the viewport: ${JSON.stringify(picker)}`);

  await pressKey(session, KEYS.Escape);
  await waitFor(() => webdriver.execute(`
    return Boolean(document.querySelector('.cyberfiles-settings-panel'))
      && !document.querySelector('[data-color-picker-popover]');
  `), { timeoutMs: 8_000, label: 'Escape to close only the color picker' });

  await pressKey(session, KEYS.Escape);
  await waitFor(() => webdriver.execute(`return !document.querySelector('.cyberfiles-settings-panel');`), {
    timeoutMs: 8_000,
    label: 'Settings to close after Escape',
  });

  await retryStale(async () => {
    const button = await webdriver.findElement('header.cyberfiles-title-bar button[aria-label="Open settings"]');
    await clickElement(session, button);
  }, { label: 'reopening Settings' });
  await waitFor(() => webdriver.execute(`return Boolean(document.querySelector('.cyberfiles-settings-panel'));`), {
    label: 'the reopened Settings panel',
  });
  await webdriver.execute(`document.getElementById('settings-tab-appearance')?.click();`);
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    return !panel?.querySelector('[data-settings-tab-content="appearance"]')?.hidden
      && document.getElementById('settings-tab-appearance')?.getAttribute('aria-selected') === 'true';
  `), { label: 'the reopened Appearance tab' });
  const persistedState = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const heading = [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')]
      .find(node => node.textContent.trim() === 'File list appearance');
    return heading?.querySelector('button[aria-controls]')?.getAttribute('aria-expanded') ?? null;
  `);
  if (persistedState !== 'true') {
    fail(`the expanded Appearance group was not remembered after reopening Settings: ${persistedState}`);
  }
  const collapsedAgain = await webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const heading = [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')]
      .find(node => node.textContent.trim() === 'File list appearance');
    const toggle = heading?.querySelector('button[aria-controls]');
    if (!toggle) return false;
    toggle.click();
    return true;
  `);
  if (!collapsedAgain) fail('the persisted Appearance group could not be collapsed again');
  await waitFor(() => webdriver.execute(`
    const panel = document.querySelector('.cyberfiles-settings-panel');
    const heading = [...panel.querySelectorAll('[data-settings-tab-content="appearance"] [data-settings-group-label]')]
      .find(node => node.textContent.trim() === 'File list appearance');
    return heading?.querySelector('button[aria-controls]')?.getAttribute('aria-expanded') === 'false';
  `), { timeoutMs: 5_000, label: 'the persisted Appearance group to collapse again' });
  await pressKey(session, KEYS.Escape);
  await waitFor(() => webdriver.execute(`return !document.querySelector('.cyberfiles-settings-panel');`), {
    timeoutMs: 8_000,
    label: 'Settings to close after the persistence check',
  });
  log(`Settings panel: 6 tabs, grouped defaults, search, persisted collapse state and color picker Escape verified (picker ${picker.rect.left},${picker.rect.top}..${picker.rect.right},${picker.rect.bottom})`);
}

async function clickFileRow(session, name) {
  await retryStale(async () => clickElement(session, await waitForFileRow(session, name)), { label: `clicking the "${name}" row` });
}

async function rightClickFileRow(session, name) {
  await retryStale(async () => rightClickElement(session, await waitForFileRow(session, name)), { label: `right-clicking the "${name}" row` });
}

async function waitForPathOnDisk(filePath, label = filePath) {
  return waitFor(() => fs.existsSync(filePath), { timeoutMs: 25_000, label: `${label} to appear on disk` });
}

async function waitForPathGone(filePath, label = filePath) {
  return waitFor(() => !fs.existsSync(filePath), { timeoutMs: 25_000, label: `${label} to disappear from disk` });
}

function catalogValue(catalog, dottedPath) {
  return dottedPath.split('.').reduce((value, segment) => value?.[segment], catalog);
}

function assertHelpRows(label, rows, catalog, keys) {
  if (rows.length !== keys.length) {
    fail(`${label} has ${rows.length} rows, expected ${keys.length}: ${JSON.stringify(rows)}`);
  }
  keys.forEach((key, index) => {
    const row = rows[index];
    if (key === null) {
      if (row.type !== 'separator') fail(`${label} row ${index + 1} must be a separator, got ${JSON.stringify(row)}`);
      return;
    }
    if (row.type !== 'item') fail(`${label} row ${index + 1} must be an item, got ${JSON.stringify(row)}`);
    const expected = catalogValue(catalog, key);
    if (row.label !== expected) {
      fail(`${label} row ${index + 1} is ${JSON.stringify(row.label)}, expected ${JSON.stringify(expected)}`);
    }
    if (row.clipped) fail(`${label} row ${index + 1} (${row.label}) is clipped`);
    if (!row.nowrap) fail(`${label} row ${index + 1} (${row.label}) allows wrapping`);
    if (key === 'trayMenu.website' && (!row.icon.includes('gem') || row.icon.includes('globe'))) {
      fail(`${label} website icon is ${JSON.stringify(row.icon)}, expected the suite gem glyph`);
    }
  });
}

async function switchToWindow(session, selector, label) {
  const { webdriver } = session;
  return waitFor(async () => {
    let handles;
    try {
      handles = await webdriver.raw('GET', webdriver.path('/window/handles'));
    } catch {
      return null;
    }
    for (const handle of handles) {
      try {
        await webdriver.raw('POST', webdriver.path('/window'), { handle });
        const matches = await webdriver.execute(`return Boolean(document.querySelector(${JSON.stringify(selector)}));`);
        if (matches) return handle;
      } catch {
        // A closed webview handle is skipped; the retry catches a window that is still loading.
      }
    }
    return null;
  }, { timeoutMs: 30_000, label });
}

async function reloadMainInLanguage(session, code, theme = null) {
  const { webdriver } = session;
  await switchToWindow(session, SELECTORS.activePane, 'the main window for the Help checks');
  const storage = theme
    ? `localStorage.setItem('cyberfiles_lang', ${JSON.stringify(code)});
       localStorage.setItem('cyberfiles_theme', ${JSON.stringify(theme)});`
    : `localStorage.setItem('cyberfiles_lang', ${JSON.stringify(code)});`;
  await webdriver.execute(storage);
  await webdriver.refresh();
  const themeCheck = theme
    ? `&& document.documentElement.dataset.theme === ${JSON.stringify(theme)}`
    : '';
  await waitFor(async () => {
    try {
      return await webdriver.execute(`
        return Boolean(document.querySelector('[data-active-pane="true"]'))
          && Boolean(document.querySelector('header.cyberfiles-title-bar button[aria-haspopup="menu"]'))
          ${themeCheck};
      `);
    } catch {
      return false;
    }
  }, { timeoutMs: 60_000, label: `the main window in ${code}${theme ? `/${theme}` : ''}` });
}

async function reloadTrayInLanguage(session, code, theme = null) {
  const { webdriver } = session;
  await switchToWindow(session, '.tray-root', 'the tray menu window for the Help checks');
  const storage = theme
    ? `localStorage.setItem('cyberfiles_lang', ${JSON.stringify(code)});
       localStorage.setItem('cyberfiles_theme', ${JSON.stringify(theme)});`
    : `localStorage.setItem('cyberfiles_lang', ${JSON.stringify(code)});`;
  await webdriver.execute(storage);
  await webdriver.refresh();
  const themeCheck = theme
    ? `&& document.documentElement.dataset.theme === ${JSON.stringify(theme)}`
    : '';
  await waitFor(async () => {
    try {
      return await webdriver.execute(`
        return Boolean(document.querySelector('.tray-card'))
          && Boolean(document.querySelector('[aria-controls="flyout-help"]'))
          ${themeCheck};
      `);
    } catch {
      return false;
    }
  }, { timeoutMs: 30_000, label: `the tray menu in ${code}${theme ? `/${theme}` : ''}` });
}

async function measureMoreHelp(session, code) {
  const { webdriver } = session;
  const opened = await webdriver.execute(`
    const button = document.querySelector('header.cyberfiles-title-bar button[aria-haspopup="menu"]');
    if (!button) return false;
    button.click();
    return true;
  `);
  if (!opened) fail(`the More menu button is missing in ${code}`);
  await waitFor(async () => {
    try {
      return await webdriver.execute(`return Boolean(document.querySelector('header.cyberfiles-title-bar [role="menu"]'));`);
    } catch {
      return false;
    }
  }, { timeoutMs: 5_000, label: `the More menu in ${code}` });
  const menuHeightBefore = await webdriver.execute(`
    return document.querySelector('header.cyberfiles-title-bar [role="menu"]')?.getBoundingClientRect().height ?? 0;
  `);
  const helpOpened = await webdriver.execute(`
    const menu = document.querySelector('header.cyberfiles-title-bar [role="menu"]');
    const trigger = menu?.querySelector('button[aria-haspopup="menu"]');
    if (!trigger) return false;
    trigger.click();
    return true;
  `);
  if (!helpOpened) fail(`the More Help trigger is missing in ${code}`);
  await waitFor(async () => {
    try {
      return await webdriver.execute(`
        const help = document.querySelector('.window-titlebar-help-flyout');
        return Boolean(help && help.parentElement === document.body);
      `);
    } catch {
      return false;
    }
  }, { timeoutMs: 5_000, label: `the More Help flyout in ${code}` });
  const measurement = await webdriver.execute(`
    const header = document.querySelector('header.cyberfiles-title-bar');
    const menu = header.querySelector('[role="menu"]');
    const help = document.querySelector('.window-titlebar-help-flyout');
    const labelOf = (child) => child.querySelector('span.flex-1') ?? child.querySelector('span');
    const rowFor = (child) => {
      if (child.getAttribute('role') === 'separator') return { type: 'separator' };
      if (!child.matches('button[role="menuitem"]')) return null;
      const labelEl = labelOf(child);
      const label = (labelEl?.textContent ?? child.textContent ?? '').trim();
      const labelRect = labelEl?.getBoundingClientRect();
      const childRect = child.getBoundingClientRect();
      const clipped = !labelEl
        || labelEl.scrollWidth > labelEl.clientWidth + 1
        || child.scrollWidth > child.clientWidth + 1
        || (labelRect && labelRect.right > childRect.right + 0.5);
      const svg = child.querySelector('svg');
      return {
        type: 'item',
        label,
        icon: svg ? (svg.getAttribute('class') || '') : '',
        clipped,
        nowrap: labelEl ? getComputedStyle(labelEl).whiteSpace === 'nowrap' : false,
      };
    };
    const topRows = [...menu.children]
      .filter(child => child.matches('button[role="menuitem"]'))
      .map(rowFor);
    const helpRect = help.getBoundingClientRect();
    const helpRows = [...help.children]
      .map((child) => {
        const row = rowFor(child);
        if (row?.type === 'item' && child.getBoundingClientRect().right > helpRect.right + 0.5) {
          row.clipped = true;
        }
        return row;
      })
      .filter(Boolean);
    const menuRect = menu.getBoundingClientRect();
    const gap = helpRect.right <= menuRect.left
      ? menuRect.left - helpRect.right
      : helpRect.left - menuRect.right;
    const overlapsMore = helpRect.left < menuRect.right - 1 && helpRect.right > menuRect.left + 1;
    const root = document.documentElement;
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--color-neutral-900)';
    document.body.appendChild(probe);
    const themedSurface = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      theme: root.dataset.theme,
      helpBackground: getComputedStyle(help).backgroundColor,
      menuBackground: getComputedStyle(menu).backgroundColor,
      themedSurface,
      topLabels: topRows.map(row => row.label),
      topRows,
      helpRows,
      menuWidth: menuRect.width,
      menuLeft: menuRect.left,
      menuRight: menuRect.right,
      helpWidth: helpRect.width,
      helpLeft: helpRect.left,
      helpRight: helpRect.right,
      helpTop: helpRect.top,
      helpBottom: helpRect.bottom,
      gap,
      overlapsMore,
      insideViewport: helpRect.left >= -0.5
        && helpRect.right <= window.innerWidth + 0.5
        && helpRect.top >= -0.5
        && helpRect.bottom <= window.innerHeight + 0.5,
      moreHeightBefore: ${JSON.stringify(menuHeightBefore)},
      moreHeightAfter: menuRect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: menu.scrollWidth,
      clientWidth: menu.clientWidth,
    };
  `);
  await webdriver.execute(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));`).catch(() => {});
  return {
    ...measurement,
    moreHeightUnchanged: Math.abs(measurement.moreHeightAfter - menuHeightBefore) <= 1,
  };
}

async function measureTrayHelp(session, code) {
  const { webdriver } = session;
  let waitError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const opened = await webdriver.execute(`
      const trigger = document.querySelector('[aria-controls="flyout-help"]');
      if (!trigger) return false;
      trigger.click();
      return true;
    `);
    if (!opened) fail(`the tray Help trigger is missing in ${code}`);
    try {
      await waitFor(async () => {
        try {
          return await webdriver.execute(`
            const help = document.getElementById('flyout-help');
            if (!help?.classList.contains('is-open')) return false;
            const transform = getComputedStyle(help).transform;
            return transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
          `);
        } catch {
          return false;
        }
      }, { timeoutMs: 5_000, label: `the tray Help flyout in ${code}` });
      waitError = null;
      break;
    } catch (error) {
      waitError = error;
      await sleep(150);
    }
  }
  if (waitError) throw waitError;
  return webdriver.execute(`
    const card = document.querySelector('.tray-card');
    const slot = document.querySelector('.tray-flyout-slot');
    const help = document.getElementById('flyout-help');
    const stage = document.querySelector('.tray-stage');
    const group = help?.querySelector(':scope > .tray-group') ?? help;
    const rowFor = (child) => {
      if (child.getAttribute('role') === 'separator' || child.classList.contains('tray-sub-sep')) {
        return { type: 'separator' };
      }
      if (!child.matches('button[role="menuitem"]')) return null;
      const labelEl = child.querySelector('.tray-item-label');
      const label = (labelEl?.textContent ?? child.textContent ?? '').trim();
      const labelRect = labelEl?.getBoundingClientRect();
      const childRect = child.getBoundingClientRect();
      const clipped = !labelEl
        || labelEl.scrollWidth > labelEl.clientWidth + 1
        || child.scrollWidth > child.clientWidth + 1
        || (labelRect && labelRect.right > childRect.right + 0.5);
      const svg = child.querySelector('svg');
      return {
        type: 'item',
        label,
        icon: svg ? (svg.getAttribute('class') || '') : '',
        clipped,
        nowrap: labelEl ? getComputedStyle(labelEl).whiteSpace === 'nowrap' : false,
      };
    };
    const rows = [...group.children].map(rowFor).filter(Boolean);
    const cardRect = card.getBoundingClientRect();
    const slotRect = slot.getBoundingClientRect();
    const helpRect = help.getBoundingClientRect();
    const side = stage?.dataset.flyoutSide || 'left';
    const gap = side === 'left' ? cardRect.left - helpRect.right : helpRect.left - cardRect.right;
    const root = document.documentElement;
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--tray-bg)';
    document.body.appendChild(probe);
    const themedSurface = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      theme: root.dataset.theme,
      cardBackground: getComputedStyle(card).backgroundColor,
      helpBackground: getComputedStyle(help).backgroundColor,
      themedSurface,
      rows,
      side,
      cardWidth: cardRect.width,
      slotWidth: slotRect.width,
      helpWidth: helpRect.width,
      gap,
      cardRect: { left: cardRect.left, right: cardRect.right },
      slotRect: { left: slotRect.left, right: slotRect.right },
      helpRect: { left: helpRect.left, right: helpRect.right },
      insideSlot: helpRect.left >= slotRect.left - 0.5 && helpRect.right <= slotRect.right + 0.5,
      scrollWidth: help.scrollWidth,
      clientWidth: help.clientWidth,
    };
  `);
}

async function checkHelpMenus(session) {
  const catalogs = Object.fromEntries(HELP_LANGUAGES.map(code => [
    code,
    JSON.parse(fs.readFileSync(path.join(repoRoot, 'src', 'locales', `${code}.json`), 'utf8')),
  ]));
  for (const code of HELP_LANGUAGES) {
    const catalog = catalogs[code];
    const moreSurfaces = new Set();
    const traySurfaces = new Set();
    for (const theme of HELP_THEMES) {
      const label = `${code}/${theme}`;
      await reloadMainInLanguage(session, code, theme);
      const more = await measureMoreHelp(session, label);
      if (more.theme !== theme) {
        fail(`More Help in ${label} reports theme ${JSON.stringify(more.theme)}`);
      }
      if (more.helpBackground !== more.menuBackground || more.helpBackground !== more.themedSurface) {
        fail(`More Help in ${label} does not use the active theme surface: ${JSON.stringify({
          help: more.helpBackground,
          menu: more.menuBackground,
          themed: more.themedSurface,
        })}`);
      }
      moreSurfaces.add(more.helpBackground);
      const donate = catalogValue(catalog, 'trayMenu.donate');
      if (more.topLabels[0] !== donate) {
        fail(`More menu in ${label} must start with ${JSON.stringify(donate)}, got ${JSON.stringify(more.topLabels)}`);
      }
      if (more.topRows.some(row => row.clipped)) {
        fail(`More menu in ${label} clips a top-level label: ${JSON.stringify(more.topRows)}`);
      }
      if (more.topRows.some(row => !row.nowrap)) {
        fail(`More menu in ${label} allows a label to wrap: ${JSON.stringify(more.topRows)}`);
      }
      if (more.menuLeft < -1 || more.menuRight > more.viewportWidth + 1) {
        fail(`More menu in ${label} leaves the viewport: left=${more.menuLeft} right=${more.menuRight} viewport=${more.viewportWidth}`);
      }
      if (more.scrollWidth > more.clientWidth + 1) {
        fail(`More menu in ${label} overflows: ${more.scrollWidth} > ${more.clientWidth}`);
      }
      assertHelpRows(`More Help in ${label}`, more.helpRows, catalog, HELP_MORE_KEYS);
      if (more.overlapsMore) fail(`More Help flyout in ${label} overlaps the More menu: ${JSON.stringify(more)}`);
      if (more.gap < 2 || more.gap > 16) fail(`More Help flyout in ${label} gap to More menu is ${more.gap}px, expected ~6px`);
      if (!more.insideViewport) fail(`More Help flyout in ${label} leaves the viewport: ${JSON.stringify(more)}`);
      if (!more.moreHeightUnchanged) fail(`More Help flyout in ${label} changed the More menu height (${more.moreHeightBefore} -> ${more.moreHeightAfter})`);

      await reloadTrayInLanguage(session, code, theme);
      const tray = await measureTrayHelp(session, label);
      if (tray.theme !== theme) {
        fail(`tray Help in ${label} reports theme ${JSON.stringify(tray.theme)}`);
      }
      if (tray.helpBackground !== tray.cardBackground || tray.cardBackground !== tray.themedSurface) {
        fail(`tray Help in ${label} does not use the active theme surface: ${JSON.stringify({
          help: tray.helpBackground,
          card: tray.cardBackground,
          themed: tray.themedSurface,
        })}`);
      }
      traySurfaces.add(tray.helpBackground);
      if (Math.abs(tray.slotWidth - 360) > 0.5) {
        fail(`tray flyout slot in ${label} is ${tray.slotWidth}px, expected 360px`);
      }
      if (tray.helpWidth > tray.slotWidth + 0.5) {
        fail(`tray Help card in ${label} is ${tray.helpWidth}px, wider than the ${tray.slotWidth}px slot`);
      }
      if (!tray.insideSlot) fail(`tray Help card in ${label} leaves the flyout slot: ${JSON.stringify(tray)}`);
      if (Math.abs(tray.gap - 4) > 0.75) {
        fail(`tray Help card in ${label} sits ${tray.gap}px from the main card, expected 4px: ${JSON.stringify(tray)}`);
      }
      if (tray.scrollWidth > tray.clientWidth + 1) {
        fail(`tray Help card in ${label} overflows: ${tray.scrollWidth} > ${tray.clientWidth}`);
      }
      assertHelpRows(`tray Help in ${label}`, tray.rows, catalog, HELP_TRAY_KEYS);
      log(`Help menus ${label}: tray card ${Math.round(tray.helpWidth)}px / slot ${Math.round(tray.slotWidth)}px, More ${Math.round(more.menuWidth)}px`);
    }
    if (moreSurfaces.size !== HELP_THEMES.length) {
      fail(`More Help in ${code} did not change surface across themes: ${JSON.stringify([...moreSurfaces])}`);
    }
    if (traySurfaces.size !== HELP_THEMES.length) {
      fail(`tray Help in ${code} did not change surface across themes: ${JSON.stringify([...traySurfaces])}`);
    }
  }
  await switchToWindow(session, SELECTORS.activePane, 'the main window after the Help checks');
}

function createProfile() {
  // %TEMP% on the CI runner contains an 8.3 short name (RUNNER~1). Keeping it
  // as-is exercises the canonical-path handling in the listing: the pane must
  // adopt the long root the backend reports instead of showing an empty folder.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberfiles-e2e-'));
  const profile = {
    root,
    appdata: path.join(root, 'appdata'),
    webview2: path.join(root, 'webview2'),
    workspace: path.join(root, 'workspace'),
    left: path.join(root, 'workspace', 'left'),
    right: path.join(root, 'workspace', 'right'),
  };
  for (const directory of [profile.appdata, profile.webview2, profile.left, profile.right]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  // Real files the app will list, create next to, rename and copy.
  fs.writeFileSync(path.join(profile.left, 'left-seed.txt'), 'cyberfiles desktop e2e\n');
  fs.writeFileSync(path.join(profile.right, 'right-seed.txt'), 'cyberfiles desktop e2e\n');
  return profile;
}

/** What the webview wrote to its own log, for a failure that left no other trace. */
function webviewDiagnostics(profile) {
  const lines = [];
  try {
    const debugLog = path.join(profile.webview2, 'EBWebView', 'chrome_debug.log');
    if (fs.existsSync(debugLog)) {
      lines.push('chrome_debug.log (tail):');
      lines.push(fs.readFileSync(debugLog, 'utf8').split(/\r?\n/).slice(-30).join('\n'));
    }
  } catch (error) {
    lines.push(`webview diagnostics failed: ${error.message}`);
  }
  return lines.join('\n');
}

async function runScenario({ profile, drivers }) {
  const session = await openSession({ profile, drivers, label: 'scenario launch' });
  try {
    const { webdriver } = session;

    // 0. Prepare the session. Onboarding is dismissed with Escape (the same
    // path a user takes), then the settings the scenario needs are seeded:
    // no unsaved-changes prompt on quit, and a predictable starting location.
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.onboarding);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 15_000, label: 'the onboarding dialog on first run' });
    await pressKey(session, KEYS.Escape);
    await waitFor(async () => {
      try {
        await webdriver.findElement(SELECTORS.onboarding);
        return false;
      } catch (error) {
        if (isNoSuchElement(error)) return true;
        throw error;
      }
    }, { label: 'onboarding to close' });
    const onboardingPath = path.join(profile.appdata, CONFIG_IDENTIFIER, ONBOARDING_STATE_FILE);
    await waitFor(() => {
      try {
        return JSON.parse(fs.readFileSync(onboardingPath, 'utf8')).completed === true;
      } catch {
        return false;
      }
    }, { label: 'the native onboarding completion flag to be saved' });

    const seeded = await webdriver.execute(`
      localStorage.setItem('cyberfiles_auto_save_workspace_v1', 'true');
      localStorage.setItem('cyberfiles_startup_behavior_v1', 'home');
      return {
        autoSave: localStorage.getItem('cyberfiles_auto_save_workspace_v1'),
      };
    `);
    if (seeded?.autoSave !== 'true') {
      fail(`could not seed the profile settings: ${JSON.stringify(seeded)}`);
    }
    // The React state reads these at mount, so the page is reloaded once.
    await webdriver.refresh();
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.activePane);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 60_000, label: 'the interface to render after the seed reload' });
    await waitFor(async () => {
      try {
        await webdriver.findElement(SELECTORS.onboarding);
        return false;
      } catch (error) {
        if (isNoSuchElement(error)) return true;
        throw error;
      }
    }, { label: 'onboarding to stay closed after the native completion reload' });
    log('onboarding dismissed and scenario settings seeded');

    // 1. Navigate the active pane to the seeded folder through the address bar.
    await navigateAndExpectRow(session, profile.left, 'left-seed.txt');
    log('navigated to the seeded folder');

    // 2. The app's own context menu on an editable text field: it must offer
    // the shared text actions and a chosen action must really edit the field.
    await retryStale(async () => {
      const bar = await webdriver.findElement(`${SELECTORS.activePane} ${SELECTORS.addressBar}`);
      await clickElementLeftEdge(session, bar);
    }, { label: 'clicking the address bar' });
    const pathInput = await waitFor(async () => {
      try {
        return await webdriver.findElement(`${SELECTORS.activePane} ${SELECTORS.pathInput}`);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label: 'the address bar input' });
    await webdriver.sendKeys(pathInput, 'e2e-text-menu');
    await webdriver.sendKeys(pathInput, selectAllKeySequence());
    const selection = await webdriver.execute(`
      const input = document.querySelector('input[data-paste-and-go]');
      return input ? { start: input.selectionStart, end: input.selectionEnd, length: input.value.length } : null;
    `);
    if (!selection || selection.length === 0 || selection.start !== 0 || selection.end !== selection.length) {
      fail(`the address bar text is not fully selected: ${JSON.stringify(selection)}`);
    }
    await rightClickElement(session, pathInput);
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.menu);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label: 'the text field context menu after a right click' });
    const textMenuLabels = await retryStale(async () => {
      const menu = await webdriver.findElement(SELECTORS.menu);
      const items = await webdriver.findElementsFrom(menu, SELECTORS.menuItem);
      return Promise.all(items.map(item => webdriver.text(item).then(text => text.trim())));
    }, { label: 'reading the text field menu items' });
    // Undo, Redo, Copy, Paste, Paste and go (address fields only), Select all, Delete.
    if (textMenuLabels.length < 6) fail(`the text field menu offers only ${textMenuLabels.length} entries`);
    if (textMenuLabels.some(label => !label)) fail(`the text field menu has an entry without a label: ${JSON.stringify(textMenuLabels)}`);
    await retryStale(async () => {
      const menu = await webdriver.findElement(SELECTORS.menu);
      const items = await webdriver.findElementsFrom(menu, SELECTORS.menuItem);
      const deleteItem = items.at(-1);
      if (await webdriver.attribute(deleteItem, 'disabled') !== null) {
        fail('the Delete entry is disabled although the field has a selection');
      }
      await clickElement(session, deleteItem);
    }, { label: 'clicking Delete in the text field menu' });
    await waitFor(async () => {
      const value = await webdriver.execute(`return document.querySelector('input[data-paste-and-go]')?.value ?? null;`);
      return value === '';
    }, { label: 'the Delete menu action to empty the field' });
    await pressKey(session, KEYS.Escape);
    await waitForFileRow(session, 'left-seed.txt');
    log(`text field menu offered ${textMenuLabels.length} entries and Delete emptied the field`);

    // 3. Right click a row: the app's own context menu must open, and close.
    await rightClickFileRow(session, 'left-seed.txt');
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.menu);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label: 'the context menu after a right click' });
    const menuItems = await retryStale(async () => {
      const currentMenu = await webdriver.findElement(SELECTORS.menu);
      return webdriver.findElementsFrom(currentMenu, SELECTORS.menuItem);
    }, { label: 'reading the context menu items' });
    if (menuItems.length === 0) fail('the context menu opened without any menu item');
    await pressKey(session, KEYS.Escape);
    await waitFor(async () => {
      try {
        await webdriver.findElement(SELECTORS.menu);
        return false;
      } catch (error) {
        if (isNoSuchElement(error)) return true;
        throw error;
      }
    }, { label: 'the context menu to close' });
    log(`right-click menu opened with ${menuItems.length} items and closed with Escape`);

    // 4. Create a folder with F7 and the create dialog.
    await clickFileRow(session, 'left-seed.txt');
    await pressKey(session, KEYS.F7);
    await typeIntoCss(session, `${SELECTORS.dialog} input`, [selectAllKeySequence(), 'e2e-folder'], { label: 'the new-folder name' });
    const typedName = await webdriver.execute(`return document.querySelector('[role="dialog"] input')?.value ?? null;`);
    if (typedName !== 'e2e-folder') fail(`the new-folder dialog holds "${typedName}" instead of the typed name`);
    await clickCss(session, `${SELECTORS.dialog} button[type="submit"]`, { label: 'the create button' });
    const createdFolder = path.join(profile.left, 'e2e-folder');
    await waitForPathOnDisk(createdFolder);
    await waitForFileRow(session, 'e2e-folder');
    log('created e2e-folder with F7 and verified it on disk');

    // 5. Rename it with F2 and the inline editor. The click must settle
    // row focus before F2 is pressed: on the slower CI runner the key
    // could land while the selection from the create step was still the
    // rename target of nothing, and the editor never opened (the same
    // timeout also failed on main before this wait existed). F2 is
    // re-pressed a bounded number of times until the editor appears.
    await clickFileRow(session, 'e2e-folder');
    await waitFor(async () => webdriver.execute(`
      const rows = [...document.querySelectorAll('[data-active-pane="true"] [data-file-item]')];
      const row = rows.find(candidate => {
        const label = candidate.querySelector('[data-file-name]')?.textContent?.trim();
        return label === 'e2e-folder' || label === 'e2e-folder.txt';
      });
      return row?.getAttribute('data-focused') === 'true';
    `), { timeoutMs: 15_000, label: 'the e2e-folder row to hold focus' });
    let renameEditor = null;
    for (let attempt = 1; attempt <= 3 && !renameEditor; attempt += 1) {
      await pressKey(session, KEYS.F2);
      renameEditor = await waitFor(async () => {
        try {
          return await webdriver.findElement(`${SELECTORS.fileItem} form input[type="text"]`);
        } catch (error) {
          if (isNoSuchElement(error)) return null;
          throw error;
        }
      }, { timeoutMs: 6_000, label: 'the inline rename editor' }).catch(() => null);
      if (!renameEditor) log(`rename editor did not open on F2 attempt ${attempt}; retrying`);
    }
    if (!renameEditor) fail('the inline rename editor never opened after F2');
    // The Enter that commits the rename destroys the editor mid-command, so the
    // driver can answer "element not interactable" for a rename that did land.
    // Type the name, verify it, and commit with a global Enter instead.
    const renameInput = `${SELECTORS.fileItem} form input[type="text"]`;
    await typeIntoCss(session, renameInput, [selectAllKeySequence(), 'e2e-renamed'], { label: 'the inline rename editor' });
    const pendingName = await webdriver.execute(`return document.querySelector('${renameInput}')?.value ?? null;`);
    if (pendingName !== 'e2e-renamed') fail(`the rename editor holds "${pendingName}" instead of the new name`);
    await pressKey(session, KEYS.Enter);
    const renamedFolder = path.join(profile.left, 'e2e-renamed');
    await waitForPathOnDisk(renamedFolder);
    await waitForPathGone(createdFolder);
    await waitForFileRowGone(session, 'e2e-folder');
    await waitForFileRow(session, 'e2e-renamed');
    log('renamed it to e2e-renamed with F2 and verified the old name is gone');

    // 6. Copy it to the other pane with F5.
    await pressKey(session, KEYS.Tab);
    await navigateAndExpectRow(session, profile.right, 'right-seed.txt');
    await pressKey(session, KEYS.Tab);
    await clickFileRow(session, 'e2e-renamed');
    await pressKey(session, KEYS.F5);
    const copiedFolder = path.join(profile.right, 'e2e-renamed');
    await waitForPathOnDisk(copiedFolder);
    if (!fs.statSync(copiedFolder).isDirectory()) fail(`${copiedFolder} is not a directory after the copy`);
    log('copied it to the opposite pane with F5 and verified it on disk');

    // 6b. The Help submenu standard in both surfaces, in every shipped language and theme.
    await checkHelpMenus(session);
    log('Help menus match the suite standard in six languages and three themes without clipping');

    // 6c. Settings panel: tabs, live search, collapsible groups and Escape layering.
    await checkSettingsPanel(session);

    // 7. The live recovery snapshot exists before quitting...
    const recoveryPath = path.join(profile.appdata, CONFIG_IDENTIFIER, RECOVERY_SNAPSHOT_FILE);
    await waitFor(() => fs.existsSync(recoveryPath), { timeoutMs: 15_000, label: 'the live recovery snapshot before quitting' });

    // 8. ...and a clean Alt+F4 quit removes it and saves the window state.
    await quitApp(session);
    const windowStatePath = path.join(profile.appdata, CONFIG_IDENTIFIER, WINDOW_STATE_FILE);
    const windowState = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'));
    if (!(windowState.width > 0) || !(windowState.height > 0)) {
      fail(`the saved window state has no usable size: ${JSON.stringify(windowState)}`);
    }
    if (fs.existsSync(recoveryPath)) fail('the recovery snapshot survived a clean quit');
    log('clean quit saved the window state and removed the recovery snapshot');
  } catch (error) {
    try {
      log(`pane state: ${JSON.stringify(await paneState(session))}`);
      log(`diagnostics: ${webviewDiagnostics(profile)}`);
      const shot = path.join(profile.root, 'failure.png');
      fs.writeFileSync(shot, Buffer.from(await session.webdriver.screenshot(), 'base64'));
      log(`failure screenshot: ${shot}`);
    } catch {
      // The session may already be gone; the original error is what matters.
    }
    throw error;
  } finally {
    await closeSession(session);
  }
}

async function main() {
  if (process.platform !== 'win32') {
    fail('The CyberFiles desktop E2E test needs Windows: the app and its WebView2 driver are Windows-only.');
  }
  if (!fs.existsSync(appExe)) {
    fail(`The app binary is missing: ${appExe}\nBuild it first with: npm run build:desktop (or set CYBERFILES_E2E_APP).`);
  }

  const drivers = { msedgedriver: await ensureMsedgedriver() };
  log(`app:      ${appExe}`);
  log(`native:   ${drivers.msedgedriver}`);

  const profile = createProfile();
  log(`profile:  ${profile.root}`);
  try {
    await stopExistingInstances();
    await runScenario({ profile, drivers });
    log('PASS');
  } finally {
    if (process.env.CYBERFILES_E2E_KEEP_PROFILE === '1') {
      log(`keeping the profile for inspection: ${profile.root}`);
    } else {
      try {
        // WebView2 can hold its files for a moment after the process exits;
        // the retry options cover that window.
        fs.rmSync(profile.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
      } catch (error) {
        log(`could not remove the profile (${error.message}); it is left at ${profile.root}`);
      }
    }
  }
}

/**
 * Leaves once the work is done. WebView2 child processes inherit the stdio
 * handles, so a pipe can outlive the script and keep the CI step open; the
 * timer does not hold the event loop by itself but exits it if a handle does.
 */
function finish(code) {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 100).unref();
}

main().then(
  () => finish(0),
  error => {
    console.error(`[e2e] FAIL: ${error.message}`);
    finish(1);
  },
);
