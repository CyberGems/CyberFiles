import type { HiddenItemStyle, GroupByField, NewTabActionMode, NewTabActionPreference, QuickAccessItem, QuickAccessSortMode, RecentItemStyle, SortOrder, TabSizePreferences, ViewLayout, ViewMode, SortField } from '../types';
import { DEFAULT_TOOLBAR_LABEL_POSITION, normalizeToolbarLabelPosition, type ToolbarLabelPosition } from '../components/CommandBarControl';
import { readStoredLanguage } from '../locales/LanguageContext';
import { resolveLanguage } from '../locales/languages';
import { translations, type Language } from '../locales/translations';
import type { DateFormatMode } from './dateTime';
import { normalizeListerTextScale, type ListerTextScale } from './listerTextScale';
import { isPortableDeviceRoot, normalizeFolderPathKey, normalizeWindowsPath } from './fileSystem';
import { isDedicatedLayoutPath } from './locations';
import type { WindowsTerminalOption } from './nativeFileSystem';
import { readPaneColumnPreferences } from './fileColumnPreferences';
import {
  createProfileId,
  DEFAULT_LAYOUT_SNAPSHOT,
  DEFAULT_SESSION_PROFILE_ID,
  defaultSessionSnapshot,
  readWorkspaceProfileStore,
  WORKSPACE_PROFILES_STORAGE_KEY,
  writeWorkspaceProfileStore,
  type LayoutProfile,
  type LayoutSnapshot,
  type StartupBehavior,
  type TabSessionProfile,
  type TabStripPosition,
  type WorkspaceProfileStore,
} from './workspaceProfiles';
import { RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';

export const CLOSE_BEHAVIOR_STORAGE_KEY = 'cyberfiles_close_behavior';
// Flat view reads every subfolder recursively, so ask for confirmation once a
// folder is large enough for an accidental click to be expensive.
export const FLAT_VIEW_CONFIRM_FOLDER_THRESHOLD = 20;
export const PANEL_VIEW_PREFERENCES_KEY = 'cyberfiles_panel_view_preferences_v1';
export const EMPTY_AREA_DOUBLE_CLICK_KEY = 'cyberfiles_empty_area_double_click_navigate_up';
export const TYPING_ACTIVATES_FILTER_KEY = 'cyberfiles_typing_activates_filter_v1';
export const MOUSE_GESTURES_ENABLED_KEY = 'cyberfiles_mouse_gestures_enabled_v1';
export const FOLDER_STYLE_LOCKED_KEY = 'cyberfiles_folder_style_locked';
export const AUTO_SAVE_WORKSPACE_KEY = 'cyberfiles_auto_save_workspace_v1';
export const SIDEBAR_LOCATIONS_NEW_TAB_KEY = 'cyberfiles_sidebar_locations_open_in_new_tab_v1';
export const TOOLBAR_LABEL_POSITION_KEY = 'cyberfiles_toolbar_label_position_v1';
export const NEW_TABS_NEXT_TO_CURRENT_KEY = 'cyberfiles_new_tabs_next_to_current_v1';
export const SHOW_NEW_TAB_BUTTON_KEY = 'cyberfiles_show_new_tab_button_v1';
export const DOUBLE_CLICK_TAB_BAR_KEY = 'cyberfiles_double_click_tab_bar_v2';
export const NEW_TAB_BUTTON_ACTION_KEY = 'cyberfiles_new_tab_button_action_v1';
export const DOUBLE_CLICK_TAB_ACTION_KEY = 'cyberfiles_double_click_tab_action_v1';
export const TAB_TITLE_MARQUEE_KEY = 'cyberfiles_tab_title_marquee_v1';
export const DEFAULT_NEW_TAB_FOLDER_KEY = 'cyberfiles_default_new_tab_folder_v1';
export const TAB_SIZE_PREFERENCES_KEY = 'cyberfiles_tab_size_preferences_v1';
export const TAB_CLOSE_BUTTON_MODE_KEY = 'cyberfiles_tab_close_button_mode_v1';
export const RECENT_ITEMS_BOLD_KEY = 'cyberfiles_bold_recent_items_v1';
export const RECENT_ITEMS_STYLE_KEY = 'cyberfiles_recent_items_style_v1';
export const HIDDEN_ITEMS_STYLE_KEY = 'cyberfiles_hidden_items_style_v1';
export const IMAGE_TOOLTIP_THUMBNAILS_KEY = 'cyberfiles_image_tooltip_thumbnails_v1';
export const THUMBNAILS_ENABLED_KEY = 'cyberfiles_thumbnails_enabled_v1';
export const NOTIFICATION_BANNERS_KEY = 'cyberfiles_notification_banners_v1';
export const OPERATIONS_COMPLETION_BADGE_KEY = 'cyberfiles_operations_completion_badge_v1';
export const TOAST_DURATION_KEY = 'cyberfiles_toast_duration_v1';
export const TOAST_DURATION_MIN_MS = 1500;
export const TOAST_DURATION_MAX_MS = 15000;
export function readToastDurationPreference(): number {
  try {
    const saved = window.localStorage.getItem(TOAST_DURATION_KEY);
    if (saved === null) return TOAST_DURATION_MS;
    const parsed = Number.parseInt(saved, 10);
    if (!Number.isFinite(parsed)) return TOAST_DURATION_MS;
    return Math.min(TOAST_DURATION_MAX_MS, Math.max(TOAST_DURATION_MIN_MS, parsed));
  } catch {
    return TOAST_DURATION_MS;
  }
}
export const TOOLTIPS_ENABLED_KEY = 'cyberfiles_tooltips_enabled_v1';
export const RELATIVE_GRAPHS_ENABLED_KEY = 'cyberfiles_relative_graphs_enabled_v1';
export const DATE_FORMAT_KEY = 'cyberfiles_date_format_v1';
export const DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY = 'cyberfiles_date_format_system_default_migrated_v1';
export const SHOW_HIDDEN_FILES_KEY = 'cyberfiles_show_hidden_files_v1';
export const SHOW_FILE_EXTENSIONS_KEY = 'cyberfiles_show_file_extensions_v1';
export const LISTER_TEXT_SCALE_KEY = 'cyberfiles_lister_text_scale_v1';
export const LAST_TERMINAL_OPTION_KEY = 'cyberfiles_last_terminal_option_v1';
export const STARTUP_BEHAVIOR_KEY = 'cyberfiles_startup_behavior_v1';
export const STARTUP_SESSION_KEY = 'cyberfiles_startup_session_v1';
export const SINGLE_CLICK_OPEN_KEY = 'cyberfiles_single_click_open_v1';
export const CUSTOM_QUICK_ACCESS_KEY = 'cyberfiles_custom_quick_access_v1';
export const QUICK_ACCESS_ORDER_KEY = 'cyberfiles_quick_access_order_v1';
export const QUICK_ACCESS_SORT_MODE_KEY = 'cyberfiles_quick_access_sort_mode_v1';
export const RECENT_FOLDER_PATHS_KEY = 'cyberfiles_recent_folder_paths_v1';
export const AUTO_FOLDER_SIZE_ENABLED_KEY = 'cyberfiles_auto_folder_size_enabled_v1';
export const MAX_CUSTOM_QUICK_ACCESS_ITEMS = 100;
export const MAX_TEXT_PREVIEW_BYTES = 200_000;
export const TOAST_DURATION_MS = 3200;
// One Alt+F4 can reach the app twice: WebView2 delivers the keydown, and Windows can still
// close the window natively, where Rust forwards the gesture back as main:alt-f4. A gesture
// that starts within this window of the first one is the same key press, not a new quit.
export const ALT_F4_GESTURE_WINDOW_MS = 1000;
export const DEFAULT_FOLDER_STYLE = { viewMode: 'details' as ViewMode, sortField: 'name' as SortField, sortOrder: 'asc' as SortOrder, groupBy: 'none' as GroupByField };
export const DEFAULT_TAB_SIZE_PREFERENCES: TabSizePreferences = {
  horizontalMode: 'automatic',
  horizontalEqualWidth: false,
  horizontalFixedWidth: 160,
  horizontalMinWidth: 100,
  horizontalMaxWidth: 220,
  horizontalShrinkToFit: true,
  dragHoverActivationEnabled: true,
  dragHoverActivationDelay: 640,
  verticalMode: 'automatic',
  verticalWidth: 160,
};
export const DEFAULT_RECENT_ITEM_STYLE: RecentItemStyle = {
  enabled: true,
  textColor: 'auto',
  backgroundEnabled: false,
  backgroundColor: '#92400e',
  bold: true,
  italic: false,
};
export const DEFAULT_HIDDEN_ITEM_STYLE: HiddenItemStyle = {
  enabled: true,
  textColor: 'auto',
  backgroundEnabled: false,
  backgroundColor: '#881337',
  bold: false,
  italic: true,
};

export interface PanelViewPreferences {
  layout: ViewLayout;
  tabStripPosition: TabStripPosition;
  previewOpen: boolean;
  sidebarOpen: boolean;
  activePane: 'left' | 'right';
  leftViewMode: ViewMode;
  rightViewMode: ViewMode;
  leftSortField: SortField;
  leftSortOrder: SortOrder;
  rightSortField: SortField;
  rightSortOrder: SortOrder;
  verticalSplitPercent: number;
  horizontalSplitPercent: number;
  previewSplitPercent: number;
  sidebarSplitPercent: number;
}

export const DEFAULT_PANEL_VIEW_PREFERENCES: PanelViewPreferences = {
  layout: 'dual-vertical',
  tabStripPosition: 'top',
  previewOpen: true,
  sidebarOpen: true,
  activePane: 'left',
  leftViewMode: 'details',
  rightViewMode: 'details',
  leftSortField: 'name',
  leftSortOrder: 'asc',
  rightSortField: 'name',
  rightSortOrder: 'asc',
  verticalSplitPercent: 50,
  horizontalSplitPercent: 50,
  previewSplitPercent: 72,
  sidebarSplitPercent: 22,
};

/**
 * Names for the one-time migration profiles. They are read at startup, before
 * the language provider mounts, so the stored language is resolved directly.
 * The app used to branch on `=== 'en'` and return literals in English or
 * Spanish, which gave German, French, Italian and Portuguese readers a profile
 * named in Spanish.
 */
export function migratedProfileNames(): { layout: string; session: string } {
  const language = resolveLanguage(readStoredLanguage());
  const catalog = translations[language as Language] ?? translations.en;
  return {
    layout: catalog.workspaceProfiles.migratedLayout,
    session: catalog.workspaceProfiles.migratedSession,
  };
}

export function initialWorkspaceProfileStore(): WorkspaceProfileStore {
  const store = readWorkspaceProfileStore();
  try {
    if (window.localStorage.getItem(WORKSPACE_PROFILES_STORAGE_KEY) !== null) return store;
    const legacy = readPanelViewPreferences();
    let needsWrite = false;
    const snapshot: LayoutSnapshot = {
      layout: legacy.layout,
      tabStripPosition: legacy.tabStripPosition,
      previewOpen: legacy.previewOpen,
      sidebarOpen: legacy.sidebarOpen,
      verticalSplitPercent: legacy.verticalSplitPercent,
      horizontalSplitPercent: legacy.horizontalSplitPercent,
      previewSplitPercent: legacy.previewSplitPercent,
      sidebarSplitPercent: legacy.sidebarSplitPercent,
      columns: { left: readPaneColumnPreferences('left'), right: readPaneColumnPreferences('right') },
    };
    const migratedNames = migratedProfileNames();
    if (JSON.stringify(snapshot) !== JSON.stringify(DEFAULT_LAYOUT_SNAPSHOT)) {
      const migrated: LayoutProfile = {
        id: createProfileId('layout'),
        name: migratedNames.layout,
        snapshot,
        updatedAt: Date.now(),
      };
      store.layouts = [...store.layouts, migrated];
      store.lastLayoutId = migrated.id;
      needsWrite = true;
    }
    const priorSession = defaultSessionSnapshot(SYSTEM_HOME_PATH, SYSTEM_HOME_PATH);
    priorSession.activePane = legacy.activePane;
    if (readFolderStyleLockPreference()) {
      const leftTab = priorSession.leftTabs[0];
      leftTab.viewMode = legacy.leftViewMode;
      leftTab.sortField = legacy.leftSortField;
      leftTab.sortOrder = legacy.leftSortOrder;
      leftTab.folderStyle = { viewMode: legacy.leftViewMode, sortField: legacy.leftSortField, sortOrder: legacy.leftSortOrder };
      const rightTab = priorSession.rightTabs[0];
      rightTab.viewMode = legacy.rightViewMode;
      rightTab.sortField = legacy.rightSortField;
      rightTab.sortOrder = legacy.rightSortOrder;
      rightTab.folderStyle = { viewMode: legacy.rightViewMode, sortField: legacy.rightSortField, sortOrder: legacy.rightSortOrder };
    }
    const defaultSession = defaultSessionSnapshot(SYSTEM_HOME_PATH, SYSTEM_HOME_PATH);
    if (JSON.stringify(priorSession) !== JSON.stringify(defaultSession)) {
      const migrated: TabSessionProfile = {
        id: createProfileId('session'),
        name: migratedNames.session,
        snapshot: priorSession,
        updatedAt: Date.now(),
      };
      store.sessions = [...store.sessions, migrated];
      store.lastSessionId = migrated.id;
      needsWrite = true;
    }
    if (needsWrite) writeWorkspaceProfileStore(store);
    return store;
  } catch {
    return store;
  }
}

export function isViewMode(value: unknown): value is ViewMode {
  return value === 'details' || value === 'compact' || value === 'icons' || value === 'tiles';
}

export function isSortField(value: unknown): value is SortField {
  return value === 'name' || value === 'size' || value === 'type' || value === 'createdDate' || value === 'modifiedDate' || value === 'extension' || value === 'attributes';
}

export function readPaneSplitPercent(value: unknown, defaultValue = 50, minPercent = 20, maxPercent = 80) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return defaultValue;
  return Math.max(minPercent, Math.min(maxPercent, value));
}

export function readPanelViewPreferences(): PanelViewPreferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PANEL_VIEW_PREFERENCES_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_PANEL_VIEW_PREFERENCES;
    return {
      layout: saved.layout === 'dual-horizontal' || saved.layout === 'single' ? saved.layout : 'dual-vertical',
      tabStripPosition: saved.tabStripPosition === 'bottom' || saved.tabStripPosition === 'left' || saved.tabStripPosition === 'right' ? saved.tabStripPosition : 'top',
      previewOpen: typeof saved.previewOpen === 'boolean' ? saved.previewOpen : true,
      sidebarOpen: typeof saved.sidebarOpen === 'boolean' ? saved.sidebarOpen : true,
      activePane: saved.activePane === 'right' ? 'right' : 'left',
      leftViewMode: isViewMode(saved.leftViewMode) ? saved.leftViewMode : 'details',
      rightViewMode: isViewMode(saved.rightViewMode) ? saved.rightViewMode : 'details',
      leftSortField: isSortField(saved.leftSortField) ? saved.leftSortField : 'name',
      leftSortOrder: saved.leftSortOrder === 'desc' ? 'desc' : 'asc',
      rightSortField: isSortField(saved.rightSortField) ? saved.rightSortField : 'name',
      rightSortOrder: saved.rightSortOrder === 'desc' ? 'desc' : 'asc',
      verticalSplitPercent: readPaneSplitPercent(saved.verticalSplitPercent),
      horizontalSplitPercent: readPaneSplitPercent(saved.horizontalSplitPercent),
      previewSplitPercent: readPaneSplitPercent(saved.previewSplitPercent, 72),
      sidebarSplitPercent: readPaneSplitPercent(saved.sidebarSplitPercent, 22, 20, 42),
    };
  } catch {
    return DEFAULT_PANEL_VIEW_PREFERENCES;
  }
}

export function readEmptyAreaDoubleClickPreference(): boolean {
  try {
    return window.localStorage.getItem(EMPTY_AREA_DOUBLE_CLICK_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function readTypingActivatesFilterPreference(): boolean {
  try {
    return window.localStorage.getItem(TYPING_ACTIVATES_FILTER_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function readFolderStyleLockPreference(): boolean {
  try {
    return window.localStorage.getItem(FOLDER_STYLE_LOCKED_KEY) === 'true';
  } catch {
    return false;
  }
}

/* Locations allowed to store a folder style: excludes the dedicated layouts,
   the recycle bin, recents and portable device roots, matching the
   canModifyFolder guard the context menu uses. */
export function canSaveFolderStyle(path: string): boolean {
  return Boolean(path) && !isDedicatedLayoutPath(path) && path !== RECYCLE_BIN_PATH && path !== RECENT_PATH && !isPortableDeviceRoot(path);
}

export function readBooleanPreference(key: string, defaultValue: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? defaultValue : saved === 'true';
  } catch {
    return defaultValue;
  }
}

export function readToolbarLabelPositionPreference(): ToolbarLabelPosition {
  try {
    return normalizeToolbarLabelPosition(window.localStorage.getItem(TOOLBAR_LABEL_POSITION_KEY));
  } catch {
    return DEFAULT_TOOLBAR_LABEL_POSITION;
  }
}

export const NEW_TAB_ACTION_MODES: NewTabActionMode[] = [
  'current-folder',
  'duplicate',
  'default-folder',
  'home-folder',
  'empty-tab',
  'location',
];

export function readNewTabActionPreference(key: string): NewTabActionPreference {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (!saved || typeof saved !== 'object') return { mode: 'default-folder', path: '' };
    const candidate = saved as Partial<NewTabActionPreference>;
    return {
      mode: NEW_TAB_ACTION_MODES.includes(candidate.mode as NewTabActionMode)
        ? candidate.mode as NewTabActionMode
        : 'default-folder',
      path: typeof candidate.path === 'string' ? candidate.path : '',
    };
  } catch {
    return { mode: 'default-folder', path: '' };
  }
}

export function readStringPreference(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function readTabSizePreferences(): TabSizePreferences {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(TAB_SIZE_PREFERENCES_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_TAB_SIZE_PREFERENCES;
    const candidate = saved as Partial<TabSizePreferences>;
    const numberInRange = (value: unknown, fallback: number, minimum: number, maximum: number) =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(maximum, Math.max(minimum, Math.round(value)))
        : fallback;
    const horizontalMinWidth = numberInRange(candidate.horizontalMinWidth, DEFAULT_TAB_SIZE_PREFERENCES.horizontalMinWidth, 80, 240);
    const horizontalMaxWidth = numberInRange(candidate.horizontalMaxWidth, DEFAULT_TAB_SIZE_PREFERENCES.horizontalMaxWidth, horizontalMinWidth, 360);
    return {
      horizontalMode: candidate.horizontalMode === 'fixed' ? 'fixed' : 'automatic',
      horizontalEqualWidth: candidate.horizontalEqualWidth === true,
      horizontalFixedWidth: numberInRange(candidate.horizontalFixedWidth, DEFAULT_TAB_SIZE_PREFERENCES.horizontalFixedWidth, 80, 360),
      horizontalMinWidth,
      horizontalMaxWidth,
      horizontalShrinkToFit: candidate.horizontalShrinkToFit !== false,
      dragHoverActivationEnabled: candidate.dragHoverActivationEnabled !== false,
      dragHoverActivationDelay: numberInRange(candidate.dragHoverActivationDelay, DEFAULT_TAB_SIZE_PREFERENCES.dragHoverActivationDelay, 100, 3000),
      verticalMode: candidate.verticalMode === 'fixed' ? 'fixed' : 'automatic',
      verticalWidth: numberInRange(candidate.verticalWidth, DEFAULT_TAB_SIZE_PREFERENCES.verticalWidth, 100, 360),
    };
  } catch {
    return DEFAULT_TAB_SIZE_PREFERENCES;
  }
}

export function readDateFormatPreference(): DateFormatMode {
  try {
    const storage = window.localStorage;
    const saved = storage.getItem(DATE_FORMAT_KEY);
    if (storage.getItem(DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY) !== 'true') {
      if (saved === 'universal') storage.setItem(DATE_FORMAT_KEY, 'system');
      storage.setItem(DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY, 'true');
      return saved === 'application' ? 'application' : 'system';
    }
    return saved === 'application' || saved === 'system' || saved === 'universal' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function readListerTextScalePreference(): ListerTextScale {
  try {
    const saved = window.localStorage.getItem(LISTER_TEXT_SCALE_KEY);
    return normalizeListerTextScale(saved);
  } catch {
    return 'normal';
  }
}

export function readLastTerminalOption(): WindowsTerminalOption {
  try {
    const saved = window.localStorage.getItem(LAST_TERMINAL_OPTION_KEY);
    return saved === 'cmd-admin' || saved === 'powershell' || saved === 'powershell-admin' ? saved : 'cmd';
  } catch {
    return 'cmd';
  }
}

export function readStartupBehavior(): StartupBehavior {
  try {
    const saved = window.localStorage.getItem(STARTUP_BEHAVIOR_KEY);
    return saved === 'home' || saved === 'session' ? saved : 'continue';
  } catch {
    return 'continue';
  }
}

export function readStartupSessionId(): string {
  try {
    const saved = window.localStorage.getItem(STARTUP_SESSION_KEY);
    return saved && saved.length <= 180 ? saved : DEFAULT_SESSION_PROFILE_ID;
  } catch {
    return DEFAULT_SESSION_PROFILE_ID;
  }
}

export function readRecentItemStyle(): RecentItemStyle {
  try {
    const saved = JSON.parse(window.localStorage.getItem(RECENT_ITEMS_STYLE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_RECENT_ITEM_STYLE, enabled: readBooleanPreference(RECENT_ITEMS_BOLD_KEY, true) };
    }
    const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
    return {
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : readBooleanPreference(RECENT_ITEMS_BOLD_KEY, true),
      textColor: saved.textColor === 'auto' || !isColor(saved.textColor) || saved.textColor.toLowerCase() === '#fef3c7'
        ? 'auto'
        : saved.textColor,
      backgroundEnabled: typeof saved.backgroundEnabled === 'boolean' ? saved.backgroundEnabled : DEFAULT_RECENT_ITEM_STYLE.backgroundEnabled,
      backgroundColor: isColor(saved.backgroundColor) ? saved.backgroundColor : DEFAULT_RECENT_ITEM_STYLE.backgroundColor,
      bold: typeof saved.bold === 'boolean' ? saved.bold : DEFAULT_RECENT_ITEM_STYLE.bold,
      italic: typeof saved.italic === 'boolean' ? saved.italic : DEFAULT_RECENT_ITEM_STYLE.italic,
    };
  } catch {
    return { ...DEFAULT_RECENT_ITEM_STYLE, enabled: readBooleanPreference(RECENT_ITEMS_BOLD_KEY, true) };
  }
}

export function readHiddenItemStyle(): HiddenItemStyle {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HIDDEN_ITEMS_STYLE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return { ...DEFAULT_HIDDEN_ITEM_STYLE };
    const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
    return {
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_HIDDEN_ITEM_STYLE.enabled,
      textColor: saved.textColor === 'auto' || !isColor(saved.textColor) ? 'auto' : saved.textColor,
      backgroundEnabled: typeof saved.backgroundEnabled === 'boolean' ? saved.backgroundEnabled : DEFAULT_HIDDEN_ITEM_STYLE.backgroundEnabled,
      backgroundColor: isColor(saved.backgroundColor) ? saved.backgroundColor : DEFAULT_HIDDEN_ITEM_STYLE.backgroundColor,
      bold: typeof saved.bold === 'boolean' ? saved.bold : DEFAULT_HIDDEN_ITEM_STYLE.bold,
      italic: typeof saved.italic === 'boolean' ? saved.italic : DEFAULT_HIDDEN_ITEM_STYLE.italic,
    };
  } catch {
    return { ...DEFAULT_HIDDEN_ITEM_STYLE };
  }
}

export function readCustomQuickAccess(): QuickAccessItem[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(CUSTOM_QUICK_ACCESS_KEY) || 'null');
    if (!Array.isArray(saved)) return [];

    const items: QuickAccessItem[] = [];
    const seenPaths = new Set<string>();
    const seenIds = new Set<string>();
    for (const value of saved.slice(0, MAX_CUSTOM_QUICK_ACCESS_ITEMS)) {
      if (!value || typeof value !== 'object') continue;
      const candidate = value as Partial<QuickAccessItem>;
      const path = typeof candidate.path === 'string' ? normalizeWindowsPath(candidate.path.trim()) : '';
      const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 80) : '';
      if (!path || path.length > 32767 || !name) continue;
      const pathKey = normalizeFolderPathKey(path);
      if (seenPaths.has(pathKey)) continue;
      const baseId = typeof candidate.id === 'string' && candidate.id
        ? candidate.id.slice(0, 180)
        : `custom-quick-access-${encodeURIComponent(pathKey)}`;
      let id = baseId;
      let suffix = 1;
      while (seenIds.has(id)) id = `${baseId}-${suffix++}`;
      seenPaths.add(pathKey);
      seenIds.add(id);
      items.push({ id, name, path, icon: 'folder', isCustom: true });
    }
    return items;
  } catch {
    return [];
  }
}

export function readQuickAccessSortMode(): QuickAccessSortMode {
  try {
    const mode = window.localStorage.getItem(QUICK_ACCESS_SORT_MODE_KEY);
    return mode === 'name' || mode === 'name-desc' ? mode : 'manual';
  } catch {
    return 'manual';
  }
}

export function readQuickAccessOrder(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(QUICK_ACCESS_ORDER_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    return [...new Set(saved.filter((value): value is string => typeof value === 'string' && value.length <= 180))].slice(0, 300);
  } catch {
    return [];
  }
}
export function readRecentFolderPaths(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(RECENT_FOLDER_PATHS_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    const paths: string[] = [];
    for (const value of saved) {
      if (typeof value !== 'string') continue;
      const path = normalizeWindowsPath(value.trim());
      if (!path || path.length > 32767 || path === SYSTEM_HOME_PATH || path === RECYCLE_BIN_PATH || path.startsWith('::')) continue;
      const key = normalizeFolderPathKey(path);
      if (seen.has(key)) continue;
      seen.add(key);
      paths.push(path);
      if (paths.length === 10) break;
    }
    return paths;
  } catch {
    return [];
  }
}
