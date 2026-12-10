/**
 * Guards against a normalizer being copied instead of imported.
 *
 * Twice in a row the saved-layout repair existed in two files and the two
 * copies drifted: the column order was rebuilt in one place and dropped in
 * the other, then the width limits disagreed on two defaults. Both times the
 * copy that the app actually used was the one nobody was editing.
 *
 * The repository's answer to "one list, two readers" is a single owner the
 * others import (`languages.json`, `tabBarScroll.ts`). This check enforces it
 * for the column preferences: the module that owns the normalization may keep
 * the numbers, and every other module must call it.
 */

/** Files allowed to define the column normalization. */
export const COLUMN_NORMALIZER_OWNER = 'src/utils/workspaceProfiles.ts';

/**
 * Modules that must not reimplement it.
 *
 * `fileColumnPreferences.ts` is the reader that prompted this check: it had a
 * full copy of both `normalizeColumnLayout` and `normalizeColumnWidths`.
 *
 * `FilePane.tsx` is deliberately absent. It imports the default constants, not
 * the normalizer, and it owns layout numbers of its own (`MIN_NAME_COLUMN_WIDTH`
 * and the drag clamp). Listing it here would flag those the moment they happen
 * to read like a width limit, which is a false positive, not a duplication.
 */
export const COLUMN_NORMALIZER_READERS = [
  'src/utils/fileColumnPreferences.ts',
];

/**
 * The numeric literals that only make sense inside the width normalizer: they
 * are the per-column limits. Seeing one in a reader means the limits were
 * retyped there, which is how 116 and 140 came to disagree.
 */
const WIDTH_LIMIT_LITERALS = [
  'Math.min(220',
  'Math.min(1600',
  'Math.min(500',
  'Math.min(320',
  'Math.min(480',
  'Math.min(180',
];

/** Local function declarations that would shadow the shared owner. */
const LOCAL_DEFINITIONS = [
  'function normalizeColumnLayout',
  'function normalizeColumnWidths',
];

/**
 * Problems found in one reader's source. An empty array means it imports the
 * normalizer instead of holding a copy.
 */
export function findDuplicatedNormalizer(source, file) {
  const problems = [];

  for (const declaration of LOCAL_DEFINITIONS) {
    if (source.includes(declaration)) {
      problems.push(`${file} defines its own \`${declaration.replace('function ', '')}\` instead of importing it`);
    }
  }

  for (const literal of WIDTH_LIMIT_LITERALS) {
    if (source.includes(literal)) {
      problems.push(`${file} retypes a column width limit (\`${literal}\`) instead of using the shared normalizer`);
    }
  }

  return problems;
}

/**
 * Checks every reader at once. `readFile` is injected so the caller decides how
 * the source is obtained and a test can pass a string.
 */
export function checkNormalizersAreShared(readFile) {
  const problems = [];
  for (const file of COLUMN_NORMALIZER_READERS) {
    let source;
    try {
      source = readFile(file);
    } catch (error) {
      problems.push(`${file} could not be read: ${error.message}`);
      continue;
    }
    problems.push(...findDuplicatedNormalizer(source, file));
  }
  return problems;
}
