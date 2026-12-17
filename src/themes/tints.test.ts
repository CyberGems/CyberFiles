import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TINT,
  TINT_IDS,
  TINTS,
  applyAppTint,
  applyPinTint,
  applyTrayTint,
  normalizeTintId,
  type StyleTarget,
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
  assert.ok(TINT_IDS.includes('coral'));
  assert.ok(TINT_IDS.includes('silver'));
  assert.equal(TINTS.length, TINT_IDS.length);
});

test('unknown tint ids fall back to cyan', () => {
  for (const value of [undefined, null, '', 'teal', 'magenta', 42, {}]) {
    assert.equal(normalizeTintId(value), 'cyan');
  }
  assert.equal(normalizeTintId('coral'), 'coral');
  assert.equal(normalizeTintId('violet'), 'violet');
  assert.equal(normalizeTintId('silver'), 'silver');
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
  assert.equal(props.size, 0);

  applyAppTint(target, 'silver', 'light');
  assert.equal(props.get('--color-cyan-500'), 'oklch(0.45 0 0)');
});

test('applyTrayTint and applyPinTint preserve tints on gray and apply silver cleanly', () => {
  const tray = createTarget();
  applyTrayTint(tray.target, 'amber', 'gray');
  assert.equal(tray.props.get('--tray-accent'), '#fcd34d');
  assert.equal(tray.props.get('--tray-accent-rgb'), '251, 191, 36');

  applyTrayTint(tray.target, 'silver', 'gray');
  assert.equal(tray.props.get('--tray-accent'), '#cbd5e1');

  const pin = createTarget();
  applyPinTint(pin.target, 'violet', 'gray');
  assert.equal(pin.props.get('--pin-accent'), '#c084fc');
  assert.equal(pin.props.get('--pin-accent-light'), '#d8b4fe');
  applyPinTint(pin.target, 'silver', 'light');
  assert.equal(pin.props.get('--pin-accent'), '#374151');
  assert.equal(pin.props.get('--pin-accent-light'), '#4b5563');
});
