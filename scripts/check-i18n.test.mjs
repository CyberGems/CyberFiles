import { test } from 'node:test';
import assert from 'node:assert/strict';

import guard from './check-i18n.cjs';

const { typographyProblems, detectSection, INLINE_LANGUAGE_MAP_RE } = guard;

/** `values` is the flattened [key, value] list the guard passes in. */
const problems = (locale, entries) => typographyProblems(locale, entries.map(([key, value]) => [key, value]));

test('flags an Italian particle separated from its word by a space', () => {
  const found = problems('it', [
    ['settings.startupSection', "All' avvio"],
    ['settings.instances', "aprire un' altra finestra"],
    ['files.filter', "Filtra l' elenco"],
  ]);
  assert.equal(found.length, 3);
  assert.ok(found.every((problem) => problem.rule === 'space after an apostrophe'));
});

test('accepts Italian elision written without a space', () => {
  assert.deepEqual(problems('it', [['a', "All'avvio"], ['b', "un'altra finestra"]]), []);
});

test("accepts the apocope in \"un po'\" even though it precedes a word", () => {
  // `un po' e` is correct Italian: po' is a truncated "poco", not an elision.
  assert.deepEqual(problems('it', [['a', "potrebbe volerci un po' e mostrare molti elementi"]]), []);
});

test("flags \"e'\" used as a substitute for è", () => {
  const found = problems('it', [['a', "La cronologia e' vuota."], ['b', "E' andato a buon fine"]]);
  assert.equal(found.length, 2);
  assert.ok(found.every((problem) => problem.rule === 'ASCII "e\'" for "è"'));
});

test('accepts correctly accented Italian vowels', () => {
  assert.deepEqual(problems('it', [['a', 'La cronologia è vuota.'], ['b', 'È andato a buon fine']]), []);
});

test('flags the corrupted sort labels regardless of language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const found = problems(locale, [
      ['sidebar.quickAccessSortName', 'Arzyz'],
      ['sidebar.quickAccessSortNameDescending', 'ZILOGA'],
    ]);
    assert.equal(found.length, 2, `${locale} should flag both labels`);
    assert.ok(found.every((problem) => problem.rule === 'corrupted sort label'));
  }
});

test('accepts the A-Z / Z-A labels in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    assert.deepEqual(
      problems(locale, [
        ['sidebar.quickAccessSortName', 'A–Z'],
        ['sidebar.quickAccessSortNameDescending', 'Z–A'],
      ]),
      [],
      `${locale} should accept the sort labels`
    );
  }
});

test('reports an ASCII hyphen in a sort label as its own defect', () => {
  const found = problems('en', [
    ['sidebar.quickAccessSortName', 'A-Z'],
    ['sidebar.quickAccessSortNameDescending', 'Z-A'],
  ]);
  assert.equal(found.length, 2);
  assert.ok(found.every((problem) => problem.rule === 'ASCII hyphen in a sort label'));
  assert.match(found[0].hint, /en dash/);
});

test('does not apply Italian rules to other languages', () => {
  // French and Portuguese legitimately elide with a space in some tools, and
  // a rule scoped to `it` must not fire on them.
  assert.deepEqual(problems('fr', [["a", "l' autre"]]), []);
  assert.deepEqual(problems('pt', [['a', "d' água"]]), []);
});

// The section a file reads its catalog from. A file that binds the catalog and
// then a section used to lose the prefix, and every key it read was reported
// missing from the catalog: 138 problems from a single refactor.
test('detectSection reads a one-step section binding', () => {
  assert.equal(detectSection('const t = translations[language].trayMenu;'), 'trayMenu');
});

test('detectSection reads a whole-catalog binding as no section', () => {
  assert.equal(detectSection('const t = translations[language];'), '');
});

test('detectSection follows a two-step binding through an intermediate name', () => {
  const source = [
    'const catalog = translations[language];',
    'const t = catalog.trayMenu;',
  ].join('\n');
  assert.equal(detectSection(source), 'trayMenu');
});

test('detectSection follows a two-step binding with no section', () => {
  const source = [
    'const catalog = translations[language];',
    'const t = catalog;',
  ].join('\n');
  assert.equal(detectSection(source), '');
});

test('detectSection returns no section when the file binds no catalog', () => {
  assert.equal(detectSection('const label = "hello";'), '');
});

// Inline `{ es, en }` maps. This repo shipped one in its suite list and read it
// with a language index, so four languages rendered undefined. The string never
// reaches a key, which is why only a shape check catches it.
const inlineMaps = (code) => [...code.matchAll(INLINE_LANGUAGE_MAP_RE)].length;

test('an inline es/en literal is reported', () => {
  assert.equal(inlineMaps("short: { es: 'Reloj', en: 'Clock' }"), 1);
});

test('an inline map in either key order is reported', () => {
  assert.equal(inlineMaps("label: { en: 'Clock', es: 'Reloj' }"), 1);
});

test('a single-language object is not an inline map', () => {
  assert.equal(inlineMaps("label: { en: 'Clock' }"), 0);
  assert.equal(inlineMaps("label: { es: 'Reloj' }"), 0);
});

test('a catalog lookup is not an inline map', () => {
  // Moving the text into the catalog is the fix, so the check must accept it.
  assert.equal(inlineMaps('{t.suiteAppShort[app.slug as keyof typeof t.suiteAppShort]}'), 0);
});
