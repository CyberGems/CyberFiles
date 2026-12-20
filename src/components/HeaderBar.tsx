import React from 'react';
import {
  Columns2,
  FolderPlus,
  Info,
  LayoutGrid,
  List,
  StretchHorizontal,
  ListTree,
  LoaderCircle,
  Trash2,
  PanelsTopLeft,
  BarChart3,
  Eye,
  EyeOff,
  ExternalLink,
  FileText,
  Terminal,
  Menu,
  PanelLeft,
  PanelRight,
  Pencil,
  ClipboardCopy,
  Save,
  LockKeyhole,
  UnlockKeyhole,
  Undo2,
  SlidersHorizontal,
} from 'lucide-react';
import { ViewLayout, ViewMode, type IconZoomLevel } from '../types';
import { isPortableDeviceRoot, isPortablePath } from '../utils/fileSystem';
import { useLanguage } from '../locales/LanguageContext';
import { Tooltip } from './Tooltip';
import type { WindowsTerminalOption } from '../utils/nativeFileSystem';
import { UndoHistoryMenu, undoActionLabel, type UndoHistoryItem } from './UndoHistoryMenu';
import { ToolbarOverflowMenu, type ToolbarOverflowGroup } from './ToolbarOverflowMenu';
import { CommandBarDropdown, CommandBarDropdownHeading, CommandBarDropdownItem } from './CommandBarDropdown';
import {
  CommandBarButton,
  CommandBarSplit,
  ToolbarDensityContext,
  type ToolbarLabelPosition,
} from './CommandBarControl';
import { ICON_ZOOM_COMMANDS, LAYOUT_COMMANDS, VIEW_MODE_COMMANDS, iconZoomLabel, layoutLabel, viewModeLabel } from './viewCommands';

interface HeaderBarProps {
  layout: ViewLayout;
  onLayoutChange: (layout: ViewLayout) => void;
  isCompactWindow: boolean;
  activePane: 'left' | 'right';
  onActivePaneChange: (pane: 'left' | 'right') => void;
  sidebarDrawerOpen: boolean;
  onToggleSidebarDrawer: () => void;
  locationsPanelOpen: boolean;
  onToggleLocationsPanel: () => void;
  toolbarLabelPosition: ToolbarLabelPosition;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  /* Grid preview zoom, mirroring the Ctrl+wheel shortcut; offered in the icons and tiles views. */
  iconZoom?: IconZoomLevel;
  onIconZoomChange?: (zoom: IconZoomLevel) => void;
  /* Locations that render one dedicated layout (This PC, Network): the view modes and zoom
     radios would be no-ops there, so the menus hide them. */
  viewModesLocked?: boolean;
  relativeGraphsEnabled: boolean;
  onToggleRelativeGraphs: () => void;
  showHiddenFiles: boolean;
  onToggleShowHiddenFiles: () => void;
  showFileExtensions: boolean;
  onToggleShowFileExtensions: () => void;
  currentFolderPath: string;
  windowsActionsAvailable: boolean;
  lastTerminalOption: WindowsTerminalOption;
  onLastTerminalOptionChange: (option: WindowsTerminalOption) => void;
  onShowInWindowsExplorer: () => void;
  onLaunchTerminal: (option: WindowsTerminalOption) => void;
  propertiesPanelOpen: boolean;
  onTogglePropertiesPanel: () => void;
  onNewFolder: () => void;
  onDeleteSelected: () => void;
  onRenameSelected: () => void;
  onCopyPath: () => void;
  copyPathEnabled: boolean;
  undoHistory: UndoHistoryItem[];
  onUndoAction: (id: string) => void;
  undoBusy: boolean;
  selectedCount: number;
  flatView: boolean;
  flatViewAvailable: boolean;
  flatViewTooltip: string;

  flatViewLoading: boolean;
  onToggleFlatView: () => void;
  onOpenWorkspaceManager: () => void;
  workspaceChangesPending: boolean;
  autoSaveWorkspace: boolean;
  onToggleAutoSaveWorkspace: () => void;
  styleLocked: boolean;
  onToggleStyleLock: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  layout,
  onLayoutChange,
  isCompactWindow,
  activePane,
  onActivePaneChange,
  sidebarDrawerOpen,
  onToggleSidebarDrawer,
  locationsPanelOpen,
  onToggleLocationsPanel,
  toolbarLabelPosition,
  viewMode,
  onViewModeChange,
  iconZoom,
  onIconZoomChange,
  viewModesLocked = false,
  relativeGraphsEnabled,
  onToggleRelativeGraphs,
  showHiddenFiles,
  onToggleShowHiddenFiles,
  showFileExtensions,
  onToggleShowFileExtensions,
  currentFolderPath,
  windowsActionsAvailable,
  lastTerminalOption,
  onLastTerminalOptionChange,
  onShowInWindowsExplorer,
  onLaunchTerminal,
  propertiesPanelOpen,
  onTogglePropertiesPanel,
  onNewFolder,
  onDeleteSelected,
  onRenameSelected,
  onCopyPath,
  copyPathEnabled,
  undoHistory,
  onUndoAction,
  undoBusy,
  selectedCount,
  flatView,
  flatViewAvailable,
  flatViewLoading,
  onToggleFlatView,
  onOpenWorkspaceManager,
  workspaceChangesPending,
  autoSaveWorkspace,
  onToggleAutoSaveWorkspace,
  styleLocked,
  onToggleStyleLock,
}) => {
  const { t, language } = useLanguage();
  const disabled = selectedCount === 0;
  const [openToolbarMenu, setOpenToolbarMenu] = React.useState<'terminal' | 'view' | 'layout' | null>(null);
  const terminalControlRef = React.useRef<HTMLDivElement>(null);
  const viewControlRef = React.useRef<HTMLDivElement>(null);
  const layoutControlRef = React.useRef<HTMLDivElement>(null);
  const menuRootRef = React.useRef<HTMLDivElement>(null);
  const barRef = React.useRef<HTMLElement>(null);
  const [collapsedGroups, setCollapsedGroups] = React.useState<string[]>([]);
  const [denseToolbar, setDenseToolbar] = React.useState(false);
  const hasDriveRoot = /^[a-z]:/i.test(currentFolderPath) && (currentFolderPath[2] === '\\' || currentFolderPath[2] === '/');
  const canOpenInExplorer = windowsActionsAvailable && !currentFolderPath.startsWith('::') && (hasDriveRoot || currentFolderPath.startsWith('\\\\') || isPortablePath(currentFolderPath));
  const canOpenTerminal = windowsActionsAvailable && !currentFolderPath.startsWith('::') && (hasDriveRoot || currentFolderPath.startsWith('\\\\'));
  const canCreateFolder = Boolean(currentFolderPath) && !currentFolderPath.startsWith('::') && !isPortableDeviceRoot(currentFolderPath);
  const labels = t.toolbar.buttonLabels;
  /* The view trigger names the active mode; on a location with a dedicated layout there is
     no mode to announce, so it names the section its dropdown still offers: the layouts. */
  /* On a location with a dedicated layout there are no view modes to name, and
     the layouts have their own control, so this trigger becomes an icon-only
     entry to the remaining view options. Naming it "Panel layout" here made the
     already-tight bar overflow and flip to icon-only mode on every pane switch. */
  const viewTriggerName = viewModesLocked ? t.toolbar.viewToggles : t.toolbar.viewModes;
  const viewTriggerLabel = viewModesLocked ? t.toolbar.viewToggles : viewMode === 'details' ? labels.details : viewMode === 'compact' ? labels.compact : labels.icons;
  const viewTriggerIcon = viewModesLocked ? <SlidersHorizontal /> : viewMode === 'details' ? <List /> : viewMode === 'compact' ? <StretchHorizontal /> : <LayoutGrid />;
  const layoutTriggerLabel = layoutLabel(t.header, layout);
  const LayoutTriggerIcon = LAYOUT_COMMANDS.find(command => command.layout === layout)?.Icon ?? Columns2;
  const terminalLabels: Record<WindowsTerminalOption, string> = {
    cmd: t.toolbar.commandPromptHere,
    'cmd-admin': t.toolbar.commandPromptAdminHere,
    powershell: t.toolbar.powerShellHere,
    'powershell-admin': t.toolbar.powerShellAdminHere,
  };
  const workspaceTooltip = `${t.workspaceProfiles.open}${workspaceChangesPending ? ` · ${t.workspaceProfiles.modified}` : ''}`;
  const autoSaveTooltip = autoSaveWorkspace ? t.workspaceProfiles.autoSaveOnTooltip : t.workspaceProfiles.autoSaveOffTooltip;
  const styleLockTooltip = flatView
    ? t.pane.folderStyleLockUnavailableFlatView
    : styleLocked ? t.pane.folderStyleLocked : t.pane.folderStyleUnlocked;

  /* Groups fold into the overflow menu only when the bar actually runs out of
     room, and labels are the first thing to go: an icon-only bar keeps more
     actions visible than folding a whole group does. Each pass derives the
     desired state from the live layout instead of trusting width estimates:
     it toggles classes in the DOM, measures the real result and commits the
     final state to React once. This replaced the old fixed container-query
     breakpoints, which clipped visibly whenever label length, language or
     zoom changed. */
  const OVERFLOW_COLLAPSE_ORDER = [
    'windows-actions',
    'workspace-manager',
    'locations-panel',
    'properties-panel',
    'layout-menu',
    'view-menu',
    'primary-actions',
    'undo-history',
  ];

  /* Everything that changes the natural width of the bar. The fit pass caches its
     last decision under this signature plus the measured width, so a pass that
     would reach the same result does not touch the DOM again: mutating classes
     re-fires the ResizeObserver, and an unconditional reset loop would peg the
     main thread. */
  const fitSignatureRef = React.useRef('');
  fitSignatureRef.current = [
    toolbarLabelPosition,
    language,
    isCompactWindow ? 'compact' : 'full',
    windowsActionsAvailable ? 'win' : 'nowin',
    viewModesLocked ? 'locked' : 'modes',
    undoHistory.length,
    selectedCount > 0 ? 'sel' : 'nosel',
    locationsPanelOpen ? 'loc' : 'noloc',
    propertiesPanelOpen ? 'props' : 'noprops',
    viewMode,
    iconZoom ?? 'medium',
    flatView ? 'flat' : 'nflat',
  ].join('|');
  const lastFitKeyRef = React.useRef('');

  const fitToolbar = React.useCallback(() => {
    const bar = barRef.current;
    if (!bar) return;
    const key = [
      bar.clientWidth,
      fitSignatureRef.current,
      bar.querySelector('[data-overflow-group].command-bar-collapsed') ? 'overflow' : 'full',
      bar.classList.contains('command-bar-dense') ? 'dense' : 'labels',
    ].join('|');
    if (lastFitKeyRef.current === key) return;
    lastFitKeyRef.current = key;
    /* The overflow trigger only mounts after the state commits, so a pass that
       measures without it can accept a layout that overflows the moment the
       button appears. Reserve its width whenever the decision leaves a group
       folded (or is about to fold the first one). */
    const triggerWidth = bar.querySelector<HTMLElement>('.toolbar-overflow-root button')?.getBoundingClientRect().width ?? 34;
    const fits = (withTrigger = false) =>
      bar.scrollWidth + (withTrigger && !bar.querySelector('.toolbar-overflow-root button') ? triggerWidth : 0) <= bar.clientWidth + 1;
    const anyCollapsed = () => Boolean(bar.querySelector('[data-overflow-group].command-bar-collapsed'));
    const group = (id: string) => bar.querySelector<HTMLElement>(`[data-overflow-group="${id}"]`);
    const isCollapsed = (id: string) => Boolean(group(id)?.classList.contains('command-bar-collapsed'));
    const setCollapsed = (id: string, collapsed: boolean) => group(id)?.classList.toggle('command-bar-collapsed', collapsed);
    const canDropLabels = bar.getAttribute('data-label-position') !== 'none';

    // Start from the richest layout, then trade labels for actions: dropping
    // them is less destructive than hiding a whole group.
    OVERFLOW_COLLAPSE_ORDER.forEach(id => setCollapsed(id, false));
    bar.classList.remove('command-bar-dense');
    if (canDropLabels && !fits()) bar.classList.add('command-bar-dense');

    // Out of room: fold groups from the least essential until it really fits.
    if (!fits()) {
      for (const id of OVERFLOW_COLLAPSE_ORDER) {
        if (!group(id) || isCollapsed(id)) continue;
        setCollapsed(id, true);
        if (fits(true)) break;
      }
    }

    // Spare room: bring back collapsed groups from the most essential downward,
    // keeping only the ones that still leave the bar fitting when restored.
    for (const id of [...OVERFLOW_COLLAPSE_ORDER].reverse()) {
      if (!isCollapsed(id)) continue;
      setCollapsed(id, false);
      if (!fits(anyCollapsed())) setCollapsed(id, true);
    }

    // Labels come back last, and only when every restored action still fits
    // with them: a full bar of buttons beats a sparse bar with labels.
    if (bar.classList.contains('command-bar-dense')) {
      bar.classList.remove('command-bar-dense');
      if (!fits(anyCollapsed())) bar.classList.add('command-bar-dense');
    }

    // The DOM now encodes the desired state; mirror it into React, but only
    // when it differs, so an unchanged layout never triggers a new render.
    const desired = OVERFLOW_COLLAPSE_ORDER.filter(isCollapsed);
    const desiredDense = bar.classList.contains('command-bar-dense');
    setCollapsedGroups(prev => (prev.length === desired.length && prev.every(id => desired.includes(id)) ? prev : desired));
    setDenseToolbar(prev => (prev === desiredDense ? prev : desiredDense));
  }, []);

  React.useLayoutEffect(() => {
    fitToolbar();
  });

  React.useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => fitToolbar());
    observer.observe(bar);
    const right = bar.querySelector('.command-bar-actions');
    if (right) observer.observe(right);
    void document.fonts?.ready.then(() => fitToolbar()).catch(() => {});
    return () => observer.disconnect();
  }, [fitToolbar]);

  React.useEffect(() => {
    if (!openToolbarMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      // Portalled menus live in document.body, outside menuRootRef; pressing
      // inside them must not close them (or the click never lands).
      if (target && (target as HTMLElement).closest?.('[data-command-bar-portal]')) return;
      const insideAnchor = menuRootRef.current?.contains(target)
        || viewControlRef.current?.contains(target)
        || layoutControlRef.current?.contains(target)
        || terminalControlRef.current?.contains(target);
      if (!insideAnchor) setOpenToolbarMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenToolbarMenu(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openToolbarMenu]);

  const overflowGroups: ToolbarOverflowGroup[] = [
    ...(undoHistory.length > 0 ? [{
      id: 'undo-history',
      label: t.toolbar.undoHistory,
      entries: undoHistory.slice(0, 6).map(item => ({
        id: `undo-${item.id}`,
        label: undoActionLabel(item, language, t.toolbar),
        icon: <Undo2 className="h-4 w-4" />,
        disabled: undoBusy || !item.canUndo,
        onSelect: () => onUndoAction(item.id),
      })),
    }] : []),
    {
      id: 'primary-actions',
      label: t.toolbar.fileActions,
      entries: [
        { id: 'primary-rename', label: t.toolbar.rename, shortcut: 'F2', icon: <Pencil className="h-4 w-4" />, disabled, onSelect: onRenameSelected },
        { id: 'primary-delete', label: t.toolbar.delete, shortcut: 'Del', icon: <Trash2 className="h-4 w-4" />, disabled, onSelect: onDeleteSelected },
        { id: 'primary-copy-path', label: selectedCount === 0 ? t.toolbar.copyFolderPath : t.toolbar.copyPath, icon: <ClipboardCopy className="h-4 w-4" />, disabled: !copyPathEnabled, onSelect: onCopyPath },
        { id: 'primary-new-folder', label: t.toolbar.newFolder, shortcut: 'F7', icon: <FolderPlus className="h-4 w-4" />, disabled: !canCreateFolder, onSelect: onNewFolder },
      ],
    },
    {
      id: 'windows-actions',
      label: t.toolbar.tools,
      entries: windowsActionsAvailable ? [
        { id: 'show-in-explorer', label: t.toolbar.showInWindowsExplorer, icon: <ExternalLink className="h-4 w-4" />, disabled: !canOpenInExplorer, onSelect: onShowInWindowsExplorer },
        ...(['cmd', 'cmd-admin', 'powershell', 'powershell-admin'] as WindowsTerminalOption[]).map(option => ({
          id: 'terminal-' + option,
          label: terminalLabels[option],
          icon: <Terminal className="h-4 w-4" />,
          disabled: !canOpenTerminal,
          pressed: lastTerminalOption === option,
          onSelect: () => { onLastTerminalOptionChange(option); onLaunchTerminal(option); },
        })),
      ] : [],
    },
    {
      id: 'workspace-manager',
      label: t.workspaceProfiles.title,
      entries: [
        {
          id: 'workspace-manager',
          label: t.workspaceProfiles.title,
          shortcut: 'Alt+W',
          icon: <PanelsTopLeft className="h-4 w-4" />,
          onSelect: onOpenWorkspaceManager,
        },
        {
          id: 'auto-save-workspace',
          label: labels.autoSave,
          icon: <Save className="h-4 w-4" />,
          pressed: autoSaveWorkspace,
          onSelect: onToggleAutoSaveWorkspace,
        },
        {
          id: 'style-lock',
          label: labels.styleLock,
          icon: styleLocked ? <LockKeyhole className="h-4 w-4" /> : <UnlockKeyhole className="h-4 w-4" />,
          pressed: styleLocked,
          disabled: flatView,
          onSelect: onToggleStyleLock,
        },
      ],
    },
    {
      id: 'locations-panel',
      label: t.toolbar.locationsPanel,
      entries: [{
        id: 'toggle-locations',
        label: locationsPanelOpen ? t.toolbar.hideLocationsPanel : t.toolbar.showLocationsPanel,
        shortcut: 'Ctrl+L',
        icon: <PanelLeft className="h-4 w-4" />,
        pressed: locationsPanelOpen,
        onSelect: onToggleLocationsPanel,
      }],
    },
    {
      id: 'properties-panel',
      label: t.toolbar.propertiesPanel,
      entries: [{
        id: 'toggle-properties',
        label: propertiesPanelOpen ? t.toolbar.hidePropertiesPanel : t.toolbar.showPropertiesPanel,
        shortcut: 'F3',
        icon: <Info className="h-4 w-4" />,
        pressed: propertiesPanelOpen,
        onSelect: onTogglePropertiesPanel,
      }],
    },
    {
      id: 'view-menu',
      label: viewTriggerName,
      entries: [
        ...(!viewModesLocked ? [
          ...VIEW_MODE_COMMANDS.map(({ mode, shortcut, Icon }) => ({
            id: `view-${mode}`,
            label: viewModeLabel(t.toolbar, mode),
            shortcut,
            icon: <Icon className="h-4 w-4" />,
            pressed: viewMode === mode,
            onSelect: () => onViewModeChange(mode),
          })),
          ...((viewMode === 'icons' || viewMode === 'tiles') && onIconZoomChange
            ? ICON_ZOOM_COMMANDS.map(({ zoom, Icon }) => ({
                id: `zoom-${zoom}`,
                label: iconZoomLabel(t.toolbar, zoom),
                icon: <Icon className="h-4 w-4" />,
                pressed: (iconZoom ?? 'medium') === zoom,
                onSelect: () => onIconZoomChange(zoom),
              }))
            : []),
        ] : []),
        { id: 'toggle-hidden', label: t.toolbar.showHiddenFiles, shortcut: 'Ctrl+H', icon: showHiddenFiles ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />, pressed: showHiddenFiles, onSelect: onToggleShowHiddenFiles },
        { id: 'toggle-extensions', label: t.toolbar.showFileExtensions, shortcut: 'Ctrl+E', icon: <FileText className="h-4 w-4" />, pressed: showFileExtensions, onSelect: onToggleShowFileExtensions },
        { id: 'toggle-graphs', label: t.toolbar.relativeGraphs, shortcut: 'Ctrl+G', icon: <BarChart3 className="h-4 w-4" />, pressed: relativeGraphsEnabled, onSelect: onToggleRelativeGraphs },
        { id: 'toggle-flat-view', label: t.toolbar.flatView, shortcut: 'Ctrl+B', icon: <ListTree className="h-4 w-4" />, disabled: !flatViewAvailable, pressed: flatView, onSelect: onToggleFlatView },
      ],
    },
    ...(!isCompactWindow ? [{
      id: 'layout-menu',
      label: t.header.layoutModes,
      entries: LAYOUT_COMMANDS.map(({ layout: layoutMode, shortcut, Icon }) => ({
        id: `layout-${layoutMode}`,
        label: layoutLabel(t.header, layoutMode),
        shortcut,
        icon: <Icon className="h-4 w-4" />,
        pressed: layout === layoutMode,
        onSelect: () => onLayoutChange(layoutMode),
      })),
    }] : []),
  ];
  const isCollapsedGroup = (id: string) => collapsedGroups.includes(id);
  const groupClass = (id: string) => `flex shrink-0 items-center gap-1.5 ${isCollapsedGroup(id) ? 'command-bar-collapsed' : ''}`;
  return (
    <ToolbarDensityContext.Provider value={denseToolbar}>
    <header
      ref={barRef}
      data-label-position={toolbarLabelPosition}
      className="cyberfiles-command-bar relative flex items-center justify-between gap-3 overflow-hidden bg-neutral-900/95 border-b border-neutral-800 px-3 select-none z-20 backdrop-blur-md"
    >
      {/* Never squeezable: an overflow the bar cannot see (hidden inside this block)
          would paint over the right side instead of being folded into the menu. */}
      <div className="flex items-center gap-3 shrink-0">
        {isCompactWindow && (
          <div className="compact-window-controls flex shrink-0 items-center gap-1">
            <Tooltip label={sidebarDrawerOpen ? t.header.closeSidebar : t.header.openSidebar} placement="bottom">
              <button type="button" aria-label={sidebarDrawerOpen ? t.header.closeSidebar : t.header.openSidebar} aria-expanded={sidebarDrawerOpen} onClick={onToggleSidebarDrawer} className="flex h-9 w-9 items-center justify-center rounded-md border border-neutral-800 bg-neutral-900 text-neutral-300 transition-colors hover:border-cyan-800 hover:bg-neutral-800 hover:text-cyan-200">
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
            <div className="compact-pane-selector flex items-center gap-0.5 rounded-md border border-neutral-800 bg-neutral-950 p-0.5" role="group" aria-label={t.statusBar.activePaneTitle}>
              <Tooltip label={t.statusBar.leftPane} placement="bottom">
                <button type="button" aria-label={t.statusBar.leftPane} aria-pressed={activePane === 'left'} onClick={() => onActivePaneChange('left')} className={`flex h-8 w-8 items-center justify-center rounded border transition-colors ${activePane === 'left' ? 'border-cyan-700/70 bg-cyan-950/70 text-cyan-200' : 'border-transparent text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200'}`}>
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip label={t.statusBar.rightPane} placement="bottom">
                <button type="button" aria-label={t.statusBar.rightPane} aria-pressed={activePane === 'right'} onClick={() => onActivePaneChange('right')} className={`flex h-8 w-8 items-center justify-center rounded border transition-colors ${activePane === 'right' ? 'border-cyan-700/70 bg-cyan-950/70 text-cyan-200' : 'border-transparent text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200'}`}>
                  <PanelRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>
        )}

        <div className="command-bar-primary flex shrink-0 items-center gap-1.5">
          <div
            data-overflow-group="undo-history"
            aria-hidden={isCollapsedGroup('undo-history') || undefined}
            className={groupClass('undo-history')}
          >
            <UndoHistoryMenu
              items={undoHistory}
              onUndo={onUndoAction}
              disabled={undoBusy}
              label={labels.undo}
              labelPosition={toolbarLabelPosition}
            />
          </div>
          <div
            data-overflow-group="primary-actions"
            aria-hidden={isCollapsedGroup('primary-actions') || undefined}
            className={groupClass('primary-actions')}
          >
          <CommandBarButton
            label={labels.rename}
            labelPosition={toolbarLabelPosition}
            icon={<Pencil className="text-amber-400" />}
            onClick={onRenameSelected}
            disabled={disabled}
            tooltip={t.toolbar.rename}
            tooltipShortcut="F2"
            ariaLabel={t.toolbar.rename}
          />
          <CommandBarButton
            label={labels.delete}
            labelPosition={toolbarLabelPosition}
            icon={<Trash2 className="text-rose-400" />}
            onClick={onDeleteSelected}
            disabled={disabled}
            tooltip={t.toolbar.delete}
            tooltipShortcut="Del"
            ariaLabel={t.toolbar.delete}
          />
          <CommandBarButton
            label={labels.copyPath}
            labelPosition={toolbarLabelPosition}
            icon={<ClipboardCopy />}
            onClick={onCopyPath}
            disabled={!copyPathEnabled}
            tooltip={selectedCount === 0 ? t.toolbar.copyFolderPath : t.toolbar.copyPath}
            ariaLabel={selectedCount === 0 ? t.toolbar.copyFolderPath : t.toolbar.copyPath}
          />
          <CommandBarButton
            label={labels.newFolder}
            labelPosition={toolbarLabelPosition}
            icon={<FolderPlus className="text-emerald-400" />}
            onClick={onNewFolder}
            disabled={!canCreateFolder}
            tooltip={t.toolbar.newFolder}
            tooltipShortcut="F7"
            ariaLabel={t.toolbar.newFolder}
          />
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div data-overflow-group="view-menu" aria-hidden={isCollapsedGroup('view-menu') || undefined} className={groupClass('view-menu')}>
          <div ref={viewControlRef} className="relative flex items-center">
            <CommandBarSplit
              label={viewTriggerLabel}
              labelPosition={viewModesLocked ? 'none' : toolbarLabelPosition}
              icon={viewTriggerIcon}
              onClick={() => setOpenToolbarMenu(openToolbarMenu === 'view' ? null : 'view')}
              tooltip={viewTriggerName}
              ariaLabel={viewTriggerName}
              caretLabel={viewTriggerName}
              caretExpanded={openToolbarMenu === 'view'}
              onCaretClick={() => setOpenToolbarMenu(openToolbarMenu === 'view' ? null : 'view')}
            />
            <CommandBarDropdown
              open={openToolbarMenu === 'view' && Boolean(viewControlRef.current)}
              onClose={() => setOpenToolbarMenu(null)}
              anchorRef={viewControlRef}
              label={viewTriggerName}
              className="w-64"
            >
              {!viewModesLocked && (
                <>
                  <CommandBarDropdownHeading label={t.toolbar.viewModes} />
                  {VIEW_MODE_COMMANDS.map(({ mode, shortcut, Icon }) => (
                    <CommandBarDropdownItem
                      key={mode}
                      label={viewModeLabel(t.toolbar, mode)}
                      icon={<Icon className="h-4 w-4" />}
                      shortcut={shortcut}
                      checked={viewMode === mode}
                      onSelect={() => { setOpenToolbarMenu(null); onViewModeChange(mode); }}
                    />
                  ))}
                  {(viewMode === 'icons' || viewMode === 'tiles') && onIconZoomChange && (
                    <>
                      <CommandBarDropdownHeading label={t.toolbar.iconSize} />
                      {ICON_ZOOM_COMMANDS.map(({ zoom, Icon }) => (
                        <CommandBarDropdownItem
                          key={zoom}
                          label={iconZoomLabel(t.toolbar, zoom)}
                          icon={<Icon className="h-4 w-4" />}
                          checked={(iconZoom ?? 'medium') === zoom}
                          onSelect={() => { setOpenToolbarMenu(null); onIconZoomChange(zoom); }}
                        />
                      ))}
                    </>
                  )}
                </>
              )}
              <CommandBarDropdownHeading label={t.toolbar.viewToggles} />
              <CommandBarDropdownItem
                label={t.toolbar.showHiddenFiles}
                icon={showHiddenFiles ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                shortcut="Ctrl+H"
                checked={showHiddenFiles}
                onSelect={() => { setOpenToolbarMenu(null); onToggleShowHiddenFiles(); }}
              />
              <CommandBarDropdownItem
                label={t.toolbar.showFileExtensions}
                icon={<FileText className="h-4 w-4" />}
                shortcut="Ctrl+E"
                checked={showFileExtensions}
                onSelect={() => { setOpenToolbarMenu(null); onToggleShowFileExtensions(); }}
              />
              <CommandBarDropdownItem
                label={t.toolbar.relativeGraphs}
                icon={<BarChart3 className="h-4 w-4" />}
                shortcut="Ctrl+G"
                checked={relativeGraphsEnabled}
                onSelect={() => { setOpenToolbarMenu(null); onToggleRelativeGraphs(); }}
              />
              <CommandBarDropdownItem
                label={t.toolbar.flatView}
                icon={flatViewLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ListTree className="h-4 w-4" />}
                shortcut="Ctrl+B"
                checked={flatView}
                disabled={!flatViewAvailable}
                onSelect={() => { setOpenToolbarMenu(null); onToggleFlatView(); }}
              />
            </CommandBarDropdown>
          </div>
        </div>
        {!isCompactWindow && (
          <div data-overflow-group="layout-menu" aria-hidden={isCollapsedGroup('layout-menu') || undefined} className={groupClass('layout-menu')}>
            <div ref={layoutControlRef} className="relative flex items-center">
              <CommandBarSplit
                label={layoutTriggerLabel}
                labelPosition={toolbarLabelPosition}
                icon={<LayoutTriggerIcon />}
                onClick={() => setOpenToolbarMenu(openToolbarMenu === 'layout' ? null : 'layout')}
                tooltip={t.header.layoutModes}
                ariaLabel={t.header.layoutModes}
                caretLabel={t.header.layoutModes}
                caretExpanded={openToolbarMenu === 'layout'}
                onCaretClick={() => setOpenToolbarMenu(openToolbarMenu === 'layout' ? null : 'layout')}
              />
              <CommandBarDropdown
                open={openToolbarMenu === 'layout' && Boolean(layoutControlRef.current)}
                onClose={() => setOpenToolbarMenu(null)}
                anchorRef={layoutControlRef}
                label={t.header.layoutModes}
                className="w-56"
              >
                <CommandBarDropdownHeading label={t.header.layoutModes} />
                {LAYOUT_COMMANDS.map(({ layout: layoutMode, shortcut, Icon }) => (
                  <CommandBarDropdownItem
                    key={layoutMode}
                    label={layoutLabel(t.header, layoutMode)}
                    icon={<Icon className="h-4 w-4" />}
                    shortcut={shortcut}
                    checked={layout === layoutMode}
                    onSelect={() => { setOpenToolbarMenu(null); onLayoutChange(layoutMode); }}
                  />
                ))}
              </CommandBarDropdown>
            </div>
          </div>
        )}
      </div>

      <div ref={menuRootRef} className="command-bar-actions flex items-center gap-1.5 flex-shrink-0">
        {windowsActionsAvailable && (
          <>
            <span className="command-bar-separator" aria-hidden="true" />
            <div data-overflow-group="windows-actions" aria-hidden={isCollapsedGroup('windows-actions') || undefined} className={groupClass('windows-actions')}>
              <CommandBarButton
                label={labels.explorer}
                labelPosition={toolbarLabelPosition}
                icon={<ExternalLink />}
                onClick={onShowInWindowsExplorer}
                disabled={!canOpenInExplorer}
                tooltip={t.toolbar.showInWindowsExplorer}
                ariaLabel={t.toolbar.showInWindowsExplorer}
              />

              <div ref={terminalControlRef} className="relative flex items-center">
                <CommandBarSplit
                  label={labels.terminal}
                  labelPosition={toolbarLabelPosition}
                  icon={<Terminal />}
                  onClick={() => onLaunchTerminal(lastTerminalOption)}
                  tooltip={terminalLabels[lastTerminalOption]}
                  ariaLabel={terminalLabels[lastTerminalOption]}
                  disabled={!canOpenTerminal}
                  caretLabel={t.toolbar.chooseTerminal}
                  caretDisabled={!canOpenTerminal}
                  caretExpanded={openToolbarMenu === 'terminal'}
                  onCaretClick={() => setOpenToolbarMenu(openToolbarMenu === 'terminal' ? null : 'terminal')}
                />
                <CommandBarDropdown
                  open={openToolbarMenu === 'terminal' && Boolean(terminalControlRef.current)}
                  onClose={() => setOpenToolbarMenu(null)}
                  anchorRef={terminalControlRef}
                  label={t.toolbar.chooseTerminal}
                >
                  {(['cmd', 'cmd-admin', 'powershell', 'powershell-admin'] as WindowsTerminalOption[]).map(option => (
                    <CommandBarDropdownItem
                      key={option}
                      label={terminalLabels[option]}
                      icon={<Terminal className="h-3.5 w-3.5" />}
                      checked={lastTerminalOption === option}
                      onSelect={() => { onLastTerminalOptionChange(option); onLaunchTerminal(option); setOpenToolbarMenu(null); }}
                    />
                  ))}
                </CommandBarDropdown>
              </div>
            </div>
          </>
        )}


        <span className="command-bar-separator" aria-hidden="true" />

        <div data-overflow-group="workspace-manager" aria-hidden={isCollapsedGroup('workspace-manager') || undefined} className={groupClass('workspace-manager')}>
          <CommandBarButton
            label={labels.workspace}
            labelPosition={toolbarLabelPosition}
            icon={<PanelsTopLeft className="text-cyan-400" />}
            onClick={onOpenWorkspaceManager}
            tooltip={workspaceTooltip}
            tooltipShortcut="Alt+W"
            ariaLabel={workspaceTooltip}
            badge={workspaceChangesPending}
          />
          <CommandBarButton
            label={labels.autoSave}
            labelPosition={toolbarLabelPosition}
            icon={<Save />}
            pressed={autoSaveWorkspace}
            onClick={onToggleAutoSaveWorkspace}
            tooltip={autoSaveTooltip}
            ariaLabel={autoSaveTooltip}
          />
          <CommandBarButton
            label={labels.styleLock}
            labelPosition={toolbarLabelPosition}
            icon={styleLocked ? <LockKeyhole /> : <UnlockKeyhole />}
            pressed={styleLocked}
            disabled={flatView}
            onClick={onToggleStyleLock}
            tooltip={styleLockTooltip}
            ariaLabel={styleLockTooltip}
          />
        </div>

        {!isCompactWindow && (
          <div data-overflow-group="locations-panel" aria-hidden={isCollapsedGroup('locations-panel') || undefined} className={groupClass('locations-panel')}>
            <CommandBarButton
              label={labels.locations}
              labelPosition={toolbarLabelPosition}
              icon={<PanelLeft />}
              pressed={locationsPanelOpen}
              onClick={onToggleLocationsPanel}
              tooltip={locationsPanelOpen ? t.toolbar.hideLocationsPanel : t.toolbar.showLocationsPanel}
              tooltipShortcut="Ctrl+L"
              ariaLabel={locationsPanelOpen ? t.toolbar.hideLocationsPanel : t.toolbar.showLocationsPanel}
            />
          </div>
        )}

        <div data-overflow-group="properties-panel" aria-hidden={isCollapsedGroup('properties-panel') || undefined} className={groupClass('properties-panel')}>
          <CommandBarButton
            label={labels.properties}
            labelPosition={toolbarLabelPosition}
            icon={<Info />}
            pressed={propertiesPanelOpen}
            onClick={onTogglePropertiesPanel}
            tooltip={propertiesPanelOpen ? t.toolbar.hidePropertiesPanel : t.toolbar.showPropertiesPanel}
            tooltipShortcut="F3"
            ariaLabel={`${propertiesPanelOpen ? t.toolbar.hidePropertiesPanel : t.toolbar.showPropertiesPanel} (F3)`}
          />
        </div>

        <ToolbarOverflowMenu
          label={t.toolbar.moreActions}
          groups={overflowGroups}
          collapsedIds={collapsedGroups}
          triggerTooltip={t.toolbar.moreActions}
          placementMinHeight={200}
          placementFlip={false}
        />
      </div>
    </header>
    </ToolbarDensityContext.Provider>
  );
};
