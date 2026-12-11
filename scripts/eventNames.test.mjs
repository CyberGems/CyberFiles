import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  checkEventNames,
  frontendEmittedEvents,
  frontendListenedEvents,
  rustEmittedEvents,
  unheardEvents,
} from './eventNames.mjs';

const root = path.resolve(import.meta.dirname, '..');

function frontendSources() {
  const walk = (directory, collected = []) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) walk(full, collected);
      else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
    }
    return collected;
  };
  return walk(path.join(root, 'src')).map(file => ({
    file: path.relative(root, file).split(path.sep).join('/'),
    source: readFileSync(file, 'utf8'),
  }));
}

function rustSources() {
  return readdirSync(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));
}

test('both emit forms are read, and emit_to takes the second argument', () => {
  const rust = [
    'app.emit("drives-changed", ());',
    'app.emit_to("tray_pin_tip", "tray-pin-tip-state", payload);',
  ];
  // Reading the first argument of emit_to would record the window label as an
  // event, which is the mistake this test exists to prevent.
  assert.deepEqual(rustEmittedEvents(rust), ['drives-changed', 'tray-pin-tip-state']);
});

test('a listener is read from the frontend', () => {
  const frontend = [{ file: 'a.tsx', source: "listen('drives-changed', () => {});" }];
  assert.deepEqual(frontendListenedEvents(frontend), ['drives-changed']);
  // The generic form is used too.
  assert.deepEqual(
    frontendListenedEvents([{ file: 'a.tsx', source: "listen<Payload>('transfer-operation-progress', cb);" }]),
    ['transfer-operation-progress'],
  );
});

test('an event the frontend emits to itself counts as emitted', () => {
  const frontend = [
    { file: 'App.tsx', source: "void emit('tray-quick-folders-updated').catch(() => {});" },
    { file: 'TrayMenu.tsx', source: "listen('tray-quick-folders-updated', cb);" },
  ];
  assert.deepEqual(frontendEmittedEvents(frontend), ['tray-quick-folders-updated']);
  // Without counting the frontend emit, the listener in TrayMenu would be
  // reported as dead.
  assert.deepEqual(checkEventNames(frontend, []), []);
});

test('a listener nothing emits is reported with the file', () => {
  const frontend = [{ file: 'src/App.tsx', source: "listen('gone-event', cb);" }];
  const problems = checkEventNames(frontend, []);
  assert.deepEqual(problems, ['src/App.tsx listens for `gone-event`, which nothing emits']);
});

test('an emitted event nobody listens to is reported as a count, not an error', () => {
  const frontend = [{ file: 'a.tsx', source: "listen('heard', cb);" }];
  const rust = ['app.emit("heard", ());', 'app.emit("unheard", ());'];
  assert.deepEqual(checkEventNames(frontend, rust), []);
  assert.deepEqual(unheardEvents(frontend, rust), ['unheard']);
});

test('a scan with no listeners fails rather than passing empty', () => {
  assert.deepEqual(checkEventNames([{ file: 'a.ts', source: 'const x = 1;' }], []), [
    'no listen calls were found: the scan is broken, not the app',
  ]);
});

test('the real event surface is complete in both directions', () => {
  const frontend = frontendSources();
  const rust = rustSources();
  // Nothing listens for a name that is never emitted, and nothing is emitted
  // without a listener: the first is dead UI, the second is wasted work.
  assert.deepEqual(checkEventNames(frontend, rust), []);
  assert.deepEqual(unheardEvents(frontend, rust), []);

  // A sane floor: the app has a real event surface, and a broken scan would
  // report zero on both sides.
  assert.ok(rustEmittedEvents(rust).length > 10, `expected many Rust events, got ${rustEmittedEvents(rust).length}`);
  assert.ok(frontendListenedEvents(frontend).length > 10, 'expected many listeners');
});

test('a renamed event on the Rust side is caught against the real files', () => {
  const rust = rustSources().join('\n').replace('"drives-changed"', '"drives-changed-v2"');
  const problems = checkEventNames(frontendSources(), [rust]);
  // The loader normalizes paths to forward slashes, so the message does too.
  assert.deepEqual(problems, ['src/App.tsx listens for `drives-changed`, which nothing emits']);
});
