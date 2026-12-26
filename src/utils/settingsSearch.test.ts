import assert from 'node:assert/strict';
import test from 'node:test';
import {
  leafSearchUnits,
  matchesSettingsSearch,
  normalizeSettingsSearch,
  settingsSearchTokens,
} from './settingsSearch';

test('strips accents and keeps chord punctuation attached', () => {
  assert.equal(normalizeSettingsSearch('  Búsqueda  '), 'busqueda');
  assert.deepEqual(settingsSearchTokens('Win+E'), ['win+e']);
  assert.deepEqual(settingsSearchTokens('Ctrl + F'), ['ctrl+f']);
});

test('a chord query matches only the real chord', () => {
  const winE = settingsSearchTokens('Win+E');
  assert.equal(matchesSettingsSearch(normalizeSettingsSearch('Open CyberFiles when pressing Win+E'), winE), true);
  assert.equal(matchesSettingsSearch(normalizeSettingsSearch('When closing file search (Ctrl+F)'), winE), false);

  const ctrlF = settingsSearchTokens('Ctrl+F');
  assert.equal(matchesSettingsSearch(normalizeSettingsSearch('When closing file search (Ctrl+F)'), ctrlF), true);
  assert.equal(matchesSettingsSearch(normalizeSettingsSearch('Show new tab button Ctrl+T'), ctrlF), false);
});

test('keeps only leaf units when group wrappers are nested', () => {
  const leaf = { name: 'leaf', contains: () => false };
  const outer = { name: 'outer', contains: (other: { name: string }) => other.name === 'leaf' || other.name === 'nested' };
  const nested = { name: 'nested', contains: () => false };
  assert.deepEqual(leafSearchUnits([outer, leaf, nested]).map(unit => unit.name), ['leaf', 'nested']);
});
