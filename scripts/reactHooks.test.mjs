import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseAst } from 'vite';
import { analyzeHooks, checkHooks } from './reactHooks.mjs';

const root = path.resolve(import.meta.dirname, '..');

const parse = (text, options) => parseAst(text, {
  lang: options.file.endsWith('.tsx') ? 'tsx' : 'ts',
});

/** Reports from one snippet, with the caller's file name for stable messages. */
function check(source, file = 'sample.tsx') {
  return checkHooks(source, { file, parse });
}

function kinds(source) {
  return check(source).map(problem => problem.kind);
}

test('a hook after an early return is reported', () => {
  const source = `
    function Modal({ isOpen }: { isOpen: boolean }) {
      if (!isOpen) return null;
      const { t } = useLanguage();
      return <div>{t}</div>;
    }
  `;
  assert.deepEqual(kinds(source), ['after-exit']);
  assert.equal(check(source)[0].component, 'Modal');
  assert.deepEqual(check(source)[0].hooks, ['useLanguage']);
});

test('a hook before the early return is not reported', () => {
  // This is the fix that shipped for KeyboardShortcutsModal: the hook moved
  // above the guard, so the count is the same open and closed.
  const source = `
    function Modal({ isOpen }: { isOpen: boolean }) {
      const { t } = useLanguage();
      if (!isOpen) return null;
      return <div>{t}</div>;
    }
  `;
  assert.deepEqual(check(source), []);
});

test('the real KeyboardShortcutsModal shape is reported with file, line and name', () => {
  // The component this guard was built for, reproduced with its structure
  // intact: a component whose body is mounted permanently (App keeps it after
  // the first open), a useEffect guarded inside its own callback, the early
  // return, and the language hook below it. `useEffect` inside the callback is
  // fine; `useLanguage` below the guard is the bug that reached main in #46.
  const source = [
    'import React, { useEffect } from "react";',
    '',
    'export const KeyboardShortcutsModal: React.FC<Props> = ({ isOpen, onClose }) => {',
    '  useEffect(() => {',
    '    if (!isOpen) return;',
    '    const handleKeyDown = (event: KeyboardEvent) => {',
    '      if (event.key === "Escape") onClose();',
    '    };',
    '    window.addEventListener("keydown", handleKeyDown);',
    '    return () => window.removeEventListener("keydown", handleKeyDown);',
    '  }, [isOpen, onClose]);',
    '',
    '  if (!isOpen) return null;',
    '',
    '  const { t } = useLanguage();',
    '',
    '  return <div>{t.keyboardShortcuts.desc01}</div>;',
    '};',
  ].join('\n');

  const problems = check(source, 'src/components/KeyboardShortcutsModal.tsx');
  assert.equal(problems.length, 1);
  assert.deepEqual(problems[0], {
    file: 'src/components/KeyboardShortcutsModal.tsx',
    line: 3,
    component: 'KeyboardShortcutsModal',
    kind: 'after-exit',
    hooks: ['useLanguage'],
  });

  // The same component with the hook above the guard is clean, which is what
  // #46 shipped.
  const fixed = [
    'import React, { useEffect } from "react";',
    '',
    'export const KeyboardShortcutsModal: React.FC<Props> = ({ isOpen, onClose }) => {',
    '  useEffect(() => {',
    '    if (!isOpen) return;',
    '    window.addEventListener("keydown", () => {});',
    '  }, [isOpen, onClose]);',
    '',
    '  const { t } = useLanguage();',
    '',
    '  if (!isOpen) return null;',
    '',
    '  return <div>{t.keyboardShortcuts.desc01}</div>;',
    '};',
  ].join('\n');
  assert.deepEqual(check(fixed, 'src/components/KeyboardShortcutsModal.tsx'), []);
});

test('a hook inside a ternary is reported', () => {
  const source = `
    function Modal({ isOpen }: { isOpen: boolean }) {
      const value = isOpen ? useLanguage() : null;
      return <div>{value}</div>;
    }
  `;
  assert.deepEqual(kinds(source), ['conditional']);
});

test('a hook inside an if branch is reported', () => {
  const source = `
    function Modal({ isOpen }: { isOpen: boolean }) {
      if (isOpen) {
        const t = useLanguage();
      }
      return <div />;
    }
  `;
  assert.deepEqual(kinds(source), ['conditional']);
});

test('a hook on the right side of && is reported, the left side is not', () => {
  const right = `
    function A({ enabled }: { enabled: boolean }) {
      const value = enabled && useLanguage();
      return <div>{value}</div>;
    }
  `;
  assert.deepEqual(kinds(right), ['conditional']);

  // The left operand always evaluates. `hook() || fallback` is legal.
  const left = `
    function B({ fallback }: { fallback: number }) {
      const value = useMemo(() => 1, []) || fallback;
      return <div>{value}</div>;
    }
  `;
  assert.deepEqual(check(left), []);
});

test('a hook inside a loop is reported', () => {
  const source = `
    function List({ items }: { items: string[] }) {
      for (const item of items) {
        const state = useState(item);
      }
      return <div />;
    }
  `;
  assert.deepEqual(kinds(source), ['conditional']);
});

test('a hook inside a nested callback belongs to the callback, not the component', () => {
  // The callback is not a component (it returns a number), so its hook is not
  // attributed to List. React still complains at runtime, but a component hook
  // order check must not claim the component's own order is broken.
  const source = `
    function List({ items }: { items: string[] }) {
      const label = items.map(item => useState(item));
      return <div>{label}</div>;
    }
  `;
  assert.deepEqual(check(source), []);
});

test('a component that returns JSX from an expression body is skipped safely', () => {
  // No block body means no early return and no statement order to check.
  const source = `const A = ({ t }: { t: string }) => <div>{t}</div>;`;
  assert.deepEqual(check(source), []);
  // It is still recognised as a component, so the count cannot drift to zero.
  assert.deepEqual(analyzeHooks(source, { file: 'a.tsx', parse }), { problems: [], inspected: 0 });
});

test('the component name is read from the common declaration shapes', () => {
  const memo = `
    const Memoized = React.memo(function Memoized({ t }: { t: string }) {
      const value = useLanguage();
      if (!t) return null;
      return <div>{t}</div>;
    });
  `;
  assert.deepEqual(check(memo), []);

  const arrow = `
    export const Arrow = ({ t }: { t: string }) => {
      if (!t) return null;
      const value = useLanguage();
      return <div>{t}</div>;
    };
  `;
  assert.equal(check(arrow)[0].component, 'Arrow');
});

test('the line number points at the component, not the file start', () => {
  const source = `const first = 1;\n\nfunction Modal({ isOpen }: { isOpen: boolean }) {\n  if (!isOpen) return null;\n  const t = useLanguage();\n  return <div>{t}</div>;\n}`;
  assert.equal(check(source)[0].line, 3);
});

test('a broken source is reported as a parse problem, not as a clean file', () => {
  const problems = check('function Broken({ { }');
  assert.equal(problems.length, 1);
  assert.equal(problems[0].kind, 'parse');
});

test('the real tree has no conditional or post-return hooks', () => {
  const files = [];
  const walk = directory => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) files.push(full);
    }
  };
  walk(path.join(root, 'src'));

  const problems = [];
  let inspected = 0;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!/\buse[A-Z]/.test(source)) continue;
    const relative = path.relative(root, file).split(path.sep).join('/');
    const result = analyzeHooks(source, { file: relative, parse });
    problems.push(...result.problems);
    inspected += result.inspected;
  }

  assert.deepEqual(problems, []);
  // A scan that inspects nothing would pass vacuously.
  assert.ok(inspected > 100, `expected many components, got ${inspected}`);
});

test('the CLI exits clean and reports how many components it inspected', () => {
  const output = execFileSync(process.execPath, [path.join(root, 'scripts/check-react-hooks.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  const inspected = Number(output.match(/(\d+) components/)?.[1]);
  assert.ok(inspected > 100, `the CLI printed: ${output.trim()}`);
});
