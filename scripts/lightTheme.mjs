/**
 * Color math for the theme guard.
 *
 * The light face names its accent `cyan` but the tokens were once declared in
 * OKLCH at hue 235, which converts to roughly 201 degrees: blue. The guard
 * converts each token the way the browser does and measures contrast, so a
 * hand edit to the palette fails before shipping.
 *
 * Kept pure so the conversion and the contrast ratio can be tested against
 * known values instead of only against the stylesheet.
 */

/** OKLCH to sRGB, the conversion the browser applies to a token. */
export function toRgb(lightness, chroma, hueDegrees) {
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

/** WCAG relative luminance of an sRGB triplet. */
export function luminance(rgb) {
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/** WCAG contrast ratio between two sRGB triplets. */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Hue in degrees of an sRGB triplet. */
export function hue(rgb) {
  const [r, g, b] = rgb.map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  let degrees;
  if (max === r) degrees = 60 * (((g - b) / delta) % 6);
  else if (max === g) degrees = 60 * ((b - r) / delta + 2);
  else degrees = 60 * ((r - g) / delta + 4);
  if (degrees < 0) degrees += 360;
  return degrees;
}

/** Parse a `#rrggbb` string into an sRGB triplet. */
export function hexToRgb(hex) {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

/**
 * The `html[data-theme='light']` block of the stylesheet.
 *
 * The block closes at the first `}`, which is enough for a flat list of custom
 * properties. Returns null when the block is absent.
 */
export function lightThemeBlock(css) {
  const start = css.indexOf("html[data-theme='light'] {");
  if (start === -1) return null;
  return css.slice(start, css.indexOf('}', start));
}
