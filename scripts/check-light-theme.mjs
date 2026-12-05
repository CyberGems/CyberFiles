#!/usr/bin/env node
/**
 * Guards the accent of the themes that have one.
 *
 * CyberFiles paints its light face from a scale of tokens named `cyan`, but
 * they were declared in OKLCH at hue 235: converted to sRGB that is around 201
 * degrees, which is blue. The name promised cyan and the screen showed blue,
 * so the whole scale moved to hue 195 and this check keeps it there.
 *
 * It reads the OKLCH triplets, converts them the way the browser does, and
 * measures each token on the surfaces the light face paints behind text.
 * `scripts/smoke.mjs` calls it.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');

/** The `html[data-theme='light']` block, which closes at the first `}`. */
const start = css.indexOf("html[data-theme='light'] {");
assert.notEqual(start, -1, 'index.css has no light theme block');
const block = css.slice(start, css.indexOf('}', start));

/** OKLCH to sRGB, the conversion the browser applies to the token. */
function toRgb(lightness, chroma, hueDegrees) {
  const h = (hueDegrees * Math.PI) / 180;
  const a = chroma * Math.cos(h);
  const b = chroma * Math.sin(h);
  const l_ = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return channels.map((value) => {
    const clamped = Math.max(0, Math.min(1, value));
    return Math.round(
      (clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055) * 255,
    );
  });
}

const luminance = (rgb) => {
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};
const hue = (rgb) => {
  const [r, g, b] = rgb.map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let degrees;
  if (max === r) degrees = 60 * (((g - b) / delta) % 6);
  else if (max === g) degrees = 60 * ((b - r) / delta + 2);
  else degrees = 60 * ((r - g) / delta + 4);
  if (degrees < 0) degrees += 360;
  return degrees;
};

// The tokens that carry the accent on the light face.
const strokes = [
  { name: 'cyan-100', lightness: 0.36, chroma: 0.09, hue: 195 },
  { name: 'cyan-200', lightness: 0.42, chroma: 0.1, hue: 195 },
  { name: 'cyan-300', lightness: 0.46, chroma: 0.12, hue: 195 },
  { name: 'cyan-400', lightness: 0.485, chroma: 0.14, hue: 195 },
  { name: 'cyan-500', lightness: 0.48, chroma: 0.14, hue: 195 },
  { name: 'cyan-600', lightness: 0.42, chroma: 0.13, hue: 195 },
  { name: 'cyan-700', lightness: 0.37, chroma: 0.11, hue: 195 },
  { name: 'cyan-800', lightness: 0.3, chroma: 0.08, hue: 195 },
  { name: 'cyan-900', lightness: 0.24, chroma: 0.06, hue: 195 },
  { name: 'cyan-950', lightness: 0.96, chroma: 0.025, hue: 195 },
];

// What each token actually says in the stylesheet, so a hand edit that forgets
// one of them fails here instead of half-shipping a palette.
for (const token of strokes) {
  const match = new RegExp(
    `--color-${token.name}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`,
  ).exec(block);
  assert.ok(match, `the light theme has no --color-${token.name}`);
  const [, lightness, chroma, hueValue] = match;
  assert.equal(Number(hueValue), token.hue, `--color-${token.name} is not on the cyan hue`);
  assert.equal(Number(lightness), token.lightness, `--color-${token.name} lightness drifted`);
  assert.equal(Number(chroma), token.chroma, `--color-${token.name} chroma drifted`);
}

// Every token that is painted as text has to clear 4.5:1 on the light surfaces.
const lightSurfaces = [
  { name: 'app', hex: '#e9eef4' },
  { name: 'card', hex: '#ffffff' },
  { name: 'muted', hex: '#f1f5f9' },
].map(({ name, hex }) => ({
  name,
  rgb: [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)),
}));

for (const token of strokes) {
  if (token.name === 'cyan-950') continue; // a fill, not ink
  const rgb = toRgb(token.lightness, token.chroma, token.hue);
  const degrees = hue(rgb);
  assert.ok(
    degrees > 180 && degrees < 200,
    `--color-${token.name} converts to hue ${degrees.toFixed(1)}, which is not cyan`,
  );
  for (const surface of lightSurfaces) {
    const ratio = contrast(rgb, surface.rgb);
    assert.ok(
      ratio >= 4.5,
      `--color-${token.name} is ${ratio.toFixed(2)}:1 on the ${surface.name} surface`,
    );
  }
}

// The sample of the light theme on its card paints the accent by hand.
assert.ok(
  /\.theme-preview-light span:last-child \{[^}]*#007476/.test(css),
  'the light theme preview does not paint the cyan accent',
);

// The semantic scales (amber, emerald, rose, violet, yellow) are painted as
// text too: a queued badge, a completed tick, a destructive label. The light
// block redeclares each of them; measure the ones it declares as ink so a
// future palette edit cannot leave one of them faint.
const semanticDeclarations = [
  ...block.matchAll(/--color-(amber|emerald|rose|violet|yellow)-(\d+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g),
];
assert.ok(semanticDeclarations.length > 0, 'the light block declares no semantic tokens');

const fills = new Set(['amber-950', 'emerald-950', 'rose-950', 'violet-950']);
for (const [, family, step, lightness, chroma, hueValue] of semanticDeclarations) {
  const name = `${family}-${step}`;
  if (fills.has(name)) continue; // a pill wash, not ink
  const rgb = toRgb(Number(lightness), Number(chroma), Number(hueValue));
  for (const surface of lightSurfaces) {
    const ratio = contrast(rgb, surface.rgb);
    assert.ok(
      ratio >= 4.5,
      `--color-${name} is ${ratio.toFixed(2)}:1 on the ${surface.name} surface`,
    );
  }
}

console.log(
  `Light accent checks passed (${strokes.length} cyan tokens at OKLCH hue 195, ` +
    `${semanticDeclarations.length} semantic tokens, 4.5:1 on the light surfaces)`,
);
