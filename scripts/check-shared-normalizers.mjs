#!/usr/bin/env node
/**
 * Fails when a module reimplements the column normalizer instead of importing
 * it.
 *
 * `src/utils/workspaceProfiles.ts` owns `normalizeColumnLayout` and
 * `normalizeColumnWidths`. The saved-layout bug shipped twice because a second
 * copy lived in `fileColumnPreferences.ts` and drifted from the original: the
 * order was discarded and two width defaults disagreed.
 *
 * The detection lives in `checkSharedNormalizers.mjs` so it can be tested;
 * this file reads the tree and reports.
 *
 * Usage: node scripts/check-shared-normalizers.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  COLUMN_NORMALIZER_OWNER,
  COLUMN_NORMALIZER_READERS,
  DATE_PADDING_OWNER,
  DATE_PADDING_READERS,
  checkDatePaddingIsShared,
  checkNormalizersAreShared,
} from './checkSharedNormalizers.mjs';

const root = path.resolve(import.meta.dirname, '..');
const readFile = file => readFileSync(path.join(root, file), 'utf8');

const problems = [
  ...checkNormalizersAreShared(readFile),
  ...checkDatePaddingIsShared(readFile),
];

if (problems.length > 0) {
  console.error('::error::check-shared-normalizers: a module reimplements shared logic');
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(`  Import it from ${COLUMN_NORMALIZER_OWNER} or ${DATE_PADDING_OWNER} instead of copying it.`);
  process.exit(1);
}

// Say what was actually checked. A bare "ok" hides whether the guard looked at
// one file or ten, and an empty reader list would pass while checking nothing.
const plural = (count) => `${count} ${count === 1 ? 'reader' : 'readers'}`;
console.log(
  `check-shared-normalizers: column normalizer (${plural(COLUMN_NORMALIZER_READERS.length)}) ` +
  `and date padding (${plural(DATE_PADDING_READERS.length)}) are imported, not copied`,
);
