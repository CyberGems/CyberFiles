import {
  cloneElement,
  createContext,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useContext,
} from 'react';
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { KeyboardShortcutContent } from './KeyboardShortcut';

type Placement = 'top' | 'bottom' | 'left' | 'right';
type ResolvedPlacement = Placement;

export function TooltipShortcut({ children }: { children: ReactNode }) {
  return (
    <kbd className="tooltip-shortcut-key">
      {typeof children === 'string'
        ? <KeyboardShortcutContent shortcut={children} />
        : children}
    </kbd>
  );
}

const SHORTCUT_PATTERN = /(?:(?:Control|Ctrl|Alt|Shift|Mayús|Win|Meta)(?:\+(?:Control|Ctrl|Alt|Shift|Mayús|Win|Meta))*\+(?:F\d{1,2}|Enter|Space|Espacio|Supr|Delete|Del|Backspace|Tab|Escape|Esc|Left|Right|Up|Down|Izquierda|Derecha|Arriba|Abajo|[A-Za-z0-9]|,|\.)(?![A-Za-z0-9]))|\b(?:F\d{1,2}|Enter|Space|Espacio|Supr|Delete|Del|Backspace|Tab|Escape|Esc)\b/i;

export function formatTooltipLabel(label: ReactNode, shortcut?: string): ReactNode {
  if (typeof label !== 'string') {
    if (shortcut) {
      return (
        <span className="tooltip-label-with-shortcuts inline-flex items-center gap-1.5">
          <span>{label}</span>
          <TooltipShortcut>{shortcut}</TooltipShortcut>
        </span>
      );
    }
    return label;
  }

  const normalized = label.replace(/\(([^()]*)\)/g, (group, contents: string) => {
    const text = contents.trim();
    const match = SHORTCUT_PATTERN.exec(text);
    return match?.index === 0 ? text : group;
  });

  const matcher = new RegExp(SHORTCUT_PATTERN.source, 'gi');
  const parts: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = matcher.exec(normalized)) !== null) {
    const prefix = normalized.slice(cursor, match.index);
    if (prefix) parts.push(<span key={`text-${cursor}`}>{prefix.trimEnd()}</span>);
    parts.push(
      <TooltipShortcut key={`shortcut-${match.index}`}>
        {match[0]}
      </TooltipShortcut>,
    );
    cursor = matcher.lastIndex;
  }

  let formattedResult: ReactNode;
  if (cursor === 0) {
    formattedResult = label;
  } else {
    if (cursor < normalized.length) {
      parts.push(<span key={`text-${cursor}`}>{normalized.slice(cursor)}</span>);
    }
    formattedResult = <span className="tooltip-label-with-shortcuts inline-flex items-center gap-1.5">{parts}</span>;
  }

  if (shortcut && cursor === 0) {
    return (
      <span className="tooltip-label-with-shortcuts inline-flex items-center gap-1.5">
        <span>{formattedResult}</span>
        <TooltipShortcut>{shortcut}</TooltipShortcut>
      </span>
    );
  }

  return formattedResult;
}

interface TooltipProps {
  label: ReactNode;
  shortcut?: string;
  placement?: Placement;
  children: ReactElement;
  disabled?: boolean;
  followPointer?: boolean;
  /* When set, the tooltip only answers the pointer: keyboard focus moves the
     trigger without summoning the card, which menus use so arrow-key navigation
     does not rain tooltips over every row. */
  pointerOnly?: boolean;
  /* Selector for the element the card must stay inside — the visible list band of a pane.
     Without it the window is the only limit, and a row near the top of a pane covers the
     pane's own bars: breadcrumb, filter field, column headers. */
  boundary?: string;
  onOpen?: () => void;
  onClose?: () => void;
}

/* The handlers the tooltip composes onto its single trigger element. */
interface TooltipTriggerProps {
  onMouseEnter?: (event: ReactMouseEvent<HTMLElement>) => void;
  onMouseMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onMouseLeave?: (event: ReactMouseEvent<HTMLElement>) => void;
  onFocus?: (event: ReactFocusEvent<HTMLElement>) => void;
  onBlur?: (event: ReactFocusEvent<HTMLElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onDragStart?: (event: ReactDragEvent<HTMLElement>) => void;
  onDragEnd?: (event: ReactDragEvent<HTMLElement>) => void;
  'aria-describedby'?: string;
  'data-has-tooltip'?: string;
}

interface VerticalBounds {
  top: number;
  bottom: number;
}

interface PointerPoint {
  x: number;
  y: number;
}

interface TooltipPosition {
  left: number;
  top: number;
  placement: ResolvedPlacement;
  arrowOffset: number;
}

const GAP = 8;
const VIEWPORT_MARGIN = 8;
const SHOW_DELAY_MS = 550;

export const TooltipPreferenceContext = createContext(true);

let activeTooltipOwner: symbol | null = null;
let dismissActiveTooltip: (() => void) | null = null;
let pendingTooltipOwner: symbol | null = null;
let cancelPendingTooltip: (() => void) | null = null;
let mountedTooltipInstances = 0;
/* Restoring a minimized window makes the OS replay the pointer position over
   whatever control sits under the cursor, which would summon a tooltip the
   user never asked for. Tooltips stay suppressed briefly after regaining
   focus; a real pointer move afterwards shows them again. */
let tooltipSuppressUntil = 0;

export const dismissAllTooltips = () => {
  const cancelPending = cancelPendingTooltip;
  cancelPendingTooltip = null;
  pendingTooltipOwner = null;
  cancelPending?.();

  const dismissActive = dismissActiveTooltip;
  dismissActiveTooltip = null;
  activeTooltipOwner = null;
  dismissActive?.();
};

const suppressTooltipsAfterWindowFocus = () => {
  dismissAllTooltips();
  tooltipSuppressUntil = Date.now() + 700;
};

const dismissTooltipWhenHidden = () => {
  if (document.visibilityState === 'hidden') dismissAllTooltips();
};

const attachTooltipWindowListeners = () => {
  window.addEventListener('blur', dismissAllTooltips);
  window.addEventListener('focus', suppressTooltipsAfterWindowFocus);
  window.addEventListener('pagehide', dismissAllTooltips);
  document.addEventListener('visibilitychange', dismissTooltipWhenHidden);
  document.addEventListener('pointerdown', dismissAllTooltips, true);
};

const detachTooltipWindowListeners = () => {
  window.removeEventListener('blur', dismissAllTooltips);
  window.removeEventListener('focus', suppressTooltipsAfterWindowFocus);
  window.removeEventListener('pagehide', dismissAllTooltips);
  document.removeEventListener('visibilitychange', dismissTooltipWhenHidden);
  document.removeEventListener('pointerdown', dismissAllTooltips, true);
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(value, Math.max(minimum, maximum)));
}

function getPosition(
  anchor: DOMRect,
  card: { width: number; height: number },
  preferredPlacement: Placement,
  bounds: VerticalBounds | null,
): TooltipPosition {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const anchorCenterX = anchor.left + anchor.width / 2;
  const anchorCenterY = anchor.top + anchor.height / 2;
  let placement: ResolvedPlacement = preferredPlacement;

  if (placement === 'top' && anchor.top - GAP - card.height < VIEWPORT_MARGIN) placement = 'bottom';
  if (placement === 'bottom' && anchor.bottom + GAP + card.height > viewportHeight - VIEWPORT_MARGIN) placement = 'top';
  if (placement === 'left' && anchor.left - GAP - card.width < VIEWPORT_MARGIN) placement = 'right';
  if (placement === 'right' && anchor.right + GAP + card.width > viewportWidth - VIEWPORT_MARGIN) placement = 'left';

  /* A bounded card is measured against its container, not the window: a row tooltip that would
     cover the pane's breadcrumb, filter bar or column headers moves to the other side of the
     row instead, and when it fits on neither side it takes the roomier one (the list, never
     the bars). */
  const ceiling = bounds ? Math.max(bounds.top, VIEWPORT_MARGIN) : VIEWPORT_MARGIN;
  const floor = bounds ? Math.min(bounds.bottom, viewportHeight - VIEWPORT_MARGIN) : viewportHeight - VIEWPORT_MARGIN;
  if (bounds && (placement === 'top' || placement === 'bottom')) {
    const spaceAbove = anchor.top - GAP - ceiling;
    const spaceBelow = floor - anchor.bottom - GAP;
    const fitsTop = spaceAbove >= card.height;
    const fitsBottom = spaceBelow >= card.height;
    if (placement === 'top' && !fitsTop) placement = fitsBottom || spaceBelow > spaceAbove ? 'bottom' : 'top';
    if (placement === 'bottom' && !fitsBottom) placement = fitsTop || spaceAbove > spaceBelow ? 'top' : 'bottom';
  }

  if (placement === 'top' || placement === 'bottom') {
    const left = clamp(
      anchorCenterX - card.width / 2,
      VIEWPORT_MARGIN,
      viewportWidth - card.width - VIEWPORT_MARGIN,
    );
    const top = clamp(
      placement === 'top' ? anchor.top - GAP - card.height : anchor.bottom + GAP,
      ceiling,
      floor - card.height,
    );

    return {
      left,
      top,
      placement,
      arrowOffset: clamp(anchorCenterX - left, 14, card.width - 14),
    };
  }

  const top = clamp(
    anchorCenterY - card.height / 2,
    ceiling,
    floor - card.height,
  );
  const left = clamp(
    placement === 'left' ? anchor.left - GAP - card.width : anchor.right + GAP,
    VIEWPORT_MARGIN,
    viewportWidth - card.width - VIEWPORT_MARGIN,
  );

  return {
    left,
    top,
    placement,
    arrowOffset: clamp(anchorCenterY - top, 14, card.height - 14),
  };
}

function getArrowStyle(position: TooltipPosition): CSSProperties {
  const common: CSSProperties = {
    background: 'var(--cyberfiles-tooltip-background)',
    borderColor: 'rgba(103, 232, 249, 0.28)',
    borderStyle: 'solid',
  };

  switch (position.placement) {
    case 'top':
      return { ...common, bottom: -5, left: position.arrowOffset - 5, borderRightWidth: 1, borderBottomWidth: 1 };
    case 'bottom':
      return { ...common, top: -5, left: position.arrowOffset - 5, borderLeftWidth: 1, borderTopWidth: 1 };
    case 'left':
      return { ...common, right: -5, top: position.arrowOffset - 5, borderRightWidth: 1, borderTopWidth: 1 };
    case 'right':
      return { ...common, left: -5, top: position.arrowOffset - 5, borderLeftWidth: 1, borderBottomWidth: 1 };
  }
}

/** A viewport-aware tooltip that does not alter the layout of its trigger. */
export function Tooltip({ label, shortcut, placement = 'bottom', children, disabled = false, followPointer = false, pointerOnly = false, boundary, onOpen, onClose }: TooltipProps) {
  const preferenceEnabled = useContext(TooltipPreferenceContext);
  const isDisabled = disabled || !preferenceEnabled;
  const [anchorElement, setAnchorElement] = useState<HTMLElement | null>(null);
  const [pointerPoint, setPointerPoint] = useState<PointerPoint | null>(null);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const delayRef = useRef<number | null>(null);
  const tooltipId = useId();
  const tooltipOwnerRef = useRef(Symbol('cyberfiles-tooltip'));
  const isOpenRef = useRef(false);
  const onOpenRef = useRef(onOpen);
  const onCloseRef = useRef(onClose);
  onOpenRef.current = onOpen;
  onCloseRef.current = onClose;

  const clearDelay = () => {
    if (delayRef.current !== null) {
      window.clearTimeout(delayRef.current);
      delayRef.current = null;
    }
    if (pendingTooltipOwner === tooltipOwnerRef.current) {
      pendingTooltipOwner = null;
      cancelPendingTooltip = null;
    }
  };

  const hide = () => {
    clearDelay();
    if (isOpenRef.current) {
      isOpenRef.current = false;
      onCloseRef.current?.();
    }
    setAnchorElement(null);
    setPointerPoint(null);
    if (activeTooltipOwner === tooltipOwnerRef.current) {
      activeTooltipOwner = null;
      dismissActiveTooltip = null;
    }
  };

  const scheduleShow = (element: HTMLElement, point: PointerPoint | null = null) => {
    clearDelay();
    const owner = tooltipOwnerRef.current;

    if (Date.now() < tooltipSuppressUntil && point === null) {
      /* Suppressed after a window restore: only pointer-driven tooltips are
         blocked here, keyboard focus should never have shown one anyway. */
      return;
    }

    if (pendingTooltipOwner && pendingTooltipOwner !== owner) {
      const cancelPending = cancelPendingTooltip;
      pendingTooltipOwner = null;
      cancelPendingTooltip = null;
      cancelPending?.();
    }
    if (activeTooltipOwner && activeTooltipOwner !== owner) {
      const dismissActive = dismissActiveTooltip;
      activeTooltipOwner = null;
      dismissActiveTooltip = null;
      dismissActive?.();
    }

    delayRef.current = window.setTimeout(() => {
      pendingTooltipOwner = null;
      cancelPendingTooltip = null;
      activeTooltipOwner = owner;
      dismissActiveTooltip = hide;
      setAnchorElement(element);
      setPointerPoint(point);
      delayRef.current = null;
      if (!isOpenRef.current) {
        isOpenRef.current = true;
        onOpenRef.current?.();
      }
    }, SHOW_DELAY_MS);
    pendingTooltipOwner = owner;
    cancelPendingTooltip = clearDelay;
  };

  useEffect(() => {
    if (isDisabled) hide();
  }, [isDisabled]);

  useEffect(() => {
    mountedTooltipInstances += 1;
    if (mountedTooltipInstances === 1) attachTooltipWindowListeners();

    return () => {
      mountedTooltipInstances -= 1;
      clearDelay();
      if (isOpenRef.current) {
        isOpenRef.current = false;
        onCloseRef.current?.();
      }
      if (activeTooltipOwner === tooltipOwnerRef.current) {
        activeTooltipOwner = null;
        dismissActiveTooltip = null;
      }
      if (mountedTooltipInstances === 0) {
        detachTooltipWindowListeners();
        activeTooltipOwner = null;
        dismissActiveTooltip = null;
        pendingTooltipOwner = null;
        cancelPendingTooltip = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!anchorElement || !cardRef.current) {
      setPosition(null);
      return;
    }

    const anchor = pointerPoint
      ? new DOMRect(pointerPoint.x, pointerPoint.y, 0, 0)
      : anchorElement.getBoundingClientRect();
    const cardEl = cardRef.current;
    const cardRect = {
      width: cardEl.offsetWidth || cardEl.getBoundingClientRect().width,
      height: cardEl.offsetHeight || cardEl.getBoundingClientRect().height,
    };
    const boundsElement = boundary ? anchorElement.closest(boundary) : null;
    const bounds = boundsElement ? boundsElement.getBoundingClientRect() : null;
    const nextPosition = getPosition(anchor, cardRect, placement, bounds);
    setPosition(previous => {
      if (
        previous &&
        previous.left === nextPosition.left &&
        previous.top === nextPosition.top &&
        previous.placement === nextPosition.placement &&
        previous.arrowOffset === nextPosition.arrowOffset
      ) {
        return previous;
      }
      return nextPosition;
    });
  }, [anchorElement, label, placement, pointerPoint, boundary]);

  useEffect(() => {
    if (!anchorElement) return;

    const dismiss = () => hide();
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('wheel', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('wheel', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [anchorElement]);

  if (isDisabled || !label || !isValidElement(children)) return children;

  const child = children as ReactElement<TooltipTriggerProps>;
  const onMouseEnter = (event: ReactMouseEvent<HTMLElement>) => {
    child.props.onMouseEnter?.(event);
    scheduleShow(event.currentTarget, followPointer ? { x: event.clientX, y: event.clientY } : null);
  };
  const onMouseMove = (event: ReactMouseEvent<HTMLElement>) => {
    child.props.onMouseMove?.(event);
    if (followPointer && anchorElement === event.currentTarget && activeTooltipOwner === tooltipOwnerRef.current) {
      setPointerPoint({ x: event.clientX, y: event.clientY });
    }
  };
  const onMouseLeave = (event: ReactMouseEvent<HTMLElement>) => {
    child.props.onMouseLeave?.(event);
    hide();
  };
  const onFocus = (event: ReactFocusEvent<HTMLElement>) => {
    child.props.onFocus?.(event);
    if (pointerOnly) return;
    scheduleShow(event.currentTarget);
  };
  const onBlur = (event: ReactFocusEvent<HTMLElement>) => {
    child.props.onBlur?.(event);
    hide();
  };
  const onClick = (event: ReactMouseEvent<HTMLElement>) => {
    child.props.onClick?.(event);
    hide();
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    child.props.onPointerDown?.(event);
    hide();
  };
  const onDragStart = (event: ReactDragEvent<HTMLElement>) => {
    child.props.onDragStart?.(event);
    hide();
  };
  const onDragEnd = (event: ReactDragEvent<HTMLElement>) => {
    child.props.onDragEnd?.(event);
    hide();
  };

  const trigger = cloneElement(child, {
    onMouseEnter,
    onMouseMove,
    onMouseLeave,
    onFocus,
    onBlur,
    onClick,
    onPointerDown,
    onDragStart,
    onDragEnd,
    'aria-describedby': anchorElement ? tooltipId : undefined,
    'data-has-tooltip': 'true',
  });

  return (
    <>
      {trigger}
      {anchorElement &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            className="pointer-events-none fixed z-[1000]"
            style={{
              left: position ? position.left : -10000,
              top: position ? position.top : -10000,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            <div
              ref={cardRef}
              className="cyberfiles-tooltip-card relative max-w-[min(22rem,calc(100vw-1rem))] rounded-lg border border-cyan-300/25 bg-[#101826]/95 px-2.5 py-1.5 text-center text-[11px] font-medium leading-snug text-slate-100 shadow-[0_8px_24px_rgba(0,0,0,0.45),0_0_12px_rgba(34,211,238,0.14)] backdrop-blur-md animate-[cyberfiles-tooltip-in_140ms_ease-out]"
              style={{ background: 'var(--cyberfiles-tooltip-background)' }}
            >
              {formatTooltipLabel(label, shortcut)}
              {position && (
                <span
                  aria-hidden="true"
                  className="absolute h-2.5 w-2.5 rotate-45"
                  style={getArrowStyle(position)}
                />
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
