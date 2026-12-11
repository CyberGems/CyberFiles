import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DYNAMIC_INVOKE_ALLOWLIST,
  COMMAND_NAME_LITERALS,
  allInvokedCommands,
  checkCommandNames,
  invokedCommands,
  registeredCommands,
  uninvokedCommands,
} from './commandNames.mjs';

const root = path.resolve(import.meta.dirname, '..');

const rustSource = `
    .invoke_handler(tauri::generate_handler![
        github_star::star_repository,
        hide_main_window,
        quit_app,
        read_clipboard_text,
    ])
`;

test('registrations are read from the handler, module paths included', () => {
  const registered = registeredCommands(rustSource);
  // A module-qualified entry registers the command name, not the path. Missing
  // this reported four false positives against the real file.
  assert.deepEqual(registered, ['star_repository', 'hide_main_window', 'quit_app', 'read_clipboard_text']);
});

test('a missing handler block is a failure, not an empty registry', () => {
  assert.equal(registeredCommands('fn main() {}'), null);
  const problems = checkCommandNames([{ file: 'a.ts', source: "invoke('x_y')" }], 'fn main() {}');
  assert.deepEqual(problems, ['src-tauri/src/main.rs no longer has a generate_handler! block']);
});

test('the three invoke shapes the app uses are all found', () => {
  assert.deepEqual(invokedCommands("await invoke<string>('read_clipboard_text')"), ['read_clipboard_text']);
  assert.deepEqual(invokedCommands("await runner('write_recovery_snapshot', { data })"), ['write_recovery_snapshot']);
  // The conditional call must yield both branches, and must not treat the
  // compared value as a command.
  const conditional = invokedCommands("await invoke(choice === 'hide' ? 'hide_main_window' : 'quit_app')");
  assert.deepEqual(conditional, ['hide_main_window', 'quit_app']);
});

test('a command used as a second argument is not a registration request', () => {
  // The first argument is the command; the rest is data.
  assert.deepEqual(invokedCommands("await invoke('open_file', { path: 'x' })"), ['open_file']);
});

test('an invoked name Rust does not register is reported with its file', () => {
  const problems = checkCommandNames(
    [{ file: 'src/a.ts', source: "invoke('missing_command')" }],
    rustSource,
  );
  assert.deepEqual(problems, ['src/a.ts invokes `missing_command` but Rust does not register it']);
});

test('a source with no invoke calls fails instead of passing empty', () => {
  // A scan that finds nothing looks exactly like a scan that passed.
  const problems = checkCommandNames([{ file: 'src/a.ts', source: 'const x = 1;' }], rustSource);
  assert.deepEqual(problems, ['no invoke calls were found: the scan is broken, not the app']);
});

test('the allowlist must correspond to something real', () => {
  for (const name of DYNAMIC_INVOKE_ALLOWLIST) {
    // Today it is empty, and this asserts any future entry is at least a
    // registered command so it cannot hide a typo.
    assert.equal(registeredCommands(rustSource)?.includes(name), true, `${name} is not registered`);
  }
});

test('uninvoked commands are reported without being treated as errors', () => {
  // `runtime_info` is called from Rust itself, so it is legitimately unused here.
  const uninvoked = uninvokedCommands(['hide_main_window', 'runtime_info'], [{ file: 'a.ts', source: "invoke('hide_main_window')" }]);
  assert.deepEqual(uninvoked, ['runtime_info']);
});

test('the real frontend and the real Rust file agree', () => {
  const files = ['src/utils/nativeFileSystem.ts', 'src/utils/recoverySnapshot.ts', 'src/App.tsx', 'src/utils/updates.ts'];
  const sources = files.map(file => ({ file, source: readFileSync(path.join(root, file), 'utf8') }));
  assert.deepEqual(checkCommandNames(sources, readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8')), []);
});

test('a renamed command in Rust is caught against the real file', () => {
  const rust = readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8');
  const renamed = rust.replace('            hide_main_window,', '            hide_main_window_v2,');
  const problems = checkCommandNames(
    [{ file: 'src/App.tsx', source: readFileSync(path.join(root, 'src/App.tsx'), 'utf8') }],
    renamed,
  );
  assert.ok(problems.some(problem => problem.includes('`hide_main_window`')));
});

test('a command chosen in another module is still counted', () => {
  // `nativeFileSystem.ts` passes a variable to invoke, so the commands live as
  // literals in `nativeFsMapping.ts`. Missing them reported both as unused and
  // would let a rename in either place pass.
  const source = readFileSync(path.join(root, 'src/utils/nativeFsMapping.ts'), 'utf8');
  const names = invokedCommands(source);
  assert.ok(names.includes('start_copy_operation'), 'copy must be found');
  assert.ok(names.includes('start_move_operation'), 'move must be found');
});

test('the literal list matches what the mapping module actually returns', () => {
  const source = readFileSync(path.join(root, 'src/utils/nativeFsMapping.ts'), 'utf8');
  for (const name of COMMAND_NAME_LITERALS) {
    assert.ok(source.includes(`'${name}'`), `${name} was renamed in nativeFsMapping.ts but not here`);
  }
});

test('the real scan finds the whole app surface', () => {
  // App.tsx calls most commands through the helpers in `src/utils`, so it holds
  // only a handful of direct `invoke` strings; the bulk live in
  // `nativeFileSystem.ts`. The bound is a floor to catch a broken extractor,
  // not a target.
  const appCommands = allInvokedCommands([
    { file: 'src/App.tsx', source: readFileSync(path.join(root, 'src/App.tsx'), 'utf8') },
  ]);
  assert.ok(appCommands.size >= 4, `expected a handful in App.tsx, found ${appCommands.size}`);

  const nativeCommands = allInvokedCommands([
    { file: 'src/utils/nativeFileSystem.ts', source: readFileSync(path.join(root, 'src/utils/nativeFileSystem.ts'), 'utf8') },
  ]);
  assert.ok(nativeCommands.size > 40, `expected the bulk in nativeFileSystem.ts, found ${nativeCommands.size}`);
});
