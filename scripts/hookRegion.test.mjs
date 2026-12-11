import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hookEffectRegion,
  listsDependency,
  matchingBracket,
  messagePaths,
  useCallbackRegion,
} from './hookRegion.mjs';

test('an expression-bodied callback reads its own array, not the next one', () => {
  // The defect this module exists for: `a` closes with `], [` and never
  // produces `}, [`, so a forward search lands on `b`'s array.
  const source = [
    '  const a = useCallback((file: FileItem) => (() => {',
    "    showToast(t.core.navigateTo.replace('{name}', file.name));",
    '  })(), [activePane]);',
    '',
    '  const b = useCallback(() => {',
    '    showToast(t.core.navigateTo);',
    '  }, [t.core.navigateTo]);',
  ].join('\n');

  const parts = useCallbackRegion(source, 'a');
  assert.notEqual(parts, null);
  assert.equal(parts.deps.includes('t.core.navigateTo'), false, 'a must not borrow the array from b');
  assert.equal(parts.deps, '[activePane]');
  assert.equal(listsDependency(parts.deps, 'activePane'), true);
});

test('a block-bodied callback reads its own array', () => {
  const source = [
    '  const a = useCallback((x: number) => {',
    '    if (x) return;',
    '    showToast(t.core.previewing);',
    '  }, [x, t.core.previewing]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'a');
  assert.equal(parts.deps, '[x, t.core.previewing]');
  assert.equal(messagePaths(parts.body).has('t.core.previewing'), true);
});

test('a callback with no array is null, not the next callback array', () => {
  const source = [
    '  const a = useCallback((x: number) => {',
    '    use(x);',
    '  });',
    '',
    '  const b = useCallback(() => {}, [t.core.x]);',
  ].join('\n');
  assert.equal(useCallbackRegion(source, 'a'), null);
});

test('a missing declaration is null', () => {
  assert.equal(useCallbackRegion('const other = 1;', 'a'), null);
});

test('an array inside the callback body does not count as the dependency array', () => {
  const source = [
    '  const a = useCallback(() => {',
    '    for (const item of [1, 2, 3]) use(item);',
    '  }, [use]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'a');
  assert.equal(parts.deps, '[use]');
});

test('brackets inside a string do not close the call', () => {
  const source = [
    '  const a = useCallback(() => {',
    '    showToast(") not a bracket");',
    '  }, [showToast]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'a');
  assert.equal(parts.deps, '[showToast]');
});

test('an apostrophe in a comment does not open a string', () => {
  // `don't` in a comment inside the keyboard handler once swallowed the rest
  // of the file, and every bracket after it balanced against nothing.
  const source = [
    '// The handler',
    'useEffect(() => {',
    "  // If typing inside an input, don't hijack keys",
    '  if (ready) {',
    '    act("done");',
    '  }',
    '}, [ready]);',
    '',
    '// Next block',
  ].join('\n');
  const region = hookEffectRegion(source, '// The handler', '// Next block');
  assert.notEqual(region, null);
  assert.equal(region.deps, '[ready]');
});

test('a block comment does not close the call', () => {
  const source = [
    '// The handler',
    'useEffect(() => {',
    '  /* a ) paren, and a [ bracket */',
    '  act(1);',
    '}, [act]);',
    '',
    '// Next block',
  ].join('\n');
  const region = hookEffectRegion(source, '// The handler', '// Next block');
  assert.notEqual(region, null);
  assert.equal(region.deps, '[act]');
});

test('matchingBracket balances nested pairs and returns the closer', () => {
  const source = 'f(a, [b, {c: (d)}], e)';
  assert.equal(matchingBracket(source, 1), source.length - 1);
  // `[b, {c: (d)}]` opens at 5 and closes at 17.
  assert.equal(matchingBracket(source, 5), 17);
  // An unbalanced input is null rather than a guess.
  assert.equal(matchingBracket('(a', 0), null);
});

test('messagePaths stops at a method call and reports the property path', () => {
  const paths = messagePaths("showToast(t.core.navigateTo.replace('{name}', x)); toast(t.sidebar.thisPc);");
  assert.deepEqual([...paths].sort(), ['t.core.navigateTo', 't.sidebar.thisPc']);
});

test('listsDependency matches an entry, not a longer path', () => {
  assert.equal(listsDependency('[a, b]', 'a'), true);
  assert.equal(listsDependency('[t.core.a]', 't.core.a'), true);
  // A longer entry does not list its prefix: `t.core.a` is not `t.core`, and
  // the check must not accept a path that only starts the same.
  assert.equal(listsDependency('[t.core.a]', 't.core.a.b'), false);
  assert.equal(listsDependency('[t.core]', 't.core.a'), false);
  assert.equal(listsDependency('[other.a]', 'a'), false);
  // A path whose last segment is a prefix of a longer entry is still listed:
  // `t.core` covers `t.core.a`, which is the narrower-path rule.
  assert.equal(listsDependency('[t.core.a]', 't.core'), true);
  // Regex metacharacters in a path are literal.
  assert.equal(listsDependency('[a.b]', 'a.b'), true);
});
