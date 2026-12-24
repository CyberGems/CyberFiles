export const TINT_IDS = [
  'cyan',
  'blue',
  'violet',
  'pink',
  'rose',
  'red',
  'coral',
  'amber',
  'green',
  'silver',
] as const;

export type TintId = (typeof TINT_IDS)[number];
export type ThemeMode = 'cyberfiles' | 'gray' | 'light';

export type CyanStep = '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950';

export interface TrayTintTokens {
  accent: string;
  accentRgb: string;
  accentLight: string;
}

export interface TintDefinition {
  id: TintId;
  swatchDark: string;
  swatchLight: string;
  trayDark: TrayTintTokens;
  trayLight: TrayTintTokens;
  darkScale: Record<CyanStep, string>;
  lightScale: Record<CyanStep, string>;
}

const STEPS: readonly CyanStep[] = ['100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const DARK_LIGHTNESS = [0.956, 0.917, 0.865, 0.789, 0.715, 0.609, 0.52, 0.45, 0.398, 0.302] as const;
const LIGHT_LIGHTNESS_DEFAULT = [0.36, 0.42, 0.46, 0.485, 0.48, 0.42, 0.37, 0.3, 0.24, 0.96] as const;

function buildOklchScale(
  lightness: readonly number[],
  chromas: readonly number[],
  hue: number,
): Record<CyanStep, string> {
  const entries: Partial<Record<CyanStep, string>> = {};
  for (let index = 0; index < STEPS.length; index += 1) {
    const step = STEPS[index];
    entries[step] = `oklch(${lightness[index]} ${chromas[index]} ${hue})`;
  }
  return entries as Record<CyanStep, string>;
}

export const DEFAULT_TINT: TintId = 'cyan';
export const TINT_STORAGE_KEY = 'cyberfiles_tint';

export const TINTS: readonly TintDefinition[] = [
  {
    id: 'cyan',
    swatchDark: '#22d3ee',
    swatchLight: '#007476',
    trayDark: { accent: '#67e8f9', accentRgb: '34, 211, 238', accentLight: '#22d3ee' },
    trayLight: { accent: '#0891b2', accentRgb: '8, 145, 178', accentLight: '#0e7490' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.127, 0.154, 0.143, 0.126, 0.105, 0.085, 0.07, 0.056], 195),
    lightScale: buildOklchScale(LIGHT_LIGHTNESS_DEFAULT, [0.09, 0.1, 0.12, 0.14, 0.14, 0.13, 0.11, 0.08, 0.06, 0.025], 195),
  },
  {
    id: 'blue',
    swatchDark: '#60a5fa',
    swatchLight: '#1d4ed8',
    trayDark: { accent: '#93c5fd', accentRgb: '96, 165, 250', accentLight: '#60a5fa' },
    trayLight: { accent: '#1d4ed8', accentRgb: '29, 78, 216', accentLight: '#1e40af' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.04, 0.075, 0.12, 0.155, 0.16, 0.145, 0.12, 0.095, 0.075, 0.055], 252),
    lightScale: buildOklchScale([0.36, 0.42, 0.45, 0.47, 0.46, 0.41, 0.36, 0.3, 0.24, 0.96], [0.1, 0.12, 0.14, 0.16, 0.16, 0.15, 0.13, 0.1, 0.08, 0.025], 252),
  },
  {
    id: 'violet',
    swatchDark: '#c084fc',
    swatchLight: '#6d28d9',
    trayDark: { accent: '#d8b4fe', accentRgb: '192, 132, 252', accentLight: '#c084fc' },
    trayLight: { accent: '#6d28d9', accentRgb: '109, 40, 217', accentLight: '#5b21b6' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.13, 0.165, 0.165, 0.15, 0.125, 0.1, 0.08, 0.06], 295),
    lightScale: buildOklchScale([0.36, 0.41, 0.44, 0.46, 0.45, 0.4, 0.35, 0.29, 0.24, 0.96], [0.1, 0.12, 0.14, 0.16, 0.16, 0.15, 0.13, 0.1, 0.08, 0.025], 295),
  },
  {
    id: 'pink',
    swatchDark: '#f472b6',
    swatchLight: '#9d174d',
    trayDark: { accent: '#f9a8d4', accentRgb: '244, 114, 182', accentLight: '#f472b6' },
    trayLight: { accent: '#9d174d', accentRgb: '157, 23, 77', accentLight: '#831843' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.13, 0.165, 0.17, 0.155, 0.13, 0.1, 0.08, 0.055], 350),
    lightScale: buildOklchScale(LIGHT_LIGHTNESS_DEFAULT, [0.1, 0.12, 0.14, 0.16, 0.16, 0.15, 0.13, 0.1, 0.08, 0.025], 350),
  },
  {
    id: 'rose',
    swatchDark: '#fb7185',
    swatchLight: '#be123c',
    trayDark: { accent: '#fda4af', accentRgb: '251, 113, 133', accentLight: '#fb7185' },
    trayLight: { accent: '#be123c', accentRgb: '190, 18, 60', accentLight: '#9f1239' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.13, 0.165, 0.17, 0.155, 0.13, 0.1, 0.08, 0.055], 12),
    lightScale: buildOklchScale([0.36, 0.42, 0.45, 0.47, 0.46, 0.41, 0.36, 0.3, 0.24, 0.96], [0.1, 0.12, 0.14, 0.165, 0.165, 0.15, 0.13, 0.1, 0.08, 0.025], 12),
  },
  {
    id: 'red',
    swatchDark: '#ff4d4d',
    swatchLight: '#7f1d1d',
    trayDark: { accent: '#fca5a5', accentRgb: '255, 77, 77', accentLight: '#ff4d4d' },
    trayLight: { accent: '#7f1d1d', accentRgb: '127, 29, 29', accentLight: '#991b1b' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.13, 0.165, 0.17, 0.155, 0.13, 0.1, 0.08, 0.055], 29),
    lightScale: buildOklchScale(LIGHT_LIGHTNESS_DEFAULT, [0.1, 0.12, 0.14, 0.16, 0.16, 0.15, 0.13, 0.1, 0.08, 0.025], 29),
  },
  {
    id: 'coral',
    swatchDark: '#fb7b54',
    swatchLight: '#c24924',
    trayDark: { accent: '#fca58a', accentRgb: '251, 123, 84', accentLight: '#fb7b54' },
    trayLight: { accent: '#c24924', accentRgb: '194, 73, 36', accentLight: '#a93d1c' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.08, 0.125, 0.155, 0.16, 0.145, 0.125, 0.1, 0.08, 0.06], 34),
    lightScale: buildOklchScale(LIGHT_LIGHTNESS_DEFAULT, [0.09, 0.11, 0.13, 0.15, 0.15, 0.14, 0.12, 0.095, 0.075, 0.025], 34),
  },
  {
    id: 'amber',
    swatchDark: '#fbbf24',
    swatchLight: '#a16207',
    trayDark: { accent: '#fcd34d', accentRgb: '251, 191, 36', accentLight: '#fbbf24' },
    trayLight: { accent: '#a16207', accentRgb: '161, 98, 7', accentLight: '#854d0e' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.085, 0.135, 0.16, 0.155, 0.135, 0.11, 0.09, 0.07, 0.05], 72),
    lightScale: buildOklchScale([0.36, 0.42, 0.455, 0.475, 0.47, 0.415, 0.365, 0.3, 0.24, 0.96], [0.085, 0.1, 0.115, 0.13, 0.13, 0.12, 0.105, 0.085, 0.065, 0.025], 72),
  },
  {
    id: 'green',
    swatchDark: '#4ade80',
    swatchLight: '#15803d',
    trayDark: { accent: '#86efac', accentRgb: '74, 222, 128', accentLight: '#4ade80' },
    trayLight: { accent: '#15803d', accentRgb: '21, 128, 61', accentLight: '#166534' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0.045, 0.085, 0.135, 0.16, 0.155, 0.135, 0.11, 0.09, 0.07, 0.05], 148),
    lightScale: buildOklchScale([0.36, 0.42, 0.455, 0.475, 0.47, 0.415, 0.365, 0.3, 0.24, 0.96], [0.09, 0.105, 0.12, 0.135, 0.135, 0.125, 0.11, 0.085, 0.065, 0.025], 148),
  },
  {
    id: 'silver',
    swatchDark: '#cbd5e1',
    swatchLight: '#4b5563',
    trayDark: { accent: '#cbd5e1', accentRgb: '203, 213, 225', accentLight: '#e2e8f0' },
    trayLight: { accent: '#4b5563', accentRgb: '75, 85, 99', accentLight: '#374151' },
    darkScale: buildOklchScale(DARK_LIGHTNESS, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0),
    lightScale: buildOklchScale([0.34, 0.4, 0.44, 0.46, 0.45, 0.4, 0.35, 0.29, 0.23, 0.94], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0),
  },
];

export function isTintId(value: unknown): value is TintId {
  return typeof value === 'string' && (TINT_IDS as readonly string[]).includes(value);
}

export function normalizeTintId(value: unknown): TintId {
  return isTintId(value) ? value : DEFAULT_TINT;
}

export function getTint(id: unknown): TintDefinition {
  const resolved = normalizeTintId(id);
  return TINTS.find((entry) => entry.id === resolved) ?? TINTS[0];
}

export function previewAccentFor(tintId: unknown, theme: ThemeMode): string {
  const tint = getTint(tintId);
  return theme === 'light' ? tint.swatchLight : tint.swatchDark;
}

export interface StyleTarget {
  dataset?: Record<string, string | undefined>;
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): void;
  };
}

export interface BrandIconPalette {
  base: string;
  mid: string;
  bright: string;
  tab: string;
  line: string;
}

/**
 * Decoupled per-theme/tint icon palettes synced from C:/CyberGems/_Branding/palette.json.
 */
export const BRAND_ICON_PALETTES: Record<ThemeMode, Record<TintId, BrandIconPalette>> = {
  cyberfiles: {
    cyan: { base: '#11161f', mid: '#249bb3', bright: '#5fd4e8', tab: '#7bc6d4', line: '#e6e8ec' },
    blue: { base: '#11161f', mid: '#4b83d6', bright: '#7caef5', tab: '#9fc2f5', line: '#e6e8ec' },
    violet: { base: '#11161f', mid: '#8c6dc7', bright: '#b89ced', tab: '#cab5f2', line: '#e6e8ec' },
    pink: { base: '#11161f', mid: '#c45b8f', bright: '#e88cb8', tab: '#f0b0ce', line: '#e6e8ec' },
    rose: { base: '#11161f', mid: '#c2526b', bright: '#e88298', tab: '#f0a8b8', line: '#e6e8ec' },
    red: { base: '#11161f', mid: '#c45454', bright: '#eb8383', tab: '#f2a8a8', line: '#e6e8ec' },
    coral: { base: '#11161f', mid: '#c76d50', bright: '#eb977a', tab: '#f2b8a2', line: '#e6e8ec' },
    amber: { base: '#11161f', mid: '#bf8b38', bright: '#e5b865', tab: '#edd093', line: '#e6e8ec' },
    green: { base: '#11161f', mid: '#439c68', bright: '#76cc98', tab: '#9fd9b6', line: '#e6e8ec' },
    silver: { base: '#11161f', mid: '#87919e', bright: '#bcc5d1', tab: '#d2d8e0', line: '#e6e8ec' },
  },
  gray: {
    cyan: { base: '#1c1c20', mid: '#249bb3', bright: '#5fd4e8', tab: '#7bc6d4', line: '#e2e2e6' },
    blue: { base: '#1c1c20', mid: '#4b83d6', bright: '#7caef5', tab: '#9fc2f5', line: '#e2e2e6' },
    violet: { base: '#1c1c20', mid: '#8c6dc7', bright: '#b89ced', tab: '#cab5f2', line: '#e2e2e6' },
    pink: { base: '#1c1c20', mid: '#c45b8f', bright: '#e88cb8', tab: '#f0b0ce', line: '#e2e2e6' },
    rose: { base: '#1c1c20', mid: '#c2526b', bright: '#e88298', tab: '#f0a8b8', line: '#e2e2e6' },
    red: { base: '#1c1c20', mid: '#c45454', bright: '#eb8383', tab: '#f2a8a8', line: '#e2e2e6' },
    coral: { base: '#1c1c20', mid: '#c76d50', bright: '#eb977a', tab: '#f2b8a2', line: '#e2e2e6' },
    amber: { base: '#1c1c20', mid: '#bf8b38', bright: '#e5b865', tab: '#edd093', line: '#e2e2e6' },
    green: { base: '#1c1c20', mid: '#439c68', bright: '#76cc98', tab: '#9fd9b6', line: '#e2e2e6' },
    silver: { base: '#1c1c1c', mid: '#8e8e8e', bright: '#c2c2c2', tab: '#d6d6d6', line: '#e2e2e2' },
  },
  light: {
    cyan: { base: '#1a2430', mid: '#1f8499', bright: '#1993ad', tab: '#5cb3c4', line: '#f0f3f7' },
    blue: { base: '#19202e', mid: '#3b6fc2', bright: '#3f78d1', tab: '#7fa6e0', line: '#f0f4fa' },
    violet: { base: '#1e1a2b', mid: '#7658b5', bright: '#7e5ec2', tab: '#a892d6', line: '#f4f1fa' },
    pink: { base: '#241821', mid: '#b0487c', bright: '#bd4d85', tab: '#d689b0', line: '#f8f0f5' },
    rose: { base: '#24181e', mid: '#b0405a', bright: '#bd4560', tab: '#d68396', line: '#f8f0f3' },
    red: { base: '#241818', mid: '#b04545', bright: '#bd4a4a', tab: '#d68989', line: '#f8f1f1' },
    coral: { base: '#211c1e', mid: '#b55b3e', bright: '#c46243', tab: '#d99882', line: '#f5f2f0' },
    amber: { base: '#241e16', mid: '#a67326', bright: '#b87e28', tab: '#cfa96b', line: '#f8f5ee' },
    green: { base: '#18241e', mid: '#338556', bright: '#37945e', tab: '#76b891', line: '#f0f7f2' },
    silver: { base: '#1f242c', mid: '#7a8391', bright: '#626c7a', tab: '#a5adb8', line: '#f1f3f6' },
  },
};

export function getBrandPalette(tintId: unknown, theme: ThemeMode): BrandIconPalette {
  const resolved = normalizeTintId(tintId);
  return BRAND_ICON_PALETTES[theme][resolved];
}

export function applyBrandTokens(
  target: StyleTarget,
  tintId: unknown,
  theme: ThemeMode,
  textPrimaryVar = 'var(--color-neutral-100)',
): void {
  const palette = getBrandPalette(tintId, theme);
  target.style.setProperty('--brand-base', palette.base);
  target.style.setProperty('--brand-mid', palette.mid);
  target.style.setProperty('--brand-bright', palette.bright);
  target.style.setProperty('--brand-tab', palette.tab);
  target.style.setProperty('--brand-line', palette.line);
  target.style.setProperty(
    '--brand-wordmark-suffix',
    `color-mix(in srgb, var(--brand-bright) 55%, ${textPrimaryVar})`,
  );
}

export function applyAppTint(target: StyleTarget, tintId: unknown, theme: ThemeMode): void {
  const tint = getTint(tintId);
  if (target.dataset) {
    target.dataset.tint = tint.id;
  }

  applyBrandTokens(target, tint.id, theme, 'var(--color-neutral-100)');

  // Native cyberfiles/light cyan tokens stay in CSS so static palette guards apply cleanly.
  if (tint.id === DEFAULT_TINT && theme !== 'gray') {
    for (const step of STEPS) {
      target.style.removeProperty(`--color-cyan-${step}`);
    }
    return;
  }

  const scale = theme === 'light' ? tint.lightScale : tint.darkScale;
  for (const step of STEPS) {
    target.style.setProperty(`--color-cyan-${step}`, scale[step]);
  }
}

export function applyTrayTint(target: StyleTarget, tintId: unknown, theme: ThemeMode): void {
  const tint = getTint(tintId);
  const tokens = theme === 'light' ? tint.trayLight : tint.trayDark;
  target.style.setProperty('--tray-accent', tokens.accent);
  target.style.setProperty('--tray-accent-rgb', tokens.accentRgb);
  target.style.setProperty('--tray-border', `rgba(${tokens.accentRgb}, 0.18)`);
  target.style.setProperty('--tray-border-bright', `rgba(${tokens.accentRgb}, 0.45)`);
  applyBrandTokens(target, tint.id, theme, 'var(--tray-text-hi)');
}

/** Keep the accent hue, darkening only as far as white foreground ink requires. */
export function withReadableWhiteText(hex: string): string {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  for (let step = 100; step >= 0; step -= 1) {
    const rgb = channels.map((channel) => Math.round((channel * step) / 100));
    const linear = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    if (1.05 / (luminance + 0.05) >= 4.5) {
      return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '#000000';
}

export function applyPinTint(target: StyleTarget, tintId: unknown, theme: ThemeMode): void {
  const tint = getTint(tintId);
  const tokens = theme === 'light' ? tint.trayLight : tint.trayDark;
  target.style.setProperty('--pin-accent', tokens.accentLight);
  target.style.setProperty('--pin-accent-light', tokens.accent);
  target.style.setProperty('--pin-accent-rgb', tokens.accentRgb);
  target.style.setProperty('--pin-accent-dim', `rgba(${tokens.accentRgb}, ${theme === 'light' ? '0.12' : '0.16'})`);
  target.style.setProperty('--pin-border', `rgba(${tokens.accentRgb}, 0.22)`);
  target.style.setProperty('--pin-border-strong', `rgba(${tokens.accentRgb}, 0.42)`);
  target.style.setProperty('--pin-primary-fill', withReadableWhiteText(tokens.accentLight));
  applyBrandTokens(target, tint.id, theme, 'var(--pin-text)');
}
