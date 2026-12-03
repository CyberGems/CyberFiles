import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  BoxSelect,
  Check,
  ClipboardCopy,
  Clock,
  Copy,
  Eye,
  FolderOpen,
  History,
  Info,
  LayoutDashboard,
  LayoutGrid,
  List,
  MoreHorizontal,
  Palette,
  Pencil,
  Pin,
  RefreshCw,
  RotateCcw,
  Rows3,
  Scaling,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ArchiveExtractionMode, FileItem, ViewMode, type IconZoomLevel } from '../types';
import { KeyboardShortcutContent } from './KeyboardShortcut';
import { useLanguage } from '../locales/LanguageContext';
import { plural } from '../locales/plural';
import { Tooltip } from './Tooltip';
import { usePortalMenuPlacement } from '../hooks/usePortalMenuPlacement';
import {
  addFilterHistoryEntry,
  clearFilterHistory,
  readFilterHistory,
  readPinnedFilters,
  removeFilterHistoryEntry,
  removePinnedFilter,
  subscribeFilterHistory,
  subscribeFilterPins,
  togglePinnedFilter,
} from '../utils/filterHistory';

/* Pane-scoped callbacks. Everything here must act on the pane that renders the bar, never on
   whichever pane happens to be active, so each one receives the pane from the caller. */
export interface PaneSelectionActions {
  isDualPane: boolean;
  isHorizontalDual: boolean;
  /* Which pane renders this bar: it decides where the transfer arrows point, so the right
     pane offers `← Copiar` instead of always pointing right. */
  paneSide: 'left' | 'right';
  transferEnabled: boolean;
  supportsArchiveCreation: boolean;
  supportsArchiveExtraction: boolean;
  propertiesOpen: boolean;
  onDelete: (items: FileItem[]) => void;
  onRename: (item: FileItem) => void;
  onEditAttributes?: (items: FileItem[]) => void;
  onPreview: (item: FileItem) => void;
  onCompress: (items: FileItem[]) => void;
  onExtract: (item: FileItem, mode: ArchiveExtractionMode) => void;
  onCopyPath: (items: FileItem[]) => void;
  onCopyFolderPath: (path: string) => void;
  onCompressCurrentFolder: () => void;
  canCompressCurrentFolder: boolean;
  onCustomizeFolderIcon: (item: FileItem) => void;
  onCustomizeCurrentFolderIcon: () => void;
  onRestore: (items: FileItem[]) => void;
  onCopyToOtherPane: () => void;
  onMoveToOtherPane: () => void;
  onToggleProperties: () => void;
}

interface PaneActionBarProps {
  filterQuery: string;
  filterPlaceholder: string;
  onFilterChange: (query: string) => void;
  /* Focused when type-to-filter starts, so the following keystrokes land in the input. */
  filterInputRef?: React.RefObject<HTMLInputElement | null>;
  /* Returns focus to the list after the filter chip disappears, so typing keeps working. */
  onFocusList?: () => void;
  itemCountLabel: string;
  selectedItems: FileItem[];
  onSetSelection: (ids: string[]) => void;
  /* The three select shortcuts live in this menu so they are reachable in both states: with a
     selection the row only shows the actions on that selection, and the filter field takes the
     room the shortcuts would need. */
  onSelectAll: () => void;
  onInvertSelection: () => void;
  hasSelectableItems: boolean;
  folderPath: string;
  onRefresh?: () => void;
  isRecentLocation?: boolean;
  onClearRecentHistory?: () => void;
  /* The lister modes live in this menu too: they belong to the pane that shows the list. */
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  /* Grid preview zoom, mirroring the Ctrl+wheel shortcut; offered in the icons and tiles views. */
  iconZoom?: IconZoomLevel;
  onIconZoomChange?: (zoom: IconZoomLevel) => void;
  /* Locations that render one dedicated layout (This PC, Network), where the view modes and
     the zoom radios would be no-ops: the menus hide them instead of offering dead entries. */
  viewModesLocked?: boolean;
  actions: PaneSelectionActions;
}

interface ActionEntry {
  key: string;
  label: string;
  /* Longer explanation for the tooltip when the visible label has to stay short. */
  tooltip?: string;
  icon: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /* Menu-only: marks the current choice (the active view mode) instead of disabling it. */
  checked?: boolean;
  onSelect: () => void;
}

const ARCHIVE_EXTENSIONS = ['zip', 'rar'];

/* The row keeps a constant height in both states, so selecting an item never shifts the list
   under the pointer. Labels collapse to icons when the pane is too narrow to hold them. */
export const PaneActionBar: React.FC<PaneActionBarProps> = ({
  filterQuery,
  filterPlaceholder,
  onFilterChange,
  filterInputRef,
  onFocusList,
  itemCountLabel,
  selectedItems,
  onSetSelection,
  onSelectAll,
  onInvertSelection,
  hasSelectableItems,
  folderPath,
  onRefresh,
  isRecentLocation,
  onClearRecentHistory,
  viewMode,
  onChangeViewMode,
  iconZoom,
  onIconZoomChange,
  viewModesLocked = false,
  actions,
}) => {
  const { t, language } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRootRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const localFilterInputRef = useRef<HTMLInputElement | null>(null);
  const filterContainerRef = useRef<HTMLDivElement>(null);
  const filterHistoryRef = useRef<HTMLDivElement>(null);
  const [filterHistory, setFilterHistory] = useState<string[]>(readFilterHistory);
  const [pinnedFilters, setPinnedFilters] = useState<string[]>(readPinnedFilters);
  const [isFilterHistoryOpen, setIsFilterHistoryOpen] = useState(false);
  const [filterHistoryRect, setFilterHistoryRect] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const [highlightedHistoryIndex, setHighlightedHistoryIndex] = useState(-1);

  const setFilterInputNode = useCallback((node: HTMLInputElement | null) => {
    localFilterInputRef.current = node;
    if (filterInputRef) {
      (filterInputRef as React.MutableRefObject<HTMLInputElement | null>).current = node;
    }
  }, [filterInputRef]);

  const measureFilterHistoryRect = useCallback(() => {
    const rect = filterContainerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const nextRect = {
      left: Math.max(8, rect.left),
      top: rect.bottom + 4,
      width: Math.max(180, Math.min(rect.width, window.innerWidth - 16)),
      maxHeight: Math.max(140, Math.min(240, window.innerHeight - rect.bottom - 16)),
    };
    setFilterHistoryRect(nextRect);
    return nextRect;
  }, []);

  useEffect(() => subscribeFilterHistory(setFilterHistory), []);
  useEffect(() => subscribeFilterPins(setPinnedFilters), []);

  const hasAnySavedFilters = pinnedFilters.length > 0 || filterHistory.length > 0;

  const { visiblePinnedFilters, visibleRecentFilters, visibleFilterEntries } = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const pinnedSet = new Set(pinnedFilters.map(entry => entry.toLowerCase()));
    const matchesQuery = (entry: string) => !q || entry.toLowerCase().includes(q);
    const pinned = pinnedFilters.filter(matchesQuery);
    const recent = filterHistory.filter(entry => !pinnedSet.has(entry.toLowerCase()) && matchesQuery(entry));
    const entries = [
      ...pinned.map(value => ({ value, pinned: true })),
      ...recent.map(value => ({ value, pinned: false })),
    ];
    return {
      visiblePinnedFilters: pinned,
      visibleRecentFilters: recent,
      visibleFilterEntries: entries,
    };
  }, [filterHistory, filterQuery, pinnedFilters]);

  useEffect(() => {
    setHighlightedHistoryIndex(-1);
  }, [filterQuery]);

  useEffect(() => {
    const trimmed = filterQuery.trim();
    if (!trimmed) return;
    const timer = window.setTimeout(() => {
      addFilterHistoryEntry(trimmed);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [filterQuery]);

  useEffect(() => {
    if (!isFilterHistoryOpen) return;
    measureFilterHistoryRect();
    const handleOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (filterContainerRef.current?.contains(target) || filterHistoryRef.current?.contains(target)) return;
      setIsFilterHistoryOpen(false);
      setHighlightedHistoryIndex(-1);
    };
    const handleReposition = () => measureFilterHistoryRect();
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isFilterHistoryOpen, measureFilterHistoryRect]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen]);

  /* The menu is portalled to document.body with fixed positioning: the pane and
     app shells clip their own overflow, so an inline menu gets cut off at the
     pane bottom on short windows. */
  const { placement: menuPlacement, armPlacement } = usePortalMenuPlacement({ open: menuOpen, triggerRef: menuTriggerRef, menuRef });

  const toggleMoreActionsMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    armPlacement();
    setMenuOpen(true);
  };

  const hasSelection = selectedItems.length > 0;
  const singleItem = selectedItems.length === 1 ? selectedItems[0] : null;
  const allFromRecycleBin = hasSelection && selectedItems.every(item => Boolean(item.recycleBinId));
  const singleArchive = singleItem && !singleItem.isFolder && ARCHIVE_EXTENSIONS.includes(singleItem.extension.toLowerCase())
    ? singleItem
    : null;
  const singleFolder = singleItem?.isFolder ? singleItem : null;

  /* The transfer target is always the *other* pane, so the arrow points away from this one:
     side by side the right pane points left, stacked the bottom pane points up. */
  const transferDirection: 'right' | 'left' | 'down' | 'up' = actions.isHorizontalDual
    ? (actions.paneSide === 'left' ? 'down' : 'up')
    : (actions.paneSide === 'left' ? 'right' : 'left');
  const TransferArrow = {
    right: ArrowRight,
    left: ArrowLeft,
    down: ArrowDown,
    up: ArrowUp,
  }[transferDirection];
  const copyTransferLabel = {
    right: t.sidebar.copyLeftToRight,
    left: t.sidebar.copyRightToLeft,
    down: t.sidebar.copyTopToBottom,
    up: t.sidebar.copyBottomToTop,
  }[transferDirection];
  const copyTransferHint = {
    right: t.sidebar.copyLeftToRightHint,
    left: t.sidebar.copyRightToLeftHint,
    down: t.sidebar.copyTopToBottomHint,
    up: t.sidebar.copyBottomToTopHint,
  }[transferDirection];
  const moveTransferLabel = {
    right: t.sidebar.moveLeftToRight,
    left: t.sidebar.moveRightToLeft,
    down: t.sidebar.moveTopToBottom,
    up: t.sidebar.moveBottomToTop,
  }[transferDirection];
  const moveTransferHint = {
    right: t.sidebar.moveLeftToRightHint,
    left: t.sidebar.moveRightToLeftHint,
    down: t.sidebar.moveTopToBottomHint,
    up: t.sidebar.moveBottomToTopHint,
  }[transferDirection];

  const selectionTooltip = (
    <div className="space-y-1">
      <p className="font-medium text-neutral-100">
        {plural(language, selectedItems.length, t.sidebar.oneItemSelected, t.sidebar.manyItemsSelected)
          .replace('{count}', String(selectedItems.length))}
      </p>
      <div className="space-y-0.5">
        {selectedItems.slice(0, 5).map(item => (
          <p key={item.id} className="max-w-[220px] truncate font-sans text-[10px] text-neutral-400">{item.name}</p>
        ))}
        {selectedItems.length > 5 && (
          <p className="text-[10px] text-neutral-500">{t.sidebar.moreSelected.replace('{count}', String(selectedItems.length - 5))}</p>
        )}
      </div>
    </div>
  );

  const selectionActions: ActionEntry[] = [];
  if (hasSelection) {
    if (allFromRecycleBin) {
      selectionActions.push({
        key: 'restore',
        label: t.sidebar.restoreSelected,
        icon: <RotateCcw className="h-3.5 w-3.5" />,
        disabled: !selectedItems.every(item => Boolean(item.originalPath)),
        onSelect: () => actions.onRestore(selectedItems),
      });
    } else {
      if (actions.isDualPane) {
        selectionActions.push(
          {
            key: 'copy-to-pane',
            label: copyTransferLabel,
            tooltip: copyTransferHint,
            icon: <Copy className="h-3.5 w-3.5" />,
            disabled: !actions.transferEnabled,
            onSelect: actions.onCopyToOtherPane,
          },
          {
            key: 'move-to-pane',
            label: moveTransferLabel,
            tooltip: moveTransferHint,
            icon: <TransferArrow className="h-3.5 w-3.5" />,
            disabled: !actions.transferEnabled,
            onSelect: actions.onMoveToOtherPane,
          },
        );
      }
      if (singleItem) {
        selectionActions.push({
          key: 'rename',
          label: t.toolbar.rename,
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => actions.onRename(singleItem),
        });
      }
      selectionActions.push({
        key: 'delete',
        label: t.toolbar.delete,
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => actions.onDelete(selectedItems),
      });
    }
  }

  /* The three lister modes, kept next to the other pane-level actions so switching view never
     needs a trip to the command bar. The current one is ticked, not disabled: it stays a
     harmless no-op that tells you where you are. Declared before both menus because the folder
     menu is a literal. Locations with a dedicated layout have no view modes, so the group is
     emptied there and the menus skip it. */
  const viewMenuGroup: ActionEntry[] = viewModesLocked ? [] : [
    {
      key: 'view-details',
      label: t.toolbar.viewDetails,
      icon: <List className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'Ctrl+1',
      checked: viewMode === 'details',
      onSelect: () => onChangeViewMode('details'),
    },
    {
      key: 'view-compact',
      label: t.toolbar.viewCompact,
      icon: <Rows3 className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'Ctrl+2',
      checked: viewMode === 'compact',
      onSelect: () => onChangeViewMode('compact'),
    },
    {
      key: 'view-icons',
      label: t.toolbar.viewIcons,
      icon: <LayoutGrid className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'Ctrl+3',
      checked: viewMode === 'icons',
      onSelect: () => onChangeViewMode('icons'),
    },
    {
      key: 'view-tiles',
      label: t.toolbar.viewTiles,
      icon: <LayoutDashboard className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'Ctrl+4',
      checked: viewMode === 'tiles',
      onSelect: () => onChangeViewMode('tiles'),
    },
  ];

  /* Grid preview zoom radios, mirroring the Ctrl+wheel shortcut; only offered while a grid
     (icons or tiles) view is active, since the row views do not read the zoom level. */
  const iconZoomMenuGroup: ActionEntry[] = !viewModesLocked && (viewMode === 'icons' || viewMode === 'tiles') && onIconZoomChange
    ? ([['small', t.toolbar.iconZoomSmall], ['medium', t.toolbar.iconZoomMedium], ['large', t.toolbar.iconZoomLarge], ['xlarge', t.toolbar.iconZoomXlarge]] as [IconZoomLevel, string][])
      .map(([zoom, label]) => ({
        key: `icon-zoom-${zoom}`,
        label,
        tooltip: t.toolbar.iconSize,
        icon: <Scaling className="h-3.5 w-3.5 text-cyan-300" />,
        checked: (iconZoom ?? 'medium') === zoom,
        onSelect: () => onIconZoomChange(zoom),
      }))
    : [];

  /* Always visible, always in its own section: with a selection the row only carries the
     actions on that selection and the filter field owns the rest of the space, so this menu is
     the one place where the three shortcuts sit together. Inverting an empty selection selects
     everything, so it stays enabled whenever the folder has items. */
  const selectMenuGroup: ActionEntry[] = [
    {
      key: 'select-all',
      label: t.sidebar.selectAll,
      icon: <BoxSelect className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'Ctrl+A',
      disabled: !hasSelectableItems,
      onSelect: onSelectAll,
    },
    {
      key: 'unselect-all',
      label: t.sidebar.unselectAll,
      icon: <Square className="h-3.5 w-3.5 text-neutral-400" />,
      disabled: !hasSelection,
      onSelect: () => onSetSelection([]),
    },
    {
      key: 'invert-selection',
      label: t.sidebar.invertSelection,
      icon: <ArrowLeftRight className="h-3.5 w-3.5 text-amber-300" />,
      disabled: !hasSelectableItems,
      onSelect: onInvertSelection,
    },
  ];

  /* Offered in both states: after deleting or renaming from the selection row, refresh has to
     be one click away instead of a trip back to the folder menu. */
  const paneMenuGroup: ActionEntry[] = [
    {
      key: 'refresh',
      label: t.toolbar.refresh,
      icon: <RefreshCw className="h-3.5 w-3.5 text-neutral-400" />,
      disabled: !onRefresh || !folderPath,
      onSelect: () => onRefresh?.(),
    },
    {
      key: 'properties',
      label: actions.propertiesOpen ? t.toolbar.hidePropertiesPanel : t.toolbar.showPropertiesPanel,
      icon: <Info className="h-3.5 w-3.5 text-cyan-300" />,
      shortcut: 'F3',
      onSelect: actions.onToggleProperties,
    },
  ];

  /* Both states share the section order: what the menu acts on, the selection shortcuts, the
     view modes, the pane itself. Only the first section follows the selection; everything
     below it keeps its position, so the entry you want never moves. */
  const selectionMenuGroups: ActionEntry[][] = [];
  if (hasSelection) {
    const contextGroup: ActionEntry[] = [];
    if (!allFromRecycleBin && singleItem && !singleItem.isFolder) {
      contextGroup.push({
        key: 'preview',
        label: t.sidebar.previewSelected,
        icon: <Eye className="h-3.5 w-3.5 text-cyan-300" />,
        onSelect: () => actions.onPreview(singleItem),
      });
    }
    if (!allFromRecycleBin && singleArchive && actions.supportsArchiveExtraction) {
      contextGroup.push(
        {
          key: 'extract-here',
          label: t.contextMenu.extractArchiveHere,
          icon: <Archive className="h-3.5 w-3.5 text-violet-300" />,
          onSelect: () => actions.onExtract(singleArchive, 'here'),
        },
        {
          key: 'extract-folder',
          label: t.contextMenu.extractArchiveFolderShort,
          icon: <FolderOpen className="h-3.5 w-3.5 text-violet-300" />,
          onSelect: () => actions.onExtract(singleArchive, 'folder'),
        },
      );
    }
    if (!allFromRecycleBin && actions.supportsArchiveCreation) {
      contextGroup.push({
        key: 'compress',
        label: t.contextMenu.compressSelectedToZip,
        icon: <Archive className="h-3.5 w-3.5 text-violet-300" />,
        onSelect: () => actions.onCompress(selectedItems),
      });
    }
    if (!allFromRecycleBin && singleFolder) {
      contextGroup.push({
        key: 'folder-icon',
        label: t.sidebar.customizeFolderIcon,
        icon: <Palette className="h-3.5 w-3.5 text-pink-400" />,
        onSelect: () => actions.onCustomizeFolderIcon(singleFolder),
      });
    }
    if (!allFromRecycleBin && actions.onEditAttributes) {
      contextGroup.push({
        key: 'edit-attributes',
        label: t.sidebar.editAttributes,
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />,
        shortcut: 'Ctrl+Enter',
        onSelect: () => actions.onEditAttributes?.(selectedItems),
      });
    }
    /* Last in the group in both states: the folder menu closes with its own copy-path entry. */
    contextGroup.push({
      key: 'copy-path',
      label: plural(language, selectedItems.length, t.sidebar.copySelectedPath, t.sidebar.copySelectedPaths),
      icon: <ClipboardCopy className="h-3.5 w-3.5 text-neutral-300" />,
      onSelect: () => actions.onCopyPath(selectedItems),
    });
    selectionMenuGroups.push(contextGroup);
    selectionMenuGroups.push(selectMenuGroup, ...(viewMenuGroup.length > 0 ? [viewMenuGroup] : []), ...(iconZoomMenuGroup.length > 0 ? [iconZoomMenuGroup] : []), paneMenuGroup);
  }

  const folderMenuGroups: ActionEntry[][] = [
    [
      {
        key: 'compress-folder',
        label: t.contextMenu.compressCurrentFolderToZip,
        icon: <Archive className="h-3.5 w-3.5 text-violet-300" />,
        disabled: !actions.canCompressCurrentFolder,
        onSelect: actions.onCompressCurrentFolder,
      },
      {
        key: 'folder-icon',
        label: t.contextMenu.customizeThisFolderIcon,
        icon: <Palette className="h-3.5 w-3.5 text-pink-400" />,
        disabled: !folderPath || folderPath.startsWith('::'),
        onSelect: actions.onCustomizeCurrentFolderIcon,
      },
      {
        key: 'copy-folder-path',
        label: t.sidebar.copyFolderPath,
        icon: <ClipboardCopy className="h-3.5 w-3.5 text-neutral-300" />,
        disabled: !folderPath,
        onSelect: () => actions.onCopyFolderPath(folderPath),
      },
    ],
    selectMenuGroup,
    ...(viewMenuGroup.length > 0 ? [viewMenuGroup] : []),
    ...(iconZoomMenuGroup.length > 0 ? [iconZoomMenuGroup] : []),
    paneMenuGroup,
    ...(isRecentLocation && onClearRecentHistory ? [[{
      key: 'clear-recent-history',
      label: t.pane.clearRecentHistory,
      icon: <History className="h-3.5 w-3.5 text-amber-300" />,
      onSelect: () => onClearRecentHistory(),
    } as ActionEntry]] : []),
  ];

  const menuGroups = hasSelection ? selectionMenuGroups : folderMenuGroups;
  const runAndClose = (entry: ActionEntry) => {
    setMenuOpen(false);
    entry.onSelect();
  };

  return (
    <div className="cyberfiles-pane-filter pane-action-bar flex h-9 flex-shrink-0 items-center gap-1.5 border-b border-neutral-800/80 bg-neutral-950/60 px-2 text-xs">
      {hasSelection ? (
        <>
          <Tooltip label={selectionTooltip} placement="bottom">
            <span className="flex h-6 flex-shrink-0 items-center gap-1 rounded-md border border-cyan-700/70 bg-cyan-950/60 px-1.5 text-[11px] font-semibold text-cyan-200">
              <Check className="h-3 w-3" />
              <span className="tabular-nums">{selectedItems.length}</span>
            </span>
          </Tooltip>
          {/* Read-only on purpose: typing from the list starts a fresh search and drops the
              selection, so the row never keeps an input mounted here. This chip only reports
              the active filter and offers a way to clear it without losing the selection. */}
          {filterQuery && (
            <Tooltip label={t.pane.filterActive} placement="bottom">
              <span className="flex h-6 max-w-[9rem] flex-shrink-0 items-center gap-1 rounded-md border border-amber-700/60 bg-amber-950/30 px-1.5 text-[11px] text-amber-200">
                <Search className="h-3 w-3 flex-shrink-0" />
                <span className="truncate">{filterQuery}</span>
                <button
                  type="button"
                  aria-label={t.pane.clearFilter}
                  /* Never takes the focus: the chip disappears once the query is empty, and a
                     focused element that unmounts drops the caret on the document body. */
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    onFilterChange('');
                    onFocusList?.();
                  }}
                  className="flex-shrink-0 text-amber-300/70 transition-colors hover:text-amber-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </Tooltip>
          )}
          <div className="flex min-w-0 items-center gap-1 overflow-hidden">
            {selectionActions.map(entry => (
              <Tooltip key={entry.key} label={entry.tooltip ?? entry.label} placement="bottom" disabled={entry.disabled}>
                <button
                  type="button"
                  aria-label={entry.label}
                  disabled={entry.disabled}
                  onClick={entry.onSelect}
                  className={entry.danger
                    ? 'pane-action-btn flex h-6 flex-shrink-0 items-center gap-1 rounded-md border border-rose-900/60 bg-rose-950/20 px-2 text-[11px] text-rose-200 transition-colors hover:border-rose-700 hover:bg-rose-950/50 disabled:cursor-not-allowed disabled:opacity-40'
                    : 'pane-action-btn flex h-6 flex-shrink-0 items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900/70 px-2 text-[11px] text-neutral-200 transition-colors hover:border-cyan-700/70 hover:bg-neutral-800 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40'}
                >
                  {entry.icon}
                  <span className="pane-action-label">{entry.label}</span>
                </button>
              </Tooltip>
            ))}
          </div>
          {/* Outside the clipping group on purpose: leaving the selection mode must stay
              reachable even when the pane is too narrow for the action labels. */}
          <div aria-hidden="true" className="mx-0.5 h-4 w-px flex-shrink-0 bg-neutral-800" />
          <Tooltip label={t.pane.cancelSelection} placement="bottom" shortcut="Esc">
            <button
              type="button"
              aria-label={t.pane.cancelSelection}
              onClick={() => onSetSelection([])}
              className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900/70 text-neutral-400 transition-colors hover:border-neutral-600 hover:bg-neutral-800 hover:text-neutral-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <div className="flex-1" />
        </>
      ) : (
        <>
          <div ref={filterContainerRef} className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
            <input
              ref={setFilterInputNode}
              type="text"
              value={filterQuery}
              placeholder={filterPlaceholder}
              aria-autocomplete="list"
              aria-expanded={Boolean(isFilterHistoryOpen && visibleFilterEntries.length > 0)}
              onFocus={() => {
                if (hasAnySavedFilters) {
                  measureFilterHistoryRect();
                  setHighlightedHistoryIndex(-1);
                  setIsFilterHistoryOpen(true);
                }
              }}
              onClick={() => {
                if (!isFilterHistoryOpen && visibleFilterEntries.length > 0) {
                  measureFilterHistoryRect();
                  setIsFilterHistoryOpen(true);
                }
              }}
              onBlur={() => {
                if (filterQuery.trim()) addFilterHistoryEntry(filterQuery);
                setIsFilterHistoryOpen(false);
                setHighlightedHistoryIndex(-1);
              }}
              onChange={event => {
                onFilterChange(event.target.value);
                if (!isFilterHistoryOpen && hasAnySavedFilters) {
                  measureFilterHistoryRect();
                  setIsFilterHistoryOpen(true);
                }
              }}
              onKeyDown={event => {
                if (event.key === 'ArrowDown') {
                  if (visibleFilterEntries.length === 0) return;
                  event.preventDefault();
                  if (!isFilterHistoryOpen) measureFilterHistoryRect();
                  setIsFilterHistoryOpen(true);
                  setHighlightedHistoryIndex(prev => (prev < visibleFilterEntries.length - 1 ? prev + 1 : 0));
                  return;
                }
                if (event.key === 'ArrowUp') {
                  if (!isFilterHistoryOpen || visibleFilterEntries.length === 0) return;
                  event.preventDefault();
                  setHighlightedHistoryIndex(prev => (prev > 0 ? prev - 1 : visibleFilterEntries.length - 1));
                  return;
                }
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  if (isFilterHistoryOpen && highlightedHistoryIndex >= 0 && visibleFilterEntries[highlightedHistoryIndex]) {
                    event.preventDefault();
                    const chosen = visibleFilterEntries[highlightedHistoryIndex].value;
                    addFilterHistoryEntry(chosen);
                    onFilterChange(chosen);
                    setIsFilterHistoryOpen(false);
                    setHighlightedHistoryIndex(-1);
                    return;
                  }
                  if (filterQuery.trim()) addFilterHistoryEntry(filterQuery);
                  setIsFilterHistoryOpen(false);
                  setHighlightedHistoryIndex(-1);
                  onFocusList?.();
                  return;
                }
                /* Escape always leaves the field, even when it is already empty: being in the
                   filter is itself the mode the user wants out of. */
                if (event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                setIsFilterHistoryOpen(false);
                setHighlightedHistoryIndex(-1);
                onFilterChange('');
                onFocusList?.();
              }}
              className={`w-full rounded border border-neutral-800 bg-neutral-900 py-1 pl-7 font-sans text-xs text-neutral-200 placeholder:text-neutral-500 focus:border-cyan-500/60 focus:outline-none ${
                filterQuery && hasAnySavedFilters
                  ? 'pr-12'
                  : filterQuery || hasAnySavedFilters
                    ? 'pr-7'
                    : 'pr-2'
              }`}
            />
            {(filterQuery || hasAnySavedFilters) && (
              <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                {filterQuery && (
                  <button
                    type="button"
                    aria-label={t.contextMenu.clearFilter}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => onFilterChange('')}
                    className="rounded p-0.5 text-neutral-400 transition-colors hover:text-neutral-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
                {hasAnySavedFilters && (
                  <Tooltip label={t.pane.filterHistory} placement="bottom" disabled={isFilterHistoryOpen}>
                    <button
                      type="button"
                      aria-label={t.pane.filterHistory}
                      aria-expanded={isFilterHistoryOpen}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => {
                        if (isFilterHistoryOpen) {
                          setIsFilterHistoryOpen(false);
                          setHighlightedHistoryIndex(-1);
                          return;
                        }
                        localFilterInputRef.current?.focus();
                        measureFilterHistoryRect();
                        setHighlightedHistoryIndex(-1);
                        setIsFilterHistoryOpen(true);
                      }}
                      className={`rounded p-0.5 transition-colors ${
                        isFilterHistoryOpen
                          ? 'bg-cyan-950/50 text-cyan-300'
                          : 'text-neutral-400 hover:text-cyan-200'
                      }`}
                    >
                      <Clock className="h-3 w-3" />
                    </button>
                  </Tooltip>
                )}
              </div>
            )}
            {isFilterHistoryOpen && filterHistoryRect && visibleFilterEntries.length > 0 && createPortal(
              <div
                ref={filterHistoryRef}
                role="listbox"
                aria-label={t.pane.filterHistory}
                style={{
                  left: filterHistoryRect.left,
                  top: filterHistoryRect.top,
                  width: filterHistoryRect.width,
                }}
                className="fixed z-[110] overflow-hidden rounded-lg border border-neutral-700 bg-neutral-950/95 text-xs shadow-2xl backdrop-blur-md"
              >
                <div className="flex items-center justify-between border-b border-neutral-800 px-2.5 py-1.5">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                    <Clock className="h-3 w-3 text-cyan-400" />
                    <span>{t.pane.filterHistory}</span>
                  </span>
                  {filterHistory.length > 0 && (
                    <button
                      type="button"
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => {
                        clearFilterHistory();
                        setHighlightedHistoryIndex(-1);
                        if (pinnedFilters.length === 0) setIsFilterHistoryOpen(false);
                      }}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-neutral-400 transition-colors hover:bg-rose-950/40 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{t.pane.clearFilterHistory}</span>
                    </button>
                  )}
                </div>
                <div style={{ maxHeight: filterHistoryRect.maxHeight }} className="overflow-y-auto p-1">
                  {visiblePinnedFilters.length > 0 && (
                    <div className="px-2 pb-1 pt-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-cyan-400/80">
                      {t.pane.pinnedFilters}
                    </div>
                  )}
                  {visiblePinnedFilters.map((entry, index) => (
                    <div
                      key={`pin-${entry}`}
                      onMouseEnter={() => setHighlightedHistoryIndex(index)}
                      className={`flex items-center gap-1 rounded transition-colors ${
                        index === highlightedHistoryIndex
                          ? 'bg-neutral-800 text-cyan-200'
                          : 'text-neutral-200 hover:bg-neutral-800 hover:text-cyan-200'
                      }`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={index === highlightedHistoryIndex}
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => {
                          onFilterChange(entry);
                          setIsFilterHistoryOpen(false);
                          setHighlightedHistoryIndex(-1);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                      >
                        <Pin className="h-3 w-3 shrink-0 text-cyan-400" />
                        <span className="min-w-0 flex-1 truncate">{entry}</span>
                      </button>
                      <Tooltip label={t.pane.unpinFilter} placement="left">
                        <button
                          type="button"
                          aria-label={t.pane.unpinFilter}
                          onMouseDown={event => event.preventDefault()}
                          onClick={event => {
                            event.stopPropagation();
                            const nextPins = removePinnedFilter(entry);
                            if (nextPins.length === 0 && filterHistory.length === 0) setIsFilterHistoryOpen(false);
                          }}
                          className="mr-1 rounded p-1 text-cyan-400 transition-colors hover:bg-neutral-700 hover:text-cyan-200"
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                  {visiblePinnedFilters.length > 0 && visibleRecentFilters.length > 0 && (
                    <div className="my-1 h-px bg-neutral-800" />
                  )}
                  {visibleRecentFilters.map((entry, recentIndex) => {
                    const combinedIndex = visiblePinnedFilters.length + recentIndex;
                    return (
                      <div
                        key={`recent-${entry}`}
                        onMouseEnter={() => setHighlightedHistoryIndex(combinedIndex)}
                        className={`flex items-center gap-1 rounded transition-colors ${
                          combinedIndex === highlightedHistoryIndex
                            ? 'bg-neutral-800 text-cyan-200'
                            : 'text-neutral-200 hover:bg-neutral-800 hover:text-cyan-200'
                        }`}
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={combinedIndex === highlightedHistoryIndex}
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => {
                            addFilterHistoryEntry(entry);
                            onFilterChange(entry);
                            setIsFilterHistoryOpen(false);
                            setHighlightedHistoryIndex(-1);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                        >
                          <Clock className="h-3 w-3 shrink-0 text-neutral-500" />
                          <span className="min-w-0 flex-1 truncate">{entry}</span>
                        </button>
                        <Tooltip label={t.pane.pinFilter} placement="left">
                          <button
                            type="button"
                            aria-label={t.pane.pinFilter}
                            onMouseDown={event => event.preventDefault()}
                            onClick={event => {
                              event.stopPropagation();
                              togglePinnedFilter(entry);
                            }}
                            className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-700 hover:text-cyan-300"
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        </Tooltip>
                        <Tooltip label={t.pane.removeFilterHistoryEntry} placement="left">
                          <button
                            type="button"
                            aria-label={t.pane.removeFilterHistoryEntry}
                            onMouseDown={event => event.preventDefault()}
                            onClick={event => {
                              event.stopPropagation();
                              const nextHistory = removeFilterHistoryEntry(entry);
                              if (nextHistory.length === 0 && pinnedFilters.length === 0) setIsFilterHistoryOpen(false);
                            }}
                            className="mr-1 rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-700 hover:text-neutral-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Tooltip>
                      </div>
                    );
                  })}
                </div>
              </div>,
              document.body,
            )}
          </div>
        </>
      )}

      <div className="pane-action-count shrink-0 whitespace-nowrap font-sans text-[10px] text-neutral-400">{itemCountLabel}</div>

      <div ref={menuRootRef} className="relative shrink-0">
        {/* Disabled while the menu is open: the pointer is still on the button, and a card
            floating over the menu it just opened is pure noise. */}
        <Tooltip label={t.toolbar.moreActions} placement="bottom" disabled={menuOpen}>
          <button
            ref={menuTriggerRef}
            type="button"
            aria-label={t.toolbar.moreActions}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={toggleMoreActionsMenu}
            className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${menuOpen ? 'border-cyan-700/70 bg-cyan-950/60 text-cyan-200' : 'border-neutral-800 bg-neutral-900/70 text-neutral-400 hover:border-cyan-800/70 hover:bg-neutral-800 hover:text-cyan-200'}`}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        {menuOpen && menuPlacement && createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={t.toolbar.moreActions}
            style={{ position: 'fixed', top: menuPlacement.top, right: menuPlacement.right, maxHeight: menuPlacement.maxHeight }}
            className="z-[90] min-w-56 overflow-y-auto rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
          >
            {menuGroups.map((group, groupIndex) => (
              <React.Fragment key={groupIndex}>
                {groupIndex > 0 && <div className="my-1 h-px bg-neutral-800" />}
                {group.map(entry => (
                  <button
                    key={entry.key}
                    type="button"
                    role="menuitem"
                    disabled={entry.disabled}
                    onClick={() => runAndClose(entry)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${entry.danger ? 'text-rose-300 hover:bg-rose-950/40' : 'text-neutral-200 hover:bg-neutral-800'}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">{entry.icon}<span className="truncate">{entry.label}</span></span>
                    {entry.checked
                      ? <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                      : entry.shortcut && <kbd className="keyboard-hint shrink-0"><KeyboardShortcutContent shortcut={entry.shortcut} /></kbd>}
                  </button>
                ))}
              </React.Fragment>
            ))}
          </div>,
          document.body,
        )}
      </div>

      <style>{`
        .pane-action-bar { container-type: inline-size; container-name: paneactions; }
        @container paneactions (max-width: 520px) {
          .pane-action-label { display: none; }
          .pane-action-btn { padding-left: .3rem; padding-right: .3rem; }
        }
        @container paneactions (max-width: 320px) {
          .pane-action-count { display: none; }
        }
      `}</style>
    </div>
  );
};
