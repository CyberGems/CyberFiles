#!/usr/bin/env node
/**
 * Guards the gray and light theme palette overrides.
 *
 * Tailwind utilities compile to `var(--color-<palette>-<shade>)`. Every shade
 * that the renderer uses must therefore be redeclared in both theme blocks;
 * otherwise a new component written with a raw palette class silently stays
 * dark-only in the other two themes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { missingThemeTokens, paletteUtilities, themeBlock } from './themePalette.mjs';

const root = path.resolve(import.meta.dirname, '..');
const sourceDir = path.join(root, 'src');
const css = fs.readFileSync(path.join(sourceDir, 'index.css'), 'utf8');

const used = new Map();
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'locales') walk(full);
      continue;
    }
    if (!/\.(tsx?|css)$/.test(entry.name) || entry.name.includes('.test.')) continue;
    const relative = path.relative(root, full).split(path.sep).join('/');
    for (const token of paletteUtilities(fs.readFileSync(full, 'utf8'))) {
      if (!used.has(token)) used.set(token, new Set());
      used.get(token).add(relative);
    }
  }
}
walk(sourceDir);

const problems = [];
for (const theme of ['gray', 'light']) {
  const block = themeBlock(css, theme);
  if (!block) {
    problems.push(`index.css has no html[data-theme='${theme}'] block`);
    continue;
  }
  for (const token of missingThemeTokens(used.keys(), block)) {
    const files = [...used.get(token)].sort().slice(0, 4).join(', ');
    const more = used.get(token).size > 4 ? ', ...' : '';
    problems.push(`--color-${token} is used (${files}${more}) but not declared in the ${theme} theme`);
  }
}

if (problems.length > 0) {
  console.error('Theme palette check failed:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `Theme palette checks passed (${used.size} palette utilities covered in the gray and light themes)`,
);
