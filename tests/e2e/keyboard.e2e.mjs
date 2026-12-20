// Keyboard Everywhere pilot for CyberFiles (runtime layer).
//
// Drives the real Tauri app through the same WebDriver attach harness as
// desktop.e2e.mjs (see below for how the app is driven, isolated and
// seeded; that setup contract is shared), but asserts the keyboard
// contract: arrow/Home/End row navigation, Ctrl+A selection, Tab pane
// switching, F7 create with Enter submit, Escape cancel, the F7 scope
// guard behind an open dialog, F2 rename by keyboard alone, F5 copy,
// the command palette focus trap, and Settings open/Escape behaviour.
// Assertions read final state (disk, data-focused/data-selected rows,
// live focus), not DOM presence alone. Mouse clicks remain only as
// setup (address-bar navigation and row selection), mirroring the
// main scenario. Focus trap/restore goes through the shared
// useDialogFocusTrap hook (capture in a layout effect, restore in a
// passive cleanup); Settings additionally takes initial focus in its
// search field and closes Escape-first by layers. The static layer is
// scripts/check-keyboard.mjs.
//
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

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function log(message) {
  console.log(`[keyboard-e2e] ${message}`);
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

async function expandZip(zipPath, destination) {
  fs.mkdirSync(destination, { recursive: true });
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destination}' -Force`], { stdio: 'ignore' });
}

/** The first file with this name anywhere under `directory`. */
function findFileRecursive(directory, fileName) {
  if (!fs.existsSync(directory)) return null;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, fileName);
      if (found) return found;
    } else if (entry.name.toLowerCase() === fileName.toLowerCase()) {
      return full;
    }
  }
  return null;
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
          await expandZip(zipPath, path.dirname(cached));
          fs.rmSync(zipPath, { force: true });
          if (!fs.existsSync(cached)) {
            // Expand-Archive can keep the archive's folder layout; accept it anywhere.
            const extracted = findFileRecursive(path.dirname(cached), 'msedgedriver.exe');
            if (extracted && extracted !== cached) fs.copyFileSync(extracted, cached);
          }
          if (fs.existsSync(cached)) {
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
      log(`msedgedriver version: ${driverVersion(found)}`);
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
  fs.writeFileSync(path.join(profile.left, 'alpha.txt'), 'cyberfiles keyboard pilot\n');
  fs.writeFileSync(path.join(profile.left, 'beta.txt'), 'cyberfiles keyboard pilot\n');
  fs.writeFileSync(path.join(profile.left, 'gamma.txt'), 'cyberfiles keyboard pilot\n');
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


const KB_KEYS = {
  ...KEYS,
  Control: '\uE009',
  ArrowDown: '\uE015',
  ArrowUp: '\uE013',
};

async function pressChord(session, modifierKey, key) {
  const { webdriver } = session;
  await webdriver.performActions([{
    type: 'key',
    id: 'keyboard',
    actions: [
      { type: 'keyDown', value: modifierKey },
      { type: 'keyDown', value: key },
      { type: 'keyUp', value: key },
      { type: 'keyUp', value: modifierKey },
    ],
  }]);
  await webdriver.releaseActions();
}

/** Types into whatever currently has focus, one key event per character. */
async function typeIntoFocused(session, text) {
  const { webdriver } = session;
  const actions = [];
  for (const character of text) {
    actions.push({ type: 'keyDown', value: character }, { type: 'keyUp', value: character });
  }
  await webdriver.performActions([{ type: 'key', id: 'keyboard', actions }]);
  await webdriver.releaseActions();
  await sleep(80);
}

async function activeInfo(session) {
  return session.webdriver.execute(`
    const active = document.activeElement;
    const dialog = active?.closest?.('[role="dialog"]');
    const focusedRow = document.querySelector('[data-active-pane="true"] [data-focused="true"]');
    return {
      tag: active?.tagName ?? null,
      placeholder: active?.getAttribute?.('placeholder'),
      inDialog: Boolean(dialog),
      dialogLabel: dialog?.getAttribute?.('aria-labelledby') ?? dialog?.getAttribute?.('aria-label'),
      dialogCount: document.querySelectorAll('[role="dialog"]').length,
      dialogInputValue: document.querySelector('[role="dialog"] input')?.value ?? null,
      focusedStem: focusedRow?.querySelector('[data-file-name]')?.textContent?.trim().replace(/\.[^.]+$/, '') ?? null,
      domFocusStem: active?.closest?.('[data-file-item]')?.querySelector('[data-file-name]')?.textContent?.trim().replace(/\.[^.]+$/, '') ?? null,
      inActivePane: Boolean(active?.closest?.('[data-active-pane="true"]')),
      selectedCount: document.querySelectorAll('[data-active-pane="true"] [data-selected="true"]').length,
      rowCount: document.querySelectorAll('[data-active-pane="true"] [data-file-item]').length,
      activePaneFirstRow: document.querySelector('[data-active-pane="true"] [data-file-name]')?.textContent?.trim().replace(/\.[^.]+$/, '') ?? null,
    };
  `);
}

async function waitForDialog(session, label) {
  return waitFor(async () => {
    try {
      return await session.webdriver.findElement(SELECTORS.dialog);
    } catch (error) {
      if (isNoSuchElement(error)) return null;
      throw error;
    }
  }, { timeoutMs: 15_000, label });
}

async function waitForNoDialog(session, label) {
  return waitFor(async () => {
    const count = await session.webdriver.execute(`return document.querySelectorAll('[role="dialog"]').length;`);
    return count === 0;
  }, { timeoutMs: 15_000, label });
}

async function waitForFocusedStem(session, stem) {
  return waitFor(async () => (await activeInfo(session)).focusedStem === stem, { timeoutMs: 10_000, label: `the "${stem}" row to hold keyboard focus` });
}

async function runScenario({ profile, drivers }) {
  const session = await openSession({ profile, drivers, label: 'keyboard scenario launch' });
  try {
    const { webdriver } = session;

    // 0. Onboarding arrows work from the step heading, Escape completes the
    // first run, and the native settings file keeps it closed across reload.
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.onboarding);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 15_000, label: 'the onboarding dialog on first run' });
    const onboardingInfo = await activeInfo(session);
    if (!onboardingInfo.inDialog) fail(`initial focus was not inside onboarding: ${JSON.stringify(onboardingInfo)}`);
    const onboardingStep = () => webdriver.execute(`
      return document.querySelector('${SELECTORS.onboarding}')?.getAttribute('data-onboarding-step') ?? null;
    `);
    await pressKey(session, KEYS.ArrowRight);
    await waitFor(async () => (await onboardingStep()) === '1', { timeoutMs: 10_000, label: 'ArrowRight to move onboarding to step 2' });
    await pressKey(session, KEYS.ArrowRight);
    await waitFor(async () => (await onboardingStep()) === '2', { timeoutMs: 10_000, label: 'ArrowRight to move onboarding to step 3' });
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
    await webdriver.execute(`
      localStorage.setItem('cyberfiles_auto_save_workspace_v1', 'true');
      localStorage.setItem('cyberfiles_startup_behavior_v1', 'home');
    `);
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

    // 1. Navigate the active pane to the seeded folder (mouse setup: the
    // address bar editor is opened and typed into as in desktop.e2e.mjs).
    await navigateAndExpectRow(session, profile.left, 'alpha.txt');
    log('navigated to the seeded folder');

    // 2. Arrow-key navigation moves the focused row; Home/End jump.
    await clickFileRow(session, 'beta.txt');
    await waitForFocusedStem(session, 'beta');
    await pressKey(session, KB_KEYS.ArrowDown);
    await waitForFocusedStem(session, 'gamma');
    await pressKey(session, KB_KEYS.ArrowDown);
    await waitForFocusedStem(session, 'left-seed');
    await pressKey(session, KB_KEYS.ArrowUp);
    await waitForFocusedStem(session, 'gamma');
    await pressKey(session, KEYS.End);
    await waitForFocusedStem(session, 'left-seed');
    await pressKey(session, KEYS.Home);
    await waitForFocusedStem(session, 'alpha');
    log('arrow, Home and End navigation moved row focus as expected');

    // 3. Ctrl+A selects every visible row in the active pane.
    await pressChord(session, KB_KEYS.Control, 'a');
    const afterSelectAll = await waitFor(async () => {
      const info = await activeInfo(session);
      return info.rowCount >= 4 && info.selectedCount === info.rowCount ? info : null;
    }, { timeoutMs: 10_000, label: 'Ctrl+A to select every row' });
    log(`Ctrl+A selected ${afterSelectAll.selectedCount} of ${afterSelectAll.rowCount} rows`);

    // 4. Tab switches the active pane (and back).
    await pressKey(session, KEYS.Tab);
    await navigateAndExpectRow(session, profile.right, 'right-seed.txt');
    let info = await activeInfo(session);
    if (info.activePaneFirstRow !== 'right-seed') fail(`Tab did not switch to the right pane: ${JSON.stringify(info)}`);
    await pressKey(session, KEYS.Tab);
    info = await waitFor(async () => {
      const current = await activeInfo(session);
      return current.activePaneFirstRow === 'alpha' ? current : null;
    }, { timeoutMs: 10_000, label: 'Tab to switch back to the left pane' });
    log('Tab switched panes in both directions');

    // 5. F7 create: focus lands in the dialog input, typing and Enter are
    // pure key events, and the folder appears on disk.
    await clickFileRow(session, 'alpha.txt');
    await pressKey(session, KEYS.F7);
    await waitForDialog(session, 'the new-folder dialog after F7');
    info = await activeInfo(session);
    if (!info.inDialog || info.tag !== 'INPUT') fail(`F7 did not focus the create dialog input: ${JSON.stringify(info)}`);
    await typeIntoFocused(session, 'kb-folder');
    const typedCreate = (await activeInfo(session)).dialogInputValue;
    if (typedCreate !== 'kb-folder') fail(`the create dialog holds "${typedCreate}" instead of the typed name`);
    await pressKey(session, KEYS.Enter);
    await waitForPathOnDisk(path.join(profile.left, 'kb-folder'));
    await waitForNoDialog(session, 'the create dialog to close after Enter');
    log('created kb-folder with F7, typed name, Enter; verified on disk');

    // 6. The create dialog traps Tab, Escape cancels without reaching
    // disk, and focus returns to the row that opened it (CF-KB-002).
    await pressKey(session, KEYS.F7);
    await waitForDialog(session, 'the new-folder dialog for the Escape check');
    await typeIntoFocused(session, 'kb-cancelled');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await pressKey(session, KEYS.Tab);
      info = await activeInfo(session);
      if (!info.inDialog) fail(`Tab escaped the create dialog at step ${attempt}: ${JSON.stringify(info)}`);
    }
    log('create dialog kept Tab inside');
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'the create dialog to close after Escape');
    if (fs.existsSync(path.join(profile.left, 'kb-cancelled'))) fail('Escape still created kb-cancelled');
    await waitFor(async () => {
      const current = await activeInfo(session);
      return current.tag !== 'BODY' && current.inActivePane ? current : null;
    }, { timeoutMs: 10_000, label: 'focus to be restored into the active pane after Escape' });
    log('Escape cancelled the create and restored focus into the active pane');

    // 7. Scope guard: F7 while the create dialog is open must not spawn a
    // second dialog or reset the typed name.
    await pressKey(session, KEYS.F7);
    await waitForDialog(session, 'the new-folder dialog for the scope check');
    await typeIntoFocused(session, 'kb-guard');
    await pressKey(session, KEYS.F7);
    await sleep(400);
    info = await activeInfo(session);
    if (info.dialogCount !== 1) fail(`F7 behind the create dialog stacked dialogs: ${JSON.stringify(info)}`);
    if (info.dialogInputValue !== 'kb-guard') fail(`F7 behind the create dialog changed the typed name: ${JSON.stringify(info)}`);
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'the create dialog to close after the scope check');
    log('F7 correctly refused while the create dialog is open');

    // 8. F2 rename: the inline editor takes focus, Ctrl+A selects its text
    // natively (the global handler stands down while editing), Enter commits.
    await clickFileRow(session, 'kb-folder');
    await pressKey(session, KEYS.F2);
    await waitFor(async () => {
      const editorFocused = await webdriver.execute(`
        const active = document.activeElement;
        return Boolean(active?.closest?.('[data-file-item]') && active?.tagName === 'INPUT');
      `);
      return editorFocused;
    }, { timeoutMs: 10_000, label: 'the inline rename editor to take focus' });
    await pressChord(session, KB_KEYS.Control, 'a');
    await typeIntoFocused(session, 'kb-renamed');
    await pressKey(session, KEYS.Enter);
    await waitForPathOnDisk(path.join(profile.left, 'kb-renamed'));
    await waitForPathGone(path.join(profile.left, 'kb-folder'));
    log('renamed kb-folder to kb-renamed with F2 and Enter; verified on disk');

    // 9. F5 copies the selected folder to the opposite pane.
    await clickFileRow(session, 'kb-renamed');
    await pressKey(session, KEYS.F5);
    await waitForPathOnDisk(path.join(profile.right, 'kb-renamed'));
    log('copied kb-renamed to the right pane with F5; verified on disk');

    // 10. Command palette: Ctrl+K focuses its input, Tab stays trapped
    // inside, Escape closes it and restores focus to the invoking row.
    await clickFileRow(session, 'left-seed.txt');
    await pressChord(session, KB_KEYS.Control, 'k');
    await waitForDialog(session, 'the command palette after Ctrl+K');
    info = await activeInfo(session);
    if (!info.inDialog) fail(`Ctrl+K opened a dialog without taking focus: ${JSON.stringify(info)}`);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await pressKey(session, KEYS.Tab);
      info = await activeInfo(session);
      if (!info.inDialog) fail(`Tab escaped the command palette at step ${attempt}: ${JSON.stringify(info)}`);
    }
    log('command palette captured focus and kept Tab inside');
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'the command palette to close after Escape');
    await waitFor(async () => {
      const current = await activeInfo(session);
      return current.tag !== 'BODY' && current.inActivePane ? current : null;
    }, { timeoutMs: 10_000, label: 'focus to be restored into the active pane after the palette' });
    log('command palette closed with Escape and restored focus into the active pane');

    // 11. Settings (CF-KB-003): Ctrl+, opens it with focus inside, Escape
    // closes it, and focus returns to the row that opened it.
    await clickFileRow(session, 'left-seed.txt');
    await pressChord(session, KB_KEYS.Control, ',');
    await waitForDialog(session, 'Settings after Ctrl+,');
    info = await waitFor(async () => {
      const current = await activeInfo(session);
      return current.inDialog ? current : null;
    }, { timeoutMs: 10_000, label: 'focus to land inside Settings on open' });
    log(`Settings opened with focus inside (tag=${info.tag})`);
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'Settings to close after Escape');
    await waitFor(async () => {
      const current = await activeInfo(session);
      return current.tag !== 'BODY' && current.inActivePane ? current : null;
    }, { timeoutMs: 10_000, label: 'focus to be restored into the active pane after Settings' });
    log('Settings closed with Escape and restored focus into the active pane');

    // 11a. Shortcuts sheet: the status bar trigger opens it with focus in the
    // search field. The query filters rows across groups, Escape clears it
    // before closing, an unknown query shows the empty state, and the shared
    // text context menu acts on the new search field.
    await clickFileRow(session, 'left-seed.txt');
    const sheetState = () => webdriver.execute(`
      const sheet = document.querySelector('[data-shortcuts-sheet]');
      const input = sheet?.querySelector('input[type="search"]');
      const empty = sheet?.querySelector('[role="status"]');
      return {
        open: Boolean(sheet),
        query: input?.value ?? null,
        focusedInput: document.activeElement === input,
        rows: sheet?.querySelectorAll('dl > div').length ?? 0,
        groups: sheet?.querySelectorAll('section').length ?? 0,
        emptyText: empty?.textContent ?? '',
        selectionStart: input?.selectionStart ?? null,
        selectionEnd: input?.selectionEnd ?? null,
      };
    `);
    const opened = await webdriver.execute(`
      const button = document.querySelector('[data-open-shortcuts="true"]');
      if (!button) return false;
      button.click();
      return true;
    `);
    if (!opened) fail('the status bar did not render the keyboard shortcuts button');
    const initialSheet = await waitFor(async () => {
      const state = await sheetState();
      return state.open && state.focusedInput ? state : null;
    }, { timeoutMs: 15_000, label: 'the shortcuts sheet after clicking its trigger' });
    if (initialSheet.groups < 5 || initialSheet.rows < 40) {
      fail(`the shortcuts sheet opened with too few entries: ${JSON.stringify(initialSheet)}`);
    }
    const sheetSearch = await webdriver.findElement('[data-shortcuts-sheet] input[type="search"]');
    await webdriver.sendKeys(sheetSearch, 'Alt+W');
    await waitFor(async () => {
      const state = await sheetState();
      return state.rows === 1 && state.groups === 1 ? state : null;
    }, { timeoutMs: 10_000, label: 'the shortcut search to filter to the workspace hotkey' });
    await pressKey(session, KEYS.Escape);
    await waitFor(async () => {
      const state = await sheetState();
      return state.open && state.query === '' && state.focusedInput && state.rows >= 40
        ? state
        : null;
    }, { timeoutMs: 10_000, label: 'Escape to clear the shortcut search before closing' });
    await typeIntoFocused(session, 'no-such-shortcut');
    await waitFor(async () => {
      const state = await sheetState();
      return state.open && state.rows === 0 && state.emptyText.trim().length > 0 ? state : null;
    }, { timeoutMs: 10_000, label: 'the shortcut sheet empty state' });

    const sheetInput = await webdriver.findElement('[data-shortcuts-sheet] input[type="search"]');
    await rightClickElement(session, sheetInput);
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.menu);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { label: 'the text field context menu on the shortcut search' });
    const sheetMenuItems = await retryStale(async () => {
      const menu = await webdriver.findElement(SELECTORS.menu);
      return webdriver.findElementsFrom(menu, SELECTORS.menuItem);
    }, { label: 'reading the shortcut search context menu items' });
    if (sheetMenuItems.length < 6) {
      fail(`the shortcut search context menu offers only ${sheetMenuItems.length} entries`);
    }
    for (const item of sheetMenuItems) {
      if (!(await webdriver.text(item)).trim()) {
        fail('the shortcut search context menu has an entry without a label');
      }
    }
    const selectAllItem = sheetMenuItems.at(-2);
    if (await webdriver.attribute(selectAllItem, 'disabled') !== null) {
      fail('the Select all entry is disabled for a non-empty shortcut search field');
    }
    await clickElement(session, selectAllItem);
    await waitFor(async () => {
      const state = await sheetState();
      return state.open && state.selectionStart === 0 && state.selectionEnd === state.query.length && state.query.length > 0
        ? state
        : null;
    }, { timeoutMs: 10_000, label: 'Select all in the shortcut search context menu to select the query' });

    await pressKey(session, KEYS.Escape);
    await waitFor(async () => {
      const state = await sheetState();
      return state.open && state.query === '' && state.rows >= 40 ? state : null;
    }, { timeoutMs: 10_000, label: 'Escape to clear the searched shortcut field' });
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'the shortcuts sheet to close after the second Escape');
    await waitFor(async () => {
      const current = await activeInfo(session);
      return current.tag !== 'BODY' && current.inActivePane ? current : null;
    }, { timeoutMs: 10_000, label: 'focus to be restored into the active pane after the shortcuts sheet' });
    log('shortcuts sheet opened, filtered, cleared before closing and used the shared text menu');

    // 11b. Replay from Settings > General Welcome guide: the row reopens the
    // wizard without resetting the workspace, arrows move steps, Escape closes.
    await clickFileRow(session, 'left-seed.txt');
    await pressChord(session, KB_KEYS.Control, ',');
    await waitForDialog(session, 'Settings after Ctrl+, for the welcome guide');
    const replayOpened = await webdriver.execute(`
      const row = document.querySelector('[data-settings-welcome-guide]');
      if (!row) return false;
      row.click();
      return true;
    `);
    if (!replayOpened) fail('Settings > General did not render the welcome guide row');
    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.onboarding);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 15_000, label: 'the welcome guide replay to open' });
    await waitFor(async () => (await onboardingStep()) === '0', { timeoutMs: 10_000, label: 'replay to start at step 1' });
    await pressKey(session, KEYS.ArrowRight);
    await waitFor(async () => (await onboardingStep()) === '1', { timeoutMs: 10_000, label: 'ArrowRight to move the replay to step 2' });
    await pressKey(session, KEYS.ArrowRight);
    await waitFor(async () => (await onboardingStep()) === '2', { timeoutMs: 10_000, label: 'ArrowRight to move the replay to step 3' });
    await pressKey(session, KEYS.Escape);
    await waitForNoDialog(session, 'the welcome guide replay to close after Escape');
    const afterReplay = await webdriver.execute(`
      return {
        autoSave: localStorage.getItem('cyberfiles_auto_save_workspace_v1'),
        pane: Boolean(document.querySelector('[data-active-pane="true"]')),
      };
    `);
    if (afterReplay?.autoSave !== 'true' || !afterReplay.pane) {
      fail(`replay reset the workspace or settings: ${JSON.stringify(afterReplay)}`);
    }
    log('welcome guide reopened from Settings, moved with arrows and closed without resetting the workspace');

    // 12. Clean quit with Alt+F4, as in desktop.e2e.mjs.
    await quitApp(session);
    log('clean quit with Alt+F4');
  } catch (error) {
    try {
      log(`active at failure: ${JSON.stringify(await activeInfo(session))}`);
      log(`pane state: ${JSON.stringify(await paneState(session))}`);
      log(`diagnostics: ${webviewDiagnostics(profile)}`);
      const shot = path.join(profile.root, 'keyboard-failure.png');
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
    console.error(`[keyboard-e2e] FAIL: ${error.message}`);
    finish(1);
  },
);
