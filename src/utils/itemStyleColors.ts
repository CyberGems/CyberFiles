import type { AppTheme } from '../themes/ThemeContext';

/**
 * Resolved values for the automatic recent/hidden item colours. Keep these in
 * sync with --cyberfiles-recent-item-color and --cyberfiles-hidden-item-color
 * in src/index.css; itemStyleColors.test.ts compares both sources.
 */
export const RECENT_ITEM_AUTO_COLORS: Record<AppTheme, string> = {
  cyberfiles: '#ffe26b',
  gray: '#f5f5f5',
  light: '#8a5b00',
};

export const HIDDEN_ITEM_AUTO_COLORS: Record<AppTheme, string> = {
  cyberfiles: '#ff7185',
  gray: '#e5e5e5',
  light: '#b91c1c',
};
