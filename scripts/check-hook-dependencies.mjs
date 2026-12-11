#!/usr/bin/env node
/**
 * Lists hooks whose dependency array omits a value the callback reads.
 *
 * This runs in report mode: it prints the findings and exits 0. The known
 * findings are pinned in `scripts/reactHookDependencies.test.mjs`, so an
 * unrelated edit that leaves them alone keeps the build green, and a new
 * finding shows up in the diff of that test rather than blocking anyone.
 *
 * The reason for report mode is in `docs/development.md`: fixing a stale
 * closure changes when an effect re-runs, which is behavior, not a lint fix,
 * and the app's 12 known sites need to be reviewed one by one.
 *
 * Usage: node scripts/check-hook-dependencies.mjs
 *        node scripts/check-hook-dependencies.mjs --strict   (exit 1 on findings)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { dependencyFindings } from './reactHookDependencies.mjs';

const root = path.resolve(import.meta.dirname, '..');
const strict = process.argv.includes('--strict');

function sourceFiles(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

/** Components in a file: functions that return JSX, so hooks belong to them. */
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
      if (jsx) found.push({ fn: node, name: componentName(node, parent) });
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

/** Hook calls with an array, which is what this check can reason about. */
function countDependencyHooks(ast) {
  let count = 0;
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier'
      && /^use(Effect|LayoutEffect|Memo|Callback|ImperativeHandle)$/.test(node.callee.name)
      && node.arguments[1]?.type === 'ArrayExpression') {
      count += 1;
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

if (findings.length === 0) {
  console.log(`check-hook-dependencies: ${analyzedHooks} dependency arrays read only values they list`);
  process.exit(0);
}

console.log(`check-hook-dependencies: ${findings.length} of ${analyzedHooks} dependency arrays omit a value the callback reads`);
for (const finding of findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
  console.log(`  ${finding.file}:${finding.line} ${finding.hook} in ${finding.component}`);
  console.log(`    reads ${finding.missing.join(', ')} but lists [${finding.dependencies.join(', ')}]`);
}
console.log('  Known sites are pinned in scripts/reactHookDependencies.test.mjs. Run with --strict to fail instead.');

if (strict) process.exit(1);
