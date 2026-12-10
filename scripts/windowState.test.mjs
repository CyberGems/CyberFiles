import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeState,
  APP_IDENTIFIER,
  formatNumber,
  formatReport,
  resolveCandidates,
  STATE_FILE,
} from './windowState.mjs';

const noPortable = () => false;

test('resolves the installed state path from the roaming directory', () => {
  const candidates = resolveCandidates({
    appData: 'C:\\Users\\Test\\AppData\\Roaming',
    platform: 'win32',
    pluginRoot: 'C:\\repo',
    exists: noPortable,
  });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].kind, 'installed');
  assert.equal(
    candidates[0].path,
    `C:\\Users\\Test\\AppData\\Roaming\\${APP_IDENTIFIER}\\${STATE_FILE}`,
  );
});

test('a portable build is checked before the installed copy', () => {
  // The portable marker sits beside the executable; when it exists that config
  // directory is where the app writes, so it must win over %APPDATA%.
  const candidates = resolveCandidates({
    appData: 'C:\\Users\\Test\\AppData\\Roaming',
    platform: 'win32',
    pluginRoot: 'C:\\repo',
    exists: path => path.endsWith('portable.mode'),
  });
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].kind, 'portable');
  assert.match(candidates[0].path, /src-tauri[\\/]target[\\/]debug[\\/]CyberFiles_Data[\\/]config/);
  assert.equal(candidates[1].kind, 'installed');
});

test('a platform without APPDATA falls back to the home directory', () => {
  const candidates = resolveCandidates({
    appData: undefined,
    platform: 'win32',
    pluginRoot: 'C:\\repo',
    exists: noPortable,
    home: 'C:\\Users\\Test',
  });
  assert.equal(candidates.length, 1);
  assert.equal(
    candidates[0].path,
    `C:\\Users\\Test\\AppData\\Roaming\\${APP_IDENTIFIER}\\${STATE_FILE}`,
  );
});

test('formats numbers without trailing zeros but keeps integers', () => {
  assert.equal(formatNumber(1.25), '1.25');
  assert.equal(formatNumber(1.5), '1.5');
  assert.equal(formatNumber(2), '2');
  assert.equal(formatNumber(1.0), '1');
});

test('converts physical pixels to the on-screen size', () => {
  // A 1320-unit window at 125% is stored as 1650 physical pixels.
  const analysis = analyzeState({
    monitorName: '\\\\.\\DISPLAY2',
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 1650,
    height: 1042,
    scaleFactor: 1.25,
    maximized: false,
  });
  assert.deepEqual(analysis.physical, { width: 1650, height: 1042 });
  assert.deepEqual(analysis.logical, { width: 1320, height: 834 });
  assert.equal(analysis.scaleFactor, 1.25);
  assert.equal(analysis.scaleWasUsable, true);
  assert.deepEqual(analysis.warnings, []);
});

test('a file without a scale is read as 100 percent and says so', () => {
  const analysis = analyzeState({
    monitorName: 'X',
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 1200,
    height: 760,
  });
  assert.equal(analysis.scaleFactor, 1);
  assert.equal(analysis.scaleWasUsable, false);
  assert.deepEqual(analysis.logical, { width: 1200, height: 760 });
  assert.equal(analysis.warnings.length, 1);
  assert.match(analysis.warnings[0], /no scaleFactor/);
});

test('an unusable scale warns and falls back to 100 percent', () => {
  for (const scaleFactor of [0, -1.5, Number.NaN]) {
    const analysis = analyzeState({
      monitorName: 'X',
      monitorWidth: 1920,
      monitorHeight: 1080,
      width: 1200,
      height: 760,
      scaleFactor,
    });
    assert.equal(analysis.scaleFactor, 1, `scale ${scaleFactor}`);
    assert.match(analysis.warnings[0], /unusable/);
  }
});

test('an unusual scale warns even though it is usable', () => {
  const analysis = analyzeState({
    monitorName: 'X',
    monitorWidth: 7680,
    monitorHeight: 4320,
    width: 7200,
    height: 4000,
    scaleFactor: 6,
  });
  assert.equal(analysis.scaleWasUsable, true);
  assert.ok(analysis.warnings.some(w => /outside the usual/.test(w)));
});

test('a size larger than the monitor warns about the replacement', () => {
  const analysis = analyzeState({
    monitorName: 'X',
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 4000,
    height: 3000,
    scaleFactor: 1,
  });
  assert.ok(analysis.warnings.some(w => /larger than the saved monitor/.test(w)));
});

test('a size below the app minimum warns about the raise', () => {
  const analysis = analyzeState({
    monitorName: 'X',
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 100,
    height: 80,
    scaleFactor: 1,
  });
  assert.ok(analysis.warnings.some(w => /below the app minimum/.test(w)));
});

test('a missing monitor name warns about the closest-monitor fallback', () => {
  const analysis = analyzeState({
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 1200,
    height: 760,
    scaleFactor: 1,
  });
  assert.ok(analysis.warnings.some(w => /no monitorName/.test(w)));
});

test('a clean report renders every field on its own line', () => {
  const analysis = analyzeState({
    monitorName: '\\\\.\\DISPLAY2',
    monitorX: 0,
    monitorY: 0,
    monitorWidth: 1920,
    monitorHeight: 1080,
    width: 1650,
    height: 1042,
    scaleFactor: 1.25,
    maximized: true,
  });
  const report = formatReport({ path: 'C:\\state.json', kind: 'installed', analysis });
  const lines = report.split('\n');
  assert.equal(lines[0], 'Window state: C:\\state.json');
  assert.ok(lines.some(line => line.includes('kind         installed')));
  assert.ok(lines.some(line => line.includes('physical     1650x1042')));
  assert.ok(lines.some(line => line.includes('logical      1320x834')));
  assert.ok(lines.some(line => line.includes('maximized    yes')));
  assert.ok(!lines.some(line => line.includes('warning')));
});
