import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  hookCallSites,
  hookEffectRegion,
  listsDependency,
  listsWholeObject,
  matchingBracket,
  messagePaths,
  useCallbackRegion,
} from './hookRegion.mjs';

const root = path.resolve(import.meta.dirname, '..');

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

test('a regex literal does not open a comment', () => {
  // `split(/\\|\//)` appears twice in App.tsx. Read as a comment, the `/` at the
  // end of the line toppled the bracket balance of the `catch` that followed.
  const source = [
    '  const a = useCallback(() => {',
    '    try {',
    '      name = path.split(/\\\\|\\//).filter(Boolean).pop() || path;',
    '    } catch (error) {',
    '      log(error);',
    '    }',
    '  }, [path]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'a');
  assert.notEqual(parts, null);
  assert.equal(parts.deps, '[path]');
});

test('a comment on its own line is a comment, not a regex', () => {
  // The previous line ends in `are`, and looking across the newline read it as
  // a divisor: `// indexed by the canonical path` became a regex that swallowed
  // the code after it.
  const source = [
    '  const a = useCallback(() => {',
    '    // children are',
    '    // indexed by the canonical path',
    '    act(1);',
    '  }, [act]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'a');
  assert.notEqual(parts, null);
  assert.equal(parts.deps, '[act]');
});

test('the same hook name is read for both useCallback and useMemo', () => {
  const source = [
    '  const labels = useMemo(() => {',
    '    return [t.sidebar.thisPc];',
    '  }, [t.sidebar.thisPc]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'labels');
  assert.notEqual(parts, null);
  assert.equal(parts.deps, '[t.sidebar.thisPc]');
});

test('a React-prefixed hook is the same hook', () => {
  // FilePane.tsx writes 23 calls as `React.useMemo`/`React.useCallback`, one of
  // them reading t.*. A reader that only knew the bare name skipped it silently.
  const source = [
    '  const grouped = React.useCallback((item: FileItem) => {',
    '    return t.pane.groups.folders;',
    '  }, [t]);',
  ].join('\n');
  const parts = useCallbackRegion(source, 'grouped');
  assert.notEqual(parts, null);
  assert.equal(parts.deps, '[t]');
  assert.equal(messagePaths(parts.body).has('t.pane.groups.folders'), true);
});

test('every hook with an array in App.tsx is found by the reader', () => {
  // Fixtures cover the shapes this reader broke on once. The real file is the
  // only place that proves they are all covered together: a shape nobody wrote
  // a fixture for shows up here as a null region.
  const appSource = readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const declarations = [];
  for (const match of appSource.matchAll(/const ([A-Za-z_$][\w$]*) = use(?:Callback|Memo)\(/g)) {
    declarations.push(match[1]);
  }
  assert.ok(declarations.length > 100, `expected many hooks, got ${declarations.length}`);

  const unresolved = declarations.filter(name => {
    const region = useCallbackRegion(appSource, name);
    if (region !== null) return false;
    // No array is legal: `useCallback(() => {}, )` is a compile error, but a
    // hook with no second argument has no array to read and is fine.
    const at = appSource.indexOf(`const ${name} = use`);
    const callOpen = appSource.indexOf('(', at);
    const callClose = matchingBracket(appSource, callOpen);
    return callClose !== null && appSource.slice(callOpen, callClose).includes(', [');
  });
  assert.deepEqual(unresolved, [], 'the reader must find every hook that has an array');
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

test('listsWholeObject accepts the catalog itself, never one of its messages', () => {
  // FilePane lists `t` next to `tab.groupBy`, and `t` is rebuilt per language.
  assert.equal(listsWholeObject('[tab.groupBy, t]', 't'), true);
  assert.equal(listsWholeObject('[t]', 't'), true);
  // A single message is not the whole catalog.
  assert.equal(listsWholeObject('[t.about.copyFailed]', 't'), false);
  // The tail of a longer identifier is not the object.
  assert.equal(listsWholeObject('[actions.t]', 't'), false);
  // A call expression is not the object either: `memo(t)` is not `t`.
  assert.equal(listsWholeObject('[memo(t)]', 't'), false);
});

test('hookCallSites finds inline and qualified calls, not only declarations', () => {
  const source = [
    '  const named = useCallback(() => {}, [a]);',
    '  const { first, second } = useMemo(() => [a, b], [a, b]);',
    '  const inline = <Child render={useCallback(() => {}, [c])} />;',
    '  const prefixed = React.useLayoutEffect(() => {}, [d]);',
    '  useEffect(() => {}, []);',
    '  useMyCallback(() => {});',
  ].join('\n');
  const calls = hookCallSites(source).map(site => site.hook).sort();
  // `useMyCallback` is a different hook and is not read.
  assert.deepEqual(calls, ['useCallback', 'useCallback', 'useEffect', 'useLayoutEffect', 'useMemo']);
});

test('hookCallSites skips a call with an unbalanced body', () => {
  const calls = hookCallSites('useCallback(() => { if (x) {');
  assert.deepEqual(calls, []);
});
