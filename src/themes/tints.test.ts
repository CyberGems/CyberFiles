import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRAND_ICON_PALETTES,
  DEFAULT_TINT,
  TINT_IDS,
  TINTS,
  applyAppTint,
  applyPinTint,
  applyTrayTint,
  normalizeTintId,
  previewAccentFor,
  withReadableWhiteText,
  type StyleTarget,
  type ThemeMode,
} from './tints.ts';

function createTarget() {
  const props = new Map<string, string>();
  const target: StyleTarget & { dataset: Record<string, string | undefined> } = {
    dataset: {},
    style: {
      setProperty: (name, value) => props.set(name, value),
      removeProperty: (name) => props.delete(name),
    },
  };
  return { props, target };
}

test('cyan is first and default, and silver and coral are included', () => {
  assert.equal(DEFAULT_TINT, 'cyan');
  assert.equal(TINT_IDS[0], 'cyan');
  assert.equal(TINTS[0].id, 'cyan');
  assert.equal(TINT_IDS.length, 10, 'The suite standard is ten tints');
  assert.ok(TINT_IDS.includes('coral'));
  assert.ok(TINT_IDS.includes('pink'));
  assert.ok(TINT_IDS.includes('red'));
  assert.ok(TINT_IDS.includes('silver'));
  assert.equal(TINTS.length, TINT_IDS.length);
});

test('every pair of tints is visibly apart on both swatch faces', () => {
  // Two swatches that differ only in name are a trap: the colour is the whole
  // control. The floor is the one SUITE-TINTS.md sets (CIE Lab distance 20).
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)).map(c => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
  };
  const deltaE = (a: string, b: string) => {
    const [l1, a1, b1] = lab(a);
    const [l2, a2, b2] = lab(b);
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
  };

  for (let i = 0; i < TINTS.length; i += 1) {
    for (let j = i + 1; j < TINTS.length; j += 1) {
      for (const face of ['swatchDark', 'swatchLight'] as const) {
        const distance = deltaE(TINTS[i][face], TINTS[j][face]);
        assert.ok(
          distance >= 20,
          `${TINTS[i].id}/${TINTS[j].id} on ${face} are only ${distance.toFixed(1)} apart`,
        );
      }
    }
  }
});

test('unknown tint ids fall back to cyan', () => {
  for (const value of [undefined, null, '', 'teal', 'magenta', 42, {}]) {
    assert.equal(normalizeTintId(value), 'cyan');
  }
  assert.equal(normalizeTintId('coral'), 'coral');
  assert.equal(normalizeTintId('violet'), 'violet');
  assert.equal(normalizeTintId('silver'), 'silver');
});

test('theme previews follow the live tint on both faces', () => {
  assert.equal(previewAccentFor('cyan', 'cyberfiles'), '#22d3ee');
  assert.equal(previewAccentFor('rose', 'cyberfiles'), '#fb7185');
  assert.equal(previewAccentFor('rose', 'gray'), '#fb7185');
  assert.equal(previewAccentFor('rose', 'light'), '#be123c');
  assert.equal(previewAccentFor('silver', 'light'), '#4b5563');
  assert.equal(previewAccentFor('missing', 'cyberfiles'), '#22d3ee');
});

test('applyAppTint honors tints in gray, clears default cyan on cyberfiles/light, and supports silver', () => {
  const { props, target } = createTarget();

  applyAppTint(target, 'coral', 'cyberfiles');
  assert.equal(target.dataset.tint, 'coral');
  assert.ok(props.get('--color-cyan-400')?.includes('34)'));

  applyAppTint(target, 'rose', 'cyberfiles');
  assert.equal(target.dataset.tint, 'rose');
  assert.ok(props.get('--color-cyan-400')?.includes('12)'));

  applyAppTint(target, 'rose', 'gray');
  assert.equal(target.dataset.tint, 'rose');
  assert.ok(props.get('--color-cyan-400')?.includes('12)'));

  applyAppTint(target, 'cyan', 'gray');
  assert.equal(target.dataset.tint, 'cyan');
  assert.ok(props.get('--color-cyan-400')?.includes('195)'));

  applyAppTint(target, 'silver', 'gray');
  assert.equal(target.dataset.tint, 'silver');
  assert.equal(props.get('--color-cyan-400'), 'oklch(0.789 0 0)');

  applyAppTint(target, 'cyan', 'cyberfiles');
  assert.equal(target.dataset.tint, 'cyan');
  const cyanProps = [...props.keys()].filter(key => key.startsWith('--color-cyan-'));
  assert.equal(cyanProps.length, 0);
  assert.equal(props.get('--brand-mid'), BRAND_ICON_PALETTES.cyberfiles.cyan.mid);
  assert.equal(props.get('--brand-wordmark-suffix'), 'color-mix(in srgb, var(--brand-bright) 55%, var(--color-neutral-100))');

  applyAppTint(target, 'silver', 'light');
  assert.equal(props.get('--color-cyan-500'), 'oklch(0.45 0 0)');
  assert.equal(props.get('--brand-mid'), BRAND_ICON_PALETTES.light.silver.mid);
});

test('applyTrayTint and applyPinTint preserve tints on gray and apply silver cleanly', () => {
  const tray = createTarget();
  applyTrayTint(tray.target, 'amber', 'gray');
  assert.equal(tray.props.get('--tray-accent'), '#fcd34d');
  assert.equal(tray.props.get('--tray-accent-rgb'), '251, 191, 36');
  assert.equal(tray.props.get('--brand-mid'), BRAND_ICON_PALETTES.gray.amber.mid);
  assert.equal(tray.props.get('--brand-wordmark-suffix'), 'color-mix(in srgb, var(--brand-bright) 55%, var(--tray-text-hi))');

  applyTrayTint(tray.target, 'silver', 'gray');
  assert.equal(tray.props.get('--tray-accent'), '#cbd5e1');
  assert.equal(tray.props.get('--brand-mid'), BRAND_ICON_PALETTES.gray.silver.mid);

  const pin = createTarget();
  applyPinTint(pin.target, 'violet', 'gray');
  assert.equal(pin.props.get('--pin-accent'), '#c084fc');
  assert.equal(pin.props.get('--pin-accent-light'), '#d8b4fe');
  assert.equal(pin.props.get('--pin-primary-fill'), '#8e62ba');
  assert.equal(pin.props.get('--brand-mid'), BRAND_ICON_PALETTES.gray.violet.mid);
  assert.equal(pin.props.get('--brand-wordmark-suffix'), 'color-mix(in srgb, var(--brand-bright) 55%, var(--pin-text))');
  applyPinTint(pin.target, 'silver', 'light');
  assert.equal(pin.props.get('--pin-accent'), '#374151');
  assert.equal(pin.props.get('--pin-accent-light'), '#4b5563');
  assert.equal(pin.props.get('--pin-primary-fill'), '#374151');
});

test('applyPinTint sets --pin-primary-fill with WCAG AA contrast against white for every tint and theme', () => {
  const contrastAgainstWhite = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (luminance + 0.05);
  };

  assert.equal(withReadableWhiteText('#0e7490'), '#0e7490');
  assert.equal(withReadableWhiteText('#22d3ee'), '#158191');
  assert.equal(withReadableWhiteText('#cbd5e1'), '#72777e');
  assert.equal(withReadableWhiteText('#ffffff'), '#757575');

  const themes: ThemeMode[] = ['cyberfiles', 'gray', 'light'];
  for (const theme of themes) {
    for (const tintId of TINT_IDS) {
      const { props, target } = createTarget();
      applyPinTint(target, tintId, theme);
      const fill = props.get('--pin-primary-fill');
      assert.ok(fill && /^#[0-9a-f]{6}$/.test(fill), `Expected hex --pin-primary-fill for ${theme}/${tintId}, got ${fill}`);
      const ratio = contrastAgainstWhite(fill);
      assert.ok(ratio >= 4.5, `Expected ${theme}/${tintId} fill ${fill} contrast >= 4.5, got ${ratio.toFixed(2)}`);
    }
  }
});

test('BRAND_ICON_PALETTES defines every theme and tint and keeps gray silver monochrome', () => {
  const themes: ThemeMode[] = ['cyberfiles', 'gray', 'light'];
  for (const theme of themes) {
    for (const tintId of TINT_IDS) {
      const palette = BRAND_ICON_PALETTES[theme][tintId];
      for (const value of Object.values(palette)) {
        assert.match(value, /^#[0-9a-f]{6}$/);
      }
    }
  }
  for (const value of Object.values(BRAND_ICON_PALETTES.gray.silver)) {
    const r = value.slice(1, 3);
    const g = value.slice(3, 5);
    const b = value.slice(5, 7);
    assert.equal(r, g, `Expected monochrome gray.silver token, got ${value}`);
    assert.equal(g, b, `Expected monochrome gray.silver token, got ${value}`);
  }
});
