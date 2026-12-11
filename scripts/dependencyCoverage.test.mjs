import assert from 'node:assert/strict';
import test from 'node:test';
import { coversReference, listsMessage, listsPath, listsWholeObject, SAME_SOURCE } from './dependencyCoverage.mjs';

test('listsPath matches an entry, a narrower path, or a call that wraps it', () => {
  assert.equal(listsPath('[a, b]', 'a'), true);
  assert.equal(listsPath('[t.core.a]', 't.core.a'), true);
  // A narrower entry covers the value it comes from.
  assert.equal(listsPath('[t.core.a.b]', 't.core.a'), true);
  // The reverse is not true: a wider entry is not a path into the value.
  assert.equal(listsPath('[t.core]', 't.core.a'), false);
  // A property tail is not the value.
  assert.equal(listsPath('[other.a]', 'a'), false);
  // Regex metacharacters in a path are literal.
  assert.equal(listsPath('[a.b]', 'a.b'), true);
});

test('listsPath accepts a call that wraps the value on purpose', () => {
  // The app keys an effect on JSON.stringify(snapshot): it re-runs when the
  // contents change, not when a useMemo hands back a fresh identical object.
  assert.equal(listsPath('[JSON.stringify(snapshot)]', 'snapshot'), true);
  // A call about a different value does not cover it.
  assert.equal(listsPath('[JSON.stringify(other)]', 'snapshot'), false);
});

test('listsWholeObject accepts the catalog itself, never one of its messages', () => {
  assert.equal(listsWholeObject('[tab.groupBy, t]', 't'), true);
  assert.equal(listsWholeObject('[t]', 't'), true);
  // A single message is not the whole catalog.
  assert.equal(listsWholeObject('[t.about.copyFailed]', 't'), false);
  // The tail of a longer identifier is not the object.
  assert.equal(listsWholeObject('[actions.t]', 't'), false);
  // A call expression is not the object either: `memo(t)` is not `t`.
  assert.equal(listsWholeObject('[memo(t)]', 't'), false);
});

test('listsMessage accepts exactly three forms and no others', () => {
  // The message itself.
  assert.equal(listsMessage('[t.core.navigateTo]', 't.core.navigateTo'), true);
  // language comes back from useLanguage() next to t.
  assert.equal(listsMessage('[language]', 't.core.navigateTo'), true);
  // The whole catalog is rebuilt per language.
  assert.equal(listsMessage('[tab.groupBy, t]', 't.core.navigateTo'), true);
  // A sibling message never covers this one.
  assert.equal(listsMessage('[t.core.otherMessage]', 't.core.navigateTo'), false);
  // A parent object does not either: the array must name the message.
  assert.equal(listsMessage('[t.core]', 't.core.navigateTo'), false);
  // Nor does an unrelated entry.
  assert.equal(listsMessage('[actions.t.core.navigateTo]', 't.core.navigateTo'), false);
});

test('coversReference asks the same question about a root', () => {
  assert.equal(coversReference('t', { root: 't', chain: 't.sidebar.desktop' }), true);
  // The AST guard accepts any entry under the tree, because it asks whether
  // the value is listed at all, not whether this exact message is.
  assert.equal(coversReference('t.sidebar', { root: 't', chain: 't.core.conflict' }), true);
  assert.equal(coversReference('other', { root: 't', chain: 't' }), false);
  assert.equal(coversReference('other.deep', { root: 't', chain: 't' }), false);
  assert.equal(coversReference('JSON.stringify(snapshot)', { root: 'snapshot', chain: 'snapshot' }), true);
});

test('t and language travel together', () => {
  assert.deepEqual(SAME_SOURCE, [['t', 'language']]);
});
