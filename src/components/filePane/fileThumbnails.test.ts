import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileItem } from '../../types';
import { SHELL_PREVIEW_IMAGE_EXTENSIONS, isShellThumbnailCandidate } from './fileThumbnails';

function makeItem(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: 'item',
    name: 'file.bin',
    path: 'C:\\Docs\\file.bin',
    isFolder: false,
    type: 'unknown',
    size: 10,
    modifiedDate: '',
    extension: 'bin',
    ...overrides,
  };
}

test('isShellThumbnailCandidate skips items without a real path or in the recycle bin', () => {
  assert.equal(isShellThumbnailCandidate(makeItem({ path: '' })), false);
  assert.equal(isShellThumbnailCandidate(makeItem({ recycleBinId: 'recycle-1' })), false);
});

test('isShellThumbnailCandidate accepts folders, videos, documents, audio and unknown types', () => {
  assert.equal(isShellThumbnailCandidate(makeItem({ isFolder: true, type: 'folder' })), true);
  assert.equal(isShellThumbnailCandidate(makeItem({ type: 'video' })), true);
  assert.equal(isShellThumbnailCandidate(makeItem({ type: 'document' })), true);
  assert.equal(isShellThumbnailCandidate(makeItem({ type: 'audio' })), true);
  assert.equal(isShellThumbnailCandidate(makeItem({ type: 'unknown' })), true);
});

test('isShellThumbnailCandidate sends only shell-decoded image formats through the pipeline', () => {
  assert.deepEqual([...SHELL_PREVIEW_IMAGE_EXTENSIONS].sort(), ['avif', 'heic', 'heif']);
  for (const extension of ['avif', 'HEIC', 'heif']) {
    assert.equal(isShellThumbnailCandidate(makeItem({ type: 'image', name: `photo.${extension}`, extension })), true, extension);
  }
  for (const extension of ['png', 'jpg', 'webp', 'gif']) {
    assert.equal(isShellThumbnailCandidate(makeItem({ type: 'image', name: `photo.${extension}`, extension })), false, extension);
  }
});

test('isShellThumbnailCandidate ignores plain text, code, archive and executable files', () => {
  for (const type of ['text', 'code', 'archive', 'executable'] as const) {
    assert.equal(isShellThumbnailCandidate(makeItem({ type })), false, type);
  }
});
