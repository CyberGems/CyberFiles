import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseAst } from 'vite';
import {
  hookCallSites,
  hookEffectRegion,
  isCommentStart,
  isRegexStart,
  lastArrayArgumentStart,
  listsDependency,
  listsWholeObject,
  matchingBracket,
  messagePaths,
  slashKind,
  useCallbackRegion,
} from './hookRegion.mjs';

const root = path.resolve(import.meta.dirname, '..');

const HOOK_NAMES = new Set(['useEffect', 'useLayoutEffect', 'useMemo', 'useCallback', 'useImperativeHandle']);

function sourceFiles(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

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

test('slashKind answers one question for every slash', () => {
  // The four bugs that came from splitting this answer between two functions,
  // one case each. `isCommentStart` and `isRegexStart` now read this function,
  // so they cannot disagree.
  const cases = [
    // [source, the slash itself, expected kind]
    ['const a = total / 2;', '/', 'divide'],
    ['const b = function () { return /x/; };', '/x/', 'regex'],
    ['const c = 1 /* ( */;', '/*', 'comment'],
    ['const d = 1 // )', '//', 'comment'],
    // The slash of a closing tag is the character after `<`.
    ['const e = <div></div>;', '/div>', 'jsx'],
  ];
  for (const [source, needle, kind] of cases) {
    // `needle` must start at the slash itself, or the test asks about the wrong
    // character and every case answers `comment`.
    assert.equal(source[source.indexOf(needle)], '/', `needle must begin at a slash`);
    assert.equal(slashKind(source, source.indexOf(needle)), kind, `${needle} in ${source}`);
  }

  // The narrow predicates are the same answer, so they never disagree.
  const commented = 'const c = 1 /* ( */;';
  assert.equal(isCommentStart(commented, commented.indexOf('/*')), true);
  assert.equal(isCommentStart(cases[0][0], cases[0][0].indexOf('/')), false);
  assert.equal(isRegexStart(commented, commented.indexOf('/*')), false);
});

test('a block comment after an identifier is still a comment', () => {
  // The fourth bug from the split answer: after `1` the previous character ends
  // a value, so `/*` was read as division. The `(` inside the comment opened a
  // bracket that never closed and the hook disappeared.
  const source = 'const a = useMemo(() => 1 /* ( */, [x]);';
  assert.deepEqual(hookCallSites(source).map(site => site.hook), ['useMemo']);
});

test('a regex after a keyword does not open a bracket', () => {
  // `return /\(/` and `typeof /\(/` were read as dividing, so the escaped `\(`
  // inside the regex opened a parenthesis that never closed and the hook
  // containing it disappeared from the scan.
  const returned = [
    'const a = useEffect(() => {',
    '  if (ready) return /\\(/;',
    '  act();',
    '}, [ready]);',
  ].join('\n');
  assert.deepEqual(hookCallSites(returned).map(site => site.hook), ['useEffect']);

  const typed = [
    'const b = useEffect(() => {',
    '  if (typeof /\\(/ === "object") act();',
    '}, [ready]);',
  ].join('\n');
  assert.deepEqual(hookCallSites(typed).map(site => site.hook), ['useEffect']);
});

test('a regex with a slash in a character class stays one literal', () => {
  const source = 'const a = useMemo(() => path.split(/[/\\\\]/), [path]);';
  assert.deepEqual(hookCallSites(source).map(site => site.hook), ['useMemo']);
});

test('a comment between the hook name and its parenthesis is skipped', () => {
  // `//` and `/*` are never division. Asking the previous character answered
  // "divides" after `useMemo`, and the call was dropped.
  const block = 'const a = useMemo /* keep this */ (() => 1, [x]);';
  assert.deepEqual(hookCallSites(block).map(site => site.hook), ['useMemo']);
  const line = 'const b = useCallback // why\n  (() => 1, [x]);';
  assert.deepEqual(hookCallSites(line).map(site => site.hook), ['useCallback']);
});

test('nested template literals and their interpolations are one string', () => {
  const nested = 'const a = useMemo(() => `outer ${`inner ${n}`} tail`, [n]);';
  assert.deepEqual(hookCallSites(nested).map(site => site.hook), ['useMemo']);
  const mapped = 'const b = useMemo(() => `${items.map(i => i)}`, [items]);';
  assert.deepEqual(hookCallSites(mapped).map(site => site.hook), ['useMemo']);
});

test('a hook name in a comment or a string is not a call', () => {
  const source = [
    '// this used to be useEffect(() => {}, [])',
    "const note = 'call useMemo(() => x, [y]) here';",
    '/* a block comment mentioning useLayoutEffect(() => {}, [z]) */',
    'const real = useCallback(() => t.core.x, [t.core.x]);',
  ].join('\n');
  assert.deepEqual(hookCallSites(source).map(site => site.hook), ['useCallback']);
});

test('text after a string is still scanned', () => {
  // `skipString` returns the closing quote while `skipLineComment` returns the
  // newline, so resuming at the wrong character dropped the last line of a file
  // from the scan.
  const source = [
    'const note = "a useMemo(() => x, [y]) in a message";',
    'const real = useEffect(() => {}, [a]);',
  ].join('\n');
  assert.deepEqual(hookCallSites(source).map(site => site.hook), ['useEffect']);
});

test('a slash that divides does not swallow the closing brackets', () => {
  // FilePane.tsx divides inside a layout effect. Read as a regex, the reader
  // swallowed ` 2))` and the hook's region never closed, so the whole effect
  // disappeared from both guards.
  const source = [
    '  useLayoutEffect(() => {',
    '    const offset = Math.max(0, (viewport.clientHeight - rowStride) / 2);',
    '    scroll(offset);',
    '  }, [rowStride]);',
  ].join('\n');
  const sites = hookCallSites(source);
  assert.equal(sites.length, 1);
  assert.notEqual(sites[0].close, null);
  // The region must stop at this hook's own `)`, before the statement's `;`.
  assert.equal(source.slice(sites[0].close), ');');
});

test('a JSX closing tag is not a regex', () => {
  // `</li>` after a `(` was read as a regex. On a line holding a second `/`,
  // everything between the two was swallowed and UpdateModal.tsx lost a memo.
  const source = [
    'const rows = useMemo(() => {',
    '  return items.map(item => (<li>{item.name}</li>));',
    '}, [items]);',
  ].join('\n');
  const sites = hookCallSites(source);
  assert.equal(sites.length, 1);
  const arrayAt = lastArrayArgumentStart(source, sites[0].open + 1, sites[0].close);
  assert.notEqual(arrayAt, null);
  assert.equal(source.slice(arrayAt, arrayAt + 9), '[items]);');
});

test('a TypeScript generic does not hide the call', () => {
  // `useMemo<Record<string, string>>(...)` was invisible to a `useMemo(` search;
  // five real hooks in App.tsx and friends were skipped that way.
  const source = [
    '  const labels = useMemo<Record<string, string>>(() => ({ a: t.a }), [t]);',
  ].join('\n');
  const sites = hookCallSites(source);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].hook, 'useMemo');
  const arrayAt = lastArrayArgumentStart(source, sites[0].open + 1, sites[0].close);
  assert.equal(source.slice(arrayAt, arrayAt + 3), '[t]');
});

test('a trailing comma after the array still reads the array', () => {
  // The shape Sidebar.tsx uses. The last top-level comma sits after the array,
  // so a naive reader pointed at the closing `)` and returned null.
  const source = [
    '  const letters = React.useMemo(',
    '    () => new Set(drives.map(drive => normalizeDriveLetter(drive.letter))),',
    '    [drives],',
    '  );',
  ].join('\n');
  const sites = hookCallSites(source);
  assert.equal(sites.length, 1);
  const arrayAt = lastArrayArgumentStart(source, sites[0].open + 1, sites[0].close);
  assert.notEqual(arrayAt, null);
  assert.equal(source.slice(arrayAt, arrayAt + 8), '[drives]');
});

test('hookCallSites agrees with the AST site by site, not only in total', () => {
  // The totals were equal once while the two sides still disagreed: a lost hook
  // and a duplicated one cancel out. Comparing line numbers catches that. Both
  // numbers were also wrong for a while (539 against 521), which is why this
  // pins positions per file rather than one sum.
  const files = sourceFiles(path.join(root, 'src'));
  const mismatches = [];
  let compared = 0;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!/use(Effect|LayoutEffect|Memo|Callback|ImperativeHandle)/.test(source)) continue;
    const relative = path.relative(root, file).split(path.sep).join('/');
    const ast = parseAst(source, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' });

    const astLines = [];
    const visit = node => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (node.type === 'CallExpression' && node.arguments[1]?.type === 'ArrayExpression') {
        const name = node.callee.type === 'Identifier'
          ? node.callee.name
          : node.callee.type === 'MemberExpression' ? node.callee.property?.name : null;
        if (HOOK_NAMES.has(name)) astLines.push(source.slice(0, node.start).split('\n').length);
      }
      for (const key of Object.keys(node)) {
        if (key === 'type' || key === 'parent') continue;
        visit(node[key]);
      }
    };
    visit(ast);

    const scanLines = hookCallSites(source)
      .filter(site => lastArrayArgumentStart(source, site.open + 1, site.close) !== null)
      .map(site => site.line);

    compared += astLines.length;
    const missing = astLines.filter(line => !scanLines.includes(line));
    const extra = scanLines.filter(line => !astLines.includes(line));
    if (missing.length || extra.length) {
      mismatches.push(`${relative}: AST has ${missing.join(',') || '-'}, scanner has ${extra.join(',') || '-'}`);
    }
  }
  assert.ok(compared > 500, `expected the real tree, compared ${compared} sites`);
  assert.deepEqual(mismatches, []);
});
