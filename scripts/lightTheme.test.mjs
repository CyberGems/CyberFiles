import assert from 'node:assert/strict';
import test from 'node:test';
import { contrast, hexToRgb, hue, lightThemeBlock, luminance, toRgb } from './lightTheme.mjs';

test('OKLCH white and black convert to the ends of the range', () => {
  assert.deepEqual(toRgb(1, 0, 0), [255, 255, 255]);
  assert.deepEqual(toRgb(0, 0, 0), [0, 0, 0]);
});

test('hue 195 converts to a cyan, hue 235 does not', () => {
  // The whole reason for the guard: the old 235 was blue on screen.
  const cyan = toRgb(0.48, 0.14, 195);
  const blue = toRgb(0.48, 0.14, 235);
  assert.ok(hue(cyan) > 180 && hue(cyan) < 200, `cyan is ${hue(cyan)}`);
  assert.ok(hue(blue) > 195, `blue is ${hue(blue)}`);
  assert.ok(cyan[2] > cyan[0], 'cyan should lean blue but keep green above red');
});

test('contrast of white on black is the WCAG maximum', () => {
  const ratio = contrast([255, 255, 255], [0, 0, 0]);
  assert.equal(Math.round(ratio * 100) / 100, 21);
});

test('contrast is symmetric and never below one', () => {
  const a = [10, 80, 120];
  const b = [233, 238, 244];
  assert.equal(contrast(a, b), contrast(b, a));
  assert.ok(contrast(a, a) >= 1);
});

test('luminance orders dark and light surfaces', () => {
  assert.ok(luminance([255, 255, 255]) > luminance([128, 128, 128]));
  assert.ok(luminance([128, 128, 128]) > luminance([0, 0, 0]));
});

test('hex input parses to an sRGB triplet', () => {
  assert.deepEqual(hexToRgb('#ffffff'), [255, 255, 255]);
  assert.deepEqual(hexToRgb('#007476'), [0, 116, 118]);
});

test('the light block is found and ends at its closing brace', () => {
  const css = [
    ':root { --a: 1; }',
    "html[data-theme='light'] {",
    '  --b: 2;',
    '}',
    '.after { --c: 3; }',
  ].join('\n');
  const block = lightThemeBlock(css);
  assert.ok(block);
  assert.ok(block.includes('--b: 2'));
  assert.ok(!block.includes('--c'));
});

test('a stylesheet without the light block returns null', () => {
  assert.equal(lightThemeBlock(':root { --a: 1; }'), null);
});
