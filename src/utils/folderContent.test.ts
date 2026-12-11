import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFolderContentLabel, summarize, type FolderContentKind } from './folderContent';
import {
  LISTER_TEXT_SCALES,
  LISTER_TEXT_SCALE_CSS_VAR,
  listerTextScaleFactor,
  normalizeListerTextScale,
} from './listerTextScale';

test('an empty folder is empty, and a folders-only folder says so', () => {
  assert.equal(summarize({ fileCount: 0, folderCount: 0, extensionCounts: {} }).kind, 'empty');
  assert.equal(summarize({ fileCount: 0, folderCount: 4, extensionCounts: {} }).kind, 'folders');
});

test('a folder with files and subfolders is mixed', () => {
  const summary = summarize({ fileCount: 2, folderCount: 1, extensionCounts: { txt: 2 } });
  assert.equal(summary.kind, 'mixed');
});

test('a folder of one file type is reported as that type', () => {
  assert.equal(summarize({ fileCount: 3, folderCount: 0, extensionCounts: { txt: 3 } }).kind, 'text');
  assert.equal(summarize({ fileCount: 2, folderCount: 0, extensionCounts: { jpg: 2 } }).kind, 'image');
  assert.equal(summarize({ fileCount: 1, folderCount: 0, extensionCounts: { mp3: 1 } }).kind, 'audio');
});

test('a single archive format is named, a mixed one is not', () => {
  // One format: the label can say "ZIP".
  const zip = summarize({ fileCount: 2, folderCount: 0, extensionCounts: { zip: 2 } });
  assert.equal(zip.kind, 'archiveFormat');
  assert.equal(zip.format, 'ZIP');

  // Two formats are still archives, but no single name applies.
  const both = summarize({ fileCount: 2, folderCount: 0, extensionCounts: { zip: 1, rar: 1 } });
  assert.equal(both.kind, 'archive');
  assert.equal(both.format, undefined);
});

test('a zero-count extension does not decide the kind', () => {
  // The native counter can report an extension with a zero count; it must not
  // make a text-only folder look mixed.
  const summary = summarize({ fileCount: 2, folderCount: 0, extensionCounts: { txt: 2, jpg: 0 } });
  assert.equal(summary.kind, 'text');
});

test('an extension the app does not know falls back to unknown, not folder', () => {
  // `detectFileType` returns "folder" for a name with no extension; a file can
  // never be a folder here, so it must become unknown.
  const summary = summarize({ fileCount: 1, folderCount: 0, extensionCounts: { '': 1 } });
  assert.equal(summary.kind, 'unknown');
});

test('files of different types are mixed', () => {
  const summary = summarize({ fileCount: 2, folderCount: 0, extensionCounts: { txt: 1, jpg: 1 } });
  assert.equal(summary.kind, 'mixed');
});

test('a file count with no usable extension entries is unknown', () => {
  const summary = summarize({ fileCount: 2, folderCount: 0, extensionCounts: {} });
  assert.equal(summary.kind, 'unknown');
});

test('the summary carries the counts through and stamps the scan', () => {
  const before = Date.now();
  const summary = summarize({ fileCount: 3, folderCount: 0, extensionCounts: { txt: 3 } });
  assert.equal(summary.fileCount, 3);
  assert.equal(summary.folderCount, 0);
  assert.deepEqual(summary.extensionCounts, { txt: 3 });
  assert.ok(summary.scannedAt >= before);
});

test('the archive label interpolates the format, the others do not', () => {
  const labels: Record<FolderContentKind, string> = {
    empty: 'Empty',
    folders: 'Folders only',
    mixed: 'Mixed',
    archiveFormat: '{format} files',
    text: 'Text files',
  } as Record<FolderContentKind, string>;

  const zip = summarize({ fileCount: 1, folderCount: 0, extensionCounts: { zip: 1 } });
  assert.equal(formatFolderContentLabel(zip, labels), 'ZIP files');
  // A plain kind is returned untouched, even when the label has a brace.
  assert.equal(formatFolderContentLabel({ ...zip, kind: 'mixed' }, labels), 'Mixed');
  // A missing format collapses the placeholder instead of leaving " files".
  assert.equal(formatFolderContentLabel({ ...zip, format: undefined }, labels), 'files');
  // A leading-placeholder language reads correctly too.
  assert.equal(
    formatFolderContentLabel({ ...zip, format: undefined }, { ...labels, archiveFormat: 'Archivos {format}' }),
    'Archivos',
  );
});

test('the scale accepts only the four shipped steps', () => {
  for (const scale of LISTER_TEXT_SCALES) {
    assert.equal(normalizeListerTextScale(scale), scale);
  }
  for (const value of ['huge', '', null, undefined, 2, {}]) {
    assert.equal(normalizeListerTextScale(value), 'normal');
  }
});

test('each step has the factor the pane multiplies by', () => {
  assert.equal(listerTextScaleFactor('small'), 0.9);
  assert.equal(listerTextScaleFactor('normal'), 1);
  assert.equal(listerTextScaleFactor('large'), 1.15);
  assert.equal(listerTextScaleFactor('xlarge'), 1.3);
  // The factors must ascend, or a larger step would render smaller.
  const factors = LISTER_TEXT_SCALES.map(listerTextScaleFactor);
  assert.deepEqual([...factors].sort((a, b) => a - b), factors);
});

test('the CSS variable name is a custom property', () => {
  assert.equal(LISTER_TEXT_SCALE_CSS_VAR, '--lister-text-scale');
  assert.ok(LISTER_TEXT_SCALE_CSS_VAR.startsWith('--'));
});
