import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  camelCase,
  checkCommandArguments,
  countVariablePayloads,
  inlineInvokePayloads,
  rustCommandParameters,
  shapeCoverage,
  splitTopLevel,
  tsTypeShape,
  variablePayloadKeys,
} from './commandArguments.mjs';

const root = path.resolve(import.meta.dirname, '..');

const rust = `
#[tauri::command]
fn set_global_shortcut_settings(app: tauri::AppHandle, enabled: bool, shortcut: String) {}

#[tauri::command]
fn update_file_metadata_batch(request: FileMetadataUpdateRequest) -> Result<(), String> {}

#[tauri::command]
async fn download_update_package(state: State<'_, UpdateDownload>, update_rid: u32) -> Result<(), String> {}
`;

test('snake_case parameters become the camelCase wire names', () => {
  assert.equal(camelCase('target_path'), 'targetPath');
  assert.equal(camelCase('update_rid'), 'updateRid');
  assert.equal(camelCase('paths'), 'paths');
  assert.equal(camelCase('a_b_c'), 'aBC');
});

test('injected parameters are removed and the payload names are kept', () => {
  const commands = rustCommandParameters([rust]);
  // `app` is injected; `enabled` and `shortcut` are what the frontend sends.
  assert.deepEqual(commands.get('set_global_shortcut_settings'), ['enabled', 'shortcut']);
});

test('a generic with a comma does not become a parameter', () => {
  // `State<'_, UpdateDownload>` contains a comma. A naive split invented a
  // parameter named `UpdateDownload>`.
  assert.deepEqual(splitTopLevel("state: State<'_, UpdateDownload>, update_rid: u32"), [
    "state: State<'_, UpdateDownload>",
    'update_rid: u32',
  ]);
  assert.deepEqual(rustCommandParameters([rust]).get('download_update_package'), ['updateRid']);
});

test('a single struct parameter is one key, not its fields', () => {
  // The frontend sends `{ request }`, which is correct; splitting the struct
  // into fields would report it as a mismatch.
  assert.deepEqual(rustCommandParameters([rust]).get('update_file_metadata_batch'), ['request']);
});

test('shorthand payloads contribute their key', () => {
  const [call] = inlineInvokePayloads([{ file: 'a.ts', source: "invoke('x_y', { paths })" }]);
  assert.equal(call.command, 'x_y');
  assert.deepEqual(call.keys, ['paths']);
  // The value of a shorthand entry is the identifier itself, so the shape check
  // can see it is not a literal it understands.
  assert.deepEqual(call.entries, [{ key: 'paths', value: 'paths' }]);
  assert.equal(call.file, 'a.ts');
});

test('a payload on the next line is still read', () => {
  // Prettier formats a long generic this way.
  const source = "await invoke<{ kind: string }>(\n    'describe_address_target',\n    { path },\n  );";
  assert.deepEqual(inlineInvokePayloads([{ file: 'a.ts', source }])[0].keys, ['path']);
});

test('a payload that is a variable is counted, not guessed', () => {
  const source = "invoke('a_command', payload); invoke('b_command'); invoke('c_command', buildPayload())";
  // The first and third pass something the scan cannot read; the second sends nothing.
  assert.equal(countVariablePayloads([{ file: 'a.ts', source }]), 2);
  assert.deepEqual(inlineInvokePayloads([{ file: 'a.ts', source }]), []);
});

test('a key Rust does not declare is reported', () => {
  const problems = checkCommandArguments(
    [{ file: 'a.ts', source: "invoke('set_global_shortcut_settings', { enabled, shortcut, extra })" }],
    [rust],
  );
  assert.deepEqual(problems, [
    '`set_global_shortcut_settings` receives `extra`, which Rust does not declare (wants: enabled, shortcut)',
  ]);
});

test('a parameter the frontend does not send is reported', () => {
  const problems = checkCommandArguments(
    [{ file: 'a.ts', source: "invoke('set_global_shortcut_settings', { enabled })" }],
    [rust],
  );
  assert.deepEqual(problems, [
    '`set_global_shortcut_settings` declares `shortcut`, which a.ts does not send',
  ]);
});

test('a payload sent to an unparsed command is reported, not skipped', () => {
  const problems = checkCommandArguments(
    [{ file: 'a.ts', source: "invoke('mystery_command', { path })" }],
    [rust],
  );
  assert.deepEqual(problems, [
    'a.ts sends a payload to `mystery_command`, whose Rust signature was not parsed',
  ]);
});

test('a scan that finds nothing fails', () => {
  assert.deepEqual(checkCommandArguments([{ file: 'a.ts', source: 'const x = 1;' }], [rust]), [
    'no inline invoke payloads were found: the scan is broken, not the app',
  ]);
});

test('a value shape that contradicts the Rust type is reported', () => {
  // `paths` is a list on both sides; sending a plain string deserializes to an
  // error at runtime, and the name check cannot see it.
  const rustWithList = `
#[tauri::command]
fn start_copy_operation(paths: Vec<String>, target_path: String) {}
`;
  const problems = checkCommandArguments(
    [{ file: 'a.ts', source: "invoke('start_copy_operation', { paths: 'C:/one', targetPath: 'D:/x' })" }],
    [rustWithList],
  );
  assert.deepEqual(problems, [
    '`start_copy_operation` sends `paths` as string, but Rust declares `Vec<String>` (list)',
  ]);
});

test('a matching list and a matching string are accepted', () => {
  const rustWithList = `
#[tauri::command]
fn start_copy_operation(paths: Vec<String>, target_path: String) {}
`;
  assert.deepEqual(
    checkCommandArguments(
      [{ file: 'a.ts', source: "invoke('start_copy_operation', { paths: ['C:/one'], targetPath: 'D:/x' })" }],
      [rustWithList],
    ),
    [],
  );
});

test('a shorthand value borrows the type of the local variable', () => {
  // This is the shape almost every call in the app uses: `{ paths }`. The value
  // is a variable, so its shape comes from the enclosing signature.
  const rustWithList = `
#[tauri::command]
fn start_copy_operation(paths: Vec<String>) {}
`;
  const conflicting = `
export async function run(paths: string) {
  return invoke('start_copy_operation', { paths });
}
`;
  const problems = checkCommandArguments([{ file: 'a.ts', source: conflicting }], [rustWithList]);
  assert.deepEqual(problems, [
    '`start_copy_operation` sends `paths` as string, but Rust declares `Vec<String>` (list)',
  ]);

  const correct = `
export async function run(paths: string[]) {
  return invoke('start_copy_operation', { paths });
}
`;
  assert.deepEqual(checkCommandArguments([{ file: 'a.ts', source: correct }], [rustWithList]), []);
});

test('an untyped or union-typed variable is skipped, not guessed', () => {
  const rustWithList = `
#[tauri::command]
fn start_copy_operation(paths: Vec<String>) {}
`;
  const union = `
export async function run(paths: string | string[]) {
  return invoke('start_copy_operation', { paths });
}
`;
  // A union cannot be decided by a regex, so it must not produce a verdict.
  assert.deepEqual(checkCommandArguments([{ file: 'a.ts', source: union }], [rustWithList]), []);
});

test('the real value-shape coverage is reported and non-trivial', () => {
  const files = ['src/utils/nativeFileSystem.ts'];
  const sources = files.map(file => ({ file, source: readFileSync(path.join(root, file), 'utf8') }));
  const rustSources = readdirSync(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));
  const coverage = shapeCoverage(sources, rustSources);
  // The inference earns its keep only if it covers most values; a handful would
  // not justify the code. This bound catches the regex quietly breaking.
  assert.ok(coverage.compared > 30, `expected many compared values, got ${coverage.compared}`);
  assert.ok(coverage.skipped < coverage.compared, 'more values are decidable than not');
});

test('the real frontend matches the real Rust signatures', () => {
  const files = [
    'src/utils/nativeFileSystem.ts',
    'src/utils/updates.ts',
    'src/utils/workspaceProfiles.ts',
  ];
  const sources = files.map(file => ({ file, source: readFileSync(path.join(root, file), 'utf8') }));
  const rustSources = readdirSync(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));
  assert.deepEqual(checkCommandArguments(sources, rustSources), []);
});

test('a renamed Rust parameter is caught against the real files', () => {
  const main = readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8');
  // Rename one parameter of a command the frontend sends a literal payload to.
  const renamed = main.replace(
    'async fn update_file_metadata_batch(request: FileMetadataUpdateRequest)',
    'async fn update_file_metadata_batch(update_request: FileMetadataUpdateRequest)',
  );
  assert.notEqual(renamed, main, 'the signature to rename must still exist');
  const problems = checkCommandArguments(
    [{ file: 'src/utils/nativeFileSystem.ts', source: readFileSync(path.join(root, 'src/utils/nativeFileSystem.ts'), 'utf8') }],
    [renamed],
  );
  assert.ok(problems.some(problem => problem.includes('updateRequest')), `expected updateRequest in ${problems.join('; ')}`);
});

test('the real frontend matches the real Rust signatures', () => {
  const files = [
    'src/utils/nativeFileSystem.ts',
    'src/utils/updates.ts',
    'src/utils/workspaceProfiles.ts',
  ];
  const sources = files.map(file => ({ file, source: readFileSync(path.join(root, file), 'utf8') }));
  const rustSources = readdirSync(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));
  assert.deepEqual(checkCommandArguments(sources, rustSources), []);
});

test('a Pick-typed variable payload resolves to its keys', () => {
  const source = `
export async function change(settings: Pick<Settings, 'enabled' | 'shortcut'>) {
  return invoke('set_global_shortcut_settings', settings);
}
`;
  assert.deepEqual(variablePayloadKeys(source, 'set_global_shortcut_settings'), ['enabled', 'shortcut']);
});

test('a variable whose type is not a Pick is not resolved', () => {
  // Guessing here would be worse than saying nothing.
  const source = `
export async function change(settings: Settings) {
  return invoke('set_global_shortcut_settings', settings);
}
`;
  assert.equal(variablePayloadKeys(source, 'set_global_shortcut_settings'), null);
});

test('a Pick key Rust does not declare is reported', () => {
  const rust = `
#[tauri::command]
fn set_global_shortcut_settings(enabled: bool, shortcut: String) {}
`;
  const source = `
export async function change(settings: Pick<Settings, 'enabled' | 'shortcut' | 'extra'>) {
  return invoke('set_global_shortcut_settings', settings);
}
`;
  // A literal call is included so the "scan found nothing" guard stays quiet;
  // this test is about the variable payload, not about scan coverage.
  const withLiteral = source + "invoke('set_global_shortcut_settings', { enabled: true, shortcut: 'x' });";
  const problems = checkCommandArguments([{ file: 'a.ts', source: withLiteral }], [rust]);
  assert.deepEqual(problems, [
    '`set_global_shortcut_settings` receives `extra` through its variable payload, which Rust does not declare',
  ]);
});
