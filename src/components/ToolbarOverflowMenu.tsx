import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronsRight } from 'lucide-react';
import { KeyboardShortcutContent } from './KeyboardShortcut';
import { Tooltip } from './Tooltip';
import { usePortalMenuPlacement } from '../hooks/usePortalMenuPlacement';
import { isMenuNavigationKey, nextMenuIndex } from '../utils/menuKeyboard';

export interface ToolbarOverflowEntry {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  disabled?: boolean;
  /** Extra explanation, shown as the native hint when the entry is disabled. */
  hint?: string;
  /** Toggle state drawn as a dot (command bar toggles). */
  pressed?: boolean;
  /** Current choice drawn as a tick (view modes, zoom levels). */
  checked?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export interface ToolbarOverflowGroup {
  id: string;
  /** Section heading; an empty label renders the group without one. */
  label: string;
  entries: ToolbarOverflowEntry[];
}

interface ToolbarOverflowMenuProps {
  label: string;
  groups: ToolbarOverflowGroup[];
  /**
   * Ids of groups currently folded into this menu by a toolbar fit pass. When
   * omitted the menu is uncontrolled: it always shows its trigger and every
   * group, which is what a pane's "more actions" menu needs.
   */
  collapsedIds?: string[];
  triggerIcon?: React.ReactNode;
  triggerClassName?: string;
  triggerOpenClassName?: string;
  /** Tooltip for the trigger; while the menu is open it is suppressed. */
  triggerTooltip?: string;
  menuClassName?: string;
  placementMinHeight?: number;
  placementFlip?: boolean;
}

/**
 * Overflow menu shared by the command bar and the pane action bar.
 *
 * The panel is portalled to `document.body` with fixed positioning: both bars
 * clip their own overflow, so a menu rendered inline gets cut off and focusing
 * its items can drag ancestor scroll offsets and shift the bar's content out
 * of view. Keyboard handling (arrows, Home/End, Escape returning focus to the
 * trigger) lives here once instead of being reimplemented per bar.
 */
export const ToolbarOverflowMenu: React.FC<ToolbarOverflowMenuProps> = ({
  label,
  groups,
  collapsedIds,
  triggerIcon,
  triggerClassName = 'command-control',
  triggerOpenClassName = 'border-cyan-700/70 text-cyan-200',
  triggerTooltip,
  menuClassName = 'w-[min(22rem,calc(100vw-1rem))] bg-neutral-950/95 p-1.5 text-xs backdrop-blur-md',
  placementMinHeight,
  placementFlip = true,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { placement, armPlacement } = usePortalMenuPlacement({
    open,
    triggerRef,
    menuRef,
    ...(placementMinHeight !== undefined ? { minHeight: placementMinHeight } : {}),
    flip: placementFlip,
  });

  const controlled = collapsedIds !== undefined;
  const hasCollapsed = controlled ? collapsedIds.length > 0 : true;

  useEffect(() => {
    if (controlled && open && !hasCollapsed) setOpen(false);
  }, [controlled, open, hasCollapsed]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (!isMenuNavigationKey(event.key) || !menuRef.current) return;
      const items = Array.from(menuRef.current.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)'));
      if (items.length === 0) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      items[nextMenuIndex(currentIndex, items.length, event.key)]?.focus({ preventScroll: true });
    };
    const onWindowResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onWindowResize);
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true }));
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onWindowResize);
    };
  }, [open]);

  const openGroups = groups.filter(group => (!controlled || (collapsedIds?.includes(group.id) ?? false)) && group.entries.length > 0);

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => {
        if (open) {
          setOpen(false);
          return;
        }
        armPlacement();
        setOpen(true);
      }}
      className={`${triggerClassName} ${open ? triggerOpenClassName : ''}`}
    >
      {triggerIcon ?? <ChevronsRight className="h-4 w-4" aria-hidden="true" />}
    </button>
  );

  return (
    <div ref={rootRef} className="toolbar-overflow-root relative shrink-0">
      {hasCollapsed && (triggerTooltip
        ? <Tooltip label={triggerTooltip} placement="bottom" disabled={open}>{trigger}</Tooltip>
        : trigger)}
      {open && placement && hasCollapsed && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          data-command-bar-portal="true"
          style={{ position: 'fixed', top: placement.top, right: placement.right, maxHeight: placement.maxHeight }}
          className={`z-[90] overflow-y-auto rounded-lg border border-neutral-700 shadow-2xl ${menuClassName}`}
        >
          {openGroups.map((group, groupIndex) => (
            <React.Fragment key={group.id}>
              {groupIndex > 0 && !group.label && <div aria-hidden="true" className="my-1 h-px bg-neutral-800" />}
              <div role="group" aria-label={group.label || undefined} className="py-1">
                {group.label && (
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{group.label}</div>
                )}
                {group.entries.map(entry => (
                  <button
                    key={entry.id}
                    type="button"
                    role={entry.pressed !== undefined ? 'menuitemcheckbox' : entry.checked !== undefined ? 'menuitemradio' : 'menuitem'}
                    aria-checked={entry.pressed ?? entry.checked}
                    aria-label={entry.label}
                    title={entry.hint}
                    disabled={entry.disabled}
                    onClick={() => {
                      setOpen(false);
                      entry.onSelect();
                      triggerRef.current?.focus({ preventScroll: true });
                    }}
                    className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-500/70 disabled:cursor-not-allowed disabled:opacity-40 ${entry.danger ? 'text-rose-300 hover:bg-rose-950/40' : 'text-neutral-200 hover:bg-neutral-800 hover:text-cyan-200'}`}
                  >
                    {entry.icon && <span className="flex h-4 w-4 shrink-0 items-center justify-center text-neutral-400">{entry.icon}</span>}
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                    {entry.checked
                      ? <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                      : entry.shortcut && <kbd className="keyboard-hint shrink-0"><KeyboardShortcutContent shortcut={entry.shortcut} /></kbd>}
                    {entry.pressed !== undefined && <span aria-hidden="true" className={`ml-1 h-1.5 w-1.5 shrink-0 rounded-full ${entry.pressed ? 'bg-cyan-300' : 'bg-transparent'}`} />}
                  </button>
                ))}
              </div>
            </React.Fragment>
          ))}
          {openGroups.length === 0 && (
            <div className="px-2.5 py-2 text-neutral-500" role="presentation">{label}</div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
};
