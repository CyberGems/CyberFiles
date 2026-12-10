import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { FileDropOperation, RECYCLE_BIN_PATH, type TabSizePreferences } from '../types';
import { isTauriDesktop, describeNativeAddressTarget } from '../utils/nativeFileSystem';
import { isPortableDeviceRoot } from '../utils/fileSystem';
import {
  canDropExternalPathsOnDestination,
  getExternalDragLeafName,
  normalizeExternalDroppedPaths,
  planAddressBarDrop,
  resolveExternalDropOperation,
  type AddressBarDropEntry,
  type AddressBarDropPlan,
  type ExternalDropRejectionReason,
} from '../utils/externalDrop';
import { dismissAllTooltips } from '../components/Tooltip';

interface ExternalFileDragEventPayload {
  kind: 'enter' | 'over' | 'drop' | 'leave';
  paths: string[];
  x: number;
  y: number;
  scaleFactor: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export type ExternalInvalidDropReason = ExternalDropRejectionReason | 'invalid-pane' | 'mixed-folders';

interface UseExternalFileDropOptions {
  enabled?: boolean;
  tabSizePreferences: TabSizePreferences;
  labels: {
    dragCopyTo: string;
    dragMoveTo: string;
    dragSendToRecycleBin: string;
    dragNotAllowed: string;
    dragGoToFolder: string;
    dragModifierHint: string;
  };
  onDropExternalFiles: (
    paths: string[],
    targetFolderPath: string,
    operation: FileDropOperation,
    targetPane?: 'left' | 'right',
  ) => void;
  /* Dropping on the address bar navigates instead of copying: the bar names a
     folder, so the drop is interpreted as "show me this location". A drag that
     starts outside the app reports only paths, so the type is left unknown and
     the app resolves it before planning. */
  onDropOnAddressBar?: (entries: AddressBarDropEntry[], targetPane?: 'left' | 'right') => void;
  onInvalidDrop?: (reason: ExternalInvalidDropReason, operation: FileDropOperation) => void;
}

const EDGE_SCROLL_MARGIN_PX = 36;
const EDGE_SCROLL_MAX_STEP_PX = 14;

function buildGhostDocumentIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.classList.add('cyberfiles-file-drag-ghost-icon');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z');
  const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  poly.setAttribute('points', '14 2 14 8 20 8');
  svg.append(path, poly);
  return svg;
}

function computeEdgeScrollSpeed(offsetFromStart: number, offsetFromEnd: number): number {
  if (offsetFromStart < EDGE_SCROLL_MARGIN_PX) {
    const ratio = 1 - Math.max(0, offsetFromStart) / EDGE_SCROLL_MARGIN_PX;
    return -Math.max(2, Math.round(ratio * EDGE_SCROLL_MAX_STEP_PX));
  }
  if (offsetFromEnd < EDGE_SCROLL_MARGIN_PX) {
    const ratio = 1 - Math.max(0, offsetFromEnd) / EDGE_SCROLL_MARGIN_PX;
    return Math.max(2, Math.round(ratio * EDGE_SCROLL_MAX_STEP_PX));
  }
  return 0;
}

export function useExternalFileDrop({
  enabled = true,
  tabSizePreferences,
  labels,
  onDropExternalFiles,
  onDropOnAddressBar,
  onInvalidDrop,
}: UseExternalFileDropOptions) {
  const optionsRef = useRef({ tabSizePreferences, labels, onDropExternalFiles, onDropOnAddressBar, onInvalidDrop });
  optionsRef.current = { tabSizePreferences, labels, onDropExternalFiles, onDropOnAddressBar, onInvalidDrop };

  useEffect(() => {
    if (!enabled || !isTauriDesktop()) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let activePaths: string[] = [];
    let highlightedTarget: HTMLElement | null = null;
    let dragGhost: HTMLDivElement | null = null;
    let tabActivationTimer: number | null = null;
    let hoveredTabKey: string | null = null;
    let scrollRafId: number | null = null;
    let scrollState: { viewport: HTMLElement; dx: number; dy: number } | null = null;
    /* A drag that starts outside the app reports only paths. The address bar
       needs to know which of them are folders, so the type is resolved once
       per path and reused for the rest of the drag. A path whose lookup has
       not answered yet stays unknown instead of being guessed as a file. */
    const folderTypeCache = new Map<string, boolean>();
    const pendingTypeLookups = new Set<string>();
    const cacheKey = (path: string) => path.trim().toLowerCase();

    const resolveDraggedTypes = (paths: string[]) => {
      for (const path of paths) {
        const key = cacheKey(path);
        if (folderTypeCache.has(key) || pendingTypeLookups.has(key)) continue;
        pendingTypeLookups.add(key);
        void describeNativeAddressTarget(path)
          .then(target => { folderTypeCache.set(key, target.kind === 'folder'); })
          .catch(() => { /* Unreadable paths stay unknown and are left out later. */ })
          .finally(() => { pendingTypeLookups.delete(key); });
      }
    };

    const typedEntries = (paths: string[]): AddressBarDropEntry[] => paths.map(path => {
      const known = folderTypeCache.get(cacheKey(path));
      return known === undefined ? { path } : { path, isFolder: known };
    });

    const clearTabActivationTimer = () => {
      if (tabActivationTimer !== null) {
        window.clearTimeout(tabActivationTimer);
        tabActivationTimer = null;
      }
      hoveredTabKey = null;
    };

    const stopEdgeScroll = () => {
      scrollState = null;
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
      }
    };

    const runEdgeScrollFrame = () => {
      if (!scrollState || !scrollState.viewport.isConnected) {
        stopEdgeScroll();
        return;
      }
      const { viewport, dx, dy } = scrollState;
      if (dx === 0 && dy === 0) {
        stopEdgeScroll();
        return;
      }
      viewport.scrollBy(dx, dy);
      scrollRafId = window.requestAnimationFrame(runEdgeScrollFrame);
    };

    const updateEdgeScroll = (hit: Element | null, clientX: number, clientY: number) => {
      if (!hit || hit.closest('[role="dialog"], [aria-modal="true"]')) {
        stopEdgeScroll();
        return;
      }
      const viewport = hit.closest<HTMLElement>('.cyberfiles-file-viewport');
      if (!viewport) {
        stopEdgeScroll();
        return;
      }
      const bounds = viewport.getBoundingClientRect();
      const canScrollY = viewport.scrollHeight > viewport.clientHeight + 2;
      const canScrollX = viewport.scrollWidth > viewport.clientWidth + 2;
      const dy = canScrollY
        ? computeEdgeScrollSpeed(clientY - bounds.top, bounds.bottom - clientY)
        : 0;
      const dx = canScrollX
        ? computeEdgeScrollSpeed(clientX - bounds.left, bounds.right - clientX)
        : 0;
      if (dx === 0 && dy === 0) {
        stopEdgeScroll();
        return;
      }
      scrollState = { viewport, dx, dy };
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(runEdgeScrollFrame);
      }
    };

    const setHighlightedTarget = (target: HTMLElement | null) => {
      if (highlightedTarget === target) return;
      highlightedTarget?.classList.remove('cyberfiles-file-drop-target');
      highlightedTarget = target;
      highlightedTarget?.classList.add('cyberfiles-file-drop-target');
    };

    const ensureDragGhost = (paths: string[]) => {
      if (dragGhost && dragGhost.dataset.signature === `${paths[0] ?? ''}\u0000${paths.length}`) {
        return dragGhost;
      }
      dragGhost?.remove();

      const ghost = document.createElement('div');
      ghost.className = 'cyberfiles-file-drag-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.dataset.signature = `${paths[0] ?? ''}\u0000${paths.length}`;

      const summary = document.createElement('div');
      summary.className = 'cyberfiles-file-drag-ghost-summary';
      const icon = buildGhostDocumentIcon();
      const name = document.createElement('span');
      name.className = 'cyberfiles-file-drag-ghost-name';
      name.textContent = paths[0] ? getExternalDragLeafName(paths[0]) : '';
      summary.append(icon, name);

      if (paths.length > 1) {
        const count = document.createElement('span');
        count.className = 'cyberfiles-file-drag-ghost-count';
        count.textContent = String(paths.length);
        summary.append(count);
      }

      const action = document.createElement('div');
      action.className = 'cyberfiles-file-drag-ghost-action';
      const hint = document.createElement('div');
      hint.className = 'cyberfiles-file-drag-ghost-hint';
      ghost.append(summary, action, hint);
      document.body.append(ghost);
      dragGhost = ghost;
      return ghost;
    };

    const updateDragGhost = (
      clientX: number,
      clientY: number,
      paths: string[],
      destinationPath: string | null,
      allowed: boolean,
      operation: FileDropOperation,
      isNavigation = false,
    ) => {
      const { labels: currentLabels } = optionsRef.current;
      const ghost = ensureDragGhost(paths);
      ghost.dataset.allowed = allowed ? 'true' : 'false';
      ghost.dataset.operation = isNavigation ? 'navigate' : operation;

      const action = ghost.querySelector<HTMLElement>('.cyberfiles-file-drag-ghost-action');
      if (action) {
        action.textContent = allowed && destinationPath
          ? isNavigation
            ? currentLabels.dragGoToFolder.replace('{target}', destinationPath)
            : destinationPath === RECYCLE_BIN_PATH
              ? currentLabels.dragSendToRecycleBin
              : (operation === 'copy' ? currentLabels.dragCopyTo : currentLabels.dragMoveTo).replace('{target}', destinationPath)
          : currentLabels.dragNotAllowed;
      }
      const hint = ghost.querySelector<HTMLElement>('.cyberfiles-file-drag-ghost-hint');
      if (hint) {
        const showModifierHint = allowed && !isNavigation && destinationPath !== RECYCLE_BIN_PATH;
        hint.textContent = showModifierHint ? currentLabels.dragModifierHint : '';
        hint.style.display = showModifierHint ? '' : 'none';
      }

      const maxLeft = Math.max(8, window.innerWidth - ghost.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - ghost.offsetHeight - 8);
      ghost.style.left = `${Math.min(Math.max(8, clientX + 18), maxLeft)}px`;
      ghost.style.top = `${Math.min(Math.max(8, clientY + 20), maxTop)}px`;
    };

    const updateTabHoverActivation = (hit: Element | null) => {
      const tabTarget = hit && !hit.closest('[role="dialog"], [aria-modal="true"]')
        ? hit.closest<HTMLElement>('[data-file-drop-tab-id]')
        : null;
      const { tabSizePreferences: prefs } = optionsRef.current;
      const tabKey = tabTarget?.dataset.fileDropTabId || null;
      if (
        !tabTarget
        || !tabKey
        || tabTarget.dataset.activeFolderTab === 'true'
        || !prefs.dragHoverActivationEnabled
      ) {
        clearTabActivationTimer();
        return;
      }
      if (hoveredTabKey === tabKey) return;
      clearTabActivationTimer();
      hoveredTabKey = tabKey;
      const targetEl = tabTarget;
      tabActivationTimer = window.setTimeout(() => {
        tabActivationTimer = null;
        if (hoveredTabKey === tabKey && targetEl.isConnected) {
          targetEl.click();
        }
      }, prefs.dragHoverActivationDelay);
    };

    const resolveExternalTarget = (
      clientX: number,
      clientY: number,
      paths: string[],
      payload: ExternalFileDragEventPayload,
    ) => {
      const hit = document.elementFromPoint(clientX, clientY);
      updateEdgeScroll(hit, clientX, clientY);
      updateTabHoverActivation(hit);

      if (!hit || hit.closest('[role="dialog"], [aria-modal="true"]')) {
        return {
          element: null as HTMLElement | null,
          destinationPath: null as string | null,
          navigation: null as AddressBarDropPlan | null,
          targetPane: undefined as 'left' | 'right' | undefined,
          operation: 'copy' as FileDropOperation,
          allowed: false,
          invalidReason: undefined as ExternalInvalidDropReason | undefined,
        };
      }

      const paneAttr = hit.closest<HTMLElement>('[data-file-drop-pane]')?.dataset.fileDropPane;
      const hitPane: 'left' | 'right' | undefined =
        paneAttr === 'left' ? 'left' : paneAttr === 'right' ? 'right' : undefined;

      /* The address bar is checked before the pane markers: it sits inside the
         pane, so the pane-level drop path would otherwise claim the drop and
         copy the items instead of showing their folder. Its own marker carries
         no writable path; the destination comes from what was dropped. A
         breadcrumb segment inside the bar is an explicit folder destination
         and keeps its copy or move behaviour. */
      const addressBar = hit.closest<HTMLElement>('[data-address-bar-drop]');
      const breadcrumbInsideBar = addressBar
        ? hit.closest<HTMLElement>('[data-file-drop-path], [data-file-drop-raw-path]')
        : null;
      if (addressBar && !(breadcrumbInsideBar && addressBar.contains(breadcrumbInsideBar))) {
        const plan = planAddressBarDrop(typedEntries(paths));
        return {
          element: plan.kind === 'navigate' ? addressBar : null,
          destinationPath: plan.kind === 'navigate' ? plan.destinationPath : null,
          navigation: plan,
          targetPane: hitPane,
          operation: 'copy' as FileDropOperation,
          allowed: plan.kind === 'navigate',
          invalidReason: undefined as ExternalInvalidDropReason | undefined,
        };
      }

      /* The Recycle Bin row is a virtual location without a real path, so it carries its own
         marker attribute and is resolved before the folder-based drop destinations. Drive and
         device roots cannot be recycled, so the row rejects them like any other destination. */
      const recycleElement = hit.closest<HTMLElement>('[data-file-drop-recycle-bin]');
      if (recycleElement) {
        const canRecycle = paths.every(path =>
          !isPortableDeviceRoot(path) && !/^[a-zA-Z]:\\$/i.test(path));
        return {
          element: canRecycle ? recycleElement : null,
          destinationPath: RECYCLE_BIN_PATH,
          navigation: null,
          targetPane: undefined as 'left' | 'right' | undefined,
          operation: 'move' as FileDropOperation,
          allowed: canRecycle,
          invalidReason: undefined as ExternalInvalidDropReason | undefined,
        };
      }

      const element = hit.closest<HTMLElement>('[data-file-drop-path], [data-file-drop-raw-path]');
      const targetPane = hitPane;
      const destinationPath = element?.dataset.fileDropPath || null;
      const rawPath = element?.dataset.fileDropRawPath || destinationPath;

      if (!destinationPath) {
        const invalidReason: ExternalInvalidDropReason | undefined = rawPath
          ? (isPortableDeviceRoot(rawPath) ? 'portable-root' : 'invalid-pane')
          : undefined;
        return {
          element: null,
          destinationPath: null,
          navigation: null,
          targetPane,
          operation: 'copy' as FileDropOperation,
          allowed: false,
          invalidReason,
        };
      }

      const operation = resolveExternalDropOperation(paths, destinationPath, {
        ctrlKey: payload.ctrlKey,
        shiftKey: payload.shiftKey,
      });
      const validation = canDropExternalPathsOnDestination(paths, destinationPath, operation);
      return {
        element: validation.allowed ? element : null,
        destinationPath,
        navigation: null,
        targetPane,
        operation,
        allowed: validation.allowed,
        invalidReason: validation.allowed ? undefined : validation.reason,
      };
    };

    const cleanup = () => {
      activePaths = [];
      clearTabActivationTimer();
      stopEdgeScroll();
      setHighlightedTarget(null);
      dragGhost?.remove();
      dragGhost = null;
    };

    const handleNativePointerDown = () => {
      if (dragGhost || highlightedTarget || activePaths.length > 0) {
        cleanup();
      }
    };
    document.addEventListener('pointerdown', handleNativePointerDown, true);

    void listen<ExternalFileDragEventPayload>('external-file-drag', event => {
      if (cancelled) return;
      const payload = event.payload;
      if (payload.kind === 'leave') {
        cleanup();
        return;
      }

      const dpr = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : (payload.scaleFactor || 1);
      const clientX = payload.x / dpr;
      const clientY = payload.y / dpr;

      if (payload.kind === 'enter') {
        dismissAllTooltips();
        activePaths = normalizeExternalDroppedPaths(payload.paths);
        resolveDraggedTypes(activePaths);
      }

      const pathsForOperation = payload.kind === 'drop' && payload.paths.length > 0
        ? normalizeExternalDroppedPaths(payload.paths)
        : activePaths;

      if (pathsForOperation.length === 0) {
        if (payload.kind === 'drop') cleanup();
        else {
          setHighlightedTarget(null);
          dragGhost?.remove();
          dragGhost = null;
        }
        return;
      }

      const resolution = resolveExternalTarget(clientX, clientY, pathsForOperation, payload);

      if (payload.kind === 'drop') {
        cleanup();
        if (resolution.navigation?.kind === 'navigate') {
          optionsRef.current.onDropOnAddressBar?.(typedEntries(pathsForOperation), resolution.targetPane);
        } else if (resolution.navigation?.kind === 'rejected') {
          optionsRef.current.onInvalidDrop?.(
            resolution.navigation.reason === 'mixed-folders' ? 'mixed-folders' : 'invalid-pane',
            resolution.operation,
          );
        } else if (resolution.allowed && resolution.destinationPath) {
          optionsRef.current.onDropExternalFiles(
            pathsForOperation,
            resolution.destinationPath,
            resolution.operation,
            resolution.targetPane,
          );
        } else if (resolution.invalidReason) {
          optionsRef.current.onInvalidDrop?.(resolution.invalidReason, resolution.operation);
        }
        return;
      }

      setHighlightedTarget(resolution.element);
      updateDragGhost(
        clientX,
        clientY,
        pathsForOperation,
        resolution.destinationPath,
        resolution.allowed,
        resolution.operation,
        Boolean(resolution.navigation),
      );
    }).then(stop => {
      if (cancelled) stop();
      else unlisten = stop;
    }).catch(() => {
      // Event listener unavailable outside Tauri
    });

    return () => {
      cancelled = true;
      unlisten?.();
      document.removeEventListener('pointerdown', handleNativePointerDown, true);
      cleanup();
    };
  }, [enabled]);
}
