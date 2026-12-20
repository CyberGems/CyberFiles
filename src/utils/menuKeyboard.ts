export type MenuNavigationKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

export function isMenuNavigationKey(key: string): key is MenuNavigationKey {
  return key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End';
}

/**
 * Next focusable index for a wrapping menu.
 *
 * `currentIndex` is -1 while nothing is focused: ArrowDown enters at the first
 * item and ArrowUp at the last one, so the first key press always lands on a
 * real entry instead of skipping one.
 */
export function nextMenuIndex(currentIndex: number, itemCount: number, key: MenuNavigationKey): number {
  if (itemCount <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;
  if (currentIndex < 0) return key === 'ArrowDown' ? 0 : itemCount - 1;
  return (currentIndex + (key === 'ArrowDown' ? 1 : -1) + itemCount) % itemCount;
}
