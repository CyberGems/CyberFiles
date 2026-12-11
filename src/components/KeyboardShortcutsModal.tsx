import React, { useEffect } from 'react';
import { X, Keyboard } from 'lucide-react';
import { DialogButton } from './DialogButton';
import { KeyboardShortcutContent } from './KeyboardShortcut';
import { useLanguage } from '../locales/LanguageContext';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const { t } = useLanguage();

  if (!isOpen) return null;

  const shortcuts = [
    { key: 'Tab', desc: t.keyboardShortcuts.desc01 },
    { key: 'F5', desc: t.keyboardShortcuts.desc02 },
    { key: 'F6', desc: t.keyboardShortcuts.desc03 },
    { key: 'Ctrl + C', desc: t.keyboardShortcuts.desc04 },
    { key: 'Ctrl + X', desc: t.keyboardShortcuts.desc05 },
    { key: 'Ctrl + V', desc: t.keyboardShortcuts.desc06 },
    { key: 'F2', desc: t.keyboardShortcuts.desc07 },
    { key: 'Ctrl + Shift + C', desc: t.keyboardShortcuts.desc08 },
    { key: 'Ctrl + R', desc: t.keyboardShortcuts.desc09 },
    { key: 'Ctrl + Enter', desc: t.keyboardShortcuts.desc10 },
    { key: 'Alt + Enter', desc: t.keyboardShortcuts.desc11 },
    { key: 'F3', desc: t.keyboardShortcuts.desc12 },
    { key: 'Ctrl + L', desc: t.keyboardShortcuts.desc13 },
    { key: 'Ctrl + J', desc: t.keyboardShortcuts.desc14 },
    { key: 'F7', desc: t.keyboardShortcuts.desc15 },
    { key: 'Ctrl + F', desc: t.keyboardShortcuts.desc16 },
    { key: 'Ctrl + K', desc: t.keyboardShortcuts.desc17 },
    { key: 'Ctrl + A', desc: t.keyboardShortcuts.desc18 },
    { key: t.keyboardShortcuts.keySpace, desc: t.keyboardShortcuts.desc19 },
    { key: t.keyboardShortcuts.keyLetters, desc: t.keyboardShortcuts.desc20 },
    { key: t.keyboardShortcuts.keyArrows, desc: t.keyboardShortcuts.desc21 },
    { key: t.keyboardShortcuts.keyShiftArrows, desc: t.keyboardShortcuts.desc22 },
    { key: t.keyboardShortcuts.keyShiftHomeEnd, desc: t.keyboardShortcuts.desc23 },
    { key: 'Ctrl + T', desc: t.keyboardShortcuts.desc24 },
    { key: 'Ctrl + W', desc: t.keyboardShortcuts.desc25 },
    { key: 'Backspace', desc: t.keyboardShortcuts.desc26 },
    { key: 'Enter', desc: t.keyboardShortcuts.desc27 },
    { key: 'Supr / Delete', desc: t.keyboardShortcuts.desc28 },
    { key: 'Esc', desc: t.keyboardShortcuts.desc29 },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 select-none animate-in fade-in duration-150"
    >
      <div
        onClick={event => event.stopPropagation()}
        onMouseDown={event => event.stopPropagation()}
        className="w-full max-w-xl bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-neutral-800 flex items-center justify-between bg-neutral-950/70">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-sm">{t.keyboardShortcuts.title}</h3>
              <p className="text-[11px] text-neutral-400">{t.keyboardShortcuts.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-2">
          {shortcuts.map((s, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between p-2 rounded-lg bg-neutral-950/50 border border-neutral-800/80 text-xs"
            >
              <span className="text-neutral-300 text-[11.5px]">{s.desc}</span>
              <kbd className="keyboard-hint text-cyan-300">
                <KeyboardShortcutContent shortcut={s.key} />
              </kbd>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-neutral-800 bg-neutral-950 flex justify-end">
          <DialogButton size="compact" shortcut="Esc" aria-keyshortcuts="Escape" onClick={onClose}>
            {t.keyboardShortcuts.close}
          </DialogButton>
        </div>
      </div>
    </div>
  );
};