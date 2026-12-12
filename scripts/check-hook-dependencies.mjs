#!/usr/bin/env node
/**
 * Fails when a hook reads a value its dependency array omits.
 *
 * A reduced `exhaustive-deps`: it reports a callback that reads a component
 * value absent from the array. The rules are in `reactHookDependencies.mjs`;
 * this file is the CLI, and it is a ratchet.
 *
 * `DEPENDENCY_EXCEPTIONS` is the current baseline, one boot-only effect that
 * reads the snapshot the first render restored on purpose. A new finding fails
 * the check; fixing one requires deleting its entry here. That is how the list
 * shrank from nine to one without ever going quiet on a new one.
 *
 * Usage: node scripts/check-hook-dependencies.mjs
 *        node scripts/check-hook-dependencies.mjs --list   (print everything)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { DEPENDENCY_HOOKS, dependencyFindings, hookName } from './reactHookDependencies.mjs';

/**
 * Known, deliberate sites. Each entry needs a reason, and a test pins the set.
 *
 * The other eight findings that existed when this check landed were fixed: the
 * two `t` callbacks, the keyboard handler, the recovery snapshot writer and the
 * breadcrumb effect were stale closures, and two more now read through a ref.
 */
const DEPENDENCY_EXCEPTIONS = [
  // The boot recovery check compares against the session the first render would
  // have restored. Re-running it when the session changes would compare a
  // recovered snapshot with a newer baseline and could clear a recovery.
  { file: 'src/App.tsx', missing: ['initialSessionSnapshot'] },
];

const root = path.resolve(import.meta.dirname, '..');
const listAll = process.argv.includes('--list');

function sourceFiles(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

/**
 * Functions that own hooks: components, plus custom hooks.
 *
 * A component returns JSX. A custom hook is named `use*` and returns a value;
 * `useTheme`, `useLanguage` and `useExternalFileDrop` are all of them. Both own
 * their hooks, and a stale dependency inside `usePortalMenuPlacement` would be
 * exactly as invisible as one inside a component, so both are analysed.
 */
function componentsIn(ast) {
  const found = [];
  const visit = (node, parent) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(entry => visit(entry, parent));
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
      const name = componentName(node, parent);
      // `use*` is a custom hook, by the convention React itself enforces.
      if (jsx || /^use[A-Z]/.test(name)) found.push({ fn: node, name });
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'parent') continue;
      visit(node[key], node);
    }
  };
  visit(ast, null);
  return found;
}

/** The name a component is declared under, including `const X: React.FC = () => {}`. */
function componentName(fn, parent) {
  if (fn.id?.name) return fn.id.name;
  if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name;
  if (parent?.type === 'CallExpression') {
    const inner = (parent.arguments ?? []).find(argument => argument?.id?.name);
    if (inner) return inner.id.name;
  }
  return '(anonymous)';
}

/**
 * Hook calls with an array, which is what this check can reason about.
 *
 * Counted through the same `hookName` the analysis uses, so the number in the
 * report matches what was actually read. A plain `callee.name` match counted 5
 * of Sidebar.tsx's 10: it missed every `React.useMemo` and every
 * `useMemo<Record<...>>`.
 */
function countDependencyHooks(ast) {
  let count = 0;
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.type === 'CallExpression' && node.arguments[1]?.type === 'ArrayExpression') {
      const name = hookName(node.callee);
      if (name !== null && DEPENDENCY_HOOKS.has(name)) count += 1;
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'parent') continue;
      visit(node[key]);
    }
  };
  visit(ast);
  return count;
}

const findings = [];
let analyzedHooks = 0;

for (const file of sourceFiles(path.join(root, 'src'))) {
  const source = readFileSync(file, 'utf8');
  if (!/use(Effect|LayoutEffect|Memo|Callback|ImperativeHandle)/.test(source)) continue;
  const relative = path.relative(root, file).split(path.sep).join('/');
  const ast = parseAst(source, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' });

  // Components own the hooks; a plain helper that happens to call one is not
  // where the stale closure would show up.
  for (const { fn, name } of componentsIn(ast)) {
    for (const finding of dependencyFindings(fn, source)) {
      findings.push({ file: relative, component: name, ...finding });
    }
  }
  analyzedHooks += countDependencyHooks(ast);
}

if (listAll) {
  for (const finding of findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    console.log(`${finding.file}:${finding.line} ${finding.hook} in ${finding.component}`);
    console.log(`  reads ${finding.missing.join(', ')} but lists [${finding.dependencies.join(', ')}]`);
  }
  process.exit(0);
}

const isException = finding => DEPENDENCY_EXCEPTIONS.some(
  exception => exception.file === finding.file
    && exception.missing.length === finding.missing.length
    && exception.missing.every(name => finding.missing.includes(name)),
);

const unexpected = findings.filter(finding => !isException(finding));
const stale = DEPENDENCY_EXCEPTIONS.filter(exception => !findings.some(
  finding => finding.file === exception.file
    && exception.missing.every(name => finding.missing.includes(name)),
));

if (unexpected.length === 0 && stale.length === 0) {
  console.log(
    `check-hook-dependencies: ${analyzedHooks} dependency arrays read only values they list ` +
    `(${DEPENDENCY_EXCEPTIONS.length} documented exception)`,
  );
  process.exit(0);
}

console.error('::error::check-hook-dependencies: a hook reads a value its dependency array omits');
for (const finding of unexpected) {
  console.error(`  - ${finding.file}:${finding.line} ${finding.hook} in ${finding.component} reads \`${finding.missing.join('`, `')}\``);
}
for (const exception of stale) {
  console.error(`  - ${exception.file} no longer reports \`${exception.missing.join('`, `')}\`; remove its entry from DEPENDENCY_EXCEPTIONS`);
}
console.error('  Add the missing values to the array, or read them through a ref and list the ref.');
process.exit(1);
