import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LAYOUT_PROFILE_ID,
  DEFAULT_LAYOUT_SNAPSHOT,
  DEFAULT_SESSION_PROFILE_ID,
  defaultSessionSnapshot,
  normalizeLayoutSnapshot,
  normalizeSessionSnapshot,
  readWorkspaceProfileStore,
  WORKSPACE_PROFILES_STORAGE_KEY,
} from './workspaceProfiles';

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
  return {
    values,
    restore: () => { globalThis.window = originalWindow; },
  };
}

test('a missing layout snapshot normalizes to the shipped defaults', () => {
  for (const missing of [null, 'not an object', undefined]) {
    const snapshot = normalizeLayoutSnapshot(missing);
    assert.equal(snapshot.layout, DEFAULT_LAYOUT_SNAPSHOT.layout);
    assert.equal(snapshot.tabStripPosition, DEFAULT_LAYOUT_SNAPSHOT.tabStripPosition);
    assert.equal(snapshot.previewOpen, DEFAULT_LAYOUT_SNAPSHOT.previewOpen);
    assert.equal(snapshot.verticalSplitPercent, DEFAULT_LAYOUT_SNAPSHOT.verticalSplitPercent);
    assert.deepEqual(snapshot.columns.left.layout, DEFAULT_LAYOUT_SNAPSHOT.columns.left.layout);
    // Widths now resolve the same way the pane paints them: `name` stays auto
    // and the rest match the shipped defaults, so a profile and a first boot
    // cannot disagree.
    for (const pane of [snapshot.columns.left, snapshot.columns.right]) {
      assert.equal(pane.widths.name, null);
      assert.equal(pane.widths.size, DEFAULT_LAYOUT_SNAPSHOT.columns.left.widths.size);
      assert.equal(pane.widths.type, DEFAULT_LAYOUT_SNAPSHOT.columns.left.widths.type);
      assert.equal(pane.widths.created, DEFAULT_LAYOUT_SNAPSHOT.columns.left.widths.created);
    }
  }
});

test('an unknown layout, strip position and pane arrangement fall back', () => {
  const snapshot = normalizeLayoutSnapshot({
    layout: 'triple',
    tabStripPosition: 'floating',
    // A single pane is a real option, so it must survive.
    previewOpen: false,
  });
  assert.equal(snapshot.layout, 'dual-vertical');
  assert.equal(snapshot.tabStripPosition, 'top');
  assert.equal(snapshot.previewOpen, false);

  assert.equal(normalizeLayoutSnapshot({ layout: 'single' }).layout, 'single');
  assert.equal(normalizeLayoutSnapshot({ layout: 'dual-horizontal' }).layout, 'dual-horizontal');
  assert.equal(normalizeLayoutSnapshot({ tabStripPosition: 'left' }).tabStripPosition, 'left');
});

test('split percentages are clamped into their usable range', () => {
  const snapshot = normalizeLayoutSnapshot({
    verticalSplitPercent: 500,
    horizontalSplitPercent: -20,
    previewSplitPercent: 0,
    sidebarSplitPercent: 99,
  });
  // Out of range is clamped, not rejected, or a corrupt file would hide a pane.
  assert.equal(snapshot.verticalSplitPercent, 80);
  assert.equal(snapshot.horizontalSplitPercent, 20);
  assert.equal(snapshot.previewSplitPercent, 20);
  assert.equal(snapshot.sidebarSplitPercent, 42);
});

test('a non-finite split falls back to the default instead of clamping NaN', () => {
  const snapshot = normalizeLayoutSnapshot({
    verticalSplitPercent: Number.NaN,
    horizontalSplitPercent: Number.POSITIVE_INFINITY,
  });
  assert.equal(snapshot.verticalSplitPercent, 50);
  assert.equal(snapshot.horizontalSplitPercent, 50);
});

test('column order keeps every known column exactly once', () => {
  const { order } = normalizeLayoutSnapshot({ columns: { left: { layout: { order: ['size', 'name', 'size'] } } } }).columns.left.layout;
  // The saved order is honoured for what it names, and the rest is appended.
  assert.equal(order[0], 'size');
  assert.equal(order[1], 'name');
  assert.equal(new Set(order).size, order.length, 'no column is repeated');
  assert.deepEqual([...order].sort(), ['attributes', 'created', 'extension', 'modified', 'name', 'size', 'type']);
});

test('a saved column order without "type" still shows type, for old files', () => {
  // Files written before the type column existed must not hide it permanently.
  const layout = normalizeLayoutSnapshot({ columns: { left: { layout: { order: ['name', 'size'], visible: ['name', 'size'] } } } }).columns.left.layout;
  assert.ok(layout.visible.includes('type'));
});

test('a layout with no visible column falls back to showing name', () => {
  const layout = normalizeLayoutSnapshot({ columns: { left: { layout: { visible: [] } } } }).columns.left.layout;
  assert.deepEqual(layout.visible, ['name']);
});

test('column widths are clamped, and only the name column may be auto', () => {
  const widths = normalizeLayoutSnapshot({
    columns: { right: { widths: { name: null, size: 5, type: 9999 } } },
  }).columns.right.widths;
  assert.equal(widths.name, null, 'auto width is preserved');
  assert.equal(widths.size, 56, 'too narrow is raised to the minimum');
  assert.equal(widths.type, 500, 'too wide is lowered to the maximum');
  // A missing width takes the default the pane paints on a first boot, so a
  // profile never shrinks a column the user has not touched.
  assert.equal(widths.created, 140);
  assert.equal(widths.modified, 140);
});

test('an unusable name width falls back to auto, not to a fixed size', () => {
  // The pane paints the name column as minmax(100px, 1fr); a saved string or
  // NaN must not turn it into a fixed column.
  for (const name of ['wide', Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
    const { name: width } = normalizeLayoutSnapshot({ columns: { left: { widths: { name } } } }).columns.left.widths;
    assert.equal(width, null, `a name width of ${String(name)} must stay auto`);
  }
});

test('a session snapshot always has at least one tab per pane', () => {
  const session = normalizeSessionSnapshot({ leftTabs: [], rightTabs: [] });
  assert.equal(session.leftTabs.length, 1);
  assert.equal(session.rightTabs.length, 1);
  assert.equal(session.leftTabs[0].id, 'left-session-tab-1');
  assert.equal(session.rightTabs[0].id, 'right-session-tab-1');
});

test('the active tab index stays inside the tabs that exist', () => {
  const session = normalizeSessionSnapshot({
    leftTabs: [{ currentPath: 'C:\\A' }, { currentPath: 'C:\\B' }],
    activeLeftTabIndex: 99,
  });
  assert.equal(session.activeLeftTabIndex, 1, 'an out-of-range index is clamped to the last tab');

  const negative = normalizeSessionSnapshot({ leftTabs: [{ currentPath: 'C:\\A' }], activeLeftTabIndex: -5 });
  assert.equal(negative.activeLeftTabIndex, 0);
});

test('a tab keeps its path, history and style, and drops unknown enum values', () => {
  const session = normalizeSessionSnapshot({
    leftTabs: [{
      id: 'custom',
      title: 'Docs',
      currentPath: 'C:\\Docs',
      history: ['C:\\', 'C:\\Docs'],
      historyIndex: 1,
      sortField: 'bogus',
      sortOrder: 'desc',
      groupBy: 'bogus',
      viewMode: 'gallery',
    }],
  });
  const tab = session.leftTabs[0];
  assert.equal(tab.id, 'custom');
  assert.equal(tab.currentPath, 'C:\\Docs');
  assert.deepEqual(tab.history, ['C:\\', 'C:\\Docs']);
  assert.equal(tab.historyIndex, 1);
  assert.equal(tab.sortField, 'name', 'an unknown sort field falls back to name');
  assert.equal(tab.groupBy, 'none');
  assert.equal(tab.viewMode, 'details');
  // A known order survives.
  assert.equal(tab.sortOrder, 'desc');
});

test('a tab without its own style inherits the tab-level style', () => {
  const session = normalizeSessionSnapshot({
    leftTabs: [{ currentPath: 'C:\\', sortField: 'size', viewMode: 'icons' }],
  });
  const tab = session.leftTabs[0];
  assert.equal(tab.folderStyle?.sortField, 'size');
  assert.equal(tab.folderStyle?.viewMode, 'icons');
  // folderStyleOnEntry is optional and stays absent when it was not saved.
  assert.equal(tab.folderStyleOnEntry, undefined);
});

test('a tab color must be a six-digit hex', () => {
  const session = normalizeSessionSnapshot({
    leftTabs: [
      { tabColor: '#A1B2C3' },
      { tabColor: 'red' },
      { tabColor: '#12345' },
      { tabColor: '#1234567' },
    ],
  });
  assert.equal(session.leftTabs[0].tabColor, '#A1B2C3');
  assert.equal(session.leftTabs[1].tabColor, undefined);
  assert.equal(session.leftTabs[2].tabColor, undefined);
  assert.equal(session.leftTabs[3].tabColor, undefined);
});

test('a custom title is capped so a saved tab cannot break the strip', () => {
  const session = normalizeSessionSnapshot({ leftTabs: [{ customTitle: 'x'.repeat(200) }] });
  assert.equal(session.leftTabs[0].customTitle?.length, 80);
});

test('a missing store reads as defaults, not as an error', () => {
  const env = installWindow();
  try {
    const store = readWorkspaceProfileStore();
    assert.deepEqual(store.layouts, []);
    assert.deepEqual(store.sessions, []);
    assert.equal(store.lastLayoutId, DEFAULT_LAYOUT_PROFILE_ID);
    assert.equal(store.lastSessionId, DEFAULT_SESSION_PROFILE_ID);
    assert.equal(store.lastWorkspaceId, null);
  } finally {
    env.restore();
  }
});

test('a corrupted store reads as defaults', () => {
  const env = installWindow({ [WORKSPACE_PROFILES_STORAGE_KEY]: '{not json' });
  try {
    assert.deepEqual(readWorkspaceProfileStore().layouts, []);
  } finally {
    env.restore();
  }
});

test('a workspace pointing at a missing profile is dropped', () => {
  const env = installWindow({
    [WORKSPACE_PROFILES_STORAGE_KEY]: JSON.stringify({
      layouts: [{ id: 'layout-1', name: 'Wide', snapshot: {}, updatedAt: 5 }],
      sessions: [{ id: 'session-1', name: 'Work', snapshot: {}, updatedAt: 5 }],
      workspaces: [
        { id: 'ws-ok', name: 'Good', layoutId: 'layout-1', sessionId: 'session-1', updatedAt: 5 },
        { id: 'ws-bad-layout', name: 'Bad layout', layoutId: 'gone', sessionId: 'session-1' },
        { id: 'ws-bad-session', name: 'Bad session', layoutId: 'layout-1', sessionId: 'gone' },
      ],
      lastLayoutId: 'layout-1',
      lastSessionId: 'session-1',
      lastWorkspaceId: 'ws-bad-layout',
    }),
  });
  try {
    const store = readWorkspaceProfileStore();
    // Only the workspace whose both halves exist survives.
    assert.deepEqual(store.workspaces.map(workspace => workspace.id), ['ws-ok']);
    // The last workspace pointed at a dropped one, so it resets.
    assert.equal(store.lastWorkspaceId, null);
    assert.equal(store.lastLayoutId, 'layout-1');
  } finally {
    env.restore();
  }
});

test('a profile without an id or a name is skipped', () => {
  const env = installWindow({
    [WORKSPACE_PROFILES_STORAGE_KEY]: JSON.stringify({
      layouts: [
        { id: 'good', name: 'Keeps' },
        { id: 42, name: 'Bad id' },
        { id: 'no-name' },
        null,
      ],
    }),
  });
  try {
    assert.deepEqual(readWorkspaceProfileStore().layouts.map(profile => profile.id), ['good']);
  } finally {
    env.restore();
  }
});

test('non-string selection ids fall back to defaults and malformed workspaces are dropped', () => {
  const env = installWindow({
    [WORKSPACE_PROFILES_STORAGE_KEY]: JSON.stringify({
      layouts: [],
      sessions: [],
      workspaces: [
        { id: 'ws-bad-ids', name: 'Bad ids', layoutId: 1, sessionId: 'builtin-default-session' },
        { id: 'ws-no-layout', name: 'No layout', layoutId: 'missing', sessionId: 'builtin-default-session' },
      ],
      lastLayoutId: 42,
      lastSessionId: null,
      lastWorkspaceId: 7,
    }),
  });
  try {
    const store = readWorkspaceProfileStore();
    assert.deepEqual(store.workspaces, []);
    assert.equal(store.lastLayoutId, DEFAULT_LAYOUT_PROFILE_ID);
    assert.equal(store.lastSessionId, DEFAULT_SESSION_PROFILE_ID);
    assert.equal(store.lastWorkspaceId, null);
  } finally {
    env.restore();
  }
});

test('the default session points both panes at the system home', () => {
  const session = defaultSessionSnapshot('C:\\Users\\Carlos', 'Carlos');
  assert.equal(session.leftTabs[0].currentPath, 'C:\\Users\\Carlos');
  assert.equal(session.rightTabs[0].currentPath, 'C:\\Users\\Carlos');
  assert.deepEqual(session.leftTabs[0].history, ['C:\\Users\\Carlos']);
  assert.equal(session.leftTabs[0].historyIndex, 0);
  assert.equal(session.activePane, 'left');
});
