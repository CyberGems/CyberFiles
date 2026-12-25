import type { FileItem } from '../../types';

export function getDisplayItemName(item: FileItem, showFileExtensions: boolean): string {
  if (showFileExtensions || item.isFolder) return item.name;
  const extensionSeparator = item.name.lastIndexOf('.');
  return extensionSeparator > 0 ? item.name.slice(0, extensionSeparator) : item.name;
}
