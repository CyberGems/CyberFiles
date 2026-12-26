import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readSettingsGroupOpenPreference,
  readSettingsGroupOpenPreferences,
  SETTINGS_GROUP_STORAGE_KEY,
  writeSettingsGroupOpenPreference,
} from './settingsGroupPreferences';

function installWindow(initial?: Record<string, string>, failStorage = false) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const storage = {
    getItem: (key: string) => {
      if (failStorage) throw new Error('storage unavailable');
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (failStorage) throw new Error('storage unavailable');
      values.set(key, value);
    },
  };
  globalThis.localStorage = storage as unknown as Storage;
  globalThis.window = { localStorage: storage } as unknown as Window & typeof globalThis;
  return {
    values,
    restore: () => {
      globalThis.window = originalWindow;
      globalThis.localStorage = originalStorage;
    },
  };
}

test('reads only valid persisted group states', () => {
  const env = installWindow({
    [SETTINGS_GROUP_STORAGE_KEY]: JSON.stringify({
      'appearance.interface': true,
      'appearance.fileListAppearance': false,
      'broken key': true,
      'system.suite': 'yes',
      'navigation.tabs': 1,
    }),
  });
  try {
    assert.deepEqual(readSettingsGroupOpenPreferences(), {
      'appearance.interface': true,
      'appearance.fileListAppearance': false,
    });
    assert.equal(readSettingsGroupOpenPreference('appearance.interface'), true);
    assert.equal(readSettingsGroupOpenPreference('appearance.theme'), undefined);
  } finally {
    env.restore();
  }
});

test('malformed or unavailable storage falls back to defaults', () => {
  const corrupted = installWindow({ [SETTINGS_GROUP_STORAGE_KEY]: '{not json' });
  try {
    assert.deepEqual(readSettingsGroupOpenPreferences(), {});
    assert.equal(readSettingsGroupOpenPreference('appearance.interface'), undefined);
  } finally {
    corrupted.restore();
  }

  const unavailable = installWindow(undefined, true);
  try {
    assert.deepEqual(readSettingsGroupOpenPreferences(), {});
    assert.doesNotThrow(() => writeSettingsGroupOpenPreference('appearance.interface', false));
  } finally {
    unavailable.restore();
  }
});

test('writing one group preserves the rest of the stored preferences', () => {
  const env = installWindow();
  try {
    writeSettingsGroupOpenPreference('appearance.interface', true);
    writeSettingsGroupOpenPreference('system.windowsIntegration', false);
    assert.deepEqual(JSON.parse(env.values.get(SETTINGS_GROUP_STORAGE_KEY) ?? '{}'), {
      'appearance.interface': true,
      'system.windowsIntegration': false,
    });
    writeSettingsGroupOpenPreference('appearance.interface', false);
    assert.equal(readSettingsGroupOpenPreference('appearance.interface'), false);
    assert.equal(readSettingsGroupOpenPreference('system.windowsIntegration'), false);
  } finally {
    env.restore();
  }
});

test('invalid group ids are ignored without touching storage', () => {
  const env = installWindow();
  try {
    writeSettingsGroupOpenPreference('__proto__', true);
    writeSettingsGroupOpenPreference('', true);
    assert.equal(env.values.has(SETTINGS_GROUP_STORAGE_KEY), false);
  } finally {
    env.restore();
  }
});
