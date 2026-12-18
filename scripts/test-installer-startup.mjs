// Automated isolated NSIS test for the CyberFiles Start with Windows hook.
//
// Compiles a tiny harness that includes the real `src-tauri/installer.nsh`
// with its registry keys redirected to a per-run HKCU subtree, then drives the
// real startup page through Win32 messages on a private desktop. It verifies
// fresh installs, existing registrations, passive/update installs and uninstall
// cleanup without touching the user's own Run key or installed copy.
//
// Usage: npm run test:installer
// Needs Windows and a local NSIS toolchain (Tauri's cache, a system install or
// MAKENSIS pointing at makensis.exe). CI installs NSIS before running it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN_VALUE = 'CyberFiles';
const HELPER = path.join(root, 'scripts', 'drive-nsis-page.ps1');
const INSTALLER_HOOK = path.join(root, 'src-tauri', 'installer.nsh');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function findMakensis() {
  const candidates = [];
  if (process.env.MAKENSIS) candidates.push(process.env.MAKENSIS);
  const local = process.env.LOCALAPPDATA;
  if (local) {
    candidates.push(path.join(local, 'tauri', 'NSIS', 'makensis.exe'));
    candidates.push(path.join(local, 'tauri', 'NSIS', 'Bin', 'makensis.exe'));
  }
  candidates.push(
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NSIS', 'makensis.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NSIS', 'Bin', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'NSIS', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'NSIS', 'Bin', 'makensis.exe'),
  );
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, 'makensis.exe'));
  }
  const makensis = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!makensis) {
    throw new Error(
      'makensis.exe not found. Set MAKENSIS or install NSIS (Tauri cache or system install).',
    );
  }
  const parent = path.dirname(makensis);
  const nsisDir = fs.existsSync(path.join(parent, 'Include')) ? parent : path.dirname(parent);
  return fs.existsSync(path.join(nsisDir, 'Include')) ? { makensis, nsisDir } : { makensis, nsisDir: null };
}

function setupRegistryHelpers(testRoot) {
  const keys = {
    run: `${testRoot}\\Run`,
    uninstall: `${testRoot}\\Uninstall`,
    manufacturer: `${testRoot}\\Manufacturer`,
    directoryShell: `${testRoot}\\DirectoryShell`,
    backgroundShell: `${testRoot}\\BackgroundShell`,
  };
  const reg = (args) => spawnSync('reg.exe', args, { encoding: 'utf8', windowsHide: true });
  const get = (key, value) => {
    const result = reg(['query', `HKCU\\${key}`, '/v', value]);
    if (result.status !== 0) return null;
    const line = result.stdout
      .split(/\r?\n/)
      .find((candidate) => candidate.includes(value) && /\bREG_\w+\b/.test(candidate));
    if (!line) return null;
    return line.replace(/^.*?\bREG_\w+\s+/, '').trim();
  };
  const has = (key, value) => reg(['query', `HKCU\\${key}`, '/v', value]).status === 0;
  const hasKey = (key) => reg(['query', `HKCU\\${key}`]).status === 0;
  const set = (key, value, data) => {
    const result = reg(['add', `HKCU\\${key}`, '/v', value, '/t', 'REG_SZ', '/d', data, '/f']);
    assert(result.status === 0, `reg add failed for ${key}\\${value}: ${result.stderr}`);
  };
  const reset = () => {
    reg(['delete', `HKCU\\${testRoot}`, '/f']);
  };
  return { keys, get, has, hasKey, set, reset, cleanup: reset };
}

function writeHarnessScript(file, { keys }) {
  const q = (value) => value.replace(/\//g, '\\');
  const script = `Unicode true
!include LogicLib.nsh
!include FileFunc.nsh
!include nsDialogs.nsh
LoadLanguageFile "\${NSISDIR}\\Contrib\\Language files\\English.nlf"

!macro MUI_HEADER_TEXT a b
!macroend

!macro CheckIfAppIsRunning exe name
!macroend

!define PRODUCTNAME "CyberFiles"
!define MAINBINARYNAME "CyberFiles"
!define UNINSTKEY "${q(keys.uninstall)}"
!define MANUPRODUCTKEY "${q(keys.manufacturer)}"
!define SHCTX HKCU
!define CYBERFILES_RUN_KEY "${q(keys.run)}"
!define CYBERFILES_RUN_VALUE "${RUN_VALUE}"
!define CYBERFILES_DIRECTORY_SHELL_KEY "${q(keys.directoryShell)}"
!define CYBERFILES_BACKGROUND_SHELL_KEY "${q(keys.backgroundShell)}"

Var PassiveMode
Var UpdateMode

!include "${q(INSTALLER_HOOK)}"

Name "CyberFiles Startup Harness"
OutFile "harness.exe"
InstallDir "$LOCALAPPDATA\\CyberFilesStartupHarness"
RequestExecutionLevel user
ShowInstDetails nevershow
AutoCloseWindow true

Function .onInit
  ClearErrors
  \${GetOptions} $CMDLINE "/P" $R0
  \${IfNot} \${Errors}
    StrCpy $PassiveMode 1
  \${EndIf}
  ClearErrors
  \${GetOptions} $CMDLINE "/UPDATE" $R0
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
FunctionEnd

Function un.onInit
  ClearErrors
  \${GetOptions} $CMDLINE "/UPDATE" $R0
  \${IfNot} \${Errors}
    StrCpy $UpdateMode 1
  \${EndIf}
FunctionEnd

!insertmacro CYBERFILES_STARTUP_PAGE
Page instfiles

Section "Install"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\\uninstall.exe"
  !insertmacro NSIS_HOOK_POSTINSTALL
SectionEnd

Section "Uninstall"
  !insertmacro NSIS_HOOK_PREUNINSTALL
  !insertmacro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\\uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
`;
  fs.writeFileSync(file, script);
}

function compileHarness({ makensis, nsisDir }, nsi, workDir) {
  const env = { ...process.env };
  if (nsisDir) env.NSISDIR = nsisDir;
  const result = spawnSync(makensis, ['/V2', '/WX', '/NOCONFIG', nsi], {
    cwd: workDir,
    env,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  assert(
    result.status === 0,
    `makensis failed compiling the startup harness:\n${result.stdout}\n${result.stderr}`,
  );
  return path.join(workDir, 'harness.exe');
}

function runPowerShellPage(harness, installDir, checkbox) {
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      HELPER,
      '-Exe',
      harness,
      '-InstallDir',
      installDir,
      '-Checkbox',
      checkbox,
    ],
    { encoding: 'utf8', timeout: 45000, windowsHide: true },
  );
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  assert(result.status === 0, `installer page automation failed for ${checkbox}:\n${output}`);
  const value = (name) => {
    const match = output.match(new RegExp(`^${name}=(\\d+)$`, 'm'));
    assert(match, `missing ${name} in page automation output:\n${output}`);
    return Number(match[1]);
  };
  return { initial: value('INITIAL'), after: value('AFTER') };
}

function runInstaller(exe, args, label) {
  const result = spawnSync(exe, args, {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert(
    result.status === 0,
    `${label} exited ${result.status}:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check, label, timeoutMs = 12000) {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${label}`);
    await delay(100);
  }
}

async function main() {
  if (process.platform !== 'win32') {
    console.log('SKIP installer startup test (Windows only)');
    return;
  }
  assert(fs.existsSync(INSTALLER_HOOK), `missing installer hook at ${INSTALLER_HOOK}`);
  assert(fs.existsSync(HELPER), `missing page automation helper at ${HELPER}`);
  const toolchain = findMakensis();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberfiles-nsis-'));
  const testRoot = `Software\\CyberGems\\InstallerTest\\CyberFiles-${process.pid}-${Date.now()}`;
  const registry = setupRegistryHelpers(testRoot);
  const { keys } = registry;
  const expected = (installDir) => `"${path.win32.join(installDir, 'CyberFiles.exe')}" --startup`;
  const results = [];
  const record = (name) => {
    results.push(name);
    console.log(`PASS ${name}`);
  };

  try {
    const nsi = path.join(workDir, 'harness.nsi');
    writeHarnessScript(nsi, { keys });
    const harness = compileHarness(toolchain, nsi, workDir);
    registry.reset();

    // 1. Fresh install: the page starts unchecked and checking writes the
    //    exact --startup command the app uses.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-checked');
      const states = runPowerShellPage(harness, dir, 'checked');
      assert(states.initial === 0, `fresh checkbox should start unchecked, got ${states.initial}`);
      assert(states.after === 1, `checking the box should set it checked, got ${states.after}`);
      const value = registry.get(keys.run, RUN_VALUE);
      assert(value === expected(dir), `checked install wrote ${JSON.stringify(value)}`);
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'installer should write the uninstaller');
      record('fresh install checked writes the startup Run entry');
    }

    // 2. Fresh install left unchecked keeps Run clear.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-unchecked');
      const states = runPowerShellPage(harness, dir, 'keep');
      assert(states.initial === 0, `fresh default should be unchecked, got ${states.initial}`);
      assert(!registry.has(keys.run, RUN_VALUE), 'default unchecked install must not write Run');
      record('fresh install unchecked leaves startup off');
    }

    // 3. An existing Run entry prechecks the page and is rewritten for the
    //    new install folder with the current command.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-existing');
      registry.set(keys.run, RUN_VALUE, '"C:\\Old\\CyberFiles.exe" --startup');
      const states = runPowerShellPage(harness, dir, 'keep');
      assert(states.initial === 1, `existing Run entry should precheck, got ${states.initial}`);
      assert(registry.get(keys.run, RUN_VALUE) === expected(dir), 'upgrade should write the new path');
      record('existing Run entry prechecks and updates the command');
    }

    // 4. Unchecking an existing entry removes the registration.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-uncheck-existing');
      registry.set(keys.run, RUN_VALUE, '"C:\\Old\\CyberFiles.exe" --startup');
      const states = runPowerShellPage(harness, dir, 'unchecked');
      assert(states.initial === 1 && states.after === 0, `unchecking failed: ${JSON.stringify(states)}`);
      assert(!registry.has(keys.run, RUN_VALUE), 'unchecked upgrade must remove Run');
      record('unchecking removes the existing registration');
    }

    // 5. Passive installs skip the page and leave an existing Run entry alone.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-passive');
      const existing = '"C:\\Old\\CyberFiles.exe" --startup';
      registry.set(keys.run, RUN_VALUE, existing);
      runInstaller(harness, ['/P', `/D=${dir}`], 'passive install');
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'passive install should complete');
      assert(registry.get(keys.run, RUN_VALUE) === existing, 'passive install must preserve Run');
      record('passive installs skip the page and preserve startup');
    }

    // 6. Update installs skip the page and preserve the current registration.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-update');
      const existing = '"C:\\Old\\CyberFiles.exe" --startup';
      registry.set(keys.run, RUN_VALUE, existing);
      runInstaller(harness, ['/UPDATE', `/D=${dir}`], 'update install');
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'update install should complete');
      assert(registry.get(keys.run, RUN_VALUE) === existing, 'update install must preserve Run');
      record('update installs preserve startup');
    }

    // 7. Silent installs skip the page and never invent a fresh Run entry.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-silent');
      runInstaller(harness, ['/S', `/D=${dir}`], 'silent install');
      assert(fs.existsSync(path.join(dir, 'uninstall.exe')), 'silent install should complete');
      assert(!registry.has(keys.run, RUN_VALUE), 'silent fresh install must not write Run');
      record('silent install leaves startup untouched');
    }

    // 8. Normal uninstall removes Run and the Explorer menu keys (the two
    //    folder-handler keys are redirected to the test subtree).
    {
      registry.reset();
      const dir = path.join(workDir, 'install-uninstall');
      runPowerShellPage(harness, dir, 'checked');
      registry.set(keys.directoryShell, 'probe', '1');
      registry.set(keys.backgroundShell, 'probe', '1');
      const uninstaller = path.join(dir, 'uninstall.exe');
      const runner = path.join(workDir, 'uninstall-runner-normal.exe');
      fs.copyFileSync(uninstaller, runner);
      runInstaller(runner, ['/S', `_?=${dir}`], 'normal uninstall');
      await waitFor(() => !fs.existsSync(dir), 'normal uninstall to finish');
      assert(!registry.has(keys.run, RUN_VALUE), 'normal uninstall must remove Run');
      assert(!registry.hasKey(keys.directoryShell), 'normal uninstall must remove the folder handler key');
      assert(!registry.hasKey(keys.backgroundShell), 'normal uninstall must remove the background key');
      record('normal uninstall removes the startup registration');
    }

    // 9. Update-mode uninstalls leave the Run entry and Explorer keys alone.
    {
      registry.reset();
      const dir = path.join(workDir, 'install-update-uninstall');
      runPowerShellPage(harness, dir, 'checked');
      const existing = registry.get(keys.run, RUN_VALUE);
      registry.set(keys.directoryShell, 'probe', '1');
      registry.set(keys.backgroundShell, 'probe', '1');
      const uninstaller = path.join(dir, 'uninstall.exe');
      const runner = path.join(workDir, 'uninstall-runner-updated.exe');
      fs.copyFileSync(uninstaller, runner);
      runInstaller(runner, ['/S', '/UPDATE', `_?=${dir}`], 'updated uninstall');
      await waitFor(() => !fs.existsSync(dir), 'updated uninstall to finish', 20000);
      assert(registry.get(keys.run, RUN_VALUE) === existing, 'updated uninstall must preserve Run');
      assert(registry.hasKey(keys.directoryShell), 'updated uninstall must preserve the folder handler keys');
      assert(registry.hasKey(keys.backgroundShell), 'updated uninstall must preserve the background key');
      record('updated uninstall preserves the startup registration');
    }

    console.log(`INSTALLER PASS: ${results.length} isolated Start with Windows scenarios`);
  } finally {
    registry.cleanup();
    const started = Date.now();
    for (;;) {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
        break;
      } catch (error) {
        if (Date.now() - started > 10000) {
          console.warn(`Could not remove temp folder ${workDir}: ${error.message}`);
          break;
        }
        await delay(200);
      }
    }
  }
}

main().catch((error) => {
  console.error('INSTALLER FAIL:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
