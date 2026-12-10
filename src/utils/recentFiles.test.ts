import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileItem } from '../types';
import {
  entryFromFile,
  pruneRecentEntries,
  recordRecentEntry,
  removeRecentEntry,
  renameRecentEntries,
  toRecentFileItem,
  recentFileActions,
  type RecentEntry,
} from './recentFiles';

function file(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: 'id',
    name: 'report.txt',
    path: 'C:/Docs/report.txt',
    isFolder: false,
    type: 'text',
    size: 1024,
    modifiedDate: '2026-12-09 10:00',
    modifiedAtMs: 1_700_000_000_000,
    extension: 'txt',
    ...overrides,
  };
}

function entry(path: string, openedAtMs: number, overrides: Partial<RecentEntry> = {}): RecentEntry {
  return {
    path,
    name: path.split('/').pop() ?? path,
    size: 10,
    modifiedDate: '2026-12-09 10:00',
    type: 'text',
    extension: 'txt',
    openedAtMs,
    ...overrides,
  };
}

test('records the newest opening first and keeps one row per path', () => {
  const first = recordRecentEntry([], file(), 1_000);
  assert.equal(first.length, 1);
  assert.equal(first[0].openedAtMs, 1_000);

  // Opening the same file again moves it to the top instead of duplicating it.
  const reopened = recordRecentEntry(first, file(), 2_000);
  assert.equal(reopened.length, 1);
  assert.equal(reopened[0].openedAtMs, 2_000);

  const withSecond = recordRecentEntry(reopened, file({ path: 'C:/Docs/other.txt', name: 'other.txt' }), 3_000);
  assert.deepEqual(withSecond.map(item => item.name), ['other.txt', 'report.txt']);
});

test('paths are compared without case so Windows duplicates collapse', () => {
  const recorded = recordRecentEntry([], file({ path: 'C:/Docs/Report.TXT' }), 1_000);
  const again = recordRecentEntry(recorded, file({ path: 'c:/docs/report.txt' }), 2_000);
  assert.equal(again.length, 1);
  assert.equal(again[0].path, 'c:/docs/report.txt', 'the newest spelling wins');
  assert.equal(again[0].openedAtMs, 2_000);
});

test('removes and prunes by path', () => {
  const entries = [entry('C:/a.txt', 2), entry('C:/b.txt', 1)];
  assert.deepEqual(removeRecentEntry(entries, 'c:/A.txt').map(item => item.path), ['C:/b.txt']);
  assert.deepEqual(
    pruneRecentEntries(entries, path => path.endsWith('b.txt')).map(item => item.path),
    ['C:/b.txt'],
  );
});

test('renaming follows the file and everything inside a renamed folder', () => {
  const entries = [
    entry('C:/Docs/report.txt', 3),
    entry('C:/Docs/sub/notes.txt', 2),
    entry('C:/Other/report.txt', 1),
  ];

  const renamedFile = renameRecentEntries(entries, 'C:/Docs/report.txt', 'C:/Docs/final.txt');
  assert.deepEqual(renamedFile.map(item => item.path), [
    'C:/Docs/final.txt',
    'C:/Docs/sub/notes.txt',
    'C:/Other/report.txt',
  ]);
  // Without an explicit name the leaf of the new path is used.
  assert.equal(renamedFile[0].name, 'final.txt');

  const renamedFolder = renameRecentEntries(entries, 'C:/Docs', 'C:/Archive');
  assert.deepEqual(renamedFolder.map(item => item.path), [
    'C:/Archive/report.txt',
    'C:/Archive/sub/notes.txt',
    'C:/Other/report.txt',
  ]);
  // A sibling that merely shares a prefix is not part of the rename.
  assert.equal(renamedFolder[2].path, 'C:/Other/report.txt');
});

test('a folder rename does not touch a path that only shares the prefix', () => {
  const entries = [entry('C:/Docs2/file.txt', 1)];
  const renamed = renameRecentEntries(entries, 'C:/Docs', 'C:/Archive');
  assert.equal(renamed[0].path, 'C:/Docs2/file.txt');
});

test('stored entries are sanitized on the way in', () => {
  const values = new Map<string, string>();
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  } as unknown as Window & typeof globalThis;

  try {
    // Garbage in every shape the sanitizer is meant to survive.
    values.set('cyberfiles_recent_files_v1', JSON.stringify([
      null,
      'not an object',
      { path: 42, name: 'x', openedAtMs: 1 },
      { path: 'C:/ok.txt', name: 'ok.txt' }, // no openedAtMs
      { path: 'C:/nan.txt', name: 'nan.txt', openedAtMs: Number.NaN },
      { path: 'C:/inf.txt', name: 'inf.txt', openedAtMs: Number.POSITIVE_INFINITY },
      { path: 'C:/good.txt', name: 'good.txt', openedAtMs: 500, size: 'big', type: 'nonsense' },
    ]));

    const loaded = recentFileActions.loadEntries();
    assert.deepEqual(loaded.map(item => item.path), ['C:/good.txt']);
    // A bad size becomes 0 and an unknown type is re-detected from the name.
    assert.equal(loaded[0].size, 0);
    assert.equal(loaded[0].type, 'text');
    assert.equal(loaded[0].extension, 'txt', 'a missing extension is derived from the name');

    // Surviving a non-array payload matters: an old format must not throw.
    values.set('cyberfiles_recent_files_v1', JSON.stringify({ not: 'a list' }));
    assert.deepEqual(recentFileActions.loadEntries(), []);

    values.set('cyberfiles_recent_files_v1', 'not json at all');
    assert.deepEqual(recentFileActions.loadEntries(), []);

    // The latest opening wins when the same path appears twice in the file.
    values.set('cyberfiles_recent_files_v1', JSON.stringify([
      { path: 'C:/dup.txt', name: 'dup.txt', openedAtMs: 100 },
      { path: 'C:/DUP.txt', name: 'DUP.txt', openedAtMs: 900 },
    ]));
    const deduped = recentFileActions.loadEntries();
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].openedAtMs, 900);
    assert.equal(deduped[0].name, 'DUP.txt');
  } finally {
    globalThis.window = originalWindow;
  }
});

test('a full storage does not break recording', () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: () => null,
      setItem: () => { throw new Error('quota'); },
    },
  } as unknown as Window & typeof globalThis;
  try {
    const entries = recordRecentEntry([], file(), 1_000);
    assert.equal(entries.length, 1, 'the session list still grows in memory');
    // Saving swallows the failure instead of taking the list down with it.
    assert.doesNotThrow(() => recentFileActions.saveEntries(entries));
  } finally {
    globalThis.window = originalWindow;
  }
});

test('entries convert to a listing item with a stable path-based id', () => {
  const item = toRecentFileItem(entry('C:/Docs/Report.txt', 7, { size: 99 }));
  assert.equal(item.id, 'recent:c:\\docs\\report.txt');
  assert.equal(item.isFolder, false);
  assert.equal(item.size, 99);
  assert.equal(item.lastOpenedAtMs, 7);
  assert.equal(item.path, 'C:/Docs/Report.txt', 'the original spelling is kept for display');
  // The id must not depend on how the path spells its separators or case,
  // or the same file would look like two rows.
  assert.equal(toRecentFileItem(entry('c:\\docs\\report.txt', 8)).id, item.id);
  assert.equal(toRecentFileItem(entry('c:/docs/report.txt', 8)).id, item.id);
});

test('entryFromFile copies the fields the listing needs', () => {
  const item = file();
  const recorded = entryFromFile(item, 4_000);
  assert.equal(recorded.path, item.path);
  assert.equal(recorded.size, item.size);
  assert.equal(recorded.modifiedAtMs, item.modifiedAtMs);
  assert.equal(recorded.openedAtMs, 4_000);
});
