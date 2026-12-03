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

const T_USAGE_RE = /\bt\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)/g;
const T_DYNAMIC_RE = /\bt\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\[/g;
const T_ALIAS_RE = /const t = translations\[[^\]]+\](?:\.([A-Za-z0-9_]+))?;/;
const METHOD_SEGMENTS = new Set([
  'replace', 'map', 'filter', 'join', 'trim', 'slice', 'includes', 'split',
  'toUpperCase', 'toLowerCase', 'length', 'sort', 'find', 'some', 'every',
  'forEach', 'concat', 'at', 'toString', 'startsWith', 'endsWith',
]);

function collectUsedKeys() {
  const used = new Set();
  const dynamicNamespaces = new Set();
  for (const file of sourceFiles(srcDir)) {
    const source = fs.readFileSync(file, 'utf8');
    const alias = T_ALIAS_RE.exec(source);
    const section = alias ? alias[1] : '';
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
  return branched + inline;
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

    if (!failed) {
      console.log(`i18n:check: ${locale}.json covers all ${used.size} referenced keys`);
    }
  }

  if (checkSourceText() > 0) failed = true;
  if (checkInstallerSelector()) failed = true;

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
  try {
    const nsis = JSON.parse(
      fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')
    ).bundle.windows.nsis;
    if (nsis.displayLanguageSelector === true) return false;
  } catch (error) {
    console.error(`i18n:check: cannot read the NSIS config: ${error.message}`);
    recordFailure('Installer language drift');
    return true;
  }
  console.error(
    'i18n:check: tauri.conf.json does not set displayLanguageSelector: true, so the installer never offers the shipped languages'
  );
  recordFailure('Installer language drift');
  return true;
}

main();
