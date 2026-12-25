import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileItem } from '../types';
import {
  adjustDirectoryCountsForAddedItems,
  adjustDirectoryCountsForRemovedItems,
  knownDirectoryCounts,
  type NativeDirectoryState,
} from './directoryState';
import type { NativeDirectoryCounts } from './nativeFileSystem';
import { createEmptyTab } from './tabState';

const counts: NativeDirectoryCounts = {
  fileCount: 10,
  folderCount: 4,
  visibleFileCount: 7,
  visibleFolderCount: 3,
  hiddenCount: 4,
};

function makeItem(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: 'item',
    name: 'file.txt',
    path: 'C:\\file.txt',
    isFolder: false,
    type: 'text',
    size: 10,
    modifiedDate: '',
    extension: 'txt',
    ...overrides,
  };
}

function directoryWith(nextCounts?: NativeDirectoryCounts): NativeDirectoryState {
  return { nextOffset: 0, hasMore: false, loading: false, counts: nextCounts };
}

test('knownDirectoryCounts is hidden while filtering or when no native counts exist', () => {
  const tab = createEmptyTab('tab');
  assert.equal(knownDirectoryCounts(tab, undefined, false), null);
  assert.equal(knownDirectoryCounts(tab, directoryWith(undefined), false), null);
  assert.equal(knownDirectoryCounts({ ...tab, filterQuery: 'report' }, directoryWith(counts), false), null);
});

test('knownDirectoryCounts picks the visible or total counts and sums the total', () => {
  const tab = createEmptyTab('tab');
  assert.deepEqual(knownDirectoryCounts(tab, directoryWith(counts), false), {
    fileCount: 7,
    folderCount: 3,
    totalCount: 10,
  });
  assert.deepEqual(knownDirectoryCounts(tab, directoryWith(counts), true), {
    fileCount: 10,
    folderCount: 4,
    totalCount: 14,
  });
});

test('adjustDirectoryCountsForRemovedItems subtracts visible and hidden items', () => {
  const removed = [
    makeItem({ id: 'folder', isFolder: true, attributes: 'D' }),
    makeItem({ id: 'hidden-file', attributes: 'HA' }),
    makeItem({ id: 'plain-file' }),
  ];
  assert.deepEqual(adjustDirectoryCountsForRemovedItems(counts, removed), {
    fileCount: 8,
    folderCount: 3,
    visibleFileCount: 6,
    visibleFolderCount: 2,
    hiddenCount: 3,
  });
});

test('adjustDirectoryCountsForRemovedItems never goes below zero', () => {
  const zero: NativeDirectoryCounts = { fileCount: 0, folderCount: 0, visibleFileCount: 0, visibleFolderCount: 0, hiddenCount: 0 };
  assert.deepEqual(adjustDirectoryCountsForRemovedItems(zero, [makeItem(), makeItem({ isFolder: true })]), zero);
});

test('adjustDirectoryCountsForAddedItems adds visible and hidden items', () => {
  const added = [
    makeItem({ id: 'folder', isFolder: true }),
    makeItem({ id: 'hidden-file', attributes: 'H' }),
    makeItem({ id: 'hidden-folder', isFolder: true, attributes: 'H' }),
  ];
  assert.deepEqual(adjustDirectoryCountsForAddedItems(counts, added), {
    fileCount: 11,
    folderCount: 6,
    visibleFileCount: 7,
    visibleFolderCount: 4,
    hiddenCount: 6,
  });
});

test('adding and then removing the same items returns to the original counts', () => {
  const items = [makeItem({ id: 'folder', isFolder: true }), makeItem({ id: 'hidden', attributes: 'H' })];
  const added = adjustDirectoryCountsForAddedItems(counts, items);
  assert.deepEqual(adjustDirectoryCountsForRemovedItems(added, items), counts);
});
