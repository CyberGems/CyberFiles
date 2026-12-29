#!/usr/bin/env node
/**
 * i18n guard: fails when a catalog key referenced by the renderer is missing
 * from any shipped locale, when a catalog carries a key the reference does not
 * have, when a value is empty, when placeholders drift, when a language code
 * is branched on, or when a user-facing attribute hardcodes its text.
 *
 * The shipped codes come from `src/locales/languages.json`, the same registry
 * the runtime and the Rust build read, so this guard cannot disagree with the
 * app about which languages exist. Run it with `npm run i18n:check`.
 *
 * Shared contract with the suite's other guards: a failed run ends with
 * "Localization: N problem(s) found:" followed by one
 * "  <category padded to 32> N" line per category, most frequent first.
 */

const fs = require('fs');
const path = require('path');
const { parseAst } = require('vite');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'src');
const localesDir = path.join(srcDir, 'locales');
const registry = JSON.parse(fs.readFileSync(path.join(localesDir, 'languages.json'), 'utf8'));
const LOCALES = registry.languages.map((language) => language.code);
const DEFAULT_LOCALE = registry.defaultLanguage;

const failures = new Map();

function recordFailure(category, count = 1) {
  if (count <= 0) return;
  failures.set(category, (failures.get(category) ?? 0) + count);
}

function printFailureSummary() {
  if (failures.size === 0) return;
  const total = [...failures.values()].reduce((sum, count) => sum + count, 0);
  console.error(`\nLocalization: ${total} problem(s) found:`);
  for (const [category, count] of [...failures.entries()].sort((a, b) => b[1] - a[1])) {
    console.error(`  ${category.padEnd(32)} ${count}`);
  }
}

function flatten(value, prefix = '', acc = new Set()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') flatten(child, `${prefix}${key}.`, acc);
    else acc.add(`${prefix}${key}`);
  }
  return acc;
}

function flattenValues(value, prefix = '', acc = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') flattenValues(child, `${prefix}${key}.`, acc);
    else acc.set(`${prefix}${key}`, String(child));
  }
  return acc;
}

/** Every dotted prefix of a key, so a group read as a whole is not "missing". */
function addNamespaces(keys, acc = new Set()) {
  for (const key of keys) {
    const segments = key.split('.');
    for (let i = 1; i < segments.length; i += 1) acc.add(segments.slice(0, i).join('.'));
  }
  return acc;
}

const PLACEHOLDER_RE = /\{\s*([a-zA-Z0-9_]+)\s*\}/g;

function placeholders(value) {
  return [...String(value).matchAll(PLACEHOLDER_RE)]
    .map((match) => match[1])
    .sort()
    .join(',');
}

/**
 * Typographic defects that survived the automatic translation passes and only
 * showed up when the interface was read in the app.
 *
 * - A space after an apostrophe ("un' istanza") is never correct in Italian;
 *   it came from the model splitting the elision from the word.
 * - "e'" standing alone is an ASCII substitute for "è"; Italian elides with
 *   the apostrophe (un'altra), it never ends a word with it.
 * - The A-Z/Z-A sort buttons were replaced by garbage ("Arzyz", "ZILOGA")
 *   because the model saw a short, context-free token and hallucinated.
 *
 * Each rule is scoped to the language it applies to, so a valid French or
 * Portuguese string is not flagged by an Italian rule.
 */
const TYPOGRAPHY_RULES = [
  {
    code: 'it',
    name: 'space after an apostrophe',
    // Only elided particles take an apostrophe directly before a word. The
    // pattern lists them because a bare `\w' ` also matches apocopes such as
    // "un po' e", which are correct Italian.
    re: /\b(?:l|un|una|uno|all|dall|nell|sull|coll|dell|quest|quell|anch|dov|com|n|m|t|s|c|v|gl)' [A-Za-zÀ-ÿ]/i,
    hint: 'Italian elides without a space: un\'istanza, All\'avvio.',
  },
  {
    code: 'it',
    name: "ASCII \"e'\" for \"è\"",
    re: /\b[EAea]'(?=\s|$|[.,;:!?])/,
    hint: 'Write è (or the correct accented vowel), not an apostrophe.',
  },
];

/** The sort menu's two labels, identical in every shipped language. */
const SORT_LABEL_KEYS = ['quickAccessSortName', 'quickAccessSortNameDescending'];
// The separator is an en dash, not a hyphen: `A-Z` reads as a range of three
// characters next to the app's typography, so a hyphen is reported separately
// instead of being lumped in with a garbage label.
const SORT_LABELS = { quickAccessSortName: 'A–Z', quickAccessSortNameDescending: 'Z–A' };
const SORT_ASCII_HYPHEN = /^[A-Za-z]-[A-Za-z]$/;

function typographyProblems(locale, values) {
  const problems = [];
  for (const [key, value] of values) {
    for (const rule of TYPOGRAPHY_RULES) {
      if (rule.code !== locale) continue;
      if (rule.re.test(value)) problems.push({ key, rule: rule.name, hint: rule.hint, value });
    }
    const leaf = key.split('.').pop();
    if (SORT_LABEL_KEYS.includes(leaf) && SORT_LABELS[leaf] !== value) {
      const ascii = SORT_ASCII_HYPHEN.test(value);
      problems.push({
        key,
        rule: ascii ? 'ASCII hyphen in a sort label' : 'corrupted sort label',
        hint: ascii
          ? `Use an en dash: ${SORT_LABELS[leaf]}, not ${value}.`
          : `The sort buttons read ${SORT_LABELS[leaf]} in every language.`,
        value,
      });
    }
  }
  return problems;
}

function* sourceFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'locales') continue;
      yield* sourceFiles(full);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      yield full;
    }
  }
}

// A whole namespace can be passed as an object (`<Boundary copy={t.loadFailure}>`),
// so the root alone is a valid reference and must be collected too. Requiring a
// dot made every key under such a namespace look dead.
const T_USAGE_RE = /\bt\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)/g;
const T_DYNAMIC_RE = /\bt\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\[/g;
const METHOD_SEGMENTS = new Set([
  'replace', 'map', 'filter', 'join', 'trim', 'slice', 'includes', 'split',
  'toUpperCase', 'toLowerCase', 'length', 'sort', 'find', 'some', 'every',
  'forEach', 'concat', 'at', 'toString', 'startsWith', 'endsWith',
]);

/**
 * The section a file reads its catalog from, or `''` for the whole catalog.
 *
 * Two shapes are common and both have to work: the one-step
 * `const t = translations[lang].trayMenu;` and the two-step binding through an
 * intermediate (`const catalog = translations[lang]; const t = catalog.trayMenu;`).
 * The old regex only matched the first, so a two-step file lost its prefix and
 * every `t.changelog` it read was reported missing from the catalog.
 */
function detectSection(source) {
  const direct = /const\s+t\s*=\s*translations\[[^\]]+\](?:\.([A-Za-z0-9_]+))?\s*;/.exec(source);
  if (direct) return direct[1] ?? '';
  const indirect = /const\s+([A-Za-z_$][\w$]*)\s*=\s*translations\[[^\]]+\]\s*;/.exec(source);
  if (indirect) {
    const name = indirect[1];
    const section = new RegExp(
      `const\\s+t\\s*=\\s*${name.replace(/[$]/g, '\\$&')}(?:\\.([A-Za-z0-9_]+))?\\s*;`
    ).exec(source);
    if (section) return section[1] ?? '';
  }
  return '';
}

function collectUsedKeys() {
  const used = new Set();
  const dynamicNamespaces = new Set();
  for (const file of sourceFiles(srcDir)) {
    const source = fs.readFileSync(file, 'utf8');
    const section = detectSection(source);
    for (const match of source.matchAll(T_USAGE_RE)) {
      const segments = match[1].split('.');
      while (segments.length > 1 && METHOD_SEGMENTS.has(segments[segments.length - 1])) {
        segments.pop();
      }
      if (segments.length === 0) continue;
      used.add(section ? `${section}.${segments.join('.')}` : segments.join('.'));
    }
    for (const match of source.matchAll(T_DYNAMIC_RE)) {
      const namespace = section ? `${section}.${match[1]}` : match[1];
      dynamicNamespaces.add(namespace);
      used.add(namespace);
    }
  }
  return { used, dynamicNamespaces };
}

const LANGUAGE_CODE_SET = new Set(LOCALES);
const BRANCH_RES = [
  /\b(?:lang|language)\s*(?:===|!==|==|!=)\s*['"]([A-Za-z-]+)['"]/g,
  /\bisSpanish\b/g,
  /\bstartsWith\(\s*['"]([A-Za-z-]+)['"]\s*\)/g,
];
const BRAND_TEXT = /^Cyber(Files|Gems)\b/;
const ATTRIBUTE_RE = /\b(title|aria-label|placeholder|alt)="([^"]*)"/g;

/**
 * A per-language table that misses a language the app ships.
 *
 * This repo shipped one: its suite list carried `short: { es, en }` per app and
 * read it with a language index, so the four other shipped languages got
 * undefined and the line rendered empty. No catalog key is involved, which is
 * why no other check sees it.
 *
 * The rule counts languages, it does not match a shape. A correct six-language
 * table still writes `en: '…', es: '…'` on one line, so a pair match would fail
 * the fix along with the bug. Each entry is checked on its own: reading the
 * codes for a whole block passes as soon as one entry names them all, which is
 * how a partial revert slips through.
 *
 * A file whose per-language terms are data rather than text goes in the skip
 * map with the reason written next to it.
 */
const INLINE_LANGUAGE_MAP_SKIP = new Map();
const DESC_BLOCK_RE = /\bconst\s+([A-Z_]+)\s*=\s*\{/g;
const ENTRY_HEAD_RE = /([A-Za-z][\w]*)\s*:\s*\{/g;
const LANGUAGE_KEY_RE = /(?:^|[\s{,])([a-z]{2})\s*:\s*['"`]/g;

/** Index of the `}` that closes the `{` at `open`, or -1 when unbalanced. */
function closingBrace(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function inlineLanguageMapProblems(source, locales = LOCALES) {
  const problems = [];
  const shipped = new Set(locales);
  for (const block of source.matchAll(DESC_BLOCK_RE)) {
    const [, name] = block;
    const open = block.index + block[0].length - 1;
    const close = closingBrace(source, open);
    if (close === -1) continue;
    const body = source.slice(open + 1, close);
    for (const entry of body.matchAll(ENTRY_HEAD_RE)) {
      const entryOpen = entry.index + entry[0].length - 1;
      const entryClose = closingBrace(body, entryOpen);
      const entryBody =
        entryClose === -1 ? body.slice(entryOpen + 1) : body.slice(entryOpen + 1, entryClose);
      const present = new Set([...entryBody.matchAll(LANGUAGE_KEY_RE)].map((m) => m[1]));
      // A per-language entry names a shipped code anywhere inside it.
      if (![...present].some((code) => shipped.has(code))) continue;
      const missing = locales.filter((code) => !present.has(code));
      if (missing.length === 0) continue;
      const line = source.slice(0, open + 1 + entry.index).split('\n').length;
      // A nested entry repeats what its parent already carries; report the
      // outermost one only.
      if (problems.some((problem) => problem.line === line)) continue;
      problems.push({ name, entry: entry[1], missing, line });
    }
  }
  return problems;
}

function checkInlineLanguageMaps() {
  const problems = [];
  for (const file of sourceFiles(srcDir)) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (INLINE_LANGUAGE_MAP_SKIP.has(relative)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const problem of inlineLanguageMapProblems(source)) {
      problems.push(
        `${relative}:${problem.line}  ${problem.name}.${problem.entry} lacks ${problem.missing.join(', ')}`
      );
    }
  }
  if (problems.length === 0) return 0;
  console.error(`i18n:check: ${problems.length} per-language table(s) miss a shipped language:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  Add the missing languages, or move the text into every shipped catalog.');
  recordFailure('Inline language maps', problems.length);
  return problems.length;
}

/**
 * JSX text nodes that do not come from the catalog.
 *
 * The interface has one English base and six shipped catalogs. Any literal
 * text node or literal string child in JSX is therefore a hardcoded string,
 * whatever its language: an English word was the shape that used to pass
 * because the old rule only looked for Spanish-specific words and accents.
 *
 * The AST walk sees JSXText nodes directly, including text after a closing tag
 * (`<kbd>Esc</kbd> Cerrar`) and `{"Cerrar"}` expression literals, without
 * mistaking comparisons, generics or block comments for markup.
 *
 * A small allowlist covers text that is intentionally identical in every
 * language: the brand wordmark, keyboard shortcut labels, unit suffixes,
 * numeric samples and numeric size ranges. Everything else must be read from
 * the catalog.
 */
const NON_TRANSLATABLE_JSX_TEXT = [
  /^(?:Cyber(?:Files|Gems)?|Files)$/,
  /^Dev$/,
  /^(?:Ctrl|Alt|Shift)(?:\s*\+\s*(?:Ctrl|Alt|Shift|[A-Z0-9]))+$/,
  /^(?:Esc|Enter|Tab|Backspace|Delete|Del|Home|End|PageUp|PageDown|F(?:[1-9]|1[0-2]))$/,
  /^(?:Aa|ch|\/s|v)$/,
  /^[0-9][0-9.,:/\- ]*$/,
  /^(?:[<>]\s*)?[0-9]+(?:[.,][0-9]+)?\s*(?:B|KB|MB|GB|TB)(?:\s*-\s*[0-9]+(?:[.,][0-9]+)?\s*(?:B|KB|MB|GB|TB))?$/,
];

function decodeJsxText(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&amp;/g, '&');
}

function isNonTranslatableJsxText(text) {
  return NON_TRANSLATABLE_JSX_TEXT.some((pattern) => pattern.test(text));
}

const USER_FACING_ATTRIBUTES = new Set([
  'title',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'aria-roledescription',
  'placeholder',
  'alt',
]);

function jsxTextProblems(source) {
  const problems = [];
  const ast = parseAst(source, { lang: 'tsx' });
  const consider = (index, raw) => {
    const text = decodeJsxText(raw).replace(/\s+/g, ' ').trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    if (BRAND_TEXT.test(text) || isNonTranslatableJsxText(text)) return;
    const line = source.slice(0, index).split('\n').length;
    const reported = text.slice(0, 80);
    if (problems.some((problem) => problem.line === line && problem.text === reported)) return;
    problems.push({ line, text: reported });
  };
  const considerExpression = (expression, index) => {
    if (expression?.type === 'Literal' && typeof expression.value === 'string') {
      consider(index, expression.value);
    } else if (expression?.type === 'TemplateLiteral') {
      consider(
        index,
        expression.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(''),
      );
    }
  };
  const visit = (node, parent) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent);
      return;
    }
    if (node.type === 'JSXText' && typeof node.value === 'string') {
      consider(node.start, node.value);
    } else if (node.type === 'JSXExpressionContainer' && parent?.type !== 'JSXAttribute') {
      considerExpression(node.expression, node.start);
    } else if (
      node.type === 'JSXAttribute'
      && node.name?.type === 'JSXIdentifier'
      && USER_FACING_ATTRIBUTES.has(node.name.name)
      && node.value?.type === 'JSXExpressionContainer'
    ) {
      considerExpression(node.value.expression, node.value.start);
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'parent') continue;
      const value = node[key];
      if (value && typeof value === 'object') visit(value, node);
    }
  };
  visit(ast, null);
  return problems;
}

function checkJsxText() {
  const problems = [];
  for (const file of sourceFiles(srcDir)) {
    if (!file.endsWith('.tsx')) continue;
    const relative = path.relative(root, file).split(path.sep).join('/');
    const source = fs.readFileSync(file, 'utf8');
    for (const problem of jsxTextProblems(source)) {
      problems.push(`${relative}:${problem.line}  "${problem.text}"`);
    }
  }
  if (problems.length === 0) return 0;
  console.error(`i18n:check: ${problems.length} JSX text node(s) are not read from the catalog:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  Add a key to every shipped catalog and read it with t.');
  recordFailure('Hardcoded JSX text', problems.length);
  return problems.length;
}

/**
 * Per-language object literals that name only some of the shipped codes:
 * `({ es: preset.nameEs, en: preset.nameEn })[language]`.
 *
 * The catalog guard sees no key because none is involved, and the attribute
 * rule only reads `title`/`aria-label`/`placeholder`/`alt`. Two icon-name
 * lookups shipped this way and rendered English for German, French, Italian
 * and Portuguese. A literal naming at least two shipped codes is a language
 * table by construction; the lookup then only has to cover all of them.
 */
const INLINE_LANGUAGE_LITERAL_RE = /\{[^{}]*\}/g;
const LANGUAGE_PAIR_KEY_RE = /(?:^|[{,\s])([a-z]{2})\s*:/g;

function inlineLanguageLiteralProblems(source) {
  const problems = [];
  for (const match of source.matchAll(INLINE_LANGUAGE_LITERAL_RE)) {
    const body = match[1] ?? match[0];
    const present = new Set(
      [...body.matchAll(LANGUAGE_PAIR_KEY_RE)]
        .map(key => key[1])
        .filter(code => LANGUAGE_CODE_SET.has(code))
    );
    if (present.size < 2) continue;
    const missing = LOCALES.filter(code => !present.has(code));
    if (missing.length === 0) continue;
    const line = source.slice(0, match.index).split('\n').length;
    problems.push({ line, present: [...present], missing, literal: match[0].replace(/\s+/g, ' ').slice(0, 120) });
  }
  return problems;
}

function checkInlineLanguageLiterals() {
  const problems = [];
  for (const file of sourceFiles(srcDir)) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const source = fs.readFileSync(file, 'utf8');
    for (const problem of inlineLanguageLiteralProblems(source)) {
      problems.push(
        `${relative}:${problem.line}  ${problem.literal} names ${problem.present.join(', ')} but not ${problem.missing.join(', ')}`
      );
    }
  }
  if (problems.length === 0) return 0;
  console.error(`i18n:check: ${problems.length} inline per-language literal(s) miss a shipped language:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  Read the text from the catalog, or cover every shipped language.');
  recordFailure('Inline language literals', problems.length);
  return problems.length;
}

function checkSourceText() {
  let branched = 0;
  let inline = 0;
  for (const file of sourceFiles(srcDir)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const pattern of BRANCH_RES) {
      for (const match of source.matchAll(pattern)) {
        const code = match[1];
        if (code === undefined || LANGUAGE_CODE_SET.has(code)) branched += 1;
      }
    }
    for (const match of source.matchAll(ATTRIBUTE_RE)) {
      const value = match[2].trim();
      if (!value || value.includes('{') || BRAND_TEXT.test(value)) continue;
      inline += 1;
    }
  }
  if (branched > 0) {
    console.error(`i18n:check: ${branched} source branch(es) on a language code found.`);
    recordFailure('Language-code branches', branched);
  }
  if (inline > 0) {
    console.error(`i18n:check: ${inline} literal user-facing attribute(s) found.`);
    recordFailure('Inline UI attributes', inline);
  }
  return branched + inline + checkInlineLanguageMaps() + checkInlineLanguageLiterals() + checkJsxText();
}

function pluralFamilyMissing(key, available) {
  if (!key.endsWith('One') || key.length === 3) return false;
  const prefix = key.slice(0, -3);
  for (const candidate of available) {
    if (candidate !== key && candidate.startsWith(prefix)) return false;
  }
  return true;
}

function main() {
  if (LOCALES.length < 2) {
    console.error('i18n:check: the registry ships fewer than two languages.');
    process.exitCode = 1;
    return;
  }

  const { used, dynamicNamespaces } = collectUsedKeys();
  if (used.size === 0) {
    console.error(
      `i18n:check: no catalog key was found under ${path.relative(root, srcDir)}. ` +
        'The renderer moved or the call pattern changed, so the guard checked nothing.'
    );
    process.exitCode = 1;
    return;
  }

  const referenceFile = path.join(localesDir, `${DEFAULT_LOCALE}.json`);
  let reference;
  try {
    reference = flattenValues(JSON.parse(fs.readFileSync(referenceFile, 'utf8')));
  } catch (error) {
    console.error(`i18n:check: cannot parse ${DEFAULT_LOCALE}.json: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (reference.size === 0) {
    console.error(`i18n:check: ${DEFAULT_LOCALE}.json loaded no key.`);
    process.exitCode = 1;
    return;
  }
  const referenceNamespaces = addNamespaces(reference.keys());

  // A dynamic index (t.pane.groups[sizeGroup]) can pick any key of its catalog
  // object, so the closed set is every key the reference has under that
  // namespace. That turns today's non-enumerable accesses into concrete keys
  // without duplicating their possible values in this guard.
  for (const namespace of dynamicNamespaces) {
    const candidates = [...reference.keys()].filter((key) => key.startsWith(`${namespace}.`));
    if (candidates.length === 0) {
      console.error(`i18n:check: dynamic access to unknown namespace ${namespace}.`);
      recordFailure('Unresolved dynamic keys');
      process.exitCode = 1;
      return;
    }
    for (const key of candidates) used.add(key);
  }

  let failed = false;
  for (const locale of LOCALES) {
    const file = path.join(localesDir, `${locale}.json`);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      console.error(`i18n:check: cannot parse ${locale}.json: ${error.message}`);
      recordFailure('Unreadable catalogs');
      failed = true;
      continue;
    }
    const available = flatten(parsed);
    const values = flattenValues(parsed);
    const namespaces = addNamespaces(available);

    const missing = [...used]
      .filter((key) => !available.has(key) && !namespaces.has(key))
      .sort();
    if (missing.length > 0) {
      console.error(`i18n:check: ${missing.length} key(s) missing in ${locale}.json:`);
      for (const key of missing) console.error(`  - ${key}`);
      recordFailure('Missing keys', missing.length);
      failed = true;
    }

    const orphaned = [...available]
      .filter((key) => !reference.has(key) && !referenceNamespaces.has(key))
      .sort();
    if (orphaned.length > 0) {
      console.error(
        `i18n:check: ${orphaned.length} orphaned key(s) in ${locale}.json (not in ${DEFAULT_LOCALE}.json):`
      );
      for (const key of orphaned) console.error(`  - ${key}`);
      recordFailure('Orphaned keys', orphaned.length);
      failed = true;
    }

    const empty = [...values].filter(([, value]) => value.trim() === '').map(([key]) => key).sort();
    if (empty.length > 0) {
      console.error(`i18n:check: ${empty.length} empty value(s) in ${locale}.json:`);
      for (const key of empty) console.error(`  - ${key}`);
      recordFailure('Empty values', empty.length);
      failed = true;
    }

    const placeholderDrift = [...values]
      .filter(([key, value]) => reference.has(key) && placeholders(value) !== placeholders(reference.get(key)))
      .map(([key]) => key)
      .sort();
    if (placeholderDrift.length > 0) {
      console.error(
        `i18n:check: ${placeholderDrift.length} placeholder mismatch(es) in ${locale}.json:`
      );
      for (const key of placeholderDrift) console.error(`  - ${key}`);
      recordFailure('Placeholder drift', placeholderDrift.length);
      failed = true;
    }

    const pluralMissing = [...available].filter((key) => pluralFamilyMissing(key, available)).sort();
    if (pluralMissing.length > 0) {
      console.error(
        `i18n:check: ${pluralMissing.length} singular form(s) without a plural sibling in ${locale}.json:`
      );
      for (const key of pluralMissing) console.error(`  - ${key}`);
      recordFailure('Plural families', pluralMissing.length);
      failed = true;
    }

    const typographic = typographyProblems(locale, values);
    if (typographic.length > 0) {
      console.error(`i18n:check: ${typographic.length} typographic defect(s) in ${locale}.json:`);
      for (const { key, rule, hint, value } of typographic) {
        console.error(`  - ${key} [${rule}] ${JSON.stringify(value)}`);
        console.error(`      ${hint}`);
      }
      recordFailure('Typography', typographic.length);
      failed = true;
    }

    if (!failed) {
      console.log(`i18n:check: ${locale}.json covers all ${used.size} referenced keys`);
    }
  }

  if (checkSourceText() > 0) failed = true;
  if (checkInstallerSelector()) failed = true;
  if (checkInstallerStrings()) failed = true;
  if (checkUnusedKeys(reference, used, dynamicNamespaces)) failed = true;

  if (failed) {
    printFailureSummary();
    process.exitCode = 1;
  }
}

/**
 * The installer must offer the shipped languages.
 *
 * `tauri.conf.json` lists all six, but `displayLanguageSelector` defaults to
 * false, and without it the wizard silently takes the Windows language and the
 * languages are never offered. The line is easy to drop and nothing else
 * notices, so it is checked here.
 */
function checkInstallerSelector() {
  let nsis;
  try {
    nsis = JSON.parse(
      fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')
    ).bundle.windows.nsis;
  } catch (error) {
    console.error(`i18n:check: cannot read the NSIS config: ${error.message}`);
    recordFailure('Installer language drift');
    return true;
  }
  let failed = false;
  if (nsis.displayLanguageSelector !== true) {
    console.error(
      'i18n:check: tauri.conf.json does not set displayLanguageSelector: true, so the installer never offers the shipped languages'
    );
    recordFailure('Installer language drift');
    failed = true;
  }
  // The installer list is a hand-written copy of the registry. Ordered equality
  // keeps it from drifting independently; the registry is the single source.
  const expected = registry.languages.map((language) => language.nsisLanguage);
  const configured = Array.isArray(nsis.languages) ? nsis.languages : [];
  const sameLanguages =
    configured.length === expected.length &&
    configured.every((language, index) => language === expected[index]);
  if (!sameLanguages) {
    console.error(
      `i18n:check: tauri.conf.json nsis.languages is ${JSON.stringify(configured)} but languages.json declares ${JSON.stringify(expected)}`
    );
    recordFailure('Installer language drift');
    failed = true;
  }
  return failed;
}

/**
 * Every LangString in the hook must be shown somewhere outside its own
 * definition lines. A string added and never used keeps six translations alive
 * for text no user reads, and a rename looks like a new string instead of a
 * broken reference.
 */
function checkInstallerStrings() {
  const hookPath = path.join(root, 'src-tauri', 'installer.nsh');
  if (!fs.existsSync(hookPath)) return false;
  const hook = fs.readFileSync(hookPath, 'utf8');
  const withoutDefinitions = hook
    .split('\n')
    .filter((line) => !/^\s*LangString\s/.test(line))
    .join('\n');
  const definitions = new Set(
    [...hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+\d+/gm)].map((match) => match[1])
  );
  const references = new Set(
    [...withoutDefinitions.matchAll(/\$\(([A-Za-z_][\w]*)\)/g)].map((match) => match[1])
  );
  let failed = false;
  for (const name of definitions) {
    if (references.has(name)) continue;
    console.error(`i18n:check: installer.nsh defines LangString ${name} but never shows it`);
    recordFailure('Installer strings');
    failed = true;
  }

  // Every LangString must cover as many LCIDs as the installer offers languages.
  // A language a string lacks falls back to English in the wizard, which looks
  // like a translation gap rather than a missing line, and only shows up when
  // someone installs in that language. The count comes from tauri.conf.json, so
  // the LCID table is not duplicated here.
  let configuredCount = 0;
  try {
    const configured = JSON.parse(
      fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')
    ).bundle.windows.nsis.languages;
    configuredCount = Array.isArray(configured) ? configured.length : 0;
  } catch {
    configuredCount = 0;
  }
  const lcidsByName = new Map();
  for (const match of hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+(\d+)/gm)) {
    if (!lcidsByName.has(match[1])) lcidsByName.set(match[1], new Set());
    lcidsByName.get(match[1]).add(match[2]);
  }
  if (configuredCount > 0) {
    for (const [name, lcids] of lcidsByName) {
      if (lcids.size >= configuredCount) continue;
      console.error(
        `i18n:check: installer.nsh has ${name} for ${lcids.size} of ${configuredCount} installer languages, so the rest fall back to English`
      );
      recordFailure('Installer strings', configuredCount - lcids.size);
      failed = true;
    }
  }
  return failed;
}

/**
 * Catalog entries no source reads. A stale key keeps six translations alive for
 * text no user sees and, worse, hides a rename: the old key still resolves, so
 * the missing one only shows up as English falling through.
 *
 * The key set already includes every key of a namespace read dynamically
 * (`t.pane.groups[sizeGroup]` expands to all of `pane.groups.*`), so this only
 * reports keys nothing can reach. Plural families are checked through their
 * base, the way the runtime resolves them.
 */
function checkUnusedKeys(reference, used, dynamicNamespaces) {
  const pluralBase = (key) => key.replace(/_(zero|one|two|few|many|other)$/, '');
  // A key passed as an object (`t.pane.folderContentKinds` handed to a
  // formatter) makes every key under it reachable, exactly like a dynamic
  // index does. Without this, its whole subtree looks dead.
  const reachable = new Set([...used].map(pluralBase));
  for (const key of reference.keys()) {
    const segments = key.split('.');
    for (let i = 1; i < segments.length; i += 1) {
      if (used.has(segments.slice(0, i).join('.'))) {
        reachable.add(pluralBase(key));
        break;
      }
    }
  }
  const unused = [];
  for (const key of reference.keys()) {
    if (reachable.has(pluralBase(key))) continue;
    // A key is only excused when code reaches its path or a namespace above it,
    // or when a computed read covers the whole subtree. Matching the bare leaf
    // segment used to count as a reference, and that kept any key alive as soon
    // as one unrelated `title` appeared anywhere in the tree: CyberPaste shipped
    // editor.title and viewer.title with no caller because of exactly that rule.
    unused.push(key);
  }
  if (unused.length === 0) return false;
  console.error(`i18n:check: ${unused.length} catalog key(s) are never referenced by a source:`);
  for (const key of unused.sort()) console.error(`  - ${key}`);
  console.error(
    `  Dynamic namespaces seen: ${[...dynamicNamespaces].sort().join(', ') || '(none)'}. ` +
      'A namespace read with a computed name belongs in that list.'
  );
  recordFailure('Unused keys', unused.length);
  return true;
}

main();

module.exports = {
  typographyProblems,
  TYPOGRAPHY_RULES,
  SORT_LABELS,
  detectSection,
  inlineLanguageMapProblems,
  inlineLanguageLiteralProblems,
  jsxTextProblems
};
