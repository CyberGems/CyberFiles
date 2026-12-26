/**
 * Shared helpers for the theme palette guard.
 *
 * Components paint with Tailwind palette utilities (`bg-amber-950`,
 * `text-rose-300`). The gray and light themes override Tailwind's
 * `--color-<palette>-<shade>` variables so those utilities inherit each
 * theme without per-component rewrites. A shade that is used in source but
 * never overridden for a theme silently falls back to the dark palette.
 */

export const PALETTE_NAMES = [
  'slate', 'gray', 'zinc', 'neutral', 'stone',
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
];

const UTILITY =
  '(?:bg|text|border(?:-[trblxy])?|ring(?:-offset)?|from|to|via|fill|stroke|divide(?:-[xy])?|outline|decoration|accent|caret|shadow|placeholder)';
const PALETTE_UTILITY_RE = new RegExp(
  `(?:^|[^a-zA-Z0-9_-])${UTILITY}-(${PALETTE_NAMES.join('|')})-([0-9]{2,3})(?:/[0-9]+)?`,
  'g',
);

/** `palette-shade` tokens used by Tailwind color utilities in a source file. */
export function paletteUtilities(source) {
  const found = new Set();
  for (const match of source.matchAll(PALETTE_UTILITY_RE)) {
    found.add(`${match[1]}-${match[2]}`);
  }
  return found;
}

/** The flat `html[data-theme='<theme>'] { ... }` block, or null when absent. */
export function themeBlock(css, theme) {
  const marker = `html[data-theme='${theme}'] {`;
  const start = css.indexOf(marker);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  return null;
}

/** `palette-shade` tokens whose `--color-*` variable the block declares. */
export function declaredPaletteTokens(block) {
  const found = new Set();
  for (const match of block.matchAll(/--color-([a-z]+)-([0-9]{2,3})\s*:/g)) {
    found.add(`${match[1]}-${match[2]}`);
  }
  return found;
}

/** Palette tokens used in source that a theme block does not override. */
export function missingThemeTokens(used, block) {
  const declared = declaredPaletteTokens(block);
  return [...used].filter((token) => !declared.has(token)).sort();
}
