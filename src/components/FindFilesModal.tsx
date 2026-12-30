import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import { 
  Search, 
  X, 
  Folder, 
  FileCode, 
  FileText, 
  Image as ImageIcon, 
  Music, 
  Video, 
  Archive, 
  Cpu, 
  File, 
  ArrowRight, 
  Copy, 
  Eye, 
  Sparkles, 
  Check, 
  Layers, 
  Clock,
  LoaderCircle
} from 'lucide-react';
import { FileItem } from '../types';
import { formatFileSize, getFileExtension } from '../utils/fileSystem';
import { formatDateTimeForDisplay, type DateFormatMode } from '../utils/dateTime';
import { searchFileSystem, SearchOptions } from '../utils/searchIndex';
import { isTauriDesktop, listNativeFlatDirectory } from '../utils/nativeFileSystem';
import { useLanguage } from '../locales/LanguageContext';
import { Tooltip } from './Tooltip';
import { KeyboardShortcutContent } from './KeyboardShortcut';
import { DialogButton } from './DialogButton';

export const PRESERVE_SEARCH_STORAGE_KEY = 'cyberfiles_preserve_search_preference';
export type PreserveSearchPreference = 'ask' | 'keep' | 'discard';

export function readPreserveSearchPreference(): PreserveSearchPreference {
  try {
    const val = localStorage.getItem(PRESERVE_SEARCH_STORAGE_KEY);
    if (val === 'keep' || val === 'discard') return val;
  } catch {}
  return 'ask';
}

export function writePreserveSearchPreference(preference: PreserveSearchPreference): void {
  try {
    if (preference === 'ask') {
      localStorage.removeItem(PRESERVE_SEARCH_STORAGE_KEY);
    } else {
      localStorage.setItem(PRESERVE_SEARCH_STORAGE_KEY, preference);
    }
  } catch {}
}

const SEARCH_HISTORY_STORAGE_KEY = 'cyberfiles_find_files_history_v1';
const SEARCH_HISTORY_LIMIT = 20;
const SEARCH_HISTORY_QUERY_LIMIT = 500;

function readSearchHistory(): string[] {
  try {
    const stored = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!stored) return [];

    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const history: string[] = [];
    for (const value of parsed) {
      if (typeof value !== 'string') continue;
      const query = value.trim();
      const key = query.toLowerCase();
      if (!query || query.length > SEARCH_HISTORY_QUERY_LIMIT || seen.has(key)) continue;
      seen.add(key);
      history.push(query);
      if (history.length === SEARCH_HISTORY_LIMIT) break;
    }
    return history;
  } catch {
    return [];
  }
}

function addSearchHistoryEntry(history: string[], value: string): string[] {
  const query = value.trim();
  if (!query || query.length > SEARCH_HISTORY_QUERY_LIMIT) return history;

  const next = [query, ...history.filter((entry) => entry.toLowerCase() !== query.toLowerCase())];
  if (next.length === history.length && next.every((entry, index) => entry === history[index])) return history;
  return next.slice(0, SEARCH_HISTORY_LIMIT);
}

type SizeFilter = NonNullable<SearchOptions['sizeFilter']>;
type TypeFilter = NonNullable<SearchOptions['typeFilter']>;

const SIZE_FILTER_OPTIONS: SizeFilter[] = ['all', 'tiny', 'small', 'medium', 'large', 'huge'];
const TYPE_FILTER_OPTIONS: TypeFilter[] = ['all', 'code', 'text', 'image', 'audio', 'video', 'executable', 'folder', 'document'];

function parseSizeFilter(value: string): SizeFilter {
  return SIZE_FILTER_OPTIONS.find(option => option === value) ?? 'all';
}

function parseTypeFilter(value: string): TypeFilter {
  return TYPE_FILTER_OPTIONS.find(option => option === value) ?? 'all';
}

interface FindFilesModalProps {
  isOpen: boolean;
  onClose: () => void;
  allFiles: FileItem[];
  currentPath: string;
  currentFolderFiles?: FileItem[];
  dateFormat: DateFormatMode;
  onNavigateToFile: (file: FileItem) => void;
  onPreviewFile?: (file: FileItem) => void;
}

export function FindFilesModal({
  isOpen,
  onClose,
  allFiles,
  currentPath,
  currentFolderFiles,
  dateFormat,
  onNavigateToFile,
  onPreviewFile,
}: FindFilesModalProps) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(75);
  const [searchContent, setSearchContent] = useState(true);
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [scope, setScope] = useState<'all' | 'current'>('current');
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [extensionFilter, setExtensionFilter] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchHistory, setSearchHistory] = useState<string[]>(readSearchHistory);
  const [isSearchHistoryOpen, setIsSearchHistoryOpen] = useState(false);
  const [diskFiles, setDiskFiles] = useState<FileItem[]>([]);
  const [isScanningDisk, setIsScanningDisk] = useState(false);
  const [scanTruncated, setScanTruncated] = useState(false);
  const [showPreservePrompt, setShowPreservePrompt] = useState(false);
  const [rememberPreserveDecision, setRememberPreserveDecision] = useState(false);
  const scanGenerationRef = useRef(0);

  const searchInputRef = useRef<HTMLInputElement>(null);
  // The open-time setup below reads these without re-running per keystroke:
  // listing `query` in its array would steal focus on every character typed.
  const queryRef = useRef(query);
  queryRef.current = query;
  const isRealFolderRef = useRef(false);
  const preserveKeepBtnRef = useRef<HTMLButtonElement>(null);

  const isRealFolder = Boolean(
    currentPath &&
    !currentPath.startsWith('::') &&
    currentPath !== 'system://home' &&
    currentPath !== 'system://recycle-bin' &&
    currentPath !== 'system://recent'
  );
  isRealFolderRef.current = isRealFolder;

  const currentFolderName = useMemo(() => {
    if (!currentPath) return '';
    const clean = currentPath.replace(/[\\/]+$/, '');
    const parts = clean.split(/[\\/]/);
    return parts[parts.length - 1] || currentPath;
  }, [currentPath]);

  const currentFolderCount = useMemo(() => {
    if (diskFiles.length > 0) return diskFiles.length;
    if (currentFolderFiles) return currentFolderFiles.length;
    if (!currentPath) return 0;
    const lowerCurrent = currentPath.toLowerCase().replace(/[\\/]+$/, '');
    return allFiles.filter(f => {
      const parent = f.path.replace(/[\\/][^\\/]+$/, '').toLowerCase();
      return parent === lowerCurrent;
    }).length;
  }, [diskFiles.length, currentFolderFiles, allFiles, currentPath]);

  const resetSearchState = () => {
    setIsSearchHistoryOpen(false);
    setQuery('');
    setSearchContent(true);
    setUseRegex(false);
    setCaseSensitive(false);
    setScope(isRealFolder ? 'current' : 'all');
    setSizeFilter('all');
    setTypeFilter('all');
    setExtensionFilter('');
    setSelectedIndex(0);
    setCopiedId(null);
    setDiskFiles([]);
    setIsScanningDisk(false);
    setShowPreservePrompt(false);
    setRememberPreserveDecision(false);
  };

  const rememberCurrentSearch = () => {
    const normalized = query.trim();
    if (normalized) {
      setSearchHistory((history) => addSearchHistoryEntry(history, normalized));
    }
  };

  const handleRequestClose = () => {
    if (showPreservePrompt) {
      setShowPreservePrompt(false);
      return;
    }
    if (isSearchHistoryOpen) {
      setIsSearchHistoryOpen(false);
      return;
    }
    const hasActiveSearch = query.trim().length > 0 || sizeFilter !== 'all' || typeFilter !== 'all' || extensionFilter.trim().length > 0;
    if (!hasActiveSearch) {
      resetSearchState();
      onClose();
      return;
    }

    const savedPreference = readPreserveSearchPreference();
    if (savedPreference === 'keep') {
      rememberCurrentSearch();
      onClose();
      return;
    }
    if (savedPreference === 'discard') {
      rememberCurrentSearch();
      resetSearchState();
      onClose();
      return;
    }

    setShowPreservePrompt(true);
  };

  const handlePreserveDecision = (choice: 'keep' | 'discard') => {
    if (rememberPreserveDecision) {
      writePreserveSearchPreference(choice);
    }
    setShowPreservePrompt(false);
    rememberCurrentSearch();
    if (choice === 'discard') {
      resetSearchState();
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    setShowPreservePrompt(false);
    setRememberPreserveDecision(false);
    if (!queryRef.current.trim()) {
      setScope(isRealFolderRef.current ? 'current' : 'all');
    }
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(focusTimer);
    // Open-time setup only. The two values it reads live in refs above, because
    // listing them would re-run this per keystroke and move the caret.
  }, [isOpen]);

  useEffect(() => {
    if (
      !isOpen ||
      scope !== 'current' ||
      !currentPath ||
      currentPath.startsWith('::') ||
      currentPath === 'system://home' ||
      currentPath === 'system://recycle-bin' ||
      !isTauriDesktop()
    ) {
      setDiskFiles([]);
      setIsScanningDisk(false);
      setScanTruncated(false);
      return;
    }

    const currentGeneration = ++scanGenerationRef.current;
    setIsScanningDisk(true);
    void listNativeFlatDirectory(currentPath)
      .then((result) => {
        if (scanGenerationRef.current === currentGeneration) {
          setDiskFiles(result.entries);
          setScanTruncated(result.truncated);
          setIsScanningDisk(false);
        }
      })
      .catch(() => {
        if (scanGenerationRef.current === currentGeneration) {
          setDiskFiles([]);
          setScanTruncated(false);
          setIsScanningDisk(false);
        }
      });
  }, [isOpen, scope, currentPath]);

  useEffect(() => {
    try {
      localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(searchHistory));
    } catch {
      // Search history is a convenience and should not interrupt searching if storage is unavailable.
    }
  }, [searchHistory]);

  useEffect(() => {
    const normalizedQuery = query.trim();
    if (!isOpen || !normalizedQuery || normalizedQuery.length > SEARCH_HISTORY_QUERY_LIMIT) return;

    const timeoutId = window.setTimeout(() => {
      setSearchHistory((history) => addSearchHistoryEntry(history, normalizedQuery));
    }, 700);
    return () => window.clearTimeout(timeoutId);
  }, [query, isOpen]);

  const combinedFiles = useMemo(() => {
    if (scope !== 'current' || diskFiles.length === 0) return allFiles;
    const diskPathSet = new Set(diskFiles.map((file) => file.path.toLowerCase()));
    const remaining = allFiles.filter((file) => !diskPathSet.has(file.path.toLowerCase()));
    return [...diskFiles, ...remaining];
  }, [allFiles, diskFiles, scope]);

  // Execute search using deferredQuery so keystrokes remain instantaneous
  const searchResults = useMemo(() => {
    const options: SearchOptions = {
      query: deferredQuery,
      searchContent,
      scopePath: scope === 'current' ? currentPath : null,
      sizeFilter,
      typeFilter,
      caseSensitive,
      useRegex,
      extensionFilter,
    };
    const hasFilters = sizeFilter !== 'all' || typeFilter !== 'all' || extensionFilter.trim().length > 0;
    if (!deferredQuery.trim() && !hasFilters) return { matches: [], totalScanned: 0, durationMs: 0 };
    return searchFileSystem(combinedFiles, options);
  }, [combinedFiles, deferredQuery, searchContent, scope, currentPath, sizeFilter, typeFilter, caseSensitive, useRegex, extensionFilter]);

  // Reset selected index and visible count when query or filters change
  useEffect(() => {
    setSelectedIndex(0);
    setVisibleCount(75);
  }, [deferredQuery, sizeFilter, typeFilter, scope]);

  const visibleMatches = useMemo(() => {
    return searchResults.matches.slice(0, visibleCount);
  }, [searchResults.matches, visibleCount]);

  const handleScrollResults = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 160) {
      setVisibleCount((prev) => Math.min(prev + 50, searchResults.matches.length));
    }
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showPreservePrompt) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowPreservePrompt(false);
        return;
      }
      if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
        if (e.target instanceof HTMLButtonElement && e.target !== preserveKeepBtnRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        handlePreserveDecision('keep');
      }
      return;
    }

    const target = e.target as HTMLElement;
    if (target.closest('[data-search-history]')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsSearchHistoryOpen(false);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      handleRequestClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => {
        const next = Math.min(prev + 1, Math.max(0, searchResults.matches.length - 1));
        if (next >= visibleCount - 5) {
          setVisibleCount((v) => Math.min(v + 50, searchResults.matches.length));
        }
        return next;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const match = searchResults.matches[selectedIndex];
      if (match) {
        handleNavigateToResult(match.file);
      }
    }
  };

  const handleCopyPath = (file: FileItem) => {
    rememberCurrentSearch();
    navigator.clipboard?.writeText(file.path);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleSelectSearchHistory = (value: string) => {
    setQuery(value);
    setSelectedIndex(0);
    setIsSearchHistoryOpen(false);
    searchInputRef.current?.focus();
  };

  const handleRemoveSearchHistory = (value: string) => {
    setSearchHistory((history) => history.filter((entry) => entry.toLowerCase() !== value.toLowerCase()));
  };

  const handleNavigateToResult = (file: FileItem) => {
    rememberCurrentSearch();
    const savedPreference = readPreserveSearchPreference();
    if (savedPreference === 'discard') {
      resetSearchState();
    }
    onNavigateToFile(file);
    onClose();
  };

  const getFileIcon = (file: FileItem) => {
    if (file.isFolder) return <Folder className="w-4 h-4 text-amber-400 flex-shrink-0" />;
    switch (file.type) {
      case 'code': return <FileCode className="w-4 h-4 text-cyan-400 flex-shrink-0" />;
      case 'image': return <ImageIcon className="w-4 h-4 text-purple-400 flex-shrink-0" />;
      case 'text': return <FileText className="w-4 h-4 text-neutral-300 flex-shrink-0" />;
      case 'audio': return <Music className="w-4 h-4 text-emerald-400 flex-shrink-0" />;
      case 'video': return <Video className="w-4 h-4 text-rose-400 flex-shrink-0" />;
      case 'archive': return <Archive className="w-4 h-4 text-amber-500 flex-shrink-0" />;
      case 'executable': return <Cpu className="w-4 h-4 text-orange-400 flex-shrink-0" />;
      default: return <File className="w-4 h-4 text-neutral-400 flex-shrink-0" />;
    }
  };

  const highlightRegex = useMemo(() => {
    const term = deferredQuery.trim();
    if (!term) return null;
    try {
      return new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, caseSensitive ? 'g' : 'gi');
    } catch {
      return null;
    }
  }, [deferredQuery, caseSensitive]);

  // Highlight search term with pre-compiled regex
  const renderHighlightedText = (text: string) => {
    if (!highlightRegex || !text) return <span>{text}</span>;
    try {
      const parts = text.split(highlightRegex);
      if (parts.length <= 1) return <span>{text}</span>;
      const compareTerm = caseSensitive ? deferredQuery.trim() : deferredQuery.trim().toLowerCase();
      return (
        <span>
          {parts.map((part, i) => {
            const matches = caseSensitive ? part === compareTerm : part.toLowerCase() === compareTerm;
            return matches ? (
              <mark key={i} className="bg-amber-400/30 text-amber-200 font-bold px-0.5 rounded">
                {part}
              </mark>
            ) : (
              <span key={i}>{part}</span>
            );
          })}
        </span>
      );
    } catch {
      return <span>{text}</span>;
    }
  };

  const totalSize = useMemo(() => {
    return searchResults.matches.reduce((acc, m) => acc + (m.file.isFolder ? 0 : m.file.size), 0);
  }, [searchResults.matches]);

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onKeyDown={handleKeyDown}
      onClick={handleRequestClose}
    >
      <div 
        className="relative w-full max-w-4xl h-[640px] max-h-[85vh] bg-neutral-900 border border-neutral-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden text-neutral-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="px-4 py-3 bg-neutral-950/80 border-b border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-cyan-950 border border-cyan-800/80 flex items-center justify-center text-cyan-400">
              <Search className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <span>{t.findFiles.searchFilesButton}</span>
                <kbd className="keyboard-hint">
                  Ctrl+F
                </kbd>
              </h2>
              <p className="text-[11px] text-neutral-400">
                {t.findFiles.subtitle}
                <span className="mt-0.5 block text-[10px] text-neutral-500">{t.findFiles.loadedDataNote}</span>
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={handleRequestClose}
            className="p-1 rounded-md text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors cursor-pointer"
            aria-label={t.core.cancel}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Omnibar & Toggles */}
        <div className="p-4 bg-neutral-900 border-b border-neutral-800 space-y-3">
          {/* Main Input */}
          <div className="search-field relative flex items-center rounded-lg">
            <Search className="search-icon w-4 h-4 absolute left-3 pointer-events-none" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.findFiles.searchPlaceholder}
              className="w-full pl-9 pr-36 py-2.5 text-sm font-sans"
            />
            {query && (
              <Tooltip label={t.findFiles.clearSearch} placement="top">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setQuery('')}
                  className="absolute right-28 text-neutral-500 hover:text-neutral-300 p-1 cursor-pointer"
                  aria-label={t.findFiles.clearSearch}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
            <div className="absolute right-2.5 flex items-center gap-1">
              <Tooltip label={t.findFiles.openSearchHistory} placement="top">
                <button
                  onClick={() => setIsSearchHistoryOpen((open) => !open)}
                  className={`p-1 rounded transition-colors cursor-pointer ${isSearchHistoryOpen ? 'bg-cyan-500/20 text-cyan-300' : 'text-neutral-500 hover:text-neutral-300'}`}
                  aria-label={t.findFiles.openSearchHistory}
                  aria-expanded={isSearchHistoryOpen}
                  aria-controls="find-files-search-history"
                >
                  <Clock className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label={t.findFiles.caseSensitive} placement="top">
                <button
                  onClick={() => setCaseSensitive(!caseSensitive)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-sans font-bold transition-colors cursor-pointer ${
                    caseSensitive 
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/50' 
                      : 'text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  Aa
                </button>
              </Tooltip>
              <Tooltip label={t.findFiles.useRegex} placement="top">
                <button
                  onClick={() => setUseRegex(!useRegex)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-sans font-bold transition-colors cursor-pointer ${
                    useRegex 
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50' 
                      : 'text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  .*
                </button>
              </Tooltip>
            </div>
            <span className="search-underline" aria-hidden="true" />

            {isSearchHistoryOpen && (
              <div
                id="find-files-search-history"
                data-search-history
                className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-lg border border-neutral-700 bg-neutral-950 shadow-2xl"
                role="region"
                aria-label={t.findFiles.searchHistory}
              >
                <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
                  <span className="flex items-center gap-2 text-xs font-semibold text-neutral-300">
                    <Clock className="h-3.5 w-3.5 text-cyan-400" />
                    {t.findFiles.searchHistory}
                  </span>
                  {searchHistory.length > 0 && (
                    <Tooltip label={t.findFiles.clearSearchHistory} placement="left">
                      <button
                        onClick={() => setSearchHistory([])}
                        className="text-[11px] text-neutral-500 transition-colors hover:text-rose-300 cursor-pointer"
                      >
                        {t.findFiles.clearSearchHistory}
                      </button>
                    </Tooltip>
                  )}
                </div>
                {searchHistory.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-neutral-500">{t.findFiles.noSearchHistory}</p>
                ) : (
                  <ul className="max-h-56 overflow-y-auto py-1">
                    {searchHistory.map((entry) => (
                      <li key={entry} className="flex items-center gap-2 px-2 py-0.5 hover:bg-neutral-800/70">
                        <Tooltip label={t.findFiles.useSearchHistoryEntry} placement="right">
                          <button
                            onClick={() => handleSelectSearchHistory(entry)}
                            className="min-w-0 flex-1 truncate rounded px-1.5 py-1.5 text-left text-xs text-neutral-200 cursor-pointer"
                          >
                            {entry}
                          </button>
                        </Tooltip>
                        <Tooltip label={t.findFiles.removeSearchHistoryEntry} placement="left">
                          <button
                            onClick={() => handleRemoveSearchHistory(entry)}
                            className="rounded p-1 text-neutral-500 hover:bg-neutral-700 hover:text-neutral-200 cursor-pointer"
                            aria-label={t.findFiles.removeSearchHistoryEntry}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Quick Scope & Filter Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {/* Scope Toggle */}
            <div className="flex items-center gap-1.5 bg-neutral-950 p-1 rounded-md border border-neutral-800">
              <Tooltip label={t.findFiles.currentFolderTooltip} placement="top">
                <button
                  type="button"
                  onClick={() => setScope('current')}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                    scope === 'current' 
                      ? 'bg-neutral-800 text-cyan-300 shadow-sm' 
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Folder className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="truncate max-w-[200px]">
                    {t.findFiles.currentFolder
                      .replace('{name}', currentFolderName || currentPath)
                      .replace('{count}', String(currentFolderCount))}
                  </span>
                </button>
              </Tooltip>
              <Tooltip label={t.findFiles.allTabsTooltip} placement="top">
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                    scope === 'all' 
                      ? 'bg-neutral-800 text-cyan-300 shadow-sm' 
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Layers className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span>{t.findFiles.allTabs.replace('{count}', String(allFiles.length))}</span>
                </button>
              </Tooltip>
              {isScanningDisk && (
                <span className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] text-cyan-400 font-medium">
                  <LoaderCircle className="w-3 h-3 animate-spin" />
                  <span>{t.findFiles.scanningDisk}</span>
                </span>
              )}
            </div>

            {/* Content Search Toggle */}
            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-neutral-300 select-none">
              <input
                type="checkbox"
                checked={searchContent}
                onChange={(e) => setSearchContent(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-neutral-700 bg-neutral-950 text-cyan-500 focus:ring-0 focus:ring-offset-0"
              />
                <span className="flex items-center gap-1">
                  <FileText className="w-3 h-3 text-cyan-400" />
                <span>{t.findFiles.contentSearch}</span>
              </span>
            </label>

            {/* Size Filter Dropdown */}
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-neutral-400">{t.findFiles.size}</span>
              <select
                value={sizeFilter}
                onChange={(e) => setSizeFilter(parseSizeFilter(e.target.value))}
                className="bg-neutral-950 text-neutral-300 border border-neutral-800 rounded px-1.5 py-0.5 text-[11px] outline-none"
              >
                <option value="all">{t.findFiles.anySize}</option>
                <option value="tiny">&lt; 10 KB</option>
                <option value="small">10 KB - 100 KB</option>
                <option value="medium">100 KB - 5 MB</option>
                <option value="large">5 MB - 50 MB</option>
                <option value="huge">&gt; 50 MB</option>
              </select>
            </div>

            {/* Type Filter Dropdown */}
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-neutral-400">{t.findFiles.type}</span>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(parseTypeFilter(e.target.value))}
                className="bg-neutral-950 text-neutral-300 border border-neutral-800 rounded px-1.5 py-0.5 text-[11px] outline-none"
              >
                <option value="all">{t.findFiles.allTypes}</option>
                <option value="code">{t.findFiles.typeCode}</option>
                <option value="text">{t.findFiles.typeText}</option>
                <option value="image">{t.findFiles.typeImage}</option>
                <option value="executable">{t.findFiles.typeExecutable}</option>
                <option value="audio">{t.findFiles.typeAudio}</option>
                <option value="video">{t.findFiles.typeVideo}</option>
                <option value="folder">{t.findFiles.typeFolder}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Search Statistics Status Line */}
        <div className="px-4 py-1.5 bg-neutral-950 border-b border-neutral-800 flex items-center justify-between text-[11px] font-sans text-neutral-400">
          <div className="flex items-center gap-3">
            <span>
              {t.findFiles.resultsSummary.replace('{count}', String(searchResults.matches.length))}
            </span>
            <span>·</span>
            <span>
              {t.findFiles.aggregateSize.replace('{size}', formatFileSize(totalSize))}
            </span>
            <span>·</span>
            <span>
              {t.findFiles.scannedSummary.replace('{count}', String(searchResults.totalScanned))}
            </span>
            {scanTruncated && (
              <>
                <span>·</span>
                <span className="text-amber-400">{t.findFiles.scanTruncated}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-neutral-500">
            <Clock className="w-3 h-3 text-cyan-400" />
            <span>{t.findFiles.durationSummary.replace('{duration}', String(searchResults.durationMs))}</span>
          </div>
        </div>

        {/* Results List */}
        <div 
          onScroll={handleScrollResults}
          className="flex-1 min-h-0 overflow-y-auto divide-y divide-neutral-800/60 bg-neutral-950/60 font-sans"
        >
          {searchResults.matches.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center p-6 text-neutral-500">
              <Search className="w-10 h-10 text-neutral-700 mb-2 stroke-[1.5]" />
              <p className="text-sm font-medium text-neutral-400">{!deferredQuery.trim() && sizeFilter === 'all' && typeFilter === 'all' && !extensionFilter.trim() ? t.findFiles.enterQueryTitle : t.findFiles.noResults}</p>
              <p className="text-xs text-neutral-500 mt-1 max-w-sm">
                {!deferredQuery.trim() && sizeFilter === 'all' && typeFilter === 'all' && !extensionFilter.trim() ? t.findFiles.enterQueryDescription : t.findFiles.noResultsDesc}
              </p>
            </div>
          ) : (
            <>
              {visibleMatches.map((match, idx) => {
                const file = match.file;
                const isSelected = idx === selectedIndex;
                const ext = getFileExtension(file.name);

                return (
                  <div
                    key={file.id}
                    onClick={() => {
                      setSelectedIndex(idx);
                      handleNavigateToResult(file);
                    }}
                    className={`px-4 py-2 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                      isSelected 
                        ? 'bg-cyan-950/70 border-l-2 border-cyan-400 text-neutral-100' 
                        : idx % 2 === 0 ? 'bg-neutral-900/30 hover:bg-neutral-800/50' : 'bg-neutral-900/10 hover:bg-neutral-800/50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1 pr-3">
                      <div className="mt-0.5">{getFileIcon(file)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-neutral-100 truncate">
                            {renderHighlightedText(file.name)}
                          </span>
                          {ext && (
                            <span className="text-[9px] font-sans px-1 py-0.2 bg-neutral-800 text-neutral-400 rounded uppercase">
                              {ext}
                            </span>
                          )}
                          {match.matchType === 'content' && (
                            <span className="text-[10px] font-sans px-1.5 py-0.2 rounded bg-amber-950/70 text-amber-300 border border-amber-800/60 flex items-center gap-1">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>
                                {t.findFiles.foundInContent.replace(
                                  '{line}',
                                  String(match.matchedLineNumber || 1),
                                )}
                              </span>
                            </span>
                          )}
                        </div>

                        {/* Content match snippet preview */}
                        {match.matchType === 'content' && match.contentSnippet && (
                          <div className="mt-1 px-2 py-1 rounded bg-black/60 border border-neutral-800 font-sans text-[11px] text-neutral-300 overflow-hidden text-ellipsis whitespace-nowrap max-w-xl">
                            <span className="text-neutral-500 mr-2">
                              {t.findFiles.lineLabel.replace(
                                '{line}',
                                String(match.matchedLineNumber),
                              )}
                            </span>
                            {renderHighlightedText(match.contentSnippet)}
                          </div>
                        )}

                        {/* Directory Breadcrumb */}
                        <p className="text-[11px] text-neutral-500 font-sans truncate mt-0.5">
                          {renderHighlightedText(file.path)}
                        </p>
                      </div>
                    </div>

                    {/* Metadata & Actions */}
                    <div className="flex items-center gap-3 flex-shrink-0 text-right">
                      <div className="font-sans text-[11px] text-neutral-400 min-w-[70px]">
                        {file.isFolder ? '<DIR>' : formatFileSize(file.size)}
                      </div>
                      <div className="font-sans text-[10px] text-neutral-500 hidden md:block min-w-[110px]">
                        {formatDateTimeForDisplay(file.modifiedAtMs, file.modifiedDate, dateFormat, language)}
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-1 opacity-80 hover:opacity-100">
                        <Tooltip label={t.findFiles.copyPath} placement="top">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyPath(file);
                            }}
                            className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 cursor-pointer"
                          >
                            {copiedId === file.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </Tooltip>

                        {onPreviewFile && !file.isFolder && (
                          <Tooltip label={`${t.findFiles.previewFile} (F3)`} placement="top">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                rememberCurrentSearch();
                                onPreviewFile(file);
                              }}
                              className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-cyan-300 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </Tooltip>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleNavigateToResult(file);
                          }}
                          aria-label={t.findFiles.locateInPanel}
                          className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950 hover:bg-cyan-950/70 border border-cyan-800/80 text-cyan-300 font-medium text-[11px] cursor-pointer"
                        >
                          <span>{t.findFiles.navigateToFile}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {searchResults.matches.length > visibleMatches.length && (
                <div className="py-2.5 text-center text-[11px] text-neutral-500">
                  {t.findFiles.showingMore.replace('{visible}', String(visibleMatches.length)).replace('{total}', String(searchResults.matches.length))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="px-4 py-2 bg-neutral-950 border-t border-neutral-800 flex items-center justify-between text-[11px] text-neutral-400">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <kbd className="keyboard-hint">↑/↓</kbd> {t.findFiles.footerNavigate}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="keyboard-hint"><KeyboardShortcutContent shortcut="Enter" /></kbd> {t.findFiles.footerLocateInPanel}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="keyboard-hint">Esc</kbd> {t.findFiles.footerClose}
            </span>
          </div>
          <div className="text-neutral-500">
            {t.findFiles.clickResultToLocate}
          </div>
        </div>

        {/* Confirmation overlay to preserve search on close */}
        {showPreservePrompt && (
          <div 
            className="absolute inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div 
              role="dialog"
              aria-modal="true"
              aria-labelledby="preserve-search-title"
              className="w-full max-w-md bg-neutral-900 border border-neutral-700/90 rounded-xl shadow-2xl overflow-hidden p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-cyan-950/80 border border-cyan-800/80 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
                  <Search className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3 id="preserve-search-title" className="text-sm font-semibold text-neutral-100">
                    {t.findFiles.preserveSearchTitle}
                  </h3>
                  <p className="text-xs leading-relaxed text-neutral-400">
                    {t.findFiles.preserveSearchDescription}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 text-xs">
                <label className="flex items-center gap-2.5 cursor-pointer text-neutral-300 hover:text-neutral-100 select-none">
                  <input
                    type="checkbox"
                    checked={rememberPreserveDecision}
                    onChange={(e) => setRememberPreserveDecision(e.target.checked)}
                    className="h-4 w-4 rounded border-neutral-700 bg-neutral-900 accent-cyan-400 focus:ring-cyan-400 cursor-pointer"
                  />
                  <span>{t.findFiles.rememberDecision}</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <DialogButton
                  size="compact"
                  variant="secondary"
                  shortcut="Esc"
                  aria-keyshortcuts="Escape"
                  onClick={() => setShowPreservePrompt(false)}
                >
                  {t.core.cancel}
                </DialogButton>
                <DialogButton
                  size="compact"
                  variant="secondary"
                  onClick={() => handlePreserveDecision('discard')}
                >
                  {t.findFiles.preserveSearchDiscard}
                </DialogButton>
                <DialogButton
                  ref={preserveKeepBtnRef}
                  autoFocus
                  size="compact"
                  variant="primary"
                  shortcut="Enter"
                  aria-keyshortcuts="Enter"
                  onClick={() => handlePreserveDecision('keep')}
                >
                  {t.findFiles.preserveSearchKeep}
                </DialogButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
