import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkTauriContract, readFrontendSources, readRustSources } from './tauriContract.mjs';
import { RESPONSE_STRUCTS, camelCaseField } from './responseFields.mjs';

const root = path.resolve(import.meta.dirname, '..');

/**
 * The snake_case fields of every struct in `RESPONSE_STRUCTS`, as Rust declares
 * them. Both fixtures are generated from this one table, so the pair list and
 * the fixture cannot drift apart: adding a pair without its fields fails the
 * coverage test below instead of silently comparing nothing.
 *
 * Only the names matter here. The value-shape check reads types, but it runs
 * over the real sources, and the fixture only exercises one command.
 */
const WIRE_FIELDS = {
  DirectoryListing: ['root_path', 'root_name', 'entries', 'counts', 'has_more', 'next_offset', 'view_state_mode'],
  FlatDirectoryListing: ['entries', 'counts', 'skipped_count', 'truncated'],
  DirectoryCounts: ['file_count', 'folder_count', 'visible_file_count', 'visible_folder_count', 'hidden_count'],
  FolderChildCounts: ['file_count', 'folder_count', 'extension_counts'],
  NativeFolderEntry: ['name', 'path', 'is_folder', 'is_hidden', 'is_read_only', 'is_system', 'size', 'modified_ms', 'created_ms'],
  NativeDrive: ['id', 'letter', 'label', 'total_bytes', 'used_bytes', 'kind', 'root_path', 'device_subtype', 'device_type_label'],
  NativeDriveCapacity: ['letter', 'total_bytes', 'used_bytes'],
  NativeLocation: ['id', 'path'],
  NativeNetworkResource: ['id', 'name', 'path', 'kind', 'comment', 'drive_letter'],
  NetworkHostStatus: ['path', 'online', 'latency_ms'],
  WindowsSpecialFolder: ['id', 'path', 'is_file'],
  NativeOperationResult: ['completed_paths', 'failures'],
  TransferOperationProgress: [
    'job_id', 'phase', 'current_item', 'bytes_copied', 'total_bytes',
    'current_file_bytes', 'current_file_total', 'items_completed', 'total_items',
  ],
  TransferOperationFinished: ['job_id', 'result'],
  NativeCreatedImage: ['path', 'name', 'size', 'modified_ms', 'created_ms'],
  FolderSizeCalculation: ['size', 'entries_scanned', 'complete'],
  NativeFileClipboard: ['paths', 'is_cut', 'sequence_number'],
  RecycleBinEntry: ['id', 'name', 'original_path', 'is_folder', 'size', 'deleted_at_ms'],
  LoadedRecycleBin: ['entries', 'has_more', 'next_offset'],
  RecycleBinStatus: ['available', 'item_count', 'total_bytes'],
  RecycleBinDeleteResult: ['recycled_paths', 'recycled', 'failures'],
  RecycleBinRestoreResult: ['restored_ids', 'failures'],
  ArchivePreview: ['entries', 'total_entries', 'total_bytes', 'truncated'],
  ArchivePreviewEntry: ['name', 'is_directory', 'size', 'compressed_size', 'unsafe_path', 'link', 'extractable'],
  NativeFileMetadataSnapshot: [
    'path', 'is_folder', 'created_ms', 'modified_ms', 'accessed_ms',
    'read_only', 'hidden', 'system', 'raw_attributes',
  ],
  NativeFileMetadataRestoreEntry: ['path', 'created_ms', 'modified_ms', 'accessed_ms', 'raw_attributes'],
  FileMetadataUpdateResult: ['updated_paths', 'failures', 'previous_snapshots'],
  AddressTargetInfo: ['kind', 'resolved_path', 'is_other'],
  LaunchContext: ['startup', 'win_e', 'target_path'],
  TrayMenuSnapshot: ['window_state', 'hotkey', 'language', 'version', 'flyout_side', 'vertical_align'],
  ExternalFileDragPayload: ['kind', 'paths', 'x', 'y', 'scale_factor', 'ctrl_key', 'shift_key', 'alt_key'],
  InstancePreferencesStatus: ['allow_multiple_instances', 'supported'],
  GlobalShortcutStatus: ['enabled', 'shortcut', 'registered'],
};

/** A frontend that satisfies every part of the contract, response pairs included. */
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
    source: RESPONSE_STRUCTS.flatMap(({ frontend: name, rust }) => [
      `interface ${name} {`,
      ...WIRE_FIELDS[rust].map(field => `  ${camelCaseField(field)}: unknown;`),
      '}',
    ]).join('\n'),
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
  // Every struct carries the serde attribute, because that is what the real
  // ones do and the mapping depends on it.
  ...RESPONSE_STRUCTS.flatMap(({ rust }) => [
    '#[serde(rename_all = "camelCase")]',
    `struct ${rust} {`,
    ...WIRE_FIELDS[rust].map(field => `    ${field}: String,`),
    '}',
    '',
  ]),
  'pub fn build() {',
  '    tauri::Builder::default()',
  '        .invoke_handler(tauri::generate_handler![',
  '            start_copy_operation,',
  '        ])',
  '}',
].join('\n');

const rust = [RUST_FIXTURE];

test('the fixture covers every pair in the response table', () => {
  // If a pair is added to `RESPONSE_STRUCTS` without a field list here, the
  // generated fixture would emit an empty struct, which compares equal to an
  // empty interface and hides the pair. This catches that.
  assert.deepEqual(
    Object.keys(WIRE_FIELDS).sort(),
    RESPONSE_STRUCTS.map(pair => pair.rust).sort(),
    'WIRE_FIELDS and RESPONSE_STRUCTS must name the same structs',
  );
  for (const [name, fields] of Object.entries(WIRE_FIELDS)) {
    assert.ok(fields.length > 0, `${name} must declare at least one field`);
  }
});

test('a clean pair produces no problems and a full summary', () => {
  const { problems, summary } = checkTauriContract({ frontend, rust });
  assert.deepEqual(problems, []);
  assert.equal(summary.invoked, 1);
  assert.equal(summary.registered, 1);
  assert.deepEqual(summary.uninvoked, []);
  assert.equal(summary.inlinePayloads, 1);
  assert.equal(summary.unreadablePayloads, 0);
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
  assert.ok(summary.invoked > 90, `expected ~113 commands, got ${summary.invoked}`);
  assert.equal(summary.registered, 114);
  assert.deepEqual(summary.uninvoked, ['runtime_info']);
  assert.equal(summary.inlinePayloads, 68);
  assert.equal(summary.unreadablePayloads, 3);
  assert.equal(summary.shapesCompared, 78);
  assert.equal(summary.shapesSkipped, 23);
  assert.equal(summary.recoveryCommands, 4);
  assert.equal(summary.eventsEmitted, 18);
  assert.equal(summary.eventsListened, 19);
  assert.deepEqual(summary.eventsUnheard, []);
  assert.equal(summary.responseStructs, 33);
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

test('the tray pin tip is hidden through the same Win32 path that reveals it', () => {
  const main = readFileSync(path.join(root, 'src-tauri/src/main.rs'), 'utf8');
  const reveal = main.match(/fn reveal_tray_pin_tip\([\s\S]*?\n\}/);
  const conceal = main.match(/fn conceal_tray_pin_tip\([\s\S]*?\n\}/);
  assert.ok(reveal && /SW_SHOWNOACTIVATE/.test(reveal[0]), 'reveal must stay passive');
  assert.ok(conceal && /SW_HIDE/.test(conceal[0]), 'conceal must hide the raw Win32 window');
  for (const command of ['hide_tray_pin_tip', 'open_tray_pin_settings']) {
    const body = main.match(new RegExp(`fn ${command}\\([\\s\\S]*?\\n\\}`));
    assert.ok(body && /conceal_tray_pin_tip\(&window\)/.test(body[0]), `${command} must use the Win32 helper`);
    assert.equal(body && /window\.hide\(\)/.test(body[0]), false, `${command} must not rely on Tauri's VISIBLE flag`);
  }
});
