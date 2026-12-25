import type { FileItem, TabState } from '../types';
import type { NativeDirectoryCounts } from './nativeFileSystem';

export interface NativeDirectoryState {
  nextOffset: number;
  hasMore: boolean;
  loading: boolean;
  counts?: NativeDirectoryCounts;
}

export interface FlatDirectoryState extends NativeDirectoryState {
  entries?: FileItem[];
  skippedCount?: number;
  truncated?: boolean;
  error?: string;
}

export function knownDirectoryCounts(tab: TabState, directory: NativeDirectoryState | undefined, showHiddenFiles: boolean) {
  if (tab.filterQuery.trim() || !directory?.counts) return null;
  const counts = directory.counts;
  const fileCount = showHiddenFiles ? counts.fileCount : counts.visibleFileCount;
  const folderCount = showHiddenFiles ? counts.folderCount : counts.visibleFolderCount;
  return { fileCount, folderCount, totalCount: fileCount + folderCount };
}

export function adjustDirectoryCountsForRemovedItems(counts: NativeDirectoryCounts, removedItems: FileItem[]): NativeDirectoryCounts {
  let { fileCount, folderCount, visibleFileCount, visibleFolderCount, hiddenCount } = counts;
  for (const item of removedItems) {
    const isHidden = Boolean(item.attributes?.includes('H'));
    if (item.isFolder) {
      folderCount -= 1;
      if (!isHidden) visibleFolderCount -= 1;
    } else {
      fileCount -= 1;
      if (!isHidden) visibleFileCount -= 1;
    }
    if (isHidden) hiddenCount -= 1;
  }
  return {
    fileCount: Math.max(0, fileCount),
    folderCount: Math.max(0, folderCount),
    visibleFileCount: Math.max(0, visibleFileCount),
    visibleFolderCount: Math.max(0, visibleFolderCount),
    hiddenCount: Math.max(0, hiddenCount),
  };
}

export function adjustDirectoryCountsForAddedItems(counts: NativeDirectoryCounts, addedItems: FileItem[]): NativeDirectoryCounts {
  let { fileCount, folderCount, visibleFileCount, visibleFolderCount, hiddenCount } = counts;
  for (const item of addedItems) {
    const isHidden = Boolean(item.attributes?.includes('H'));
    if (item.isFolder) {
      folderCount += 1;
      if (!isHidden) visibleFolderCount += 1;
    } else {
      fileCount += 1;
      if (!isHidden) visibleFileCount += 1;
    }
    if (isHidden) hiddenCount += 1;
  }
  return {
    fileCount,
    folderCount,
    visibleFileCount,
    visibleFolderCount,
    hiddenCount,
  };
}
