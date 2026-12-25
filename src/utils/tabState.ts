import type { GroupByField, IconZoomLevel, SortField, SortOrder, TabState, ViewMode } from '../types';
import { NETWORK_PATH, RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';
import { isMediaStylePath } from './fileSystem';
import { folderStyleToCarry, resolveFolderStyle, savedFolderStyleForPath, type SavedFolderStyles } from './folderStylePreferences';
import { normalizeSessionSnapshot, type TabSessionSnapshot, type WorkspacePaneId } from './workspaceProfiles';
import { DEFAULT_FOLDER_STYLE } from './appPreferences';

export type FolderStyle = { viewMode: ViewMode; sortField: SortField; sortOrder: SortOrder; groupBy: GroupByField; iconZoom?: IconZoomLevel };

export function styleForPath(path: string, style: FolderStyle) {
  return { ...style, viewMode: isMediaStylePath(path) ? 'icons' as ViewMode : style.viewMode };
}

export function displayedStyleForPath(path: string, style: FolderStyle, savedStyles: SavedFolderStyles, styleLocked = false): FolderStyle {
  const resolved = styleLocked ? (savedFolderStyleForPath(path, savedStyles) ?? style) : resolveFolderStyle(path, style, savedStyles);
  // Recents is a timeline: entering it always lands newest-first, whatever the carried style is.
  if (path === RECENT_PATH) return { ...resolved, sortField: 'lastOpened', sortOrder: 'desc', groupBy: 'none' };
  return resolved;
}

export function getTabFolderStyle(tab: TabState): FolderStyle {
  return {
    viewMode: tab.folderStyle?.viewMode ?? tab.viewMode,
    sortField: tab.folderStyle?.sortField ?? tab.sortField,
    sortOrder: tab.folderStyle?.sortOrder ?? tab.sortOrder,
    groupBy: tab.folderStyle?.groupBy ?? tab.groupBy ?? 'none',
    ...(tab.folderStyle?.iconZoom ? { iconZoom: tab.folderStyle.iconZoom } : {}),
  };
}

export function getNavigationFolderStyle(tab: TabState, locked: boolean, savedStyles: SavedFolderStyles): FolderStyle {
  return folderStyleToCarry(tab.currentPath, getTabFolderStyle(tab), tab.folderStyleOnEntry, locked, savedStyles, DEFAULT_FOLDER_STYLE);
}

export function setTabViewMode(tab: TabState, viewMode: ViewMode): TabState {
  return { ...tab, viewMode, folderStyle: { ...getTabFolderStyle(tab), viewMode } };
}

export function setTabIconZoom(tab: TabState, iconZoom: IconZoomLevel): TabState {
  return { ...tab, folderStyle: { ...getTabFolderStyle(tab), iconZoom } };
}

export function toggleTabSort(tab: TabState, sortField: SortField): TabState {
  const sortOrder = tab.sortField === sortField && tab.sortOrder === 'asc' ? 'desc' : 'asc';
  return { ...tab, sortField, sortOrder, folderStyle: { ...getTabFolderStyle(tab), sortField, sortOrder } };
}

export const MAX_TAB_HISTORY_ENTRIES = 200;

export const createEmptyTab = (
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

export function restoreSessionTabs(snapshot: TabSessionSnapshot, pane: WorkspacePaneId, systemHomeTitle: string, recycleBinTitle: string, recentsTitle: string, networkTitle: string, savedStyles: SavedFolderStyles): TabState[] {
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

export function createSessionSnapshot(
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

export function suggestUnusedProfileName(base: string, names: string[]): string {
  const used = new Set(names.map(name => name.trim().toLocaleLowerCase()));
  if (!used.has(base.toLocaleLowerCase())) return base;
  let suffix = 2;
  while (used.has(`${base} ${suffix}`.toLocaleLowerCase())) suffix += 1;
  return `${base} ${suffix}`;
}
