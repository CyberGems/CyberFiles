import assert from 'node:assert/strict';
import test from 'node:test';
import type { TabState } from '../types';
import { NETWORK_PATH, RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';
import { DEFAULT_FOLDER_STYLE } from './appPreferences';
import { registerKnownMediaFolderPaths } from './fileSystem';
import {
  MAX_TAB_HISTORY_ENTRIES,
  createEmptyTab,
  createSessionSnapshot,
  displayedStyleForPath,
  getNavigationFolderStyle,
  getTabFolderStyle,
  restoreSessionTabs,
  setTabIconZoom,
  setTabViewMode,
  styleForPath,
  suggestUnusedProfileName,
  toggleTabSort,
} from './tabState';
import type { SavedFolderStyles } from './folderStylePreferences';
import type { SavedTabState, TabSessionSnapshot } from './workspaceProfiles';

function makeTab(overrides: Partial<TabState> = {}): TabState {
  return { ...createEmptyTab('tab-1'), ...overrides };
}

function makeSavedTab(overrides: Partial<SavedTabState> = {}): SavedTabState {
  return {
    id: 'saved-1',
    title: 'Saved',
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

test('styleForPath forces icons in a registered media folder and keeps the other fields', () => {
  registerKnownMediaFolderPaths(['C:\\Pictures']);
  try {
    const style = styleForPath('C:\\Pictures', { ...DEFAULT_FOLDER_STYLE, sortField: 'size', sortOrder: 'desc' });
    assert.deepEqual(style, { viewMode: 'icons', sortField: 'size', sortOrder: 'desc', groupBy: 'none' });

    assert.equal(styleForPath('C:\\Docs', DEFAULT_FOLDER_STYLE).viewMode, 'details');
  } finally {
    registerKnownMediaFolderPaths([]);
  }
});

test('displayedStyleForPath prefers a saved style and recents always lands newest-first', () => {
  const savedStyles: SavedFolderStyles = {
    'c:\\docs': { viewMode: 'tiles', sortField: 'size', sortOrder: 'desc', groupBy: 'type', iconZoom: 'large' },
  };
  assert.deepEqual(
    displayedStyleForPath('C:\\Docs', DEFAULT_FOLDER_STYLE, savedStyles),
    { viewMode: 'tiles', sortField: 'size', sortOrder: 'desc', groupBy: 'type', iconZoom: 'large' },
  );

  const recent = displayedStyleForPath(RECENT_PATH, DEFAULT_FOLDER_STYLE, {
    [RECENT_PATH]: { viewMode: 'details', sortField: 'name', sortOrder: 'asc', groupBy: 'name' },
  });
  assert.deepEqual(recent, { viewMode: 'details', sortField: 'lastOpened', sortOrder: 'desc', groupBy: 'none' });
});

test('a locked folder style ignores media detection but still uses a saved style', () => {
  const carried = { ...DEFAULT_FOLDER_STYLE, viewMode: 'compact' as const };
  assert.deepEqual(displayedStyleForPath('C:\\Pictures', carried, {}, true), carried);
  const savedStyles: SavedFolderStyles = {
    'c:\\pictures': { viewMode: 'icons', sortField: 'name', sortOrder: 'asc', groupBy: 'none' },
  };
  assert.equal(displayedStyleForPath('C:\\Pictures', carried, savedStyles, true).viewMode, 'icons');
});

test('getTabFolderStyle reads the tab folder style and falls back to the tab fields', () => {
  const tab = makeTab({
    viewMode: 'details',
    sortField: 'name',
    sortOrder: 'asc',
    folderStyle: { viewMode: 'icons', sortField: 'size', sortOrder: 'desc', groupBy: 'type', iconZoom: 'large' },
  });
  assert.deepEqual(getTabFolderStyle(tab), {
    viewMode: 'icons',
    sortField: 'size',
    sortOrder: 'desc',
    groupBy: 'type',
    iconZoom: 'large',
  });

  const legacy = makeTab({ viewMode: 'compact', sortField: 'extension', sortOrder: 'desc', folderStyle: undefined, groupBy: undefined });
  assert.deepEqual(getTabFolderStyle(legacy), {
    viewMode: 'compact',
    sortField: 'extension',
    sortOrder: 'desc',
    groupBy: 'none',
  });
});

test('tab style setters update both the top-level fields and folderStyle', () => {
  const tab = makeTab({ viewMode: 'details', sortField: 'name', sortOrder: 'asc' });

  const icons = setTabViewMode(tab, 'icons');
  assert.equal(icons.viewMode, 'icons');
  assert.equal(icons.folderStyle?.viewMode, 'icons');

  const zoomed = setTabIconZoom(icons, 'xlarge');
  assert.equal(zoomed.viewMode, 'icons');
  assert.equal(zoomed.folderStyle?.iconZoom, 'xlarge');
});

test('toggleTabSort flips direction on the active field and starts ascending on a new field', () => {
  const tab = makeTab({ sortField: 'name', sortOrder: 'asc' });

  const sameField = toggleTabSort(tab, 'name');
  assert.equal(sameField.sortField, 'name');
  assert.equal(sameField.sortOrder, 'desc');
  assert.equal(sameField.folderStyle?.sortOrder, 'desc');

  const newField = toggleTabSort(tab, 'size');
  assert.equal(newField.sortField, 'size');
  assert.equal(newField.sortOrder, 'asc');
  assert.equal(newField.folderStyle?.sortField, 'size');
});

test('getNavigationFolderStyle carries the current style when unlocked and follows the saved profile when locked', () => {
  const tab = makeTab({ currentPath: 'C:\\Docs', viewMode: 'tiles', folderStyle: { viewMode: 'tiles', sortField: 'size', sortOrder: 'desc', groupBy: 'none' } });
  assert.deepEqual(getNavigationFolderStyle(tab, false, {}), DEFAULT_FOLDER_STYLE);

  assert.equal(getNavigationFolderStyle(tab, true, {}).viewMode, 'tiles');

  const savedStyles: SavedFolderStyles = {
    'c:\\docs': { viewMode: 'icons', sortField: 'name', sortOrder: 'asc', groupBy: 'none' },
  };
  // A saved folder with no entry style falls back to the default style when locked.
  assert.equal(getNavigationFolderStyle(tab, true, savedStyles).viewMode, 'details');

  const withEntryStyle = { ...tab, folderStyleOnEntry: { viewMode: 'compact' as const, sortField: 'type' as const, sortOrder: 'asc' as const, groupBy: 'none' as const } };
  assert.equal(getNavigationFolderStyle(withEntryStyle, true, savedStyles).viewMode, 'compact');
});

test('createEmptyTab fills the defaults and applies the requested view and sort', () => {
  const empty = createEmptyTab('tab-a');
  assert.equal(empty.id, 'tab-a');
  assert.equal(empty.viewMode, 'details');
  assert.equal(empty.sortField, 'name');
  assert.equal(empty.sortOrder, 'asc');
  assert.equal(empty.historyIndex, -1);
  assert.deepEqual(empty.folderStyle, { viewMode: 'details', sortField: 'name', sortOrder: 'asc', groupBy: 'none' });

  const custom = createEmptyTab('tab-b', 'icons', 'size', 'desc');
  assert.equal(custom.viewMode, 'icons');
  assert.equal(custom.sortField, 'size');
  assert.equal(custom.sortOrder, 'desc');
  assert.deepEqual(custom.folderStyle, { viewMode: 'icons', sortField: 'size', sortOrder: 'desc', groupBy: 'none' });
});

test('restoreSessionTabs localizes system location titles and resets transient state', () => {
  const snapshot: TabSessionSnapshot = {
    leftTabs: [
      makeSavedTab({ currentPath: SYSTEM_HOME_PATH, title: 'stale' }),
      makeSavedTab({ id: '', currentPath: 'C:\\Docs', title: 'My Docs', flatView: true }),
    ],
    rightTabs: [makeSavedTab({ currentPath: RECYCLE_BIN_PATH })],
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    activePane: 'left',
  };
  const savedStyles: SavedFolderStyles = {
    'c:\\docs': { viewMode: 'icons', sortField: 'size', sortOrder: 'desc', groupBy: 'type' },
  };

  const left = restoreSessionTabs(snapshot, 'left', 'Este equipo', 'Papelera', 'Recientes', 'Red', savedStyles);
  assert.equal(left[0].title, 'Este equipo');
  assert.equal(left[0].filterQuery, '');
  assert.deepEqual(left[0].selectedIds, []);
  assert.equal(left[0].focusedId, null);
  assert.equal(left[1].id, 'left-restored-2');
  assert.equal(left[1].title, 'My Docs');
  assert.equal(left[1].flatView, true);
  assert.equal(left[1].filterQuery, '');
  assert.deepEqual(left[1].selectedIds, []);
  assert.equal(left[1].viewMode, 'icons');
  assert.equal(left[1].folderStyle?.groupBy, 'type');

  const right = restoreSessionTabs(snapshot, 'right', 'Este equipo', 'Papelera', 'Recientes', 'Red', savedStyles);
  assert.equal(right[0].title, 'Papelera');
});

test('restoreSessionTabs localizes recents and network and keeps folderStyleOnEntry groups', () => {
  const snapshot: TabSessionSnapshot = {
    leftTabs: [
      makeSavedTab({ currentPath: RECENT_PATH }),
      makeSavedTab({ currentPath: NETWORK_PATH }),
      makeSavedTab({ folderStyleOnEntry: { viewMode: 'details', sortField: 'name', sortOrder: 'asc' } as NonNullable<SavedTabState['folderStyleOnEntry']> }),
    ],
    rightTabs: [],
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    activePane: 'left',
  };
  const tabs = restoreSessionTabs(snapshot, 'left', 'This PC', 'Recycle Bin', 'Recent', 'Network', {});
  assert.equal(tabs[0].title, 'Recent');
  assert.equal(tabs[1].title, 'Network');
  assert.equal(tabs[2].folderStyleOnEntry?.groupBy, 'none');
});

test('createSessionSnapshot keeps the last 80 history entries and aligns the index', () => {
  const history = Array.from({ length: 100 }, (_, index) => `C:\\Folder ${index}`);
  const tab = makeTab({ title: 'Work', currentPath: 'C:\\Folder 99', history, historyIndex: 99 });
  const snapshot = createSessionSnapshot([tab], [makeTab({ id: 'right-1' })], 0, 0, 'left');

  assert.equal(snapshot.leftTabs[0].history.length, 80);
  assert.equal(snapshot.leftTabs[0].history[0], 'C:\\Folder 20');
  assert.equal(snapshot.leftTabs[0].history[79], 'C:\\Folder 99');
  assert.equal(snapshot.leftTabs[0].historyIndex, 79);
  assert.equal(snapshot.leftTabs[0].title, 'Work');
});

test('createSessionSnapshot drops an index that points before the retained history', () => {
  const history = Array.from({ length: 100 }, (_, index) => `C:\\Folder ${index}`);
  const snapshot = createSessionSnapshot([makeTab({ currentPath: 'C:\\Folder 99', history, historyIndex: 10 })], [], 0, 0, 'left');
  assert.equal(snapshot.leftTabs[0].historyIndex, -1);
  // An empty pane still gets one normalized tab from the session normalizer.
  assert.equal(snapshot.rightTabs.length, 1);
  assert.equal(snapshot.rightTabs[0].currentPath, '');
});

test('createSessionSnapshot stores system location paths instead of their display titles', () => {
  const snapshot = createSessionSnapshot(
    [makeTab({ currentPath: SYSTEM_HOME_PATH, title: 'This PC', history: [SYSTEM_HOME_PATH, RECYCLE_BIN_PATH], historyIndex: 1 })],
    [makeTab({ id: 'right-1', currentPath: 'C:\\Data', title: 'Data' })],
    0, 0, 'right',
  );
  assert.equal(snapshot.leftTabs[0].title, SYSTEM_HOME_PATH);
  assert.equal(snapshot.rightTabs[0].title, 'Data');
  assert.equal(snapshot.activePane, 'right');
});

test('MAX_TAB_HISTORY_ENTRIES is the documented navigation history cap', () => {
  assert.equal(MAX_TAB_HISTORY_ENTRIES, 200);
});

test('suggestUnusedProfileName appends the next free suffix case-insensitively', () => {
  assert.equal(suggestUnusedProfileName('Layout', []), 'Layout');
  assert.equal(suggestUnusedProfileName('Layout', ['layout']), 'Layout 2');
  assert.equal(suggestUnusedProfileName('Layout', ['layout', ' LAYOUT 2 ']), 'Layout 3');
  assert.equal(suggestUnusedProfileName('Session', ['Other']), 'Session');
});
