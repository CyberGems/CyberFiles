import React, { useState, useRef, useEffect, useLayoutEffect, useContext, useCallback } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { 
  Folder, 
  FileText, 
  Image as ImageIcon, 
  Code2, 
  Archive, 
  Music, 
  Video, 
  Binary, 
  FileCode, 
  ArrowLeft, 
  ArrowRight, 
  ArrowUp, 
  ArrowDown,
  CornerUpLeft,
  X, 
  Plus, 
  RotateCw,
  Calculator,
  LoaderCircle,
  ListTree,
  FileCheck,
  FolderOpen,
  Monitor,
  Smartphone,
  Camera,
  Download,
  HardDrive,
  Usb,
  Disc3,
  Network,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Trash2,
  LockKeyhole,
  Keyboard,
  KeyRound,
  Check,
  Pencil,
  Pin,
  PinOff,
  Server,
  Unplug,
  ExternalLink,
  PanelLeft,
  PanelRight,
} from 'lucide-react';
import { DriveInfo, FileItem, FileType, HiddenItemStyle, ICON_ZOOM_PRESETS, NETWORK_PATH, NetworkResource, SavedNetworkHost, SortField, TabState, TILE_ZOOM_PRESETS, ViewMode, RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH, RecentItemStyle, TabCloseButtonMode, type IconZoomLevel, type QuickAccessItem, type DraggedFileItem, type FileDropOperation, type NewTabTrigger, type TabSizePreferences } from '../types';
import { isDedicatedLayoutPath } from '../utils/locations';
import { formatDateTimeForDisplay, type DateFormatMode } from '../utils/dateTime';
import { listerTextScaleFactor, LISTER_TEXT_SCALE_CSS_VAR, type ListerTextScale } from '../utils/listerTextScale';
import { formatFileSize, getFileExtension, getParentPath, getPortablePathSegments, isPathOnUnavailableDrive, isPathOnUnavailablePortableDevice, isPortableDeviceRoot, isPortablePath, isPortableStorageRoot, isSameOrDescendantPath, isUncPath, isUncServerRoot, normalizeDriveLetter, normalizeWindowsPath, PORTABLE_PATH_PREFIX } from '../utils/fileSystem';
import { isValidDropDestinationPath, filterOutboundDraggablePaths, planAddressBarDrop, type AddressBarDropEntry } from '../utils/externalDrop';
import { cancelNativeFolderSizeCalculation, getNativeFileIcons, getNativeFileThumbnails, isTauriDesktop, loadNativeImageThumbnail, loadNativeMediaPreviewUrl, startNativeFolderSizeCalculation, type NativeFileIconRequest, type NativePreviewHandle, type WindowsSpecialFolder } from '../utils/nativeFileSystem';
import { formatFolderContentLabel, loadFolderContentSummary, type FolderContentSummary } from '../utils/folderContent';
import { advanceMouseGesturePath, MOUSE_GESTURE_MIN_DISTANCE, type MouseGesturePath } from '../utils/mouseGesture';
import { TAB_HOVER_REVEAL_MS, computeClippedTabScrollDelta } from '../utils/tabBarScroll';
import { getCustomFolderIcon, type SavedFolderIcons } from '../utils/folderIconPreferences';
import { FolderIconRenderer, FolderStatusBadge } from './folderIconsData';
import { PaneActionBar, type PaneSelectionActions } from './PaneActionBar';
import { listen } from '@tauri-apps/api/event';
import { useLanguage } from '../locales/LanguageContext';
import { Tooltip, TooltipPreferenceContext, TooltipShortcut } from './Tooltip';
import { StatusTooltipCard } from './BottomStatusBar';
import {
  DEFAULT_FILE_COLUMN_LAYOUT,
  DEFAULT_FILE_COLUMN_WIDTHS,
  FILE_COLUMN_LAYOUT_STORAGE_KEY,
  FILE_COLUMN_WIDTHS_STORAGE_KEY,
} from '../utils/fileColumnPreferences';
import type { PaneColumnsSnapshot, TabStripPosition } from '../utils/workspaceProfiles';

interface FilePaneProps {
  paneId: 'left' | 'right';
  tabStripPosition: TabStripPosition;
  showNewTabButton: boolean;
  doubleClickTabBar: boolean;
  tabCloseButtonMode?: TabCloseButtonMode;
  tabTitleMarquee: boolean;
  tabSizePreferences: TabSizePreferences;
  isActive: boolean;
  styleLocked: boolean;
  recentItemStyle: RecentItemStyle;
  hiddenItemStyle: HiddenItemStyle;
  emptyAreaDoubleClickNavigatesUp: boolean;
  /* When enabled, the first printable key opens the filter instead of jumping to a matching
     name in the list (the classic type-ahead). */
  typingActivatesFilter: boolean;
  mouseGesturesEnabled: boolean;
  imageTooltipThumbnailsEnabled: boolean;
  /* Explorer-style shell thumbnails (video frames, document previews, folder photo stacks) in
     the item views. Image files keep their own bundled-decoder thumbnails regardless. */
  thumbnailsEnabled: boolean;
  showFileExtensions: boolean;
  singleClickOpens: boolean;
  onActivate: () => void;
  tab: TabState;
  tabs: TabState[];
  activeTabIndex: number;
  onSelectTab: (index: number) => void;
  onAddTab: (trigger: NewTabTrigger) => void;
  onCloseTab: (index: number) => void;
  /** Bulk close used by the tabs list: one atomic update, honoring locks and the last-tab guard. */
  onCloseTabIndices: (indices: number[]) => void;
  onTabContextMenu: (index: number, x: number, y: number) => void;
  onTabStripContextMenu: (x: number, y: number) => void;
  files: FileItem[];
  customFolderIcons?: SavedFolderIcons;
  isExplorerExceptionFolder?: (path: string) => boolean;
  recentFolderPaths: string[];
  onClearRecentFolders: () => void;
  autoFolderSizeEnabled: boolean;
  relativeGraphsEnabled: boolean;
  dateFormat: DateFormatMode;
  listerTextScale: ListerTextScale;
  drives: DriveInfo[];
  windowsSpecialFolders: WindowsSpecialFolder[];
  onOpenWindowsSpecialFolder: (folder: WindowsSpecialFolder) => void;
  quickAccessItems: QuickAccessItem[];
  networkResources?: NetworkResource[];
  isLoadingNetwork?: boolean;
  savedNetworkHosts?: SavedNetworkHost[];
  networkHostStatuses?: Record<string, { online: boolean; latencyMs?: number; checking?: boolean }>;
  onConnectNetworkHost?: (input: string) => void;
  onRemoveSavedNetworkHost?: (hostPath: string) => void;
  onUpdateSavedNetworkHost?: (hostPath: string, updates: { alias?: string; note?: string; pinned?: boolean }) => void;
  onTogglePinNetworkHost?: (hostPath: string) => void;
  onExportSavedNetworkHosts?: () => void;
  onImportSavedNetworkHosts?: (jsonText: string) => boolean;
  onRequestNetworkAuth?: (targetPath: string) => void;
  onRequestMapNetworkDrive?: (initialUncPath?: string) => void;
  onDisconnectNetworkDrive?: (driveLetter: string) => void;
  hasMore?: boolean;
  totalItemCount?: number;
  isLoadingDirectory?: boolean;
  flatViewStatus?: { error?: string; skippedCount?: number };
  onExitFlatView?: () => void;
  /* Flat view for this pane's own tab, offered in its view modes menu. */
  flatViewAvailable?: boolean;
  flatViewTooltip?: string;
  onToggleFlatView?: () => void;
  onLoadMore?: () => void;
  allFiles: FileItem[];
  onNavigate: (path: string) => void;
  onRefresh?: () => void;
  onClearRecentHistory?: () => void;
  onNavigateBack: () => void;
  onNavigateForward: () => void;
  onNavigateUp: () => void;
  onFilterChange: (query: string) => void;
  onSelectItems: (ids: string[], isAdditive?: boolean, isRange?: boolean, replaceExactly?: boolean, focusedId?: string) => void;
  onSortChange: (field: SortField) => void;
  /* Used by the pane's `⋯` menu, so the mode applies to this pane and not to the active one. */
  onViewModeChange?: (mode: ViewMode) => void;
  onIconZoomChange?: (zoom: IconZoomLevel) => void;
  onItemDoubleClick: (item: FileItem) => void;
  onItemContextMenu: (e: React.MouseEvent, item: FileItem) => void;
  onBackgroundContextMenu: (e: React.MouseEvent, pane: 'left' | 'right') => void;
  onBackgroundClick: (e: React.MouseEvent, pane: 'left' | 'right') => void;
  onBackgroundDoubleClick: (e: React.MouseEvent, pane: 'left' | 'right') => void;
  onDropFiles: (droppedItems: DraggedFileItem[], targetFolder: string, sourcePane: 'left' | 'right', operation: FileDropOperation) => void;
  /* Dropping items on the address bar means "take me where these live"; the
     pane routes them to the app, which owns navigation and selection. Items
     dragged from a pane carry their type, so no native probe is needed. */
  onDropOnAddressBar: (entries: AddressBarDropEntry[]) => void;
  onStartOutboundDrag?: (items: DraggedFileItem[], sourcePane: 'left' | 'right') => void;
  onInlineRename: (itemId: string, newName: string, paneId: 'left' | 'right') => void;
  renameRequest: { requestId: number; itemId: string; paneId: 'left' | 'right' } | null;
  onRenameRequestHandled: (requestId: number) => void;
  columnPreferencesRevision: number;
  columnPreferences: PaneColumnsSnapshot;
  onColumnPreferencesChange: (pane: 'left' | 'right', preferences: PaneColumnsSnapshot) => void;
  paneActions: PaneSelectionActions;
}

type SystemHomeSection = 'folders' | 'devices' | 'network' | 'advancedWindowsFolders';
type CollapsedSystemHomeSections = Record<SystemHomeSection, boolean>;
type FileColumn = 'extension' | 'name' | 'type' | 'size' | 'created' | 'modified' | 'attributes';
type RelativeGraphColumn = 'size' | 'created' | 'modified';
type RelativeGraphWidths = Partial<Record<RelativeGraphColumn, number>>;
type ResizableColumn = FileColumn;
type FolderSizeState = { status: 'loading' | 'done' | 'error'; size?: number; entriesScanned?: number; complete?: boolean };
type FolderChildCountState = { status: 'loading' | 'error' } | { status: 'done'; summary: FolderContentSummary; checkedAt: number };
type FileDragPayload = { sourcePane: 'left' | 'right'; sourcePath: string; items: DraggedFileItem[] };
const FILE_DRAG_START_DISTANCE = 6;
const LISTER_HORIZONTAL_GUTTER = 16;
/* Text fields own their keystrokes. Everything else in the pane (buttons included) lets the
   list handle them, so navigating with the mouse never leaves the keyboard stranded. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}
function getDisplayItemName(item: FileItem, showFileExtensions: boolean): string {
  if (showFileExtensions || item.isFolder) return item.name;
  const extensionSeparator = item.name.lastIndexOf('.');
  return extensionSeparator > 0 ? item.name.slice(0, extensionSeparator) : item.name;
}
/* Titles that do not fit their tab sweep through the overflow once the pointer or
   the keyboard focus arrives. Overflow is measured once against the inner text span
   and animated via CSS transform so layout and pointer hit-testing stay fixed. With
   the setting off, lingering flags and variables are cleared. */
function setTabTitleMarquee(tabElement: Element, enabled: boolean) {
  const outer = tabElement.querySelector<HTMLElement>('.cyberfiles-tab-title');
  const inner = outer?.querySelector<HTMLElement>('.cyberfiles-tab-title-text');
  if (!outer || !inner) return;
  if (!enabled) {
    outer.removeAttribute('data-title-marquee');
    outer.style.removeProperty('--cyberfiles-tab-title-shift');
    outer.style.removeProperty('--cyberfiles-tab-title-duration');
    return;
  }
  const overflow = Math.ceil(inner.getBoundingClientRect().width - outer.clientWidth);
  if (overflow > 1) {
    const shift = -(overflow + 4);
    const durationSec = Math.max(4, Math.min(12, 2.4 + overflow / 35));
    outer.setAttribute('data-title-marquee', 'true');
    outer.style.setProperty('--cyberfiles-tab-title-shift', `${shift}px`);
    outer.style.setProperty('--cyberfiles-tab-title-duration', `${durationSec.toFixed(2)}s`);
  } else {
    outer.removeAttribute('data-title-marquee');
    outer.style.removeProperty('--cyberfiles-tab-title-shift');
    outer.style.removeProperty('--cyberfiles-tab-title-duration');
  }
}

interface ColumnPointerDrag {
  pointerId: number;
  column: FileColumn;
  startX: number;
  startY: number;
  moved: boolean;
  target: FileColumn | null;
}

interface FileColumnWidths {
  extension: number;
  name: number | null;
  type: number;
  size: number;
  created: number;
  modified: number;
  attributes: number;
}

interface ColumnResizeDrag {
  pointerId: number;
  startX: number;
  latestClientX: number;
  column: ResizableColumn;
  widths: FileColumnWidths;
}

interface MarqueeBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MarqueeDrag {
  pointerId: number;
  startX: number;
  startY: number;
  additive: boolean;
  initialIds: string[];
  hasMoved: boolean;
}

interface MouseGestureDrag {
  pointerId: number;
  target: Element;
  startX: number;
  startY: number;
  path: MouseGesturePath;
  pathData: string;
  moved: boolean;
}

const MOUSE_GESTURE_MENU_TOLERANCE = 12;
const MOUSE_GESTURE_HOLD_TIMEOUT = 2000;

const COLLAPSED_SYSTEM_HOME_SECTIONS_KEY = 'cyberfiles_system_home_collapsed_sections_v1';
const FILE_COLUMNS: FileColumn[] = ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'];
const MIN_NAME_COLUMN_WIDTH = 100;
const RECENT_ITEM_WINDOW_MS = 24 * 60 * 60 * 1000;
/* Windows forbids `?` in file names, so the lister leaves it for the window
   handler that opens the keyboard shortcuts guide instead of filtering on it. */
const SHORTCUTS_GUIDE_KEY = '?';
/* Rendered widths of the breadcrumb's fixed pieces, used by the fit calculation so it never
   charges space that is not there (or forgets space that is). */
const BREADCRUMB_MORE_WIDTH = 24;
const BREADCRUMB_SEPARATOR_WIDTH = 10;
const DEFAULT_COLLAPSED_SYSTEM_HOME_SECTIONS: CollapsedSystemHomeSections = {
  folders: false,
  devices: false,
  network: false,
  advancedWindowsFolders: true,
};

function resizeFileColumns(widths: FileColumnWidths, column: ResizableColumn, delta: number): FileColumnWidths {
  const clampWidth = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  switch (column) {
    case 'extension':
      return { ...widths, extension: clampWidth(widths.extension + delta, 42, 220) };
    case 'name':
      return { ...widths, name: clampWidth((widths.name ?? MIN_NAME_COLUMN_WIDTH) + delta, MIN_NAME_COLUMN_WIDTH, 1600) };
    case 'type':
      return { ...widths, type: clampWidth(widths.type + delta, 80, 500) };
    case 'size':
      return { ...widths, size: clampWidth(widths.size + delta, 56, 320) };
    case 'created':
      return { ...widths, created: clampWidth(widths.created + delta, 80, 480) };
    case 'modified':
      return { ...widths, modified: clampWidth(widths.modified + delta, 80, 480) };
    case 'attributes':
      return { ...widths, attributes: clampWidth(widths.attributes + delta, 48, 180) };
  }
}

function readCollapsedSystemHomeSections(paneId: 'left' | 'right'): CollapsedSystemHomeSections {
  try {
    const saved = JSON.parse(window.localStorage.getItem(`${COLLAPSED_SYSTEM_HOME_SECTIONS_KEY}_${paneId}`) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_COLLAPSED_SYSTEM_HOME_SECTIONS;
    return {
      folders: saved.folders === true,
      devices: saved.devices === true,
      network: saved.network === true,
      advancedWindowsFolders: typeof saved.advancedWindowsFolders === 'boolean' ? saved.advancedWindowsFolders : true,
    };
  } catch {
    return DEFAULT_COLLAPSED_SYSTEM_HOME_SECTIONS;
  }
}

function ImageFileThumbnail({
  item,
  fallback,
  className = 'h-20 w-full',
  fit = 'cover',
  framed = true,
}: {
  item: FileItem;
  fallback: React.ReactNode;
  className?: string;
  fit?: 'cover' | 'contain';
  /* The framed look doubles as the loading placeholder; the grid views draw previews edge to
     edge like Explorer, so they opt out of the frame. */
  framed?: boolean;
}) {
  const [source, setSource] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    let requested = false;
    setSource(null);

    const loadThumbnail = async () => {
      if (requested) return;
      requested = true;
      try {
        if (item.handle && 'getFile' in item.handle) {
          const file = await (item.handle as FileSystemFileHandle).getFile();
          if (cancelled || file.size > 64 * 1024 * 1024) return;
          objectUrl = URL.createObjectURL(file);
          setSource(objectUrl);
          return;
        }
        if (isTauriDesktop()) {
          const thumbnail = await loadNativeImageThumbnail(item.path);
          if (!cancelled) setSource(thumbnail);
        }
      } catch {
        // Some image formats or protected files cannot provide a preview.
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      void loadThumbnail();
    } else {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          void loadThumbnail();
          observer.disconnect();
        }
      });
      observer.observe(container);
      return () => {
        cancelled = true;
        observer.disconnect();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.handle, item.path]);

  return (
    <div ref={containerRef} className={`flex ${className} items-center justify-center ${framed ? 'overflow-hidden rounded-md border border-neutral-700/70 bg-neutral-900/80' : 'overflow-hidden rounded-lg'}`}>
      {source
        ? <img src={source} alt={item.name} loading="lazy" decoding="async" className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`} />
        : <div className="scale-150">{fallback}</div>}
    </div>
  );
}

/* When the Shell has no thumbnail for a video (a codec Windows lacks, a provider error), the
   webview's own decoder can still read the file: authorize it through the asset protocol,
   seek near the start, and draw one frame to a canvas. The asset protocol answers with the
   webview's exact origin in Access-Control-Allow-Origin, so the canvas stays readable. The
   Shell thumbnail wins whenever one exists; this only fills the gap. */
const VIDEO_FRAME_CACHE_LIMIT = 64;
const videoFrameCache = new Map<string, string>();
const VIDEO_FRAME_DECODERS = 4;
let activeVideoFrameJobs = 0;
const pendingVideoFrameJobs: Array<() => void> = [];

function extractVideoFrame(url: string): Promise<string | null> {
  return new Promise(resolve => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };
    const timeout = window.setTimeout(() => finish(null), 12_000);
    video.addEventListener('error', () => finish(null));
    video.addEventListener('loadedmetadata', () => {
      const duration = video.duration;
      const target = Number.isFinite(duration) && duration > 0 ? Math.min(duration * 0.1, 3) : 0.5;
      try {
        video.currentTime = target;
      } catch {
        finish(null);
      }
    });
    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(256 / video.videoWidth, 256 / video.videoHeight, 1);
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return finish(null);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        finish(null);
      }
    });
    video.src = url;
  });
}

async function extractVideoFrameBounded(url: string): Promise<string | null> {
  // Bound the burst: a large never-cached folder would otherwise decode dozens of videos at
  // once in the webview.
  if (activeVideoFrameJobs >= VIDEO_FRAME_DECODERS) {
    await new Promise<void>(resolve => pendingVideoFrameJobs.push(resolve));
  }
  activeVideoFrameJobs += 1;
  try {
    return await extractVideoFrame(url);
  } finally {
    activeVideoFrameJobs -= 1;
    pendingVideoFrameJobs.shift()?.();
  }
}

function VideoFrameThumbnail({
  item,
  shellThumbnail,
  fallback,
  className,
}: {
  item: FileItem;
  shellThumbnail: string | undefined;
  fallback: React.ReactNode;
  className?: string;
}) {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (shellThumbnail || item.type !== 'video' || !item.path) return;
    const cacheKey = `${item.path.toLowerCase()}\u0000${item.modifiedAtMs ?? ''}`;
    const cached = videoFrameCache.get(cacheKey);
    if (cached) {
      setFrame(cached);
      return;
    }
    let cancelled = false;
    let previewHandle: NativePreviewHandle | null = null;
    void (async () => {
      try {
        if (!isTauriDesktop()) return;
        const handle = await loadNativeMediaPreviewUrl(item.path);
        previewHandle = handle;
        if (cancelled) return;
        const extracted = await extractVideoFrameBounded(handle.url);
        if (!cancelled && extracted) {
          if (videoFrameCache.size >= VIDEO_FRAME_CACHE_LIMIT) {
            const oldestKey = videoFrameCache.keys().next().value;
            if (oldestKey) videoFrameCache.delete(oldestKey);
          }
          videoFrameCache.set(cacheKey, extracted);
          setFrame(extracted);
        }
      } catch {
        // No shell thumbnail and no decodable frame: the fallback glyph stays.
      } finally {
        if (previewHandle) {
          const handle = previewHandle;
          previewHandle = null;
          void handle.release();
        }
      }
    })();
    return () => { cancelled = true; };
  }, [item.modifiedAtMs, item.path, item.type, shellThumbnail]);

  if (shellThumbnail) {
    return <img src={shellThumbnail} alt="" aria-hidden="true" draggable={false} className={`h-full w-full object-cover ${className ?? ''}`} />;
  }
  return frame
    ? <img src={frame} alt="" aria-hidden="true" draggable={false} className={`h-full w-full object-cover ${className ?? ''}`} />
    : <>{fallback}</>;
}

/* Image formats the bundled decoder cannot read but Windows usually has a thumbnail provider
   for; they go to the Shell pipeline instead of the local image decoder. */
const SHELL_PREVIEW_IMAGE_EXTENSIONS = new Set(['avif', 'heic', 'heif']);

function isShellThumbnailCandidate(item: FileItem): boolean {
  if (item.recycleBinId || !item.path) return false;
  if (item.isFolder) return true;
  if (item.type === 'video' || item.type === 'document') return true;
  if (item.type === 'image') return SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name));
  // Album art for audio files, and provider-dependent previews for formats the type detector
  // does not know (PSD, camera RAW, STL...). The Shell fails fast when no provider exists and
  // the row falls back to its icon, so the wide net costs little.
  if (item.type === 'audio' || item.type === 'unknown') return true;
  return false;
}

/* ------------------------------------------------------------------------------------------------
   Details list row.

   Each row used to be an inline closure inside FilePane, so every selection change re-rendered
   every row of every pane: two panes x a few hundred rows measured ~165ms of blocking work per
   click or keystroke, which is what made moving the selection item by item feel slow. The row is
   now a memoized component fed with cheap per-item scalars, so a selection change re-renders only
   the two rows that actually changed instead of the whole list.
------------------------------------------------------------------------------------------------ */

interface DetailsRowConfig {
  customFolderIcons?: SavedFolderIcons;
  recentItemStyle: RecentItemStyle;
  hiddenItemStyle: HiddenItemStyle;
  showFileExtensions: boolean;
  singleClickOpens: boolean;
  isRecycleBin: boolean;
  isRecentLocation: boolean;
  isTauri: boolean;
  autoFolderSizeEnabled: boolean;
  imageTooltipThumbnailsEnabled: boolean;
  thumbnailsEnabled: boolean;
  flatView: boolean;
  currentPath: string;
  dateFormat: DateFormatMode;
}

interface DetailsRowHandlers {
  onPointerDown: (event: React.PointerEvent<HTMLElement>, item: FileItem) => void;
  onClick: (event: React.MouseEvent, item: FileItem, index: number) => void;
  onSingleClick: (event: React.MouseEvent, item: FileItem) => void;
  onDoubleClick: (item: FileItem) => void;
  onContextMenu: (event: React.MouseEvent, item: FileItem) => void;
  onFolderTooltipOpen: (item: FileItem) => void;
  onFolderTooltipClose: (item: FileItem) => void;
  onCalculateFolderSize: (event: React.MouseEvent, item: FileItem) => void;
  renderRenameInput: (item: FileItem, formClassName: string, inputAlignment?: string) => React.ReactNode;
}

interface DetailsFileRowProps {
  item: FileItem;
  index: number;
  isSelected: boolean;
  isFocused: boolean;
  isEditing: boolean;
  isHidden: boolean;
  isRecentlyChanged: boolean;
  isRecentlyActive: boolean;
  isExplorerException?: boolean;
  folderSizeState: FolderSizeState | undefined;
  folderChildCountState: FolderChildCountState | undefined;
  nativeIcon: string | undefined;
  nativeThumbnail: string | undefined;
  columns: FileColumn[];
  gridTemplateColumns: string;
  rowWidth: string;
  sizeGraphWidth: number | undefined;
  createdGraphWidth: number | undefined;
  modifiedGraphWidth: number | undefined;
  config: DetailsRowConfig;
  handlers: DetailsRowHandlers;
}

function fileTypeGlyph(type: FileType, isFolder: boolean) {
  if (isFolder) return <Folder className="w-4 h-4 text-amber-400 fill-amber-400/20" />;
  switch (type) {
    case 'image': return <ImageIcon className="w-4 h-4 text-rose-400" />;
    case 'code': return <Code2 className="w-4 h-4 text-cyan-400" />;
    case 'text': return <FileText className="w-4 h-4 text-blue-300" />;
    case 'archive': return <Archive className="w-4 h-4 text-purple-400" />;
    case 'audio': return <Music className="w-4 h-4 text-yellow-400" />;
    case 'video': return <Video className="w-4 h-4 text-pink-400" />;
    case 'document': return <FileCheck className="w-4 h-4 text-emerald-400" />;
    case 'binary': return <Binary className="w-4 h-4 text-orange-400" />;
    default: return <FileCode className="w-4 h-4 text-neutral-400" />;
  }
}

function relativeGraphStyle(width: number | undefined, field: 'size' | 'date'): React.CSSProperties | undefined {
  if (width === undefined || width <= 0) return undefined;
  const percentage = Math.min(100, Math.max(0, width));
  const color = field === 'size' ? 'var(--color-cyan-400)' : 'var(--color-amber-400)';
  const fill = `color-mix(in srgb, ${color} 22%, transparent)`;
  return { backgroundImage: `linear-gradient(to right, ${fill} ${percentage}%, transparent ${percentage}%)` };
}

function flatParentLabelFor(item: FileItem, flatView: boolean, currentPath: string) {
  if (!flatView) return '';
  const root = currentPath.replace(/[\\/]+$/, '');
  const parent = getParentPath(item.path);
  if (!parent.toLowerCase().startsWith(`${root.toLowerCase()}\\`) && parent.toLowerCase() !== root.toLowerCase()) return parent;
  return parent.slice(root.length).replace(/^[\\/]+/, '');
}

function detailsRowBackgroundStyle(
  selected: boolean,
  isHidden: boolean,
  isRecentlyChanged: boolean,
  hiddenItemStyle: HiddenItemStyle,
  recentItemStyle: RecentItemStyle,
): React.CSSProperties | undefined {
  if (selected) return undefined;
  const backgroundStyle = isHidden && hiddenItemStyle.backgroundEnabled
    ? hiddenItemStyle
    : isRecentlyChanged && recentItemStyle.backgroundEnabled ? recentItemStyle : null;
  return backgroundStyle
    ? { backgroundColor: `color-mix(in srgb, ${backgroundStyle.backgroundColor} 18%, transparent)` }
    : undefined;
}

function detailsItemNameStyle(
  selected: boolean,
  isHidden: boolean,
  isRecentlyChanged: boolean,
  hiddenItemStyle: HiddenItemStyle,
  recentItemStyle: RecentItemStyle,
): React.CSSProperties | undefined {
  if (!isHidden && !isRecentlyChanged) return undefined;

  const backgroundStyle = isHidden && hiddenItemStyle.backgroundEnabled
    ? hiddenItemStyle
    : isRecentlyChanged && recentItemStyle.backgroundEnabled ? recentItemStyle : null;
  const textColor = isHidden
    ? hiddenItemStyle.textColor === 'auto' ? 'var(--cyberfiles-hidden-item-color)' : hiddenItemStyle.textColor
    : recentItemStyle.textColor === 'auto' ? 'var(--cyberfiles-recent-item-color)' : recentItemStyle.textColor;

  return {
    color: textColor,
    fontWeight: (isHidden && hiddenItemStyle.bold) || (isRecentlyChanged && recentItemStyle.bold) ? 700 : 400,
    fontStyle: (isHidden && hiddenItemStyle.italic) || (isRecentlyChanged && recentItemStyle.italic) ? 'italic' : 'normal',
    ...(backgroundStyle ? {
      borderRadius: 3,
      paddingInline: 3,
      ...(selected ? {
        backgroundColor: `color-mix(in srgb, ${backgroundStyle.backgroundColor} 18%, transparent)`,
      } : {}),
    } : {}),
  };
}

type TranslationSet = ReturnType<typeof useLanguage>['t'];

interface ItemTooltipOptions {
  t: TranslationSet;
  language: ReturnType<typeof useLanguage>['language'];
  folderChildCountState: FolderChildCountState | undefined;
  folderSizeState: FolderSizeState | undefined;
  isTauri: boolean;
  autoFolderSizeEnabled: boolean;
  imageTooltipThumbnailsEnabled: boolean;
  isRecycleBin: boolean;
  dateFormat: DateFormatMode;
  isRecentlyActive: boolean;
  isHidden: boolean;
  isExplorerException?: boolean;
  additionalDetails?: React.ReactNode;
}

function renderFolderSizeStatusLine(folderSize: FolderSizeState | undefined, t: TranslationSet, isTauri: boolean, autoFolderSizeEnabled: boolean) {
  let text = '';
  let showSpinner = false;
  if (folderSize?.status === 'done') {
    const formattedSize = formatFileSize(folderSize.size ?? 0);
    text = folderSize.complete === false
      ? t.preview.folderSizePartial.replace('{size}', formattedSize)
      : t.pane.folderSizeTotal.replace('{size}', formattedSize);
  } else if (folderSize?.status === 'error') {
    text = t.pane.folderSizeFailed;
  } else if (!autoFolderSizeEnabled) {
    text = t.pane.folderSizeHoverDisabled;
  } else if (!isTauri) {
    text = t.pane.folderSizeHoverDesktopOnly;
  } else {
    showSpinner = true;
    text = t.pane.folderSizeCalculating
      .replace('{size}', formatFileSize(folderSize?.size ?? 0))
      .replace('{entries}', String(folderSize?.entriesScanned ?? 0));
  }

  return (
    <div className="relative mt-1 flex h-6 w-full items-center justify-center gap-1.5 overflow-hidden rounded border border-cyan-400/20 bg-cyan-950/20 px-2 text-[10px] text-cyan-200">
      {showSpinner && (
        <LoaderCircle className="h-2.5 w-2.5 animate-spin text-cyan-300 shrink-0" />
      )}
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

function renderItemTooltipContent(item: FileItem, options: ItemTooltipOptions) {
  const { t, language, folderChildCountState, folderSizeState, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, isRecycleBin, dateFormat, isRecentlyActive, isHidden, isExplorerException, additionalDetails } = options;
  return (
    <div className={`flex flex-col items-center gap-1 text-center ${item.isFolder ? 'w-64 max-w-[calc(100vw-2rem)]' : 'max-w-[18rem]'}`}>
      {imageTooltipThumbnailsEnabled && item.type === 'image' && !item.isFolder && (
        <ImageFileThumbnail
          item={item}
          fallback={fileTypeGlyph(item.type, item.isFolder)}
          className="h-28 w-48"
          fit="contain"
        />
      )}
      <span className={`font-semibold ${item.isFolder ? 'block w-full break-all' : ''}`}>{item.name}</span>
      {item.path && <span className={`font-sans text-[10px] text-cyan-200 ${item.isFolder ? 'block w-full truncate' : 'break-all'}`}>{item.path}</span>}
      {item.isFolder && !item.recycleBinId && !isRecycleBin && (
        <>
          <div className="mt-1 h-[76px] w-full overflow-hidden rounded-md border border-cyan-400/20 bg-cyan-950/20 px-2 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-cyan-300">{t.pane.folderTooltipContents}</div>
            {folderChildCountState?.status === 'done' ? (
              <>
                <div className="mt-1 flex justify-center gap-3 text-[11px] text-neutral-100">
                  <span>{t.pane.folderTooltipFiles.replace('{count}', new Intl.NumberFormat(language).format(folderChildCountState.summary.fileCount))}</span>
                  <span>{t.pane.folderTooltipFolders.replace('{count}', new Intl.NumberFormat(language).format(folderChildCountState.summary.folderCount))}</span>
                </div>
                <div className="mt-1 truncate text-[10px] text-cyan-100">
                  {t.pane.folderContentTypeLabel}: {formatFolderContentLabel(folderChildCountState.summary, t.pane.folderContentKinds)}
                </div>
              </>
            ) : (
              <div className="mt-1 text-[10px] text-neutral-400">
                {folderChildCountState?.status === 'error' ? t.pane.folderTooltipCountFailed : t.pane.folderTooltipCounting}
              </div>
            )}
          </div>
          {renderFolderSizeStatusLine(folderSizeState, t, isTauri, autoFolderSizeEnabled)}
        </>
      )}
      {!item.isFolder && <span>{formatFileSize(item.size)}</span>}
      {(item.modifiedDate || item.modifiedAtMs !== undefined) && (
        <span className={`text-[10px] text-neutral-300 ${item.isFolder ? 'block w-full truncate' : ''}`}>
          {t.pane.itemTooltipModifiedDate.replace('{date}', formatDateTimeForDisplay(item.modifiedAtMs, item.modifiedDate, dateFormat, language))}
        </span>
      )}
      {isRecentlyActive && (
        <span className="mt-0.5 rounded-full border border-cyan-400/25 bg-cyan-950/50 px-2 py-0.5 text-[10px] text-cyan-200">
          {t.pane.itemTooltipRecentActivity}
        </span>
      )}
      {isHidden && (
        <span className="mt-0.5 rounded-full border border-rose-400/30 bg-rose-950/45 px-2 py-0.5 text-[10px] text-rose-200">
          {item.isFolder ? t.pane.itemTooltipHiddenFolder : t.pane.itemTooltipHiddenFile}
        </span>
      )}
      {isExplorerException && (
        <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-950/45 px-2 py-0.5 text-[10px] text-amber-200">
          <ExternalLink className="h-2.5 w-2.5" />
          <span>{t.pane.explorerExceptionBadgeTooltip}</span>
        </span>
      )}
      {additionalDetails}
    </div>
  );
}

const DetailsFileRow = React.memo(function DetailsFileRow({
  item,
  index,
  isSelected,
  isFocused,
  isEditing,
  isHidden,
  isRecentlyChanged,
  isRecentlyActive,
  isExplorerException = false,
  folderSizeState,
  folderChildCountState,
  nativeIcon,
  nativeThumbnail,
  columns,
  gridTemplateColumns,
  rowWidth,
  sizeGraphWidth,
  createdGraphWidth,
  modifiedGraphWidth,
  config,
  handlers,
}: DetailsFileRowProps) {
  const { t, language } = useLanguage();
  const { customFolderIcons, recentItemStyle, hiddenItemStyle, showFileExtensions, singleClickOpens, isRecycleBin, isRecentLocation, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, flatView, currentPath, dateFormat } = config;
  const flatLabel = flatParentLabelFor(item, flatView, currentPath);

  const customFolderConfig = item.isFolder ? getCustomFolderIcon(item.path, customFolderIcons ?? {}) : undefined;
  const folderBadge = customFolderConfig?.badge && customFolderConfig.badge.type !== 'none'
    ? <FolderStatusBadge badge={customFolderConfig.badge} className="flex-shrink-0" />
    : null;
  const fileIcon = item.isFolder && customFolderConfig
    ? <FolderIconRenderer config={customFolderConfig} size="small" />
    : config.thumbnailsEnabled && item.type === 'image' && !SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name))
      ? <ImageFileThumbnail item={item} fallback={fileTypeGlyph(item.type, item.isFolder)} className="h-7 w-9" fit="cover" />
      : config.thumbnailsEnabled && !item.isFolder && isShellThumbnailCandidate(item) && nativeThumbnail
        ? <img src={nativeThumbnail} alt="" aria-hidden="true" draggable={false} className="h-7 w-9 flex-shrink-0 rounded border border-neutral-700/70 bg-neutral-900/80 object-cover" />
        : nativeIcon
          ? <img src={nativeIcon} alt="" aria-hidden="true" draggable={false} className="h-4 w-4 flex-shrink-0 object-contain" />
          : fileTypeGlyph(item.type, item.isFolder);

  return (
    <div
      data-file-item="true"
      data-file-id={item.id}
      data-selected={isSelected ? 'true' : undefined}
      data-focused={isFocused ? 'true' : undefined}
      data-file-drop-path={item.isFolder && !item.recycleBinId && isValidDropDestinationPath(item.path) ? item.path : undefined}
      data-file-drop-raw-path={item.isFolder && !item.recycleBinId ? item.path : undefined}
      onPointerDown={event => handlers.onPointerDown(event, item)}
      onClick={event => { handlers.onClick(event, item, index); handlers.onSingleClick(event, item); }}
      onDoubleClick={() => handlers.onDoubleClick(item)}
      onContextMenu={event => handlers.onContextMenu(event, item)}
      style={{ width: rowWidth, gridTemplateColumns, cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...detailsRowBackgroundStyle(isSelected, isHidden, isRecentlyChanged, hiddenItemStyle, recentItemStyle) }}
      className={`cyberfiles-file-row relative grid h-[calc(30px*var(--lister-text-scale,1))] items-center gap-2 rounded-md border border-transparent px-2 text-xs cursor-pointer ${
        isSelected ? 'text-neutral-100' : 'text-neutral-300 hover:text-neutral-100'
      }`}
    >
      {columns.map(column => {
        if (column === 'extension') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center overflow-hidden truncate font-sans text-[calc(11.5px*var(--lister-text-scale,1))] font-medium text-neutral-100/75"><span data-file-column-content={column} className="inline-block max-w-full truncate">{item.isFolder ? '' : (item.extension || '')}</span></div>;
        }
        if (column === 'name') {
          return (
            <div key={column} className={`cyberfiles-file-cell flex min-w-0 items-center gap-2 ${isEditing ? 'overflow-visible' : 'overflow-hidden'}`}>
              <span className="flex-shrink-0">{fileIcon}</span>
              {item.colorLabel && (
                <span data-file-name-decoration="color-label" className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  item.colorLabel === 'red' ? 'bg-red-400' :
                  item.colorLabel === 'blue' ? 'bg-blue-400' :
                  item.colorLabel === 'green' ? 'bg-emerald-400' :
                  item.colorLabel === 'yellow' ? 'bg-amber-400' : 'bg-purple-400'
                }`} />
              )}
              {isEditing ? (
                handlers.renderRenameInput(item, 'min-w-0 flex-1')
              ) : (
                <Tooltip
                  label={renderItemTooltipContent(item, { t, language, folderChildCountState, folderSizeState, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, isRecycleBin, dateFormat, isRecentlyActive, isHidden, isExplorerException })}
                  placement="top"
                  boundary=".cyberfiles-file-viewport"
                  onOpen={item.isFolder ? () => handlers.onFolderTooltipOpen(item) : undefined}
                  onClose={item.isFolder ? () => handlers.onFolderTooltipClose(item) : undefined}
                >
                  <span data-file-column-content={column} data-file-name="true" className={`${flatLabel ? 'max-w-[55%] ' : ''}truncate text-[calc(11.5px*var(--lister-text-scale,1))] font-medium text-neutral-100`} style={detailsItemNameStyle(isSelected, isHidden, isRecentlyChanged, hiddenItemStyle, recentItemStyle)} >{getDisplayItemName(item, showFileExtensions)}</span>
                </Tooltip>
              )}
              {folderBadge}
              {isExplorerException && (
                <Tooltip label={t.pane.explorerExceptionBadgeTooltip} placement="top" boundary=".cyberfiles-file-viewport">
                  <span
                    data-explorer-exception-badge="true"
                    className="inline-flex flex-shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-950/35 px-1.5 py-0.5 text-[9px] font-medium text-amber-300"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    <span>{t.pane.explorerExceptionBadge}</span>
                  </span>
                </Tooltip>
              )}
              {flatLabel && <span className="min-w-0 truncate font-sans text-[calc(10px*var(--lister-text-scale,1))] font-normal text-neutral-500">· {flatLabel}</span>}
            </div>
          );
        }
        if (column === 'type') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center overflow-hidden truncate font-sans text-[calc(10.5px*var(--lister-text-scale,1))] text-neutral-400"><span data-file-column-content={column} className="inline-block max-w-full truncate">{t.pane.folderTypeLabels[item.type].replace('{extension}', item.extension.toUpperCase()).trim()}</span></div>;
        }
        if (column === 'size') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(11px*var(--lister-text-scale,1))] tabular-nums text-neutral-300/90" style={relativeGraphStyle(sizeGraphWidth, 'size')}>{item.isFolder ? (
              isTauri && !isRecycleBin && !item.recycleBinId ? (
                folderSizeState?.status === 'done' ? (
                  <span data-file-column-content={column} className="inline-flex h-5 min-w-0 max-w-full items-center justify-end truncate leading-none tabular-nums font-mono">{formatFileSize(folderSizeState.size ?? 0)}</span>
                ) : (
                  <Tooltip label={folderSizeState?.status === 'loading' ? t.pane.folderSizeCancelTooltip : folderSizeState?.status === 'error' ? t.pane.folderSizeFailed : t.pane.folderSizeTooltip} placement="top" boundary=".cyberfiles-file-viewport">
                    <button type="button" onClick={event => handlers.onCalculateFolderSize(event, item)} className={`ml-auto inline-flex h-5 w-[44px] shrink-0 items-center justify-end gap-1 rounded px-1 py-0 text-right leading-none text-neutral-400 transition-colors hover:bg-neutral-800/70 ${folderSizeState?.status === 'loading' ? 'hover:text-rose-300' : 'hover:text-cyan-200'}`} aria-label={folderSizeState?.status === 'loading' ? t.pane.folderSizeCancelTooltip : folderSizeState?.status === 'error' ? t.pane.folderSizeFailed : t.pane.folderSizeTooltip}>
                      <span data-file-column-content={column} className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[calc(10px*var(--lister-text-scale,1))]">
                        <span className={folderSizeState?.status === 'loading' ? 'invisible' : ''}>{folderSizeState?.status === 'error' ? '!' : t.pane.folderSizeCalculate}</span>
                        <span className="grid h-3 w-3 flex-shrink-0 place-items-center">
                          {folderSizeState?.status === 'loading'
                            ? <LoaderCircle className="h-3 w-3 animate-spin" />
                            : (!folderSizeState || folderSizeState.status === 'error') ? <Calculator className="h-3 w-3" /> : null}
                        </span>
                      </span>
                    </button>
                  </Tooltip>
                )
              ) : <span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-mono">--</span>
            ) : <span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-mono">{formatFileSize(item.size)}</span>}</div>;
        }
        if (column === 'created') {
          const createdDate = formatDateTimeForDisplay(item.createdAtMs, item.createdDate, dateFormat, language);
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(10.5px*var(--lister-text-scale,1))] tabular-nums text-neutral-400" style={relativeGraphStyle(createdGraphWidth, 'date')}><span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-sans">{createdDate || '--'}</span></div>;
        }
        if (column === 'attributes') {
          const flags = item.attributes ?? '';
          const badges: Array<{ code: string; title: string; tone: string }> = [];
          if (flags.includes('R')) badges.push({ code: 'R', title: t.preview.attributeReadOnly, tone: 'border-amber-500/40 bg-amber-500/15 text-amber-300' });
          if (flags.includes('H')) badges.push({ code: 'H', title: t.preview.attributeHidden, tone: 'border-rose-500/40 bg-rose-500/15 text-rose-300' });
          if (flags.includes('S')) badges.push({ code: 'S', title: t.preview.attributeSystem, tone: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300' });
          return (
            <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-start overflow-hidden">
              <span data-file-column-content={column} className="inline-flex max-w-full items-center gap-0.5 truncate font-mono text-[calc(9.5px*var(--lister-text-scale,1))]">
                {badges.length > 0 ? badges.map(badge => (
                  <span
                    key={badge.code}
                    aria-label={badge.title}
                    className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded border px-1 font-semibold leading-none ${badge.tone}`}
                  >
                    {badge.code}
                  </span>
                )) : <span className="text-neutral-500">--</span>}
              </span>
            </div>
          );
        }
        // In Recents the "modified" column is relabelled to "Last opened", so it shows the
        // access-log timestamp instead of the file's modification date.
        const modifiedDate = isRecentLocation
          ? formatDateTimeForDisplay(item.lastOpenedAtMs, '', dateFormat, language)
          : formatDateTimeForDisplay(item.modifiedAtMs, item.modifiedDate, dateFormat, language);
        return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(10.5px*var(--lister-text-scale,1))] tabular-nums text-neutral-400" style={relativeGraphStyle(modifiedGraphWidth, 'date')}><span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-sans">{modifiedDate || '--'}</span></div>;
      })}
    </div>
  );
});

export const FilePane: React.FC<FilePaneProps> = ({
  paneId,
  tabStripPosition,
  showNewTabButton,
  doubleClickTabBar,
  tabCloseButtonMode = 'hover',
  tabTitleMarquee,
  tabSizePreferences,
  isActive,
  styleLocked,
  recentItemStyle,
  hiddenItemStyle,
  emptyAreaDoubleClickNavigatesUp,
  typingActivatesFilter,
  mouseGesturesEnabled,
  imageTooltipThumbnailsEnabled,
  thumbnailsEnabled,
  showFileExtensions,
  singleClickOpens,
  onActivate,
  tab,
  tabs,
  activeTabIndex,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onCloseTabIndices,
  onTabContextMenu,
  onTabStripContextMenu,
  files,
  customFolderIcons,
  isExplorerExceptionFolder,
  recentFolderPaths,
  onClearRecentFolders,
  autoFolderSizeEnabled,
  relativeGraphsEnabled,
  dateFormat,
  listerTextScale,
  drives,
  windowsSpecialFolders,
  onOpenWindowsSpecialFolder,
  quickAccessItems,
  networkResources = [],
  isLoadingNetwork = false,
  savedNetworkHosts = [],
  networkHostStatuses,
  onConnectNetworkHost,
  onRemoveSavedNetworkHost,
  onUpdateSavedNetworkHost,
  onTogglePinNetworkHost,
  onExportSavedNetworkHosts,
  onImportSavedNetworkHosts,
  onRequestNetworkAuth,
  onRequestMapNetworkDrive,
  onDisconnectNetworkDrive,
  hasMore = false,
  totalItemCount,
  isLoadingDirectory = false,
  flatViewStatus,
  onExitFlatView,
  flatViewAvailable,
  flatViewTooltip,
  onToggleFlatView,
  onLoadMore,
  allFiles,
  onNavigate,
  onRefresh,
  onClearRecentHistory,
  onNavigateBack,
  onNavigateForward,
  onNavigateUp,
  onFilterChange,
  onSelectItems,
  onSortChange,
  onViewModeChange,
  onIconZoomChange,
  onItemDoubleClick,
  onItemContextMenu,
  onBackgroundContextMenu,
  onBackgroundClick,
  onBackgroundDoubleClick,
  onDropFiles,
  onDropOnAddressBar,
  onStartOutboundDrag,
  onInlineRename,
  renameRequest,
  onRenameRequestHandled,
  columnPreferencesRevision,
  columnPreferences,
  onColumnPreferencesChange,
  paneActions,
}) => {
  const { t, language } = useLanguage();
  const windowsSpecialFolderLabels: Record<WindowsSpecialFolder['id'], string> = {
    programFilesX86: t.toolbar.programFilesX86,
    programFiles: t.toolbar.programFiles,
    appData: t.toolbar.appData,
    programData: t.toolbar.programData,
    system32: t.toolbar.system32,
    windows: t.toolbar.windowsFolder,
    editHosts: t.toolbar.editHostsFile,
  };
  const tooltipsEnabled = useContext(TooltipPreferenceContext);
  const listerTextScaleFactorValue = listerTextScaleFactor(listerTextScale);
  const isSystemHome = tab.currentPath === SYSTEM_HOME_PATH;
  const isNetworkLocation = tab.currentPath === NETWORK_PATH;
  const hasDedicatedLayout = isDedicatedLayoutPath(tab.currentPath);
  const isRecycleBin = tab.currentPath === RECYCLE_BIN_PATH;
  const isRecentLocation = tab.currentPath === RECENT_PATH;
  const [networkHostInput, setNetworkHostInput] = useState('');
  const [editingHostPath, setEditingHostPath] = useState<string | null>(null);
  const [editingHostAlias, setEditingHostAlias] = useState('');
  const [editingHostNote, setEditingHostNote] = useState('');
  const [showImportNetworkHosts, setShowImportNetworkHosts] = useState(false);
  const [importNetworkHostsText, setImportNetworkHostsText] = useState('');
  const [collapsedNetworkSections, setCollapsedNetworkSections] = useState<{ hosts: boolean; shares: boolean }>({
    hosts: false,
    shares: false,
  });
  const effectiveViewMode = tab.viewMode;
  /* Grid and Tiles draw preview-sized cells, so they need the 256px jumbo icons; the small
     16px icons belong to the row views. */
  const nativeFileIconSize = effectiveViewMode === 'icons' || effectiveViewMode === 'tiles' ? 'jumbo' as const : 'small' as const;
  const nativeFileIconScope = `${tab.currentPath}\u0000${nativeFileIconSize}`;
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [isEditingPath, setIsEditingPath] = useState(false);
  const [recentFoldersMenuPosition, setRecentFoldersMenuPosition] = useState<{ left: number; top: number; width: number } | null>(null);
  const [breadcrumbMenuPosition, setBreadcrumbMenuPosition] = useState<{ left: number; top: number; width: number } | null>(null);
  const [firstVisibleBreadcrumb, setFirstVisibleBreadcrumb] = useState(0);
  const [pathInput, setPathInput] = useState(tab.currentPath);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  /* The rename draft lives in a ref, not in state. The details row is a memoized component, so
     a re-render of this pane does not reach it: a state-driven draft left the row's submit
     closure holding the name the edit started with, which made every rename a no-op. The input
     is therefore uncontrolled and the live text is read back from this ref on commit. */
  const renameDraftRef = useRef('');
  const renameCommitItemRef = useRef<string | null>(null);
  const [collapsedSystemHomeSections, setCollapsedSystemHomeSections] = useState(() => readCollapsedSystemHomeSections(paneId));
  const [selectedSystemHomeShortcutId, setSelectedSystemHomeShortcutId] = useState<string | null>(null);
  useEffect(() => setSelectedSystemHomeShortcutId(null), [tab.currentPath]);
  const [folderSizeStates, setFolderSizeStates] = useState<Record<string, FolderSizeState>>({});
  const folderSizeStatesRef = useRef(folderSizeStates);
  folderSizeStatesRef.current = folderSizeStates;
  const [folderChildCounts, setFolderChildCounts] = useState<Record<string, FolderChildCountState>>({});
  const folderChildCountsRef = useRef(folderChildCounts);
  folderChildCountsRef.current = folderChildCounts;
  const hoveredFolderItemsRef = useRef(new Map<string, FileItem>());
  const folderSizeJobsRef = useRef(new Map<string, string>());
  const manualFolderSizeJobsRef = useRef(new Set<string>());
  const folderChildCountJobsRef = useRef(new Map<string, string>());
  const folderItemPathsRef = useRef(new Map<string, string>());
  const availableDriveLetters = React.useMemo(
    () => new Set(drives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean)),
    [drives],
  );
  const availablePortableRoots = React.useMemo(
    () => new Set(drives.filter(drive => drive.type === 'portable' && drive.rootPath).map(drive => drive.rootPath!.toLowerCase())),
    [drives],
  );
  const isPathOffline = React.useCallback((path: string) => (
    (availableDriveLetters.size > 0 && isPathOnUnavailableDrive(path, availableDriveLetters)) ||
    (drives.length > 0 && isPathOnUnavailablePortableDevice(path, availablePortableRoots))
  ), [availableDriveLetters, availablePortableRoots, drives.length]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [columnWidths, setColumnWidths] = useState(() => columnPreferences.widths);
  const [columnLayout, setColumnLayout] = useState(() => columnPreferences.layout);
  const [columnMenuPosition, setColumnMenuPosition] = useState<{ left: number; top: number } | null>(null);
  /* The status-bar item count opens the selection shortcuts (todo / solo archivos / solo carpetas),
     the home they got when the toolbar's select-all grid went away. */
  const [statusCountMenuPosition, setStatusCountMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const statusCountMenuRef = useRef<HTMLDivElement>(null);
  const statusCountButtonRef = useRef<HTMLButtonElement>(null);
  const [resizingColumn, setResizingColumn] = useState<ResizableColumn | null>(null);
  const [columnDropTarget, setColumnDropTarget] = useState<FileColumn | null>(null);
  const [columnDragActive, setColumnDragActive] = useState(false);
  const [nativeFileIconState, setNativeFileIconState] = useState<{ scope: string; byItemId: Record<string, string> }>({ scope: '', byItemId: {} });
  const [nativeThumbnailState, setNativeThumbnailState] = useState<{ scope: string; byItemId: Record<string, string> }>({ scope: '', byItemId: {} });
  /* Preview square requested from the Shell: roomy enough for the 80px icons cell and the tiles
     card while staying cheap to decode and to keep around in memory. */
  const SHELL_THUMBNAIL_SIZE = 256;
  const lastSingleClickOpenRef = useRef<{ itemId: string; timestamp: number } | null>(null);
  const typeAheadRef = useRef({ query: '', at: 0 });
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  /* Set when a keystroke starts the filter: the input may not exist yet (it mounts with the
     query in the selection row), so focus is taken once it does. */
  const pendingFilterFocusRef = useRef(false);
  /* Mirrors the filter so several keys typed inside one frame accumulate instead of the last
     one overwriting the others (state is not re-rendered between them). */
  const pendingFilterRef = useRef(tab.filterQuery);
  useEffect(() => {
    pendingFilterRef.current = tab.filterQuery;
  }, [tab.filterQuery]);
  useLayoutEffect(() => {
    if (!pendingFilterFocusRef.current) return;
    const input = filterInputRef.current;
    if (!input) return;
    pendingFilterFocusRef.current = false;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [tab.filterQuery, tab.selectedIds.length]);
  const selectionAnchorsRef = useRef(new Map<string, string>());
  const pendingDeselectionRef = useRef<number | null>(null);
  const suppressFileClickRef = useRef(false);
  const latestTabRef = useRef(tab);
  latestTabRef.current = tab;

  const clearPendingDeselection = () => {
    if (pendingDeselectionRef.current !== null) window.clearTimeout(pendingDeselectionRef.current);
    pendingDeselectionRef.current = null;
  };

  /* Explorer's gesture on an already selected row: clicking its label starts an inline rename.
     Shared by the click path and the external rename request so both leave the row in the same
     state — the draft ref is what the memoized row commits. */
  const beginLocalRename = (item: FileItem) => {
    if (isPortableDeviceRoot(item.path) || isPortableStorageRoot(item.path)) return;
    renameCommitItemRef.current = item.id;
    renameDraftRef.current = item.name;
    setEditingItemId(item.id);
  };

  const pathInputRef = useRef<HTMLInputElement>(null);
  const recentFoldersMenuRef = useRef<HTMLDivElement>(null);
  const recentFoldersButtonRef = useRef<HTMLButtonElement>(null);
  const breadcrumbViewportRef = useRef<HTMLDivElement>(null);
  const breadcrumbMeasureRef = useRef<HTMLDivElement>(null);
  const breadcrumbMenuButtonRef = useRef<HTMLButtonElement>(null);
  const breadcrumbMenuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const columnResizeDragRef = useRef<ColumnResizeDrag | null>(null);
  const columnResizeFrameRef = useRef<number | null>(null);
  const nativeFileIconGenerationRef = useRef(0);
  const nativeThumbnailGenerationRef = useRef(0);
  const nativeFileIconRequestsRef = useRef<NativeFileIconRequest[]>([]);
  const nativeThumbnailRequestsRef = useRef<NativeFileIconRequest[]>([]);
  const columnWidthsSaveTimeoutRef = useRef<number | null>(null);
  const columnPointerDragRef = useRef<ColumnPointerDrag | null>(null);
  const lastColumnPreferencesRevision = useRef(columnPreferencesRevision);
  const lastReportedColumnPreferences = useRef(JSON.stringify(columnPreferences));
  const suppressColumnSortRef = useRef(false);
  const previousPathRef = useRef(tab.currentPath);
  const viewportRef = useRef<HTMLDivElement>(null);
  const horizontalTabListRef = useRef<HTMLDivElement>(null);
  const verticalTabListRef = useRef<HTMLDivElement>(null);
  /* Overflow state of the horizontal tab strip: it decides whether the add-tab
     button sits inline after the last tab (room to spare) or stays anchored at
     the right edge with scroll arrows and the tabs list (strip full). */
  const [tabStripScroll, setTabStripScroll] = useState({ overflowing: false, canScrollLeft: false, canScrollRight: false });
  const [tabsListOpen, setTabsListOpen] = useState(false);
  const [tabsListPosition, setTabsListPosition] = useState({ top: 0, left: 0 });
  const [tabsListQuery, setTabsListQuery] = useState('');
  const tabsListButtonRef = useRef<HTMLButtonElement>(null);
  const tabsListSearchRef = useRef<HTMLInputElement>(null);
  const activeTabsListItemRef = useRef<HTMLButtonElement>(null);
  const tabStripHoldFrameRef = useRef<number | null>(null);
  const tabStripHoldTimerRef = useRef<number | null>(null);
  const tabHoverRevealTimerRef = useRef<number | null>(null);
  const tabScrollIdleTimerRef = useRef<number | null>(null);
  const suppressTabRevealUntilMoveRef = useRef(false);
  const tabRevealPointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const clearTabHoverRevealTimer = useCallback(() => {
    if (tabHoverRevealTimerRef.current !== null) {
      window.clearTimeout(tabHoverRevealTimerRef.current);
      tabHoverRevealTimerRef.current = null;
    }
  }, []);
  const handleHorizontalTabListScroll = useCallback(() => {
    clearTabHoverRevealTimer();
    if (tabScrollIdleTimerRef.current !== null) {
      window.clearTimeout(tabScrollIdleTimerRef.current);
    }
    tabScrollIdleTimerRef.current = window.setTimeout(() => {
      tabScrollIdleTimerRef.current = null;
    }, TAB_HOVER_REVEAL_MS);
  }, [clearTabHoverRevealTimer]);
  const handleHorizontalTabListPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!suppressTabRevealUntilMoveRef.current) return;
    const origin = tabRevealPointerOriginRef.current;
    if (!origin || Math.abs(event.clientX - origin.x) >= 3 || Math.abs(event.clientY - origin.y) >= 3) {
      suppressTabRevealUntilMoveRef.current = false;
      tabRevealPointerOriginRef.current = null;
    }
  }, []);
  const handleHorizontalTabListPointerLeave = useCallback(() => {
    clearTabHoverRevealTimer();
    suppressTabRevealUntilMoveRef.current = false;
    tabRevealPointerOriginRef.current = null;
  }, [clearTabHoverRevealTimer]);
  const scheduleTabHoverReveal = useCallback((tabEl: HTMLDivElement, clientX: number, clientY: number) => {
    clearTabHoverRevealTimer();
    const strip = horizontalTabListRef.current;
    if (
      !strip ||
      strip.scrollWidth <= strip.clientWidth + 2 ||
      suppressTabRevealUntilMoveRef.current ||
      tabScrollIdleTimerRef.current !== null ||
      tabStripHoldFrameRef.current !== null
    ) {
      return;
    }
    const pointerPos = { x: clientX, y: clientY };
    tabHoverRevealTimerRef.current = window.setTimeout(() => {
      tabHoverRevealTimerRef.current = null;
      const activeStrip = horizontalTabListRef.current;
      if (
        !activeStrip ||
        !tabEl.isConnected ||
        !tabEl.matches(':hover') ||
        suppressTabRevealUntilMoveRef.current ||
        tabScrollIdleTimerRef.current !== null ||
        tabStripHoldFrameRef.current !== null
      ) {
        return;
      }
      const delta = computeClippedTabScrollDelta(
        tabEl.getBoundingClientRect(),
        activeStrip.getBoundingClientRect()
      );
      if (delta !== 0) {
        stripStartupAlignRef.current = false;
        suppressTabRevealUntilMoveRef.current = true;
        tabRevealPointerOriginRef.current = pointerPos;
        activeStrip.scrollBy({ left: delta, behavior: 'smooth' });
      }
    }, TAB_HOVER_REVEAL_MS);
  }, [clearTabHoverRevealTimer]);
  const scrollTabStrip = (direction: -1 | 1) => {
    clearTabHoverRevealTimer();
    stripStartupAlignRef.current = false;
    const el = horizontalTabListRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(180, Math.round(el.clientWidth * 0.5)), behavior: 'smooth' });
  };
  const stopTabStripHold = useCallback(() => {
    if (tabStripHoldTimerRef.current !== null) {
      window.clearTimeout(tabStripHoldTimerRef.current);
      tabStripHoldTimerRef.current = null;
    }
    if (tabStripHoldFrameRef.current !== null) {
      cancelAnimationFrame(tabStripHoldFrameRef.current);
      tabStripHoldFrameRef.current = null;
    }
  }, []);
  /* Press and hold: one smooth step right away, then a continuous glide until
     the pointer leaves the button. */
  const startTabStripHold = (direction: -1 | 1) => {
    clearTabHoverRevealTimer();
    stopTabStripHold();
    scrollTabStrip(direction);
    tabStripHoldTimerRef.current = window.setTimeout(() => {
      const step = () => {
        const el = horizontalTabListRef.current;
        if (el) el.scrollLeft += direction * 7;
        tabStripHoldFrameRef.current = requestAnimationFrame(step);
      };
      tabStripHoldFrameRef.current = requestAnimationFrame(step);
    }, 260);
  };
  useEffect(() => () => {
    stopTabStripHold();
    clearTabHoverRevealTimer();
    if (tabScrollIdleTimerRef.current !== null) {
      window.clearTimeout(tabScrollIdleTimerRef.current);
      tabScrollIdleTimerRef.current = null;
    }
  }, [clearTabHoverRevealTimer, stopTabStripHold]);
  /* While this flag is armed the strip keeps pulling the active tab back into
     view as its width settles (startup, session restore, splitter drag); it
     clears once the tab is fully visible or when the user scrolls the strip. */
  const stripStartupAlignRef = useRef(true);
  const stripFirstAlignRef = useRef(true);
  const alignActiveTabIntoView = useCallback((instant: boolean) => {
    const list = horizontalTabListRef.current;
    const active = list?.querySelector<HTMLElement>('[data-active-folder-tab="true"]');
    if (!list || !active) return;
    const listBounds = list.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    /* 'instant' instead of 'auto': the strip carries the CSS scroll-smooth
       class, so 'auto' would inherit it and animate what the caller asked to
       be instant. */
    if (activeBounds.left < listBounds.left) list.scrollBy({ left: activeBounds.left - listBounds.left, behavior: instant ? 'instant' : 'smooth' });
    else if (activeBounds.right > listBounds.right) list.scrollBy({ left: activeBounds.right - listBounds.right, behavior: instant ? 'instant' : 'smooth' });
  }, []);
  const toggleTabsList = () => {
    if (tabsListOpen) {
      setTabsListOpen(false);
      return;
    }
    const rect = tabsListButtonRef.current?.getBoundingClientRect();
    if (rect) setTabsListPosition({ top: rect.bottom + 6, left: Math.max(8, rect.right - 320) });
    setTabsListOpen(true);
  };
  const closeAllOtherTabs = () => {
    /* One bulk close: onCloseTab per index would race the stale tab snapshot and
       only remove a single tab. closeTabIndices honors locks, keeps the active
       tab and records the reopen history in a single update. */
    onCloseTabIndices(tabs.map((_, idx) => idx).filter(idx => idx !== activeTabIndex));
    setTabsListOpen(false);
  };
  const [closeAllArmed, setCloseAllArmed] = useState(false);
  const closeAllArmTimerRef = useRef<number | null>(null);
  const armCloseAll = () => {
    if (closeAllArmed) {
      if (closeAllArmTimerRef.current !== null) {
        window.clearTimeout(closeAllArmTimerRef.current);
        closeAllArmTimerRef.current = null;
      }
      setCloseAllArmed(false);
      closeAllOtherTabs();
      return;
    }
    setCloseAllArmed(true);
    closeAllArmTimerRef.current = window.setTimeout(() => setCloseAllArmed(false), 4000);
  };
  useEffect(() => {
    if (tabsListOpen) return;
    /* A closed menu always forgets an armed confirmation. */
    setCloseAllArmed(false);
    if (closeAllArmTimerRef.current !== null) {
      window.clearTimeout(closeAllArmTimerRef.current);
      closeAllArmTimerRef.current = null;
    }
  }, [tabsListOpen]);
  useEffect(() => {
    const el = horizontalTabListRef.current;
    if (!el) return;
    let cancelled = false;
    let lastMeasureVisible = false;
    let settleIntervalId: number | null = null;
    /* Web fonts land after first paint on a cold start and reflow the tab
       titles, so the settle only disarms once the fonts are ready AND the tab
       has held still in view for two consecutive measures (4s hard ceiling in
       case a font stalls). */
    let fontsSettled = false;
    void document.fonts.ready.then(() => { fontsSettled = true; if (!cancelled) measure(); });
    window.setTimeout(() => { fontsSettled = true; }, 4000);
    const measure = () => {
      if (cancelled) return;
      /* Tabs only, so the inline add button can never flip this measurement back
         and forth: the last tab's layout box against the visible width decides. */
      const tabEls = el.querySelectorAll<HTMLElement>('[data-folder-tab]');
      const last = tabEls[tabEls.length - 1];
      const overflowing = last ? last.offsetLeft + last.offsetWidth > el.clientWidth + 1 : false;
      const canScrollLeft = el.scrollLeft > 1;
      const canScrollRight = overflowing && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      /* Bail out on identical values: the settle interval below calls this on a
         timer, and unconditional state writes would re-render every tick. */
      setTabStripScroll(previous =>
        previous.overflowing === overflowing && previous.canScrollLeft === canScrollLeft && previous.canScrollRight === canScrollRight
          ? previous
          : { overflowing, canScrollLeft, canScrollRight },
      );
      if (tabStripPosition !== 'top' && tabStripPosition !== 'bottom') return;
      const active = el.querySelector<HTMLElement>('[data-active-folder-tab="true"]');
      if (!active) return;
      const listBounds = el.getBoundingClientRect();
      const activeBounds = active.getBoundingClientRect();
      const fullyVisible = activeBounds.left >= listBounds.left - 1 && activeBounds.right <= listBounds.right + 1;
      /* Startup settle: keep pulling the active tab into view while the strip
         content is still settling. The ResizeObserver only fires when the strip
         box itself resizes, never when its content reflows (web fonts landing
         after first paint, per-tab metric text), so the interval is what
         guarantees convergence. */
      if (stripStartupAlignRef.current) {
        if (!fullyVisible) {
          lastMeasureVisible = false;
          alignActiveTabIntoView(true);
        } else if (lastMeasureVisible && fontsSettled) {
          stripStartupAlignRef.current = false;
          if (settleIntervalId !== null) {
            window.clearInterval(settleIntervalId);
            settleIntervalId = null;
          }
        }
        lastMeasureVisible = fullyVisible;
      }
    };
    const startSettle = () => {
      stripStartupAlignRef.current = true;
      lastMeasureVisible = false;
      if (settleIntervalId === null) settleIntervalId = window.setInterval(measure, 150);
      measure();
    };
    startSettle();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => {
      cancelled = true;
      if (settleIntervalId !== null) window.clearInterval(settleIntervalId);
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [tabs, tabStripPosition, tabStripScroll.overflowing, alignActiveTabIntoView]);
  /* The caret starts in the search field and the active tab is in view: once per open. */
  useEffect(() => {
    if (!tabsListOpen) return;
    tabsListSearchRef.current?.focus({ preventScroll: true });
    activeTabsListItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [tabsListOpen]);
  useEffect(() => {
    if (!tabsListOpen) return;
    const closeTabsList = () => setTabsListOpen(false);
    /* Clicking the list button again must close the menu, so the button is exempt
       from the outside-pointerdown close; the click's own toggle does it. */
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && (event.target.closest('[data-tabs-list-root="true"]') || event.target.closest('[data-tabs-list-button="true"]'))) return;
      closeTabsList();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeTabsList();
      tabsListButtonRef.current?.focus();
    };
    /* The menu follows its anchored button whenever the strip reflows, including
       while tabs are being closed from the menu itself. */
    const repositionTabsList = () => {
      const rect = tabsListButtonRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0) setTabsListPosition({ top: rect.bottom + 6, left: Math.max(8, rect.right - 320) });
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    horizontalTabListRef.current?.addEventListener('scroll', repositionTabsList);
    window.addEventListener('resize', repositionTabsList);
    repositionTabsList();
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      horizontalTabListRef.current?.removeEventListener('scroll', repositionTabsList);
      window.removeEventListener('resize', repositionTabsList);
    };
  }, [tabsListOpen, tabStripScroll.overflowing]);
  const lastScrolledFocusedIdRef = useRef<string | null>(null);
  const columnHeadersRef = useRef<HTMLDivElement>(null);
  const horizontalScrollContainerRef = useRef<HTMLDivElement>(null);
  const marqueeDragRef = useRef<MarqueeDrag | null>(null);
  const mouseGestureDragRef = useRef<MouseGestureDrag | null>(null);
  const replayingGestureContextMenuRef = useRef(false);
  const suppressGestureContextMenuUntilRef = useRef(0);
  const mouseGestureHoldTimerRef = useRef<number | null>(null);
  const mouseGestureFadeTimerRef = useRef<number | null>(null);
  const mouseGestureTrailRef = useRef<SVGSVGElement>(null);
  const mouseGestureTrailPathRef = useRef<SVGPathElement>(null);
  const mouseGestureTrailTipRef = useRef<SVGCircleElement>(null);
  const mouseGestureTrailMarkerRef = useRef<SVGTextElement>(null);
  useEffect(() => () => {
    if (mouseGestureHoldTimerRef.current !== null) window.clearTimeout(mouseGestureHoldTimerRef.current);
    if (mouseGestureFadeTimerRef.current !== null) window.clearTimeout(mouseGestureFadeTimerRef.current);
  }, []);
  const marqueePreviewIdsRef = useRef<string[] | null>(null);
  const suppressViewportClickRef = useRef(false);
  const [marqueeBounds, setMarqueeBounds] = useState<MarqueeBounds | null>(null);
  const [marqueePreviewIds, setMarqueePreviewIds] = useState<string[] | null>(null);
  const [viewportScrollbarWidth, setViewportScrollbarWidth] = useState(0);
  const [viewportWindow, setViewportWindow] = useState({ top: 0, height: 600, width: 600 });
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => setViewportWindow(previous => {
      const next = { top: viewport.scrollTop, height: viewport.clientHeight, width: viewport.clientWidth };
      return previous.top === next.top && previous.height === next.height && previous.width === next.width
        ? previous : next;
    });
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(viewport);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [tab.currentPath, tab.id, effectiveViewMode]);
  useEffect(() => {
    if (tabStripPosition !== 'left' && tabStripPosition !== 'right') return;
    const list = verticalTabListRef.current;
    const active = list?.querySelector<HTMLElement>('[data-active-folder-tab="true"]');
    if (!list || !active) return;
    const listBounds = list.getBoundingClientRect();
    const tabBounds = active.getBoundingClientRect();
    if (tabBounds.top < listBounds.top) list.scrollTop += tabBounds.top - listBounds.top;
    else if (tabBounds.bottom > listBounds.bottom) list.scrollTop += tabBounds.bottom - listBounds.bottom;
  }, [activeTabIndex, tabStripPosition, tabSizePreferences, tabs[activeTabIndex]?.id]);
  useLayoutEffect(() => {
    if (tabStripPosition !== 'top' && tabStripPosition !== 'bottom') return;
    /* A new active tab re-arms the startup alignment in case the pane width is
       still settling around the switch. The very first run restores the
       previous session's active tab at startup: jump there instantly, because
       a smooth glide would race the initial paint and the width-settle snaps,
       which read as a slow, laggy crawl on sessions with many tabs. Later
       active-tab changes keep the smooth glide. */
    stripStartupAlignRef.current = true;
    const firstAlign = stripFirstAlignRef.current;
    stripFirstAlignRef.current = false;
    alignActiveTabIntoView(firstAlign);
  }, [activeTabIndex, tabStripPosition, tabSizePreferences, tabs[activeTabIndex]?.id, alignActiveTabIntoView]);

  const visibleFileColumns = React.useMemo(() => columnLayout.order.filter(column =>
    columnLayout.visible.includes(column) || (editingItemId !== null && column === 'name'),
  ), [columnLayout, editingItemId]);
  const relativeGraphWidths = React.useMemo(() => {
    const widths = new Map<string, RelativeGraphWidths>();
    if (!relativeGraphsEnabled || isSystemHome || effectiveViewMode !== 'details') return widths;

    const timestampFor = (item: FileItem, column: 'created' | 'modified') => {
      const timestamp = column === 'created' ? item.createdAtMs : item.modifiedAtMs;
      if (typeof timestamp === 'number' && Number.isFinite(timestamp)) return timestamp;
      const label = column === 'created' ? item.createdDate : item.modifiedDate;
      if (!label) return undefined;
      const parsed = Date.parse(label);
      return Number.isFinite(parsed) ? parsed : undefined;
    };

    const itemGroups = [files.filter(item => !item.isFolder), files.filter(item => item.isFolder)];
    itemGroups.forEach(groupItems => {
      const knownSizes = groupItems.flatMap(item => {
        const folderSize = folderSizeStates[item.id];
        const size = item.isFolder
          ? folderSize?.status === 'done' ? folderSize.size : undefined
          : item.size;
        return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? [{ item, size }] : [];
      });
      const largestSize = knownSizes.reduce((largest, entry) => Math.max(largest, entry.size), 0);
      if (largestSize > 0) {
        knownSizes.forEach(({ item, size }) => {
          widths.set(item.id, { ...widths.get(item.id), size: size / largestSize * 100 });
        });
      }

      (['created', 'modified'] as const).forEach(column => {
        const datedItems = groupItems.flatMap(item => {
          const timestamp = timestampFor(item, column);
          return timestamp === undefined ? [] : [{ item, timestamp }];
        });
        if (datedItems.length < 2) return;
        const oldest = datedItems.reduce((minimum, entry) => Math.min(minimum, entry.timestamp), Infinity);
        const newest = datedItems.reduce((maximum, entry) => Math.max(maximum, entry.timestamp), -Infinity);
        if (oldest === newest) return;
        datedItems.forEach(({ item, timestamp }) => {
          const width = (newest - timestamp) / (newest - oldest) * 100;
          widths.set(item.id, { ...widths.get(item.id), [column]: width });
        });
      });
    });
    return widths;
  }, [effectiveViewMode, files, folderSizeStates, isSystemHome, relativeGraphsEnabled]);
  const columnSortFields: Record<FileColumn, SortField> = {
    extension: 'extension',
    name: 'name',
    type: 'type',
    size: 'size',
    created: 'createdDate',
    modified: 'modifiedDate',
    attributes: 'attributes',
  };
  const columnLabel = (column: FileColumn) => {
    switch (column) {
      case 'extension': return t.pane.columns.extension;
      case 'name': return t.pane.columns.name;
      case 'type': return t.pane.columns.type;
      case 'size': return t.pane.columns.size;
      case 'created': return t.pane.columns.created;
      case 'modified': return isRecentLocation ? t.pane.columns.opened : isRecycleBin ? t.pane.columns.deleted : t.pane.columns.modified;
      case 'attributes': return t.pane.columns.attributes;
    }
  };
  const columnWidth = (column: FileColumn) => {
    if (column === 'name') return columnWidths.name === null
      ? `minmax(${MIN_NAME_COLUMN_WIDTH}px, 1fr)`
      : `${columnWidths.name}px`;
    return `${columnWidths[column]}px`;
  };

  useEffect(() => {
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => () => {
    clearPendingDeselection();
    if (columnResizeFrameRef.current !== null) {
      window.cancelAnimationFrame(columnResizeFrameRef.current);
    }
  }, []);

  useLayoutEffect(() => {
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
      viewportRef.current.scrollLeft = 0;
    }
    if (horizontalScrollContainerRef.current) horizontalScrollContainerRef.current.scrollLeft = 0;
  }, [tab.id, tab.currentPath]);

  const hasRecentActivity = (item: FileItem) => {
    const changedAt = Math.max(item.createdAtMs ?? 0, item.modifiedAtMs ?? 0);
    const age = Math.max(currentTime, Date.now()) - changedAt;
    return changedAt > 0 && age >= -60_000 && age <= RECENT_ITEM_WINDOW_MS;
  };

  const isRecentlyChanged = (item: FileItem) => recentItemStyle.enabled && hasRecentActivity(item);
  const hasHiddenAttribute = (item: FileItem) => (
    item.attributes?.toUpperCase().includes('H') === true || (!isTauriDesktop() && item.name.startsWith('.'))
  );
  const isHiddenItem = (item: FileItem) => hiddenItemStyle.enabled && hasHiddenAttribute(item);

  const getItemNameStyle = (item: FileItem, selected = false): React.CSSProperties | undefined =>
    detailsItemNameStyle(selected, isHiddenItem(item), isRecentlyChanged(item), hiddenItemStyle, recentItemStyle);

  const getItemBackgroundStyle = (item: FileItem, selected: boolean): React.CSSProperties | undefined =>
    detailsRowBackgroundStyle(selected, isHiddenItem(item), isRecentlyChanged(item), hiddenItemStyle, recentItemStyle);

  const flatParentLabel = (item: FileItem) => flatParentLabelFor(item, tab.flatView === true, tab.currentPath);

  const isExplorerExceptionItem = (item: FileItem) => Boolean(
    item.isFolder && !item.recycleBinId && item.path && !item.path.startsWith('::') && isExplorerExceptionFolder?.(item.path),
  );

  const renderItemTooltip = (item: FileItem, additionalDetails?: React.ReactNode) => renderItemTooltipContent(item, {
    t,
    language,
    folderChildCountState: folderChildCounts[item.id],
    folderSizeState: folderSizeStates[item.id],
    isTauri: isTauriDesktop(),
    autoFolderSizeEnabled,
    imageTooltipThumbnailsEnabled,
    isRecycleBin,
    dateFormat,
    isRecentlyActive: hasRecentActivity(item),
    isHidden: hasHiddenAttribute(item),
    isExplorerException: isExplorerExceptionItem(item),
    additionalDetails,
  });

  const responsiveColumnWidth = (column: FileColumn) => {
    const weight = column === 'name' ? columnWidths.name ?? 260 : columnWidths[column];
    return `minmax(${column === 'name' ? '100px' : '0px'}, ${weight}fr)`;
  };
  const fileGridTemplateColumns = visibleFileColumns
    .map(column => styleLocked ? columnWidth(column) : responsiveColumnWidth(column))
    .join(' ');
  const detailsRowWidth = visibleFileColumns.reduce((total, column) => total + (column === 'name' ? columnWidths.name ?? MIN_NAME_COLUMN_WIDTH : columnWidths[column]), 0)
    + Math.max(0, visibleFileColumns.length - 1) * 8 + 18;
  const detailsWidthLocked = styleLocked && columnWidths.name !== null;
  const detailsContentWidth = detailsWidthLocked ? `${detailsRowWidth}px` : '100%';
  const detailsHeaderWidth = styleLocked && columnWidths.name !== null
    ? `${detailsRowWidth + viewportScrollbarWidth}px`
    : `calc(100% - ${LISTER_HORIZONTAL_GUTTER * 2}px)`;
  const getFileTypeLabel = (item: FileItem) => t.pane.folderTypeLabels[item.type]
    .replace('{extension}', item.extension.toUpperCase()).trim();
  const getGroupForItem = React.useCallback((item: FileItem): { id: string; label: string } => {
    if (tab.groupBy === 'name') {
      const initial = item.name.trim().charAt(0).toLocaleUpperCase() || '#';
      return { id: initial, label: initial };
    }
    if (tab.groupBy === 'type') return { id: item.type, label: getFileTypeLabel(item) };
    if (tab.groupBy === 'size') {
      if (item.isFolder) return { id: 'folders', label: t.pane.groups.folders };
      const sizeGroup = item.size === 0 ? 'emptyFiles'
        : item.size < 1024 * 1024 ? 'smallFiles'
          : item.size < 100 * 1024 * 1024 ? 'mediumFiles'
            : item.size < 1024 * 1024 * 1024 ? 'largeFiles' : 'hugeFiles';
      return { id: sizeGroup, label: t.pane.groups[sizeGroup] };
    }
    if (tab.groupBy === 'modifiedDate') {
      const modifiedAt = item.modifiedAtMs ?? Date.parse(item.modifiedDate);
      if (!Number.isFinite(modifiedAt)) return { id: 'unknownDate', label: t.pane.groups.unknownDate };
      const age = Math.max(0, Date.now() - modifiedAt);
      const day = 24 * 60 * 60 * 1000;
      const dateGroup = age < day ? 'today' : age < 2 * day ? 'yesterday' : age < 7 * day ? 'earlierWeek' : age < 30 * day ? 'earlierMonth' : 'older';
      return { id: dateGroup, label: t.pane.groups[dateGroup] };
    }
    return { id: 'all', label: '' };
  }, [tab.groupBy, t]);
  const fileGroups = React.useMemo(() => {
    if (!tab.groupBy || tab.groupBy === 'none') return [{ id: 'all', label: '', items: files }];
    const groups = new Map<string, { id: string; label: string; items: FileItem[] }>();
    files.forEach(item => {
      const group = getGroupForItem(item);
      const existing = groups.get(group.id);
      if (existing) existing.items.push(item);
      else groups.set(group.id, { ...group, items: [item] });
    });
    return [...groups.values()];
  }, [files, getGroupForItem, tab.groupBy]);
  const navigableFiles = React.useMemo(() => fileGroups.flatMap(group =>
    collapsedGroups[`${paneId}:${tab.id}:${tab.groupBy}:${group.id}`] ? [] : group.items
  ), [fileGroups, collapsedGroups, paneId, tab.id, tab.groupBy]);
  const selectionContext = `${tab.id}\u0000${tab.currentPath}`;
  const navigableIdSet = React.useMemo(() => new Set(navigableFiles.map(item => item.id)), [navigableFiles]);
  const selectedIdSet = React.useMemo(() => new Set(tab.selectedIds), [tab.selectedIds]);
  const selectedItems = React.useMemo(
    () => files.filter(item => selectedIdSet.has(item.id)),
    [files, selectedIdSet],
  );
  const fileIndexById = React.useMemo(() => new Map(files.map((item, index) => [item.id, index])), [files]);
  const virtualizeFiles = !isSystemHome && effectiveViewMode !== 'compact' && files.length > 300;
  const iconZoomLevel: IconZoomLevel = tab.folderStyle?.iconZoom ?? 'medium';
  const iconZoomPreset = ICON_ZOOM_PRESETS[iconZoomLevel];
  const tileZoomPreset = TILE_ZOOM_PRESETS[iconZoomLevel];
  /* Vector fallback glyphs scale up with the zoom level so an unavailable preview never
     leaves a postage-stamp icon floating in a large cell. Folders go larger still: their
     glyph is the whole preview, the way Explorer fills a cell with a folder icon. */
  const iconGlyphScale = iconZoomLevel === 'xlarge' ? 4 : iconZoomLevel === 'large' ? 3 : 2;
  const folderGlyphScale = iconZoomLevel === 'xlarge' ? 8 : iconZoomLevel === 'large' ? 5.5 : 3.5;
  const compactRowCount = Math.max(1, Math.floor(
    (viewportWindow.height - 12 - (tab.groupBy && tab.groupBy !== 'none' ? 32 : 0) + 4) / (34 * listerTextScaleFactorValue),
  ));
  const gridMinCellWidth = effectiveViewMode === 'tiles' ? tileZoomPreset.minWidth : iconZoomPreset.minWidth;
  const virtualColumns = effectiveViewMode === 'details' ? 1
    : effectiveViewMode === 'compact' ? viewportWindow.width >= 1024 ? 3 : viewportWindow.width >= 640 ? 2 : 1
      : Math.max(1, Math.min(5, Math.floor((viewportWindow.width + 12) / gridMinCellWidth)));
  /* Grid strides are cell height plus the 12px gap; both grid views follow the zoom level. */
  const rowStride = effectiveViewMode === 'details' ? 32 * listerTextScaleFactorValue
    : effectiveViewMode === 'compact' ? 34 * listerTextScaleFactorValue
      : effectiveViewMode === 'tiles' ? tileZoomPreset.rowStride : iconZoomPreset.rowStride;
  const headingStride = effectiveViewMode === 'details' ? 30 : effectiveViewMode === 'compact' ? 32 : 40;
  const focusedGroupPosition = React.useMemo(() => {
    if (!tab.focusedId) return null;
    for (const group of fileGroups) {
      const index = group.items.findIndex(item => item.id === tab.focusedId);
      if (index >= 0) return { groupId: group.id, index };
    }
    return null;
  }, [fileGroups, tab.focusedId]);
  let groupTop = 0;
  const focusedVirtualOffset = new Map<string, number>();
  const renderGroups = fileGroups.map(group => {
    const collapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
    const collapsed = collapsedGroups[collapseKey] === true;
    const headingHeight = group.label ? headingStride : 0;
    const rows = collapsed ? 0 : Math.ceil(group.items.length / virtualColumns);
    const groupHeight = headingHeight + rows * rowStride;
    const itemTop = groupTop + headingHeight;
    if (tab.focusedId && focusedGroupPosition?.groupId === group.id && !collapsed) {
      focusedVirtualOffset.set(tab.focusedId, itemTop + Math.floor(focusedGroupPosition.index / virtualColumns) * rowStride);
    }
    const groupStart = groupTop;
    groupTop += groupHeight;
    if (!virtualizeFiles) {
      return { ...group, visibleItems: group.items, renderHeading: true, before: 0, after: 0 };
    }
    const bandStart = viewportWindow.top - 800;
    const bandEnd = viewportWindow.top + viewportWindow.height + 800;
    if (groupTop < bandStart || groupStart > bandEnd) {
      return { ...group, visibleItems: [], renderHeading: false, before: groupHeight, after: 0 };
    }
    const firstRow = Math.max(0, Math.min(rows, Math.floor((bandStart - itemTop) / rowStride)));
    const lastRow = Math.max(firstRow, Math.min(rows, Math.ceil((bandEnd - itemTop) / rowStride)));
    return {
      ...group,
      visibleItems: collapsed ? [] : group.items.slice(firstRow * virtualColumns, lastRow * virtualColumns),
      renderHeading: true,
      before: firstRow * rowStride,
      after: (rows - lastRow) * rowStride,
    };
  });
  const renderedFiles = renderGroups.flatMap(group => group.visibleItems);

  const { requests: nativeFileIconRequests, key: nativeFileIconRequestKey } = React.useMemo(() => {
    const requests: NativeFileIconRequest[] = [];
    const keyParts: string[] = [];
    renderedFiles.forEach(item => {
      if (item.isFolder || item.recycleBinId || !item.path) return;
      requests.push({ id: item.id, path: item.path });
      keyParts.push(`${item.id}\u0000${item.path}\u0000${item.modifiedAtMs ?? ''}`);
    });
    keyParts.sort();
    return { requests, key: keyParts.join('\u0001') };
  }, [renderedFiles]);
  nativeFileIconRequestsRef.current = nativeFileIconRequests;

  useEffect(() => {
    const generation = ++nativeFileIconGenerationRef.current;
    const scope = nativeFileIconScope;
    const iconRequests = nativeFileIconRequestsRef.current;
    let cancelled = false;
    let scheduledBatch: number | null = null;

    setNativeFileIconState(previous => previous.scope === scope ? previous : { scope, byItemId: {} });
    if (!isTauriDesktop() || isRecycleBin || iconRequests.length === 0) {
      return () => { cancelled = true; };
    }

    let nextIndex = 0;
    const loadNextIconBatch = async () => {
      const batch = iconRequests.slice(nextIndex, nextIndex + 48);
      nextIndex += batch.length;
      try {
        const groups = await getNativeFileIcons(batch, nativeFileIconSize);
        if (cancelled || generation !== nativeFileIconGenerationRef.current) return;
        setNativeFileIconState(previous => {
          if (generation !== nativeFileIconGenerationRef.current) return previous;
          const byItemId = previous.scope === scope ? previous.byItemId : {};
          const nextByItemId = { ...byItemId };
          groups.forEach(group => group.itemIds.forEach(id => { nextByItemId[id] = group.dataUrl; }));
          return { scope, byItemId: nextByItemId };
        });
      } catch {
        // Shell icons are an enhancement. Keep the generic file icons when a lookup fails.
      }

      if (!cancelled && generation === nativeFileIconGenerationRef.current && nextIndex < iconRequests.length) {
        scheduledBatch = window.setTimeout(() => { void loadNextIconBatch(); }, 24);
      }
    };

    if (nativeFileIconRequestKey) {
      scheduledBatch = window.setTimeout(() => { void loadNextIconBatch(); }, 48);
    }
    return () => {
      cancelled = true;
      if (scheduledBatch !== null) window.clearTimeout(scheduledBatch);
    };
  }, [isRecycleBin, nativeFileIconRequestKey, nativeFileIconScope, nativeFileIconSize]);

  /* Shell thumbnails ride the same queue shape as the Shell icons above: only the items that
     made it onto the screen (virtualization-aware), 48 at a time, generation-guarded so a
     folder change drops stale work. Folders carrying a custom icon are skipped: the assigned
     icon is the owner's statement of what the folder looks like. */
  const nativeThumbnailScope = `${tab.currentPath}\u0000thumb`;
  const { requests: nativeThumbnailRequests, key: nativeThumbnailRequestKey } = React.useMemo(() => {
    const requests: NativeFileIconRequest[] = [];
    const keyParts: string[] = [];
    // Compact rows never draw thumbnails, so the Shell queue stays parked there; the cached
    // results come straight back when another view asks for them again.
    if (thumbnailsEnabled && effectiveViewMode !== 'compact') {
      renderedFiles.forEach(item => {
        if (!isShellThumbnailCandidate(item)) return;
        if (item.isFolder && isPortablePath(item.path)) return;
        if (item.isFolder && getCustomFolderIcon(item.path, customFolderIcons ?? {})) return;
        requests.push({ id: item.id, path: item.path });
        keyParts.push(`${item.id}\u0000${item.path}\u0000${item.modifiedAtMs ?? ''}`);
      });
    }
    keyParts.sort();
    return { requests, key: keyParts.join('\u0001') };
  }, [customFolderIcons, effectiveViewMode, renderedFiles, thumbnailsEnabled]);
  nativeThumbnailRequestsRef.current = nativeThumbnailRequests;

  useEffect(() => {
    const generation = ++nativeThumbnailGenerationRef.current;
    const scope = nativeThumbnailScope;
    const thumbnailRequests = nativeThumbnailRequestsRef.current;
    let cancelled = false;
    let scheduledBatch: number | null = null;

    setNativeThumbnailState(previous => previous.scope === scope ? previous : { scope, byItemId: {} });
    if (!isTauriDesktop() || isRecycleBin || thumbnailRequests.length === 0) {
      return () => { cancelled = true; };
    }

    let nextIndex = 0;
    const loadNextThumbnailBatch = async () => {
      const batch = thumbnailRequests.slice(nextIndex, nextIndex + 48);
      nextIndex += batch.length;
      try {
        const groups = await getNativeFileThumbnails(batch, SHELL_THUMBNAIL_SIZE);
        if (cancelled || generation !== nativeFileIconGenerationRef.current) return;
        setNativeThumbnailState(previous => {
          if (generation !== nativeThumbnailGenerationRef.current) return previous;
          const byItemId = previous.scope === scope ? previous.byItemId : {};
          const nextByItemId = { ...byItemId };
          groups.forEach(group => group.itemIds.forEach(id => { nextByItemId[id] = group.dataUrl; }));
          return { scope, byItemId: nextByItemId };
        });
      } catch {
        // Shell thumbnails are an enhancement. Keep the boxed icons when a lookup fails.
      }

      if (!cancelled && generation === nativeThumbnailGenerationRef.current && nextIndex < thumbnailRequests.length) {
        scheduledBatch = window.setTimeout(() => { void loadNextThumbnailBatch(); }, 24);
      }
    };

    scheduledBatch = window.setTimeout(() => { void loadNextThumbnailBatch(); }, 96);
    return () => {
      cancelled = true;
      if (scheduledBatch !== null) window.clearTimeout(scheduledBatch);
    };
  }, [isRecycleBin, nativeThumbnailRequestKey, nativeThumbnailScope, SHELL_THUMBNAIL_SIZE]);

  /* Ctrl + wheel over the grid or tiles views zooms the preview cells, Explorer-style; pinch
     gestures on precision touchpads arrive as ctrl+wheel and ride the same path. A native
     listener is required because React registers wheel handlers as passive. */
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || (effectiveViewMode !== 'icons' && effectiveViewMode !== 'tiles') || !onIconZoomChange) return;
    const zoomLevels: IconZoomLevel[] = ['small', 'medium', 'large', 'xlarge'];
    const handleGridZoomWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      const currentIndex = zoomLevels.indexOf(iconZoomLevel);
      const nextIndex = event.deltaY < 0
        ? Math.min(zoomLevels.length - 1, currentIndex + 1)
        : Math.max(0, currentIndex - 1);
      if (nextIndex !== currentIndex) onIconZoomChange(zoomLevels[nextIndex]);
    };
    viewport.addEventListener('wheel', handleGridZoomWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleGridZoomWheel);
  }, [effectiveViewMode, iconZoomLevel, onIconZoomChange]);

  const renderFileGroupHeading = (group: { id: string; label: string }) => {
    if (!group.label) return null;
    const key = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
    const isCollapsed = collapsedGroups[key] === true;
    return (
      <Tooltip label={group.label} placement="top" boundary=".cyberfiles-file-viewport">
        <button
          key={`group-${key}`}
          type="button"
          aria-expanded={!isCollapsed}
          onClick={() => setCollapsedGroups(previous => ({ ...previous, [key]: !previous[key] }))}
          className={`collapse-toggle sticky top-0 z-[1] col-span-full flex w-full ${virtualizeFiles ? 'h-7' : ''} items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-semibold text-neutral-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70`}
        >
          <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 text-neutral-500 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
          <span>{group.label} ({fileGroups.find(candidate => candidate.id === group.id)?.items.length ?? 0})</span>
          <span className="h-px flex-1 bg-neutral-800" />
        </button>
      </Tooltip>
    );
  };
  const createScanJobId = () => (
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const cancelFolderHoverScan = (itemId: string) => {
    hoveredFolderItemsRef.current.delete(itemId);
    const sizeJobId = folderSizeJobsRef.current.get(itemId);
    if (sizeJobId && !manualFolderSizeJobsRef.current.has(sizeJobId)) {
      folderSizeJobsRef.current.delete(itemId);
      void cancelNativeFolderSizeCalculation(sizeJobId);
      setFolderSizeStates(previous => {
        if (!previous[itemId] || previous[itemId].status === 'done') return previous;
        const next = { ...previous };
        delete next[itemId];
        return next;
      });
    }
    const countJobId = folderChildCountJobsRef.current.get(itemId);
    if (countJobId) {
      folderChildCountJobsRef.current.delete(itemId);
      void cancelNativeFolderSizeCalculation(countJobId);
      if (folderChildCountsRef.current[itemId]?.status === 'loading') {
        const nextCounts = { ...folderChildCountsRef.current };
        delete nextCounts[itemId];
        folderChildCountsRef.current = nextCounts;
      }
      setFolderChildCounts(previous => {
        if (!previous[itemId] || previous[itemId].status !== 'loading') return previous;
        const next = { ...previous };
        delete next[itemId];
        return next;
      });
    }
  };
  const cancelAllHoverFolderScans = () => {
    for (const jobId of folderSizeJobsRef.current.values()) void cancelNativeFolderSizeCalculation(jobId);
    for (const jobId of folderChildCountJobsRef.current.values()) void cancelNativeFolderSizeCalculation(jobId);
    folderSizeJobsRef.current.clear();
    manualFolderSizeJobsRef.current.clear();
    folderChildCountJobsRef.current.clear();
    hoveredFolderItemsRef.current.clear();
    for (const [id, state] of Object.entries(folderChildCountsRef.current)) {
      if (state.status === 'loading') {
        delete folderChildCountsRef.current[id];
      }
    }
    setFolderSizeStates(previous => Object.fromEntries(
      Object.entries(previous).filter(([, state]) => state.status === 'done'),
    ));
    setFolderChildCounts(previous => Object.fromEntries(
      Object.entries(previous).filter(([, state]) => state.status === 'done'),
    ));
  };
  const calculateFolderSize = async (item: FileItem, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!item.isFolder || !isTauriDesktop() || item.recycleBinId) return;
    folderItemPathsRef.current.set(item.id, item.path);
    const activeJobId = folderSizeJobsRef.current.get(item.id);
    if (activeJobId) {
      folderSizeJobsRef.current.delete(item.id);
      manualFolderSizeJobsRef.current.delete(activeJobId);
      void cancelNativeFolderSizeCalculation(activeJobId);
      setFolderSizeStates(previous => {
        if (!previous[item.id] || previous[item.id].status !== 'loading') return previous;
        const next = { ...previous };
        delete next[item.id];
        return next;
      });
      return;
    }
    const jobId = createScanJobId();
    folderSizeJobsRef.current.set(item.id, jobId);
    manualFolderSizeJobsRef.current.add(jobId);
    setFolderSizeStates(previous => ({ ...previous, [item.id]: { status: 'loading', size: 0, entriesScanned: 0 } }));
    try {
      await startNativeFolderSizeCalculation(item.path, jobId);
    } catch {
      if (folderSizeJobsRef.current.get(item.id) !== jobId) return;
      folderSizeJobsRef.current.delete(item.id);
      manualFolderSizeJobsRef.current.delete(jobId);
      setFolderSizeStates(previous => ({ ...previous, [item.id]: { status: 'error' } }));
    }
  };
  const startFolderSizeOnHover = async (item: FileItem) => {
    if (!isTauriDesktop() || !autoFolderSizeEnabled || !hoveredFolderItemsRef.current.has(item.id)) return;
    if (folderSizeStatesRef.current[item.id]?.status === 'done' || folderSizeJobsRef.current.has(item.id)) return;
    const jobId = createScanJobId();
    folderSizeJobsRef.current.set(item.id, jobId);
    setFolderSizeStates(previous => ({ ...previous, [item.id]: { status: 'loading', size: 0, entriesScanned: 0 } }));
    try {
      await startNativeFolderSizeCalculation(item.path, jobId);
      if (!hoveredFolderItemsRef.current.has(item.id) || folderSizeJobsRef.current.get(item.id) !== jobId) {
        folderSizeJobsRef.current.delete(item.id);
        await cancelNativeFolderSizeCalculation(jobId);
      }
    } catch {
      if (folderSizeJobsRef.current.get(item.id) !== jobId) return;
      folderSizeJobsRef.current.delete(item.id);
      setFolderSizeStates(previous => ({ ...previous, [item.id]: { status: 'error' } }));
    }
  };
  const loadFolderChildCounts = async (item: FileItem) => {
    if (!tooltipsEnabled || !item.path) return;
    const cached = folderChildCountsRef.current[item.id];
    if (cached?.status === 'loading' || (cached?.status === 'done' && Date.now() - cached.checkedAt < 30_000)) return;
    const jobId = createScanJobId();
    folderChildCountJobsRef.current.set(item.id, jobId);
    const loading: FolderChildCountState = { status: 'loading' };
    folderChildCountsRef.current = { ...folderChildCountsRef.current, [item.id]: loading };
    setFolderChildCounts(previous => ({ ...previous, [item.id]: loading }));
    let nextState: FolderChildCountState | null = null;
    try {
      const summary = await loadFolderContentSummary(item, { jobId });
      if (folderChildCountJobsRef.current.get(item.id) === jobId && hoveredFolderItemsRef.current.has(item.id)) {
        nextState = { status: 'done', summary, checkedAt: summary.scannedAt };
      }
    } catch {
      if (folderChildCountJobsRef.current.get(item.id) === jobId && hoveredFolderItemsRef.current.has(item.id)) {
        nextState = { status: 'error' };
      }
    }
    if (folderChildCountJobsRef.current.get(item.id) === jobId) {
      folderChildCountJobsRef.current.delete(item.id);
    }
    if (!nextState) return;
    folderChildCountsRef.current = { ...folderChildCountsRef.current, [item.id]: nextState };
    setFolderChildCounts(previous => ({ ...previous, [item.id]: nextState }));
  };
  const handleFolderTooltipOpen = (item: FileItem) => {
    if (!tooltipsEnabled || !item.isFolder || item.recycleBinId || isRecycleBin || isPortablePath(item.path)) return;
    for (const activeId of Array.from(hoveredFolderItemsRef.current.keys())) {
      if (activeId !== item.id) cancelFolderHoverScan(activeId);
    }
    folderItemPathsRef.current.set(item.id, item.path);
    hoveredFolderItemsRef.current.set(item.id, item);
    void loadFolderChildCounts(item);
    void startFolderSizeOnHover(item);
  };
  const handleFolderTooltipClose = (item: FileItem) => {
    cancelFolderHoverScan(item.id);
  };
  useEffect(() => {
    cancelAllHoverFolderScans();
  }, [tab.currentPath]);
  useEffect(() => () => {
    for (const jobId of folderSizeJobsRef.current.values()) void cancelNativeFolderSizeCalculation(jobId);
    for (const jobId of folderChildCountJobsRef.current.values()) void cancelNativeFolderSizeCalculation(jobId);
    hoveredFolderItemsRef.current.clear();
    folderSizeJobsRef.current.clear();
    manualFolderSizeJobsRef.current.clear();
    folderChildCountJobsRef.current.clear();
    folderItemPathsRef.current.clear();
  }, []);
  useEffect(() => {
    if (availableDriveLetters.size === 0) return;
    const removedIds: string[] = [];
    for (const [itemId, itemPath] of folderItemPathsRef.current.entries()) {
      if (!isPathOnUnavailableDrive(itemPath, availableDriveLetters)) continue;
      removedIds.push(itemId);
      hoveredFolderItemsRef.current.delete(itemId);
      const sizeJobId = folderSizeJobsRef.current.get(itemId);
      if (sizeJobId) {
        folderSizeJobsRef.current.delete(itemId);
        manualFolderSizeJobsRef.current.delete(sizeJobId);
        void cancelNativeFolderSizeCalculation(sizeJobId);
      }
      const countJobId = folderChildCountJobsRef.current.get(itemId);
      if (countJobId) {
        folderChildCountJobsRef.current.delete(itemId);
        void cancelNativeFolderSizeCalculation(countJobId);
      }
      folderItemPathsRef.current.delete(itemId);
      delete folderChildCountsRef.current[itemId];
    }
    if (removedIds.length === 0) return;
    const removedSet = new Set(removedIds);
    setFolderSizeStates(previous => {
      if (!Object.keys(previous).some(id => removedSet.has(id))) return previous;
      return Object.fromEntries(Object.entries(previous).filter(([id]) => !removedSet.has(id)));
    });
    setFolderChildCounts(previous => {
      if (!Object.keys(previous).some(id => removedSet.has(id))) return previous;
      return Object.fromEntries(Object.entries(previous).filter(([id]) => !removedSet.has(id)));
    });
  }, [availableDriveLetters]);
  useEffect(() => {
    if (autoFolderSizeEnabled && tooltipsEnabled) return;
    const cancelledManualItemIds = new Set<string>();
    for (const [itemId, jobId] of folderSizeJobsRef.current.entries()) {
      if (manualFolderSizeJobsRef.current.has(jobId)) {
        cancelledManualItemIds.add(itemId);
        continue;
      }
      folderSizeJobsRef.current.delete(itemId);
      void cancelNativeFolderSizeCalculation(jobId);
    }
    if (!tooltipsEnabled) {
      for (const jobId of folderChildCountJobsRef.current.values()) void cancelNativeFolderSizeCalculation(jobId);
      folderChildCountJobsRef.current.clear();
    }
    hoveredFolderItemsRef.current.clear();
    setFolderSizeStates(previous => Object.fromEntries(
      Object.entries(previous).filter(([id, state]) => state.status === 'done' || cancelledManualItemIds.has(id)),
    ));
  }, [autoFolderSizeEnabled, tooltipsEnabled]);
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<{ jobId: string; size: number; entriesScanned: number }>('folder-size-calculation-progress', event => {
      const itemId = [...folderSizeJobsRef.current.entries()].find(([, activeJobId]) => activeJobId === event.payload.jobId)?.[0];
      if (!itemId) return;
      setFolderSizeStates(previous => ({
        ...previous,
        [itemId]: {
          status: 'loading',
          size: event.payload.size,
          entriesScanned: event.payload.entriesScanned,
        },
      }));
    }).then(stopListening => {
      if (cancelled) stopListening();
      else unlisten = stopListening;
    });
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<{ jobId: string; size?: number; complete?: boolean; error?: string }>('folder-size-calculation-finished', event => {
      const { jobId, size, complete, error } = event.payload;
      manualFolderSizeJobsRef.current.delete(jobId);
      const itemId = [...folderSizeJobsRef.current.entries()].find(([, activeJobId]) => activeJobId === jobId)?.[0];
      if (!itemId) return;
      folderSizeJobsRef.current.delete(itemId);
      setFolderSizeStates(previous => ({
        ...previous,
        [itemId]: error ? { status: 'error' } : { status: 'done', size: size ?? 0, complete: complete !== false },
      }));
    }).then(stopListening => {
      if (cancelled) stopListening();
      else unlisten = stopListening;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const detailsTableMinimumWidth = styleLocked
    ? visibleFileColumns.reduce((total, column) => total + (column === 'name' ? columnWidths.name ?? MIN_NAME_COLUMN_WIDTH : columnWidths[column]), 0)
      + Math.max(0, visibleFileColumns.length - 1) * 8 + 18 + viewportScrollbarWidth + LISTER_HORIZONTAL_GUTTER * 2
    : 0;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measureScrollbar = () => setViewportScrollbarWidth(Math.max(0, viewport.offsetWidth - viewport.clientWidth));
    measureScrollbar();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureScrollbar);
    observer?.observe(viewport);
    return () => observer?.disconnect();
  }, [files.length, effectiveViewMode]);

  useLayoutEffect(() => {
    if (!tab.focusedId || !tab.selectedIds.includes(tab.focusedId)) {
      lastScrolledFocusedIdRef.current = null;
      return;
    }
    if (lastScrolledFocusedIdRef.current === tab.focusedId) return;
    const viewport = viewportRef.current;
    if (virtualizeFiles && viewport) {
      const offset = focusedVirtualOffset.get(tab.focusedId);
      if (offset !== undefined && (offset < viewport.scrollTop || offset + rowStride > viewport.scrollTop + viewport.clientHeight)) {
        lastScrolledFocusedIdRef.current = tab.focusedId;
        viewport.scrollTop = Math.max(0, offset - Math.max(0, (viewport.clientHeight - rowStride) / 2));
        return;
      }
    }
    const focusedItem = [...(viewport?.querySelectorAll<HTMLElement>('[data-file-item][data-file-id]') ?? [])]
      .find(element => element.dataset.fileId === tab.focusedId);
    if (focusedItem && viewport) {
      const itemTop = focusedItem.offsetTop;
      const itemHeight = focusedItem.offsetHeight;
      if (itemTop < viewport.scrollTop) {
        viewport.scrollTop = itemTop;
      } else if (itemTop + itemHeight > viewport.scrollTop + viewport.clientHeight) {
        viewport.scrollTop = itemTop + itemHeight - viewport.clientHeight;
      }
      if (effectiveViewMode === 'compact') {
        const viewportBounds = viewport.getBoundingClientRect();
        const itemBounds = focusedItem.getBoundingClientRect();
        if (itemBounds.left < viewportBounds.left) {
          viewport.scrollLeft -= viewportBounds.left - itemBounds.left;
        } else if (itemBounds.right > viewportBounds.right) {
          viewport.scrollLeft += itemBounds.right - viewportBounds.right;
        }
      }
      lastScrolledFocusedIdRef.current = tab.focusedId;
    }
  }, [effectiveViewMode, files, tab.focusedId, tab.selectedIds, virtualizeFiles, focusedVirtualOffset, rowStride, viewportWindow.top, viewportWindow.height, collapsedGroups]);

  useEffect(() => {
    if (horizontalScrollContainerRef.current) {
      horizontalScrollContainerRef.current.scrollLeft = 0;
    }
  }, [tab.currentPath, tab.id]);

  useEffect(() => {
    setPathInput(tab.currentPath);
  }, [tab.currentPath]);

  useEffect(() => {
    if (!recentFoldersMenuPosition) return;
    const dismiss = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (
        recentFoldersMenuRef.current?.contains(target)
        || recentFoldersButtonRef.current?.contains(target)
      )) return;
      setRecentFoldersMenuPosition(null);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRecentFoldersMenuPosition(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismissOnEscape, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismissOnEscape, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [recentFoldersMenuPosition]);

  useEffect(() => {
    if (!statusCountMenuPosition) return;
    const dismiss = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (
        statusCountMenuRef.current?.contains(target)
        || statusCountButtonRef.current?.contains(target)
      )) return;
      setStatusCountMenuPosition(null);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStatusCountMenuPosition(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismissOnEscape, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismissOnEscape, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [statusCountMenuPosition]);

  useEffect(() => {
    const input = pathInputRef.current;
    if (!input) return;
    const navigateToClipboardAddress = (event: Event) => {
      const path = (event as CustomEvent<string>).detail?.trim();
      if (!path) return;
      setPathInput(path);
      setIsEditingPath(false);
      onNavigate(path);
    };
    input.addEventListener('cyberfiles-paste-and-go', navigateToClipboardAddress);
    return () => input.removeEventListener('cyberfiles-paste-and-go', navigateToClipboardAddress);
  }, [onNavigate, isEditingPath]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${COLLAPSED_SYSTEM_HOME_SECTIONS_KEY}_${paneId}`, JSON.stringify(collapsedSystemHomeSections));
    } catch {
      // Section state remains available for the current session if storage is unavailable.
    }
  }, [collapsedSystemHomeSections, paneId]);

  useEffect(() => {
    if (lastColumnPreferencesRevision.current === columnPreferencesRevision) return;
    lastColumnPreferencesRevision.current = columnPreferencesRevision;
    setColumnLayout(columnPreferences.layout);
    setColumnWidths(columnPreferences.widths);
  }, [columnPreferencesRevision, paneId, columnPreferences]);

  useEffect(() => {
    /* A drag rewrites the widths on every frame; persisting and reporting them is deferred until the
       pointer is released, so a resize does not hammer local storage or the workspace state. */
    if (resizingColumn) return;
    if (columnWidthsSaveTimeoutRef.current !== null) window.clearTimeout(columnWidthsSaveTimeoutRef.current);
    columnWidthsSaveTimeoutRef.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(`${FILE_COLUMN_WIDTHS_STORAGE_KEY}_${paneId}`, JSON.stringify(columnWidths));
      } catch {
        // Column widths remain available for the current session if storage is unavailable.
      }
      onColumnPreferencesChange(paneId, { layout: columnLayout, widths: columnWidths });
      columnWidthsSaveTimeoutRef.current = null;
    }, 180);
    return () => {
      if (columnWidthsSaveTimeoutRef.current !== null) window.clearTimeout(columnWidthsSaveTimeoutRef.current);
      columnWidthsSaveTimeoutRef.current = null;
    };
  }, [columnWidths, columnLayout, onColumnPreferencesChange, paneId, resizingColumn]);

  useEffect(() => {
    if (resizingColumn) return;
    try {
      window.localStorage.setItem(`${FILE_COLUMN_LAYOUT_STORAGE_KEY}_${paneId}`, JSON.stringify(columnLayout));
    } catch {
      // Column layout remains available for the current session if storage is unavailable.
    }
    const preferences = { layout: columnLayout, widths: columnWidths };
    const serialized = JSON.stringify(preferences);
    if (lastReportedColumnPreferences.current !== serialized) {
      lastReportedColumnPreferences.current = serialized;
      onColumnPreferencesChange(paneId, preferences);
    }
  }, [columnLayout, columnWidths, onColumnPreferencesChange, paneId, resizingColumn]);

  useEffect(() => {
    if (!columnMenuPosition) return;
    const dismissMenu = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-file-column-menu]')) return;
      setColumnMenuPosition(null);
    };
    const dismissMenuOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setColumnMenuPosition(null);
    };
    document.addEventListener('pointerdown', dismissMenu);
    document.addEventListener('keydown', dismissMenuOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissMenu);
      document.removeEventListener('keydown', dismissMenuOnEscape);
    };
  }, [columnMenuPosition]);

  useEffect(() => {
    if (previousPathRef.current !== tab.currentPath) {
      previousPathRef.current = tab.currentPath;
    }
    if (!styleLocked) setColumnWidths(DEFAULT_FILE_COLUMN_WIDTHS);
  }, [tab.currentPath, styleLocked]);

  useEffect(() => {
    if (!styleLocked) setColumnLayout(DEFAULT_FILE_COLUMN_LAYOUT);
  }, [styleLocked]);

  const startColumnResize = (column: ResizableColumn, event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const measuredNameWidth = event.currentTarget.parentElement?.clientWidth ?? MIN_NAME_COLUMN_WIDTH;
    const dragWidths = column === 'name' && columnWidths.name === null
      ? { ...columnWidths, name: measuredNameWidth }
      : columnWidths;
    columnResizeDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      latestClientX: event.clientX,
      column,
      widths: dragWidths,
    };
    setResizingColumn(column);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resizedWidthsFor = (drag: ColumnResizeDrag, clientX: number) =>
    resizeFileColumns(drag.widths, drag.column, clientX - drag.startX);

  /* The column follows the pointer while it is dragged: each animation frame commits the new width,
     so the header, the rows and the cell contents resize together instead of jumping on pointer up.
     Preferences are persisted only once the drag ends, see the save effects below. */
  const moveColumnResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = columnResizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.latestClientX = event.clientX;
    if (columnResizeFrameRef.current !== null) return;
    columnResizeFrameRef.current = window.requestAnimationFrame(() => {
      columnResizeFrameRef.current = null;
      if (columnResizeDragRef.current !== drag) return;
      setColumnWidths(resizedWidthsFor(drag, drag.latestClientX));
    });
  };

  const finishColumnResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = columnResizeDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    /* A cancelled or lost capture reports no usable position, so it keeps the last pointer move. */
    if (event.type === 'pointerup') drag.latestClientX = event.clientX;
    if (columnResizeFrameRef.current !== null) {
      window.cancelAnimationFrame(columnResizeFrameRef.current);
      columnResizeFrameRef.current = null;
    }
    setColumnWidths(resizedWidthsFor(drag, drag.latestClientX));
    columnResizeDragRef.current = null;
    setResizingColumn(null);
  };

  const autoFitColumn = (column: ResizableColumn) => {
    const headerContent = columnHeadersRef.current?.querySelector<HTMLElement>(`[data-file-column-header="${column}"]`);
    const cells = viewportRef.current?.querySelectorAll<HTMLElement>(`[data-file-column-content="${column}"]`) ?? [];
    const headerWidth = headerContent ? headerContent.scrollWidth + 28 : 0;
    const widestCell = [...cells].reduce((widest, cell) => {
      const hasColorLabel = column === 'name' && Boolean(cell.parentElement?.querySelector('[data-file-name-decoration="color-label"]'));
      const cellPadding = column === 'name' ? 28 + (hasColorLabel ? 16 : 0) : 4;
      return Math.max(widest, cell.scrollWidth + cellPadding);
    }, 0);
    const fittedWidth = Math.max(headerWidth, widestCell);

    setColumnWidths(previous => {
      const currentWidth = column === 'name'
        ? previous.name ?? MIN_NAME_COLUMN_WIDTH
        : previous[column];
      return resizeFileColumns(previous, column, fittedWidth - currentWidth);
    });
  };

  const resizeHandle = (column: ResizableColumn, label: string) => (
    <Tooltip label={t.pane.resizeColumn.replace('{column}', label)} placement="bottom">
      <button
        type="button"
        role="separator"
        aria-orientation="vertical"
        aria-label={t.pane.resizeColumn.replace('{column}', label)}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => {
          event.preventDefault();
          event.stopPropagation();
          autoFitColumn(column);
        }}
        onPointerDown={event => startColumnResize(column, event)}
        onPointerMove={moveColumnResize}
        onPointerUp={finishColumnResize}
        onPointerCancel={finishColumnResize}
        onLostPointerCapture={finishColumnResize}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          event.stopPropagation();
          setColumnWidths(previous => {
            const measuredNameWidth = event.currentTarget.parentElement?.clientWidth ?? MIN_NAME_COLUMN_WIDTH;
            const widths = column === 'name' && previous.name === null ? { ...previous, name: measuredNameWidth } : previous;
            return resizeFileColumns(widths, column, event.key === 'ArrowRight' ? 10 : -10);
          });
        }}
        className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none outline-none"
      />
    </Tooltip>
  );

  const openColumnMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 200;
    const menuHeight = 52 + FILE_COLUMNS.length * 34;
    setColumnMenuPosition({
      left: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      top: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
    });
  };

  const toggleFileColumn = (column: FileColumn) => {
    setColumnLayout(previous => {
      const visible = previous.visible.includes(column)
        ? previous.visible.filter(current => current !== column)
        : [...previous.visible, column];
      return { ...previous, visible: visible.length > 0 ? visible : ['name'] };
    });
  };

  const reorderFileColumns = (source: FileColumn, target: FileColumn) => {
    if (source === target) return;
    setColumnLayout(previous => {
      const order = [...previous.order];
      const sourceIndex = order.indexOf(source);
      const targetIndex = order.indexOf(target);
      if (sourceIndex < 0 || targetIndex < 0) return previous;
      order.splice(sourceIndex, 1);
      order.splice(targetIndex, 0, source);
      return { ...previous, order };
    });
  };

  const beginColumnPointerDrag = (column: FileColumn, event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest('[role="separator"]'))) return;
    columnPointerDragRef.current = {
      pointerId: event.pointerId,
      column,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      target: null,
    };
    setColumnDragActive(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveColumnPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = columnPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    drag.moved = true;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-file-column-id]')?.dataset.fileColumnId as FileColumn | undefined;
    drag.target = target && FILE_COLUMNS.includes(target) ? target : null;
    setColumnDropTarget(drag.target);
  };

  const finishColumnPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = columnPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      suppressColumnSortRef.current = true;
      if (drag.target) reorderFileColumns(drag.column, drag.target);
      window.setTimeout(() => { suppressColumnSortRef.current = false; }, 100);
    }
    columnPointerDragRef.current = null;
    setColumnDropTarget(null);
    setColumnDragActive(false);
  };

  useEffect(() => {
    if (isEditingPath && pathInputRef.current) {
      pathInputRef.current.focus();
      pathInputRef.current.select();
    }
  }, [isEditingPath]);

  useEffect(() => {
    if (!renameRequest || renameRequest.paneId !== paneId) return;
    const item = files.find(candidate => candidate.id === renameRequest.itemId);
    onRenameRequestHandled(renameRequest.requestId);
    if (!item || item.recycleBinId) return;
    beginLocalRename(item);
  }, [files, onRenameRequestHandled, paneId, renameRequest]);

  useEffect(() => {
    const input = renameInputRef.current;
    if (!editingItemId || !input) return;
    input.focus();
    // Select base name without extension
    const dotIndex = input.value.lastIndexOf('.');
    if (dotIndex > 0) {
      input.setSelectionRange(0, dotIndex);
    } else {
      input.select();
    }
  }, [editingItemId]);

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsEditingPath(false);
    if (pathInput.trim() && pathInput !== tab.currentPath) {
      onNavigate(pathInput.trim());
    }
  };

  const handleAddressBarContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isRecycleBin || isRecentLocation) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if ((e.target as HTMLElement).closest('input, textarea')) return;

    e.preventDefault();
    e.stopPropagation();

    if (isEditingPath) {
      const input = pathInputRef.current;
      if (input) {
        input.focus();
        input.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: e.clientX,
          clientY: e.clientY,
        }));
      }
      return;
    }

    flushSync(() => {
      setPathInput(isSystemHome || isNetworkLocation ? '' : tab.currentPath);
      setIsEditingPath(true);
    });

    const input = pathInputRef.current;
    if (input) {
      input.focus();
      input.select();
      input.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: e.clientX,
        clientY: e.clientY,
      }));
    }
  };

  const toggleRecentFoldersMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setBreadcrumbMenuPosition(null);
    if (recentFoldersMenuPosition) {
      setRecentFoldersMenuPosition(null);
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 16);
    setRecentFoldersMenuPosition({
      left: Math.max(8, Math.min(bounds.right - width, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 320)),
      width,
    });
  };

  const handleRenameSubmit = (itemId: string, originalName: string) => {
    if (renameCommitItemRef.current !== itemId) return;
    renameCommitItemRef.current = null;
    const nextName = renameDraftRef.current.trim();
    if (nextName && nextName !== originalName) {
      onInlineRename(itemId, nextName, paneId);
    }
    setEditingItemId(null);
  };

  const renderInlineRenameInput = (item: FileItem, formClassName: string, inputAlignment = 'text-left') => (
    <form
      onSubmit={event => { event.preventDefault(); handleRenameSubmit(item.id, item.name); }}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      className={`${formClassName} flex items-center`}
    >
      <input
        ref={renameInputRef}
        type="text"
        aria-label={t.toolbar.rename}
        defaultValue={item.name}
        /* onInput rather than onChange: it is the raw DOM event, so the draft is captured even
           when React decides the controlled value did not change. */
        onInput={event => { renameDraftRef.current = event.currentTarget.value; }}
        onBlur={() => handleRenameSubmit(item.id, item.name)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            renameCommitItemRef.current = null;
            renameDraftRef.current = item.name;
            setEditingItemId(null);
          }
        }}
        /* As tall as the row: the field is the row while it is open, not a small box inside it.
           `py-0` plus `leading-none` keeps the text from pushing the box past the row. */
        className={`h-[calc(26px*var(--lister-text-scale,1))] w-full min-w-0 select-text rounded border border-cyan-400 bg-neutral-950 px-1.5 py-0 text-[calc(12.5px*var(--lister-text-scale,1))] leading-none text-neutral-100 outline-none ${inputAlignment}`}
      />
    </form>
  );

  const getDisplayFileIcon = (item: FileItem, size: 'small' | 'large' = 'small', largeGlyphScale = 2) => {
    if (item.isFolder) {
      const customConfig = getCustomFolderIcon(item.path, customFolderIcons ?? {});
      if (customConfig) {
        return <FolderIconRenderer config={customConfig} size={size === 'large' ? 'large' : 'small'} />;
      }
    }
    const nativeIcon = !item.isFolder && nativeFileIconState.scope === nativeFileIconScope
      ? nativeFileIconState.byItemId[item.id]
      : undefined;
    if (nativeIcon) {
      return (
        <img
          src={nativeIcon}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${size === 'large' ? 'h-8 w-8' : 'h-4 w-4'} flex-shrink-0 object-contain`}
        />
      );
    }
    const fallback = fileTypeGlyph(item.type, item.isFolder);
    return size === 'large' ? <span className="inline-block" style={{ transform: `scale(${largeGlyphScale})` }}>{fallback}</span> : fallback;
  };

  const renderFolderStatusBadge = (item: FileItem) => {
    if (!item.isFolder) return null;
    const customConfig = getCustomFolderIcon(item.path, customFolderIcons ?? {});
    const hasCustomBadge = Boolean(customConfig?.badge && customConfig.badge.type !== 'none');
    const isExplorerException = isExplorerExceptionItem(item);
    if (!hasCustomBadge && !isExplorerException) return null;
    return (
      <span className="inline-flex flex-shrink-0 items-center gap-1">
        {hasCustomBadge && customConfig?.badge && (
          <FolderStatusBadge badge={customConfig.badge} className="flex-shrink-0" />
        )}
        {isExplorerException && (
          <Tooltip label={t.pane.explorerExceptionBadgeTooltip} placement="top" boundary=".cyberfiles-file-viewport">
            <span
              data-explorer-exception-badge="true"
              className="inline-flex flex-shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-950/35 px-1.5 py-0.5 text-[9px] font-medium text-amber-300"
            >
              <ExternalLink className="h-2.5 w-2.5" />
              <span>{t.pane.explorerExceptionBadge}</span>
            </span>
          </Tooltip>
        )}
      </span>
    );
  };

  // Breadcrumbs generator for Windows, portable, and UNC paths
  const breadcrumbSegments = React.useMemo(() => {
    if (!tab.currentPath || isSystemHome || isNetworkLocation || isRecycleBin || isRecentLocation) return [];
    const normalized = normalizeWindowsPath(tab.currentPath);
    if (isPortablePath(normalized)) {
      const parts = getPortablePathSegments(normalized);
      const result: { label: string; fullPath: string }[] = [];
      let accumulated = '';
      parts.forEach((seg, idx) => {
        accumulated = idx === 0 ? `${PORTABLE_PATH_PREFIX}${seg}` : `${accumulated}\\${seg}`;
        result.push({ label: seg, fullPath: accumulated });
      });
      return result;
    }
    if (isUncPath(normalized)) {
      const parts = normalized.slice(2).split('\\').filter(Boolean);
      const result: { label: string; fullPath: string }[] = [];
      let accumulated = '';
      parts.forEach((seg, idx) => {
        if (idx === 0) {
          accumulated = `\\\\${seg}`;
          result.push({ label: `\\\\${seg}`, fullPath: accumulated });
        } else {
          accumulated = `${accumulated}\\${seg}`;
          result.push({ label: seg, fullPath: accumulated });
        }
      });
      return result;
    }

    const raw = tab.currentPath.replace(/\/+$/, '').replace(/\\+$/, '');
    const segments = raw.split(/\\|\//);
    const result: { label: string; fullPath: string }[] = [];
    
    let accumulated = '';
    segments.forEach((seg, idx) => {
      if (idx === 0) {
        accumulated = seg.includes(':') ? `${seg}\\` : seg;
        const drive = drives.find(candidate => candidate.letter.toLowerCase() === seg.toLowerCase());
        const label = drive?.label && drive.label.toLowerCase() !== seg.toLowerCase()
          ? `${drive.label} (${seg})`
          : seg;
        result.push({ label, fullPath: accumulated });
      } else {
        accumulated = `${accumulated.replace(/\\+$/, '')}\\${seg}`;
        result.push({ label: seg, fullPath: accumulated });
      }
    });
    return result;
  }, [tab.currentPath, isSystemHome, isNetworkLocation, isRecycleBin, isRecentLocation, drives]);
  const visibleBreadcrumbStart = Math.min(firstVisibleBreadcrumb, Math.max(0, breadcrumbSegments.length - 1));

  useLayoutEffect(() => {
    if (isEditingPath || isSystemHome || isNetworkLocation || isRecycleBin || isRecentLocation) return;
    const viewport = breadcrumbViewportRef.current;
    const measure = breadcrumbMeasureRef.current;
    if (!viewport || !measure) return;
    const update = () => {
      const widths = Array.from(measure.children, child => child.getBoundingClientRect().width);
      const available = viewport.clientWidth;
      const gap = parseFloat(window.getComputedStyle(viewport).columnGap) || 0;
      const leafIndex = widths.length - 1;
      /* Mirrors the rendered markup exactly: an optional "…" button, then one separator before
         every segment. The old calculation charged a 24px home button, a 24px "…" and a 16px
         chevron on both sides of it, so in a narrow pane the fixed pieces alone could exceed the
         bar and the last segment was left with a couple of pixels, hence the single letter. */
      const requiredWidth = (start: number) => {
        const pieces: number[] = [];
        if (start > 0) pieces.push(BREADCRUMB_MORE_WIDTH, BREADCRUMB_SEPARATOR_WIDTH);
        for (let index = start; index <= leafIndex; index++) {
          if (index > start) pieces.push(BREADCRUMB_SEPARATOR_WIDTH);
          pieces.push(widths[index]);
        }
        return pieces.reduce((total, width) => total + width, 0) + Math.max(0, pieces.length - 1) * gap;
      };
      let start = 0;
      while (start < leafIndex && requiredWidth(start) > available) start++;
      setFirstVisibleBreadcrumb(previous => previous === start ? previous : start);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(viewport);
    observer?.observe(measure);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [breadcrumbSegments, isEditingPath, isSystemHome, isNetworkLocation, isRecycleBin, isRecentLocation]);

  useEffect(() => setBreadcrumbMenuPosition(null), [tab.currentPath, firstVisibleBreadcrumb]);

  useEffect(() => {
    if (!breadcrumbMenuPosition) return;
    breadcrumbMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const dismiss = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && (breadcrumbMenuRef.current?.contains(target) || breadcrumbMenuButtonRef.current?.contains(target))) return;
      setBreadcrumbMenuPosition(null);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Tab') setBreadcrumbMenuPosition(null);
      if (event.key === 'Escape') {
        setBreadcrumbMenuPosition(null);
        breadcrumbMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismissOnEscape, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismissOnEscape, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [breadcrumbMenuPosition]);

  // WebView2 can reject HTML drag data before it reaches a drop target. Internal
  // file moves therefore use pointer tracking and resolve destinations from the DOM.
  const beginFilePointerDrag = (event: React.PointerEvent<HTMLElement>, item: FileItem) => {
    if (event.button !== 0 || item.recycleBinId) return;
    const eventTarget = event.target;
    if (eventTarget instanceof Element && eventTarget.closest('button, input, textarea, select, [contenteditable="true"]')) return;
    const dragSourceElement = event.currentTarget;

    const idsToDrag = tab.selectedIds.includes(item.id) ? tab.selectedIds : [item.id];
    const selectedIdSet = new Set(idsToDrag);
    const items = allFiles
      .filter(candidate => selectedIdSet.has(candidate.id))
      .map(candidate => ({ id: candidate.id, path: candidate.path, isFolder: candidate.isFolder }));
    const payload: FileDragPayload = {
      sourcePane: paneId,
      sourcePath: tab.currentPath,
      items: items.length > 0 ? items : [{ id: item.id, path: item.path, isFolder: item.isFolder }],
    };
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let handedOffToNative = false;
    let highlightedTarget: HTMLElement | null = null;
    let hoveredTabKey: string | null = null;
    let tabActivationTimer: number | null = null;
    let dragGhost: HTMLDivElement | null = null;
    let lastClientX = startX;
    let lastClientY = startY;
    let requestedOperation: FileDropOperation = event.ctrlKey ? 'copy' : 'move';
    const captureTarget = viewportRef.current;

    const createDragGhost = () => {
      if (dragGhost) return dragGhost;
      const ghost = document.createElement('div');
      ghost.className = 'cyberfiles-file-drag-ghost';
      ghost.setAttribute('aria-hidden', 'true');

      const summary = document.createElement('div');
      summary.className = 'cyberfiles-file-drag-ghost-summary';
      const renderedIcon = dragSourceElement.querySelector<HTMLElement>('svg, img')?.cloneNode(true);
      const icon = renderedIcon instanceof HTMLElement || renderedIcon instanceof SVGElement
        ? renderedIcon
        : document.createElement('span');
      icon.classList.add('cyberfiles-file-drag-ghost-icon');
      if (icon instanceof HTMLSpanElement) icon.textContent = item.isFolder ? '📁' : '📄';
      const name = document.createElement('span');
      name.className = 'cyberfiles-file-drag-ghost-name';
      name.textContent = item.name;
      summary.append(icon, name);
      if (payload.items.length > 1) {
        const count = document.createElement('span');
        count.className = 'cyberfiles-file-drag-ghost-count';
        count.textContent = String(payload.items.length);
        summary.append(count);
      }

      const action = document.createElement('div');
      action.className = 'cyberfiles-file-drag-ghost-action';
      ghost.append(summary, action);
      document.body.append(ghost);
      dragGhost = ghost;
      return ghost;
    };
    const updateDragGhost = (clientX: number, clientY: number, target: { element: HTMLElement | null; destinationPath: string | null; navigation?: unknown } | null, operation: FileDropOperation) => {
      const ghost = createDragGhost();
      const isNavigation = Boolean(target && target.navigation);
      ghost.dataset.allowed = target && target.element ? 'true' : 'false';
      ghost.dataset.operation = operation;
      const action = ghost.querySelector<HTMLElement>('.cyberfiles-file-drag-ghost-action');
      if (action) {
        action.textContent = target && target.destinationPath
          ? isNavigation
            ? t.pane.dragGoToFolder.replace('{target}', target.destinationPath)
            : target.destinationPath === RECYCLE_BIN_PATH
              ? t.pane.dragSendToRecycleBin
              : (operation === 'copy' ? t.pane.dragCopyTo : t.pane.dragMoveTo).replace('{target}', target.destinationPath)
          : t.pane.dragNotAllowed;
      }
      const maxLeft = Math.max(8, window.innerWidth - ghost.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - ghost.offsetHeight - 8);
      ghost.style.left = `${Math.min(clientX + 18, maxLeft)}px`;
      ghost.style.top = `${Math.min(clientY + 20, maxTop)}px`;
      const allowedTarget = Boolean(target && target.element);
      document.body.classList.toggle('cyberfiles-file-pointer-drag-invalid', !allowedTarget);
      document.body.classList.toggle('cyberfiles-file-pointer-drag-copy', allowedTarget && !isNavigation && operation === 'copy');
      document.body.classList.toggle('cyberfiles-file-pointer-drag-move', allowedTarget && !isNavigation && operation === 'move');
    };

    const clearTabActivationTimer = () => {
      if (tabActivationTimer !== null) window.clearTimeout(tabActivationTimer);
      tabActivationTimer = null;
      hoveredTabKey = null;
    };
    const setHighlightedTarget = (target: HTMLElement | null) => {
      if (highlightedTarget === target) return;
      highlightedTarget?.classList.remove('cyberfiles-file-drop-target');
      highlightedTarget = target;
      highlightedTarget?.classList.add('cyberfiles-file-drop-target');
    };
    /* Dropping on the address bar means "take me where this lives", not
       "copy it here", so it is resolved before the folder destinations and
       never reports a copy or move target. A breadcrumb segment inside the bar
       is an explicit folder destination and keeps its copy or move behaviour:
       only the empty part of the bar navigates. */
    const resolveAddressBarDrop = (hit: Element | null) => {
      const bar = hit instanceof Element ? hit.closest<HTMLElement>('[data-address-bar-drop]') : null;
      if (!bar) return null;
      const explicit = hit instanceof Element
        ? hit.closest<HTMLElement>('[data-file-drop-path], [data-file-drop-raw-path]')
        : null;
      /* The pane wrapper carries a drop path too and sits above the bar, so it
         only counts when it is nested inside the bar (a breadcrumb segment). */
      if (explicit && bar.contains(explicit)) return null;
      const plan = planAddressBarDrop(
        payload.items.map(item => ({ path: item.path, isFolder: item.isFolder })),
      );
      return plan.kind === 'navigate'
        ? { element: bar, destinationPath: plan.destinationPath, navigation: plan }
        : { element: null, destinationPath: null, navigation: plan };
    };
    const resolveDropTarget = (clientX: number, clientY: number, operation: FileDropOperation) => {
      const hit = document.elementFromPoint(clientX, clientY);
      const addressTarget = resolveAddressBarDrop(hit);
      if (addressTarget) return addressTarget;
      /* The Recycle Bin row is a virtual location without a real path, so it carries its own
         marker attribute and is resolved before the folder-based drop destinations. */
      const recycleTarget = hit instanceof Element ? hit.closest<HTMLElement>('[data-file-drop-recycle-bin]') : null;
      if (recycleTarget) {
        const canRecycle = payload.items.every(item =>
          !isPortableDeviceRoot(item.path) && !/^[a-zA-Z]:\\$/i.test(item.path));
        return canRecycle ? { element: recycleTarget, destinationPath: RECYCLE_BIN_PATH, navigation: null } : null;
      }
      const element = hit instanceof Element ? hit.closest<HTMLElement>('[data-file-drop-path], [data-file-drop-raw-path]') : null;
      const destinationPath = element?.dataset.fileDropPath;
      if (!element || !destinationPath || !isValidDropDestinationPath(destinationPath)) return null;
      const normalizedDestination = normalizeWindowsPath(destinationPath).toLowerCase();
      if (operation === 'move' && normalizedDestination === normalizeWindowsPath(payload.sourcePath).toLowerCase()) return null;
      if (payload.items.some(source => source.isFolder && isSameOrDescendantPath(destinationPath, source.path))) return null;
      return { element, destinationPath, navigation: null };
    };
    const updateTabActivation = (target: HTMLElement | null) => {
      const tabKey = target?.dataset.fileDropTabId || null;
      if (!target || !tabKey || target.dataset.activeFolderTab === 'true' || !tabSizePreferences.dragHoverActivationEnabled) {
        clearTabActivationTimer();
        return;
      }
      if (hoveredTabKey === tabKey) return;
      clearTabActivationTimer();
      hoveredTabKey = tabKey;
      const tabTarget = target;
      tabActivationTimer = window.setTimeout(() => {
        tabActivationTimer = null;
        if (hoveredTabKey === tabKey && tabTarget.isConnected) tabTarget.click();
      }, tabSizePreferences.dragHoverActivationDelay);
    };
    const updatePointerTarget = (clientX: number, clientY: number, operation: FileDropOperation) => {
      const target = resolveDropTarget(clientX, clientY, operation);
      setHighlightedTarget(target?.element ?? null);
      updateTabActivation(target?.element ?? null);
      updateDragGhost(clientX, clientY, target, operation);
      return target;
    };
    const cleanup = () => {
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.removeEventListener('pointerup', finishPointerDrag, true);
      document.removeEventListener('pointercancel', cancelPointerDrag, true);
      document.removeEventListener('keydown', handleModifierChange, true);
      document.removeEventListener('keyup', handleModifierChange, true);
      document.documentElement.removeEventListener('mouseleave', handleDocumentMouseLeave, true);
      try {
        if (captureTarget?.hasPointerCapture(pointerId)) {
          captureTarget.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release errors when the capture target has detached.
      }
      clearTabActivationTimer();
      setHighlightedTarget(null);
      dragGhost?.remove();
      dragGhost = null;
      document.body.classList.remove(
        'cyberfiles-file-pointer-drag',
        'cyberfiles-file-pointer-drag-invalid',
        'cyberfiles-file-pointer-drag-copy',
        'cyberfiles-file-pointer-drag-move',
      );
    };
    const tryHandoffToNativeDrag = () => {
      if (handedOffToNative || !dragging || !isTauriDesktop() || !onStartOutboundDrag) return false;
      if (filterOutboundDraggablePaths(payload.items).length === 0) return false;
      handedOffToNative = true;
      cleanup();
      window.setTimeout(() => { suppressFileClickRef.current = false; }, 0);
      onStartOutboundDrag(payload.items, payload.sourcePane);
      return true;
    };
    const handleDocumentMouseLeave = (mouseEvent: MouseEvent) => {
      if (!dragging || handedOffToNative) return;
      if ((mouseEvent.buttons & 1) !== 1) return;
      tryHandoffToNativeDrag();
    };
    const handlePointerMove = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId || handedOffToNative) return;
      if (!dragging && Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY) < FILE_DRAG_START_DISTANCE) return;
      if (!dragging) {
        dragging = true;
        suppressFileClickRef.current = true;
        document.body.classList.add('cyberfiles-file-pointer-drag');
        try {
          captureTarget?.setPointerCapture(pointerId);
        } catch {
          // Non-fatal if browser blocks pointer capture for synthetic pointers.
        }
      }
      pointerEvent.preventDefault();
      lastClientX = pointerEvent.clientX;
      lastClientY = pointerEvent.clientY;
      if (
        lastClientX <= 1
        || lastClientY <= 1
        || lastClientX >= window.innerWidth - 2
        || lastClientY >= window.innerHeight - 2
      ) {
        if (tryHandoffToNativeDrag()) return;
      }
      requestedOperation = pointerEvent.ctrlKey ? 'copy' : 'move';
      updatePointerTarget(lastClientX, lastClientY, requestedOperation);
    };
    const finishPointerDrag = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId || handedOffToNative) return;
      requestedOperation = pointerEvent.ctrlKey ? 'copy' : 'move';
      const target = dragging ? updatePointerTarget(pointerEvent.clientX, pointerEvent.clientY, requestedOperation) : null;
      cleanup();
      if (!dragging) return;
      pointerEvent.preventDefault();
      pointerEvent.stopPropagation();
      window.setTimeout(() => { suppressFileClickRef.current = false; }, 0);
      if (target?.navigation) {
        onDropOnAddressBar(payload.items.map(item => ({ path: item.path, isFolder: item.isFolder })));
      } else if (target && target.destinationPath) {
        onDropFiles(payload.items, target.destinationPath, payload.sourcePane, requestedOperation);
      }
    };
    const cancelPointerDrag = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId || handedOffToNative) return;
      cleanup();
      suppressFileClickRef.current = false;
    };
    const handleModifierChange = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key !== 'Control' || !dragging || handedOffToNative) return;
      requestedOperation = keyboardEvent.ctrlKey ? 'copy' : 'move';
      updatePointerTarget(lastClientX, lastClientY, requestedOperation);
    };

    document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: false });
    document.addEventListener('pointerup', finishPointerDrag, { capture: true, passive: false });
    document.addEventListener('pointercancel', cancelPointerDrag, true);
    document.addEventListener('keydown', handleModifierChange, true);
    document.addEventListener('keyup', handleModifierChange, true);
    document.documentElement.addEventListener('mouseleave', handleDocumentMouseLeave, true);
  };

  // Selection ranges follow the full displayed order, including virtual rows.
  const selectRangeTo = (anchorId: string, targetId: string, additive = false) => {
    const anchorIndex = navigableFiles.findIndex(item => item.id === anchorId);
    const targetIndex = navigableFiles.findIndex(item => item.id === targetId);
    if (targetIndex < 0) return;
    const start = anchorIndex < 0 ? targetIndex : Math.min(anchorIndex, targetIndex);
    const end = anchorIndex < 0 ? targetIndex : Math.max(anchorIndex, targetIndex);
    const rangeIds = navigableFiles.slice(start, end + 1).map(item => item.id);
    const selectedIds = additive ? [...new Set([...tab.selectedIds, ...rangeIds])] : rangeIds;
    onSelectItems(selectedIds, false, false, true, targetId);
  };

  const currentSelectionAnchor = (fallbackId: string) => {
    const savedId = selectionAnchorsRef.current.get(selectionContext);
    if (savedId && selectedIdSet.has(savedId) && navigableIdSet.has(savedId)) return savedId;
    return tab.focusedId && navigableIdSet.has(tab.focusedId)
      ? tab.focusedId : tab.selectedIds.find(id => navigableIdSet.has(id)) ?? fallbackId;
  };

  // Selection logic
  const handleItemClick = (e: React.MouseEvent, item: FileItem, _index: number) => {
    if (suppressFileClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    viewportRef.current?.focus({ preventScroll: true });
    onActivate();
    clearPendingDeselection();
    if (!e.shiftKey) selectionAnchorsRef.current.set(selectionContext, item.id);

    // A second click completes the open gesture; keep the selection from its first click.
    if (e.detail > 1) return;

    if (e.detail === 1 && !e.ctrlKey && !e.metaKey && !e.shiftKey && tab.selectedIds.includes(item.id)) {
      /* A click on the label of a single selected row is Explorer's rename gesture. Anything
         else on the row keeps collapsing the selection. Both are deferred by the same 220ms
         window, which is what lets a double click open the item instead of renaming it. */
      const startRename = tab.selectedIds.length === 1
        && !item.recycleBinId
        && Boolean((e.target as Element | null)?.closest?.('[data-file-name]'));
      const selectedIds = [...tab.selectedIds];
      const currentPath = tab.currentPath;
      const tabId = tab.id;
      const timer = window.setTimeout(() => {
        pendingDeselectionRef.current = null;
        const currentTab = latestTabRef.current;
        const selectionUnchanged = currentTab.selectedIds.length === selectedIds.length
          && currentTab.selectedIds.every((id, selectedIndex) => id === selectedIds[selectedIndex]);
        if (currentTab.id === tabId && currentTab.currentPath === currentPath && selectionUnchanged) {
          if (startRename) beginLocalRename(item);
          else onSelectItems([item.id], false, false);
        }
      }, 220);
      pendingDeselectionRef.current = timer;
      return;
    }

    if (e.shiftKey) {
      const anchorId = currentSelectionAnchor(item.id);
      selectionAnchorsRef.current.set(selectionContext, anchorId);
      selectRangeTo(anchorId, item.id, e.ctrlKey || e.metaKey);
    } else {
      onSelectItems([item.id], e.ctrlKey || e.metaKey, false);
    }
  };

  const handleTypeAhead = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isActive || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || event.key.length !== 1) return;
    const target = event.target;
    /* Buttons are deliberately allowed through: after clicking the back arrow the focus stays
       on that button, and the next letter still belongs to the list, not to the button. */
    if (isTextEntryTarget(target)) return;
    if (!/[^\s]/u.test(event.key)) return;
    if (event.key === SHORTCUTS_GUIDE_KEY) return;
    /* Typing feeds the filter instead of jumping to a name. A search is a fresh action, so it
       also drops the selection: the row then shows the real filter field, which can be typed
       into without the row swapping states (and unmounting the caret) mid-word. */
    if (typingActivatesFilter) {
      event.preventDefault();
      event.stopPropagation();
      const nextQuery = pendingFilterRef.current + event.key;
      pendingFilterRef.current = nextQuery;
      if (tab.selectedIds.length > 0) onSelectItems([], false, false, true);
      pendingFilterFocusRef.current = true;
      onFilterChange(nextQuery);
      return;
    }
    if (files.length === 0) return;
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(language);
    const now = Date.now();
    const previous = typeAheadRef.current;
    const withinSequence = now - previous.at < 1000;
    const letter = normalize(event.key);
    const repeatedLetter = withinSequence && previous.query === letter;
    let query = withinSequence && !repeatedLetter ? previous.query + letter : letter;
    let start = repeatedLetter ? Math.max(0, files.findIndex(item => item.id === tab.focusedId) + 1) : 0;
    const findMatch = (prefix: string, from: number) => {
      for (let offset = 0; offset < files.length; offset += 1) {
        const item = files[(from + offset) % files.length];
        if (normalize(item.name).startsWith(prefix)) return item;
      }
      return undefined;
    };
    let match = findMatch(query, start);
    if (!match && query.length > 1) {
      query = letter;
      start = Math.max(0, files.findIndex(item => item.id === tab.focusedId) + 1);
      match = findMatch(query, start);
    }
    typeAheadRef.current = { query, at: now };
    if (!match) return;
    event.preventDefault();
    event.stopPropagation();
    const group = getGroupForItem(match);
    const collapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
    if (collapsedGroups[collapseKey]) setCollapsedGroups(previousGroups => ({ ...previousGroups, [collapseKey]: false }));
    lastScrolledFocusedIdRef.current = null;
    selectionAnchorsRef.current.set(selectionContext, match.id);
    onSelectItems([match.id], false, false, true, match.id);
  };

  const handleViewportKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (isTextEntryTarget(target)) return;
    /* An open popup menu owns the keyboard until it closes. */
    if (target instanceof HTMLElement && target.closest('[role="menu"]')) return;
    /* A focused button keeps Enter and Space for itself; every other key belongs to the list. */
    if (target instanceof HTMLElement && target.closest('button') && (event.key === 'Enter' || event.key === ' ')) return;
    /* Escape leaves the filter first and the selection second: both are a mode the keyboard
       has to be able to leave, and the filter is the one that hides rows. */
    if (event.key === 'Escape' && tab.filterQuery) {
      event.preventDefault();
      event.stopPropagation();
      onFilterChange('');
      return;
    }
    /* Escape leaves the selection mode, which is the keyboard twin of the bar's ✕. */
    if (event.key === 'Escape' && tab.selectedIds.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      onSelectItems([], false, false, true);
      return;
    }
    /* Shift+F10 / Menu key opens the item menu for the focused row, or the
       background menu when nothing is focused. The event is dispatched so the
       whole existing context-menu pipeline runs, and detail 0 marks it as
       keyboard-opened for the menu's initial focus. */
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      const targetId = tab.focusedId ?? tab.selectedIds[tab.selectedIds.length - 1];
      const row = targetId
        ? viewportRef.current?.querySelector<HTMLElement>(`[data-file-item][data-file-id="${CSS.escape(targetId)}"]`)
        : null;
      const anchor = row ?? viewportRef.current;
      if (!anchor) return;
      const bounds = anchor.getBoundingClientRect();
      anchor.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        detail: 0,
        button: 0,
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + bounds.height / 2,
      }));
      return;
    }
    /* Space selects or toggles the focused item, like Ctrl+Space in Explorer:
       it is a selection key, not a preview key (F3 owns the preview). Alt+Space
       still belongs to the window, and keys only belong to the active pane. */
    if (event.key === ' ' && !event.repeat && !event.altKey && !event.metaKey && isActive && navigableFiles.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      const targetId = tab.focusedId ?? tab.selectedIds[tab.selectedIds.length - 1];
      const targetItem = navigableFiles.find(candidate => candidate.id === targetId) ?? navigableFiles[0];
      if (!targetItem) return;
      if (tab.selectedIds.includes(targetItem.id)) {
        onSelectItems(tab.selectedIds.filter(id => id !== targetItem.id), false, false, true, targetItem.id);
      } else {
        onSelectItems([...tab.selectedIds, targetItem.id], false, false, true, targetItem.id);
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || !isActive || navigableFiles.length === 0) {
      handleTypeAhead(event);
      return;
    }
    const key = event.key;
    const grid = effectiveViewMode !== 'details';
    if (!['Home', 'End', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ...(grid ? ['ArrowLeft', 'ArrowRight'] : [])].includes(key)) {
      handleTypeAhead(event);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const focusedIndex = navigableFiles.findIndex(item => item.id === tab.focusedId);
    const currentIndex = focusedIndex >= 0 ? focusedIndex : navigableFiles.findIndex(item => selectedIdSet.has(item.id));
    const lastIndex = navigableFiles.length - 1;
    const pageRows = effectiveViewMode === 'compact'
      ? compactRowCount
      : Math.max(1, Math.floor((viewportRef.current?.clientHeight ?? 600) / rowStride));
    const compactVisibleColumns = Math.max(1, Math.floor((viewportRef.current?.clientWidth ?? 600) / 264));
    const pageStep = pageRows * (effectiveViewMode === 'compact' ? compactVisibleColumns : virtualColumns);
    let targetIndex = currentIndex < 0 ? 0 : currentIndex;
    if (key === 'Home') targetIndex = 0;
    else if (key === 'End') targetIndex = lastIndex;
    else if (key === 'ArrowDown') targetIndex = currentIndex < 0 ? 0 : Math.min(lastIndex, targetIndex + (effectiveViewMode === 'compact' ? 1 : grid ? virtualColumns : 1));
    else if (key === 'ArrowUp') targetIndex = currentIndex < 0 ? 0 : Math.max(0, targetIndex - (effectiveViewMode === 'compact' ? 1 : grid ? virtualColumns : 1));
    else if (key === 'ArrowRight') targetIndex = currentIndex < 0 ? 0 : Math.min(lastIndex, targetIndex + (effectiveViewMode === 'compact' ? compactRowCount : 1));
    else if (key === 'ArrowLeft') targetIndex = currentIndex < 0 ? 0 : Math.max(0, targetIndex - (effectiveViewMode === 'compact' ? compactRowCount : 1));
    else if (key === 'PageDown') targetIndex = currentIndex < 0 ? 0 : Math.min(lastIndex, targetIndex + pageStep);
    else if (key === 'PageUp') targetIndex = currentIndex < 0 ? 0 : Math.max(0, targetIndex - pageStep);
    const targetItem = navigableFiles[targetIndex];
    if (event.shiftKey) {
      const anchorId = currentSelectionAnchor(navigableFiles[currentIndex >= 0 ? currentIndex : 0].id);
      selectionAnchorsRef.current.set(selectionContext, anchorId);
      selectRangeTo(anchorId, targetItem.id);
    } else {
      selectionAnchorsRef.current.set(selectionContext, targetItem.id);
      onSelectItems([targetItem.id], false, false, true, targetItem.id);
    }
  };

  const handleConfiguredSingleClick = (event: React.MouseEvent, item: FileItem) => {
    if (suppressFileClickRef.current || !singleClickOpens || event.ctrlKey || event.metaKey || event.shiftKey || item.recycleBinId) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
    /* Clicking the label of the only selected row is the rename gesture, even in the mode where
       a single click opens the item. */
    if (target instanceof Element && target.closest('[data-file-name]')
      && tab.selectedIds.length === 1 && tab.selectedIds[0] === item.id) return;

    const timestamp = Date.now();
    const previous = lastSingleClickOpenRef.current;
    if (previous?.itemId === item.id && timestamp - previous.timestamp < 450) {
      previous.timestamp = timestamp;
      return;
    }

    lastSingleClickOpenRef.current = { itemId: item.id, timestamp };
    onItemDoubleClick(item);
  };

  const handleConfiguredDoubleClick = (item: FileItem) => {
    if (!singleClickOpens || item.recycleBinId) onItemDoubleClick(item);
  };

  const clearMouseGestureHoldTimer = () => {
    if (mouseGestureHoldTimerRef.current !== null) window.clearTimeout(mouseGestureHoldTimerRef.current);
    mouseGestureHoldTimerRef.current = null;
  };

  const paintMouseGestureTrail = (drag: MouseGestureDrag, colorOverride?: string) => {
    if (!drag.moved && !drag.path.cancelled) return;
    const svg = mouseGestureTrailRef.current;
    const path = mouseGestureTrailPathRef.current;
    const tip = mouseGestureTrailTipRef.current;
    const marker = mouseGestureTrailMarkerRef.current;
    if (!svg || !path || !tip || !marker) return;
    const color = colorOverride ?? (drag.path.cancelled ? '#fb7185' : '#22d3ee');
    svg.style.display = 'block';
    svg.style.opacity = '1';
    svg.style.filter = `drop-shadow(0 0 6px ${color})`;
    path.setAttribute('d', drag.pathData);
    path.setAttribute('stroke', color);
    tip.setAttribute('cx', String(drag.path.lastX));
    tip.setAttribute('cy', String(drag.path.lastY));
    tip.setAttribute('fill', color);
    marker.setAttribute('x', String(Math.max(20, Math.min(window.innerWidth - 20, drag.path.lastX + 18))));
    marker.setAttribute('y', String(Math.max(20, Math.min(window.innerHeight - 20, drag.path.lastY - 18))));
    marker.setAttribute('fill', color);
    marker.textContent = drag.path.cancelled ? '×' : drag.path.direction ? {
      left: '←', right: '→', up: '↑', down: '↓',
    }[drag.path.direction] : '';
  };

  const fadeMouseGestureTrail = () => {
    const svg = mouseGestureTrailRef.current;
    if (!svg || svg.style.display === 'none') return;
    svg.style.transition = 'opacity 220ms ease-out';
    svg.style.opacity = '0';
    if (mouseGestureFadeTimerRef.current !== null) window.clearTimeout(mouseGestureFadeTimerRef.current);
    mouseGestureFadeTimerRef.current = window.setTimeout(() => {
      svg.style.display = 'none';
      mouseGestureFadeTimerRef.current = null;
    }, 240);
  };

  const cancelMouseGesture = (drag: MouseGestureDrag) => {
    drag.path.cancelled = true;
    drag.moved = true;
    paintMouseGestureTrail(drag);
  };

  const extendMouseGesture = (drag: MouseGestureDrag, x: number, y: number) => {
    const next = advanceMouseGesturePath(drag.path, drag.startX, drag.startY, x, y);
    if (next === drag.path) return;
    drag.path = next;
    drag.pathData += ` L ${Math.round(x)} ${Math.round(y)}`;
    if (Math.hypot(x - drag.startX, y - drag.startY) > MOUSE_GESTURE_MENU_TOLERANCE) drag.moved = true;
    paintMouseGestureTrail(drag);
  };

  const handleMouseGesturePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!mouseGesturesEnabled || event.pointerType !== 'mouse' || event.button !== 2 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const control = target.closest('button, a');
    if (control && !control.hasAttribute('data-file-item')) return;
    clearMouseGestureHoldTimer();
    if (mouseGestureFadeTimerRef.current !== null) window.clearTimeout(mouseGestureFadeTimerRef.current);
    mouseGestureFadeTimerRef.current = null;
    const trail = mouseGestureTrailRef.current;
    if (trail) {
      trail.style.display = 'none';
      trail.style.opacity = '1';
      trail.style.transition = 'none';
    }
    suppressGestureContextMenuUntilRef.current = 0;
    const drag: MouseGestureDrag = {
      pointerId: event.pointerId,
      target,
      startX: event.clientX,
      startY: event.clientY,
      path: { lastX: event.clientX, lastY: event.clientY, length: 0, direction: null, peakProgress: 0, cancelled: false },
      pathData: `M ${Math.round(event.clientX)} ${Math.round(event.clientY)}`,
      moved: false,
    };
    mouseGestureDragRef.current = drag;
    mouseGestureHoldTimerRef.current = window.setTimeout(() => {
      if (mouseGestureDragRef.current === drag) cancelMouseGesture(drag);
      mouseGestureHoldTimerRef.current = null;
    }, MOUSE_GESTURE_HOLD_TIMEOUT);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleMouseGesturePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseGestureDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    extendMouseGesture(drag, event.clientX, event.clientY);
    if (drag.moved) event.preventDefault();
  };

  const finishMouseGesture = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseGestureDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    extendMouseGesture(drag, event.clientX, event.clientY);
    clearMouseGestureHoldTimer();
    mouseGestureDragRef.current = null;
    suppressGestureContextMenuUntilRef.current = Date.now() + 300;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (event.type === 'pointercancel') cancelMouseGesture(drag);
    if (drag.path.cancelled) {
      fadeMouseGestureTrail();
      return;
    }

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) <= MOUSE_GESTURE_MENU_TOLERANCE) {
      if (!drag.target.isConnected) return;
      replayingGestureContextMenuRef.current = true;
      try {
        drag.target.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: drag.startX,
          clientY: drag.startY,
        }));
      } finally {
        replayingGestureContextMenuRef.current = false;
      }
      return;
    }

    const direction = drag.path.direction;
    const progress = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
    const viewport = viewportRef.current;
    const canPerform = direction === 'left' ? tab.historyIndex > 0
      : direction === 'right' ? tab.historyIndex < tab.history.length - 1
      : direction === 'up' ? Boolean(viewport && viewport.scrollTop > 0)
      : direction === 'down' ? Boolean(viewport && viewport.scrollTop < viewport.scrollHeight - viewport.clientHeight - 1)
      : false;
    if (direction && progress >= MOUSE_GESTURE_MIN_DISTANCE && canPerform) {
      paintMouseGestureTrail(drag, '#4ade80');
      onActivate();
      if (direction === 'left') onNavigateBack();
      else if (direction === 'right') onNavigateForward();
      else {
        if (viewport) {
          lastScrolledFocusedIdRef.current = tab.focusedId;
          viewport.scrollTop = direction === 'up' ? 0 : viewport.scrollHeight;
        }
      }
    } else {
      paintMouseGestureTrail(drag, '#fbbf24');
    }
    fadeMouseGestureTrail();
  };

  const handleMouseGestureContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (replayingGestureContextMenuRef.current || event.button !== 2) return;
    if (mouseGestureDragRef.current || Date.now() < suppressGestureContextMenuUntilRef.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const handleMouseGestureLostCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseGestureDragRef.current;
    if (drag?.pointerId === event.pointerId) {
      clearMouseGestureHoldTimer();
      cancelMouseGesture(drag);
      fadeMouseGestureTrail();
      mouseGestureDragRef.current = null;
      suppressGestureContextMenuUntilRef.current = Date.now() + 300;
    }
  };

  const handleViewportContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-file-item], button, input, select, textarea, a')) return;
    clearPendingDeselection();
    selectionAnchorsRef.current.delete(selectionContext);
    onBackgroundContextMenu(event, paneId);
  };

  const handleViewportClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (suppressViewportClickRef.current) {
      suppressViewportClickRef.current = false;
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('[data-file-item]')) return;
    clearPendingDeselection();
    if (target.closest('button, input, select, textarea, a, [contenteditable="true"]')) return;
    viewportRef.current?.focus({ preventScroll: true });
    selectionAnchorsRef.current.delete(selectionContext);
    onBackgroundClick(event, paneId);
  };

  const handleViewportDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-file-item], button, input, select, textarea, a')) return;
    onBackgroundDoubleClick(event, paneId);
  };

  const handleFileItemContextMenu = (event: React.MouseEvent, item: FileItem) => {
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    onItemContextMenu(event, item);
  };

  /* Stable wiring for the memoized details rows. The handlers are looked up through a latest-ref
     so their identity never changes (a new closure per render would defeat React.memo), while the
     implementation they reach always reads the current render's state. */
  const latestRowHandlersRef = useRef<DetailsRowHandlers | null>(null);
  latestRowHandlersRef.current = {
    onPointerDown: beginFilePointerDrag,
    onClick: handleItemClick,
    onSingleClick: handleConfiguredSingleClick,
    onDoubleClick: handleConfiguredDoubleClick,
    onContextMenu: handleFileItemContextMenu,
    onFolderTooltipOpen: handleFolderTooltipOpen,
    onFolderTooltipClose: handleFolderTooltipClose,
    onCalculateFolderSize: (event, item) => { void calculateFolderSize(item, event); },
    renderRenameInput: renderInlineRenameInput,
  };
  const detailsRowHandlers = React.useMemo<DetailsRowHandlers>(() => ({
    onPointerDown: (event, item) => latestRowHandlersRef.current?.onPointerDown(event, item),
    onClick: (event, item, index) => latestRowHandlersRef.current?.onClick(event, item, index),
    onSingleClick: (event, item) => latestRowHandlersRef.current?.onSingleClick(event, item),
    onDoubleClick: item => latestRowHandlersRef.current?.onDoubleClick(item),
    onContextMenu: (event, item) => latestRowHandlersRef.current?.onContextMenu(event, item),
    onFolderTooltipOpen: item => latestRowHandlersRef.current?.onFolderTooltipOpen(item),
    onFolderTooltipClose: item => latestRowHandlersRef.current?.onFolderTooltipClose(item),
    onCalculateFolderSize: (event, item) => latestRowHandlersRef.current?.onCalculateFolderSize(event, item),
    renderRenameInput: (item, formClassName, inputAlignment) => latestRowHandlersRef.current?.renderRenameInput(item, formClassName, inputAlignment),
  }), []);
  const detailsRowConfig = React.useMemo<DetailsRowConfig>(() => ({
    customFolderIcons,
    recentItemStyle,
    hiddenItemStyle,
    showFileExtensions,
    singleClickOpens,
    isRecycleBin,
    isRecentLocation,
    isTauri: isTauriDesktop(),
    autoFolderSizeEnabled,
    imageTooltipThumbnailsEnabled,
    thumbnailsEnabled,
    flatView: tab.flatView === true,
    currentPath: tab.currentPath,
    dateFormat,
  }), [customFolderIcons, recentItemStyle, hiddenItemStyle, showFileExtensions, singleClickOpens, isRecycleBin, isRecentLocation, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, thumbnailsEnabled, tab.flatView, tab.currentPath, dateFormat]);

  /* The marquee is a fixed-position overlay, so it is not clipped by the pane and would otherwise be
     painted on top of the neighbouring pane while the pointer is held over it. A details viewport is
     also wider than the pane it scrolls in (the columns scroll horizontally), so its own box is not
     the visible area either: intersect the rectangle with every clipping ancestor up to the pane. */
  const clipMarqueeToPane = (left: number, top: number, right: number, bottom: number) => {
    let clipLeft = left;
    let clipTop = top;
    let clipRight = right;
    let clipBottom = bottom;
    let element: HTMLElement | null = viewportRef.current;
    while (element) {
      const style = window.getComputedStyle(element);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        const bounds = element.getBoundingClientRect();
        clipLeft = Math.max(clipLeft, bounds.left);
        clipTop = Math.max(clipTop, bounds.top);
        clipRight = Math.min(clipRight, bounds.right);
        clipBottom = Math.min(clipBottom, bounds.bottom);
      }
      if (element.classList.contains('cyberfiles-pane')) break;
      element = element.parentElement;
    }
    return clipRight > clipLeft && clipBottom > clipTop
      ? { left: clipLeft, top: clipTop, width: clipRight - clipLeft, height: clipBottom - clipTop }
      : null;
  };

  const updateMarqueeSelection = (drag: MarqueeDrag, clientX: number, clientY: number) => {
    const left = Math.min(drag.startX, clientX);
    const top = Math.min(drag.startY, clientY);
    const right = Math.max(drag.startX, clientX);
    const bottom = Math.max(drag.startY, clientY);
    setMarqueeBounds(clipMarqueeToPane(left, top, right, bottom));

    const matchingIds = [...(viewportRef.current?.querySelectorAll<HTMLElement>('[data-file-item][data-file-id]') ?? [])]
      .filter(element => {
        const bounds = element.getBoundingClientRect();
        return left < bounds.right && right > bounds.left && top < bounds.bottom && bottom > bounds.top;
      })
      .map(element => element.dataset.fileId)
      .filter((id): id is string => Boolean(id));
    const selectedIds = drag.additive
      ? [...new Set([...drag.initialIds, ...matchingIds])]
      : matchingIds;
    marqueePreviewIdsRef.current = selectedIds;
    setMarqueePreviewIds(selectedIds);
  };

  const handleMarqueePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-file-item], button, input, select, textarea, a, [contenteditable="true"]')) return;
    onActivate();
    marqueeDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      additive: event.ctrlKey || event.metaKey,
      initialIds: tab.selectedIds,
      hasMoved: false,
    };
    marqueePreviewIdsRef.current = null;
    setMarqueePreviewIds(null);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleMarqueePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = marqueeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.hasMoved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    if (!drag.hasMoved) {
      drag.hasMoved = true;
      marqueeDragRef.current = drag;
    }
    event.preventDefault();
    updateMarqueeSelection(drag, event.clientX, event.clientY);
  };

  const finishMarqueeSelection = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = marqueeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    marqueeDragRef.current = null;
    if (drag.hasMoved) {
      suppressViewportClickRef.current = true;
      onSelectItems(marqueePreviewIdsRef.current ?? (drag.additive ? drag.initialIds : []), false, false, true);
    }
    marqueePreviewIdsRef.current = null;
    setMarqueePreviewIds(null);
    setMarqueeBounds(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const visibleSelectedIds = marqueePreviewIds ?? tab.selectedIds;
  const visibleSelectedIdSet = React.useMemo(() => new Set(visibleSelectedIds), [visibleSelectedIds]);
  const selectedFiles = React.useMemo(() => files.filter(file => visibleSelectedIdSet.has(file.id)), [files, visibleSelectedIdSet]);
  const selectedBytes = React.useMemo(() => selectedFiles.reduce((total, file) => total + file.size, 0), [selectedFiles]);

  const folderBytes = React.useMemo(() => files.reduce((total, file) => total + (file.isFolder ? 0 : file.size), 0), [files]);

  /* The counters in the status bar are the permanent home of the selection shortcuts. */
  const toggleStatusCountMenu = () => {
    if (statusCountMenuPosition) {
      setStatusCountMenuPosition(null);
      return;
    }
    const rect = statusCountButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuHeight = 132;
    setStatusCountMenuPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 200)),
      top: Math.max(8, rect.top - 8 - menuHeight),
    });
  };
  const selectVisibleItems = (predicate?: (item: FileItem) => boolean) => {
    const source = predicate ? navigableFiles.filter(predicate) : navigableFiles;
    onSelectItems(source.map(item => item.id), false, false, true);
    viewportRef.current?.focus();
  };
  /* Inverts what this pane lists, keeping any selected id that the active filter hides: those
     rows are out of sight, so the user cannot be asking to drop them. */
  const invertVisibleSelection = () => {
    const selected = new Set(tab.selectedIds);
    const preservedIds = tab.selectedIds.filter(id => !navigableIdSet.has(id));
    const invertedIds = navigableFiles.filter(item => !selected.has(item.id)).map(item => item.id);
    onSelectItems([...preservedIds, ...invertedIds], false, false, true, invertedIds[0] ?? preservedIds[0]);
    viewportRef.current?.focus();
  };

  const renderSystemHomeCard = (item: FileItem, index: number, category: 'folder' | 'drive' | 'network') => {
    const selected = visibleSelectedIdSet.has(item.id);
    const drive = category === 'folder' ? undefined : drives.find(candidate => item.id === `system-drive-${candidate.id}`);
    const isPortableDrive = drive?.type === 'portable';
    let icon: React.ReactNode;
    if (isPortableDrive) {
      icon = drive.deviceSubtype === 'camera'
        ? <Camera className="h-7 w-7" />
        : drive.deviceSubtype === 'media'
          ? <Music className="h-7 w-7" />
          : <Smartphone className="h-7 w-7" />;
    }
    else if (drive?.type === 'network') icon = <Network className="h-7 w-7" />;
    else if (drive?.type === 'removable') icon = <Usb className="h-7 w-7" />;
    else if (drive?.type === 'optical') icon = <Disc3 className="h-7 w-7" />;
    else if (drive) icon = <HardDrive className="h-7 w-7" />;
    else if (item.id.endsWith('-downloads')) icon = <Download className="h-6 w-6" />;
    else if (item.id.endsWith('-desktop')) icon = <Monitor className="h-6 w-6" />;
    else if (item.id.endsWith('-documents')) icon = <FileText className="h-6 w-6" />;
    else if (item.id.endsWith('-pictures')) icon = <ImageIcon className="h-6 w-6" />;
    else if (item.id.endsWith('-music')) icon = <Music className="h-6 w-6" />;
    else if (item.id.endsWith('-videos')) icon = <Video className="h-6 w-6" />;
    else icon = <Folder className="h-6 w-6" />;

    const hasCapacity = Boolean(drive && drive.totalBytes > 0);
    const usedPercent = hasCapacity && drive
      ? Math.min(100, Math.round((drive.usedBytes / drive.totalBytes) * 100))
      : 0;
    const portableSubtitle = drive?.deviceTypeLabel || t.pane.portableDevice;
    const tooltipLabel = category === 'folder'
      ? renderItemTooltip(item)
      : renderItemTooltip(item, drive ? (
        <span className="mt-1">
          {hasCapacity
            ? t.pane.availableOf
              .replace('{free}', formatFileSize(Math.max(0, drive.totalBytes - drive.usedBytes)))
              .replace('{total}', formatFileSize(drive.totalBytes))
            : isPortableDrive
              ? portableSubtitle
              : t.pane.capacityUnavailable}
        </span>
      ) : undefined);

    return (
      <Tooltip
        key={item.id}
        label={tooltipLabel}
        placement="top"
        boundary=".cyberfiles-file-viewport"
        onOpen={category === 'folder' ? () => handleFolderTooltipOpen(item) : undefined}
        onClose={category === 'folder' ? () => handleFolderTooltipClose(item) : undefined}
      >
      <div
        role="button"
        tabIndex={0}
        data-file-item="true"
        data-file-id={item.id}
        data-file-drop-path={isValidDropDestinationPath(item.path) ? item.path : undefined}
        data-file-drop-raw-path={item.path || undefined}
        onClick={event => { handleItemClick(event as unknown as React.MouseEvent<HTMLElement>, item, index); handleConfiguredSingleClick(event as unknown as React.MouseEvent<HTMLElement>, item); }}
        onDoubleClick={() => handleConfiguredDoubleClick(item)}
        onContextMenu={event => handleFileItemContextMenu(event, item)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
            onItemDoubleClick(item);
          }
        }}
        style={{ cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...getItemBackgroundStyle(item, selected) }}
        className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${
          selected
            ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
            : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'
        }`}
      >
        <span
          data-system-home-icon={category === 'folder' ? 'folder' : drive?.type ?? 'drive'}
          className={`cyberfiles-system-home-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg ${
          category === 'folder'
            ? 'bg-amber-300/10 text-amber-300 group-hover:bg-amber-300/15'
            : isPortableDrive
              ? 'bg-emerald-400/10 text-emerald-300'
              : drive?.type === 'network'
                ? 'bg-indigo-400/10 text-indigo-300'
                : drive?.type === 'removable'
                  ? 'bg-violet-400/10 text-violet-300'
                  : 'bg-cyan-400/10 text-cyan-300'
        }`}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={`cyberfiles-system-home-name max-w-full text-xs text-neutral-100 font-medium ${category === 'folder' ? 'whitespace-normal break-words' : 'truncate'}`} style={getItemNameStyle(item, selected)}>{getDisplayItemName(item, showFileExtensions)}</span>
            {renderFolderStatusBadge(item)}
          </span>
          {category === 'folder' ? (
            <span className="mt-1 block truncate text-[10px] text-neutral-500">{item.path}</span>
          ) : hasCapacity && drive ? (
            <>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-neutral-700/80">
                <span
                  className={`block h-full rounded-full transition-[width] ${usedPercent > 90 ? 'bg-rose-400' : usedPercent > 75 ? 'bg-amber-300' : 'bg-cyan-400'}`}
                  style={{ width: `${usedPercent}%` }}
                />
              </span>
              <span className="mt-1 block truncate text-[10px] text-neutral-400">
                {t.pane.availableOf
                  .replace('{free}', formatFileSize(Math.max(0, drive.totalBytes - drive.usedBytes)))
                  .replace('{total}', formatFileSize(drive.totalBytes))}
              </span>
            </>
          ) : (
            <span className="mt-1 block truncate text-[10px] text-neutral-500">
              {isPortableDrive ? portableSubtitle : t.pane.capacityUnavailable}
            </span>
          )}
        </span>
        {drive?.type === 'network' && onDisconnectNetworkDrive && (
          <Tooltip label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', drive.letter)} placement="top">
            <button
              type="button"
              aria-label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', drive.letter)}
              onClick={event => {
                event.stopPropagation();
                onDisconnectNetworkDrive(drive.letter);
              }}
              className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-rose-300 group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Unplug className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      </Tooltip>
    );
  };

  const handleSystemHomeShortcutClick = (event: React.MouseEvent<HTMLButtonElement>, shortcutId: string, open: () => void) => {
    onActivate();
    if (!singleClickOpens && event.detail !== 0) {
      setSelectedSystemHomeShortcutId(shortcutId);
      return;
    }

    setSelectedSystemHomeShortcutId(null);
    if (singleClickOpens && event.detail > 0) {
      const timestamp = Date.now();
      const previous = lastSingleClickOpenRef.current;
      if (previous?.itemId === shortcutId && timestamp - previous.timestamp < 450) {
        previous.timestamp = timestamp;
        return;
      }
      lastSingleClickOpenRef.current = { itemId: shortcutId, timestamp };
    }
    open();
  };

  const handleSystemHomeShortcutDoubleClick = (open: () => void) => {
    if (singleClickOpens) return;
    setSelectedSystemHomeShortcutId(null);
    onActivate();
    open();
  };

  const renderQuickAccessCard = (item: QuickAccessItem) => {
    const customIcon = getCustomFolderIcon(item.path, customFolderIcons ?? {});
    const shortcutId = `quick-access:${item.id}`;
    const isOffline = isPathOffline(item.path);
    const isCurrentLocation = !isOffline && tab.currentPath.toLowerCase() === item.path.toLowerCase();
    const isSelected = !isOffline && (selectedSystemHomeShortcutId === shortcutId || isCurrentLocation);
    /* Same shape the default cards feed the rich tooltip and the hover scans,
       so custom shortcuts get the usual folder details too. */
    const quickAccessFileItem: FileItem = {
      id: shortcutId,
      name: item.name,
      path: item.path,
      isFolder: true,
      type: 'folder',
      size: 0,
      modifiedDate: '',
      extension: '',
    };
    return (
      <Tooltip
        key={item.id}
        label={isOffline ? t.sidebar.quickAccessDriveOfflineHint.replace('{path}', item.path) : renderItemTooltip(quickAccessFileItem)}
        placement="top"
        boundary=".cyberfiles-file-viewport"
        onOpen={!isOffline ? () => handleFolderTooltipOpen(quickAccessFileItem) : undefined}
        onClose={!isOffline ? () => handleFolderTooltipClose(quickAccessFileItem) : undefined}
      >
        <button
          type="button"
          disabled={isOffline}
          onClick={event => handleSystemHomeShortcutClick(event, shortcutId, () => onNavigate(item.path))}
          onDoubleClick={() => handleSystemHomeShortcutDoubleClick(() => onNavigate(item.path))}
          aria-label={`${item.name}: ${isOffline ? t.sidebar.quickAccessDriveOfflineHint.replace('{path}', item.path) : item.path}`}
          aria-current={isCurrentLocation ? 'location' : undefined}
          style={{ cursor: isOffline ? 'not-allowed' : singleClickOpens ? 'pointer' : 'default' }}
          className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${
            isOffline
              ? 'border-neutral-800/60 bg-neutral-950/40 opacity-55'
              : isSelected
                ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'
          }`}
        >
          <span data-system-home-icon="folder" className={`cyberfiles-system-home-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg ${isOffline ? 'bg-neutral-800/50 text-neutral-500' : 'bg-amber-300/10 text-amber-300 group-hover:bg-amber-300/15'}`}>
            {customIcon ? <FolderIconRenderer config={customIcon} size="large" /> : <Folder className="h-7 w-7" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className={`cyberfiles-system-home-name truncate text-xs font-medium ${isOffline ? 'text-neutral-400' : 'text-neutral-100'}`}>{item.name}</span>
              {renderFolderStatusBadge(quickAccessFileItem)}
              {isOffline && (
                <span className="flex-shrink-0 rounded border border-amber-500/30 bg-amber-950/30 px-1.5 py-0.5 text-[9px] font-medium text-amber-300/90">
                  {t.sidebar.quickAccessDriveOffline}
                </span>
              )}
            </span>
            <span className="mt-1 block truncate text-[10px] text-neutral-500">{item.path}</span>
          </span>
        </button>
      </Tooltip>
    );
  };

  const renderWindowsSpecialFolderCard = (folder: WindowsSpecialFolder) => {
    const label = windowsSpecialFolderLabels[folder.id];
    const shortcutId = `windows-folder:${folder.id}`;
    const isCurrentLocation = tab.currentPath.toLowerCase() === folder.path.toLowerCase();
    const isSelected = selectedSystemHomeShortcutId === shortcutId || isCurrentLocation;
    const open = () => { if (folder.isFile) onOpenWindowsSpecialFolder(folder); else onNavigate(folder.path); };
    return (
      <Tooltip key={folder.id} label={folder.path} placement="top" boundary=".cyberfiles-file-viewport">
        <button
          type="button"
          onClick={event => handleSystemHomeShortcutClick(event, shortcutId, open)}
          onDoubleClick={() => handleSystemHomeShortcutDoubleClick(open)}
          aria-label={`${label}: ${folder.path}`}
          aria-current={isCurrentLocation ? 'location' : undefined}
          style={{ cursor: singleClickOpens ? 'pointer' : 'default' }}
          className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${isSelected ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]' : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'}`}
        >
          <span data-system-home-icon={folder.isFile ? 'file' : 'folder'} className={`cyberfiles-system-home-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg ${folder.isFile ? 'bg-cyan-400/10 text-cyan-300' : 'bg-amber-300/10 text-amber-300 group-hover:bg-amber-300/15'}`}>
            {folder.isFile ? <FileText className="h-7 w-7" /> : <Folder className="h-7 w-7" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="cyberfiles-system-home-name block text-xs font-medium text-neutral-100">{label}</span>
            <span className="mt-1 block truncate text-[10px] text-neutral-500">{folder.path}</span>
          </span>
        </button>
      </Tooltip>
    );
  };
  const systemFolders = files.filter(item => item.id.startsWith('system-location-'));
  const systemHomeFilterQuery = isSystemHome ? tab.filterQuery.trim().toLowerCase() : '';
  const normalizedSystemHomeFilterQuery = systemHomeFilterQuery.startsWith('*.')
    ? systemHomeFilterQuery.slice(2)
    : systemHomeFilterQuery.replace(/^\./, '');
  const matchesSystemHomeFilter = (...values: string[]) => !systemHomeFilterQuery || values.some(value => {
    const normalizedValue = value.toLowerCase();
    return normalizedValue.includes(systemHomeFilterQuery)
      || (normalizedSystemHomeFilterQuery !== '' && normalizedValue.includes(normalizedSystemHomeFilterQuery));
  });
  const customQuickAccessItems = quickAccessItems.filter(item => item.isCustom && matchesSystemHomeFilter(item.name, item.path, 'folder'));
  const visibleWindowsSpecialFolders = windowsSpecialFolders.filter(folder =>
    matchesSystemHomeFilter(windowsSpecialFolderLabels[folder.id], folder.path, folder.isFile ? 'file' : 'folder'),
  );
  const showSystemHomeNetworkCard = isTauriDesktop() && matchesSystemHomeFilter(t.pane.networkTitle, t.sidebar.network, t.pane.networkSubtitle, 'lan', 'smb');
  const quickAccessItemCount = systemFolders.length + customQuickAccessItems.length;
  const systemHomeVisibleItemCount = files.length + customQuickAccessItems.length + visibleWindowsSpecialFolders.length + (showSystemHomeNetworkCard ? 1 : 0);
  const systemVolumes = files.filter(item => item.id.startsWith('system-drive-'));
  const networkVolumes = systemVolumes.filter(item => drives.find(drive => item.id === `system-drive-${drive.id}`)?.type === 'network');
  const systemNetworkItemCount = networkVolumes.length + (showSystemHomeNetworkCard ? 1 : 0);
  const deviceVolumes = systemVolumes.filter(item => !networkVolumes.includes(item));

  const networkFilterQuery = isNetworkLocation ? tab.filterQuery.trim().toLowerCase() : '';
  const matchesNetworkFilter = (...values: Array<string | undefined>) => !networkFilterQuery || values.some(value =>
    Boolean(value && value.toLowerCase().includes(networkFilterQuery)),
  );
  const savedHostByPath = React.useMemo(() => {
    const map = new Map<string, SavedNetworkHost>();
    for (const saved of savedNetworkHosts) {
      const normalized = normalizeWindowsPath(saved.path);
      map.set(normalized.toLowerCase(), { ...saved, path: normalized });
    }
    return map;
  }, [savedNetworkHosts]);
  const combinedNetworkHosts = React.useMemo(() => {
    type CombinedHost = NetworkResource & {
      alias?: string;
      note?: string;
      pinned?: boolean;
      isSaved: boolean;
    };
    const byPath = new Map<string, CombinedHost>();
    for (const saved of savedNetworkHosts) {
      const normalized = normalizeWindowsPath(saved.path);
      const key = normalized.toLowerCase();
      if (!byPath.has(key)) {
        byPath.set(key, {
          id: `saved-host:${key}`,
          name: normalized.replace(/^\\+/, ''),
          path: normalized,
          kind: 'host',
          alias: saved.alias,
          note: saved.note,
          pinned: saved.pinned === true,
          isSaved: true,
        });
      }
    }
    for (const resource of networkResources) {
      if (resource.kind !== 'host') continue;
      const normalized = normalizeWindowsPath(resource.path);
      const key = normalized.toLowerCase();
      const savedMeta = savedHostByPath.get(key);
      byPath.set(key, {
        ...resource,
        path: normalized,
        alias: savedMeta?.alias,
        note: savedMeta?.note,
        pinned: savedMeta?.pinned === true,
        isSaved: Boolean(savedMeta),
      });
    }
    return [...byPath.values()]
      .filter(host => matchesNetworkFilter(host.name, host.alias, host.note, host.path, host.comment))
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return 0;
      });
  }, [networkResources, savedNetworkHosts, savedHostByPath, networkFilterQuery]);
  const visibleNetworkShares = React.useMemo(
    () => networkResources
      .filter(resource => resource.kind !== 'host')
      .filter(resource => matchesNetworkFilter(resource.name, resource.path, resource.comment, resource.driveLetter)),
    [networkResources, networkFilterQuery],
  );
  const networkVisibleItemCount = combinedNetworkHosts.length + visibleNetworkShares.length;

  const sectionHeading = (section: SystemHomeSection, label: string) => {
    const isCollapsed = collapsedSystemHomeSections[section];
    const contentId = `${paneId}-system-home-${section}-content`;
    return (
      <button
        type="button"
        aria-expanded={!isCollapsed}
        aria-controls={contentId}
        onClick={() => setCollapsedSystemHomeSections(previous => ({ ...previous, [section]: !previous[section] }))}
        className="collapse-toggle mb-2 flex w-full cursor-pointer items-center gap-2 rounded-lg py-2 text-left text-[11px] font-semibold text-neutral-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
      >
        <ChevronDown data-collapse-chevron="true" className={`h-3.5 w-3.5 flex-shrink-0 text-neutral-500 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
        <span className="whitespace-nowrap">{label}</span>
        <span data-collapse-rule="true" className="h-px flex-1 bg-neutral-800" />
      </button>
    );
  };

  const visibleItemCount = `${isSystemHome ? systemHomeVisibleItemCount : isNetworkLocation ? networkVisibleItemCount : files.length}${hasMore ? '+' : ''}`;
  const itemCountLabel = (isLoadingDirectory && tab.flatView) || (isNetworkLocation && isLoadingNetwork) ? t.pane.loadingFolder : hasMore && totalItemCount !== undefined
    ? t.pane.loadedOfTotal.replace('{loaded}', String(files.length)).replace('{total}', String(totalItemCount))
    : t.pane.itemsCount.replace('{count}', visibleItemCount);
  /* Rendered as an overlay on the viewport instead of inside the scrolling content: the
     viewport is wider than the pane in details view, so centring inside it drifts right. */
  const showEmptyState = !isNetworkLocation && files.length === 0 && (!isSystemHome || systemHomeVisibleItemCount === 0);
  /* The viewport keeps the lister's min-content width and an ancestor clips it, so the pane
     box is the only measurement that matches what the user actually sees. */
  const [paneBoxWidth, setPaneBoxWidth] = useState(0);
  useLayoutEffect(() => {
    if (!showEmptyState) return;
    const paneRoot = viewportRef.current?.closest<HTMLElement>('.cyberfiles-pane') ?? null;
    if (!paneRoot) return;
    const update = () => setPaneBoxWidth(paneRoot.clientWidth);
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(paneRoot);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [showEmptyState]);
  const listerShortcuts = [
    { key: 'Enter', label: t.pane.listerShortcutOpen },
    { key: 'Ctrl + A', label: t.pane.listerShortcutSelectAll },
    { key: 'Backspace', label: t.pane.listerShortcutParent },
    { key: 'F2', label: t.pane.listerShortcutRename },
    { key: 'F3 / Space', label: t.pane.listerShortcutPreview },
    { key: 'F5', label: t.pane.listerShortcutCopy },
    { key: 'F6', label: t.pane.listerShortcutMove },
    { key: 'F7', label: t.pane.listerShortcutNewFolder },
    { key: 'Delete', label: t.pane.listerShortcutDelete },
    { key: 'Shift + F10', label: t.pane.listerShortcutContextMenu },
    { key: 'Ctrl + X', label: t.pane.listerShortcutCut },
    { key: 'Ctrl + C', label: t.pane.listerShortcutCopyClipboard },
    { key: 'Ctrl + V', label: t.pane.listerShortcutPaste },
    { key: 'Ctrl + Z', label: t.pane.listerShortcutUndo },
    { key: 'Ctrl + R', label: t.pane.listerShortcutBatchRename },
    { key: 'Alt + Enter', label: t.pane.listerShortcutProperties },
    { key: 'Ctrl + Shift + C', label: t.pane.listerShortcutCopyPath },
    { key: 'Shift + Delete', label: t.pane.listerShortcutDeletePermanent },
  ];
  const renderFolderTab = (tabItem: TabState, idx: number, vertical: boolean) => {
    const isTabActive = idx === activeTabIndex;
    const tabName = tabItem.customTitle || tabItem.title || t.pane.noFolderOpen;
    const previousKey = vertical ? 'ArrowUp' : 'ArrowLeft';
    const nextKey = vertical ? 'ArrowDown' : 'ArrowRight';
    const tooltipPlacement = vertical ? (tabStripPosition === 'left' ? 'right' : 'left') : (tabStripPosition === 'bottom' ? 'top' : 'bottom');
    const minimumWidth = Math.min(tabSizePreferences.horizontalMinWidth, tabSizePreferences.horizontalMaxWidth);
    const maximumWidth = Math.max(tabSizePreferences.horizontalMinWidth, tabSizePreferences.horizontalMaxWidth);
    const horizontalTabStyle: React.CSSProperties | undefined = vertical ? undefined : tabSizePreferences.horizontalMode === 'fixed'
      ? {
          flex: `0 0 ${tabSizePreferences.horizontalFixedWidth}px`,
          width: tabSizePreferences.horizontalFixedWidth,
          minWidth: tabSizePreferences.horizontalFixedWidth,
          maxWidth: tabSizePreferences.horizontalFixedWidth,
        }
      : tabSizePreferences.horizontalEqualWidth
        ? {
            flex: `${tabSizePreferences.horizontalShrinkToFit ? '1 1' : '0 0'} ${maximumWidth}px`,
            minWidth: minimumWidth,
            maxWidth: maximumWidth,
          }
        : {
            flex: tabSizePreferences.horizontalShrinkToFit ? '0 1 auto' : '0 0 auto',
            width: 'max-content',
            minWidth: minimumWidth,
            maxWidth: maximumWidth,
          };
    return (
      <div
        key={tabItem.id}
        role="button"
        tabIndex={isTabActive ? 0 : -1}
        aria-pressed={isTabActive}
        data-folder-tab="true"
        data-active-folder-tab={isTabActive ? 'true' : undefined}
        data-file-drop-path={isValidDropDestinationPath(tabItem.currentPath) ? tabItem.currentPath : undefined}
        data-file-drop-raw-path={tabItem.currentPath || undefined}
        data-file-drop-tab-id={`${paneId}:${tabItem.id}`}
        data-file-drop-pane={paneId}
        aria-label={tabName}
        onClick={event => { event.stopPropagation(); onActivate(); onSelectTab(idx); }}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            onActivate();
            onSelectTab(idx);
          } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            event.stopPropagation();
            const bounds = event.currentTarget.getBoundingClientRect();
            onTabContextMenu(idx, bounds.left + 16, bounds.bottom);
          } else if (event.key === previousKey || event.key === nextKey) {
            event.preventDefault();
            event.stopPropagation();
            const next = (idx + (event.key === nextKey ? 1 : -1) + tabs.length) % tabs.length;
            onActivate();
            onSelectTab(next);
            event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="button"][aria-pressed]')[next]?.focus();
          }
        }}
        onContextMenu={event => {
          event.preventDefault();
          event.stopPropagation();
          onTabContextMenu(idx, event.clientX, event.clientY);
        }}
        onMouseEnter={event => {
          setTabTitleMarquee(event.currentTarget, tabTitleMarquee);
          if (!vertical) scheduleTabHoverReveal(event.currentTarget, event.clientX, event.clientY);
        }}
        onMouseLeave={vertical ? undefined : clearTabHoverRevealTimer}
        onFocus={event => setTabTitleMarquee(event.currentTarget, tabTitleMarquee)}
        style={horizontalTabStyle}
        className={vertical
          ? `cyberfiles-folder-tab group flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${isTabActive ? 'border-cyan-600/65 bg-cyan-950/45 text-cyan-100 shadow-sm shadow-cyan-950/30' : 'border-transparent bg-neutral-900/35 text-neutral-400 hover:border-neutral-700 hover:bg-neutral-800/70 hover:text-neutral-100'}`
          : `cyberfiles-folder-tab group flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer border-x transition-colors ${tabStripPosition === 'bottom' ? 'rounded-b-md border-b' : 'rounded-t-md border-t'} ${isTabActive ? 'bg-neutral-900 border-neutral-700 text-neutral-100 relative z-10' : 'bg-neutral-950/40 border-transparent text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900/40'}`}
      >
        <Folder className={`h-3.5 w-3.5 shrink-0 ${isTabActive ? 'text-cyan-400' : 'text-neutral-500'}`} style={tabItem.tabColor ? { color: tabItem.tabColor } : undefined} />
        <span
          className={`cyberfiles-tab-title truncate text-[11px] ${vertical ? 'min-w-0 flex-1' : 'min-w-0'}`}
          style={tabItem.tabColor ? { color: tabItem.tabColor } : undefined}
        >
          <span className="cyberfiles-tab-title-text">{tabName}</span>
        </span>
        {tabItem.lockClose && <LockKeyhole aria-label={t.tabMenu.lock} className="ml-auto h-3 w-3 shrink-0 text-amber-300/80" />}
        {tabs.length > 1 && !tabItem.lockClose && (
          <Tooltip label={t.pane.closeTab} placement={tooltipPlacement}>
            <button
              type="button"
              aria-label={`${t.pane.closeTab}: ${tabName}`}
              onClick={event => { event.stopPropagation(); onCloseTab(idx); }}
              className={`cyberfiles-tab-close ml-auto shrink-0 rounded p-0.5 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:opacity-100 ${
                tabCloseButtonMode === 'always'
                  ? 'opacity-60 hover:opacity-100'
                  : tabCloseButtonMode === 'active'
                    ? (isTabActive ? 'opacity-60 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100')
                    : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              <X className="h-3 w-3" />
            </button>
          </Tooltip>
        )}
      </div>
    );
  };
  const isBlankTabStripTarget = (target: EventTarget | null) =>
    target instanceof Element && !target.closest('[data-folder-tab], button, a, input, select, textarea, [contenteditable="true"]');
  const handleTabStripDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!doubleClickTabBar || !isBlankTabStripTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    onActivate();
    onAddTab('double-click');
  };
  const handleTabStripContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (!isBlankTabStripTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    onActivate();
    onTabStripContextMenu(event.clientX, event.clientY);
  };
  const handleTabStripKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Tab') event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      const bounds = event.currentTarget.getBoundingClientRect();
      onActivate();
      onTabStripContextMenu(bounds.left + 16, bounds.top + 16);
    }
  };
  const tabsListQueryNormalized = tabsListQuery.trim().toLocaleLowerCase(language);
  const visibleTabsList = tabs
    .map((tabItem, idx) => ({ tabItem, idx }))
    .filter(({ tabItem }) => {
      if (!tabsListQueryNormalized) return true;
      const name = (tabItem.customTitle || tabItem.title || '').toLocaleLowerCase(language);
      const path = (tabItem.currentPath || '').toLocaleLowerCase(language);
      return name.includes(tabsListQueryNormalized) || path.includes(tabsListQueryNormalized);
    });
  /* Top strip: tabs are bottom-anchored, so the controls take the same seat with a
     1.5px lift that centers them against the tab bodies; bottom strip centers all. */
  const stripControlAlignment = tabStripPosition === 'bottom' ? 'self-center' : 'self-end mb-[1.5px]';
  /* The inline add button jumps sideways next to the new tab, and Chromium keeps
     the stale hover highlight on it until the next mouse move. Its hover is
     therefore driven from here instead of CSS :hover: the click clears it in the
     same breath, and no stale stylesheet state can bring it back. */
  const [inlineAddHovered, setInlineAddHovered] = useState(false);
  const addTabFromInlineButton = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onActivate();
    setInlineAddHovered(false);
    onAddTab('button');
  };
  const tabStrip = (
      <div
        role="group"
        aria-label={t.tabMenu.tabsLabel}
        tabIndex={0}
        className={`cyberfiles-tab-strip flex h-10 min-w-0 shrink-0 ${tabStripPosition === 'bottom' ? 'items-center border-t px-1 py-1' : 'items-end border-b px-1 pt-0.5 pb-0'} overflow-hidden border-neutral-800 bg-neutral-950/90 select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-cyan-400`}
        onKeyDown={handleTabStripKeyDown}
        onDoubleClick={handleTabStripDoubleClick}
        onContextMenu={handleTabStripContextMenu}
      >
        {tabStripScroll.overflowing && (
          <Tooltip label={t.pane.tabStripScrollBack} placement={tabStripPosition === 'bottom' ? 'top' : 'bottom'}>
            <button
              type="button"
              aria-label={t.pane.tabStripScrollBack}
              disabled={!tabStripScroll.canScrollLeft}
              onPointerDown={() => startTabStripHold(-1)}
              onPointerUp={stopTabStripHold}
              onPointerLeave={stopTabStripHold}
              onPointerCancel={stopTabStripHold}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); scrollTabStrip(-1); } }}
              className={`mr-0.5 inline-flex h-7 w-7 shrink-0 ${stripControlAlignment} items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-300 disabled:pointer-events-none disabled:opacity-30`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </Tooltip>
        )}
        <div
          ref={horizontalTabListRef}
          data-tab-strip-space="true"
          className={`cyberfiles-tab-scroll relative flex h-full min-w-0 flex-1 ${tabStripPosition === 'bottom' ? 'items-center' : 'items-end'} gap-0.5 overflow-x-auto overflow-y-hidden scroll-smooth`}
          onScroll={handleHorizontalTabListScroll}
          onPointerMove={handleHorizontalTabListPointerMove}
          onPointerLeave={handleHorizontalTabListPointerLeave}
          onWheel={event => {
            stripStartupAlignRef.current = false;
            clearTabHoverRevealTimer();
            if (event.currentTarget.scrollWidth <= event.currentTarget.clientWidth + 1 || event.deltaY === 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
            event.preventDefault();
            const deltaScale = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? event.currentTarget.clientWidth : 1;
            event.currentTarget.scrollLeft += event.deltaY * deltaScale;
          }}
        >
          {tabs.map((tabItem, idx) => renderFolderTab(tabItem, idx, false))}
          {showNewTabButton && !tabStripScroll.overflowing && <Tooltip label={t.pane.addTab} shortcut="Ctrl+T" placement={tabStripPosition === 'bottom' ? 'top' : 'bottom'}>
            <button
              type="button"
              aria-label={t.pane.addTab}
              onMouseEnter={() => setInlineAddHovered(true)}
              onMouseLeave={() => setInlineAddHovered(false)}
              onClick={addTabFromInlineButton}
              className={`${tabStripPosition === 'bottom' ? 'self-center' : 'self-end'} ml-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-neutral-400 transition-colors ${inlineAddHovered ? 'bg-neutral-800 text-cyan-300' : ''}`}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </Tooltip>}
        </div>
        {tabStripScroll.overflowing && (
          <>
            <Tooltip label={t.pane.tabStripScrollForward} placement={tabStripPosition === 'bottom' ? 'top' : 'bottom'}>
              <button
                type="button"
                aria-label={t.pane.tabStripScrollForward}
                disabled={!tabStripScroll.canScrollRight}
                onPointerDown={() => startTabStripHold(1)}
                onPointerUp={stopTabStripHold}
                onPointerLeave={stopTabStripHold}
                onPointerCancel={stopTabStripHold}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); scrollTabStrip(1); } }}
                className={`ml-0.5 inline-flex h-7 w-7 shrink-0 ${stripControlAlignment} items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-300 disabled:pointer-events-none disabled:opacity-30`}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </Tooltip>
            {showNewTabButton && <Tooltip label={t.pane.addTab} shortcut="Ctrl+T" placement={tabStripPosition === 'bottom' ? 'top' : 'bottom'}>
              <button
                type="button"
                aria-label={t.pane.addTab}
                onClick={(event) => {
                  event.stopPropagation();
                  onActivate();
                  onAddTab('button');
                }}
                className={`ml-0.5 inline-flex h-7 w-7 shrink-0 ${stripControlAlignment} items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-300`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </Tooltip>}
          </>
        )}
        <Tooltip label={t.pane.tabStripList} placement="bottom">
          <button
            ref={tabsListButtonRef}
            type="button"
            data-tabs-list-button="true"
            aria-label={t.pane.tabStripList}
            aria-haspopup="menu"
            aria-expanded={tabsListOpen}
            onClick={toggleTabsList}
            className={`ml-1 inline-flex h-7 shrink-0 ${stripControlAlignment} items-center gap-1 rounded border border-neutral-700/80 bg-neutral-900 px-1.5 text-neutral-300 transition-colors hover:border-neutral-600 hover:bg-neutral-800 hover:text-cyan-200`}
          >
            <span className="text-[11px] font-bold leading-none">{tabs.length}</span>
            <ChevronDown className="h-3 w-3" />
          </button>
        </Tooltip>
        {tabsListOpen && createPortal(
          <div
            data-tabs-list-root="true"
            role="menu"
            aria-label={t.pane.tabStripList}
            style={{ top: tabsListPosition.top, left: tabsListPosition.left }}
            className="fixed z-[90] w-80 overflow-hidden rounded-lg border border-neutral-700 bg-neutral-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">{t.pane.tabsListTitle}</span>
              <span className="text-[11px] font-bold text-cyan-300">{tabs.length}</span>
            </div>
            <div className="border-b border-neutral-800 px-3 py-2">
              <input
                ref={tabsListSearchRef}
                type="text"
                value={tabsListQuery}
                onChange={event => setTabsListQuery(event.target.value)}
                placeholder={t.pane.tabsListSearch}
                aria-label={t.pane.tabsListSearch}
                className="w-full rounded-md border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-neutral-200 outline-none transition-colors placeholder:text-neutral-500 focus:border-cyan-600"
              />
            </div>
            <div className="max-h-72 overflow-y-auto py-1">
              {visibleTabsList.map(({ tabItem, idx }) => {
                const tabName = tabItem.customTitle || tabItem.title || t.pane.noFolderOpen;
                const active = idx === activeTabIndex;
                const showPath = Boolean(tabItem.currentPath) && !tabItem.currentPath.startsWith('::');
                return (
                    <div key={tabItem.id} className="group flex items-center gap-1 rounded px-2 py-0.5 transition-colors hover:bg-neutral-800">
                      <button
                        type="button"
                        role="menuitem"
                        aria-current={active ? 'true' : undefined}
                        ref={active ? activeTabsListItemRef : undefined}
                        onClick={event => { event.stopPropagation(); onActivate(); onSelectTab(idx); setTabsListOpen(false); }}
                        className="flex min-w-0 flex-1 items-start gap-2 rounded px-1.5 py-1 text-left text-xs text-neutral-300 transition-colors group-hover:text-neutral-100"
                      >
                        <Folder className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${active ? 'text-cyan-400' : 'text-neutral-500'}`} style={tabItem.tabColor ? { color: tabItem.tabColor } : undefined} />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate ${active ? 'font-semibold text-cyan-200' : ''}`}>{tabName}</span>
                          {showPath && <span className="block truncate text-[10px] leading-4 text-neutral-500">{tabItem.currentPath}</span>}
                        </span>
                        {active && <span aria-hidden="true" className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />}
                      </button>
                      {tabs.length > 1 && !tabItem.lockClose && (
                        <button
                          type="button"
                          aria-label={`${t.pane.closeTab}: ${tabName}`}
                          onClick={event => { event.stopPropagation(); onCloseTab(idx); }}
                          className="cyberfiles-tab-close rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-700 hover:text-neutral-100 focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                );
              })}
              {visibleTabsList.length === 0 && (
                <p className="px-3 py-3 text-xs text-neutral-500">{t.pane.tabsListEmpty}</p>
              )}
            </div>
            {tabs.length > 1 && (
              <div className="border-t border-neutral-800 px-2 py-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={armCloseAll}
                  className={closeAllArmed
                    ? 'flex w-full items-center justify-center gap-2 rounded border border-rose-600/70 bg-rose-950/40 px-2 py-1.5 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-900/50'
                    : 'flex w-full items-center justify-center gap-2 rounded px-2 py-1.5 text-xs text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-rose-300'}
                >
                  <X className="h-3.5 w-3.5" />
                  {closeAllArmed ? t.pane.tabsListCloseAllConfirm : t.pane.tabsListCloseAll}
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
      </div>
  );

  const verticalTabStrip = (
    <aside
      role="group"
      aria-label={t.tabMenu.tabsLabel}
      tabIndex={0}
      className={`cyberfiles-vertical-tabs flex min-h-0 shrink-0 flex-col bg-neutral-950/85 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-cyan-400 ${tabStripPosition === 'left' ? 'border-r border-neutral-800' : 'border-l border-neutral-800'}`}
      style={{ width: tabSizePreferences.verticalMode === 'fixed' ? `${tabSizePreferences.verticalWidth}px` : 'clamp(104px, 22%, 184px)' }}
      onKeyDown={handleTabStripKeyDown}
      onDoubleClick={handleTabStripDoubleClick}
      onContextMenu={handleTabStripContextMenu}
    >
      <div className="flex shrink-0 items-center justify-between gap-1 border-b border-neutral-800 px-2.5 py-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-neutral-400">{t.tabMenu.tabsShort}</span>
        {showNewTabButton && (
          <Tooltip label={t.pane.addTab} shortcut="Ctrl+T" placement={tabStripPosition === 'left' ? 'right' : 'left'}>
            <button type="button" aria-label={t.pane.addTab} onClick={event => { event.stopPropagation(); onActivate(); onAddTab('button'); }} className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-cyan-950/60 hover:text-cyan-200">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <div ref={verticalTabListRef} data-tab-strip-space="true" className="flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto p-1.5">
        {tabs.map((tabItem, idx) => renderFolderTab(tabItem, idx, true))}
        {showNewTabButton && (
          <Tooltip label={t.pane.addTab} shortcut="Ctrl+T" placement={tabStripPosition === 'left' ? 'right' : 'left'}>
            <button
              type="button"
              aria-label={t.pane.addTab}
              onClick={event => { event.stopPropagation(); onActivate(); onAddTab('button'); }}
              className="vertical-add-tab-btn group mt-0.5 flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-neutral-800/80 bg-neutral-900/30 px-2.5 py-1.5 text-left text-xs font-medium text-neutral-400 transition-all hover:border-cyan-600/60 hover:bg-cyan-950/30 hover:text-cyan-200 outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-neutral-500 transition-colors group-hover:text-cyan-300" />
              <span className="truncate text-[11px]">{t.pane.addTab}</span>
            </button>
          </Tooltip>
        )}
      </div>
    </aside>
  );

  return (
    <div
      onClick={onActivate}
      data-active-pane={isActive ? 'true' : undefined}
      data-file-drop-pane={paneId}
      data-file-drop-path={isValidDropDestinationPath(tab.currentPath) ? tab.currentPath : undefined}
      data-file-drop-raw-path={tab.currentPath || undefined}
      className={`cyberfiles-pane flex flex-col h-full bg-neutral-900/60 overflow-hidden relative border transition-colors ${
        isActive
          ? 'border-cyan-500/50 shadow-sm shadow-cyan-950/40'
          : 'border-neutral-800/80 opacity-90'
      }`}
    >
      {tabStripPosition === 'top' && tabStrip}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tabStripPosition === 'left' && verticalTabStrip}
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          /* The whole pane body handles keys, not just the list: the navigation and action
             bars sit beside it, and a click there used to leave the keyboard dead. */
          onKeyDown={handleViewportKeyDown}
        >

      {/* 2. Navigation & Breadcrumb Bar */}
      <div className="cyberfiles-pane-navigation flex items-center gap-1.5 px-1.5 py-1.5 bg-neutral-900 border-b border-neutral-800 text-xs select-none">
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label={t.toolbar.back} shortcut={t.toolbar.shortcutAltLeft} disabled={tab.historyIndex <= 0}>
            <button type="button" aria-label={t.toolbar.back} onClick={onNavigateBack} disabled={tab.historyIndex <= 0} className="cyberfiles-pane-nav-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-300 transition-colors disabled:cursor-not-allowed disabled:opacity-30">
              <ArrowLeft className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={t.toolbar.forward} shortcut={t.toolbar.shortcutAltRight} disabled={tab.historyIndex >= tab.history.length - 1}>
            <button type="button" aria-label={t.toolbar.forward} onClick={onNavigateForward} disabled={tab.historyIndex >= tab.history.length - 1} className="cyberfiles-pane-nav-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-300 transition-colors disabled:cursor-not-allowed disabled:opacity-30">
              <ArrowRight className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={t.toolbar.up} shortcut="Backspace" disabled={isSystemHome}>
            <button type="button" aria-label={t.toolbar.up} onClick={onNavigateUp} disabled={isSystemHome} className="cyberfiles-pane-nav-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-300 transition-colors disabled:cursor-not-allowed disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={t.toolbar.refresh} shortcut="F5" disabled={!tab.currentPath}>
            <button type="button" aria-label={t.toolbar.refresh} onClick={() => onRefresh ? onRefresh() : onNavigate(tab.currentPath)} disabled={!tab.currentPath} className="cyberfiles-pane-nav-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-300 transition-colors disabled:cursor-not-allowed disabled:opacity-30">
              <RotateCw className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>

        {/* Breadcrumb Path Box */}
        <div 
          onClick={(e) => {
            if (isRecycleBin || isRecentLocation) return;
            if ((e.target as HTMLElement).closest('button, input, textarea')) return;
            if (!isEditingPath) {
              setPathInput(isSystemHome || isNetworkLocation ? '' : tab.currentPath);
              setIsEditingPath(true);
            } else {
              pathInputRef.current?.focus();
            }
          }}
          onContextMenu={handleAddressBarContextMenu}
          data-address-bar-drop={!isRecycleBin && !isRecentLocation ? 'true' : undefined}
          className={`cyberfiles-address-bar flex-1 min-w-0 flex h-9 min-h-9 items-center bg-neutral-950 px-2 rounded-full border border-neutral-800 overflow-hidden ${!isRecycleBin && !isRecentLocation ? 'cursor-text hover:border-neutral-700' : 'cursor-default'}`}
        >
          {isEditingPath ? (
            <form onSubmit={handlePathSubmit} onClick={event => event.stopPropagation()} className="w-full">
              <input
                ref={pathInputRef}
                type="text"
                data-paste-and-go="true"
                value={pathInput}
                placeholder={t.pane.addressPathPlaceholder}
                onChange={(e) => setPathInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsEditingPath(false);
                    setPathInput(tab.currentPath);
                  }
                }}
                onBlur={() => setIsEditingPath(false)}
                className="w-full bg-transparent text-neutral-100 text-xs outline-none font-sans"
              />
            </form>
          ) : isSystemHome ? (
            <div className="flex items-center gap-1.5 px-1 text-neutral-200 text-xs font-sans">
              <Monitor className="h-3.5 w-3.5 text-cyan-400" />
              <span>{t.sidebar.thisPc}</span>
            </div>
          ) : isNetworkLocation ? (
            <div className="flex items-center gap-1.5 px-1 text-neutral-200 text-xs font-sans">
              <Network className="h-3.5 w-3.5 text-cyan-400" />
              <span>{t.sidebar.network}</span>
            </div>
          ) : isRecycleBin ? (
            <div className="flex items-center gap-1.5 px-1 text-neutral-200 text-xs font-sans">
              <Trash2 className="h-3.5 w-3.5 text-rose-300" />
              <span>{t.sidebar.recycleBinTitle}</span>
            </div>
          ) : isRecentLocation ? (
            <div className="flex items-center gap-1.5 px-1 text-neutral-200 text-xs font-sans">
              <Clock className="h-3.5 w-3.5 text-amber-300" />
              <span>{t.sidebar.recentsTitle}</span>
            </div>
          ) : (
            <div ref={breadcrumbViewportRef} className="relative flex min-w-0 flex-1 items-center gap-1 overflow-hidden font-sans text-xs">
              <div ref={breadcrumbMeasureRef} aria-hidden="true" className="pointer-events-none invisible absolute flex w-max gap-1">
                {breadcrumbSegments.map(segment => <span key={segment.fullPath} className="shrink-0 whitespace-nowrap px-1.5 py-1">{segment.label}</span>)}
              </div>
              {visibleBreadcrumbStart > 0 && (
                <Tooltip label={t.pane.earlierFolders} placement="bottom" disabled={Boolean(breadcrumbMenuPosition)}>
                  <button
                    ref={breadcrumbMenuButtonRef}
                    type="button"
                    aria-label={t.pane.earlierFolders}
                    aria-haspopup="menu"
                    aria-expanded={Boolean(breadcrumbMenuPosition)}
                    onMouseDown={event => event.preventDefault()}
                    onClick={event => {
                      event.stopPropagation();
                      if (breadcrumbMenuPosition) { setBreadcrumbMenuPosition(null); return; }
                      const bounds = event.currentTarget.getBoundingClientRect();
                      const width = Math.min(280, window.innerWidth - 16);
                      setBreadcrumbMenuPosition({
                        left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
                        top: Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 320)),
                        width,
                      });
                    }}
                    className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
                  >
                    <span aria-hidden="true" className="text-base leading-none">…</span>
                  </button>
                </Tooltip>
              )}
              {breadcrumbSegments.length === 0 && <span className="px-1 text-neutral-500">{t.pane.noFolderOpen}</span>}
              {breadcrumbSegments.slice(visibleBreadcrumbStart).map((seg, i, visibleSegments) => (
                <React.Fragment key={seg.fullPath}>
                  {(i > 0 || visibleBreadcrumbStart > 0) && (
                    <span aria-hidden="true" className="cyberfiles-breadcrumb-separator">›</span>
                  )}
                  <Tooltip label={seg.fullPath} placement="bottom">
                    <button
                      data-file-drop-path={isValidDropDestinationPath(seg.fullPath) ? seg.fullPath : undefined}
                      data-file-drop-raw-path={seg.fullPath || undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        /* The current folder is already open, so a click on it refreshes instead of
                           silently doing nothing. Ancestors navigate as usual. */
                        if (i === visibleSegments.length - 1) {
                          if (onRefresh) onRefresh();
                          else onNavigate(seg.fullPath);
                          return;
                        }
                        onNavigate(seg.fullPath);
                      }}
                      className={`min-w-0 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors duration-150 hover:bg-neutral-800/80 hover:text-neutral-100 active:bg-neutral-700/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70 ${i === visibleSegments.length - 1 ? 'truncate font-medium text-neutral-100' : 'flex-shrink-0 text-neutral-400'}`}
                    >
                      {seg.label}
                    </button>
                  </Tooltip>
                </React.Fragment>
              ))}
            </div>
          )}
          {/* Permanent, discreet recent-folders dropdown, the same affordance the Windows address
              bar has at its right edge. It costs 20px and stays put whatever the path length. */}
          <Tooltip label={t.pane.recentFolders} placement="bottom" disabled={Boolean(recentFoldersMenuPosition)}>
            <button
              ref={recentFoldersButtonRef}
              type="button"
              aria-label={t.pane.recentFolders}
              aria-haspopup="menu"
              aria-expanded={Boolean(recentFoldersMenuPosition)}
              aria-hidden={isEditingPath}
              tabIndex={isEditingPath ? -1 : undefined}
              disabled={isEditingPath}
              onMouseDown={event => event.preventDefault()}
              onClick={toggleRecentFoldersMenu}
              className={`ml-auto flex h-5 w-5 flex-shrink-0 items-center justify-center rounded transition-colors disabled:pointer-events-none disabled:opacity-0 ${recentFoldersMenuPosition ? 'bg-neutral-800 text-cyan-200' : 'text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200'}`}
            >
              <ChevronDown className={`h-3 w-3 transition-transform duration-150 ${recentFoldersMenuPosition ? 'rotate-180' : ''}`} />
            </button>
          </Tooltip>
        </div>

        {breadcrumbMenuPosition && createPortal(
          <div
            ref={breadcrumbMenuRef}
            role="menu"
            aria-label={t.pane.earlierFolders}
            style={breadcrumbMenuPosition}
            className="fixed z-[110] max-h-[min(24rem,calc(100vh-1rem))] overflow-y-auto rounded-lg border border-neutral-700 bg-neutral-950/95 p-1.5 text-xs shadow-2xl backdrop-blur-md"
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{t.pane.earlierFolders}</div>
            {breadcrumbSegments.slice(0, visibleBreadcrumbStart).map(segment => (
              <button
                key={segment.fullPath}
                type="button"
                role="menuitem"
                onClick={event => { event.stopPropagation(); setBreadcrumbMenuPosition(null); onNavigate(segment.fullPath); }}
                className="flex w-full min-w-0 items-center rounded px-2.5 py-2 text-left text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
              >
                <span className="truncate">{segment.label}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}

        {recentFoldersMenuPosition && createPortal(
          <div
            ref={recentFoldersMenuRef}
            role="menu"
            aria-label={t.pane.recentFolders}
            style={{ left: recentFoldersMenuPosition.left, top: recentFoldersMenuPosition.top, width: recentFoldersMenuPosition.width }}
            className="fixed z-[110] max-h-[min(24rem,calc(100vh-1rem))] overflow-y-auto rounded-lg border border-neutral-700 bg-neutral-950/95 p-1.5 text-xs shadow-2xl backdrop-blur-md"
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{t.pane.recentFolders}</div>
            {recentFolderPaths.length > 0 ? recentFolderPaths.map(path => {
              const isOffline = isPathOffline(path);
              return (
                <button
                  key={path}
                  type="button"
                  role="menuitem"
                  disabled={isOffline}
                  aria-disabled={isOffline || undefined}
                  onClick={event => {
                    event.stopPropagation();
                    if (isOffline) return;
                    setRecentFoldersMenuPosition(null);
                    onNavigate(path);
                  }}
                  className={`flex w-full min-w-0 items-center gap-2 rounded px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70 ${
                    isOffline
                      ? 'cursor-not-allowed text-neutral-500 opacity-60'
                      : 'text-neutral-200 hover:bg-neutral-800 hover:text-cyan-200'
                  }`}
                >
                  <Folder className={`h-3.5 w-3.5 flex-shrink-0 ${isOffline ? 'text-neutral-600' : 'text-cyan-400'}`} />
                  <span className="min-w-0 flex-1 truncate font-sans">{path}</span>
                  {isOffline && (
                    <span className="ml-1 flex-shrink-0 rounded border border-amber-500/30 bg-amber-950/30 px-1.5 py-0.5 text-[9px] font-medium text-amber-300/90">
                      {t.sidebar.quickAccessDriveOffline}
                    </span>
                  )}
                </button>
              );
            }) : (
              <div className="px-2.5 py-3 text-center text-neutral-500">{t.pane.noRecentFolders}</div>
            )}
            <div className="my-1 h-px bg-neutral-800" />
            <button
              type="button"
              role="menuitem"
              disabled={recentFolderPaths.length === 0}
              onClick={event => { event.stopPropagation(); setRecentFoldersMenuPosition(null); onClearRecentFolders(); }}
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-rose-300 transition-colors hover:bg-rose-950/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.pane.clearRecentFolders}</span>
            </button>
          </div>,
          document.body,
        )}

        {statusCountMenuPosition && createPortal(
          <div
            ref={statusCountMenuRef}
            role="menu"
            aria-label={t.contextMenu.select}
            style={statusCountMenuPosition}
            className="fixed z-[110] w-48 rounded-lg border border-neutral-700 bg-neutral-950/95 p-1.5 text-xs shadow-2xl backdrop-blur-md"
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{t.contextMenu.select}</div>
            <button
              type="button"
              role="menuitem"
              disabled={navigableFiles.length === 0}
              onClick={() => { setStatusCountMenuPosition(null); selectVisibleItems(); }}
              className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="truncate">{t.sidebar.selectAll}</span>
              <kbd className="keyboard-hint shrink-0">Ctrl+A</kbd>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!navigableFiles.some(item => !item.isFolder)}
              onClick={() => { setStatusCountMenuPosition(null); selectVisibleItems(item => !item.isFolder); }}
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FileText className="h-3.5 w-3.5 flex-shrink-0 text-cyan-300" />
              <span className="truncate">{t.contextMenu.selectOnlyFiles}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!navigableFiles.some(item => item.isFolder)}
              onClick={() => { setStatusCountMenuPosition(null); selectVisibleItems(item => item.isFolder); }}
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-neutral-200 transition-colors hover:bg-neutral-800 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FolderOpen className="h-3.5 w-3.5 flex-shrink-0 text-amber-300" />
              <span className="truncate">{t.contextMenu.selectOnlyFolders}</span>
            </button>
          </div>,
          document.body,
        )}
      </div>

      {/* 3. Filter / selection bar: one row, two states, constant height */}
      <PaneActionBar
        filterQuery={tab.filterQuery}
        filterPlaceholder={isSystemHome ? t.pane.systemHomeFilterPlaceholder : isNetworkLocation ? t.pane.networkFilterPlaceholder : t.pane.filterPlaceholder}
        onFilterChange={onFilterChange}
        filterInputRef={filterInputRef}
        onFocusList={() => viewportRef.current?.focus()}
        itemCountLabel={itemCountLabel}
        selectedItems={selectedItems}
        onSetSelection={ids => onSelectItems(ids, false, false, true)}
        onSelectAll={() => selectVisibleItems()}
        onInvertSelection={invertVisibleSelection}
        hasSelectableItems={navigableFiles.length > 0}
        folderPath={tab.currentPath}
        onRefresh={onRefresh}
        isRecentLocation={isRecentLocation}
        onClearRecentHistory={onClearRecentHistory}
        viewMode={tab.viewMode}
        onChangeViewMode={mode => onViewModeChange?.(mode)}
        iconZoom={iconZoomLevel}
        onIconZoomChange={zoom => onIconZoomChange?.(zoom)}
        viewModesLocked={hasDedicatedLayout}
        flatViewActive={tab.flatView === true}
        flatViewAvailable={flatViewAvailable}
        flatViewTooltip={flatViewTooltip}
        onToggleFlatView={onToggleFlatView}
        actions={paneActions}
      />

      {/* Flat view banner: first row of the listing, always visible above the results */}
      {tab.flatView && (
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-cyan-900/60 bg-cyan-950/30 px-2 py-1 text-[10px] text-cyan-200">
          <ListTree className="h-3.5 w-3.5 flex-shrink-0 text-cyan-300" />
          <span className="flex-shrink-0 font-semibold uppercase tracking-wider">{t.toolbar.flatView}</span>
          <span className="min-w-0 flex-1 truncate text-cyan-300/70">{t.toolbar.flatViewBannerHint}</span>
          {onExitFlatView && (
            <Tooltip label={t.toolbar.flatViewExitLabel} placement="bottom">
              <button
                type="button"
                aria-label={t.toolbar.flatViewExitLabel}
                onClick={event => { event.stopPropagation(); onExitFlatView(); }}
                className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border border-cyan-800/60 text-cyan-300 transition-colors hover:border-cyan-500/70 hover:bg-cyan-900/60 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400/70"
              >
                <X className="h-3 w-3" />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      <div ref={horizontalScrollContainerRef} className={`flex min-h-0 flex-1 flex-col ${styleLocked && !isSystemHome && !isNetworkLocation && effectiveViewMode === 'details' ? 'overflow-x-auto' : 'overflow-x-hidden'} overflow-y-hidden`}>
        <div className="flex min-h-0 flex-1 flex-col" style={{ [LISTER_TEXT_SCALE_CSS_VAR]: listerTextScaleFactorValue, width: styleLocked && !isSystemHome && !isNetworkLocation && effectiveViewMode === 'details' ? `max(100%, ${detailsTableMinimumWidth}px)` : '100%' } as React.CSSProperties}>
      {/* 4. Column Headers (Details View) */}
      {effectiveViewMode === 'details' && !isSystemHome && !isNetworkLocation && (
        <div
          className="cyberfiles-column-headers shrink-0 border border-neutral-800/80 bg-neutral-900/90 text-[calc(11px*var(--lister-text-scale,1))] font-semibold text-neutral-300 select-none shadow-sm backdrop-blur-xs"
          onContextMenu={openColumnMenu}
        >
          <div
            ref={columnHeadersRef}
            className="mx-4 grid min-h-[calc(35px*var(--lister-text-scale,1))] gap-2 px-2"
            style={{ width: detailsHeaderWidth, gridTemplateColumns: fileGridTemplateColumns, paddingRight: `${8 + viewportScrollbarWidth}px` }}
          >
          {visibleFileColumns.map((column, colIdx) => {
            const sortField = columnSortFields[column];
            const isSorted = tab.sortField === sortField;
            const DirectionIcon = isSorted && tab.sortOrder === 'desc' ? ArrowDown : ArrowUp;
            const isLast = colIdx === visibleFileColumns.length - 1;
            const isRightAligned = column === 'size' || column === 'created' || column === 'modified';
            return (
              <Tooltip
                key={column}
                label={
                  column === 'extension'
                    ? `${t.pane.columns.extensionTooltip}. ${t.pane.columns.columnHeaderTooltip}`
                    : column === 'attributes'
                      ? `${t.pane.columns.attributesTooltip}. ${t.pane.columns.columnHeaderTooltip}`
                      : t.pane.columns.columnHeaderTooltip
                }
                placement="bottom"
              >
                <div
                  data-file-column-id={column}
                  onPointerDown={event => beginColumnPointerDrag(column, event)}
                  onPointerMove={moveColumnPointerDrag}
                  onPointerUp={finishColumnPointerDrag}
                  onPointerCancel={finishColumnPointerDrag}
                  onClick={() => {
                    if (suppressColumnSortRef.current) return;
                    onSortChange(sortField);
                  }}
                  className={`cyberfiles-column-header-cell group relative flex min-w-0 items-center gap-1 -ml-2 pl-2 transition-colors hover:bg-neutral-800/60 hover:text-neutral-100 ${columnDragActive ? 'cursor-grabbing' : 'cursor-pointer'} ${columnDropTarget === column ? 'bg-cyan-950/70 text-cyan-200' : ''} ${isRightAligned ? 'justify-end' : ''} ${!isLast ? 'border-r border-neutral-800/25' : ''} ${isLast ? '-mr-2 pr-4' : 'pr-2'}`}
                >
                  {isRightAligned ? (
                    <DirectionIcon aria-hidden="true" className={`h-3 w-3 flex-shrink-0 ${isSorted ? 'text-cyan-400' : 'text-neutral-600'}`} />
                  ) : null}
                  <span data-file-column-header={column} className="min-w-0 truncate">{columnLabel(column)}</span>
                  {!isRightAligned ? (
                    <DirectionIcon aria-hidden="true" className={`h-3 w-3 flex-shrink-0 ${isSorted ? 'text-cyan-400' : 'text-neutral-600'}`} />
                  ) : null}
                  {!isLast && resizeHandle(column, columnLabel(column))}
                </div>
              </Tooltip>
            );
          })}
          </div>
        </div>
      )}

      {columnMenuPosition && (
        createPortal(
          <div
            data-file-column-menu
            role="menu"
            aria-label={t.pane.columns.columnSettings}
            className="fixed z-50 min-w-[200px] overflow-hidden rounded-md border border-neutral-700 bg-neutral-950 py-1 shadow-xl shadow-black/50"
            style={{ left: columnMenuPosition.left, top: columnMenuPosition.top }}
          >
            <div className="border-b border-neutral-800 px-3 py-2 text-[11px] font-semibold text-neutral-200">
              {t.pane.columns.columnSettings}
              <span className="mt-0.5 block text-[10px] font-normal normal-case tracking-normal text-neutral-500">{t.pane.columns.manageColumns}</span>
            </div>
            {columnLayout.order.map(column => {
              const isVisible = columnLayout.visible.includes(column);
              return (
                <button
                  key={column}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isVisible}
                  onClick={() => toggleFileColumn(column)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
                >
                  <span aria-hidden="true" className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm border ${isVisible ? 'border-cyan-500 bg-cyan-950 text-cyan-300' : 'border-neutral-600 text-transparent'}`}>✓</span>
                  <span>{columnLabel(column)}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )
      )}

      {createPortal(
        <svg
          ref={mouseGestureTrailRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[90]"
          style={{ display: 'none', width: '100vw', height: '100vh' }}
        >
          <path ref={mouseGestureTrailPathRef} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />
          <circle ref={mouseGestureTrailTipRef} r="5" />
          <text ref={mouseGestureTrailMarkerRef} textAnchor="middle" dominantBaseline="middle" fontSize="23" fontWeight="700" stroke="#020617" strokeWidth="3" paintOrder="stroke" />
        </svg>,
        document.body,
      )}

      {/* 5. File Items Viewport */}
      <div 
        ref={viewportRef}
        data-cyberfiles-pane-viewport={paneId}
        className={`cyberfiles-file-viewport relative min-h-0 w-full flex-1 py-0.5 select-none focus:outline-none ${effectiveViewMode === 'compact' && !hasDedicatedLayout ? 'overflow-x-auto overflow-y-hidden' : 'overflow-x-hidden overflow-y-auto'}`}
        tabIndex={0}
        onWheel={event => {
          if (effectiveViewMode !== 'compact' || event.deltaY === 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
          event.preventDefault();
          const deltaScale = event.deltaMode === 1
            ? 32
            : event.deltaMode === 2
              ? event.currentTarget.clientWidth
              : 1;
          event.currentTarget.scrollLeft += event.deltaY * deltaScale;
        }}
        onScroll={event => {
          const { scrollTop, scrollHeight, clientHeight, scrollLeft, scrollWidth, clientWidth } = event.currentTarget;
          setViewportWindow(previous => previous.top === scrollTop ? previous : { ...previous, top: scrollTop });
          if (!hasMore || isLoadingDirectory || !onLoadMore) return;
          const nearEnd = effectiveViewMode === 'compact'
            ? scrollWidth - scrollLeft - clientWidth <= Math.max(500, clientWidth)
            : scrollHeight - scrollTop - clientHeight <= Math.max(500, clientHeight);
          if (nearEnd) onLoadMore();
        }}
        onClick={handleViewportClick}
        onContextMenu={handleViewportContextMenu}
        onContextMenuCapture={handleMouseGestureContextMenu}
        onDoubleClick={handleViewportDoubleClick}
        onPointerDownCapture={handleMouseGesturePointerDown}
        onPointerMoveCapture={handleMouseGesturePointerMove}
        onPointerUpCapture={finishMouseGesture}
        onPointerCancelCapture={finishMouseGesture}
        onLostPointerCapture={handleMouseGestureLostCapture}
        onPointerDown={handleMarqueePointerDown}
        onPointerMove={handleMarqueePointerMove}
        onPointerUp={finishMarqueeSelection}
        onPointerCancel={finishMarqueeSelection}
      >
        {marqueeBounds && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed z-20 border border-cyan-300/90 bg-cyan-400/15 shadow-[0_0_0_1px_rgba(8,145,178,0.2)]"
            style={marqueeBounds}
          />
        )}
        {tab.flatView && (flatViewStatus?.skippedCount ?? 0) > 0 && (
          <div role="status" className="mx-3 my-2 rounded-md border border-amber-800/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            {t.pane.flatViewIncomplete.replace('{count}', String(flatViewStatus?.skippedCount ?? 0))}
          </div>
        )}
        {showEmptyState && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-10 flex flex-col items-center justify-center gap-2 px-6 text-center text-neutral-500"
            style={paneBoxWidth > 0 ? { width: paneBoxWidth } : undefined}
          >
            {isLoadingDirectory ? (
              <RotateCw className="w-7 h-7 text-cyan-500 animate-spin" />
            ) : isPortableDeviceRoot(tab.currentPath) && !tab.filterQuery.trim() ? (
              <Smartphone className="w-8 h-8 text-emerald-400/70 stroke-[1.5]" />
            ) : (
              <Folder className="w-8 h-8 text-neutral-600 stroke-[1.5]" />
            )}
            <div className="text-xs">
              {isLoadingDirectory
                ? t.pane.loadingFolder
                : flatViewStatus?.error
                  ? t.pane.flatViewLoadFailed
                  : tab.filterQuery.trim()
                    ? t.pane.filterNoResults
                    : isPortableDeviceRoot(tab.currentPath)
                      ? t.pane.portableEmptyTitle
                      : tab.currentPath
                        ? (isRecentLocation ? t.pane.recentsEmpty : t.pane.emptyFolder)
                        : t.pane.noFolderOpen}
            </div>
            {!isLoadingDirectory && !tab.filterQuery && isPortableDeviceRoot(tab.currentPath) && (
              <>
                <div className="max-w-xs text-[11px] text-neutral-400">{t.pane.portableEmptyHint}</div>
                <button
                  type="button"
                  onClick={() => onRefresh ? onRefresh() : onNavigate(tab.currentPath)}
                  className="pointer-events-auto mt-1 inline-flex items-center gap-1.5 rounded-md border border-neutral-700 bg-neutral-900/80 px-3 py-1.5 text-[11px] font-medium text-neutral-200 transition-colors hover:border-cyan-500/60 hover:text-cyan-200"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{t.pane.portableEmptyRefresh}</span>
                </button>
              </>
            )}
            {!isLoadingDirectory && !tab.filterQuery && tab.currentPath && !isSystemHome && !isRecycleBin && !isRecentLocation && !isPortableDeviceRoot(tab.currentPath) && getParentPath(tab.currentPath) !== tab.currentPath && (
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-neutral-800 bg-neutral-900/60 px-2.5 py-1 text-[11px] tracking-wide text-neutral-500">
                <CornerUpLeft className="h-3 w-3 text-cyan-500/80" aria-hidden="true" />
                <span>{emptyAreaDoubleClickNavigatesUp ? t.pane.emptyFolderDoubleClickHint : t.pane.emptyFolderBackspaceHint}</span>
              </div>
            )}
            {tab.filterQuery && (
              <button
                onClick={() => onFilterChange('')}
                className="pointer-events-auto text-[11px] text-cyan-400 hover:underline"
              >
                {t.pane.clearFilter}
              </button>
            )}
          </div>
        )}
        <div className={`min-h-full ${isSystemHome || isNetworkLocation ? 'px-2' : 'px-4'} ${effectiveViewMode === 'compact' && !hasDedicatedLayout ? 'h-full w-max min-w-full' : ''}`}>
        {showEmptyState ? null : isSystemHome ? (
          <div className="cyberfiles-system-home space-y-5 py-3 sm:py-4">
            {quickAccessItemCount > 0 && (
              <section>
                {sectionHeading('folders', t.pane.systemFolders.replace('{count}', String(quickAccessItemCount)))}
                <div id={`${paneId}-system-home-folders-content`} style={{ display: collapsedSystemHomeSections.folders ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {systemFolders.map(item => renderSystemHomeCard(item, files.indexOf(item), 'folder'))}
                  {customQuickAccessItems.map(renderQuickAccessCard)}
                </div>
              </section>
            )}
            {deviceVolumes.length > 0 && (
              <section>
                {sectionHeading('devices', t.pane.systemDevices.replace('{count}', String(deviceVolumes.length)))}
                <div id={`${paneId}-system-home-devices-content`} style={{ display: collapsedSystemHomeSections.devices ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {deviceVolumes.map(item => renderSystemHomeCard(item, files.indexOf(item), 'drive'))}
                </div>
              </section>
            )}
            {systemNetworkItemCount > 0 && (
              <section>
                {sectionHeading('network', t.pane.systemNetwork.replace('{count}', String(systemNetworkItemCount)))}
                <div id={`${paneId}-system-home-network-content`} style={{ display: collapsedSystemHomeSections.network ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {showSystemHomeNetworkCard && (
                    <Tooltip label={t.pane.networkSubtitle} placement="top" boundary=".cyberfiles-file-viewport">
                      <button
                        type="button"
                        onClick={event => handleSystemHomeShortcutClick(event, 'system-home-network-lan', () => onNavigate(NETWORK_PATH))}
                        onDoubleClick={() => handleSystemHomeShortcutDoubleClick(() => onNavigate(NETWORK_PATH))}
                        style={{ cursor: singleClickOpens ? 'pointer' : 'default' }}
                        className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${
                          selectedSystemHomeShortcutId === 'system-home-network-lan'
                            ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                            : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'
                        }`}
                      >
                        <span data-system-home-icon="network" className="cyberfiles-system-home-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-indigo-400/10 text-indigo-300">
                          <Network className="h-7 w-7" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="cyberfiles-system-home-name block truncate text-xs font-medium text-neutral-100">{t.pane.networkTitle}</span>
                          <span className="mt-1 block truncate text-[10px] text-neutral-400">{t.pane.networkSubtitle}</span>
                        </span>
                      </button>
                    </Tooltip>
                  )}
                  {networkVolumes.map(item => renderSystemHomeCard(item, files.indexOf(item), 'network'))}
                </div>
              </section>
            )}
            {visibleWindowsSpecialFolders.length > 0 && (
              <section>
                {sectionHeading('advancedWindowsFolders', t.pane.systemAdvancedWindowsFolders.replace('{count}', String(visibleWindowsSpecialFolders.length)))}
                <div id={`${paneId}-system-home-advancedWindowsFolders-content`} style={{ display: collapsedSystemHomeSections.advancedWindowsFolders ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {visibleWindowsSpecialFolders.map(renderWindowsSpecialFolderCard)}
                </div>
              </section>
            )}
          </div>
        ) : isNetworkLocation ? (
          <div className="cyberfiles-system-home space-y-5 py-3 sm:py-4">
            <div className="rounded-xl border border-neutral-800/90 bg-neutral-950/75 p-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-950/40 text-cyan-300">
                    <Network className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-neutral-100">{t.pane.networkTitle}</div>
                    <div className="truncate text-[11px] text-neutral-400">{t.pane.networkSubtitle}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onExportSavedNetworkHosts && savedNetworkHosts.length > 0 && (
                    <Tooltip label={t.pane.networkExportHostsTooltip} placement="bottom">
                      <button
                        type="button"
                        onClick={() => onExportSavedNetworkHosts()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 text-[11px] font-medium text-neutral-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t.pane.networkExportHostsButton}</span>
                      </button>
                    </Tooltip>
                  )}
                  {onImportSavedNetworkHosts && (
                    <Tooltip label={t.pane.networkImportHostsTooltip} placement="bottom">
                      <button
                        type="button"
                        onClick={() => setShowImportNetworkHosts(prev => !prev)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                          showImportNetworkHosts
                            ? 'border-cyan-500/60 bg-cyan-950/50 text-cyan-200'
                            : 'border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-cyan-500/50 hover:text-cyan-200'
                        }`}
                      >
                        <FileCode className="h-3.5 w-3.5" />
                        <span>{t.pane.networkImportHostsButton}</span>
                      </button>
                    </Tooltip>
                  )}
                  {onRequestMapNetworkDrive && (
                    <button
                      type="button"
                      onClick={() => onRequestMapNetworkDrive()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-950/45 px-2.5 text-[11px] font-medium text-indigo-200 transition-colors hover:border-indigo-400/70 hover:bg-indigo-900/50 hover:text-indigo-100"
                    >
                      <HardDrive className="h-3.5 w-3.5" />
                      <span>{t.pane.networkMapDriveButton}</span>
                    </button>
                  )}
                  {onRefresh && (
                    <Tooltip label={t.pane.networkRefreshTooltip} placement="bottom">
                      <button
                        type="button"
                        disabled={isLoadingNetwork}
                        onClick={() => onRefresh()}
                        aria-label={t.pane.networkRefreshTooltip}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 text-[11px] font-medium text-neutral-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-200 disabled:cursor-wait disabled:opacity-50"
                      >
                        <RotateCw className={`h-3.5 w-3.5 ${isLoadingNetwork ? 'animate-spin text-cyan-400' : ''}`} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
              {showImportNetworkHosts && onImportSavedNetworkHosts && (
                <div className="mt-3 space-y-2 rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5">
                  <textarea
                    value={importNetworkHostsText}
                    onChange={event => setImportNetworkHostsText(event.target.value)}
                    placeholder={t.pane.networkImportHostsPlaceholder}
                    aria-label={t.pane.networkImportHostsPlaceholder}
                    rows={3}
                    className="w-full rounded-md border border-neutral-700 bg-neutral-950 p-2 font-mono text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-cyan-500/70"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportNetworkHosts(false);
                        setImportNetworkHostsText('');
                      }}
                      className="rounded-md border border-neutral-700 bg-neutral-800/80 px-2.5 py-1 text-xs text-neutral-300 transition-colors hover:bg-neutral-800"
                    >
                      {t.core.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={!importNetworkHostsText.trim()}
                      onClick={() => {
                        if (onImportSavedNetworkHosts(importNetworkHostsText)) {
                          setShowImportNetworkHosts(false);
                          setImportNetworkHostsText('');
                        }
                      }}
                      className="rounded-md border border-cyan-500/60 bg-cyan-950/70 px-2.5 py-1 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-400 hover:bg-cyan-900/70 disabled:opacity-40"
                    >
                      {t.pane.networkImportHostsApply}
                    </button>
                  </div>
                </div>
              )}
              <form
                onSubmit={event => {
                  event.preventDefault();
                  const trimmed = networkHostInput.trim();
                  if (!trimmed) return;
                  if (onConnectNetworkHost) {
                    onConnectNetworkHost(trimmed);
                    setNetworkHostInput('');
                  } else {
                    onNavigate(trimmed);
                    setNetworkHostInput('');
                  }
                }}
                className="mt-3 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={networkHostInput}
                  onChange={event => setNetworkHostInput(event.target.value)}
                  placeholder={t.pane.networkConnectPlaceholder}
                  aria-label={t.pane.networkConnectPlaceholder}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-neutral-800 bg-neutral-900/90 px-3 font-sans text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors focus:border-cyan-500/70"
                />
                <button
                  type="submit"
                  disabled={!networkHostInput.trim()}
                  className="inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-950/60 px-3 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-400 hover:bg-cyan-900/60 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>{t.pane.networkConnectButton}</span>
                </button>
              </form>
            </div>

            {combinedNetworkHosts.length > 0 && (
              <section>
                <button
                  type="button"
                  aria-expanded={!collapsedNetworkSections.hosts}
                  onClick={() => setCollapsedNetworkSections(prev => ({ ...prev, hosts: !prev.hosts }))}
                  className="collapse-toggle mb-2 flex w-full cursor-pointer items-center gap-2 rounded-lg py-2 text-left text-[11px] font-semibold text-neutral-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
                >
                  <ChevronDown data-collapse-chevron="true" className={`h-3.5 w-3.5 flex-shrink-0 text-neutral-500 transition-transform ${collapsedNetworkSections.hosts ? '-rotate-90' : ''}`} />
                  <span className="whitespace-nowrap">{t.pane.networkHostsSection.replace('{count}', String(combinedNetworkHosts.length))}</span>
                  <span data-collapse-rule="true" className="h-px flex-1 bg-neutral-800" />
                </button>
                <div style={{ display: collapsedNetworkSections.hosts ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {combinedNetworkHosts.map(host => {
                    const shortcutId = `network-host:${host.id}`;
                    const isSaved = host.isSaved;
                    const isPinned = host.pinned === true;
                    const isEditing = editingHostPath === host.path.toLowerCase();
                    const isSelected = selectedSystemHomeShortcutId === shortcutId;
                    const displayLabel = host.alias || host.name;
                    const secondaryText = host.note || host.comment;
                    const hostStatus = networkHostStatuses?.[host.path.toLowerCase()];
                    const statusLabel = hostStatus?.checking
                      ? t.pane.networkHostStatusChecking
                      : hostStatus?.online === true
                        ? (hostStatus.latencyMs !== undefined
                            ? t.pane.networkHostStatusOnlineLatency.replace('{ms}', String(hostStatus.latencyMs))
                            : t.pane.networkHostStatusOnline)
                        : hostStatus?.online === false
                          ? t.pane.networkHostStatusOffline
                          : undefined;
                    const tooltipText = [
                      host.alias ? `${host.alias} (${host.path})` : host.path,
                      statusLabel,
                      secondaryText,
                    ].filter(Boolean).join(' · ');

                    const startEditingHost = () => {
                      setEditingHostPath(host.path.toLowerCase());
                      setEditingHostAlias(host.alias ?? '');
                      setEditingHostNote(host.note ?? '');
                    };

                    const cancelEditingHost = () => {
                      setEditingHostPath(null);
                      setEditingHostAlias('');
                      setEditingHostNote('');
                    };

                    const commitEditingHost = () => {
                      onUpdateSavedNetworkHost?.(host.path, {
                        alias: editingHostAlias.trim() || undefined,
                        note: editingHostNote.trim() || undefined,
                      });
                      cancelEditingHost();
                    };

                    if (isEditing) {
                      return (
                        <div
                          key={host.id}
                          onClick={event => event.stopPropagation()}
                          onDoubleClick={event => event.stopPropagation()}
                          className="cyberfiles-system-home-card flex flex-col gap-2 rounded-lg border border-cyan-500/60 bg-neutral-900/80 px-3 py-2.5 shadow-sm"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-[11px] font-medium text-cyan-300">{host.path}</span>
                            <div className="flex items-center gap-1">
                              <Tooltip label={t.pane.networkSaveHostMetadata} placement="top">
                                <button
                                  type="button"
                                  aria-label={t.pane.networkSaveHostMetadata}
                                  onClick={commitEditingHost}
                                  className="rounded p-1 text-emerald-400 transition-colors hover:bg-neutral-800 hover:text-emerald-300"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                              <Tooltip label={t.pane.networkCancelHostMetadata} placement="top">
                                <button
                                  type="button"
                                  aria-label={t.pane.networkCancelHostMetadata}
                                  onClick={cancelEditingHost}
                                  className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            <input
                              type="text"
                              value={editingHostAlias}
                              maxLength={80}
                              autoFocus
                              onChange={event => setEditingHostAlias(event.target.value)}
                              onKeyDown={event => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  commitEditingHost();
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelEditingHost();
                                }
                              }}
                              placeholder={t.pane.networkHostAliasPlaceholder}
                              aria-label={t.pane.networkHostAliasPlaceholder}
                              className="h-7 w-full rounded border border-neutral-700 bg-neutral-950 px-2 text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-cyan-500/70"
                            />
                            <input
                              type="text"
                              value={editingHostNote}
                              maxLength={160}
                              onChange={event => setEditingHostNote(event.target.value)}
                              onKeyDown={event => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  commitEditingHost();
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelEditingHost();
                                }
                              }}
                              placeholder={t.pane.networkHostNotePlaceholder}
                              aria-label={t.pane.networkHostNotePlaceholder}
                              className="h-7 w-full rounded border border-neutral-700 bg-neutral-950 px-2 text-xs text-neutral-100 placeholder-neutral-500 outline-none focus:border-cyan-500/70"
                            />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <Tooltip key={host.id} label={tooltipText} placement="top" boundary=".cyberfiles-file-viewport">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={event => handleSystemHomeShortcutClick(event as unknown as React.MouseEvent<HTMLButtonElement>, shortcutId, () => onNavigate(host.path))}
                          onDoubleClick={() => handleSystemHomeShortcutDoubleClick(() => onNavigate(host.path))}
                          onKeyDown={event => {
                            if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                              event.preventDefault();
                              onNavigate(host.path);
                            }
                          }}
                          style={{ cursor: singleClickOpens ? 'pointer' : 'default' }}
                          className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${
                            isSelected
                              ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                              : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'
                          }`}
                        >
                          <span data-system-home-icon="network" className="cyberfiles-system-home-icon relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-cyan-400/10 text-cyan-300">
                            <Server className="h-6 w-6" />
                            {hostStatus && (
                              <span
                                aria-hidden="true"
                                className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-neutral-950 ${
                                  hostStatus.checking
                                    ? 'animate-pulse bg-cyan-400'
                                    : hostStatus.online
                                      ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
                                      : 'bg-neutral-500'
                                }`}
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="cyberfiles-system-home-name truncate text-xs font-medium text-neutral-100">{displayLabel}</span>
                              {host.alias && (
                                <span className="truncate font-mono text-[10px] text-neutral-400">({host.name})</span>
                              )}
                              {isPinned ? (
                                <span className="inline-flex flex-shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-950/35 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                                  <Pin className="h-2.5 w-2.5" />
                                  <span>{t.pane.networkPinnedHostBadge}</span>
                                </span>
                              ) : (
                                <span className="flex-shrink-0 rounded border border-cyan-500/25 bg-cyan-950/35 px-1.5 py-0.5 text-[9px] font-medium text-cyan-300/90">
                                  {isSaved ? t.pane.networkSavedHostBadge : t.pane.networkHostBadge}
                                </span>
                              )}
                              {hostStatus && (
                                <span
                                  className={`inline-flex flex-shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                                    hostStatus.checking
                                      ? 'border-neutral-700/80 bg-neutral-900/70 text-neutral-400'
                                      : hostStatus.online
                                        ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-300'
                                        : 'border-neutral-700/70 bg-neutral-900/60 text-neutral-400'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      hostStatus.checking
                                        ? 'animate-pulse bg-cyan-400'
                                        : hostStatus.online
                                          ? 'bg-emerald-400'
                                          : 'bg-neutral-500'
                                    }`}
                                  />
                                  <span>
                                    {hostStatus.checking
                                      ? t.pane.networkHostStatusChecking
                                      : hostStatus.online
                                        ? t.pane.networkHostStatusOnline
                                        : t.pane.networkHostStatusOffline}
                                  </span>
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block truncate text-[10px] text-neutral-400">
                              {secondaryText ? `${host.path} · ${secondaryText}` : host.path}
                            </span>
                          </span>
                          {onTogglePinNetworkHost && (
                            <Tooltip label={isPinned ? t.pane.networkUnpinHostTooltip : t.pane.networkPinHostTooltip} placement="top">
                              <button
                                type="button"
                                aria-label={`${isPinned ? t.pane.networkUnpinHostTooltip : t.pane.networkPinHostTooltip}: ${displayLabel}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  onTogglePinNetworkHost(host.path);
                                }}
                                className={`rounded p-1 transition-opacity hover:bg-neutral-800 ${
                                  isPinned
                                    ? 'text-amber-300 opacity-90 hover:text-amber-200'
                                    : 'text-neutral-500 opacity-0 hover:text-amber-300 group-hover:opacity-100 focus-visible:opacity-100'
                                }`}
                              >
                                {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                              </button>
                            </Tooltip>
                          )}
                          {onUpdateSavedNetworkHost && (
                            <Tooltip label={t.pane.networkEditHostTooltip} placement="top">
                              <button
                                type="button"
                                aria-label={`${t.pane.networkEditHostTooltip}: ${displayLabel}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  startEditingHost();
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-cyan-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                          {onRequestNetworkAuth && (
                            <Tooltip label={t.pane.networkAuthenticateTooltip} placement="top">
                              <button
                                type="button"
                                aria-label={`${t.pane.networkAuthenticateTooltip}: ${displayLabel}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  onRequestNetworkAuth(host.path);
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-cyan-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                          {isSaved && onRemoveSavedNetworkHost && (
                            <Tooltip label={t.pane.networkRemoveSavedHost} placement="top">
                              <button
                                type="button"
                                aria-label={`${t.pane.networkRemoveSavedHost}: ${displayLabel}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  onRemoveSavedNetworkHost(host.path);
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-rose-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      </Tooltip>
                    );
                  })}
                </div>
              </section>
            )}

            {visibleNetworkShares.length > 0 && (
              <section>
                <button
                  type="button"
                  aria-expanded={!collapsedNetworkSections.shares}
                  onClick={() => setCollapsedNetworkSections(prev => ({ ...prev, shares: !prev.shares }))}
                  className="collapse-toggle mb-2 flex w-full cursor-pointer items-center gap-2 rounded-lg py-2 text-left text-[11px] font-semibold text-neutral-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
                >
                  <ChevronDown data-collapse-chevron="true" className={`h-3.5 w-3.5 flex-shrink-0 text-neutral-500 transition-transform ${collapsedNetworkSections.shares ? '-rotate-90' : ''}`} />
                  <span className="whitespace-nowrap">{t.pane.networkSharesSection.replace('{count}', String(visibleNetworkShares.length))}</span>
                  <span data-collapse-rule="true" className="h-px flex-1 bg-neutral-800" />
                </button>
                <div style={{ display: collapsedNetworkSections.shares ? 'none' : undefined }} className="cyberfiles-system-home-grid grid grid-cols-1 gap-1.5">
                  {visibleNetworkShares.map(resource => {
                    const shortcutId = `network-share:${resource.id}`;
                    const isSelected = selectedSystemHomeShortcutId === shortcutId;
                    const badgeLabel = resource.kind === 'mapped-drive' && resource.driveLetter
                      ? t.pane.networkMappedDriveBadge.replace('{drive}', resource.driveLetter)
                      : resource.kind === 'shortcut'
                        ? t.pane.networkShortcutBadge
                        : t.pane.networkShareBadge;
                    return (
                      <Tooltip key={resource.id} label={resource.path} placement="top" boundary=".cyberfiles-file-viewport">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={event => handleSystemHomeShortcutClick(event as unknown as React.MouseEvent<HTMLButtonElement>, shortcutId, () => onNavigate(resource.path))}
                          onDoubleClick={() => handleSystemHomeShortcutDoubleClick(() => onNavigate(resource.path))}
                          onKeyDown={event => {
                            if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                              event.preventDefault();
                              onNavigate(resource.path);
                            }
                          }}
                          style={{ cursor: singleClickOpens ? 'pointer' : 'default' }}
                          className={`cyberfiles-system-home-card group flex min-h-[68px] w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-all ${
                            isSelected
                              ? 'border-cyan-500/60 bg-cyan-950/45 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                              : 'border-transparent bg-neutral-900/35 hover:border-neutral-700/80 hover:bg-neutral-800/70'
                          }`}
                        >
                          <span data-system-home-icon="network" className="cyberfiles-system-home-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-indigo-400/10 text-indigo-300">
                            {resource.kind === 'mapped-drive' ? <HardDrive className="h-6 w-6" /> : <FolderOpen className="h-6 w-6" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="cyberfiles-system-home-name truncate text-xs font-medium text-neutral-100">{resource.name}</span>
                              <span className="flex-shrink-0 rounded border border-indigo-500/25 bg-indigo-950/35 px-1.5 py-0.5 text-[9px] font-medium text-indigo-300/90">
                                {badgeLabel}
                              </span>
                            </span>
                            <span className="mt-1 block truncate text-[10px] text-neutral-400">{resource.path}</span>
                          </span>
                          {resource.kind !== 'mapped-drive' && onRequestMapNetworkDrive && isUncPath(resource.path) && !isUncServerRoot(resource.path) && (
                            <Tooltip label={t.pane.networkMapShareTooltip} placement="top">
                              <button
                                type="button"
                                aria-label={`${t.pane.networkMapShareTooltip}: ${resource.name}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  onRequestMapNetworkDrive(resource.path);
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-indigo-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <HardDrive className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                          {onRequestNetworkAuth && isUncPath(resource.path) && (
                            <Tooltip label={t.pane.networkAuthenticateTooltip} placement="top">
                              <button
                                type="button"
                                aria-label={`${t.pane.networkAuthenticateTooltip}: ${resource.name}`}
                                onClick={event => {
                                  event.stopPropagation();
                                  onRequestNetworkAuth(resource.path);
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-cyan-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                          {resource.kind === 'mapped-drive' && resource.driveLetter && onDisconnectNetworkDrive && (
                            <Tooltip label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', resource.driveLetter)} placement="top">
                              <button
                                type="button"
                                aria-label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', resource.driveLetter)}
                                onClick={event => {
                                  event.stopPropagation();
                                  onDisconnectNetworkDrive(resource.driveLetter!);
                                }}
                                className="rounded p-1 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-rose-300 group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Unplug className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      </Tooltip>
                    );
                  })}
                </div>
              </section>
            )}

            {combinedNetworkHosts.length === 0 && visibleNetworkShares.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-neutral-800/70 bg-neutral-950/40 px-6 py-10 text-center text-neutral-400">
                {isLoadingNetwork ? (
                  <>
                    <RotateCw className="h-6 w-6 animate-spin text-cyan-400" />
                    <span className="text-xs">{t.pane.networkLoading}</span>
                  </>
                ) : (
                  <>
                    <Network className="h-7 w-7 text-neutral-600" />
                    <span className="max-w-md text-xs">{networkFilterQuery ? t.pane.filterNoResults : t.pane.networkEmpty}</span>
                  </>
                )}
              </div>
            )}
          </div>
        ) : effectiveViewMode === 'details' ? (
          <div
            className={`cyberfiles-details-list min-h-full border-x border-b border-neutral-800/80 bg-neutral-950/50 py-1 shadow-inner overflow-hidden ${detailsWidthLocked ? '' : 'cyberfiles-details-list-bleed'}`}
            style={detailsWidthLocked ? { width: detailsContentWidth } : undefined}
          >
            {renderGroups.map(group => {
              const groupCollapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
              const groupCollapsed = collapsedGroups[groupCollapseKey] === true;
              return (
              <React.Fragment key={`file-group-${groupCollapseKey}`}>
              {group.renderHeading && renderFileGroupHeading(group)}
              {group.before > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.before }} />}
              {!groupCollapsed && group.visibleItems.map(item => {
              const idx = fileIndexById.get(item.id) ?? 0;
              const graphWidths = relativeGraphWidths.get(item.id);

              return (
                <DetailsFileRow
                  key={item.id}
                  item={item}
                  index={idx}
                  isSelected={visibleSelectedIdSet.has(item.id)}
                  isFocused={isActive && tab.focusedId === item.id}
                  isEditing={editingItemId === item.id}
                  isHidden={isHiddenItem(item)}
                  isRecentlyChanged={isRecentlyChanged(item)}
                  isRecentlyActive={hasRecentActivity(item)}
                  isExplorerException={isExplorerExceptionItem(item)}
                  folderSizeState={folderSizeStates[item.id]}
                  folderChildCountState={folderChildCounts[item.id]}
                  nativeIcon={!item.isFolder && nativeFileIconState.scope === nativeFileIconScope ? nativeFileIconState.byItemId[item.id] : undefined}
                  nativeThumbnail={nativeThumbnailState.scope === nativeThumbnailScope ? nativeThumbnailState.byItemId[item.id] : undefined}
                  columns={visibleFileColumns}
                  gridTemplateColumns={fileGridTemplateColumns}
                  rowWidth={detailsContentWidth}
                  sizeGraphWidth={graphWidths?.size}
                  createdGraphWidth={graphWidths?.created}
                  modifiedGraphWidth={graphWidths?.modified}
                  config={detailsRowConfig}
                  handlers={detailsRowHandlers}
                />
              );
              })}
              {group.after > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.after }} />}
              </React.Fragment>
              );
            })}
          </div>
        ) : effectiveViewMode === 'compact' ? (
          <div className="flex h-full w-max min-w-full items-start gap-4 py-1.5">
            {renderGroups.map(group => {
              const groupCollapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
              const groupCollapsed = collapsedGroups[groupCollapseKey] === true;
              return <section key={`compact-group-${groupCollapseKey}`} className="flex h-full min-w-64 flex-col">
              {group.renderHeading && renderFileGroupHeading(group)}
              <div
                className="grid grid-flow-col content-start gap-x-2 gap-y-1"
                style={{ gridTemplateRows: `repeat(${compactRowCount}, 30px)`, gridAutoColumns: '16rem' }}
              >
              {!groupCollapsed && group.visibleItems.map(item => {
              const idx = fileIndexById.get(item.id) ?? 0;
              const isSelected = visibleSelectedIdSet.has(item.id);
              return (
                <div
                  key={item.id}
                  data-file-item="true"
                  data-file-id={item.id}
                  data-selected={isSelected ? 'true' : undefined}
                  data-focused={isActive && tab.focusedId === item.id ? 'true' : undefined}
                  data-file-drop-path={item.isFolder && !item.recycleBinId && isValidDropDestinationPath(item.path) ? item.path : undefined}
                  data-file-drop-raw-path={item.isFolder && !item.recycleBinId ? item.path : undefined}
                  onPointerDown={event => beginFilePointerDrag(event, item)}
                  onClick={event => { handleItemClick(event, item, idx); handleConfiguredSingleClick(event, item); }}
                  onDoubleClick={() => handleConfiguredDoubleClick(item)}
                  onContextMenu={event => handleFileItemContextMenu(event, item)}
                  style={{ cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...getItemBackgroundStyle(item, isSelected) }}
                  className={`cyberfiles-file-row cyberfiles-compact-file-item relative flex min-w-0 h-[calc(30px*var(--lister-text-scale,1))] items-center gap-2 rounded-md border border-transparent px-2 py-1 text-[calc(12px*var(--lister-text-scale,1))] ${
                    isSelected
                      ? 'text-neutral-100'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  <span className="flex-shrink-0">{getDisplayFileIcon(item)}</span>
                  {editingItemId === item.id ? (
                    renderInlineRenameInput(item, 'min-w-0 flex-1')
                  ) : (
                    <Tooltip
                      label={renderItemTooltip(item)}
                      placement="top"
                      boundary=".cyberfiles-file-viewport"
                      onOpen={item.isFolder ? () => handleFolderTooltipOpen(item) : undefined}
                      onClose={item.isFolder ? () => handleFolderTooltipClose(item) : undefined}
                    >
                      <span className="min-w-0 flex-1">
                        <span data-file-name="true" className="inline-block max-w-full truncate" style={getItemNameStyle(item, isSelected)}>{getDisplayItemName(item, showFileExtensions)}</span>
                        {flatParentLabel(item) && <span className="ml-1 inline-block max-w-[45%] align-bottom truncate font-sans text-[calc(10px*var(--lister-text-scale,1))] text-neutral-500">· {flatParentLabel(item)}</span>}
                      </span>
                    </Tooltip>
                  )}
                  {renderFolderStatusBadge(item)}
                  {!item.isFolder && <span className="flex-shrink-0 font-sans text-[calc(10px*var(--lister-text-scale,1))] text-neutral-500">{formatFileSize(item.size)}</span>}
                </div>
              );
              })}
              </div>
              </section>;
            })}
          </div>
        ) : effectiveViewMode === 'tiles' ? (
          /* Tiles view: Explorer-style horizontal cards, preview on the left and the
             metadata block on the right, riding the same virtualized grid machinery as
             the icons view (fixed h-28 cells keep the row math exact). */
          <div className="grid gap-3 py-2" style={{ gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` }}>
            {renderGroups.map(group => {
              const groupCollapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
              const groupCollapsed = collapsedGroups[groupCollapseKey] === true;
              return <React.Fragment key={`tiles-group-${groupCollapseKey}`}>
              {group.renderHeading && renderFileGroupHeading(group)}
              {group.before > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.before }} />}
              {!groupCollapsed && group.visibleItems.map(item => {
              const idx = fileIndexById.get(item.id) ?? 0;
              const isSelected = visibleSelectedIdSet.has(item.id);

              return (
                <Tooltip
                  key={item.id}
                  label={renderItemTooltip(item)}
                  placement="top"
                  boundary=".cyberfiles-file-viewport"
                  disabled={editingItemId === item.id}
                  onOpen={item.isFolder ? () => handleFolderTooltipOpen(item) : undefined}
                  onClose={item.isFolder ? () => handleFolderTooltipClose(item) : undefined}
                >
                <div
                  data-file-item="true"
                  data-file-id={item.id}
                  data-selected={isSelected ? 'true' : undefined}
                  data-focused={isActive && tab.focusedId === item.id ? 'true' : undefined}
                  data-file-drop-path={item.isFolder && !item.recycleBinId && isValidDropDestinationPath(item.path) ? item.path : undefined}
                  data-file-drop-raw-path={item.isFolder && !item.recycleBinId ? item.path : undefined}
                  onPointerDown={event => beginFilePointerDrag(event, item)}
                  onClick={(e) => { handleItemClick(e, item, idx); handleConfiguredSingleClick(e, item); }}
                  onDoubleClick={() => handleConfiguredDoubleClick(item)}
                  onContextMenu={event => handleFileItemContextMenu(event, item)}
                  style={{ cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...getItemBackgroundStyle(item, isSelected) }}
                  className={`cyberfiles-tile-file-item relative flex min-w-0 ${virtualizeFiles ? tileZoomPreset.cellHeight : ''} items-center gap-3 overflow-hidden rounded-lg border border-transparent p-2.5 text-left cursor-pointer ${
                    isSelected
                      ? 'text-neutral-100'
                      : 'bg-neutral-950/30 text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  {/* Tiles previews stay unframed like the grid: folder photo stacks float
                     whole, thumbnails fill the preview square, icons float unframed. The
                     preview square follows the same zoom level as the grid cells. */}
                  <div className={`flex ${tileZoomPreset.previewHeight} ${tileZoomPreset.previewWidth} flex-shrink-0 items-center justify-center`}>
                    {thumbnailsEnabled && item.type === 'image' && !SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name)) ? (
                      <ImageFileThumbnail item={item} fallback={fileTypeGlyph(item.type, item.isFolder)} className="h-full w-full" framed={false} />
                    ) : thumbnailsEnabled && item.isFolder && !getCustomFolderIcon(item.path, customFolderIcons ?? {}) ? (
                      nativeThumbnailState.scope === nativeThumbnailScope && nativeThumbnailState.byItemId[item.id]
                        ? <img src={nativeThumbnailState.byItemId[item.id]} alt="" aria-hidden="true" draggable={false} className="max-h-full max-w-full object-contain" />
                        : getDisplayFileIcon(item, 'large', tileZoomPreset.folderScale)
                    ) : thumbnailsEnabled && !item.isFolder && isShellThumbnailCandidate(item) ? (
                      <VideoFrameThumbnail
                        item={item}
                        shellThumbnail={nativeThumbnailState.scope === nativeThumbnailScope ? nativeThumbnailState.byItemId[item.id] : undefined}
                        fallback={getDisplayFileIcon(item, 'large', tileZoomPreset.fileScale)}
                        className="h-full w-full"
                      />
                    ) : (
                      getDisplayFileIcon(item, 'large', item.isFolder ? tileZoomPreset.folderScale : tileZoomPreset.fileScale)
                    )}
                  </div>
                  <div className="min-w-0 flex-1 self-center">
                    {editingItemId === item.id ? (
                      renderInlineRenameInput(item, 'w-full min-w-0')
                    ) : (
                      <span data-file-name="true" className="block w-full break-words text-[calc(12px*var(--lister-text-scale,1))] font-medium leading-snug" style={getItemNameStyle(item, isSelected)}>{getDisplayItemName(item, showFileExtensions)}</span>
                    )}
                    {flatParentLabel(item) && <span className="mt-0.5 block truncate font-sans text-[calc(9px*var(--lister-text-scale,1))] text-neutral-500">{flatParentLabel(item)}</span>}
                    {renderFolderStatusBadge(item)}
                    <span className="mt-1 block truncate font-sans text-[calc(10px*var(--lister-text-scale,1))] text-neutral-400">{getFileTypeLabel(item)}</span>
                    <span className="block truncate font-sans text-[calc(10px*var(--lister-text-scale,1))] text-neutral-500">
                      {!item.isFolder && formatFileSize(item.size)}
                      {item.modifiedAtMs !== undefined || item.modifiedDate ? `${!item.isFolder ? ' · ' : ''}${formatDateTimeForDisplay(item.modifiedAtMs, item.modifiedDate, dateFormat, language)}` : ''}
                    </span>
                  </div>
                </div>
                </Tooltip>
              );
              })}
              {group.after > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.after }} />}
              </React.Fragment>;
            })}
          </div>
        ) : (
          /* Icons / Grid View */
          <div className="grid gap-3 py-2" style={{ gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` }}>
            {renderGroups.map(group => {
              const groupCollapseKey = `${paneId}:${tab.id}:${tab.groupBy}:${group.id}`;
              const groupCollapsed = collapsedGroups[groupCollapseKey] === true;
              return <React.Fragment key={`icons-group-${groupCollapseKey}`}>
              {group.renderHeading && renderFileGroupHeading(group)}
              {group.before > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.before }} />}
              {!groupCollapsed && group.visibleItems.map(item => {
              const idx = fileIndexById.get(item.id) ?? 0;
              const isSelected = visibleSelectedIdSet.has(item.id);

              return (
                <Tooltip
                  key={item.id}
                  label={renderItemTooltip(item)}
                  placement="top"
                  boundary=".cyberfiles-file-viewport"
                  disabled={editingItemId === item.id}
                  onOpen={item.isFolder ? () => handleFolderTooltipOpen(item) : undefined}
                  onClose={item.isFolder ? () => handleFolderTooltipClose(item) : undefined}
                >
                <div
                  data-file-item="true"
                  data-file-id={item.id}
                  data-selected={isSelected ? 'true' : undefined}
                  data-focused={isActive && tab.focusedId === item.id ? 'true' : undefined}
                  data-file-drop-path={item.isFolder && !item.recycleBinId && isValidDropDestinationPath(item.path) ? item.path : undefined}
                  data-file-drop-raw-path={item.isFolder && !item.recycleBinId ? item.path : undefined}
                  onPointerDown={event => beginFilePointerDrag(event, item)}
                  onClick={(e) => { handleItemClick(e, item, idx); handleConfiguredSingleClick(e, item); }}
                  onDoubleClick={() => handleConfiguredDoubleClick(item)}
                  onContextMenu={event => handleFileItemContextMenu(event, item)}
                  style={{ cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...getItemBackgroundStyle(item, isSelected) }}
                  className={`cyberfiles-icon-file-item relative flex min-w-0 ${virtualizeFiles ? iconZoomPreset.cellHeight : ''} flex-col items-center justify-start gap-1.5 rounded-lg border border-transparent p-2.5 text-center cursor-pointer ${
                    isSelected
                      ? 'text-neutral-100'
                      : 'bg-neutral-950/30 text-neutral-300 hover:bg-neutral-800/60'
                  }`}
                >
                  {/* The grid draws previews edge to edge like Explorer: folder photo stacks
                     float whole (object-contain keeps the artwork uncropped), photo and video
                     thumbs fill the cell, and icons without a preview float unframed. */}
                  <div className={`flex ${iconZoomPreset.thumbHeight} w-full items-center justify-center`}>
                    {thumbnailsEnabled && item.type === 'image' && !SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name)) ? (
                      <ImageFileThumbnail item={item} fallback={fileTypeGlyph(item.type, item.isFolder)} className="h-full w-full" framed={false} />
                    ) : thumbnailsEnabled && item.isFolder && !getCustomFolderIcon(item.path, customFolderIcons ?? {}) ? (
                      nativeThumbnailState.scope === nativeThumbnailScope && nativeThumbnailState.byItemId[item.id]
                        ? <img src={nativeThumbnailState.byItemId[item.id]} alt="" aria-hidden="true" draggable={false} className="max-h-full max-w-full object-contain" />
                        : getDisplayFileIcon(item, 'large', folderGlyphScale)
                    ) : thumbnailsEnabled && !item.isFolder && isShellThumbnailCandidate(item) ? (
                      <VideoFrameThumbnail
                        item={item}
                        shellThumbnail={nativeThumbnailState.scope === nativeThumbnailScope ? nativeThumbnailState.byItemId[item.id] : undefined}
                        fallback={getDisplayFileIcon(item, 'large', iconGlyphScale)}
                        className="h-full w-full"
                      />
                    ) : (
                      getDisplayFileIcon(item, 'large', item.isFolder ? folderGlyphScale : iconGlyphScale)
                    )}
                  </div>
                  {editingItemId === item.id ? (
                    renderInlineRenameInput(item, 'w-full min-w-0', 'text-center')
                  ) : (
                    <span className="w-full min-w-0 px-1">
                      <span data-file-name="true" className="inline-block max-w-full truncate text-[calc(11px*var(--lister-text-scale,1))] font-medium" style={getItemNameStyle(item, isSelected)}>{getDisplayItemName(item, showFileExtensions)}</span>
                    </span>
                  )}
                  {flatParentLabel(item) && <span className="w-full truncate px-1 font-sans text-[calc(9px*var(--lister-text-scale,1))] text-neutral-500">{flatParentLabel(item)}</span>}
                  {renderFolderStatusBadge(item)}
                  <span className="mt-0.5 text-[calc(9px*var(--lister-text-scale,1))] font-sans text-neutral-400">
                    {item.isFolder ? t.pane.iconFolderLabel : formatFileSize(item.size)}
                  </span>
                </div>
                </Tooltip>
              );
              })}
              {group.after > 0 && <div aria-hidden="true" className="col-span-full" style={{ height: group.after }} />}
              </React.Fragment>;
            })}
          </div>
        )}
        {hasMore && (
          <div className="flex justify-center border-t border-neutral-800/70 p-3">
            <button
              type="button"
              disabled={isLoadingDirectory}
              onClick={onLoadMore}
              className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-[11px] font-medium text-neutral-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-200 disabled:cursor-wait disabled:opacity-60"
            >
              {isLoadingDirectory ? t.pane.loadingFolder : t.pane.loadMore}
            </button>
          </div>
        )}
        </div>
        </div>
        </div>
      </div>
        </div>
        {tabStripPosition === 'right' && verticalTabStrip}
      </div>

      {tabStripPosition === 'bottom' && tabStrip}

      {/* 6. Footer Status Bar with Mini Storage Distribution Strip */}
      <div className="cyberfiles-pane-status grid h-8 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-t border-neutral-800 bg-neutral-950 px-2.5 font-sans text-[10px] whitespace-nowrap text-neutral-400 select-none">
        <div className="cyberfiles-pane-status-summary flex min-w-0 items-center gap-2.5 overflow-hidden">
          <Tooltip label={t.pane.statusCountHint} placement="top" disabled={statusCountMenuPosition !== null}>
            <button
              ref={statusCountButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={statusCountMenuPosition !== null}
              /* Never takes the focus: the status bar sits outside the pane body that owns the
                 keyboard, so a focused button here would leave typing dead. */
              onMouseDown={event => event.preventDefault()}
              onClick={toggleStatusCountMenu}
              className="flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1 py-0.5 -mx-1 text-neutral-400 outline-none transition-colors hover:bg-neutral-800/70 hover:text-cyan-200 focus-visible:text-cyan-200"
            >
              {itemCountLabel}
              <ChevronUp className={`h-3 w-3 opacity-60 transition-transform duration-150 ${statusCountMenuPosition ? 'rotate-180' : ''}`} />
            </button>
          </Tooltip>
          {selectedFiles.length > 0 ? (
            <>
              <Tooltip label={t.pane.cancelSelection} placement="top" shortcut="Esc">
                <button
                  type="button"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => { onSelectItems([], false, false, true); viewportRef.current?.focus(); }}
                  className="cyberfiles-selected-status-full min-w-0 truncate rounded px-1 py-0.5 text-left font-semibold text-cyan-300 outline-none transition-colors hover:bg-neutral-800/70 hover:text-cyan-100 focus-visible:text-cyan-100"
                >
                  {t.pane.selectedCount.replace('{count}', String(selectedFiles.length))} ({formatFileSize(selectedBytes)})
                </button>
              </Tooltip>
              <Tooltip label={t.pane.cancelSelection} placement="top" shortcut="Esc">
                <button
                  type="button"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => { onSelectItems([], false, false, true); viewportRef.current?.focus(); }}
                  className="cyberfiles-selected-status-compact shrink-0 whitespace-nowrap rounded px-1 py-0.5 font-semibold text-cyan-200 outline-none transition-colors hover:bg-neutral-800/70 hover:text-cyan-100 focus-visible:text-cyan-100"
                >
                  {t.pane.selectedCountCompact.replace('{count}', String(selectedFiles.length))}
                </button>
              </Tooltip>
            </>
          ) : (
            <Tooltip label={t.pane.folderBytesHint} placement="top">
              <span className="shrink-0 cursor-help whitespace-nowrap rounded px-1 py-0.5 text-neutral-500 hidden sm:inline">
                ({formatFileSize(folderBytes)})
              </span>
            </Tooltip>
          )}
          {hasMore && <span className="hidden truncate text-cyan-500/80 2xl:inline">{t.pane.moreItemsAvailable}</span>}
        </div>

        {isActive ? (
          <Tooltip
            placement="top"
            label={(
              <StatusTooltipCard
                icon={paneId === 'left' ? <PanelLeft className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
                title={t.statusBar.activePaneTitle}
                primary={paneId === 'left' ? t.statusBar.leftPane : t.statusBar.rightPane}
                description={t.statusBar.activePaneDescription}
                rows={(isSystemHome ? t.sidebar.thisPc : tab.currentPath) ? [{ label: t.statusBar.currentLocation, value: isSystemHome ? t.sidebar.thisPc : tab.currentPath }] : []}
              />
            )}
          >
            <span
              role="status"
              tabIndex={0}
              aria-label={paneId === 'left' ? t.statusBar.leftPane : t.statusBar.rightPane}
              onMouseDown={event => event.preventDefault()}
              className="cyberfiles-active-pane-badge inline-flex h-5 w-5 cursor-help items-center justify-center justify-self-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-cyan-400/70"
            >
              <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,0.9)]" />
            </span>
          </Tooltip>
        ) : <span />}

        <Tooltip
          placement="top"
          label={(
            <div className="min-w-56 p-0.5 text-left">
              <div className="mb-2 flex items-center gap-2 font-semibold text-neutral-100">
                <Keyboard className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                <span>{t.pane.listerShortcutsTitle}</span>
              </div>
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
                {listerShortcuts.map(shortcut => (
                  <React.Fragment key={shortcut.key}>
                    <TooltipShortcut>{shortcut.key}</TooltipShortcut>
                    <span className="text-neutral-300">{shortcut.label}</span>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
        >
          <span
            role="img"
            tabIndex={0}
            aria-label={t.pane.listerShortcutsTitle}
            className="inline-flex h-6 w-6 shrink-0 cursor-help items-center justify-center justify-self-end rounded border border-neutral-800 bg-neutral-900/70 text-neutral-400 outline-none transition-colors hover:border-cyan-900/70 hover:text-cyan-300 focus-visible:border-cyan-700 focus-visible:text-cyan-200"
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Tooltip>
      </div>
    </div>
  );
};
