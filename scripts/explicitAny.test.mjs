import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseAst } from 'vite';
import { checkExplicitAny } from './explicitAny.mjs';

const root = path.resolve(import.meta.dirname, '..');
const parse = (text, options) => parseAst(text, {
  lang: options.file.endsWith('.tsx') ? 'tsx' : 'ts',
});

function check(source, file = 'sample.ts') {
  return checkExplicitAny(source, { file, parse });
}

function lines(source, file) {
  return check(source, file).map(problem => problem.line);
}

test('a parameter annotation and a return type are reported', () => {
  const source = [
    'function first(value: any) {',
    '  return value;',
    '}',
    'function second(): any {',
    '  return 1;',
    '}',
  ].join('\n');
  assert.deepEqual(lines(source), [1, 4]);
});

test('casts, angle-bracket assertions and generic arguments are reported', () => {
  const source = [
    'const cast = value as any;',
    'const asserted = <any>value;',
    'type Box = Array<any>;',
    'const map: Record<string, any> = {};',
    'const generic: Promise<any> = Promise.resolve(1);',
  ].join('\n');
  assert.deepEqual(lines(source), [1, 2, 3, 4, 5]);
});

test('a TSX annotation is reported', () => {
  const source = [
    'interface Props { value: any }',
    'export function Row(props: Props) {',
    '  return <div>{String(props.value)}</div>;',
    '}',
  ].join('\n');
  assert.deepEqual(lines(source, 'sample.tsx'), [1]);
});

test('comments, strings, property names and concrete types are allowed', () => {
  const source = [
    '// any text in a comment is not a type',
    'const message = "any";',
    'const object = { any: 1 };',
    'const member = object.any;',
    'type Value = unknown;',
    'type List = Array<unknown>;',
    'function accepts(value: unknown): unknown {',
    '  return value;',
    '}',
  ].join('\n');
  assert.deepEqual(check(source), []);
});

test('a broken source is reported as a parse problem, not as a clean file', () => {
  const problems = check('function Broken(value: any {');
  assert.equal(problems.length, 1);
  assert.equal(problems[0].kind, 'parse');
  assert.equal(problems[0].line, 0);
});

test('the real tree has no explicit any', () => {
  const files = [];
  const walk = directory => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(full)) files.push(full);
    }
  };
  walk(path.join(root, 'src'));

  const problems = [];
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    problems.push(...checkExplicitAny(readFileSync(file, 'utf8'), { file: relative, parse }));
  }

  assert.deepEqual(problems, []);
  assert.ok(files.length > 100, `expected more than 100 source files, got ${files.length}`);
});

test('the CLI exits clean and reports how many files it inspected', () => {
  const output = execFileSync(process.execPath, [path.join(root, 'scripts/check-explicit-any.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  const inspected = Number(output.match(/(\d+) files/)?.[1]);
  assert.ok(inspected > 100, `the CLI printed: ${output.trim()}`);
});
