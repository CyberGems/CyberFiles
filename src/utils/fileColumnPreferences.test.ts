import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_FILE_COLUMN_LAYOUT,
  DEFAULT_FILE_COLUMN_WIDTHS,
  FILE_COLUMN_LAYOUT_STORAGE_KEY,
  FILE_COLUMN_WIDTHS_STORAGE_KEY,
  readPaneColumnPreferences,
} from './fileColumnPreferences';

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

test('a pane with nothing saved gets the default order and widths', () => {
  const env = installWindow();
  try {
    const preferences = readPaneColumnPreferences('left');
    assert.deepEqual(preferences.layout, DEFAULT_FILE_COLUMN_LAYOUT);
    assert.deepEqual(preferences.widths, DEFAULT_FILE_COLUMN_WIDTHS);
  } finally {
    env.restore();
  }
});

test('the order the user dragged survives a reload', () => {
  // This is the shape the header drag writes. Rebuilding the order from a
  // canonical list would put `extension` back in front.
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({
      order: ['size', 'name', 'type', 'extension', 'created', 'modified', 'attributes'],
      visible: ['size', 'name', 'type'],
    }),
  });
  try {
    const layout = readPaneColumnPreferences('left').layout;
    assert.deepEqual(layout.order, ['size', 'name', 'type', 'extension', 'created', 'modified', 'attributes']);
    assert.deepEqual(layout.visible, ['size', 'name', 'type']);
  } finally {
    env.restore();
  }
});

test('hiding every column does not bring one back', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({ visible: [] }),
  });
  try {
    // A user who unchecked all seven asked for an empty list; the module floors
    // it at `name` and must not re-add `type` on the way.
    assert.deepEqual(readPaneColumnPreferences('left').layout.visible, ['name']);
  } finally {
    env.restore();
  }
});

test('a file written before the type column existed still shows it', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({
      order: ['extension', 'name', 'size', 'created', 'modified', 'attributes'],
      visible: ['name', 'size'],
    }),
  });
  try {
    // The order predates `type`, and the file lists visible columns, so the
    // back-fill applies.
    assert.ok(readPaneColumnPreferences('left').layout.visible.includes('type'));
  } finally {
    env.restore();
  }
});

test('a saved order that repeats a column is deduplicated', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({ order: ['size', 'size', 'name'], visible: ['size', 'name'] }),
  });
  try {
    const { order } = readPaneColumnPreferences('left').layout;
    assert.equal(new Set(order).size, order.length);
    assert.equal(order.length, 7, 'still one entry per known column');
    assert.equal(order[0], 'size');
    assert.equal(order[1], 'name');
  } finally {
    env.restore();
  }
});

test('columns missing from a saved order are appended, not lost', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({ order: ['name'], visible: ['name'] }),
  });
  try {
    const { order } = readPaneColumnPreferences('left').layout;
    assert.equal(order[0], 'name');
    assert.equal(order.length, 7);
  } finally {
    env.restore();
  }
});

test('unknown column names in a saved order are ignored', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({ order: ['bogus', 'name'], visible: ['name'] }),
  });
  try {
    const { order } = readPaneColumnPreferences('left').layout;
    assert.equal(order.includes('bogus' as never), false);
    assert.equal(order[0], 'name');
  } finally {
    env.restore();
  }
});

test('widths are clamped into their range and an auto name stays auto', () => {
  const env = installWindow({
    [`${FILE_COLUMN_WIDTHS_STORAGE_KEY}_left`]: JSON.stringify({
      name: null,
      size: 1,
      type: 99999,
      created: 'wide',
    }),
  });
  try {
    const widths = readPaneColumnPreferences('left').widths;
    assert.equal(widths.name, null, 'auto width survives');
    assert.equal(widths.size, 56);
    assert.equal(widths.type, 500);
    // A value that is not a number takes the default instead of becoming NaN.
    assert.equal(widths.created, DEFAULT_FILE_COLUMN_WIDTHS.created);
  } finally {
    env.restore();
  }
});

test('each pane keeps its own layout', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: JSON.stringify({ order: ['name', 'size'], visible: ['name'] }),
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_right`]: JSON.stringify({ order: ['size', 'name'], visible: ['size'] }),
  });
  try {
    assert.equal(readPaneColumnPreferences('left').layout.order[0], 'name');
    assert.equal(readPaneColumnPreferences('right').layout.order[0], 'size');
  } finally {
    env.restore();
  }
});

test('a corrupted saved layout falls back to the defaults', () => {
  const env = installWindow({
    [`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_left`]: '{not json',
    [`${FILE_COLUMN_WIDTHS_STORAGE_KEY}_left`]: '[]',
  });
  try {
    const preferences = readPaneColumnPreferences('left');
    assert.deepEqual(preferences.layout, DEFAULT_FILE_COLUMN_LAYOUT);
    assert.deepEqual(preferences.widths, DEFAULT_FILE_COLUMN_WIDTHS);
  } finally {
    env.restore();
  }
});
