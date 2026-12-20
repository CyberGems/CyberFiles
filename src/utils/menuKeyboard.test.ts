import assert from 'node:assert/strict';
import test from 'node:test';
import { isMenuNavigationKey, nextMenuIndex } from './menuKeyboard';

test('the arrows wrap around the menu in both directions', () => {
  assert.equal(nextMenuIndex(0, 4, 'ArrowDown'), 1);
  assert.equal(nextMenuIndex(3, 4, 'ArrowDown'), 0);
  assert.equal(nextMenuIndex(0, 4, 'ArrowUp'), 3);
  assert.equal(nextMenuIndex(2, 4, 'ArrowUp'), 1);
});

test('with nothing focused the first press lands on an edge item', () => {
  assert.equal(nextMenuIndex(-1, 4, 'ArrowDown'), 0);
  assert.equal(nextMenuIndex(-1, 4, 'ArrowUp'), 3);
});

test('Home and End jump to the edges regardless of the current item', () => {
  assert.equal(nextMenuIndex(2, 4, 'Home'), 0);
  assert.equal(nextMenuIndex(0, 4, 'End'), 3);
});

test('an empty menu has no target', () => {
  assert.equal(nextMenuIndex(-1, 0, 'ArrowDown'), -1);
  assert.equal(nextMenuIndex(0, 0, 'End'), -1);
});

test('only the four navigation keys are claimed', () => {
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) assert.equal(isMenuNavigationKey(key), true);
  for (const key of ['Enter', 'Escape', 'a', 'Tab']) assert.equal(isMenuNavigationKey(key), false);
});
