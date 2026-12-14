import assert from 'node:assert/strict';
import test from 'node:test';
import { FileItem } from '../types';
import {
  applyBatchRenamePreview,
  canonicalListingPath,
  detectFileType,
  formatFileSize,
  getChildItems,
  getFileExtension,
  getParentPath,
  getPathDriveLetter,
  getPortableDeviceRoot,
  getPortablePathSegments,
  getRootItems,
  getUncHostRoot,
  getUniqueName,
  isMediaPreviewPath,
  isMediaStylePath,
  isPathOnUnavailableDrive,
  isPathOnUnavailablePortableDevice,
  isPortableDeviceRoot,
  isPortablePath,
  isPortableStorageRoot,
  isUncPath,
  isUncServerRoot,
  isWindowsDriveRoot,
  isSameOrDescendantPath,
  isValidFileName,
  joinWindowsPath,
  normalizeDriveLetter,
  normalizeNetworkHostInput,
  normalizeWindowsPath,
  registerKnownMediaFolderPaths,
  rewritePathPrefix,
  sortFiles,
} from './fileSystem';

const item = (id: string, path: string, isFolder = false): FileItem => ({
  id,
  name: path.split('\\').at(-1) || path,
  path,
  isFolder,
  type: isFolder ? 'folder' : 'text',
  size: 0,
  modifiedDate: '2026-09-22 00:00',
  extension: isFolder ? '' : 'txt',
});

test('matches a path only inside the requested Windows tree', () => {
  assert.equal(isSameOrDescendantPath('C:\\Files\\Reports\\today.txt', 'C:\\Files'), true);
  assert.equal(isSameOrDescendantPath('C:\\Files2\\today.txt', 'C:\\Files'), false);
});

test('normalizes repeated separators at drive roots and reaches the virtual home', () => {
  assert.equal(isWindowsDriveRoot('C:\\\\'), true);
  assert.equal(isWindowsDriveRoot('D:/'), true);
  assert.equal(isWindowsDriveRoot('C:\\Users'), false);
  assert.equal(getParentPath('C:\\Users'), 'C:\\');
  assert.equal(getParentPath('C:\\\\'), 'C:\\');
});

test('normalizes drive letters with or without colons and detects paths on missing drives', () => {
  assert.equal(normalizeDriveLetter('e:'), 'E');
  assert.equal(normalizeDriveLetter('E:\\'), 'E');
  assert.equal(getPathDriveLetter('i:\\Photos\\2026'), 'I');
  assert.equal(getPathDriveLetter('::cyberfiles-this-pc::'), null);
  const available = new Set(['C:', 'D:'].map(normalizeDriveLetter));
  assert.equal(isPathOnUnavailableDrive('C:\\Users\\Carlos', available), false);
  assert.equal(isPathOnUnavailableDrive('I:\\', available), true);
  assert.equal(isPathOnUnavailableDrive('i:/backup/docs', available), true);
  assert.equal(isPathOnUnavailableDrive('::cyberfiles-this-pc::', available), false);
});

test('normalizes UNC paths, server roots, and parent navigation across LAN shares', () => {
  assert.equal(normalizeWindowsPath('\\\\NAS01\\Media\\Movies\\'), '\\\\NAS01\\Media\\Movies');
  assert.equal(normalizeWindowsPath('//192.168.1.50/Public///'), '\\\\192.168.1.50\\Public');
  assert.equal(isUncPath('\\\\NAS01'), true);
  assert.equal(isUncPath('\\\\NAS01\\Media'), true);
  assert.equal(isUncPath('C:\\Users'), false);
  assert.equal(isUncServerRoot('\\\\NAS01'), true);
  assert.equal(isUncServerRoot('\\\\NAS01\\'), true);
  assert.equal(isUncServerRoot('\\\\NAS01\\Media'), false);
  assert.equal(getUncHostRoot('\\\\NAS01\\Media\\Movies'), '\\\\NAS01');
  assert.equal(getParentPath('\\\\NAS01\\Media\\Movies'), '\\\\NAS01\\Media');
  assert.equal(getParentPath('\\\\NAS01\\Media'), '\\\\NAS01');
  assert.equal(getParentPath('\\\\NAS01'), '\\\\NAS01');
  assert.equal(isSameOrDescendantPath('\\\\NAS01\\Media\\Movies', '\\\\NAS01'), true);
  assert.equal(isSameOrDescendantPath('\\\\NAS01-BACKUP\\Media', '\\\\NAS01'), false);
  assert.equal(normalizeNetworkHostInput('192.168.1.50'), '\\\\192.168.1.50');
  assert.equal(normalizeNetworkHostInput('\\\\NAS01\\Public\\'), '\\\\NAS01\\Public');
  assert.equal(normalizeNetworkHostInput('//fileserver/shared'), '\\\\fileserver\\shared');
  assert.equal(normalizeNetworkHostInput('C:\\Users'), null);
});

test('recognizes common localized media folders for their thumbnail view default', () => {
  assert.equal(isMediaPreviewPath('C:\\Users\\Cali\\Pictures'), true);
  assert.equal(isMediaPreviewPath('C:\\Users\\Cali\\Imágenes'), true);
  assert.equal(isMediaPreviewPath('D:\\Media\\Música'), true);
  assert.equal(isMediaPreviewPath('D:\\Media\\Videos'), true);
  assert.equal(isMediaPreviewPath('D:\\Media\\Projects'), false);
});

test('registered known media folders count as media even when renamed', () => {
  registerKnownMediaFolderPaths(['C:\\Users\\Cali\\Mis fotos']);
  try {
    assert.equal(isMediaStylePath('C:\\Users\\Cali\\Mis fotos'), true);
    assert.equal(isMediaStylePath('c:/users/cali/MIS FOTOS/'), true);
    assert.equal(isMediaStylePath('C:\\Users\\Cali\\Mis fotos\\2020'), false);
    assert.equal(isMediaStylePath('C:\\Users\\Cali\\Downloads'), false);
    assert.equal(isMediaStylePath('C:\\Users\\Cali\\Pictures'), true);
  } finally {
    registerKnownMediaFolderPaths([]);
  }
  assert.equal(isMediaStylePath('C:\\Users\\Cali\\Mis fotos'), false);
});

test('classifies every previewable image format as an image', () => {
  for (const extension of ['png', 'apng', 'jpg', 'jpeg', 'jpe', 'jfif', 'gif', 'webp', 'bmp', 'ico', 'cur', 'svg', 'tif', 'tiff']) {
    assert.equal(detectFileType(`picture.${extension}`, false), 'image', extension);
  }
  assert.equal(detectFileType('folder.ico', true), 'folder');
  assert.equal(detectFileType('notes.md', false), 'text');
});

test('does not mistake a date suffix for a file extension', () => {
  assert.equal(getFileExtension('app.log.2026-09-07'), 'log');
  assert.equal(getFileExtension('backup.2026-09-07'), '');
  assert.equal(getFileExtension('backup.2026-13-40'), '2026-13-40');
  assert.equal(getFileExtension('report.final.pdf'), 'pdf');
  assert.equal(getUniqueName('app.log.2026-09-07', ['app.log.2026-09-07']), 'app.log (1).2026-09-07');

  const datedLog = { ...item('dated-log', 'C:\\Files\\app.log.2026-09-07'), extension: 'log' };
  const renameRule = {
    mode: 'prefix_suffix' as const,
    findText: '', replaceText: '', useRegex: false, prefix: 'archive-', suffix: '',
    startNumber: 1, numberStep: 1, paddingDigits: 1,
    caseType: 'lowercase' as const, applyToExtension: false,
  };
  assert.equal(applyBatchRenamePreview([datedLog], renameRule)[0].renamed, 'archive-app.log.2026-09-07');
});

test('keeps only selected tree roots and preserves direct children', () => {
  const files = [
    item('folder', 'C:\\Files\\Project', true),
    item('child', 'C:\\Files\\Project\\notes.txt'),
    item('other', 'C:\\Files\\other.txt'),
  ];

  assert.deepEqual(getRootItems(files, ['folder', 'child']).map(file => file.id), ['folder']);
  assert.deepEqual(getChildItems(files, 'C:\\Files\\Project').map(file => file.id), ['child']);
});

test('generates safe non-conflicting names and rewrites child paths', () => {
  assert.equal(getUniqueName('report.txt', ['Report.txt', 'report (1).txt']), 'report (2).txt');
  assert.equal(rewritePathPrefix('C:\\Files\\Old\\child.txt', 'C:\\Files\\Old', 'D:\\Archive\\New'), 'D:\\Archive\\New\\child.txt');
  assert.equal(isValidFileName('valid name.txt'), true);
  assert.equal(isValidFileName('invalid:name.txt'), false);
});

test('never proposes a disambiguated name that is itself rejected', () => {
  /* A 255-unit name is valid; adding " (1)" used to push it to 259, so the
     "free" name was one isValidFileName refuses. The stem must give up as
     many characters as the suffix needs, and the extension must survive. */
  const longest = `${'a'.repeat(251)}.txt`;
  assert.equal(isValidFileName(longest), true);
  const unique = getUniqueName(longest, [longest]);
  assert.ok(unique.length <= 255, `expected <= 255 units, got ${unique.length}`);
  assert.equal(isValidFileName(unique), true);
  assert.ok(unique.endsWith('.txt'), `expected the extension to survive, got ${unique}`);
  assert.ok(unique.includes('(1)'), `expected a disambiguation marker, got ${unique}`);

  // A name just below the ceiling keeps all of its stem.
  const roomy = `${'b'.repeat(240)}.txt`;
  assert.equal(getUniqueName(roomy, [roomy]), `${'b'.repeat(240)} (1).txt`);
});

test('rejects the names the native backend rejects', () => {
  assert.equal(isValidFileName('CON'), false);
  assert.equal(isValidFileName('con.txt'), false);
  assert.equal(isValidFileName('COM1'), false);
  assert.equal(isValidFileName('LPT9.log'), false);
  assert.equal(isValidFileName('COM0'), true);
  assert.equal(isValidFileName('report\u0007.txt'), false);
  assert.equal(isValidFileName('a'.repeat(256)), false);
  assert.equal(isValidFileName('a'.repeat(255)), true);
  assert.equal(isValidFileName('trailing.'), false);
  assert.equal(isValidFileName('normal.txt'), true);
});

test('formats sizes through exabytes instead of returning undefined', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(1024), '1 KB');
  assert.equal(formatFileSize(1024 ** 5), '1 PB');
  assert.equal(formatFileSize(1024 ** 6), '1 EB');
  /* A fractional or invalid total used to index the unit table with -1 and
     render "512 undefined" / "NaN undefined" in the status bar. A positive
     fraction now rounds through the byte branch instead of falling off it. */
  assert.equal(formatFileSize(0.5), '1 B');
  assert.equal(formatFileSize(-5), '0 B');
  assert.equal(formatFileSize(NaN), '0 B');
  assert.equal(formatFileSize(Number.POSITIVE_INFINITY), '0 B');
});

test('orders by modification date even when the month is not zero-padded', () => {
  /* Rows the app creates carry `now.slice(0, 16)`, which yields "2026-9-22",
     while a listing from disk carries "2026-10-02". A string compare puts
     October before September; the sorter now compares instants. */
  const sep = { ...item('sep', 'C:\\Files\\sep.txt'), modifiedDate: '2026-9-22 10:00' };
  const octMorning = { ...item('oct-morning', 'C:\\Files\\oct-morning.txt'), modifiedDate: '2026-10-2 09:00' };
  const octNoon = { ...item('oct-noon', 'C:\\Files\\oct-noon.txt'), modifiedDate: '2026-10-02 10:00' };

  assert.deepEqual(
    sortFiles([octNoon, sep, octMorning], 'modifiedDate', 'asc').map(file => file.id),
    ['sep', 'oct-morning', 'oct-noon'],
  );
  assert.deepEqual(
    sortFiles([octNoon, sep, octMorning], 'modifiedDate', 'desc').map(file => file.id),
    ['oct-noon', 'oct-morning', 'sep'],
  );

  // The authoritative millisecond value wins when the row carries it.
  const withMs = { ...item('ms', 'C:\\Files\\ms.txt'), modifiedDate: '2026-1-1 00:00', modifiedAtMs: Date.parse('2026-12-31T00:00:00') };
  assert.equal(sortFiles([sep, withMs], 'modifiedDate', 'asc').map(file => file.id).join(','), 'sep,ms');
});

test('sorts folders first and file names numerically', () => {
  const files = [
    item('b', 'C:\\Files\\file10.txt'),
    item('a', 'C:\\Files\\file2.txt'),
    item('d', 'C:\\Files\\Folder', true),
  ];
  assert.deepEqual(sortFiles(files, 'name', 'asc').map(file => file.id), ['d', 'a', 'b']);
  assert.deepEqual(sortFiles(files, 'name', 'desc').map(file => file.id), ['d', 'b', 'a']);
});

test('applies every batch rename mode without touching the extension', () => {
  const files = [
    item('a', 'C:\\Files\\photo copy.txt'),
    item('b', 'C:\\Files\\photo copy 2.txt'),
  ];
  const base = {
    findText: '', replaceText: '', useRegex: false, prefix: '', suffix: '',
    startNumber: 1, numberStep: 1, paddingDigits: 2,
    caseType: 'lowercase' as const, applyToExtension: false,
  };
  assert.deepEqual(
    applyBatchRenamePreview(files, { ...base, mode: 'replace', findText: 'copy', replaceText: 'final' }).map(preview => preview.renamed),
    ['photo final.txt', 'photo final 2.txt'],
  );
  assert.deepEqual(
    applyBatchRenamePreview(files, { ...base, mode: 'prefix_suffix', prefix: 'x_', suffix: '_y' }).map(preview => preview.renamed),
    ['x_photo copy_y.txt', 'x_photo copy 2_y.txt'],
  );
  assert.deepEqual(
    applyBatchRenamePreview(files, { ...base, mode: 'numbering' }).map(preview => preview.renamed),
    ['photo copy_01.txt', 'photo copy 2_02.txt'],
  );
  assert.deepEqual(
    applyBatchRenamePreview(files, { ...base, mode: 'case', caseType: 'uppercase' }).map(preview => preview.renamed),
    ['PHOTO COPY.txt', 'PHOTO COPY 2.txt'],
  );
});

test('parses, normalizes, and resolves parents for portable device paths', () => {
  assert.equal(isPortablePath('mtp:\\Carlos P30'), true);
  assert.equal(isPortablePath('MTP:/Carlos P30/Almacenamiento interno/DCIM/'), true);
  assert.equal(isPortablePath('mtp:\\'), false);
  assert.equal(isPortablePath('mtp:\\Carlos P30\\..\\Other'), false);
  assert.equal(isPortablePath('C:\\Users\\Carlos'), false);

  assert.deepEqual(getPortablePathSegments('mtp:\\Carlos P30'), ['Carlos P30']);
  assert.deepEqual(
    getPortablePathSegments('MTP:/Carlos P30/Almacenamiento interno/DCIM/'),
    ['Carlos P30', 'Almacenamiento interno', 'DCIM'],
  );

  assert.equal(getPortableDeviceRoot('mtp:\\Carlos P30\\Almacenamiento interno\\DCIM'), 'mtp:\\Carlos P30');
  assert.equal(getPortableDeviceRoot('C:\\Users\\Carlos'), null);
  assert.equal(isPortableDeviceRoot('mtp:\\Carlos P30'), true);
  assert.equal(isPortableDeviceRoot('mtp:\\Carlos P30\\Almacenamiento interno'), false);
  assert.equal(isPortableStorageRoot('mtp:\\Carlos P30\\Almacenamiento interno'), true);
  assert.equal(isPortableStorageRoot('mtp:\\Carlos P30\\Almacenamiento interno\\DCIM'), false);

  assert.equal(normalizeWindowsPath('MTP:/Carlos P30//Almacenamiento interno/'), 'mtp:\\Carlos P30\\Almacenamiento interno');
  assert.equal(getParentPath('mtp:\\Carlos P30\\Almacenamiento interno\\DCIM'), 'mtp:\\Carlos P30\\Almacenamiento interno');
  assert.equal(getParentPath('mtp:\\Carlos P30\\Almacenamiento interno'), 'mtp:\\Carlos P30');
  assert.equal(getParentPath('mtp:\\Carlos P30'), 'mtp:\\Carlos P30');
  assert.equal(joinWindowsPath('mtp:\\Carlos P30\\Almacenamiento interno', 'DCIM'), 'mtp:\\Carlos P30\\Almacenamiento interno\\DCIM');
  assert.equal(isSameOrDescendantPath('mtp:\\Carlos P30\\Almacenamiento interno\\DCIM', 'mtp:\\Carlos P30'), true);
  assert.equal(isSameOrDescendantPath('mtp:\\Carlos P30 2\\Internal', 'mtp:\\Carlos P30'), false);
  assert.equal(
    rewritePathPrefix('mtp:\\Carlos P30\\Almacenamiento interno\\Old\\a.jpg', 'mtp:\\Carlos P30\\Almacenamiento interno\\Old', 'mtp:\\Carlos P30\\Almacenamiento interno\\New'),
    'mtp:\\Carlos P30\\Almacenamiento interno\\New\\a.jpg',
  );
  assert.equal(getPathDriveLetter('mtp:\\Carlos P30\\Almacenamiento interno'), null);
  assert.equal(normalizeNetworkHostInput('mtp:\\Carlos P30'), null);

  const connected = new Set(['mtp:\\carlos p30']);
  assert.equal(isPathOnUnavailablePortableDevice('mtp:\\Carlos P30\\Almacenamiento interno', connected), false);
  assert.equal(isPathOnUnavailablePortableDevice('mtp:\\Pixel 9\\Internal', connected), true);
  assert.equal(isPathOnUnavailablePortableDevice('C:\\Users\\Carlos', connected), false);
});

test('adopts the canonical root a listing reports instead of an alias spelling', () => {
  // The backend resolves 8.3 short names (and junctions) and reports the long
  // path; entries are grouped by canonical parent.
  const shortPath = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\workspace\\left';
  const longPath = 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\workspace\\left';
  assert.deepEqual(canonicalListingPath(shortPath, longPath), {
    path: longPath,
    key: longPath.toLowerCase(),
    changed: true,
  });

  // The same folder in another case or with a trailing separator is not a move.
  assert.deepEqual(canonicalListingPath('C:\\Users\\Carlos\\', 'c:\\users\\carlos'), {
    path: 'C:\\Users\\Carlos\\',
    key: 'c:\\users\\carlos',
    changed: false,
  });

  // A listing without a root keeps the requested path.
  assert.deepEqual(canonicalListingPath('C:\\Temp', null), {
    path: 'C:\\Temp',
    key: 'c:\\temp',
    changed: false,
  });
});
