import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearRecoverySnapshot,
  isRecoverySnapshot,
  readRecoverySnapshot,
  writeRecoverySnapshot,
  type RecoveryTab,
} from './recoverySnapshot';

function tab(overrides: Partial<RecoveryTab> = {}): RecoveryTab {
  return {
    id: 'tab-1',
    title: 'Docs',
    currentPath: 'C:\\Docs',
    history: ['C:\\Docs'],
    historyIndex: 0,
    sortField: 'name',
    sortOrder: 'asc',
    groupBy: 'none',
    viewMode: 'details',
    ...overrides,
  } as RecoveryTab;
}

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    savedAt: 1_700_000_000_000,
    activePane: 'left',
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    leftTabs: [tab()],
    rightTabs: [tab({ id: 'tab-right' })],
    ...overrides,
  };
}

test('a well-formed snapshot is accepted', () => {
  assert.equal(isRecoverySnapshot(snapshot()), true);
  // Both panes may be empty: a session with no tabs is still a session.
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [], rightTabs: [] })), true);
});

test('a value that is not an object is refused', () => {
  for (const value of [null, undefined, 'text', 42, true, []]) {
    assert.equal(isRecoverySnapshot(value), false, `${String(value)} must be refused`);
  }
});

test('a missing or non-numeric timestamp is refused', () => {
  assert.equal(isRecoverySnapshot(snapshot({ savedAt: undefined })), false);
  assert.equal(isRecoverySnapshot(snapshot({ savedAt: '1700000000000' })), false);
  // NaN and Infinity come from a truncated or hand-edited file and would make
  // every "how old is this" comparison meaningless.
  assert.equal(isRecoverySnapshot(snapshot({ savedAt: Number.NaN })), false);
  assert.equal(isRecoverySnapshot(snapshot({ savedAt: Number.POSITIVE_INFINITY })), false);
});

test('an unknown active pane is refused', () => {
  assert.equal(isRecoverySnapshot(snapshot({ activePane: 'left' })), true);
  assert.equal(isRecoverySnapshot(snapshot({ activePane: 'right' })), true);
  assert.equal(isRecoverySnapshot(snapshot({ activePane: 'both' })), false);
  assert.equal(isRecoverySnapshot(snapshot({ activePane: undefined })), false);
});

test('the tab arrays must exist', () => {
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: undefined })), false);
  assert.equal(isRecoverySnapshot(snapshot({ rightTabs: undefined })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: 'none' })), false);
});

test('a null or id-less tab is refused instead of reaching the render', () => {
  // `compareSnapshots` reads `tab.id` while the modal renders. A null entry
  // used to pass the shape check and throw inside React, which is a white
  // screen where the dialog should be.
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [null] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [undefined] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: ['tab'] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [[]] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [{ currentPath: 'C:\\x' }] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [{ id: 7 }] })), false);
  // The same rule applies to the right pane.
  assert.equal(isRecoverySnapshot(snapshot({ rightTabs: [null] })), false);
});

test('one bad entry among good ones is enough to refuse the file', () => {
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [tab(), null, tab({ id: 'third' })] })), false);
  assert.equal(isRecoverySnapshot(snapshot({ leftTabs: [tab(), tab({ id: 'second' })] })), true);
});

test('the tab indices must be numbers', () => {
  assert.equal(isRecoverySnapshot(snapshot({ activeLeftTabIndex: '0' })), false);
  assert.equal(isRecoverySnapshot(snapshot({ activeRightTabIndex: undefined })), false);
  // A fractional index is still a number; the comparison floors it later.
  assert.equal(isRecoverySnapshot(snapshot({ activeLeftTabIndex: 1.5 })), true);
});

test('without the desktop shell there is no recovery to read or write', async () => {
  // These three return early on the browser guard, which is the path the
  // browser inspection mode and this test both take.
  const originalWindow = globalThis.window;
  globalThis.window = {} as unknown as Window & typeof globalThis;
  try {
    assert.equal(await readRecoverySnapshot(), null);
    await assert.doesNotReject(writeRecoverySnapshot(snapshot() as never));
    await assert.doesNotReject(clearRecoverySnapshot());
  } finally {
    globalThis.window = originalWindow;
  }
});
