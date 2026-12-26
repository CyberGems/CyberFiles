#!/usr/bin/env node
/**
 * Fails when a source file under `src` uses an explicit `any` type.
 *
 * The rule and the AST walk live in `explicitAny.mjs`; this file is the CLI
 * that runs it over the tree and prints a line a reviewer can act on.
 *
 * Usage: node scripts/check-explicit-any.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { checkExplicitAny } from './explicitAny.mjs';

const root = path.resolve(import.meta.dirname, '..');
const parse = (text, options) => parseAst(text, {
  lang: options.file.endsWith('.tsx') ? 'tsx' : 'ts',
});

function sourceFiles(directory, collected = []) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, collected);
    else if (/\.(ts|tsx)$/.test(full)) collected.push(full);
  }
  return collected;
}

const files = sourceFiles(path.join(root, 'src'));
const sources = new Map();
const problems = [];

for (const file of files) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  const source = readFileSync(file, 'utf8');
  sources.set(relative, source);
  problems.push(...checkExplicitAny(source, { parse, file: relative }));
}

if (problems.length > 0) {
  console.error('::error::check-explicit-any: explicit `any` bypasses type checking under src/');
  for (const problem of problems) {
    const where = problem.line > 0 ? `${problem.file}:${problem.line}` : problem.file;
    if (problem.kind === 'parse') {
      console.error(`  - ${where}: ${problem.message}`);
    } else {
      const line = sources.get(problem.file)?.split(/\r?\n/)[problem.line - 1]?.trim() ?? '';
      console.error(`  - ${where}: ${line.slice(0, 160)}`);
    }
  }
  console.error('  Use a concrete type, a generic parameter, or `unknown` with a narrowing guard instead.');
  process.exit(1);
}

// A scan that inspected nothing would pass vacuously. The real tree has more
// than a hundred source files, so a small floor is a scan-broken signal.
if (files.length < 100) {
  console.error(`::error::check-explicit-any: only ${files.length} files were inspected: the scan is broken, not the app`);
  process.exit(1);
}

console.log(`check-explicit-any: ${files.length} files under src contain no explicit any`);
