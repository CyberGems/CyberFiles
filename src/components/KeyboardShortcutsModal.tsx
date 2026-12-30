import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Keyboard, Search, X } from 'lucide-react';
import { useLanguage } from '../locales/LanguageContext';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import {
  SHORTCUTS_SHEET,
  filterShortcutGroups,
  resolveShortcutChord,
  type ShortcutSheetGroup,
} from '../utils/shortcutsSheet';
import { DialogButton } from './DialogButton';
import { KeyboardShortcutContent } from './KeyboardShortcut';
import { Tooltip } from './Tooltip';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function KeyChips({ chord }: { chord: string }) {
  const parts = chord
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  return (
    <span className="inline-flex items-center gap-1">
      {parts.map((part, partIndex) => (
        <span key={`${part}-${partIndex}`} className="inline-flex items-center gap-1">
          {partIndex > 0 && (
            <span className="text-[10px] text-neutral-500" aria-hidden="true">
              +
            </span>
          )}
          {part.split('/').map((alternative, alternativeIndex) => {
            const key = alternative.trim();
            if (!key) return null;
            return (
              <span key={`${key}-${alternativeIndex}`} className="inline-flex items-center gap-1">
                {alternativeIndex > 0 && (
                  <span className="text-[10px] text-neutral-500" aria-hidden="true">
                    /
                  </span>
                )}
                <kbd
                  aria-label={key === 'Enter' ? 'Enter' : undefined}
                  className="inline-flex h-5 min-w-[22px] items-center justify-center rounded border border-neutral-700 bg-neutral-800/80 px-1.5 font-mono text-[10px] font-semibold leading-none text-neutral-100 shadow-sm"
                >
                  <KeyboardShortcutContent shortcut={key} />
                </kbd>
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}

export function KeyboardShortcutsModal({
  isOpen,
  onClose,
}: KeyboardShortcutsModalProps) {
  const { t } = useLanguage();
  const sheet = t.shortcutsSheet;
  const [query, setQuery] = useState('');
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const queryRef = useRef(query);
  queryRef.current = query;

  // Escape clears the search first and closes the sheet only when the field is
  // empty. Keep the callback stable so the shared focus trap does not re-run
  // while the query changes and lose the element that opened the sheet.
  const handleEscape = useCallback(() => {
    if (queryRef.current) {
      setQuery('');
      searchInputRef.current?.focus();
      return;
    }
    onCloseRef.current();
  }, []);

  useDialogFocusTrap(panelRef, isOpen, handleEscape);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    searchInputRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  const localizedGroups = useMemo<ShortcutSheetGroup[]>(() => {
    const localized = t.shortcutsSheet;
    return SHORTCUTS_SHEET.map((group) => ({
      id: group.id,
      label: localized.groups[group.id],
      entries: group.entries.map((entry) => ({
        id: entry.id,
        label: localized.items[entry.id],
        chords: entry.chords.map((chord) => resolveShortcutChord(chord, localized.keys)),
      })),
    }));
  }, [t]);

  const groups = useMemo(
    () => filterShortcutGroups(localizedGroups, query),
    [localizedGroups, query],
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        tabIndex={-1}
        data-shortcuts-sheet="true"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-100 shadow-2xl outline-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-neutral-800 bg-neutral-950/70 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/20 bg-cyan-500/10 text-cyan-400">
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold tracking-tight text-neutral-100">
                {sheet.title}
              </h2>
              <p id={subtitleId} className="mt-0.5 text-xs leading-relaxed text-neutral-400">
                {sheet.subtitle}
              </p>
            </div>
          </div>
          <Tooltip label={sheet.close} shortcut="Esc" placement="bottom">
            <button
              type="button"
              onClick={() => onCloseRef.current()}
              aria-label={sheet.close}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </header>

        <div
          role="search"
          className="flex shrink-0 items-center border-b border-neutral-800 bg-neutral-950/40 px-4 py-2.5 sm:px-5"
        >
          <div className="search-field flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5">
            <Search className="search-icon h-4 w-4" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={sheet.searchPlaceholder}
              aria-label={sheet.searchLabel}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 text-sm"
            />
            {query && (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label={sheet.clearSearch}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <span className="search-underline" aria-hidden="true" />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {groups.length === 0 ? (
            <p role="status" className="py-10 text-center text-sm text-neutral-400">
              {sheet.noResults}
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <section key={group.id} aria-label={group.label}>
                  <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-400">
                    {group.label}
                  </h3>
                  <dl className="divide-y divide-neutral-800/70 rounded-lg border border-neutral-800/80 bg-neutral-950/40">
                    {group.entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start justify-between gap-4 px-3 py-2"
                      >
                        <dt className="min-w-0 text-[13px] font-medium leading-snug text-neutral-200">
                          {entry.label}
                        </dt>
                        <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {entry.chords.map((chord, index) => (
                            <span
                              key={`${chord}-${index}`}
                              className="inline-flex items-center gap-1.5"
                            >
                              {index > 0 && (
                                <span
                                  className="text-[10px] text-neutral-500"
                                  aria-hidden="true"
                                >
                                  /
                                </span>
                              )}
                              <KeyChips chord={chord} />
                            </span>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-end border-t border-neutral-800 bg-neutral-950/70 px-4 py-3 sm:px-5">
          <DialogButton
            size="compact"
            shortcut="Esc"
            aria-keyshortcuts="Escape"
            onClick={() => onCloseRef.current()}
          >
            {sheet.close}
          </DialogButton>
        </footer>
      </div>
    </div>
  );
}
