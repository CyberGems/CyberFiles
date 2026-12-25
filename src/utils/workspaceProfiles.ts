import type { GroupByField, IconZoomLevel, SortField, SortOrder, TabState, ViewLayout, ViewMode } from '../types';

export const WORKSPACE_PROFILES_STORAGE_KEY = 'cyberfiles_workspace_profiles_v1';
export const DEFAULT_LAYOUT_PROFILE_ID = 'builtin-default-layout';
export const DEFAULT_SESSION_PROFILE_ID = 'builtin-default-session';

export type WorkspacePaneId = 'left' | 'right';
export type TabStripPosition = 'top' | 'bottom' | 'left' | 'right';
export type StartupBehavior = 'continue' | 'home' | 'session';
export type FileColumnId = 'extension' | 'name' | 'type' | 'size' | 'created' | 'modified' | 'attributes';

export interface FileColumnLayoutSnapshot {
  order: FileColumnId[];
  visible: FileColumnId[];
}

export interface FileColumnWidthsSnapshot {
  extension: number;
  name: number | null;
  type: number;
  size: number;
  created: number;
  modified: number;
  attributes: number;
}

export interface PaneColumnsSnapshot {
  layout: FileColumnLayoutSnapshot;
  widths: FileColumnWidthsSnapshot;
}

export interface LayoutSnapshot {
  layout: ViewLayout;
  tabStripPosition: TabStripPosition;
  previewOpen: boolean;
  sidebarOpen: boolean;
  verticalSplitPercent: number;
  horizontalSplitPercent: number;
  previewSplitPercent: number;
  sidebarSplitPercent: number;
  columns: Record<WorkspacePaneId, PaneColumnsSnapshot>;
}

export type SavedTabState = Pick<
  TabState,
  'currentPath' | 'history' | 'historyIndex' | 'sortField' | 'sortOrder' | 'groupBy' | 'viewMode' | 'folderStyle' | 'folderStyleOnEntry' | 'customTitle' | 'tabColor' | 'lockClose' | 'flatView'
> & { id: string; title: string };

export interface TabSessionSnapshot {
  leftTabs: SavedTabState[];
  rightTabs: SavedTabState[];
  activeLeftTabIndex: number;
  activeRightTabIndex: number;
  activePane: WorkspacePaneId;
}

export interface LayoutProfile {
  id: string;
  name: string;
  snapshot: LayoutSnapshot;
  updatedAt: number;
}

export interface TabSessionProfile {
  id: string;
  name: string;
  snapshot: TabSessionSnapshot;
  updatedAt: number;
}

export interface WorkspaceProfile {
  id: string;
  name: string;
  layoutId: string;
  sessionId: string;
  updatedAt: number;
}

export interface WorkspaceProfileStore {
  layouts: LayoutProfile[];
  sessions: TabSessionProfile[];
  workspaces: WorkspaceProfile[];
  lastLayoutId: string;
  lastSessionId: string;
  lastWorkspaceId: string | null;
}

export const DEFAULT_LAYOUT_SNAPSHOT: LayoutSnapshot = {
  layout: 'dual-vertical',
  tabStripPosition: 'top',
  previewOpen: true,
  sidebarOpen: true,
  verticalSplitPercent: 50,
  horizontalSplitPercent: 50,
  previewSplitPercent: 72,
  sidebarSplitPercent: 22,
  columns: {
    left: {
      layout: { order: ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'], visible: ['name', 'type', 'size', 'created', 'modified'] },
      widths: { extension: 58, name: null, type: 148, size: 84, created: 140, modified: 140, attributes: 68 },
    },
    right: {
      layout: { order: ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'], visible: ['name', 'type', 'size', 'created', 'modified'] },
      widths: { extension: 58, name: null, type: 148, size: 84, created: 140, modified: 140, attributes: 68 },
    },
  },
};

const VALID_COLUMNS: FileColumnId[] = ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'];

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

/**
 * Repairs a saved column layout: keeps the order the user dragged, drops
 * column names the app no longer knows, appends the ones the saved array
 * omitted, and floors an empty visible list at `name`.
 *
 * Both the per-pane preferences and the saved profile snapshots go through
 * this, so the two copies cannot drift.
 */
export function normalizeColumnLayout(value: unknown): FileColumnLayoutSnapshot {
  const raw = value && typeof value === 'object' ? value as Partial<FileColumnLayoutSnapshot> : {};
  // Keep the order the user dragged: the saved array is authoritative for the
  // columns it names, and only the ones it omits are appended. Filtering a
  // canonical list by membership would silently restore the default order.
  const order: FileColumnId[] = Array.isArray(raw.order)
    ? ([] as FileColumnId[]).concat(
        raw.order.filter((column, index): column is FileColumnId =>
          VALID_COLUMNS.includes(column as FileColumnId) && raw.order!.indexOf(column) === index,
        ),
      )
    : [...VALID_COLUMNS];
  VALID_COLUMNS.forEach(column => { if (!order.includes(column)) order.push(column); });
  const savedHadTypeColumn = Array.isArray(raw.order) && raw.order.includes('type');
  // Files written before the type column existed must still show it. The
  // signal is a saved `visible` list with entries but no `type`; an empty list
  // is a deliberate "show nothing", which falls through to `name` below.
  const backfillType = !savedHadTypeColumn && Array.isArray(raw.visible) && raw.visible.length > 0;
  const visible: FileColumnId[] = Array.isArray(raw.visible)
    ? order.filter(column => raw.visible!.includes(column) || (column === 'type' && backfillType))
    : ['name', 'type', 'size', 'created', 'modified'];
  return { order, visible: visible.length > 0 ? visible : ['name'] };
}

/**
 * Repairs a saved column width set.
 *
 * Every limit here is the same one the header enforces while dragging, so a
 * value that survived a resize survives a reload.
 *
 * `name` is the one column that may be `null`, and `null` means "share the
 * remaining width". The pane paints it as `minmax(100px, 1fr)`, so an absent
 * or unusable value resolves to auto rather than to a fixed 160.
 *
 * The defaults match `DEFAULT_FILE_COLUMN_WIDTHS` in `fileColumnPreferences`,
 * which is what the pane paints on a first boot. They used to differ:
 * `created` and `modified` were 116 here and 140 there, so the same column had
 * two widths depending on whether a profile had been applied.
 */
export function normalizeColumnWidths(value: unknown): FileColumnWidthsSnapshot {
  const raw = value && typeof value === 'object' ? value as Partial<FileColumnWidthsSnapshot> : {};
  return {
    extension: clampNumber(raw.extension, 58, 42, 220),
    name: typeof raw.name === 'number' && Number.isFinite(raw.name) ? clampNumber(raw.name, 140, 100, 1600) : null,
    type: clampNumber(raw.type, 148, 80, 500),
    size: clampNumber(raw.size, 84, 56, 320),
    created: clampNumber(raw.created, 140, 80, 480),
    modified: clampNumber(raw.modified, 140, 80, 480),
    attributes: clampNumber(raw.attributes, 68, 48, 180),
  };
}

export function normalizeLayoutSnapshot(value: unknown): LayoutSnapshot {
  const raw = value && typeof value === 'object' ? value as Partial<LayoutSnapshot> : {};
  const rawColumns = raw.columns as Partial<Record<WorkspacePaneId, PaneColumnsSnapshot>> | undefined;
  const pane = (id: WorkspacePaneId): PaneColumnsSnapshot => {
    const rawPane: Partial<PaneColumnsSnapshot> = rawColumns?.[id] ?? {};
    return {
      layout: normalizeColumnLayout(rawPane.layout),
      widths: normalizeColumnWidths(rawPane.widths),
    };
  };
  return {
    layout: raw.layout === 'dual-horizontal' || raw.layout === 'single' ? raw.layout : 'dual-vertical',
    tabStripPosition: raw.tabStripPosition === 'bottom' || raw.tabStripPosition === 'left' || raw.tabStripPosition === 'right' ? raw.tabStripPosition : 'top',
    previewOpen: typeof raw.previewOpen === 'boolean' ? raw.previewOpen : DEFAULT_LAYOUT_SNAPSHOT.previewOpen,
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : DEFAULT_LAYOUT_SNAPSHOT.sidebarOpen,
    verticalSplitPercent: clampNumber(raw.verticalSplitPercent, 50, 20, 80),
    horizontalSplitPercent: clampNumber(raw.horizontalSplitPercent, 50, 20, 80),
    previewSplitPercent: clampNumber(raw.previewSplitPercent, 72, 20, 80),
    sidebarSplitPercent: clampNumber(raw.sidebarSplitPercent, 22, 20, 42),
    columns: { left: pane('left'), right: pane('right') },
  };
}

function normalizeSortField(value: unknown): SortField {
  return value === 'size' || value === 'type' || value === 'createdDate' || value === 'modifiedDate' || value === 'extension' || value === 'attributes'
    ? value
    : 'name';
}

function normalizeGroupBy(value: unknown): GroupByField {
  return value === 'name' || value === 'modifiedDate' || value === 'type' || value === 'size' ? value : 'none';
}

function normalizeViewMode(value: unknown): ViewMode {
  return value === 'compact' || value === 'icons' || value === 'tiles' ? value : 'details';
}

function normalizeIconZoom(value: unknown): IconZoomLevel | undefined {
  return value === 'small' || value === 'medium' || value === 'large' || value === 'xlarge' ? value : undefined;
}

function normalizeSavedTab(value: unknown, pane: WorkspacePaneId, index: number): SavedTabState {
  const raw = value && typeof value === 'object' ? value as Partial<SavedTabState> : {};
  const history = Array.isArray(raw.history) ? raw.history.filter(path => typeof path === 'string') : [];
  const sortField = normalizeSortField(raw.sortField);
  const sortOrder: SortOrder = raw.sortOrder === 'desc' ? 'desc' : 'asc';
  const viewMode = normalizeViewMode(raw.viewMode);
  const groupBy = normalizeGroupBy(raw.groupBy);
  const rawFolderStyle = raw.folderStyle && typeof raw.folderStyle === 'object' ? raw.folderStyle : undefined;
  const folderStyleIconZoom = normalizeIconZoom(rawFolderStyle?.iconZoom);
  const folderStyle = rawFolderStyle ? {
    sortField: normalizeSortField(rawFolderStyle.sortField),
    sortOrder: rawFolderStyle.sortOrder === 'desc' ? 'desc' as const : 'asc' as const,
    groupBy: normalizeGroupBy(rawFolderStyle.groupBy ?? raw.groupBy),
    viewMode: normalizeViewMode(rawFolderStyle.viewMode),
    ...(folderStyleIconZoom ? { iconZoom: folderStyleIconZoom } : {}),
  } : { sortField, sortOrder, groupBy, viewMode };
  const rawStyleOnEntry = raw.folderStyleOnEntry && typeof raw.folderStyleOnEntry === 'object' ? raw.folderStyleOnEntry : undefined;
  const folderStyleOnEntry = rawStyleOnEntry ? {
    sortField: normalizeSortField(rawStyleOnEntry.sortField),
    sortOrder: rawStyleOnEntry.sortOrder === 'desc' ? 'desc' as const : 'asc' as const,
    groupBy: normalizeGroupBy(rawStyleOnEntry.groupBy),
    viewMode: normalizeViewMode(rawStyleOnEntry.viewMode),
  } : undefined;
  const currentPath = typeof raw.currentPath === 'string' ? raw.currentPath : '';
  const historyIndex = clampNumber(raw.historyIndex, history.length - 1, -1, Math.max(-1, history.length - 1));
  return {
    id: typeof raw.id === 'string' ? raw.id : `${pane}-session-tab-${index + 1}`,
    title: typeof raw.title === 'string' ? raw.title : '',
    customTitle: typeof raw.customTitle === 'string' ? raw.customTitle.slice(0, 80) : undefined,
    tabColor: typeof raw.tabColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.tabColor) ? raw.tabColor : undefined,
    lockClose: raw.lockClose === true,
    flatView: raw.flatView === true,
    currentPath,
    history,
    historyIndex,
    sortField,
    sortOrder,
    groupBy,
    viewMode,
    folderStyle,
    folderStyleOnEntry,
  };
}

export function normalizeSessionSnapshot(value: unknown): TabSessionSnapshot {
  const raw = value && typeof value === 'object' ? value as Partial<TabSessionSnapshot> : {};
  const leftTabs = Array.isArray(raw.leftTabs) ? raw.leftTabs.map((tab, index) => normalizeSavedTab(tab, 'left', index)) : [];
  const rightTabs = Array.isArray(raw.rightTabs) ? raw.rightTabs.map((tab, index) => normalizeSavedTab(tab, 'right', index)) : [];
  return {
    leftTabs: leftTabs.length ? leftTabs : [normalizeSavedTab(null, 'left', 0)],
    rightTabs: rightTabs.length ? rightTabs : [normalizeSavedTab(null, 'right', 0)],
    activeLeftTabIndex: Math.floor(clampNumber(raw.activeLeftTabIndex, 0, 0, Math.max(0, leftTabs.length - 1))),
    activeRightTabIndex: Math.floor(clampNumber(raw.activeRightTabIndex, 0, 0, Math.max(0, rightTabs.length - 1))),
    activePane: raw.activePane === 'right' ? 'right' : 'left',
  };
}

type StoredProfileRecord = Record<string, unknown> & { id: string; name: string };
type StoredWorkspaceRecord = StoredProfileRecord & { layoutId: string; sessionId: string };

function isStoredProfile(value: unknown): value is StoredProfileRecord {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.id === 'string' && typeof profile.name === 'string';
}

function isStoredWorkspace(value: unknown): value is StoredWorkspaceRecord {
  if (!isStoredProfile(value)) return false;
  return typeof value.layoutId === 'string' && typeof value.sessionId === 'string';
}

export function readWorkspaceProfileStore(): WorkspaceProfileStore {
  const fallback: WorkspaceProfileStore = {
    layouts: [],
    sessions: [],
    workspaces: [],
    lastLayoutId: DEFAULT_LAYOUT_PROFILE_ID,
    lastSessionId: DEFAULT_SESSION_PROFILE_ID,
    lastWorkspaceId: null,
  };
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(WORKSPACE_PROFILES_STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return fallback;
    const stored = raw as Record<string, unknown>;
    const layouts: LayoutProfile[] = Array.isArray(stored.layouts)
      ? stored.layouts.filter(isStoredProfile).map(profile => ({
          id: profile.id,
          name: profile.name,
          snapshot: normalizeLayoutSnapshot(profile.snapshot),
          updatedAt: clampNumber(profile.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        }))
      : [];
    const sessions: TabSessionProfile[] = Array.isArray(stored.sessions)
      ? stored.sessions.filter(isStoredProfile).map(profile => ({
          id: profile.id,
          name: profile.name,
          snapshot: normalizeSessionSnapshot(profile.snapshot),
          updatedAt: clampNumber(profile.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
        }))
      : [];
    const sessionIds = new Set<string>([DEFAULT_SESSION_PROFILE_ID, ...sessions.map(profile => profile.id)]);
    const layoutIds = new Set<string>([DEFAULT_LAYOUT_PROFILE_ID, ...layouts.map(profile => profile.id)]);
    const workspaces: WorkspaceProfile[] = Array.isArray(stored.workspaces)
      ? stored.workspaces
          .filter(isStoredWorkspace)
          .filter(profile => layoutIds.has(profile.layoutId) && sessionIds.has(profile.sessionId))
          .map(profile => ({
            id: profile.id,
            name: profile.name,
            layoutId: profile.layoutId,
            sessionId: profile.sessionId,
            updatedAt: clampNumber(profile.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
          }))
      : [];
    const lastWorkspaceId = typeof stored.lastWorkspaceId === 'string' ? stored.lastWorkspaceId : null;
    return {
      layouts,
      sessions,
      workspaces,
      lastLayoutId: typeof stored.lastLayoutId === 'string' && layoutIds.has(stored.lastLayoutId) ? stored.lastLayoutId : DEFAULT_LAYOUT_PROFILE_ID,
      lastSessionId: typeof stored.lastSessionId === 'string' && sessionIds.has(stored.lastSessionId) ? stored.lastSessionId : DEFAULT_SESSION_PROFILE_ID,
      lastWorkspaceId: lastWorkspaceId !== null && workspaces.some(profile => profile.id === lastWorkspaceId) ? lastWorkspaceId : null,
    };
  } catch {
    return fallback;
  }
}

export function writeWorkspaceProfileStore(store: WorkspaceProfileStore) {
  window.localStorage.setItem(WORKSPACE_PROFILES_STORAGE_KEY, JSON.stringify(store));
}

export function createProfileId(type: 'layout' | 'session' | 'workspace') {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${type}-${random}`;
}

export function defaultSessionSnapshot(systemHomePath: string, _systemHomeTitle: string): TabSessionSnapshot {
  const makeTab = (pane: WorkspacePaneId): SavedTabState => ({
    id: `${pane}-default-tab`,
    title: systemHomePath || '',
    currentPath: systemHomePath,
    history: [systemHomePath],
    historyIndex: 0,
    sortField: 'name',
    sortOrder: 'asc',
    groupBy: 'none',
    viewMode: 'details',
    folderStyle: { sortField: 'name', sortOrder: 'asc', groupBy: 'none', viewMode: 'details' },
  });
  return {
    leftTabs: [makeTab('left')],
    rightTabs: [makeTab('right')],
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    activePane: 'left',
  };
}
