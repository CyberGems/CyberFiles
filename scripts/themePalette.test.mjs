import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import {
  declaredPaletteTokens,
  missingThemeTokens,
  paletteUtilities,
  themeBlock,
} from './themePalette.mjs';

test('paletteUtilities reads utility classes, variants and opacity modifiers', () => {
  const source = `
    <div className="bg-neutral-950 text-amber-200 hover:bg-indigo-900/50 border-t-rose-800 sm:text-cyan-300" />
  `;
  assert.deepEqual(
    [...paletteUtilities(source)].sort(),
    ['amber-200', 'cyan-300', 'indigo-900', 'neutral-950', 'rose-800'],
  );
});

test('paletteUtilities ignores non-color tokens and custom properties', () => {
  const source = `
    --color-amber-100: #fff;
    const label = 'text-sm font-bold rounded-lg';
    const note = 'remember amber-500';
  `;
  assert.deepEqual([...paletteUtilities(source)], []);
});

test('themeBlock reads only the requested flat block', () => {
  const css = [
    ":root { --color-neutral-900: #111; }",
    "html[data-theme='gray'] { --color-amber-200: oklch(0.9 0 0); }",
    "html[data-theme='light'] { --color-amber-200: oklch(0.44 0.11 75); }",
    '.after { --color-rose-500: #f00; }',
  ].join('\n');
  assert.match(themeBlock(css, 'gray'), /--color-amber-200/);
  assert.doesNotMatch(themeBlock(css, 'gray'), /--color-rose-500/);
  assert.match(themeBlock(css, 'light'), /0\.44/);
  assert.equal(themeBlock(css, 'missing'), null);
});

test('declaredPaletteTokens and missingThemeTokens report only undeclared tokens', () => {
  const block = '--color-amber-200: oklch(0.9 0 0); --color-cyan-500: oklch(0.7 0 0);';
  assert.deepEqual([...declaredPaletteTokens(block)].sort(), ['amber-200', 'cyan-500']);
  const missing = missingThemeTokens(['amber-200', 'rose-500', 'cyan-500'], block);
  assert.deepEqual(missing, ['rose-500']);
});

test('the current tree covers every used palette utility in gray and light', () => {
  const output = execFileSync(process.execPath, ['scripts/check-theme-palette.mjs'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
  });
  assert.match(output, /^Theme palette checks passed \(\d+ palette utilities covered/);
});
