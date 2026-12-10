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
import { COLUMN_NORMALIZER_OWNER, checkNormalizersAreShared } from './checkSharedNormalizers.mjs';

const root = path.resolve(import.meta.dirname, '..');

const problems = checkNormalizersAreShared(file => readFileSync(path.join(root, file), 'utf8'));

if (problems.length > 0) {
  console.error('::error::check-shared-normalizers: a module reimplements the column normalizer');
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(`  Import it from ${COLUMN_NORMALIZER_OWNER} instead of copying it.`);
  process.exit(1);
}

console.log('check-shared-normalizers: every reader imports the column normalizer');
