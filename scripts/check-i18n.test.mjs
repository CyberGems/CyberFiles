import { test } from 'node:test';
import assert from 'node:assert/strict';

import guard from './check-i18n.cjs';

const { typographyProblems, detectSection, inlineLanguageMapProblems, inlineLanguageLiteralProblems, jsxTextProblems } = guard;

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

// Per-language tables. This repo shipped one in its suite list, carried one
// code per shipped language and read with a language index, so the four other
// languages rendered undefined. No key is involved, which is why no other check
// sees it. The rule counts languages rather than matching a shape: a correct
// six-language table still writes `en, es` on one line.
const LOCALES = ['en', 'es', 'de', 'fr', 'it', 'pt'];
const table = (body) => `const TABLE = {\n${body}\n};\n`;
const entry = (name, value) => `  ${name}: { ${value} },`;
const tableProblems = (code) => inlineLanguageMapProblems(code, LOCALES);
const SIX = "en: 'Clock', es: 'Reloj', de: 'Uhr', fr: 'Horloge', it: 'Orologio', pt: 'Relógio'";

test('a two-language entry is reported with the codes it lacks', () => {
  const found = tableProblems(table(entry('cyberclock', "es: 'Reloj', en: 'Clock'")));
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'cyberclock');
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('a correct six-language table passes', () => {
  assert.deepEqual(tableProblems(table(entry('cyberclock', SIX))), []);
});

test('a partial revert is reported even when a sibling entry is complete', () => {
  const source = `${table(entry('cyberclock', SIX))}\n${table(entry('cyberwall', "en: 'Wall', es: 'Muro'"))}`;
  const found = tableProblems(source);
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'cyberwall');
});

test('a single shipped code on its own is reported too', () => {
  // Stricter than the pair match this replaced: `{ en: 'Clock' }` works in one
  // language out of six, which is the same defect as `{ es, en }`.
  const found = tableProblems(table(entry('label', "en: 'Clock'")));
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['es', 'de', 'fr', 'it', 'pt']);
});

test('a code the app does not ship is not a per-language table', () => {
  // `ja` is not in the registry, so this is data or a stray object, not text the
  // catalogs are missing.
  assert.deepEqual(tableProblems(table(entry('label', "ja: '時計'"))), []);
});

test('a catalog lookup is not a per-language table', () => {
  // Moving the text into the catalog is the fix, so the check must accept it.
  const value = 't.suiteAppShort[app.slug as keyof typeof t.suiteAppShort]';
  assert.deepEqual(tableProblems(table(entry('cyberclock', value))), []);
});

test('a nested table is read through its braces, not its depth', () => {
  const nested = `const TABLE = {\n  cyberclock: { short: { ${SIX} } },\n};\n`;
  assert.deepEqual(tableProblems(nested), []);
  const partial = `const TABLE = {\n  cyberclock: { short: { en: 'Clock', es: 'Reloj' } },\n};\n`;
  const found = tableProblems(partial);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('flags an inline object literal that names only some shipped codes', () => {
  /* This is the shape that rendered English for de/fr/it/pt: an es/en pair
     indexed by the current language, with no catalog key involved. */
  const source = `
    const label = ({ es: preset.nameEs, en: preset.nameEn } as Record<string, string>)[language];
  `;
  const found = inlineLanguageLiteralProblems(source);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('accepts a literal that covers every shipped code', () => {
  const source = `const label = { en: 'a', es: 'b', de: 'c', fr: 'd', it: 'e', pt: 'f' }[language];`;
  assert.deepEqual(inlineLanguageLiteralProblems(source), []);
});

test('is not fooled by a single language key in ordinary object literals', () => {
  assert.deepEqual(inlineLanguageLiteralProblems(`const config = { en: true };`), []);
  assert.deepEqual(inlineLanguageLiteralProblems(`const style = { color: 'red', size: 12 };`), []);
});

test('flags JSX text in every shipped language, not only Spanish', () => {
  const source = `
    const view = (
      <>
        <span><kbd className="keyboard-hint">↑/↓</kbd> Navegar</span>
        <span><kbd>Esc</kbd> Cerrar</span>
        <div><p>Localizar en panel</p></div>
        <span>Open folder</span>
        <span>Ordner öffnen</span>
        <span>Ouvrir le dossier</span>
        <span>Abrir a pasta</span>
      </>
    );
  `;
  const found = jsxTextProblems(source);
  assert.deepEqual(
    found.map((problem) => problem.text).sort(),
    [
      'Abrir a pasta', 'Cerrar', 'Localizar en panel', 'Navegar',
      'Open folder', 'Ordner öffnen', 'Ouvrir le dossier',
    ].sort(),
  );
});

test('accepts brand names, shortcuts, units and locale-neutral samples', () => {
  const source = `
    const view = (
      <>
        <span>CyberFiles</span>
        <span>CyberGems</span>
        <kbd>Ctrl + J</kbd>
        <kbd>Ctrl+A</kbd>
        <kbd>Esc</kbd>
        <span>ch</span>
        <span>/s</span>
        <span>Aa</span>
        <span>14:30</span>
        <span>03</span>
        <span>v</span>
        <option>&lt; 10 KB</option>
        <option>10 KB - 100 KB</option>
        <option>&gt; 50 MB</option>
      </>
    );
  `;
  assert.deepEqual(jsxTextProblems(source), []);
});

test('flags literal expression children and user-facing attribute expressions', () => {
  const source = `
    const view = <div title={'Close'} role={'textbox'}>{"Open folder"}</div>;
  `;
  const found = jsxTextProblems(source);
  assert.deepEqual(found.map((problem) => problem.text).sort(), ['Close', 'Open folder']);
});

test('does not read a comparison or a generic as a JSX tag', () => {
  const source = `
    const ok = a > b; const label = 'Cerrar';
    const ref = useRef<Resource>(null);
    const [id] = useState<string | null>(null);
  `;
  assert.deepEqual(jsxTextProblems(source), []);
});

test('ignores Spanish inside a block comment', () => {
  const source = `
    /* Cerrar la carpeta activa antes de navegar */
    const view = <span>{t.core.close}</span>;
  `;
  assert.deepEqual(jsxTextProblems(source), []);
});

