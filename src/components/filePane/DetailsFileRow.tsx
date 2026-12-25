import React from 'react';
import {
  Folder,
  FileText,
  Image as ImageIcon,
  Code2,
  Archive,
  Music,
  Video,
  Binary,
  FileCode,
  FileCheck,
  Calculator,
  LoaderCircle,
  ExternalLink,
} from 'lucide-react';
import type { FileItem, FileType, HiddenItemStyle, RecentItemStyle } from '../../types';
import { formatDateTimeForDisplay, type DateFormatMode } from '../../utils/dateTime';
import { formatFileSize, getFileExtension, getParentPath } from '../../utils/fileSystem';
import { isValidDropDestinationPath } from '../../utils/externalDrop';
import { formatFolderContentLabel } from '../../utils/folderContent';
import { getCustomFolderIcon, type SavedFolderIcons } from '../../utils/folderIconPreferences';
import { FolderIconRenderer, FolderStatusBadge } from '../folderIconsData';
import { useLanguage } from '../../locales/LanguageContext';
import { Tooltip } from '../Tooltip';
import { ImageFileThumbnail, SHELL_PREVIEW_IMAGE_EXTENSIONS, isShellThumbnailCandidate } from './fileThumbnails';
import { getDisplayItemName } from './itemPresentation';
import type { FileColumn, FolderChildCountState, FolderSizeState } from './listerTypes';

/* ------------------------------------------------------------------------------------------------
   Details list row.

   Each row used to be an inline closure inside FilePane, so every selection change re-rendered
   every row of every pane: two panes x a few hundred rows measured ~165ms of blocking work per
   click or keystroke, which is what made moving the selection item by item feel slow. The row is
   now a memoized component fed with cheap per-item scalars, so a selection change re-renders only
   the two rows that actually changed instead of the whole list.
------------------------------------------------------------------------------------------------ */

export interface DetailsRowConfig {
  customFolderIcons?: SavedFolderIcons;
  recentItemStyle: RecentItemStyle;
  hiddenItemStyle: HiddenItemStyle;
  showFileExtensions: boolean;
  singleClickOpens: boolean;
  isRecycleBin: boolean;
  isRecentLocation: boolean;
  isTauri: boolean;
  autoFolderSizeEnabled: boolean;
  imageTooltipThumbnailsEnabled: boolean;
  thumbnailsEnabled: boolean;
  flatView: boolean;
  currentPath: string;
  dateFormat: DateFormatMode;
}

export interface DetailsRowHandlers {
  onPointerDown: (event: React.PointerEvent<HTMLElement>, item: FileItem) => void;
  onClick: (event: React.MouseEvent, item: FileItem, index: number) => void;
  onSingleClick: (event: React.MouseEvent, item: FileItem) => void;
  onDoubleClick: (item: FileItem) => void;
  onContextMenu: (event: React.MouseEvent, item: FileItem) => void;
  onFolderTooltipOpen: (item: FileItem) => void;
  onFolderTooltipClose: (item: FileItem) => void;
  onCalculateFolderSize: (event: React.MouseEvent, item: FileItem) => void;
  renderRenameInput: (item: FileItem, formClassName: string, inputAlignment?: string) => React.ReactNode;
}

export interface DetailsFileRowProps {
  item: FileItem;
  index: number;
  isSelected: boolean;
  isFocused: boolean;
  isEditing: boolean;
  isHidden: boolean;
  isRecentlyChanged: boolean;
  isRecentlyActive: boolean;
  isExplorerException?: boolean;
  folderSizeState: FolderSizeState | undefined;
  folderChildCountState: FolderChildCountState | undefined;
  nativeIcon: string | undefined;
  nativeThumbnail: string | undefined;
  columns: FileColumn[];
  gridTemplateColumns: string;
  rowWidth: string;
  sizeGraphWidth: number | undefined;
  createdGraphWidth: number | undefined;
  modifiedGraphWidth: number | undefined;
  config: DetailsRowConfig;
  handlers: DetailsRowHandlers;
}

export function fileTypeGlyph(type: FileType, isFolder: boolean) {
  if (isFolder) return <Folder className="w-4 h-4 text-amber-400 fill-amber-400/20" />;
  switch (type) {
    case 'image': return <ImageIcon className="w-4 h-4 text-rose-400" />;
    case 'code': return <Code2 className="w-4 h-4 text-cyan-400" />;
    case 'text': return <FileText className="w-4 h-4 text-blue-300" />;
    case 'archive': return <Archive className="w-4 h-4 text-purple-400" />;
    case 'audio': return <Music className="w-4 h-4 text-yellow-400" />;
    case 'video': return <Video className="w-4 h-4 text-pink-400" />;
    case 'document': return <FileCheck className="w-4 h-4 text-emerald-400" />;
    case 'binary': return <Binary className="w-4 h-4 text-orange-400" />;
    default: return <FileCode className="w-4 h-4 text-neutral-400" />;
  }
}

export function relativeGraphStyle(width: number | undefined, field: 'size' | 'date'): React.CSSProperties | undefined {
  if (width === undefined || width <= 0) return undefined;
  const percentage = Math.min(100, Math.max(0, width));
  const color = field === 'size' ? 'var(--color-cyan-400)' : 'var(--color-amber-400)';
  const fill = `color-mix(in srgb, ${color} 22%, transparent)`;
  return { backgroundImage: `linear-gradient(to right, ${fill} ${percentage}%, transparent ${percentage}%)` };
}

export function flatParentLabelFor(item: FileItem, flatView: boolean, currentPath: string) {
  if (!flatView) return '';
  const root = currentPath.replace(/[\\/]+$/, '');
  const parent = getParentPath(item.path);
  if (!parent.toLowerCase().startsWith(`${root.toLowerCase()}\\`) && parent.toLowerCase() !== root.toLowerCase()) return parent;
  return parent.slice(root.length).replace(/^[\\/]+/, '');
}

export function detailsRowBackgroundStyle(
  selected: boolean,
  isHidden: boolean,
  isRecentlyChanged: boolean,
  hiddenItemStyle: HiddenItemStyle,
  recentItemStyle: RecentItemStyle,
): React.CSSProperties | undefined {
  if (selected) return undefined;
  const backgroundStyle = isHidden && hiddenItemStyle.backgroundEnabled
    ? hiddenItemStyle
    : isRecentlyChanged && recentItemStyle.backgroundEnabled ? recentItemStyle : null;
  return backgroundStyle
    ? { backgroundColor: `color-mix(in srgb, ${backgroundStyle.backgroundColor} 18%, transparent)` }
    : undefined;
}

export function detailsItemNameStyle(
  selected: boolean,
  isHidden: boolean,
  isRecentlyChanged: boolean,
  hiddenItemStyle: HiddenItemStyle,
  recentItemStyle: RecentItemStyle,
): React.CSSProperties | undefined {
  if (!isHidden && !isRecentlyChanged) return undefined;

  const backgroundStyle = isHidden && hiddenItemStyle.backgroundEnabled
    ? hiddenItemStyle
    : isRecentlyChanged && recentItemStyle.backgroundEnabled ? recentItemStyle : null;
  const textColor = isHidden
    ? hiddenItemStyle.textColor === 'auto' ? 'var(--cyberfiles-hidden-item-color)' : hiddenItemStyle.textColor
    : recentItemStyle.textColor === 'auto' ? 'var(--cyberfiles-recent-item-color)' : recentItemStyle.textColor;

  return {
    color: textColor,
    fontWeight: (isHidden && hiddenItemStyle.bold) || (isRecentlyChanged && recentItemStyle.bold) ? 700 : 400,
    fontStyle: (isHidden && hiddenItemStyle.italic) || (isRecentlyChanged && recentItemStyle.italic) ? 'italic' : 'normal',
    ...(backgroundStyle ? {
      borderRadius: 3,
      paddingInline: 3,
      ...(selected ? {
        backgroundColor: `color-mix(in srgb, ${backgroundStyle.backgroundColor} 18%, transparent)`,
      } : {}),
    } : {}),
  };
}

type TranslationSet = ReturnType<typeof useLanguage>['t'];

interface ItemTooltipOptions {
  t: TranslationSet;
  language: ReturnType<typeof useLanguage>['language'];
  folderChildCountState: FolderChildCountState | undefined;
  folderSizeState: FolderSizeState | undefined;
  isTauri: boolean;
  autoFolderSizeEnabled: boolean;
  imageTooltipThumbnailsEnabled: boolean;
  isRecycleBin: boolean;
  dateFormat: DateFormatMode;
  isRecentlyActive: boolean;
  isHidden: boolean;
  isExplorerException?: boolean;
  additionalDetails?: React.ReactNode;
}

export function renderFolderSizeStatusLine(folderSize: FolderSizeState | undefined, t: TranslationSet, isTauri: boolean, autoFolderSizeEnabled: boolean) {
  let text = '';
  let showSpinner = false;
  if (folderSize?.status === 'done') {
    const formattedSize = formatFileSize(folderSize.size ?? 0);
    text = folderSize.complete === false
      ? t.preview.folderSizePartial.replace('{size}', formattedSize)
      : t.pane.folderSizeTotal.replace('{size}', formattedSize);
  } else if (folderSize?.status === 'error') {
    text = t.pane.folderSizeFailed;
  } else if (!autoFolderSizeEnabled) {
    text = t.pane.folderSizeHoverDisabled;
  } else if (!isTauri) {
    text = t.pane.folderSizeHoverDesktopOnly;
  } else {
    showSpinner = true;
    text = t.pane.folderSizeCalculating
      .replace('{size}', formatFileSize(folderSize?.size ?? 0))
      .replace('{entries}', String(folderSize?.entriesScanned ?? 0));
  }

  return (
    <div className="relative mt-1 flex h-6 w-full items-center justify-center gap-1.5 overflow-hidden rounded border border-cyan-400/20 bg-cyan-950/20 px-2 text-[10px] text-cyan-200">
      {showSpinner && (
        <LoaderCircle className="h-2.5 w-2.5 animate-spin text-cyan-300 shrink-0" />
      )}
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

export function renderItemTooltipContent(item: FileItem, options: ItemTooltipOptions) {
  const { t, language, folderChildCountState, folderSizeState, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, isRecycleBin, dateFormat, isRecentlyActive, isHidden, isExplorerException, additionalDetails } = options;
  return (
    <div className={`flex flex-col items-center gap-1 text-center ${item.isFolder ? 'w-64 max-w-[calc(100vw-2rem)]' : 'max-w-[18rem]'}`}>
      {imageTooltipThumbnailsEnabled && item.type === 'image' && !item.isFolder && (
        <ImageFileThumbnail
          item={item}
          fallback={fileTypeGlyph(item.type, item.isFolder)}
          className="h-28 w-48"
          fit="contain"
        />
      )}
      <span className={`font-semibold ${item.isFolder ? 'block w-full break-all' : ''}`}>{item.name}</span>
      {item.path && <span className={`font-sans text-[10px] text-cyan-200 ${item.isFolder ? 'block w-full truncate' : 'break-all'}`}>{item.path}</span>}
      {item.isFolder && !item.recycleBinId && !isRecycleBin && (
        <>
          <div className="mt-1 h-[76px] w-full overflow-hidden rounded-md border border-cyan-400/20 bg-cyan-950/20 px-2 py-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-cyan-300">{t.pane.folderTooltipContents}</div>
            {folderChildCountState?.status === 'done' ? (
              <>
                <div className="mt-1 flex justify-center gap-3 text-[11px] text-neutral-100">
                  <span>{t.pane.folderTooltipFiles.replace('{count}', new Intl.NumberFormat(language).format(folderChildCountState.summary.fileCount))}</span>
                  <span>{t.pane.folderTooltipFolders.replace('{count}', new Intl.NumberFormat(language).format(folderChildCountState.summary.folderCount))}</span>
                </div>
                <div className="mt-1 truncate text-[10px] text-cyan-100">
                  {t.pane.folderContentTypeLabel}: {formatFolderContentLabel(folderChildCountState.summary, t.pane.folderContentKinds)}
                </div>
              </>
            ) : (
              <div className="mt-1 text-[10px] text-neutral-400">
                {folderChildCountState?.status === 'error' ? t.pane.folderTooltipCountFailed : t.pane.folderTooltipCounting}
              </div>
            )}
          </div>
          {renderFolderSizeStatusLine(folderSizeState, t, isTauri, autoFolderSizeEnabled)}
        </>
      )}
      {!item.isFolder && <span>{formatFileSize(item.size)}</span>}
      {(item.modifiedDate || item.modifiedAtMs !== undefined) && (
        <span className={`text-[10px] text-neutral-300 ${item.isFolder ? 'block w-full truncate' : ''}`}>
          {t.pane.itemTooltipModifiedDate.replace('{date}', formatDateTimeForDisplay(item.modifiedAtMs, item.modifiedDate, dateFormat, language))}
        </span>
      )}
      {isRecentlyActive && (
        <span className="mt-0.5 rounded-full border border-cyan-400/25 bg-cyan-950/50 px-2 py-0.5 text-[10px] text-cyan-200">
          {t.pane.itemTooltipRecentActivity}
        </span>
      )}
      {isHidden && (
        <span className="mt-0.5 rounded-full border border-rose-400/30 bg-rose-950/45 px-2 py-0.5 text-[10px] text-rose-200">
          {item.isFolder ? t.pane.itemTooltipHiddenFolder : t.pane.itemTooltipHiddenFile}
        </span>
      )}
      {isExplorerException && (
        <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-950/45 px-2 py-0.5 text-[10px] text-amber-200">
          <ExternalLink className="h-2.5 w-2.5" />
          <span>{t.pane.explorerExceptionBadgeTooltip}</span>
        </span>
      )}
      {additionalDetails}
    </div>
  );
}

export const DetailsFileRow = React.memo(function DetailsFileRow({
  item,
  index,
  isSelected,
  isFocused,
  isEditing,
  isHidden,
  isRecentlyChanged,
  isRecentlyActive,
  isExplorerException = false,
  folderSizeState,
  folderChildCountState,
  nativeIcon,
  nativeThumbnail,
  columns,
  gridTemplateColumns,
  rowWidth,
  sizeGraphWidth,
  createdGraphWidth,
  modifiedGraphWidth,
  config,
  handlers,
}: DetailsFileRowProps) {
  const { t, language } = useLanguage();
  const { customFolderIcons, recentItemStyle, hiddenItemStyle, showFileExtensions, singleClickOpens, isRecycleBin, isRecentLocation, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, flatView, currentPath, dateFormat } = config;
  const flatLabel = flatParentLabelFor(item, flatView, currentPath);

  const customFolderConfig = item.isFolder ? getCustomFolderIcon(item.path, customFolderIcons ?? {}) : undefined;
  const folderBadge = customFolderConfig?.badge && customFolderConfig.badge.type !== 'none'
    ? <FolderStatusBadge badge={customFolderConfig.badge} className="flex-shrink-0" />
    : null;
  const fileIcon = item.isFolder && customFolderConfig
    ? <FolderIconRenderer config={customFolderConfig} size="small" />
    : config.thumbnailsEnabled && item.type === 'image' && !SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name))
      ? <ImageFileThumbnail item={item} fallback={fileTypeGlyph(item.type, item.isFolder)} className="h-7 w-9" fit="cover" />
      : config.thumbnailsEnabled && !item.isFolder && isShellThumbnailCandidate(item) && nativeThumbnail
        ? <img src={nativeThumbnail} alt="" aria-hidden="true" draggable={false} className="h-7 w-9 flex-shrink-0 rounded border border-neutral-700/70 bg-neutral-900/80 object-cover" />
        : nativeIcon
          ? <img src={nativeIcon} alt="" aria-hidden="true" draggable={false} className="h-4 w-4 flex-shrink-0 object-contain" />
          : fileTypeGlyph(item.type, item.isFolder);

  return (
    <div
      data-file-item="true"
      data-file-id={item.id}
      data-selected={isSelected ? 'true' : undefined}
      data-focused={isFocused ? 'true' : undefined}
      data-file-drop-path={item.isFolder && !item.recycleBinId && isValidDropDestinationPath(item.path) ? item.path : undefined}
      data-file-drop-raw-path={item.isFolder && !item.recycleBinId ? item.path : undefined}
      onPointerDown={event => handlers.onPointerDown(event, item)}
      onClick={event => { handlers.onClick(event, item, index); handlers.onSingleClick(event, item); }}
      onDoubleClick={() => handlers.onDoubleClick(item)}
      onContextMenu={event => handlers.onContextMenu(event, item)}
      style={{ width: rowWidth, gridTemplateColumns, cursor: singleClickOpens && !item.recycleBinId ? 'pointer' : 'default', ...detailsRowBackgroundStyle(isSelected, isHidden, isRecentlyChanged, hiddenItemStyle, recentItemStyle) }}
      className={`cyberfiles-file-row relative grid h-[calc(30px*var(--lister-text-scale,1))] items-center gap-2 rounded-md border border-transparent px-2 text-xs cursor-pointer ${
        isSelected ? 'text-neutral-100' : 'text-neutral-300 hover:text-neutral-100'
      }`}
    >
      {columns.map(column => {
        if (column === 'extension') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center overflow-hidden truncate font-sans text-[calc(11.5px*var(--lister-text-scale,1))] font-medium text-neutral-100/75"><span data-file-column-content={column} className="inline-block max-w-full truncate">{item.isFolder ? '' : (item.extension || '')}</span></div>;
        }
        if (column === 'name') {
          return (
            <div key={column} className={`cyberfiles-file-cell flex min-w-0 items-center gap-2 ${isEditing ? 'overflow-visible' : 'overflow-hidden'}`}>
              <span className="flex-shrink-0">{fileIcon}</span>
              {item.colorLabel && (
                <span data-file-name-decoration="color-label" className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  item.colorLabel === 'red' ? 'bg-red-400' :
                  item.colorLabel === 'blue' ? 'bg-blue-400' :
                  item.colorLabel === 'green' ? 'bg-emerald-400' :
                  item.colorLabel === 'yellow' ? 'bg-amber-400' : 'bg-purple-400'
                }`} />
              )}
              {isEditing ? (
                handlers.renderRenameInput(item, 'min-w-0 flex-1')
              ) : (
                <Tooltip
                  label={renderItemTooltipContent(item, { t, language, folderChildCountState, folderSizeState, isTauri, autoFolderSizeEnabled, imageTooltipThumbnailsEnabled, isRecycleBin, dateFormat, isRecentlyActive, isHidden, isExplorerException })}
                  placement="top"
                  boundary=".cyberfiles-file-viewport"
                  onOpen={item.isFolder ? () => handlers.onFolderTooltipOpen(item) : undefined}
                  onClose={item.isFolder ? () => handlers.onFolderTooltipClose(item) : undefined}
                >
                  <span data-file-column-content={column} data-file-name="true" className={`${flatLabel ? 'max-w-[55%] ' : ''}truncate text-[calc(11.5px*var(--lister-text-scale,1))] font-medium text-neutral-100`} style={detailsItemNameStyle(isSelected, isHidden, isRecentlyChanged, hiddenItemStyle, recentItemStyle)} >{getDisplayItemName(item, showFileExtensions)}</span>
                </Tooltip>
              )}
              {folderBadge}
              {isExplorerException && (
                <Tooltip label={t.pane.explorerExceptionBadgeTooltip} placement="top" boundary=".cyberfiles-file-viewport">
                  <span
                    data-explorer-exception-badge="true"
                    className="inline-flex flex-shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-950/35 px-1.5 py-0.5 text-[9px] font-medium text-amber-300"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    <span>{t.pane.explorerExceptionBadge}</span>
                  </span>
                </Tooltip>
              )}
              {flatLabel && <span className="min-w-0 truncate font-sans text-[calc(10px*var(--lister-text-scale,1))] font-normal text-neutral-500">· {flatLabel}</span>}
            </div>
          );
        }
        if (column === 'type') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center overflow-hidden truncate font-sans text-[calc(10.5px*var(--lister-text-scale,1))] text-neutral-400"><span data-file-column-content={column} className="inline-block max-w-full truncate">{t.pane.folderTypeLabels[item.type].replace('{extension}', item.extension.toUpperCase()).trim()}</span></div>;
        }
        if (column === 'size') {
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(11px*var(--lister-text-scale,1))] tabular-nums text-neutral-300/90" style={relativeGraphStyle(sizeGraphWidth, 'size')}>{item.isFolder ? (
              isTauri && !isRecycleBin && !item.recycleBinId ? (
                folderSizeState?.status === 'done' ? (
                  <span data-file-column-content={column} className="inline-flex h-5 min-w-0 max-w-full items-center justify-end truncate leading-none tabular-nums font-mono">{formatFileSize(folderSizeState.size ?? 0)}</span>
                ) : (
                  <Tooltip label={folderSizeState?.status === 'loading' ? t.pane.folderSizeCancelTooltip : folderSizeState?.status === 'error' ? t.pane.folderSizeFailed : t.pane.folderSizeTooltip} placement="top" boundary=".cyberfiles-file-viewport">
                    <button type="button" onClick={event => handlers.onCalculateFolderSize(event, item)} className={`ml-auto inline-flex h-5 w-[44px] shrink-0 items-center justify-end gap-1 rounded px-1 py-0 text-right leading-none text-neutral-400 transition-colors hover:bg-neutral-800/70 ${folderSizeState?.status === 'loading' ? 'hover:text-rose-300' : 'hover:text-cyan-200'}`} aria-label={folderSizeState?.status === 'loading' ? t.pane.folderSizeCancelTooltip : folderSizeState?.status === 'error' ? t.pane.folderSizeFailed : t.pane.folderSizeTooltip}>
                      <span data-file-column-content={column} className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[calc(10px*var(--lister-text-scale,1))]">
                        <span className={folderSizeState?.status === 'loading' ? 'invisible' : ''}>{folderSizeState?.status === 'error' ? '!' : t.pane.folderSizeCalculate}</span>
                        <span className="grid h-3 w-3 flex-shrink-0 place-items-center">
                          {folderSizeState?.status === 'loading'
                            ? <LoaderCircle className="h-3 w-3 animate-spin" />
                            : (!folderSizeState || folderSizeState.status === 'error') ? <Calculator className="h-3 w-3" /> : null}
                        </span>
                      </span>
                    </button>
                  </Tooltip>
                )
              ) : <span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-mono">--</span>
            ) : <span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-mono">{formatFileSize(item.size)}</span>}</div>;
        }
        if (column === 'created') {
          const createdDate = formatDateTimeForDisplay(item.createdAtMs, item.createdDate, dateFormat, language);
          return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(10.5px*var(--lister-text-scale,1))] tabular-nums text-neutral-400" style={relativeGraphStyle(createdGraphWidth, 'date')}><span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-sans">{createdDate || '--'}</span></div>;
        }
        if (column === 'attributes') {
          const flags = item.attributes ?? '';
          const badges: Array<{ code: string; title: string; tone: string }> = [];
          if (flags.includes('R')) badges.push({ code: 'R', title: t.preview.attributeReadOnly, tone: 'border-amber-500/40 bg-amber-500/15 text-amber-300' });
          if (flags.includes('H')) badges.push({ code: 'H', title: t.preview.attributeHidden, tone: 'border-rose-500/40 bg-rose-500/15 text-rose-300' });
          if (flags.includes('S')) badges.push({ code: 'S', title: t.preview.attributeSystem, tone: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300' });
          return (
            <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-start overflow-hidden">
              <span data-file-column-content={column} className="inline-flex max-w-full items-center gap-0.5 truncate font-mono text-[calc(9.5px*var(--lister-text-scale,1))]">
                {badges.length > 0 ? badges.map(badge => (
                  <span
                    key={badge.code}
                    aria-label={badge.title}
                    className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded border px-1 font-semibold leading-none ${badge.tone}`}
                  >
                    {badge.code}
                  </span>
                )) : <span className="text-neutral-500">--</span>}
              </span>
            </div>
          );
        }
        // In Recents the "modified" column is relabelled to "Last opened", so it shows the
        // access-log timestamp instead of the file's modification date.
        const modifiedDate = isRecentLocation
          ? formatDateTimeForDisplay(item.lastOpenedAtMs, '', dateFormat, language)
          : formatDateTimeForDisplay(item.modifiedAtMs, item.modifiedDate, dateFormat, language);
        return <div key={column} className="cyberfiles-file-cell flex min-w-0 items-center justify-end overflow-hidden text-right font-sans text-[calc(10.5px*var(--lister-text-scale,1))] tabular-nums text-neutral-400" style={relativeGraphStyle(modifiedGraphWidth, 'date')}><span data-file-column-content={column} className="inline-block max-w-full truncate tabular-nums font-sans">{modifiedDate || '--'}</span></div>;
      })}
    </div>
  );
});
