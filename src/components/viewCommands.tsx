import { LayoutDashboard, LayoutGrid, List, Scaling, StretchHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { IconZoomLevel, ViewMode } from '../types';

/* UI command metadata, kept in the components tree: the suite shortcut checker
   reads announcement surfaces from the .tsx files under src, so the chords stay
   visible to it here instead of being duplicated as literals in every menu. */

/**
 * Labels the view commands read from `t.toolbar`.
 *
 * Every surface that offers the lister modes passes its own catalog through
 * the helpers below, so the order, shortcut and icon of a command are defined
 * once here instead of being repeated in four menus.
 */
export interface ViewCommandTexts {
  viewDetails: string;
  viewCompact: string;
  viewIcons: string;
  viewTiles: string;
  iconZoomSmall: string;
  iconZoomMedium: string;
  iconZoomLarge: string;
  iconZoomXlarge: string;
}

export interface ViewModeCommand {
  mode: ViewMode;
  shortcut: string;
  Icon: LucideIcon;
}

export interface IconZoomCommand {
  zoom: IconZoomLevel;
  Icon: LucideIcon;
}

/* One ordered list for the header dropdown, the header overflow menu and both
   pane menus; the current mode is marked by comparing against its `mode`. */
export const VIEW_MODE_COMMANDS: readonly ViewModeCommand[] = [
  { mode: 'details', shortcut: 'Ctrl+1', Icon: List },
  { mode: 'compact', shortcut: 'Ctrl+2', Icon: StretchHorizontal },
  { mode: 'icons', shortcut: 'Ctrl+3', Icon: LayoutGrid },
  { mode: 'tiles', shortcut: 'Ctrl+4', Icon: LayoutDashboard },
];

/* Grid preview zoom, mirroring the Ctrl+wheel shortcut. Only the icons and
   tiles views read it, so callers filter the list by the active mode. */
export const ICON_ZOOM_COMMANDS: readonly IconZoomCommand[] = [
  { zoom: 'small', Icon: Scaling },
  { zoom: 'medium', Icon: Scaling },
  { zoom: 'large', Icon: Scaling },
  { zoom: 'xlarge', Icon: Scaling },
];

export function viewModeLabel(texts: ViewCommandTexts, mode: ViewMode): string {
  switch (mode) {
    case 'details': return texts.viewDetails;
    case 'compact': return texts.viewCompact;
    case 'icons': return texts.viewIcons;
    case 'tiles': return texts.viewTiles;
  }
}

export function iconZoomLabel(texts: ViewCommandTexts, zoom: IconZoomLevel): string {
  switch (zoom) {
    case 'small': return texts.iconZoomSmall;
    case 'medium': return texts.iconZoomMedium;
    case 'large': return texts.iconZoomLarge;
    case 'xlarge': return texts.iconZoomXlarge;
  }
}
