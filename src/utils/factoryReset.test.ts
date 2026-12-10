import assert from 'node:assert/strict';
import test from 'node:test';
import { resetLocalPreferences } from './factoryReset';

/** A storage good enough for the sweep: it has to report `length` and `key(i)`. */
function installWindow(entries: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(entries));
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => { values.delete(key); },
    },
  } as unknown as Window & typeof globalThis;
  return { values, restore: () => { globalThis.window = originalWindow; } };
}

test('every CyberFiles preference is removed', () => {
  const env = installWindow({
    cyberfiles_theme: 'light',
    cyberfiles_lang: 'es',
    cyberfiles_auto_check_updates_v1: 'false',
  });
  try {
    assert.equal(resetLocalPreferences(), 3);
    assert.equal(env.values.size, 0);
  } finally {
    env.restore();
  }
});

test('keys that belong to another app are untouched', () => {
  const env = installWindow({
    cyberfiles_theme: 'light',
    'other_app_setting': 'keep',
    'cyber': 'keep',
    'cyberfiles': 'not a preference prefix match',
  });
  try {
    assert.equal(resetLocalPreferences(), 1);
    // Only the one real preference went; the near-misses stayed.
    assert.equal(env.values.get('other_app_setting'), 'keep');
    assert.equal(env.values.get('cyber'), 'keep');
    assert.equal(env.values.get('cyberfiles'), 'not a preference prefix match');
  } finally {
    env.restore();
  }
});

test('the three bookkeeping keys survive a reset', () => {
  const env = installWindow({
    cyberfiles_theme: 'light',
    // Onboarding, the launch session id and the date-format migration flag are
    // not preferences: replaying them is not what a factory reset means.
    cyberfiles_onboarding_complete: 'true',
    cyberfiles_startup_session_v1: 'session-42',
    cyberfiles_date_format_system_default_migrated_v1: 'true',
  });
  try {
    assert.equal(resetLocalPreferences(), 1);
    assert.equal(env.values.get('cyberfiles_onboarding_complete'), 'true');
    assert.equal(env.values.get('cyberfiles_startup_session_v1'), 'session-42');
    assert.equal(env.values.get('cyberfiles_date_format_system_default_migrated_v1'), 'true');
    assert.equal(env.values.has('cyberfiles_theme'), false);
  } finally {
    env.restore();
  }
});

test('a key added tomorrow is swept without touching this file', () => {
  const env = installWindow({ cyberfiles_something_added_later_v1: '1' });
  try {
    // The sweep is by prefix on purpose: a setting added after this code was
    // written must still be reset.
    assert.equal(resetLocalPreferences(), 1);
    assert.equal(env.values.size, 0);
  } finally {
    env.restore();
  }
});

test('an empty storage resets nothing and does not throw', () => {
  const env = installWindow({});
  try {
    assert.equal(resetLocalPreferences(), 0);
  } finally {
    env.restore();
  }
});

test('the count matches the keys actually removed', () => {
  const env = installWindow({
    cyberfiles_a: '1',
    cyberfiles_b: '2',
    cyberfiles_onboarding_complete: 'true',
  });
  try {
    assert.equal(resetLocalPreferences(), 2);
    assert.equal(env.values.size, 1, 'only the preserved key is left');
  } finally {
    env.restore();
  }
});

test('a blocked storage reports zero instead of throwing', () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      get length() { throw new Error('blocked'); },
      key: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    },
  } as unknown as Window & typeof globalThis;
  try {
    assert.equal(resetLocalPreferences(), 0);
  } finally {
    globalThis.window = originalWindow;
  }
});
