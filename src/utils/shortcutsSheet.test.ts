import assert from 'node:assert/strict';
import test from 'node:test';
import en from '../locales/en.json';
import es from '../locales/es.json';
import de from '../locales/de.json';
import fr from '../locales/fr.json';
import it from '../locales/it.json';
import pt from '../locales/pt.json';
import {
  SHORTCUTS_SHEET,
  filterShortcutGroups,
  matchesShortcutSearch,
  normalizeShortcutSearch,
  resolveShortcutChord,
  shortcutSearchTokens,
  type ShortcutKeyName,
  type ShortcutSheetGroup,
} from './shortcutsSheet';

const CATALOGS = { en, es, de, fr, it, pt };

function localizedGroups(catalog: typeof en): ShortcutSheetGroup[] {
  const sheet = catalog.shortcutsSheet;
  return SHORTCUTS_SHEET.map((group) => ({
    id: group.id,
    label: sheet.groups[group.id],
    entries: group.entries.map((entry) => ({
      id: entry.id,
      label: sheet.items[entry.id],
      chords: entry.chords.map((chord) => resolveShortcutChord(chord, sheet.keys)),
    })),
  }));
}

test('normalizes accents, case and repeated whitespace for shortcut search', () => {
  assert.equal(normalizeShortcutSearch('  Configuración   de  ARCHIVOS  '), 'configuracion de archivos');
  assert.equal(normalizeShortcutSearch('Configuración'), normalizeShortcutSearch('configuracion'));
  assert.deepEqual(shortcutSearchTokens('  Ctrl   ctrl  +  Tecla '), ['ctrl', '+', 'tecla']);
  assert.deepEqual(shortcutSearchTokens('   '), []);
});

test('matches every token across the row label, chords and group heading', () => {
  assert.equal(matchesShortcutSearch(['Abrir Configuración', 'Ctrl+,'], 'configuracion ctrl'), true);
  assert.equal(matchesShortcutSearch(['Seleccionar o quitar el elemento enfocado', 'Espacio'], 'espacio'), true);
  assert.equal(matchesShortcutSearch(['Seleccionar o quitar el elemento enfocado', 'Espacio'], 'archivo'), false);
  assert.equal(matchesShortcutSearch(['Rows'], ''), true);
  assert.equal(matchesShortcutSearch(['Rows'], '   '), true);
});

test('search filters groups and rows, includes group headings and returns no group on a miss', () => {
  const groups = localizedGroups(en);
  const allEntries = groups.reduce((count, group) => count + group.entries.length, 0);
  assert.equal(allEntries, 46);
  assert.equal(filterShortcutGroups(groups, '').length, groups.length);

  const pathRows = filterShortcutGroups(groups, 'copy path').flatMap((g) => g.entries.map((e) => e.id));
  assert.deepEqual(pathRows, ['copyPath']);

  const deleteRows = filterShortcutGroups(groups, 'shift+delete').flatMap((g) => g.entries.map((e) => e.id));
  assert.deepEqual(deleteRows, ['delete']);

  const contextMenuRows = filterShortcutGroups(groups, 'f10').flatMap((g) => g.entries.map((e) => e.id));
  assert.deepEqual(contextMenuRows, ['contextMenu']);

  const headingHits = filterShortcutGroups(groups, 'global hotkeys');
  assert.equal(headingHits.length, 1);
  assert.equal(headingHits[0].id, 'global');
  assert.equal(headingHits[0].entries.length, 1);

  assert.deepEqual(filterShortcutGroups(groups, 'no-such-shortcut'), []);
});

test('every shipped catalog has the same shortcut sheet structure with translated labels', () => {
  const referenceItems = Object.keys(en.shortcutsSheet.items).sort();
  const referenceGroups = Object.keys(en.shortcutsSheet.groups).sort();
  const referenceKeys = Object.keys(en.shortcutsSheet.keys).sort();
  const groupIds = SHORTCUTS_SHEET.map((group) => group.id).sort();
  const itemIds = SHORTCUTS_SHEET.flatMap((group) => group.entries.map((entry) => entry.id)).sort();
  const placeholderNames = new Set(
    SHORTCUTS_SHEET.flatMap((group) => group.entries.flatMap((entry) => [...entry.chords]))
      .filter((chord) => chord.startsWith('@'))
      .map((chord) => chord.slice(1)),
  );

  assert.deepEqual(referenceGroups, groupIds);
  assert.deepEqual(referenceItems, itemIds);
  assert.deepEqual([...placeholderNames].sort(), referenceKeys);
  assert.equal(new Set(itemIds).size, itemIds.length, 'shortcut ids are unique');
  assert.equal(new Set(groupIds).size, groupIds.length, 'group ids are unique');

  for (const [code, catalog] of Object.entries(CATALOGS)) {
    const sheet = catalog.shortcutsSheet;
    assert.deepEqual(Object.keys(sheet.groups).sort(), referenceGroups, `${code} groups`);
    assert.deepEqual(Object.keys(sheet.items).sort(), referenceItems, `${code} items`);
    assert.deepEqual(Object.keys(sheet.keys).sort(), referenceKeys, `${code} keys`);
    for (const [field, value] of Object.entries({
      title: sheet.title,
      subtitle: sheet.subtitle,
      close: sheet.close,
      searchPlaceholder: sheet.searchPlaceholder,
      searchLabel: sheet.searchLabel,
      clearSearch: sheet.clearSearch,
      noResults: sheet.noResults,
    })) {
      assert.ok(value.trim(), `${code}.shortcutsSheet.${field} is not empty`);
    }
    for (const section of ['groups', 'keys', 'items'] as const) {
      for (const [id, value] of Object.entries(sheet[section])) {
        assert.ok(value.trim(), `${code}.shortcutsSheet.${section}.${id} is not empty`);
      }
    }
    if (code !== 'en') {
      for (const id of referenceItems) {
        assert.notEqual(
          sheet.items[id as keyof typeof sheet.items],
          en.shortcutsSheet.items[id as keyof typeof en.shortcutsSheet.items],
          `${code}.shortcutsSheet.items.${id} falls back to English`,
        );
      }
    }
  }
});

test('localized key names resolve through the catalog placeholders', () => {
  const keys = es.shortcutsSheet.keys as Record<ShortcutKeyName, string>;
  assert.equal(resolveShortcutChord('@space', keys), 'Espacio');
  assert.equal(resolveShortcutChord('@shiftDelete', keys), 'Shift+Supr');
  assert.equal(resolveShortcutChord('Ctrl+F', keys), 'Ctrl+F');
  const selection = localizedGroups(es).find((group) => group.id === 'selection');
  assert.ok(selection);
  assert.deepEqual(selection.entries.find((entry) => entry.id === 'moveSelection')?.chords, ['↑ / ↓ / Inicio / Fin']);
});
