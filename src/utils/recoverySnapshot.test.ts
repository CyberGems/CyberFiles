import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSnapshots, type RecoverySnapshot, type RecoveryTab } from './recoverySnapshot';
import type { SavedTabState, TabSessionSnapshot } from './workspaceProfiles';

function tab(overrides: Partial<SavedTabState> = {}): SavedTabState {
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
  };
}

function session(overrides: Partial<TabSessionSnapshot> = {}): TabSessionSnapshot {
  return {
    leftTabs: [tab()],
    rightTabs: [tab({ id: 'tab-right' })],
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    activePane: 'left',
    ...overrides,
  };
}

function recovered(overrides: Partial<RecoverySnapshot> = {}): RecoverySnapshot {
  return {
    leftTabs: [tab({ id: 'tab-1' }) as RecoveryTab],
    rightTabs: [tab({ id: 'tab-right' }) as RecoveryTab],
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    activePane: 'left',
    ...overrides,
  } as RecoverySnapshot;
}

test('a recovery identical to the saved session reports no change', () => {
  const comparison = compareSnapshots(recovered(), session());
  assert.equal(comparison.identical, true);
  assert.equal(comparison.left.tabs[0].status, 'same');
  assert.equal(comparison.right.tabs[0].status, 'same');
});

test('a tab the saved session never had is reported as new', () => {
  const comparison = compareSnapshots(
    recovered({ leftTabs: [tab({ id: 'tab-1' }) as RecoveryTab, tab({ id: 'extra', currentPath: 'C:\\New' }) as RecoveryTab] }),
    session(),
  );
  assert.equal(comparison.identical, false);
  assert.deepEqual(comparison.left.tabs.map(entry => entry.status), ['same', 'new']);
});

test('a tab whose path changed is reported as changed', () => {
  const comparison = compareSnapshots(
    recovered({ leftTabs: [tab({ id: 'tab-1', currentPath: 'C:\\Elsewhere' }) as RecoveryTab] }),
    session(),
  );
  assert.equal(comparison.identical, false);
  assert.equal(comparison.left.tabs[0].status, 'changed');
});

test('a tab the saved session had but the recovery lost is reported as removed', () => {
  const comparison = compareSnapshots(
    recovered({ leftTabs: [] }),
    session({ leftTabs: [tab({ id: 'tab-1' }), tab({ id: 'gone', currentPath: 'C:\\Gone' })] }),
  );
  assert.equal(comparison.identical, false);
  assert.deepEqual(comparison.left.removed.map(entry => entry.id), ['tab-1', 'gone']);
  assert.equal(comparison.left.savedCount, 2);
  assert.equal(comparison.left.recoveredCount, 0);
});

test('a different active pane means the recovery is not identical', () => {
  const comparison = compareSnapshots(recovered({ activePane: 'right' }), session());
  assert.equal(comparison.identical, false);
});

test('a different active tab index means the recovery is not identical', () => {
  const comparison = compareSnapshots(recovered({ activeLeftTabIndex: 1 }), session());
  assert.equal(comparison.identical, false);
});

test('view settings are part of a tab identity', () => {
  const changedView = compareSnapshots(
    recovered({ leftTabs: [tab({ id: 'tab-1', viewMode: 'icons' }) as RecoveryTab] }),
    session(),
  );
  assert.equal(changedView.left.tabs[0].status, 'changed');

  // Each of these is restored, so each must count as a difference.
  for (const change of [
    { sortField: 'size' as const },
    { sortOrder: 'desc' as const },
    { groupBy: 'type' as const },
    { flatView: true },
    { tabColor: '#A1B2C3' },
    { customTitle: 'Custom' },
    { lockClose: true },
    { historyIndex: 1, history: ['C:\\', 'C:\\Docs'] },
  ]) {
    const comparison = compareSnapshots(
      recovered({ leftTabs: [tab({ id: 'tab-1', ...change }) as RecoveryTab] }),
      session(),
    );
    assert.equal(comparison.left.tabs[0].status, 'changed', `a change to ${JSON.stringify(change)} must be visible`);
  }
});

test('the active tab title prefers the custom name, then the title, then the path', () => {
  const custom = compareSnapshots(recovered(), session({ leftTabs: [tab()], activeLeftTabIndex: 0 }));
  assert.equal(custom.left.savedActiveTitle, 'Docs');

  const titled = compareSnapshots(
    recovered(),
    session({ leftTabs: [tab({ title: '', currentPath: 'C:\\Only\\Path' })] }),
  );
  assert.equal(titled.left.savedActiveTitle, 'C:\\Only\\Path');

  const named = compareSnapshots(
    recovered(),
    session({ leftTabs: [tab({ title: '', customTitle: 'Mine', currentPath: 'C:\\Path' })] }),
  );
  assert.equal(named.left.savedActiveTitle, 'Mine');
});

test('a session with no baseline compares every recovered tab as new', () => {
  const comparison = compareSnapshots(recovered(), null);
  assert.equal(comparison.identical, false);
  assert.equal(comparison.left.tabs[0].status, 'new');
  assert.equal(comparison.right.tabs[0].status, 'new');
  assert.equal(comparison.left.savedCount, 0);
});

test('a recovery with no tabs at all matches an empty baseline', () => {
  const comparison = compareSnapshots(recovered({ leftTabs: [], rightTabs: [] }), null);
  assert.equal(comparison.identical, true);
  assert.equal(comparison.left.recoveredCount, 0);
});
