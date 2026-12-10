import {
  normalizeColumnLayout,
  normalizeColumnWidths,
  type FileColumnId,
  type FileColumnLayoutSnapshot,
  type FileColumnWidthsSnapshot,
  type PaneColumnsSnapshot,
  type WorkspacePaneId,
} from './workspaceProfiles';

export const FILE_COLUMN_WIDTHS_STORAGE_KEY = 'cyberfiles_file_column_widths_v1';
export const FILE_COLUMN_LAYOUT_STORAGE_KEY = 'cyberfiles_file_column_layout_v1';

export const DEFAULT_FILE_COLUMN_WIDTHS: FileColumnWidthsSnapshot = {
  extension: 58,
  name: null,
  type: 148,
  size: 84,
  created: 140,
  modified: 140,
  attributes: 68,
};

const COLUMNS: FileColumnId[] = ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'];
export const DEFAULT_FILE_COLUMN_LAYOUT: FileColumnLayoutSnapshot = {
  order: COLUMNS,
  visible: ['name', 'type', 'size', 'created', 'modified'],
};

function readLayout(paneId: WorkspacePaneId): FileColumnLayoutSnapshot {
  try {
    const saved = JSON.parse(window.localStorage.getItem(`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_${paneId}`) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_FILE_COLUMN_LAYOUT;
    // One normalizer for both the per-pane preferences and the saved profile
    // snapshots, so a fix to one cannot leave the other behind.
    return normalizeColumnLayout(saved);
  } catch {
    return DEFAULT_FILE_COLUMN_LAYOUT;
  }
}

function readWidths(paneId: WorkspacePaneId): FileColumnWidthsSnapshot {
  try {
    const saved = JSON.parse(window.localStorage.getItem(`${FILE_COLUMN_WIDTHS_STORAGE_KEY}_${paneId}`) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_FILE_COLUMN_WIDTHS;
    // Same normalizer as the saved profiles, so a width means the same thing
    // on a first boot and after a profile is applied.
    return normalizeColumnWidths(saved);
  } catch {
    return DEFAULT_FILE_COLUMN_WIDTHS;
  }
}

export function readPaneColumnPreferences(paneId: WorkspacePaneId): PaneColumnsSnapshot {
  return { layout: readLayout(paneId), widths: readWidths(paneId) };
}

export function writePaneColumnPreferences(paneId: WorkspacePaneId, preferences: PaneColumnsSnapshot) {
  try {
    window.localStorage.setItem(`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_${paneId}`, JSON.stringify(preferences.layout));
    window.localStorage.setItem(`${FILE_COLUMN_WIDTHS_STORAGE_KEY}_${paneId}`, JSON.stringify(preferences.widths));
  } catch {
    // Preferences remain in component state for this session if storage is unavailable.
  }
}
