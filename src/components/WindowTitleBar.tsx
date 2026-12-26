import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { BookOpen, Bug, ChevronRight, ClipboardCopy, Gem, Globe, Heart, HelpCircle, Info, Keyboard, Minus, MoreHorizontal, Pin, Power, RefreshCw, ScrollText, Search, Settings, Star, X } from 'lucide-react';
import { useLanguage } from '../locales/LanguageContext';
import { HELP_URLS } from '../utils/helpLinks';
import { copyDiagnosticInfo } from '../utils/diagnostics';
import { dismissAllTooltips, Tooltip } from './Tooltip';
import { TitleBarUpdateButton } from './TitleBarUpdateButton';
import { BrandIcon, BrandWordmark } from './BrandIcon';

const MENU_ITEM_CLASS = 'flex w-full items-center gap-2 whitespace-nowrap px-3 py-2 text-left text-xs text-neutral-300 transition-colors hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none';
const MENU_DIVIDER_CLASS = 'mx-2 my-1 border-t border-neutral-800';

interface WindowTitleBarProps {
  showWindowControls: boolean;
  onOpenSettings: () => void;
  onOpenSearch: () => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  onCheckUpdates: () => void;
  onOpenAbout: () => void;
  onExit: () => void;
  onWindowControlError: () => void;
  /** Version offered by the updater, when one is pending: shows the titlebar notice. */
  updateVersion?: string | null;
  onOpenUpdate?: () => void;
}

export function WindowTitleBar({ showWindowControls, onOpenSettings, onOpenSearch, onOpenCommandPalette, onOpenShortcuts, onCheckUpdates, onOpenAbout, onExit, onWindowControlError, updateVersion, onOpenUpdate }: WindowTitleBarProps) {
  const { t, language, toggleLanguage } = useLanguage();
  const [appWindow, setAppWindow] = useState<ReturnType<typeof getCurrentWindow> | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  useEffect(() => { if (!moreMenuOpen) setHelpMenuOpen(false); }, [moreMenuOpen]);
  const moreRegionRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement>(null);
  const morePanelRef = useRef<HTMLDivElement>(null);
  const helpTriggerRef = useRef<HTMLButtonElement>(null);
  const helpFlyoutRef = useRef<HTMLDivElement>(null);
  const helpFlyoutTimersRef = useRef<{ open: ReturnType<typeof setTimeout> | null; close: ReturnType<typeof setTimeout> | null }>({ open: null, close: null });
  const focusHelpItemOnOpenRef = useRef(false);
  const dragStartRef = useRef<{ pointerId: number; x: number; y: number; fromInteractive: boolean } | null>(null);
  /* Set when a drag begins over a button: its click must not fire on release.
     Cleared by that click or by the next pointerdown, whichever comes first. */
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!showWindowControls) {
      setAppWindow(null);
      return;
    }

    try {
      setAppWindow(getCurrentWindow());
    } catch {
      setAppWindow(null);
    }
  }, [showWindowControls]);

  useEffect(() => {
    if (!appWindow) return;
    let mounted = true;
    let stopListening: (() => void) | undefined;

    void appWindow.isMaximized().then(maximized => {
      if (mounted) setIsMaximized(maximized);
    }).catch(() => undefined);

    void appWindow.onResized(() => {
      void appWindow.isMaximized().then(maximized => {
        if (mounted) setIsMaximized(maximized);
      }).catch(() => undefined);
    }).then(unlisten => {
      if (mounted) stopListening = unlisten;
      else unlisten();
    }).catch(() => undefined);

    return () => {
      mounted = false;
      stopListening?.();
    };
  }, [appWindow]);

  useEffect(() => {
    if (!appWindow) return;
    let mounted = true;
    let stopListening: (() => void) | undefined;

    void appWindow.onFocusChanged(() => dismissAllTooltips()).then(unlisten => {
      if (mounted) stopListening = unlisten;
      else unlisten();
    }).catch(() => undefined);

    return () => {
      mounted = false;
      stopListening?.();
    };
  }, [appWindow]);

  useEffect(() => {
    const handleAltM = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.shiftKey && (event.key === 'm' || event.key === 'M')) {
        const activeElement = document.activeElement;
        const isEditingText = activeElement instanceof HTMLInputElement ||
          activeElement instanceof HTMLTextAreaElement ||
          (activeElement instanceof HTMLElement && activeElement.isContentEditable);
        if (isEditingText) return;

        event.preventDefault();
        setMoreMenuOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleAltM);
    return () => window.removeEventListener('keydown', handleAltM);
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;

    firstMenuItemRef.current?.focus();
    const closeFromOutside = (event: PointerEvent) => {
      if (helpFlyoutRef.current?.contains(event.target as Node)) return;
      if (!moreRegionRef.current?.contains(event.target as Node)) setMoreMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (helpFlyoutRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
      setMoreMenuOpen(false);
      moreButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeFromOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [moreMenuOpen]);

  /* More -> Help is portaled beside the More menu so opening it never grows
     the dropdown and never traps the flyout in the titlebar stacking context. */
  const clearHelpFlyoutTimers = useCallback(() => {
    if (helpFlyoutTimersRef.current.open !== null) clearTimeout(helpFlyoutTimersRef.current.open);
    if (helpFlyoutTimersRef.current.close !== null) clearTimeout(helpFlyoutTimersRef.current.close);
    helpFlyoutTimersRef.current = { open: null, close: null };
  }, []);

  useEffect(() => () => clearHelpFlyoutTimers(), [clearHelpFlyoutTimers]);

  const positionHelpFlyout = useCallback(() => {
    const flyout = helpFlyoutRef.current;
    const menuEl = morePanelRef.current;
    const trigger = helpTriggerRef.current;
    if (!flyout || !menuEl || !trigger) return;
    const margin = 8;
    const gap = 6;
    const menuRect = menuEl.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    flyout.style.removeProperty('max-height');
    const width = flyout.offsetWidth;
    const naturalHeight = flyout.offsetHeight;
    const bottomLimit = window.innerHeight - margin;
    const spaceLeft = menuRect.left - gap - margin;
    const spaceRight = window.innerWidth - menuRect.right - gap - margin;
    let left: number;
    if (spaceLeft >= width) left = menuRect.left - gap - width;
    else if (spaceRight >= width) left = menuRect.right + gap;
    else left = spaceLeft >= spaceRight ? margin : Math.max(margin, window.innerWidth - margin - width);
    left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - margin - width));
    const top = Math.min(Math.max(margin, triggerRect.top - 4), Math.max(margin, bottomLimit - naturalHeight));
    flyout.style.left = `${Math.round(left)}px`;
    flyout.style.top = `${Math.round(top)}px`;
    flyout.style.maxHeight = `${Math.max(120, bottomLimit - top)}px`;
    flyout.style.overflowY = 'auto';
    flyout.dataset.side = left + width <= menuRect.left + 1 ? 'left' : 'right';
  }, []);

  useLayoutEffect(() => {
    if (helpMenuOpen && moreMenuOpen) positionHelpFlyout();
  }, [helpMenuOpen, moreMenuOpen, positionHelpFlyout]);

  useEffect(() => {
    if (!helpMenuOpen || !moreMenuOpen) return;
    positionHelpFlyout();
    const frame = window.requestAnimationFrame(positionHelpFlyout);
    const settle = setTimeout(positionHelpFlyout, 160);
    window.addEventListener('resize', positionHelpFlyout);
    return () => {
      window.cancelAnimationFrame(frame);
      clearTimeout(settle);
      window.removeEventListener('resize', positionHelpFlyout);
    };
  }, [helpMenuOpen, moreMenuOpen, positionHelpFlyout]);

  const openHelpFlyout = useCallback((focusFirst: boolean) => {
    clearHelpFlyoutTimers();
    focusHelpItemOnOpenRef.current = focusFirst;
    setHelpMenuOpen(true);
  }, [clearHelpFlyoutTimers]);

  const closeHelpFlyout = useCallback((refocus: boolean) => {
    clearHelpFlyoutTimers();
    setHelpMenuOpen(false);
    if (refocus) helpTriggerRef.current?.focus();
  }, [clearHelpFlyoutTimers]);

  const scheduleHelpFlyoutOpen = useCallback(() => {
    clearHelpFlyoutTimers();
    if (helpMenuOpen) return;
    helpFlyoutTimersRef.current.open = setTimeout(() => {
      helpFlyoutTimersRef.current.open = null;
      focusHelpItemOnOpenRef.current = false;
      setHelpMenuOpen(true);
    }, 120);
  }, [clearHelpFlyoutTimers, helpMenuOpen]);

  const scheduleHelpFlyoutClose = useCallback(() => {
    clearHelpFlyoutTimers();
    helpFlyoutTimersRef.current.close = setTimeout(() => {
      helpFlyoutTimersRef.current.close = null;
      setHelpMenuOpen(false);
    }, 220);
  }, [clearHelpFlyoutTimers]);

  const setHelpFlyoutNode = useCallback((node: HTMLDivElement | null) => {
    helpFlyoutRef.current = node;
    if (!node) return;
    positionHelpFlyout();
    if (focusHelpItemOnOpenRef.current) {
      focusHelpItemOnOpenRef.current = false;
      node.querySelector('button')?.focus();
    }
  }, [positionHelpFlyout]);

  const focusHelpFlyoutItem = useCallback((direction: number | 'first' | 'last') => {
    const flyout = helpFlyoutRef.current;
    if (!flyout) return;
    const items = Array.from(flyout.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'));
    if (items.length === 0) return;
    if (direction === 'first') {
      items[0].focus();
      return;
    }
    if (direction === 'last') {
      items[items.length - 1].focus();
      return;
    }
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex = currentIndex < 0
      ? (direction > 0 ? 0 : items.length - 1)
      : (currentIndex + direction + items.length) % items.length;
    items[nextIndex].focus();
  }, []);

  const handleHelpFlyoutKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      focusHelpFlyoutItem(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      focusHelpFlyoutItem(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      focusHelpFlyoutItem('first');
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      focusHelpFlyoutItem('last');
    } else if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeHelpFlyout(true);
    }
  }, [closeHelpFlyout, focusHelpFlyoutItem]);

  const runWindowCommand = (action: string, command: () => Promise<void>) => {
    void command().catch(error => {
      console.error('CyberFiles window command failed:', action, error);
      onWindowControlError();
    });
  };

  useEffect(() => {
    if (!appWindow) {
      dragStartRef.current = null;
      return;
    }

    const clearPendingDrag = () => {
      dragStartRef.current = null;
    };

    const handlePointerMove = (event: PointerEvent) => {
      const pending = dragStartRef.current;
      if (!pending || event.pointerId !== pending.pointerId) return;
      if ((event.buttons & 1) === 0) {
        dragStartRef.current = null;
        return;
      }
      const dx = event.clientX - pending.x;
      const dy = event.clientY - pending.y;
      if (dx * dx + dy * dy < 16) return;

      dragStartRef.current = null;
      dismissAllTooltips();
      if (pending.fromInteractive) suppressClickRef.current = true;
      void appWindow.startDragging().catch(error => {
        console.error('CyberFiles window command failed:', 'start dragging', error);
        onWindowControlError();
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', clearPendingDrag);
    window.addEventListener('pointercancel', clearPendingDrag);
    window.addEventListener('blur', clearPendingDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', clearPendingDrag);
      window.removeEventListener('pointercancel', clearPendingDrag);
      window.removeEventListener('blur', clearPendingDrag);
    };
  }, [appWindow, onWindowControlError]);

  const isInteractiveTitlebarTarget = (target: EventTarget | null) =>
    target instanceof Element && Boolean(target.closest('button, [data-titlebar-no-drag]'));

  /* Buttons stay click-only unless they opt in with data-titlebar-drag: the
     window controls and the menus must never start a drag. */
  const isTitlebarDragAllowed = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    if (target.closest('[data-titlebar-no-drag]')) return false;
    const control = target.closest('button, [role="button"]');
    return !control || Boolean(control.closest('[data-titlebar-drag]'));
  };

  const handleMinimize = () => {
    if (!appWindow) return;
    dismissAllTooltips();
    runWindowCommand('minimize', async () => {
      try {
        await invoke('minimize_main_window');
      } catch {
        await appWindow.minimize();
      }
    });
  };

  const toggleMaximize = () => {
    if (!appWindow) return;
    dismissAllTooltips();
    runWindowCommand('toggle maximize', async () => {
      try {
        const nextMaximized = await invoke<boolean>('toggle_maximize_main_window');
        setIsMaximized(nextMaximized);
      } catch {
        await appWindow.toggleMaximize();
        const maximized = await appWindow.isMaximized();
        setIsMaximized(maximized);
      }
    });
  };

  const handleTitlebarPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!appWindow || event.button !== 0) return;
    // A new press starts a new gesture: any pending click suppression belongs
    // to the previous drag and must not swallow this one.
    suppressClickRef.current = false;
    if (!isTitlebarDragAllowed(event.target)) {
      dragStartRef.current = null;
      return;
    }
    if (event.detail > 1) {
      dragStartRef.current = null;
      return;
    }
    dragStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      fromInteractive: isInteractiveTitlebarTarget(event.target),
    };
  };

  /* Capture phase: runs before the button's own onClick, so a drag that began
     over a button never also triggers that button. */
  const handleTitlebarClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const toggleFromTitlebarDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
    dragStartRef.current = null;
    if (isInteractiveTitlebarTarget(event.target)) return;
    toggleMaximize();
  };

  const closeMenuAnd = (action: () => void) => {
    setMoreMenuOpen(false);
    action();
  };

  const openExternal = (url: string) => {
    void openUrl(url).catch(error => console.error('CyberFiles openUrl failed:', error));
  };


  return (
    <header
      className="cyberfiles-title-bar relative z-40 flex h-12 min-h-12 shrink-0 select-none items-center border-b border-neutral-800 bg-neutral-950 text-neutral-200"
      onPointerDown={handleTitlebarPointerDown}
      onDoubleClick={toggleFromTitlebarDoubleClick}
      onClickCapture={handleTitlebarClickCapture}
    >
      <div className="flex h-full min-w-0 flex-1 items-center">
        <Tooltip label={t.windowTitleBar.about_cyberfiles} shortcut="F1" placement="bottom">
          <button
            type="button"
            data-titlebar-drag=""
            aria-label={t.windowTitleBar.about_cyberfiles}
            onClick={onOpenAbout}
            className="ml-3 flex h-9 min-w-0 items-center gap-2 rounded-md px-1.5 text-neutral-300 transition-colors hover:bg-neutral-800/80 hover:text-neutral-100"
          >
            <BrandIcon size={24} className="shrink-0" />
            <BrandWordmark title={t.app.title} className="truncate text-[13.5px] tracking-[0.2px] text-neutral-100" />
            <span className="hidden rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-[9px] font-sans text-neutral-500 sm:inline">{t.app.stageBadge}</span>
          </button>
        </Tooltip>
      </div>

      {/* The middle block yields to the fixed-width side blocks: the search label
          truncates instead of letting the window controls paint over the chips. */}
      <div className="flex h-full w-[min(23rem,40vw)] min-w-0 shrink items-center gap-1.5">
        <button type="button" data-titlebar-drag="" onClick={onOpenSearch} aria-label={t.findFiles.title} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-cyan-900/80 bg-neutral-900 px-2.5 text-left text-xs text-neutral-400 transition-colors hover:border-cyan-700 hover:bg-neutral-800 hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70">
          <Search className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t.windowTitleBar.search_files_and_content}</span>
          <kbd className="keyboard-hint hidden shrink-0 sm:inline">Ctrl+F</kbd>
        </button>
        <Tooltip label={t.commandPalette.openTooltip} shortcut="Ctrl+K" placement="bottom">
          <button type="button" data-titlebar-drag="" aria-label={t.commandPalette.open} onClick={onOpenCommandPalette} className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-2 text-neutral-300 transition-colors hover:border-cyan-700 hover:bg-neutral-800 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70">
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            <kbd className="keyboard-hint hidden sm:inline">Ctrl+K</kbd>
          </button>
        </Tooltip>
      </div>

      {/* Fixed-width right side: the window controls must keep their natural size,
          so this block never shrinks and can never be squeezed out by the middle. */}
      <div className="flex h-full shrink-0 items-center justify-end">
        <div className="flex h-full shrink-0 items-center gap-1 pr-2">
          <Tooltip label={t.settings.openTooltip} shortcut="Ctrl+," placement="bottom">
            <button
              type="button"
              aria-label={t.settings.openTooltip}
              onClick={onOpenSettings}
              className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
            >
              <Settings className="h-4 w-4" />
            </button>
          </Tooltip>

          <div className="relative" ref={moreRegionRef} data-titlebar-no-drag="">
            <Tooltip label={t.windowTitleBar.more_options} shortcut="Alt+M" placement="bottom">
              <button
                ref={moreButtonRef}
                type="button"
                aria-label={t.windowTitleBar.more_options}
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                onClick={() => setMoreMenuOpen(open => !open)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </Tooltip>

            {moreMenuOpen && (
              <div
                ref={morePanelRef}
                role="menu"
                aria-label={t.windowTitleBar.more_options}
                className="absolute right-0 top-[calc(100%+8px)] z-50 w-max min-w-56 rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
              >
                <button
                  ref={firstMenuItemRef}
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.donate))}
                  className={MENU_ITEM_CLASS}
                >
                  <Heart className="h-4 w-4 text-rose-400" />
                  <span className="flex-1">{t.trayMenu.donate}</span>
                </button>
                <div role="separator" className={MENU_DIVIDER_CLASS} />
                <Tooltip label={t.header.switchLanguage} placement="left">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => closeMenuAnd(toggleLanguage)}
                    className={MENU_ITEM_CLASS}
                  >
                    <Globe className="h-4 w-4 text-cyan-400" />
                    <span className="flex-1">{t.header.switchLanguage}</span>
                    <span className="font-sans text-[10px] text-neutral-500">{t.windowTitleBar.otherLanguageLabel}</span>
                  </button>
                </Tooltip>
                <button
                  ref={helpTriggerRef}
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={helpMenuOpen}
                  onClick={() => {
                    if (helpMenuOpen) closeHelpFlyout(false);
                    else openHelpFlyout(false);
                  }}
                  onMouseEnter={scheduleHelpFlyoutOpen}
                  onMouseLeave={scheduleHelpFlyoutClose}
                  onKeyDown={event => {
                    if (event.key === 'ArrowRight') {
                      event.preventDefault();
                      openHelpFlyout(true);
                    } else if (event.key === 'Escape' && helpMenuOpen) {
                      event.preventDefault();
                      event.stopPropagation();
                      closeHelpFlyout(true);
                    }
                  }}
                  className={MENU_ITEM_CLASS}
                >
                  <HelpCircle className="h-4 w-4" />
                  <span className="flex-1">{t.windowTitleBar.help}</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
                <div role="separator" className={MENU_DIVIDER_CLASS} />
                <Tooltip label={t.closeWindow.exit} placement="left">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => closeMenuAnd(onExit)}
                    className={MENU_ITEM_CLASS}
                  >
                    <Power className="h-4 w-4 text-rose-400" />
                    <span className="flex-1">{t.closeWindow.exit}</span>
                  </button>
                </Tooltip>
              </div>
            )}
            {helpMenuOpen && moreMenuOpen && createPortal(
              <div
                ref={setHelpFlyoutNode}
                role="menu"
                aria-label={t.windowTitleBar.help}
                className="window-titlebar-help-flyout fixed z-[100] w-max min-w-56 rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
                data-side="left"
                onMouseEnter={clearHelpFlyoutTimers}
                onMouseLeave={scheduleHelpFlyoutClose}
                onKeyDown={handleHelpFlyoutKeyDown}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(onOpenShortcuts)}
                  className={MENU_ITEM_CLASS}
                >
                  <Keyboard className="h-4 w-4 text-cyan-400" />
                  <span className="flex-1">{t.trayMenu.shortcuts}</span>
                  <kbd className="keyboard-hint">?</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.docs))}
                  className={MENU_ITEM_CLASS}
                >
                  <BookOpen className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.docs}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.faq))}
                  className={MENU_ITEM_CLASS}
                >
                  <HelpCircle className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.faq}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.changelog))}
                  className={MENU_ITEM_CLASS}
                >
                  <ScrollText className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.changelog}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.issues))}
                  className={MENU_ITEM_CLASS}
                >
                  <Bug className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.issues}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => { void copyDiagnosticInfo(language); })}
                  className={MENU_ITEM_CLASS}
                >
                  <ClipboardCopy className="h-4 w-4" />
                  <span className="flex-1">{t.about.copyDiagnostics}</span>
                </button>
                <div role="separator" className={MENU_DIVIDER_CLASS} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => { void invoke('star_repository').catch(console.error); })}
                  className={MENU_ITEM_CLASS}
                >
                  <Star className="h-4 w-4" />
                  <span className="flex-1">{t.githubStar.idle}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => openExternal(HELP_URLS.website))}
                  className={MENU_ITEM_CLASS}
                >
                  <Gem className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.website}</span>
                </button>
                <div role="separator" className={MENU_DIVIDER_CLASS} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(() => { void invoke('show_tray_pin_tip').catch(console.error); })}
                  className={MENU_ITEM_CLASS}
                >
                  <Pin className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.pinTray}</span>
                </button>
                <div role="separator" className={MENU_DIVIDER_CLASS} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(onCheckUpdates)}
                  className={MENU_ITEM_CLASS}
                >
                  <RefreshCw className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.checkUpdates}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => closeMenuAnd(onOpenAbout)}
                  className={MENU_ITEM_CLASS}
                >
                  <Info className="h-4 w-4" />
                  <span className="flex-1">{t.trayMenu.about}</span>
                </button>
              </div>,
              document.body,
            )}
          </div>

          {updateVersion && onOpenUpdate && (
            <TitleBarUpdateButton version={updateVersion} onClick={onOpenUpdate} />
          )}

          {appWindow && (
            <>
            <div className="mx-1 h-6 w-px bg-neutral-800" />

            <Tooltip label={t.windowTitleBar.minimize} shortcut={isMaximized ? undefined : 'Win+↓'} placement="bottom">
              <button
                type="button"
                aria-label={t.windowTitleBar.minimize}
                onClick={handleMinimize}
                className="flex h-9 w-10 items-center justify-center text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
              >
                <Minus className="h-4 w-4" />
              </button>
            </Tooltip>

            <Tooltip label={isMaximized ? t.windowTitleBar.restore : t.windowTitleBar.maximize} shortcut={isMaximized ? 'Win+↓' : 'Win+↑'} placement="bottom">
              <button
                type="button"
                aria-label={isMaximized ? t.windowTitleBar.restore : t.windowTitleBar.maximize}
                onClick={toggleMaximize}
                className="flex h-9 w-10 items-center justify-center text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
              >
                {isMaximized ? (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="4 14 10 14 10 20" />
                    <polyline points="20 10 14 10 14 4" />
                    <line x1="14" y1="10" x2="21" y2="3" />
                    <line x1="10" y1="14" x2="3" y2="21" />
                  </svg>
                ) : (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 3 21 3 21 9" />
                    <polyline points="9 21 3 21 3 15" />
                    <line x1="21" y1="3" x2="14" y2="10" />
                    <line x1="3" y1="21" x2="10" y2="14" />
                  </svg>
                )}
              </button>
            </Tooltip>

            <Tooltip label={t.windowTitleBar.close} shortcut="Alt+F4" placement="bottom">
              <button
                type="button"
                aria-label={t.windowTitleBar.close}
                onClick={() => runWindowCommand('close', () => appWindow.close())}
                className="flex h-9 w-10 items-center justify-center text-neutral-400 transition-colors hover:bg-rose-600 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </Tooltip>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
