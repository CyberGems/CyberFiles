import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DELETE_CONFIRMATION,
  DELETE_CONFIRMATION_STORAGE_KEY,
  readDeleteConfirmation,
  writeDeleteConfirmation,
} from './deletePreferences';

/** Installs a `window` with the storage methods this module reads. */
function installWindow(initial?: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  } as unknown as Window & typeof globalThis;
  return { values, restore: () => { globalThis.window = originalWindow; } };
}

test('with nothing saved the dialog asks, and deleting is to the recycle bin', () => {
  const env = installWindow();
  try {
    assert.deepEqual(readDeleteConfirmation(), DEFAULT_DELETE_CONFIRMATION);
    assert.equal(readDeleteConfirmation().ask, true);
    assert.equal(readDeleteConfirmation().permanently, false);
  } finally {
    env.restore();
  }
});

test('the preference round-trips', () => {
  const env = installWindow();
  try {
    writeDeleteConfirmation({ ask: false, permanently: true });
    assert.deepEqual(readDeleteConfirmation(), { ask: false, permanently: true });
  } finally {
    env.restore();
  }
});

test('a missing field takes its default instead of becoming undefined', () => {
  const env = installWindow({ [DELETE_CONFIRMATION_STORAGE_KEY]: JSON.stringify({ ask: false }) });
  try {
    // A file written before `permanently` existed still reads correctly.
    assert.deepEqual(readDeleteConfirmation(), { ask: false, permanently: false });
  } finally {
    env.restore();
  }
});

test('a value that is not a boolean is ignored', () => {
  const env = installWindow({
    [DELETE_CONFIRMATION_STORAGE_KEY]: JSON.stringify({ ask: 'false', permanently: 1 }),
  });
  try {
    // Neither string "false" nor 1 is a boolean; both fall back rather than
    // being coerced, which would silently change the dialog.
    assert.deepEqual(readDeleteConfirmation(), DEFAULT_DELETE_CONFIRMATION);
  } finally {
    env.restore();
  }
});

test('a corrupted store reads as the default', () => {
  const env = installWindow({ [DELETE_CONFIRMATION_STORAGE_KEY]: '{not json' });
  try {
    assert.deepEqual(readDeleteConfirmation(), DEFAULT_DELETE_CONFIRMATION);
  } finally {
    env.restore();
  }
});

test('a blocked storage does not throw on read or write', () => {
  const originalWindow = globalThis.window;
  const blocked = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };
  globalThis.window = { localStorage: blocked } as unknown as Window & typeof globalThis;
  try {
    assert.deepEqual(readDeleteConfirmation(), DEFAULT_DELETE_CONFIRMATION);
    assert.doesNotThrow(() => writeDeleteConfirmation({ ask: false, permanently: true }));
  } finally {
    globalThis.window = originalWindow;
  }
});
