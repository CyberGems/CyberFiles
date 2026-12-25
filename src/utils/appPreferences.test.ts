import assert from 'node:assert/strict';
import test from 'node:test';
import { NETWORK_PATH, RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';
import { DEFAULT_TOOLBAR_LABEL_POSITION } from '../components/CommandBarControl';
import { translations } from '../locales/translations';
import { DEFAULT_LAYOUT_SNAPSHOT, DEFAULT_SESSION_PROFILE_ID, WORKSPACE_PROFILES_STORAGE_KEY } from './workspaceProfiles';
import {
  CUSTOM_QUICK_ACCESS_KEY,
  DATE_FORMAT_KEY,
  DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY,
  DEFAULT_HIDDEN_ITEM_STYLE,
  DEFAULT_PANEL_VIEW_PREFERENCES,
  DEFAULT_RECENT_ITEM_STYLE,
  DEFAULT_TAB_SIZE_PREFERENCES,
  FOLDER_STYLE_LOCKED_KEY,
  HIDDEN_ITEMS_STYLE_KEY,
  LAST_TERMINAL_OPTION_KEY,
  LISTER_TEXT_SCALE_KEY,
  MAX_CUSTOM_QUICK_ACCESS_ITEMS,
  PANEL_VIEW_PREFERENCES_KEY,
  QUICK_ACCESS_ORDER_KEY,
  QUICK_ACCESS_SORT_MODE_KEY,
  RECENT_FOLDER_PATHS_KEY,
  RECENT_ITEMS_BOLD_KEY,
  RECENT_ITEMS_STYLE_KEY,
  STARTUP_BEHAVIOR_KEY,
  STARTUP_SESSION_KEY,
  TAB_SIZE_PREFERENCES_KEY,
  TOAST_DURATION_KEY,
  TOAST_DURATION_MAX_MS,
  TOAST_DURATION_MIN_MS,
  TOAST_DURATION_MS,
  TOOLBAR_LABEL_POSITION_KEY,
  TYPING_ACTIVATES_FILTER_KEY,
  EMPTY_AREA_DOUBLE_CLICK_KEY,
  canSaveFolderStyle,
  initialWorkspaceProfileStore,
  isSortField,
  isViewMode,
  migratedProfileNames,
  readBooleanPreference,
  readCustomQuickAccess,
  readDateFormatPreference,
  readEmptyAreaDoubleClickPreference,
  readFolderStyleLockPreference,
  readHiddenItemStyle,
  readLastTerminalOption,
  readListerTextScalePreference,
  readNewTabActionPreference,
  readPanelViewPreferences,
  readPaneSplitPercent,
  readQuickAccessOrder,
  readQuickAccessSortMode,
  readRecentFolderPaths,
  readRecentItemStyle,
  readStartupBehavior,
  readStartupSessionId,
  readStringPreference,
  readTabSizePreferences,
  readToastDurationPreference,
  readToolbarLabelPositionPreference,
  readTypingActivatesFilterPreference,
} from './appPreferences';

/** Installs the browser storage surface the preference readers use. */
function installWindow(initial?: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  };
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  globalThis.window = { localStorage: storage } as unknown as Window & typeof globalThis;
  globalThis.localStorage = storage as unknown as Storage;
  return {
    values,
    restore: () => {
      globalThis.window = originalWindow;
      globalThis.localStorage = originalLocalStorage;
    },
  };
}

test('migratedProfileNames reads the catalog of the stored language', () => {
  const env = installWindow({ cyberfiles_lang: 'de' });
  try {
    assert.deepEqual(migratedProfileNames(), {
      layout: translations.de.workspaceProfiles.migratedLayout,
      session: translations.de.workspaceProfiles.migratedSession,
    });
  } finally {
    env.restore();
  }

  const fallback = installWindow();
  try {
    assert.deepEqual(migratedProfileNames(), {
      layout: translations.en.workspaceProfiles.migratedLayout,
      session: translations.en.workspaceProfiles.migratedSession,
    });
  } finally {
    fallback.restore();
  }
});

test('initialWorkspaceProfileStore migrates legacy layout and panes once, then keeps the stored profile', () => {
  const env = installWindow({
    [PANEL_VIEW_PREFERENCES_KEY]: JSON.stringify({
      layout: 'single',
      previewOpen: false,
      sidebarOpen: false,
      activePane: 'right',
      verticalSplitPercent: 35,
    }),
  });
  try {
    const store = initialWorkspaceProfileStore();
    assert.equal(store.layouts.length, 1);
    assert.equal(store.layouts[0].name, translations.en.workspaceProfiles.migratedLayout);
    assert.equal(store.layouts[0].snapshot.layout, 'single');
    assert.equal(store.layouts[0].snapshot.previewOpen, false);
    assert.equal(store.layouts[0].snapshot.verticalSplitPercent, 35);
    assert.equal(store.lastLayoutId, store.layouts[0].id);
    assert.equal(store.sessions.length, 1);
    assert.equal(store.sessions[0].name, translations.en.workspaceProfiles.migratedSession);
    assert.equal(store.sessions[0].snapshot.activePane, 'right');
    assert.equal(store.lastSessionId, store.sessions[0].id);
    assert.notEqual(store.lastSessionId, DEFAULT_SESSION_PROFILE_ID);

    const persisted = env.values.get(WORKSPACE_PROFILES_STORAGE_KEY);
    assert.ok(persisted);
    const reloaded = initialWorkspaceProfileStore();
    assert.equal(reloaded.layouts.length, 1);
    assert.equal(reloaded.lastLayoutId, store.lastLayoutId);
  } finally {
    env.restore();
  }
});

test('initialWorkspaceProfileStore leaves defaults alone and stores nothing when legacy settings match', () => {
  const env = installWindow();
  try {
    const store = initialWorkspaceProfileStore();
    assert.deepEqual(store.layouts, []);
    assert.deepEqual(store.sessions, []);
    assert.equal(store.lastLayoutId, 'builtin-default-layout');
    assert.equal(store.lastSessionId, DEFAULT_SESSION_PROFILE_ID);
    assert.equal(env.values.has(WORKSPACE_PROFILES_STORAGE_KEY), false);
  } finally {
    env.restore();
  }
});

test('initialWorkspaceProfileStore migrates locked pane styles into the migrated session', () => {
  const env = installWindow({
    [PANEL_VIEW_PREFERENCES_KEY]: JSON.stringify({
      activePane: 'left',
      leftViewMode: 'icons',
      leftSortField: 'size',
      leftSortOrder: 'desc',
      rightViewMode: 'compact',
      rightSortField: 'type',
      rightSortOrder: 'desc',
    }),
    [FOLDER_STYLE_LOCKED_KEY]: 'true',
  });
  try {
    const store = initialWorkspaceProfileStore();
    assert.equal(store.layouts.length, 0);
    assert.equal(store.sessions.length, 1);
    const session = store.sessions[0].snapshot;
    assert.equal(session.leftTabs[0].viewMode, 'icons');
    assert.equal(session.leftTabs[0].sortField, 'size');
    assert.equal(session.leftTabs[0].sortOrder, 'desc');
    assert.equal(session.rightTabs[0].viewMode, 'compact');
    assert.equal(session.rightTabs[0].folderStyle?.sortField, 'type');
  } finally {
    env.restore();
  }
});

test('isViewMode and isSortField accept only the known values', () => {
  for (const value of ['details', 'compact', 'icons', 'tiles']) assert.equal(isViewMode(value), true);
  for (const value of ['', 'name', null, 3]) assert.equal(isViewMode(value), false);

  for (const value of ['name', 'size', 'type', 'createdDate', 'modifiedDate', 'extension', 'attributes']) {
    assert.equal(isSortField(value), true);
  }
  for (const value of ['lastOpened', 'folder', undefined]) assert.equal(isSortField(value), false);
});

test('readPaneSplitPercent clamps finite numbers and falls back for unusable ones', () => {
  assert.equal(readPaneSplitPercent(50), 50);
  assert.equal(readPaneSplitPercent(5), 20);
  assert.equal(readPaneSplitPercent(95), 80);
  assert.equal(readPaneSplitPercent(12, 50, 10, 60), 12);
  assert.equal(readPaneSplitPercent(Number.NaN, 55), 55);
  assert.equal(readPaneSplitPercent('50', 55), 55);
});

test('readPanelViewPreferences falls back field by field and clamps splits', () => {
  const env = installWindow();
  try {
    assert.deepEqual(readPanelViewPreferences(), DEFAULT_PANEL_VIEW_PREFERENCES);
  } finally {
    env.restore();
  }

  const corrupt = installWindow({ [PANEL_VIEW_PREFERENCES_KEY]: '{broken' });
  try {
    assert.deepEqual(readPanelViewPreferences(), DEFAULT_PANEL_VIEW_PREFERENCES);
  } finally {
    corrupt.restore();
  }

  const sanitized = installWindow({
    [PANEL_VIEW_PREFERENCES_KEY]: JSON.stringify({
      layout: 'bogus',
      tabStripPosition: 'left',
      previewOpen: 'yes',
      sidebarOpen: false,
      activePane: 'right',
      leftViewMode: 'tiles',
      rightViewMode: 'unknown',
      leftSortField: 'size',
      leftSortOrder: 'desc',
      rightSortField: 'nope',
      rightSortOrder: 'desc',
      verticalSplitPercent: 2,
      horizontalSplitPercent: 120,
      previewSplitPercent: 50,
      sidebarSplitPercent: 90,
    }),
  });
  try {
    const prefs = readPanelViewPreferences();
    assert.equal(prefs.layout, 'dual-vertical');
    assert.equal(prefs.tabStripPosition, 'left');
    assert.equal(prefs.previewOpen, true);
    assert.equal(prefs.sidebarOpen, false);
    assert.equal(prefs.activePane, 'right');
    assert.equal(prefs.leftViewMode, 'tiles');
    assert.equal(prefs.rightViewMode, 'details');
    assert.equal(prefs.leftSortField, 'size');
    assert.equal(prefs.leftSortOrder, 'desc');
    assert.equal(prefs.rightSortField, 'name');
    assert.equal(prefs.rightSortOrder, 'desc');
    assert.equal(prefs.verticalSplitPercent, 20);
    assert.equal(prefs.horizontalSplitPercent, 80);
    assert.equal(prefs.previewSplitPercent, 50);
    // The sidebar has its own narrower 20..42 range.
    assert.equal(prefs.sidebarSplitPercent, 42);
  } finally {
    sanitized.restore();
  }
});

test('tristate defaults stay on unless the stored value is explicitly false', () => {
  const env = installWindow();
  try {
    assert.equal(readEmptyAreaDoubleClickPreference(), true);
    assert.equal(readTypingActivatesFilterPreference(), true);
    assert.equal(readFolderStyleLockPreference(), false);
    assert.equal(readBooleanPreference('missing_key', true), true);
  } finally {
    env.restore();
  }

  const disabled = installWindow({
    [EMPTY_AREA_DOUBLE_CLICK_KEY]: 'false',
    [TYPING_ACTIVATES_FILTER_KEY]: 'false',
    [FOLDER_STYLE_LOCKED_KEY]: 'true',
    explicit_false: 'false',
    explicit_true: 'true',
    garbage: '1',
  });
  try {
    assert.equal(readEmptyAreaDoubleClickPreference(), false);
    assert.equal(readTypingActivatesFilterPreference(), false);
    assert.equal(readFolderStyleLockPreference(), true);
    assert.equal(readBooleanPreference('explicit_false', true), false);
    assert.equal(readBooleanPreference('explicit_true', false), true);
    assert.equal(readBooleanPreference('garbage', true), false);
  } finally {
    disabled.restore();
  }
});

test('blocked storage falls back to defaults instead of throwing', () => {
  const originalWindow = globalThis.window;
  const blocked = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };
  globalThis.window = { localStorage: blocked } as unknown as Window & typeof globalThis;
  try {
    assert.equal(readEmptyAreaDoubleClickPreference(), true);
    assert.equal(readTypingActivatesFilterPreference(), true);
    assert.equal(readFolderStyleLockPreference(), false);
    assert.equal(readBooleanPreference('key', true), true);
    assert.equal(readToastDurationPreference(), TOAST_DURATION_MS);
    assert.deepEqual(readPanelViewPreferences(), DEFAULT_PANEL_VIEW_PREFERENCES);
    assert.deepEqual(readTabSizePreferences(), DEFAULT_TAB_SIZE_PREFERENCES);
    assert.equal(readDateFormatPreference(), 'system');
    assert.equal(readListerTextScalePreference(), 'normal');
    assert.equal(readLastTerminalOption(), 'cmd');
    assert.equal(readStartupBehavior(), 'continue');
    assert.equal(readStartupSessionId(), DEFAULT_SESSION_PROFILE_ID);
    assert.deepEqual(readRecentItemStyle(), { ...DEFAULT_RECENT_ITEM_STYLE, enabled: true });
    assert.deepEqual(readHiddenItemStyle(), DEFAULT_HIDDEN_ITEM_STYLE);
    assert.deepEqual(readCustomQuickAccess(), []);
    assert.equal(readQuickAccessSortMode(), 'manual');
    assert.deepEqual(readQuickAccessOrder(), []);
    assert.deepEqual(readRecentFolderPaths(), []);
    assert.equal(readStringPreference('key'), '');
  } finally {
    globalThis.window = originalWindow;
  }
});

test('readToolbarLabelPositionPreference accepts known positions and falls back otherwise', () => {
  const env = installWindow({ [TOOLBAR_LABEL_POSITION_KEY]: 'right' });
  try {
    assert.equal(readToolbarLabelPositionPreference(), 'right');
  } finally {
    env.restore();
  }
  const bad = installWindow({ [TOOLBAR_LABEL_POSITION_KEY]: 'diagonal' });
  try {
    assert.equal(readToolbarLabelPositionPreference(), DEFAULT_TOOLBAR_LABEL_POSITION);
  } finally {
    bad.restore();
  }
});

test('readNewTabActionPreference validates the mode and path', () => {
  const invalid = installWindow({ new_tab: '{oops' });
  try {
    assert.deepEqual(readNewTabActionPreference('new_tab'), { mode: 'default-folder', path: '' });
  } finally {
    invalid.restore();
  }
  const unknownMode = installWindow({ new_tab: JSON.stringify({ mode: 'teleport', path: 4 }) });
  try {
    assert.deepEqual(readNewTabActionPreference('new_tab'), { mode: 'default-folder', path: '' });
  } finally {
    unknownMode.restore();
  }
  const valid = installWindow({ new_tab: JSON.stringify({ mode: 'location', path: 'D:\\Work' }) });
  try {
    assert.deepEqual(readNewTabActionPreference('new_tab'), { mode: 'location', path: 'D:\\Work' });
  } finally {
    valid.restore();
  }
});

test('readStringPreference returns the raw stored string', () => {
  const env = installWindow({ some_key: ' C:\\Saved ' });
  try {
    assert.equal(readStringPreference('some_key'), ' C:\\Saved ');
    assert.equal(readStringPreference('missing'), '');
  } finally {
    env.restore();
  }
});

test('readTabSizePreferences sanitizes ranges, modes and booleans', () => {
  const empty = installWindow();
  try {
    assert.deepEqual(readTabSizePreferences(), DEFAULT_TAB_SIZE_PREFERENCES);
  } finally {
    empty.restore();
  }

  const sanitized = installWindow({
    [TAB_SIZE_PREFERENCES_KEY]: JSON.stringify({
      horizontalMode: 'fixed',
      horizontalEqualWidth: true,
      horizontalFixedWidth: 1000,
      horizontalMinWidth: 500,
      horizontalMaxWidth: 10,
      horizontalShrinkToFit: false,
      dragHoverActivationEnabled: false,
      dragHoverActivationDelay: 10,
      verticalMode: 'elastic',
      verticalWidth: 5,
    }),
  });
  try {
    assert.deepEqual(readTabSizePreferences(), {
      horizontalMode: 'fixed',
      horizontalEqualWidth: true,
      horizontalFixedWidth: 360,
      horizontalMinWidth: 240,
      // Max width never drops below the min width.
      horizontalMaxWidth: 240,
      horizontalShrinkToFit: false,
      dragHoverActivationEnabled: false,
      dragHoverActivationDelay: 100,
      verticalMode: 'automatic',
      verticalWidth: 100,
    });
  } finally {
    sanitized.restore();
  }

  const upper = installWindow({
    [TAB_SIZE_PREFERENCES_KEY]: JSON.stringify({ dragHoverActivationDelay: 99999, verticalWidth: 99999 }),
  });
  try {
    const prefs = readTabSizePreferences();
    assert.equal(prefs.dragHoverActivationDelay, 3000);
    assert.equal(prefs.verticalWidth, 360);
  } finally {
    upper.restore();
  }
});

test('readDateFormatPreference migrates universal to system once', () => {
  const legacy = installWindow({ [DATE_FORMAT_KEY]: 'universal' });
  try {
    assert.equal(readDateFormatPreference(), 'system');
    assert.equal(legacy.values.get(DATE_FORMAT_KEY), 'system');
    assert.equal(legacy.values.get(DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY), 'true');
  } finally {
    legacy.restore();
  }

  const application = installWindow({ [DATE_FORMAT_KEY]: 'application' });
  try {
    assert.equal(readDateFormatPreference(), 'application');
    assert.equal(application.values.get(DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY), 'true');
  } finally {
    application.restore();
  }

  const alreadyMigrated = installWindow({
    [DATE_FORMAT_KEY]: 'universal',
    [DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY]: 'true',
  });
  try {
    assert.equal(readDateFormatPreference(), 'universal');
  } finally {
    alreadyMigrated.restore();
  }

  const garbage = installWindow({ [DATE_FORMAT_KEY]: 'wat', [DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY]: 'true' });
  try {
    assert.equal(readDateFormatPreference(), 'system');
  } finally {
    garbage.restore();
  }
});

test('lister scale, terminal option, startup behavior and startup session validate stored values', () => {
  const valid = installWindow({
    [LISTER_TEXT_SCALE_KEY]: 'xlarge',
    [LAST_TERMINAL_OPTION_KEY]: 'powershell-admin',
    [STARTUP_BEHAVIOR_KEY]: 'session',
    [STARTUP_SESSION_KEY]: 'session-42',
  });
  try {
    assert.equal(readListerTextScalePreference(), 'xlarge');
    assert.equal(readLastTerminalOption(), 'powershell-admin');
    assert.equal(readStartupBehavior(), 'session');
    assert.equal(readStartupSessionId(), 'session-42');
  } finally {
    valid.restore();
  }

  const invalid = installWindow({
    [LISTER_TEXT_SCALE_KEY]: 'huge',
    [LAST_TERMINAL_OPTION_KEY]: 'bash',
    [STARTUP_BEHAVIOR_KEY]: 'restore',
    [STARTUP_SESSION_KEY]: 'x'.repeat(181),
  });
  try {
    assert.equal(readListerTextScalePreference(), 'normal');
    assert.equal(readLastTerminalOption(), 'cmd');
    assert.equal(readStartupBehavior(), 'continue');
    assert.equal(readStartupSessionId(), DEFAULT_SESSION_PROFILE_ID);
  } finally {
    invalid.restore();
  }
});

test('readRecentItemStyle sanitizes values and drops the legacy cream text color', () => {
  const empty = installWindow();
  try {
    assert.deepEqual(readRecentItemStyle(), { ...DEFAULT_RECENT_ITEM_STYLE, enabled: true });
  } finally {
    empty.restore();
  }

  const stored = installWindow({
    [RECENT_ITEMS_STYLE_KEY]: JSON.stringify({
      enabled: false,
      textColor: '#FEF3C7',
      backgroundEnabled: true,
      backgroundColor: '#123456',
      bold: false,
      italic: true,
    }),
  });
  try {
    assert.deepEqual(readRecentItemStyle(), {
      enabled: false,
      textColor: 'auto',
      backgroundEnabled: true,
      backgroundColor: '#123456',
      bold: false,
      italic: true,
    });
  } finally {
    stored.restore();
  }

  const invalid = installWindow({ [RECENT_ITEMS_STYLE_KEY]: JSON.stringify({ textColor: 'red', backgroundColor: '#fff' }) });
  try {
    assert.deepEqual(readRecentItemStyle(), DEFAULT_RECENT_ITEM_STYLE);
  } finally {
    invalid.restore();
  }

  const legacyBold = installWindow({ [RECENT_ITEMS_BOLD_KEY]: 'false' });
  try {
    assert.equal(readRecentItemStyle().enabled, false);
  } finally {
    legacyBold.restore();
  }
});

test('readHiddenItemStyle sanitizes values and falls back on corruption', () => {
  const stored = installWindow({
    [HIDDEN_ITEMS_STYLE_KEY]: JSON.stringify({
      enabled: false,
      textColor: '#abcdef',
      backgroundEnabled: true,
      backgroundColor: 'not-a-color',
      bold: true,
      italic: 'yes',
    }),
  });
  try {
    assert.deepEqual(readHiddenItemStyle(), {
      enabled: false,
      textColor: '#abcdef',
      backgroundEnabled: true,
      backgroundColor: DEFAULT_HIDDEN_ITEM_STYLE.backgroundColor,
      bold: true,
      italic: DEFAULT_HIDDEN_ITEM_STYLE.italic,
    });
  } finally {
    stored.restore();
  }

  const corrupt = installWindow({ [HIDDEN_ITEMS_STYLE_KEY]: '{bad' });
  try {
    assert.deepEqual(readHiddenItemStyle(), DEFAULT_HIDDEN_ITEM_STYLE);
  } finally {
    corrupt.restore();
  }
});

test('readCustomQuickAccess filters bad entries, normalizes paths and assigns unique ids', () => {
  const env = installWindow({
    [CUSTOM_QUICK_ACCESS_KEY]: JSON.stringify([
      { path: 'C:/Projects/', name: 'Projects' },
      { path: 'c:\\projects', name: 'Duplicate' },
      { path: 'C:\\Work', name: 'Work', id: 'same' },
      { path: 'D:\\Games', name: 'Games', id: 'same' },
      { path: 'C:\\NoName', name: '   ' },
      { path: '', name: 'Empty' },
      'not-an-object',
      null,
    ]),
  });
  try {
    const items = readCustomQuickAccess();
    assert.equal(items.length, 3);
    assert.equal(items[0].name, 'Projects');
    assert.equal(items[0].path, 'C:\\Projects');
    assert.equal(items[0].id, `custom-quick-access-${encodeURIComponent('c:\\projects')}`);
    assert.equal(items[0].icon, 'folder');
    assert.equal(items[0].isCustom, true);
    assert.equal(items[1].id, 'same');
    assert.equal(items[2].id, 'same-1');
  } finally {
    env.restore();
  }

  const many = installWindow({
    [CUSTOM_QUICK_ACCESS_KEY]: JSON.stringify(
      Array.from({ length: MAX_CUSTOM_QUICK_ACCESS_ITEMS + 5 }, (_, index) => ({ path: `C:\\Item${index}`, name: `Item ${index}` })),
    ),
  });
  try {
    assert.equal(readCustomQuickAccess().length, MAX_CUSTOM_QUICK_ACCESS_ITEMS);
  } finally {
    many.restore();
  }

  const corrupt = installWindow({ [CUSTOM_QUICK_ACCESS_KEY]: '{nope' });
  try {
    assert.deepEqual(readCustomQuickAccess(), []);
  } finally {
    corrupt.restore();
  }
});

test('readQuickAccessSortMode and readQuickAccessOrder sanitize the stored values', () => {
  const modes = installWindow({ [QUICK_ACCESS_SORT_MODE_KEY]: 'name-desc' });
  try {
    assert.equal(readQuickAccessSortMode(), 'name-desc');
  } finally {
    modes.restore();
  }
  const badMode = installWindow({ [QUICK_ACCESS_SORT_MODE_KEY]: 'size' });
  try {
    assert.equal(readQuickAccessSortMode(), 'manual');
  } finally {
    badMode.restore();
  }

  const order = installWindow({
    [QUICK_ACCESS_ORDER_KEY]: JSON.stringify(['a', 'b', 'a', 'x'.repeat(181), 5, null, 'c']),
  });
  try {
    assert.deepEqual(readQuickAccessOrder(), ['a', 'b', 'c']);
  } finally {
    order.restore();
  }

  const capped = installWindow({
    [QUICK_ACCESS_ORDER_KEY]: JSON.stringify(Array.from({ length: 305 }, (_, index) => `id-${index}`)),
  });
  try {
    assert.equal(readQuickAccessOrder().length, 300);
  } finally {
    capped.restore();
  }

  const invalid = installWindow({ [QUICK_ACCESS_ORDER_KEY]: JSON.stringify({ not: 'an array' }) });
  try {
    assert.deepEqual(readQuickAccessOrder(), []);
  } finally {
    invalid.restore();
  }
});

test('readRecentFolderPaths normalizes, drops reserved paths and keeps ten unique entries', () => {
  const env = installWindow({
    [RECENT_FOLDER_PATHS_KEY]: JSON.stringify([
      'C:/Users/Carlos/',
      'c:\\users\\carlos',
      SYSTEM_HOME_PATH,
      RECYCLE_BIN_PATH,
      '::cyberfiles-something::',
      '',
      'x'.repeat(32768),
      'D:\\Data',
      42,
      '\\\\server\\share',
    ]),
  });
  try {
    assert.deepEqual(readRecentFolderPaths(), ['C:\\Users\\Carlos', 'D:\\Data', '\\\\server\\share']);
  } finally {
    env.restore();
  }

  const cap = installWindow({
    [RECENT_FOLDER_PATHS_KEY]: JSON.stringify(Array.from({ length: 15 }, (_, index) => `C:\\Folder${index}`)),
  });
  try {
    const paths = readRecentFolderPaths();
    assert.equal(paths.length, 10);
    assert.equal(paths[9], 'C:\\Folder9');
  } finally {
    cap.restore();
  }

  const invalid = installWindow({ [RECENT_FOLDER_PATHS_KEY]: '{oops' });
  try {
    assert.deepEqual(readRecentFolderPaths(), []);
  } finally {
    invalid.restore();
  }
});

test('readToastDurationPreference clamps the value between its bounds', () => {
  assert.equal(TOAST_DURATION_MIN_MS, 1500);
  assert.equal(TOAST_DURATION_MAX_MS, 15000);
  assert.equal(TOAST_DURATION_MS, 3200);

  const env = installWindow();
  try {
    assert.equal(readToastDurationPreference(), TOAST_DURATION_MS);
    env.values.set(TOAST_DURATION_KEY, '1000');
    assert.equal(readToastDurationPreference(), TOAST_DURATION_MIN_MS);
    env.values.set(TOAST_DURATION_KEY, '99999');
    assert.equal(readToastDurationPreference(), TOAST_DURATION_MAX_MS);
    env.values.set(TOAST_DURATION_KEY, '4500');
    assert.equal(readToastDurationPreference(), 4500);
    env.values.set(TOAST_DURATION_KEY, 'abc');
    assert.equal(readToastDurationPreference(), TOAST_DURATION_MS);
  } finally {
    env.restore();
  }
});

test('canSaveFolderStyle rejects reserved and portable device root locations', () => {
  for (const path of [SYSTEM_HOME_PATH, NETWORK_PATH, RECYCLE_BIN_PATH, RECENT_PATH, '', 'mtp:\\Phone']) {
    assert.equal(canSaveFolderStyle(path), false, path);
  }
  for (const path of ['C:\\Users\\Carlos', 'D:\\', 'mtp:\\Phone\\Internal Storage']) {
    assert.equal(canSaveFolderStyle(path), true, path);
  }
});

test('the legacy default layout snapshot matches the columns written by the current defaults', () => {
  assert.deepEqual(DEFAULT_LAYOUT_SNAPSHOT.columns.left, DEFAULT_LAYOUT_SNAPSHOT.columns.right);
});
