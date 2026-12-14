// Desktop end-to-end test for CyberFiles.
//
// It drives the real Tauri application through `tauri-driver` + `msedgedriver`
// (Windows/WebView2) and exercises the flows a file manager lives by: navigate,
// open a context menu, create, rename and copy. Assertions read the final state
// from the filesystem and from the app's own persistent store, not from the DOM.
//
// Isolation: the app runs against a throwaway profile. `APPDATA` points inside
// a temp directory (the Rust side resolves its config directory from
// `APPDATA`), so every JSON file the app persists lands there. msedgedriver
// additionally gives each WebDriver session its own scoped WebView2 profile in
// %TEMP%, so the user's webview data (localStorage included) is never touched
// either. The temp directory is removed in `finally`, also when the test fails.
//
// Determinism: CyberFiles has no SQLite database; its persistent store is JSON
// config files plus WebView2 localStorage, and the driver's per-session webview
// profile does not survive a relaunch. So instead of the "launch, seed,
// relaunch" pattern used for database-backed apps, the test seeds inside one
// session: it dismisses onboarding with a real Escape key, writes the settings
// the scenario needs, reloads so the app reads them at mount, and then drives
// the scenario. The files it works with are seeded on disk before the app
// starts. No network and no user data are involved. Assertions read the final
// filesystem state and the app's own persisted state (window state JSON, live
// recovery snapshot), not the DOM.
//
// Requirements on the machine:
//   - a debug build:        npm run build:desktop
//   - tauri-driver:         cargo install tauri-driver --locked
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
// tauri-driver hands this path to msedgedriver as JSON. On Windows a path with
// backslashes arrives there with its escapes collapsed (`\t` becomes a tab), so
// the application path is always sent with forward slashes.
const appExeForDriver = appExe.replaceAll('\\', '/');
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

function driverVersion(binary) {
  try {
    return execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function ensureTauriDriver() {
  if (process.env.TAURI_DRIVER) {
    if (!fs.existsSync(process.env.TAURI_DRIVER)) fail(`TAURI_DRIVER points to a missing file: ${process.env.TAURI_DRIVER}`);
    return process.env.TAURI_DRIVER;
  }
  try {
    const found = execFileSync('where', ['tauri-driver.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0]?.trim();
    if (found && fs.existsSync(found)) return found;
  } catch {
    // Reported below.
  }
  fail('tauri-driver was not found. Install it with: cargo install tauri-driver --locked (or set TAURI_DRIVER).');
}

/**
 * EdgeDriver keeps the WebView2 profile of a session in a scoped %TEMP%
 * directory. When the app dies before the DevTools endpoint exists, its
 * chrome_debug.log is the only place that says why, so it is printed on
 * failure.
 */
function webviewDiagnostics() {
  const lines = [];
  try {
    const candidates = [
      // WebView2's default when no folder is given.
      path.join(path.dirname(appExe), 'CyberFiles.exe.WebView2'),
      // Tauri's usual app local data location.
      path.join(process.env.LOCALAPPDATA ?? '', CONFIG_IDENTIFIER, 'EBWebView'),
    ];
    // EdgeDriver's per-session scoped profiles. A CI service session keeps its
    // temp under C:\Windows\SystemTemp, not the user's %TEMP%.
    const scoped = [];
    for (const temp of new Set([os.tmpdir(), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'SystemTemp')])) {
      let names = [];
      try {
        names = fs.readdirSync(temp);
      } catch {
        continue;
      }
      scoped.push(...names
        .filter(name => name.startsWith('scoped_dir'))
        .map(name => path.join(temp, name))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
        .slice(0, 3)
        .map(directory => path.join(directory, 'EBWebView')));
    }
    candidates.push(...scoped);

    for (const profile of candidates) {
      if (!profile || !fs.existsSync(profile)) continue;
      lines.push(`webview profile: ${profile}`);
      const devtoolsPort = path.join(profile, 'DevToolsActivePort');
      if (fs.existsSync(devtoolsPort)) lines.push(`DevToolsActivePort: ${fs.readFileSync(devtoolsPort, 'utf8').trim()}`);
      const debugLog = path.join(profile, 'chrome_debug.log');
      if (fs.existsSync(debugLog)) {
        lines.push('chrome_debug.log (tail):');
        lines.push(fs.readFileSync(debugLog, 'utf8').split(/\r?\n/).slice(-40).join('\n'));
      }
    }
  } catch (error) {
    lines.push(`webview diagnostics failed: ${error.message}`);
  }
  return lines.join('\n');
}

/** Launches the app outside WebDriver, to tell an environment failure from a driver one. */
let directLaunchReport = null;
async function directLaunchDiagnostic() {
  if (directLaunchReport) return directLaunchReport;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberfiles-diag-'));
  const appdata = path.join(directory, 'appdata');
  fs.mkdirSync(appdata, { recursive: true });
  const stdoutPath = path.join(directory, 'stdout.log');
  const stderrPath = path.join(directory, 'stderr.log');
  const stdoutFd = fs.openSync(stdoutPath, 'w');
  const stderrFd = fs.openSync(stderrPath, 'w');
  const child = spawn(appExe, [], {
    env: { ...process.env, APPDATA: appdata },
    stdio: ['ignore', stdoutFd, stderrFd],
  });
  await sleep(8000);
  const alive = child.exitCode === null;
  if (alive) killTree(child.pid);
  fs.closeSync(stdoutFd);
  fs.closeSync(stderrFd);
  const stdout = fs.readFileSync(stdoutPath, 'utf8').trim();
  const stderr = fs.readFileSync(stderrPath, 'utf8').trim();
  fs.rmSync(directory, { recursive: true, force: true });
  directLaunchReport = [
    `direct launch: ${alive ? 'stayed alive for 8s' : `exited with code ${child.exitCode}`}`,
    stdout ? `stdout:\n${stdout.slice(-2000)}` : '',
    stderr ? `stderr:\n${stderr.slice(-2000)}` : '',
  ].filter(Boolean).join('\n');
  return directLaunchReport;
}

/**
 * Starts one WebDriver session against the app and returns everything needed to
 * close it. Each call is a fresh driver process, so the two launches of this
 * test never share WebDriver state.
 */
async function openSession({ profile, drivers, label }) {
  const [proxyPort, nativePort] = await freePorts(2);
  const driver = spawn(
    drivers.tauriDriver,
    ['--port', String(proxyPort), '--native-port', String(nativePort), '--native-driver', drivers.msedgedriver],
    {
      env: {
        ...process.env,
        APPDATA: profile.appdata,
        // EdgeDriver normally enables the DevTools endpoint itself, but on a CI
        // service session it did not, and the session then fails with
        // "DevToolsActivePort file doesn't exist". Passing the argument here is
        // harmless when the driver sets its own value (its value wins) and
        // enables the endpoint when it does not.
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: [process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, '--remote-debugging-port=0'].filter(Boolean).join(' '),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const driverLog = [];
  const collect = chunk => {
    driverLog.push(String(chunk));
    if (driverLog.length > 200) driverLog.shift();
  };
  driver.stdout.on('data', collect);
  driver.stderr.on('data', collect);

  const before = new Set(cyberFilesPids());
  const webdriver = new WebDriver(`http://127.0.0.1:${proxyPort}`);
  // While the session is being created, record the command lines of the
  // processes EdgeDriver launches. If the app and the driver disagree about the
  // WebView2 user data folder, this shows it.
  const processSamples = new Set();
  const sampler = setInterval(() => {
    for (const line of processCommandLines('CyberFiles.exe')) processSamples.add(`CyberFiles: ${line}`);
    for (const line of processCommandLines('msedgewebview2.exe')) {
      if (/scoped_dir|user-data-dir|remote-debugging-port/.test(line)) processSamples.add(`webview2: ${line}`);
    }
  }, 1000);
  try {
    await waitFor(async () => {
      await webdriver.status();
      return true;
    }, { timeoutMs: 30_000, label: `${label}: msedgedriver to accept connections` });

    await webdriver.newSession({ 'tauri:options': { application: appExeForDriver } });

    const appPid = await waitFor(() => {
      const launched = cyberFilesPids().filter(pid => !before.has(pid));
      return launched[0] ?? null;
    }, { timeoutMs: 30_000, label: `${label}: the CyberFiles process to start` });

    await waitFor(async () => {
      try {
        return await webdriver.findElement(SELECTORS.activePane);
      } catch (error) {
        if (isNoSuchElement(error)) return null;
        throw error;
      }
    }, { timeoutMs: 60_000, label: `${label}: the interface to render` });

    return { webdriver, driver, appPid, profile, label };
  } catch (error) {
    clearInterval(sampler);
    const leftover = cyberFilesPids().filter(pid => !before.has(pid));
    killTree(driver.pid);
    // The direct launch below must own the single-instance lock, so wait for
    // the failed session's process tree to disappear first.
    for (let attempt = 0; attempt < 20 && cyberFilesPids().length > 0; attempt += 1) await sleep(250);
    throw new Error(`${label}: ${error.message}\napp process ${leftover.length ? `still running (pid ${leftover.join(', ')})` : 'did not stay running'}\n--- process samples ---\n${[...processSamples].join('\n')}\n--- direct launch ---\n${await directLaunchDiagnostic()}\n--- webview ---\n${webviewDiagnostics()}\n--- driver output ---\n${driverLog.join('').slice(-4000)}`);
  } finally {
    clearInterval(sampler);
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
  await waitFor(() => !cyberFilesPids().includes(session.appPid), { timeoutMs: 15_000, label: `${session.label}: the app to stop` }).catch(() => {});
}

async function quitApp(session) {
  const { webdriver, appPid } = session;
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
    const exited = await waitFor(() => !cyberFilesPids().includes(appPid), { timeoutMs: 8_000, label: 'the app to quit' }).then(() => true).catch(() => false);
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
    let labels;
    try {
      labels = await webdriver.findElementsFrom(row, SELECTORS.fileName);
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

async function navigateActivePane(session, directory) {
  const { webdriver } = session;
  await retryStale(async () => {
    const bar = await webdriver.findElement(`${SELECTORS.activePane} ${SELECTORS.addressBar}`);
    await clickElement(session, bar);
  }, { label: 'clicking the address bar' });
  // Select-all first: `typeIntoCss` may retry the whole action on a stale
  // element, and a retry must replace the text, not append to it.
  await typeIntoCss(session, `${SELECTORS.activePane} ${SELECTORS.pathInput}`, [`${KEYS.Control}a`, directory, KEYS.Enter], {
    label: 'the address bar input',
  });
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberfiles-e2e-'));
  const profile = {
    root,
    appdata: path.join(root, 'appdata'),
    workspace: path.join(root, 'workspace'),
    left: path.join(root, 'workspace', 'left'),
    right: path.join(root, 'workspace', 'right'),
  };
  for (const directory of [profile.appdata, profile.left, profile.right]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  // Real files the app will list, create next to, rename and copy.
  fs.writeFileSync(path.join(profile.left, 'left-seed.txt'), 'cyberfiles desktop e2e\n');
  fs.writeFileSync(path.join(profile.right, 'right-seed.txt'), 'cyberfiles desktop e2e\n');
  return profile;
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

    const seeded = await webdriver.execute(`
      localStorage.setItem('cyberfiles_onboarding_complete', 'true');
      localStorage.setItem('cyberfiles_auto_save_workspace_v1', 'true');
      localStorage.setItem('cyberfiles_startup_behavior_v1', 'home');
      return {
        onboarding: localStorage.getItem('cyberfiles_onboarding_complete'),
        autoSave: localStorage.getItem('cyberfiles_auto_save_workspace_v1'),
      };
    `);
    if (seeded?.onboarding !== 'true' || seeded?.autoSave !== 'true') {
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
    log('onboarding dismissed and scenario settings seeded');

    // 1. Navigate the active pane to the seeded folder through the address bar.
    await navigateActivePane(session, profile.left);
    await waitForFileRow(session, 'left-seed.txt');
    log('navigated to the seeded folder');

    // 2. Right click a row: the app's own context menu must open, and close.
    await rightClickFileRow(session, 'left-seed.txt');
    const menu = await waitFor(async () => {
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

    // 3. Create a folder with F7 and the create dialog.
    await clickFileRow(session, 'left-seed.txt');
    await pressKey(session, KEYS.F7);
    await typeIntoCss(session, `${SELECTORS.dialog} input`, [`${KEYS.Control}a`, 'e2e-folder'], { label: 'the new-folder name' });
    const typedName = await webdriver.execute(`return document.querySelector('[role="dialog"] input')?.value ?? null;`);
    if (typedName !== 'e2e-folder') fail(`the new-folder dialog holds "${typedName}" instead of the typed name`);
    await clickCss(session, `${SELECTORS.dialog} button[type="submit"]`, { label: 'the create button' });
    const createdFolder = path.join(profile.left, 'e2e-folder');
    await waitForPathOnDisk(createdFolder);
    await waitForFileRow(session, 'e2e-folder');
    log('created e2e-folder with F7 and verified it on disk');

    // 4. Rename it with F2 and the inline editor.
    await clickFileRow(session, 'e2e-folder');
    await pressKey(session, KEYS.F2);
    await typeIntoCss(session, `${SELECTORS.fileItem} form input[type="text"]`, [`${KEYS.Control}a`, 'e2e-renamed', KEYS.Enter], { label: 'the inline rename editor' });
    const renamedFolder = path.join(profile.left, 'e2e-renamed');
    await waitForPathOnDisk(renamedFolder);
    await waitForPathGone(createdFolder);
    await waitForFileRowGone(session, 'e2e-folder');
    await waitForFileRow(session, 'e2e-renamed');
    log('renamed it to e2e-renamed with F2 and verified the old name is gone');

    // 5. Copy it to the other pane with F5.
    await pressKey(session, KEYS.Tab);
    await navigateActivePane(session, profile.right);
    await waitForFileRow(session, 'right-seed.txt');
    await pressKey(session, KEYS.Tab);
    await clickFileRow(session, 'e2e-renamed');
    await pressKey(session, KEYS.F5);
    const copiedFolder = path.join(profile.right, 'e2e-renamed');
    await waitForPathOnDisk(copiedFolder);
    if (!fs.statSync(copiedFolder).isDirectory()) fail(`${copiedFolder} is not a directory after the copy`);
    log('copied it to the opposite pane with F5 and verified it on disk');

    // 6. The live recovery snapshot exists before quitting...
    const recoveryPath = path.join(profile.appdata, CONFIG_IDENTIFIER, RECOVERY_SNAPSHOT_FILE);
    await waitFor(() => fs.existsSync(recoveryPath), { timeoutMs: 15_000, label: 'the live recovery snapshot before quitting' });

    // 7. ...and a clean Alt+F4 quit removes it and saves the window state.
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
      const diagnostics = await session.webdriver.execute(`
        const bars = [...document.querySelectorAll('.cyberfiles-address-bar')];
        return {
          activeElement: document.activeElement?.tagName ?? null,
          pathInputs: document.querySelectorAll('input[data-paste-and-go]').length,
          activePanes: document.querySelectorAll('[data-active-pane="true"]').length,
          bars: bars.map(bar => {
            const rect = bar.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          }),
        };
      `);
      log(`diagnostics: ${JSON.stringify(diagnostics)}`);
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

  const drivers = {
    tauriDriver: ensureTauriDriver(),
    msedgedriver: await ensureMsedgedriver(),
  };
  log(`app:      ${appExe}`);
  log(`driver:   ${drivers.tauriDriver}`);
  log(`native:   ${drivers.msedgedriver}`);
  for (const name of ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', 'WEBVIEW2_USER_DATA_FOLDER', 'TAURI_WEBVIEW_AUTOMATION', 'EDGEWEBDRIVER']) {
    if (process.env[name] !== undefined) log(`env ${name}=${process.env[name]}`);
  }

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
      fs.rmSync(profile.root, { recursive: true, force: true });
    }
  }
}

main().catch(error => {
  console.error(`[e2e] FAIL: ${error.message}`);
  process.exitCode = 1;
});
