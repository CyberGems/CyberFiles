import type { FolderContentSummary } from '../../utils/folderContent';

export type FileColumn = 'extension' | 'name' | 'type' | 'size' | 'created' | 'modified' | 'attributes';
export type RelativeGraphColumn = 'size' | 'created' | 'modified';
export type RelativeGraphWidths = Partial<Record<RelativeGraphColumn, number>>;
export type ResizableColumn = FileColumn;
export type FolderSizeState = { status: 'loading' | 'done' | 'error'; size?: number; entriesScanned?: number; complete?: boolean };
export type FolderChildCountState = { status: 'loading' | 'error' } | { status: 'done'; summary: FolderContentSummary; checkedAt: number };
