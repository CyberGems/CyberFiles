// Writes the Tauri config used only by the desktop E2E build.
//
// The E2E test needs the WebView2 DevTools endpoint. Passing
// `--remote-debugging-port` through WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS works
// on a normal desktop but is ignored in a CI service session, even though the
// app receives the variable. The arguments that wry passes explicitly always
// reach the browser, so this writes a copy of tauri.conf.json with
// `additionalBrowserArgs` set on every window (they share one WebView2 data
// directory, and WebView2 rejects different options for the same directory).
//
// Port 0 asks WebView2 to pick a free port and publish it in DevToolsActivePort
// inside the test profile, which the E2E test reads. The normal build is
// untouched; only `npm run build:e2e` uses this file.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const configPath = path.join(repoRoot, 'src-tauri', 'tauri.conf.json');
const outputPath = path.join(repoRoot, 'src-tauri', 'target', 'e2e-tools', 'tauri.e2e.conf.json');

// wry's defaults, which an explicit additionalBrowserArgs value replaces.
const WRY_DEFAULT_ARGS = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required';

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const windows = config.app?.windows;
if (!Array.isArray(windows) || windows.length === 0) {
  throw new Error(`${configPath} has no app.windows to configure`);
}

for (const window of windows) {
  window.additionalBrowserArgs = [window.additionalBrowserArgs ?? WRY_DEFAULT_ARGS, '--remote-debugging-port=0'].join(' ');
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(config, null, 2)}\n`);
console.log(`[e2e] wrote ${outputPath}`);
