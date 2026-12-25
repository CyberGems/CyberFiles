import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePortalMenuPlacement } from '../hooks/usePortalMenuPlacement';
import { 
  HardDrive, 
  Download, 
  FileText, 
  Image as ImageIcon, 
  Code2, 
  Music, 
  Video,
  Monitor, 
  Smartphone,
  Camera,
  FolderOpen, 
  ChevronDown,
  ChevronRight,
  Trash2,
  X,
  Plus,
  GripVertical,
  Pencil,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Network,
  Unplug,
} from 'lucide-react';
import { DriveInfo, FileItem, NETWORK_PATH, QuickAccessItem, QuickAccessSortMode, RECENT_PATH, RECYCLE_BIN_PATH, SYSTEM_HOME_PATH } from '../types';
import { formatFileSize, isPathOnUnavailableDrive, isPathOnUnavailablePortableDevice, isPortableDeviceRoot, isSameOrDescendantPath, isUncPath, normalizeDriveLetter } from '../utils/fileSystem';
import { isValidDropDestinationPath } from '../utils/externalDrop';
import { buildNativeShellMenu, dropNativeShellMenu, invokeNativeShellMenuVerb, isTauriDesktop, listNativeDirectory, showNativeShellContextMenu, type BuiltNativeShellMenu, type RecycleBinStatus, type WindowsSpecialFolder } from '../utils/nativeFileSystem';
import { getCustomFolderIcon, type SavedFolderIcons } from '../utils/folderIconPreferences';
import { FolderIconRenderer } from './folderIconsData';
import { SidebarContextMenu, type SidebarContextMenuItem, type SidebarContextMenuState } from './SidebarContextMenu';
import { useLanguage } from '../locales/LanguageContext';
import { intlLocale } from '../locales/languages';
import { dismissAllTooltips, Tooltip, TooltipPreferenceContext } from './Tooltip';

interface FolderTreeState {
  folders: FileItem[];
  hasMore: boolean;
  nextOffset: number;
  loading: boolean;
  loaded: boolean;
  error: boolean;
}

interface SidebarProps {
  drives: DriveInfo[];
  quickAccess: QuickAccessItem[];
  onAddQuickAccess?: () => void;
  quickAccessSortMode: QuickAccessSortMode;
  onQuickAccessSortModeChange: (mode: QuickAccessSortMode) => void;
  onReorderQuickAccess: (draggedId: string, targetId: string) => void;
  onMoveQuickAccess: (itemId: string, direction: -1 | 1) => void;
  onOpenCustomQuickAccess: (item: QuickAccessItem, openInNewTab?: boolean) => void;
  onRenameQuickAccess: (id: string, name: string) => void;
  onRemoveQuickAccess: (id: string) => void;
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenInNewTab: (path: string) => void;
  onCopyPath: (path: string) => void;
  onOpenDrive?: (path: string, openInNewTab?: boolean) => void;
  onDisconnectNetworkDrive?: (driveLetter: string) => void;
  onEjectPortableDrive?: (rootPath: string) => void;
  windowsSpecialFolders: WindowsSpecialFolder[];
  onOpenWindowsSpecialFolder: (folder: WindowsSpecialFolder) => void;
  systemHomeTreeItems?: FileItem[];
  recycleBinSupported: boolean;
  recycleBinStatus: RecycleBinStatus | null;
  onOpenRecycleBin: () => void;
  onRequestEmptyRecycleBin: () => void;
  onOpenRecents: () => void;
  customFolderIcons?: SavedFolderIcons;
  onShellMenuVerbComplete?: () => void;
  onShellMenuVerbError?: (error: unknown) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  drives,
  quickAccess,
  onAddQuickAccess,
  quickAccessSortMode,
  onQuickAccessSortModeChange,
  onReorderQuickAccess,
  onMoveQuickAccess,
  onOpenCustomQuickAccess,
  onRenameQuickAccess,
  onRemoveQuickAccess,
  currentPath,
  onNavigate,
  onOpenInNewTab,
  onCopyPath,
  onOpenDrive,
  onDisconnectNetworkDrive,
  onEjectPortableDrive,
  windowsSpecialFolders,
  onOpenWindowsSpecialFolder,
  systemHomeTreeItems,
  recycleBinSupported,
  recycleBinStatus,
  onOpenRecycleBin,
  onRequestEmptyRecycleBin,
  onOpenRecents,
  customFolderIcons,
  onShellMenuVerbComplete,
  onShellMenuVerbError,
}) => {
  const { t, language } = useLanguage();
  const tooltipsEnabled = React.useContext(TooltipPreferenceContext);
  const windowsSpecialFolderLabels: Record<WindowsSpecialFolder['id'], string> = {
    programFilesX86: t.toolbar.programFilesX86,
    programFiles: t.toolbar.programFiles,
    appData: t.toolbar.appData,
    programData: t.toolbar.programData,
    system32: t.toolbar.system32,
    windows: t.toolbar.windowsFolder,
    editHosts: t.toolbar.editHostsFile,
  };
  const [editingQuickAccessId, setEditingQuickAccessId] = useState<string | null>(null);
  const [editingQuickAccessName, setEditingQuickAccessName] = useState('');
  const [draggingQuickAccessId, setDraggingQuickAccessId] = useState<string | null>(null);
  const quickAccessPointerDragRef = React.useRef<{
    sourceId: string;
    targetId: string | null;
    pointerId: number;
  } | null>(null);
  const [dragTargetQuickAccessId, setDragTargetQuickAccessId] = useState<string | null>(null);
  const [expandedFolderPaths, setExpandedFolderPaths] = useState<Set<string>>(() => new Set());
  const [folderTreeStates, setFolderTreeStates] = useState<Record<string, FolderTreeState>>({});
  const [quickAccessSortOpen, setQuickAccessSortOpen] = useState(false);
  const quickAccessSortRef = React.useRef<HTMLDivElement>(null);
  const quickAccessSortTriggerRef = React.useRef<HTMLButtonElement>(null);
  const quickAccessSortMenuRef = React.useRef<HTMLDivElement>(null);
  const availableDriveLetters = React.useMemo(
    () => new Set(drives.map(drive => normalizeDriveLetter(drive.letter)).filter(Boolean)),
    [drives],
  );
  const availablePortableRoots = React.useMemo(
    () => new Set(drives.filter(drive => drive.type === 'portable' && drive.rootPath).map(drive => drive.rootPath!.toLowerCase())),
    [drives],
  );
  const isSidebarPathOffline = React.useCallback((path: string) => (
    (availableDriveLetters.size > 0 && isPathOnUnavailableDrive(path, availableDriveLetters)) ||
    (drives.length > 0 && isPathOnUnavailablePortableDevice(path, availablePortableRoots))
  ), [availableDriveLetters, availablePortableRoots, drives.length]);

  useEffect(() => {
    if (drives.length === 0) return;
    setExpandedFolderPaths(previous => {
      if (![...previous].some(path => isSidebarPathOffline(path))) return previous;
      return new Set([...previous].filter(path => !isSidebarPathOffline(path)));
    });
    setFolderTreeStates(previous => {
      const keys = Object.keys(previous);
      if (!keys.some(path => isSidebarPathOffline(path))) return previous;
      return Object.fromEntries(Object.entries(previous).filter(([path]) => !isSidebarPathOffline(path)));
    });
  }, [drives.length, isSidebarPathOffline]);

  const loadFolderTreeChildren = async (path: string, offset = 0) => {
    /* "Este equipo" is a virtual location the backend cannot list: the tree shows the same
       drive and system-location children the main view composes for it. */
    if (path === SYSTEM_HOME_PATH) {
      const folders = systemHomeTreeItems ?? [];
      setFolderTreeStates(previous => ({
        ...previous,
        [path]: {
          folders,
          hasMore: false,
          nextOffset: folders.length,
          loading: false,
          loaded: true,
          error: false,
        },
      }));
      return;
    }
    setFolderTreeStates(previous => {
      const current = previous[path];
      if (current?.loading) return previous;
      return {
        ...previous,
        [path]: {
          folders: current?.folders ?? [],
          hasMore: current?.hasMore ?? false,
          nextOffset: current?.nextOffset ?? 0,
          loading: true,
          loaded: current?.loaded ?? false,
          error: false,
        },
      };
    });
    try {
      const page = await listNativeDirectory(path, offset);
      setFolderTreeStates(previous => {
        const current = previous[path];
        const folders = page.entries.filter(entry => entry.isFolder);
        return {
          ...previous,
          [path]: {
            folders: offset === 0 ? folders : [...(current?.folders ?? []), ...folders],
            hasMore: page.hasMore,
            nextOffset: page.nextOffset,
            loading: false,
            loaded: true,
            error: false,
          },
        };
      });
    } catch {
      setFolderTreeStates(previous => ({
        ...previous,
        [path]: {
          folders: previous[path]?.folders ?? [],
          hasMore: false,
          nextOffset: previous[path]?.nextOffset ?? 0,
          loading: false,
          loaded: previous[path]?.loaded ?? false,
          error: true,
        },
      }));
    }
  };

  const toggleFolderTreePath = (path: string) => {
    const willExpand = !expandedFolderPaths.has(path);
    setExpandedFolderPaths(previous => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    const state = folderTreeStates[path];
    if (willExpand && !state?.loaded && !state?.loading) void loadFolderTreeChildren(path);
  };

  /* The "Este equipo" children come from app state instead of a directory listing, so a tree
     expanded before the drive enumeration finished must refresh once the items arrive. */
  useEffect(() => {
    if (!expandedFolderPaths.has(SYSTEM_HOME_PATH)) return;
    const items = systemHomeTreeItems ?? [];
    setFolderTreeStates(previous => {
      const current = previous[SYSTEM_HOME_PATH];
      if (!current?.loaded || current.loading) return previous;
      if (current.folders.length === items.length) return previous;
      return { ...previous, [SYSTEM_HOME_PATH]: { ...current, folders: items } };
    });
  }, [systemHomeTreeItems, expandedFolderPaths]);

  const renderFolderTreeChildren = (path: string, depth: number): React.ReactNode => {
    const state = folderTreeStates[path];
    if (!state) return null;
    return (
      <div className="space-y-0.5">
        {state.loading && state.folders.length === 0 && (
          <div className="px-2 py-1 text-[10px] text-neutral-500">{t.sidebar.loadingFolderTree}</div>
        )}
        {state.error && state.folders.length === 0 && (
          <div className="px-2 py-1 text-[10px] text-rose-300">{t.sidebar.folderTreeFailed}</div>
        )}
        {state.loaded && state.folders.length === 0 && !state.error && (
          <div className="px-2 py-1 text-[10px] text-neutral-500">{t.sidebar.noSubfolders}</div>
        )}
        {state.folders.map(folder => {
          const childExpanded = expandedFolderPaths.has(folder.path);
          const childState = folderTreeStates[folder.path];
          const isDriveRootChild = /^[a-zA-Z]:\\$/i.test(folder.path) || isPortableDeviceRoot(folder.path);
          return (
            <div key={folder.path}>
              <div className="flex min-w-0 items-center gap-0.5" style={{ paddingLeft: String(Math.min(depth, 12) * 10) + 'px' }}>
                <Tooltip label={(childExpanded ? t.sidebar.collapseFolderTree : t.sidebar.expandFolderTree).replace('{name}', folder.name)} placement="right">
                  <button
                    type="button"
                    aria-label={(childExpanded ? t.sidebar.collapseFolderTree : t.sidebar.expandFolderTree).replace('{name}', folder.name)}
                    aria-expanded={childExpanded}
                    onClick={() => toggleFolderTreePath(folder.path)}
                    className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-800 hover:text-cyan-200"
                  >
                    {childExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  </button>
                </Tooltip>
                  <Tooltip label={t.sidebar.openTreeFolder.replace('{name}', folder.name)} placement="right">
                    <button
                      type="button"
                      data-file-drop-path={isValidDropDestinationPath(folder.path) ? folder.path : undefined}
                      data-file-drop-raw-path={folder.path || undefined}
                      onClick={() => onNavigate(folder.path)}
                      onContextMenu={event => openSidebarContextMenu(event, folder.name, buildTreeChildMenuItems(folder, { x: event.clientX, y: event.clientY }), `tree:${folder.path}`)}
                      className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-1 text-left text-[10px] transition-colors ${activeMenuTargetKey === `tree:${folder.path}` ? 'bg-neutral-900 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100'}`}
                    >
                    <FolderIconRenderer
                      config={getCustomFolderIcon(folder.path, customFolderIcons ?? {})}
                      size="small"
                      fallbackIcon={isDriveRootChild
                        ? <HardDrive className="h-3 w-3 flex-shrink-0 text-cyan-300" />
                        : <FolderOpen className="h-3 w-3 flex-shrink-0 text-amber-300" />}
                    />
                    <span className="truncate">{folder.name}</span>
                  </button>
                </Tooltip>
              </div>
              {childExpanded && renderFolderTreeChildren(folder.path, depth + 1)}
              {childExpanded && childState?.loading && childState.folders.length > 0 && (
                <div className="py-0.5 text-[9px] text-neutral-500" style={{ paddingLeft: String(Math.min(depth + 1, 12) * 10 + 20) + 'px' }}>{t.sidebar.loadingFolderTree}</div>
              )}
            </div>
          );
        })}
        {state.hasMore && (
          <Tooltip label={t.sidebar.loadNextFolderPage} placement="right">
            <button
              type="button"
              disabled={state.loading}
              onClick={() => void loadFolderTreeChildren(path, state.nextOffset)}
              className="ml-5 rounded px-1.5 py-0.5 text-left text-[9px] text-cyan-300 hover:bg-neutral-900 disabled:opacity-50"
            >
              {state.loading ? t.sidebar.loadingFolderTree : t.sidebar.loadMoreFolders}
            </button>
          </Tooltip>
        )}
      </div>
    );
  };
  const [collapsedSections, setCollapsedSections] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('cyberfiles_sidebar_collapsed_sections_v1') || 'null');
      return {
        drives: saved?.drives === true,
        quickAccess: saved?.quickAccess === true,
        advancedWindowsFolders: typeof saved?.advancedWindowsFolders === 'boolean' ? saved.advancedWindowsFolders : true,
      };
    } catch {
      return { drives: false, quickAccess: false, advancedWindowsFolders: true };
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('cyberfiles_sidebar_collapsed_sections_v1', JSON.stringify(collapsedSections));
    } catch {
      // Sidebar section preferences remain available for the current session.
    }
  }, [collapsedSections]);

  useEffect(() => {
    if (!quickAccessSortOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (quickAccessSortRef.current?.contains(target) || quickAccessSortMenuRef.current?.contains(target)) return;
      setQuickAccessSortOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQuickAccessSortOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [quickAccessSortOpen]);

  /* Portalled with fixed positioning: the sidebar clips its own overflow, so an
     inline menu gets cut off at the sidebar bottom on short windows. */
  const { placement: quickAccessSortPlacement, armPlacement: armQuickAccessSortPlacement } = usePortalMenuPlacement({
    open: quickAccessSortOpen,
    triggerRef: quickAccessSortTriggerRef,
    menuRef: quickAccessSortMenuRef,
    minHeight: 120,
  });

  const toggleSection = (section: 'drives' | 'quickAccess' | 'advancedWindowsFolders') => {
    setCollapsedSections(previous => ({ ...previous, [section]: !previous[section] }));
  };

  const startQuickAccessRename = (item: QuickAccessItem) => {
    setEditingQuickAccessId(item.id);
    setEditingQuickAccessName(item.name);
  };

  const cancelQuickAccessRename = () => {
    setEditingQuickAccessId(null);
    setEditingQuickAccessName('');
  };

  const saveQuickAccessRename = (id: string) => {
    const name = editingQuickAccessName.trim().slice(0, 80);
    if (!name) return;
    onRenameQuickAccess(id, name);
    cancelQuickAccessRename();
  };

  const beginQuickAccessPointerDrag = (event: React.PointerEvent<HTMLButtonElement>, sourceId: string) => {
    if (quickAccessSortMode !== 'manual' || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dismissAllTooltips();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    quickAccessPointerDragRef.current = { sourceId, targetId: null, pointerId: event.pointerId };
    setDraggingQuickAccessId(sourceId);
    setDragTargetQuickAccessId(null);
  };

  const updateQuickAccessPointerDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = quickAccessPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const targetElement = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-quick-access-drop-id]');
    const candidateId = targetElement?.dataset.quickAccessDropId ?? null;
    const targetId = candidateId && candidateId !== drag.sourceId ? candidateId : null;
    drag.targetId = targetId;
    setDragTargetQuickAccessId(previous => previous === targetId ? previous : targetId);
  };

  const finishQuickAccessPointerDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    cancelled = false,
  ) => {
    const drag = quickAccessPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (!cancelled && drag.targetId) onReorderQuickAccess(drag.sourceId, drag.targetId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    quickAccessPointerDragRef.current = null;
    setDraggingQuickAccessId(null);
    setDragTargetQuickAccessId(null);
  };

  const getQuickAccessIcon = (iconName: string) => {
    switch (iconName) {
      case 'monitor': return <Monitor className="w-3.5 h-3.5" />;
      case 'network': return <Network className="w-3.5 h-3.5" />;
      case 'desktop': return <Monitor className="w-3.5 h-3.5" />;
      case 'download': return <Download className="w-3.5 h-3.5" />;
      case 'downloads': return <Download className="w-3.5 h-3.5" />;
      case 'documents': return <FileText className="w-3.5 h-3.5" />;
      case 'pictures': return <ImageIcon className="w-3.5 h-3.5" />;
      case 'music': return <Music className="w-3.5 h-3.5" />;
      case 'videos': return <Video className="w-3.5 h-3.5" />;
      case 'folder': return <FolderOpen className="w-3.5 h-3.5" />;
      case 'image': return <ImageIcon className="w-3.5 h-3.5" />;
      case 'code': return <Code2 className="w-3.5 h-3.5" />;
      default: return <FolderOpen className="w-3.5 h-3.5" />;
    }
  };

  const canEmptyRecycleBin = recycleBinSupported && recycleBinStatus?.available === true && recycleBinStatus.itemCount > 0;
  const recycleBinStateLabel = !recycleBinSupported
    ? t.sidebar.recycleBinDesktopOnly
    : !recycleBinStatus
      ? t.sidebar.recycleBinChecking
      : !recycleBinStatus.available
        ? t.sidebar.recycleBinUnavailable
        : recycleBinStatus.itemCount === 0
          ? t.sidebar.recycleBinEmpty
          : t.sidebar.recycleBinContents
            .replace('{count}', new Intl.NumberFormat(intlLocale(language)).format(recycleBinStatus.itemCount))
            .replace('{size}', formatFileSize(recycleBinStatus.totalBytes));
  /* Shown inside the Empty action: the count made the label wide enough to eat
     the title's click area, and the confirm dialog already states it. */
  const recycleBinSizeLabel = recycleBinStatus ? formatFileSize(recycleBinStatus.totalBytes) : '';

  /* Right-click menus: every sidebar element builds its own action list, mirroring the
     inline affordances each row already offers. */
  const [sidebarContextMenu, setSidebarContextMenu] = useState<SidebarContextMenuState | null>(null);
  const [sidebarShellMenu, setSidebarShellMenu] = useState<BuiltNativeShellMenu | null>(null);
  const activeMenuTargetKey = sidebarContextMenu?.targetKey ?? null;
  const openSidebarContextMenu = (event: React.MouseEvent, title: string, items: SidebarContextMenuItem[], targetKey?: string) => {
    event.preventDefault();
    event.stopPropagation();
    dismissAllTooltips();
    setSidebarContextMenu({ x: event.clientX, y: event.clientY, title, targetKey, items });
  };

  const closeSidebarContextMenu = React.useCallback(() => {
    setSidebarContextMenu(null);
    setSidebarShellMenu(previous => {
      if (previous) void dropNativeShellMenu(previous.token);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!sidebarContextMenu || !isTauriDesktop()) {
      setSidebarShellMenu(previous => {
        if (previous) void dropNativeShellMenu(previous.token);
        return null;
      });
      return;
    }
    const shellTargets = sidebarContextMenu.items.find(item => item.shellTargets?.length)?.shellTargets;
    if (!shellTargets?.length) {
      setSidebarShellMenu(previous => {
        if (previous) void dropNativeShellMenu(previous.token);
        return null;
      });
      return;
    }
    let cancelled = false;
    void buildNativeShellMenu(shellTargets, sidebarContextMenu.x, sidebarContextMenu.y)
      .then(model => {
        if (cancelled) {
          void dropNativeShellMenu(model.token);
          return;
        }
        setSidebarShellMenu(previous => {
          if (previous) void dropNativeShellMenu(previous.token);
          return model;
        });
      })
      .catch(error => {
        console.error('[shell-menu] sidebar build failed', error);
        if (!cancelled) {
          setSidebarShellMenu(previous => {
            if (previous) void dropNativeShellMenu(previous.token);
            return null;
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sidebarContextMenu]);

  const handleSidebarShellVerb = React.useCallback((verbId: number) => {
    if (!sidebarShellMenu) return;
    void invokeNativeShellMenuVerb(sidebarShellMenu.token, verbId)
      .then(() => {
        onShellMenuVerbComplete?.();
        closeSidebarContextMenu();
      })
      .catch(error => {
        console.error('[shell-menu] sidebar verb failed', verbId, error);
        onShellMenuVerbError?.(error);
      });
  }, [closeSidebarContextMenu, onShellMenuVerbComplete, onShellMenuVerbError, sidebarShellMenu]);

  /* Plain filesystem paths and the Shell-backed virtual locations can be handed to
     Explorer's own Shell context menu (Recents has no Shell equivalent). */
  const shellMenuSupportedPath = (path: string) => isUncPath(path)
    || /^[a-zA-Z]:[\\/]/.test(path)
    || path === SYSTEM_HOME_PATH
    || path === NETWORK_PATH
    || path === RECYCLE_BIN_PATH;
  const buildMoreOptionsItem = (paths: string[], origin: { x: number; y: number }): SidebarContextMenuItem => {
    const supported = paths.filter(shellMenuSupportedPath);
    return {
      id: 'more-options',
      label: t.contextMenu.showMoreOptions,
      icon: <MoreHorizontal className="h-4 w-4" />,
      shellTargets: supported.length > 0 ? supported : undefined,
      onSelect: () => {
        if (supported.length === 0) return;
        void showNativeShellContextMenu(supported, origin.x, origin.y);
      },
    };
  };

  const buildQuickAccessMenuItems = (item: QuickAccessItem, origin: { x: number; y: number }): SidebarContextMenuItem[] => {
    const isVirtualLocation = item.path === SYSTEM_HOME_PATH || item.path === NETWORK_PATH;
    const items: SidebarContextMenuItem[] = [
      {
        id: 'open',
        label: t.sidebar.contextOpen,
        icon: <FolderOpen className="h-4 w-4" />,
        onSelect: () => isVirtualLocation || item.isCustom ? onOpenCustomQuickAccess(item) : onNavigate(item.path),
      },
      {
        id: 'open-new-tab',
        label: t.sidebar.contextOpenInNewTab,
        icon: <ExternalLink className="h-4 w-4" />,
        onSelect: () => item.isCustom ? onOpenCustomQuickAccess(item, true) : onOpenInNewTab(item.path),
      },
    ];
    if (!isVirtualLocation) {
      items.push({ id: 'copy-path', label: t.sidebar.contextCopyPath, icon: <Copy className="h-4 w-4" />, onSelect: () => onCopyPath(item.path) });
    }
    if (item.isCustom) {
      items.push(
        { id: 'quick-access-custom-separator', separator: true },
        { id: 'rename', label: t.sidebar.renameQuickAccess, icon: <Pencil className="h-4 w-4" />, onSelect: () => startQuickAccessRename(item) },
        { id: 'remove', label: t.sidebar.removeQuickAccess, icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => onRemoveQuickAccess(item.id) },
      );
    }
    if (shellMenuSupportedPath(item.path)) {
      items.push({ id: 'quick-access-separator', separator: true }, buildMoreOptionsItem([item.path], origin));
    }
    return items;
  };

  const buildRecentsMenuItems = (): SidebarContextMenuItem[] => [
    { id: 'open', label: t.sidebar.contextOpen, icon: <Clock className="h-4 w-4" />, onSelect: onOpenRecents },
    { id: 'open-new-tab', label: t.sidebar.contextOpenInNewTab, icon: <ExternalLink className="h-4 w-4" />, onSelect: () => onOpenInNewTab(RECENT_PATH) },
  ];

  const buildRecycleBinMenuItems = (origin: { x: number; y: number }): SidebarContextMenuItem[] => {
    const items: SidebarContextMenuItem[] = [
      { id: 'open', label: t.sidebar.contextOpen, icon: <Trash2 className="h-4 w-4" />, disabled: !recycleBinSupported, onSelect: onOpenRecycleBin },
      { id: 'open-new-tab', label: t.sidebar.contextOpenInNewTab, icon: <ExternalLink className="h-4 w-4" />, disabled: !recycleBinSupported, onSelect: () => onOpenInNewTab(RECYCLE_BIN_PATH) },
      { id: 'recycle-bin-separator', separator: true },
      { id: 'empty', label: t.sidebar.emptyRecycleBinAction, icon: <Trash2 className="h-4 w-4" />, danger: true, disabled: !canEmptyRecycleBin, onSelect: onRequestEmptyRecycleBin },
    ];
    if (recycleBinSupported) {
      items.push({ id: 'recycle-bin-more-options-separator', separator: true }, buildMoreOptionsItem([RECYCLE_BIN_PATH], origin));
    }
    return items;
  };

  const buildDriveMenuItems = (drive: DriveInfo, origin: { x: number; y: number }): SidebarContextMenuItem[] => {
    const rootPath = drive.rootPath ?? `${drive.letter}\\`;
    const items: SidebarContextMenuItem[] = [
      { id: 'open', label: t.sidebar.contextOpen, icon: <HardDrive className="h-4 w-4" />, onSelect: () => onOpenDrive ? onOpenDrive(rootPath) : onNavigate(rootPath) },
      { id: 'open-new-tab', label: t.sidebar.contextOpenInNewTab, icon: <ExternalLink className="h-4 w-4" />, onSelect: () => onOpenDrive ? onOpenDrive(rootPath, true) : onOpenInNewTab(rootPath) },
      { id: 'copy-path', label: t.sidebar.contextCopyPath, icon: <Copy className="h-4 w-4" />, onSelect: () => onCopyPath(rootPath) },
    ];
    if (drive.type === 'portable' && drive.rootPath && onEjectPortableDrive) {
      items.push(
        { id: 'eject-separator', separator: true },
        { id: 'eject', label: t.sidebar.contextEjectDrive, icon: <Unplug className="h-4 w-4" />, danger: true, onSelect: () => onEjectPortableDrive(drive.rootPath!) },
      );
    }
    if (drive.type === 'network' && onDisconnectNetworkDrive) {
      items.push(
        { id: 'drive-separator', separator: true },
        { id: 'disconnect', label: t.sidebar.contextDisconnectDrive, icon: <Unplug className="h-4 w-4" />, danger: true, onSelect: () => onDisconnectNetworkDrive(drive.letter) },
      );
    }
    if (shellMenuSupportedPath(rootPath)) {
      items.push({ id: 'drive-more-options-separator', separator: true }, buildMoreOptionsItem([rootPath], origin));
    }
    return items;
  };

  const buildSpecialFolderMenuItems = (folder: WindowsSpecialFolder, origin: { x: number; y: number }): SidebarContextMenuItem[] => [
    { id: 'open', label: t.sidebar.contextOpen, icon: <FolderOpen className="h-4 w-4" />, onSelect: () => onOpenWindowsSpecialFolder(folder) },
    { id: 'open-new-tab', label: t.sidebar.contextOpenInNewTab, icon: <ExternalLink className="h-4 w-4" />, onSelect: () => onOpenInNewTab(folder.path) },
    { id: 'copy-path', label: t.sidebar.contextCopyPath, icon: <Copy className="h-4 w-4" />, onSelect: () => onCopyPath(folder.path) },
    { id: 'special-folder-separator', separator: true },
    buildMoreOptionsItem([folder.path], origin),
  ];

  const buildTreeChildMenuItems = (folder: FileItem, origin: { x: number; y: number }): SidebarContextMenuItem[] => {
    const items: SidebarContextMenuItem[] = [
      { id: 'open', label: t.sidebar.contextOpen, icon: <FolderOpen className="h-4 w-4" />, onSelect: () => onNavigate(folder.path) },
      { id: 'open-new-tab', label: t.sidebar.contextOpenInNewTab, icon: <ExternalLink className="h-4 w-4" />, onSelect: () => onOpenInNewTab(folder.path) },
      { id: 'copy-path', label: t.sidebar.contextCopyPath, icon: <Copy className="h-4 w-4" />, onSelect: () => onCopyPath(folder.path) },
    ];
    if (shellMenuSupportedPath(folder.path)) {
      items.push({ id: 'tree-child-separator', separator: true }, buildMoreOptionsItem([folder.path], origin));
    }
    return items;
  };

  /* The section-wide sort and add controls sit on the "Este equipo" row when that row exists
     (desktop builds); the web layout keeps them on the section header. */
  const homeRowHostsControls = quickAccess.some(item => item.path === SYSTEM_HOME_PATH);
  const quickAccessControls = (
    <>
      <div ref={quickAccessSortRef} className="relative">
        <Tooltip label={t.sidebar.quickAccessSort} placement="right">
          <button
            ref={quickAccessSortTriggerRef}
            type="button"
            aria-label={t.sidebar.quickAccessSort}
            aria-haspopup="menu"
            aria-expanded={quickAccessSortOpen}
            onClick={() => {
              if (quickAccessSortOpen) {
                setQuickAccessSortOpen(false);
                return;
              }
              armQuickAccessSortPlacement();
              setQuickAccessSortOpen(true);
            }}
            className="flex max-w-[68px] items-center gap-1 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-300 outline-none transition-colors hover:border-cyan-800 hover:bg-neutral-800 hover:text-cyan-100 focus-visible:ring-1 focus-visible:ring-cyan-500/70"
          >
            <span>{quickAccessSortMode === 'manual' ? t.sidebar.quickAccessSortManual : quickAccessSortMode === 'name' ? t.sidebar.quickAccessSortName : t.sidebar.quickAccessSortNameDescending}</span>
            <ChevronDown className="h-3 w-3 flex-shrink-0 text-neutral-500" />
          </button>
        </Tooltip>
        {quickAccessSortOpen && quickAccessSortPlacement && createPortal(
          <div
            ref={quickAccessSortMenuRef}
            role="menu"
            aria-label={t.sidebar.quickAccessSort}
            style={{ position: 'fixed', top: quickAccessSortPlacement.top, right: quickAccessSortPlacement.right, maxHeight: quickAccessSortPlacement.maxHeight }}
            className="z-[90] w-28 overflow-y-auto rounded-md border border-neutral-700 bg-neutral-900 py-1 shadow-xl"
          >
            {([
              ['manual', t.sidebar.quickAccessSortManual],
              ['name', t.sidebar.quickAccessSortName],
              ['name-desc', t.sidebar.quickAccessSortNameDescending],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="menuitemradio"
                aria-checked={quickAccessSortMode === mode}
                onClick={() => { onQuickAccessSortModeChange(mode); setQuickAccessSortOpen(false); }}
                className={"flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[10px] transition-colors " + (quickAccessSortMode === mode ? "bg-neutral-800 text-cyan-200" : "text-neutral-300 hover:bg-neutral-800/70 hover:text-neutral-100")}
              >
                <span>{label}</span>
                {quickAccessSortMode === mode && <Check className="h-3 w-3 text-cyan-300" />}
              </button>
            ))}
          </div>,
          document.body,
        )}
      </div>
      {onAddQuickAccess && (
        <Tooltip label={t.sidebar.addQuickAccess} placement="right">
          <button
            type="button"
            onClick={onAddQuickAccess}
            aria-label={t.sidebar.addQuickAccess}
            className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}
    </>
  );
  return (
    <aside
      className="cyberfiles-sidebar h-full w-full min-w-0 overflow-hidden bg-neutral-950 border-r border-neutral-800/80 flex flex-col justify-between select-none flex-shrink-0 text-xs"
      onContextMenu={event => event.preventDefault()}
    >
      <TooltipPreferenceContext.Provider value={tooltipsEnabled && !sidebarContextMenu}>
      <div className="p-3 space-y-5 overflow-y-auto flex-1">
        {(quickAccess.length > 0 || onAddQuickAccess) && (
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => toggleSection('quickAccess')}
                aria-expanded={!collapsedSections.quickAccess}
                aria-label={`${t.sidebar.quickAccessTitle}: ${collapsedSections.quickAccess ? t.sidebar.expandSection : t.sidebar.collapseSection}`}
                className="collapse-toggle flex min-w-0 flex-1 items-center gap-1 rounded-lg px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
              >
                {collapsedSections.quickAccess ? <ChevronRight data-collapse-chevron="true" className="h-3 w-3" /> : <ChevronDown data-collapse-chevron="true" className="h-3 w-3" />}
                <span>{t.sidebar.quickAccessTitle}</span>
              </button>
              {!homeRowHostsControls && quickAccessControls}
            </div>

            {!collapsedSections.quickAccess && <div className="space-y-0.5">
              {quickAccess.map(item => {
                const isSelected = currentPath.toLowerCase() === item.path.toLowerCase()
                  || (item.path === NETWORK_PATH && isUncPath(currentPath));
                const isEditing = editingQuickAccessId === item.id;

                if (isEditing && item.isCustom) {
                  return (
                    <form
                      key={item.id}
                      onSubmit={event => {
                        event.preventDefault();
                        saveQuickAccessRename(item.id);
                      }}
                      className="flex min-w-0 items-center gap-1 rounded-md bg-neutral-900/80 px-1 py-1"
                    >
                      <Tooltip label={t.sidebar.quickAccessNamePlaceholder} placement="right">
                        <input
                          autoFocus
                          type="text"
                          value={editingQuickAccessName}
                          aria-label={t.sidebar.quickAccessNamePlaceholder}
                          maxLength={80}
                          onChange={event => setEditingQuickAccessName(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelQuickAccessRename();
                            }
                          }}
                          className="min-w-0 flex-1 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-100 outline-none focus:border-cyan-500/70"
                        />
                      </Tooltip>
                      <Tooltip label={t.sidebar.saveQuickAccessName} placement="right">
                        <button
                          type="submit"
                          disabled={!editingQuickAccessName.trim()}
                          aria-label={t.sidebar.saveQuickAccessName}
                          className="rounded p-1 text-cyan-300 transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      </Tooltip>
                      <Tooltip label={t.sidebar.cancelQuickAccessRename} placement="right">
                        <button
                          type="button"
                          onClick={cancelQuickAccessRename}
                          aria-label={t.sidebar.cancelQuickAccessRename}
                          className="rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    </form>
                  );
                }

                const isOffline = isSidebarPathOffline(item.path);
                const isVirtualLocation = item.path === SYSTEM_HOME_PATH || item.path === NETWORK_PATH;
                const canExpandTree = isTauriDesktop() && !isOffline && (item.path === SYSTEM_HOME_PATH || !isVirtualLocation);
                const treeExpanded = !isOffline && expandedFolderPaths.has(item.path);

                return (
                  <React.Fragment key={item.id}>
                  <div
                    data-quick-access-drop-id={isVirtualLocation ? undefined : item.id}
                    onContextMenu={event => openSidebarContextMenu(event, item.name, buildQuickAccessMenuItems(item, { x: event.clientX, y: event.clientY }), `quick:${item.id}`)}
                    className={"group flex min-w-0 items-center gap-0.5 rounded " + (dragTargetQuickAccessId === item.id ? "ring-1 ring-cyan-500/60 bg-cyan-950/20 " : "") + (draggingQuickAccessId === item.id ? "opacity-50" : "")}
                  >
                    {quickAccessSortMode === 'manual' && !isVirtualLocation && (
                      <Tooltip label={t.sidebar.quickAccessReorderHint} placement="right">
                        <button
                          type="button"
                          draggable={false}
                          aria-label={t.sidebar.quickAccessReorder + ': ' + item.name}
                          onPointerDown={event => beginQuickAccessPointerDrag(event, item.id)}
                          onPointerMove={updateQuickAccessPointerDrag}
                          onPointerUp={event => finishQuickAccessPointerDrag(event)}
                          onPointerCancel={event => finishQuickAccessPointerDrag(event, true)}
                          onLostPointerCapture={event => {
                            if (quickAccessPointerDragRef.current?.pointerId !== event.pointerId) return;
                            quickAccessPointerDragRef.current = null;
                            setDraggingQuickAccessId(null);
                            setDragTargetQuickAccessId(null);
                          }}
                          onKeyDown={event => {
                            if (!event.altKey) return;
                            const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
                            if (direction === 0) return;
                            event.preventDefault();
                            onMoveQuickAccess(item.id, direction);
                          }}
                          className={`touch-none select-none flex-shrink-0 rounded p-0.5 text-neutral-600 transition-colors hover:text-neutral-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70 ${draggingQuickAccessId === item.id ? 'cursor-grabbing text-cyan-300' : 'cursor-grab'}`}
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    )}
                    {canExpandTree && (
                      <Tooltip label={(treeExpanded ? t.sidebar.collapseFolderTree : t.sidebar.expandFolderTree).replace('{name}', item.name)} placement="right">
                        <button
                          type="button"
                          aria-label={(treeExpanded ? t.sidebar.collapseFolderTree : t.sidebar.expandFolderTree).replace('{name}', item.name)}
                          aria-expanded={treeExpanded}
                          onClick={() => toggleFolderTreePath(item.path)}
                          className="flex h-6 w-5 flex-shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-800 hover:text-cyan-200"
                        >
                          {treeExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip
                      label={
                        isVirtualLocation
                          ? item.name
                          : isOffline
                            ? t.sidebar.quickAccessDriveOfflineHint.replace('{path}', item.path)
                            : item.path
                      }
                      placement="right"
                    >
                      <button
                        type="button"
                        draggable={false}
                        data-file-drop-path={!isVirtualLocation && !isOffline && isValidDropDestinationPath(item.path) ? item.path : undefined}
                        data-file-drop-raw-path={item.path || undefined}
                        aria-disabled={isOffline || undefined}
                        onClick={() => isVirtualLocation || item.isCustom ? onOpenCustomQuickAccess(item) : onNavigate(item.path)}
                        className={`flex min-w-0 flex-1 items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors ${
                          isOffline
                            ? `cursor-not-allowed text-neutral-500 opacity-65 ${activeMenuTargetKey === `quick:${item.id}` ? 'bg-neutral-900/40' : 'hover:bg-neutral-900/40'}`
                            : isSelected
                              ? 'bg-neutral-800/90 text-cyan-300 font-medium'
                              : activeMenuTargetKey === `quick:${item.id}`
                                ? 'bg-neutral-900 text-neutral-100'
                                : 'text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={isOffline ? 'text-neutral-600' : isSelected ? 'text-cyan-400' : 'text-neutral-400'}>
                            {getCustomFolderIcon(item.path, customFolderIcons ?? {}) ? (
                              <FolderIconRenderer
                                config={getCustomFolderIcon(item.path, customFolderIcons ?? {})}
                                size="small"
                              />
                            ) : (
                              getQuickAccessIcon(item.icon)
                            )}
                          </span>
                          <span className="truncate text-[11px]">{item.name}</span>
                        </span>

                        {isOffline ? (
                          <span className="ml-1 flex-shrink-0 rounded border border-amber-500/30 bg-amber-950/30 px-1.5 py-0.5 text-[9px] font-medium text-amber-300/90">
                            {t.sidebar.quickAccessDriveOffline}
                          </span>
                        ) : item.count !== undefined ? (
                          <span className="ml-1 flex-shrink-0 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-[9px] font-sans text-neutral-400">
                            {item.count}
                          </span>
                        ) : null}
                      </button>
                    </Tooltip>

                    {item.path === SYSTEM_HOME_PATH && (
                      <div className="flex flex-shrink-0 items-center gap-0.5">
                        {quickAccessControls}
                      </div>
                    )}

                    {item.isCustom && (
                      <div className="flex flex-shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <Tooltip label={t.sidebar.renameQuickAccess} placement="right">
                          <button
                            type="button"
                            onClick={() => startQuickAccessRename(item)}
                            aria-label={t.sidebar.renameQuickAccess}
                            className="rounded p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </Tooltip>
                        <Tooltip label={t.sidebar.removeQuickAccess} placement="right">
                          <button
                            type="button"
                            onClick={() => onRemoveQuickAccess(item.id)}
                            aria-label={t.sidebar.removeQuickAccess}
                            className="rounded p-1 text-neutral-500 transition-colors hover:bg-rose-950/60 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500/70"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </Tooltip>
                      </div>
                    )}
                  </div>
                  {treeExpanded && (
                    <div className="pb-1" style={{ paddingLeft: quickAccessSortMode === 'manual' ? '1.75rem' : '0.25rem' }}>
                      {renderFolderTreeChildren(item.path, 1)}
                    </div>
                  )}
                  </React.Fragment>
                );
              })}
              <Tooltip label={t.sidebar.recentsHint} placement="right">
                <button
                  type="button"
                  onClick={onOpenRecents}
                  onContextMenu={event => openSidebarContextMenu(event, t.sidebar.recentsTitle, buildRecentsMenuItems(), 'recents')}
                  aria-label={t.sidebar.recentsTitle}
                  aria-current={currentPath === RECENT_PATH ? 'page' : undefined}
                  className={"flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors " + (currentPath === RECENT_PATH ? "bg-neutral-800/90 text-cyan-300 font-medium" : activeMenuTargetKey === 'recents' ? "bg-neutral-900 text-neutral-100" : "text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100")}
                >
                  <Clock className={"h-3.5 w-3.5 flex-shrink-0 " + (currentPath === RECENT_PATH ? "text-cyan-400" : "text-neutral-400")} />
                  <span className="min-w-0 truncate text-[11px]">{t.sidebar.recentsTitle}</span>
                </button>
              </Tooltip>
              <div
                className="group flex min-w-0 items-center gap-1"
                data-file-drop-recycle-bin={recycleBinSupported ? 'true' : undefined}
                onContextMenu={event => openSidebarContextMenu(event, t.sidebar.recycleBinTitle, buildRecycleBinMenuItems({ x: event.clientX, y: event.clientY }), 'recycle-bin')}
              >
                <Tooltip label={!recycleBinSupported ? t.sidebar.recycleBinDesktopOnly : canEmptyRecycleBin ? undefined : recycleBinStateLabel} placement="right">
                  <span className="flex min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={!recycleBinSupported}
                      onClick={onOpenRecycleBin}
                      aria-label={t.sidebar.recycleBinTitle}
                      aria-current={currentPath === RECYCLE_BIN_PATH ? 'page' : undefined}
                      className={"flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 " + (currentPath === RECYCLE_BIN_PATH ? "bg-neutral-800/90 text-cyan-300 font-medium" : activeMenuTargetKey === 'recycle-bin' ? "bg-neutral-900 text-neutral-100" : "text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100")}
                    >
                      <Trash2 className={"h-3.5 w-3.5 flex-shrink-0 " + (currentPath === RECYCLE_BIN_PATH ? "text-cyan-400" : "text-neutral-400")} />
                      <span className="min-w-0 truncate text-[11px]">{t.sidebar.recycleBinTitle}</span>
                    </button>
                  </span>
                </Tooltip>
                {canEmptyRecycleBin && (
                  <Tooltip label={t.sidebar.emptyRecycleBinAction} placement="right">
                    <button
                      type="button"
                      onClick={onRequestEmptyRecycleBin}
                      aria-label={t.sidebar.emptyRecycleBinAction}
                      /* Zero width until hover or focus: the hidden action used to
                         reserve space and truncate the row title all the time. */
                      className="pane-action-danger -ml-1 flex max-w-0 shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md border-0 bg-neutral-900 px-0 py-0 text-[10px] font-semibold text-neutral-100 opacity-0 transition-all duration-150 hover:border-rose-800/70 hover:bg-rose-950/30 hover:text-rose-100 group-hover:ml-0 group-hover:max-w-[12rem] group-hover:border group-hover:px-2 group-hover:py-1 group-hover:opacity-100 group-focus-within:ml-0 group-focus-within:max-w-[12rem] group-focus-within:border group-focus-within:px-2 group-focus-within:py-1 group-focus-within:opacity-100"
                    >
                      <span>{t.sidebar.emptyRecycleBinButton}</span>
                      <span className="font-medium tabular-nums text-neutral-300">{recycleBinSizeLabel}</span>
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>}
          </div>
        )}

        {drives.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => toggleSection('drives')}
            aria-expanded={!collapsedSections.drives}
            aria-label={`${t.sidebar.drivesTitle}: ${collapsedSections.drives ? t.sidebar.expandSection : t.sidebar.collapseSection}`}
            className="collapse-toggle flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
          >
            {collapsedSections.drives ? <ChevronRight data-collapse-chevron="true" className="h-3 w-3" /> : <ChevronDown data-collapse-chevron="true" className="h-3 w-3" />}
            <span>{t.sidebar.drivesTitle}</span>
          </button>

          {!collapsedSections.drives && <div className="space-y-1">
            {drives.map((drive) => {
              const isPortable = drive.type === 'portable';
              const driveRootPath = drive.rootPath ?? `${drive.letter}\\`;
              const hasCapacity = Number.isFinite(drive.totalBytes) && drive.totalBytes > 0;
              const usedPercentage = hasCapacity ? Math.min(100, Math.round((drive.usedBytes / drive.totalBytes) * 100)) : 0;
              const isSelected = drive.rootPath
                ? isSameOrDescendantPath(currentPath, drive.rootPath)
                : Boolean(drive.letter) && currentPath.toUpperCase().startsWith(`${drive.letter.toUpperCase()}\\`);
              const portableIcon = drive.deviceSubtype === 'camera'
                ? <Camera className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-emerald-300' : 'text-emerald-400/80'}`} />
                : drive.deviceSubtype === 'media'
                  ? <Music className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-emerald-300' : 'text-emerald-400/80'}`} />
                  : <Smartphone className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-emerald-300' : 'text-emerald-400/80'}`} />;

              return (
                <div
                  key={drive.id}
                  role="button"
                  tabIndex={0}
                  onContextMenu={event => openSidebarContextMenu(event, drive.label, buildDriveMenuItems(drive, { x: event.clientX, y: event.clientY }), `drive:${drive.id}`)}
                  data-file-drop-path={!isPortable && isValidDropDestinationPath(driveRootPath) ? driveRootPath : undefined}
                  data-file-drop-raw-path={driveRootPath || undefined}
                  onClick={() => onOpenDrive ? onOpenDrive(driveRootPath) : onNavigate(driveRootPath)}
                  onKeyDown={event => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      if (onOpenDrive) onOpenDrive(driveRootPath);
                      else onNavigate(driveRootPath);
                    }
                  }}
                  className={`group w-full text-left p-2 rounded-lg border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-neutral-900 border-cyan-500/40 text-neutral-100 shadow-sm'
                      : activeMenuTargetKey === `drive:${drive.id}`
                        ? 'bg-neutral-900/70 border-neutral-700 text-neutral-100'
                        : 'bg-neutral-950/60 border-neutral-800/60 text-neutral-300 hover:bg-neutral-900/70 hover:border-neutral-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5 gap-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isPortable ? (
                        portableIcon
                      ) : drive.type === 'network' ? (
                        <Network className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-indigo-300' : 'text-indigo-400/80'}`} />
                      ) : (
                        <HardDrive className={`w-3.5 h-3.5 flex-shrink-0 ${isSelected ? 'text-cyan-400' : 'text-neutral-400'}`} />
                      )}
                      {!isPortable && <span className="font-sans font-bold text-xs flex-shrink-0">{drive.letter}</span>}
                      <span className={`truncate ${isPortable ? 'text-xs font-medium text-neutral-200' : 'text-[11px] text-neutral-400 max-w-[100px]'}`}>{drive.label}</span>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {drive.type === 'network' && onDisconnectNetworkDrive && (
                        <Tooltip label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', drive.letter)} placement="right">
                          <button
                            type="button"
                            aria-label={t.pane.networkDisconnectDriveTooltip.replace('{drive}', drive.letter)}
                            onClick={event => {
                              event.stopPropagation();
                              onDisconnectNetworkDrive(drive.letter);
                            }}
                            className="rounded p-0.5 text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-rose-300 group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Unplug className="w-3 h-3" />
                          </button>
                        </Tooltip>
                      )}
                      {(!isPortable || hasCapacity) && (
                        <span className="text-[10px] text-neutral-400 font-sans">{hasCapacity ? `${usedPercentage}%` : '—'}</span>
                      )}
                    </div>
                  </div>

                  {isPortable && !hasCapacity ? (
                    <div className="truncate text-[10px] text-neutral-400 font-sans">
                      {drive.deviceTypeLabel || t.pane.portableDevice}
                    </div>
                  ) : (
                    <>
                      {/* Usage Meter Bar */}
                      <div className="w-full h-1 bg-neutral-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            usedPercentage > 85 ? 'bg-rose-500' : usedPercentage > 65 ? 'bg-amber-400' : 'bg-cyan-500'
                          }`}
                          style={{ width: hasCapacity ? `${usedPercentage}%` : '0%' }}
                        />
                      </div>

                      <div className="flex justify-between text-[9px] text-neutral-400 mt-1 font-sans">
                        <span>{t.sidebar.freeOf.replace('{free}', hasCapacity ? formatFileSize(drive.totalBytes - drive.usedBytes) : '—')}</span>
                        <span>{t.sidebar.totalOf.replace('{total}', hasCapacity ? formatFileSize(drive.totalBytes) : '—')}</span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>}
        </div>
        )}

        {windowsSpecialFolders.length > 0 && (
          <section className="space-y-1">
            <button
              type="button"
              onClick={() => toggleSection('advancedWindowsFolders')}
              aria-expanded={!collapsedSections.advancedWindowsFolders}
              aria-label={`${t.toolbar.advancedWindowsFolders}: ${collapsedSections.advancedWindowsFolders ? t.sidebar.expandSection : t.sidebar.collapseSection}`}
              className="collapse-toggle flex w-full min-w-0 items-center gap-1 rounded-lg px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70"
            >
              {collapsedSections.advancedWindowsFolders ? <ChevronRight data-collapse-chevron="true" className="h-3 w-3" /> : <ChevronDown data-collapse-chevron="true" className="h-3 w-3" />}
              <span>{t.toolbar.advancedWindowsFolders}</span>
            </button>
            {!collapsedSections.advancedWindowsFolders && <div className="space-y-0.5">
              {windowsSpecialFolders.map(folder => {
                const label = windowsSpecialFolderLabels[folder.id];
                const isSelected = currentPath.toLowerCase() === folder.path.toLowerCase();
                return (
                  <Tooltip key={folder.id} label={folder.path} placement="right">
                    <button
                      type="button"
                      onClick={() => onOpenWindowsSpecialFolder(folder)}
                      onContextMenu={event => openSidebarContextMenu(event, label, buildSpecialFolderMenuItems(folder, { x: event.clientX, y: event.clientY }), `special:${folder.id}`)}
                      aria-label={`${label}: ${folder.path}`}
                      aria-current={isSelected ? 'location' : undefined}
                      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors ${isSelected ? 'bg-neutral-800/90 font-medium text-cyan-300' : activeMenuTargetKey === `special:${folder.id}` ? 'bg-neutral-900 text-neutral-100' : 'text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100'}`}
                    >
                      {folder.isFile ? <FileText className={`h-4 w-4 flex-shrink-0 ${isSelected ? 'text-cyan-300' : 'text-neutral-500'}`} /> : <FolderOpen className={`h-4 w-4 flex-shrink-0 ${isSelected ? 'text-cyan-300' : 'text-neutral-500'}`} />}
                      <span className="min-w-0 truncate text-[11px]">{label}</span>
                    </button>
                  </Tooltip>
                );
              })}
            </div>}
          </section>
        )}
      </div>
      </TooltipPreferenceContext.Provider>
      {sidebarContextMenu && (
        <SidebarContextMenu
          menu={sidebarContextMenu}
          shellMenuItems={sidebarShellMenu?.items}
          onShellVerb={handleSidebarShellVerb}
          onClose={closeSidebarContextMenu}
        />
      )}
    </aside>
  );
};
