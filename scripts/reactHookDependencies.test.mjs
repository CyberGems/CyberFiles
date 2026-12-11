import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseAst } from 'vite';
import { covers, dependencyFindings, freeReferences, patternNames } from './reactHookDependencies.mjs';

const root = path.resolve(import.meta.dirname, '..');

const parse = (text, options) => parseAst(text, {
  lang: options.file.endsWith('.tsx') ? 'tsx' : 'ts',
});

/** Dependency findings for the first component in a snippet. */
function findings(source, file = 'sample.tsx') {
  const ast = parse(source, { file });
  const component = ast.body.find(node => node.type === 'FunctionDeclaration')
    ?? ast.body.find(node => node.type === 'VariableDeclaration')?.declarations[0]?.init;
  return dependencyFindings(component, source);
}

function missing(source) {
  const found = findings(source);
  assert.equal(found.length, 1, `expected one finding, got ${found.length}`);
  return found[0].missing;
}

test('patternNames reads destructuring, arrays, defaults and rest', () => {
  const ast = parse('({ a, b: c, ...rest }: P) => 1;', { file: 'a.ts' });
  assert.deepEqual(patternNames(ast.body[0].expression.params[0]).sort(), ['a', 'c', 'rest']);

  const array = parse('([x, , y = 1]: P) => 1;', { file: 'a.ts' });
  assert.deepEqual(patternNames(array.body[0].expression.params[0]).sort(), ['x', 'y']);
});

test('freeReferences ignores locals, loop variables and shadowed names', () => {
  const source = [
    'function C({ prop }: P) {',
    '  useEffect(() => {',
    '    const local = prop + 1;',
    '    for (const drive of drives) { use(drive); }',
    '    const inner = (prop2: number) => prop2 + local;',
    '    try { risky(); } catch (error) { log(error); }',
    '  }, []);',
    '  return <div />;',
    '}',
  ].join('\n');
  const ast = parse(source, { file: 'a.tsx' });
  const callback = ast.body[0].body.body[0].expression.arguments[0];
  const roots = new Set(freeReferences(callback, source).map(ref => ref.root));
  // The outer bindings the callback reads. `use` is included because it is a
  // free identifier in this fixture, not a local: the check does not know which
  // globals exist, and the CLI drops anything not declared in the component.
  assert.deepEqual([...roots].sort(), ['drives', 'log', 'prop', 'risky', 'use']);
});

test('a member expression contributes its root, not the property name', () => {
  const source = 'function C() { useEffect(() => { console.log(stack.top, obj?.deep?.value); }, []); return <div />; }';
  const ast = parse(source, { file: 'a.tsx' });
  const callback = ast.body[0].body.body[0].expression.arguments[0];
  const refs = freeReferences(callback, source);
  const roots = refs.map(ref => ref.root);
  assert.ok(roots.includes('stack'));
  // `top` is a property name, never a variable.
  assert.equal(roots.includes('top'), false);
  assert.ok(refs.some(ref => ref.chain === 'obj.deep.value'));
});

test('a dependency covers the whole value or any path into it', () => {
  assert.equal(covers('t', { root: 't', chain: 't.sidebar.desktop' }), true);
  assert.equal(covers('t.sidebar', { root: 't', chain: 't.sidebar.desktop' }), true);
  assert.equal(covers('t.sidebar.desktop', { root: 't', chain: 't.sidebar.desktop' }), true);
  // Any path into the value keeps the callback as fresh as the whole value
  // would; this check does not ask for a wider path than the author chose.
  assert.equal(covers('t.sidebar', { root: 't', chain: 't.core.conflict' }), true);
  assert.equal(covers('other', { root: 't', chain: 't' }), false);
  assert.equal(covers('other.deep', { root: 't', chain: 't' }), false);
});

test('a state value read by the callback and absent from the array is reported', () => {
  const source = [
    'function C({ isOpen }: P) {',
    '  const [query, setQuery] = useState("");',
    '  useEffect(() => {',
    '    if (isOpen) {',
    '      search(query);',
    '    }',
    '  }, [isOpen]);',
    '  return <div />;',
    '}',
  ].join('\n');
  // Only `query` is reported: `search` is not declared in the component, so it
  // is a module-level import and listing it would be pointless.
  assert.deepEqual(missing(source), ['query']);
});

test('a setter or a ref is not reported', () => {
  const source = [
    'function C() {',
    '  const [value, setValue] = useState(0);',
    '  const ref = useRef<HTMLDivElement>(null);',
    '  const handler = useCallback(() => setValue(value + 1), [value]);',
    '  useEffect(() => {',
    '    setValue(1);',
    '    ref.current?.focus();',
    '    handler();',
    '  }, []);',
    '  return <div />;',
    '}',
  ].join('\n');
  // `value` is read in the useCallback, whose array lists it; nothing else is missing.
  assert.deepEqual(findings(source), []);
});

test('a narrow dependency path covers the value it comes from', () => {
  // This app lists `t.closeWindow.closeFailed` on purpose: it keeps the
  // callback stable until that one message changes. It must not report `t`.
  const source = [
    'function C() {',
    '  const { t } = useLanguage();',
    '  const close = useCallback(() => toast(t.closeWindow.closeFailed), [toast, t.closeWindow.closeFailed]);',
    '  return <div />;',
    '}',
  ].join('\n');
  assert.deepEqual(findings(source), []);
});

test('t and language travel together', () => {
  // Both come out of the same hook, so listing either keeps the other fresh.
  const source = [
    'function C() {',
    '  const { t, language } = useLanguage();',
    '  const go = useCallback(() => setTrayLanguage(language, t.core.conflict), [language]);',
    '  return <div />;',
    '}',
  ].join('\n');
  assert.deepEqual(findings(source), []);
});

test('a hook with no array cannot go stale', () => {
  const source = [
    'function C() {',
    '  const [query] = useState("");',
    '  useEffect(() => {',
    '    search(query);',
    '  });',
    '  return <div />;',
    '}',
  ].join('\n');
  assert.deepEqual(findings(source), []);
});

test('a bare component body reads its own props and is reported once per hook', () => {
  const source = [
    'function C({ a, b }: P) {',
    '  useMemo(() => a + b, [a]);',
    '  useLayoutEffect(() => a + b, [b]);',
    '  return <div />;',
    '}',
  ].join('\n');
  const found = findings(source);
  assert.equal(found.length, 2);
  assert.deepEqual(found.map(item => item.missing), [['b'], ['a']]);
  assert.deepEqual(found.map(item => item.hook), ['useMemo', 'useLayoutEffect']);
});

test('the report mode never fails the build', () => {
  // The check exists to be read, not to gate: fixing a stale closure changes
  // when an effect runs, which is behavior. `--strict` is there for a future
  // round, once the known sites are fixed.
  const output = execFileSync(process.execPath, [path.join(root, 'scripts/check-hook-dependencies.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.match(output, /^\s*check-hook-dependencies: \d+ of \d+ dependency arrays/m);
});

test('the real findings are exactly the known sites', () => {
  // Pinned so the list cannot grow silently: a new stale closure shows up as a
  // diff here, and a fixed one has to be removed from this list.
  //
  // Two kinds live in it:
  // - `state`/`props`: the callback reads a value that changes and is absent
  //   from the array. These are the genuine stale closures.
  // - `derived`: a local computed from other values, read inside the hook. The
  //   fix is to list its inputs; reported here so the site stays visible.
  const KNOWN = [
    { file: 'src/App.tsx', line: 2486, kind: 'state', missing: ['initialSessionSnapshot'] },
    {
      file: 'src/App.tsx',
      line: 2501,
      kind: 'state',
      missing: ['activeLeftTabIndex', 'activePane', 'activeRightTabIndex', 'currentSessionSnapshot', 'leftTabs', 'rightTabs'],
    },
    { file: 'src/App.tsx', line: 3807, kind: 'derived', missing: ['childrenByParent'] },
    { file: 'src/App.tsx', line: 4811, kind: 'state', missing: ['t'] },
    { file: 'src/App.tsx', line: 4826, kind: 'state', missing: ['t'] },
    {
      file: 'src/App.tsx',
      line: 7628,
      kind: 'state',
      missing: ['activeTabIndex', 'pendingMapNetworkDrive', 'pendingNetworkAuth'],
    },
    { file: 'src/components/FilePane.tsx', line: 2247, kind: 'derived', missing: ['focusedVirtualOffset', 'rowStride'] },
    { file: 'src/components/FilePane.tsx', line: 2842, kind: 'derived', missing: ['isNetworkLocation', 'isRecentLocation'] },
    { file: 'src/components/FindFilesModal.tsx', line: 233, kind: 'state', missing: ['isRealFolder', 'query'] },
  ];

  const files = [];
  const walk = directory => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) files.push(full);
    }
  };
  walk(path.join(root, 'src'));

  const actual = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!/use(Effect|LayoutEffect|Memo|Callback|ImperativeHandle)/.test(source)) continue;
    const relative = path.relative(root, file).split(path.sep).join('/');
    const ast = parseAst(source, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' });
    for (const component of findComponents(ast)) {
      for (const finding of dependencyFindings(component, source)) {
        actual.push({ file: relative, line: finding.line, missing: finding.missing });
      }
    }
  }

  assert.deepEqual(
    actual.map(({ file, line, missing: list }) => ({ file, line, missing: list })),
    KNOWN.map(({ file, line, missing: list }) => ({ file, line, missing: list })),
    'the known stale-closure sites changed; update the list and the docs',
  );
  // State findings are the ones that can actually misbehave.
  assert.equal(KNOWN.filter(site => site.kind === 'state').length, 6);
});

/** Components in a file: functions whose body produces JSX. */
function findComponents(ast) {
  const found = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      let jsx = false;
      const scan = current => {
        if (jsx || !current || typeof current !== 'object') return;
        if (Array.isArray(current)) {
          current.forEach(scan);
          return;
        }
        if (current.type === 'JSXElement' || current.type === 'JSXFragment') {
          jsx = true;
          return;
        }
        for (const key of Object.keys(current)) {
          if (key === 'type' || key === 'parent') continue;
          scan(current[key]);
        }
      };
      scan(node.body);
      if (jsx) found.push(node);
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'parent') continue;
      visit(node[key]);
    }
  };
  visit(ast);
  return found;
}
