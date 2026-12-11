import assert from 'node:assert/strict';
import test from 'node:test';
import { NETWORK_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';
import {
  formatAttributes,
  mapNativeEntries,
  mapRecycleBinEntries,
  normalizeAddressTargetKind,
  shellMenuInvocation,
  shellMenuPoint,
  shellPathsFor,
  transferInvocation,
  type NativeFolderEntry,
  type NativeRecycleBinEntry,
} from './nativeFsMapping';

function row(overrides: Partial<NativeFolderEntry> = {}): NativeFolderEntry {
  return {
    name: 'notes.txt',
    path: 'C:\\Docs\\notes.txt',
    isFolder: false,
    isHidden: false,
    size: 2048,
    modifiedMs: 1_700_000_000_000,
    createdMs: 1_600_000_000_000,
    ...overrides,
  };
}

function binRow(overrides: Partial<NativeRecycleBinEntry> = {}): NativeRecycleBinEntry {
  return {
    id: 'ABCD1234',
    name: 'gone.txt',
    originalPath: 'C:\\Docs\\gone.txt',
    isFolder: false,
    size: 512,
    deletedAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

test('attributes list R, H and S in that order', () => {
  assert.equal(formatAttributes({}), '');
  assert.equal(formatAttributes({ isReadOnly: true }), 'R');
  assert.equal(formatAttributes({ isHidden: true }), 'H');
  assert.equal(formatAttributes({ isSystem: true }), 'S');
  // The order is the contract the listing filters on.
  assert.equal(formatAttributes({ isReadOnly: true, isHidden: true, isSystem: true }), 'RHS');
  assert.equal(formatAttributes({ isSystem: true, isReadOnly: true }), 'RS');
});

test('a listed file keeps the fields the pane renders', () => {
  const [item] = mapNativeEntries([row({ isReadOnly: true, isHidden: true })]);
  assert.equal(item.name, 'notes.txt');
  assert.equal(item.path, 'C:\\Docs\\notes.txt');
  assert.equal(item.isFolder, false);
  assert.equal(item.attributes, 'RH');
  assert.equal(item.type, 'text');
  assert.equal(item.size, 2048);
  assert.equal(item.extension, 'txt');
  assert.equal(item.modifiedAtMs, 1_700_000_000_000);
  assert.equal(item.createdAtMs, 1_600_000_000_000);
  assert.equal(typeof item.modifiedDate, 'string');
  assert.ok(item.modifiedDate.length > 0);
});

test('a folder gets no extension even when its name has a dot', () => {
  const [item] = mapNativeEntries([row({ name: 'Reports.2026', path: 'C:\\Docs\\Reports.2026', isFolder: true })]);
  assert.equal(item.extension, '');
  assert.equal(item.type, 'folder');
});

test('a missing timestamp becomes undefined, not an epoch date', () => {
  const [item] = mapNativeEntries([row({ modifiedMs: null, createdMs: null })]);
  assert.equal(item.modifiedAtMs, undefined);
  assert.equal(item.createdAtMs, undefined);
});

test('the id is derived from the lowercased path so selection survives a refresh', () => {
  const [item] = mapNativeEntries([row({ path: 'C:\\Docs\\Notes.TXT' })]);
  assert.equal(item.id, `native-${encodeURIComponent('c:\\docs\\notes.txt')}`);
  // Two rows for the same file produce the same id regardless of case.
  const [again] = mapNativeEntries([row({ path: 'c:\\docs\\notes.txt' })]);
  assert.equal(again.id, item.id);
  // Percent-encoding keeps a space or an accent from producing a raw id.
  const [spaced] = mapNativeEntries([row({ name: 'my file.txt', path: 'C:\\Docs\\my file.txt' })]);
  assert.ok(spaced.id.startsWith('native-'));
  assert.equal(spaced.id.includes(' '), false);
});

test('the recycle bin id comes from the shell id, not the old path', () => {
  const [item] = mapRecycleBinEntries([binRow({ id: 'ZZ-99', originalPath: null })]);
  assert.equal(item.id, `recycle-bin-${encodeURIComponent('zz-99')}`);
  assert.equal(item.recycleBinId, 'ZZ-99');
  // A deleted folder often has no recorded original path.
  assert.equal(item.path, '');
  assert.equal(item.originalPath, undefined);
});

test('a recycle bin row without a timestamp still renders', () => {
  const [item] = mapRecycleBinEntries([binRow({ deletedAtMs: null })]);
  assert.equal(item.modifiedAtMs, undefined);
  assert.equal(typeof item.modifiedDate, 'string');
});

test('a deleted folder reports no extension', () => {
  const [item] = mapRecycleBinEntries([binRow({ name: 'old.folder', isFolder: true })]);
  assert.equal(item.extension, '');
  assert.equal(item.isFolder, true);
});

test('virtual locations are translated for the Shell and real paths pass through', () => {
  assert.deepEqual(shellPathsFor([SYSTEM_HOME_PATH]), ['::{20D04FE0-3AEA-1069-A2D8-08002B30309D}']);
  assert.deepEqual(shellPathsFor([NETWORK_PATH]), ['::{F02C1A0D-BD21-4E75-9E85-5BCB4F52F3BE}']);
  assert.deepEqual(shellPathsFor([RECYCLE_BIN_PATH]), ['::{645FF040-5081-101B-9F08-00AA002F954E}']);
  // A real file keeps its own path, and unknown virtual-ish strings are not guessed.
  assert.deepEqual(shellPathsFor(['C:\\Docs\\notes.txt']), ['C:\\Docs\\notes.txt']);
  assert.deepEqual(shellPathsFor(['::unknown::']), ['::unknown::']);
});

test('a mixed selection translates only the virtual entries', () => {
  assert.deepEqual(shellPathsFor([SYSTEM_HOME_PATH, 'C:\\Docs\\a.txt']), [
    '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
    'C:\\Docs\\a.txt',
  ]);
});

test('the shell menu point is rounded, not truncated', () => {
  assert.deepEqual(shellMenuPoint(10.4, 20.6), { x: 10, y: 21 });
  // Math.round, not Math.floor: 10.6 must not collapse to 10.
  assert.deepEqual(shellMenuPoint(10.6, 10.5), { x: 11, y: 11 });
  assert.deepEqual(shellMenuPoint(-3.5, -0.4), { x: -3, y: -0 });
});

test('an unknown address kind is refused instead of guessed', () => {
  assert.equal(normalizeAddressTargetKind('folder'), 'folder');
  assert.equal(normalizeAddressTargetKind('file'), 'file');
  assert.equal(normalizeAddressTargetKind('other'), 'other');
  // A kind Rust might add later must not reach the open logic.
  assert.equal(normalizeAddressTargetKind('symlink'), 'other');
  assert.equal(normalizeAddressTargetKind(undefined), 'other');
  assert.equal(normalizeAddressTargetKind(null), 'other');
  assert.equal(normalizeAddressTargetKind(7), 'other');
});

test('a copy and a move pick different commands with the same keys', () => {
  const copied = transferInvocation(['C:\\a.txt'], 'D:\\Dest', 'job-1', false, true);
  assert.equal(copied.command, 'start_copy_operation');
  assert.deepEqual(copied.args, { paths: ['C:\\a.txt'], targetPath: 'D:\\Dest', jobId: 'job-1', preserveNames: true });

  const moved = transferInvocation(['C:\\a.txt'], 'D:\\Dest', 'job-1', true);
  assert.equal(moved.command, 'start_move_operation');
  // `preserveNames` defaults to false and must still be sent: Rust expects the key.
  assert.deepEqual(moved.args, { paths: ['C:\\a.txt'], targetPath: 'D:\\Dest', jobId: 'job-1', preserveNames: false });
});

test('the transfer argument keys are the camelCase names Tauri expects', () => {
  // Rust declares `target_path`, `job_id` and `preserve_names`; Tauri renames
  // them for the wire. A snake_case key here would arrive as a missing argument.
  const { args } = transferInvocation(['C:\\a.txt'], 'D:\\Dest', 'job-1', false);
  assert.deepEqual(Object.keys(args).sort(), ['jobId', 'paths', 'preserveNames', 'targetPath']);
  for (const key of ['target_path', 'job_id', 'preserve_names']) {
    assert.equal(key in args, false, `${key} is the Rust name, not the wire name`);
  }
});

test('the Shell menu payload translates paths and rounds the point', () => {
  assert.deepEqual(shellMenuInvocation(['C:\\a.txt'], 10.6, 20.4), { paths: ['C:\\a.txt'], x: 11, y: 20 });
  // A virtual location becomes its namespace name, and the key set matches Rust.
  assert.deepEqual(shellMenuInvocation([SYSTEM_HOME_PATH], 0, 0), {
    paths: ['::{20D04FE0-3AEA-1069-A2D8-08002B30309D}'],
    x: 0,
    y: 0,
  });
});
