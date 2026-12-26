import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HIDDEN_ITEM_AUTO_COLORS, RECENT_ITEM_AUTO_COLORS } from './itemStyleColors';

function themeBlock(css: string, theme: string): string {
  const marker = theme === 'cyberfiles' ? ':root {' : `html[data-theme='${theme}'] {`;
  const start = css.indexOf(marker);
  assert.ok(start >= 0, `missing ${theme} theme block`);
  const end = css.indexOf('\n}', start);
  assert.ok(end > start, `unterminated ${theme} theme block`);
  return css.slice(start, end);
}

function tokenValue(block: string, token: string): string {
  const match = block.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(match, `missing ${token}`);
  return match[1].toLowerCase();
}

test('automatic item colours match the theme tokens in index.css', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  for (const theme of ['cyberfiles', 'gray', 'light'] as const) {
    const block = themeBlock(css, theme);
    assert.equal(tokenValue(block, '--cyberfiles-recent-item-color'), RECENT_ITEM_AUTO_COLORS[theme].toLowerCase(), `recent ${theme}`);
    assert.equal(tokenValue(block, '--cyberfiles-hidden-item-color'), HIDDEN_ITEM_AUTO_COLORS[theme].toLowerCase(), `hidden ${theme}`);
  }
});
