import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { homeDir } from '@tauri-apps/api/path';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { 
  FileItem, 
  TabState, 
  ViewLayout, 
  ViewMode, 
  SortField,
  SortOrder,
  RECYCLE_BIN_PATH,
  RECENT_PATH,
  SYSTEM_HOME_PATH,
  NETWORK_PATH,
  ContextMenuPosition, 
  DriveInfo, 
  QuickAccessItem,
  QuickAccessSortMode,
  HiddenItemStyle,
  RecentItemStyle,
  GroupByField,
  ArchiveExtractionMode,
  TabCloseButtonMode,
  type IconZoomLevel,
  type NetworkResource,
  type SavedNetworkHost,
  type NewTabActionPreference,
  type NewTabActionMode,
  type NewTabTrigger,
  type DraggedFileItem,
  type FileDropOperation,
  type TabSizePreferences,
} from './types';
import { lazyWithRetry, MODULE_LOAD_FAILED_EVENT } from './components/LazyModule';
import { useExternalFileDrop, type ExternalInvalidDropReason } from './hooks/useExternalFileDrop';
import { filterOutboundDraggablePaths, planAddressBarDrop, type AddressBarDropEntry } from './utils/externalDrop';
import {
  getChildItems, 
  getParentPath, 
  sortFiles, 
  detectFileType, 
  getFileExtension,
  formatFileSize,
  getRootItems,
  getItemsInTree,
  getUniqueName,
  getPathDriveLetter,
  getPortableDeviceRoot,
  getUncHostRoot,
  canonicalListingPath,
  isPathOnUnavailableDrive,
  isPathOnUnavailablePortableDevice,
  isPortableDeviceRoot,
  isPortablePath,
  isPortableStorageRoot,
  isSameOrDescendantPath,
  isTextPreviewableFile,
  isMediaStylePath,
  isUncPath,
  isUncServerRoot,
  isWindowsDriveRoot,
  isValidFileName,
  joinWindowsPath,
  normalizeDriveLetter,
  normalizeNetworkHostInput,
  rewritePathPrefix,
  normalizeWindowsPath,
  registerKnownMediaFolderPaths,
} from './utils/fileSystem';
import { HeaderBar } from './components/HeaderBar';
import {
  DEFAULT_TOOLBAR_LABEL_POSITION,
  normalizeToolbarLabelPosition,
  type ToolbarLabelPosition,
} from './components/CommandBarControl';
import type { CommandPaletteCommand } from './components/CommandPalette';
import { WindowTitleBar } from './components/WindowTitleBar';
import { BrowserPreviewBanner } from './components/BrowserPreviewBanner';
import { Sidebar } from './components/Sidebar';
import type { PaneSelectionActions } from './components/PaneActionBar';
import { PaneSplitter } from './components/PaneSplitter';
import { PreviewPane } from './components/PreviewPane';
import { BottomStatusBar } from './components/BottomStatusBar';
import { ContextMenu } from './components/ContextMenu';
import { TabContextMenu, type TabMenuAction } from './components/TabContextMenu';
import { TabStripContextMenu, type TabStripMenuAction } from './components/TabStripContextMenu';
import { CreateItemModal, type NewItemKind } from './components/CreateItemModal';
import { CreateZipModal } from './components/CreateZipModal';
import { MapNetworkDriveModal } from './components/MapNetworkDriveModal';
import { NetworkCredentialsModal } from './components/NetworkCredentialsModal';
import { TextInputContextMenu } from './components/TextInputContextMenu';
import { TooltipPreferenceContext } from './components/Tooltip';
import { WorkspaceManagerModal } from './components/WorkspaceManagerModal';
import { UnsavedWorkspaceChangesModal, type WorkspaceChangesSaveNames } from './components/UnsavedWorkspaceChangesModal';
import { FileOperationModal, type TransferOperationView, type TransferKind, type TransferStatus } from './components/FileOperationModal';
import type { UndoHistoryItem } from './components/UndoHistoryMenu';


import { useLanguage } from './locales/LanguageContext';
import { intlLocale } from './locales/languages';
import { plural } from './locales/plural';
import { readPaneColumnPreferences, writePaneColumnPreferences } from './utils/fileColumnPreferences';
import { readDeleteConfirmation, writeDeleteConfirmation, type DeleteConfirmationPreference } from './utils/deletePreferences';
import { folderStylePathKey, folderStyleToCarry, readSavedFolderStyles, resolveAutoViewMode, resolveFolderStyle, savedFolderStyleForPath, writeSavedFolderStyles, type SavedFolderStyles } from './utils/folderStylePreferences';
import { FolderIconModal } from './components/FolderIconModal';
import {
  readCustomFolderIcons,
  setCustomFolderIcon,
  getCustomFolderIcon,
  type SavedFolderIcons,
  type CustomFolderIconConfig,
} from './utils/folderIconPreferences';
import {
  createProfileId,
  DEFAULT_LAYOUT_PROFILE_ID,
  DEFAULT_LAYOUT_SNAPSHOT,
  DEFAULT_SESSION_PROFILE_ID,
  defaultSessionSnapshot,
  normalizeLayoutSnapshot,
  normalizeSessionSnapshot,
  readWorkspaceProfileStore,
  WORKSPACE_PROFILES_STORAGE_KEY,
  writeWorkspaceProfileStore,
  type LayoutProfile,
  type LayoutSnapshot,
  type PaneColumnsSnapshot,
  type SavedTabState,
  type StartupBehavior,
  type TabStripPosition,
  type TabSessionProfile,
  type TabSessionSnapshot,
  type WorkspacePaneId,
  type WorkspaceProfile,
  type WorkspaceProfileStore,
} from './utils/workspaceProfiles';
import { authenticateNativeNetworkResource, disconnectNativeNetworkDrive, describeNativeAddressTarget, expandNativeEnvironmentPath, chooseNativeFile, chooseNativeFolder, clearNativeFileClipboard, cancelNativeTransferOperation, createNativeDirectory, createNativeTextFile, createNativeShortcut, editWindowsHostsFile, ejectNativePortableDevice, emptyNativeRecycleBin, getNativeDriveCapacities, getNativeFileClipboard, invokeNativeShellMenuVerb, getWindowsSpecialFolders, mapNativeNetworkDrive, openFolderInWindowsExplorer, openWindowsTerminalHere, parseNetworkAuthFailedError, parseNetworkAuthRequiredError, parseNetworkMapFailedError, pasteNativeClipboardImage, probeNativeNetworkHosts, getNativeRecycleBinStatus, isTauriDesktop, listNativeDirectory, listNativeFlatDirectory, listNativeDrives, listNativeNetworkResources, listNativeRecycleBin, listNativeSystemLocations, loadNativeTextPreview, moveNativeItemsToRecycleBin, permanentlyDeleteNativeItems, openNativeFileWithDefaultApp, renameNativeItem, restoreNativeFileMetadataBatch, restoreNativeRecycleBinItems, setNativeFileClipboard, setNativeTrayLanguage, setNativeWatchedDirectories, buildNativeShellMenu, dropNativeShellMenu, showNativeFileProperties, showNativeShellContextMenu, startNativeTransferOperation, startNativeArchiveExtractionOperation, startNativeZipCompressionOperation, startNativeOutboundFileDrag, pauseNativeTransferOperation, resumeNativeTransferOperation, updateNativeFileMetadataBatch, type BuiltNativeShellMenu, type FileMetadataUpdateRequest, type NativeDirectoryCounts, type NativeFileMetadataRestoreEntry, type NativeTransferProgress, type NativeTransferFinished, type NativeLocation, type RecycleBinStatus, type WindowsSpecialFolder, type WindowsTerminalOption } from './utils/nativeFileSystem';
import { formatLocalDateTime, type DateFormatMode } from './utils/dateTime';
import { normalizeListerTextScale, type ListerTextScale } from './utils/listerTextScale';
import {
  fetchLaunchContext,
  fetchWindowsFolderHandler,
  fetchWindowsFolderHandlerExceptions,
  getLaunchTargetPath,
  readWinEOpenBehavior,
  setWindowsFolderHandlerExceptions,
  type FolderHandlerException,
  type WindowsFolderHandlerStatus,
} from './utils/systemIntegration';
import { isDedicatedLayoutPath } from './utils/locations';
import { bringDesktopWindowToFront } from './utils/desktopWindow';
import { bootRecoveryResult, clearRecoverySnapshot, compareSnapshots, writeRecoverySnapshot, type RecoverySnapshot } from './utils/recoverySnapshot';
import { recentFileActions, recordRecentEntry, removeRecentEntry, renameRecentEntries, toRecentFileItem, type RecentEntry } from './utils/recentFiles';
import { AUTO_CHECK_INTERVAL_MS, checkForUpdate, getAutoCheckUpdates, getNotifiedVersion, isSkippedVersion, setAutoCheckUpdates, setNotifiedVersion, setSkippedVersion, type AvailableUpdate } from './utils/updates';
import { readStoredLanguage } from './locales/LanguageContext';
import { resolveLanguage } from './locales/languages';
import { translations, type Language } from './locales/translations';
import { loadOnboardingCompleted } from './utils/onboardingState';

const AboutModal = lazyWithRetry(() => import('./components/AboutModal').then(module => ({ default: module.AboutModal })));
const UpdateModal = lazyWithRetry(() => import('./components/UpdateModal').then(module => ({ default: module.UpdateModal })));
const FindFilesModal = lazyWithRetry(() => import('./components/FindFilesModal').then(module => ({ default: module.FindFilesModal })));
const BatchRenameModal = lazyWithRetry(() => import('./components/BatchRenameModal').then(module => ({ default: module.BatchRenameModal })));
const FileAttributesModal = lazyWithRetry(() => import('./components/FileAttributesModal').then(module => ({ default: module.FileAttributesModal })));
const KeyboardShortcutsModal = lazyWithRetry(() => import('./components/KeyboardShortcutsModal').then(module => ({ default: module.KeyboardShortcutsModal })));
const CommandPalette = lazyWithRetry(() => import('./components/CommandPalette').then(module => ({ default: module.CommandPalette })));
const ConfirmActionModal = lazyWithRetry(() => import('./components/ConfirmActionModal').then(module => ({ default: module.ConfirmActionModal })));
const CloseWindowModal = lazyWithRetry(() => import('./components/CloseWindowModal').then(module => ({ default: module.CloseWindowModal })));
const SettingsModal = lazyWithRetry(() => import('./components/SettingsModal').then(module => ({ default: module.SettingsModal })));
const OnboardingWelcome = lazyWithRetry(() => import('./components/OnboardingWelcome').then(module => ({ default: module.OnboardingWelcome })));
const RecoveryModal = lazyWithRetry(() => import('./components/RecoveryModal').then(module => ({ default: module.RecoveryModal })));
const FilePane = lazyWithRetry(() => import('./components/FilePane').then(module => ({ default: module.FilePane })));
const CLOSE_BEHAVIOR_STORAGE_KEY = 'cyberfiles_close_behavior';
// Flat view reads every subfolder recursively, so ask for confirmation once a
// folder is large enough for an accidental click to be expensive.
const FLAT_VIEW_CONFIRM_FOLDER_THRESHOLD = 20;
const PANEL_VIEW_PREFERENCES_KEY = 'cyberfiles_panel_view_preferences_v1';
const EMPTY_AREA_DOUBLE_CLICK_KEY = 'cyberfiles_empty_area_double_click_navigate_up';
const TYPING_ACTIVATES_FILTER_KEY = 'cyberfiles_typing_activates_filter_v1';
const MOUSE_GESTURES_ENABLED_KEY = 'cyberfiles_mouse_gestures_enabled_v1';
const FOLDER_STYLE_LOCKED_KEY = 'cyberfiles_folder_style_locked';
const AUTO_SAVE_WORKSPACE_KEY = 'cyberfiles_auto_save_workspace_v1';
const SIDEBAR_LOCATIONS_NEW_TAB_KEY = 'cyberfiles_sidebar_locations_open_in_new_tab_v1';
const TOOLBAR_LABEL_POSITION_KEY = 'cyberfiles_toolbar_label_position_v1';
const NEW_TABS_NEXT_TO_CURRENT_KEY = 'cyberfiles_new_tabs_next_to_current_v1';
const SHOW_NEW_TAB_BUTTON_KEY = 'cyberfiles_show_new_tab_button_v1';
const DOUBLE_CLICK_TAB_BAR_KEY = 'cyberfiles_double_click_tab_bar_v2';
const NEW_TAB_BUTTON_ACTION_KEY = 'cyberfiles_new_tab_button_action_v1';
const DOUBLE_CLICK_TAB_ACTION_KEY = 'cyberfiles_double_click_tab_action_v1';
const TAB_TITLE_MARQUEE_KEY = 'cyberfiles_tab_title_marquee_v1';
const DEFAULT_NEW_TAB_FOLDER_KEY = 'cyberfiles_default_new_tab_folder_v1';
const TAB_SIZE_PREFERENCES_KEY = 'cyberfiles_tab_size_preferences_v1';
const TAB_CLOSE_BUTTON_MODE_KEY = 'cyberfiles_tab_close_button_mode_v1';
const RECENT_ITEMS_BOLD_KEY = 'cyberfiles_bold_recent_items_v1';
const RECENT_ITEMS_STYLE_KEY = 'cyberfiles_recent_items_style_v1';
const HIDDEN_ITEMS_STYLE_KEY = 'cyberfiles_hidden_items_style_v1';
const IMAGE_TOOLTIP_THUMBNAILS_KEY = 'cyberfiles_image_tooltip_thumbnails_v1';
const THUMBNAILS_ENABLED_KEY = 'cyberfiles_thumbnails_enabled_v1';
const NOTIFICATION_BANNERS_KEY = 'cyberfiles_notification_banners_v1';
const OPERATIONS_COMPLETION_BADGE_KEY = 'cyberfiles_operations_completion_badge_v1';
const TOAST_DURATION_KEY = 'cyberfiles_toast_duration_v1';
const TOAST_DURATION_MIN_MS = 1500;
const TOAST_DURATION_MAX_MS = 15000;
function readToastDurationPreference(): number {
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
const TOOLTIPS_ENABLED_KEY = 'cyberfiles_tooltips_enabled_v1';
const RELATIVE_GRAPHS_ENABLED_KEY = 'cyberfiles_relative_graphs_enabled_v1';
const DATE_FORMAT_KEY = 'cyberfiles_date_format_v1';
const DATE_FORMAT_SYSTEM_DEFAULT_MIGRATION_KEY = 'cyberfiles_date_format_system_default_migrated_v1';
const SHOW_HIDDEN_FILES_KEY = 'cyberfiles_show_hidden_files_v1';
const SHOW_FILE_EXTENSIONS_KEY = 'cyberfiles_show_file_extensions_v1';
const LISTER_TEXT_SCALE_KEY = 'cyberfiles_lister_text_scale_v1';
const LAST_TERMINAL_OPTION_KEY = 'cyberfiles_last_terminal_option_v1';
const STARTUP_BEHAVIOR_KEY = 'cyberfiles_startup_behavior_v1';
const STARTUP_SESSION_KEY = 'cyberfiles_startup_session_v1';
const SINGLE_CLICK_OPEN_KEY = 'cyberfiles_single_click_open_v1';
const CUSTOM_QUICK_ACCESS_KEY = 'cyberfiles_custom_quick_access_v1';
const QUICK_ACCESS_ORDER_KEY = 'cyberfiles_quick_access_order_v1';
const QUICK_ACCESS_SORT_MODE_KEY = 'cyberfiles_quick_access_sort_mode_v1';
const RECENT_FOLDER_PATHS_KEY = 'cyberfiles_recent_folder_paths_v1';
const SAVED_NETWORK_HOSTS_KEY = 'cyberfiles_saved_network_hosts_v1';
const AUTO_FOLDER_SIZE_ENABLED_KEY = 'cyberfiles_auto_folder_size_enabled_v1';
const MAX_CUSTOM_QUICK_ACCESS_ITEMS = 100;
const MAX_TEXT_PREVIEW_BYTES = 200_000;
const TOAST_DURATION_MS = 3200;
// One Alt+F4 can reach the app twice: WebView2 delivers the keydown, and Windows can still
// close the window natively, where Rust forwards the gesture back as main:alt-f4. A gesture
// that starts within this window of the first one is the same key press, not a new quit.
const ALT_F4_GESTURE_WINDOW_MS = 1000;
const DEFAULT_FOLDER_STYLE = { viewMode: 'details' as ViewMode, sortField: 'name' as SortField, sortOrder: 'asc' as SortOrder, groupBy: 'none' as GroupByField };
const DEFAULT_TAB_SIZE_PREFERENCES: TabSizePreferences = {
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
const DEFAULT_RECENT_ITEM_STYLE: RecentItemStyle = {
  enabled: true,
  textColor: 'auto',
  backgroundEnabled: false,
  backgroundColor: '#92400e',
  bold: true,
  italic: false,
};
const DEFAULT_HIDDEN_ITEM_STYLE: HiddenItemStyle = {
  enabled: true,
  textColor: 'auto',
  backgroundEnabled: false,
  backgroundColor: '#881337',
  bold: false,
  italic: true,
};

interface PanelViewPreferences {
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

type PendingWorkspaceAction =
  | { type: 'quit'; remember: boolean }
  | { type: 'close' }
  | { type: 'layout'; id: string }
  | { type: 'session'; id: string }
  | { type: 'workspace'; id: string };

type UndoDescriptor =
  | { type: 'rename'; pairs: Array<{ before: string; after: string }> }
  | { type: 'remove'; paths: string[] }
  | { type: 'restore'; items: Array<{ id: string; originalPath: string }> }
  | { type: 'move'; pairs: Array<{ from: string; to: string }> }
  | { type: 'remove-virtual'; paths: string[] }
  | { type: 'attributes'; entries: NativeFileMetadataRestoreEntry[] };

interface UndoRecord extends UndoHistoryItem {
  undo: UndoDescriptor | null;
}

const DEFAULT_PANEL_VIEW_PREFERENCES: PanelViewPreferences = {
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
function migratedProfileNames(): { layout: string; session: string } {
  const language = resolveLanguage(readStoredLanguage());
  const catalog = translations[language as Language] ?? translations.en;
  return {
    layout: catalog.workspaceProfiles.migratedLayout,
    session: catalog.workspaceProfiles.migratedSession,
  };
}

function initialWorkspaceProfileStore(): WorkspaceProfileStore {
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

function isViewMode(value: unknown): value is ViewMode {
  return value === 'details' || value === 'compact' || value === 'icons' || value === 'tiles';
}

function isSortField(value: unknown): value is SortField {
  return value === 'name' || value === 'size' || value === 'type' || value === 'createdDate' || value === 'modifiedDate' || value === 'extension' || value === 'attributes';
}

function readPaneSplitPercent(value: unknown, defaultValue = 50, minPercent = 20, maxPercent = 80) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return defaultValue;
  return Math.max(minPercent, Math.min(maxPercent, value));
}

function readPanelViewPreferences(): PanelViewPreferences {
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

function readEmptyAreaDoubleClickPreference(): boolean {
  try {
    return window.localStorage.getItem(EMPTY_AREA_DOUBLE_CLICK_KEY) !== 'false';
  } catch {
    return true;
  }
}

function readTypingActivatesFilterPreference(): boolean {
  try {
    return window.localStorage.getItem(TYPING_ACTIVATES_FILTER_KEY) !== 'false';
  } catch {
    return true;
  }
}

function readFolderStyleLockPreference(): boolean {
  try {
    return window.localStorage.getItem(FOLDER_STYLE_LOCKED_KEY) === 'true';
  } catch {
    return false;
  }
}

/* Locations allowed to store a folder style: excludes the dedicated layouts,
   the recycle bin, recents and portable device roots, matching the
   canModifyFolder guard the context menu uses. */
function canSaveFolderStyle(path: string): boolean {
  return Boolean(path) && !isDedicatedLayoutPath(path) && path !== RECYCLE_BIN_PATH && path !== RECENT_PATH && !isPortableDeviceRoot(path);
}

function readBooleanPreference(key: string, defaultValue: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? defaultValue : saved === 'true';
  } catch {
    return defaultValue;
  }
}

function readToolbarLabelPositionPreference(): ToolbarLabelPosition {
  try {
    return normalizeToolbarLabelPosition(window.localStorage.getItem(TOOLBAR_LABEL_POSITION_KEY));
  } catch {
    return DEFAULT_TOOLBAR_LABEL_POSITION;
  }
}

const NEW_TAB_ACTION_MODES: NewTabActionMode[] = [
  'current-folder',
  'duplicate',
  'default-folder',
  'home-folder',
  'empty-tab',
  'location',
];

function readNewTabActionPreference(key: string): NewTabActionPreference {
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

function readStringPreference(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function readTabSizePreferences(): TabSizePreferences {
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

function readDateFormatPreference(): DateFormatMode {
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

function readListerTextScalePreference(): ListerTextScale {
  try {
    const saved = window.localStorage.getItem(LISTER_TEXT_SCALE_KEY);
    return normalizeListerTextScale(saved);
  } catch {
    return 'normal';
  }
}

function readLastTerminalOption(): WindowsTerminalOption {
  try {
    const saved = window.localStorage.getItem(LAST_TERMINAL_OPTION_KEY);
    return saved === 'cmd-admin' || saved === 'powershell' || saved === 'powershell-admin' ? saved : 'cmd';
  } catch {
    return 'cmd';
  }
}

function readStartupBehavior(): StartupBehavior {
  try {
    const saved = window.localStorage.getItem(STARTUP_BEHAVIOR_KEY);
    return saved === 'home' || saved === 'session' ? saved : 'continue';
  } catch {
    return 'continue';
  }
}

function readStartupSessionId(): string {
  try {
    const saved = window.localStorage.getItem(STARTUP_SESSION_KEY);
    return saved && saved.length <= 180 ? saved : DEFAULT_SESSION_PROFILE_ID;
  } catch {
    return DEFAULT_SESSION_PROFILE_ID;
  }
}

function readRecentItemStyle(): RecentItemStyle {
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

function readHiddenItemStyle(): HiddenItemStyle {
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

function useKeepModalMountedAfterFirstOpen(isOpen: boolean) {
  const [hasOpened, setHasOpened] = useState(isOpen);
  useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);
  return hasOpened;
}

function readCustomQuickAccess(): QuickAccessItem[] {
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
      const pathKey = getPathKey(path);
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

function readQuickAccessSortMode(): QuickAccessSortMode {
  try {
    const mode = window.localStorage.getItem(QUICK_ACCESS_SORT_MODE_KEY);
    return mode === 'name' || mode === 'name-desc' ? mode : 'manual';
  } catch {
    return 'manual';
  }
}

function readQuickAccessOrder(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(QUICK_ACCESS_ORDER_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    return [...new Set(saved.filter((value): value is string => typeof value === 'string' && value.length <= 180))].slice(0, 300);
  } catch {
    return [];
  }
}
type FolderStyle = { viewMode: ViewMode; sortField: SortField; sortOrder: SortOrder; groupBy: GroupByField; iconZoom?: IconZoomLevel };

function styleForPath(path: string, style: FolderStyle) {
  return { ...style, viewMode: isMediaStylePath(path) ? 'icons' as ViewMode : style.viewMode };
}

function displayedStyleForPath(path: string, style: FolderStyle, savedStyles: SavedFolderStyles, styleLocked = false): FolderStyle {
  const resolved = styleLocked ? (savedFolderStyleForPath(path, savedStyles) ?? style) : resolveFolderStyle(path, style, savedStyles);
  // Recents is a timeline: entering it always lands newest-first, whatever the carried style is.
  if (path === RECENT_PATH) return { ...resolved, sortField: 'lastOpened', sortOrder: 'desc', groupBy: 'none' };
  return resolved;
}

function readRecentFolderPaths(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(RECENT_FOLDER_PATHS_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    const paths: string[] = [];
    for (const value of saved) {
      if (typeof value !== 'string') continue;
      const path = normalizeWindowsPath(value.trim());
      if (!path || path.length > 32767 || path === SYSTEM_HOME_PATH || path === RECYCLE_BIN_PATH || path.startsWith('::')) continue;
      const key = getPathKey(path);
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

function readSavedNetworkHosts(): SavedNetworkHost[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(SAVED_NETWORK_HOSTS_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    const hosts: SavedNetworkHost[] = [];
    for (const value of saved) {
      if (typeof value === 'string') {
        const hostRoot = getUncHostRoot(value);
        if (!hostRoot) continue;
        const key = getPathKey(hostRoot);
        if (seen.has(key)) continue;
        seen.add(key);
        hosts.push({ path: hostRoot });
      } else if (value && typeof value === 'object') {
        const candidate = value as Record<string, unknown>;
        if (typeof candidate.path !== 'string') continue;
        const hostRoot = getUncHostRoot(candidate.path);
        if (!hostRoot) continue;
        const key = getPathKey(hostRoot);
        if (seen.has(key)) continue;
        seen.add(key);
        const alias = typeof candidate.alias === 'string' && candidate.alias.trim()
          ? candidate.alias.trim().slice(0, 80)
          : undefined;
        const note = typeof candidate.note === 'string' && candidate.note.trim()
          ? candidate.note.trim().slice(0, 160)
          : undefined;
        const pinned = candidate.pinned === true ? true : undefined;
        hosts.push({ path: hostRoot, alias, note, pinned });
      }
      if (hosts.length === 50) break;
    }
    return hosts;
  } catch {
    return [];
  }
}

function getTabFolderStyle(tab: TabState): FolderStyle {
  return {
    viewMode: tab.folderStyle?.viewMode ?? tab.viewMode,
    sortField: tab.folderStyle?.sortField ?? tab.sortField,
    sortOrder: tab.folderStyle?.sortOrder ?? tab.sortOrder,
    groupBy: tab.folderStyle?.groupBy ?? tab.groupBy ?? 'none',
    ...(tab.folderStyle?.iconZoom ? { iconZoom: tab.folderStyle.iconZoom } : {}),
  };
}

function getNavigationFolderStyle(tab: TabState, locked: boolean, savedStyles: SavedFolderStyles): FolderStyle {
  return folderStyleToCarry(tab.currentPath, getTabFolderStyle(tab), tab.folderStyleOnEntry, locked, savedStyles, DEFAULT_FOLDER_STYLE);
}

function setTabViewMode(tab: TabState, viewMode: ViewMode): TabState {
  return { ...tab, viewMode, folderStyle: { ...getTabFolderStyle(tab), viewMode } };
}

function setTabIconZoom(tab: TabState, iconZoom: IconZoomLevel): TabState {
  return { ...tab, folderStyle: { ...getTabFolderStyle(tab), iconZoom } };
}

function toggleTabSort(tab: TabState, sortField: SortField): TabState {
  const sortOrder = tab.sortField === sortField && tab.sortOrder === 'asc' ? 'desc' : 'asc';
  return { ...tab, sortField, sortOrder, folderStyle: { ...getTabFolderStyle(tab), sortField, sortOrder } };
}

interface NativeDirectoryState {
  nextOffset: number;
  hasMore: boolean;
  loading: boolean;
  counts?: NativeDirectoryCounts;
}

interface FlatDirectoryState extends NativeDirectoryState {
  entries?: FileItem[];
  skippedCount?: number;
  truncated?: boolean;
  error?: string;
}

function knownDirectoryCounts(tab: TabState, directory: NativeDirectoryState | undefined, showHiddenFiles: boolean) {
  if (tab.filterQuery.trim() || !directory?.counts) return null;
  const counts = directory.counts;
  const fileCount = showHiddenFiles ? counts.fileCount : counts.visibleFileCount;
  const folderCount = showHiddenFiles ? counts.folderCount : counts.visibleFolderCount;
  return { fileCount, folderCount, totalCount: fileCount + folderCount };
}

function adjustDirectoryCountsForRemovedItems(counts: NativeDirectoryCounts, removedItems: FileItem[]): NativeDirectoryCounts {
  let { fileCount, folderCount, visibleFileCount, visibleFolderCount, hiddenCount } = counts;
  for (const item of removedItems) {
    const isHidden = Boolean(item.attributes?.includes('H'));
    if (item.isFolder) {
      folderCount -= 1;
      if (!isHidden) visibleFolderCount -= 1;
    } else {
      fileCount -= 1;
      if (!isHidden) visibleFileCount -= 1;
    }
    if (isHidden) hiddenCount -= 1;
  }
  return {
    fileCount: Math.max(0, fileCount),
    folderCount: Math.max(0, folderCount),
    visibleFileCount: Math.max(0, visibleFileCount),
    visibleFolderCount: Math.max(0, visibleFolderCount),
    hiddenCount: Math.max(0, hiddenCount),
  };
}

function adjustDirectoryCountsForAddedItems(counts: NativeDirectoryCounts, addedItems: FileItem[]): NativeDirectoryCounts {
  let { fileCount, folderCount, visibleFileCount, visibleFolderCount, hiddenCount } = counts;
  for (const item of addedItems) {
    const isHidden = Boolean(item.attributes?.includes('H'));
    if (item.isFolder) {
      folderCount += 1;
      if (!isHidden) visibleFolderCount += 1;
    } else {
      fileCount += 1;
      if (!isHidden) visibleFileCount += 1;
    }
    if (isHidden) hiddenCount += 1;
  }
  return {
    fileCount,
    folderCount,
    visibleFileCount,
    visibleFolderCount,
    hiddenCount,
  };
}

const MAX_TAB_HISTORY_ENTRIES = 200;

const getPathKey = (path: string) => normalizeWindowsPath(path).replace(/[\\/]+$/, '').toLowerCase();
const createOperationId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const createEmptyTab = (
  id: string,
  viewMode: ViewMode = 'details',
  sortField: SortField = 'name',
  sortOrder: SortOrder = 'asc',
): TabState => ({
  id,
  title: '',
  currentPath: '',
  history: [],
  historyIndex: -1,
  filterQuery: '',
  flatView: false,
  selectedIds: [],
  focusedId: null,
  sortField,
  sortOrder,
  groupBy: 'none',
  viewMode,
  folderStyle: { sortField, sortOrder, groupBy: 'none', viewMode },
});

function restoreSessionTabs(snapshot: TabSessionSnapshot, pane: WorkspacePaneId, systemHomeTitle: string, recycleBinTitle: string, recentsTitle: string, networkTitle: string, savedStyles: SavedFolderStyles): TabState[] {
  const savedTabs = pane === 'left' ? snapshot.leftTabs : snapshot.rightTabs;
  return savedTabs.map((saved, index) => ({
    ...saved,
    id: saved.id || `${pane}-restored-${index + 1}`,
    title: saved.currentPath === SYSTEM_HOME_PATH ? systemHomeTitle
      : saved.currentPath === RECYCLE_BIN_PATH ? recycleBinTitle
        : saved.currentPath === RECENT_PATH ? recentsTitle
          : saved.currentPath === NETWORK_PATH ? networkTitle
            : saved.title,
    filterQuery: '',
    flatView: saved.flatView === true,
    selectedIds: [],
    focusedId: null,
    ...(savedFolderStyleForPath(saved.currentPath, savedStyles) ?? {}),
    folderStyle: savedFolderStyleForPath(saved.currentPath, savedStyles) ?? saved.folderStyle,
    folderStyleOnEntry: saved.folderStyleOnEntry
      ? { ...saved.folderStyleOnEntry, groupBy: saved.folderStyleOnEntry.groupBy ?? 'none' }
      : saved.folderStyle
        ? { ...saved.folderStyle, groupBy: saved.folderStyle.groupBy ?? 'none' }
        : undefined,
  }));
}

function createSessionSnapshot(
  leftTabs: TabState[],
  rightTabs: TabState[],
  activeLeftTabIndex: number,
  activeRightTabIndex: number,
  activePane: WorkspacePaneId,
): TabSessionSnapshot {
  const saveTabs = (tabs: TabState[]) => tabs.map(({ id, title, customTitle, tabColor, lockClose, currentPath, history, historyIndex, sortField, sortOrder, groupBy, viewMode, folderStyle, folderStyleOnEntry, flatView }) => {
    const historyOffset = Math.max(0, history.length - 80);
    const savedHistory = history.slice(historyOffset);
    return {
      id,
      title: currentPath === SYSTEM_HOME_PATH || currentPath === RECYCLE_BIN_PATH || currentPath === RECENT_PATH || currentPath === NETWORK_PATH ? currentPath : title,
      customTitle,
      tabColor,
      lockClose,
      currentPath,
      history: savedHistory,
      historyIndex: Math.max(-1, Math.min(historyIndex - historyOffset, savedHistory.length - 1)),
      sortField,
      sortOrder,
      groupBy,
      viewMode,
      folderStyle,
      folderStyleOnEntry,
      flatView,
    };
  });
  return normalizeSessionSnapshot({
    leftTabs: saveTabs(leftTabs),
    rightTabs: saveTabs(rightTabs),
    activeLeftTabIndex,
    activeRightTabIndex,
    activePane,
  });
}

function suggestUnusedProfileName(base: string, names: string[]): string {
  const used = new Set(names.map(name => name.trim().toLocaleLowerCase()));
  if (!used.has(base.toLocaleLowerCase())) return base;
  let suffix = 2;
  while (used.has(`${base} ${suffix}`.toLocaleLowerCase())) suffix += 1;
  return `${base} ${suffix}`;
}

export default function App() {
  const { t, language } = useLanguage();
  const startsAtSystemHome = isTauriDesktop();
  const [startupBehavior, setStartupBehavior] = useState<StartupBehavior>(readStartupBehavior);
  const [startupSessionId, setStartupSessionId] = useState(readStartupSessionId);
  const launchedWithStartupOverride = useRef(startupBehavior !== 'continue').current;
  const [initialWorkspaceStore] = useState(initialWorkspaceProfileStore);
  const initialWorkspace = initialWorkspaceStore.workspaces.find(profile => profile.id === initialWorkspaceStore.lastWorkspaceId);
  const initialActiveLayoutId = initialWorkspace?.layoutId ?? initialWorkspaceStore.lastLayoutId;
  const savedStartupSession = initialWorkspaceStore.sessions.find(profile => profile.id === startupSessionId);
  const initialActiveSessionId = startupBehavior === 'continue'
    ? initialWorkspace?.sessionId ?? initialWorkspaceStore.lastSessionId
    : startupBehavior === 'session' ? savedStartupSession?.id ?? DEFAULT_SESSION_PROFILE_ID : DEFAULT_SESSION_PROFILE_ID;
  const initialSessionProfile = startupBehavior === 'continue'
    ? initialWorkspaceStore.sessions.find(profile => profile.id === initialActiveSessionId)
    : startupBehavior === 'session' ? savedStartupSession : undefined;
  const [activeLayoutId, setActiveLayoutId] = useState(initialActiveLayoutId);
  const [activeSessionId, setActiveSessionId] = useState(initialActiveSessionId);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(startupBehavior === 'continue' ? initialWorkspace?.id ?? null : null);
  const [workspaceStore, setWorkspaceStore] = useState(initialWorkspaceStore);
  // The live panel preferences are the persisted source of truth at startup:
  // they are written on every change and already reflect the layout as last
  // used. Layout profiles only apply their snapshot when explicitly applied
  // (switching profiles or workspaces), so an active profile must not silently
  // override newer user preferences on restart.
  const [initialPanelPreferences] = useState<PanelViewPreferences>(readPanelViewPreferences);
  const initialSessionSnapshot = initialSessionProfile?.snapshot ?? defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc);
  const [paneColumnPreferences, setPaneColumnPreferences] = useState<Record<WorkspacePaneId, PaneColumnsSnapshot>>(() => ({
    left: readPaneColumnPreferences('left'),
    right: readPaneColumnPreferences('right'),
  }));
  const [columnPreferencesRevision, setColumnPreferencesRevision] = useState(0);
  const [sessionReloadToken, setSessionReloadToken] = useState(initialSessionProfile ? 1 : 0);
  const [folderStyleLocked, setFolderStyleLocked] = useState(readFolderStyleLockPreference);
  const [autoSaveWorkspace, setAutoSaveWorkspace] = useState(() => readBooleanPreference(AUTO_SAVE_WORKSPACE_KEY, false));
  const [savedFolderStyles, setSavedFolderStyles] = useState<SavedFolderStyles>(readSavedFolderStyles);
  const [customFolderIcons, setCustomFolderIcons] = useState<SavedFolderIcons>(readCustomFolderIcons);
  const [folderIconTarget, setFolderIconTarget] = useState<{ path: string; name: string } | null>(null);
  const [sidebarLocationsOpenInNewTab, setSidebarLocationsOpenInNewTab] = useState(() => readBooleanPreference(SIDEBAR_LOCATIONS_NEW_TAB_KEY, true));
  const [newTabsNextToCurrent, setNewTabsNextToCurrent] = useState(() => readBooleanPreference(NEW_TABS_NEXT_TO_CURRENT_KEY, true));
  const [showNewTabButton, setShowNewTabButton] = useState(() => readBooleanPreference(SHOW_NEW_TAB_BUTTON_KEY, true));
  const [doubleClickTabBar, setDoubleClickTabBar] = useState(() => readBooleanPreference(DOUBLE_CLICK_TAB_BAR_KEY, true));
  const [newTabButtonAction, setNewTabButtonAction] = useState(() => readNewTabActionPreference(NEW_TAB_BUTTON_ACTION_KEY));
  const [doubleClickTabAction, setDoubleClickTabAction] = useState(() => readNewTabActionPreference(DOUBLE_CLICK_TAB_ACTION_KEY));
  const [tabTitleMarquee, setTabTitleMarquee] = useState(() => readBooleanPreference(TAB_TITLE_MARQUEE_KEY, true));
  const [defaultNewTabPath, setDefaultNewTabPath] = useState(() => readStringPreference(DEFAULT_NEW_TAB_FOLDER_KEY));
  const [userHomePath, setUserHomePath] = useState('');
  const [tabSizePreferences, setTabSizePreferences] = useState<TabSizePreferences>(readTabSizePreferences);
  const [tabCloseButtonMode, setTabCloseButtonMode] = useState<TabCloseButtonMode>(() => {
    const val = window.localStorage.getItem(TAB_CLOSE_BUTTON_MODE_KEY);
    return val === 'always' || val === 'active' ? val : 'hover';
  });
  const [recentItemStyle, setRecentItemStyle] = useState<RecentItemStyle>(readRecentItemStyle);
  const [hiddenItemStyle, setHiddenItemStyle] = useState<HiddenItemStyle>(readHiddenItemStyle);
  const [imageTooltipThumbnailsEnabled, setImageTooltipThumbnailsEnabled] = useState(() => readBooleanPreference(IMAGE_TOOLTIP_THUMBNAILS_KEY, true));
  const [thumbnailsEnabled, setThumbnailsEnabled] = useState(() => readBooleanPreference(THUMBNAILS_ENABLED_KEY, true));
  const [notificationBannersEnabled, setNotificationBannersEnabled] = useState(() => readBooleanPreference(NOTIFICATION_BANNERS_KEY, true));
  /* Completion badge on the status-bar operations button: unlimited count of
     finished operations until the user opens the panel to review them. */
  const [operationsBadgeEnabled, setOperationsBadgeEnabled] = useState(() => readBooleanPreference(OPERATIONS_COMPLETION_BADGE_KEY, true));
  const [unreviewedCompletedCount, setUnreviewedCompletedCount] = useState(0);
  const [unreviewedFailedCount, setUnreviewedFailedCount] = useState(0);
  const [toastDurationMs, setToastDurationMs] = useState(() => readToastDurationPreference());
  const [tooltipsEnabled, setTooltipsEnabled] = useState(() => readBooleanPreference(TOOLTIPS_ENABLED_KEY, true));
  const [relativeGraphsEnabled, setRelativeGraphsEnabled] = useState(() => readBooleanPreference(RELATIVE_GRAPHS_ENABLED_KEY, true));
  const [showHiddenFiles, setShowHiddenFiles] = useState(() => readBooleanPreference(SHOW_HIDDEN_FILES_KEY, true));
  const [showFileExtensions, setShowFileExtensions] = useState(() => readBooleanPreference(SHOW_FILE_EXTENSIONS_KEY, true));
  const [listerTextScale, setListerTextScale] = useState<ListerTextScale>(readListerTextScalePreference);
  const [lastTerminalOption, setLastTerminalOption] = useState<WindowsTerminalOption>(readLastTerminalOption);
  const [windowsSpecialFolders, setWindowsSpecialFolders] = useState<WindowsSpecialFolder[]>([]);
  const [dateFormat, setDateFormat] = useState<DateFormatMode>(readDateFormatPreference);
  const [autoFolderSizeEnabled, setAutoFolderSizeEnabled] = useState(() => readBooleanPreference(AUTO_FOLDER_SIZE_ENABLED_KEY, true));
  const [singleClickOpen, setSingleClickOpen] = useState(() => readBooleanPreference(SINGLE_CLICK_OPEN_KEY, false));
  /* Remembered answer for the delete dialog: "do not ask again" writes the mode here, and the
     Settings card is the way back. */
  const [deleteConfirmation, setDeleteConfirmation] = useState<DeleteConfirmationPreference>(readDeleteConfirmation);

  // Global file system state
  const [allFiles, setAllFiles] = useState<FileItem[]>([]);
  const childrenByParent = useMemo(() => {
    const index = new Map<string, FileItem[]>();
    for (const item of allFiles) {
      const parentKey = getPathKey(getParentPath(item.path));
      const children = index.get(parentKey);
      if (children) children.push(item);
      else index.set(parentKey, [item]);
    }
    return index;
  }, [allFiles]);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [systemLocations, setSystemLocations] = useState<NativeLocation[]>([]);
  const [systemHomeLoading, setSystemHomeLoading] = useState(startsAtSystemHome);
  const [networkResources, setNetworkResources] = useState<NetworkResource[]>([]);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [networkHostStatuses, setNetworkHostStatuses] = useState<Record<string, { online: boolean; latencyMs?: number; checking?: boolean }>>({});
  const networkDiscoveryInFlight = useRef(false);
  const networkLoaded = useRef(false);
  const [savedNetworkHosts, setSavedNetworkHosts] = useState<SavedNetworkHost[]>(readSavedNetworkHosts);
  const savedNetworkHostsRef = useRef(savedNetworkHosts);
  savedNetworkHostsRef.current = savedNetworkHosts;
  const runNetworkHostProbes = useCallback(async (hostPaths: string[]) => {
    if (!isTauriDesktop()) return;
    const uniquePaths: string[] = [];
    const seen = new Set<string>();
    for (const raw of hostPaths) {
      const root = getUncHostRoot(raw);
      if (!root) continue;
      const key = getPathKey(root);
      if (seen.has(key)) continue;
      seen.add(key);
      uniquePaths.push(root);
    }
    if (uniquePaths.length === 0) return;
    setNetworkHostStatuses(previous => {
      const next = { ...previous };
      for (const path of uniquePaths) {
        const key = getPathKey(path);
        next[key] = { online: next[key]?.online ?? false, latencyMs: next[key]?.latencyMs, checking: true };
      }
      return next;
    });
    try {
      const results = await probeNativeNetworkHosts(uniquePaths);
      setNetworkHostStatuses(previous => {
        const next = { ...previous };
        const returnedKeys = new Set<string>();
        for (const result of results) {
          const key = getPathKey(result.path);
          returnedKeys.add(key);
          next[key] = { online: result.online, latencyMs: result.latencyMs, checking: false };
        }
        for (const path of uniquePaths) {
          const key = getPathKey(path);
          if (!returnedKeys.has(key)) {
            next[key] = { online: false, checking: false };
          }
        }
        return next;
      });
    } catch {
      setNetworkHostStatuses(previous => {
        const next = { ...previous };
        for (const path of uniquePaths) {
          const key = getPathKey(path);
          if (next[key]) next[key] = { ...next[key], checking: false };
        }
        return next;
      });
    }
  }, []);
  const rememberNetworkHost = useCallback((value: string) => {
    const hostRoot = getUncHostRoot(value);
    if (!hostRoot) return;
    const key = getPathKey(hostRoot);
    setSavedNetworkHosts(previous => {
      const existing = previous.find(item => getPathKey(item.path) === key);
      const entry: SavedNetworkHost = existing ? { ...existing, path: hostRoot } : { path: hostRoot };
      return [
        entry,
        ...previous.filter(item => getPathKey(item.path) !== key),
      ].slice(0, 50);
    });
    void runNetworkHostProbes([hostRoot]);
  }, [runNetworkHostProbes]);
  const handleRemoveSavedNetworkHost = useCallback((hostPath: string) => {
    const key = getPathKey(hostPath);
    setSavedNetworkHosts(previous => previous.filter(existing => getPathKey(existing.path) !== key));
  }, []);
  const handleUpdateSavedNetworkHost = useCallback((hostPath: string, updates: { alias?: string; note?: string; pinned?: boolean }) => {
    const hostRoot = getUncHostRoot(hostPath);
    if (!hostRoot) return;
    const key = getPathKey(hostRoot);
    setSavedNetworkHosts(previous => {
      const existingIndex = previous.findIndex(item => getPathKey(item.path) === key);
      const alias = updates.alias?.trim().slice(0, 80) || undefined;
      const note = updates.note?.trim().slice(0, 160) || undefined;
      if (existingIndex >= 0) {
        const next = [...previous];
        const current = next[existingIndex];
        next[existingIndex] = {
          ...current,
          path: hostRoot,
          alias: 'alias' in updates ? alias : current.alias,
          note: 'note' in updates ? note : current.note,
          pinned: 'pinned' in updates ? (updates.pinned ? true : undefined) : current.pinned,
        };
        return next;
      }
      return [
        {
          path: hostRoot,
          alias,
          note,
          pinned: updates.pinned ? true : undefined,
        },
        ...previous,
      ].slice(0, 50);
    });
  }, []);
  const handleTogglePinNetworkHost = useCallback((hostPath: string) => {
    const hostRoot = getUncHostRoot(hostPath);
    if (!hostRoot) return;
    const key = getPathKey(hostRoot);
    setSavedNetworkHosts(previous => {
      const existingIndex = previous.findIndex(item => getPathKey(item.path) === key);
      if (existingIndex >= 0) {
        const next = [...previous];
        const current = next[existingIndex];
        next[existingIndex] = {
          ...current,
          pinned: current.pinned ? undefined : true,
        };
        return next;
      }
      return [
        { path: hostRoot, pinned: true },
        ...previous,
      ].slice(0, 50);
    });
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_NETWORK_HOSTS_KEY, JSON.stringify(savedNetworkHosts));
    } catch {
      // Saved network hosts remain available for the current session.
    }
  }, [savedNetworkHosts]);
  const refreshNetworkResources = useCallback(async () => {
    if (!isTauriDesktop() || networkDiscoveryInFlight.current) return;
    networkDiscoveryInFlight.current = true;
    setNetworkLoading(true);
    void runNetworkHostProbes(savedNetworkHostsRef.current.map(item => item.path));
    try {
      const resources = await listNativeNetworkResources();
      setNetworkResources(resources);
      const allHostPaths = [
        ...savedNetworkHostsRef.current.map(item => item.path),
        ...resources.filter(res => res.kind === 'host').map(res => res.path),
      ];
      void runNetworkHostProbes(allHostPaths);
    } catch {
      // Keep previously discovered resources if LAN discovery fails.
    } finally {
      networkDiscoveryInFlight.current = false;
      setNetworkLoading(false);
    }
  }, [runNetworkHostProbes]);
  const [quickAccess, setQuickAccess] = useState<QuickAccessItem[]>([]);
  const [recentFolderPaths, setRecentFolderPaths] = useState<string[]>(readRecentFolderPaths);
  const [customQuickAccess, setCustomQuickAccess] = useState<QuickAccessItem[]>(readCustomQuickAccess);
  const [quickAccessSortMode, setQuickAccessSortMode] = useState<QuickAccessSortMode>(readQuickAccessSortMode);
  const [quickAccessOrder, setQuickAccessOrder] = useState<string[]>(readQuickAccessOrder);
  const rememberRecentFolder = useCallback((value: string) => {
    const path = normalizeWindowsPath(value.trim());
    if (!path || path.length > 32767 || path === SYSTEM_HOME_PATH || path === RECYCLE_BIN_PATH || path.startsWith('::') || isPortablePath(path)) return;
    setRecentFolderPaths(previous => {
      return [path, ...previous.filter(existing => getPathKey(existing) !== getPathKey(path))].slice(0, 10);
    });
  }, []);
  const clearRecentFolderHistory = useCallback(() => {
    setRecentFolderPaths([]);
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_FOLDER_PATHS_KEY, JSON.stringify(recentFolderPaths));
      void emit('tray-quick-folders-updated').catch(() => {});
    } catch {
      // Recent folders remain available for the current session.
    }
  }, [recentFolderPaths]);
  const nativeRootPath = useRef(startsAtSystemHome ? SYSTEM_HOME_PATH : '');
  const systemHomeWorkspace = useRef(startsAtSystemHome);
  const addingCustomQuickAccess = useRef(false);
  const [nativeDirectories, setNativeDirectories] = useState<Record<string, NativeDirectoryState>>({});
  const [flatDirectories, setFlatDirectories] = useState<Record<string, FlatDirectoryState>>({});
  const flatInFlight = useRef(new Set<string>());
  const flatVersions = useRef(new Map<string, number>());
  const staleFlatIds = useRef(new Map<string, Set<string>>());
  const flatDirectoriesRef = useRef(flatDirectories);
  flatDirectoriesRef.current = flatDirectories;
  const nativeLoadedDirectories = useRef(new Set<string>());
  const nativeInFlightDirectories = useRef(new Map<string, number>());
  const nativeLoadMoreDirectories = useRef(new Set<string>());
  const selectAllAfterLoad = useRef(new Set<string>());
  /* Paths a drop on the address bar asked to select once its folder lists.
     Keyed by `pane:path`, cleared by the listing stage in `handleNavigate`. */
  const selectPathsAfterLoad = useRef(new Map<string, string[]>());
  const flatSelectAllAfterLoad = useRef(new Set<string>());
  const showHiddenFilesRef = useRef(showHiddenFiles);
  showHiddenFilesRef.current = showHiddenFiles;
  const nativeWorkspaceGeneration = useRef(0);
  const nativeOpeningWorkspace = useRef(false);
  const focusRefreshTimer = useRef<number | null>(null);

  const systemHomeItems = useMemo<FileItem[]>(() => {
    const locationLabels: Record<NativeLocation['id'], string> = {
      desktop: t.sidebar.desktop,
      documents: t.sidebar.documents,
      downloads: t.sidebar.downloads,
      pictures: t.sidebar.pictures,
      music: t.sidebar.music,
      videos: t.sidebar.videos,
    };
    const items: FileItem[] = [
      ...drives
        .filter(drive => drive.type !== 'portable' || Boolean(drive.rootPath))
        .map(drive => ({
          id: `system-drive-${drive.id}`,
          name: drive.type === 'portable'
            ? (drive.label || drive.id)
            : (drive.label && drive.label.toLowerCase() !== drive.letter.toLowerCase()
              ? `${drive.label} (${drive.letter})`
              : drive.letter),
          path: drive.type === 'portable' ? drive.rootPath! : `${drive.letter}\\`,
          isFolder: true,
          type: 'folder' as const,
          size: 0,
          modifiedDate: '',
          extension: '',
        })),
      ...systemLocations.map(location => ({
        id: `system-location-${location.id}`,
        name: locationLabels[location.id],
        path: location.path,
        isFolder: true,
        type: 'folder' as const,
        size: 0,
        modifiedDate: '',
        extension: '',
      })),
    ];
    const seenPaths = new Set<string>();
    return items.filter(item => {
      const pathKey = getPathKey(item.path);
      if (seenPaths.has(pathKey)) return false;
      seenPaths.add(pathKey);
      return true;
    });
  }, [drives, systemLocations, t.sidebar.desktop, t.sidebar.documents, t.sidebar.downloads, t.sidebar.music, t.sidebar.pictures, t.sidebar.videos]);

  // Layout & Global View Modes
  const [layout, setLayout] = useState<ViewLayout>(initialPanelPreferences.layout);
  const [tabStripPosition, setTabStripPosition] = useState<TabStripPosition>(initialPanelPreferences.tabStripPosition);
  const [verticalSplitPercent, setVerticalSplitPercent] = useState(initialPanelPreferences.verticalSplitPercent);
  const [horizontalSplitPercent, setHorizontalSplitPercent] = useState(initialPanelPreferences.horizontalSplitPercent);
  const [previewSplitPercent, setPreviewSplitPercent] = useState(initialPanelPreferences.previewSplitPercent);
  const [compactPreviewSplitPercent, setCompactPreviewSplitPercent] = useState(70);
  const [sidebarSplitPercent, setSidebarSplitPercent] = useState(initialPanelPreferences.sidebarSplitPercent);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(initialPanelPreferences.sidebarOpen);
  const [toolbarLabelPosition, setToolbarLabelPosition] = useState<ToolbarLabelPosition>(readToolbarLabelPositionPreference);
  const [previewOpen, setPreviewOpen] = useState<boolean>(initialPanelPreferences.previewOpen);
  const [activePane, setActivePane] = useState<WorkspacePaneId>(initialSessionSnapshot?.activePane ?? initialPanelPreferences.activePane);
  const [viewportWidth, setViewportWidth] = useState(() => typeof window === 'undefined' ? 1200 : window.innerWidth);
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);
  const isCompactWindow = viewportWidth <= 720;
  const effectiveLayout: ViewLayout = isCompactWindow ? 'single' : layout;
  const [emptyAreaDoubleClickNavigatesUp, setEmptyAreaDoubleClickNavigatesUp] = useState(readEmptyAreaDoubleClickPreference);
  const [typingActivatesFilter, setTypingActivatesFilter] = useState(readTypingActivatesFilterPreference);
  const [mouseGesturesEnabled, setMouseGesturesEnabled] = useState(() => readBooleanPreference(MOUSE_GESTURES_ENABLED_KEY, true));

  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', updateViewportWidth);
    return () => window.removeEventListener('resize', updateViewportWidth);
  }, []);

  useEffect(() => {
    if (!isCompactWindow) setSidebarDrawerOpen(false);
  }, [isCompactWindow]);

  // Notifications / Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  /* Second, quieter line: the path that was just copied. Long paths are truncated from the
     start so the leaf stays visible. */
  const [toastDetail, setToastDetail] = useState<string | null>(null);
  const [toastSequence, setToastSequence] = useState(0);
  const toastSequenceRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  /* Optional clickable action attached to the current toast, e.g. "Back to
     folder" after a removed drive reconnects. */
  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  /* Last path per removed drive letter, captured at removal time before the
     reconciliation rewrites the tab histories. Consumed when the drive
     reconnects to offer returning to it. */
  const reconnectPathsRef = useRef(new Map<string, { path: string; pane: 'left' | 'right' }>());
  /* Set while a drive change is being processed: folder listing failures in
     that window are the removal itself, not a real read error, so the generic
     "could not read this folder" toast stays quiet. */
  const suppressFolderErrorRef = useRef(false);

  const clearToast = useCallback(() => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
    setToastMessage(null);
    setToastDetail(null);
    setToastAction(null);
  }, []);

  const showToast = useCallback((msg: string, detail?: string, action?: { label: string; run: () => void }) => {
    if (!notificationBannersEnabled) return;
    const sequence = ++toastSequenceRef.current;
    setToastMessage(msg);
    setToastDetail(detail ?? null);
    setToastAction(action ?? null);
    setToastSequence(sequence);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      if (toastSequenceRef.current === sequence) {
        setToastMessage(null);
        setToastDetail(null);
        setToastAction(null);
      }
      toastTimerRef.current = null;
    }, toastDurationMs);
  }, [notificationBannersEnabled, toastDurationMs]);

  /* Hovering over a toast pauses its auto-dismiss so a clickable action can be
     read and used without racing the timer; leaving resumes the countdown. */
  const [toastHovered, setToastHovered] = useState(false);
  const toastRemainingRef = useRef<{ total: number; at: number } | null>(null);
  const pauseToast = useCallback(() => {
    if (toastTimerRef.current === null) return;
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
    toastRemainingRef.current = { total: toastDurationMs, at: Date.now() };
    setToastHovered(true);
  }, [toastDurationMs]);
  const resumeToast = useCallback(() => {
    setToastHovered(false);
    const remaining = toastRemainingRef.current;
    toastRemainingRef.current = null;
    if (!remaining || toastTimerRef.current !== null) return;
    const left = Math.max(400, remaining.total - (Date.now() - remaining.at));
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      setToastDetail(null);
      setToastAction(null);
      toastTimerRef.current = null;
    }, left);
  }, []);

  useEffect(() => {
    if (notificationBannersEnabled) return;
    setToastMessage(null);
    setToastDetail(null);
    setToastAction(null);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = null;
  }, [notificationBannersEnabled]);

  /* A lazily loaded window that never arrives would otherwise do nothing at all: the click opens
     nothing and the reason stays in the console. */
  useEffect(() => {
    const reportFailure = () => showToast(t.loadFailure.moduleToast);
    window.addEventListener(MODULE_LOAD_FAILED_EVENT, reportFailure);
    return () => window.removeEventListener(MODULE_LOAD_FAILED_EVENT, reportFailure);
  }, [showToast, t.loadFailure.moduleToast]);

  /* The lister is most of the window: when its module cannot be fetched, the pane keeps the grid
     and offers the retry instead of leaving it empty. */
  const paneLoadingFallback = (
    <div className="flex min-h-0 min-w-0 items-center justify-center text-xs text-neutral-500">{t.pane.loadingFolder}</div>
  );

  const paneLoadFailure = (retry: () => void) => (
    <div className="flex h-full min-h-0 w-full flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-xs text-neutral-400">{t.loadFailure.paneMessage}</p>
      <button
        type="button"
        onClick={retry}
        className="rounded-md border border-neutral-700 px-2.5 py-1 text-xs text-neutral-200 transition-colors hover:border-cyan-500/60 hover:text-cyan-200"
      >
        {t.loadFailure.retry}
      </button>
    </div>
  );

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const handleOpenFolderIconModal = useCallback((target: { path: string; name: string }) => {
    setFolderIconTarget(target);
  }, []);

  const handleApplyFolderIcon = useCallback((
    targetPath: string,
    config: CustomFolderIconConfig | null,
    nameRule?: { name: string; apply: boolean },
  ) => {
    setCustomFolderIcons(previous => {
      let updated = setCustomFolderIcon(targetPath, config, previous);
      if (nameRule?.apply && nameRule.name) {
        updated = setCustomFolderIcon('name:' + nameRule.name, config, updated);
      }
      showToast(config ? t.folderIconModal.savedToast : t.folderIconModal.resetToast);
      return updated;
    });
  }, [t.folderIconModal.savedToast, t.folderIconModal.resetToast, showToast]);

  const [windowsFolderHandlerStatus, setWindowsFolderHandlerStatus] = useState<WindowsFolderHandlerStatus>('off');
  const [folderHandlerExceptions, setFolderHandlerExceptions] = useState<FolderHandlerException[]>([]);
  const refreshWindowsFolderHandlerState = useCallback(async () => {
    if (!isTauriDesktop()) return;
    try {
      const [status, exceptions] = await Promise.all([
        fetchWindowsFolderHandler(),
        fetchWindowsFolderHandlerExceptions(),
      ]);
      setWindowsFolderHandlerStatus(status);
      setFolderHandlerExceptions(exceptions);
    } catch {
      // Keep last known folder handler state when querying fails.
    }
  }, []);
  useEffect(() => {
    if (!isTauriDesktop()) return;
    void refreshWindowsFolderHandlerState();
    const handleWindowFocus = () => {
      void refreshWindowsFolderHandlerState();
    };
    window.addEventListener('focus', handleWindowFocus);
    return () => window.removeEventListener('focus', handleWindowFocus);
  }, [refreshWindowsFolderHandlerState]);

  const isExplorerExceptionItem = useCallback((item: FileItem) => {
    const key = getPathKey(item.path);
    return folderHandlerExceptions.some(entry => getPathKey(entry.path) === key);
  }, [folderHandlerExceptions]);

  const isExplorerExceptionFolder = useCallback((folderPath: string) => {
    if (windowsFolderHandlerStatus !== 'on' || !folderPath || folderPath.startsWith('::') || isPortablePath(folderPath)) return false;
    const normalizedTarget = getPathKey(folderPath);
    if (!normalizedTarget) return false;
    return folderHandlerExceptions.some(entry => {
      const rulePath = getPathKey(entry.path);
      if (!rulePath) return false;
      if (normalizedTarget === rulePath) return true;
      return entry.includeSubfolders && isSameOrDescendantPath(folderPath, entry.path);
    });
  }, [windowsFolderHandlerStatus, folderHandlerExceptions]);

  const handleToggleExplorerException = useCallback(async (item: FileItem) => {
    if (!isTauriDesktop() || !item.isFolder || item.path.startsWith('::') || isPortablePath(item.path)) return;
    const key = getPathKey(item.path);
    const exists = folderHandlerExceptions.some(entry => getPathKey(entry.path) === key);
    const next = exists
      ? folderHandlerExceptions.filter(entry => getPathKey(entry.path) !== key)
      : [...folderHandlerExceptions, { path: item.path, includeSubfolders: false }];
    try {
      const saved = await setWindowsFolderHandlerExceptions(next);
      setFolderHandlerExceptions(saved);
      showToast(
        (exists ? t.contextMenu.removedExplorerExceptionToast : t.contextMenu.addedExplorerExceptionToast)
          .replace('{name}', item.name || item.path),
      );
    } catch (error) {
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    }
  }, [
    folderHandlerExceptions,
    showToast,
    t.contextMenu.addedExplorerExceptionToast,
    t.contextMenu.removedExplorerExceptionToast,
    t.core.operationFailedWithReason,
  ]);

  const [recycleBinStatus, setRecycleBinStatus] = useState<RecycleBinStatus | null>(null);
  const [recycleBinItems, setRecycleBinItems] = useState<FileItem[]>([]);
  const [recycleBinPage, setRecycleBinPage] = useState({ hasMore: false, nextOffset: 0, loading: false });
  const recycleBinListingInFlight = useRef(false);
  const recycleBinLoaded = useRef(false);

  /* Recents: a persisted access log of files opened (or previewed) inside CyberFiles.
     Kept as one state array + explicit persistence so every mutation saves atomically. */
  const [recentEntries, setRecentEntries] = useState<RecentEntry[]>(() => recentFileActions.loadEntries());
  const commitRecentEntries = useCallback((next: RecentEntry[]) => {
    setRecentEntries(next);
    recentFileActions.saveEntries(next);
  }, []);
  const recordRecentFile = useCallback((item: FileItem) => {
    if (item.isFolder || item.recycleBinId || item.path.startsWith('::') || isPortablePath(item.path)) return;
    setRecentEntries(previous => {
      const next = recordRecentEntry(previous, item);
      recentFileActions.saveEntries(next);
      return next;
    });
  }, []);
  const removeRecentFile = useCallback((path: string) => {
    setRecentEntries(previous => {
      const next = removeRecentEntry(previous, path);
      recentFileActions.saveEntries(next);
      return next;
    });
  }, []);
  const clearRecentFiles = useCallback(() => commitRecentEntries([]), [commitRecentEntries]);
  const removeRecentPaths = useCallback((removedPaths: string[]) => {
    if (removedPaths.length === 0) return;
    setRecentEntries(previous => {
      const next = previous.filter(entry => !removedPaths.some(rootPath => isSameOrDescendantPath(entry.path, rootPath)));
      if (next.length === previous.length) return previous;
      recentFileActions.saveEntries(next);
      return next;
    });
  }, []);
  const renameRecentPairs = useCallback((pairs: Array<{ before: string; after: string; name?: string }>) => {
    if (pairs.length === 0) return;
    setRecentEntries(previous => {
      let next = previous;
      for (const pair of pairs) next = renameRecentEntries(next, pair.before, pair.after, pair.name);
      recentFileActions.saveEntries(next);
      return next;
    });
  }, []);

  const refreshRecycleBinStatus = useCallback(async () => {
    if (!isTauriDesktop()) return;
    try {
      setRecycleBinStatus(await getNativeRecycleBinStatus());
    } catch {
      setRecycleBinStatus({ available: false, itemCount: 0, totalBytes: 0 });
    }
  }, []);

  const refreshRecycleBinContents = useCallback(async () => {
    if (!isTauriDesktop() || recycleBinListingInFlight.current) return;
    recycleBinListingInFlight.current = true;
    setRecycleBinPage(previous => ({ ...previous, loading: true }));
    try {
      const page = await listNativeRecycleBin(0);
      setRecycleBinItems(page.entries);
      setRecycleBinPage({ hasMore: page.hasMore, nextOffset: page.nextOffset, loading: false });
      recycleBinLoaded.current = true;
    } catch {
      setRecycleBinPage(previous => ({ ...previous, loading: false }));
      recycleBinLoaded.current = false;
      showToast(t.core.recycleBinLoadFailed);
    } finally {
      recycleBinListingInFlight.current = false;
    }
  }, [showToast, t.core.recycleBinLoadFailed]);

  const loadMoreRecycleBin = useCallback(async () => {
    if (!recycleBinPage.hasMore || recycleBinListingInFlight.current) return;
    recycleBinListingInFlight.current = true;
    setRecycleBinPage(previous => ({ ...previous, loading: true }));
    try {
      const page = await listNativeRecycleBin(recycleBinPage.nextOffset);
      setRecycleBinItems(previous => {
        const existingIds = new Set(previous.map(item => item.id));
        return [...previous, ...page.entries.filter(item => !existingIds.has(item.id))];
      });
      setRecycleBinPage({ hasMore: page.hasMore, nextOffset: page.nextOffset, loading: false });
    } catch {
      setRecycleBinPage(previous => ({ ...previous, loading: false }));
      showToast(t.core.recycleBinLoadFailed);
    } finally {
      recycleBinListingInFlight.current = false;
    }
  }, [recycleBinPage.hasMore, recycleBinPage.nextOffset, showToast, t.core.recycleBinLoadFailed]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    void refreshRecycleBinStatus();
    const refreshInterval = window.setInterval(() => void refreshRecycleBinStatus(), 15_000);
    window.addEventListener('focus', refreshRecycleBinStatus);
    return () => {
      window.clearInterval(refreshInterval);
      window.removeEventListener('focus', refreshRecycleBinStatus);
    };
  }, [refreshRecycleBinStatus]);

  // Left Pane State & Tabs
  const [leftTabs, setLeftTabs] = useState<TabState[]>([
    ...restoreSessionTabs(initialSessionSnapshot, 'left', t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, savedFolderStyles),
  ]);
  const [activeLeftTabIndex, setActiveLeftTabIndex] = useState(initialSessionSnapshot?.activeLeftTabIndex ?? 0);

  // Right Pane State & Tabs
  const [rightTabs, setRightTabs] = useState<TabState[]>([
    ...restoreSessionTabs(initialSessionSnapshot, 'right', t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, savedFolderStyles),
  ]);
  const [activeRightTabIndex, setActiveRightTabIndex] = useState(initialSessionSnapshot?.activeRightTabIndex ?? 0);

  const resetTabsToDefaultFolderStyle = useCallback((tabs: TabState[]) => tabs.map(tab => {
    const defaultStyle = displayedStyleForPath(tab.currentPath, DEFAULT_FOLDER_STYLE, savedFolderStyles);
    return {
      ...tab,
      ...defaultStyle,
      folderStyle: { ...DEFAULT_FOLDER_STYLE },
      folderStyleOnEntry: { ...DEFAULT_FOLDER_STYLE },
    };
  }), [savedFolderStyles]);

  const handleFolderStyleLockChange = useCallback((enabled: boolean) => {
    if (!enabled) {
      setLeftTabs(resetTabsToDefaultFolderStyle);
      setRightTabs(resetTabsToDefaultFolderStyle);
    }
    setFolderStyleLocked(enabled);
  }, [resetTabsToDefaultFolderStyle]);

  const toggleFolderStyleLock = useCallback(() => {
    handleFolderStyleLockChange(!folderStyleLocked);
  }, [folderStyleLocked, handleFolderStyleLockChange]);

  const resetTabsToDefaultFolderStyleRef = useRef(resetTabsToDefaultFolderStyle);
  resetTabsToDefaultFolderStyleRef.current = resetTabsToDefaultFolderStyle;

  // When the style lock is off, tabs show the per-type defaults. Re-run this
  // only on lock transitions: re-running it whenever a style is saved would
  // clobber manual view changes in the other open tabs.
  useEffect(() => {
    if (folderStyleLocked) return;
    const reset = resetTabsToDefaultFolderStyleRef.current;
    setLeftTabs(reset);
    setRightTabs(reset);
  }, [folderStyleLocked]);

  // Real Pictures/Music/Videos known folders drive the media default view for
  // folders the user renamed, which the name-based check cannot detect.
  useEffect(() => {
    registerKnownMediaFolderPaths(
      systemLocations
        .filter(location => location.id === 'pictures' || location.id === 'music' || location.id === 'videos')
        .map(location => location.path),
    );
  }, [systemLocations]);

  useEffect(() => {
    const recycleBinOpen = [...leftTabs, ...rightTabs].some(tab => tab.currentPath === RECYCLE_BIN_PATH);
    if (recycleBinOpen && !recycleBinLoaded.current) void refreshRecycleBinContents();
  }, [leftTabs, rightTabs, refreshRecycleBinContents]);

  useEffect(() => {
    const networkOpen = [...leftTabs, ...rightTabs].some(tab => tab.currentPath === NETWORK_PATH);
    if (networkOpen && !networkLoaded.current) {
      networkLoaded.current = true;
      void refreshNetworkResources();
    }
  }, [leftTabs, rightTabs, refreshNetworkResources]);

  // Modals state
  const [isBatchRenameOpen, setIsBatchRenameOpen] = useState(false);
  const [attributesModalItems, setAttributesModalItems] = useState<FileItem[] | null>(null);
  const [pendingCreateItem, setPendingCreateItem] = useState<{ kind: NewItemKind; pane: 'left' | 'right'; parentPath: string; suggestedName?: string } | null>(null);
  const [pendingZipCreation, setPendingZipCreation] = useState<{ sourcePaths: string[]; targetPath: string; pane: 'left' | 'right'; defaultName: string } | null>(null);
  const [pendingNetworkAuth, setPendingNetworkAuth] = useState<{ path: string; pane: 'left' | 'right'; errorMessage?: string | null } | null>(null);
  const [isNetworkAuthBusy, setIsNetworkAuthBusy] = useState(false);
  const [pendingMapNetworkDrive, setPendingMapNetworkDrive] = useState<{ initialPath: string; pane: 'left' | 'right'; errorMessage?: string | null } | null>(null);
  const [isMapNetworkDriveBusy, setIsMapNetworkDriveBusy] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  useEffect(() => {
    void refreshWindowsFolderHandlerState();
  }, [isSettingsOpen, refreshWindowsFolderHandlerState]);
  const [focusTabSettingsRequest, setFocusTabSettingsRequest] = useState(0);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [aboutAutoCheckToken, setAboutAutoCheckToken] = useState(0);
  /* The release the updater found. It is kept here rather than inside the window so the
     automatic check, the About window and the toast all describe the same release. */
  const [updateNotifications, setUpdateNotifications] = useState(getAutoCheckUpdates);
  const changeUpdateNotifications = (enabled: boolean) => {
    setAutoCheckUpdates(enabled);
    setUpdateNotifications(enabled);
  };
  const [pendingUpdate, setPendingUpdate] = useState<AvailableUpdate | null>(null);
  const pendingUpdateRef = useRef<AvailableUpdate | null>(null);
  const updateActiveRef = useRef(false);
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [isCloseDialogOpen, setIsCloseDialogOpen] = useState(false);
  const [rememberCloseChoice, setRememberCloseChoice] = useState(false);
  const [isCloseActionBusy, setIsCloseActionBusy] = useState(false);
  const [isWorkspaceManagerOpen, setIsWorkspaceManagerOpen] = useState(false);
  const [isUnsavedWorkspaceChangesOpen, setIsUnsavedWorkspaceChangesOpen] = useState(false);
  const [pendingWorkspaceAction, setPendingWorkspaceAction] = useState<PendingWorkspaceAction | null>(null);
  const closeActionInProgress = useRef(false);
  const requestQuitWithUnsavedChangesRef = useRef<(remember: boolean) => void>(() => {});
  /* Alt+F4 is the Windows quit gesture: it leaves straight away instead of
     opening the unsaved layout/session prompt that the X goes through. */
  const quitWithoutPromptRef = useRef<() => void>(() => {});
  const altF4QuitHandledAtRef = useRef(0);
  /* X with no remembered choice: resolves pending changes first (the data decision
     gates everything), then opens the tray-or-quit dialog. The ref bridges the
     onCloseRequested listener to callbacks defined later in the render. */
  const requestCloseDialogGateRef = useRef<() => void>(() => {});
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [onboardingResolved, setOnboardingResolved] = useState(false);
  const onboardingReplayRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void loadOnboardingCompleted().then(completed => {
      if (cancelled) return;
      setIsOnboardingOpen(!completed);
      setOnboardingResolved(true);
    }).catch(() => {
      if (cancelled) return;
      setIsOnboardingOpen(true);
      setOnboardingResolved(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [pendingDeleteItems, setPendingDeleteItems] = useState<FileItem[]>([]);
  /* Whether the dialog opens with the permanent checkbox already ticked (Shift+Del). */
  const [pendingDeletePermanent, setPendingDeletePermanent] = useState(false);
  const [isFileOperationBusy, setIsFileOperationBusy] = useState(false);
  const [transferOperations, setTransferOperations] = useState<TransferOperationView[]>([]);
  const transferOperationsRef = useRef<TransferOperationView[]>([]);
  const [isOperationsCenterOpen, setIsOperationsCenterOpen] = useState(false);
  /* Opening the center through a user action counts as reviewing it, so the
     completion badge resets; automatic opens (password prompts, new transfers)
     do not, because the user has not seen it yet. */
  const openOperationsCenterFromUser = useCallback(() => {
    setUnreviewedCompletedCount(0);
    setUnreviewedFailedCount(0);
    setIsOperationsCenterOpen(true);
  }, []);
  const toggleOperationsCenterFromUser = useCallback(() => {
    if (isOperationsCenterOpen) {
      setIsOperationsCenterOpen(false);
    } else {
      openOperationsCenterFromUser();
    }
  }, [isOperationsCenterOpen, openOperationsCenterFromUser]);
  const [undoHistory, setUndoHistory] = useState<UndoRecord[]>([]);
  const undoHistoryRef = useRef<UndoRecord[]>([]);
  const undoPendingIdsRef = useRef(new Set<string>());
  const [undoBusy, setUndoBusy] = useState(false);
  const archivePasswordsRef = useRef(new Map<string, string>());
  const activeTransferIdRef = useRef<string | null>(null);
  const performDeleteRef = useRef<((paths: string[], permanentlyDelete: boolean) => Promise<void>) | null>(null);
  const [transferEventsReady, setTransferEventsReady] = useState(!isTauriDesktop());
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);
  const [renameRequest, setRenameRequest] = useState<{ requestId: number; itemId: string; paneId: 'left' | 'right' } | null>(null);
  const renameRequestSequence = useRef(0);
  const [isEmptyRecycleBinConfirmOpen, setIsEmptyRecycleBinConfirmOpen] = useState(false);
  const [isFlatViewConfirmOpen, setIsFlatViewConfirmOpen] = useState(false);
  // Kept in a ref so the global keyboard handler reads the current value
  // without depending on directory counts that load after it is registered.
  const flatViewFolderCountRef = useRef(0);
  /* Which pane and folder count the flat-view confirmation belongs to. */
  const flatViewConfirmRef = useRef<{ pane: 'left' | 'right'; count: number }>({ pane: 'left', count: 0 });
  const shouldMountBatchRenameModal = useKeepModalMountedAfterFirstOpen(isBatchRenameOpen);
  const shouldMountAttributesModal = useKeepModalMountedAfterFirstOpen(attributesModalItems !== null);
  const shouldMountShortcutsModal = useKeepModalMountedAfterFirstOpen(isShortcutsOpen);
  const shouldMountSearchModal = useKeepModalMountedAfterFirstOpen(isSearchOpen);
  const shouldMountSettingsModal = useKeepModalMountedAfterFirstOpen(isSettingsOpen);
  const shouldMountAboutModal = useKeepModalMountedAfterFirstOpen(isAboutOpen);
  const shouldMountUpdateModal = useKeepModalMountedAfterFirstOpen(isUpdateOpen);
  /* After the first idle beat the close dialog stays mounted for the rest of the
     session, so every close path (direct, remembered, changes-first) swaps into it
     with no lazy flash at all. Before that beat the changes-first path still warms
     it through the sticky hook, whose input covers both dialogs so the wrapper
     never unmounts in the transition render. The hook call stays first: a hook
     after a short-circuiting || would change the render's hook order. */
  const [closeDialogWarmedUp, setCloseDialogWarmedUp] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setCloseDialogWarmedUp(true), 4000);
    return () => window.clearTimeout(timer);
  }, []);
  const shouldMountCloseWindowModal =
    useKeepModalMountedAfterFirstOpen(isCloseDialogOpen || isUnsavedWorkspaceChangesOpen)
    || isUnsavedWorkspaceChangesOpen
    || closeDialogWarmedUp;
  const shouldMountOnboardingModal = useKeepModalMountedAfterFirstOpen(isOnboardingOpen);
  const shouldMountConfirmActionModal = useKeepModalMountedAfterFirstOpen(
    pendingDeleteItems.length > 0 || isEmptyRecycleBinConfirmOpen || isFlatViewConfirmOpen,
  );
  const [isRecycleBinBusy, setIsRecycleBinBusy] = useState(false);
  const recycleBinRestoreInFlight = useRef(false);

  const pushUndoAction = useCallback((action: Omit<UndoRecord, 'id' | 'timestamp'> & { id?: string; timestamp?: number }) => {
    const record: UndoRecord = {
      ...action,
      id: action.id ?? createOperationId('undo'),
      timestamp: action.timestamp ?? Date.now(),
    };
    const next = [record, ...undoHistoryRef.current].slice(0, 10);
    undoHistoryRef.current = next;
    setUndoHistory(next);
  }, []);

  const updateUndoAction = useCallback((id: string, update: (action: UndoRecord) => UndoRecord | null) => {
    const current = undoHistoryRef.current;
    const index = current.findIndex(action => action.id === id);
    if (index < 0) return;
    const updated = update(current[index]);
    const next = updated
      ? current.map(action => action.id === id ? updated : action)
      : current.filter(action => action.id !== id);
    undoHistoryRef.current = next;
    setUndoHistory(next);
  }, []);

  const removeUndoAction = useCallback((id: string) => {
    updateUndoAction(id, () => null);
  }, [updateUndoAction]);

  useEffect(() => {
    const suppressNativeContextMenu = (event: Event) => {
      event.preventDefault();
    };
    document.addEventListener('contextmenu', suppressNativeContextMenu, true);
    return () => document.removeEventListener('contextmenu', suppressNativeContextMenu, true);
  }, []);

  useEffect(() => {
    if (isTauriDesktop()) void setNativeTrayLanguage(language).catch(() => {});
  }, [language]);

  const runCloseAction = useCallback(async (choice: 'hide' | 'quit', remember = rememberCloseChoice) => {
    if (choice === 'quit' && transferOperationsRef.current.some(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status))) {
      void bringDesktopWindowToFront();
      showToast(t.core.waitTransfersBeforeQuitting);
      return;
    }
    if (closeActionInProgress.current) return;
    closeActionInProgress.current = true;
    setIsCloseActionBusy(true);

    let savedChoice = false;
    if (remember) {
      try {
        window.localStorage.setItem(CLOSE_BEHAVIOR_STORAGE_KEY, choice);
        savedChoice = true;
      } catch {
        // Continue with the requested close action if browser storage is unavailable.
      }
    }

    try {
      await invoke(choice === 'hide' ? 'hide_main_window' : 'quit_app');
      closeActionInProgress.current = false;
      setIsCloseActionBusy(false);
      setIsCloseDialogOpen(false);
    } catch {
      closeActionInProgress.current = false;
      setIsCloseActionBusy(false);
      if (savedChoice) {
        try {
          window.localStorage.removeItem(CLOSE_BEHAVIOR_STORAGE_KEY);
        } catch {
          // The current session can still fall back to the dialog.
        }
      }
      setRememberCloseChoice(false);
      setIsCloseDialogOpen(true);
      void bringDesktopWindowToFront();
      showToast(t.closeWindow.closeFailed);
    }
  }, [language, rememberCloseChoice, showToast, t.closeWindow.closeFailed]);

  const cancelCloseDialog = useCallback(() => {
    if (closeActionInProgress.current) return;
    setRememberCloseChoice(false);
    setIsCloseDialogOpen(false);
  }, []);

  const handleExitFromCloseDialog = useCallback(() => {
    requestQuitWithUnsavedChangesRef.current(rememberCloseChoice);
  }, [rememberCloseChoice]);

  const handleHideToTrayFromCloseDialog = useCallback(() => {
    void runCloseAction('hide');
  }, [runCloseAction]);

  useEffect(() => {
    if (!isTauriDesktop()) return;

    let disposed = false;
    let unlistenResized: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    const currentWindow = getCurrentWindow();

    const syncMaximized = () => {
      void currentWindow.isMaximized().then(maximized => {
        if (!disposed) setIsWindowMaximized(maximized);
      }).catch(() => undefined);
    };

    syncMaximized();
    void currentWindow.isFocused().then(focused => {
      if (!disposed) setIsWindowFocused(focused);
    }).catch(() => undefined);

    void currentWindow.onResized(syncMaximized).then(stopListening => {
      if (disposed) stopListening();
      else unlistenResized = stopListening;
    }).catch(() => undefined);

    void currentWindow.onFocusChanged(({ payload }) => {
      if (!disposed) setIsWindowFocused(payload);
    }).then(stopListening => {
      if (disposed) stopListening();
      else unlistenFocus = stopListening;
    }).catch(() => undefined);

    return () => {
      disposed = true;
      unlistenResized?.();
      unlistenFocus?.();
    };
  }, []);

  useEffect(() => {
    if (!isTauriDesktop()) return;

    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested(event => {
      event.preventDefault();
      if (closeActionInProgress.current) return;

      let rememberedChoice: string | null = null;
      try {
        rememberedChoice = window.localStorage.getItem(CLOSE_BEHAVIOR_STORAGE_KEY);
      } catch {
        // If storage is unavailable, ask the user on every close.
      }

      if (rememberedChoice === 'hide') {
        void runCloseAction('hide', true);
      } else if (rememberedChoice === 'quit') {
        requestQuitWithUnsavedChangesRef.current(true);
      } else {
        setIsCloseActionBusy(false);
        setRememberCloseChoice(false);
        requestCloseDialogGateRef.current();
      }
    }).then(stopListening => {
      if (disposed) stopListening();
      else unlisten = stopListening;
    }).catch(() => {
      // The app remains usable if the native close listener cannot be registered.
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [runCloseAction]);

  // Context Menu state
  const [contextMenuPos, setContextMenuPos] = useState<ContextMenuPosition | null>(null);
  const [tabMenuTarget, setTabMenuTarget] = useState<{ pane: WorkspacePaneId; tabId: string; x: number; y: number } | null>(null);
  const [tabStripMenuTarget, setTabStripMenuTarget] = useState<{ pane: WorkspacePaneId; x: number; y: number } | null>(null);
  const [closedTabs, setClosedTabs] = useState<Array<{ pane: WorkspacePaneId; tab: TabState; index: number }>>([]);

  // Helper references to active pane and inactive pane
  const activeTabs = activePane === 'left' ? leftTabs : rightTabs;
  const setActiveTabs = activePane === 'left' ? setLeftTabs : setRightTabs;
  const activeTabIndex = activePane === 'left' ? activeLeftTabIndex : activeRightTabIndex;
  const currentTab = activeTabs[activeTabIndex] || activeTabs[0];
  const hiddenItemsCount = currentTab.currentPath === SYSTEM_HOME_PATH || currentTab.currentPath === RECYCLE_BIN_PATH || currentTab.currentPath === RECENT_PATH || currentTab.currentPath === NETWORK_PATH || !isTauriDesktop()
    ? null
    : (currentTab.flatView ? flatDirectories[getPathKey(currentTab.currentPath)] : nativeDirectories[getPathKey(currentTab.currentPath)])?.counts?.hiddenCount ?? null;
  const systemQuickAccess = useMemo<QuickAccessItem[]>(() => {
    const labels: Record<NativeLocation['id'], string> = {
      desktop: t.sidebar.desktop,
      documents: t.sidebar.documents,
      downloads: t.sidebar.downloads,
      pictures: t.sidebar.pictures,
      music: t.sidebar.music,
      videos: t.sidebar.videos,
    };
    return systemLocations.map(location => ({
      id: `system-quick-${location.id}`,
      name: labels[location.id],
      path: location.path,
      icon: location.id,
    }));
  }, [systemLocations, t.sidebar.desktop, t.sidebar.documents, t.sidebar.downloads, t.sidebar.music, t.sidebar.pictures, t.sidebar.videos]);
  const hasSystemWorkspaceAccess = systemHomeWorkspace.current || currentTab.history.includes(SYSTEM_HOME_PATH);
  const isNativeDesktop = isTauriDesktop();
  const baseSidebarQuickAccess = useMemo(() => [
    ...(isNativeDesktop ? [
      { id: 'system-quick-home', name: t.sidebar.thisPc, path: SYSTEM_HOME_PATH, icon: 'monitor' },
      { id: 'system-quick-network', name: t.sidebar.network, path: NETWORK_PATH, icon: 'network' },
    ] : []),
    ...(hasSystemWorkspaceAccess ? systemQuickAccess : quickAccess),
  ], [hasSystemWorkspaceAccess, isNativeDesktop, quickAccess, systemQuickAccess, t.sidebar.network, t.sidebar.thisPc]);
  const isPinnedQuickAccessPath = useCallback((path: string) => {
    const key = getPathKey(path);
    return key === getPathKey(SYSTEM_HOME_PATH) || key === getPathKey(NETWORK_PATH);
  }, []);
  const sidebarQuickAccess = useMemo(() => {
    const baseQuickAccessPaths = new Set(baseSidebarQuickAccess.map(item => getPathKey(item.path)));
    const combined = [
      ...baseSidebarQuickAccess,
      ...customQuickAccess.filter(item => !baseQuickAccessPaths.has(getPathKey(item.path))),
    ];
    // Explorer-style sidebar order: This PC first, the user's quick access in
    // the middle, and Network always last, whatever sort mode is active.
    const homeEntry = combined.find(item => getPathKey(item.path) === getPathKey(SYSTEM_HOME_PATH)) ?? null;
    const networkEntry = combined.find(item => getPathKey(item.path) === getPathKey(NETWORK_PATH)) ?? null;
    const sortable = combined.filter(item => item !== homeEntry && item !== networkEntry);
    if (quickAccessSortMode === 'name' || quickAccessSortMode === 'name-desc') {
      const direction = quickAccessSortMode === 'name' ? 1 : -1;
      sortable.sort((a, b) =>
        direction * (a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id)),
      );
      return [...(homeEntry ? [homeEntry] : []), ...sortable, ...(networkEntry ? [networkEntry] : [])];
    }

    const orderById = new Map(quickAccessOrder.map((id, index) => [id, index]));
    const manuallySorted = sortable
      .map((item, index) => ({ item, index, order: orderById.get(item.id) }))
      .sort((a, b) => {
        if (a.order === undefined && b.order === undefined) return a.index - b.index;
        if (a.order === undefined) return 1;
        if (b.order === undefined) return -1;
        return a.order - b.order || a.index - b.index;
      })
      .map(entry => entry.item);
    return [...(homeEntry ? [homeEntry] : []), ...manuallySorted, ...(networkEntry ? [networkEntry] : [])];
  }, [baseSidebarQuickAccess, customQuickAccess, quickAccessOrder, quickAccessSortMode]);
  const leftViewMode = leftTabs[activeLeftTabIndex]?.viewMode ?? initialPanelPreferences.leftViewMode;
  const rightViewMode = rightTabs[activeRightTabIndex]?.viewMode ?? initialPanelPreferences.rightViewMode;
  const leftSort = leftTabs[activeLeftTabIndex] ?? leftTabs[0];
  const rightSort = rightTabs[activeRightTabIndex] ?? rightTabs[0];
  const currentLayoutSnapshot = useMemo<LayoutSnapshot>(() => ({
    layout,
    tabStripPosition,
    previewOpen,
    sidebarOpen,
    verticalSplitPercent,
    horizontalSplitPercent,
    previewSplitPercent,
    sidebarSplitPercent,
    columns: paneColumnPreferences,
  }), [layout, tabStripPosition, previewOpen, sidebarOpen, verticalSplitPercent, horizontalSplitPercent, previewSplitPercent, sidebarSplitPercent, paneColumnPreferences]);
  const currentSessionSnapshot = useMemo(() => createSessionSnapshot(leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, activePane), [leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, activePane]);
  const activeLayoutProfile = workspaceStore.layouts.find(profile => profile.id === activeLayoutId);
  const activeSessionProfile = workspaceStore.sessions.find(profile => profile.id === activeSessionId);
  const baselineLayoutSnapshot = activeLayoutProfile?.snapshot ?? DEFAULT_LAYOUT_SNAPSHOT;
  const baselineSessionSnapshot = activeSessionProfile?.snapshot ?? defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc);
  const layoutDirty = JSON.stringify(currentLayoutSnapshot) !== JSON.stringify(baselineLayoutSnapshot);
  const sessionDirty = JSON.stringify(currentSessionSnapshot) !== JSON.stringify(baselineSessionSnapshot);
  const persistWorkspaceStore = useCallback((next: WorkspaceProfileStore) => {
    setWorkspaceStore(next);
    try {
      writeWorkspaceProfileStore(next);
    } catch {
      showToast(t.core.couldNotSaveProfiles);
    }
  }, [language, showToast]);

  const onColumnPreferencesChange = useCallback((pane: WorkspacePaneId, preferences: PaneColumnsSnapshot) => {
    setPaneColumnPreferences(previous => {
      if (JSON.stringify(previous[pane]) === JSON.stringify(preferences)) return previous;
      return { ...previous, [pane]: preferences };
    });
  }, []);

  const applyLayoutSnapshot = useCallback((rawSnapshot: LayoutSnapshot) => {
    const snapshot = normalizeLayoutSnapshot(rawSnapshot);
    setLayout(snapshot.layout);
    setTabStripPosition(snapshot.tabStripPosition);
    setPreviewOpen(snapshot.previewOpen);
    setSidebarOpen(snapshot.sidebarOpen);
    setVerticalSplitPercent(snapshot.verticalSplitPercent);
    setHorizontalSplitPercent(snapshot.horizontalSplitPercent);
    setPreviewSplitPercent(snapshot.previewSplitPercent);
    setSidebarSplitPercent(snapshot.sidebarSplitPercent);
    setPaneColumnPreferences(snapshot.columns);
    writePaneColumnPreferences('left', snapshot.columns.left);
    writePaneColumnPreferences('right', snapshot.columns.right);
    try {
      const current = JSON.parse(window.localStorage.getItem(PANEL_VIEW_PREFERENCES_KEY) || '{}');
      window.localStorage.setItem(PANEL_VIEW_PREFERENCES_KEY, JSON.stringify({ ...current, ...snapshot }));
    } catch {
      // Keep the applied layout in memory when local storage is unavailable.
    }
    setColumnPreferencesRevision(revision => revision + 1);
  }, []);

  const applySessionSnapshot = useCallback((snapshot: TabSessionSnapshot) => {
    const normalized = normalizeSessionSnapshot(snapshot);
    setLeftTabs(restoreSessionTabs(normalized, 'left', t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, savedFolderStyles));
    setRightTabs(restoreSessionTabs(normalized, 'right', t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, savedFolderStyles));
    setActiveLeftTabIndex(normalized.activeLeftTabIndex);
    setActiveRightTabIndex(normalized.activeRightTabIndex);
    setActivePane(normalized.activePane);
    setSessionReloadToken(token => token + 1);
  }, [t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, savedFolderStyles]);

  const persistProfileStoreForActive = useCallback((next: WorkspaceProfileStore, nextLayoutId: string, nextSessionId: string, nextWorkspaceId: string | null) => {
    persistWorkspaceStore({
      ...next,
      lastLayoutId: nextLayoutId,
      lastSessionId: nextSessionId,
      lastWorkspaceId: nextWorkspaceId,
    });
  }, [persistWorkspaceStore]);

  const createLayoutProfile = useCallback((name: string) => {
    if (workspaceStore.layouts.some(profile => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    const profile: LayoutProfile = { id: createProfileId('layout'), name, snapshot: currentLayoutSnapshot, updatedAt: Date.now() };
    const next = { ...workspaceStore, layouts: [...workspaceStore.layouts, profile] };
    setActiveLayoutId(profile.id);
    setActiveWorkspaceId(null);
    persistProfileStoreForActive(next, profile.id, activeSessionId, null);
    return true;
  }, [workspaceStore, currentLayoutSnapshot, activeSessionId, persistProfileStoreForActive]);

  const updateLayoutProfile = useCallback((id: string) => {
    if (id !== activeLayoutId || id === DEFAULT_LAYOUT_PROFILE_ID) return;
    const next = {
      ...workspaceStore,
      layouts: workspaceStore.layouts.map(profile => profile.id === id ? { ...profile, snapshot: currentLayoutSnapshot, updatedAt: Date.now() } : profile),
    };
    persistProfileStoreForActive(next, id, activeSessionId, activeWorkspaceId);
  }, [workspaceStore, activeLayoutId, currentLayoutSnapshot, activeSessionId, activeWorkspaceId, persistProfileStoreForActive]);

  const renameLayoutProfile = useCallback((id: string, name: string) => {
    if (workspaceStore.layouts.some(profile => profile.id !== id && profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    persistWorkspaceStore({ ...workspaceStore, layouts: workspaceStore.layouts.map(profile => profile.id === id ? { ...profile, name, updatedAt: Date.now() } : profile) });
    return true;
  }, [workspaceStore, persistWorkspaceStore]);

  const deleteLayoutProfile = useCallback((id: string) => {
    const currentWorkspace = workspaceStore.workspaces.find(profile => profile.id === activeWorkspaceId);
    const next = {
      ...workspaceStore,
      layouts: workspaceStore.layouts.filter(profile => profile.id !== id),
      workspaces: workspaceStore.workspaces.filter(profile => profile.layoutId !== id),
    };
    if (activeLayoutId === id) {
      applyLayoutSnapshot(DEFAULT_LAYOUT_SNAPSHOT);
      setActiveLayoutId(DEFAULT_LAYOUT_PROFILE_ID);
    }
    const nextWorkspaceId = currentWorkspace?.layoutId === id || !next.workspaces.some(profile => profile.id === activeWorkspaceId) ? null : activeWorkspaceId;
    if (nextWorkspaceId !== activeWorkspaceId) setActiveWorkspaceId(null);
    persistProfileStoreForActive(next, activeLayoutId === id ? DEFAULT_LAYOUT_PROFILE_ID : activeLayoutId, activeSessionId, nextWorkspaceId);
  }, [workspaceStore, activeLayoutId, activeSessionId, activeWorkspaceId, applyLayoutSnapshot, persistProfileStoreForActive]);

  const createSessionProfile = useCallback((name: string) => {
    if (workspaceStore.sessions.some(profile => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    const profile: TabSessionProfile = { id: createProfileId('session'), name, snapshot: currentSessionSnapshot, updatedAt: Date.now() };
    const next = { ...workspaceStore, sessions: [...workspaceStore.sessions, profile] };
    setActiveSessionId(profile.id);
    setActiveWorkspaceId(null);
    persistProfileStoreForActive(next, activeLayoutId, profile.id, null);
    return true;
  }, [workspaceStore, currentSessionSnapshot, activeLayoutId, persistProfileStoreForActive]);

  const updateSessionProfile = useCallback((id: string) => {
    if (id !== activeSessionId || id === DEFAULT_SESSION_PROFILE_ID) return;
    const next = {
      ...workspaceStore,
      sessions: workspaceStore.sessions.map(profile => profile.id === id ? { ...profile, snapshot: currentSessionSnapshot, updatedAt: Date.now() } : profile),
    };
    persistProfileStoreForActive(next, activeLayoutId, id, activeWorkspaceId);
  }, [workspaceStore, activeSessionId, currentSessionSnapshot, activeLayoutId, activeWorkspaceId, persistProfileStoreForActive]);

  const renameSessionProfile = useCallback((id: string, name: string) => {
    if (workspaceStore.sessions.some(profile => profile.id !== id && profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    persistWorkspaceStore({ ...workspaceStore, sessions: workspaceStore.sessions.map(profile => profile.id === id ? { ...profile, name, updatedAt: Date.now() } : profile) });
    return true;
  }, [workspaceStore, persistWorkspaceStore]);

  const deleteSessionProfile = useCallback((id: string) => {
    const currentWorkspace = workspaceStore.workspaces.find(profile => profile.id === activeWorkspaceId);
    const next = {
      ...workspaceStore,
      sessions: workspaceStore.sessions.filter(profile => profile.id !== id),
      workspaces: workspaceStore.workspaces.filter(profile => profile.sessionId !== id),
    };
    if (activeSessionId === id) {
      applySessionSnapshot(defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc));
      setActiveSessionId(DEFAULT_SESSION_PROFILE_ID);
    }
    const nextWorkspaceId = currentWorkspace?.sessionId === id || !next.workspaces.some(profile => profile.id === activeWorkspaceId) ? null : activeWorkspaceId;
    if (nextWorkspaceId !== activeWorkspaceId) setActiveWorkspaceId(null);
    persistProfileStoreForActive(next, activeLayoutId, activeSessionId === id ? DEFAULT_SESSION_PROFILE_ID : activeSessionId, nextWorkspaceId);
  }, [workspaceStore, activeSessionId, activeLayoutId, activeWorkspaceId, applySessionSnapshot, startsAtSystemHome, t.sidebar.thisPc, persistProfileStoreForActive]);

  const createWorkspaceProfile = useCallback((name: string) => {
    if (layoutDirty || sessionDirty) return false;
    if (workspaceStore.workspaces.some(profile => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    const profile: WorkspaceProfile = {
      id: createProfileId('workspace'),
      name,
      layoutId: activeLayoutId,
      sessionId: activeSessionId,
      updatedAt: Date.now(),
    };
    const next = { ...workspaceStore, workspaces: [...workspaceStore.workspaces, profile] };
    setActiveWorkspaceId(profile.id);
    persistProfileStoreForActive(next, activeLayoutId, activeSessionId, profile.id);
    return true;
  }, [workspaceStore, layoutDirty, sessionDirty, activeLayoutId, activeSessionId, persistProfileStoreForActive]);

  const renameWorkspaceProfile = useCallback((id: string, name: string) => {
    if (workspaceStore.workspaces.some(profile => profile.id !== id && profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return false;
    persistWorkspaceStore({ ...workspaceStore, workspaces: workspaceStore.workspaces.map(profile => profile.id === id ? { ...profile, name, updatedAt: Date.now() } : profile) });
    return true;
  }, [workspaceStore, persistWorkspaceStore]);

  const deleteWorkspaceProfile = useCallback((id: string) => {
    const next = { ...workspaceStore, workspaces: workspaceStore.workspaces.filter(profile => profile.id !== id) };
    persistProfileStoreForActive(next, activeLayoutId, activeSessionId, activeWorkspaceId === id ? null : activeWorkspaceId);
  }, [workspaceStore, activeLayoutId, activeSessionId, activeWorkspaceId, persistProfileStoreForActive]);

  const executeWorkspaceAction = useCallback((action: PendingWorkspaceAction, sourceStore: WorkspaceProfileStore = workspaceStore) => {
    if (action.type === 'quit') {
      setIsUnsavedWorkspaceChangesOpen(false);
      setPendingWorkspaceAction(null);
      setIsCloseDialogOpen(false);
      void runCloseAction('quit', action.remember);
      return;
    }

    if (action.type === 'close') {
      /* The window close was requested while changes were pending; once they are
         resolved, the usual tray-or-quit question takes over. The remember checkbox
         is left alone: the close-request listener already resets it on a fresh open. */
      setPendingWorkspaceAction(null);
      setIsUnsavedWorkspaceChangesOpen(false);
      setIsCloseDialogOpen(true);
      void bringDesktopWindowToFront();
      return;
    }

    if (action.type === 'layout') {
      const profile = sourceStore.layouts.find(candidate => candidate.id === action.id);
      applyLayoutSnapshot(profile?.snapshot ?? DEFAULT_LAYOUT_SNAPSHOT);
      setActiveLayoutId(profile?.id ?? DEFAULT_LAYOUT_PROFILE_ID);
      setActiveWorkspaceId(null);
    } else if (action.type === 'session') {
      const profile = sourceStore.sessions.find(candidate => candidate.id === action.id);
      const snapshot = profile?.snapshot ?? defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc);
      applySessionSnapshot(snapshot);
      setActiveSessionId(profile?.id ?? DEFAULT_SESSION_PROFILE_ID);
      setActiveWorkspaceId(null);
    } else {
      const workspace = sourceStore.workspaces.find(candidate => candidate.id === action.id);
      if (!workspace) return;
      const layoutProfile = sourceStore.layouts.find(profile => profile.id === workspace.layoutId);
      const sessionProfile = sourceStore.sessions.find(profile => profile.id === workspace.sessionId);
      applyLayoutSnapshot(layoutProfile?.snapshot ?? DEFAULT_LAYOUT_SNAPSHOT);
      applySessionSnapshot(sessionProfile?.snapshot ?? defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc));
      setActiveLayoutId(layoutProfile?.id ?? DEFAULT_LAYOUT_PROFILE_ID);
      setActiveSessionId(sessionProfile?.id ?? DEFAULT_SESSION_PROFILE_ID);
      setActiveWorkspaceId(workspace.id);
    }
    setPendingWorkspaceAction(null);
    setIsUnsavedWorkspaceChangesOpen(false);
  }, [workspaceStore, applyLayoutSnapshot, applySessionSnapshot, startsAtSystemHome, t.sidebar.thisPc, runCloseAction]);

  const commitWorkspaceChangesAuto = useCallback((options?: { saveLayout?: boolean; saveSession?: boolean }): WorkspaceProfileStore | null => {
    const saveLayout = (options?.saveLayout ?? true) && layoutDirty;
    const saveSession = (options?.saveSession ?? true) && sessionDirty;
    if (!saveLayout && !saveSession) return null;

    let nextStore = workspaceStore;
    let nextLayoutId = activeLayoutId;
    let nextSessionId = activeSessionId;

    if (saveLayout) {
      if (activeLayoutId === DEFAULT_LAYOUT_PROFILE_ID) {
        const name = suggestUnusedProfileName(t.workspaceProfiles.suggestedLayoutName, nextStore.layouts.map(profile => profile.name));
        const profile: LayoutProfile = { id: createProfileId('layout'), name, snapshot: currentLayoutSnapshot, updatedAt: Date.now() };
        nextStore = { ...nextStore, layouts: [...nextStore.layouts, profile] };
        nextLayoutId = profile.id;
        setActiveLayoutId(profile.id);
      } else {
        nextStore = { ...nextStore, layouts: nextStore.layouts.map(profile => profile.id === activeLayoutId ? { ...profile, snapshot: currentLayoutSnapshot, updatedAt: Date.now() } : profile) };
      }
    }

    if (saveSession) {
      if (activeSessionId === DEFAULT_SESSION_PROFILE_ID) {
        const name = suggestUnusedProfileName(t.workspaceProfiles.suggestedSessionName, nextStore.sessions.map(profile => profile.name));
        const profile: TabSessionProfile = { id: createProfileId('session'), name, snapshot: currentSessionSnapshot, updatedAt: Date.now() };
        nextStore = { ...nextStore, sessions: [...nextStore.sessions, profile] };
        nextSessionId = profile.id;
        setActiveSessionId(profile.id);
      } else {
        nextStore = { ...nextStore, sessions: nextStore.sessions.map(profile => profile.id === activeSessionId ? { ...profile, snapshot: currentSessionSnapshot, updatedAt: Date.now() } : profile) };
      }
    }

    const activeWorkspace = nextStore.workspaces.find(profile => profile.id === activeWorkspaceId);
    if (activeWorkspace) {
      const updatedWorkspace = {
        ...activeWorkspace,
        layoutId: activeWorkspace.layoutId === activeLayoutId && saveLayout ? nextLayoutId : activeWorkspace.layoutId,
        sessionId: activeWorkspace.sessionId === activeSessionId && saveSession ? nextSessionId : activeWorkspace.sessionId,
        updatedAt: Date.now(),
      };
      if (updatedWorkspace.layoutId !== activeWorkspace.layoutId || updatedWorkspace.sessionId !== activeWorkspace.sessionId) {
        nextStore = { ...nextStore, workspaces: nextStore.workspaces.map(profile => profile.id === activeWorkspaceId ? updatedWorkspace : profile) };
      }
    }

    persistProfileStoreForActive(nextStore, nextLayoutId, nextSessionId, activeWorkspaceId);
    return nextStore;
  }, [workspaceStore, activeLayoutId, activeSessionId, activeWorkspaceId, layoutDirty, sessionDirty, currentLayoutSnapshot, currentSessionSnapshot, t.workspaceProfiles.suggestedLayoutName, t.workspaceProfiles.suggestedSessionName, persistProfileStoreForActive]);

  const requestWorkspaceAction = useCallback((action: PendingWorkspaceAction) => {
    const checkLayout = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'layout';
    const checkSession = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'session';
    if ((checkLayout && layoutDirty) || (checkSession && sessionDirty)) {
      if (autoSaveWorkspace) {
        const updatedStore = commitWorkspaceChangesAuto({ saveLayout: checkLayout, saveSession: checkSession });
        executeWorkspaceAction(action, updatedStore ?? workspaceStore);
        return;
      }
      setPendingWorkspaceAction(action);
      setIsUnsavedWorkspaceChangesOpen(true);
      if (action.type === 'quit' || action.type === 'close') {
        setIsCloseDialogOpen(false);
        void bringDesktopWindowToFront();
      }
      return;
    }
    executeWorkspaceAction(action);
  }, [layoutDirty, sessionDirty, autoSaveWorkspace, commitWorkspaceChangesAuto, executeWorkspaceAction, workspaceStore]);

  const savePendingWorkspaceChanges = useCallback((names: WorkspaceChangesSaveNames) => {
    const action = pendingWorkspaceAction;
    if (!action) return;
    const saveLayout = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'layout';
    const saveSession = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'session';
    let nextStore = workspaceStore;
    let nextLayoutId = activeLayoutId;
    let nextSessionId = activeSessionId;

    if (saveLayout && layoutDirty) {
      if (activeLayoutId === DEFAULT_LAYOUT_PROFILE_ID) {
        const name = names.layoutName.trim();
        if (!name || nextStore.layouts.some(profile => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          showToast(name ? t.workspaceProfiles.duplicateName : t.workspaceProfiles.invalidName);
          return;
        }
        const profile: LayoutProfile = { id: createProfileId('layout'), name, snapshot: currentLayoutSnapshot, updatedAt: Date.now() };
        nextStore = { ...nextStore, layouts: [...nextStore.layouts, profile] };
        nextLayoutId = profile.id;
      } else {
        nextStore = { ...nextStore, layouts: nextStore.layouts.map(profile => profile.id === activeLayoutId ? { ...profile, snapshot: currentLayoutSnapshot, updatedAt: Date.now() } : profile) };
      }
    }

    if (saveSession && sessionDirty) {
      if (activeSessionId === DEFAULT_SESSION_PROFILE_ID) {
        const name = names.sessionName.trim();
        if (!name || nextStore.sessions.some(profile => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          showToast(name ? t.workspaceProfiles.duplicateName : t.workspaceProfiles.invalidName);
          return;
        }
        const profile: TabSessionProfile = { id: createProfileId('session'), name, snapshot: currentSessionSnapshot, updatedAt: Date.now() };
        nextStore = { ...nextStore, sessions: [...nextStore.sessions, profile] };
        nextSessionId = profile.id;
      } else {
        nextStore = { ...nextStore, sessions: nextStore.sessions.map(profile => profile.id === activeSessionId ? { ...profile, snapshot: currentSessionSnapshot, updatedAt: Date.now() } : profile) };
      }
    }

    const activeWorkspace = nextStore.workspaces.find(profile => profile.id === activeWorkspaceId);
    if (activeWorkspace) {
      const updatedWorkspace = {
        ...activeWorkspace,
        layoutId: activeWorkspace.layoutId === activeLayoutId && saveLayout && layoutDirty ? nextLayoutId : activeWorkspace.layoutId,
        sessionId: activeWorkspace.sessionId === activeSessionId && saveSession && sessionDirty ? nextSessionId : activeWorkspace.sessionId,
        updatedAt: Date.now(),
      };
      if (updatedWorkspace.layoutId !== activeWorkspace.layoutId || updatedWorkspace.sessionId !== activeWorkspace.sessionId) {
        nextStore = { ...nextStore, workspaces: nextStore.workspaces.map(profile => profile.id === activeWorkspaceId ? updatedWorkspace : profile) };
      }
    }

    persistProfileStoreForActive(nextStore, nextLayoutId, nextSessionId, activeWorkspaceId);
    executeWorkspaceAction(action, nextStore);
  }, [pendingWorkspaceAction, workspaceStore, activeLayoutId, activeSessionId, layoutDirty, sessionDirty, currentLayoutSnapshot, currentSessionSnapshot, showToast, t.workspaceProfiles.duplicateName, t.workspaceProfiles.invalidName, activeWorkspaceId, persistProfileStoreForActive, executeWorkspaceAction]);

  const discardPendingWorkspaceChanges = useCallback(() => {
    const action = pendingWorkspaceAction;
    if (!action) return;
    const discardLayout = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'layout';
    const discardSession = action.type === 'quit' || action.type === 'close' || action.type === 'workspace' || action.type === 'session';
    if (discardLayout) applyLayoutSnapshot(activeLayoutProfile?.snapshot ?? DEFAULT_LAYOUT_SNAPSHOT);
    if (discardSession) applySessionSnapshot(activeSessionProfile?.snapshot ?? defaultSessionSnapshot(startsAtSystemHome ? SYSTEM_HOME_PATH : '', t.sidebar.thisPc));
    executeWorkspaceAction(action);
  }, [pendingWorkspaceAction, activeLayoutProfile, activeSessionProfile, applyLayoutSnapshot, applySessionSnapshot, startsAtSystemHome, t.sidebar.thisPc, executeWorkspaceAction]);

  requestQuitWithUnsavedChangesRef.current = remember => requestWorkspaceAction({ type: 'quit', remember });
  quitWithoutPromptRef.current = () => {
    const now = Date.now();
    if (now - altF4QuitHandledAtRef.current < ALT_F4_GESTURE_WINDOW_MS) return;
    altF4QuitHandledAtRef.current = now;
    executeWorkspaceAction({ type: 'quit', remember: false });
  };
  requestCloseDialogGateRef.current = () => requestWorkspaceAction({ type: 'close' });

  /* Crash recovery. The live session snapshot is written to an atomically updated file every
     1.5 seconds, so a forced close or a power cut loses at most that window of work. A clean
     quit deletes the file inside quit_app; finding it at boot means the previous run died.
     The boot claim lives in Rust (process-lifetime flag) because sessionStorage is backed to
     disk by WebView2 and could survive the very kill this dialog exists for, and the check
     itself runs once from a module-scope promise so StrictMode's phantom mount cannot consume
     the claim in development. */
  const [pendingRecovery, setPendingRecovery] = useState<RecoverySnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const recovered = await bootRecoveryResult();
      if (cancelled) return;
      if (!recovered || compareSnapshots(recovered, initialSessionSnapshot).identical) {
        void clearRecoverySnapshot();
        return;
      }
      setPendingRecovery(recovered);
    })();
    return () => { cancelled = true; };
    // Boot-only check, on purpose: `initialSessionSnapshot` is the state the
    // first render would have restored, and re-running this when the session
    // changes would re-compare a recovered snapshot against a newer baseline.
    // scripts/reactHookDependencies.test.mjs records this as a known exception.
  }, []);

  useEffect(() => {
    // While the recovery dialog is pending, the crashed snapshot stays untouched on disk:
    // overwriting it with the boot state would erase what the user is being asked to save.
    if (pendingRecovery) return;
    const timer = window.setTimeout(() => {
      const withFilters = (tabs: TabState[], saved: SavedTabState[]) => saved.map((savedTab, index) => ({
        ...savedTab,
        filterQuery: tabs[index]?.filterQuery || undefined,
      }));
      void writeRecoverySnapshot({
        savedAt: Date.now(),
        activePane,
        activeLeftTabIndex,
        activeRightTabIndex,
        leftTabs: withFilters(leftTabs, currentSessionSnapshot.leftTabs),
        rightTabs: withFilters(rightTabs, currentSessionSnapshot.rightTabs),
      });
    }, 1500);
    return () => window.clearTimeout(timer);
    // The key tracks the snapshot fields, but `createSessionSnapshot` does not
    // carry `filterQuery`: it is read from the live tabs inside `withFilters`,
    // so those tabs are listed too. Without them, a filter typed in the last
    // idle window would never reach the snapshot on disk.
  }, [JSON.stringify(currentSessionSnapshot), pendingRecovery, leftTabs, rightTabs, activePane, activeLeftTabIndex, activeRightTabIndex]);

  const handleRecoveryRecover = useCallback(() => {
    const recovered = pendingRecovery;
    setPendingRecovery(null);
    void clearRecoverySnapshot();
    if (!recovered) return;
    applySessionSnapshot(recovered);
    // restoreSessionTabs resets filters; the recovered ones go back per tab (index-aligned).
    setLeftTabs(previous => previous.map((tab, index) => ({ ...tab, filterQuery: recovered.leftTabs[index]?.filterQuery ?? '' })));
    setRightTabs(previous => previous.map((tab, index) => ({ ...tab, filterQuery: recovered.rightTabs[index]?.filterQuery ?? '' })));
  }, [pendingRecovery, applySessionSnapshot]);

  const handleRecoveryDiscard = useCallback(() => {
    setPendingRecovery(null);
    void clearRecoverySnapshot();
  }, []);

  const pendingLayoutChanged = Boolean(pendingWorkspaceAction && (pendingWorkspaceAction.type === 'quit' || pendingWorkspaceAction.type === 'close' || pendingWorkspaceAction.type === 'workspace' || pendingWorkspaceAction.type === 'layout') && layoutDirty);
  const pendingSessionChanged = Boolean(pendingWorkspaceAction && (pendingWorkspaceAction.type === 'quit' || pendingWorkspaceAction.type === 'close' || pendingWorkspaceAction.type === 'workspace' || pendingWorkspaceAction.type === 'session') && sessionDirty);

  useEffect(() => {
    try {
      window.localStorage.setItem(STARTUP_BEHAVIOR_KEY, startupBehavior);
    } catch {
      // Keep the selected startup behavior for this session when storage is unavailable.
    }
  }, [startupBehavior]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STARTUP_SESSION_KEY, startupSessionId);
    } catch {
      // Keep the selected startup session for this session when storage is unavailable.
    }
  }, [startupSessionId]);

  useEffect(() => {
    if (startupSessionId !== DEFAULT_SESSION_PROFILE_ID && !workspaceStore.sessions.some(profile => profile.id === startupSessionId)) {
      setStartupSessionId(DEFAULT_SESSION_PROFILE_ID);
    }
  }, [startupSessionId, workspaceStore.sessions]);

  useEffect(() => {
    if (launchedWithStartupOverride) return;
    if (workspaceStore.lastLayoutId === activeLayoutId
      && workspaceStore.lastSessionId === activeSessionId
      && workspaceStore.lastWorkspaceId === activeWorkspaceId) return;
    persistWorkspaceStore({
      ...workspaceStore,
      lastLayoutId: activeLayoutId,
      lastSessionId: activeSessionId,
      lastWorkspaceId: activeWorkspaceId,
    });
  }, [activeLayoutId, activeSessionId, activeWorkspaceId, launchedWithStartupOverride, persistWorkspaceStore, workspaceStore]);

  useEffect(() => {
    const updateSystemHomeTitle = (tabs: TabState[]) => {
      if (!tabs.some(tab =>
        (tab.currentPath === SYSTEM_HOME_PATH && tab.title !== t.sidebar.thisPc) ||
        (tab.currentPath === NETWORK_PATH && tab.title !== t.sidebar.network)
      )) return tabs;
      return tabs.map(tab =>
        tab.currentPath === SYSTEM_HOME_PATH
          ? { ...tab, title: t.sidebar.thisPc }
          : tab.currentPath === NETWORK_PATH
            ? { ...tab, title: t.sidebar.network }
            : tab
      );
    };
    setLeftTabs(updateSystemHomeTitle);
    setRightTabs(updateSystemHomeTitle);
  }, [t.sidebar.thisPc, t.sidebar.network]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_VIEW_PREFERENCES_KEY, JSON.stringify({
        layout,
        tabStripPosition,
        previewOpen,
        sidebarOpen,
        activePane,
        leftViewMode,
        rightViewMode,
        leftSortField: leftSort.sortField,
        leftSortOrder: leftSort.sortOrder,
        rightSortField: rightSort.sortField,
        rightSortOrder: rightSort.sortOrder,
        verticalSplitPercent,
        horizontalSplitPercent,
        previewSplitPercent,
        sidebarSplitPercent,
      } satisfies PanelViewPreferences));
    } catch {
      // Preference persistence is optional if browser storage is unavailable.
    }
  }, [layout, tabStripPosition, previewOpen, sidebarOpen, activePane, leftViewMode, rightViewMode, leftSort.sortField, leftSort.sortOrder, rightSort.sortField, rightSort.sortOrder, verticalSplitPercent, horizontalSplitPercent, previewSplitPercent, sidebarSplitPercent]);

  useEffect(() => {
    try {
      window.localStorage.setItem(FOLDER_STYLE_LOCKED_KEY, String(folderStyleLocked));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [folderStyleLocked]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_SAVE_WORKSPACE_KEY, String(autoSaveWorkspace));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [autoSaveWorkspace]);

  useEffect(() => {
    if (!autoSaveWorkspace || (!layoutDirty && !sessionDirty)) return;
    const timer = window.setTimeout(() => {
      commitWorkspaceChangesAuto();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [autoSaveWorkspace, layoutDirty, sessionDirty, commitWorkspaceChangesAuto]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_LOCATIONS_NEW_TAB_KEY, String(sidebarLocationsOpenInNewTab));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [sidebarLocationsOpenInNewTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOOLBAR_LABEL_POSITION_KEY, toolbarLabelPosition);
    } catch {
      // Keep the selected label position for the current session when storage is unavailable.
    }
  }, [toolbarLabelPosition]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NEW_TABS_NEXT_TO_CURRENT_KEY, String(newTabsNextToCurrent));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [newTabsNextToCurrent]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHOW_NEW_TAB_BUTTON_KEY, String(showNewTabButton));
      window.localStorage.setItem(DOUBLE_CLICK_TAB_BAR_KEY, String(doubleClickTabBar));
      window.localStorage.setItem(NEW_TAB_BUTTON_ACTION_KEY, JSON.stringify(newTabButtonAction));
      window.localStorage.setItem(DOUBLE_CLICK_TAB_ACTION_KEY, JSON.stringify(doubleClickTabAction));
      window.localStorage.setItem(DEFAULT_NEW_TAB_FOLDER_KEY, defaultNewTabPath);
      window.localStorage.setItem(TAB_SIZE_PREFERENCES_KEY, JSON.stringify(tabSizePreferences));
      window.localStorage.setItem(TAB_CLOSE_BUTTON_MODE_KEY, tabCloseButtonMode);
      window.localStorage.setItem(TAB_TITLE_MARQUEE_KEY, String(tabTitleMarquee));
    } catch {
      // Keep tab bar preferences in memory when storage is unavailable.
    }
  }, [showNewTabButton, doubleClickTabBar, newTabButtonAction, doubleClickTabAction, defaultNewTabPath, tabSizePreferences, tabCloseButtonMode, tabTitleMarquee]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    void homeDir()
      .then(path => {
        if (!cancelled) setUserHomePath(path);
      })
      .catch(() => {
        if (!cancelled) setUserHomePath('');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_ITEMS_STYLE_KEY, JSON.stringify(recentItemStyle));
      window.localStorage.setItem(RECENT_ITEMS_BOLD_KEY, String(recentItemStyle.enabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [recentItemStyle]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDDEN_ITEMS_STYLE_KEY, JSON.stringify(hiddenItemStyle));
    } catch {
      // Keep the selected hidden item style for the current session when storage is unavailable.
    }
  }, [hiddenItemStyle]);

  useEffect(() => {
    try {
      window.localStorage.setItem(IMAGE_TOOLTIP_THUMBNAILS_KEY, String(imageTooltipThumbnailsEnabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [imageTooltipThumbnailsEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THUMBNAILS_ENABLED_KEY, String(thumbnailsEnabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [thumbnailsEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTIFICATION_BANNERS_KEY, String(notificationBannersEnabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [notificationBannersEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(OPERATIONS_COMPLETION_BADGE_KEY, String(operationsBadgeEnabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [operationsBadgeEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOAST_DURATION_KEY, String(toastDurationMs));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [toastDurationMs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOOLTIPS_ENABLED_KEY, String(tooltipsEnabled));
    } catch {
      // Keep the selected behavior for the current session when storage is unavailable.
    }
  }, [tooltipsEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_FOLDER_SIZE_ENABLED_KEY, String(autoFolderSizeEnabled));
    } catch {
      // Keep the selected folder size behavior for the current session when storage is unavailable.
    }
  }, [autoFolderSizeEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RELATIVE_GRAPHS_ENABLED_KEY, String(relativeGraphsEnabled));
    } catch {
      // Keep the selected graph preference for this session when browser storage is unavailable.
    }
  }, [relativeGraphsEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHOW_HIDDEN_FILES_KEY, String(showHiddenFiles));
    } catch {
      // Keep the selected file visibility for this session when browser storage is unavailable.
    }
  }, [showHiddenFiles]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHOW_FILE_EXTENSIONS_KEY, String(showFileExtensions));
    } catch {
      // Keep the selected extension visibility for this session when browser storage is unavailable.
    }
  }, [showFileExtensions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_TERMINAL_OPTION_KEY, lastTerminalOption);
    } catch {
      // Keep the selected terminal option for this session when browser storage is unavailable.
    }
  }, [lastTerminalOption]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    void getWindowsSpecialFolders().then(folders => {
      if (!cancelled) setWindowsSpecialFolders(folders);
    }).catch(() => {
      // Keep the other toolbar actions available if Windows paths cannot be enumerated.
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(DATE_FORMAT_KEY, dateFormat);
    } catch {
      // Keep the selected date format for this session when browser storage is unavailable.
    }
  }, [dateFormat]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LISTER_TEXT_SCALE_KEY, listerTextScale);
    } catch {
      // Keep the selected text size for this session when browser storage is unavailable.
    }
  }, [listerTextScale]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SINGLE_CLICK_OPEN_KEY, String(singleClickOpen));
    } catch {
      // Keep the selected behavior for the current session if browser storage is unavailable.
    }
  }, [singleClickOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(QUICK_ACCESS_ORDER_KEY, JSON.stringify(quickAccessOrder));
    } catch {
      // Keep the current order for this session if storage is unavailable.
    }
  }, [quickAccessOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(QUICK_ACCESS_SORT_MODE_KEY, quickAccessSortMode);
    } catch {
      // Keep the current sort mode for this session if storage is unavailable.
    }
  }, [quickAccessSortMode]);
  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_QUICK_ACCESS_KEY, JSON.stringify(customQuickAccess));
      void emit('tray-quick-folders-updated').catch(() => {});
    } catch {
      // Keep custom locations available for the current session if storage is unavailable.
    }
  }, [customQuickAccess]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EMPTY_AREA_DOUBLE_CLICK_KEY, String(emptyAreaDoubleClickNavigatesUp));
    } catch {
      // Keep the in-memory preference when browser storage is unavailable.
    }
  }, [emptyAreaDoubleClickNavigatesUp]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TYPING_ACTIVATES_FILTER_KEY, String(typingActivatesFilter));
    } catch {
      // Keep the in-memory preference when browser storage is unavailable.
    }
  }, [typingActivatesFilter]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MOUSE_GESTURES_ENABLED_KEY, String(mouseGesturesEnabled));
    } catch {
      // Keep the current preference for this session if storage is unavailable.
    }
  }, [mouseGesturesEnabled]);

  const inactiveTabs = activePane === 'left' ? rightTabs : leftTabs;
  const inactiveTabIndex = activePane === 'left' ? activeRightTabIndex : activeLeftTabIndex;
  const inactiveTab = inactiveTabs[inactiveTabIndex] || inactiveTabs[0];

  // Helper to update active tab state
  const updateActiveTab = useCallback((updater: (prevTab: TabState) => TabState) => {
    setActiveTabs(prev => {
      const next = [...prev];
      if (next[activeTabIndex]) {
        next[activeTabIndex] = updater(next[activeTabIndex]);
      }
      return next;
    });
  }, [setActiveTabs, activeTabIndex]);

  /* View and zoom changes land on the pane's active tab and then auto-save the
     full current style for that folder: silent, and only when the style lock is
     off and the location is allowed to store styles. The updated tab is computed
     outside the state updater because StrictMode runs updaters twice in dev. */
  const autoSaveFolderStyleForTab = (tab: TabState) => {
    if (folderStyleLockedRef.current) return;
    if (!canSaveFolderStyle(tab.currentPath)) return;
    saveFolderStyleForPath(tab.currentPath, getTabFolderStyle(tab), { silent: true });
  };

  const changePaneViewMode = (pane: 'left' | 'right', mode: ViewMode) => {
    const paneTabs = pane === 'left' ? leftTabs : rightTabs;
    const activeTab = paneTabs[pane === 'left' ? activeLeftTabIndex : activeRightTabIndex];
    if (!activeTab || isDedicatedLayoutPath(activeTab.currentPath)) return;
    const updatedTab = setTabViewMode(activeTab, mode);
    updatePaneTab(pane, () => updatedTab);
    autoSaveFolderStyleForTab(updatedTab);
  };

  const changePaneIconZoom = (pane: 'left' | 'right', zoom: IconZoomLevel) => {
    const paneTabs = pane === 'left' ? leftTabs : rightTabs;
    const activeTab = paneTabs[pane === 'left' ? activeLeftTabIndex : activeRightTabIndex];
    if (!activeTab) return;
    const updatedTab = setTabIconZoom(activeTab, zoom);
    updatePaneTab(pane, () => updatedTab);
    autoSaveFolderStyleForTab(updatedTab);
  };

  const handleViewModeChange = (mode: ViewMode) => changePaneViewMode(activePane, mode);

  const handleIconZoomChange = (zoom: IconZoomLevel) => changePaneIconZoom(activePane, zoom);

  // Helper to update specific pane's active tab
  const updatePaneTab = useCallback((pane: 'left' | 'right', updater: (prevTab: TabState) => TabState) => {
    if (pane === 'left') {
      setLeftTabs(prev => {
        const next = [...prev];
        if (next[activeLeftTabIndex]) next[activeLeftTabIndex] = updater(next[activeLeftTabIndex]);
        return next;
      });
    } else {
      setRightTabs(prev => {
        const next = [...prev];
        if (next[activeRightTabIndex]) next[activeRightTabIndex] = updater(next[activeRightTabIndex]);
        return next;
      });
    }
  }, [activeLeftTabIndex, activeRightTabIndex]);


  const invalidateFlatDirectories = useCallback((paths: string[]) => {
    const affected = Object.keys(flatDirectoriesRef.current).filter(rootKey =>
      paths.some(path => isSameOrDescendantPath(path, rootKey))
    );
    if (affected.length === 0) return;
    for (const key of affected) {
      flatVersions.current.set(key, (flatVersions.current.get(key) ?? 0) + 1);
      const stale = staleFlatIds.current.get(key) ?? new Set<string>();
      for (const item of flatDirectoriesRef.current[key]?.entries ?? []) stale.add(item.id);
      staleFlatIds.current.set(key, stale);
    }
    setFlatDirectories(previous => {
      const next = { ...previous };
      for (const key of affected) delete next[key];
      return next;
    });
  }, []);

  const updateFlatDirectoriesForAddedItems = useCallback((addedItems: FileItem[]) => {
    if (addedItems.length === 0) return;
    const flatKeysToInvalidate: string[] = [];
    const flatUpdates = new Map<string, FlatDirectoryState>();

    for (const [rootKey, entry] of Object.entries(flatDirectoriesRef.current)) {
      const matching = addedItems.filter(
        item => isSameOrDescendantPath(item.path, rootKey) && getPathKey(item.path) !== rootKey,
      );
      if (matching.length === 0) continue;
      if (entry.loading || entry.truncated || !entry.entries) {
        flatKeysToInvalidate.push(rootKey);
        continue;
      }
      const byPathKey = new Map(entry.entries.map(item => [getPathKey(item.path), item]));
      const toInsert: FileItem[] = [];
      let needsInvalidation = false;

      for (const item of matching) {
        const itemKey = getPathKey(item.path);
        if (byPathKey.has(itemKey) || toInsert.some(candidate => getPathKey(candidate.path) === itemKey)) {
          continue;
        }
        const parentKey = getPathKey(getParentPath(item.path));
        let normalizedItem = item;
        if (parentKey !== rootKey) {
          const parentEntry = byPathKey.get(parentKey);
          if (!parentEntry) {
            needsInvalidation = true;
            break;
          }
          if (parentEntry.attributes?.includes('H') && !item.attributes?.includes('H')) {
            normalizedItem = { ...item, attributes: 'H' };
          }
        }
        toInsert.push(normalizedItem);
      }

      if (needsInvalidation) {
        flatKeysToInvalidate.push(rootKey);
      } else if (toInsert.length > 0) {
        const nextEntries = [...entry.entries, ...toInsert];
        flatUpdates.set(rootKey, {
          ...entry,
          entries: nextEntries,
          nextOffset: nextEntries.length,
          counts: entry.counts
            ? adjustDirectoryCountsForAddedItems(entry.counts, toInsert)
            : entry.counts,
        });
      }
    }

    if (flatUpdates.size > 0) {
      setFlatDirectories(previous => {
        let next: Record<string, FlatDirectoryState> | null = null;
        for (const [rootKey, updated] of flatUpdates) {
          const current = previous[rootKey];
          if (!current || current.loading || current.truncated) continue;
          next ??= { ...previous };
          next[rootKey] = updated;
        }
        return next ?? previous;
      });
    }
    if (flatKeysToInvalidate.length > 0) {
      invalidateFlatDirectories(flatKeysToInvalidate);
    }
  }, [invalidateFlatDirectories]);

  const updateFlatDirectoriesForRenamedItems = useCallback((pairs: Array<{ before: string; after: string }>) => {
    const effectivePairs = pairs.filter(pair => getPathKey(pair.before) !== getPathKey(pair.after) || pair.before !== pair.after);
    if (effectivePairs.length === 0) return;

    const leafName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const flatKeysToInvalidate: string[] = [];
    const flatUpdates = new Map<string, FlatDirectoryState>();

    for (const [rootKey, entry] of Object.entries(flatDirectoriesRef.current)) {
      const relevantPairs = effectivePairs.filter(
        pair =>
          isSameOrDescendantPath(pair.before, rootKey) ||
          isSameOrDescendantPath(pair.after, rootKey) ||
          isSameOrDescendantPath(rootKey, pair.before),
      );
      if (relevantPairs.length === 0) continue;

      const invalidatesRoot = relevantPairs.some(
        pair =>
          isSameOrDescendantPath(rootKey, pair.before) ||
          isSameOrDescendantPath(pair.before, rootKey) !== isSameOrDescendantPath(pair.after, rootKey) ||
          leafName(pair.before).startsWith('.') !== leafName(pair.after).startsWith('.'),
      );
      if (invalidatesRoot || entry.loading || entry.truncated || !entry.entries) {
        flatKeysToInvalidate.push(rootKey);
        continue;
      }

      let changedAny = false;
      const nextEntries = entry.entries.map(candidate => {
        let updated = candidate;
        for (const pair of relevantPairs) {
          if (!isSameOrDescendantPath(updated.path, pair.before)) continue;
          changedAny = true;
          const isRoot = getPathKey(updated.path) === getPathKey(pair.before);
          const nextPath = rewritePathPrefix(updated.path, pair.before, pair.after);
          const nextName = isRoot ? leafName(pair.after) : updated.name;
          updated = {
            ...updated,
            id: `native-${encodeURIComponent(nextPath.toLowerCase())}`,
            name: nextName,
            path: nextPath,
            extension: isRoot && !updated.isFolder ? getFileExtension(nextName) : updated.extension,
            type: isRoot ? detectFileType(nextName, updated.isFolder) : updated.type,
          };
        }
        return updated;
      });

      if (changedAny) {
        flatUpdates.set(rootKey, {
          ...entry,
          entries: nextEntries,
        });
      } else {
        flatKeysToInvalidate.push(rootKey);
      }
    }

    if (flatUpdates.size > 0) {
      setFlatDirectories(previous => {
        let next: Record<string, FlatDirectoryState> | null = null;
        for (const [rootKey, updated] of flatUpdates) {
          const current = previous[rootKey];
          if (!current || current.loading || current.truncated) continue;
          next ??= { ...previous };
          next[rootKey] = updated;
        }
        return next ?? previous;
      });
    }
    if (flatKeysToInvalidate.length > 0) {
      invalidateFlatDirectories(flatKeysToInvalidate);
    }
  }, [invalidateFlatDirectories]);

  const updateFlatDirectoriesForRestoredPaths = useCallback(async (restoredPaths: string[]) => {
    if (!isTauriDesktop() || restoredPaths.length === 0) return;
    const affectedFlatRoots = Object.keys(flatDirectoriesRef.current).filter(rootKey =>
      restoredPaths.some(path => isSameOrDescendantPath(path, rootKey) && getPathKey(path) !== rootKey),
    );
    if (affectedFlatRoots.length === 0) return;

    const byParent = new Map<string, { parentPath: string; pathKeys: Set<string> }>();
    for (const restoredPath of restoredPaths) {
      const parentPath = getParentPath(restoredPath);
      if (!parentPath) continue;
      const parentKey = getPathKey(parentPath);
      const existing = byParent.get(parentKey);
      if (existing) {
        existing.pathKeys.add(getPathKey(restoredPath));
      } else {
        byParent.set(parentKey, { parentPath, pathKeys: new Set([getPathKey(restoredPath)]) });
      }
    }

    try {
      const listings = await Promise.all(
        Array.from(byParent.values(), async ({ parentPath, pathKeys }) => {
          const listing = await listNativeDirectory(parentPath);
          const matched: FileItem[] = [];
          for (const entry of listing.entries) {
            if (pathKeys.has(getPathKey(entry.path))) {
              matched.push(entry);
            }
          }
          return { expectedCount: pathKeys.size, matched };
        }),
      );

      const allEntries = listings.flatMap(result => result.matched);
      const incomplete = listings.some(result => result.matched.length < result.expectedCount);
      const includesFolder = allEntries.some(entry => entry.isFolder);
      if (incomplete || includesFolder || allEntries.length === 0) {
        invalidateFlatDirectories(affectedFlatRoots);
        return;
      }

      const entryByKey = new Map(allEntries.map(entry => [getPathKey(entry.path), entry]));
      setAllFiles(previous => [
        ...previous.filter(item => !entryByKey.has(getPathKey(item.path))),
        ...allEntries,
      ]);
      updateFlatDirectoriesForAddedItems(allEntries);
    } catch {
      invalidateFlatDirectories(affectedFlatRoots);
    }
  }, [invalidateFlatDirectories, updateFlatDirectoriesForAddedItems]);

  const removePathsFromFlatDirectories = useCallback((removedPaths: string[]) => {
    if (removedPaths.length === 0) return;
    const flatKeysToInvalidate: string[] = [];
    const flatUpdates = new Map<string, FlatDirectoryState>();

    for (const [rootKey, entry] of Object.entries(flatDirectoriesRef.current)) {
      const touchesFlatRoot = removedPaths.some(
        rootPath => isSameOrDescendantPath(rootPath, rootKey) || isSameOrDescendantPath(rootKey, rootPath),
      );
      if (!touchesFlatRoot) continue;
      const deletedFlatRootItself = removedPaths.some(rootPath => isSameOrDescendantPath(rootKey, rootPath));
      if (deletedFlatRootItself || entry.loading || entry.truncated || !entry.entries) {
        flatKeysToInvalidate.push(rootKey);
        continue;
      }
      const keptEntries: FileItem[] = [];
      const removedFlatItems: FileItem[] = [];
      for (const item of entry.entries) {
        if (removedPaths.some(rootPath => isSameOrDescendantPath(item.path, rootPath))) {
          removedFlatItems.push(item);
        } else {
          keptEntries.push(item);
        }
      }
      if (removedFlatItems.length === 0) {
        flatKeysToInvalidate.push(rootKey);
        continue;
      }
      flatUpdates.set(rootKey, {
        ...entry,
        entries: keptEntries,
        nextOffset: keptEntries.length,
        counts: entry.counts
          ? adjustDirectoryCountsForRemovedItems(entry.counts, removedFlatItems)
          : entry.counts,
      });
    }

    if (flatUpdates.size > 0) {
      setFlatDirectories(previous => {
        let next: Record<string, FlatDirectoryState> | null = null;
        for (const [rootKey, updated] of flatUpdates) {
          const current = previous[rootKey];
          if (!current || current.loading || current.truncated) continue;
          next ??= { ...previous };
          next[rootKey] = updated;
        }
        return next ?? previous;
      });
    }
    if (flatKeysToInvalidate.length > 0) {
      invalidateFlatDirectories(flatKeysToInvalidate);
    }
  }, [invalidateFlatDirectories]);

  const updateFlatDirectoriesForTransferCompletion = useCallback(async (
    operation: TransferOperationView,
    result: { completedPaths: string[]; failures: Array<{ path: string; error: string }> },
  ): Promise<boolean> => {
    const changedDirectories = [
      operation.targetPath,
      ...(operation.kind === 'move' ? operation.sourcePaths.map(getParentPath) : []),
    ].filter(Boolean);
    const hasCachedFlatRoot = Object.keys(flatDirectoriesRef.current).some(rootKey =>
      changedDirectories.some(dir => isSameOrDescendantPath(dir, rootKey) || isSameOrDescendantPath(rootKey, dir)),
    );
    if (!hasCachedFlatRoot) return true;
    if (result.completedPaths.length === 0) return result.failures.length === 0;

    if (operation.kind === 'move') {
      if (result.failures.length > 0 || result.completedPaths.length !== operation.sourcePaths.length) {
        return false;
      }
      removePathsFromFlatDirectories(operation.sourcePaths);
      setAllFiles(previous => previous.filter(item => !operation.sourcePaths.some(rootPath => isSameOrDescendantPath(item.path, rootPath))));
      await updateFlatDirectoriesForRestoredPaths(result.completedPaths);
      return true;
    }

    if (operation.kind === 'copy' || operation.kind === 'compress' || operation.kind === 'extract') {
      await updateFlatDirectoriesForRestoredPaths(result.completedPaths);
      return true;
    }

    return false;
  }, [removePathsFromFlatDirectories, updateFlatDirectoriesForRestoredPaths]);

  /* Latest-value refs for drive-change handling, which runs outside the render
     cycle and must always see the current drives, language, styles and tabs. */
  const drivesRef = useRef(drives);
  drivesRef.current = drives;
  const languageRef = useRef(language);
  languageRef.current = language;
  const leftTabsRef = useRef(leftTabs);
  leftTabsRef.current = leftTabs;
  const rightTabsRef = useRef(rightTabs);
  rightTabsRef.current = rightTabs;
  const activeLeftTabIndexRef = useRef(activeLeftTabIndex);
  activeLeftTabIndexRef.current = activeLeftTabIndex;
  const activeRightTabIndexRef = useRef(activeRightTabIndex);
  activeRightTabIndexRef.current = activeRightTabIndex;
  const thisPcTitleRef = useRef(t.sidebar.thisPc);
  thisPcTitleRef.current = t.sidebar.thisPc;
  const folderStyleLockedRef = useRef(folderStyleLocked);
  folderStyleLockedRef.current = folderStyleLocked;
  const savedFolderStylesRef = useRef(savedFolderStyles);
  savedFolderStylesRef.current = savedFolderStyles;
  const knownDriveLettersRef = useRef<Set<string> | null>(null);
  const knownPortableDevicesRef = useRef<Map<string, string> | null>(null);

  const evictUnavailableDriveState = useCallback((availableDrives: DriveInfo[], resetHistory = false) => {
    if (availableDrives.length === 0) return;
    const availableLetters = new Set(availableDrives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
    if (availableLetters.size === 0) return;
    const availablePortableRoots = new Set(
      availableDrives
        .filter(drive => drive.type === 'portable' && drive.rootPath)
        .map(drive => getPathKey(drive.rootPath!)),
    );
    const isPathUnavailable = (path: string) => (
      isPathOnUnavailableDrive(path, availableLetters)
      || isPathOnUnavailablePortableDevice(path, availablePortableRoots)
    );

    for (const key of [...nativeLoadedDirectories.current]) {
      if (isPathUnavailable(key)) {
        nativeLoadedDirectories.current.delete(key);
      }
    }
    for (const key of [...nativeInFlightDirectories.current.keys()]) {
      if (isPathUnavailable(key)) {
        nativeInFlightDirectories.current.delete(key);
      }
    }
    for (const key of [...nativeLoadMoreDirectories.current]) {
      if (isPathUnavailable(key)) {
        nativeLoadMoreDirectories.current.delete(key);
      }
    }
    for (const entry of [...selectAllAfterLoad.current]) {
      const separator = entry.indexOf(':');
      const pathPart = separator >= 0 ? entry.slice(separator + 1) : entry;
      if (isPathUnavailable(pathPart)) {
        selectAllAfterLoad.current.delete(entry);
      }
    }
    for (const entry of [...flatSelectAllAfterLoad.current]) {
      const separator = entry.indexOf('\u0000');
      const pathPart = separator >= 0 ? entry.slice(separator + 1) : entry;
      if (isPathUnavailable(pathPart)) {
        flatSelectAllAfterLoad.current.delete(entry);
      }
    }

    const staleFlatRoots = Object.keys(flatDirectoriesRef.current).filter(key => isPathUnavailable(key));
    if (staleFlatRoots.length > 0) {
      invalidateFlatDirectories(staleFlatRoots);
    }

    setNativeDirectories(previous => {
      const keys = Object.keys(previous);
      if (!keys.some(key => isPathUnavailable(key))) return previous;
      return Object.fromEntries(Object.entries(previous).filter(([key]) => !isPathUnavailable(key)));
    });

    setAllFiles(previous => {
      if (!previous.some(item => isPathUnavailable(item.path))) return previous;
      return previous.filter(item => !isPathUnavailable(item.path));
    });

    const redirectTabs = (tabs: TabState[], pane: 'left' | 'right') => {
      if (!tabs.some(tab => isPathUnavailable(tab.currentPath))) {
        return tabs;
      }
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
      return tabs.map(tab => {
        if (!isPathUnavailable(tab.currentPath)) return tab;
        /* Capture the last path on the removed drive or portable device before
           history is rewritten, so reconnecting can offer to go back to it. */
        const match = tab.currentPath.match(/^([A-Z]):/i);
        if (match) {
          const key = match[1].toUpperCase();
          const existing = reconnectPathsRef.current.get(key);
          if (!existing || isSameOrDescendantPath(existing.path, tab.currentPath)) {
            reconnectPathsRef.current.set(key, { path: tab.currentPath, pane });
          }
        } else {
          const portableRoot = getPortableDeviceRoot(tab.currentPath);
          if (portableRoot) {
            const key = getPathKey(portableRoot);
            const existing = reconnectPathsRef.current.get(key);
            if (!existing || isSameOrDescendantPath(existing.path, tab.currentPath)) {
              reconnectPathsRef.current.set(key, { path: tab.currentPath, pane });
            }
          }
        }
        const rememberedStyle = getNavigationFolderStyle(tab, folderStyleLockedRef.current, savedFolderStylesRef.current);
        const targetStyle = displayedStyleForPath(SYSTEM_HOME_PATH, rememberedStyle, savedFolderStylesRef.current, folderStyleLockedRef.current);
        const retainedHistory = resetHistory
          ? []
          : tab.history
              .slice(0, tab.historyIndex + 1)
              .filter(entry => !isPathUnavailable(entry));
        const history = retainedHistory[retainedHistory.length - 1] === SYSTEM_HOME_PATH
          ? retainedHistory.slice(-MAX_TAB_HISTORY_ENTRIES)
          : [...retainedHistory, SYSTEM_HOME_PATH].slice(-MAX_TAB_HISTORY_ENTRIES);
        return {
          ...tab,
          currentPath: SYSTEM_HOME_PATH,
          title: thisPcTitleRef.current,
          history,
          historyIndex: history.length - 1,
          ...targetStyle,
          folderStyle: rememberedStyle,
          folderStyleOnEntry: rememberedStyle,
          filterQuery: '',
          flatView: false,
          selectedIds: [],
          focusedId: null,
        };
      });
    };

    setLeftTabs(tabs => redirectTabs(tabs, 'left'));
    setRightTabs(tabs => redirectTabs(tabs, 'right'));
  }, [invalidateFlatDirectories]);

  const driveCapacityRefreshInFlightRef = useRef(false);
  const driveCapacityRefreshQueuedRef = useRef(false);
  const driveCapacityRefreshIncludePortableRef = useRef(false);

  const refreshDriveCapacities = useCallback(async (options?: { includePortable?: boolean }) => {
    if (!isTauriDesktop()) return;
    if (options?.includePortable) {
      driveCapacityRefreshIncludePortableRef.current = true;
    }
    if (driveCapacityRefreshInFlightRef.current) {
      driveCapacityRefreshQueuedRef.current = true;
      return;
    }

    driveCapacityRefreshInFlightRef.current = true;
    try {
      do {
        driveCapacityRefreshQueuedRef.current = false;
        const includePortable = driveCapacityRefreshIncludePortableRef.current;
        driveCapacityRefreshIncludePortableRef.current = false;
        try {
          const current = drivesRef.current;
          if (!includePortable && current.length > 0) {
            const visibleDriveLetters = new Set<string>();
            for (const path of [
              leftTabsRef.current[activeLeftTabIndexRef.current]?.currentPath,
              rightTabsRef.current[activeRightTabIndexRef.current]?.currentPath,
            ]) {
              const match = path?.match(/^[a-zA-Z]:/);
              if (match) visibleDriveLetters.add(match[0].toUpperCase());
            }
            const lettersToQuery = Array.from(
              new Set(
                current
                  .filter(drive =>
                    drive.letter &&
                    ((drive.type !== 'network' && drive.type !== 'optical' && drive.type !== 'portable') ||
                      visibleDriveLetters.has(drive.letter.toUpperCase())),
                  )
                  .map(drive => drive.letter.toUpperCase()),
              ),
            );
            if (lettersToQuery.length > 0) {
              const capacities = await getNativeDriveCapacities(lettersToQuery);
              const capacityByLetter = new Map(capacities.map(entry => [entry.letter.toUpperCase(), entry]));
              let changed = false;
              const nextDrives = current.map(drive => {
                if (!drive.letter) return drive;
                const updated = capacityByLetter.get(drive.letter.toUpperCase());
                if (!updated) return drive;
                if (drive.totalBytes === updated.totalBytes && drive.usedBytes === updated.usedBytes) return drive;
                changed = true;
                return { ...drive, totalBytes: updated.totalBytes, usedBytes: updated.usedBytes };
              });
              if (changed) {
                drivesRef.current = nextDrives;
                setDrives(nextDrives);
              }
            }
          } else {
            const nextDrives = await listNativeDrives();
            const changed =
              current.length !== nextDrives.length ||
              nextDrives.some((drive, index) => {
                const previous = current[index];
                return (
                  !previous ||
                  previous.id !== drive.id ||
                  previous.letter !== drive.letter ||
                  previous.label !== drive.label ||
                  previous.totalBytes !== drive.totalBytes ||
                  previous.usedBytes !== drive.usedBytes ||
                  previous.type !== drive.type ||
                  previous.rootPath !== drive.rootPath
                );
              });
            if (changed) {
              drivesRef.current = nextDrives;
              setDrives(nextDrives);
            }
          }
        } catch {
          // Capacity refreshes are best-effort and must not surface noise or clear existing state.
        }
      } while (driveCapacityRefreshQueuedRef.current);
    } finally {
      driveCapacityRefreshInFlightRef.current = false;
    }
  }, []);

  const hasRunningTransfer = transferOperations.some(
    operation => operation.status === 'running' || operation.status === 'cancelling',
  );
  useEffect(() => {
    if (!isTauriDesktop()) return;
    const intervalMs = hasRunningTransfer ? 1500 : 3000;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshDriveCapacities();
      }
    }, intervalMs);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshDriveCapacities();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [hasRunningTransfer, refreshDriveCapacities]);

  const refreshSystemHome = useCallback(async (notifyDriveChanges = false): Promise<DriveInfo[]> => {
    if (!isTauriDesktop()) {
      setSystemHomeLoading(false);
      return [];
    }
    setSystemHomeLoading(true);
    if (notifyDriveChanges) suppressFolderErrorRef.current = true;
    try {
      const [nextDrives, nextLocations] = await Promise.all([
        listNativeDrives(),
        listNativeSystemLocations(),
      ]);
      const nextLetters = new Set(nextDrives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
      const previousLetters = knownDriveLettersRef.current;
      knownDriveLettersRef.current = nextLetters;
      const nextPortableDevices = new Map<string, string>();
      for (const drive of nextDrives) {
        if (drive.type === 'portable' && drive.rootPath) {
          nextPortableDevices.set(getPathKey(drive.rootPath), drive.label || drive.id);
        }
      }
      const previousPortableDevices = knownPortableDevicesRef.current;
      knownPortableDevicesRef.current = nextPortableDevices;
      if (notifyDriveChanges && previousLetters !== null && nextLetters.size > 0) {
        const currentLanguage = languageRef.current;
        const added = [...nextLetters].filter(letter => !previousLetters.has(letter)).map(letter => `${letter}:`);
        const removed = [...previousLetters].filter(letter => !nextLetters.has(letter)).map(letter => `${letter}:`);
        if (added.length > 0) {
          /* If a tab was inside one of the reconnected drives when it was
             removed, offer to return to that folder with one click. */
          for (const letter of added) {
            const key = letter.replace(/:$/, '');
            const remembered = reconnectPathsRef.current.get(key);
            if (remembered) {
              reconnectPathsRef.current.delete(key);
              showToast(
                t.core.driveConnected.replace('{letter}', letter),
                remembered.path,
                {
                  label: t.core.backToFolder,
                  run: () => {
                    void handleNavigateRef.current(remembered.path, remembered.pane, true);
                  },
                },
              );
              continue;
            }
            showToast(t.core.driveConnected.replace('{letter}', letter));
          }
        }
        if (removed.length > 0) {
          showToast(t.core.driveRemoved.replace('{letters}', removed.join(', ')));
        }
        if (previousPortableDevices !== null) {
          const addedPortable = [...nextPortableDevices.entries()].filter(([key]) => !previousPortableDevices.has(key));
          const removedPortable = [...previousPortableDevices.entries()].filter(([key]) => !nextPortableDevices.has(key));
          for (const [key, label] of addedPortable) {
            const remembered = reconnectPathsRef.current.get(key);
            if (remembered) {
              reconnectPathsRef.current.delete(key);
              showToast(
                t.core.deviceConnected.replace('{name}', label),
                remembered.path,
                {
                  label: t.core.backToFolder,
                  run: () => {
                    void handleNavigateRef.current(remembered.path, remembered.pane, true);
                  },
                },
              );
              continue;
            }
            showToast(t.core.deviceConnected.replace('{name}', label));
          }
          if (removedPortable.length > 0) {
            showToast(t.core.deviceDisconnected.replace('{name}', removedPortable.map(([, label]) => label).join(', ')));
          }
        }
      }
      drivesRef.current = nextDrives;
      setDrives(nextDrives);
      setSystemLocations(nextLocations);
      evictUnavailableDriveState(nextDrives, previousLetters === null);
      return nextDrives;
    } catch {
      setDrives([]);
      setSystemLocations([]);
      showToast(t.core.systemLocationsCouldNotLoad);
      return [];
    } finally {
      if (notifyDriveChanges) suppressFolderErrorRef.current = false;
      setSystemHomeLoading(false);
    }
  }, [evictUnavailableDriveState, language, showToast, t]);

  useEffect(() => {
    void refreshSystemHome();
  }, [refreshSystemHome]);

  const loadFlatDirectory = useCallback(async (path: string) => {
    if (!isTauriDesktop()) return;
    const key = getPathKey(path);
    if (flatInFlight.current.has(key)) return;
    flatInFlight.current.add(key);
    const version = flatVersions.current.get(key) ?? 0;
    const previousIds = new Set([
      ...(flatDirectoriesRef.current[key]?.entries?.map(item => item.id) ?? []),
      ...(staleFlatIds.current.get(key) ?? []),
    ]);
    const generation = nativeWorkspaceGeneration.current;
    setFlatDirectories(previous => ({
      ...previous,
      [key]: { nextOffset: 0, hasMore: false, loading: true },
    }));
    try {
      const listing = await listNativeFlatDirectory(path);
      if (generation !== nativeWorkspaceGeneration.current || version !== (flatVersions.current.get(key) ?? 0)) return;
      const newIds = new Set(listing.entries.map(item => item.id));
      staleFlatIds.current.delete(key);
      setAllFiles(previous => {
        const byId = new Map(previous.map(item => [item.id, item]));
        const retained = previous.filter(item => !newIds.has(item.id) && !previousIds.has(item.id));
        const updated = listing.entries.map(item => ({ ...byId.get(item.id), ...item }));
        return [...retained, ...updated];
      });
      setFlatDirectories(previous => ({
        ...previous,
        [key]: { entries: listing.entries, counts: listing.counts, skippedCount: listing.skippedCount, truncated: listing.truncated, nextOffset: listing.entries.length, hasMore: false, loading: false },
      }));
      const pending = [...flatSelectAllAfterLoad.current].filter(value => value.endsWith(`\u0000${key}`));
      const pendingSet = new Set(pending);
      for (const value of pending) flatSelectAllAfterLoad.current.delete(value);
      const reconcileSelection = (tabs: TabState[]) => tabs.map(tab => {
        if (!tab.flatView || getPathKey(tab.currentPath) !== key) return tab;
        if (pendingSet.has(`${tab.id}\u0000${key}`)) {
          const query = tab.filterQuery.trim().toLowerCase();
          const normalizedQuery = query.startsWith('*.') ? query.slice(2) : query.replace(/^\./, '');
          const selectedIds = listing.entries
            .filter(item => showHiddenFilesRef.current || !item.attributes?.includes('H'))
            .filter(item => !query || item.name.toLowerCase().includes(query)
              || item.path.toLowerCase().includes(query)
              || item.extension.toLowerCase().includes(normalizedQuery)
              || item.type.toLowerCase().includes(query))
            .map(item => item.id);
          return { ...tab, selectedIds, focusedId: selectedIds[0] ?? null };
        }
        const selectedIds = tab.selectedIds.filter(id => newIds.has(id));
        if (selectedIds.length === tab.selectedIds.length) return tab;
        const focusedId = tab.focusedId && selectedIds.includes(tab.focusedId) ? tab.focusedId : selectedIds[0] ?? null;
        return { ...tab, selectedIds, focusedId };
      });
      setLeftTabs(reconcileSelection);
      setRightTabs(reconcileSelection);
    } catch (error) {
      console.error('Flat directory scan failed:', path, error);
      for (const value of flatSelectAllAfterLoad.current) {
        if (value.endsWith(`\u0000${key}`)) flatSelectAllAfterLoad.current.delete(value);
      }
      if (generation === nativeWorkspaceGeneration.current && version === (flatVersions.current.get(key) ?? 0)) {
        setFlatDirectories(previous => ({
          ...previous,
          [key]: { nextOffset: 0, hasMore: false, loading: false, error: error instanceof Error ? error.message : String(error) },
        }));
      }
    } finally {
      flatInFlight.current.delete(key);
      if (generation !== nativeWorkspaceGeneration.current || version !== (flatVersions.current.get(key) ?? 0)) setFlatDirectories(previous => ({ ...previous }));
    }
  }, []);

  useEffect(() => {
    const visibleTabs = effectiveLayout === 'single'
      ? [activePane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex]]
      : [leftTabs[activeLeftTabIndex], rightTabs[activeRightTabIndex]];
    for (const tab of visibleTabs) {
      if (!tab?.flatView || !tab.currentPath || tab.currentPath.startsWith('::')) continue;
      const state = flatDirectories[getPathKey(tab.currentPath)];
      if (!state || (!state.entries && !state.loading && !state.error)) void loadFlatDirectory(tab.currentPath);
    }
  }, [effectiveLayout, activePane, leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, flatDirectories, loadFlatDirectory]);

  const recentItems = useMemo(() => recentEntries.map(toRecentFileItem), [recentEntries]);
  const filesById = useMemo(() => new Map([...allFiles, ...recycleBinItems, ...recentItems].map(file => [file.id, file])), [allFiles, recycleBinItems, recentItems]);

  // Get filtered & sorted files for a pane
  const getPaneDisplayFiles = useCallback((tabState: TabState) => {
    let items = tabState.currentPath === SYSTEM_HOME_PATH
      ? systemHomeItems
      : tabState.currentPath === RECYCLE_BIN_PATH
        ? recycleBinItems
        : tabState.currentPath === RECENT_PATH
          ? recentItems
          : tabState.flatView
          ? (flatDirectories[getPathKey(tabState.currentPath)]?.entries ?? []).map(item => filesById.get(item.id) ?? item)
          : childrenByParent.get(getPathKey(tabState.currentPath)) ?? [];

    if (!showHiddenFiles) {
      items = items.filter(item => !item.attributes?.includes('H') && (isTauriDesktop() || !item.name.startsWith('.')));
    }

    // Simple, predictable filtering. Advanced filters belong in the global search.
    if (tabState.filterQuery.trim()) {
      const q = tabState.filterQuery.trim().toLowerCase();
      const normalizedQuery = q.startsWith('*.') ? q.slice(2) : q.replace(/^\./, '');
      items = items.filter(i =>
        i.name.toLowerCase().includes(q) ||
        ((tabState.flatView || tabState.currentPath === SYSTEM_HOME_PATH) && i.path.toLowerCase().includes(q)) ||
        (normalizedQuery !== '' && i.extension.toLowerCase().includes(normalizedQuery)) ||
        i.type.toLowerCase().includes(q)
      );
    }

    if (tabState.currentPath === SYSTEM_HOME_PATH) {
      const commonFolders = items.filter(item => item.id.startsWith('system-location-'));
      const availableDrives = items
        .filter(item => item.id.startsWith('system-drive-'))
        .sort((a, b) => {
          const letterA = a.path.match(/^([A-Z]):\\/i)?.[1]?.toUpperCase() ?? '';
          const letterB = b.path.match(/^([A-Z]):\\/i)?.[1]?.toUpperCase() ?? '';
          if (letterA || letterB) {
            if (!letterA) return 1;
            if (!letterB) return -1;
            if (letterA === 'C') return letterB === 'C' ? 0 : -1;
            if (letterB === 'C') return 1;
            return letterA.localeCompare(letterB);
          }
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
      return [
        ...sortFiles(commonFolders, tabState.sortField, tabState.sortOrder),
        ...availableDrives,
      ];
    }
    return sortFiles(items, tabState.sortField, tabState.sortOrder);
  }, [childrenByParent, filesById, flatDirectories, recentItems, recycleBinItems, showHiddenFiles, systemHomeItems]);

  const leftDisplayTab = leftTabs[activeLeftTabIndex];
  const rightDisplayTab = rightTabs[activeRightTabIndex];
  const leftDisplayFiles = useMemo(() => getPaneDisplayFiles(leftDisplayTab), [
    getPaneDisplayFiles, leftDisplayTab.currentPath, leftDisplayTab.filterQuery, leftDisplayTab.sortField, leftDisplayTab.sortOrder, leftDisplayTab.flatView,
  ]);
  const rightDisplayFiles = useMemo(() => getPaneDisplayFiles(rightDisplayTab), [
    getPaneDisplayFiles, rightDisplayTab.currentPath, rightDisplayTab.filterQuery, rightDisplayTab.sortField, rightDisplayTab.sortOrder, rightDisplayTab.flatView,
  ]);
  // Current item for the Preview Pane
  const activeDisplayFiles = activePane === 'left' ? leftDisplayFiles : rightDisplayFiles;
  const selectedItemsForDelete = currentTab.selectedIds.flatMap(id => {
    const item = filesById.get(id);
    return item ? [item] : [];
  });
  const activeFolderItem = React.useMemo(() => {
    if (!currentTab.currentPath || currentTab.currentPath === SYSTEM_HOME_PATH || currentTab.currentPath === RECYCLE_BIN_PATH || currentTab.currentPath === RECENT_PATH || currentTab.currentPath === NETWORK_PATH) return null;
    const currentPathKey = getPathKey(currentTab.currentPath);
    return allFiles.find(item => item.isFolder && getPathKey(item.path) === currentPathKey) ?? null;
  }, [allFiles, currentTab.currentPath]);
  const previewItem = React.useMemo(() => {
    if (currentTab.selectedIds.length > 0) {
      const found = filesById.get(currentTab.selectedIds[0]);
      if (found) return found;
    }
    return activeFolderItem;
  }, [activeFolderItem, currentTab.selectedIds, filesById]);

  useEffect(() => {
    if (!previewItem || previewItem.isFolder || previewItem.contentPreview != null || !isTextPreviewableFile(previewItem)) {
      return;
    }

    let cancelled = false;
    const loadTextPreview = async () => {
      try {
        const fileHandle = previewItem.handle as (FileSystemFileHandle | undefined);
        if (fileHandle && 'getFile' in fileHandle) {
          const file = await fileHandle.getFile();
          if (file.size > MAX_TEXT_PREVIEW_BYTES) return;
          const content = await file.text();
          if (!cancelled) {
            setAllFiles(previous => previous.map(item =>
              item.id === previewItem.id
                ? { ...item, size: file.size, modifiedAtMs: file.lastModified || item.modifiedAtMs, contentPreview: content }
                : item
            ));
          }
          return;
        }

        if (isTauriDesktop()) {
          const content = await loadNativeTextPreview(previewItem.path);
          if (!cancelled) {
            setAllFiles(previous => previous.map(item =>
              item.id === previewItem.id ? { ...item, contentPreview: content } : item
            ));
          }
        }
      } catch {
        // The item can disappear or lose access after it was listed.
      }
    };

    void loadTextPreview();
    return () => { cancelled = true; };
  }, [previewItem?.id, previewItem?.path, previewItem?.handle, previewItem?.extension, previewItem?.type, previewItem?.isFolder, previewItem?.contentPreview]);

  // Navigation handlers
  const handleNavigate = useCallback(async (newPath: string, targetPane: 'left' | 'right' = activePane, forceRefresh = false, openInNewTab = false, historyIndexOverride?: number, literalPath = false, preserveFlatCache = false) => {
    // %VAR% paths must be resolved before any state is stored: children are
    // indexed by the canonical parent path, history and recents persist the
    // resolved location, and guards compare plain Windows paths.
    let expansionSource = newPath;
    if (!literalPath && expansionSource.includes('%') && isTauriDesktop()) {
      try {
        expansionSource = await expandNativeEnvironmentPath(expansionSource);
      } catch {
        // Keep the raw path; the native listing will report the real error.
      }
    }
    const targetPath = expansionSource === SYSTEM_HOME_PATH || expansionSource === RECYCLE_BIN_PATH || expansionSource === RECENT_PATH || expansionSource === NETWORK_PATH ? expansionSource : normalizeWindowsPath(expansionSource);
    const pathKey = getPathKey(targetPath);
    if (nativeOpeningWorkspace.current) return;
    const targetDriveLetter = getPathDriveLetter(targetPath);
    if (targetDriveLetter && drivesRef.current.length > 0) {
      const availableLetters = new Set(drivesRef.current.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
      if (!availableLetters.has(targetDriveLetter)) {
        evictUnavailableDriveState(drivesRef.current);
        return;
      }
    }
    const targetPortableRoot = getPortableDeviceRoot(targetPath);
    if (targetPortableRoot && drivesRef.current.length > 0) {
      const targetPortableKey = getPathKey(targetPortableRoot);
      const isPortableConnected = drivesRef.current.some(
        drive => drive.type === 'portable' && drive.rootPath && getPathKey(drive.rootPath) === targetPortableKey,
      );
      if (!isPortableConnected) {
        evictUnavailableDriveState(drivesRef.current);
        return;
      }
    }
    if (forceRefresh && !preserveFlatCache && targetPath !== SYSTEM_HOME_PATH && targetPath !== RECYCLE_BIN_PATH && targetPath !== RECENT_PATH && targetPath !== NETWORK_PATH) invalidateFlatDirectories([targetPath]);
    if (targetPath === SYSTEM_HOME_PATH || targetPath === NETWORK_PATH || isUncPath(targetPath) || isPortablePath(targetPath)) {
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
    }
    const targetTabs = targetPane === 'left' ? leftTabs : rightTabs;
    const targetTabIndex = targetPane === 'left' ? activeLeftTabIndex : activeRightTabIndex;
    const targetTab = targetTabs[targetTabIndex];
    let returnedFolderPath: string | null = null;
    const departingPath = targetTab?.currentPath;
    if (departingPath && departingPath !== SYSTEM_HOME_PATH && departingPath !== RECYCLE_BIN_PATH && departingPath !== RECENT_PATH && departingPath !== NETWORK_PATH && getPathKey(departingPath) !== pathKey) {
      if (targetPath === SYSTEM_HOME_PATH) {
        returnedFolderPath = systemHomeItems
          .filter(item => isSameOrDescendantPath(departingPath, item.path))
          .sort((left, right) => right.path.length - left.path.length)[0]?.path ?? null;
      } else {
        let childPath = departingPath;
        while (true) {
          const parentPath = getParentPath(childPath);
          if (getPathKey(parentPath) === getPathKey(childPath)) break;
          if (getPathKey(parentPath) === pathKey) {
            returnedFolderPath = childPath;
            break;
          }
          childPath = parentPath;
        }
      }
    }
    const returnedFolder = returnedFolderPath
      ? (targetPath === SYSTEM_HOME_PATH ? systemHomeItems : childrenByParent.get(pathKey) ?? [])
        .find(item => item.isFolder && getPathKey(item.path) === getPathKey(returnedFolderPath))
      : undefined;
    const systemWorkspace = systemHomeWorkspace.current || targetTab?.history.includes(SYSTEM_HOME_PATH) === true;
    const workspaceRoot = nativeRootPath.current;
    if (targetPath !== RECYCLE_BIN_PATH && targetPath !== RECENT_PATH && targetPath !== NETWORK_PATH && workspaceRoot && !systemWorkspace && !isSameOrDescendantPath(targetPath, workspaceRoot)) {
      showToast(t.core.openDriveOrFolderToChangeWorkspace);
      return;
    }

    const folderName = targetPath === SYSTEM_HOME_PATH
      ? t.sidebar.thisPc
      : targetPath === RECYCLE_BIN_PATH
        ? t.sidebar.recycleBinTitle
        : targetPath === RECENT_PATH
          ? t.sidebar.recentsTitle
          : targetPath === NETWORK_PATH
            ? t.sidebar.network
            : isUncServerRoot(targetPath)
              ? targetPath
              : targetPath.split(/\\|\//).filter(Boolean).pop() || targetPath;
    // View mode the pre-listing style resolution picked (saved style, media
    // name or known folder). The post-listing stage only refines it when the
    // user has not picked a different one meanwhile.
    let preListViewMode: ViewMode | undefined;
    if (openInNewTab) {
      const sourceTab = targetTab ?? createEmptyTab(`tab-source-${Date.now()}`);
      const rememberedStyle = getNavigationFolderStyle(sourceTab, folderStyleLocked, savedFolderStyles);
      const targetStyle = displayedStyleForPath(targetPath, rememberedStyle, savedFolderStyles, folderStyleLocked);
      preListViewMode = targetStyle.viewMode;
      const newHistory = getPathKey(sourceTab.currentPath) === pathKey
        ? sourceTab.history.slice()
        : [...sourceTab.history.slice(0, sourceTab.historyIndex + 1), targetPath].slice(-MAX_TAB_HISTORY_ENTRIES);
      const newTab: TabState = {
        ...sourceTab,
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        customTitle: undefined,
        tabColor: undefined,
        lockClose: false,
        currentPath: targetPath,
        title: folderName,
        history: newHistory.length > 0 ? newHistory : [targetPath],
        historyIndex: newHistory.length > 0 ? newHistory.length - 1 : 0,
        ...targetStyle,
        folderStyle: rememberedStyle,
        folderStyleOnEntry: rememberedStyle,
        filterQuery: '',
        // A new tab in a different folder starts without flat view, even when
        // the folder style lock is on.
        flatView: getPathKey(sourceTab.currentPath) === pathKey ? sourceTab.flatView : false,
        selectedIds: [],
        focusedId: null,
      };
      const insertIndex = newTabsNextToCurrent ? targetTabIndex + 1 : targetTabs.length;
      if (targetPane === 'left') {
        setLeftTabs(previous => {
          const next = [...previous];
          next.splice(Math.min(insertIndex, next.length), 0, newTab);
          return next;
        });
        setActiveLeftTabIndex(insertIndex);
      } else {
        setRightTabs(previous => {
          const next = [...previous];
          next.splice(Math.min(insertIndex, next.length), 0, newTab);
          return next;
        });
        setActiveRightTabIndex(insertIndex);
      }
    } else {
      const updateCurrentTab = () => updatePaneTab(targetPane, tab => {
        if (getPathKey(tab.currentPath) === pathKey && historyIndexOverride === undefined) {
          return forceRefresh ? tab : { ...tab, selectedIds: [], focusedId: null };
        }
        const newHistory = historyIndexOverride === undefined
          ? [...tab.history.slice(0, tab.historyIndex + 1), targetPath].slice(-MAX_TAB_HISTORY_ENTRIES)
          : tab.history;
        const rememberedStyle = getNavigationFolderStyle(tab, folderStyleLocked, savedFolderStyles);
        const targetStyle = displayedStyleForPath(targetPath, rememberedStyle, savedFolderStyles, folderStyleLocked);
        preListViewMode = targetStyle.viewMode;
        return {
          ...tab,
          currentPath: targetPath,
          title: folderName,
          history: newHistory,
          historyIndex: historyIndexOverride ?? newHistory.length - 1,
          ...targetStyle,
          folderStyle: rememberedStyle,
          folderStyleOnEntry: rememberedStyle,
          filterQuery: '',
          // Leaving the folder always drops flat view, even when the folder
          // style lock is on, so a recursive listing cannot follow you around.
          flatView: false,
          selectedIds: [],
          focusedId: null,
        };
      });
      updateCurrentTab();
      if (returnedFolder) {
        React.startTransition(() => {
          updatePaneTab(targetPane, tab => getPathKey(tab.currentPath) === pathKey
            ? { ...tab, selectedIds: [returnedFolder.id], focusedId: returnedFolder.id }
            : tab);
        });
      }
    }

    if (targetPath === SYSTEM_HOME_PATH) {
      if (forceRefresh) void refreshSystemHome();
      return;
    }
    if (targetPath === RECYCLE_BIN_PATH) {
      void refreshRecycleBinContents();
      return;
    }
    if (targetPath === RECENT_PATH) {
      // The listing is pure state (recentEntries); there is nothing to load.
      return;
    }
    if (targetPath === NETWORK_PATH) {
      networkLoaded.current = true;
      void refreshNetworkResources();
      return;
    }
    if (!workspaceRoot || (!systemWorkspace && !isSameOrDescendantPath(targetPath, workspaceRoot))) return;
    if (forceRefresh) void refreshDriveCapacities({ includePortable: isPortablePath(targetPath) });
    if (!forceRefresh && nativeLoadedDirectories.current.has(pathKey)) {
      if (isUncPath(targetPath)) rememberNetworkHost(targetPath);
      rememberRecentFolder(targetPath);
      return;
    }
    if (nativeInFlightDirectories.current.has(pathKey)) return;

    const generation = nativeWorkspaceGeneration.current;
    nativeInFlightDirectories.current.set(pathKey, generation);
    setNativeDirectories(previous => ({ ...previous, [pathKey]: { ...(previous[pathKey] || { nextOffset: 0, hasMore: false }), counts: previous[pathKey]?.counts, loading: true } }));
    try {
      const listing = await listNativeDirectory(targetPath);
      if (generation !== nativeWorkspaceGeneration.current) return;

      // The backend resolves aliases (8.3 short names, junctions, mapped
      // drives), so its root can differ from the spelling this navigation used.
      // Entries are grouped by canonical parent: a pane left on the alias would
      // show an empty folder. Adopt the canonical path before grouping.
      const canonical = canonicalListingPath(targetPath, listing.rootPath);
      const listingPath = canonical.path;
      const listingKey = canonical.key;
      if (canonical.changed) {
        updatePaneTab(targetPane, tab => getPathKey(tab.currentPath) === pathKey
          ? {
            ...tab,
            currentPath: listingPath,
            history: tab.history.map(historyPath => getPathKey(historyPath) === pathKey ? listingPath : historyPath),
          }
          : tab);
        // The loading entry and any pending selection were queued under the
        // requested spelling; move them to the canonical one.
        setNativeDirectories(previous => {
          if (!(pathKey in previous)) return previous;
          const next = { ...previous };
          delete next[pathKey];
          return next;
        });
        if (selectAllAfterLoad.current.delete(`${targetPane}:${pathKey}`)) {
          selectAllAfterLoad.current.add(`${targetPane}:${listingKey}`);
        }
        const pendingSelection = selectPathsAfterLoad.current.get(`${targetPane}:${pathKey}`);
        if (pendingSelection) {
          selectPathsAfterLoad.current.delete(`${targetPane}:${pathKey}`);
          selectPathsAfterLoad.current.set(`${targetPane}:${listingKey}`, pendingSelection);
        }
      }
      const newEntryPaths = new Set(listing.entries.map(item => getPathKey(item.path)));
      setAllFiles(previous => {
        const previousDirectChildren = previous.filter(item => getPathKey(getParentPath(item.path)) === listingKey);
        const preservedLaterPages = listing.hasMore
          ? previousDirectChildren.filter(item => !newEntryPaths.has(getPathKey(item.path)))
          : [];
        const vanishedRoots = listing.hasMore ? [] : previousDirectChildren
          .filter(item => !newEntryPaths.has(getPathKey(item.path)))
          .map(item => item.path);
        const retained = previous.filter(item =>
          getPathKey(getParentPath(item.path)) !== listingKey &&
          !vanishedRoots.some(root => isSameOrDescendantPath(item.path, root))
        );
        return [...retained, ...preservedLaterPages, ...listing.entries];
      });
      const returnedEntry = returnedFolderPath
        ? listing.entries.find(item => item.isFolder && getPathKey(item.path) === getPathKey(returnedFolderPath))
        : undefined;
      if (forceRefresh || (returnedEntry && !returnedFolder)) {
        const cachedIds = listing.hasMore
          ? allFiles.filter(item => getPathKey(getParentPath(item.path)) === listingKey).map(item => item.id)
          : [];
        const refreshedIds = new Set([...listing.entries.map(item => item.id), ...cachedIds]);
        updatePaneTab(targetPane, tab => {
          if (getPathKey(tab.currentPath) !== listingKey) return tab;
          const selectedIds = returnedEntry ? [returnedEntry.id] : tab.selectedIds.filter(id => refreshedIds.has(id));
          const focusedId = tab.focusedId && selectedIds.includes(tab.focusedId)
            ? tab.focusedId
            : selectedIds[0] || null;
          return { ...tab, selectedIds, focusedId };
        });
      }
      nativeLoadedDirectories.current.add(listingKey);
      if (isUncPath(listingPath)) rememberNetworkHost(listingPath);
      rememberRecentFolder(listingPath);
      setNativeDirectories(previous => ({
        ...previous,
        [listingKey]: {
          nextOffset: 'nextOffset' in listing && typeof listing.nextOffset === 'number'
            ? listing.nextOffset
            : listing.entries.length,
          hasMore: listing.hasMore,
          loading: false,
          counts: listing.counts,
        },
      }));

      // Second stage of the automatic default view (Files-style): once the real
      // listing is known, let Explorer's saved view (desktop.ini) or the folder
      // content refine the pre-listing guess. Never runs under the style lock,
      // for flat view tabs, or when the user already picked a view meanwhile.
      if (!folderStyleLockedRef.current && preListViewMode !== undefined) {
        const preListViewModeAtNav = preListViewMode;
        const autoViewMode = resolveAutoViewMode(listing.viewStateMode, listing.entries);
        if (autoViewMode) {
          updatePaneTab(targetPane, tab => {
            if (getPathKey(tab.currentPath) !== listingKey) return tab;
            if (tab.flatView || tab.viewMode !== preListViewModeAtNav) return tab;
            if (savedFolderStyleForPath(tab.currentPath, savedFolderStylesRef.current)) return tab;
            return setTabViewMode(tab, autoViewMode);
          });
        }
      }

      const pendingSelectionKey = `${targetPane}:${listingKey}`;
      if (selectAllAfterLoad.current.delete(pendingSelectionKey)) {
        updatePaneTab(targetPane, tab => {
          if (getPathKey(tab.currentPath) !== listingKey) return tab;
          const query = tab.filterQuery.trim() ? tab.filterQuery.toLowerCase() : '';
          const normalizedQuery = query.startsWith('*.') ? query.slice(2) : query.replace(/^\./, '');
          const selectedIds = listing.entries
            .filter(item => showHiddenFiles || (!item.attributes?.includes('H') && !item.name.startsWith('.')))
            .filter(item => !query || item.name.toLowerCase().includes(query)
              || item.extension.toLowerCase().includes(normalizedQuery)
              || item.type.toLowerCase().includes(query))
            .map(item => item.id);
          return { ...tab, selectedIds, focusedId: selectedIds[0] ?? null };
        });
      }

      /* A drop on the address bar asked for these paths to come back
         selected. The listing is the first moment their ids exist, so the
         request is consumed here rather than on a timer. */
      const pendingSelection = selectPathsAfterLoad.current.get(`${targetPane}:${listingKey}`);
      if (pendingSelection) {
        selectPathsAfterLoad.current.delete(`${targetPane}:${listingKey}`);
        const wantedIds = new Set(
          listing.entries
            .filter(item => pendingSelection.some(path => getPathKey(path) === getPathKey(item.path)))
            .map(item => item.id),
        );
        if (wantedIds.size > 0) {
          updatePaneTab(targetPane, tab => {
            if (getPathKey(tab.currentPath) !== listingKey) return tab;
            const selectedIds = Array.from(wantedIds);
            return { ...tab, selectedIds, focusedId: selectedIds[0] ?? null };
          });
        }
      }
    } catch (error) {
      selectAllAfterLoad.current.delete(`${targetPane}:${pathKey}`);
      selectPathsAfterLoad.current.delete(`${targetPane}:${pathKey}`);
      if (generation === nativeWorkspaceGeneration.current) {
        setNativeDirectories(previous => ({
          ...previous,
          [pathKey]: { ...(previous[pathKey] || { nextOffset: 0, hasMore: false }), loading: false },
        }));
        const authRequired = parseNetworkAuthRequiredError(error);
        if (authRequired.required) {
          if (!openInNewTab && targetTab && getPathKey(targetTab.currentPath) !== pathKey) {
            updatePaneTab(targetPane, tab => (tab.id === targetTab.id ? targetTab : tab));
          } else if (getPathKey(targetTab?.currentPath || '') === pathKey) {
            updatePaneTab(targetPane, tab => (
              getPathKey(tab.currentPath) === pathKey
                ? { ...tab, currentPath: NETWORK_PATH, title: t.sidebar.network }
                : tab
            ));
            networkLoaded.current = true;
            void refreshNetworkResources();
          }
          setPendingNetworkAuth({ path: targetPath, pane: targetPane, errorMessage: null });
          return;
        }
        /* A listing failure on a drive that is no longer present is the
           removal itself, not a real read error: refresh the drive list right
           away so the tab moves to This PC immediately even before the
           background watcher poll fires. */
        const targetDrive = getPathDriveLetter(targetPath);
        const failedPortableRoot = getPortableDeviceRoot(targetPath);
        const hasPortableRoot = (list: DriveInfo[], root: string) => (
          list.some(drive => drive.type === 'portable' && drive.rootPath && getPathKey(drive.rootPath) === getPathKey(root))
        );
        let driveGone = targetDrive
          ? !drivesRef.current.some(drive => normalizeDriveLetter(drive.letter) === targetDrive)
          : (failedPortableRoot && drivesRef.current.length > 0 ? !hasPortableRoot(drivesRef.current, failedPortableRoot) : false);
        if ((targetDrive || failedPortableRoot) && !driveGone) {
          const latestDrives = await refreshSystemHomeRef.current(true);
          driveGone = latestDrives.length > 0 && (
            targetDrive
              ? !latestDrives.some(drive => normalizeDriveLetter(drive.letter) === targetDrive)
              : !hasPortableRoot(latestDrives, failedPortableRoot!)
          );
        }
        if (driveGone) {
          evictUnavailableDriveState(drivesRef.current);
        } else if (!suppressFolderErrorRef.current) {
          showToast(t.core.folderCouldNotBeRead);
        }
      }
    } finally {
      if (nativeInFlightDirectories.current.get(pathKey) === generation) nativeInFlightDirectories.current.delete(pathKey);
    }
  }, [activePane, activeLeftTabIndex, activeRightTabIndex, allFiles, childrenByParent, systemHomeItems, leftTabs, rightTabs, updatePaneTab, language, refreshDriveCapacities, refreshSystemHome, refreshRecycleBinContents, refreshNetworkResources, showToast, t.sidebar.thisPc, t.sidebar.recycleBinTitle, t.sidebar.recentsTitle, t.sidebar.network, folderStyleLocked, savedFolderStyles, newTabsNextToCurrent, rememberNetworkHost, rememberRecentFolder, showHiddenFiles, invalidateFlatDirectories, evictUnavailableDriveState]);

  const handleLoadMoreDirectory = useCallback(async (targetPane: 'left' | 'right') => {
    const targetTab = targetPane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    if (!targetTab) return;
    const targetPath = targetTab.currentPath;
    if (!targetPath || targetTab.flatView) return;
    if (targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH || targetPath === NETWORK_PATH) return;
    const pathKey = getPathKey(targetPath);
    const current = nativeDirectories[pathKey];
    if (!current || !current.hasMore || current.loading) return;
    if (nativeLoadMoreDirectories.current.has(pathKey)) return;
    nativeLoadMoreDirectories.current.add(pathKey);
    const generation = nativeWorkspaceGeneration.current;
    const offset = current.nextOffset;
    setNativeDirectories(previous => {
      const latest = previous[pathKey];
      if (!latest) return previous;
      return { ...previous, [pathKey]: { ...latest, loading: true } };
    });
    try {
      const listing = await listNativeDirectory(targetPath, offset);
      if (generation !== nativeWorkspaceGeneration.current) return;
      if (!nativeLoadedDirectories.current.has(pathKey)) return;
      setAllFiles(previous => {
        const existingIds = new Set(
          previous
            .filter(item => getPathKey(getParentPath(item.path)) === pathKey)
            .map(item => item.id),
        );
        const additions = listing.entries.filter(item => !existingIds.has(item.id));
        return additions.length > 0 ? [...previous, ...additions] : previous;
      });
      setNativeDirectories(previous => {
        const latest = previous[pathKey];
        if (!latest) return previous;
        return {
          ...previous,
          [pathKey]: {
            nextOffset: listing.nextOffset,
            hasMore: listing.hasMore,
            loading: false,
            counts: listing.counts ?? latest.counts,
          },
        };
      });
    } catch {
      if (generation === nativeWorkspaceGeneration.current) {
        setNativeDirectories(previous => {
          const latest = previous[pathKey];
          if (!latest) return previous;
          return { ...previous, [pathKey]: { ...latest, loading: false } };
        });
        showToast(t.core.folderCouldNotBeRead);
      }
    } finally {
      nativeLoadMoreDirectories.current.delete(pathKey);
    }
  }, [activeLeftTabIndex, activeRightTabIndex, leftTabs, rightTabs, nativeDirectories, showToast, t.core.folderCouldNotBeRead]);

  const handleConnectNetworkHost = useCallback((rawInput: string, targetPane: 'left' | 'right' = activePane) => {
    const normalized = normalizeNetworkHostInput(rawInput);
    if (!normalized) {
      showToast(t.pane.networkInvalidHost);
      return;
    }
    rememberNetworkHost(normalized);
    systemHomeWorkspace.current = true;
    nativeRootPath.current = SYSTEM_HOME_PATH;
    void handleNavigate(normalized, targetPane, true);
  }, [activePane, handleNavigate, rememberNetworkHost, showToast, t.pane.networkInvalidHost]);

  const handleExportSavedNetworkHosts = useCallback(() => {
    const serialized = JSON.stringify(savedNetworkHostsRef.current, null, 2);
    void navigator.clipboard.writeText(serialized).then(() => {
      showToast(t.pane.networkExportHostsSuccess);
    }).catch(() => {
      showToast(t.sidebar.copyPathFailure);
    });
  }, [showToast, t.pane.networkExportHostsSuccess, t.sidebar.copyPathFailure]);

  const handleImportSavedNetworkHosts = useCallback((jsonText: string): boolean => {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      if (!Array.isArray(parsed)) {
        showToast(t.pane.networkImportHostsError);
        return false;
      }
      const imported: SavedNetworkHost[] = [];
      const seen = new Set<string>();
      for (const value of parsed) {
        if (typeof value === 'string') {
          const hostRoot = getUncHostRoot(value);
          if (!hostRoot) continue;
          const key = getPathKey(hostRoot);
          if (seen.has(key)) continue;
          seen.add(key);
          imported.push({ path: hostRoot });
        } else if (value && typeof value === 'object') {
          const candidate = value as Record<string, unknown>;
          if (typeof candidate.path !== 'string') continue;
          const hostRoot = getUncHostRoot(candidate.path);
          if (!hostRoot) continue;
          const key = getPathKey(hostRoot);
          if (seen.has(key)) continue;
          seen.add(key);
          const alias = typeof candidate.alias === 'string' && candidate.alias.trim()
            ? candidate.alias.trim().slice(0, 80)
            : undefined;
          const note = typeof candidate.note === 'string' && candidate.note.trim()
            ? candidate.note.trim().slice(0, 160)
            : undefined;
          const pinned = candidate.pinned === true ? true : undefined;
          imported.push({ path: hostRoot, alias, note, pinned });
        }
      }
      if (imported.length === 0) {
        showToast(t.pane.networkImportHostsError);
        return false;
      }
      setSavedNetworkHosts(previous => {
        const byKey = new Map<string, SavedNetworkHost>();
        for (const item of imported) {
          byKey.set(getPathKey(item.path), item);
        }
        for (const existing of previous) {
          const key = getPathKey(existing.path);
          if (!byKey.has(key)) {
            byKey.set(key, existing);
          }
        }
        return [...byKey.values()].slice(0, 50);
      });
      void runNetworkHostProbes(imported.map(item => item.path));
      showToast(t.pane.networkImportHostsSuccess.replace('{count}', String(imported.length)));
      return true;
    } catch {
      showToast(t.pane.networkImportHostsError);
      return false;
    }
  }, [runNetworkHostProbes, showToast, t.pane.networkImportHostsError, t.pane.networkImportHostsSuccess]);

  const handleRequestNetworkAuth = useCallback((path: string, targetPane: 'left' | 'right' = activePane) => {
    setPendingNetworkAuth({ path, pane: targetPane, errorMessage: null });
  }, [activePane]);

  const handleSubmitNetworkAuth = useCallback(async (values: {
    username: string;
    password: string;
    rememberCredentials: boolean;
  }) => {
    if (!pendingNetworkAuth || isNetworkAuthBusy) return;
    setIsNetworkAuthBusy(true);
    setPendingNetworkAuth(previous => (previous ? { ...previous, errorMessage: null } : null));
    try {
      await authenticateNativeNetworkResource(
        pendingNetworkAuth.path,
        values.username,
        values.password,
        values.rememberCredentials,
      );
      const targetPath = pendingNetworkAuth.path;
      const targetPane = pendingNetworkAuth.pane;
      rememberNetworkHost(targetPath);
      setPendingNetworkAuth(null);
      showToast(t.networkAuthModal.connectedToast.replace('{path}', targetPath));
      void refreshNetworkResources();
      void handleNavigate(targetPath, targetPane, true);
    } catch (error) {
      const parsed = parseNetworkAuthFailedError(error);
      const code = parsed.code;
      const errorMessage = code === 1219
        ? t.networkAuthModal.authFailedConflict
        : code === 5 || code === 1244
          ? t.networkAuthModal.authFailedAccessDenied
          : code === 1326 || code === 86 || code === 1312 || code === 1327 || code === 1328 || code === 1330 || code === 1331 || code === 1907 || code === 1909 || code === 2202
            ? t.networkAuthModal.authFailedLogon
            : t.networkAuthModal.authFailedGeneric.replace('{code}', code !== undefined ? String(code) : parsed.raw);
      setPendingNetworkAuth(previous => (previous ? { ...previous, errorMessage } : null));
    } finally {
      setIsNetworkAuthBusy(false);
    }
  }, [handleNavigate, isNetworkAuthBusy, pendingNetworkAuth, refreshNetworkResources, rememberNetworkHost, showToast, t.networkAuthModal.authFailedAccessDenied, t.networkAuthModal.authFailedConflict, t.networkAuthModal.authFailedGeneric, t.networkAuthModal.authFailedLogon, t.networkAuthModal.connectedToast]);

  const handleRequestMapNetworkDrive = useCallback((initialUncPath = '', targetPane: 'left' | 'right' = activePane) => {
    setPendingMapNetworkDrive({ initialPath: initialUncPath, pane: targetPane, errorMessage: null });
  }, [activePane]);

  const handleSubmitMapNetworkDrive = useCallback(async (values: {
    driveLetter: string;
    remotePath: string;
    reconnectAtSignIn: boolean;
    username?: string;
    password?: string;
    rememberCredentials?: boolean;
  }) => {
    if (!pendingMapNetworkDrive || isMapNetworkDriveBusy) return;
    setIsMapNetworkDriveBusy(true);
    setPendingMapNetworkDrive(previous => (previous ? { ...previous, errorMessage: null } : null));
    try {
      const mappedRootPath = await mapNativeNetworkDrive(values);
      const targetPane = pendingMapNetworkDrive.pane;
      rememberNetworkHost(values.remotePath);
      setPendingMapNetworkDrive(null);
      await refreshSystemHome(true);
      void refreshNetworkResources();
      showToast(
        t.mapNetworkDriveModal.mappedToast
          .replace('{drive}', values.driveLetter)
          .replace('{path}', values.remotePath),
      );
      void handleNavigate(mappedRootPath, targetPane, true);
    } catch (error) {
      const parsed = parseNetworkMapFailedError(error);
      const code = parsed.code;
      const errorMessage = code === 85 || code === 1202
        ? t.mapNetworkDriveModal.errorDriveInUse
        : code === 53 || code === 67 || code === 1203
          ? t.mapNetworkDriveModal.errorPathNotFound
          : code === 1219
            ? t.mapNetworkDriveModal.errorConflict
            : code === 5 || code === 86 || code === 1244 || code === 1326 || code === 1327 || code === 1330 || code === 1331 || code === 1909 || code === 2202
              ? t.mapNetworkDriveModal.errorAuthFailed
              : t.mapNetworkDriveModal.errorGeneric.replace('{code}', code !== undefined ? String(code) : parsed.raw);
      setPendingMapNetworkDrive(previous => (previous ? { ...previous, errorMessage } : null));
    } finally {
      setIsMapNetworkDriveBusy(false);
    }
  }, [handleNavigate, isMapNetworkDriveBusy, pendingMapNetworkDrive, refreshNetworkResources, refreshSystemHome, rememberNetworkHost, showToast, t.mapNetworkDriveModal.errorAuthFailed, t.mapNetworkDriveModal.errorConflict, t.mapNetworkDriveModal.errorDriveInUse, t.mapNetworkDriveModal.errorGeneric, t.mapNetworkDriveModal.errorPathNotFound, t.mapNetworkDriveModal.mappedToast]);

  const handleDisconnectNetworkDrive = useCallback(async (driveLetterInput: string) => {
    const normalized = normalizeDriveLetter(driveLetterInput);
    if (!normalized) return;
    try {
      await disconnectNativeNetworkDrive(normalized, false);
      const latestDrives = await refreshSystemHome(true);
      evictUnavailableDriveState(latestDrives);
      void refreshNetworkResources();
      showToast(t.mapNetworkDriveModal.disconnectedToast.replace('{drive}', normalized));
    } catch {
      showToast(t.mapNetworkDriveModal.disconnectFailedToast.replace('{drive}', normalized));
    }
  }, [evictUnavailableDriveState, refreshNetworkResources, refreshSystemHome, showToast, t.mapNetworkDriveModal.disconnectFailedToast, t.mapNetworkDriveModal.disconnectedToast]);

  const lastSessionReloadHandled = useRef(0);
  useEffect(() => {
    const explicitReload = sessionReloadToken !== lastSessionReloadHandled.current;
    if (explicitReload) lastSessionReloadHandled.current = sessionReloadToken;
    const restoreActiveFolder = (pane: WorkspacePaneId, tab: TabState | undefined) => {
      if (!tab?.currentPath) return;
      if (tab.currentPath === SYSTEM_HOME_PATH) {
        if (explicitReload) void refreshSystemHome();
        return;
      }
      if (tab.currentPath === RECYCLE_BIN_PATH) {
        if (explicitReload) void refreshRecycleBinContents();
        return;
      }
      if (tab.currentPath === RECENT_PATH) {
        // Pure state, no native listing to restore; re-navigating here would loop forever
        // because the virtual location never lands in the loaded-directories cache.
        return;
      }
      if (tab.currentPath === NETWORK_PATH) {
        if (explicitReload) void refreshNetworkResources();
        return;
      }
      const pathKey = getPathKey(tab.currentPath);
      if (nativeLoadedDirectories.current.has(pathKey) || nativeInFlightDirectories.current.has(pathKey)) return;
      void handleNavigate(tab.currentPath, pane, true);
    };
    restoreActiveFolder('left', leftTabs[activeLeftTabIndex]);
    restoreActiveFolder('right', rightTabs[activeRightTabIndex]);
  }, [sessionReloadToken, activeLeftTabIndex, activeRightTabIndex, leftTabs, rightTabs, handleNavigate, refreshSystemHome, refreshRecycleBinContents, refreshNetworkResources]);

  const isFileOperationBusyRef = useRef(isFileOperationBusy);
  isFileOperationBusyRef.current = isFileOperationBusy;
  const watchSuppressUntilRef = useRef<Map<string, number>>(new Map());
  const suppressWatchedDirectoryPaths = useCallback((paths: string[], durationMs = 600) => {
    const until = Date.now() + durationMs;
    for (const path of paths) {
      if (!path || path.startsWith('::')) continue;
      watchSuppressUntilRef.current.set(getPathKey(path), until);
    }
  }, []);

  const refreshChangedDirectories = useCallback(async (paths: string[], options?: { skipFlatInvalidation?: boolean }) => {
    suppressWatchedDirectoryPaths(paths);
    if (!options?.skipFlatInvalidation) {
      invalidateFlatDirectories(paths);
    }
    const affectedKeys = new Set(paths.filter(Boolean).map(getPathKey));
    for (const key of affectedKeys) nativeLoadedDirectories.current.delete(key);
    const visible = [
      { pane: 'left' as const, path: leftTabs[activeLeftTabIndex]?.currentPath },
      { pane: 'right' as const, path: rightTabs[activeRightTabIndex]?.currentPath },
    ];
    const refreshes = new Map<string, 'left' | 'right'>();
    for (const entry of visible) {
      if (entry.path && affectedKeys.has(getPathKey(entry.path)) && entry.path !== SYSTEM_HOME_PATH && entry.path !== RECYCLE_BIN_PATH) {
        refreshes.set(entry.pane + ':' + getPathKey(entry.path), entry.pane);
      }
    }
    const preserveFlatCache = Boolean(options?.skipFlatInvalidation);
    await Promise.all(Array.from(refreshes, ([key, pane]) => {
      const path = visible.find(entry => entry.pane + ':' + getPathKey(entry.path || '') === key)?.path;
      return path ? handleNavigate(path, pane, true, false, undefined, false, preserveFlatCache) : Promise.resolve();
    }));
    void refreshDriveCapacities({ includePortable: paths.some(isPortablePath) });
  }, [activeLeftTabIndex, activeRightTabIndex, handleNavigate, invalidateFlatDirectories, leftTabs, refreshDriveCapacities, rightTabs, suppressWatchedDirectoryPaths]);

  const focusRefreshSnapshot = useRef({
    layout: effectiveLayout,
    activePane,
    leftTabs,
    rightTabs,
    activeLeftTabIndex,
    activeRightTabIndex,
  });
  focusRefreshSnapshot.current = {
    layout: effectiveLayout,
    activePane,
    leftTabs,
    rightTabs,
    activeLeftTabIndex,
    activeRightTabIndex,
  };
  const refreshSystemHomeRef = useRef(refreshSystemHome);
  refreshSystemHomeRef.current = refreshSystemHome;

  const handleNavigateRef = useRef(handleNavigate);
  handleNavigateRef.current = handleNavigate;

  /* Windows folder launches pass the chosen folder as an argument.
     Opened in a new tab so the startup session
     (last folder, saved session) survives next to it; StrictMode's double
     mount would otherwise navigate twice. */
  const activePaneRef = useRef(activePane);
  activePaneRef.current = activePane;
  const openExternalFolder = useCallback((path: string) => {
    if (!systemHomeWorkspace.current && nativeRootPath.current && !isSameOrDescendantPath(path, nativeRootPath.current)) {
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
    }
    void handleNavigateRef.current(path, activePaneRef.current, true, true, undefined, true);
  }, []);

  const launchPathHandledRef = useRef(false);
  useEffect(() => {
    if (launchPathHandledRef.current) return;
    launchPathHandledRef.current = true;
    void fetchLaunchContext().then(context => {
      const target = getLaunchTargetPath(context);
      if (!target) return;
      openExternalFolder(target);
    });
  }, [openExternalFolder]);

  /* Drain after subscribing to catch both live requests and paths queued
     while the webview was still starting. */
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let draining = false;
    let requested = false;
    const drain = async () => {
      requested = true;
      if (draining) return;
      draining = true;
      try {
        while (!cancelled && requested) {
          requested = false;
          const paths = await invoke<string[]>('take_pending_open_paths');
          for (const path of paths) {
            openExternalFolder(path);
          }
        }
      } finally {
        draining = false;
      }
    };
    const requestDrain = () => void drain().catch(error => console.error('Could not open the Windows folder request', error));
    void listen('open-path', requestDrain).then(stop => {
      if (cancelled) {
        stop();
      } else {
        unlisten = stop;
        requestDrain();
      }
    }).catch(error => console.error('Could not listen for Windows folder requests', error));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [openExternalFolder]);

  const defaultNewTabPathRef = useRef(defaultNewTabPath);
  defaultNewTabPathRef.current = defaultNewTabPath;
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen('win-e-activated', () => {
      const behavior = readWinEOpenBehavior();
      if (behavior === 'new-tab-this-pc') {
        void handleNavigateRef.current(SYSTEM_HOME_PATH, activePaneRef.current, false, true);
      } else if (behavior === 'new-tab-default') {
        const target = defaultNewTabPathRef.current.trim() || SYSTEM_HOME_PATH;
        openExternalFolder(target);
      }
    }).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    }).catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [openExternalFolder]);

  /* USB drives, card readers and network volumes appear or disappear while the
     app runs: the backend polls active drives and emits this event, and the
     sidebar drive list, open tabs on removed volumes, cached listings, and the
     This PC view reconcile immediately. */
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen('drives-changed', () => {
      void refreshSystemHomeRef.current(true).then(nextDrives => {
        const connectedPortableRoots = new Set(
          nextDrives
            .filter(drive => drive.type === 'portable' && drive.rootPath)
            .map(drive => getPathKey(drive.rootPath!)),
        );
        if (connectedPortableRoots.size === 0) return;
        const activeTabs: Array<{ pane: 'left' | 'right'; tab: TabState | undefined }> = [
          { pane: 'left', tab: leftTabsRef.current[activeLeftTabIndexRef.current] },
          { pane: 'right', tab: rightTabsRef.current[activeRightTabIndexRef.current] },
        ];
        for (const { pane, tab } of activeTabs) {
          if (tab && isPortableDeviceRoot(tab.currentPath) && connectedPortableRoots.has(getPathKey(tab.currentPath))) {
            void handleNavigateRef.current(tab.currentPath, pane, true);
          }
        }
      });
    }).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    }).catch(() => {
      // Event listener unavailable outside Tauri
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  /* Whenever the drive list updates (startup, hot-unplug, or HMR), any tab
     still pointing at a missing volume is moved back to This PC and its cached
     entries are dropped. */
  useEffect(() => {
    if (!isTauriDesktop() || systemHomeLoading || drives.length === 0) return;
    if (knownDriveLettersRef.current === null) {
      knownDriveLettersRef.current = new Set(drives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
    }
    if (knownPortableDevicesRef.current === null) {
      knownPortableDevicesRef.current = new Map(
        drives
          .filter(drive => drive.type === 'portable' && drive.rootPath)
          .map(drive => [getPathKey(drive.rootPath!), drive.label || drive.id]),
      );
    }
    evictUnavailableDriveState(drives);
  }, [drives, systemHomeLoading, evictUnavailableDriveState]);

  useEffect(() => {
    if (!isTauriDesktop()) return;

    const refreshVisibleDirectories = () => {
      if (focusRefreshTimer.current !== null) window.clearTimeout(focusRefreshTimer.current);
      focusRefreshTimer.current = window.setTimeout(() => {
        focusRefreshTimer.current = null;
        const snapshot = focusRefreshSnapshot.current;
        const visiblePanes: Array<'left' | 'right'> = snapshot.layout === 'single'
          ? [snapshot.activePane]
          : ['left', 'right'];
        const refreshedPaths = new Set<string>();
        void refreshSystemHomeRef.current(true);

        for (const pane of visiblePanes) {
          const tab = pane === 'left'
            ? snapshot.leftTabs[snapshot.activeLeftTabIndex]
            : snapshot.rightTabs[snapshot.activeRightTabIndex];
          if (!tab?.currentPath || tab.currentPath === SYSTEM_HOME_PATH) continue;
          const pathKey = getPathKey(tab.currentPath);
          if (refreshedPaths.has(pathKey)) continue;
          refreshedPaths.add(pathKey);
          void handleNavigateRef.current(tab.currentPath, pane, true);
        }
      }, 250);
    };

    window.addEventListener('focus', refreshVisibleDirectories);
    return () => {
      window.removeEventListener('focus', refreshVisibleDirectories);
      if (focusRefreshTimer.current !== null) {
        window.clearTimeout(focusRefreshTimer.current);
        focusRefreshTimer.current = null;
      }
    };
  }, []);

  const leftWatchPath = leftTabs[activeLeftTabIndex]?.currentPath || '';
  const rightWatchPath = rightTabs[activeRightTabIndex]?.currentPath || '';
  const watchedDirectoryPathsKey = (
    effectiveLayout === 'single'
      ? [activePane === 'left' ? leftWatchPath : rightWatchPath]
      : [leftWatchPath, rightWatchPath]
  )
    .filter(path => path && !path.startsWith('::') && !isPortablePath(path) && !isUncServerRoot(path))
    .join('\0');

  useEffect(() => {
    if (!isTauriDesktop()) return;
    const paths = watchedDirectoryPathsKey ? watchedDirectoryPathsKey.split('\0') : [];
    void setNativeWatchedDirectories(paths).catch(() => {});
  }, [watchedDirectoryPathsKey]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    return () => {
      void setNativeWatchedDirectories([]).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<string[]>('watched-directories-changed', event => {
      const rawPaths = event.payload;
      if (!rawPaths?.length || isFileOperationBusyRef.current) return;
      const now = Date.now();
      for (const [key, until] of watchSuppressUntilRef.current) {
        if (until <= now) watchSuppressUntilRef.current.delete(key);
      }
      const changedPaths: string[] = [];
      const changedKeys = new Set<string>();
      for (const path of rawPaths) {
        if (!path) continue;
        const key = getPathKey(path);
        const suppressedUntil = watchSuppressUntilRef.current.get(key) ?? 0;
        if (suppressedUntil > now) continue;
        changedKeys.add(key);
        changedPaths.push(path);
      }
      if (changedKeys.size === 0) return;
      if (document.visibilityState !== 'visible') {
        for (const key of changedKeys) nativeLoadedDirectories.current.delete(key);
        invalidateFlatDirectories(changedPaths);
        return;
      }
      const snapshot = focusRefreshSnapshot.current;
      const visiblePanes: Array<'left' | 'right'> = snapshot.layout === 'single'
        ? [snapshot.activePane]
        : ['left', 'right'];
      const refreshedPaths = new Set<string>();
      for (const pane of visiblePanes) {
        const tab = pane === 'left'
          ? snapshot.leftTabs[snapshot.activeLeftTabIndex]
          : snapshot.rightTabs[snapshot.activeRightTabIndex];
        if (!tab?.currentPath || tab.currentPath.startsWith('::')) continue;
        const pathKey = getPathKey(tab.currentPath);
        if (!changedKeys.has(pathKey) || refreshedPaths.has(pathKey)) continue;
        refreshedPaths.add(pathKey);
        if (tab.flatView) {
          invalidateFlatDirectories([tab.currentPath]);
        } else {
          void handleNavigateRef.current(tab.currentPath, pane, true);
        }
      }
      void refreshDriveCapacities();
    }).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    }).catch(() => {
      // Event listener unavailable outside Tauri
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [invalidateFlatDirectories, refreshDriveCapacities]);

  const openWorkspaceRoot = useCallback((rootPath: string, rootName: string) => {
    const resetTabs = (tabs: TabState[]) => tabs.map(tab => {
      const rememberedStyle = getNavigationFolderStyle(tab, folderStyleLocked, savedFolderStyles);
      const targetStyle = displayedStyleForPath(rootPath, rememberedStyle, savedFolderStyles, folderStyleLocked);
      return {
        ...tab,
        title: rootName,
        currentPath: rootPath,
        history: [rootPath],
        historyIndex: 0,
        ...targetStyle,
        folderStyle: rememberedStyle,
        folderStyleOnEntry: rememberedStyle,
        filterQuery: '',
        flatView: false,
        selectedIds: [],
        focusedId: null,
      };
    });
    setLeftTabs(resetTabs);
    setRightTabs(resetTabs);
  }, [folderStyleLocked, savedFolderStyles]);

  const activateSystemHome = useCallback(() => {
    if (!isTauriDesktop()) return;

    systemHomeWorkspace.current = true;
    nativeRootPath.current = SYSTEM_HOME_PATH;
    nativeWorkspaceGeneration.current += 1;
    nativeOpeningWorkspace.current = false;
    nativeLoadedDirectories.current.clear();
    nativeInFlightDirectories.current.clear();
    nativeLoadMoreDirectories.current.clear();
    selectAllAfterLoad.current.clear();
    setNativeDirectories({});
    setAllFiles([]);
    setQuickAccess([]);
    openWorkspaceRoot(SYSTEM_HOME_PATH, t.sidebar.thisPc);
    void refreshSystemHome();
  }, [openWorkspaceRoot, refreshSystemHome, t.sidebar.thisPc]);

  const closeOnboarding = useCallback(() => {
    const replay = onboardingReplayRef.current;
    onboardingReplayRef.current = false;
    setIsOnboardingOpen(false);
    if (!replay) activateSystemHome();
  }, [activateSystemHome]);

  const handleNavigateBack = useCallback((targetPane: 'left' | 'right' = activePane) => {
    const tabs = targetPane === 'left' ? leftTabs : rightTabs;
    const activeIndex = targetPane === 'left' ? activeLeftTabIndex : activeRightTabIndex;
    const tab = tabs[activeIndex];
    if (!tab || tab.historyIndex <= 0) return;
    const nextIndex = tab.historyIndex - 1;
    // Reuse a loaded history entry. Explicit refreshes and file operations
    // already invalidate affected directory cache entries.
    void handleNavigate(tab.history[nextIndex], targetPane, false, false, nextIndex);
  }, [activePane, activeLeftTabIndex, activeRightTabIndex, leftTabs, rightTabs, handleNavigate]);

  const handleNavigateForward = useCallback((targetPane: 'left' | 'right' = activePane) => {
    const tabs = targetPane === 'left' ? leftTabs : rightTabs;
    const activeIndex = targetPane === 'left' ? activeLeftTabIndex : activeRightTabIndex;
    const tab = tabs[activeIndex];
    if (!tab || tab.historyIndex >= tab.history.length - 1) return;
    const nextIndex = tab.historyIndex + 1;
    void handleNavigate(tab.history[nextIndex], targetPane, false, false, nextIndex);
  }, [activePane, activeLeftTabIndex, activeRightTabIndex, leftTabs, rightTabs, handleNavigate]);

  const handleNavigateUp = useCallback((targetPane: 'left' | 'right' = activePane) => {
    const activeTabObj = targetPane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    if (activeTabObj.currentPath === RECYCLE_BIN_PATH || activeTabObj.currentPath === RECENT_PATH) {
      if (activeTabObj.historyIndex > 0) handleNavigateBack(targetPane);
      else if (systemHomeWorkspace.current) handleNavigate(SYSTEM_HOME_PATH, targetPane);
      return;
    }
    if (activeTabObj.currentPath === NETWORK_PATH) {
      if (systemHomeWorkspace.current || activeTabObj.history.includes(SYSTEM_HOME_PATH)) {
        void handleNavigate(SYSTEM_HOME_PATH, targetPane);
      } else if (activeTabObj.historyIndex > 0) {
        handleNavigateBack(targetPane);
      }
      return;
    }
    const currentPath = activeTabObj.currentPath === SYSTEM_HOME_PATH
      ? SYSTEM_HOME_PATH
      : normalizeWindowsPath(activeTabObj.currentPath);
    if (currentPath === SYSTEM_HOME_PATH) return;
    if (isUncServerRoot(currentPath)) {
      void handleNavigate(NETWORK_PATH, targetPane);
      return;
    }
    if (isWindowsDriveRoot(currentPath) || isPortableDeviceRoot(currentPath)) {
      if (systemHomeWorkspace.current || activeTabObj.history.includes(SYSTEM_HOME_PATH)) {
        handleNavigate(SYSTEM_HOME_PATH, targetPane);
      }
      return;
    }
    const parent = getParentPath(currentPath);
    if (parent && parent !== currentPath) {
      handleNavigate(parent, targetPane);
    }
  }, [leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, handleNavigate, handleNavigateBack]);

  // Helper to update lastAccessed timestamp for files across the filesystem
  const touchFileAccessed = useCallback((ids: string | string[], customDate?: string) => {
    const targetIds = Array.isArray(ids) ? ids : [ids];
    if (targetIds.length === 0) return;
    const now = customDate || new Date().toISOString();
    setAllFiles(prev =>
      prev.map(f => {
        if (targetIds.includes(f.id)) {
          return { ...f, lastAccessed: now };
        }
        return f;
      })
    );
  }, []);

  // Instant Search navigation and selection
  const handleNavigateToFile = useCallback((file: FileItem) => {
    const parentPath = getParentPath(file.path);
    handleNavigate(parentPath, activePane);
    setTimeout(() => {
      updateActiveTab(t => ({
        ...t,
        selectedIds: [file.id],
        focusedId: file.id,
      }));
    }, 50);
    touchFileAccessed(file.id);
    recordRecentFile(file);
    showToast(t.core.navigateTo.replace('{name}', file.name));
  }, [activePane, handleNavigate, updateActiveTab, touchFileAccessed, recordRecentFile, t.core.navigateTo]);

  const handlePreviewFileFromSearch = useCallback((file: FileItem) => {
    const parentPath = getParentPath(file.path);
    handleNavigate(parentPath, activePane);
    setTimeout(() => {
      updateActiveTab(t => ({
        ...t,
        selectedIds: [file.id],
        focusedId: file.id,
      }));
      setPreviewOpen(true);
    }, 50);
    touchFileAccessed(file.id);
    recordRecentFile(file);
    showToast(t.core.previewing.replace('{name}', file.name));
  }, [activePane, handleNavigate, updateActiveTab, touchFileAccessed, recordRecentFile, t.core.previewing]);

  // Tab management
  const handleAddTab = (pane: 'left' | 'right', sourceIndex?: number, trigger: NewTabTrigger = 'button') => {
    const sourceTabs = pane === 'left' ? leftTabs : rightTabs;
    const activeIndex = sourceIndex ?? (pane === 'left' ? activeLeftTabIndex : activeRightTabIndex);
    const currentActive = sourceTabs[activeIndex];
    if (!currentActive) return;
    const preference = trigger === 'double-click' ? doubleClickTabAction : newTabButtonAction;
    const baseStyle = getNavigationFolderStyle(currentActive, folderStyleLocked, savedFolderStyles);
    const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    let newTab: TabState;

    if (preference.mode === 'duplicate') {
      newTab = {
        ...currentActive,
        id: tabId,
        lockClose: false,
        history: [...currentActive.history],
        selectedIds: [],
        focusedId: null,
      };
    } else {
      const desktopFallbackPath = isTauriDesktop() ? SYSTEM_HOME_PATH : currentActive.currentPath;
      const newPath = preference.mode === 'current-folder'
        ? currentActive.currentPath
        : preference.mode === 'default-folder'
          ? defaultNewTabPath || desktopFallbackPath
          : preference.mode === 'home-folder'
            ? userHomePath || defaultNewTabPath || desktopFallbackPath
            : preference.mode === 'location'
              ? preference.path
              : '';
      if (preference.mode === 'location' && !newPath.trim()) {
        showToast(t.settings.newTabLocationRequired);
        return;
      }
      if (!newPath) {
        newTab = {
          ...createEmptyTab(tabId, baseStyle.viewMode, baseStyle.sortField, baseStyle.sortOrder),
          groupBy: baseStyle.groupBy,
          folderStyle: baseStyle,
          folderStyleOnEntry: baseStyle,
        };
      } else {
        const newStyle = displayedStyleForPath(newPath, baseStyle, savedFolderStyles, folderStyleLocked);
        newTab = {
          ...currentActive,
          id: tabId,
          customTitle: undefined,
          tabColor: undefined,
          lockClose: false,
          title: newPath === SYSTEM_HOME_PATH
            ? t.sidebar.thisPc
            : newPath === RECYCLE_BIN_PATH
              ? t.sidebar.recycleBinTitle
              : newPath === RECENT_PATH
                ? t.sidebar.recentsTitle
                : newPath === NETWORK_PATH
                  ? t.sidebar.network
                  : isUncServerRoot(newPath)
                    ? newPath
                    : newPath.split(/\\|\//).filter(Boolean).pop() || newPath,
          currentPath: newPath,
          history: [newPath],
          historyIndex: 0,
          ...newStyle,
          folderStyle: baseStyle,
          folderStyleOnEntry: baseStyle,
          filterQuery: '',
          flatView: false,
          selectedIds: [],
          focusedId: null,
        };
      }
    }
    const insertIndex = newTabsNextToCurrent ? activeIndex + 1 : sourceTabs.length;
    if (pane === 'left') {
      setLeftTabs(prev => {
        const next = [...prev];
        next.splice(Math.min(insertIndex, next.length), 0, newTab);
        return next;
      });
      setActiveLeftTabIndex(insertIndex);
    } else {
      setRightTabs(prev => {
        const next = [...prev];
        next.splice(Math.min(insertIndex, next.length), 0, newTab);
        return next;
      });
      setActiveRightTabIndex(insertIndex);
    }
  };

  const closeTabIndices = (pane: WorkspacePaneId, indices: number[]) => {
    const sourceTabs = pane === 'left' ? leftTabs : rightTabs;
    const requested = new Set(indices);
    const closable = sourceTabs.flatMap((tab, index) => requested.has(index) && !tab.lockClose ? [index] : []);
    if (closable.length === 0 || sourceTabs.length <= 1) return;
    if (closable.length === sourceTabs.length) closable.pop();
    const closing = new Set(closable);
    const removed = sourceTabs.flatMap((tab, index) => closing.has(index) ? [{ pane, tab, index }] : []);
    const newTabs = sourceTabs.filter((_, index) => !closing.has(index));
    const oldActiveIndex = pane === 'left' ? activeLeftTabIndex : activeRightTabIndex;
    const oldActiveId = sourceTabs[oldActiveIndex]?.id;
    const retainedActiveIndex = newTabs.findIndex(tab => tab.id === oldActiveId);
    const nextActiveIndex = retainedActiveIndex >= 0 ? retainedActiveIndex : Math.min(oldActiveIndex, newTabs.length - 1);
    setClosedTabs(previous => [...previous, ...removed].slice(-20));
    if (pane === 'left') {
      setLeftTabs(newTabs);
      setActiveLeftTabIndex(nextActiveIndex);
    } else {
      setRightTabs(newTabs);
      setActiveRightTabIndex(nextActiveIndex);
    }
  };

  const handleCloseTab = (pane: WorkspacePaneId, indexToClose: number) => closeTabIndices(pane, [indexToClose]);

  const canOpenTabParent = (tab: TabState) => {
    if (!tab.currentPath || tab.currentPath === SYSTEM_HOME_PATH || tab.currentPath === RECYCLE_BIN_PATH) return false;
    const parent = getParentPath(tab.currentPath);
    if (!parent || getPathKey(parent) === getPathKey(tab.currentPath)) return false;
    const workspaceRoot = nativeRootPath.current;
    return !workspaceRoot || systemHomeWorkspace.current || isSameOrDescendantPath(parent, workspaceRoot);
  };

  const reopenClosedTab = () => {
    const closed = closedTabs.at(-1);
    if (closed) {
      const targetTabs = closed.pane === 'left' ? leftTabs : rightTabs;
      const setTargetTabs = closed.pane === 'left' ? setLeftTabs : setRightTabs;
      const setTargetIndex = closed.pane === 'left' ? setActiveLeftTabIndex : setActiveRightTabIndex;
      const insertIndex = Math.min(closed.index, targetTabs.length);
      setTargetTabs(previous => {
        const next = [...previous];
        next.splice(Math.min(insertIndex, next.length), 0, { ...closed.tab, id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}` });
        return next;
      });
      setTargetIndex(insertIndex);
      setActivePane(closed.pane);
      setClosedTabs(previous => previous.slice(0, -1));
    }
  };

  const handleTabMenuAction = (action: TabMenuAction, value?: string) => {
    if (!tabMenuTarget) return;
    const { pane, tabId } = tabMenuTarget;
    const sourceTabs = pane === 'left' ? leftTabs : rightTabs;
    const index = sourceTabs.findIndex(tab => tab.id === tabId);
    if (index < 0) return;
    const tab = sourceTabs[index];
    const setSourceTabs = pane === 'left' ? setLeftTabs : setRightTabs;
    const insertCopy = (targetPane: WorkspacePaneId, copiedTab: TabState, afterIndex: number, forceRight = false) => {
      const targetTabs = targetPane === 'left' ? leftTabs : rightTabs;
      const setTargetTabs = targetPane === 'left' ? setLeftTabs : setRightTabs;
      const setTargetIndex = targetPane === 'left' ? setActiveLeftTabIndex : setActiveRightTabIndex;
      const insertIndex = forceRight || newTabsNextToCurrent ? afterIndex + 1 : targetTabs.length;
      setTargetTabs(previous => {
        const next = [...previous];
        next.splice(Math.min(insertIndex, next.length), 0, copiedTab);
        return next;
      });
      setTargetIndex(insertIndex);
      setActivePane(targetPane);
    };
    if (action === 'new') {
      handleAddTab(pane, index);
      setActivePane(pane);
    } else if (action === 'duplicate' || action === 'duplicateRight' || action === 'duplicateOpposite') {
      const targetPane = action === 'duplicateOpposite' ? (pane === 'left' ? 'right' : 'left') : pane;
      const targetIndex = action === 'duplicateOpposite' ? (targetPane === 'left' ? activeLeftTabIndex : activeRightTabIndex) : index;
      insertCopy(targetPane, {
        ...tab,
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        lockClose: false,
        history: [...tab.history],
        selectedIds: [],
        focusedId: null,
      }, targetIndex, action === 'duplicateRight');
      if (action === 'duplicateOpposite' && layout === 'single') setLayout('dual-vertical');
    } else if (action === 'parent') {
      const parent = getParentPath(tab.currentPath);
      if (canOpenTabParent(tab)) {
        const rememberedStyle = getNavigationFolderStyle(tab, folderStyleLocked, savedFolderStyles);
        const targetStyle = displayedStyleForPath(parent, rememberedStyle, savedFolderStyles, folderStyleLocked);
        insertCopy(pane, {
          ...tab,
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          title: parent.split(/\\|\//).filter(Boolean).pop() || parent,
          customTitle: undefined,
          tabColor: undefined,
          lockClose: false,
          currentPath: parent,
          history: [parent],
          historyIndex: 0,
          ...targetStyle,
          folderStyle: rememberedStyle,
          folderStyleOnEntry: rememberedStyle,
          filterQuery: '',
          flatView: false,
          selectedIds: [],
          focusedId: null,
        }, index);
      }
    } else if (action === 'reopen') {
      reopenClosedTab();
    } else if (action === 'rename') {
      setSourceTabs(previous => previous.map(item => item.id === tabId ? { ...item, customTitle: value?.trim() || undefined } : item));
    } else if (action === 'color') {
      setSourceTabs(previous => previous.map(item => item.id === tabId ? { ...item, tabColor: value || undefined } : item));
    } else if (action === 'lock') {
      setSourceTabs(previous => previous.map(item => item.id === tabId ? { ...item, lockClose: !item.lockClose } : item));
    } else if (action === 'close') {
      handleCloseTab(pane, index);
    } else if (action === 'closeLeft') {
      closeTabIndices(pane, sourceTabs.flatMap((_, candidate) => candidate < index ? [candidate] : []));
    } else if (action === 'closeRight') {
      closeTabIndices(pane, sourceTabs.flatMap((_, candidate) => candidate > index ? [candidate] : []));
    } else if (action === 'closeOthers') {
      closeTabIndices(pane, sourceTabs.flatMap((_, candidate) => candidate !== index ? [candidate] : []));
    } else if (action === 'top' || action === 'bottom' || action === 'left' || action === 'right') {
      setTabStripPosition(action);
    } else if (action === 'settings') {
      setFocusTabSettingsRequest(previous => previous + 1);
      setIsSettingsOpen(true);
    }
    setTabMenuTarget(null);
  };

  const handleTabStripMenuAction = (action: TabStripMenuAction) => {
    if (!tabStripMenuTarget) return;
    if (action === 'new') {
      handleAddTab(tabStripMenuTarget.pane);
      setActivePane(tabStripMenuTarget.pane);
    } else if (action === 'reopen') {
      reopenClosedTab();
    } else if (action === 'toggleNewButton') {
      setShowNewTabButton(value => !value);
    } else if (action === 'toggleDoubleClick') {
      setDoubleClickTabBar(value => !value);
    } else if (action === 'top' || action === 'bottom' || action === 'left' || action === 'right') {
      setTabStripPosition(action);
    } else if (action === 'settings') {
      setFocusTabSettingsRequest(previous => previous + 1);
      setIsSettingsOpen(true);
    }
    setTabStripMenuTarget(null);
  };

  // Selection handler
  const handleSelectItems = (pane: 'left' | 'right', ids: string[], isAdditive = false, isRange = false, replaceExactly = false, focusedId?: string) => {
    setActivePane(pane);
    updatePaneTab(pane, tab => {
      let newSelection = [...tab.selectedIds];

      if (replaceExactly) {
        newSelection = [...new Set(ids)];
      } else if (isRange && tab.selectedIds.length > 0) {
        const displayList = pane === 'left' ? leftDisplayFiles : rightDisplayFiles;
        const lastSelectedId = tab.selectedIds[tab.selectedIds.length - 1];
        const lastIdx = displayList.findIndex(f => f.id === lastSelectedId);
        const currentIdx = displayList.findIndex(f => f.id === ids[0]);

        if (lastIdx !== -1 && currentIdx !== -1) {
          const start = Math.min(lastIdx, currentIdx);
          const end = Math.max(lastIdx, currentIdx);
          newSelection = displayList.slice(start, end + 1).map(f => f.id);
        }
      } else if (isAdditive) {
        ids.forEach(id => {
          if (newSelection.includes(id)) {
            newSelection = newSelection.filter(x => x !== id);
          } else {
            newSelection.push(id);
          }
        });
      } else {
        const clickedId = ids[0];
        if (clickedId && tab.selectedIds.includes(clickedId)) {
          newSelection = tab.selectedIds.length === 1 ? [] : [clickedId];
        } else {
          newSelection = ids;
        }
      }

      return {
        ...tab,
        selectedIds: newSelection,
        focusedId: focusedId && newSelection.includes(focusedId) ? focusedId : ids[0] && newSelection.includes(ids[0]) ? ids[0] : newSelection[0] || null,
      };
    });
  };

  const handleSelectAllVisible = () => {
    const pathKey = getPathKey(currentTab.currentPath);
    if (currentTab.flatView && !currentTab.currentPath.startsWith('::') && !flatDirectories[pathKey]?.entries) flatSelectAllAfterLoad.current.add(`${currentTab.id}\u0000${pathKey}`);
    else if (!currentTab.flatView && nativeDirectories[pathKey]?.loading) selectAllAfterLoad.current.add(`${activePane}:${pathKey}`);
    const visibleIds = activeDisplayFiles.map(file => file.id);
    updateActiveTab(tab => ({ ...tab, selectedIds: visibleIds, focusedId: visibleIds[0] || null }));
  };

  const handleSelectCurrentFolderItemsByType = (isFolder: boolean) => {
    const matchingIds = activeDisplayFiles.filter(file => file.isFolder === isFolder).map(file => file.id);
    updateActiveTab(tab => ({ ...tab, selectedIds: matchingIds, focusedId: matchingIds[0] || null }));
  };

  const handleUnselectAll = () => {
    updateActiveTab(tab => ({ ...tab, selectedIds: [], focusedId: null }));
  };

  const handleInvertVisibleSelection = () => {
    const visibleIds = new Set(activeDisplayFiles.map(file => file.id));
    updateActiveTab(tab => {
      const selected = new Set(tab.selectedIds);
      const preservedIds = tab.selectedIds.filter(id => !visibleIds.has(id));
      const invertedVisibleIds = activeDisplayFiles.filter(file => !selected.has(file.id)).map(file => file.id);
      return {
        ...tab,
        selectedIds: [...preservedIds, ...invertedVisibleIds],
        focusedId: invertedVisibleIds[0] || preservedIds[0] || null,
      };
    });
  };

  // Double click on file/folder
  const handleItemDoubleClick = (item: FileItem, pane: 'left' | 'right') => {
    if (item.recycleBinId) {
      void handleRestoreRecycleBinItems([item]);
      return;
    }
    if (item.isFolder) {
      handleNavigate(item.path, pane);
    } else {
      touchFileAccessed(item.id);
      recordRecentFile(item);
      /* Opening a file must not force the properties/preview panel open: it only
         refreshes the panel content when the user already has it visible. */
      if (previewOpen) {
        setPreviewOpen(true);
      }
      if (isTauriDesktop()) {
        void openNativeFileWithDefaultApp(item.path).catch(() => showToast(t.core.fileOpenFailed));
        return;
      }
      showToast(t.core.viewing.replace('{name}', item.name));
    }
  };

  /* The address bar accepts a folder to navigate to and also an absolute file
     path. Typing or pasting a file there used to send it through navigation,
     which answered "The selected location is not a folder". A file now opens
     with its Windows default app, and when no app claims it the same
     association prompt Windows would show appears. */
  const handleAddressBarNavigate = useCallback(async (typedPath: string, pane: 'left' | 'right') => {
    const trimmed = typedPath.trim();
    if (!trimmed) return;
    /* Environment tokens and virtual locations resolve before the check, which
       keeps `%USERPROFILE%\report.pdf` working like the plain path. */
    if (trimmed.includes('%') && isTauriDesktop()) {
      try {
        const expanded = await expandNativeEnvironmentPath(trimmed);
        if (expanded) return handleAddressBarNavigate(expanded, pane);
      } catch {
        // Fall through with the raw text; the native side reports the real error.
      }
    }
    if (!isTauriDesktop()) {
      // Browser inspection mode: there is no filesystem, so only folders navigate.
      void handleNavigate(trimmed, pane);
      return;
    }
    try {
      const target = await describeNativeAddressTarget(trimmed);
      if (target.kind === 'file') {
        await openNativeFileWithDefaultApp(target.resolvedPath);
        return;
      }
      if (target.kind === 'other') {
        showToast(t.core.addressNotFolderOrFile);
        return;
      }
      void handleNavigate(trimmed, pane);
    } catch (error) {
      /* A path that does not exist, or cannot be inspected, is still offered to
         navigation: it produces the folder error message the user already
         knows, and a mistyped folder keeps behaving like before. */
      const message = String(error);
      if (/cannot inspect the address/i.test(message)) {
        showToast(t.core.addressNotFound);
        return;
      }
      void handleNavigate(trimmed, pane);
    }
  }, [handleNavigate, showToast, t.core.addressNotFolderOrFile, t.core.addressNotFound]);

  const updateTransferOperation = useCallback((jobId: string, update: (operation: TransferOperationView) => TransferOperationView) => {    const current = transferOperationsRef.current;
    const index = current.findIndex(operation => operation.jobId === jobId);
    if (index < 0) return;
    const updated = update(current[index]);
    if (updated.status === 'completed' && current[index].status !== 'completed') {
      setUnreviewedCompletedCount(count => count + 1);
    }
    if (updated.status === 'failed' && current[index].status !== 'failed') {
      setUnreviewedFailedCount(count => count + 1);
    }
    const next = current.slice();
    next[index] = updated;
    transferOperationsRef.current = next;
    setTransferOperations(next);
  }, []);

  const recordTransferOperation = useCallback((entry: {
    kind: TransferKind;
    sourcePaths: string[];
    targetPath: string;
    status: TransferStatus;
    startedAt: number;
    finishedAt?: number | null;
    itemsCompleted?: number;
    totalItems?: number;
    totalBytes?: number;
    archiveName?: string;
    resultPath?: string;
    completedPaths?: string[];
    failures?: Array<{ path: string; error: string }>;
    error?: string;
  }) => {
    const jobId = createOperationId(entry.kind);
    const operation: TransferOperationView = {
      jobId,
      kind: entry.kind,
      phase: 'copying',
      currentItem: entry.sourcePaths[0] ?? '',
      bytesCopied: entry.totalBytes ?? 0,
      totalBytes: entry.totalBytes ?? 0,
      currentFileBytes: 0,
      currentFileTotal: 0,
      itemsCompleted: entry.itemsCompleted ?? entry.sourcePaths.length,
      totalItems: entry.totalItems ?? entry.sourcePaths.length,
      sourcePaths: entry.sourcePaths,
      targetPath: entry.targetPath,
      status: entry.status,
      startedAt: entry.startedAt,
      finishedAt: entry.finishedAt !== undefined ? entry.finishedAt : (entry.status === 'running' ? null : Date.now()),
      archiveName: entry.archiveName,
      resultPath: entry.resultPath,
      completedPaths: entry.completedPaths,
      failures: entry.failures,
      error: entry.error,
    };
    if (entry.status === 'completed') {
      setUnreviewedCompletedCount(count => count + 1);
    }
    if (entry.status === 'failed') {
      setUnreviewedFailedCount(count => count + 1);
    }
    const next = [...transferOperationsRef.current, operation];
    transferOperationsRef.current = next;
    setTransferOperations(next);
    return jobId;
  }, []);

  const clearTransferHistory = useCallback(() => {
    const next = transferOperationsRef.current.filter(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status));
    transferOperationsRef.current = next;
    setTransferOperations(next);
    /* Clearing the history is also a review: the badges have nothing left to point at. */
    setUnreviewedCompletedCount(0);
    setUnreviewedFailedCount(0);
  }, []);

  const transferCompletionActionsRef = useRef({ refreshChangedDirectories, updateFlatDirectoriesForTransferCompletion, updatePaneTab, showToast, t, leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, pushUndoAction, updateUndoAction, removeUndoAction });
  transferCompletionActionsRef.current = { refreshChangedDirectories, updateFlatDirectoriesForTransferCompletion, updatePaneTab, showToast, t, leftTabs, rightTabs, activeLeftTabIndex, activeRightTabIndex, pushUndoAction, updateUndoAction, removeUndoAction };

  useEffect(() => {
    if (!isTauriDesktop()) {
      setTransferEventsReady(true);
      return;
    }
    let cancelled = false;
    let unlistenProgress: (() => void) | undefined;
    let unlistenFinished: (() => void) | undefined;
    const setupListeners = async () => {
      const [stopProgress, stopFinished] = await Promise.all([
        listen<NativeTransferProgress>('transfer-operation-progress', event => {
          updateTransferOperation(event.payload.jobId, operation => ({ ...operation, ...event.payload }));
        }),
        listen<NativeTransferFinished>('transfer-operation-finished', event => {
          const operation = transferOperationsRef.current.find(item => item.jobId === event.payload.jobId);
          if (!operation) return;
          void (async () => {
            const result = event.payload.result;
            const passwordFailure = result.failures[0]?.error;
            if (operation.kind === 'extract' && (passwordFailure === 'ARCHIVE_PASSWORD_REQUIRED' || passwordFailure === 'ARCHIVE_INVALID_PASSWORD')) {
              archivePasswordsRef.current.delete(operation.jobId);
              const actions = transferCompletionActionsRef.current;
              updateTransferOperation(operation.jobId, current => ({
                ...current,
                status: 'awaiting-password',
                error: passwordFailure === 'ARCHIVE_INVALID_PASSWORD' ? actions.t.core.archivePasswordIncorrect : undefined,
              }));
              if (activeTransferIdRef.current === operation.jobId) activeTransferIdRef.current = null;
              return;
            }
            archivePasswordsRef.current.delete(operation.jobId);
            const actions = transferCompletionActionsRef.current;
            const changedDirectories = [operation.targetPath];
            if (operation.kind === 'move') changedDirectories.push(...operation.sourcePaths.map(getParentPath));
            try {
              const skipFlatInvalidation = await actions.updateFlatDirectoriesForTransferCompletion(operation, result);
              await actions.refreshChangedDirectories(changedDirectories, { skipFlatInvalidation });
            } catch (error) {
              actions.showToast(actions.t.core.operationFailedWithReason.replace('{reason}', String(error)));
            }
            if (result.completedPaths.length > 0 && operation.selectionPane && operation.kind !== 'extract') {
              const paneTabs = operation.selectionPane === 'left' ? actions.leftTabs : actions.rightTabs;
              const activeIndex = operation.selectionPane === 'left' ? actions.activeLeftTabIndex : actions.activeRightTabIndex;
              if (getPathKey(paneTabs[activeIndex]?.currentPath || '') === getPathKey(operation.targetPath)) {
                const pastedIds = result.completedPaths.map(path => 'native-' + encodeURIComponent(path.toLowerCase()));
                actions.updatePaneTab(operation.selectionPane, tab => ({ ...tab, selectedIds: pastedIds, focusedId: pastedIds[0] }));
              }
            } else if (operation.kind === 'move' && operation.sourcePane && !operation.clipboardSequence) {
              const paneTabs = operation.sourcePane === 'left' ? actions.leftTabs : actions.rightTabs;
              const activeIndex = operation.sourcePane === 'left' ? actions.activeLeftTabIndex : actions.activeRightTabIndex;
              const sourceParent = operation.sourcePaths[0] ? getParentPath(operation.sourcePaths[0]) : '';
              if (getPathKey(paneTabs[activeIndex]?.currentPath || '') === getPathKey(sourceParent)) {
                actions.updatePaneTab(operation.sourcePane, tab => ({ ...tab, selectedIds: [], focusedId: null }));
              }
            }
            if (operation.clipboardSequence && result.completedPaths.length > 0 && result.failures.length === 0) {
              try {
                await clearNativeFileClipboard(operation.clipboardSequence);
              } catch (error) {
                actions.showToast(actions.t.core.operationFailedWithReason.replace('{reason}', String(error)));
              }
            }
            const archiveFailureMessages: Record<string, string> = {
              ARCHIVE_UNSAFE_ENTRY: actions.t.core.archiveUnsafeExtraction,
              ARCHIVE_ADDITIONAL_VOLUMES: actions.t.core.archiveRequiresVolumes,
              ARCHIVE_SIZE_LIMIT: actions.t.core.archiveSizeLimit,
              ARCHIVE_SUSPICIOUS_COMPRESSION: actions.t.core.archiveSuspiciousCompression,
              ARCHIVE_TOO_MANY_ENTRIES: actions.t.core.archiveTooManyEntries,
              ARCHIVE_OUTPUT_NAME: operation.kind === 'compress' ? actions.t.core.archiveZipOutputName : actions.t.core.archiveOutputName,
              ARCHIVE_SOURCE_SYMLINK: actions.t.core.archiveSourceSymlink,
              ARCHIVE_UNSUPPORTED_SOURCE: actions.t.core.archiveUnsupportedSource,
              ARCHIVE_SOURCE_CHANGED: actions.t.core.archiveSourceChanged,
              ARCHIVE_OUTPUT_INSIDE_SOURCE: actions.t.core.archiveOutputInsideSource,
              ARCHIVE_INVALID_SOURCE: actions.t.core.archiveInvalidSource,
              ARCHIVE_NO_SOURCES: actions.t.core.archiveNoSources,
              ARCHIVE_SOURCE_TOO_MANY_ENTRIES: actions.t.core.archiveZipTooManyEntries,
              UNDO_DESTINATION_CONFLICT: actions.t.toolbar.undoMoveConflict,
            };
            const failureReason = result.failures[0]
              ? archiveFailureMessages[result.failures[0].error] ?? result.failures[0].error
              : undefined;
            const wasCancelled = result.failures.some(failure => failure.error.toLowerCase().includes('cancelled'));
            const status = wasCancelled ? 'cancelled' : result.failures.length > 0 ? 'failed' : 'completed';
            if (operation.undoActionId) {
              undoPendingIdsRef.current.delete(operation.undoActionId);
              setUndoBusy(undoPendingIdsRef.current.size > 0);
              if (status === 'completed' && result.completedPaths.length === operation.sourcePaths.length) {
                actions.removeUndoAction(operation.undoActionId);
              } else {
                if (result.completedPaths.length > 0) {
                  const completedTargetKeys = new Set(result.completedPaths.map(getPathKey));
                  actions.updateUndoAction(operation.undoActionId, current => {
                    if (current.undo?.type !== 'move') return current;
                    const remainingPairs = current.undo.pairs.filter(pair => !completedTargetKeys.has(getPathKey(pair.to)));
                    if (remainingPairs.length === 0) return null;
                    return { ...current, count: remainingPairs.length, undo: { type: 'move', pairs: remainingPairs } };
                  });
                }
              }
            } else if (result.completedPaths.length > 0) {
              const leafName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
              if (operation.kind === 'copy') {
                const portableTargets = result.completedPaths.some(path => isPortablePath(path));
                actions.pushUndoAction({
                  kind: 'copy',
                  name: leafName(result.completedPaths[0]),
                  count: result.completedPaths.length,
                  canUndo: !portableTargets,
                  blockedReason: portableTargets ? actions.t.toolbar.undoRecycleUnavailable : undefined,
                  undo: portableTargets ? null : { type: 'remove', paths: result.completedPaths },
                });
              } else if (operation.kind === 'move') {
                const allSucceeded = result.failures.length === 0 && result.completedPaths.length === operation.sourcePaths.length;
                const sourceParents = new Set(operation.sourcePaths.map(path => getPathKey(getParentPath(path))));
                const sameParent = sourceParents.size === 1;
                const isNoOp = allSucceeded && result.completedPaths.every((path, index) => getPathKey(path) === getPathKey(operation.sourcePaths[index]));
                if (!isNoOp) {
                  const reversible = allSucceeded && sameParent;
                  actions.pushUndoAction({
                    kind: 'move',
                    name: leafName(operation.sourcePaths[0] ?? ''),
                    count: result.completedPaths.length,
                    canUndo: reversible,
                    blockedReason: reversible ? undefined : actions.t.toolbar.undoMoveUnavailable,
                    undo: reversible ? {
                      type: 'move',
                      pairs: result.completedPaths.map((from, index) => ({ from, to: operation.sourcePaths[index] })),
                    } : null,
                  });
                }
              } else if (operation.kind === 'extract') {
                actions.pushUndoAction({
                  kind: 'extract',
                  name: leafName(operation.sourcePaths[0] ?? ''),
                  count: 1,
                  canUndo: true,
                  undo: { type: 'remove', paths: result.completedPaths },
                });
              } else {
                actions.pushUndoAction({
                  kind: 'compress',
                  name: leafName(result.completedPaths[0]),
                  count: 1,
                  canUndo: true,
                  undo: { type: 'remove', paths: result.completedPaths },
                });
              }
            }
            if (operation.undoActionId && status === 'completed') {
              actions.showToast(actions.t.toolbar.undoCompleted);
            } else if (operation.undoActionId && result.failures.length === 0) {
              actions.showToast(actions.t.toolbar.undoFailed);
            } else if (result.failures.length > 0) {
              actions.showToast(actions.t.core.operationPartial
                .replace('{completed}', String(result.completedPaths.length))
                .replace('{failed}', String(result.failures.length))
                .replace('{reason}', failureReason ?? ''));
            } else if (result.completedPaths.length > 0) {
              if (operation.kind === 'extract') {
                const archiveName = operation.sourcePaths[0]?.split(/[\\/]/).pop() ?? '';
                actions.showToast(actions.t.core.archiveExtracted.replace('{archive}', archiveName).replace('{target}', result.completedPaths[0] ?? operation.targetPath));
              } else if (operation.kind === 'compress') {
                actions.showToast(actions.t.core.archiveCompressed.replace('{path}', result.completedPaths[0]));
              } else if (operation.kind === 'copy') {
                actions.showToast(actions.t.core.copied.replace('{count}', String(result.completedPaths.length)).replace('{target}', operation.targetPath));
              } else if (operation.clipboardSequence) {
                actions.showToast(actions.t.core.pasted.replace('{count}', String(result.completedPaths.length)));
              } else {
                actions.showToast(actions.t.core.moved.replace('{count}', String(result.completedPaths.length)).replace('{target}', operation.targetPath));
              }
            }
            updateTransferOperation(operation.jobId, current => ({
              ...current,
              status,
              error: failureReason,
              resultPath: operation.kind === 'compress' ? result.completedPaths[0] : current.resultPath,
              completedPaths: result.completedPaths,
              failures: result.failures,
              finishedAt: Date.now(),
            }));
            if (activeTransferIdRef.current === operation.jobId) activeTransferIdRef.current = null;
          })();
        }),
      ]);
      if (cancelled) {
        stopProgress();
        stopFinished();
      } else {
        unlistenProgress = stopProgress;
        unlistenFinished = stopFinished;
        setTransferEventsReady(true);
      }
    };
    void setupListeners().catch(error => {
      const actions = transferCompletionActionsRef.current;
      actions.showToast(actions.t.core.operationFailedWithReason.replace('{reason}', String(error)));
    });
    return () => {
      cancelled = true;
      unlistenProgress?.();
      unlistenFinished?.();
    };
  }, [updateTransferOperation]);
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen('tray-quit-requested', () => {
      void (async () => {
        try {
          const hasPendingTransfers = transferOperationsRef.current.some(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status));
          if (hasPendingTransfers) {
            await bringDesktopWindowToFront();
            showToast(t.core.transfersPendingMinimize);
            return;
          }
          /* The tray Quit goes through the unsaved-changes gate; if a dialog opens,
             requestWorkspaceAction / runCloseAction brings the window to the foreground. */
          requestQuitWithUnsavedChangesRef.current(false);
        } catch (error) {
          void bringDesktopWindowToFront();
          showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
        }
      })();
    }).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [language, showToast, t.core.operationFailedWithReason]);

  /* Native Alt+F4 fallback: Windows can close the window before WebView2 delivers the key,
     so Rust forwards the gesture and it takes the same guarded quit path as the keydown. */
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen('main:alt-f4', () => quitWithoutPromptRef.current()).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const offerUpdate = useCallback((update: AvailableUpdate, open: boolean) => {
    const previous = pendingUpdateRef.current;
    if (previous && (previous.version === update.version || updateActiveRef.current)) {
      void update.close().catch(console.warn);
    } else {
      pendingUpdateRef.current = update;
      setPendingUpdate(update);
      void previous?.close().catch(console.warn);
    }
    if (open) setIsUpdateOpen(true);
  }, []);

  // Startup checks may open the notice. Periodic checks only announce new offers.
  const updateToastRef = useRef({ message: t.updates.availableToast, detail: t.updates.availableToastDetail });
  updateToastRef.current = { message: t.updates.availableToast, detail: t.updates.availableToastDetail };
  useEffect(() => {
    let disposed = false;
    const runCheck = async (announce: 'window' | 'toast') => {
      if (disposed || updateActiveRef.current || !getAutoCheckUpdates()) return;
      try {
        const update = await checkForUpdate();
        if (!update) return;
        if (disposed || updateActiveRef.current || !getAutoCheckUpdates() || isSkippedVersion(update.version)) {
          void update.close().catch(console.warn);
          return;
        }
        offerUpdate(update, announce === 'window');
        if (announce === 'window' || getNotifiedVersion() === update.version) return;
        setNotifiedVersion(update.version);
        const copy = updateToastRef.current;
        showToast(copy.message.replace('{version}', update.version), copy.detail);
      } catch {
        // Automatic checks leave connection errors to the manual check in About.
      }
    };
    const startTimer = window.setTimeout(() => { void runCheck('window'); }, 2500);
    const timer = window.setInterval(() => { void runCheck('toast'); }, AUTO_CHECK_INTERVAL_MS);
    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      window.clearInterval(timer);
    };
  }, [offerUpdate, showToast]);

  const handleUpdateAvailable = useCallback((update: AvailableUpdate) => offerUpdate(update, true), [offerUpdate]);

  const handleSkipUpdateVersion = useCallback((version: string) => {
    setSkippedVersion(version);
    const previous = pendingUpdateRef.current;
    pendingUpdateRef.current = null;
    setIsUpdateOpen(false);
    setPendingUpdate(null);
    void previous?.close().catch(console.warn);
  }, []);

  const requestUpdateCheck = useCallback(() => {
    setIsAboutOpen(true);
    setAboutAutoCheckToken(token => token + 1);
  }, []);

  // The tray menu runs in its own window and asks the main window to open these.
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    const stops: Array<() => void> = [];
    void listen('tray-open-settings', () => setIsSettingsOpen(true)).then(stop => {
      if (cancelled) stop();
      else stops.push(stop);
    });
    void listen('tray-open-about', () => setIsAboutOpen(true)).then(stop => {
      if (cancelled) stop();
      else stops.push(stop);
    });
    void listen('tray-open-shortcuts', () => setIsShortcutsOpen(true)).then(stop => {
      if (cancelled) stop();
      else stops.push(stop);
    });
    void listen('tray-check-updates', requestUpdateCheck).then(stop => {
      if (cancelled) stop();
      else stops.push(stop);
    });
    return () => {
      cancelled = true;
      stops.forEach(stop => stop());
    };
  }, [requestUpdateCheck]);

  const queueNativeTransfer = useCallback((kind: TransferKind, paths: string[], targetPath: string, options: { sourcePane?: 'left' | 'right'; selectionPane?: 'left' | 'right'; clipboardSequence?: number; extractionMode?: ArchiveExtractionMode; archiveName?: string; undoActionId?: string; preserveNames?: boolean } = {}) => {
    if (paths.length === 0) return;
    const operation: TransferOperationView = {
      jobId: createOperationId(kind),
      kind,
      phase: 'scanning',
      currentItem: '',
      bytesCopied: 0,
      totalBytes: 0,
      currentFileBytes: 0,
      currentFileTotal: 0,
      itemsCompleted: 0,
      totalItems: 0,
      sourcePaths: paths,
      targetPath,
      status: 'queued',
      startedAt: null,
      sourcePane: options.sourcePane,
      selectionPane: options.selectionPane,
      clipboardSequence: options.clipboardSequence,
      extractionMode: options.extractionMode,
      archiveName: options.archiveName,
      undoActionId: options.undoActionId,
      preserveNames: options.preserveNames,
    };
    const next = [...transferOperationsRef.current, operation];
    transferOperationsRef.current = next;
    setTransferOperations(next);
  }, []);

  useEffect(() => {
    if (!isTauriDesktop() || !transferEventsReady || activeTransferIdRef.current) return;
    const nextOperation = transferOperationsRef.current.find(operation => operation.status === 'queued');
    if (!nextOperation) return;
    activeTransferIdRef.current = nextOperation.jobId;
    updateTransferOperation(nextOperation.jobId, operation => ({ ...operation, status: 'running', startedAt: Date.now() }));
    void (nextOperation.kind === 'extract'
      ? startNativeArchiveExtractionOperation(nextOperation.sourcePaths[0] ?? '', nextOperation.targetPath, nextOperation.jobId, nextOperation.extractionMode ?? 'folder', archivePasswordsRef.current.get(nextOperation.jobId))
      : nextOperation.kind === 'compress'
        ? startNativeZipCompressionOperation(nextOperation.sourcePaths, nextOperation.targetPath, nextOperation.archiveName ?? 'Archive.zip', nextOperation.jobId)
        : startNativeTransferOperation(nextOperation.sourcePaths, nextOperation.targetPath, nextOperation.jobId, nextOperation.kind === 'move', nextOperation.preserveNames ?? false))
      .catch(error => {
        const reason = String(error);
        archivePasswordsRef.current.delete(nextOperation.jobId);
        updateTransferOperation(nextOperation.jobId, operation => ({ ...operation, status: 'failed', error: reason, finishedAt: Date.now() }));
        if (activeTransferIdRef.current === nextOperation.jobId) activeTransferIdRef.current = null;
        if (nextOperation.undoActionId) {
          undoPendingIdsRef.current.delete(nextOperation.undoActionId);
          setUndoBusy(undoPendingIdsRef.current.size > 0);
          showToast(t.toolbar.undoFailed);
        } else {
          showToast(t.core.operationFailedWithReason.replace('{reason}', reason));
        }
      });
  }, [showToast, t.core.operationFailedWithReason, t.toolbar.undoFailed, transferEventsReady, transferOperations, updateTransferOperation]);

  const toggleTransferPause = useCallback(async (jobId: string) => {
    const operation = transferOperationsRef.current.find(item => item.jobId === jobId);
    if (!operation || !['running', 'paused'].includes(operation.status)) return;
    const wasPaused = operation.status === 'paused';
    updateTransferOperation(jobId, current => ({ ...current, status: wasPaused ? 'running' : 'paused' }));
    try {
      await (wasPaused ? resumeNativeTransferOperation(jobId) : pauseNativeTransferOperation(jobId));
    } catch (error) {
      updateTransferOperation(jobId, current => ({ ...current, status: wasPaused ? 'paused' : 'running' }));
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    }
  }, [showToast, t.core.operationFailedWithReason, updateTransferOperation]);

  const cancelTransfer = useCallback(async (jobId: string) => {
    const operation = transferOperationsRef.current.find(item => item.jobId === jobId);
    if (!operation || ['cancelling', 'cancelled', 'completed', 'failed'].includes(operation.status)) return;
    if (operation.status === 'queued' || operation.status === 'awaiting-password') {
      archivePasswordsRef.current.delete(jobId);
      updateTransferOperation(jobId, current => ({ ...current, status: 'cancelled', error: undefined, finishedAt: Date.now() }));
      if (operation.undoActionId) {
        undoPendingIdsRef.current.delete(operation.undoActionId);
        setUndoBusy(undoPendingIdsRef.current.size > 0);
      }
      return;
    }
    updateTransferOperation(jobId, current => ({ ...current, status: 'cancelling' }));
    try {
      await cancelNativeTransferOperation(jobId);
    } catch (error) {
      updateTransferOperation(jobId, current => ({ ...current, status: operation.status }));
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    }
  }, [showToast, t.core.operationFailedWithReason, updateTransferOperation]);

  const submitArchivePassword = useCallback((jobId: string, password: string) => {
    if (!password) return;
    archivePasswordsRef.current.set(jobId, password);
    updateTransferOperation(jobId, operation => ({ ...operation, status: 'queued', error: undefined }));
  }, [updateTransferOperation]);

  const cancelAllTransfers = useCallback(() => {
    const toCancel = transferOperationsRef.current.filter(operation =>
      ['queued', 'awaiting-password', 'running', 'paused'].includes(operation.status)
    );
    if (toCancel.length === 0) return;
    for (const op of toCancel) {
      void cancelTransfer(op.jobId);
    }
  }, [cancelTransfer]);

  const retryTransfer = useCallback((operation: TransferOperationView) => {
    if (operation.kind === 'delete' || operation.kind === 'recycle') {
      const remainingPaths = operation.failures && operation.failures.length > 0
        ? operation.failures.map(f => f.path)
        : operation.sourcePaths;
      const next = transferOperationsRef.current.filter(op => op.jobId !== operation.jobId);
      transferOperationsRef.current = next;
      setTransferOperations(next);
      void performDeleteRef.current?.(remainingPaths, operation.kind === 'delete');
      return;
    }
    queueNativeTransfer(
      operation.kind,
      operation.sourcePaths,
      operation.targetPath,
      {
        sourcePane: operation.sourcePane,
        selectionPane: operation.selectionPane,
        extractionMode: operation.extractionMode,
        archiveName: operation.archiveName,
        preserveNames: operation.preserveNames,
      }
    );
    const next = transferOperationsRef.current.filter(op => op.jobId !== operation.jobId);
    transferOperationsRef.current = next;
    setTransferOperations(next);
  }, [queueNativeTransfer]);

  const handleNavigateFromOperations = useCallback((targetPath: string) => {
    if (!targetPath) return;
    const isFile = /\.[a-z0-9]{1,8}$/i.test(targetPath.split(/[\\/]/).filter(Boolean).pop() ?? '');
    const folderToOpen = isFile ? getParentPath(targetPath) : targetPath;
    void handleNavigate(folderToOpen, activePane);
    if (isFile) {
      const fileId = `native-${encodeURIComponent(targetPath.toLowerCase())}`;
      React.startTransition(() => {
        updatePaneTab(activePane, tab => ({
          ...tab,
          selectedIds: [fileId],
          focusedId: fileId,
        }));
      });
    }
  }, [activePane, handleNavigate, updatePaneTab]);

  const handleUndoAction = useCallback(async (id: string) => {
    const action = undoHistoryRef.current.find(entry => entry.id === id);
    const hasActiveTransfer = transferOperationsRef.current.some(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status));
    if (!action || !action.canUndo || !action.undo || undoPendingIdsRef.current.has(id) || isFileOperationBusy || hasActiveTransfer) return;
    undoPendingIdsRef.current.add(id);
    setUndoBusy(true);
    let queued = false;
    try {
      const descriptor = action.undo;
      if (descriptor.type === 'move') {
        const targetPath = getParentPath(descriptor.pairs[0]?.to ?? '');
        if (!isTauriDesktop() || !targetPath || descriptor.pairs.some(pair => getPathKey(getParentPath(pair.to)) !== getPathKey(targetPath))) {
          throw new Error(t.toolbar.undoMoveUnavailable);
        }
        queueNativeTransfer('move', descriptor.pairs.map(pair => pair.from), targetPath, {
          undoActionId: id,
          preserveNames: true,
        });
        queued = true;
        return;
      }

      if (descriptor.type === 'rename') {
        const startedAt = Date.now();
        const remaining: typeof descriptor.pairs = [];
        const completedPairs: Array<{ before: string; after: string }> = [];
        let completed = 0;
        if (isTauriDesktop()) {
          for (const pair of [...descriptor.pairs].reverse()) {
            try {
              const originalName = pair.before.split(/[\\/]/).filter(Boolean).pop();
              if (!originalName) throw new Error(t.toolbar.undoFailed);
              await renameNativeItem(pair.after, originalName);
              renameRecentPairs([{ before: pair.after, after: pair.before, name: originalName }]);
              completedPairs.push({ before: pair.after, after: pair.before });
              completed += 1;
            } catch {
              remaining.unshift(pair);
            }
          }
          const changedParents = descriptor.pairs.flatMap(pair => [getParentPath(pair.before), getParentPath(pair.after)]);
          if (completed > 0) {
            updateFlatDirectoriesForRenamedItems(completedPairs);
            setAllFiles(previous => previous.map(item => {
              let next = item;
              for (const pair of completedPairs) {
                if (!isSameOrDescendantPath(next.path, pair.before)) continue;
                const isRoot = getPathKey(next.path) === getPathKey(pair.before);
                const nextPath = rewritePathPrefix(next.path, pair.before, pair.after);
                const nextName = isRoot ? (pair.after.split(/[\\/]/).filter(Boolean).pop() ?? next.name) : next.name;
                next = {
                  ...next,
                  id: `native-${encodeURIComponent(nextPath.toLowerCase())}`,
                  name: nextName,
                  path: nextPath,
                  extension: isRoot && !next.isFolder ? getFileExtension(nextName) : next.extension,
                  type: isRoot ? detectFileType(nextName, next.isFolder) : next.type,
                };
              }
              return next;
            }));
            await refreshChangedDirectories(changedParents, { skipFlatInvalidation: true });
          }
        } else {
          const pairs = [...descriptor.pairs].reverse();
          setAllFiles(previous => previous.map(item => {
            let next = item;
            for (const pair of pairs) {
              if (!isSameOrDescendantPath(next.path, pair.after)) continue;
              const isRoot = getPathKey(next.path) === getPathKey(pair.after);
              next = {
                ...next,
                name: isRoot ? pair.before.split(/[\\/]/).filter(Boolean).pop() ?? next.name : next.name,
                path: rewritePathPrefix(next.path, pair.after, pair.before),
                extension: isRoot && !next.isFolder ? getFileExtension(pair.before) : next.extension,
                type: isRoot ? detectFileType(pair.before, next.isFolder) : next.type,
              };
            }
            return next;
          }));
          completed = descriptor.pairs.length;
          renameRecentPairs(pairs.map(pair => ({ before: pair.after, after: pair.before })));
        }
        recordTransferOperation({
          kind: 'rename',
          sourcePaths: descriptor.pairs.map(p => p.after),
          targetPath: getParentPath(descriptor.pairs[0]?.before ?? ''),
          status: completed === 0 && remaining.length > 0 ? 'failed' : 'completed',
          startedAt,
          itemsCompleted: completed,
          totalItems: descriptor.pairs.length,
          resultPath: descriptor.pairs.length === 1 ? descriptor.pairs[0].before : undefined,
        });
        if (remaining.length > 0) {
          updateUndoAction(id, current => ({ ...current, count: remaining.length, undo: { type: 'rename', pairs: remaining } }));
          showToast(t.toolbar.undoPartial.replace('{completed}', String(completed)).replace('{failed}', String(remaining.length)));
        } else {
          removeUndoAction(id);
          showToast(t.toolbar.undoCompleted);
        }
        return;
      }

      if (descriptor.type === 'restore') {
        if (!isTauriDesktop()) throw new Error(t.toolbar.undoFailed);
        const startedAt = Date.now();
        const result = await restoreNativeRecycleBinItems(descriptor.items.map(item => ({ id: item.id })));
        const restoredIds = new Set(result.restoredIds);
        const remaining = descriptor.items.filter(item => !restoredIds.has(item.id));
        const restoredPaths = descriptor.items.filter(item => restoredIds.has(item.id)).map(item => item.originalPath);
        recordTransferOperation({
          kind: 'restore',
          sourcePaths: descriptor.items.map(item => item.originalPath),
          targetPath: getParentPath(descriptor.items[0]?.originalPath ?? ''),
          status: restoredIds.size === 0 ? 'failed' : 'completed',
          startedAt,
          itemsCompleted: restoredIds.size,
          totalItems: descriptor.items.length,
          completedPaths: restoredPaths,
          failures: result.failures,
        });
        if (restoredIds.size > 0) {
          await updateFlatDirectoriesForRestoredPaths(restoredPaths);
          await refreshChangedDirectories(restoredPaths.map(getParentPath), { skipFlatInvalidation: true });
          void refreshRecycleBinStatus();
          void refreshRecycleBinContents();
        }
        if (remaining.length > 0) {
          updateUndoAction(id, current => ({ ...current, count: remaining.length, undo: { type: 'restore', items: remaining } }));
          showToast(t.toolbar.undoPartial.replace('{completed}', String(restoredIds.size)).replace('{failed}', String(remaining.length)));
        } else {
          removeUndoAction(id);
          showToast(t.toolbar.undoCompleted);
        }
        return;
      }

      if (descriptor.type === 'remove-virtual') {
        const removedKeys = new Set(descriptor.paths.map(getPathKey));
        setAllFiles(previous => previous.filter(item => !removedKeys.has(getPathKey(item.path))));
        recordTransferOperation({
          kind: 'recycle',
          sourcePaths: descriptor.paths,
          targetPath: RECYCLE_BIN_PATH,
          status: 'completed',
          startedAt: Date.now(),
        });
        removeUndoAction(id);
        showToast(t.toolbar.undoCompleted);
        return;
      }

      if (descriptor.type === 'remove') {
        if (!isTauriDesktop()) throw new Error(t.toolbar.undoFailed);
        const startedAt = Date.now();
        const result = await moveNativeItemsToRecycleBin(descriptor.paths);
        const completedKeys = new Set(result.recycledPaths.map(getPathKey));
        const remaining = descriptor.paths.filter(path => !completedKeys.has(getPathKey(path)));
        recordTransferOperation({
          kind: 'recycle',
          sourcePaths: descriptor.paths,
          targetPath: RECYCLE_BIN_PATH,
          status: completedKeys.size === 0 ? 'failed' : 'completed',
          startedAt,
          itemsCompleted: completedKeys.size,
          totalItems: descriptor.paths.length,
          completedPaths: result.recycledPaths,
          failures: result.failures,
        });
        if (completedKeys.size > 0) {
          removePathsFromFlatDirectories(result.recycledPaths);
          setAllFiles(previous => previous.filter(item => !result.recycledPaths.some(rootPath => isSameOrDescendantPath(item.path, rootPath))));
          await refreshChangedDirectories(result.recycledPaths.map(getParentPath), { skipFlatInvalidation: true });
          void refreshRecycleBinStatus();
          void refreshRecycleBinContents();
        }
        if (remaining.length > 0) {
          updateUndoAction(id, current => ({ ...current, count: remaining.length, undo: { type: 'remove', paths: remaining } }));
          showToast(t.toolbar.undoPartial.replace('{completed}', String(completedKeys.size)).replace('{failed}', String(remaining.length)));
        } else {
          removeUndoAction(id);
          showToast(t.toolbar.undoCompleted);
        }
        return;
      }

      if (descriptor.type === 'attributes') {
        if (!isTauriDesktop()) throw new Error(t.toolbar.undoFailed);
        const startedAt = Date.now();
        const result = await restoreNativeFileMetadataBatch(descriptor.entries);
        const updatedCount = result.updatedPaths.length;
        const failedCount = result.failures.length;
        const updatedKeys = new Set(result.updatedPaths.map(getPathKey));
        const remainingEntries = descriptor.entries.filter(entry => !updatedKeys.has(getPathKey(entry.path)));
        recordTransferOperation({
          kind: 'attributes',
          sourcePaths: descriptor.entries.map(entry => entry.path),
          targetPath: getParentPath(descriptor.entries[0]?.path ?? ''),
          status: updatedCount === 0 && failedCount > 0 ? 'failed' : 'completed',
          startedAt,
          itemsCompleted: updatedCount,
          totalItems: descriptor.entries.length,
          completedPaths: result.updatedPaths,
          failures: result.failures,
        });
        if (result.updatedPaths.length > 0) {
          const affectedParents = Array.from(new Set(result.updatedPaths.map(getParentPath).filter(Boolean)));
          await refreshChangedDirectories(affectedParents);
        }
        if (remainingEntries.length > 0) {
          updateUndoAction(id, current => ({ ...current, count: remainingEntries.length, undo: { type: 'attributes', entries: remainingEntries } }));
          showToast(t.toolbar.undoPartial.replace('{completed}', String(updatedCount)).replace('{failed}', String(remainingEntries.length)));
        } else {
          removeUndoAction(id);
          showToast(t.toolbar.undoCompleted);
        }
      }
    } catch {
      showToast(t.toolbar.undoFailed);
    } finally {
      if (!queued) {
        undoPendingIdsRef.current.delete(id);
        setUndoBusy(undoPendingIdsRef.current.size > 0);
      }
    }
  }, [isFileOperationBusy, queueNativeTransfer, recordTransferOperation, refreshChangedDirectories, refreshRecycleBinContents, refreshRecycleBinStatus, removePathsFromFlatDirectories, removeUndoAction, renameRecentPairs, setAllFiles, showToast, t.toolbar.undoCompleted, t.toolbar.undoFailed, t.toolbar.undoMoveUnavailable, t.toolbar.undoPartial, updateFlatDirectoriesForRenamedItems, updateFlatDirectoriesForRestoredPaths, updateUndoAction]);

  const startCopyWithProgress = useCallback((paths: string[], targetPath: string, selectionPane?: 'left' | 'right') => {
    queueNativeTransfer('copy', paths, targetPath, { selectionPane });
  }, [queueNativeTransfer]);
  const moveItemsToPath = useCallback(async (selectedIds: string[], targetPath: string, sourcePane: 'left' | 'right' = activePane) => {
    if (targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH) {
      showToast(t.pane.chooseRealDestinationFolder);
      return;
    }
    if (isPortableDeviceRoot(targetPath)) {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    const roots = getRootItems(allFiles, selectedIds)
      .filter(root => !isPortableDeviceRoot(root.path) && !isPortableStorageRoot(root.path));
    if (roots.length === 0) return;

    if (roots.some(root => root.isFolder && isSameOrDescendantPath(targetPath, root.path))) {
      showToast(t.core.cannotMoveIntoSelf);
      return;
    }

    if (isTauriDesktop()) {
      queueNativeTransfer('move', roots.map(root => root.path), targetPath, { sourcePane });
      return;
    }
    const movingIds = new Set(roots.map(root => root.id));
    const siblingNames = new Set(
      getChildItems(allFiles, targetPath)
        .filter(item => !movingIds.has(item.id))
        .map(item => item.name)
    );
    const destinations = roots.map(root => {
      const parentPath = getParentPath(root.path);
      const name = normalizeWindowsPath(parentPath).toLowerCase() === normalizeWindowsPath(targetPath).toLowerCase()
        ? root.name
        : getUniqueName(root.name, siblingNames);
      siblingNames.add(name);
      return { root, destination: joinWindowsPath(targetPath, name) };
    });
    const now = new Date().toISOString();

    setAllFiles(prev => prev.map(item => {
      const destination = destinations.find(({ root }) => isSameOrDescendantPath(item.path, root.path));
      if (!destination) return item;
      return {
        ...item,
        path: rewritePathPrefix(item.path, destination.root.path, destination.destination),
        modifiedDate: now.replace('T', ' ').slice(0, 16),
        lastAccessed: now,
      };
    }));

    const changedDestinations = destinations.filter(({ root, destination }) => root.path !== destination);
    if (changedDestinations.length > 0) {
      pushUndoAction({
        kind: 'move',
        name: changedDestinations.length === 1 ? changedDestinations[0].root.name : '',
        count: changedDestinations.length,
        canUndo: true,
        undo: {
          type: 'rename',
          pairs: changedDestinations.map(({ root, destination }) => ({ before: root.path, after: destination })),
        },
      });
    }

    updatePaneTab(sourcePane, tab => ({ ...tab, selectedIds: [], focusedId: null }));
    showToast(t.core.moved.replace('{count}', String(roots.length)).replace('{target}', targetPath));
  }, [activePane, allFiles, pushUndoAction, queueNativeTransfer, t.core.cannotMoveIntoSelf, t.core.moved, t.pane.chooseRealDestinationFolder, t.pane.portableChooseStorageFirst, showToast, updatePaneTab]);

  const handleCopySelectedFromPane = useCallback((sourcePane: 'left' | 'right') => {
    const sourceTab = sourcePane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const destinationTab = sourcePane === 'left' ? rightTabs[activeRightTabIndex] : leftTabs[activeLeftTabIndex];
    const roots = getRootItems(allFiles, sourceTab.selectedIds)
      .filter(root => !isPortableDeviceRoot(root.path) && !isPortableStorageRoot(root.path));
    if (roots.length === 0) return;
    const targetPath = destinationTab.currentPath;
    if (targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH) {
      showToast(t.pane.chooseRealDestinationFolder);
      return;
    }
    if (isPortableDeviceRoot(targetPath)) {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    if (roots.some(root => root.isFolder && isSameOrDescendantPath(targetPath, root.path))) {
      showToast(t.core.cannotCopyIntoSelf);
      return;
    }

    if (isTauriDesktop()) {
      startCopyWithProgress(roots.map(root => root.path), targetPath, sourcePane);
      return;
    }

    const names = new Set(getChildItems(allFiles, targetPath).map(item => item.name));
    const now = new Date().toISOString();
    const newCopies = roots.flatMap(root => {
      const copyName = getUniqueName(root.name, names);
      names.add(copyName);
      const destination = joinWindowsPath(targetPath, copyName);
      return getItemsInTree(allFiles, root.path).map(item => ({
        ...item,
        id: createOperationId('copy'),
        path: rewritePathPrefix(item.path, root.path, destination),
        modifiedDate: now.replace('T', ' ').slice(0, 16),
        lastAccessed: now,
        handle: undefined,
      }));
    });

    setAllFiles(prev => [...prev, ...newCopies]);
    showToast(t.core.copied.replace('{count}', String(roots.length)).replace('{target}', destinationTab.title));
  }, [activeLeftTabIndex, activeRightTabIndex, allFiles, leftTabs, rightTabs, showToast, startCopyWithProgress, t.core.cannotCopyIntoSelf, t.core.copied, t.pane.chooseRealDestinationFolder, t.pane.portableChooseStorageFirst]);

  const handleCopySelected = useCallback(() => {
    handleCopySelectedFromPane(activePane);
  }, [activePane, handleCopySelectedFromPane]);

  const handleMoveSelectedFromPane = useCallback((sourcePane: 'left' | 'right') => {
    const sourceTab = sourcePane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const destinationTab = sourcePane === 'left' ? rightTabs[activeRightTabIndex] : leftTabs[activeLeftTabIndex];
    return moveItemsToPath(sourceTab.selectedIds, destinationTab.currentPath, sourcePane);
  }, [activeLeftTabIndex, activeRightTabIndex, leftTabs, moveItemsToPath, rightTabs]);

  const handleMoveSelected = useCallback(() => {
    void handleMoveSelectedFromPane(activePane);
  }, [activePane, handleMoveSelectedFromPane]);

  const handleFileClipboard = useCallback(async (item: FileItem | undefined, isCut: boolean, pane: 'left' | 'right' = activePane) => {
    if (!isTauriDesktop()) {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }
    const paneTab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const selectedIds = item
      ? paneTab.selectedIds.includes(item.id) ? paneTab.selectedIds : [item.id]
      : paneTab.selectedIds;
    const roots = getRootItems(allFiles, selectedIds).filter(
      file => !file.recycleBinId && !file.path.startsWith('::') && !isPortableDeviceRoot(file.path) && !isPortableStorageRoot(file.path),
    );
    if (roots.length === 0) {
      showToast(t.core.noSelection);
      return;
    }
    try {
      await setNativeFileClipboard(roots.map(file => file.path), isCut);
      showToast(isCut ? t.core.filesCutToClipboard : t.core.filesCopiedToClipboard);
    } catch (error) {
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    }
  }, [activeLeftTabIndex, activePane, activeRightTabIndex, allFiles, leftTabs, rightTabs, showToast, t.core.desktopFileOperationsOnly, t.core.filesCopiedToClipboard, t.core.filesCutToClipboard, t.core.noSelection, t.core.operationFailedWithReason]);

  const handlePasteFiles = useCallback(async (pane: 'left' | 'right' = activePane, destinationOverride?: string) => {
    if (!isTauriDesktop()) {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }
    if (isFileOperationBusy) return;
    const paneTab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const targetPath = destinationOverride || paneTab.currentPath;
    if (!targetPath || targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH) {
      showToast(t.pane.chooseRealFolderFirst);
      return;
    }
    if (isPortableDeviceRoot(targetPath)) {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    try {
      const clipboard = await getNativeFileClipboard();
      if (clipboard.paths.length > 0) {
        if (clipboard.isCut) {
          queueNativeTransfer('move', clipboard.paths, targetPath, { selectionPane: pane, clipboardSequence: clipboard.sequenceNumber });
        } else {
          queueNativeTransfer('copy', clipboard.paths, targetPath, { selectionPane: pane });
        }
        return;
      }
      setIsFileOperationBusy(true);
      const startedAt = Date.now();
      try {
        const pastedImage = await pasteNativeClipboardImage(targetPath, t.core.clipboardImageFileBaseName);
        if (!pastedImage) {
          showToast(t.core.fileClipboardEmpty);
          return;
        }
        recordTransferOperation({
          kind: 'create',
          sourcePaths: [pastedImage.path],
          targetPath,
          status: 'completed',
          startedAt,
          totalBytes: pastedImage.size,
          archiveName: 'image',
          resultPath: pastedImage.path,
          completedPaths: [pastedImage.path],
        });
        const isPortableTarget = isPortablePath(pastedImage.path);
        pushUndoAction({
          kind: 'create',
          name: pastedImage.name,
          count: 1,
          canUndo: !isPortableTarget,
          blockedReason: isPortableTarget ? t.toolbar.undoRecycleUnavailable : undefined,
          undo: isPortableTarget ? null : { type: 'remove', paths: [pastedImage.path] },
        });
        await refreshChangedDirectories([targetPath], { skipFlatInvalidation: true });
        const createdAtMs = pastedImage.createdMs ?? pastedImage.modifiedMs ?? Date.now();
        const modifiedAtMs = pastedImage.modifiedMs ?? createdAtMs;
        const imageId = `native-${encodeURIComponent(pastedImage.path.toLowerCase())}`;
        const imageItem: FileItem = {
          id: imageId,
          name: pastedImage.name,
          path: pastedImage.path,
          isFolder: false,
          type: 'image',
          size: pastedImage.size,
          modifiedDate: formatLocalDateTime(modifiedAtMs),
          createdDate: formatLocalDateTime(createdAtMs),
          modifiedAtMs,
          createdAtMs,
          extension: 'png',
        };
        setAllFiles(previous => [
          ...previous.filter(item => getPathKey(item.path) !== getPathKey(pastedImage.path)),
          imageItem,
        ]);
        updateFlatDirectoriesForAddedItems([imageItem]);
        updatePaneTab(pane, tab => ({ ...tab, selectedIds: [imageId], focusedId: imageId }));
        showToast(t.core.pastedImage.replace('{name}', pastedImage.name));
      } finally {
        setIsFileOperationBusy(false);
      }
    } catch (error) {
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    }
  }, [activeLeftTabIndex, activePane, activeRightTabIndex, isFileOperationBusy, leftTabs, pushUndoAction, queueNativeTransfer, recordTransferOperation, refreshChangedDirectories, rightTabs, showToast, t.core.clipboardImageFileBaseName, t.core.desktopFileOperationsOnly, t.core.fileClipboardEmpty, t.core.operationFailedWithReason, t.core.pastedImage, t.pane.chooseRealFolderFirst, t.pane.portableChooseStorageFirst, t.toolbar.undoRecycleUnavailable, updateFlatDirectoriesForAddedItems, updatePaneTab]);
  const handleDropFiles = useCallback((droppedItems: DraggedFileItem[], targetFolderPath: string, sourcePane: 'left' | 'right', operation: FileDropOperation) => {
    if (targetFolderPath === RECYCLE_BIN_PATH) {
      const recycleRoots = droppedItems.filter(item =>
        !isPortableDeviceRoot(item.path)
        && !isPortableStorageRoot(item.path)
        && !/^[a-zA-Z]:\\$/i.test(item.path)
        && !droppedItems.some(other => other.id !== item.id && other.isFolder && isSameOrDescendantPath(item.path, other.path))
      );
      void performDeleteRef.current?.(recycleRoots.map(item => item.path), false);
      return;
    }
    if (targetFolderPath === SYSTEM_HOME_PATH || targetFolderPath === RECENT_PATH) {
      showToast(t.pane.chooseRealDestinationFolder);
      return;
    }
    if (isPortableDeviceRoot(targetFolderPath)) {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    const roots = droppedItems.filter(item =>
      !isPortableDeviceRoot(item.path)
      && !isPortableStorageRoot(item.path)
      && !droppedItems.some(other => other.id !== item.id && other.isFolder && isSameOrDescendantPath(item.path, other.path))
    );
    if (roots.length === 0) return;
    if (roots.some(root => root.isFolder && isSameOrDescendantPath(targetFolderPath, root.path))) {
      showToast(operation === 'copy' ? t.core.cannotCopyIntoSelf : t.core.cannotMoveIntoSelf);
      return;
    }
    if (isTauriDesktop()) {
      queueNativeTransfer(operation, roots.map(root => root.path), targetFolderPath, operation === 'move' ? { sourcePane } : {});
      return;
    }
    if (operation === 'copy') {
      const sourceRoots = getRootItems(allFiles, roots.map(root => root.id));
      const names = new Set(getChildItems(allFiles, targetFolderPath).map(item => item.name));
      const now = new Date().toISOString();
      const newCopies = sourceRoots.flatMap(root => {
        const copyName = getUniqueName(root.name, names);
        names.add(copyName);
        const destination = joinWindowsPath(targetFolderPath, copyName);
        return getItemsInTree(allFiles, root.path).map(item => ({
          ...item,
          id: createOperationId('copy'),
          path: rewritePathPrefix(item.path, root.path, destination),
          modifiedDate: now.replace('T', ' ').slice(0, 16),
          lastAccessed: now,
          handle: undefined,
        }));
      });
      setAllFiles(previous => [...previous, ...newCopies]);
      showToast(t.core.copied.replace('{count}', String(sourceRoots.length)).replace('{target}', targetFolderPath));
      return;
    }
    void moveItemsToPath(roots.map(root => root.id), targetFolderPath, sourcePane);
  }, [allFiles, moveItemsToPath, queueNativeTransfer, showToast, t.core.cannotCopyIntoSelf, t.core.cannotMoveIntoSelf, t.core.copied, t.pane.chooseRealDestinationFolder, t.pane.portableChooseStorageFirst]);

  const handleExternalFileDrop = useCallback((paths: string[], targetFolderPath: string, operation: FileDropOperation, targetPane?: 'left' | 'right') => {
    if (targetPane) {
      setActivePane(targetPane);
    }
    if (targetFolderPath === RECYCLE_BIN_PATH) {
      void performDeleteRef.current?.(paths, false);
      return;
    }
    queueNativeTransfer(operation, paths, targetFolderPath, targetPane ? { selectionPane: targetPane } : {});
  }, [queueNativeTransfer]);

  /* Dropping on the address bar navigates: a folder is entered, a file shows
     the folder that holds it with the file already selected. Several items are
     accepted only when they resolve to the same folder, because one pane
     cannot show two locations at once. Drags from inside the app already know
     what each item is; a drag from Explorer does not, so the missing answers
     come from the same native classifier the typed address uses. */
  const handleDropOnAddressBar = useCallback(async (entries: AddressBarDropEntry[], targetPane?: 'left' | 'right') => {
    const pane = targetPane ?? activePane;
    if (targetPane) setActivePane(targetPane);
    const resolved: AddressBarDropEntry[] = [];
    for (const entry of entries) {
      if (entry.isFolder !== undefined) {
        resolved.push(entry);
        continue;
      }
      const known = filesById.get(`native-${encodeURIComponent(entry.path.toLowerCase())}`);
      if (known) {
        resolved.push({ path: entry.path, isFolder: known.isFolder });
        continue;
      }
      try {
        const target = await describeNativeAddressTarget(entry.path);
        resolved.push({ path: entry.path, isFolder: target.kind === 'folder' });
      } catch {
        /* An unreadable item cannot be shown, so it is left out instead of
           guessing from its name. */
      }
    }
    const plan = planAddressBarDrop(resolved);
    if (plan.kind === 'rejected') {
      showToast(plan.reason === 'mixed-folders' ? t.core.addressDropMixedFolders : t.core.addressDropNoItems);
      return;
    }
    void handleNavigate(plan.destinationPath, pane);
    if (plan.selectionPaths.length === 0) return;
    /* The listing is what creates the ids, so the selection is recorded here
       and consumed by the listing stage in `handleNavigate`. A folder that was
       already cached skips that stage, so its children are selected now. */
    selectPathsAfterLoad.current.set(`${pane}:${getPathKey(plan.destinationPath)}`, plan.selectionPaths);
    const cachedChildren = childrenByParent.get(getPathKey(plan.destinationPath)) ?? [];
    const cachedIds = cachedChildren
      .filter(item => plan.selectionPaths.some(path => getPathKey(path) === getPathKey(item.path)))
      .map(item => item.id);
    if (cachedIds.length > 0) {
      selectPathsAfterLoad.current.delete(`${pane}:${getPathKey(plan.destinationPath)}`);
      updatePaneTab(pane, tab => (
        getPathKey(tab.currentPath) === getPathKey(plan.destinationPath)
          ? { ...tab, selectedIds: cachedIds, focusedId: cachedIds[0] ?? null }
          : tab
      ));
    }
  }, [activePane, childrenByParent, filesById, handleNavigate, showToast, t.core.addressDropMixedFolders, t.core.addressDropNoItems, updatePaneTab]);

  const handleInvalidExternalDrop = useCallback((reason: ExternalInvalidDropReason, operation: FileDropOperation) => {
    if (reason === 'portable-root') {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    if (reason === 'self-or-descendant') {
      showToast(operation === 'copy' ? t.core.cannotCopyIntoSelf : t.core.cannotMoveIntoSelf);
      return;
    }
    if (reason === 'invalid-pane') {
      showToast(t.pane.chooseRealDestinationFolder);
      return;
    }
    if (reason === 'mixed-folders') {
      showToast(t.core.addressDropMixedFolders);
    }
  }, [showToast, t.core.addressDropMixedFolders, t.core.cannotCopyIntoSelf, t.core.cannotMoveIntoSelf, t.pane.chooseRealDestinationFolder, t.pane.portableChooseStorageFirst]);

  const outboundDragActiveRef = useRef(false);

  const handleStartOutboundDrag = useCallback(async (items: DraggedFileItem[], sourcePane: 'left' | 'right') => {
    if (!isTauriDesktop() || outboundDragActiveRef.current) return;
    const paths = filterOutboundDraggablePaths(items);
    if (paths.length === 0) return;

    outboundDragActiveRef.current = true;
    try {
      const result = await startNativeOutboundFileDrag(paths);
      if (result.outcome === 'dropped') {
        const changedParents = [...new Set(result.sourcePaths.map(getParentPath).filter(Boolean))];
        if (changedParents.length > 0) {
          await refreshChangedDirectories(changedParents);
        }
        if (result.effect === 'move') {
          const movedParentKeys = new Set(changedParents.map(getPathKey));
          const paneTabs = sourcePane === 'left' ? leftTabsRef.current : rightTabsRef.current;
          const activeIndex = sourcePane === 'left' ? activeLeftTabIndexRef.current : activeRightTabIndexRef.current;
          const currentPanePath = paneTabs[activeIndex]?.currentPath || '';
          if (currentPanePath && movedParentKeys.has(getPathKey(currentPanePath))) {
            updatePaneTab(sourcePane, tab => ({ ...tab, selectedIds: [], focusedId: null }));
          }
        }
      }
    } catch (error) {
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    } finally {
      outboundDragActiveRef.current = false;
    }
  }, [refreshChangedDirectories, showToast, t.core.operationFailedWithReason, updatePaneTab]);

  useExternalFileDrop({
    tabSizePreferences,
    labels: {
      dragCopyTo: t.pane.dragCopyTo,
      dragMoveTo: t.pane.dragMoveTo,
      dragSendToRecycleBin: t.pane.dragSendToRecycleBin,
      dragNotAllowed: t.pane.dragNotAllowed,
      dragGoToFolder: t.pane.dragGoToFolder,
      dragModifierHint: t.pane.dragModifierHint,
    },
    onDropExternalFiles: handleExternalFileDrop,
    onDropOnAddressBar: handleDropOnAddressBar,
    onInvalidDrop: handleInvalidExternalDrop,
  });

  const handleInlineRename = useCallback(async (itemId: string, newName: string, pane: 'left' | 'right' = activePane) => {
    const item = allFiles.find(file => file.id === itemId);
    if (item && (isPortableDeviceRoot(item.path) || isPortableStorageRoot(item.path))) {
      return;
    }
    if (!item || !isValidFileName(newName)) {
      showToast(t.core.invalidName);
      return;
    }

    const siblingConflict = getChildItems(allFiles, getParentPath(item.path)).some(
      sibling => sibling.id !== item.id && sibling.name.toLowerCase() === newName.toLowerCase()
    );
    if (siblingConflict) {
      showToast(t.core.conflict);
      return;
    }

    if (isTauriDesktop()) {
      if (isFileOperationBusy) return;
      setIsFileOperationBusy(true);
      const startedAt = Date.now();
      try {
        const renamedPath = await renameNativeItem(item.path, newName);
        if (renamedPath !== item.path) {
          recordTransferOperation({
            kind: 'rename',
            sourcePaths: [item.path],
            targetPath: getParentPath(renamedPath),
            status: 'completed',
            startedAt,
            resultPath: renamedPath,
            completedPaths: [renamedPath],
          });
          renameRecentPairs([{ before: item.path, after: renamedPath, name: newName }]);
          pushUndoAction({
            kind: 'rename',
            name: newName,
            count: 1,
            canUndo: true,
            undo: { type: 'rename', pairs: [{ before: item.path, after: renamedPath }] },
          });
        }
        await refreshChangedDirectories([getParentPath(item.path)], { skipFlatInvalidation: true });
        if (renamedPath !== item.path) {
          updateFlatDirectoriesForRenamedItems([{ before: item.path, after: renamedPath }]);
        }
        const renamedId = `native-${encodeURIComponent(renamedPath.toLowerCase())}`;
        const renamedEntry: FileItem = {
          ...item,
          id: renamedId,
          name: newName,
          path: renamedPath,
          extension: item.isFolder ? '' : getFileExtension(newName),
          type: detectFileType(newName, item.isFolder),
        };
        setAllFiles(previous => {
          /* The refresh above re-lists the folder, so the renamed item is normally already in the
             list under its new path: appending the synthetic entry on top produced a second row
             with the same id — the ghost copy that vanished on the next manual refresh. Drop the
             old subtree and keep the refreshed entry when it is there. */
          const kept = previous.filter(candidate => !isSameOrDescendantPath(candidate.path, item.path));
          const alreadyListed = kept.some(candidate => getPathKey(candidate.path) === getPathKey(renamedPath));
          return alreadyListed ? kept : [...kept, renamedEntry];
        });
        updatePaneTab(pane, tab => ({ ...tab, selectedIds: [renamedId], focusedId: renamedId }));
        showToast(t.core.renamed.replace('{name}', newName));
      } catch (error) {
        recordTransferOperation({
          kind: 'rename',
          sourcePaths: [item.path],
          targetPath: getParentPath(item.path),
          status: 'failed',
          startedAt,
          error: String(error),
        });
        showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
      } finally {
        setIsFileOperationBusy(false);
      }
      return;
    }

    const destination = joinWindowsPath(getParentPath(item.path), newName);
    const now = new Date().toISOString();
    setAllFiles(prev => prev.map(candidate => {
      if (!isSameOrDescendantPath(candidate.path, item.path)) return candidate;
      const isRoot = candidate.id === item.id;
      return {
        ...candidate,
        name: isRoot ? newName : candidate.name,
        path: rewritePathPrefix(candidate.path, item.path, destination),
        extension: isRoot && !item.isFolder ? getFileExtension(newName) : candidate.extension,
        type: isRoot ? detectFileType(newName, item.isFolder) : candidate.type,
        lastAccessed: now,
      };
    }));
    if (destination !== item.path) {
      recordTransferOperation({
        kind: 'rename',
        sourcePaths: [item.path],
        targetPath: getParentPath(destination),
        status: 'completed',
        startedAt: Date.now(),
        resultPath: destination,
        completedPaths: [destination],
      });
      renameRecentPairs([{ before: item.path, after: destination, name: newName }]);
      pushUndoAction({
        kind: 'rename',
        name: newName,
        count: 1,
        canUndo: true,
        undo: { type: 'rename', pairs: [{ before: item.path, after: destination }] },
      });
    }
    showToast(t.core.renamed.replace('{name}', newName));
  }, [activePane, allFiles, isFileOperationBusy, pushUndoAction, recordTransferOperation, refreshChangedDirectories, renameRecentPairs, showToast, t.core.conflict, t.core.invalidName, t.core.operationFailedWithReason, t.core.renamed, updateFlatDirectoriesForRenamedItems, updatePaneTab]);

  const beginInlineRename = useCallback((item: FileItem, paneId: 'left' | 'right') => {
    if (isPortableDeviceRoot(item.path) || isPortableStorageRoot(item.path)) {
      return;
    }
    if (item.recycleBinId) {
      showToast(t.core.recycleBinRestoreFirst);
      return;
    }

    renameRequestSequence.current += 1;
    setRenameRequest({ requestId: renameRequestSequence.current, itemId: item.id, paneId });
  }, [showToast, t.core.recycleBinRestoreFirst]);

  const handleRenameRequestHandled = useCallback((requestId: number) => {
    setRenameRequest(current => current?.requestId === requestId ? null : current);
  }, []);

  const handleRenameSelected = useCallback(() => {
    const item = selectedItemsForDelete[0];
    if (!item) {
      showToast(t.core.noSelection);
      return;
    }
    beginInlineRename(item, activePane);
  }, [activePane, beginInlineRename, selectedItemsForDelete, showToast, t.core.noSelection]);

  const handleCopySelectedPaths = useCallback(async (items: FileItem[]) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(items.map(item => item.path).join('\n'));
      showToast(
        plural(language, items.length, t.sidebar.copyPathSuccess, t.sidebar.copyPathsSuccess),
        items.length === 1 ? items[0].path : undefined,
      );
    } catch {
      showToast(plural(language, items.length, t.sidebar.copyPathFailure, t.sidebar.copyPathsFailure));
    }
  }, [showToast, t.sidebar.copyPathFailure, t.sidebar.copyPathSuccess, t.sidebar.copyPathsFailure, t.sidebar.copyPathsSuccess]);

  const handleCopyFolderPath = useCallback(async (path: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(path);
      showToast(t.sidebar.copyPathSuccess, path);
    } catch {
      showToast(t.sidebar.copyPathFailure);
    }
  }, [showToast, t.sidebar.copyPathFailure, t.sidebar.copyPathSuccess]);

  /* Items eligible for Explorer's own Shell context menu: plain filesystem paths, the
     Shell-backed virtual locations (This PC, Network, Recycle Bin), never recycle bin
     entries or portable devices. */
  const shellMenuSupportedPath = useCallback((path: string) => isUncPath(path)
    || /^[a-zA-Z]:[\\/]/.test(path)
    || path === SYSTEM_HOME_PATH
    || path === NETWORK_PATH
    || path === RECYCLE_BIN_PATH, []);

  const handleEjectPortableDrive = useCallback(async (rootPath: string) => {
    if (!isTauriDesktop()) return;
    try {
      await ejectNativePortableDevice(rootPath);
      showToast(t.core.driveEjected);
    } catch (error) {
      showToast(t.core.driveEjectFailed.replace('{reason}', String(error)));
    }
  }, [showToast, t.core.driveEjected, t.core.driveEjectFailed]);

  /* Copy path from the toolbar or Alt+C: the selection when there is one, the folder
     otherwise, which is what Explorer's own "Copy as path" does on an empty background. */
  const handleCopyPath = useCallback(() => {
    if (selectedItemsForDelete.length > 0) {
      void handleCopySelectedPaths(selectedItemsForDelete);
      return;
    }
    const folderPath = currentTab.currentPath;
    if (!folderPath || folderPath.startsWith('::')) return;
    void handleCopyFolderPath(folderPath);
  }, [currentTab.currentPath, handleCopyFolderPath, handleCopySelectedPaths, selectedItemsForDelete]);

  const handleOpenWindowsProperties = useCallback(async (item: FileItem | null) => {
    if (!item || !isTauriDesktop()) return;
    try {
      await showNativeFileProperties(item.path);
    } catch {
      showToast(t.preview.windowsPropertiesFailed);
    }
  }, [showToast, t.preview.windowsPropertiesFailed]);

  const openAttributesModal = useCallback((itemsOverride?: FileItem[]) => {
    if (!isTauriDesktop()) return;
    const focusedItem = currentTab.focusedId ? filesById.get(currentTab.focusedId) : undefined;
    const candidates =
      itemsOverride && itemsOverride.length > 0
        ? itemsOverride
        : selectedItemsForDelete.length > 0
          ? selectedItemsForDelete
          : focusedItem
            ? [focusedItem]
            : [];
    const eligible = candidates.filter(
      item =>
        item.path &&
        !item.recycleBinId &&
        !item.path.startsWith('::') &&
        !isPortablePath(item.path) &&
        !isUncServerRoot(item.path),
    );
    if (eligible.length === 0) return;
    setAttributesModalItems(eligible);
  }, [currentTab.focusedId, filesById, selectedItemsForDelete]);

  const handleApplyFileAttributes = useCallback(async (request: FileMetadataUpdateRequest) => {
    if (!isTauriDesktop()) {
      return { applied: false, errorMessage: t.core.desktopFileOperationsOnly };
    }
    if (isFileOperationBusy) {
      return { applied: false, errorMessage: t.fileAttributes.applyFailed };
    }
    setIsFileOperationBusy(true);
    const startedAt = Date.now();
    try {
      const result = await updateNativeFileMetadataBatch(request);
      const updatedCount = result.updatedPaths.length;
      const failedCount = result.failures.length;
      recordTransferOperation({
        kind: 'attributes',
        sourcePaths: request.paths,
        targetPath: getParentPath(request.paths[0] ?? ''),
        status: updatedCount === 0 && failedCount > 0 ? 'failed' : 'completed',
        startedAt,
        itemsCompleted: updatedCount,
        totalItems: Math.max(request.paths.length, updatedCount + failedCount),
        resultPath: result.updatedPaths.length === 1 ? result.updatedPaths[0] : undefined,
        completedPaths: result.updatedPaths,
        failures: result.failures,
      });

      if (result.previousSnapshots.length > 0) {
        const firstPath = result.previousSnapshots[0].path;
        pushUndoAction({
          kind: 'attributes',
          name: result.previousSnapshots.length === 1 ? (firstPath.split(/[\\/]/).filter(Boolean).pop() ?? '') : '',
          count: result.previousSnapshots.length,
          canUndo: true,
          undo: { type: 'attributes', entries: result.previousSnapshots },
        });
      }

      if (result.updatedPaths.length > 0) {
        const affectedParents = Array.from(new Set(result.updatedPaths.map(getParentPath).filter(Boolean)));
        await refreshChangedDirectories(affectedParents, {
          skipFlatInvalidation: request.subfolderDepth === null && request.hidden === 'unchanged',
        });
      }

      if (updatedCount === 0 && failedCount === 0) {
        return { applied: false, errorMessage: t.fileAttributes.nothingMatched };
      }
      if (updatedCount === 0 && failedCount > 0) {
        return { applied: false, errorMessage: t.fileAttributes.applyFailed };
      }

      if (failedCount > 0) {
        showToast(
          t.fileAttributes.partialFailure
            .replace('{updated}', String(updatedCount))
            .replace('{failed}', String(failedCount)),
        );
      } else {
        showToast(
          plural(
            language,
            updatedCount,
            t.fileAttributes.successOne,
            t.fileAttributes.successMany.replace('{count}', String(updatedCount)),
          ),
        );
      }
      return { applied: true };
    } catch {
      return { applied: false, errorMessage: t.fileAttributes.applyFailed };
    } finally {
      setIsFileOperationBusy(false);
    }
  }, [isFileOperationBusy, pushUndoAction, recordTransferOperation, refreshChangedDirectories, showToast, t.core.desktopFileOperationsOnly, t.fileAttributes.applyFailed, t.fileAttributes.nothingMatched, t.fileAttributes.partialFailure, t.fileAttributes.successMany, t.fileAttributes.successOne]);

  const handleApplyBatchRename = useCallback(async (renames: { id: string; original: string; renamed: string }[]): Promise<boolean> => {
    const lookup = new Map(renames.map(rename => [rename.id, rename.renamed]));
    const roots = getRootItems(allFiles, renames.map(rename => rename.id));
    const destinations = new Map<string, string>();
    const occupied = new Set<string>();

    for (const root of roots) {
      const newName = lookup.get(root.id);
      if (!newName || newName === root.name) continue;
      if (!isValidFileName(newName)) {
        showToast(t.core.invalidName);
        return false;
      }
      const destination = joinWindowsPath(getParentPath(root.path), newName).toLowerCase();
      if (occupied.has(destination) || allFiles.some(item => item.id !== root.id && item.path.toLowerCase() === destination)) {
        showToast(t.core.conflict);
        return false;
      }
      occupied.add(destination);
      destinations.set(root.id, joinWindowsPath(getParentPath(root.path), newName));
    }

    if (isTauriDesktop()) {
      if (isFileOperationBusy) return false;
      const changedRoots = roots.filter(root => destinations.has(root.id));
      if (changedRoots.length === 0) return true;
      setIsFileOperationBusy(true);
      const startedAt = Date.now();
      const renamedPaths: string[] = [];
      const undoPairs: Array<{ before: string; after: string }> = [];
      const renamedEntries: FileItem[] = [];
      const failures: string[] = [];
      try {
        for (const root of changedRoots) {
          try {
            const newName = lookup.get(root.id)!;
            const path = await renameNativeItem(root.path, newName);
            const id = `native-${encodeURIComponent(path.toLowerCase())}`;
            renamedPaths.push(path);
            if (path !== root.path) undoPairs.push({ before: root.path, after: path });
            renamedEntries.push({
              ...root,
              id,
              name: newName,
              path,
              extension: root.isFolder ? '' : getFileExtension(newName),
              type: detectFileType(newName, root.isFolder),
            });
          } catch (error) {
            failures.push(String(error));
          }
        }
        recordTransferOperation({
          kind: 'rename',
          sourcePaths: changedRoots.map(r => r.path),
          targetPath: getParentPath(changedRoots[0]?.path ?? ''),
          status: renamedPaths.length === 0 && failures.length > 0 ? 'failed' : 'completed',
          startedAt,
          itemsCompleted: renamedPaths.length,
          totalItems: changedRoots.length,
          resultPath: renamedPaths.length === 1 ? renamedPaths[0] : undefined,
          completedPaths: renamedPaths,
          error: failures.length > 0 ? failures[0] : undefined,
        });
        if (undoPairs.length > 0) {
          renameRecentPairs(undoPairs);
          pushUndoAction({
            kind: 'rename',
            name: undoPairs.length === 1 ? undoPairs[0].after.split(/[\\/]/).filter(Boolean).pop() ?? '' : '',
            count: undoPairs.length,
            canUndo: true,
            undo: { type: 'rename', pairs: undoPairs },
          });
        }
        await refreshChangedDirectories(changedRoots.map(root => getParentPath(root.path)), { skipFlatInvalidation: true });
        if (undoPairs.length > 0) {
          updateFlatDirectoriesForRenamedItems(undoPairs);
        }
        setAllFiles(previous => {
          /* Same guard as the inline rename: the refresh already lists the renamed items under
             their new paths, so only the ones it did not return are added here. */
          const kept = previous.filter(candidate => !changedRoots.some(root => isSameOrDescendantPath(candidate.path, root.path)));
          const listedKeys = new Set(kept.map(candidate => getPathKey(candidate.path)));
          return [...kept, ...renamedEntries.filter(entry => !listedKeys.has(getPathKey(entry.path)))];
        });
        const renamedIds = renamedPaths.map(path => `native-${encodeURIComponent(path.toLowerCase())}`);
        if (renamedIds.length > 0) updateActiveTab(tab => ({ ...tab, selectedIds: renamedIds, focusedId: renamedIds[0] }));
        if (failures.length > 0) {
          showToast(t.core.operationPartial
            .replace('{completed}', String(renamedPaths.length))
            .replace('{failed}', String(failures.length))
            .replace('{reason}', failures[0]));
        } else {
          showToast(t.core.itemsRenamed.replace('{count}', String(renamedPaths.length)));
        }
      } finally {
        setIsFileOperationBusy(false);
      }
      return true;
    }

    const now = new Date().toISOString();
    const undoPairs = roots
      .filter(root => destinations.has(root.id))
      .map(root => ({ before: root.path, after: destinations.get(root.id)! }));
    setAllFiles(prev => prev.map(candidate => {
      const root = roots.find(item => isSameOrDescendantPath(candidate.path, item.path));
      if (!root || !destinations.has(root.id)) return candidate;
      const newName = lookup.get(root.id)!;
      const isRoot = candidate.id === root.id;
      return {
        ...candidate,
        name: isRoot ? newName : candidate.name,
        path: rewritePathPrefix(candidate.path, root.path, destinations.get(root.id)!),
        extension: isRoot && !root.isFolder ? getFileExtension(newName) : candidate.extension,
        type: isRoot ? detectFileType(newName, root.isFolder) : candidate.type,
        lastAccessed: now,
      };
    }));
    if (undoPairs.length > 0) {
      recordTransferOperation({
        kind: 'rename',
        sourcePaths: undoPairs.map(p => p.before),
        targetPath: getParentPath(undoPairs[0]?.after ?? ''),
        status: 'completed',
        startedAt: Date.now(),
        resultPath: undoPairs.length === 1 ? undoPairs[0].after : undefined,
        completedPaths: undoPairs.map(p => p.after),
      });
      renameRecentPairs(undoPairs);
      pushUndoAction({
        kind: 'rename',
        name: undoPairs.length === 1 ? undoPairs[0].after.split(/[\\/]/).filter(Boolean).pop() ?? '' : '',
        count: undoPairs.length,
        canUndo: true,
        undo: { type: 'rename', pairs: undoPairs },
      });
    }
    showToast(t.core.itemsRenamed.replace('{count}', String(renames.length)));
    return true;
  }, [allFiles, isFileOperationBusy, language, pushUndoAction, recordTransferOperation, refreshChangedDirectories, renameRecentPairs, showToast, t.core.conflict, t.core.invalidName, t.core.operationPartial, updateActiveTab, updateFlatDirectoriesForRenamedItems]);

  const openCreateItem = useCallback((kind: NewItemKind, pane: 'left' | 'right' = activePane, suggestedName?: string) => {
    const paneTab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    if (isFileOperationBusy) return;
    const activePath = paneTab.currentPath;
    if (!activePath) {
      showToast(t.pane.noFolderOpen);
      return;
    }
    if (activePath === SYSTEM_HOME_PATH || activePath === RECYCLE_BIN_PATH || activePath === RECENT_PATH) {
      showToast(t.pane.chooseRealFolderFirst);
      return;
    }
    if (isPortableDeviceRoot(activePath)) {
      showToast(t.pane.portableChooseStorageFirst);
      return;
    }
    if (kind === 'shortcut' && isPortablePath(activePath)) {
      return;
    }
    if (kind !== 'folder' && !isTauriDesktop()) {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }
    setPendingCreateItem({ kind, pane, parentPath: activePath, suggestedName });
  }, [activeLeftTabIndex, activePane, activeRightTabIndex, isFileOperationBusy, leftTabs, rightTabs, showToast, t.core.desktopFileOperationsOnly, t.pane.chooseRealFolderFirst, t.pane.noFolderOpen, t.pane.portableChooseStorageFirst]);


  const openZipCreation = useCallback((items: FileItem[], targetPath: string, pane: 'left' | 'right') => {
    if (!isTauriDesktop()) {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }
    if (!targetPath || targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH || isPortablePath(targetPath)) {
      showToast(t.pane.chooseRealFolderFirst);
      return;
    }
    if (items.some(item => isPortablePath(item.path))) {
      showToast(t.pane.chooseRealFolderFirst);
      return;
    }
    if (items.some(item => item.recycleBinId)) {
      showToast(t.core.recycleBinRestoreFirst);
      return;
    }
    const roots = getRootItems(items, items.map(item => item.id));
    if (roots.length === 0) {
      showToast(t.core.noSelection);
      return;
    }
    const singleStem = roots[0].isFolder ? roots[0].name : roots[0].name.replace(/\.[^.]+$/, '') || roots[0].name;
    const defaultName = roots.length === 1 ? singleStem + '.zip' : t.contextMenu.zipDefaultName;
    setPendingZipCreation({
      sourcePaths: roots.map(item => item.path),
      targetPath,
      pane,
      defaultName,
    });
  }, [showToast, t.contextMenu.zipDefaultName, t.core.desktopFileOperationsOnly, t.core.noSelection, t.core.recycleBinRestoreFirst, t.pane.chooseRealFolderFirst]);

  const handleCreateZip = useCallback((archiveName: string, targetPath: string) => {
    const request = pendingZipCreation;
    if (!request) return;
    if (!targetPath || targetPath === SYSTEM_HOME_PATH || targetPath === RECYCLE_BIN_PATH || targetPath === RECENT_PATH || isPortablePath(targetPath) || request.sourcePaths.some(path => isPortablePath(path))) {
      showToast(t.pane.chooseRealFolderFirst);
      return;
    }
    let name = archiveName.trim();
    if (!isValidFileName(name)) {
      showToast(t.core.invalidName);
      return;
    }
    if (!name.toLowerCase().endsWith('.zip')) name += '.zip';
    if (!isValidFileName(name)) {
      showToast(t.core.invalidName);
      return;
    }
    queueNativeTransfer('compress', request.sourcePaths, targetPath, {
      selectionPane: request.pane,
      archiveName: name,
    });
    setPendingZipCreation(null);
  }, [pendingZipCreation, queueNativeTransfer, showToast, t.core.invalidName, t.pane.chooseRealFolderFirst]);

  const handleNewFolder = useCallback((suggestedName?: string | unknown, pane: 'left' | 'right' = activePane) => {
    const cleanName = typeof suggestedName === 'string' ? suggestedName : undefined;
    const cleanPane = (pane === 'left' || pane === 'right') ? pane : activePane;
    openCreateItem('folder', cleanPane, cleanName);
  }, [activePane, openCreateItem]);

  const handleCreateItem = useCallback(async ({ name, targetPath }: { name: string; targetPath: string }) => {
    const request = pendingCreateItem;
    if (!request || isFileOperationBusy) return;
    let itemName = name.trim();
    if (!isValidFileName(itemName)) {
      showToast(t.core.invalidName);
      return;
    }
    if (request.kind === 'text-file' && !/\.[^\.]+$/.test(itemName)) itemName += '.txt';
    if (request.kind === 'shortcut' && !itemName.toLowerCase().endsWith('.lnk')) itemName += '.lnk';
    if (!isValidFileName(itemName)) {
      showToast(t.core.invalidName);
      return;
    }
    if (request.kind === 'shortcut' && !targetPath.trim()) {
      showToast(t.core.shortcutTargetRequired);
      return;
    }
    const existingNames = getChildItems(allFiles, request.parentPath).map(item => item.name);
    const uniqueName = getUniqueName(itemName, existingNames);
    if (!isTauriDesktop() && request.kind !== 'folder') {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }

    setIsFileOperationBusy(true);
    const startedAt = Date.now();
    try {
      let created: { path: string; name: string };
      let refreshedEntry: FileItem | undefined;
      if (isTauriDesktop()) {
        created = request.kind === 'folder'
          ? await createNativeDirectory(request.parentPath, uniqueName)
          : request.kind === 'text-file'
            ? await createNativeTextFile(request.parentPath, uniqueName)
            : await createNativeShortcut(request.parentPath, uniqueName, targetPath.trim());
        recordTransferOperation({
          kind: 'create',
          sourcePaths: [created.path],
          targetPath: request.parentPath,
          status: 'completed',
          startedAt,
          archiveName: request.kind,
          resultPath: created.path,
          completedPaths: [created.path],
        });
        const isPortableTarget = isPortablePath(created.path);
        pushUndoAction({
          kind: 'create',
          name: created.name,
          count: 1,
          canUndo: !isPortableTarget,
          blockedReason: isPortableTarget ? t.toolbar.undoRecycleUnavailable : undefined,
          undo: isPortableTarget ? null : { type: 'remove', paths: [created.path] },
        });
        await refreshChangedDirectories([request.parentPath], { skipFlatInvalidation: true });
        const refreshedListing = await listNativeDirectory(request.parentPath);
        refreshedEntry = refreshedListing.entries.find(item => getPathKey(item.path) === getPathKey(created.path));
      } else {
        const now = new Date().toISOString();
        const nowMs = Date.now();
        const virtualEntry: FileItem = {
          id: createOperationId('folder'),
          name: uniqueName,
          path: joinWindowsPath(request.parentPath, uniqueName),
          isFolder: true,
          type: 'folder',
          size: 0,
          modifiedDate: now.replace('T', ' ').slice(0, 16),
          createdDate: now.replace('T', ' ').slice(0, 16),
          modifiedAtMs: nowMs,
          createdAtMs: nowMs,
          lastAccessed: now,
          extension: '',
        };
        setAllFiles(previous => [...previous, virtualEntry]);
        updatePaneTab(request.pane, tab => ({ ...tab, selectedIds: [virtualEntry.id], focusedId: virtualEntry.id }));
        recordTransferOperation({
          kind: 'create',
          sourcePaths: [virtualEntry.path],
          targetPath: request.parentPath,
          status: 'completed',
          startedAt,
          archiveName: request.kind,
          resultPath: virtualEntry.path,
          completedPaths: [virtualEntry.path],
        });
        pushUndoAction({
          kind: 'create',
          name: uniqueName,
          count: 1,
          canUndo: true,
          undo: { type: 'remove-virtual', paths: [virtualEntry.path] },
        });
        setPendingCreateItem(null);
        showToast(t.core.createdFolder.replace('{name}', uniqueName));
        return;
      }

      const createdId = `native-${encodeURIComponent(created.path.toLowerCase())}`;
      const createdAtMs = Date.now();
      const extension = request.kind === 'folder' ? '' : getFileExtension(created.name);
      const createdEntry: FileItem = refreshedEntry ?? {
        id: createdId,
        name: created.name,
        path: created.path,
        isFolder: request.kind === 'folder',
        type: request.kind === 'folder' ? 'folder' : detectFileType(created.name, false),
        size: 0,
        modifiedDate: formatLocalDateTime(createdAtMs),
        createdDate: formatLocalDateTime(createdAtMs),
        modifiedAtMs: createdAtMs,
        createdAtMs,
        extension,
      };
      setAllFiles(previous => [
        ...previous.filter(item => getPathKey(item.path) !== getPathKey(created.path)),
        createdEntry,
      ]);
      updateFlatDirectoriesForAddedItems([createdEntry]);
      updatePaneTab(request.pane, tab => ({ ...tab, selectedIds: [createdId], focusedId: createdId }));
      setPendingCreateItem(null);
      const successMessage = request.kind === 'folder'
        ? t.core.createdFolder
        : request.kind === 'text-file'
          ? t.core.createdFile
          : t.core.createdShortcut;
      showToast(successMessage.replace('{name}', created.name));
    } catch (error) {
      recordTransferOperation({
        kind: 'create',
        sourcePaths: [joinWindowsPath(request.parentPath, uniqueName)],
        targetPath: request.parentPath,
        status: 'failed',
        startedAt,
        archiveName: request.kind,
        error: String(error),
      });
      showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
    } finally {
      setIsFileOperationBusy(false);
    }
  }, [allFiles, isFileOperationBusy, pendingCreateItem, pushUndoAction, recordTransferOperation, refreshChangedDirectories, showToast, t.core.createdFile, t.core.createdFolder, t.core.createdShortcut, t.core.desktopFileOperationsOnly, t.core.invalidName, t.core.operationFailedWithReason, t.core.shortcutTargetRequired, t.toolbar.undoRecycleUnavailable, updateFlatDirectoriesForAddedItems, updatePaneTab]);

  /* Deletes the given paths. Shared by the dialog, the remembered answer and the drop-to-recycle
     flows, so all of them update the list, the toast and the undo stack in exactly the same way. */
  const performDelete = useCallback(async (paths: string[], permanentlyDelete: boolean) => {
    if (isFileOperationBusy || paths.length === 0) return;
    setIsFileOperationBusy(true);
    const jobId = recordTransferOperation({
      kind: permanentlyDelete ? 'delete' : 'recycle',
      sourcePaths: paths,
      targetPath: permanentlyDelete ? '' : RECYCLE_BIN_PATH,
      status: 'running',
      startedAt: Date.now(),
      itemsCompleted: 0,
      totalItems: paths.length,
    });
    try {
      const { removedPaths, failures, recycledIds } = permanentlyDelete
        ? await permanentlyDeleteNativeItems(paths).then(result => ({
          removedPaths: result.completedPaths,
          failures: result.failures,
          recycledIds: new Map<string, string>(),
        }))
        : await moveNativeItemsToRecycleBin(paths).then(result => ({
          removedPaths: result.recycledPaths,
          failures: result.failures,
          recycledIds: new Map(result.recycled.map(entry => [getPathKey(entry.path), entry.id])),
        }));
      updateTransferOperation(jobId, op => ({
        ...op,
        status: failures.length > 0 && removedPaths.length === 0 ? 'failed' : 'completed',
        itemsCompleted: removedPaths.length,
        totalItems: paths.length,
        completedPaths: removedPaths,
        failures,
        finishedAt: Date.now(),
        error: failures.length > 0 ? failures.map(f => `${f.path}: ${f.error}`).join(', ') : undefined,
      }));
      const removedIds = new Set(
        allFiles
          .filter(item => removedPaths.some(rootPath => isSameOrDescendantPath(item.path, rootPath)))
          .map(item => item.id)
      );
      if (removedPaths.length > 0) {
        const removedPathKeys = new Set(removedPaths.map(getPathKey));
        const removedByParent = new Map<string, FileItem[]>();
        const foundKeys = new Set<string>();
        for (const item of allFiles) {
          const itemKey = getPathKey(item.path);
          if (!removedPathKeys.has(itemKey)) continue;
          foundKeys.add(itemKey);
          const parentKey = getPathKey(getParentPath(item.path));
          const group = removedByParent.get(parentKey);
          if (group) group.push(item);
          else removedByParent.set(parentKey, [item]);
        }
        const missingParents = removedPaths
          .filter(path => !foundKeys.has(getPathKey(path)))
          .map(getParentPath);
        for (const loadedKey of [...nativeLoadedDirectories.current]) {
          if (removedPaths.some(rootPath => isSameOrDescendantPath(loadedKey, rootPath))) {
            nativeLoadedDirectories.current.delete(loadedKey);
          }
        }
        removePathsFromFlatDirectories(removedPaths);
        suppressWatchedDirectoryPaths(removedPaths.map(getParentPath));
        removeRecentPaths(removedPaths);
        setAllFiles(previous => previous.filter(item => !removedPaths.some(rootPath => isSameOrDescendantPath(item.path, rootPath))));
        setNativeDirectories(previous => {
          let next: Record<string, NativeDirectoryState> | null = null;
          for (const dirKey of Object.keys(previous)) {
            if (removedPaths.some(rootPath => isSameOrDescendantPath(dirKey, rootPath))) {
              next ??= { ...previous };
              delete next[dirKey];
            }
          }
          for (const [parentKey, removedDirect] of removedByParent) {
            const current = (next ?? previous)[parentKey];
            if (!current) continue;
            next ??= { ...previous };
            next[parentKey] = {
              ...current,
              nextOffset: Math.max(0, current.nextOffset - removedDirect.length),
              counts: current.counts
                ? adjustDirectoryCountsForRemovedItems(current.counts, removedDirect)
                : current.counts,
            };
          }
          return next ?? previous;
        });
        if (missingParents.length > 0) {
          void refreshChangedDirectories(missingParents);
        }
        const clearRemovedSelections = (tabs: TabState[]) => tabs.map(tab => ({
          ...tab,
          selectedIds: tab.selectedIds.filter(id => !removedIds.has(id)),
          focusedId: tab.focusedId && removedIds.has(tab.focusedId) ? null : tab.focusedId,
        }));
        setLeftTabs(clearRemovedSelections);
        setRightTabs(clearRemovedSelections);
        void refreshDriveCapacities({ includePortable: removedPaths.some(isPortablePath) });
      }

      if (removedPaths.length > 0) {
        if (permanentlyDelete) {
          pushUndoAction({
            kind: 'permanent-delete',
            name: removedPaths[0].split(/[\\/]/).filter(Boolean).pop() ?? '',
            count: removedPaths.length,
            canUndo: false,
            blockedReason: t.toolbar.undoUnavailable,
            undo: null,
          });
        } else {
          /* Windows hands back the Recycle Bin identifier as it moves each item, so the undo
             entry is usable the moment the list updates. Reading the identifiers back from the
             bin instead meant enumerating a Shell page of 400 entries (four property reads
             each) — seconds, and the fresh item usually was not even in the first page, so the
             entry sat at "preparing" forever. */
          const restoreItems = removedPaths.flatMap(path => {
            const id = recycledIds.get(getPathKey(path));
            return id ? [{ id, originalPath: path }] : [];
          });
          pushUndoAction({
            kind: 'recycle',
            name: '',
            count: restoreItems.length > 0 ? restoreItems.length : removedPaths.length,
            canUndo: restoreItems.length > 0,
            blockedReason: restoreItems.length > 0 ? undefined : t.toolbar.undoRecycleUnavailable,
            undo: restoreItems.length > 0 ? { type: 'restore', items: restoreItems } : null,
          });
        }
      }

      if (failures.length > 0) {
        showToast(permanentlyDelete
          ? t.core.permanentDeletePartial
            .replace('{deleted}', String(removedPaths.length))
            .replace('{failed}', String(failures.length))
          : t.core.deletePartial
            .replace('{moved}', String(removedPaths.length))
            .replace('{failed}', String(failures.length)));
      } else {
        showToast(permanentlyDelete
          ? t.core.permanentlyDeletedCount.replace('{count}', String(removedPaths.length))
          : t.core.deletedCount.replace('{count}', String(removedPaths.length)));
      }
      setPendingDeleteItems([]);
      if (!permanentlyDelete) {
        void refreshRecycleBinStatus();
        /* Re-listing the bin is another full Shell page. Pay it only when the bin is on
           screen; otherwise mark it stale so opening it reloads. */
        if ([...leftTabs, ...rightTabs].some(tab => tab.currentPath === RECYCLE_BIN_PATH)) {
          void refreshRecycleBinContents();
        } else {
          recycleBinLoaded.current = false;
        }
      }
    } catch (error) {
      updateTransferOperation(jobId, op => ({
        ...op,
        status: 'failed',
        finishedAt: Date.now(),
        error: String(error),
      }));
      showToast(permanentlyDelete ? t.core.permanentDeleteFailed : t.core.deleteFailed);
    } finally {
      setIsFileOperationBusy(false);
    }
  }, [allFiles, isFileOperationBusy, leftTabs, pushUndoAction, recordTransferOperation, refreshChangedDirectories, refreshDriveCapacities, refreshRecycleBinContents, refreshRecycleBinStatus, removePathsFromFlatDirectories, removeRecentPaths, rightTabs, showToast, suppressWatchedDirectoryPaths, t.core.deleteFailed, t.core.deletePartial, t.core.deletedCount, t.core.permanentDeleteFailed, t.core.permanentDeletePartial, t.core.permanentlyDeletedCount, t.toolbar.undoRecycleUnavailable, t.toolbar.undoUnavailable, updateTransferOperation]);
  performDeleteRef.current = performDelete;

  const handleDeleteSelected = useCallback((itemsToDelete?: FileItem[], options: { permanently?: boolean } = {}) => {
    if (!isTauriDesktop()) {
      showToast(t.core.desktopFileOperationsOnly);
      return;
    }
    const selectedItems = itemsToDelete ?? selectedItemsForDelete;
    if (selectedItems.some(item => item.recycleBinId)) {
      showToast(t.core.recycleBinRestoreFirst);
      return;
    }
    const idsToDelete = selectedItems.map(item => item.id);
    const roots = getRootItems(allFiles, idsToDelete)
      .filter(item => !isPortableDeviceRoot(item.path) && !isPortableStorageRoot(item.path));
    if (roots.length === 0) {
      showToast(t.core.noSelection);
      return;
    }
    if (roots.some(item => isPortablePath(item.path))) {
      if (!deleteConfirmation.ask && deleteConfirmation.permanently) {
        void performDelete(roots.map(item => item.path), true);
        return;
      }
      setPendingDeletePermanent(true);
      setPendingDeleteItems(roots);
      return;
    }
    /* The dialog was dismissed for good: run the remembered answer straight away. Shift does
       not override it — the promise made when the box was ticked was "always do this", and a
       silent switch to permanent deletion would break it. */
    if (!deleteConfirmation.ask) {
      void performDelete(roots.map(item => item.path), deleteConfirmation.permanently);
      return;
    }
    setPendingDeletePermanent(options.permanently ?? false);
    setPendingDeleteItems(roots);
  }, [allFiles, deleteConfirmation, performDelete, selectedItemsForDelete, showToast, t.core.desktopFileOperationsOnly, t.core.noSelection, t.core.recycleBinRestoreFirst]);

  const handleConfirmDelete = useCallback((permanentlyDelete = false, rememberChoice = false) => {
    if (rememberChoice) {
      const next = { ask: false, permanently: permanentlyDelete };
      setDeleteConfirmation(next);
      writeDeleteConfirmation(next);
    }
    void performDelete(pendingDeleteItems.map(item => item.path), permanentlyDelete);
  }, [pendingDeleteItems, performDelete]);

  const handleDeleteConfirmationChange = useCallback((next: DeleteConfirmationPreference) => {
    setDeleteConfirmation(next);
    writeDeleteConfirmation(next);
  }, []);

  const handleRequestEmptyRecycleBin = useCallback(() => {
    if (!recycleBinStatus?.available || recycleBinStatus.itemCount === 0) return;
    setIsEmptyRecycleBinConfirmOpen(true);
  }, [recycleBinStatus]);

  const handleConfirmEmptyRecycleBin = useCallback(async () => {
    if (isRecycleBinBusy) return;
    setIsRecycleBinBusy(true);
    const emptiedCount = recycleBinStatus?.itemCount ?? 0;
    const jobId = recordTransferOperation({
      kind: 'delete',
      sourcePaths: [RECYCLE_BIN_PATH],
      targetPath: '',
      status: 'running',
      startedAt: Date.now(),
      itemsCompleted: 0,
      totalItems: emptiedCount,
    });
    try {
      await emptyNativeRecycleBin();
      updateTransferOperation(jobId, op => ({
        ...op,
        status: 'completed',
        itemsCompleted: emptiedCount,
        finishedAt: Date.now(),
      }));
      if (emptiedCount > 0) {
        pushUndoAction({
          kind: 'permanent-delete',
          name: '',
          count: emptiedCount,
          canUndo: false,
          blockedReason: t.toolbar.undoUnavailable,
          undo: null,
        });
      }
      setIsEmptyRecycleBinConfirmOpen(false);
      showToast(t.core.recycleBinEmptied);
      void refreshDriveCapacities();
      void refreshRecycleBinStatus();
      void refreshRecycleBinContents();
    } catch (error) {
      updateTransferOperation(jobId, op => ({
        ...op,
        status: 'failed',
        finishedAt: Date.now(),
        error: String(error),
      }));
      showToast(t.core.recycleBinEmptyFailed);
      void refreshDriveCapacities();
      void refreshRecycleBinStatus();
      void refreshRecycleBinContents();
    } finally {
      setIsRecycleBinBusy(false);
    }
  }, [isRecycleBinBusy, pushUndoAction, recordTransferOperation, recycleBinStatus?.itemCount, refreshDriveCapacities, refreshRecycleBinContents, refreshRecycleBinStatus, showToast, t.core.recycleBinEmptied, t.core.recycleBinEmptyFailed, t.toolbar.undoUnavailable, updateTransferOperation]);

  const handleRestoreRecycleBinItems = useCallback(async (items: FileItem[]) => {
    if (recycleBinRestoreInFlight.current || recycleBinListingInFlight.current) return;
    const requests = items.flatMap(item => item.recycleBinId && item.originalPath
      ? [{ id: item.recycleBinId }]
      : []);
    const unavailableCount = items.length - requests.length;
    if (requests.length === 0) {
      showToast(t.core.recycleBinRestoreFailed);
      return;
    }

    recycleBinRestoreInFlight.current = true;
    const sourcePaths = items.map(item => item.originalPath ?? item.name);
    const targetFolder = items[0]?.originalPath ? getParentPath(items[0].originalPath) : '';
    const jobId = recordTransferOperation({
      kind: 'restore',
      sourcePaths,
      targetPath: targetFolder,
      status: 'running',
      startedAt: Date.now(),
      itemsCompleted: 0,
      totalItems: requests.length,
    });
    try {
      const result = await restoreNativeRecycleBinItems(requests);
      const restoredIds = new Set(result.restoredIds);
      const restoredItems = items.filter(item => item.recycleBinId && restoredIds.has(item.recycleBinId));
      updateTransferOperation(jobId, op => ({
        ...op,
        status: result.restoredIds.length === 0 ? 'failed' : 'completed',
        itemsCompleted: result.restoredIds.length,
        totalItems: requests.length,
        completedPaths: restoredItems.map(i => i.originalPath ?? i.path),
        failures: result.failures,
        finishedAt: Date.now(),
        error: result.failures.length > 0 ? result.failures.map(f => `${f.path}: ${f.error}`).join(', ') : undefined,
      }));
      if (restoredItems.length > 0) {
        pushUndoAction({
          kind: 'restore',
          name: restoredItems.length === 1 ? restoredItems[0].name : '',
          count: restoredItems.length,
          canUndo: true,
          undo: { type: 'remove', paths: restoredItems.map(item => item.originalPath ?? item.path) },
        });
      }
      const restoredFrontendIds = new Set(items
        .filter(item => item.recycleBinId && restoredIds.has(item.recycleBinId))
        .map(item => item.id));
      const restoredOriginalPaths = items
        .filter(item => item.recycleBinId && restoredIds.has(item.recycleBinId) && item.originalPath)
        .map(item => item.originalPath!);
      const restoredOriginalParents = restoredOriginalPaths.map(getParentPath);
      if (restoredFrontendIds.size > 0) {
        const clearRestoredSelections = (tabs: TabState[]) => tabs.map(tab => ({
          ...tab,
          selectedIds: tab.selectedIds.filter(id => !restoredFrontendIds.has(id)),
          focusedId: tab.focusedId && restoredFrontendIds.has(tab.focusedId) ? null : tab.focusedId,
        }));
        setLeftTabs(clearRestoredSelections);
        setRightTabs(clearRestoredSelections);
      }

      if (restoredOriginalParents.length > 0) {
        void updateFlatDirectoriesForRestoredPaths(restoredOriginalPaths);
        void refreshChangedDirectories(restoredOriginalParents, { skipFlatInvalidation: true });
      } else if (result.restoredIds.length > 0) {
        void refreshDriveCapacities();
      }
      void refreshRecycleBinStatus();
      void refreshRecycleBinContents();
      const failedCount = result.failures.length + unavailableCount;
      if (result.restoredIds.length === 0) {
        const reason = result.failures[0]?.error;
        showToast(reason
          ? t.core.recycleBinRestoreFailedWithReason.replace('{reason}', reason)
          : t.core.recycleBinRestoreFailed);
      } else if (failedCount > 0) {
        showToast(t.core.recycleBinRestorePartial
          .replace('{restored}', String(result.restoredIds.length))
          .replace('{failed}', String(failedCount)));
      } else {
        showToast(t.core.recycleBinRestored.replace('{count}', String(result.restoredIds.length)));
      }
    } catch (error) {
      updateTransferOperation(jobId, op => ({
        ...op,
        status: 'failed',
        finishedAt: Date.now(),
        error: String(error),
      }));
      void refreshRecycleBinStatus();
      void refreshRecycleBinContents();
      showToast(t.core.recycleBinRestoreFailed);
    } finally {
      recycleBinRestoreInFlight.current = false;
    }
  }, [pushUndoAction, recordTransferOperation, refreshChangedDirectories, refreshDriveCapacities, refreshRecycleBinContents, refreshRecycleBinStatus, showToast, t.core.recycleBinRestoreFailed, t.core.recycleBinRestoreFailedWithReason, t.core.recycleBinRestorePartial, t.core.recycleBinRestored, updateFlatDirectoriesForRestoredPaths, updateTransferOperation]);

  const handleOpenRecycleBin = useCallback(async () => {
    await handleNavigate(RECYCLE_BIN_PATH, activePane);
  }, [activePane, handleNavigate]);

  const handleOpenDrive = useCallback((path: string, openInNewTab = sidebarLocationsOpenInNewTab) => {
    if (isTauriDesktop()) {
      // Opening a drive from the sidebar is an explicit request to leave a
      // previously selected-folder scope, but it should still be normal tab
      // navigation so Back/Forward retain their per-tab history.
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
    }
    void handleNavigate(path, activePane, false, openInNewTab);
  }, [activePane, handleNavigate, sidebarLocationsOpenInNewTab]);

  const addCustomQuickAccessPath = useCallback((path: string, name: string) => {
    if (customQuickAccess.length >= MAX_CUSTOM_QUICK_ACCESS_ITEMS) {
      showToast(t.sidebar.quickAccessLimitReached);
      return;
    }

    const normalizedPath = normalizeWindowsPath(path);
    const pathKey = getPathKey(normalizedPath);
    if (sidebarQuickAccess.some(item => getPathKey(item.path) === pathKey)) {
      showToast(t.sidebar.quickAccessAlreadyExists);
      return;
    }

    const id = 'custom-quick-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
    const item: QuickAccessItem = {
      id,
      name: name.trim().slice(0, 80) || normalizedPath,
      path: normalizedPath,
      icon: 'folder',
      isCustom: true,
    };
    setCustomQuickAccess(previous => [...previous, item]);
    showToast(t.sidebar.quickAccessAdded.replace('{name}', item.name));
  }, [customQuickAccess.length, showToast, sidebarQuickAccess, t.sidebar.quickAccessAdded, t.sidebar.quickAccessAlreadyExists, t.sidebar.quickAccessLimitReached]);

  const handleAddCustomQuickAccess = useCallback(async () => {
    if (addingCustomQuickAccess.current) return;
    if (customQuickAccess.length >= MAX_CUSTOM_QUICK_ACCESS_ITEMS) {
      showToast(t.sidebar.quickAccessLimitReached);
      return;
    }

    addingCustomQuickAccess.current = true;
    try {
      let path = '';
      let name = '';
      const selectedPath = await chooseNativeFolder(t.sidebar.addQuickAccessDialogTitle);
      if (!selectedPath) return;
      path = selectedPath;
      name = path.split(/\\|\//).filter(Boolean).pop() || path;
      addCustomQuickAccessPath(path, name);
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return;
      showToast(t.sidebar.quickAccessAddFailed);
    } finally {
      addingCustomQuickAccess.current = false;
    }
  }, [addCustomQuickAccessPath, currentTab.currentPath, currentTab.title, customQuickAccess.length, showToast, t.sidebar.addQuickAccessDialogTitle, t.sidebar.quickAccessAddFailed, t.sidebar.quickAccessLimitReached, t.sidebar.quickAccessNeedFolder]);

  const handleAddFolderToQuickAccess = useCallback((item: FileItem) => {
    if (item.isFolder) addCustomQuickAccessPath(item.path, item.name);
  }, [addCustomQuickAccessPath]);
  const handleOpenCustomQuickAccess = useCallback((item: QuickAccessItem, openInNewTab = sidebarLocationsOpenInNewTab) => {
    if (item.path === SYSTEM_HOME_PATH || item.path === NETWORK_PATH) {
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
      void handleNavigate(item.path, activePane, false, openInNewTab);
      return;
    }

    if (drivesRef.current.length > 0) {
      const availableLetters = new Set(drivesRef.current.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
      const availablePortableRoots = new Set(
        drivesRef.current
          .filter(drive => drive.type === 'portable' && drive.rootPath)
          .map(drive => getPathKey(drive.rootPath!)),
      );
      if (
        isPathOnUnavailableDrive(item.path, availableLetters)
        || isPathOnUnavailablePortableDevice(item.path, availablePortableRoots)
      ) {
        showToast(t.sidebar.quickAccessDriveOfflineToast.replace('{name}', item.name));
        return;
      }
    }

    if (!systemHomeWorkspace.current && nativeRootPath.current && !isSameOrDescendantPath(item.path, nativeRootPath.current)) {
      systemHomeWorkspace.current = true;
      nativeRootPath.current = SYSTEM_HOME_PATH;
    }
    void handleNavigate(item.path, activePane, false, openInNewTab);
  }, [activePane, handleNavigate, showToast, sidebarLocationsOpenInNewTab, t.sidebar.quickAccessDriveOfflineToast]);

  const handleRenameCustomQuickAccess = useCallback((id: string, name: string) => {
    setCustomQuickAccess(previous => previous.map(item => item.id === id ? { ...item, name: name.trim().slice(0, 80) } : item));
  }, []);

  const handleRemoveCustomQuickAccess = useCallback((id: string) => {
    setCustomQuickAccess(previous => previous.filter(item => item.id !== id));
  }, []);

  const handleReorderQuickAccess = useCallback((draggedId: string, targetId: string) => {
    if (quickAccessSortMode !== 'manual' || draggedId === targetId) return;
    const reorderedIds = sidebarQuickAccess.filter(item => !isPinnedQuickAccessPath(item.path)).map(item => item.id);
    const fromIndex = reorderedIds.indexOf(draggedId);
    const toIndex = reorderedIds.indexOf(targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const [dragged] = reorderedIds.splice(fromIndex, 1);
    reorderedIds.splice(toIndex, 0, dragged);
    const visibleIds = new Set(reorderedIds);
    setQuickAccessOrder(previous => [
      ...reorderedIds,
      ...previous.filter(id => !visibleIds.has(id)),
    ]);
  }, [isPinnedQuickAccessPath, quickAccessSortMode, sidebarQuickAccess]);

  const handleMoveQuickAccess = useCallback((itemId: string, direction: -1 | 1) => {
    if (quickAccessSortMode !== 'manual') return;
    const items = sidebarQuickAccess.filter(item => !isPinnedQuickAccessPath(item.path)).map(item => item.id);
    const index = items.indexOf(itemId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= items.length) return;
    handleReorderQuickAccess(itemId, items[targetIndex]);
  }, [handleReorderQuickAccess, isPinnedQuickAccessPath, quickAccessSortMode, sidebarQuickAccess]);
  // Keyboard Shortcuts listener
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Alt+F4 quits even when the X hides CyberFiles in the tray.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'F4' || e.code === 'F4')) {
        e.preventDefault();
        e.stopPropagation();
        if (isTauriDesktop()) quitWithoutPromptRef.current();
        return;
      }

      // Win+Up / Win+Down are Windows gestures: the shell performs them and the
      // key never reaches the app. A frameless window can be left out of them,
      // so the same action runs here when the key does arrive.
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        e.stopPropagation();
        if (isTauriDesktop()) {
          const currentWindow = getCurrentWindow();
          void (async () => {
            const maximized = await currentWindow.isMaximized();
            if (e.key === 'ArrowUp') {
              if (!maximized) await invoke('toggle_maximize_main_window');
            } else if (maximized) {
              await invoke('toggle_maximize_main_window');
            } else {
              await invoke('minimize_main_window');
            }
          })().catch(error => console.error('Window gesture failed:', error));
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isCommandPaletteOpen) {
          setIsCommandPaletteOpen(false);
          return;
        }
        const activeElement = document.activeElement;
        const isEditingText = activeElement instanceof HTMLInputElement ||
          activeElement instanceof HTMLTextAreaElement ||
          (activeElement instanceof HTMLElement && activeElement.isContentEditable);
        if (isEditingText) return;
        if (
          isCloseDialogOpen || isSettingsOpen || isAboutOpen || isSearchOpen || isShortcutsOpen ||
          isBatchRenameOpen || isWorkspaceManagerOpen || isUnsavedWorkspaceChangesOpen ||
          isOnboardingOpen || isEmptyRecycleBinConfirmOpen || pendingDeleteItems.length > 0 ||
          pendingCreateItem || pendingZipCreation || pendingNetworkAuth || pendingMapNetworkDrive || renameRequest || contextMenuPos
        ) return;
        setIsCommandPaletteOpen(open => !open);
        return;
      }

      // Ctrl + J: Toggle Operations Center (single modifier: two-modifier
      // chords are reserved for system-wide hotkeys, CF-KB-001)
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (isOperationsCenterOpen) {
          setIsOperationsCenterOpen(false);
          return;
        }
        const activeElement = document.activeElement;
        const isEditingText = activeElement instanceof HTMLInputElement ||
          activeElement instanceof HTMLTextAreaElement ||
          (activeElement instanceof HTMLElement && activeElement.isContentEditable);
        if (isEditingText) return;
        if (
          isCloseDialogOpen || isSettingsOpen || isAboutOpen || isSearchOpen || isShortcutsOpen ||
          isCommandPaletteOpen || isBatchRenameOpen || attributesModalItems !== null || isWorkspaceManagerOpen ||
          isUnsavedWorkspaceChangesOpen || isOnboardingOpen || isEmptyRecycleBinConfirmOpen ||
          pendingDeleteItems.length > 0 || pendingCreateItem || pendingZipCreation || pendingNetworkAuth || pendingMapNetworkDrive || renameRequest || contextMenuPos
        ) return;
        openOperationsCenterFromUser();
        return;
      }

      if (isCommandPaletteOpen) return;
      if (isCloseDialogOpen || isSettingsOpen || isAboutOpen || isSearchOpen || isShortcutsOpen || isBatchRenameOpen || attributesModalItems !== null || pendingDeleteItems.length > 0 || pendingNetworkAuth || pendingMapNetworkDrive || isFileOperationBusy) return;

      // If typing inside an input/textarea, don't hijack keys
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        return;
      }

      // Tab: Switch active pane
      if (e.key === 'Tab') {
        e.preventDefault();
        setActivePane(prev => (prev === 'left' ? 'right' : 'left'));
        return;
      }

      // Ctrl + A: Select all visible items in the active pane
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        handleSelectAllVisible();
        return;
      }

      // Alt + C: Copy the selected paths, or the current folder path when nothing is
      // selected. Single modifier (CF-KB-001); it cannot collide with the plain
      // Ctrl+C file-copy branch below, which requires Ctrl.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        handleCopyPath();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        void handleFileClipboard(undefined, false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        void handleFileClipboard(undefined, true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        void handlePasteFiles(activePane);
        return;
      }

      // F5: Copy to opposite pane
      if (e.key === 'F5') {
        e.preventDefault();
        handleCopySelected();
        return;
      }

      // F6: Move to opposite pane
      if (e.key === 'F6') {
        e.preventDefault();
        handleMoveSelected();
        return;
      }

      // F2: Inline Rename
      if (e.key === 'F2') {
        e.preventDefault();
        handleRenameSelected();
        return;
      }

      // Alt + Enter: Open Windows Properties for the focused/selected item (or current folder)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        const targetItem =
          (currentTab.focusedId ? filesById.get(currentTab.focusedId) : undefined) ??
          selectedItemsForDelete[0] ??
          null;
        if (targetItem) {
          if (isTauriDesktop()) {
            void handleOpenWindowsProperties(targetItem);
          } else {
            touchFileAccessed(targetItem.id);
            recordRecentFile(targetItem);
            setPreviewOpen(true);
          }
        } else if (
          isTauriDesktop() &&
          currentTab.currentPath &&
          !currentTab.currentPath.startsWith('::') &&
          !isPortablePath(currentTab.currentPath)
        ) {
          void showNativeFileProperties(currentTab.currentPath).catch(() => showToast(t.preview.windowsPropertiesFailed));
        }
        return;
      }

      // Ctrl + Enter: Edit timestamps & attributes for the selected items
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        openAttributesModal();
        return;
      }

      // Ctrl + R: Batch Rename
      if ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        if (currentTab.selectedIds.length > 0) {
          setIsBatchRenameOpen(true);
        } else {
          showToast(t.core.selectOneOrMoreToRename);
        }
        return;
      }

      // Ctrl + F: Instant Full-Text & File Search
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setIsSearchOpen(true);
        return;
      }

      // F3: Toggle Preview. Space no longer toggles it: the lister uses Space
      // to select the focused item, and the preview already has F3.
      if (e.key === 'F3') {
        e.preventDefault();
        setPreviewOpen(prev => !prev);
        return;
      }

      // F7: New folder
      if (e.key === 'F7') {
        e.preventDefault();
        handleNewFolder();
        return;
      }

      // F1: About, the suite convention.
      if (e.key === 'F1') {
        e.preventDefault();
        setIsAboutOpen(true);
        return;
      }

      // ?: Shortcuts cheat sheet
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen(true);
        return;
      }

      // Delete / Supr — Shift opens the dialog with the permanent checkbox already ticked
      if (e.key === 'Delete') {
        e.preventDefault();
        handleDeleteSelected(undefined, { permanently: e.shiftKey });
        return;
      }

      // Backspace: Navigate Up
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleNavigateUp();
        return;
      }

      // Ctrl + T: Add new tab
      if ((e.ctrlKey || e.metaKey) && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        handleAddTab(activePane);
        return;
      }

      // Ctrl + W: Close current tab
      if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        handleCloseTab(activePane, activeTabIndex);
        return;
      }

      // Ctrl + Z: Undo
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        const activeItem = undoHistory[0];
        if (activeItem?.canUndo && !undoBusy) {
          e.preventDefault();
          void handleUndoAction(activeItem.id);
          return;
        }
      }

      // Ctrl + H: Toggle Show Hidden Files
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        setShowHiddenFiles(prev => !prev);
        return;
      }

      // Ctrl + E: Toggle Show File Extensions
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        setShowFileExtensions(prev => !prev);
        return;
      }

      // Ctrl + B: Toggle Flat View
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        const canToggleFlat = isTauriDesktop() && !!currentTab.currentPath && !currentTab.currentPath.startsWith('::') && !isPortablePath(currentTab.currentPath);
        if (canToggleFlat) {
          if (!currentTab.flatView && flatViewFolderCountRef.current >= FLAT_VIEW_CONFIRM_FOLDER_THRESHOLD) {
            flatViewConfirmRef.current = { pane: activePane, count: flatViewFolderCountRef.current };
            setIsFlatViewConfirmOpen(true);
          } else {
            updateActiveTab(tab => ({ ...tab, flatView: !tab.flatView, selectedIds: [], focusedId: null }));
          }
        }
        return;
      }

      // Ctrl + 1 / 2 / 3 / 4: View Modes (Details / Compact / Icons / Tiles)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        const mode = e.key === '1' ? 'details' : e.key === '2' ? 'compact' : e.key === '3' ? 'icons' : 'tiles';
        handleViewModeChange(mode);
        return;
      }

      // Ctrl + Plus / Minus: zoom the grid preview cells of the icons view
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) {
        e.preventDefault();
        const zoomLevels: IconZoomLevel[] = ['small', 'medium', 'large', 'xlarge'];
        const currentIndex = zoomLevels.indexOf(currentTab?.folderStyle?.iconZoom ?? 'medium');
        const zoomingIn = e.key === '+' || e.key === '=';
        const nextIndex = zoomingIn ? Math.min(zoomLevels.length - 1, currentIndex + 1) : Math.max(0, currentIndex - 1);
        if (nextIndex !== currentIndex) handleIconZoomChange(zoomLevels[nextIndex]);
        return;
      }

      // Ctrl + G: Toggle Relative Graphs
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        setRelativeGraphsEnabled(prev => !prev);
        return;
      }

      // Ctrl + L: Toggle the locations panel
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        setSidebarOpen(prev => !prev);
        return;
      }

      // Alt + 1 / 2 / 3: Layout Modes (Dual Vertical / Dual Horizontal / Single)
      if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
        e.preventDefault();
        const nextLayout = e.key === '1' ? 'dual-vertical' : e.key === '2' ? 'dual-horizontal' : 'single';
        setLayout(nextLayout);
        return;
      }

      // Ctrl + Shift + W: Workspace Profiles
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        setIsWorkspaceManagerOpen(true);
        return;
      }

      // Ctrl + ,: Open Settings
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(true);
        return;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    activePane,
    activeTabIndex,
    currentTab,
    allFiles,
    language,
    undoHistory,
    undoBusy,
    handleUndoAction,
    setShowHiddenFiles,
    setShowFileExtensions,
    handleViewModeChange,
    handleIconZoomChange,
    setRelativeGraphsEnabled,
    setLayout,
    handleCopySelected,
    handleMoveSelected,
    handleFileClipboard,
    handlePasteFiles,
    handleDeleteSelected,
    handleNewFolder,
    handleRenameSelected,
    handleOpenWindowsProperties,
    openAttributesModal,
    handleCopyPath,
    handleNavigateUp,
    filesById,
    selectedItemsForDelete,
    touchFileAccessed,
    recordRecentFile,
    showToast,
    t.preview.windowsPropertiesFailed,
    activeDisplayFiles,
    nativeDirectories,
    updateActiveTab,
    isCloseDialogOpen,
    isSettingsOpen,
    isAboutOpen,
    isSearchOpen,
    isShortcutsOpen,
    isCommandPaletteOpen,
    isOperationsCenterOpen,
    isBatchRenameOpen,
    attributesModalItems,
    isWorkspaceManagerOpen,
    isUnsavedWorkspaceChangesOpen,
    isOnboardingOpen,
    isEmptyRecycleBinConfirmOpen,
    pendingCreateItem,
    pendingZipCreation,
    pendingNetworkAuth,
    pendingMapNetworkDrive,
    renameRequest,
    contextMenuPos,
    pendingDeleteItems.length,
    isFileOperationBusy,
  ]);

  // Context Menu trigger
  const handleItemContextMenu = (e: React.MouseEvent, item: FileItem, pane: 'left' | 'right') => {
    e.preventDefault();
    setActivePane(pane);
    const targetTab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    if (!targetTab.selectedIds.includes(item.id)) {
      updatePaneTab(pane, t => ({ ...t, selectedIds: [item.id], focusedId: item.id }));
    }
    setContextMenuPos({
      x: e.clientX,
      y: e.clientY,
      targetItem: item,
      paneId: pane,
      /* A keyboard-opened menu (Shift+F10 / Menu key) reports detail 0 and
         button 0; a real right-click reports detail 2 and button 2. */
      openedViaKeyboard: e.detail === 0 && e.button === 0,
    });
  };

  const handleBackgroundContextMenu = (event: React.MouseEvent, pane: 'left' | 'right') => {
    event.preventDefault();
    setActivePane(pane);
    handleSelectItems(pane, []);
    setContextMenuPos({ x: event.clientX, y: event.clientY, targetItem: null, paneId: pane, openedViaKeyboard: event.detail === 0 && event.button === 0 });
  };

  const handleBackgroundDoubleClick = (_event: React.MouseEvent, pane: 'left' | 'right') => {
    setActivePane(pane);
    if (emptyAreaDoubleClickNavigatesUp) handleNavigateUp(pane);
  };

  const handleApplicationContextMenuCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const currentAtRecycleBin = currentTab.currentPath === RECYCLE_BIN_PATH;
  const selectedCount = currentAtRecycleBin ? 0 : currentTab.selectedIds.filter(id => filesById.has(id)).length;
  const selectedItemsForRename = currentTab.selectedIds.flatMap(id => {
    const item = filesById.get(id);
    return item ? [item] : [];
  });
  const leftDirectoryState = leftTabs[activeLeftTabIndex].flatView
    ? flatDirectories[getPathKey(leftTabs[activeLeftTabIndex].currentPath)]
    : nativeDirectories[getPathKey(leftTabs[activeLeftTabIndex].currentPath)];
  const rightDirectoryState = rightTabs[activeRightTabIndex].flatView
    ? flatDirectories[getPathKey(rightTabs[activeRightTabIndex].currentPath)]
    : nativeDirectories[getPathKey(rightTabs[activeRightTabIndex].currentPath)];
  const leftKnownCounts = knownDirectoryCounts(leftTabs[activeLeftTabIndex], leftDirectoryState, showHiddenFiles);
  const rightKnownCounts = knownDirectoryCounts(rightTabs[activeRightTabIndex], rightDirectoryState, showHiddenFiles);
  const activeKnownCounts = activePane === 'left' ? leftKnownCounts : rightKnownCounts;
  const currentDirectCounts = nativeDirectories[getPathKey(currentTab.currentPath)]?.counts;
  const currentDirectFolderCount = currentDirectCounts
    ? (showHiddenFiles ? currentDirectCounts.folderCount : currentDirectCounts.visibleFolderCount)
    : null;
  const flatViewLocationAvailable = isTauriDesktop() && !!currentTab.currentPath && !currentTab.currentPath.startsWith('::') && !isUncServerRoot(currentTab.currentPath) && !isPortablePath(currentTab.currentPath);
  const flatViewAvailable = flatViewLocationAvailable && (currentTab.flatView === true || (currentDirectFolderCount !== null && currentDirectFolderCount > 0));
  const flatViewTooltip = currentTab.flatView && flatViewLocationAvailable
    ? t.toolbar.flatViewDisableTooltip
    : !flatViewLocationAvailable
      ? t.toolbar.flatViewFolderOnly
      : currentDirectFolderCount === null
        ? t.toolbar.flatViewCheckingFolders
        : currentDirectFolderCount === 0
          ? t.toolbar.flatViewNoSubfolders
          : t.toolbar.flatViewTooltip;
  const flatViewNeedsConfirmation = currentTab.flatView !== true
    && (currentDirectFolderCount ?? 0) >= FLAT_VIEW_CONFIRM_FOLDER_THRESHOLD;
  flatViewFolderCountRef.current = currentDirectFolderCount ?? 0;
  /* Each pane toggles flat view on its own tab: the entry lives in that pane's
     filter bar, so availability and confirmation follow the pane, not whichever
     pane happens to be active. */
  const flatViewStateForPane = (tab: TabState, counts: ReturnType<typeof knownDirectoryCounts>) => {
    const directFolderCount = counts ? counts.folderCount : null;
    const locationAvailable = isTauriDesktop() && !!tab.currentPath && !tab.currentPath.startsWith('::') && !isUncServerRoot(tab.currentPath) && !isPortablePath(tab.currentPath);
    const active = tab.flatView === true;
    const available = locationAvailable && (active || (directFolderCount !== null && directFolderCount > 0));
    const tooltip = active && locationAvailable
      ? t.toolbar.flatViewDisableTooltip
      : !locationAvailable
        ? t.toolbar.flatViewFolderOnly
        : directFolderCount === null
          ? t.toolbar.flatViewCheckingFolders
          : directFolderCount === 0
            ? t.toolbar.flatViewNoSubfolders
            : t.toolbar.flatViewTooltip;
    return { active, available, tooltip, directFolderCount: directFolderCount ?? 0 };
  };
  const leftFlatViewState = flatViewStateForPane(leftTabs[activeLeftTabIndex], leftKnownCounts);
  const rightFlatViewState = flatViewStateForPane(rightTabs[activeRightTabIndex], rightKnownCounts);
  const toggleFlatViewForPane = (pane: 'left' | 'right') => {
    const tab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const key = getPathKey(tab.currentPath);
    if (!tab.flatView && flatDirectories[key]?.error) invalidateFlatDirectories([tab.currentPath]);
    updatePaneTab(pane, current => ({ ...current, flatView: !current.flatView, selectedIds: [], focusedId: null }));
  };
  const requestFlatViewToggle = (pane: 'left' | 'right', directFolderCount: number) => {
    if (directFolderCount >= FLAT_VIEW_CONFIRM_FOLDER_THRESHOLD) {
      flatViewConfirmRef.current = { pane, count: directFolderCount };
      setIsFlatViewConfirmOpen(true);
      return;
    }
    toggleFlatViewForPane(pane);
  };
  const applyFlatViewToggle = () => toggleFlatViewForPane(flatViewConfirmRef.current.pane);
  const handleToggleFlatView = () => {
    if (!flatViewAvailable) return;
    if (flatViewNeedsConfirmation) {
      flatViewConfirmRef.current = { pane: activePane, count: currentDirectFolderCount ?? 0 };
      setIsFlatViewConfirmOpen(true);
      return;
    }
    toggleFlatViewForPane(activePane);
  };
  const leftFlatViewProps = {
    flatViewAvailable: leftFlatViewState.available,
    flatViewTooltip: leftFlatViewState.tooltip,
    onToggleFlatView: () => requestFlatViewToggle('left', leftFlatViewState.directFolderCount),
  };
  const rightFlatViewProps = {
    flatViewAvailable: rightFlatViewState.available,
    flatViewTooltip: rightFlatViewState.tooltip,
    onToggleFlatView: () => requestFlatViewToggle('right', rightFlatViewState.directFolderCount),
  };
  const leftAtSystemHome = leftTabs[activeLeftTabIndex].currentPath === SYSTEM_HOME_PATH;
  const rightAtSystemHome = rightTabs[activeRightTabIndex].currentPath === SYSTEM_HOME_PATH;
  const leftAtRecycleBin = leftTabs[activeLeftTabIndex].currentPath === RECYCLE_BIN_PATH;
  const rightAtRecycleBin = rightTabs[activeRightTabIndex].currentPath === RECYCLE_BIN_PATH;
  const leftTransferTab = leftTabs[activeLeftTabIndex];
  const rightTransferTab = rightTabs[activeRightTabIndex];
  const leftTransferRoots = getRootItems(allFiles, leftTransferTab.selectedIds)
    .filter(item => !isPortableDeviceRoot(item.path) && !isPortableStorageRoot(item.path));
  const rightTransferRoots = getRootItems(allFiles, rightTransferTab.selectedIds)
    .filter(item => !isPortableDeviceRoot(item.path) && !isPortableStorageRoot(item.path));
  const canTransferLeftToRight = effectiveLayout !== 'single' && leftTransferRoots.length > 0 &&
    rightTransferTab.currentPath !== SYSTEM_HOME_PATH && rightTransferTab.currentPath !== RECYCLE_BIN_PATH && !isPortableDeviceRoot(rightTransferTab.currentPath);
  const canTransferRightToLeft = effectiveLayout !== 'single' && rightTransferRoots.length > 0 &&
    leftTransferTab.currentPath !== SYSTEM_HOME_PATH && leftTransferTab.currentPath !== RECYCLE_BIN_PATH && !isPortableDeviceRoot(leftTransferTab.currentPath);
  const contextPane = contextMenuPos?.paneId ?? activePane;
  const contextPaneTab = contextPane === 'left'
    ? leftTabs[activeLeftTabIndex]
    : rightTabs[activeRightTabIndex];

  /* Paths handed to Explorer's Shell context menu from the pane menu: the selection (or
     the clicked item) for item menus, the folder or virtual location itself for the
     empty-area background menu. Null hides the "Show more options" entry. */
  const contextMenuShellTargets = (() => {
    if (!contextMenuPos) return null;
    if (contextMenuPos.targetItem) {
      if (!shellMenuSupportedPath(contextMenuPos.targetItem.path)) return null;
      const targets = selectedItemsForDelete.some(item => item.id === contextMenuPos.targetItem?.id)
        ? selectedItemsForDelete
        : [contextMenuPos.targetItem];
      const paths = targets.map(item => item.path).filter(shellMenuSupportedPath);
      return paths.length > 0 ? paths : null;
    }
    return shellMenuSupportedPath(contextPaneTab.currentPath) ? [contextPaneTab.currentPath] : null;
  })();

  /* The enumerated Shell menu for the open pane context menu, rebuilt every time the
     menu opens so entries never outlive the folder state they were built from. */
  const shellMenuTargetsRef = useRef<Array<string> | null>(null);
  shellMenuTargetsRef.current = contextMenuShellTargets;
  const [shellMenuModel, setShellMenuModel] = useState<BuiltNativeShellMenu | null>(null);
  useEffect(() => {
    if (!contextMenuPos) return;
    const targets = shellMenuTargetsRef.current;
    if (!targets) {
      setShellMenuModel(null);
      return;
    }
    let cancelled = false;
    void buildNativeShellMenu(targets, contextMenuPos.x, contextMenuPos.y)
      .then(model => {
        if (cancelled) {
          void dropNativeShellMenu(model.token);
          return;
        }
        setShellMenuModel(model);
      })
      .catch(error => {
        console.error('[shell-menu] build failed', error);
        if (!cancelled) setShellMenuModel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contextMenuPos]);

  const closePaneContextMenu = useCallback(() => {
    setContextMenuPos(null);
    setShellMenuModel(previous => {
      if (previous) void dropNativeShellMenu(previous.token);
      return null;
    });
  }, []);

  const handleShellMenuVerb = useCallback((verbId: number) => {
    if (!shellMenuModel) return;
    void invokeNativeShellMenuVerb(shellMenuModel.token, verbId)
      .then(() => {
        /* Shell verbs can modify the folders they ran on; refresh the context pane
           the same way F5 does so listings never go stale after an operation. */
        if (contextMenuPos) void handleNavigate(contextPaneTab.currentPath, contextPane, true);
        void refreshDriveCapacities();
        closePaneContextMenu();
      })
      .catch(error => {
        console.error('[shell-menu] verb failed', verbId, error);
        showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
      });
  }, [closePaneContextMenu, contextPane, contextPaneTab.currentPath, contextMenuPos, handleNavigate, refreshDriveCapacities, shellMenuModel, showToast, t.core.operationFailedWithReason]);

  const saveFolderStyleForPath = (path: string, style: FolderStyle, options?: { silent?: boolean }) => {
    const key = folderStylePathKey(path);
    if (!path || path.startsWith('::')) return false;
    const folderStyle: FolderStyle = {
      viewMode: style.viewMode,
      sortField: style.sortField,
      sortOrder: style.sortOrder,
      groupBy: style.groupBy,
      ...(style.iconZoom ? { iconZoom: style.iconZoom } : {}),
    };
    const nextStyles = { ...savedFolderStyles, [key]: { ...folderStyle, displayPath: normalizeWindowsPath(path) } };
    try {
      writeSavedFolderStyles(nextStyles);
    } catch {
      showToast(t.contextMenu.folderStyleSaveFailed);
      return false;
    }
    const updateOpenTabs = (tabs: TabState[]) => tabs.map(tab => {
      if (folderStylePathKey(tab.currentPath) !== key) return tab;
      return {
        ...tab,
        ...folderStyle,
        folderStyle,
        folderStyleOnEntry: tab.folderStyleOnEntry ?? DEFAULT_FOLDER_STYLE,
      };
    });
    setSavedFolderStyles(nextStyles);
    setLeftTabs(updateOpenTabs);
    setRightTabs(updateOpenTabs);
    if (!options?.silent) showToast(t.contextMenu.folderStyleSaved);
    return true;
  };

  const removeFolderStyleForPath = (path: string) => {
    const key = folderStylePathKey(path);
    if (!savedFolderStyles[key]) return false;
    const nextStyles = { ...savedFolderStyles };
    delete nextStyles[key];
    try {
      writeSavedFolderStyles(nextStyles);
    } catch {
      showToast(t.contextMenu.folderStyleRemoveFailed);
      return false;
    }
    const updateOpenTabs = (tabs: TabState[]) => tabs.map(tab => {
      if (folderStylePathKey(tab.currentPath) !== key) return tab;
      const inheritedStyle = folderStyleLocked ? tab.folderStyleOnEntry ?? DEFAULT_FOLDER_STYLE : DEFAULT_FOLDER_STYLE;
      return {
        ...tab,
        ...styleForPath(tab.currentPath, inheritedStyle),
        folderStyle: inheritedStyle,
        folderStyleOnEntry: inheritedStyle,
      };
    });
    setSavedFolderStyles(nextStyles);
    setLeftTabs(updateOpenTabs);
    setRightTabs(updateOpenTabs);
    showToast(t.contextMenu.folderStyleRemoved);
    return true;
  };

  const saveCurrentFolderStyle = () => saveFolderStyleForPath(contextPaneTab.currentPath, getTabFolderStyle(contextPaneTab));
  const removeCurrentFolderStyle = () => removeFolderStyleForPath(contextPaneTab.currentPath);

  const isCommandLocation = (path: string) => Boolean(path) && path !== SYSTEM_HOME_PATH && path !== RECYCLE_BIN_PATH && !path.startsWith('::') && !isUncServerRoot(path);
  const currentParentPath = isCommandLocation(currentTab.currentPath) ? getParentPath(currentTab.currentPath) : '';
  const activeWorkspaceRoot = nativeRootPath.current;
  const canNavigateUpFromCurrent = currentTab.currentPath === RECYCLE_BIN_PATH || currentTab.currentPath === RECENT_PATH
    ? currentTab.historyIndex > 0 || systemHomeWorkspace.current
    : currentTab.currentPath === NETWORK_PATH
      ? currentTab.historyIndex > 0 || systemHomeWorkspace.current || currentTab.history.includes(SYSTEM_HOME_PATH)
      : currentTab.currentPath !== SYSTEM_HOME_PATH && (
        isUncServerRoot(currentTab.currentPath) ||
        ((isWindowsDriveRoot(currentTab.currentPath) || isPortableDeviceRoot(currentTab.currentPath)) && (systemHomeWorkspace.current || currentTab.history.includes(SYSTEM_HOME_PATH))) ||
        (Boolean(currentParentPath) && currentParentPath !== currentTab.currentPath && (
          systemHomeWorkspace.current || !activeWorkspaceRoot || isSameOrDescendantPath(currentParentPath, activeWorkspaceRoot)
        ))
      );
  const currentFolderIsReal = isCommandLocation(currentTab.currentPath);
  const oppositeFolderIsReal = isCommandLocation(inactiveTab.currentPath);
  const canCreateInCurrentFolder = currentFolderIsReal && !isPortableDeviceRoot(currentTab.currentPath);
  const oppositeFolderAcceptsTransfer = oppositeFolderIsReal && !isPortableDeviceRoot(inactiveTab.currentPath);
  const selectionDisabledReason = isFileOperationBusy
    ? t.commandPalette.disabled.operationBusy
    : selectedCount === 0 ? t.commandPalette.disabled.selectionRequired : undefined;
  const copyMoveDisabledReason = selectionDisabledReason ?? (
    oppositeFolderAcceptsTransfer
      ? undefined
      : isPortableDeviceRoot(inactiveTab.currentPath)
        ? t.pane.portableChooseStorageFirst
        : t.commandPalette.disabled.destinationRequired
  );
  const newFolderDisabledReason = isFileOperationBusy
    ? t.commandPalette.disabled.operationBusy
    : canCreateInCurrentFolder
      ? undefined
      : isPortableDeviceRoot(currentTab.currentPath)
        ? t.pane.portableChooseStorageFirst
        : t.commandPalette.disabled.realFolderRequired;
  const currentFolderDisabledReason = isFileOperationBusy
    ? t.commandPalette.disabled.operationBusy
    : currentFolderIsReal ? undefined : t.commandPalette.disabled.realFolderRequired;
  /* Copy path works on the selection when there is one and falls back to the folder, so it is
     only dead in a virtual location with nothing selected. */
  const copyPathEnabled = selectedCount > 0 || currentFolderIsReal;

  const handleShowCurrentFolderInExplorer = () => {
    void openFolderInWindowsExplorer(currentTab.currentPath)
      .catch(error => showToast(t.core.operationFailedWithReason.replace('{reason}', String(error))));
  };
  const handleLaunchWindowsTerminal = (terminal: WindowsTerminalOption) => {
    setLastTerminalOption(terminal);
    void openWindowsTerminalHere(currentTab.currentPath, terminal)
      .catch(error => showToast(t.core.operationFailedWithReason.replace('{reason}', String(error))));
  };
  const handleOpenWindowsSpecialFolder = (folder: WindowsSpecialFolder) => {
    if (folder.id === 'editHosts') {
      void editWindowsHostsFile()
        .catch(error => showToast(t.core.operationFailedWithReason.replace('{reason}', String(error))));
      return;
    }
    systemHomeWorkspace.current = true;
    nativeRootPath.current = SYSTEM_HOME_PATH;
    void handleNavigate(folder.path, activePane);
  };

  const paletteActions: CommandPaletteCommand[] = [
    { id: 'search-files', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.searchFiles, shortcut: 'Ctrl+F', keywords: 'find search files folders', onSelect: () => setIsSearchOpen(true) },
    { id: 'operations-center', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.operationsCenter, shortcut: 'Ctrl+J', keywords: 'operations transfers activity copy move compress queue centro operaciones', onSelect: () => toggleOperationsCenterFromUser() },
    { id: 'shortcuts', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.shortcuts, shortcut: '?', keywords: 'keyboard help keys', onSelect: () => setIsShortcutsOpen(true) },
    { id: 'settings', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.settings, keywords: 'preferences options', onSelect: () => setIsSettingsOpen(true) },
    { id: 'workspaces', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.workspaces, keywords: 'workspace profiles sessions layouts', onSelect: () => setIsWorkspaceManagerOpen(true) },
    { id: 'new-tab', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.newTab, shortcut: 'Ctrl+T', keywords: 'tab add create', onSelect: () => handleAddTab(activePane) },
    { id: 'close-tab', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.closeTab, shortcut: 'Ctrl+W', disabled: activeTabs.length <= 1 || Boolean(currentTab.lockClose), disabledReason: activeTabs.length <= 1 ? t.commandPalette.disabled.lastTab : currentTab.lockClose ? t.tabMenu.protected : undefined, keywords: 'tab remove', onSelect: () => handleCloseTab(activePane, activeTabIndex) },
    { id: 'navigate-up', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.goUp, shortcut: 'Backspace', disabled: !canNavigateUpFromCurrent, disabledReason: canNavigateUpFromCurrent ? undefined : t.commandPalette.disabled.noParentFolder, keywords: 'parent folder back up', onSelect: () => handleNavigateUp(activePane) },
    { id: 'switch-pane', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.switchPane, shortcut: 'Tab', keywords: 'left right panel', onSelect: () => setActivePane(pane => pane === 'left' ? 'right' : 'left') },
    { id: 'select-all', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.selectAll, shortcut: 'Ctrl+A', disabled: activeDisplayFiles.length === 0 && !nativeDirectories[getPathKey(currentTab.currentPath)]?.loading, disabledReason: activeDisplayFiles.length === 0 && !nativeDirectories[getPathKey(currentTab.currentPath)]?.loading ? t.commandPalette.disabled.noVisibleItems : undefined, keywords: 'select everything', onSelect: handleSelectAllVisible },
    { id: 'new-folder', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.newFolder, shortcut: 'F7', disabled: Boolean(newFolderDisabledReason), disabledReason: newFolderDisabledReason, keywords: 'create directory', onSelect: () => handleNewFolder() },
    { id: 'copy-opposite', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.copyToOther, shortcut: 'F5', disabled: Boolean(copyMoveDisabledReason), disabledReason: copyMoveDisabledReason, keywords: 'duplicate copy files', onSelect: handleCopySelected },
    { id: 'move-opposite', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.moveToOther, shortcut: 'F6', disabled: Boolean(copyMoveDisabledReason), disabledReason: copyMoveDisabledReason, keywords: 'move files transfer', onSelect: handleMoveSelected },
    { id: 'rename-selection', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.rename, shortcut: 'F2', disabled: Boolean(selectionDisabledReason), disabledReason: selectionDisabledReason, keywords: 'change name', onSelect: handleRenameSelected },
    { id: 'copy-path', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.copyPath, shortcut: 'Alt+C', disabled: !copyPathEnabled, disabledReason: copyPathEnabled ? undefined : t.commandPalette.disabled.realFolderRequired, keywords: 'clipboard path location', onSelect: handleCopyPath },
    { id: 'batch-rename', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.batchRename, shortcut: 'Ctrl+R', disabled: Boolean(selectionDisabledReason), disabledReason: selectionDisabledReason, keywords: 'multiple names', onSelect: () => setIsBatchRenameOpen(true) },
    { id: 'edit-attributes', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.editAttributes, shortcut: 'Ctrl+Enter', disabled: Boolean(selectionDisabledReason) || !isTauriDesktop() || isPortablePath(currentTab.currentPath), disabledReason: !isTauriDesktop() ? t.core.desktopFileOperationsOnly : selectionDisabledReason, keywords: 'timestamps dates created modified accessed attributes readonly hidden system fechas atributos', onSelect: () => openAttributesModal() },
    { id: 'delete-selection', group: t.commandPalette.groups.actions, label: t.commandPalette.commands.delete, shortcut: 'Delete', disabled: Boolean(selectionDisabledReason) || !isTauriDesktop(), disabledReason: !isTauriDesktop() ? t.core.desktopFileOperationsOnly : selectionDisabledReason, keywords: 'remove recycle bin', onSelect: () => handleDeleteSelected(selectedItemsForDelete) },
    { id: 'show-preview', group: t.commandPalette.groups.actions, label: previewOpen ? t.commandPalette.commands.hidePreview : t.commandPalette.commands.showPreview, shortcut: 'F3 / Space', keywords: 'properties preview pane', onSelect: () => setPreviewOpen(value => !value) },
    { id: 'show-locations', group: t.commandPalette.groups.actions, label: sidebarOpen ? t.commandPalette.commands.hideLocations : t.commandPalette.commands.showLocations, shortcut: 'Ctrl+L', keywords: 'sidebar locations quick access drives', onSelect: () => setSidebarOpen(value => !value) },
    { id: 'show-hidden', group: t.commandPalette.groups.actions, label: showHiddenFiles ? t.commandPalette.commands.hideHidden : t.commandPalette.commands.showHidden, keywords: 'hidden files folders', onSelect: () => setShowHiddenFiles(value => !value) },
    { id: 'show-extensions', group: t.commandPalette.groups.actions, label: showFileExtensions ? t.commandPalette.commands.hideExtensions : t.commandPalette.commands.showExtensions, keywords: 'file suffix type', onSelect: () => setShowFileExtensions(value => !value) },
    { id: 'relative-graphs', group: t.commandPalette.groups.actions, label: relativeGraphsEnabled ? t.commandPalette.commands.hideGraphs : t.commandPalette.commands.showGraphs, keywords: 'relative size date bars', onSelect: () => setRelativeGraphsEnabled(value => !value) },
    { id: 'flat-view', group: t.commandPalette.groups.actions, label: t.toolbar.flatView, shortcut: 'Ctrl+B', disabled: !flatViewAvailable, disabledReason: flatViewAvailable ? undefined : flatViewTooltip, keywords: 'flat view recursive all subfolders vista plana', onSelect: handleToggleFlatView },
    { id: 'lister-text-small', group: t.commandPalette.groups.actions, label: `${t.settings.listerTextSize}: ${t.settings.listerTextSizeSmall}`, keywords: 'lister text size small chico letras', onSelect: () => setListerTextScale('small') },
    { id: 'lister-text-normal', group: t.commandPalette.groups.actions, label: `${t.settings.listerTextSize}: ${t.settings.listerTextSizeNormal}`, keywords: 'lister text size normal letras', onSelect: () => setListerTextScale('normal') },
    { id: 'lister-text-large', group: t.commandPalette.groups.actions, label: `${t.settings.listerTextSize}: ${t.settings.listerTextSizeLarge}`, keywords: 'lister text size large grande letras', onSelect: () => setListerTextScale('large') },
    { id: 'lister-text-xlarge', group: t.commandPalette.groups.actions, label: `${t.settings.listerTextSize}: ${t.settings.listerTextSizeXLarge}`, keywords: 'lister text size extra large muy grande letras', onSelect: () => setListerTextScale('xlarge') },
  ];

  const paletteViewCommands: CommandPaletteCommand[] = [
    /* Special locations such as This PC render one dedicated layout, so the view commands
       would be no-ops there. Layouts still apply everywhere. */
    ...(isDedicatedLayoutPath(currentTab.currentPath) ? [] : [
      { id: 'view-details', group: t.commandPalette.groups.view, label: t.commandPalette.commands.viewDetails, keywords: 'list table', onSelect: () => handleViewModeChange('details') },
      { id: 'view-compact', group: t.commandPalette.groups.view, label: t.commandPalette.commands.viewCompact, keywords: 'dense rows', onSelect: () => handleViewModeChange('compact') },
      { id: 'view-icons', group: t.commandPalette.groups.view, label: t.commandPalette.commands.viewIcons, keywords: 'large icons grid', onSelect: () => handleViewModeChange('icons') },
      { id: 'view-tiles', group: t.commandPalette.groups.view, label: t.commandPalette.commands.viewTiles, keywords: 'tiles cards previews mosaicos', onSelect: () => handleViewModeChange('tiles') },
    ]),
    { id: 'layout-dual-vertical', group: t.commandPalette.groups.view, label: t.commandPalette.commands.layoutDualVertical, keywords: 'two panes columns', onSelect: () => setLayout('dual-vertical') },
    { id: 'layout-dual-horizontal', group: t.commandPalette.groups.view, label: t.commandPalette.commands.layoutDualHorizontal, keywords: 'two panes rows', onSelect: () => setLayout('dual-horizontal') },
    { id: 'layout-single', group: t.commandPalette.groups.view, label: t.commandPalette.commands.layoutSingle, keywords: 'one pane', onSelect: () => setLayout('single') },
  ];

  const paletteAvailableDriveLetters = new Set(drives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean));
  const paletteAvailablePortableRoots = new Set(
    drives.filter(drive => drive.type === 'portable' && drive.rootPath).map(drive => getPathKey(drive.rootPath!)),
  );
  const quickAccessPaths = new Set(sidebarQuickAccess.map(item => getPathKey(item.path)));
  const paletteQuickAccess: CommandPaletteCommand[] = sidebarQuickAccess.map(item => {
    const isOffline = (paletteAvailableDriveLetters.size > 0 && isPathOnUnavailableDrive(item.path, paletteAvailableDriveLetters))
      || (drives.length > 0 && isPathOnUnavailablePortableDevice(item.path, paletteAvailablePortableRoots));
    const isVirtualSystemItem = item.path === SYSTEM_HOME_PATH || item.path === NETWORK_PATH;
    return {
      id: `quick-access-${item.id}`,
      group: t.commandPalette.groups.quickAccess,
      label: item.path === SYSTEM_HOME_PATH
        ? t.commandPalette.commands.thisPc
        : item.path === NETWORK_PATH
          ? t.commandPalette.commands.network
          : item.name,
      description: isVirtualSystemItem ? undefined : item.path,
      keywords: item.path === NETWORK_PATH ? `${item.name} lan smb unc network red` : item.path,
      disabled: isOffline,
      disabledReason: isOffline ? t.sidebar.quickAccessDriveOfflineHint.replace('{path}', item.path) : undefined,
      onSelect: () => handleOpenCustomQuickAccess(item, false),
    };
  });
  const paletteDrives: CommandPaletteCommand[] = drives
    .filter(drive => {
      const drivePath = drive.type === 'portable' ? drive.rootPath : `${drive.letter}\\`;
      return Boolean(drivePath) && !quickAccessPaths.has(getPathKey(drivePath!));
    })
    .map(drive => {
      const isPortable = drive.type === 'portable';
      const drivePath = isPortable ? drive.rootPath! : `${drive.letter}\\`;
      return {
        id: `drive-${drive.id}`,
        group: t.commandPalette.groups.drives,
        label: isPortable
          ? (drive.label || drive.id)
          : (drive.label && drive.label.toLowerCase() !== drive.letter.toLowerCase() ? `${drive.label} (${drive.letter})` : drive.letter),
        description: isPortable ? (drive.deviceTypeLabel || t.pane.portableDevice) : `${drive.letter}\\`,
        keywords: `${drive.label} ${drive.letter} ${drive.type} ${drive.deviceTypeLabel ?? ''}`,
        onSelect: () => handleOpenDrive(drivePath, false),
      };
    });
  const recentCommandPaths = new Set<string>(quickAccessPaths);
  for (const drive of drives) {
    const drivePath = drive.type === 'portable' ? drive.rootPath : `${drive.letter}\\`;
    if (drivePath) recentCommandPaths.add(getPathKey(drivePath));
  }
  const paletteRecentFolders: CommandPaletteCommand[] = recentFolderPaths
    .filter(path => {
      const pathKey = getPathKey(path);
      if (recentCommandPaths.has(pathKey) || pathKey === getPathKey(currentTab.currentPath)) return false;
      recentCommandPaths.add(pathKey);
      return true;
    })
    .map((path, index) => {
      const name = path.split(/\\|\//).filter(Boolean).pop() || path;
      const isOffline = (paletteAvailableDriveLetters.size > 0 && isPathOnUnavailableDrive(path, paletteAvailableDriveLetters))
        || (drives.length > 0 && isPathOnUnavailablePortableDevice(path, paletteAvailablePortableRoots));
      return {
        id: `recent-folder-${index}`,
        group: t.commandPalette.groups.recent,
        label: name,
        description: path,
        keywords: path,
        disabled: isOffline,
        disabledReason: isOffline ? t.sidebar.quickAccessDriveOfflineHint.replace('{path}', path) : undefined,
        onSelect: () => handleOpenCustomQuickAccess({ id: `recent-${index}`, name, path, icon: 'folder', isCustom: true }, false),
      };
    });

  const lastTerminalLabel: Record<WindowsTerminalOption, string> = {
    cmd: t.toolbar.commandPromptHere,
    'cmd-admin': t.toolbar.commandPromptAdminHere,
    powershell: t.toolbar.powerShellHere,
    'powershell-admin': t.toolbar.powerShellAdminHere,
  };
  const windowsSpecialFolderLabels: Record<WindowsSpecialFolder['id'], string> = {
    programFilesX86: t.toolbar.programFilesX86,
    programFiles: t.toolbar.programFiles,
    appData: t.toolbar.appData,
    programData: t.toolbar.programData,
    system32: t.toolbar.system32,
    windows: t.toolbar.windowsFolder,
    editHosts: t.toolbar.editHostsFile,
  };
  const paletteWindowsCommands: CommandPaletteCommand[] = isTauriDesktop() && currentFolderIsReal
    ? [
      { id: 'show-in-explorer', group: t.commandPalette.groups.windows, label: t.commandPalette.commands.showInExplorer, keywords: 'windows explorer open folder', onSelect: handleShowCurrentFolderInExplorer },
      ...(!isPortablePath(currentTab.currentPath) ? [
        { id: 'open-terminal', group: t.commandPalette.groups.windows, label: t.commandPalette.commands.openTerminal, description: lastTerminalLabel[lastTerminalOption], keywords: 'cmd command prompt powershell shell console', onSelect: () => handleLaunchWindowsTerminal(lastTerminalOption) },
        ...([
          ['cmd', t.toolbar.commandPromptHere],
          ['cmd-admin', t.toolbar.commandPromptAdminHere],
          ['powershell', t.toolbar.powerShellHere],
          ['powershell-admin', t.toolbar.powerShellAdminHere],
        ] as [WindowsTerminalOption, string][]).map(([option, label]) => ({
          id: `terminal-${option}`,
          group: t.commandPalette.groups.windows,
          label,
          keywords: `${label} ${option} cmd command prompt powershell shell console terminal`,
          onSelect: () => { setLastTerminalOption(option); handleLaunchWindowsTerminal(option); },
        })),
      ] : []),
      ...windowsSpecialFolders.map(folder => {
        const label = windowsSpecialFolderLabels[folder.id];
        return {
          id: `windows-folder-${folder.id}`,
          group: t.commandPalette.groups.windows,
          label,
          description: folder.path,
          keywords: `${label} ${folder.path} ${t.toolbar.advancedWindowsFolders}`,
          onSelect: () => handleOpenWindowsSpecialFolder(folder),
        };
      }),
    ]
    : [];

  const commandPaletteCommands: CommandPaletteCommand[] = [
    ...paletteActions,
    ...paletteViewCommands,
    ...(isTauriDesktop() ? [{
      id: 'recycle-bin',
      group: t.commandPalette.groups.navigation,
      label: t.commandPalette.commands.recycleBin,
      keywords: 'trash deleted restore',
      onSelect: () => { void handleNavigate(RECYCLE_BIN_PATH, activePane); },
    }] : []),
    {
      id: 'recents',
      group: t.commandPalette.groups.navigation,
      label: t.sidebar.recentsTitle,
      keywords: 'recent files opened history recientes',
      onSelect: () => { void handleNavigate(RECENT_PATH, activePane); },
    },
    ...paletteQuickAccess,
    ...paletteDrives,
    ...paletteRecentFolders,
    ...paletteWindowsCommands,
  ];

  const tabMenuTabs = tabMenuTarget?.pane === 'left' ? leftTabs : rightTabs;
  const tabMenuIndex = tabMenuTarget ? tabMenuTabs.findIndex(tab => tab.id === tabMenuTarget.tabId) : -1;
  const tabMenuTab = tabMenuIndex >= 0 ? tabMenuTabs[tabMenuIndex] : null;
  const tabMenuClosableLeft = tabMenuIndex >= 0 ? tabMenuTabs.slice(0, tabMenuIndex).filter(tab => !tab.lockClose).length : 0;
  const tabMenuClosableRight = tabMenuIndex >= 0 ? tabMenuTabs.slice(tabMenuIndex + 1).filter(tab => !tab.lockClose).length : 0;

  /* Every action of a pane's bar must act on that pane, never on whichever pane is active,
     so the pane is captured here instead of being read from state inside the handlers. */
  const folderItemsByPath = React.useMemo(() => {
    const map = new Map<string, FileItem>();
    for (const item of allFiles) {
      if (item.isFolder) map.set(getPathKey(item.path), item);
    }
    return map;
  }, [allFiles]);

  const paneActionsFor = (pane: 'left' | 'right'): PaneSelectionActions => {
    const paneTab = pane === 'left' ? leftTabs[activeLeftTabIndex] : rightTabs[activeRightTabIndex];
    const isPortableFolder = isPortablePath(paneTab.currentPath);
    const folderItem = isCommandLocation(paneTab.currentPath)
      ? folderItemsByPath.get(getPathKey(paneTab.currentPath)) ?? null
      : null;
    const folderName = paneTab.title || paneTab.currentPath.split(/[\\/]/).pop() || paneTab.currentPath;
    return {
      isDualPane: effectiveLayout !== 'single',
      isHorizontalDual: effectiveLayout === 'dual-horizontal',
      paneSide: pane,
      transferEnabled: pane === 'left' ? canTransferLeftToRight : canTransferRightToLeft,
      supportsArchiveCreation: isTauriDesktop() && !isPortableFolder,
      supportsArchiveExtraction: isTauriDesktop() && !isPortableFolder,
      propertiesOpen: previewOpen,
      onDelete: items => handleDeleteSelected(items),
      onRename: item => beginInlineRename(item, pane),
      onEditAttributes: isTauriDesktop() && !isPortableFolder ? items => openAttributesModal(items) : undefined,
      onPreview: item => { touchFileAccessed(item.id); recordRecentFile(item); setPreviewOpen(true); },
      onCompress: items => { if (items.length > 0) openZipCreation(items, getParentPath(items[0].path), pane); },
      onExtract: (item, mode) => queueNativeTransfer('extract', [item.path], getParentPath(item.path), { selectionPane: pane, extractionMode: mode }),
      onCopyPath: items => handleCopySelectedPaths(items),
      onCopyFolderPath: path => handleCopyFolderPath(path),
      onCompressCurrentFolder: () => { if (folderItem && !isPortableFolder) openZipCreation([folderItem], getParentPath(folderItem.path), pane); },
      canCompressCurrentFolder: Boolean(folderItem) && !isPortableFolder,
      onCustomizeFolderIcon: item => handleOpenFolderIconModal({ path: item.path, name: item.name }),
      onCustomizeCurrentFolderIcon: () => handleOpenFolderIconModal({ path: paneTab.currentPath, name: folderName }),
      onRestore: items => { void handleRestoreRecycleBinItems(items); },
      onCopyToOtherPane: () => handleCopySelectedFromPane(pane),
      onMoveToOtherPane: () => { void handleMoveSelectedFromPane(pane); },
      onToggleProperties: () => setPreviewOpen(value => !value),
    };
  };

  const isPendingPortableDelete = pendingDeleteItems.some(item => isPortablePath(item.path));

  return (
    <TooltipPreferenceContext.Provider value={tooltipsEnabled}>
      <div
        className="cyberfiles-app-shell h-screen w-screen flex flex-col bg-neutral-950 text-neutral-100 font-sans select-none overflow-hidden"
        onContextMenuCapture={handleApplicationContextMenuCapture}
      >
      {isTauriDesktop() && !isWindowMaximized && (
        // Inset by 1px so WebView2 fractional-DPI rounding does not clip the right/bottom edge pixel.
        <div
          aria-hidden="true"
          data-window-focused={isWindowFocused ? 'true' : 'false'}
          className="cyberfiles-window-border pointer-events-none fixed inset-px z-[200]"
        />
      )}
      {/* Outside the Tauri shell the app renders for interface inspection only.
          The band states that, so nobody mistakes this window for the product. */}
      {!isTauriDesktop() && <BrowserPreviewBanner />}
      <WindowTitleBar
        showWindowControls={isTauriDesktop()}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenSearch={() => setIsSearchOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onCheckUpdates={requestUpdateCheck}
        onOpenAbout={() => setIsAboutOpen(true)}
        onExit={() => requestQuitWithUnsavedChangesRef.current(false)}
        onWindowControlError={() => showToast(t.core.windowControlFailed)}
        updateVersion={pendingUpdate?.version ?? null}
        onOpenUpdate={() => setIsUpdateOpen(true)}
      />

      {/* 2. Top Command Bar */}
      <HeaderBar
        layout={layout}
        onLayoutChange={setLayout}
        isCompactWindow={isCompactWindow}
        activePane={activePane}
        onActivePaneChange={pane => { setActivePane(pane); setSidebarDrawerOpen(false); }}
        sidebarDrawerOpen={sidebarDrawerOpen}
        onToggleSidebarDrawer={() => setSidebarDrawerOpen(open => !open)}
        locationsPanelOpen={sidebarOpen}
        onToggleLocationsPanel={() => setSidebarOpen(value => !value)}
        toolbarLabelPosition={toolbarLabelPosition}
        onOpenWorkspaceManager={() => setIsWorkspaceManagerOpen(true)}
        workspaceChangesPending={!autoSaveWorkspace && (layoutDirty || sessionDirty)}
        autoSaveWorkspace={autoSaveWorkspace}
        onToggleAutoSaveWorkspace={() => setAutoSaveWorkspace(enabled => !enabled)}
        styleLocked={folderStyleLocked}
        onToggleStyleLock={toggleFolderStyleLock}
        relativeGraphsEnabled={relativeGraphsEnabled}
        onToggleRelativeGraphs={() => setRelativeGraphsEnabled(enabled => !enabled)}
        showHiddenFiles={showHiddenFiles}
        onToggleShowHiddenFiles={() => setShowHiddenFiles(enabled => !enabled)}
        showFileExtensions={showFileExtensions}
        onToggleShowFileExtensions={() => setShowFileExtensions(enabled => !enabled)}
        currentFolderPath={currentTab.currentPath}
        windowsActionsAvailable={isTauriDesktop()}
        lastTerminalOption={lastTerminalOption}
        onLastTerminalOptionChange={setLastTerminalOption}
        onShowInWindowsExplorer={handleShowCurrentFolderInExplorer}
        onLaunchTerminal={handleLaunchWindowsTerminal}
        propertiesPanelOpen={previewOpen}
        onTogglePropertiesPanel={() => setPreviewOpen(value => !value)}
        onNewFolder={() => handleNewFolder()}
        onDeleteSelected={() => handleDeleteSelected(selectedItemsForDelete)}
        onRenameSelected={handleRenameSelected}
        onCopyPath={handleCopyPath}
        copyPathEnabled={copyPathEnabled}
        undoHistory={undoHistory}
        onUndoAction={handleUndoAction}
        undoBusy={undoBusy || isFileOperationBusy || transferOperations.some(operation => ['queued', 'awaiting-password', 'running', 'paused', 'cancelling'].includes(operation.status))}
        selectedCount={selectedCount}
        flatView={currentTab.flatView === true && !!currentTab.currentPath && !currentTab.currentPath.startsWith('::')}
      />

      {/* 2. Main Workstation Area */}
      <div className="relative grid min-h-0 min-w-0 flex-1 overflow-hidden" style={{ gridTemplateColumns: isCompactWindow || !sidebarOpen ? 'minmax(0, 1fr)' : 'minmax(0, ' + sidebarSplitPercent + 'fr) 8px minmax(0, ' + (100 - sidebarSplitPercent) + 'fr)' }}>
        {/* Left Sidebar: locations only (quick access, drives, recycle bin) */}
        {(isCompactWindow || sidebarOpen) && (
        <div className={isCompactWindow
          ? `absolute inset-y-0 left-0 z-50 w-[min(84vw,20rem)] min-w-0 overflow-hidden border-r border-cyan-900/70 bg-neutral-950 shadow-2xl ${sidebarDrawerOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'} transition-transform duration-150`
          : 'min-h-0 min-w-0 overflow-hidden'} aria-hidden={isCompactWindow && !sidebarDrawerOpen}>
        <Sidebar
          drives={drives}
          quickAccess={sidebarQuickAccess}
          onAddQuickAccess={handleAddCustomQuickAccess}
          quickAccessSortMode={quickAccessSortMode}
          onQuickAccessSortModeChange={setQuickAccessSortMode}
          onReorderQuickAccess={handleReorderQuickAccess}
          onMoveQuickAccess={handleMoveQuickAccess}
          onOpenCustomQuickAccess={(item, openInNewTab) => { handleOpenCustomQuickAccess(item, openInNewTab); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          onRenameQuickAccess={handleRenameCustomQuickAccess}
          onRemoveQuickAccess={handleRemoveCustomQuickAccess}
          currentPath={currentTab.currentPath}
          onNavigate={(path) => { handleNavigate(path, activePane, false, sidebarLocationsOpenInNewTab); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          onOpenInNewTab={(path) => { handleNavigate(path, activePane, false, true); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          onCopyPath={handleCopyFolderPath}
          onEjectPortableDrive={rootPath => { void handleEjectPortableDrive(rootPath); }}
          onOpenDrive={(path, openInNewTab) => { handleOpenDrive(path, openInNewTab); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
          windowsSpecialFolders={windowsSpecialFolders}
          onOpenWindowsSpecialFolder={folder => { handleOpenWindowsSpecialFolder(folder); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          systemHomeTreeItems={systemHomeItems}
          recycleBinSupported={isTauriDesktop()}
          recycleBinStatus={recycleBinStatus}
          onOpenRecycleBin={() => { void handleOpenRecycleBin(); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          onRequestEmptyRecycleBin={handleRequestEmptyRecycleBin}
          onOpenRecents={() => { void handleNavigate(RECENT_PATH, activePane); if (isCompactWindow) setSidebarDrawerOpen(false); }}
          customFolderIcons={customFolderIcons}
          onShellMenuVerbComplete={() => { void handleNavigate(currentTab.currentPath, activePane, true); }}
          onShellMenuVerbError={error => showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)))}
        />
        </div>
        )}

        {isCompactWindow && sidebarDrawerOpen && <button type="button" aria-label={t.header.closeSidebar} onClick={() => setSidebarDrawerOpen(false)} className="absolute inset-0 z-40 cursor-default bg-neutral-950/65" />}
        {!isCompactWindow && sidebarOpen && <PaneSplitter orientation="vertical" value={sidebarSplitPercent} onChange={setSidebarSplitPercent} minPercent={20} maxPercent={42} label={t.header.resizeSidebar} />}

        {/* File Panes Canvas */}
        <div className="flex-1 grid min-h-0 min-w-0 overflow-hidden" style={isCompactWindow
          ? { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: previewOpen ? 'minmax(0, ' + compactPreviewSplitPercent + 'fr) 8px minmax(0, ' + (100 - compactPreviewSplitPercent) + 'fr)' : 'minmax(0, 1fr)' }
          : { gridTemplateColumns: previewOpen ? 'minmax(0, ' + previewSplitPercent + 'fr) 8px minmax(0, ' + (100 - previewSplitPercent) + 'fr)' : 'minmax(0, 1fr)' }}>
          <Suspense fallback={<div className="flex min-h-0 min-w-0 items-center justify-center text-xs text-neutral-500">{t.pane.loadingFolder}</div>}>
          {/* Dual Vertical Layout */}
          {effectiveLayout === 'dual-vertical' && (
            <div className="flex-1 grid h-full min-h-0 min-w-0 overflow-hidden" style={{ gridTemplateColumns: 'minmax(0, ' + verticalSplitPercent + 'fr) 8px minmax(0, ' + (100 - verticalSplitPercent) + 'fr)' }}>
              {/* Left file pane */}
              <div className="min-w-0 min-h-0 h-full overflow-hidden">
                <FilePane
                  paneId="left"
                  {...leftFlatViewProps}
                  paneActions={paneActionsFor('left')}
                  tabStripPosition={tabStripPosition}
                  showNewTabButton={showNewTabButton}
                  doubleClickTabBar={doubleClickTabBar}
                  tabCloseButtonMode={tabCloseButtonMode}
                  tabTitleMarquee={tabTitleMarquee}
                  tabSizePreferences={tabSizePreferences}
                  columnPreferences={paneColumnPreferences.left}
                  isActive={activePane === 'left'}
                  styleLocked={folderStyleLocked}
                  recentItemStyle={recentItemStyle}
                  hiddenItemStyle={hiddenItemStyle}
                  imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
                  thumbnailsEnabled={thumbnailsEnabled}
                  showFileExtensions={showFileExtensions}
                  listerTextScale={listerTextScale}
                  singleClickOpens={singleClickOpen}
                  emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
                  typingActivatesFilter={typingActivatesFilter}
                  mouseGesturesEnabled={mouseGesturesEnabled}
                  onActivate={() => setActivePane('left')}
                  tab={leftTabs[activeLeftTabIndex]}
                  tabs={leftTabs}
                  activeTabIndex={activeLeftTabIndex}
                  onSelectTab={(idx) => setActiveLeftTabIndex(idx)}
                  onAddTab={trigger => handleAddTab('left', undefined, trigger)}
                  onCloseTab={(idx) => handleCloseTab('left', idx)}
                  onCloseTabIndices={(indices) => closeTabIndices('left', indices)}
                  onTabStripContextMenu={(x, y) => { setContextMenuPos(null); setTabMenuTarget(null); setTabStripMenuTarget({ pane: 'left', x, y }); }}
                  onTabContextMenu={(idx, x, y) => { setContextMenuPos(null); setTabStripMenuTarget(null); setTabMenuTarget({ pane: 'left', tabId: leftTabs[idx].id, x, y }); }}
                  files={leftDisplayFiles}
                  recentFolderPaths={recentFolderPaths}
                  onClearRecentFolders={clearRecentFolderHistory}
                  autoFolderSizeEnabled={autoFolderSizeEnabled}
                  relativeGraphsEnabled={relativeGraphsEnabled}
                  dateFormat={dateFormat}
                  drives={drives}
                  networkResources={networkResources}
                  isLoadingNetwork={networkLoading}
                  savedNetworkHosts={savedNetworkHosts}
                  networkHostStatuses={networkHostStatuses}
                  onConnectNetworkHost={input => handleConnectNetworkHost(input, 'left')}
                  onRequestNetworkAuth={path => handleRequestNetworkAuth(path, 'left')}
                  onRequestMapNetworkDrive={path => handleRequestMapNetworkDrive(path ?? '', 'left')}
                  onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
                  onRemoveSavedNetworkHost={handleRemoveSavedNetworkHost}
                  onUpdateSavedNetworkHost={handleUpdateSavedNetworkHost}
                  onTogglePinNetworkHost={handleTogglePinNetworkHost}
                  onExportSavedNetworkHosts={handleExportSavedNetworkHosts}
                  onImportSavedNetworkHosts={handleImportSavedNetworkHosts}
                  windowsSpecialFolders={windowsSpecialFolders}
                  onOpenWindowsSpecialFolder={handleOpenWindowsSpecialFolder}
                  quickAccessItems={sidebarQuickAccess}
                  hasMore={leftAtRecycleBin ? recycleBinPage.hasMore : leftDirectoryState?.hasMore}
                  totalItemCount={leftKnownCounts?.totalCount}
                  isLoadingDirectory={(leftDisplayTab.flatView && !leftAtSystemHome && !leftAtRecycleBin && !leftDirectoryState) || leftDirectoryState?.loading || (leftAtSystemHome && systemHomeLoading) || (leftAtRecycleBin && recycleBinPage.loading) || (leftDisplayTab.currentPath === NETWORK_PATH && networkLoading)}
                  flatViewStatus={leftDisplayTab.flatView ? flatDirectories[getPathKey(leftDisplayTab.currentPath)] : undefined}
                  onExitFlatView={() => updatePaneTab('left', tab => ({ ...tab, flatView: false, selectedIds: [], focusedId: null }))}
                  onLoadMore={leftAtRecycleBin ? () => void loadMoreRecycleBin() : () => void handleLoadMoreDirectory('left')}
                  allFiles={allFiles}
                  onNavigate={(path) => void handleAddressBarNavigate(path, 'left')}
                  onRefresh={() => void handleNavigate(leftTabs[activeLeftTabIndex].currentPath, 'left', true)}
                  onClearRecentHistory={clearRecentFiles}
                  onNavigateBack={() => handleNavigateBack('left')}
                  onNavigateForward={() => handleNavigateForward('left')}
                  onNavigateUp={() => handleNavigateUp('left')}
                  onFilterChange={(q) => updatePaneTab('left', t => ({ ...t, filterQuery: q }))}
                  onSelectItems={(ids, additive, range, replaceExactly, focusedId) => handleSelectItems('left', ids, additive, range, replaceExactly, focusedId)}
                  onSortChange={field => updatePaneTab('left', tab => toggleTabSort(tab, field))}
                  onViewModeChange={mode => changePaneViewMode('left', mode)}
                  onIconZoomChange={zoom => changePaneIconZoom('left', zoom)}
                  onItemDoubleClick={(item) => handleItemDoubleClick(item, 'left')}
                  onItemContextMenu={(e, item) => handleItemContextMenu(e, item, 'left')}
                  onBackgroundContextMenu={handleBackgroundContextMenu}
                  onBackgroundClick={(_event, pane) => handleSelectItems(pane, [])}
                  onBackgroundDoubleClick={handleBackgroundDoubleClick}
                  onDropFiles={handleDropFiles}
                  onDropOnAddressBar={handleDropOnAddressBar}
                  onStartOutboundDrag={handleStartOutboundDrag}
                  onInlineRename={handleInlineRename}
                  renameRequest={renameRequest}
                  onRenameRequestHandled={handleRenameRequestHandled}
                  columnPreferencesRevision={columnPreferencesRevision}
                  onColumnPreferencesChange={onColumnPreferencesChange}
                  customFolderIcons={customFolderIcons}
                  isExplorerExceptionFolder={isExplorerExceptionFolder}
                  renderError={paneLoadFailure}
                  loadingFallback={paneLoadingFallback}
                />
              </div>

              {/* Vertical Splitter Visual Bar */}
              <PaneSplitter orientation="vertical" value={verticalSplitPercent} onChange={setVerticalSplitPercent} label={t.header.resizePanels} />

              {/* Right file pane */}
              <div className="min-w-0 min-h-0 h-full overflow-hidden">
                <FilePane
                  paneId="right"
                  {...rightFlatViewProps}
                  paneActions={paneActionsFor('right')}
                  tabStripPosition={tabStripPosition}
                  showNewTabButton={showNewTabButton}
                  doubleClickTabBar={doubleClickTabBar}
                  tabCloseButtonMode={tabCloseButtonMode}
                  tabTitleMarquee={tabTitleMarquee}
                  tabSizePreferences={tabSizePreferences}
                  columnPreferences={paneColumnPreferences.right}
                  isActive={activePane === 'right'}
                  styleLocked={folderStyleLocked}
                  recentItemStyle={recentItemStyle}
                  hiddenItemStyle={hiddenItemStyle}
                  imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
                  thumbnailsEnabled={thumbnailsEnabled}
                  showFileExtensions={showFileExtensions}
                  listerTextScale={listerTextScale}
                  singleClickOpens={singleClickOpen}
                  emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
                  typingActivatesFilter={typingActivatesFilter}
                  mouseGesturesEnabled={mouseGesturesEnabled}
                  onActivate={() => setActivePane('right')}
                  tab={rightTabs[activeRightTabIndex]}
                  tabs={rightTabs}
                  activeTabIndex={activeRightTabIndex}
                  onSelectTab={(idx) => setActiveRightTabIndex(idx)}
                  onAddTab={trigger => handleAddTab('right', undefined, trigger)}
                  onCloseTab={(idx) => handleCloseTab('right', idx)}
                  onCloseTabIndices={(indices) => closeTabIndices('right', indices)}
                  onTabStripContextMenu={(x, y) => { setContextMenuPos(null); setTabMenuTarget(null); setTabStripMenuTarget({ pane: 'right', x, y }); }}
                  onTabContextMenu={(idx, x, y) => { setContextMenuPos(null); setTabStripMenuTarget(null); setTabMenuTarget({ pane: 'right', tabId: rightTabs[idx].id, x, y }); }}
                  files={rightDisplayFiles}
                  recentFolderPaths={recentFolderPaths}
                  onClearRecentFolders={clearRecentFolderHistory}
                  autoFolderSizeEnabled={autoFolderSizeEnabled}
                  relativeGraphsEnabled={relativeGraphsEnabled}
                  dateFormat={dateFormat}
                  drives={drives}
                  networkResources={networkResources}
                  isLoadingNetwork={networkLoading}
                  savedNetworkHosts={savedNetworkHosts}
                  networkHostStatuses={networkHostStatuses}
                  onConnectNetworkHost={input => handleConnectNetworkHost(input, 'right')}
                  onRequestNetworkAuth={path => handleRequestNetworkAuth(path, 'right')}
                  onRequestMapNetworkDrive={path => handleRequestMapNetworkDrive(path ?? '', 'right')}
                  onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
                  onRemoveSavedNetworkHost={handleRemoveSavedNetworkHost}
                  onUpdateSavedNetworkHost={handleUpdateSavedNetworkHost}
                  onTogglePinNetworkHost={handleTogglePinNetworkHost}
                  onExportSavedNetworkHosts={handleExportSavedNetworkHosts}
                  onImportSavedNetworkHosts={handleImportSavedNetworkHosts}
                  windowsSpecialFolders={windowsSpecialFolders}
                  onOpenWindowsSpecialFolder={handleOpenWindowsSpecialFolder}
                  quickAccessItems={sidebarQuickAccess}
                  hasMore={rightAtRecycleBin ? recycleBinPage.hasMore : rightDirectoryState?.hasMore}
                  totalItemCount={rightKnownCounts?.totalCount}
                  isLoadingDirectory={(rightDisplayTab.flatView && !rightAtSystemHome && !rightAtRecycleBin && !rightDirectoryState) || rightDirectoryState?.loading || (rightAtSystemHome && systemHomeLoading) || (rightAtRecycleBin && recycleBinPage.loading) || (rightDisplayTab.currentPath === NETWORK_PATH && networkLoading)}
                  flatViewStatus={rightDisplayTab.flatView ? flatDirectories[getPathKey(rightDisplayTab.currentPath)] : undefined}
                  onExitFlatView={() => updatePaneTab('right', tab => ({ ...tab, flatView: false, selectedIds: [], focusedId: null }))}
                  onLoadMore={rightAtRecycleBin ? () => void loadMoreRecycleBin() : () => void handleLoadMoreDirectory('right')}
                  allFiles={allFiles}
                  onNavigate={(path) => void handleAddressBarNavigate(path, 'right')}
                  onRefresh={() => void handleNavigate(rightTabs[activeRightTabIndex].currentPath, 'right', true)}
                  onClearRecentHistory={clearRecentFiles}
                  onNavigateBack={() => handleNavigateBack('right')}
                  onNavigateForward={() => handleNavigateForward('right')}
                  onNavigateUp={() => handleNavigateUp('right')}
                  onFilterChange={(q) => updatePaneTab('right', t => ({ ...t, filterQuery: q }))}
                  onSelectItems={(ids, additive, range, replaceExactly, focusedId) => handleSelectItems('right', ids, additive, range, replaceExactly, focusedId)}
                  onSortChange={field => updatePaneTab('right', tab => toggleTabSort(tab, field))}
                  onViewModeChange={mode => changePaneViewMode('right', mode)}
                  onIconZoomChange={zoom => changePaneIconZoom('right', zoom)}
                  onItemDoubleClick={(item) => handleItemDoubleClick(item, 'right')}
                  onItemContextMenu={(e, item) => handleItemContextMenu(e, item, 'right')}
                  onBackgroundContextMenu={handleBackgroundContextMenu}
                  onBackgroundClick={(_event, pane) => handleSelectItems(pane, [])}
                  onBackgroundDoubleClick={handleBackgroundDoubleClick}
                  onDropFiles={handleDropFiles}
                  onDropOnAddressBar={handleDropOnAddressBar}
                  onStartOutboundDrag={handleStartOutboundDrag}
                  onInlineRename={handleInlineRename}
                  renameRequest={renameRequest}
                  onRenameRequestHandled={handleRenameRequestHandled}
                  columnPreferencesRevision={columnPreferencesRevision}
                  onColumnPreferencesChange={onColumnPreferencesChange}
                  customFolderIcons={customFolderIcons}
                  isExplorerExceptionFolder={isExplorerExceptionFolder}
                  renderError={paneLoadFailure}
                  loadingFallback={paneLoadingFallback}
                />
              </div>
            </div>
          )}

          {/* Dual Horizontal Layout */}
          {effectiveLayout === 'dual-horizontal' && (
            <div className="flex-1 grid h-full min-h-0 min-w-0 overflow-hidden" style={{ gridTemplateRows: 'minmax(0, ' + horizontalSplitPercent + 'fr) 8px minmax(0, ' + (100 - horizontalSplitPercent) + 'fr)' }}>
              <div className="min-h-0 h-full overflow-hidden">
                <FilePane
                  paneId="left"
                  {...leftFlatViewProps}
                  paneActions={paneActionsFor('left')}
                  tabStripPosition={tabStripPosition}
                  showNewTabButton={showNewTabButton}
                  doubleClickTabBar={doubleClickTabBar}
                  tabCloseButtonMode={tabCloseButtonMode}
                  tabTitleMarquee={tabTitleMarquee}
                  tabSizePreferences={tabSizePreferences}
                  columnPreferences={paneColumnPreferences.left}
                  isActive={activePane === 'left'}
                  styleLocked={folderStyleLocked}
                  recentItemStyle={recentItemStyle}
                  hiddenItemStyle={hiddenItemStyle}
                  imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
                  thumbnailsEnabled={thumbnailsEnabled}
                  showFileExtensions={showFileExtensions}
                  listerTextScale={listerTextScale}
                  singleClickOpens={singleClickOpen}
                  emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
                  typingActivatesFilter={typingActivatesFilter}
                  mouseGesturesEnabled={mouseGesturesEnabled}
                  onActivate={() => setActivePane('left')}
                  tab={leftTabs[activeLeftTabIndex]}
                  tabs={leftTabs}
                  activeTabIndex={activeLeftTabIndex}
                  onSelectTab={(idx) => setActiveLeftTabIndex(idx)}
                  onAddTab={trigger => handleAddTab('left', undefined, trigger)}
                  onCloseTab={(idx) => handleCloseTab('left', idx)}
                  onCloseTabIndices={(indices) => closeTabIndices('left', indices)}
                  onTabStripContextMenu={(x, y) => { setContextMenuPos(null); setTabMenuTarget(null); setTabStripMenuTarget({ pane: 'left', x, y }); }}
                  onTabContextMenu={(idx, x, y) => { setContextMenuPos(null); setTabStripMenuTarget(null); setTabMenuTarget({ pane: 'left', tabId: leftTabs[idx].id, x, y }); }}
                  files={leftDisplayFiles}
                  recentFolderPaths={recentFolderPaths}
                  onClearRecentFolders={clearRecentFolderHistory}
                  autoFolderSizeEnabled={autoFolderSizeEnabled}
                  relativeGraphsEnabled={relativeGraphsEnabled}
                  dateFormat={dateFormat}
                  drives={drives}
                  networkResources={networkResources}
                  isLoadingNetwork={networkLoading}
                  savedNetworkHosts={savedNetworkHosts}
                  networkHostStatuses={networkHostStatuses}
                  onConnectNetworkHost={input => handleConnectNetworkHost(input, 'left')}
                  onRequestNetworkAuth={path => handleRequestNetworkAuth(path, 'left')}
                  onRequestMapNetworkDrive={path => handleRequestMapNetworkDrive(path ?? '', 'left')}
                  onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
                  onRemoveSavedNetworkHost={handleRemoveSavedNetworkHost}
                  onUpdateSavedNetworkHost={handleUpdateSavedNetworkHost}
                  onTogglePinNetworkHost={handleTogglePinNetworkHost}
                  onExportSavedNetworkHosts={handleExportSavedNetworkHosts}
                  onImportSavedNetworkHosts={handleImportSavedNetworkHosts}
                  windowsSpecialFolders={windowsSpecialFolders}
                  onOpenWindowsSpecialFolder={handleOpenWindowsSpecialFolder}
                  quickAccessItems={sidebarQuickAccess}
                  hasMore={leftAtRecycleBin ? recycleBinPage.hasMore : leftDirectoryState?.hasMore}
                  totalItemCount={leftKnownCounts?.totalCount}
                  isLoadingDirectory={(leftDisplayTab.flatView && !leftAtSystemHome && !leftAtRecycleBin && !leftDirectoryState) || leftDirectoryState?.loading || (leftAtSystemHome && systemHomeLoading) || (leftAtRecycleBin && recycleBinPage.loading) || (leftDisplayTab.currentPath === NETWORK_PATH && networkLoading)}
                  flatViewStatus={leftDisplayTab.flatView ? flatDirectories[getPathKey(leftDisplayTab.currentPath)] : undefined}
                  onExitFlatView={() => updatePaneTab('left', tab => ({ ...tab, flatView: false, selectedIds: [], focusedId: null }))}
                  onLoadMore={leftAtRecycleBin ? () => void loadMoreRecycleBin() : () => void handleLoadMoreDirectory('left')}
                  allFiles={allFiles}
                  onNavigate={(path) => void handleAddressBarNavigate(path, 'left')}
                  onRefresh={() => void handleNavigate(leftTabs[activeLeftTabIndex].currentPath, 'left', true)}
                  onClearRecentHistory={clearRecentFiles}
                  onNavigateBack={() => handleNavigateBack('left')}
                  onNavigateForward={() => handleNavigateForward('left')}
                  onNavigateUp={() => handleNavigateUp('left')}
                  onFilterChange={(q) => updatePaneTab('left', t => ({ ...t, filterQuery: q }))}
                  onSelectItems={(ids, additive, range, replaceExactly, focusedId) => handleSelectItems('left', ids, additive, range, replaceExactly, focusedId)}
                  onSortChange={field => updatePaneTab('left', tab => toggleTabSort(tab, field))}
                  onViewModeChange={mode => changePaneViewMode('left', mode)}
                  onIconZoomChange={zoom => changePaneIconZoom('left', zoom)}
                  onItemDoubleClick={(item) => handleItemDoubleClick(item, 'left')}
                  onItemContextMenu={(e, item) => handleItemContextMenu(e, item, 'left')}
                  onBackgroundContextMenu={handleBackgroundContextMenu}
                  onBackgroundClick={(_event, pane) => handleSelectItems(pane, [])}
                  onBackgroundDoubleClick={handleBackgroundDoubleClick}
                  onDropFiles={handleDropFiles}
                  onDropOnAddressBar={handleDropOnAddressBar}
                  onStartOutboundDrag={handleStartOutboundDrag}
                  onInlineRename={handleInlineRename}
                  renameRequest={renameRequest}
                  onRenameRequestHandled={handleRenameRequestHandled}
                  columnPreferencesRevision={columnPreferencesRevision}
                  onColumnPreferencesChange={onColumnPreferencesChange}
                  customFolderIcons={customFolderIcons}
                  isExplorerExceptionFolder={isExplorerExceptionFolder}
                  renderError={paneLoadFailure}
                  loadingFallback={paneLoadingFallback}
                />
              </div>
              <PaneSplitter orientation="horizontal" value={horizontalSplitPercent} onChange={setHorizontalSplitPercent} label={t.header.resizePanels} />
              <div className="min-h-0 h-full overflow-hidden">
                <FilePane
                  paneId="right"
                  {...rightFlatViewProps}
                  paneActions={paneActionsFor('right')}
                  tabStripPosition={tabStripPosition}
                  showNewTabButton={showNewTabButton}
                  doubleClickTabBar={doubleClickTabBar}
                  tabCloseButtonMode={tabCloseButtonMode}
                  tabTitleMarquee={tabTitleMarquee}
                  tabSizePreferences={tabSizePreferences}
                  columnPreferences={paneColumnPreferences.right}
                  isActive={activePane === 'right'}
                  styleLocked={folderStyleLocked}
                  recentItemStyle={recentItemStyle}
                  hiddenItemStyle={hiddenItemStyle}
                  imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
                  thumbnailsEnabled={thumbnailsEnabled}
                  showFileExtensions={showFileExtensions}
                  listerTextScale={listerTextScale}
                  singleClickOpens={singleClickOpen}
                  emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
                  typingActivatesFilter={typingActivatesFilter}
                  mouseGesturesEnabled={mouseGesturesEnabled}
                  onActivate={() => setActivePane('right')}
                  tab={rightTabs[activeRightTabIndex]}
                  tabs={rightTabs}
                  activeTabIndex={activeRightTabIndex}
                  onSelectTab={(idx) => setActiveRightTabIndex(idx)}
                  onAddTab={trigger => handleAddTab('right', undefined, trigger)}
                  onCloseTab={(idx) => handleCloseTab('right', idx)}
                  onCloseTabIndices={(indices) => closeTabIndices('right', indices)}
                  onTabStripContextMenu={(x, y) => { setContextMenuPos(null); setTabMenuTarget(null); setTabStripMenuTarget({ pane: 'right', x, y }); }}
                  onTabContextMenu={(idx, x, y) => { setContextMenuPos(null); setTabStripMenuTarget(null); setTabMenuTarget({ pane: 'right', tabId: rightTabs[idx].id, x, y }); }}
                  files={rightDisplayFiles}
                  recentFolderPaths={recentFolderPaths}
                  onClearRecentFolders={clearRecentFolderHistory}
                  autoFolderSizeEnabled={autoFolderSizeEnabled}
                  relativeGraphsEnabled={relativeGraphsEnabled}
                  dateFormat={dateFormat}
                  drives={drives}
                  networkResources={networkResources}
                  isLoadingNetwork={networkLoading}
                  savedNetworkHosts={savedNetworkHosts}
                  networkHostStatuses={networkHostStatuses}
                  onConnectNetworkHost={input => handleConnectNetworkHost(input, 'right')}
                  onRequestNetworkAuth={path => handleRequestNetworkAuth(path, 'right')}
                  onRequestMapNetworkDrive={path => handleRequestMapNetworkDrive(path ?? '', 'right')}
                  onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
                  onRemoveSavedNetworkHost={handleRemoveSavedNetworkHost}
                  onUpdateSavedNetworkHost={handleUpdateSavedNetworkHost}
                  onTogglePinNetworkHost={handleTogglePinNetworkHost}
                  onExportSavedNetworkHosts={handleExportSavedNetworkHosts}
                  onImportSavedNetworkHosts={handleImportSavedNetworkHosts}
                  windowsSpecialFolders={windowsSpecialFolders}
                  onOpenWindowsSpecialFolder={handleOpenWindowsSpecialFolder}
                  quickAccessItems={sidebarQuickAccess}
                  hasMore={rightAtRecycleBin ? recycleBinPage.hasMore : rightDirectoryState?.hasMore}
                  totalItemCount={rightKnownCounts?.totalCount}
                  isLoadingDirectory={(rightDisplayTab.flatView && !rightAtSystemHome && !rightAtRecycleBin && !rightDirectoryState) || rightDirectoryState?.loading || (rightAtSystemHome && systemHomeLoading) || (rightAtRecycleBin && recycleBinPage.loading) || (rightDisplayTab.currentPath === NETWORK_PATH && networkLoading)}
                  flatViewStatus={rightDisplayTab.flatView ? flatDirectories[getPathKey(rightDisplayTab.currentPath)] : undefined}
                  onExitFlatView={() => updatePaneTab('right', tab => ({ ...tab, flatView: false, selectedIds: [], focusedId: null }))}
                  onLoadMore={rightAtRecycleBin ? () => void loadMoreRecycleBin() : () => void handleLoadMoreDirectory('right')}
                  allFiles={allFiles}
                  onNavigate={(path) => void handleAddressBarNavigate(path, 'right')}
                  onRefresh={() => void handleNavigate(rightTabs[activeRightTabIndex].currentPath, 'right', true)}
                  onClearRecentHistory={clearRecentFiles}
                  onNavigateBack={() => handleNavigateBack('right')}
                  onNavigateForward={() => handleNavigateForward('right')}
                  onNavigateUp={() => handleNavigateUp('right')}
                  onFilterChange={(q) => updatePaneTab('right', t => ({ ...t, filterQuery: q }))}
                  onSelectItems={(ids, additive, range, replaceExactly, focusedId) => handleSelectItems('right', ids, additive, range, replaceExactly, focusedId)}
                  onSortChange={field => updatePaneTab('right', tab => toggleTabSort(tab, field))}
                  onViewModeChange={mode => changePaneViewMode('right', mode)}
                  onIconZoomChange={zoom => changePaneIconZoom('right', zoom)}
                  onItemDoubleClick={(item) => handleItemDoubleClick(item, 'right')}
                  onItemContextMenu={(e, item) => handleItemContextMenu(e, item, 'right')}
                  onBackgroundContextMenu={handleBackgroundContextMenu}
                  onBackgroundClick={(_event, pane) => handleSelectItems(pane, [])}
                  onBackgroundDoubleClick={handleBackgroundDoubleClick}
                  onDropFiles={handleDropFiles}
                  onDropOnAddressBar={handleDropOnAddressBar}
                  onStartOutboundDrag={handleStartOutboundDrag}
                  onInlineRename={handleInlineRename}
                  renameRequest={renameRequest}
                  onRenameRequestHandled={handleRenameRequestHandled}
                  columnPreferencesRevision={columnPreferencesRevision}
                  onColumnPreferencesChange={onColumnPreferencesChange}
                  customFolderIcons={customFolderIcons}
                  isExplorerExceptionFolder={isExplorerExceptionFolder}
                  renderError={paneLoadFailure}
                  loadingFallback={paneLoadingFallback}
                />
              </div>
            </div>
          )}

          {/* Single Pane Layout */}
          {effectiveLayout === 'single' && (
            <div className="flex-1 h-full overflow-hidden">
              <FilePane
                key={activePane}
                paneId={activePane}
                {...(activePane === 'left' ? leftFlatViewProps : rightFlatViewProps)}
                paneActions={paneActionsFor(activePane)}
                tabStripPosition={tabStripPosition}
                showNewTabButton={showNewTabButton}
                doubleClickTabBar={doubleClickTabBar}
                tabCloseButtonMode={tabCloseButtonMode}
                tabTitleMarquee={tabTitleMarquee}
                tabSizePreferences={tabSizePreferences}
                columnPreferences={paneColumnPreferences[activePane]}
                isActive={true}
                styleLocked={folderStyleLocked}
                  recentItemStyle={recentItemStyle}
                  hiddenItemStyle={hiddenItemStyle}
                  imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
                  thumbnailsEnabled={thumbnailsEnabled}
                  showFileExtensions={showFileExtensions}
                  listerTextScale={listerTextScale}
                  singleClickOpens={singleClickOpen}
                  emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
                  typingActivatesFilter={typingActivatesFilter}
                  mouseGesturesEnabled={mouseGesturesEnabled}
                onActivate={() => {}}
                tab={currentTab}
                tabs={activeTabs}
                activeTabIndex={activeTabIndex}
                onSelectTab={(idx) => (activePane === 'left' ? setActiveLeftTabIndex(idx) : setActiveRightTabIndex(idx))}
                onAddTab={trigger => handleAddTab(activePane, undefined, trigger)}
                onCloseTab={(idx) => handleCloseTab(activePane, idx)}
                onCloseTabIndices={(indices) => closeTabIndices(activePane, indices)}
                onTabStripContextMenu={(x, y) => { setContextMenuPos(null); setTabMenuTarget(null); setTabStripMenuTarget({ pane: activePane, x, y }); }}
                onTabContextMenu={(idx, x, y) => { setContextMenuPos(null); setTabStripMenuTarget(null); setTabMenuTarget({ pane: activePane, tabId: activeTabs[idx].id, x, y }); }}
                  files={activeDisplayFiles}
                  recentFolderPaths={recentFolderPaths}
                  onClearRecentFolders={clearRecentFolderHistory}
                  autoFolderSizeEnabled={autoFolderSizeEnabled}
                  relativeGraphsEnabled={relativeGraphsEnabled}
                  dateFormat={dateFormat}
                  drives={drives}
                  networkResources={networkResources}
                  isLoadingNetwork={networkLoading}
                  savedNetworkHosts={savedNetworkHosts}
                  networkHostStatuses={networkHostStatuses}
                  onConnectNetworkHost={input => handleConnectNetworkHost(input, activePane)}
                  onRequestNetworkAuth={path => handleRequestNetworkAuth(path, activePane)}
                  onRequestMapNetworkDrive={path => handleRequestMapNetworkDrive(path ?? '', activePane)}
                  onDisconnectNetworkDrive={letter => { void handleDisconnectNetworkDrive(letter); }}
                  onRemoveSavedNetworkHost={handleRemoveSavedNetworkHost}
                  onUpdateSavedNetworkHost={handleUpdateSavedNetworkHost}
                  onTogglePinNetworkHost={handleTogglePinNetworkHost}
                  onExportSavedNetworkHosts={handleExportSavedNetworkHosts}
                  onImportSavedNetworkHosts={handleImportSavedNetworkHosts}
                  windowsSpecialFolders={windowsSpecialFolders}
                  onOpenWindowsSpecialFolder={handleOpenWindowsSpecialFolder}
                  quickAccessItems={sidebarQuickAccess}
                  hasMore={currentAtRecycleBin ? recycleBinPage.hasMore : (activePane === 'left' ? leftDirectoryState : rightDirectoryState)?.hasMore}
                  totalItemCount={activeKnownCounts?.totalCount}
                  isLoadingDirectory={(currentTab.flatView && !currentTab.currentPath.startsWith('::') && !(activePane === 'left' ? leftDirectoryState : rightDirectoryState)) || (activePane === 'left' ? leftDirectoryState : rightDirectoryState)?.loading || (currentTab.currentPath === SYSTEM_HOME_PATH && systemHomeLoading) || (currentAtRecycleBin && recycleBinPage.loading) || (currentTab.currentPath === NETWORK_PATH && networkLoading)}
                  flatViewStatus={currentTab.flatView ? flatDirectories[getPathKey(currentTab.currentPath)] : undefined}
                  onExitFlatView={() => updatePaneTab(activePane, tab => ({ ...tab, flatView: false, selectedIds: [], focusedId: null }))}
                  onLoadMore={currentAtRecycleBin ? () => void loadMoreRecycleBin() : () => void handleLoadMoreDirectory(activePane)}
                  allFiles={allFiles}
                  onNavigate={(path) => void handleAddressBarNavigate(path, activePane)}
                  onRefresh={() => void handleNavigate(currentTab.currentPath, activePane, true)}
                  onClearRecentHistory={clearRecentFiles}
                onNavigateBack={() => handleNavigateBack(activePane)}
                onNavigateForward={() => handleNavigateForward(activePane)}
                onNavigateUp={() => handleNavigateUp(activePane)}
                onFilterChange={(q) => updateActiveTab(t => ({ ...t, filterQuery: q }))}
                onSelectItems={(ids, additive, range, replaceExactly, focusedId) => handleSelectItems(activePane, ids, additive, range, replaceExactly, focusedId)}
                onSortChange={field => updateActiveTab(tab => toggleTabSort(tab, field))}
                onViewModeChange={handleViewModeChange}
                onIconZoomChange={handleIconZoomChange}
                onItemDoubleClick={(item) => handleItemDoubleClick(item, activePane)}
                onItemContextMenu={(e, item) => handleItemContextMenu(e, item, activePane)}
                onBackgroundContextMenu={handleBackgroundContextMenu}
                onBackgroundClick={(_event, pane) => handleSelectItems(pane, [])}
                onBackgroundDoubleClick={handleBackgroundDoubleClick}
                onDropFiles={handleDropFiles}
                onDropOnAddressBar={handleDropOnAddressBar}
                onStartOutboundDrag={handleStartOutboundDrag}
                onInlineRename={handleInlineRename}
                renameRequest={renameRequest}
                onRenameRequestHandled={handleRenameRequestHandled}
                  columnPreferencesRevision={columnPreferencesRevision}
                  onColumnPreferencesChange={onColumnPreferencesChange}
                  customFolderIcons={customFolderIcons}
                  isExplorerExceptionFolder={isExplorerExceptionFolder}
                  renderError={paneLoadFailure}
                  loadingFallback={paneLoadingFallback}
              />
            </div>
          )}
          </Suspense>

          {previewOpen && <PaneSplitter orientation={isCompactWindow ? 'horizontal' : 'vertical'} value={isCompactWindow ? compactPreviewSplitPercent : previewSplitPercent} onChange={isCompactWindow ? setCompactPreviewSplitPercent : setPreviewSplitPercent} label={t.header.resizePreview} />}

          {/* 3. Docked Quick Preview Pane */}
          {previewOpen && (
            <PreviewPane
              item={previewItem}
              dateFormat={dateFormat}
              onClose={() => setPreviewOpen(false)}
              nativePropertiesSupported={isTauriDesktop()}
              onOpenWindowsProperties={() => void handleOpenWindowsProperties(previewItem)}
              onOpenWithDefaultApp={() => {
                if (!previewItem) return;
                void openNativeFileWithDefaultApp(previewItem.path).catch(() => showToast(t.core.fileOpenFailed));
              }}
            />
          )}
        </div>
      </div>

      {/* 3. Global Bottom Status Bar */}
      <BottomStatusBar
        currentTab={currentTab}
        activeFiles={activeDisplayFiles}
        isLoadingDirectory={Boolean(currentTab.flatView && !currentTab.currentPath.startsWith('::') && (!(activePane === 'left' ? leftDirectoryState : rightDirectoryState) || (activePane === 'left' ? leftDirectoryState : rightDirectoryState)?.loading || flatDirectories[getPathKey(currentTab.currentPath)]?.error))}
        hasMoreItems={currentAtRecycleBin ? recycleBinPage.hasMore : (activePane === 'left' ? leftDirectoryState : rightDirectoryState)?.hasMore ?? false}
        totalFileCount={activeKnownCounts?.fileCount}
        totalFolderCount={activeKnownCounts?.folderCount}
        hiddenItemsCount={hiddenItemsCount}
        showHiddenFiles={showHiddenFiles}
        drives={drives}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        operations={transferOperations}
        isOperationsOpen={isOperationsCenterOpen}
        onToggleOperations={toggleOperationsCenterFromUser}
        operationsBadgeEnabled={operationsBadgeEnabled}
        unreviewedCompletedCount={unreviewedCompletedCount}
        unreviewedFailedCount={unreviewedFailedCount}
      />

      {/* Floating Action Toast */}
      {toastMessage && (
        <div
          key={toastSequence}
          role="status"
          aria-live="polite"
          onMouseEnter={pauseToast}
          onMouseLeave={resumeToast}
          className="fixed bottom-10 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-start gap-2 overflow-hidden rounded-lg border border-cyan-500/50 bg-neutral-900/95 px-4 py-2 pb-2.5 text-xs font-medium text-cyan-200 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-cyan-400 animate-pulse" />
          <div className="min-w-0 max-w-[42rem]">
            <span className="block break-words">{toastMessage}</span>
            {toastDetail && (
              <span className="truncate-start mt-0.5 font-mono text-[10.5px] font-normal text-cyan-300/70"><bdi dir="ltr">{toastDetail}</bdi></span>
            )}
            {toastAction && (
              <button
                type="button"
                onClick={() => {
                  const action = toastAction;
                  clearToast();
                  action.run();
                }}
                className="mt-1 block rounded border border-cyan-500/60 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/15 hover:text-cyan-100"
              >
                {toastAction.label}
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label={t.settings.close}
            onClick={clearToast}
            className="mt-0.5 flex-shrink-0 rounded p-0.5 text-cyan-300/60 transition-colors hover:bg-cyan-500/10 hover:text-cyan-100"
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-cyan-950/70">
            <div className="cyberfiles-toast-progress h-full w-full origin-left bg-gradient-to-r from-cyan-600 via-cyan-300 to-white shadow-[0_0_8px_rgba(34,211,238,0.8)]" style={{ animationDuration: `${toastDurationMs}ms`, animationPlayState: toastHovered ? 'paused' : 'running' }} />
          </div>
        </div>
      )}

      {/* Context Menu */}
      {tabStripMenuTarget && (
        <TabStripContextMenu
          key={`${tabStripMenuTarget.pane}:${tabStripMenuTarget.x}:${tabStripMenuTarget.y}`}
          x={tabStripMenuTarget.x}
          y={tabStripMenuTarget.y}
          canReopen={closedTabs.length > 0}
          position={tabStripPosition}
          showNewTabButton={showNewTabButton}
          doubleClickTabBar={doubleClickTabBar}
          onAction={handleTabStripMenuAction}
          onClose={() => setTabStripMenuTarget(null)}
        />
      )}
      {tabMenuTarget && tabMenuTab && (
        <TabContextMenu
          key={`${tabMenuTarget.pane}:${tabMenuTarget.tabId}:${tabMenuTarget.x}:${tabMenuTarget.y}`}
          x={tabMenuTarget.x}
          y={tabMenuTarget.y}
          tab={tabMenuTab}
          canOpenParent={canOpenTabParent(tabMenuTab)}
          canReopen={closedTabs.length > 0}
          closableLeft={tabMenuClosableLeft}
          closableRight={tabMenuClosableRight}
          closableOthers={tabMenuClosableLeft + tabMenuClosableRight}
          canClose={tabMenuTabs.length > 1 && !tabMenuTab.lockClose}
          position={tabStripPosition}
          onAction={handleTabMenuAction}
          onClose={() => setTabMenuTarget(null)}
        />
      )}
      <ContextMenu
        position={contextMenuPos}
        viewMode={contextPaneTab.viewMode}
        iconZoom={contextPaneTab.folderStyle?.iconZoom}
        onIconZoomChange={zoom => changePaneIconZoom(contextPane, zoom)}
        isDedicatedLayout={isDedicatedLayoutPath(contextPaneTab.currentPath)}
        sortField={contextPaneTab.sortField}
        sortOrder={contextPaneTab.sortOrder}
        groupBy={contextPaneTab.groupBy ?? 'none'}
        supportsGrouping={contextPaneTab.currentPath !== SYSTEM_HOME_PATH && contextPaneTab.currentPath !== RECYCLE_BIN_PATH && contextPaneTab.currentPath !== RECENT_PATH && !isPortableDeviceRoot(contextPaneTab.currentPath)}
        onSortFieldChange={field => updatePaneTab(contextPane, tab => {
          const sortOrder = tab.sortField === field ? tab.sortOrder : 'asc';
          return { ...tab, sortField: field, sortOrder, folderStyle: { ...getTabFolderStyle(tab), sortField: field, sortOrder } };
        })}
        onSortOrderChange={order => updatePaneTab(contextPane, tab => ({ ...tab, sortOrder: order, folderStyle: { ...getTabFolderStyle(tab), sortOrder: order } }))}
        onGroupByChange={groupBy => updatePaneTab(contextPane, tab => ({ ...tab, groupBy, folderStyle: { ...getTabFolderStyle(tab), groupBy } }))}
        hasFolder={Boolean(contextPaneTab.currentPath)}
        canModifyFolder={canSaveFolderStyle(contextPaneTab.currentPath)}
        supportsShortcutCreation={!isPortablePath(contextPaneTab.currentPath)}
        fileClipboardSupported={isTauriDesktop()}
        hasFilter={Boolean(contextPaneTab.filterQuery)}
        onClose={closePaneContextMenu}
        onOpenLocation={item => { void handleNavigate(item.path, contextPane); }}
        onOpenItem={item => handleItemDoubleClick(item, contextPane)}
        onOpenInNewTab={item => {
          if (item.isFolder) void handleNavigate(item.path, contextPane, false, true);
        }}
        onOpenProperties={item => {
          if (isTauriDesktop()) {
            void handleOpenWindowsProperties(item);
          } else {
            touchFileAccessed(item.id);
            recordRecentFile(item);
            setPreviewOpen(true);
          }
        }}
        onAddToQuickAccess={handleAddFolderToQuickAccess}
        onMapNetworkDrive={item => handleRequestMapNetworkDrive(item.path, contextPane)}
        onDisconnectNetworkDrive={item => { void handleDisconnectNetworkDrive(item.path); }}
        isMappedNetworkDriveItem={item => {
          const letter = getPathDriveLetter(item.path);
          return Boolean(
            letter &&
            isWindowsDriveRoot(item.path) &&
            drives.some(drive => normalizeDriveLetter(drive.letter) === letter && drive.type === 'network'),
          );
        }}
        onClearFilter={() => updatePaneTab(contextPane, tab => ({ ...tab, filterQuery: '' }))}
        onViewModeChange={mode => changePaneViewMode(contextPane, mode)}
        hasSavedFolderStyle={Boolean(savedFolderStyles[folderStylePathKey(contextPaneTab.currentPath)])}
        onSaveFolderStyle={saveCurrentFolderStyle}
        onRemoveFolderStyle={removeCurrentFolderStyle}
        onPreview={(item) => {
          touchFileAccessed(item.id);
          recordRecentFile(item);
          setPreviewOpen(true);
        }}
        supportsArchiveExtraction={isTauriDesktop() && !isPortablePath(contextPaneTab.currentPath)}
        onExtractArchive={(item, mode) => queueNativeTransfer('extract', [item.path], getParentPath(item.path), { selectionPane: contextPane, extractionMode: mode })}
        supportsArchiveCreation={isTauriDesktop() && !isPortablePath(contextPaneTab.currentPath)}
        onCompressToZip={item => openZipCreation([item], getParentPath(item.path), contextPane)}
        onCopyOpposite={() => handleCopySelected()}
        onMoveOpposite={() => handleMoveSelected()}
        onCopyToClipboard={item => { void handleFileClipboard(item, false, contextPane); }}
        onCutToClipboard={item => { void handleFileClipboard(item, true, contextPane); }}
        onPaste={() => { void handlePasteFiles(contextPane, contextPaneTab.currentPath); }}
        onCreateItem={kind => openCreateItem(kind, contextPane)}
        onRename={item => beginInlineRename(item, contextPane)}
        onBatchRename={() => setIsBatchRenameOpen(true)}
        onEditAttributes={
          contextMenuPos?.targetItem &&
          isTauriDesktop() &&
          !contextMenuPos.targetItem.recycleBinId &&
          !isPortablePath(contextMenuPos.targetItem.path) &&
          !isUncServerRoot(contextMenuPos.targetItem.path) &&
          !contextMenuPos.targetItem.path.startsWith('::')
            ? () => {
                const target = contextMenuPos.targetItem!;
                const targets = selectedItemsForDelete.some(item => item.id === target.id)
                  ? selectedItemsForDelete
                  : [target];
                openAttributesModal(targets);
              }
            : undefined
        }
        onDelete={(item) => handleDeleteSelected([item])}
        onRestore={(item) => { void handleRestoreRecycleBinItems([item]); }}
        isRecentLocation={contextPaneTab.currentPath === RECENT_PATH}
        onRemoveFromRecent={item => removeRecentFile(item.path)}
        onSelectAll={handleSelectAllVisible}
        onSelectNone={handleUnselectAll}
        onInvertSelection={handleInvertVisibleSelection}
        onSelectOnlyFiles={() => handleSelectCurrentFolderItemsByType(false)}
        onSelectOnlyFolders={() => handleSelectCurrentFolderItemsByType(true)}
        hasSelectableItems={activeDisplayFiles.length > 0}
        hasFoldersInFolder={activeDisplayFiles.some(item => item.isFolder)}
        onCopyPath={() => {
          if (contextMenuPos?.targetItem) {
            const targets = selectedItemsForDelete.some(item => item.id === contextMenuPos.targetItem?.id)
              ? selectedItemsForDelete
              : [contextMenuPos.targetItem];
            void handleCopySelectedPaths(targets);
            return;
          }
          if (contextPaneTab.currentPath && !contextPaneTab.currentPath.startsWith('::')) {
            void handleCopyFolderPath(contextPaneTab.currentPath);
          }
        }}
        shellMenuItems={shellMenuModel?.items}
        onShellVerb={handleShellMenuVerb}
        onShowMoreOptions={contextMenuShellTargets && !shellMenuModel ? () => {
          if (!contextMenuPos || contextMenuShellTargets.length === 0) return;
          void showNativeShellContextMenu(contextMenuShellTargets, contextMenuPos.x, contextMenuPos.y);
        } : undefined}
        onCustomizeFolderIcon={item => handleOpenFolderIconModal({ path: item.path, name: item.name })}
        canToggleExplorerException={windowsFolderHandlerStatus === 'on' && !isPortablePath(contextPaneTab.currentPath)}
        isExplorerExceptionItem={isExplorerExceptionItem}
        onToggleExplorerException={item => { void handleToggleExplorerException(item); }}
        isCurrentFolderExplorerException={Boolean(
          contextPaneTab.currentPath &&
          !contextPaneTab.currentPath.startsWith('::') &&
          !isPortablePath(contextPaneTab.currentPath) &&
          folderHandlerExceptions.some(entry => getPathKey(entry.path) === getPathKey(contextPaneTab.currentPath)),
        )}
        onToggleCurrentFolderExplorerException={
          contextPaneTab.currentPath && !contextPaneTab.currentPath.startsWith('::') && !isUncServerRoot(contextPaneTab.currentPath) && !isPortablePath(contextPaneTab.currentPath)
            ? () => {
                void handleToggleExplorerException({
                  id: `current-folder:${contextPaneTab.currentPath}`,
                  name: contextPaneTab.title || contextPaneTab.currentPath,
                  path: contextPaneTab.currentPath,
                  isFolder: true,
                  type: 'folder',
                  size: 0,
                  modifiedDate: '',
                  extension: '',
                });
              }
            : undefined
        }
        onRefresh={() => { void handleNavigate(contextPaneTab.currentPath, contextPane, true); }}
        onUndo={() => {
          const latest = undoHistory[0];
          if (latest?.canUndo) void handleUndoAction(latest.id);
        }}
        undoAvailable={Boolean(undoHistory[0]?.canUndo) && !undoBusy && !isFileOperationBusy}
      />
      {pendingCreateItem && (
        <CreateItemModal
          key={`${pendingCreateItem.kind}:${pendingCreateItem.parentPath}`}
          kind={pendingCreateItem.kind}
          parentPath={pendingCreateItem.parentPath}
          defaultName={pendingCreateItem.suggestedName ?? (
            pendingCreateItem.kind === 'folder'
              ? t.contextMenu.defaultFolderName
              : pendingCreateItem.kind === 'text-file'
                ? t.contextMenu.defaultTextFileName
                : t.contextMenu.defaultShortcutName
          )}
          isBusy={isFileOperationBusy}
          onClose={() => setPendingCreateItem(null)}
          onSubmit={values => { void handleCreateItem(values); }}
          onChooseTarget={async kind => {
            try {
              return kind === 'file'
                ? await chooseNativeFile(t.contextMenu.chooseTargetFile)
                : await chooseNativeFolder(t.contextMenu.chooseTargetFolder);
            } catch (error) {
              showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
              return null;
            }
          }}
        />
      )}
      {pendingZipCreation && <CreateZipModal key={pendingZipCreation.targetPath + ':' + pendingZipCreation.sourcePaths.join('|')} defaultName={pendingZipCreation.defaultName} itemCount={pendingZipCreation.sourcePaths.length} targetPath={pendingZipCreation.targetPath} onClose={() => setPendingZipCreation(null)} onChooseTarget={async () => { try { return await chooseNativeFolder(t.contextMenu.chooseTargetFolder); } catch (error) { showToast(t.core.operationFailedWithReason.replace('{reason}', String(error))); return null; } }} onSubmit={handleCreateZip} />}
      {pendingNetworkAuth && (
        <NetworkCredentialsModal
          key={`${pendingNetworkAuth.pane}:${pendingNetworkAuth.path}`}
          targetPath={pendingNetworkAuth.path}
          errorMessage={pendingNetworkAuth.errorMessage}
          isBusy={isNetworkAuthBusy}
          onClose={() => { if (!isNetworkAuthBusy) setPendingNetworkAuth(null); }}
          onSubmit={values => { void handleSubmitNetworkAuth(values); }}
        />
      )}
      {pendingMapNetworkDrive && (
        <MapNetworkDriveModal
          key={`${pendingMapNetworkDrive.pane}:${pendingMapNetworkDrive.initialPath}`}
          initialPath={pendingMapNetworkDrive.initialPath}
          usedDriveLetters={drives.map(drive => drive.letter).filter(Boolean)}
          errorMessage={pendingMapNetworkDrive.errorMessage}
          isBusy={isMapNetworkDriveBusy}
          onClose={() => { if (!isMapNetworkDriveBusy) setPendingMapNetworkDrive(null); }}
          onSubmit={values => { void handleSubmitMapNetworkDrive(values); }}
        />
      )}
      <FileOperationModal
        hidden={isOnboardingOpen || isWorkspaceManagerOpen || isUnsavedWorkspaceChangesOpen || isSettingsOpen || isAboutOpen || isCloseDialogOpen}
        isOpen={isOperationsCenterOpen}
        operations={transferOperations}
        language={language}
        onClose={() => setIsOperationsCenterOpen(false)}
        onOpen={() => setIsOperationsCenterOpen(true)}
        onTogglePause={jobId => { void toggleTransferPause(jobId); }}
        onCancel={jobId => { void cancelTransfer(jobId); }}
        onCancelAll={cancelAllTransfers}
        onRetry={retryTransfer}
        onNavigateTo={handleNavigateFromOperations}
        onSubmitPassword={submitArchivePassword}
        onClearHistory={clearTransferHistory}
      />
      <TextInputContextMenu />

      <WorkspaceManagerModal
        isOpen={isWorkspaceManagerOpen}
        layouts={workspaceStore.layouts}
        sessions={workspaceStore.sessions}
        workspaces={workspaceStore.workspaces}
        activeLayoutId={activeLayoutId}
        activeSessionId={activeSessionId}
        activeWorkspaceId={activeWorkspaceId}
        layoutDirty={layoutDirty}
        sessionDirty={sessionDirty}
        canCreateWorkspace={!layoutDirty && !sessionDirty}
        onClose={() => setIsWorkspaceManagerOpen(false)}
        onCreateLayout={createLayoutProfile}
        onUpdateLayout={updateLayoutProfile}
        onApplyLayout={id => requestWorkspaceAction({ type: 'layout', id })}
        onRenameLayout={renameLayoutProfile}
        onDeleteLayout={deleteLayoutProfile}
        onCreateSession={createSessionProfile}
        onUpdateSession={updateSessionProfile}
        onApplySession={id => requestWorkspaceAction({ type: 'session', id })}
        onRenameSession={renameSessionProfile}
        onDeleteSession={deleteSessionProfile}
        onCreateWorkspace={createWorkspaceProfile}
        onApplyWorkspace={id => requestWorkspaceAction({ type: 'workspace', id })}
        onRenameWorkspace={renameWorkspaceProfile}
        onDeleteWorkspace={deleteWorkspaceProfile}
      />

      <UnsavedWorkspaceChangesModal
        isOpen={isUnsavedWorkspaceChangesOpen}
        isExiting={pendingWorkspaceAction?.type === 'quit'}
        layoutChanged={pendingLayoutChanged}
        sessionChanged={pendingSessionChanged}
        layoutNeedsName={pendingLayoutChanged && activeLayoutId === DEFAULT_LAYOUT_PROFILE_ID}
        sessionNeedsName={pendingSessionChanged && activeSessionId === DEFAULT_SESSION_PROFILE_ID}
        suggestedLayoutName={suggestUnusedProfileName(t.workspaceProfiles.suggestedLayoutName, workspaceStore.layouts.map(profile => profile.name))}
        suggestedSessionName={suggestUnusedProfileName(t.workspaceProfiles.suggestedSessionName, workspaceStore.sessions.map(profile => profile.name))}
        onSaveAndContinue={savePendingWorkspaceChanges}
        onDiscardAndContinue={discardPendingWorkspaceChanges}
        onCancel={() => {
          setIsUnsavedWorkspaceChangesOpen(false);
          setPendingWorkspaceAction(null);
        }}
      />

      {pendingRecovery && (
        <Suspense fallback={null}>
          <RecoveryModal
            isOpen={pendingRecovery !== null}
            recovered={pendingRecovery}
            baseline={initialSessionSnapshot}
            onRecover={handleRecoveryRecover}
            onDiscard={handleRecoveryDiscard}
          />
        </Suspense>
      )}

      {/* Batch Rename Modal */}
      {shouldMountBatchRenameModal && (
        <Suspense fallback={null}>
          <BatchRenameModal
            isOpen={isBatchRenameOpen}
            onClose={() => setIsBatchRenameOpen(false)}
            selectedItems={selectedItemsForRename.length > 0 ? selectedItemsForRename : activeDisplayFiles}
            onApplyRename={handleApplyBatchRename}
          />
        </Suspense>
      )}

      {/* File Timestamps & Attributes Modal */}
      {shouldMountAttributesModal && (
        <Suspense fallback={null}>
          <FileAttributesModal
            isOpen={attributesModalItems !== null}
            items={attributesModalItems ?? []}
            onClose={() => setAttributesModalItems(null)}
            onApply={handleApplyFileAttributes}
          />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Cheatsheet Modal */}
      {shouldMountShortcutsModal && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal
            isOpen={isShortcutsOpen}
            onClose={() => setIsShortcutsOpen(false)}
          />
        </Suspense>
      )}

      {/* Global file and content search modal (Ctrl+F) */}
      {shouldMountSearchModal && (
        <Suspense fallback={null}>
          <FindFilesModal
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
            allFiles={allFiles}
            currentPath={currentTab.currentPath}
            currentFolderFiles={activeDisplayFiles}
            dateFormat={dateFormat}
            onNavigateToFile={handleNavigateToFile}
            onPreviewFile={handlePreviewFileFromSearch}
          />
        </Suspense>
      )}

      {isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            label={t.commandPalette.title}
            placeholder={t.commandPalette.placeholder}
            noResults={t.commandPalette.noResults}
            commands={commandPaletteCommands}
            onClose={() => setIsCommandPaletteOpen(false)}
          />
        </Suspense>
      )}

      {shouldMountConfirmActionModal && (
        <Suspense fallback={null}>
          {pendingDeleteItems.length > 0 && (
            <ConfirmActionModal
              items={pendingDeleteItems}
              onCancel={() => setPendingDeleteItems([])}
              onConfirm={handleConfirmDelete}
              isBusy={isFileOperationBusy}
              allowPermanentDelete={!isPendingPortableDelete}
              forcePermanentDelete={isPendingPortableDelete}
              showRememberOption={!isPendingPortableDelete}
              initialPermanentlyDelete={pendingDeletePermanent || isPendingPortableDelete}
              description={isPendingPortableDelete ? t.core.portableDeletePermanentlyMessage : undefined}
              confirmVariant={isPendingPortableDelete ? 'danger' : 'secondary'}
            />
          )}
          {isEmptyRecycleBinConfirmOpen && (
            <ConfirmActionModal
              items={[]}
              title={t.core.emptyRecycleBinTitle}
              description={t.core.emptyRecycleBinMessage
                .replace('{count}', new Intl.NumberFormat(intlLocale(language)).format(recycleBinStatus?.itemCount ?? 0))
                .replace('{size}', formatFileSize(recycleBinStatus?.totalBytes ?? 0))}
              confirmLabel={t.core.emptyRecycleBinConfirm}
              busyLabel={t.core.emptyRecycleBinBusy}
              isBusy={isRecycleBinBusy}
              onCancel={() => setIsEmptyRecycleBinConfirmOpen(false)}
              onConfirm={handleConfirmEmptyRecycleBin}
            />
          )}
          {isFlatViewConfirmOpen && (
            <ConfirmActionModal
              items={[]}
              title={t.toolbar.flatViewConfirmTitle}
              description={t.toolbar.flatViewConfirmMessage.replace(
                '{count}',
                new Intl.NumberFormat(intlLocale(language)).format(flatViewConfirmRef.current.count),
              )}
              confirmLabel={t.toolbar.flatViewConfirmAction}
              confirmVariant="secondary"
              onCancel={() => setIsFlatViewConfirmOpen(false)}
              onConfirm={() => {
                setIsFlatViewConfirmOpen(false);
                applyFlatViewToggle();
              }}
            />
          )}
        </Suspense>
      )}

      {shouldMountCloseWindowModal && (
        <Suspense fallback={null}>
          <CloseWindowModal
            isOpen={isCloseDialogOpen}
            rememberChoice={rememberCloseChoice}
            isBusy={isCloseActionBusy}
            onRememberChoiceChange={setRememberCloseChoice}
            onCancel={cancelCloseDialog}
            onExit={handleExitFromCloseDialog}
            onHideToTray={handleHideToTrayFromCloseDialog}
          />
        </Suspense>
      )}

      {shouldMountSettingsModal && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsOpen}
            updateNotifications={updateNotifications}
            onUpdateNotificationsChange={changeUpdateNotifications}
            focusTabSettingsRequest={focusTabSettingsRequest}
            onClose={() => { setIsSettingsOpen(false); setFocusTabSettingsRequest(0); }}
            emptyAreaDoubleClickNavigatesUp={emptyAreaDoubleClickNavigatesUp}
            onEmptyAreaDoubleClickNavigatesUpChange={setEmptyAreaDoubleClickNavigatesUp}
            typingActivatesFilter={typingActivatesFilter}
            onTypingActivatesFilterChange={setTypingActivatesFilter}
            mouseGesturesEnabled={mouseGesturesEnabled}
            onMouseGesturesEnabledChange={setMouseGesturesEnabled}
            folderStyleLocked={folderStyleLocked}
            onFolderStyleLockedChange={handleFolderStyleLockChange}
            savedFolderStyles={savedFolderStyles}
            onSavedFolderStyleChange={saveFolderStyleForPath}
            onSavedFolderStyleRemove={removeFolderStyleForPath}
            recentItemStyle={recentItemStyle}
            hiddenItemStyle={hiddenItemStyle}
            onRecentItemStyleChange={setRecentItemStyle}
            onHiddenItemStyleChange={setHiddenItemStyle}
            onHiddenItemStyleReset={() => setHiddenItemStyle({ ...DEFAULT_HIDDEN_ITEM_STYLE, enabled: hiddenItemStyle.enabled })}
            onRecentItemStyleReset={() => setRecentItemStyle({ ...DEFAULT_RECENT_ITEM_STYLE, enabled: recentItemStyle.enabled })}
            imageTooltipThumbnailsEnabled={imageTooltipThumbnailsEnabled}
            onImageTooltipThumbnailsEnabledChange={setImageTooltipThumbnailsEnabled}
            thumbnailsEnabled={thumbnailsEnabled}
            onThumbnailsEnabledChange={setThumbnailsEnabled}
            notificationBannersEnabled={notificationBannersEnabled}
            onNotificationBannersEnabledChange={setNotificationBannersEnabled}
            operationsBadgeEnabled={operationsBadgeEnabled}
            onOperationsBadgeEnabledChange={setOperationsBadgeEnabled}
            toastDurationMs={toastDurationMs}
            onToastDurationMsChange={setToastDurationMs}
            tooltipsEnabled={tooltipsEnabled}
            onTooltipsEnabledChange={setTooltipsEnabled}
            dateFormat={dateFormat}
            onDateFormatChange={setDateFormat}
            listerTextScale={listerTextScale}
            onListerTextScaleChange={setListerTextScale}
            startupBehavior={startupBehavior}
            onStartupBehaviorChange={setStartupBehavior}
            startupSessionId={startupSessionId}
            onStartupSessionIdChange={setStartupSessionId}
            sessions={workspaceStore.sessions}
            autoFolderSizeEnabled={autoFolderSizeEnabled}
            onAutoFolderSizeEnabledChange={setAutoFolderSizeEnabled}
            singleClickOpen={singleClickOpen}
            onSingleClickOpenChange={setSingleClickOpen}
            deleteConfirmation={deleteConfirmation}
            onDeleteConfirmationChange={handleDeleteConfirmationChange}
            sidebarLocationsOpenInNewTab={sidebarLocationsOpenInNewTab}
            onSidebarLocationsOpenInNewTabChange={setSidebarLocationsOpenInNewTab}
            newTabsNextToCurrent={newTabsNextToCurrent}
            onNewTabsNextToCurrentChange={setNewTabsNextToCurrent}
            tabStripPosition={tabStripPosition}
            onTabStripPositionChange={setTabStripPosition}
            toolbarLabelPosition={toolbarLabelPosition}
            onToolbarLabelPositionChange={setToolbarLabelPosition}
            showNewTabButton={showNewTabButton}
            onShowNewTabButtonChange={setShowNewTabButton}
            newTabButtonAction={newTabButtonAction}
            onNewTabButtonActionChange={setNewTabButtonAction}
            doubleClickTabBar={doubleClickTabBar}
            onDoubleClickTabBarChange={setDoubleClickTabBar}
            doubleClickTabAction={doubleClickTabAction}
            onDoubleClickTabActionChange={setDoubleClickTabAction}
            defaultNewTabPath={defaultNewTabPath}
            onDefaultNewTabPathChange={setDefaultNewTabPath}
            onChooseNewTabFolder={async () => {
              try {
                return await chooseNativeFolder(t.settings.newTabChooseFolder);
              } catch (error) {
                showToast(t.core.operationFailedWithReason.replace('{reason}', String(error)));
                return null;
              }
            }}
            tabCloseButtonMode={tabCloseButtonMode}
            onTabCloseButtonModeChange={setTabCloseButtonMode}
            tabTitleMarquee={tabTitleMarquee}
            onTabTitleMarqueeChange={setTabTitleMarquee}
            tabSizePreferences={tabSizePreferences}
            onTabSizePreferencesChange={setTabSizePreferences}
            onShowAbout={() => {
              setIsSettingsOpen(false);
              setFocusTabSettingsRequest(0);
              setIsAboutOpen(true);
            }}
            onShowOnboarding={() => {
              setIsSettingsOpen(false);
              setFocusTabSettingsRequest(0);
              onboardingReplayRef.current = true;
              setIsOnboardingOpen(true);
            }}
          />
        </Suspense>
      )}

      {shouldMountAboutModal && (
        <Suspense fallback={null}>
          <AboutModal
            isOpen={isAboutOpen}
            updateNoticeOpen={isUpdateOpen}
            autoCheckToken={aboutAutoCheckToken}
            onClose={() => setIsAboutOpen(false)}
            onNotify={message => showToast(message)}
            onUpdateAvailable={handleUpdateAvailable}
          />
        </Suspense>
      )}

      {shouldMountUpdateModal && (
        <Suspense fallback={null}>
          <UpdateModal
            key={pendingUpdate?.rid}
            aboveAbout={isAboutOpen}
            isOpen={isUpdateOpen}
            update={pendingUpdate}
            currentVersion={__APP_VERSION__}
            onClose={() => setIsUpdateOpen(false)}
            onShow={() => setIsUpdateOpen(true)}
            onSkipVersion={handleSkipUpdateVersion}
            onActivityChange={active => { updateActiveRef.current = active; }}
          />
        </Suspense>
      )}

      {shouldMountOnboardingModal && (
        <Suspense fallback={null}>
          <OnboardingWelcome
            isOpen={isOnboardingOpen}
            onComplete={closeOnboarding}
            folderStyleLocked={folderStyleLocked}
            onFolderStyleLockedChange={handleFolderStyleLockChange}
            startupBehavior={startupBehavior}
            onStartupBehaviorChange={setStartupBehavior}
            startupSessionId={startupSessionId}
            onStartupSessionIdChange={setStartupSessionId}
            sessions={workspaceStore.sessions}
          />
        </Suspense>
      )}
      {folderIconTarget && (
        <FolderIconModal
          isOpen={true}
          folderPath={folderIconTarget.path}
          folderName={folderIconTarget.name}
          currentConfig={getCustomFolderIcon(folderIconTarget.path, customFolderIcons)}
          onApply={(config, nameRule) => handleApplyFolderIcon(folderIconTarget.path, config, nameRule)}
          onImportIcons={imported => setCustomFolderIcons(imported)}
          onClose={() => setFolderIconTarget(null)}
        />
      )}
      </div>
    </TooltipPreferenceContext.Provider>
  );
}
