import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addFilterHistoryEntry,
  clearFilterHistory,
  readFilterHistory,
  readPinnedFilters,
  removeFilterHistoryEntry,
  removePinnedFilter,
  togglePinnedFilter,
} from './filterHistory';

const HISTORY_KEY = 'cyberfiles_pane_filter_history_v1';
const PINS_KEY = 'cyberfiles_pane_filter_pins_v1';

/**
 * A `window` with the two methods this module uses, plus an event counter.
 *
 * The module reads the bare `localStorage` global, the same as the rest of the
 * app, so the harness replaces both that and `window.localStorage`: in the
 * webview they are the same object, but in Node neither exists.
 */
function installWindow(initial?: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const events: string[] = [];
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  globalThis.localStorage = storage as unknown as Storage;
  globalThis.window = {
    localStorage: storage,
    dispatchEvent: (event: Event) => { events.push(event.type); return true; },
  } as unknown as Window & typeof globalThis;
  return {
    values,
    events,
    restore: () => {
      globalThis.window = originalWindow;
      globalThis.localStorage = originalStorage;
    },
  };
}

test('adds entries newest first and drops the oldest past the limit', () => {
  const env = installWindow();
  try {
    for (let index = 0; index < 20; index += 1) addFilterHistoryEntry(`query ${index}`);
    const history = readFilterHistory();
    assert.equal(history.length, 15, 'the list is capped');
    assert.equal(history[0], 'query 19', 'the newest is first');
    assert.equal(history[14], 'query 5', 'the oldest five fell off');
  } finally {
    env.restore();
  }
});

test('re-adding an entry moves it to the top without duplicating it', () => {
  const env = installWindow();
  try {
    addFilterHistoryEntry('alpha');
    addFilterHistoryEntry('beta');
    const after = addFilterHistoryEntry('alpha');
    assert.deepEqual(after, ['alpha', 'beta']);
  } finally {
    env.restore();
  }
});

test('matching ignores case but the stored spelling is the one typed', () => {
  const env = installWindow();
  try {
    addFilterHistoryEntry('Report');
    const after = addFilterHistoryEntry('report');
    assert.deepEqual(after, ['report'], 'case-insensitive match replaces the entry');
    assert.equal(readFilterHistory()[0], 'report');
  } finally {
    env.restore();
  }
});

test('blank and oversized queries are refused', () => {
  const env = installWindow();
  try {
    assert.deepEqual(addFilterHistoryEntry('   '), []);
    assert.deepEqual(readFilterHistory(), [], 'nothing was stored');
    assert.deepEqual(addFilterHistoryEntry('x'.repeat(201)), []);
    // Exactly at the limit is still accepted.
    const atLimit = 'y'.repeat(200);
    assert.deepEqual(addFilterHistoryEntry(atLimit), [atLimit]);
  } finally {
    env.restore();
  }
});

test('stored queries are trimmed and cleaned on read', () => {
  const env = installWindow({
    [HISTORY_KEY]: JSON.stringify(['  spaced  ', '', 42, null, 'SPACED', 'ok', 'z'.repeat(300)]),
  });
  try {
    // Trimming happens per entry, duplicates collapse case-insensitively and
    // anything that is not a usable string is skipped.
    assert.deepEqual(readFilterHistory(), ['spaced', 'ok']);
  } finally {
    env.restore();
  }
});

test('a corrupted store reads as empty instead of throwing', () => {
  const env = installWindow({ [HISTORY_KEY]: '{not json', [PINS_KEY]: 'also broken' });
  try {
    assert.deepEqual(readFilterHistory(), []);
    assert.deepEqual(readPinnedFilters(), []);
  } finally {
    env.restore();
  }
});

test('removing an entry persists only when something changed', () => {
  const env = installWindow();
  try {
    addFilterHistoryEntry('keep');
    addFilterHistoryEntry('drop');
    env.events.length = 0;
    const next = removeFilterHistoryEntry('DROP');
    assert.deepEqual(next, ['keep']);
    assert.equal(env.events.length, 1, 'a real change notifies subscribers');

    env.events.length = 0;
    const unchanged = removeFilterHistoryEntry('absent');
    assert.deepEqual(unchanged, ['keep']);
    assert.equal(env.events.length, 0, 'a no-op does not notify');
  } finally {
    env.restore();
  }
});

test('clearing empties the history and notifies', () => {
  const env = installWindow();
  try {
    addFilterHistoryEntry('something');
    env.events.length = 0;
    assert.deepEqual(clearFilterHistory(), []);
    assert.deepEqual(readFilterHistory(), []);
    assert.equal(env.events.length, 1);
  } finally {
    env.restore();
  }
});

test('pins toggle on and off, newest first and capped separately', () => {
  const env = installWindow();
  try {
    assert.deepEqual(togglePinnedFilter('one'), ['one']);
    assert.deepEqual(togglePinnedFilter('two'), ['two', 'one']);
    // Toggling the same filter again removes it, matching without case.
    assert.deepEqual(togglePinnedFilter('TWO'), ['one']);

    for (let index = 0; index < 20; index += 1) togglePinnedFilter(`pin ${index}`);
    assert.equal(readPinnedFilters().length, 10, 'pins have their own, smaller limit');
    // Pins and history are separate stores.
    assert.deepEqual(readFilterHistory(), []);
  } finally {
    env.restore();
  }
});

test('removing a pin is case-insensitive and skips the write when absent', () => {
  const env = installWindow();
  try {
    togglePinnedFilter('Keep');
    env.events.length = 0;
    assert.deepEqual(removePinnedFilter('absent'), ['Keep']);
    assert.equal(env.events.length, 0);
    assert.deepEqual(removePinnedFilter('keep'), []);
    assert.equal(env.events.length, 1);
  } finally {
    env.restore();
  }
});

test('a blocked storage leaves the module usable', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const blocked = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  globalThis.localStorage = blocked as unknown as Storage;
  globalThis.window = {
    localStorage: blocked,
    dispatchEvent: () => true,
  } as unknown as Window & typeof globalThis;
  try {
    assert.deepEqual(readFilterHistory(), []);
    // Writing fails silently, but the caller still gets the intended list.
    assert.deepEqual(addFilterHistoryEntry('query'), ['query']);
    assert.deepEqual(togglePinnedFilter('pin'), ['pin']);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});
