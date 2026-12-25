import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FileItem, HiddenItemStyle, RecentItemStyle } from '../../types';
import { LanguageProvider } from '../../locales/LanguageContext';
import { translations } from '../../locales/translations';
import { formatFileSize } from '../../utils/fileSystem';
import {
  DetailsFileRow,
  detailsItemNameStyle,
  detailsRowBackgroundStyle,
  fileTypeGlyph,
  flatParentLabelFor,
  relativeGraphStyle,
  renderFolderSizeStatusLine,
  renderItemTooltipContent,
  type DetailsRowConfig,
  type DetailsRowHandlers,
} from './DetailsFileRow';

const recentStyle: RecentItemStyle = {
  enabled: true,
  textColor: '#22d3ee',
  backgroundEnabled: true,
  backgroundColor: '#0e7490',
  bold: true,
  italic: false,
};

const hiddenStyle: HiddenItemStyle = {
  enabled: true,
  textColor: '#fb7185',
  backgroundEnabled: true,
  backgroundColor: '#881337',
  bold: false,
  italic: true,
};

function makeItem(overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: 'file-1',
    name: 'notes.txt',
    path: 'C:\\Docs\\notes.txt',
    isFolder: false,
    type: 'text',
    size: 2048,
    modifiedDate: '',
    extension: 'txt',
    ...overrides,
  };
}

function makeConfig(overrides: Partial<DetailsRowConfig> = {}): DetailsRowConfig {
  return {
    recentItemStyle: recentStyle,
    hiddenItemStyle: hiddenStyle,
    showFileExtensions: true,
    singleClickOpens: false,
    isRecycleBin: false,
    isRecentLocation: false,
    isTauri: false,
    autoFolderSizeEnabled: true,
    imageTooltipThumbnailsEnabled: false,
    thumbnailsEnabled: false,
    flatView: false,
    currentPath: 'C:\\Docs',
    dateFormat: 'system',
    ...overrides,
  };
}

function makeHandlers(overrides: Partial<DetailsRowHandlers> = {}): DetailsRowHandlers {
  return {
    onPointerDown: () => {},
    onClick: () => {},
    onSingleClick: () => {},
    onDoubleClick: () => {},
    onContextMenu: () => {},
    onFolderTooltipOpen: () => {},
    onFolderTooltipClose: () => {},
    onCalculateFolderSize: () => {},
    renderRenameInput: () => null,
    ...overrides,
  };
}

function tooltipOptions(overrides: Record<string, unknown> = {}) {
  return {
    t: translations.en,
    language: 'en' as const,
    folderChildCountState: undefined,
    folderSizeState: undefined,
    isTauri: false,
    autoFolderSizeEnabled: true,
    imageTooltipThumbnailsEnabled: false,
    isRecycleBin: false,
    dateFormat: 'system' as const,
    isRecentlyActive: false,
    isHidden: false,
    ...overrides,
  } as Parameters<typeof renderItemTooltipContent>[1];
}

test('relativeGraphStyle draws a bounded gradient for size and date widths', () => {
  assert.equal(relativeGraphStyle(undefined, 'size'), undefined);
  assert.equal(relativeGraphStyle(0, 'size'), undefined);
  assert.equal(relativeGraphStyle(-10, 'date'), undefined);

  const sizeStyle = relativeGraphStyle(50, 'size');
  assert.match(String(sizeStyle?.backgroundImage), /var\(--color-cyan-400\)/);
  assert.match(String(sizeStyle?.backgroundImage), / 50%/);

  const dateStyle = relativeGraphStyle(150, 'date');
  assert.match(String(dateStyle?.backgroundImage), /var\(--color-amber-400\)/);
  assert.match(String(dateStyle?.backgroundImage), /100%/);
});

test('flatParentLabelFor shows the path relative to the flat root or the full parent outside it', () => {
  assert.equal(flatParentLabelFor(makeItem(), false, 'C:\\Docs'), '');

  const nested = makeItem({ path: 'C:\\Docs\\Sub\\Deep\\notes.txt' });
  assert.equal(flatParentLabelFor(nested, true, 'C:\\Docs'), 'Sub\\Deep');
  assert.equal(flatParentLabelFor(nested, true, 'C:\\Docs\\'), 'Sub\\Deep');

  const elsewhere = makeItem({ path: 'D:\\Other\\notes.txt' });
  assert.equal(flatParentLabelFor(elsewhere, true, 'C:\\Docs'), 'D:\\Other');
});

test('detailsRowBackgroundStyle follows selection, hidden and recent backgrounds', () => {
  assert.equal(detailsRowBackgroundStyle(true, true, true, hiddenStyle, recentStyle), undefined);
  assert.equal(detailsRowBackgroundStyle(false, false, false, hiddenStyle, recentStyle), undefined);

  const hidden = detailsRowBackgroundStyle(false, true, false, hiddenStyle, recentStyle);
  assert.match(String(hidden?.backgroundColor), /#881337/);
  assert.match(String(hidden?.backgroundColor), /18%/);

  const recent = detailsRowBackgroundStyle(false, false, true, hiddenStyle, recentStyle);
  assert.match(String(recent?.backgroundColor), /#0e7490/);

  const disabled = detailsRowBackgroundStyle(
    false,
    true,
    false,
    { ...hiddenStyle, backgroundEnabled: false },
    { ...recentStyle, backgroundEnabled: false },
  );
  assert.equal(disabled, undefined);
});

test('detailsItemNameStyle colors hidden and recent items and adds padding only with a background', () => {
  assert.equal(detailsItemNameStyle(false, false, false, hiddenStyle, recentStyle), undefined);

  const hidden = detailsItemNameStyle(false, true, false, hiddenStyle, recentStyle);
  assert.equal(hidden?.color, '#fb7185');
  assert.equal(hidden?.fontStyle, 'italic');
  assert.equal(hidden?.fontWeight, 400);
  assert.equal(hidden?.paddingInline, 3);

  const auto = detailsItemNameStyle(false, true, false, { ...hiddenStyle, textColor: 'auto' }, recentStyle);
  assert.equal(auto?.color, 'var(--cyberfiles-hidden-item-color)');

  const recent = detailsItemNameStyle(false, false, true, hiddenStyle, recentStyle);
  assert.equal(recent?.color, '#22d3ee');
  assert.equal(recent?.fontWeight, 700);

  const selected = detailsItemNameStyle(true, false, true, hiddenStyle, recentStyle);
  assert.match(String(selected?.backgroundColor), /#0e7490/);

  const noBackground = detailsItemNameStyle(true, false, true, hiddenStyle, { ...recentStyle, backgroundEnabled: false });
  assert.equal(noBackground?.backgroundColor, undefined);
  assert.equal(noBackground?.paddingInline, undefined);
});

test('fileTypeGlyph renders a glyph for each file type and folders', () => {
  assert.match(renderToStaticMarkup(fileTypeGlyph('folder', true)), /<svg/);
  for (const type of ['image', 'code', 'text', 'archive', 'audio', 'video', 'document', 'binary', 'unknown'] as const) {
    assert.match(renderToStaticMarkup(fileTypeGlyph(type, false)), /<svg/, type);
  }
});

test('renderFolderSizeStatusLine reports totals, errors, disabled states and progress', () => {
  const t = translations.en;
  const done = renderToStaticMarkup(renderFolderSizeStatusLine({ status: 'done', size: 2048 }, t, true, true));
  assert.ok(done.includes(t.pane.folderSizeTotal.replace('{size}', formatFileSize(2048))));

  const partial = renderFolderSizeStatusLine({ status: 'done', size: 2048, complete: false }, t, true, true);
  assert.ok(renderToStaticMarkup(partial).includes(t.preview.folderSizePartial.replace('{size}', formatFileSize(2048))));

  const failed = renderToStaticMarkup(renderFolderSizeStatusLine({ status: 'error' }, t, true, true));
  assert.ok(failed.includes(t.pane.folderSizeFailed));

  const disabled = renderToStaticMarkup(renderFolderSizeStatusLine(undefined, t, true, false));
  assert.ok(disabled.includes(t.pane.folderSizeHoverDisabled));

  const browserOnly = renderToStaticMarkup(renderFolderSizeStatusLine(undefined, t, false, true));
  assert.ok(browserOnly.includes(t.pane.folderSizeHoverDesktopOnly));

  const loading = renderToStaticMarkup(renderFolderSizeStatusLine({ status: 'loading', size: 512, entriesScanned: 3 }, t, true, true));
  assert.ok(loading.includes(t.pane.folderSizeCalculating.replace('{size}', formatFileSize(512)).replace('{entries}', '3')));
  assert.match(loading, /animate-spin/);
});

test('renderItemTooltipContent shows item facts and status badges', () => {
  const item = makeItem({ name: 'notes.txt', path: 'C:\\Docs\\notes.txt', size: 2048 });

  const plain = renderToStaticMarkup(renderItemTooltipContent(item, tooltipOptions()));
  assert.ok(plain.includes('notes.txt'));
  assert.ok(plain.includes('C:\\Docs\\notes.txt'));
  assert.ok(plain.includes(formatFileSize(2048)));

  const hidden = renderToStaticMarkup(renderItemTooltipContent(item, tooltipOptions({ isHidden: true })));
  assert.ok(hidden.includes(translations.en.pane.itemTooltipHiddenFile));

  const hiddenFolder = renderToStaticMarkup(renderItemTooltipContent(
    makeItem({ isFolder: true, type: 'folder', extension: '' }),
    tooltipOptions({ isHidden: true }),
  ));
  assert.ok(hiddenFolder.includes(translations.en.pane.itemTooltipHiddenFolder));

  const badges = renderToStaticMarkup(renderItemTooltipContent(item, tooltipOptions({
    isRecentlyActive: true,
    isExplorerException: true,
  })));
  assert.ok(badges.includes(translations.en.pane.itemTooltipRecentActivity));
  assert.ok(badges.includes(translations.en.pane.explorerExceptionBadgeTooltip));
});

test('renderItemTooltipContent shows folder contents and size status', () => {
  const folder = makeItem({ id: 'folder-1', name: 'Projects', path: 'C:\\Docs\\Projects', isFolder: true, type: 'folder', extension: '' });
  const done = renderToStaticMarkup(renderItemTooltipContent(folder, tooltipOptions({
    folderChildCountState: {
      status: 'done',
      summary: { fileCount: 3, folderCount: 2, extensionCounts: { txt: 3 }, kind: 'text', scannedAt: 1 },
      checkedAt: 1,
    },
    folderSizeState: { status: 'done', size: 1024 },
    isTauri: true,
  })));
  assert.ok(done.includes(translations.en.pane.folderTooltipContents));
  assert.ok(done.includes(translations.en.pane.folderTooltipFiles.replace('{count}', '3')));
  assert.ok(done.includes(translations.en.pane.folderTooltipFolders.replace('{count}', '2')));
  assert.ok(done.includes(translations.en.pane.folderContentKinds.text));
  assert.ok(done.includes(formatFileSize(1024)));

  const wait = renderToStaticMarkup(renderItemTooltipContent(folder, tooltipOptions({
    folderChildCountState: { status: 'loading' },
  })));
  assert.ok(wait.includes(translations.en.pane.folderTooltipCounting));

  const failed = renderToStaticMarkup(renderItemTooltipContent(folder, tooltipOptions({
    folderChildCountState: { status: 'error' },
  })));
  assert.ok(failed.includes(translations.en.pane.folderTooltipCountFailed));
});

function renderRow(overrides: Partial<React.ComponentProps<typeof DetailsFileRow>> = {}): string {
  const props: React.ComponentProps<typeof DetailsFileRow> = {
    item: makeItem(),
    index: 0,
    isSelected: false,
    isFocused: false,
    isEditing: false,
    isHidden: false,
    isRecentlyChanged: false,
    isRecentlyActive: false,
    folderSizeState: undefined,
    folderChildCountState: undefined,
    nativeIcon: undefined,
    nativeThumbnail: undefined,
    columns: ['extension', 'name', 'type', 'size', 'created', 'modified', 'attributes'],
    gridTemplateColumns: '60px 1fr 120px 80px 120px 120px 70px',
    rowWidth: '100%',
    sizeGraphWidth: undefined,
    createdGraphWidth: undefined,
    modifiedGraphWidth: undefined,
    config: makeConfig(),
    handlers: makeHandlers(),
    ...overrides,
  };
  return renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      initialLanguage: 'en',
      children: React.createElement(DetailsFileRow, props),
    }),
  );
}

test('DetailsFileRow renders the columns, selection markers and relative graph', () => {
  const html = renderRow({ isSelected: true, sizeGraphWidth: 50 });

  assert.match(html, /data-file-item="true"/);
  assert.match(html, /data-file-id="file-1"/);
  assert.match(html, /data-selected="true"/);
  assert.ok(!html.includes('data-focused="true"'));
  assert.ok(html.includes('data-file-column-content="name"'));
  assert.ok(html.includes('notes.txt'));
  assert.ok(html.includes('data-file-column-content="extension"'));
  assert.ok(html.includes('>txt<'));
  assert.ok(html.includes('TXT text document'));
  assert.ok(html.includes(formatFileSize(2048)));
  assert.ok(html.includes('var(--color-cyan-400)'));
});

test('DetailsFileRow renders a folder drop target and loading folder size', () => {
  const folder = makeItem({ id: 'folder-1', name: 'Projects', path: 'C:\\Docs\\Projects', isFolder: true, type: 'folder', extension: '' });
  const html = renderRow({
    item: folder,
    index: 1,
    isFocused: true,
    folderSizeState: { status: 'loading' },
    columns: ['name', 'size'],
    gridTemplateColumns: '1fr 80px',
    config: makeConfig({ isTauri: true }),
  });

  assert.match(html, /data-focused="true"/);
  assert.ok(html.includes('data-file-drop-path="C:\\Docs\\Projects"'));
  assert.ok(html.includes('data-file-drop-raw-path="C:\\Docs\\Projects"'));
  assert.ok(html.includes('animate-spin'));
  assert.ok(html.includes(`aria-label="${translations.en.pane.folderSizeCancelTooltip}"`));
});

test('DetailsFileRow shows the rename input and flat-view parent when active', () => {
  const item = makeItem({ path: 'C:\\Docs\\Sub\\notes.txt' });
  const html = renderRow({
    item,
    isEditing: true,
    columns: ['name'],
    gridTemplateColumns: '1fr',
    config: makeConfig({ flatView: true, currentPath: 'C:\\Docs' }),
    handlers: makeHandlers({
      renderRenameInput: () => React.createElement('input', { 'data-test-rename': 'true' }),
    }),
  });
  assert.ok(html.includes('data-test-rename="true"'));
  assert.ok(!html.includes('data-file-name="true"'));
  assert.ok(html.includes('Sub'));
});
