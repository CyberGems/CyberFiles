import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkTauriContract, readFrontendSources, readRustSources } from './tauriContract.mjs';
import { RESPONSE_STRUCTS } from './responseFields.mjs';

const root = path.resolve(import.meta.dirname, '..');

/**
 * A minimal frontend that satisfies every part of the contract: one literal
 * payload call, one listener, and the four response interfaces.
 */
const frontend = [
  {
    file: 'src/a.ts',
    source: [
      "export async function run(paths: string[]) { return invoke('start_copy_operation', { paths }); }",
      "listen('drives-changed', cb);",
    ].join('\n'),
  },
  {
    file: 'src/responses.ts',
    source: [
      'interface LoadedNativeFolder {',
      '  rootPath: string;',
      '  rootName: string;',
      '  entries: unknown[];',
      '  counts: unknown;',
      '  hasMore: boolean;',
      '  nextOffset: number;',
      '  viewStateMode?: string | null;',
      '}',
      'interface NativeDirectoryCounts {',
      '  fileCount: number;',
      '  folderCount: number;',
      '  visibleFileCount: number;',
      '  visibleFolderCount: number;',
      '  hiddenCount: number;',
      '}',
      'interface LoadedRecycleBin {',
      '  entries: unknown[];',
      '  hasMore: boolean;',
      '  nextOffset: number;',
      '}',
      'interface RecycleBinRestoreResult {',
      '  restoredIds: string[];',
      '  failures: unknown[];',
      '}',
      'interface LoadedNativeFlatFolder {',
      '  entries: unknown[];',
      '  counts: unknown;',
      '  skippedCount: number;',
      '  truncated: boolean;',
      '}',
      'interface NativeFolderSizeCalculation {',
      '  size: number;',
      '  entriesScanned: number;',
      '  complete: boolean;',
      '}',
      'interface NativeArchivePreviewEntry {',
      '  name: string;',
      '  isDirectory: boolean;',
      '  size: number;',
      '  compressedSize: number;',
      '  unsafePath: boolean;',
      '  link: boolean;',
      '  extractable: boolean;',
      '}',
      'interface NativeArchivePreview {',
      '  entries: unknown[];',
      '  totalEntries: number;',
      '  totalBytes: number;',
      '  truncated: boolean;',
      '}',
      'interface NativeOperationResult {',
      '  completedPaths: string[];',
      '  failures: unknown[];',
      '}',
    ].join('\n'),
  },
];

const RUST_FIXTURE = [
  '#[tauri::command]',
  'fn start_copy_operation(paths: Vec<String>) {}',
  '',
  'fn announce(app: &tauri::AppHandle) {',
  '    let _ = app.emit("drives-changed", ());',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct DirectoryListing {',
  '    root_path: String,',
  '    root_name: String,',
  '    entries: Vec<String>,',
  '    counts: DirectoryCounts,',
  '    has_more: bool,',
  '    next_offset: usize,',
  '    view_state_mode: Option<String>,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct DirectoryCounts {',
  '    file_count: usize,',
  '    folder_count: usize,',
  '    visible_file_count: usize,',
  '    visible_folder_count: usize,',
  '    hidden_count: usize,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct LoadedRecycleBin {',
  '    entries: Vec<String>,',
  '    has_more: bool,',
  '    next_offset: usize,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct RecycleBinRestoreResult {',
  '    restored_ids: Vec<String>,',
  '    failures: Vec<String>,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct FlatDirectoryListing {',
  '    entries: Vec<String>,',
  '    counts: DirectoryCounts,',
  '    skipped_count: usize,',
  '    truncated: bool,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct FolderSizeCalculation {',
  '    size: u64,',
  '    entries_scanned: usize,',
  '    complete: bool,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct ArchivePreviewEntry {',
  '    name: String,',
  '    is_directory: bool,',
  '    size: u64,',
  '    compressed_size: u64,',
  '    unsafe_path: bool,',
  '    link: bool,',
  '    extractable: bool,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct ArchivePreview {',
  '    entries: Vec<String>,',
  '    total_entries: usize,',
  '    total_bytes: u64,',
  '    truncated: bool,',
  '}',
  '',
  '#[serde(rename_all = "camelCase")]',
  'struct NativeOperationResult {',
  '    completed_paths: Vec<String>,',
  '    failures: Vec<String>,',
  '}',
  '',
  'pub fn build() {',
  '    tauri::Builder::default()',
  '        .invoke_handler(tauri::generate_handler![',
  '            start_copy_operation,',
  '        ])',
  '}',
].join('\n');

const rust = [RUST_FIXTURE];

test('a clean pair produces no problems and a full summary', () => {
  const { problems, summary } = checkTauriContract({ frontend, rust });
  assert.deepEqual(problems, []);
  assert.equal(summary.invoked, 1);
  assert.equal(summary.registered, 1);
  assert.deepEqual(summary.uninvoked, []);
  assert.equal(summary.inlinePayloads, 1);
  assert.equal(summary.unreadablePayloads, 0);
  // The fixture models four of the nine real pairs.
  assert.equal(summary.responseStructs, RESPONSE_STRUCTS.length);
});

test('a missing registration is reported through the combined result', () => {
  const { problems } = checkTauriContract({
    frontend: [{ file: 'src/a.ts', source: "invoke('not_registered', { x: 1 })" }],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('`not_registered`')));
});

test('a payload key mismatch is reported through the combined result', () => {
  const { problems } = checkTauriContract({
    frontend: [{ file: 'src/a.ts', source: "invoke('start_copy_operation', { wrongKey })" }],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('`wrongKey`')));
});

test('a value shape mismatch is reported through the combined result', () => {
  const { problems } = checkTauriContract({
    frontend: [{ file: 'src/a.ts', source: "invoke('start_copy_operation', { paths: 'single' })" }],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('sends `paths` as string')));
});

test('an event nobody emits is reported through the combined result', () => {
  const { problems } = checkTauriContract({
    frontend: [{ file: 'src/a.ts', source: "listen('never-emitted', cb);" }],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('`never-emitted`')));
});

test('a response field mismatch is reported through the combined result', () => {
  const { problems } = checkTauriContract({
    frontend: [
      frontend[0],
      // A short interface: Rust sends nextOffset and the frontend ignores it.
      { file: 'src/responses2.ts', source: 'interface LoadedRecycleBin {\n  entries: unknown[];\n  hasMore: boolean;\n}\n' },
    ],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('sends `nextOffset`')));
});

test('the recovery check only runs when asked', () => {
  // One handler per source: `registeredCommands` reads the first block, which
  // is what a real app has.
  const rustWithRecovery = [
    RUST_FIXTURE.replace(
      '            start_copy_operation,',
      [
        '            start_copy_operation,',
        '            write_recovery_snapshot,',
        '            read_recovery_snapshot,',
        '            clear_recovery_snapshot,',
        '            claim_webview_boot,',
      ].join('\n'),
    ) + [
      '',
      '#[tauri::command]',
      'fn write_recovery_snapshot(data: String) {}',
      '#[tauri::command]',
      'fn read_recovery_snapshot() -> Option<String> { None }',
      '#[tauri::command]',
      'fn clear_recovery_snapshot() -> Result<(), String> { Ok(()) }',
      '#[tauri::command]',
      'fn claim_webview_boot() -> bool { true }',
    ].join('\n'),
  ];
  const completeModule = [
    "export async function a() { await runner('write_recovery_snapshot'); }",
    "export async function b() { await runner('read_recovery_snapshot'); }",
    "export async function c() { await runner('clear_recovery_snapshot'); }",
    "export async function d() { await runner('claim_webview_boot'); }",
  ].join('\n');

  // Not asked for: the recovery check adds nothing.
  const withoutRecovery = checkTauriContract({ frontend, rust: rustWithRecovery });
  assert.deepEqual(withoutRecovery.problems, []);

  // Asked for and complete: still clean.
  assert.deepEqual(
    checkTauriContract({ frontend, rust: rustWithRecovery, recovery: completeModule }).problems,
    [],
  );

  // Asked for and missing a call: the check names it.
  const incomplete = checkTauriContract({
    frontend,
    rust: rustWithRecovery,
    recovery: completeModule.replace("await runner('clear_recovery_snapshot')", 'nothing()'),
  });
  assert.ok(incomplete.problems.some(problem => problem.includes('no longer invokes `clear_recovery_snapshot`')));
});

test('the summary counts what the narrower checks report', () => {
  // These numbers come from three separate scripts. If this drifts, the
  // unified output stops being a faithful replacement.
  const sources = readFrontendSources(root);
  const rustSources = readRustSources(root);
  const { problems, summary } = checkTauriContract({ frontend: sources, rust: rustSources });

  assert.deepEqual(problems, []);
  assert.ok(summary.invoked > 90, `expected ~106 commands, got ${summary.invoked}`);
  assert.equal(summary.registered, 107);
  assert.deepEqual(summary.uninvoked, ['runtime_info']);
  assert.equal(summary.inlinePayloads, 64);
  assert.equal(summary.unreadablePayloads, 3);
  assert.equal(summary.shapesCompared, 76);
  assert.equal(summary.shapesSkipped, 20);
  assert.equal(summary.recoveryCommands, 4);
  assert.equal(summary.eventsEmitted, 16);
  assert.equal(summary.eventsListened, 17);
  assert.deepEqual(summary.eventsUnheard, []);
  assert.equal(summary.responseStructs, 9);
});

test('the source readers exclude tests and stop at the right tree', () => {
  const sources = readFrontendSources(root);
  assert.ok(sources.length > 20, `expected many frontend files, got ${sources.length}`);
  // A test file invokes mock commands and would poison both sides.
  assert.equal(sources.some(entry => entry.file.includes('.test.')), false);
  // Every path is repo-relative with forward slashes, which is what the
  // argument check appends to.
  for (const entry of sources) {
    assert.equal(entry.file.includes('\\'), false, `${entry.file} must use forward slashes`);
    assert.ok(entry.file.startsWith('src/'), `${entry.file} must be under src/`);
  }

  const rustSources = readRustSources(root);
  assert.ok(rustSources.length > 5, `expected several Rust files, got ${rustSources.length}`);
});

test('a frontend source with no invoke fails rather than passing empty', () => {
  const { problems } = checkTauriContract({
    frontend: [{ file: 'src/a.ts', source: 'const x = 1;' }],
    rust,
  });
  assert.ok(problems.some(problem => problem.includes('scan is broken')));
});

test('every payload the scan cannot read is covered elsewhere', () => {
  // A variable payload is acceptable only when it is a `Pick` the guard
  // resolves, or a helper whose output a unit test pins. This asserts that
  // inventory instead of leaving it in a comment.
  const sources = readFrontendSources(root);
  const unresolved = [];
  for (const { file, source } of sources) {
    for (const match of source.matchAll(/\binvoke(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
      unresolved.push(`${file}:${match[1]}:${match[2]}`);
    }
  }
  // Exactly one today: the Pick-typed settings payload in SettingsModal.
  assert.deepEqual(unresolved, ['src/components/SettingsModal.tsx:set_global_shortcut_settings:settings']);

  // The two helper-built ones are pinned by a test in nativeFsMapping.
  const helperTest = readFileSync(path.join(root, 'src/utils/nativeFsMapping.test.ts'), 'utf8');
  assert.ok(helperTest.includes('shellMenuInvocation'), 'the helper payload must keep its unit test');
});
