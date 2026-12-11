import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  COLUMN_NORMALIZER_OWNER,
  COLUMN_NORMALIZER_READERS,
  DATE_PADDING_OWNER,
  DATE_PADDING_READERS,
  PADDING_NOT_A_DATE,
  checkDatePaddingIsShared,
  checkNormalizersAreShared,
  findDuplicatedNormalizer,
  findDuplicatedPadding,
} from './checkSharedNormalizers.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('a reader that imports the normalizer is clean', () => {
  const source = [
    "import { normalizeColumnLayout, normalizeColumnWidths } from './workspaceProfiles';",
    'export function readWidths() { return normalizeColumnWidths(saved); }',
  ].join('\n');
  assert.deepEqual(findDuplicatedNormalizer(source, 'reader.ts'), []);
});

test('a reader that redefines the layout normalizer is reported', () => {
  const source = 'function normalizeColumnLayout(value) { return value; }';
  const problems = findDuplicatedNormalizer(source, 'reader.ts');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /defines its own `normalizeColumnLayout`/);
});

test('a reader that redefines the width normalizer is reported', () => {
  const source = 'function normalizeColumnWidths(value) { return value; }';
  const problems = findDuplicatedNormalizer(source, 'reader.ts');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /defines its own `normalizeColumnWidths`/);
});

test('a reader that retypes the width limits is reported', () => {
  // This is the exact shape the drift had: the limits copied inline.
  const source = 'return { type: Math.min(500, Math.max(80, saved.type)) };';
  const problems = findDuplicatedNormalizer(source, 'reader.ts');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /retypes a column width limit/);
});

test('every retyped limit is named, not just the first', () => {
  const source = [
    'Math.min(220, Math.max(42, a))',
    'Math.min(1600, Math.max(100, b))',
    'Math.min(480, Math.max(80, c))',
  ].join('\n');
  const problems = findDuplicatedNormalizer(source, 'reader.ts');
  assert.equal(problems.length, 3);
});

test('the min name width is not a duplication: the pane lays it out inline', () => {
  // `MIN_NAME_COLUMN_WIDTH` is a layout floor the pane needs, not a copy of
  // the normalizer, so the check must not flag it.
  const source = 'const MIN_NAME_COLUMN_WIDTH = 100; return clampWidth(widths.name ?? MIN_NAME_COLUMN_WIDTH, 100, 1600);';
  assert.deepEqual(findDuplicatedNormalizer(source, 'reader.ts'), []);
});

test('the real readers import the shared normalizer', () => {
  // The check runs against the working tree, which is what CI sees.
  const problems = checkNormalizersAreShared(file => readFileSync(path.join(root, file), 'utf8'));
  assert.deepEqual(problems, []);
});

test('a reader that defines a copy is caught against a fake file set', () => {
  // The check reads the fixed reader list, so the fake has to answer for those
  // names: the first reader holds a copy and the rest import the owner.
  const files = new Map(
    COLUMN_NORMALIZER_READERS.map((file, index) => [
      file,
      index === 0
        ? 'function normalizeColumnWidths(value) { return value; }'
        : "import { normalizeColumnWidths } from './workspaceProfiles';",
    ]),
  );
  const problems = checkNormalizersAreShared(file => files.get(file) ?? '');
  assert.deepEqual(problems, [
    `${COLUMN_NORMALIZER_READERS[0]} defines its own \`normalizeColumnWidths\` instead of importing it`,
  ]);
});

test('a missing reader is reported instead of crashing the run', () => {
  const problems = checkNormalizersAreShared(() => {
    throw new Error('ENOENT');
  });
  // One message per reader, and the check still returns rather than throwing.
  assert.equal(problems.length, COLUMN_NORMALIZER_READERS.length);
  assert.match(problems[0], /could not be read/);
});

test('the owner is not its own reader', () => {
  // If the owner were also checked, its definitions and limits would always fail.
  assert.equal(COLUMN_NORMALIZER_READERS.includes(COLUMN_NORMALIZER_OWNER), false);
});

test('a reader that pads dates itself is reported', () => {
  const source = 'return String(value).padStart(2, \'0\');';
  const problems = findDuplicatedPadding(source, 'reader.ts');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /pads dates itself instead of importing `padTwo`/);
});

test('a reader that imports padTwo is clean', () => {
  const source = "import { padTwo } from './dateTime';\nreturn `${padTwo(month)}`;";
  assert.deepEqual(findDuplicatedPadding(source, 'reader.ts'), []);
});

test('a two-digit pad that is not a date is excluded by name', () => {
  // A hex channel and a media timer are not date formatting, so the check must
  // not claim they should use the date helper.
  assert.equal(PADDING_NOT_A_DATE.includes('src/components/ColorValueEditor.tsx'), true);
  assert.equal(PADDING_NOT_A_DATE.includes('src/components/FileOperationModal.tsx'), true);
  // And none of them may also be listed as a date reader.
  for (const file of PADDING_NOT_A_DATE) {
    assert.equal(DATE_PADDING_READERS.includes(file), false, `${file} must not be a date reader`);
  }
});

test('the real date readers import the padding', () => {
  const problems = checkDatePaddingIsShared(file => readFileSync(path.join(root, file), 'utf8'));
  assert.deepEqual(problems, []);
});

test('a date reader that writes the padding inline is caught', () => {
  const files = new Map(
    DATE_PADDING_READERS.map(file => [
      file,
      "function padTwo(value) { return String(value).padStart(2, '0'); }",
    ]),
  );
  const problems = checkDatePaddingIsShared(file => files.get(file) ?? '');
  assert.equal(problems.length, DATE_PADDING_READERS.length);
  assert.match(problems[0], /pads dates itself/);
});

test('an empty reader list is a failure, not a silent pass', () => {
  // A guard that inspects nothing looks exactly like a guard that passed. This
  // asserts the list is non-empty, which is the only thing standing between
  // the two.
  assert.ok(COLUMN_NORMALIZER_READERS.length > 0, 'the column check must inspect at least one file');
  assert.ok(DATE_PADDING_READERS.length > 0, 'the padding check must inspect at least one file');
  // Every listed file must exist in the tree, or the check reports a read error.
  for (const file of [...COLUMN_NORMALIZER_READERS, ...DATE_PADDING_READERS]) {
    assert.doesNotThrow(() => readFileSync(path.join(root, file), 'utf8'), `${file} must exist`);
  }
});

test('the owner and the readers are disjoint for both checks', () => {
  assert.equal(COLUMN_NORMALIZER_READERS.includes(COLUMN_NORMALIZER_OWNER), false);
  assert.equal(DATE_PADDING_READERS.includes(DATE_PADDING_OWNER), false);
  // A file cannot be a reader of both: one is a layout concern, the other dates.
  for (const file of COLUMN_NORMALIZER_READERS) {
    assert.equal(DATE_PADDING_READERS.includes(file), false, `${file} must not be in both lists`);
  }
});
