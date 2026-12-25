import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileItem } from '../../types';
import { getDisplayItemName } from './itemPresentation';

function makeItem(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: 'item',
    name: 'report.tar.gz',
    path: 'C:\\Docs\\report.tar.gz',
    isFolder: false,
    type: 'archive',
    size: 10,
    modifiedDate: '',
    extension: 'gz',
    ...overrides,
  };
}

test('getDisplayItemName hides the last extension when extensions are hidden', () => {
  assert.equal(getDisplayItemName(makeItem(), false), 'report.tar');
  assert.equal(getDisplayItemName(makeItem(), true), 'report.tar.gz');
});

test('getDisplayItemName keeps names without an extension, dotfiles and folders intact', () => {
  assert.equal(getDisplayItemName(makeItem({ name: 'README' }), false), 'README');
  assert.equal(getDisplayItemName(makeItem({ name: '.gitignore' }), false), '.gitignore');
  assert.equal(getDisplayItemName(makeItem({ isFolder: true, name: 'Docs.folder', type: 'folder' }), false), 'Docs.folder');
});
