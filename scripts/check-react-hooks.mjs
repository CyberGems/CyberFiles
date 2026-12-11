#!/usr/bin/env node
/**
 * Fails when a component calls a hook conditionally or after an early return.
 *
 * The rule and the AST walk live in `reactHooks.mjs`; this file is the CLI that
 * runs them over `src` and prints a line a reviewer can act on.
 *
 * Usage: node scripts/check-react-hooks.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { analyzeHooks } from './reactHooks.mjs';

const root = path.resolve(import.meta.dirname, '..');

function sourceFiles(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
  }
  return collected;
}

const files = sourceFiles(path.join(root, 'src'));
const problems = [];
let inspected = 0;

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  // A file with no hook call cannot have a hook order problem; skipping it
  // keeps the parse cost to the files that can fail.
  if (!/\buse[A-Z]/.test(source)) continue;
  const relative = path.relative(root, file).split(path.sep).join('/');
  const parse = (text, options) => parseAst(text, {
    lang: options.file.endsWith('.tsx') ? 'tsx' : 'ts',
  });
  const result = analyzeHooks(source, { file: relative, parse });
  problems.push(...result.problems);
  inspected += result.inspected;
}

if (problems.length > 0) {
  console.error('::error::check-react-hooks: a hook runs conditionally, or after an early return');
  for (const problem of problems) {
    const where = problem.line > 0 ? `${problem.file}:${problem.line}` : problem.file;
    if (problem.kind === 'parse') {
      console.error(`  - ${where}: ${problem.message}`);
    } else {
      report(problem, where);
    }
  }
  console.error('  Hooks must run in the same order on every render: call them at the top of the component.');
  process.exit(1);
}

// A scan that inspected nothing would pass vacuously. The real tree has more
// than two hundred components, so a small floor is a scan-broken signal.
if (inspected < 50) {
  console.error(`::error::check-react-hooks: only ${inspected} components were inspected: the scan is broken, not the app`);
  process.exit(1);
}

console.log(`check-react-hooks: ${inspected} components call their hooks unconditionally`);

function report(problem, where) {
  const hooks = problem.hooks.join(', ');
  if (problem.kind === 'after-exit') {
    console.error(`  - ${where} (${problem.component}): \`${hooks}\` runs after a statement that can return early`);
  } else if (problem.kind === 'conditional') {
    console.error(`  - ${where} (${problem.component}): \`${hooks}\` runs inside a conditional branch`);
  }
}
