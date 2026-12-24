import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Compass, Download, ExternalLink, FolderOpen, Keyboard, Palette, Plus, RotateCcw, Search, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { useLanguage } from '../locales/LanguageContext';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { plural } from '../locales/plural';
import { LANGUAGE_OPTIONS } from '../locales/languages';
import { type AppTheme, useTheme } from '../themes/ThemeContext';
import { TINTS } from '../themes/tints';
import { Tooltip } from './Tooltip';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import { ThemePreview } from './ThemePreview';
import { DialogButton } from './DialogButton';
import { type GroupByField, type HiddenItemStyle, type NewTabActionMode, type NewTabActionPreference, type RecentItemStyle, type SortField, type SortOrder, type TabCloseButtonMode, type TabSizePreferences, type TabWidthMode, type ViewMode } from '../types';
import type { FolderStylePreference, SavedFolderStyles } from '../utils/folderStylePreferences';
import { formatDateTimeForDisplay, type DateFormatMode } from '../utils/dateTime';
import { DEFAULT_SESSION_PROFILE_ID, type StartupBehavior, type TabSessionProfile, type TabStripPosition } from '../utils/workspaceProfiles';
import { chooseNativeFolder, isTauriDesktop, openFolderInWindowsExplorer } from '../utils/nativeFileSystem';
import type { DeleteConfirmationPreference } from '../utils/deletePreferences';
import { fetchAutostartStatus, fetchExplorerIntegrationStatus, fetchWindowsFolderHandler, fetchWindowsFolderHandlerExceptions, fetchWindowsWinEHandler, readStartMinimizedOnStartup, readWinEOpenBehavior, setAutostart as persistAutostart, setExplorerIntegration as persistExplorerIntegration, setWindowsFolderHandler, setWindowsFolderHandlerExceptions, setWindowsWinEHandler, writeStartMinimizedOnStartup, writeWinEOpenBehavior, type FolderHandlerException, type WindowsFolderHandlerStatus, type WinEOpenBehavior } from '../utils/systemIntegration';
import { resetLocalPreferences } from '../utils/factoryReset';
import { ConfirmActionModal } from './ConfirmActionModal';
import { ColorValueEditor } from './ColorValueEditor';
import { TOOLBAR_LABEL_POSITIONS, type ToolbarLabelPosition } from './CommandBarControl';
import { readPreserveSearchPreference, writePreserveSearchPreference, type PreserveSearchPreference } from './FindFilesModal';
import { LISTER_TEXT_SCALES, listerTextScaleFactor, LISTER_TEXT_SCALE_CSS_VAR, type ListerTextScale } from '../utils/listerTextScale';

import { getUpdateSupport } from '../utils/updates';

interface GlobalShortcutSettingsState {
  enabled: boolean;
  shortcut: string;
  registered: boolean;
}

interface InstancePreferencesState {
  allowMultipleInstances: boolean;
  supported?: boolean;
}

interface SuitePreferencesState {
  showSuiteRecommendations: boolean;
}

interface SettingsModalProps {
  isOpen: boolean;
  updateNotifications: boolean;
  onUpdateNotificationsChange: (enabled: boolean) => void;
  focusTabSettingsRequest: number;
  onClose: () => void;
  onShowOnboarding?: () => void;
  onShowAbout?: () => void;
  globalShortcut?: GlobalShortcutSettingsState;
  globalShortcutLoaded?: boolean;
  globalShortcutSupported?: boolean;
  globalShortcutError?: string | null;
  onGlobalShortcutChange?: (settings: { enabled: boolean; shortcut: string }) => Promise<void>;
  instancePreferences?: { allowMultipleInstances: boolean };
  instancePreferencesLoaded?: boolean;
  instancePreferencesSupported?: boolean;
  instancePreferencesError?: string | null;
  onInstancePreferencesChange?: (allowMultipleInstances: boolean) => Promise<void>;
  emptyAreaDoubleClickNavigatesUp: boolean;
  onEmptyAreaDoubleClickNavigatesUpChange: (enabled: boolean) => void;
  typingActivatesFilter: boolean;
  onTypingActivatesFilterChange: (enabled: boolean) => void;
  mouseGesturesEnabled: boolean;
  onMouseGesturesEnabledChange: (enabled: boolean) => void;
  folderStyleLocked: boolean;
  onFolderStyleLockedChange: (enabled: boolean) => void;
  savedFolderStyles: SavedFolderStyles;
  onSavedFolderStyleChange: (path: string, style: FolderStylePreference) => boolean;
  onSavedFolderStyleRemove: (path: string) => boolean;
  recentItemStyle: RecentItemStyle;
  onRecentItemStyleChange: (style: RecentItemStyle) => void;
  onRecentItemStyleReset: () => void;
  hiddenItemStyle: HiddenItemStyle;
  onHiddenItemStyleChange: (style: HiddenItemStyle) => void;
  onHiddenItemStyleReset: () => void;
  imageTooltipThumbnailsEnabled: boolean;
  onImageTooltipThumbnailsEnabledChange: (enabled: boolean) => void;
  thumbnailsEnabled: boolean;
  onThumbnailsEnabledChange: (enabled: boolean) => void;
  notificationBannersEnabled: boolean;
  onNotificationBannersEnabledChange: (enabled: boolean) => void;
  operationsBadgeEnabled: boolean;
  onOperationsBadgeEnabledChange: (enabled: boolean) => void;
  toastDurationMs: number;
  onToastDurationMsChange: (duration: number) => void;
  tooltipsEnabled: boolean;
  onTooltipsEnabledChange: (enabled: boolean) => void;
  dateFormat: DateFormatMode;
  onDateFormatChange: (format: DateFormatMode) => void;
  listerTextScale: ListerTextScale;
  onListerTextScaleChange: (scale: ListerTextScale) => void;
  startupBehavior: StartupBehavior;
  onStartupBehaviorChange: (behavior: StartupBehavior) => void;
  startupSessionId: string;
  onStartupSessionIdChange: (sessionId: string) => void;
  sessions: TabSessionProfile[];
  autoFolderSizeEnabled: boolean;
  onAutoFolderSizeEnabledChange: (enabled: boolean) => void;
  singleClickOpen: boolean;
  onSingleClickOpenChange: (enabled: boolean) => void;
  /* The remembered answer for the delete dialog. Turning "ask" back on is the only way out of
     a dismissed dialog, so the card stays visible in both states. */
  deleteConfirmation: DeleteConfirmationPreference;
  onDeleteConfirmationChange: (preference: DeleteConfirmationPreference) => void;
  sidebarLocationsOpenInNewTab: boolean;
  onSidebarLocationsOpenInNewTabChange: (enabled: boolean) => void;
  newTabsNextToCurrent: boolean;
  onNewTabsNextToCurrentChange: (enabled: boolean) => void;
  tabStripPosition: TabStripPosition;
  onTabStripPositionChange: (position: TabStripPosition) => void;
  toolbarLabelPosition: ToolbarLabelPosition;
  onToolbarLabelPositionChange: (position: ToolbarLabelPosition) => void;
  showNewTabButton: boolean;
  onShowNewTabButtonChange: (enabled: boolean) => void;
  newTabButtonAction: NewTabActionPreference;
  onNewTabButtonActionChange: (preference: NewTabActionPreference) => void;
  doubleClickTabBar: boolean;
  onDoubleClickTabBarChange: (enabled: boolean) => void;
  doubleClickTabAction: NewTabActionPreference;
  onDoubleClickTabActionChange: (preference: NewTabActionPreference) => void;
  defaultNewTabPath: string;
  onDefaultNewTabPathChange: (path: string) => void;
  onChooseNewTabFolder: () => Promise<string | null>;
  tabCloseButtonMode: TabCloseButtonMode;
  onTabCloseButtonModeChange: (mode: TabCloseButtonMode) => void;
  tabTitleMarquee: boolean;
  onTabTitleMarqueeChange: (enabled: boolean) => void;
  tabSizePreferences: TabSizePreferences;
  onTabSizePreferencesChange: (preferences: TabSizePreferences) => void;
}

const SETTINGS_SAVE_PULSE_MS = 1400;
const SETTINGS_SAVED_VISIBLE_MS = 2200;

const themes: AppTheme[] = ['cyberfiles', 'gray', 'light'];
type SettingsTab = 'general' | 'appearance' | 'navigation' | 'folders' | 'shortcuts';
const settingsTabs: SettingsTab[] = ['general', 'appearance', 'navigation', 'folders', 'shortcuts'];
function normalizeSettingsSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const RECENT_ITEM_AUTO_COLORS: Record<AppTheme, string> = {
  cyberfiles: '#fef3c7',
  gray: '#e5e5e5',
  light: '#8a5b00',
};
const HIDDEN_ITEM_AUTO_COLORS: Record<AppTheme, string> = {
  cyberfiles: '#fb7185',
  gray: '#f87171',
  light: '#b91c1c',
};

function keyFromEvent(event: KeyboardEvent): string | null {
  const { code } = event;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const keys: Record<string, string> = {
    Space: 'Space', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace',
    Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/',
    Backquote: '`', Backslash: '\\', Semicolon: ';', Quote: "'",
  };
  return keys[code] ?? null;
}

export function SettingsModal({
  isOpen,
  updateNotifications,
  onUpdateNotificationsChange,
  focusTabSettingsRequest,
  onClose,
  onShowOnboarding = () => {},
  onShowAbout = () => {},
  globalShortcut: propGlobalShortcut,
  globalShortcutLoaded: propGlobalShortcutLoaded,
  globalShortcutSupported: propGlobalShortcutSupported,
  globalShortcutError: propGlobalShortcutError,
  onGlobalShortcutChange: propOnGlobalShortcutChange,
  instancePreferences: propInstancePreferences,
  instancePreferencesLoaded: propInstancePreferencesLoaded,
  instancePreferencesSupported: propInstancePreferencesSupported,
  instancePreferencesError: propInstancePreferencesError,
  onInstancePreferencesChange: propOnInstancePreferencesChange,
  emptyAreaDoubleClickNavigatesUp,
  onEmptyAreaDoubleClickNavigatesUpChange,
  typingActivatesFilter,
  onTypingActivatesFilterChange,
  mouseGesturesEnabled,
  onMouseGesturesEnabledChange,
  folderStyleLocked,
  onFolderStyleLockedChange,
  savedFolderStyles,
  onSavedFolderStyleChange,
  onSavedFolderStyleRemove,
  recentItemStyle,
  onRecentItemStyleChange,
  onRecentItemStyleReset,
  hiddenItemStyle,
  onHiddenItemStyleChange,
  onHiddenItemStyleReset,
  imageTooltipThumbnailsEnabled,
  onImageTooltipThumbnailsEnabledChange,
  thumbnailsEnabled,
  onThumbnailsEnabledChange,
  notificationBannersEnabled,
  onNotificationBannersEnabledChange,
  operationsBadgeEnabled,
  onOperationsBadgeEnabledChange,
  toastDurationMs,
  onToastDurationMsChange,
  tooltipsEnabled,
  onTooltipsEnabledChange,
  dateFormat,
  onDateFormatChange,
  listerTextScale,
  onListerTextScaleChange,
  startupBehavior,
  onStartupBehaviorChange,
  startupSessionId,
  onStartupSessionIdChange,
  sessions,
  autoFolderSizeEnabled,
  onAutoFolderSizeEnabledChange,
  singleClickOpen,
  onSingleClickOpenChange,
  deleteConfirmation,
  onDeleteConfirmationChange,
  sidebarLocationsOpenInNewTab,
  onSidebarLocationsOpenInNewTabChange,
  newTabsNextToCurrent,
  onNewTabsNextToCurrentChange,
  tabStripPosition,
  onTabStripPositionChange,
  toolbarLabelPosition,
  onToolbarLabelPositionChange,
  showNewTabButton,
  onShowNewTabButtonChange,
  newTabButtonAction,
  onNewTabButtonActionChange,
  doubleClickTabBar,
  onDoubleClickTabBarChange,
  doubleClickTabAction,
  onDoubleClickTabActionChange,
  defaultNewTabPath,
  onDefaultNewTabPathChange,
  onChooseNewTabFolder,
  tabCloseButtonMode,
  onTabCloseButtonModeChange,
  tabTitleMarquee,
  onTabTitleMarqueeChange,
  tabSizePreferences,
  onTabSizePreferencesChange,
}: SettingsModalProps) {
  const { t, language, setLanguage } = useLanguage();
  const [supportsUpdateNotifications, setSupportsUpdateNotifications] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void getUpdateSupport().then(support => {
      if (active) setSupportsUpdateNotifications(support === 'supported');
    });
    return () => { active = false; };
  }, [isOpen]);
  const displayScale = Math.max(1, window.devicePixelRatio || 1);
  const [tab, setTab] = useState<SettingsTab>('general');
  const [folderStyleDrafts, setFolderStyleDrafts] = useState<Record<string, FolderStylePreference>>({});
  const contentRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  // Capture/restore focus and trap Tab while open (CF-KB-002/CF-KB-003).
  // The search-field autofocus effect below still wins the initial focus
  // as a passive effect.
  useDialogFocusTrap(panelRef, isOpen);
  const tabSettingsRef = useRef<HTMLDivElement>(null);
  const lastFocusTabSettingsRequest = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [settingsSearch, setSettingsSearch] = useState('');
  const [searchResultCount, setSearchResultCount] = useState(0);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState(false);
  const [preserveSearchPref, setPreserveSearchPref] = useState<PreserveSearchPreference>(readPreserveSearchPreference);
  const [savePulse, setSavePulse] = useState(0);
  const [savedVisible, setSavedVisible] = useState(false);
  const saveTimersRef = useRef<{ pulse?: number; hide?: number }>({});
  const savedSnapshotRef = useRef<string | null>(null);
  const markSaved = useCallback(() => {
    setSavePulse(previous => previous + 1);
    setSavedVisible(true);
    if (saveTimersRef.current.pulse !== undefined) window.clearTimeout(saveTimersRef.current.pulse);
    if (saveTimersRef.current.hide !== undefined) window.clearTimeout(saveTimersRef.current.hide);
    saveTimersRef.current.pulse = window.setTimeout(() => { saveTimersRef.current.pulse = undefined; }, SETTINGS_SAVE_PULSE_MS);
    saveTimersRef.current.hide = window.setTimeout(() => {
      saveTimersRef.current.hide = undefined;
      setSavedVisible(false);
    }, SETTINGS_SAVED_VISIBLE_MS);
  }, []);

  useEffect(() => () => {
    if (saveTimersRef.current.pulse !== undefined) window.clearTimeout(saveTimersRef.current.pulse);
    if (saveTimersRef.current.hide !== undefined) window.clearTimeout(saveTimersRef.current.hide);
  }, []);

  const searchActive = settingsSearch.trim().length > 0;
  const settingsTabLabels: Record<SettingsTab, string> = {
    general: t.settings.generalTab,
    appearance: t.settings.appearance,
    navigation: t.settings.navigationTab,
    folders: t.settings.foldersTab,
    shortcuts: t.settings.shortcutsTab,
  };
  const settingsTabDescriptions: Record<SettingsTab, string> = {
    general: t.settings.generalTabDescription,
    appearance: t.settings.appearanceTabDescription,
    navigation: t.settings.navigationTabDescription,
    folders: t.settings.foldersTabDescription,
    shortcuts: t.settings.shortcutsTabDescription,
  };
  useEffect(() => {
    if (isOpen) {
      setPreserveSearchPref(readPreserveSearchPreference());
    }
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen || focusTabSettingsRequest <= lastFocusTabSettingsRequest.current) return;
    lastFocusTabSettingsRequest.current = focusTabSettingsRequest;
    setSettingsSearch('');
    setTab('navigation');
    const frame = window.requestAnimationFrame(() => tabSettingsRef.current?.scrollIntoView({ block: 'start' }));
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, focusTabSettingsRequest]);
  const selectTab = (nextTab: SettingsTab) => {
    setTab(nextTab);
    setIsRecordingShortcut(false);
    setShortcutCaptureError(null);
    contentRef.current?.scrollTo({ top: 0 });
  };
  const savedStyleEntries = Object.entries(savedFolderStyles).sort(([first], [second]) => first.localeCompare(second));
  const updateFolderStyleDraft = (key: string, changes: Partial<FolderStylePreference>) => {
    setFolderStyleDrafts(previous => ({ ...previous, [key]: { ...(previous[key] ?? savedFolderStyles[key]), ...changes } }));
  };
  const clearFolderStyleDraft = (key: string) => {
    setFolderStyleDrafts(previous => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  };
  const newTabActionOptions: Array<{ value: NewTabActionMode; label: string }> = [
    { value: 'current-folder', label: t.settings.newTabActionCurrentFolder },
    { value: 'duplicate', label: t.settings.newTabActionDuplicate },
    { value: 'default-folder', label: t.settings.newTabActionDefaultFolder },
    { value: 'home-folder', label: t.settings.newTabActionHomeFolder },
    { value: 'empty-tab', label: t.settings.newTabActionEmptyTab },
    { value: 'location', label: t.settings.newTabActionLocation },
  ];
  const newTabActionDescriptions: Record<NewTabActionMode, string> = {
    'current-folder': t.settings.newTabActionCurrentFolderDescription,
    duplicate: t.settings.newTabActionDuplicateDescription,
    'default-folder': t.settings.newTabActionDefaultFolderDescription,
    'home-folder': t.settings.newTabActionHomeFolderDescription,
    'empty-tab': t.settings.newTabActionEmptyTabDescription,
    location: t.settings.newTabActionLocationDescription,
  };
  const chooseNewTabPath = async (onChange: (path: string) => void) => {
    const path = await onChooseNewTabFolder();
    if (path) onChange(path);
  };
  const renderNewTabPathPicker = (path: string, onChange: (path: string) => void, placeholder: string) => (
    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <input
        type="text"
        readOnly
        aria-label={t.settings.newTabFolderPath}
        value={path}
        placeholder={placeholder}
        className="min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-cyan-600 focus:outline-none"
      />
      <button
        type="button"
        onClick={() => void chooseNewTabPath(onChange)}
        className="inline-flex items-center justify-center gap-2 rounded-md border border-cyan-800/80 bg-cyan-950/35 px-3 py-2 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-600 hover:bg-cyan-950/60"
      >
        <FolderOpen className="h-3.5 w-3.5" />
        {t.settings.newTabChooseFolder}
      </button>
    </div>
  );
  const renderNewTabActionSetting = (
    checkboxLabel: string,
    checkboxDescription: string,
    enabled: boolean,
    onEnabledChange: (enabled: boolean) => void,
    preference: NewTabActionPreference,
    onPreferenceChange: (preference: NewTabActionPreference) => void,
  ) => (
    <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs leading-relaxed text-neutral-400">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
          <input type="checkbox" checked={enabled} onChange={event => onEnabledChange(event.target.checked)} className="mt-0.5 h-4 w-4 flex-shrink-0 accent-cyan-400" />
          <span>
            <span className="block text-[13px] font-medium text-neutral-200">{checkboxLabel}</span>
            <span className="mt-1 block">{checkboxDescription}</span>
          </span>
        </label>
        <label className="min-w-[14rem] lg:max-w-[18rem]">
          <span className="mb-1 block text-[11px] font-semibold text-neutral-500">{t.settings.newTabAction}</span>
          <select
            value={preference.mode}
            onChange={event => onPreferenceChange({ ...preference, mode: event.target.value as NewTabActionMode })}
            className="w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-neutral-200 focus:border-cyan-600 focus:outline-none"
          >
            {newTabActionOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 border-t border-neutral-800/80 pt-2 text-neutral-500">{newTabActionDescriptions[preference.mode]}</p>
      {preference.mode === 'location' && renderNewTabPathPicker(
        preference.path,
        path => onPreferenceChange({ ...preference, path }),
        t.settings.newTabLocationNotSet,
      )}
    </div>
  );
  const { theme, setTheme, tint, setTint } = useTheme();
  const recentItemTextColor = recentItemStyle.textColor === 'auto'
    ? RECENT_ITEM_AUTO_COLORS[theme]
    : recentItemStyle.textColor;
  const hiddenItemTextColor = hiddenItemStyle.textColor === 'auto'
    ? HIDDEN_ITEM_AUTO_COLORS[theme]
    : hiddenItemStyle.textColor;
  const [internalGlobalShortcut, setInternalGlobalShortcut] = useState<GlobalShortcutSettingsState>({
    enabled: true,
    shortcut: 'Alt+Shift+F',
    registered: false,
  });
  const [internalGlobalShortcutLoaded, setInternalGlobalShortcutLoaded] = useState(false);
  const [internalGlobalShortcutSupported, setInternalGlobalShortcutSupported] = useState(false);
  const [internalGlobalShortcutError, setInternalGlobalShortcutError] = useState<string | null>(null);

  const [internalInstancePreferences, setInternalInstancePreferences] = useState<InstancePreferencesState>({
    allowMultipleInstances: true,
    supported: false,
  });
  const [internalInstancePreferencesLoaded, setInternalInstancePreferencesLoaded] = useState(false);
  const [internalInstancePreferencesSupported, setInternalInstancePreferencesSupported] = useState(false);
  const [internalInstancePreferencesError, setInternalInstancePreferencesError] = useState<string | null>(null);

  /* Windows integration toggles read the registry back, so they always show
     what Windows will actually do rather than what the UI last wrote. */
  const [internalAutostartEnabled, setInternalAutostartEnabled] = useState(false);
  const [internalAutostartLoaded, setInternalAutostartLoaded] = useState(false);
  const [internalAutostartError, setInternalAutostartError] = useState<string | null>(null);
  const [internalExplorerEnabled, setInternalExplorerEnabled] = useState(false);
  const [internalExplorerLoaded, setInternalExplorerLoaded] = useState(false);
  const [internalExplorerError, setInternalExplorerError] = useState<string | null>(null);
  const [folderHandler, setFolderHandler] = useState<WindowsFolderHandlerStatus | null>(null);
  const [folderHandlerBusy, setFolderHandlerBusy] = useState(false);
  const [folderHandlerError, setFolderHandlerError] = useState<'read' | 'write' | null>(null);
  const [winEHandler, setWinEHandler] = useState<WindowsFolderHandlerStatus | null>(null);
  const [winEHandlerBusy, setWinEHandlerBusy] = useState(false);
  const [winEHandlerError, setWinEHandlerError] = useState<'read' | 'write' | null>(null);
  const [winEOpenBehavior, setWinEOpenBehavior] = useState<WinEOpenBehavior>(() => readWinEOpenBehavior());
  const [folderExceptions, setFolderExceptions] = useState<FolderHandlerException[]>([]);
  const [newFolderExceptionPath, setNewFolderExceptionPath] = useState('');
  const [newFolderExceptionSubfolders, setNewFolderExceptionSubfolders] = useState(true);
  const [folderExceptionInputError, setFolderExceptionInputError] = useState<string | null>(null);
  const [folderExceptionStatusMessage, setFolderExceptionStatusMessage] = useState<string | null>(null);
  const folderExceptionsImportInputRef = useRef<HTMLInputElement>(null);
  const [startMinimizedOnStartup, setStartMinimizedOnStartup] = useState(true);
  const [internalSuitePreferences, setInternalSuitePreferences] = useState<SuitePreferencesState>({ showSuiteRecommendations: true });
  const [internalSuitePreferencesLoaded, setInternalSuitePreferencesLoaded] = useState(false);
  const [internalSuitePreferencesError, setInternalSuitePreferencesError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (propGlobalShortcut === undefined) {
      if (!isTauriDesktop()) {
        setInternalGlobalShortcutLoaded(true);
      } else {
        setInternalGlobalShortcutSupported(true);
        void invoke<GlobalShortcutSettingsState>('get_global_shortcut_settings')
          .then(settings => setInternalGlobalShortcut(settings))
          .catch(() => setInternalGlobalShortcutError(t.settings.shortcutUnavailable))
          .finally(() => setInternalGlobalShortcutLoaded(true));
      }
    }
    if (propInstancePreferences === undefined) {
      if (!isTauriDesktop()) {
        setInternalInstancePreferencesLoaded(true);
      } else {
        void invoke<InstancePreferencesState>('get_instance_preferences')
          .then(saved => {
            setInternalInstancePreferences(saved);
            setInternalInstancePreferencesSupported(saved.supported ?? true);
          })
          .catch(() => setInternalInstancePreferencesError(t.settings.instancePreferencesUnavailable))
          .finally(() => setInternalInstancePreferencesLoaded(true));
      }
    }
    if (!isTauriDesktop()) {
      setInternalSuitePreferencesLoaded(true);
    } else {
      void invoke<SuitePreferencesState>('get_suite_preferences')
        .then(setInternalSuitePreferences)
        .catch(() => setInternalSuitePreferencesError(t.settings.suiteUnavailable))
        .finally(() => setInternalSuitePreferencesLoaded(true));
    }
  }, [isOpen, propGlobalShortcut, propInstancePreferences, t.settings.shortcutUnavailable, t.settings.instancePreferencesUnavailable, t.settings.suiteUnavailable]);

  const globalShortcut = propGlobalShortcut ?? internalGlobalShortcut;
  const globalShortcutLoaded = propGlobalShortcutLoaded ?? internalGlobalShortcutLoaded;
  const globalShortcutSupported = propGlobalShortcutSupported ?? internalGlobalShortcutSupported;
  const globalShortcutError = propGlobalShortcutError ?? internalGlobalShortcutError;

  const instancePreferences = propInstancePreferences ?? internalInstancePreferences;
  const instancePreferencesLoaded = propInstancePreferencesLoaded ?? internalInstancePreferencesLoaded;
  const instancePreferencesSupported = propInstancePreferencesSupported ?? internalInstancePreferencesSupported;
  const instancePreferencesError = propInstancePreferencesError ?? internalInstancePreferencesError;

  const handleGlobalShortcutChange = async (settings: Pick<GlobalShortcutSettingsState, 'enabled' | 'shortcut'>) => {
    if (propOnGlobalShortcutChange) {
      await propOnGlobalShortcutChange(settings);
      markSaved();
      return;
    }
    if (!isTauriDesktop()) {
      setInternalGlobalShortcutError(t.settings.shortcutDesktopOnly);
      return;
    }
    setInternalGlobalShortcutError(null);
    try {
      const saved = await invoke<GlobalShortcutSettingsState>('set_global_shortcut_settings', settings);
      setInternalGlobalShortcut(saved);
      markSaved();
    } catch {
      setInternalGlobalShortcutError(t.settings.shortcutRegisterError);
      throw new Error(t.settings.shortcutRegisterError);
    }
  };

  const handleSuitePreferencesChange = async (showSuiteRecommendations: boolean) => {
    if (!isTauriDesktop()) {
      setInternalSuitePreferencesError(t.settings.suiteDesktopOnly);
      return;
    }
    setInternalSuitePreferencesError(null);
    try {
      const saved = await invoke<SuitePreferencesState>('set_suite_preferences', { showSuiteRecommendations });
      setInternalSuitePreferences(saved);
      markSaved();
    } catch {
      setInternalSuitePreferencesError(t.settings.suiteSaveError);
      throw new Error(t.settings.suiteSaveError);
    }
  };

  const handleInstancePreferencesChange = async (allowMultipleInstances: boolean) => {
    if (propOnInstancePreferencesChange) {
      await propOnInstancePreferencesChange(allowMultipleInstances);
      markSaved();
      return;
    }
    if (!isTauriDesktop()) {
      setInternalInstancePreferencesError(t.settings.instancePreferencesDesktopOnly);
      return;
    }
    setInternalInstancePreferencesError(null);
    try {
      const saved = await invoke<InstancePreferencesState>('set_instance_preferences', { allowMultipleInstances });
      setInternalInstancePreferences(saved);
      setInternalInstancePreferencesSupported(saved.supported ?? true);
      markSaved();
    } catch {
      setInternalInstancePreferencesError(t.settings.instancePreferencesSaveError);
      throw new Error(t.settings.instancePreferencesSaveError);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setStartMinimizedOnStartup(readStartMinimizedOnStartup());
    setWinEOpenBehavior(readWinEOpenBehavior());
    if (!isTauriDesktop()) {
      setInternalAutostartLoaded(true);
      setInternalExplorerLoaded(true);
      setInternalAutostartError(t.settings.systemIntegrationDesktopOnly);
      return;
    }
    void fetchAutostartStatus()
      .then(enabled => setInternalAutostartEnabled(enabled))
      .catch(() => setInternalAutostartError(t.settings.systemIntegrationUnavailable))
      .finally(() => setInternalAutostartLoaded(true));
    void fetchExplorerIntegrationStatus()
      .then(enabled => setInternalExplorerEnabled(enabled))
      .catch(() => setInternalExplorerError(t.settings.systemIntegrationUnavailable))
      .finally(() => setInternalExplorerLoaded(true));
  }, [isOpen, t.settings.systemIntegrationDesktopOnly, t.settings.systemIntegrationUnavailable]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isTauriDesktop()) {
      setFolderHandler('unavailable');
      setWinEHandler('unavailable');
      return;
    }
    let cancelled = false;
    setFolderHandler(null);
    setFolderHandlerError(null);
    setWinEHandler(null);
    setWinEHandlerError(null);
    void fetchWindowsFolderHandler()
      .then(status => { if (!cancelled) setFolderHandler(status); })
      .catch(() => { if (!cancelled) setFolderHandlerError('read'); });
    void fetchWindowsWinEHandler()
      .then(status => { if (!cancelled) setWinEHandler(status); })
      .catch(() => { if (!cancelled) setWinEHandlerError('read'); });
    void fetchWindowsFolderHandlerExceptions()
      .then(list => { if (!cancelled) setFolderExceptions(list); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isOpen]);

  const handleAddFolderException = async (rawPath: string, includeSubfolders = newFolderExceptionSubfolders) => {
    const trimmed = rawPath.trim();
    if (!trimmed) return;
    setFolderExceptionInputError(null);
    const previousCount = folderExceptions.length;
    const exists = folderExceptions.some(item => item.path.toLowerCase() === trimmed.replace(/[\\/]+$/, '').toLowerCase());
    try {
      const updated = await setWindowsFolderHandlerExceptions([
        ...folderExceptions,
        { path: trimmed, includeSubfolders },
      ]);
      if (!exists && updated.length === previousCount) {
        setFolderExceptionInputError(t.settings.windowsFolderExceptionsInvalidPath);
        return;
      }
      setFolderExceptions(updated);
      setNewFolderExceptionPath('');
    } catch {
      setFolderExceptionInputError(t.settings.systemIntegrationSaveError);
    }
  };

  const handleToggleFolderExceptionSubfolders = async (path: string, includeSubfolders: boolean) => {
    try {
      const updated = await setWindowsFolderHandlerExceptions(
        folderExceptions.map(item => (item.path === path ? { ...item, includeSubfolders } : item)),
      );
      setFolderExceptions(updated);
    } catch {
      setFolderExceptionInputError(t.settings.systemIntegrationSaveError);
    }
  };

  const handleRemoveFolderException = async (path: string) => {
    setFolderExceptionInputError(null);
    setFolderExceptionStatusMessage(null);
    try {
      const updated = await setWindowsFolderHandlerExceptions(
        folderExceptions.filter(item => item.path !== path),
      );
      setFolderExceptions(updated);
    } catch {
      setFolderExceptionInputError(t.settings.systemIntegrationSaveError);
    }
  };

  const handleExportFolderExceptions = () => {
    if (folderExceptions.length === 0) return;
    setFolderExceptionInputError(null);
    const payload = {
      app: 'CyberFiles',
      kind: 'folder-handler-exceptions',
      version: 1,
      exportedAt: new Date().toISOString(),
      exceptions: folderExceptions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cyberfiles-folder-exceptions-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFolderExceptionStatusMessage(t.settings.windowsFolderExceptionsExportedToast);
  };

  const handleImportFolderExceptionsText = async (jsonText: string) => {
    setFolderExceptionInputError(null);
    setFolderExceptionStatusMessage(null);
    try {
      const parsed: unknown = JSON.parse(jsonText);
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { exceptions?: unknown }).exceptions)
          ? (parsed as { exceptions: unknown[] }).exceptions
          : null;
      if (!rawList) {
        setFolderExceptionInputError(t.settings.windowsFolderExceptionsImportInvalid);
        return;
      }
      const candidates: FolderHandlerException[] = [];
      for (const entry of rawList) {
        if (typeof entry === 'string' && entry.trim()) {
          candidates.push({ path: entry.trim(), includeSubfolders: true });
        } else if (entry && typeof entry === 'object' && typeof (entry as { path?: unknown }).path === 'string') {
          const path = (entry as { path: string }).path.trim();
          const includeSubfolders = typeof (entry as { includeSubfolders?: unknown }).includeSubfolders === 'boolean'
            ? (entry as { includeSubfolders: boolean }).includeSubfolders
            : true;
          if (path) candidates.push({ path, includeSubfolders });
        }
      }
      if (candidates.length === 0) {
        setFolderExceptionInputError(t.settings.windowsFolderExceptionsImportInvalid);
        return;
      }
      const mergedByKey = new Map<string, FolderHandlerException>();
      for (const item of [...folderExceptions, ...candidates]) {
        const key = item.path.replace(/[\\/]+$/, '').toLowerCase();
        mergedByKey.set(key, item);
      }
      const updated = await setWindowsFolderHandlerExceptions([...mergedByKey.values()]);
      if (updated.length === 0) {
        setFolderExceptionInputError(t.settings.windowsFolderExceptionsImportInvalid);
        return;
      }
      setFolderExceptions(updated);
      setFolderExceptionStatusMessage(
        t.settings.windowsFolderExceptionsImportedToast.replace('{count}', String(updated.length)),
      );
    } catch {
      setFolderExceptionInputError(t.settings.windowsFolderExceptionsImportInvalid);
    }
  };

  const handleFolderHandlerChange = async (enabled: boolean) => {
    setFolderHandlerBusy(true);
    setFolderHandlerError(null);
    try {
      setFolderHandler(await setWindowsFolderHandler(enabled));
    } catch {
      setFolderHandlerError('write');
      setFolderHandler(await fetchWindowsFolderHandler().catch(() => null));
    } finally {
      setFolderHandlerBusy(false);
    }
  };

  const handleWinEHandlerChange = async (enabled: boolean) => {
    setWinEHandlerBusy(true);
    setWinEHandlerError(null);
    try {
      setWinEHandler(await setWindowsWinEHandler(enabled));
    } catch {
      setWinEHandlerError('write');
      setWinEHandler(await fetchWindowsWinEHandler().catch(() => null));
    } finally {
      setWinEHandlerBusy(false);
    }
  };

  const handleAutostartChange = async (enabled: boolean) => {
    setInternalAutostartError(null);
    try {
      const applied = await persistAutostart(enabled);
      setInternalAutostartEnabled(applied);
    } catch {
      setInternalAutostartError(t.settings.systemIntegrationSaveError);
      throw new Error(t.settings.systemIntegrationSaveError);
    }
  };

  const handleExplorerIntegrationChange = async (enabled: boolean) => {
    setInternalExplorerError(null);
    try {
      const applied = await persistExplorerIntegration(enabled);
      setInternalExplorerEnabled(applied);
    } catch {
      setInternalExplorerError(t.settings.systemIntegrationSaveError);
      throw new Error(t.settings.systemIntegrationSaveError);
    }
  };

  const handleStartMinimizedOnStartupChange = (enabled: boolean) => {
    setStartMinimizedOnStartup(enabled);
    writeStartMinimizedOnStartup(enabled);
  };

  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [shortcutCaptureError, setShortcutCaptureError] = useState<string | null>(null);

  /* The reset clears storage and then reloads, because every preference is read once on mount:
     a reload is what makes the defaults reach the panes, the theme and the tab strip at the
     same time. Reset the native preferences first, including the Windows folder association. */
  const handleResetPreferences = async () => {
    setResetBusy(true);
    setResetError(false);
    try {
      if (isTauriDesktop()) await invoke('reset_app_preferences');
    } catch {
      setResetBusy(false);
      setResetError(true);
      return;
    }
    resetLocalPreferences();
    window.location.reload();
  };

  // Layered Escape (CF-KB-003): while a shortcut is being recorded, the
  // capture listener below owns Escape and only cancels the recording.
  // Otherwise the first Escape clears an active search query, and the
  // next one closes the panel (the trap then restores focus).
  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isRecordingShortcut) return;
      if (settingsSearch.trim()) {
        setSettingsSearch('');
        contentRef.current?.scrollTo({ top: 0 });
        searchInputRef.current?.focus();
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isOpen, isRecordingShortcut, settingsSearch, onClose]);

  // Initial focus lands in the settings search when the panel opens
  // (CF-KB-003). This passive effect runs after the trap's layout-effect
  // panel focus, so the field still wins.
  useEffect(() => {
    if (isOpen) searchInputRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !isRecordingShortcut) return;
    const handleShortcutKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.key === 'Escape') {
        setIsRecordingShortcut(false);
        setShortcutCaptureError(null);
        return;
      }

      const key = keyFromEvent(event);
      if (!key) return;
      const modifiers = [
        event.ctrlKey ? 'Ctrl' : '',
        event.altKey ? 'Alt' : '',
        event.shiftKey ? 'Shift' : '',
        event.metaKey ? 'Super' : '',
      ].filter(Boolean);
      if (modifiers.length === 0) {
        setShortcutCaptureError(t.settings.shortcutNeedsModifier);
        return;
      }

      const shortcut = [...modifiers, key].join('+');
      setIsRecordingShortcut(false);
      setShortcutCaptureError(null);
      void handleGlobalShortcutChange({ enabled: globalShortcut.enabled, shortcut }).catch(() => {});
    };

    window.addEventListener('keydown', handleShortcutKeyDown, true);
    return () => window.removeEventListener('keydown', handleShortcutKeyDown, true);
  }, [isOpen, isRecordingShortcut, globalShortcut.enabled, handleGlobalShortcutChange, t.settings.shortcutNeedsModifier]);

  useEffect(() => {
    if (!isOpen) {
      setIsRecordingShortcut(false);
      setSettingsSearch('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const focusSettingsSearch = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
      const activeElement = document.activeElement;
      if ((activeElement instanceof HTMLInputElement && activeElement.type !== 'search' && activeElement !== searchInputRef.current) || activeElement instanceof HTMLTextAreaElement || (activeElement instanceof HTMLElement && activeElement.isContentEditable)) return;
      event.preventDefault();
      event.stopPropagation();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('keydown', focusSettingsSearch, true);
    return () => window.removeEventListener('keydown', focusSettingsSearch, true);
  }, [isOpen]);

  /* Every preference write flows back through props. Comparing their values
     catches the writes that happen in App (localStorage) without threading a
     separate save event through every control in this panel. The shortcut and
     instance values are deliberately absent: they are loaded asynchronously on
     open, so a diff there would flash Saved just for opening the panel. Their
     write handlers call markSaved() explicitly instead. */
  useEffect(() => {
    const values = [
      updateNotifications,
      emptyAreaDoubleClickNavigatesUp, typingActivatesFilter, mouseGesturesEnabled,
      folderStyleLocked, savedFolderStyles, recentItemStyle, hiddenItemStyle,
      imageTooltipThumbnailsEnabled, thumbnailsEnabled, notificationBannersEnabled,
      operationsBadgeEnabled, toastDurationMs, tooltipsEnabled, dateFormat, listerTextScale,
      startupBehavior, startupSessionId, sessions, autoFolderSizeEnabled, singleClickOpen,
      deleteConfirmation, sidebarLocationsOpenInNewTab, newTabsNextToCurrent,
      tabStripPosition, toolbarLabelPosition, showNewTabButton, newTabButtonAction,
      doubleClickTabBar, doubleClickTabAction, defaultNewTabPath, tabCloseButtonMode,
      tabTitleMarquee, tabSizePreferences,
    ];
    const snapshot = JSON.stringify(values);
    const previous = savedSnapshotRef.current;
    savedSnapshotRef.current = snapshot;
    if (previous !== null && previous !== snapshot && isOpen) markSaved();
  });

  useLayoutEffect(() => {
    const panel = contentRef.current;
    if (!isOpen || !panel) return;
    const sections = Array.from(panel.querySelectorAll<HTMLElement>('[data-settings-tab-content]'));
    const tokens = normalizeSettingsSearch(settingsSearch).split(' ').filter(Boolean);
    const visibleSections: Array<{ element: HTMLElement; tab: SettingsTab; hasMatches: boolean }> = [];
    let count = 0;

    sections.forEach(section => {
      const tabName = section.dataset.settingsTabContent as SettingsTab | undefined;
      if (!tabName || !settingsTabs.includes(tabName)) return;
      const marked = Array.from(section.querySelectorAll<HTMLElement>('[data-settings-search-unit]'));
      marked.forEach(unit => unit.removeAttribute('data-settings-search-hidden'));
      const units = marked.filter(unit => !marked.some(other => other !== unit && other.contains(unit)));
      const matchingUnits = new Set<HTMLElement>();

      units.forEach(unit => {
        let group = unit;
        while (group.parentElement && group.parentElement !== section) group = group.parentElement;
        const heading = group === unit ? '' : group.querySelector<HTMLElement>('[data-settings-group-label]')?.textContent ?? '';
        const accessibleLabels = Array.from(unit.querySelectorAll<HTMLElement>('[aria-label]'), control => control.getAttribute('aria-label') ?? '');
        const corpus = normalizeSettingsSearch([settingsTabLabels[tabName], heading, unit.textContent, ...accessibleLabels].join(' '));
        const matches = searchActive && tokens.length > 0 && tokens.every(token => corpus.includes(token));
        unit.toggleAttribute('data-settings-search-hidden', searchActive && !matches);
        if (matches) {
          matchingUnits.add(unit);
          count += 1;
        }
      });

      Array.from(section.children).forEach(child => {
        if (child instanceof HTMLElement) {
          child.toggleAttribute('data-settings-search-hidden', searchActive && !units.some(unit => matchingUnits.has(unit) && child.contains(unit)));
        }
      });
      const hasMatches = matchingUnits.size > 0;
      section.toggleAttribute('data-settings-search-hidden', searchActive && !hasMatches);
      section.setAttribute('data-settings-search-category', settingsTabLabels[tabName]);
      section.removeAttribute('data-settings-search-show-category');
      visibleSections.push({ element: section, tab: tabName, hasMatches });
    });

    const shownTabs = new Set<SettingsTab>();
    visibleSections.forEach(({ element, tab: tabName, hasMatches }) => {
      if (searchActive && hasMatches && !shownTabs.has(tabName)) {
        element.setAttribute('data-settings-search-show-category', '');
        shownTabs.add(tabName);
      }
    });
    setSearchResultCount(previous => previous === count ? previous : count);
  });

  if (!isOpen) return null;

  const themeCopy = {
    cyberfiles: t.settings.cyberfiles,
    gray: t.settings.gray,
    light: t.settings.light,
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-end bg-black/70 backdrop-blur-sm" onMouseDown={onClose}>
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="cyberfiles-settings-panel flex h-full w-full max-w-[720px] flex-col overflow-hidden border-l border-neutral-700 bg-neutral-900 shadow-2xl"
        onMouseDown={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-950 text-cyan-300">
              <Palette className="h-4 w-4" />
            </div>
            <div>
              <h2 id="settings-title" className="text-base font-semibold text-neutral-100">{t.settings.title}</h2>
              <p className="mt-0.5 text-xs text-neutral-400">{t.settings.subtitle}</p>
            </div>
          </div>
          <Tooltip label={t.settings.close} shortcut="Esc" placement="bottom">
            <button onClick={onClose} className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100" aria-label={t.settings.close}>
              <X className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>

        <div className="border-b border-neutral-800 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" aria-hidden="true" />
            <input
              ref={searchInputRef}
              id="settings-search"
              type="search"
              aria-label={t.settings.searchPlaceholder}
              aria-controls="settings-tab-panel"
              autoComplete="off"
              spellCheck={false}
              value={settingsSearch}
              onChange={event => {
                setSettingsSearch(event.target.value);
                contentRef.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={event => {
                if (event.key === 'Escape' && settingsSearch.trim()) {
                  event.preventDefault();
                  event.stopPropagation();
                  setSettingsSearch('');
                  contentRef.current?.scrollTo({ top: 0 });
                }
              }}
              placeholder={t.settings.searchPlaceholder}
              className="cyberfiles-settings-search h-10 w-full rounded-lg border border-neutral-700 bg-neutral-950/80 py-2 pl-10 pr-36 text-sm text-neutral-100 placeholder:text-neutral-500 outline-none transition-colors focus:border-cyan-600 focus:ring-1 focus:ring-cyan-600/40"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-2">
              {searchActive && (
                <button type="button" aria-label={t.settings.searchClear} onClick={() => { setSettingsSearch(''); contentRef.current?.scrollTo({ top: 0 }); searchInputRef.current?.focus(); }} className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {searchActive ? (
                <span role="status" aria-live="polite" className="whitespace-nowrap text-[10px] font-medium text-neutral-400">
                  {plural(language, searchResultCount, t.settings.searchResultCount, t.settings.searchResultsCount.replace('{count}', String(searchResultCount)))}
                </span>
              ) : <kbd className="keyboard-hint text-neutral-500">Ctrl+F</kbd>}
            </div>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <aside className="shrink-0 border-b border-neutral-800 bg-neutral-950/55 p-2.5 sm:flex sm:w-40 sm:flex-col sm:border-b-0 sm:border-r">
            <div role="tablist" aria-label={t.settings.title} className={'flex gap-1 overflow-x-auto sm:flex-col sm:overflow-y-auto' + (searchActive ? ' hidden' : '')}>
              {([
                { id: 'general', label: t.settings.generalTab, icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
                { id: 'appearance', label: t.settings.appearance, icon: <Palette className="h-3.5 w-3.5" /> },
                { id: 'navigation', label: t.settings.navigationTab, icon: <Compass className="h-3.5 w-3.5" /> },
                { id: 'folders', label: t.settings.foldersTab, icon: <FolderOpen className="h-3.5 w-3.5" /> },
                { id: 'shortcuts', label: t.settings.shortcutsTab, icon: <Keyboard className="h-3.5 w-3.5" /> },
              ] as const).map(item => (
                <button
                  key={item.id}
                  id={'settings-tab-' + item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  aria-controls="settings-tab-panel"
                  tabIndex={tab === item.id ? 0 : -1}
                  onClick={() => selectTab(item.id)}
                  onKeyDown={event => {
                    const currentIndex = settingsTabs.indexOf(item.id);
                    const nextIndex = event.key === 'Home' ? 0
                      : event.key === 'End' ? settingsTabs.length - 1
                        : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (currentIndex + 1) % settingsTabs.length
                          : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (currentIndex - 1 + settingsTabs.length) % settingsTabs.length
                            : -1;
                    if (nextIndex < 0) return;
                    event.preventDefault();
                    selectTab(settingsTabs[nextIndex]);
                    document.getElementById('settings-tab-' + settingsTabs[nextIndex])?.focus();
                  }}
                  className={'flex shrink-0 items-center gap-2 rounded-md border px-3 py-2 text-left text-[13px] font-medium transition-colors sm:w-full ' + (tab === item.id ? 'border-cyan-600/60 bg-cyan-950/45 text-cyan-200' : 'border-transparent text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100')}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
            {/* Suite pattern: the Close action lives at the foot of the tab rail,
                so it keeps its place whether the tabs are visible or searching. */}
            <div className="cyberfiles-settings-save-footer mt-3 sm:mt-auto">
              <span key={savePulse} className={'cyberfiles-settings-save-pulse' + (savePulse > 0 ? ' is-active' : '')} aria-hidden="true" />
              <div className={'cyberfiles-settings-saved-slot' + (savedVisible ? ' is-visible' : '')} aria-live="polite" aria-atomic="true">
                <div className="cyberfiles-settings-saved-slot-inner">
                  <div className="cyberfiles-settings-saved-pill">
                    <span className="cyberfiles-settings-saved-dot" aria-hidden="true" />
                    <span>{t.settings.saved}</span>
                  </div>
                </div>
              </div>
              <DialogButton size="compact" shortcut="Esc" aria-keyshortcuts="Escape" onClick={onClose} className="w-full">
                {t.settings.close}
              </DialogButton>
            </div>
          </aside>
          <div id="settings-tab-panel" ref={contentRef} role={searchActive ? 'region' : 'tabpanel'} aria-label={searchActive ? t.settings.searchPlaceholder : undefined} aria-labelledby={searchActive ? undefined : 'settings-tab-' + tab} tabIndex={0} className={'min-h-0 min-w-0 flex-1 overflow-y-auto p-5 ' + (searchActive ? 'cyberfiles-settings-search-mode flex flex-col gap-4' : 'space-y-3')}>
            {searchActive && searchResultCount === 0 && (
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/50 px-4 py-8 text-center text-sm text-neutral-400">{t.settings.searchNoResults}</div>
            )}
            {!searchActive && (
              <div className="space-y-1.5 border-b border-neutral-800 pb-3">
                <h3 className="text-[15px] font-semibold text-neutral-100">{settingsTabLabels[tab]}</h3>
                <p className="text-xs leading-snug text-neutral-400">{settingsTabDescriptions[tab]}</p>
              </div>
            )}
          <div data-settings-tab-content="appearance" hidden={!searchActive && tab !== 'appearance'} className="space-y-3">
          <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
            <div data-settings-search-unit>
              <div className="text-xs font-medium text-neutral-200">{t.settings.themeSection}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.themeSectionDescription}</p>
              <div role="radiogroup" aria-label={t.settings.themeSection} className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                {themes.map(option => {
                  const copy = themeCopy[option];
                  const selected = theme === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTheme(option)}
                      className={`relative rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-cyan-400 bg-cyan-950/40 ring-1 ring-cyan-400/25'
                          : 'border-neutral-700 bg-neutral-950/50 hover:border-neutral-500 hover:bg-neutral-800/70'
                      }`}
                    >
                      <ThemePreview theme={option} tint={tint} className="mb-3" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-neutral-100">{copy.name}</span>
                        {selected && <Check className="h-4 w-4 flex-shrink-0 text-cyan-300" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div data-settings-search-unit className="mt-3 border-t border-neutral-800 pt-3">
              <div className="text-xs font-medium text-neutral-200">{t.settings.accentTint}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.accentTintDescription}</p>
              <div role="radiogroup" aria-label={t.settings.accentTint} className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                {TINTS.map(item => {
                  const selected = tint === item.id;
                  const swatch = theme === 'light' ? item.swatchLight : item.swatchDark;
                  return (
                    <Tooltip key={item.id} label={t.settings.tints[item.id]} placement="top">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={t.settings.tints[item.id]}
                        onClick={() => setTint(item.id)}
                        className={`h-7 w-7 cursor-pointer rounded-full border border-white/15 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                          selected ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-neutral-950' : ''
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
            <div className="mb-2">
              <div className="text-xs font-medium text-neutral-200">{t.settings.listerTextSize}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.listerTextSizeDescription}</p>
            </div>
            <div role="radiogroup" aria-label={t.settings.listerTextSize} className="grid gap-2 sm:grid-cols-4">
              {([
                { id: 'small', label: t.settings.listerTextSizeSmall, description: t.settings.listerTextSizeSmallDescription },
                { id: 'normal', label: t.settings.listerTextSizeNormal, description: t.settings.listerTextSizeNormalDescription },
                { id: 'large', label: t.settings.listerTextSizeLarge, description: t.settings.listerTextSizeLargeDescription },
                { id: 'xlarge', label: t.settings.listerTextSizeXLarge, description: t.settings.listerTextSizeXLargeDescription },
              ] as const).map(option => (
                <Tooltip key={option.id} label={option.description} placement="top">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={listerTextScale === option.id}
                    onClick={() => onListerTextScaleChange(option.id)}
                    className={`min-w-0 w-full rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${listerTextScale === option.id ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100' : 'border-neutral-700 bg-neutral-900/60 text-neutral-300 hover:border-neutral-600 hover:bg-neutral-800/70'}`}
                  >
                    <span className="block text-[11px] font-semibold">{option.label}</span>
                    {/* Sample row text at the selected scale, drawn like a real lister line. */}
                    <span
                      className="mt-1.5 block truncate font-medium text-neutral-100"
                      style={{ fontSize: `calc(11.5px * ${listerTextScaleFactor(option.id)})` }}
                    >
                      informe-proyecto-2026.pdf
                    </span>
                    <span
                      className="block truncate font-sans text-neutral-400"
                      style={{ fontSize: `calc(10.5px * ${listerTextScaleFactor(option.id)})` }}
                    >
                      PDF · 2,4 MB
                    </span>
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>

          </div>
          <div data-settings-tab-content="general" hidden={!searchActive && tab !== 'general'} className="space-y-3">
          <div data-settings-search-unit className="pt-4">
            <div data-settings-group-label className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{t.settings.language}</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.languageSectionDescription}</p>
            <div className="mt-2 inline-flex rounded-lg border border-neutral-700 bg-neutral-950/60 p-1">
              {LANGUAGE_OPTIONS.map(option => (
                <button key={option.value} onClick={() => setLanguage(option.value)} className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${language === option.value ? 'bg-cyan-950 text-cyan-200' : 'text-neutral-400 hover:text-neutral-100'}`}>{option.label}</button>
              ))}
            </div>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
            <div className="mb-2">
              <div className="text-xs font-medium text-neutral-200">{t.settings.dateFormat}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.dateFormatDescription}</p>
            </div>
            <div role="radiogroup" aria-label={t.settings.dateFormat} className="grid gap-2 sm:grid-cols-3">
              {([
                { id: 'application', label: t.settings.dateFormatApplication, description: t.settings.dateFormatApplicationDescription },
                { id: 'system', label: t.settings.dateFormatSystem, description: t.settings.dateFormatSystemDescription },
                { id: 'universal', label: t.settings.dateFormatUniversal, description: t.settings.dateFormatUniversalDescription },
              ] as const).map(option => (
                <Tooltip key={option.id} label={option.description} placement="top">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={dateFormat === option.id}
                    onClick={() => onDateFormatChange(option.id)}
                    className={`min-w-0 rounded-md border px-2.5 py-2 text-left transition-colors ${dateFormat === option.id ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100' : 'border-neutral-700 bg-neutral-900/60 text-neutral-300 hover:border-neutral-600 hover:bg-neutral-800/70'}`}
                  >
                    <span className="block text-[11px] font-semibold">{option.label}</span>
                    <span className="mt-1 block truncate text-[10px] text-neutral-500">{t.settings.dateFormatRecentPreview}</span>
                    <span className="block truncate font-sans text-[10px] tabular-nums text-neutral-300">{formatDateTimeForDisplay(Date.now(), undefined, option.id, language)}</span>
                    <span className="mt-1 block truncate text-[10px] text-neutral-500">{t.settings.dateFormatOlderPreview}</span>
                    <span className="block truncate font-sans text-[10px] tabular-nums text-neutral-300">{formatDateTimeForDisplay(new Date(2021, 11, 31, 14, 30).getTime(), undefined, option.id, language)}</span>
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
            <div className="mb-2">
              <div className="text-xs font-medium text-neutral-200">{t.settings.preserveSearchOnClose}</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.preserveSearchOnCloseDescription}</p>
            </div>
            <div role="radiogroup" aria-label={t.settings.preserveSearchOnClose} className="grid gap-2 sm:grid-cols-3">
              {([
                { id: 'ask', label: t.settings.preserveSearchAsk, description: t.settings.preserveSearchAskDescription },
                { id: 'keep', label: t.settings.preserveSearchKeep, description: t.settings.preserveSearchKeepDescription },
                { id: 'discard', label: t.settings.preserveSearchDiscard, description: t.settings.preserveSearchDiscardDescription },
              ] as const).map(option => (
                <Tooltip key={option.id} label={option.description} placement="top">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={preserveSearchPref === option.id}
                    onClick={() => {
                      setPreserveSearchPref(option.id);
                      writePreserveSearchPreference(option.id);
                    }}
                    className={`min-w-0 rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      preserveSearchPref === option.id
                        ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100'
                        : 'border-neutral-700 bg-neutral-900/60 text-neutral-300 hover:border-neutral-600 hover:bg-neutral-800/70'
                    }`}
                  >
                    <span className="block text-[11px] font-semibold">{option.label}</span>
                    <span className="mt-1 block text-[10px] leading-relaxed text-neutral-400">{option.description}</span>
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>

          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.startupSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.startupDescription}</p>
            <div role="radiogroup" aria-label={t.settings.startupSection} className="space-y-2">
              {([
                { id: 'continue', label: t.settings.startupContinue, description: t.settings.startupContinueDescription },
                { id: 'home', label: t.settings.startupHome, description: t.settings.startupHomeDescription },
                { id: 'session', label: t.settings.startupSession, description: t.settings.startupSessionDescription },
              ] as const).map(option => (
                <label key={option.id} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors ${startupBehavior === option.id ? 'border-cyan-700/70 bg-cyan-950/20 text-neutral-200' : 'border-neutral-800 bg-neutral-950/60 text-neutral-400 hover:border-neutral-700'}`}>
                    <input
                      type="radio"
                      name="startup-behavior"
                      value={option.id}
                      checked={startupBehavior === option.id}
                      onChange={() => onStartupBehaviorChange(option.id)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-neutral-200">{option.label}</span>
                      <span className="mt-1 block leading-relaxed">{option.description}</span>
                    </span>
                  </label>
              ))}
            </div>
            {startupBehavior === 'session' && (
              <div className="mt-3 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
                <label className="block text-xs font-medium text-neutral-200" htmlFor="startup-session-select">{t.settings.startupChooseSession}</label>
                <select
                    id="startup-session-select"
                    value={startupSessionId}
                    onChange={event => onStartupSessionIdChange(event.target.value)}
                    className="mt-2 w-full rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-2 text-xs text-neutral-200 outline-none focus:border-cyan-600"
                  >
                    <option value={DEFAULT_SESSION_PROFILE_ID}>{t.workspaceProfiles.defaultSession}</option>
                    {sessions.map(session => <option key={session.id} value={session.id}>{session.name}</option>)}
                  </select>
                <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">{t.settings.startupSessionHelp}</p>
              </div>
            )}
          </div>

          </div>
          <div data-settings-tab-content="appearance" hidden={!searchActive && tab !== 'appearance'} className="space-y-3">
          <div className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.interfaceSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.interfaceSectionDescription}</p>
            <div className="space-y-2">
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={notificationBannersEnabled}
                      onChange={event => onNotificationBannersEnabledChange(event.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.showNotificationBanners}</span>
                      <span className="mt-1 block">{t.settings.showNotificationBannersDescription}</span>
                    </span>
                  </label>
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={operationsBadgeEnabled}
                      onChange={event => onOperationsBadgeEnabledChange(event.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.operationsCompletionBadge}</span>
                      <span className="mt-1 block">{t.settings.operationsCompletionBadgeDescription}</span>
                    </span>
                  </label>
              </div>
              {notificationBannersEnabled && (
                <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                  <label className="block text-[13px] font-medium text-neutral-200" htmlFor="toast-duration-range">{t.settings.toastDuration}</label>
                  <p className="mt-1">{t.settings.toastDurationDescription}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <input
                      id="toast-duration-range"
                      type="range"
                      min={1500}
                      max={15000}
                      step={500}
                      value={toastDurationMs}
                      onChange={event => onToastDurationMsChange(Number(event.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
                    />
                    <span className="w-14 text-right font-mono text-[11px] text-cyan-200">{t.settings.toastDurationSeconds.replace('{seconds}', String(toastDurationMs / 1000))}</span>
                  </div>
                </div>
              )}
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={autoFolderSizeEnabled}
                      onChange={event => onAutoFolderSizeEnabledChange(event.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.autoFolderSize}</span>
                      <span className="mt-1 block">{t.settings.autoFolderSizeDescription}</span>
                    </span>
                  </label>
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={tooltipsEnabled}
                      onChange={event => onTooltipsEnabledChange(event.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.showTooltips}</span>
                      <span className="mt-1 block">{t.settings.showTooltipsDescription}</span>
                    </span>
                  </label>
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <div className="font-medium text-neutral-200">{t.settings.toolbarLabels}</div>
                <p className="mt-1">{t.settings.toolbarLabelsDescription}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {TOOLBAR_LABEL_POSITIONS.map(position => (
                    <label
                      key={position}
                      className={toolbarLabelPosition === position
                        ? 'flex cursor-pointer items-center gap-1.5 rounded-md border border-cyan-700 bg-cyan-950/45 px-2.5 py-1.5 text-cyan-100'
                        : 'flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900/60 px-2.5 py-1.5 text-neutral-300 transition-colors hover:border-neutral-600'}
                    >
                      <input
                        type="radio"
                        name="toolbar-label-position"
                        value={position}
                        checked={toolbarLabelPosition === position}
                        onChange={() => onToolbarLabelPositionChange(position)}
                        className="h-3.5 w-3.5 accent-cyan-400"
                      />
                      <span>{position === 'none' ? t.settings.toolbarLabelNone : position === 'right' ? t.settings.toolbarLabelRight : position === 'left' ? t.settings.toolbarLabelLeft : position === 'top' ? t.settings.toolbarLabelTop : t.settings.toolbarLabelBottom}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>
          </div>
          <div data-settings-tab-content="shortcuts" hidden={!searchActive && tab !== 'shortcuts'} className="space-y-3">
          <div data-settings-search-unit className="pt-4">
            <div className="flex items-start gap-2">
              <Keyboard className="mt-0.5 h-4 w-4 flex-shrink-0 text-cyan-300" />
              <div>
                <div data-settings-group-label className="text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.hotkeySection}</div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">{t.settings.hotkeyDescription}</p>
              </div>
            </div>

            <label className={`mt-3 flex items-center gap-2 text-xs ${globalShortcutSupported ? 'text-neutral-200' : 'text-neutral-500'}`}>
              <input
                type="checkbox"
                checked={globalShortcut.enabled}
                disabled={!globalShortcutLoaded || !globalShortcutSupported}
                onChange={event => void handleGlobalShortcutChange({ enabled: event.target.checked, shortcut: globalShortcut.shortcut }).catch(() => {})}
                className="h-4 w-4 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              {t.settings.hotkeyEnabled}
            </label>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="min-w-20 text-xs text-neutral-400">{t.settings.hotkeyShortcut}</span>
              <kbd className="keyboard-hint text-neutral-200">{globalShortcut.shortcut}</kbd>
              <button
                type="button"
                disabled={!globalShortcutLoaded || !globalShortcutSupported}
                onClick={() => {
                  setShortcutCaptureError(null);
                  setIsRecordingShortcut(true);
                }}
                className="rounded-md border border-neutral-700 px-2.5 py-1.5 text-xs text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isRecordingShortcut ? t.settings.hotkeyRecording : t.settings.hotkeyChange}
              </button>
              <button
                type="button"
                disabled={!globalShortcutLoaded || !globalShortcutSupported}
                onClick={() => {
                  setIsRecordingShortcut(false);
                  setShortcutCaptureError(null);
                  void handleGlobalShortcutChange({ enabled: true, shortcut: 'Alt+Shift+F' }).catch(() => {});
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                {t.settings.hotkeyRestore}
              </button>
            </div>

            <p className={`mt-2 text-[11px] ${globalShortcutError || shortcutCaptureError ? 'text-rose-300' : 'text-neutral-500'}`}>
              {shortcutCaptureError || globalShortcutError || (!globalShortcutSupported
                ? t.settings.shortcutDesktopOnly
                : !globalShortcutLoaded
                  ? t.settings.shortcutUnavailable
                  : globalShortcut.enabled
                    ? globalShortcut.registered ? t.settings.hotkeyActive : t.settings.hotkeyNotRegistered
                    : t.settings.hotkeyDisabled)}
            </p>
          </div>

          </div>
          <div data-settings-tab-content="general" hidden={!searchActive && tab !== 'general'} className="space-y-3">
          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.instancesSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.instancesSectionDescription}</p>
            <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
              <label className={`flex items-center gap-2 ${instancePreferencesSupported ? 'cursor-pointer text-neutral-200' : 'text-neutral-500'}`}>
                  <input
                    type="checkbox"
                    checked={instancePreferences.allowMultipleInstances}
                    disabled={!instancePreferencesLoaded || !instancePreferencesSupported}
                    onChange={event => void handleInstancePreferencesChange(event.target.checked).catch(() => {})}
                    className="h-4 w-4 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400 disabled:cursor-not-allowed"
                  />
                  {t.settings.multipleInstancesAllowed}
                </label>
              <p className="mt-1 pl-6">{t.settings.multipleInstancesDescription}</p>
              {instancePreferencesError && (
                <p className="mt-1 pl-6 text-rose-300">{instancePreferencesError}</p>
              )}
              {instancePreferencesLoaded && !instancePreferencesSupported && !instancePreferencesError && (
                <p className="mt-1 pl-6">{t.settings.instancePreferencesDesktopOnly}</p>
              )}
              {instancePreferencesSupported && !instancePreferencesLoaded && (
                <p className="mt-1 pl-6">{t.settings.instancePreferencesUnavailable}</p>
              )}
            </div>
          </div>

          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.suiteSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.suiteSectionDescription}</p>
            <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={internalSuitePreferences.showSuiteRecommendations}
                  disabled={!internalSuitePreferencesLoaded}
                  onChange={event => void handleSuitePreferencesChange(event.target.checked).catch(() => {})}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400 disabled:cursor-not-allowed"
                />
                <span>
                  <span className="block text-[13px] font-medium text-neutral-200">{t.settings.showSuiteRecommendations}</span>
                  <span className="mt-1 block">{t.settings.showSuiteRecommendationsDescription}</span>
                </span>
              </label>
              {internalSuitePreferencesError && (
                <p className="mt-1 pl-6 text-rose-300">{internalSuitePreferencesError}</p>
              )}
            </div>
          </div>

          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.windowsIntegrationSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.windowsIntegrationSectionDescription}</p>
            <div className="space-y-2">
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={internalAutostartEnabled}
                    disabled={!internalAutostartLoaded}
                    onChange={event => void handleAutostartChange(event.target.checked).catch(() => {})}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.startWithWindows}</span>
                    <span className="mt-1 block">{t.settings.startWithWindowsDescription}</span>
                  </span>
                </label>
                {!internalAutostartLoaded && <p className="mt-1 pl-6">{t.settings.systemIntegrationUnavailable}</p>}
                {internalAutostartError && <p className="mt-1 pl-6 text-rose-300">{internalAutostartError}</p>}
              </div>
              {/* Only meaningful for a boot launch: manual launches always show the window. */}
              {internalAutostartEnabled && (
                <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={startMinimizedOnStartup}
                      onChange={event => handleStartMinimizedOnStartupChange(event.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.startMinimized}</span>
                      <span className="mt-1 block">{t.settings.startMinimizedDescription}</span>
                    </span>
                  </label>
                </div>
              )}
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={internalExplorerEnabled}
                    disabled={!internalExplorerLoaded}
                    onChange={event => void handleExplorerIntegrationChange(event.target.checked).catch(() => {})}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.explorerIntegration}</span>
                    <span className="mt-1 block">{t.settings.explorerIntegrationDescription}</span>
                  </span>
                </label>
                {!internalExplorerLoaded && <p className="mt-1 pl-6">{t.settings.systemIntegrationUnavailable}</p>}
                {internalExplorerError && <p className="mt-1 pl-6 text-rose-300">{internalExplorerError}</p>}
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex items-start gap-2.5 has-enabled:cursor-pointer">
                  <input
                    type="checkbox"
                    checked={folderHandler === 'on'}
                    disabled={folderHandlerBusy || (folderHandler !== 'on' && folderHandler !== 'off')}
                    onChange={event => void handleFolderHandlerChange(event.target.checked)}
                    aria-labelledby="windows-folder-handler-label"
                    aria-describedby="windows-folder-handler-description"
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span id="windows-folder-handler-label" className="block text-[13px] font-medium text-neutral-200">{t.settings.windowsFolderHandler}</span>
                    <span id="windows-folder-handler-description" className="mt-1 block">{t.settings.windowsFolderHandlerDescription}</span>
                  </span>
                </label>
                {folderHandler === 'unavailable' && <p className="mt-1 pl-6">{t.settings.windowsFolderHandlerUnavailable}</p>}
                {folderHandler === 'needsRestore' && (
                  <div className="mt-1 space-y-1 pl-6">
                    <p role="status">{t.settings.windowsFolderHandlerNeedsRestore}</p>
                    <button type="button" className="font-medium text-cyan-400 underline disabled:opacity-50" disabled={folderHandlerBusy} onClick={() => void handleFolderHandlerChange(false)}>
                      {t.settings.windowsFolderHandlerRestore}
                    </button>
                  </div>
                )}
                {folderHandlerError && (
                  <p className="mt-1 pl-6 text-rose-300" role="alert">
                    {folderHandlerError === 'read' ? t.settings.systemIntegrationUnavailable : t.settings.systemIntegrationSaveError}
                  </p>
                )}

                {isTauriDesktop() && folderHandler !== 'unavailable' && (
                  <div className="mt-3 border-t border-neutral-800/80 pt-3 pl-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-neutral-200">{t.settings.windowsFolderExceptionsTitle}</div>
                        <p className="mt-0.5 text-[11px] text-neutral-400">{t.settings.windowsFolderExceptionsDescription}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={folderExceptionsImportInputRef}
                          type="file"
                          accept=".json,application/json"
                          className="hidden"
                          onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (!file) return;
                            void file.text().then(text => handleImportFolderExceptionsText(text)).catch(() => {
                              setFolderExceptionInputError(t.settings.windowsFolderExceptionsImportInvalid);
                            });
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => folderExceptionsImportInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300 transition-colors hover:border-cyan-600/60 hover:text-cyan-200"
                        >
                          <Upload className="h-3 w-3" />
                          <span>{t.settings.windowsFolderExceptionsImport}</span>
                        </button>
                        <button
                          type="button"
                          disabled={folderExceptions.length === 0}
                          onClick={handleExportFolderExceptions}
                          className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300 transition-colors hover:border-cyan-600/60 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Download className="h-3 w-3" />
                          <span>{t.settings.windowsFolderExceptionsExport}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={newFolderExceptionPath}
                        onChange={event => {
                          setNewFolderExceptionPath(event.target.value);
                          if (folderExceptionInputError) setFolderExceptionInputError(null);
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter' && newFolderExceptionPath.trim()) {
                            event.preventDefault();
                            void handleAddFolderException(newFolderExceptionPath);
                          }
                        }}
                        placeholder={t.settings.windowsFolderExceptionsPlaceholder}
                        aria-label={t.settings.windowsFolderExceptionsPlaceholder}
                        className="min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 font-mono text-xs text-neutral-100 placeholder:text-neutral-500 outline-none focus:border-cyan-500/70"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void chooseNativeFolder(t.settings.windowsFolderExceptionsChoose).then(chosen => {
                              if (chosen) void handleAddFolderException(chosen);
                            }).catch(() => {});
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-neutral-200 transition-colors hover:border-cyan-600/60 hover:text-cyan-200"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          <span>{t.settings.windowsFolderExceptionsChoose}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!newFolderExceptionPath.trim()}
                          onClick={() => void handleAddFolderException(newFolderExceptionPath)}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-600/60 bg-cyan-950/50 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-500 hover:bg-cyan-900/60 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{t.settings.windowsFolderExceptionsAdd}</span>
                        </button>
                      </div>
                    </div>

                    <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={newFolderExceptionSubfolders}
                        onChange={event => setNewFolderExceptionSubfolders(event.target.checked)}
                        className="h-3.5 w-3.5 rounded border-neutral-600 bg-neutral-950 accent-cyan-400"
                      />
                      <span>{t.settings.windowsFolderExceptionsIncludeSubfolders}</span>
                    </label>

                    {folderExceptionInputError && (
                      <p className="mt-1.5 text-[11px] text-rose-300" role="alert">
                        {folderExceptionInputError}
                      </p>
                    )}
                    {!folderExceptionInputError && folderExceptionStatusMessage && (
                      <p className="mt-1.5 text-[11px] text-emerald-300" role="status">
                        {folderExceptionStatusMessage}
                      </p>
                    )}

                    <div className="mt-2.5 space-y-1.5">
                      {folderExceptions.length === 0 ? (
                        <p className="text-[11px] text-neutral-500">{t.settings.windowsFolderExceptionsEmpty}</p>
                      ) : (
                        folderExceptions.map(item => (
                          <div
                            key={item.path}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-800 bg-neutral-900/70 px-2.5 py-1.5"
                          >
                            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-neutral-200" title={item.path}>
                              {item.path}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-neutral-400 hover:text-neutral-200">
                                <input
                                  type="checkbox"
                                  checked={item.includeSubfolders}
                                  onChange={event => void handleToggleFolderExceptionSubfolders(item.path, event.target.checked)}
                                  className="h-3 w-3 rounded border-neutral-600 bg-neutral-950 accent-cyan-400"
                                />
                                <span>{t.settings.windowsFolderExceptionsIncludeSubfolders}</span>
                              </label>
                              <Tooltip label={t.settings.windowsFolderExceptionsOpenInExplorer} placement="top">
                                <button
                                  type="button"
                                  aria-label={`${t.settings.windowsFolderExceptionsOpenInExplorer}: ${item.path}`}
                                  onClick={() => {
                                    setFolderExceptionInputError(null);
                                    void openFolderInWindowsExplorer(item.path).catch(() => {
                                      setFolderExceptionInputError(t.settings.windowsFolderExceptionsOpenInExplorerError);
                                    });
                                  }}
                                  className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-300"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                              <Tooltip label={t.settings.windowsFolderExceptionsRemove} placement="top">
                                <button
                                  type="button"
                                  aria-label={`${t.settings.windowsFolderExceptionsRemove}: ${item.path}`}
                                  onClick={() => void handleRemoveFolderException(item.path)}
                                  className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-rose-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex items-start gap-2.5 has-enabled:cursor-pointer">
                  <input
                    type="checkbox"
                    checked={winEHandler === 'on'}
                    disabled={winEHandlerBusy || (winEHandler !== 'on' && winEHandler !== 'off')}
                    onChange={event => void handleWinEHandlerChange(event.target.checked)}
                    aria-labelledby="windows-win-e-handler-label"
                    aria-describedby="windows-win-e-handler-description"
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span id="windows-win-e-handler-label" className="block text-[13px] font-medium text-neutral-200">{t.settings.windowsWinEHandler}</span>
                    <span id="windows-win-e-handler-description" className="mt-1 block">{t.settings.windowsWinEHandlerDescription}</span>
                  </span>
                </label>
                {winEHandler === 'unavailable' && <p className="mt-1 pl-6">{t.settings.windowsFolderHandlerUnavailable}</p>}
                {winEHandler === 'needsRestore' && (
                  <div className="mt-1 space-y-1 pl-6">
                    <p role="status">{t.settings.windowsWinEHandlerNeedsRestore}</p>
                    <button type="button" className="font-medium text-cyan-400 underline disabled:opacity-50" disabled={winEHandlerBusy} onClick={() => void handleWinEHandlerChange(false)}>
                      {t.settings.windowsWinEHandlerRestore}
                    </button>
                  </div>
                )}
                {winEHandlerError && (
                  <p className="mt-1 pl-6 text-rose-300" role="alert">
                    {winEHandlerError === 'read' ? t.settings.systemIntegrationUnavailable : t.settings.systemIntegrationSaveError}
                  </p>
                )}
                {winEHandler === 'on' && (
                  <div className="mt-3 border-t border-neutral-800/80 pt-3 pl-6">
                    <div className="font-medium text-neutral-200">{t.settings.windowsWinEOpenBehaviorLabel}</div>
                    <div className="mt-2 space-y-1.5">
                      {([
                        { value: 'focus' as const, label: t.settings.windowsWinEOpenBehaviorFocus },
                        { value: 'new-tab-this-pc' as const, label: t.settings.windowsWinEOpenBehaviorNewTabThisPc },
                        { value: 'new-tab-default' as const, label: t.settings.windowsWinEOpenBehaviorNewTabDefault },
                      ]).map(option => (
                        <label
                          key={option.value}
                          className="flex cursor-pointer items-center gap-2 text-xs text-neutral-300 hover:text-neutral-100"
                        >
                          <input
                            type="radio"
                            name="win-e-open-behavior"
                            value={option.value}
                            checked={winEOpenBehavior === option.value}
                            onChange={() => {
                              setWinEOpenBehavior(option.value);
                              writeWinEOpenBehavior(option.value);
                            }}
                            className="h-3.5 w-3.5 accent-cyan-400"
                          />
                          <span>{option.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.deletionSection}</div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-400">{t.settings.deletionSectionDescription}</p>
            <div className="space-y-2">
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={deleteConfirmation.ask}
                    onChange={event => onDeleteConfirmationChange({ ...deleteConfirmation, ask: event.target.checked })}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.confirmDelete}</span>
                    <span className="mt-1 block">{t.settings.confirmDeleteDescription}</span>
                  </span>
                </label>
              </div>
              {/* Only meaningful while the dialog is skipped: it is the answer that will be used. */}
              {!deleteConfirmation.ask && (
                <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={deleteConfirmation.permanently}
                      onChange={event => onDeleteConfirmationChange({ ...deleteConfirmation, permanently: event.target.checked })}
                      className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-rose-500 focus:ring-rose-400"
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-neutral-200">{t.settings.deletePermanentlyDefault}</span>
                      <span className="mt-1 block">{t.settings.deletePermanentlyDefaultDescription}</span>
                    </span>
                  </label>
                </div>
              )}
            </div>
          </div>

          </div>
          <div data-settings-tab-content="navigation" hidden={!searchActive && tab !== 'navigation'} className="space-y-3">
          <div ref={tabSettingsRef} className="pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.navigationSection}</div>
            <div className="space-y-2">
              <fieldset data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs text-neutral-400">
                <legend className="px-1 font-medium text-neutral-200">{t.settings.tabStripPosition}</legend>
                <p className="mb-2 leading-relaxed">{t.settings.tabStripPositionDescription}</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['top', 'bottom', 'left', 'right'] as const).map(position => (
                    <label key={position} className={tabStripPosition === position ? 'flex cursor-pointer items-center gap-2 rounded-md border border-cyan-700 bg-cyan-950/45 px-3 py-2 text-cyan-100' : 'flex cursor-pointer items-center gap-2 rounded-md border border-neutral-700 bg-neutral-900/60 px-3 py-2 text-neutral-300 transition-colors hover:border-neutral-600'}>
                      <input type="radio" name="tab-strip-position" value={position} checked={tabStripPosition === position} onChange={() => onTabStripPositionChange(position)} className="h-4 w-4 accent-cyan-400" />
                      <span>{position === 'top' ? t.settings.tabStripTop : position === 'bottom' ? t.settings.tabStripBottom : position === 'left' ? t.settings.tabStripLeft : t.settings.tabStripRight}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs text-neutral-400">
                <legend className="px-1 font-medium text-neutral-200">{t.settings.tabDragHoverTitle}</legend>
                <label className="flex cursor-pointer items-center gap-2 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={tabSizePreferences.dragHoverActivationEnabled}
                    onChange={event => onTabSizePreferencesChange({ ...tabSizePreferences, dragHoverActivationEnabled: event.target.checked })}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  <span>{t.settings.tabDragHoverEnabled}</span>
                </label>
                <p className="mt-1 pl-6 leading-relaxed">{t.settings.tabDragHoverDescription}</p>
                <label className={`mt-3 flex flex-wrap items-center gap-2 pl-6 ${tabSizePreferences.dragHoverActivationEnabled ? 'text-neutral-300' : 'text-neutral-500'}`}>
                  <span>{t.settings.tabDragHoverDelay}</span>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    step={20}
                    disabled={!tabSizePreferences.dragHoverActivationEnabled}
                    value={tabSizePreferences.dragHoverActivationDelay}
                    onChange={event => onTabSizePreferencesChange({
                      ...tabSizePreferences,
                      dragHoverActivationDelay: Math.min(3000, Math.max(100, event.currentTarget.valueAsNumber || 100)),
                    })}
                    className="w-24 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-neutral-100 focus:border-cyan-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <span>{t.settings.milliseconds}</span>
                </label>
              </fieldset>
              <fieldset data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs text-neutral-400">
                <legend className="px-1 font-medium text-neutral-200">{t.settings.tabSizing}</legend>
                <p className="mb-3 leading-relaxed">{t.settings.tabSizingDescription}</p>

                <div className="font-medium text-cyan-200">{t.settings.horizontalTabs}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(['automatic', 'fixed'] as TabWidthMode[]).map(mode => (
                    <label key={mode} className={tabSizePreferences.horizontalMode === mode ? 'flex cursor-pointer items-center gap-2 rounded-md border border-cyan-700 bg-cyan-950/45 px-3 py-2 text-cyan-100' : 'flex cursor-pointer items-center gap-2 rounded-md border border-neutral-700 bg-neutral-900/60 px-3 py-2 text-neutral-300'}>
                      <input type="radio" name="horizontal-tab-width-mode" checked={tabSizePreferences.horizontalMode === mode} onChange={() => onTabSizePreferencesChange({ ...tabSizePreferences, horizontalMode: mode })} className="h-4 w-4 accent-cyan-400" />
                      <span>{mode === 'automatic' ? t.settings.tabWidthAutomatic : t.settings.tabWidthFixed}</span>
                    </label>
                  ))}
                </div>

                {tabSizePreferences.horizontalMode === 'automatic' && (
                  <div className="mt-3 space-y-2">
                    <label className="flex cursor-pointer items-center gap-2 text-neutral-300">
                      <input type="checkbox" checked={tabSizePreferences.horizontalEqualWidth} onChange={event => onTabSizePreferencesChange({ ...tabSizePreferences, horizontalEqualWidth: event.target.checked })} className="h-4 w-4 accent-cyan-400" />
                      <span>{t.settings.tabEqualWidth}</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-neutral-300">
                      <input type="checkbox" checked={tabSizePreferences.horizontalShrinkToFit} onChange={event => onTabSizePreferencesChange({ ...tabSizePreferences, horizontalShrinkToFit: event.target.checked })} className="h-4 w-4 accent-cyan-400" />
                      <span>{t.settings.tabShrinkToFit}</span>
                    </label>
                  </div>
                )}

                <div className={`mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 ${tabSizePreferences.horizontalMode === 'automatic' && !tabSizePreferences.horizontalShrinkToFit ? 'opacity-45' : ''}`}>
                  {tabSizePreferences.horizontalMode === 'fixed' ? (
                    <label className="text-neutral-300">
                      <span className="mb-1 block text-[11px] font-semibold text-neutral-500">{t.settings.tabFixedWidth}</span>
                      <span className="flex items-center gap-2">
                        <input type="number" min={80} max={360} value={tabSizePreferences.horizontalFixedWidth} onChange={event => onTabSizePreferencesChange({ ...tabSizePreferences, horizontalFixedWidth: Math.min(360, Math.max(80, event.currentTarget.valueAsNumber || 80)) })} className="w-24 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-neutral-100 focus:border-cyan-600 focus:outline-none" />
                        <span>{t.settings.pixels}</span>
                      </span>
                    </label>
                  ) : (
                    <>
                      <label className="text-neutral-300">
                        <span className="mb-1 block text-[11px] font-semibold text-neutral-500">{t.settings.tabMinimumWidth}</span>
                        <span className="flex items-center gap-2">
                          <input type="number" min={80} max={240} disabled={!tabSizePreferences.horizontalShrinkToFit} value={tabSizePreferences.horizontalMinWidth} onChange={event => { const value = Math.min(240, Math.max(80, event.currentTarget.valueAsNumber || 80)); onTabSizePreferencesChange({ ...tabSizePreferences, horizontalMinWidth: value, horizontalMaxWidth: Math.max(value, tabSizePreferences.horizontalMaxWidth) }); }} className="w-24 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-neutral-100 focus:border-cyan-600 focus:outline-none disabled:cursor-not-allowed" />
                          <span>{t.settings.pixels}</span>
                        </span>
                      </label>
                      <label className="text-neutral-300">
                        <span className="mb-1 block text-[11px] font-semibold text-neutral-500">{t.settings.tabMaximumWidth}</span>
                        <span className="flex items-center gap-2">
                          <input type="number" min={80} max={360} disabled={!tabSizePreferences.horizontalShrinkToFit} value={tabSizePreferences.horizontalMaxWidth} onChange={event => { const value = Math.min(360, Math.max(80, event.currentTarget.valueAsNumber || 80)); onTabSizePreferencesChange({ ...tabSizePreferences, horizontalMaxWidth: value, horizontalMinWidth: Math.min(value, tabSizePreferences.horizontalMinWidth) }); }} className="w-24 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-neutral-100 focus:border-cyan-600 focus:outline-none disabled:cursor-not-allowed" />
                          <span>{t.settings.pixels}</span>
                        </span>
                      </label>
                    </>
                  )}
                </div>

                {displayScale !== 1 && (
                  <p className={`mt-2 text-[10px] leading-relaxed text-neutral-500 ${tabSizePreferences.horizontalMode === 'automatic' && !tabSizePreferences.horizontalShrinkToFit ? 'opacity-45' : ''}`}>
                    {t.settings.tabPixelScaleNote
                      .replace('{scale}', String(Math.round(displayScale * 100)))
                      .replace('{value}', String(tabSizePreferences.horizontalMode === 'fixed' ? tabSizePreferences.horizontalFixedWidth : tabSizePreferences.horizontalMaxWidth))
                      .replace('{physical}', String(Math.round((tabSizePreferences.horizontalMode === 'fixed' ? tabSizePreferences.horizontalFixedWidth : tabSizePreferences.horizontalMaxWidth) * displayScale)))}
                  </p>
                )}

                <div className="mt-4 border-t border-neutral-800 pt-3">
                  <div className="font-medium text-cyan-200">{t.settings.verticalTabs}</div>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    {(['automatic', 'fixed'] as TabWidthMode[]).map(mode => (
                      <label key={mode} className={tabSizePreferences.verticalMode === mode ? 'flex cursor-pointer items-center gap-2 rounded-md border border-cyan-700 bg-cyan-950/45 px-3 py-2 text-cyan-100' : 'flex cursor-pointer items-center gap-2 rounded-md border border-neutral-700 bg-neutral-900/60 px-3 py-2 text-neutral-300'}>
                        <input type="radio" name="vertical-tab-width-mode" checked={tabSizePreferences.verticalMode === mode} onChange={() => onTabSizePreferencesChange({ ...tabSizePreferences, verticalMode: mode })} className="h-4 w-4 accent-cyan-400" />
                        <span>{mode === 'automatic' ? t.settings.tabWidthAutomatic : t.settings.tabWidthFixed}</span>
                      </label>
                    ))}
                    {tabSizePreferences.verticalMode === 'fixed' && (
                      <label className="ml-1 text-neutral-300">
                        <span className="mb-1 block text-[11px] font-semibold text-neutral-500">{t.settings.tabVerticalWidth}</span>
                        <span className="flex items-center gap-2">
                          <input type="number" min={100} max={360} value={tabSizePreferences.verticalWidth} onChange={event => onTabSizePreferencesChange({ ...tabSizePreferences, verticalWidth: Math.min(360, Math.max(100, event.currentTarget.valueAsNumber || 100)) })} className="w-24 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-neutral-100 focus:border-cyan-600 focus:outline-none" />
                          <span>{t.settings.pixels}</span>
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              </fieldset>
              <fieldset data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-900/30 p-3">
                <legend className="px-1 font-medium text-neutral-200">{t.settings.tabCloseButtonMode}</legend>
                <p className="mb-2 leading-relaxed">{t.settings.tabCloseButtonModeDescription}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(['hover', 'active', 'always'] as TabCloseButtonMode[]).map(mode => (
                    <label
                      key={mode}
                      className={tabCloseButtonMode === mode
                        ? 'flex cursor-pointer items-center gap-2 rounded-md border border-cyan-700 bg-cyan-950/45 px-3 py-2 text-cyan-100 text-xs'
                        : 'flex cursor-pointer items-center gap-2 rounded-md border border-neutral-700 bg-neutral-900/60 px-3 py-2 text-neutral-300 text-xs transition-colors hover:border-neutral-600'}
                    >
                      <input
                        type="radio"
                        name="tab-close-button-mode"
                        value={mode}
                        checked={tabCloseButtonMode === mode}
                        onChange={() => onTabCloseButtonModeChange(mode)}
                        className="h-4 w-4 accent-cyan-400"
                      />
                      <span>
                        {mode === 'hover' ? t.settings.tabCloseButtonHover : mode === 'active' ? t.settings.tabCloseButtonActive : t.settings.tabCloseButtonAlways}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs text-neutral-400">
                <legend className="px-1 font-medium text-neutral-200">{t.settings.tabTitleMarqueeTitle}</legend>
                <label className="flex cursor-pointer items-center gap-2 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={tabTitleMarquee}
                    onChange={event => onTabTitleMarqueeChange(event.target.checked)}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  <span>{t.settings.tabTitleMarqueeEnabled}</span>
                </label>
                <p className="mt-1 pl-6 leading-relaxed">{t.settings.tabTitleMarqueeDescription}</p>
              </fieldset>
              {renderNewTabActionSetting(
                t.settings.showNewTabButton,
                t.settings.showNewTabButtonDescription,
                showNewTabButton,
                onShowNewTabButtonChange,
                newTabButtonAction,
                onNewTabButtonActionChange,
              )}
              {renderNewTabActionSetting(
                t.settings.doubleClickTabBar,
                t.settings.doubleClickTabBarDescription,
                doubleClickTabBar,
                onDoubleClickTabBarChange,
                doubleClickTabAction,
                onDoubleClickTabActionChange,
              )}
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3 text-xs leading-relaxed text-neutral-400">
                <div className="font-medium text-neutral-200">{t.settings.defaultNewTabFolder}</div>
                <p className="mt-1 text-neutral-500">{t.settings.defaultNewTabFolderDescription}</p>
                {renderNewTabPathPicker(defaultNewTabPath, onDefaultNewTabPathChange, t.settings.defaultNewTabFolderThisPc)}
                {defaultNewTabPath && (
                  <button
                    type="button"
                    onClick={() => onDefaultNewTabPathChange('')}
                    className="mt-2 text-[11px] font-medium text-cyan-300 transition-colors hover:text-cyan-100"
                  >
                    {t.settings.defaultNewTabFolderReset}
                  </button>
                )}
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={sidebarLocationsOpenInNewTab}
                    onChange={event => onSidebarLocationsOpenInNewTabChange(event.target.checked)}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.sidebarLocationsNewTab}</span>
                    <span className="mt-1 block">{t.settings.sidebarLocationsNewTabDescription}</span>
                  </span>
                </label>
              </div>
              <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={newTabsNextToCurrent}
                    onChange={event => onNewTabsNextToCurrentChange(event.target.checked)}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.newTabsNextToCurrent}</span>
                    <span className="mt-1 block">{t.settings.newTabsNextToCurrentDescription}</span>
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={singleClickOpen}
                onChange={event => onSingleClickOpenChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.singleClickOpen}</span>
                <span className="mt-1 block">{t.settings.singleClickOpenDescription}</span>
              </span>
            </label>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={emptyAreaDoubleClickNavigatesUp}
                onChange={event => onEmptyAreaDoubleClickNavigatesUpChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.emptyAreaDoubleClickUp}</span>
                <span className="mt-1 block">{t.settings.emptyAreaDoubleClickDescription}</span>
              </span>
            </label>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={typingActivatesFilter}
                onChange={event => onTypingActivatesFilterChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.typingActivatesFilter}</span>
                <span className="mt-1 block">{t.settings.typingActivatesFilterDescription}</span>
              </span>
            </label>
          </div>

          </div>
          <div data-settings-tab-content="shortcuts" hidden={!searchActive && tab !== 'shortcuts'} className="space-y-3">
          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={mouseGesturesEnabled}
                onChange={event => onMouseGesturesEnabledChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.mouseGestures}</span>
                <span className="mt-1 block">{t.settings.mouseGesturesDescription}</span>
              </span>
            </label>
          </div>

          </div>
          <div data-settings-tab-content="appearance" hidden={!searchActive && tab !== 'appearance'} className="space-y-3">
          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={recentItemStyle.enabled}
                    onChange={event => onRecentItemStyleChange({ ...recentItemStyle, enabled: event.target.checked })}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-neutral-200">{t.settings.recentItemsTitle}</span>
                    <span className="mt-1 block">{t.settings.recentItemsDescription}</span>
                  </span>
                </label>
              <button
                  type="button"
                  onClick={onRecentItemStyleReset}
                  className="inline-flex items-center gap-1.5 rounded border border-neutral-700 px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-200 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t.settings.recentItemsReset}
                </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-neutral-800 pt-3 sm:grid-cols-2">
              <ColorValueEditor
                label={t.settings.recentItemsTextColor}
                value={recentItemTextColor}
                onChange={textColor => onRecentItemStyleChange({ ...recentItemStyle, textColor })}
              />

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                  <input
                    type="checkbox"
                    checked={recentItemStyle.bold}
                    onChange={event => onRecentItemStyleChange({ ...recentItemStyle, bold: event.target.checked })}
                    className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                  />
                  {t.settings.recentItemsBold}
                </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                  <input
                    type="checkbox"
                    checked={recentItemStyle.italic}
                    onChange={event => onRecentItemStyleChange({ ...recentItemStyle, italic: event.target.checked })}
                    className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                  />
                  {t.settings.recentItemsItalic}
                </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                  <input
                    type="checkbox"
                    checked={recentItemStyle.backgroundEnabled}
                    onChange={event => onRecentItemStyleChange({ ...recentItemStyle, backgroundEnabled: event.target.checked })}
                    className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                  />
                  {t.settings.recentItemsBackgroundEnabled}
                </label>

              <ColorValueEditor
                label={t.settings.recentItemsBackgroundColor}
                disabled={!recentItemStyle.backgroundEnabled}
                value={recentItemStyle.backgroundColor}
                onChange={backgroundColor => onRecentItemStyleChange({ ...recentItemStyle, backgroundColor })}
              />

              <div className="flex items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-400 sm:col-span-2">
                <span>{t.settings.recentItemsPreview}:</span>
                <span
                  className="rounded px-1.5 py-0.5"
                  style={{
                    color: recentItemStyle.textColor === 'auto' ? 'var(--cyberfiles-recent-item-color)' : recentItemStyle.textColor,
                    fontWeight: recentItemStyle.bold ? 700 : 400,
                    fontStyle: recentItemStyle.italic ? 'italic' : 'normal',
                    backgroundColor: recentItemStyle.backgroundEnabled ? `color-mix(in srgb, ${recentItemStyle.backgroundColor} 18%, transparent)` : undefined,
                  }}
                >
                  {t.settings.recentItemsPreviewText}
                </span>
              </div>
            </div>
          </div>

          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={hiddenItemStyle.enabled}
                  onChange={event => onHiddenItemStyleChange({ ...hiddenItemStyle, enabled: event.target.checked })}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                />
                <span>
                  <span className="block text-[13px] font-medium text-neutral-200">{t.settings.hiddenItemsTitle}</span>
                  <span className="mt-1 block">{t.settings.hiddenItemsDescription}</span>
                </span>
              </label>
              <Tooltip label={t.settings.hiddenItemsReset} placement="top">
                <button
                  type="button"
                  onClick={onHiddenItemStyleReset}
                  className="inline-flex items-center gap-1.5 rounded border border-neutral-700 px-2 py-1 text-[10px] text-neutral-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-200 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t.settings.hiddenItemsReset}
                </button>
              </Tooltip>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-neutral-800 pt-3 sm:grid-cols-2">
              <ColorValueEditor
                label={t.settings.hiddenItemsTextColor}
                value={hiddenItemTextColor}
                onChange={textColor => onHiddenItemStyleChange({ ...hiddenItemStyle, textColor })}
              />

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                <input
                  type="checkbox"
                  checked={hiddenItemStyle.bold}
                  onChange={event => onHiddenItemStyleChange({ ...hiddenItemStyle, bold: event.target.checked })}
                  className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                />
                {t.settings.hiddenItemsBold}
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                <input
                  type="checkbox"
                  checked={hiddenItemStyle.italic}
                  onChange={event => onHiddenItemStyleChange({ ...hiddenItemStyle, italic: event.target.checked })}
                  className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                />
                {t.settings.hiddenItemsItalic}
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-300">
                <input
                  type="checkbox"
                  checked={hiddenItemStyle.backgroundEnabled}
                  onChange={event => onHiddenItemStyleChange({ ...hiddenItemStyle, backgroundEnabled: event.target.checked })}
                  className="h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                />
                {t.settings.hiddenItemsBackgroundEnabled}
              </label>

              <ColorValueEditor
                label={t.settings.hiddenItemsBackgroundColor}
                disabled={!hiddenItemStyle.backgroundEnabled}
                value={hiddenItemStyle.backgroundColor}
                onChange={backgroundColor => onHiddenItemStyleChange({ ...hiddenItemStyle, backgroundColor })}
              />

              <div className="flex items-center gap-2 rounded border border-neutral-800 bg-neutral-900/70 px-2 py-1.5 text-neutral-400 sm:col-span-2">
                <span>{t.settings.hiddenItemsPreview}:</span>
                <span
                  className="rounded px-1.5 py-0.5"
                  style={{
                    color: hiddenItemTextColor,
                    fontWeight: hiddenItemStyle.bold ? 700 : 400,
                    fontStyle: hiddenItemStyle.italic ? 'italic' : 'normal',
                    backgroundColor: hiddenItemStyle.backgroundEnabled ? `color-mix(in srgb, ${hiddenItemStyle.backgroundColor} 18%, transparent)` : undefined,
                  }}
                >
                  {t.settings.hiddenItemsPreviewText}
                </span>
              </div>
            </div>
          </div>
          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={imageTooltipThumbnailsEnabled}
                  onChange={event => onImageTooltipThumbnailsEnabledChange(event.target.checked)}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                />
                <span>
                  <span className="block text-[13px] font-medium text-neutral-200">{t.settings.imageTooltipThumbnails}</span>
                  <span className="mt-1 block">{t.settings.imageTooltipThumbnailsDescription}</span>
                </span>
              </label>
          </div>
          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={thumbnailsEnabled}
                onChange={event => onThumbnailsEnabledChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.thumbnails}</span>
                <span className="mt-1 block">{t.settings.thumbnailsDescription}</span>
              </span>
            </label>
          </div>

          </div>
          <div data-settings-tab-content="folders" hidden={!searchActive && tab !== 'folders'} className="space-y-3">
          <div data-settings-search-unit className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={folderStyleLocked}
                onChange={event => onFolderStyleLockedChange(event.target.checked)}
                className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
              />
              <span>
                <span className="block text-[13px] font-medium text-neutral-200">{t.settings.keepFolderStyle}</span>
                <span className="mt-1 block">{t.settings.keepFolderStyleDescription}</span>
              </span>
            </label>
          </div>

          <section data-settings-search-unit aria-labelledby="saved-folder-styles-heading" className="rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <h3 id="saved-folder-styles-heading" className="text-xs font-semibold text-neutral-100">{t.settings.savedFolderStylesTitle}</h3>
              <span className="rounded-full border border-neutral-700 px-2 py-0.5 text-[10px] text-neutral-400">{savedStyleEntries.length}</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.savedFolderStylesDescription}</p>
            {savedStyleEntries.length === 0 ? (
              <p className="mt-3 rounded-md border border-dashed border-neutral-700 px-3 py-4 text-xs leading-relaxed text-neutral-400">{t.settings.savedFolderStylesEmpty}</p>
            ) : (
              <div className="mt-3 space-y-3">
                {savedStyleEntries.map(([key, savedStyle]) => {
                  const draft = folderStyleDrafts[key] ?? savedStyle;
                  const displayPath = savedStyle.displayPath ?? key;
                  const folderName = displayPath.split(/[\\/]/).filter(Boolean).at(-1) ?? displayPath;
                  const isDirty = draft.viewMode !== savedStyle.viewMode || draft.sortField !== savedStyle.sortField
                    || draft.sortOrder !== savedStyle.sortOrder || draft.groupBy !== savedStyle.groupBy;
                  return (
                    <div key={key} className="rounded-lg border border-neutral-700/70 bg-neutral-900/70 p-3">
                      <div className="flex min-w-0 items-start gap-2">
                        <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-neutral-100">{folderName}</div>
                          <div className="mt-0.5 break-all font-mono text-[10px] text-neutral-400">{displayPath}</div>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="text-[10px] font-medium text-neutral-400">
                          {t.settings.savedFolderStyleView}
                          <select value={draft.viewMode} onChange={event => updateFolderStyleDraft(key, { viewMode: event.target.value as ViewMode })} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200">
                            <option value="details">{t.toolbar.viewDetails}</option>
                            <option value="compact">{t.toolbar.viewCompact}</option>
                            <option value="icons">{t.toolbar.viewIcons}</option>
                            <option value="tiles">{t.toolbar.viewTiles}</option>
                          </select>
                        </label>
                        <label className="text-[10px] font-medium text-neutral-400">
                          {t.settings.savedFolderStyleSort}
                          <select value={draft.sortField} onChange={event => updateFolderStyleDraft(key, { sortField: event.target.value as SortField })} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200">
                            {([
                              ['name', t.pane.columns.name],
                              ['modifiedDate', t.pane.columns.modified],
                              ['createdDate', t.pane.columns.created],
                              ['type', t.pane.columns.type],
                              ['size', t.pane.columns.size],
                              ['extension', t.pane.columns.extension],
                            ] as const).map(([field, label]) => <option key={field} value={field}>{label}</option>)}
                          </select>
                        </label>
                        <label className="text-[10px] font-medium text-neutral-400">
                          {t.settings.savedFolderStyleOrder}
                          <select value={draft.sortOrder} onChange={event => updateFolderStyleDraft(key, { sortOrder: event.target.value as SortOrder })} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200">
                            <option value="asc">{t.contextMenu.ascending}</option>
                            <option value="desc">{t.contextMenu.descending}</option>
                          </select>
                        </label>
                        <label className="text-[10px] font-medium text-neutral-400">
                          {t.settings.savedFolderStyleGroup}
                          <select value={draft.groupBy} onChange={event => updateFolderStyleDraft(key, { groupBy: event.target.value as GroupByField })} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200">
                            <option value="none">{t.contextMenu.groupNone}</option>
                            <option value="name">{t.pane.columns.name}</option>
                            <option value="modifiedDate">{t.pane.columns.modified}</option>
                            <option value="type">{t.pane.columns.type}</option>
                            <option value="size">{t.pane.columns.size}</option>
                          </select>
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-neutral-800 pt-3">
                        {isDirty && <button type="button" onClick={() => clearFolderStyleDraft(key)} className="rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-300 hover:bg-neutral-800">{t.settings.savedFolderStyleDiscard}</button>}
                        <button type="button" disabled={!isDirty} onClick={() => { if (onSavedFolderStyleChange(displayPath, draft)) clearFolderStyleDraft(key); }} className="rounded-md border border-cyan-700/70 bg-cyan-950/40 px-2.5 py-1.5 text-[11px] text-cyan-200 hover:bg-cyan-950/70 disabled:cursor-not-allowed disabled:opacity-40">{t.settings.savedFolderStyleSave}</button>
                        <button type="button" onClick={() => { if (onSavedFolderStyleRemove(displayPath)) clearFolderStyleDraft(key); }} className="inline-flex items-center gap-1 rounded-md border border-rose-900/70 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-rose-950/40"><Trash2 className="h-3 w-3" />{t.settings.savedFolderStyleRemove}</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          </div>
          <div data-settings-tab-content="general" hidden={!searchActive && tab !== 'general'} className="space-y-3">
          {supportsUpdateNotifications && (
            <button
              type="button"
              data-settings-search-unit
              role="switch"
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-left text-cyan-400 focus-visible:outline-2 focus-visible:outline-cyan-400"
              aria-checked={updateNotifications}
              aria-labelledby="files-update-notifications-title"
              aria-describedby="files-update-notifications-desc"
              onClick={() => onUpdateNotificationsChange(!updateNotifications)}
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span id="files-update-notifications-title" className="text-xs font-medium text-neutral-200">{t.about.autoUpdates}</span>
                <span id="files-update-notifications-desc" className="text-[11px] text-neutral-400">{t.about.autoUpdatesHint}</span>
              </span>
              <span aria-hidden="true" className={`cyberfiles-about-switch ${updateNotifications ? 'is-on' : ''}`} />
            </button>
          )}
          {/* The old card here was a paragraph listing every preference; it said nothing a user
              could act on. The space now holds the action the list was standing in for. */}
          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.welcomeGuideTitle}</div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
              <p className="min-w-0">{t.settings.welcomeGuideDescription}</p>
              <button
                type="button"
                data-settings-welcome-guide
                onClick={onShowOnboarding}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-700 px-2.5 py-1.5 text-[11px] text-neutral-200 transition-colors hover:border-cyan-700 hover:text-cyan-200"
              >
                {t.settings.showOnboarding}
              </button>
            </div>
          </div>
          <div data-settings-search-unit className="border-t border-neutral-800 pt-4">
            <div data-settings-group-label className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">{t.settings.resetSection}</div>
            <div data-settings-search-unit className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400">
              <p className="min-w-0">{t.settings.resetDescription}</p>
              <button
                type="button"
                onClick={() => setResetDialogOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rose-900/70 px-2.5 py-1.5 text-[11px] text-rose-300 transition-colors hover:bg-rose-950/40"
              >
                <RotateCcw className="h-3 w-3" />
                {t.settings.resetAction}
              </button>
            </div>
          </div>
          </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-center border-t border-neutral-800 bg-neutral-950/40 px-5 py-2.5">
          <Tooltip label={t.about.title} placement="top">
            <button
              type="button"
              onClick={onShowAbout}
              aria-label={t.about.title}
              className="group inline-flex flex-col items-center gap-1 rounded-md px-3 py-1 text-neutral-400 transition-colors hover:bg-neutral-800/60 hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <BrandIcon size={16} />
                <BrandWordmark />
                <span className="text-[10px] text-neutral-500">v{__APP_VERSION__}</span>
              </span>
              <span className="text-[10px] text-neutral-500">{t.about.copyright.replace('{year}', String(new Date().getFullYear()))}</span>
            </button>
          </Tooltip>
        </footer>
      </section>
      {/* Inside the panel's wrapper so the dialog paints above the panel (the wrapper is the
          stacking context), and its own backdrop must not close the settings underneath. */}
      {resetDialogOpen && (
        <div onMouseDown={event => event.stopPropagation()}>
          <ConfirmActionModal
            items={[]}
            title={t.settings.resetConfirmTitle}
            description={t.settings.resetConfirmDescription}
            errorMessage={resetError ? t.settings.resetFailed : undefined}
            confirmLabel={t.settings.resetConfirmAction}
            confirmVariant="danger"
            isBusy={resetBusy}
            onCancel={() => { if (!resetBusy) { setResetDialogOpen(false); setResetError(false); } }}
            onConfirm={() => { void handleResetPreferences(); }}
          />
        </div>
      )}
    </div>
  );
}
