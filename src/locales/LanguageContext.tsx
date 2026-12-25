import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { translations, type Language } from './translations';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, resolveLanguage } from './languages';
import { setNativeTrayLanguage } from '../utils/nativeFileSystem';
import { applyDocumentLanguage } from '../utils/documentLanguage';

const STORAGE_KEY = 'cyberfiles_lang';

interface LanguageContextType {
  language: Language;
  setLanguage: (language: string) => void;
  toggleLanguage: () => void;
  t: typeof translations['en'];
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

/**
 * The registry and the catalogs ship together: a language is listed only once
 * its catalog has every key, and the i18n guard fails if the two drift. Until
 * the catalogs widen the union, this is the one place that assumes it.
 */
function asLanguage(value?: string | null): Language {
  return resolveLanguage(value) as Language;
}

/**
 * The language the user chose, if any. A detected language is never stored, so
 * a machine whose Windows language changes follows it on the next start until
 * the user picks one explicitly.
 */
export function readStoredLanguage(): string | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && LANGUAGE_CODES.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

function storeLanguage(language: string) {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Blocked storage only means the choice does not survive a restart.
  }
}

/** Asks the backend for the operating-system language. Falls back to the default. */
export async function detectSystemLanguage(): Promise<string> {
  if (!('__TAURI_INTERNALS__' in window)) return DEFAULT_LANGUAGE;
  try {
    return resolveLanguage(await invoke<string>('detect_system_language'));
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** The language to render with before React mounts, so the window never flashes the wrong one. */
export async function resolveInitialLanguage(): Promise<string> {
  const language = readStoredLanguage() ?? (await detectSystemLanguage());
  applyDocumentLanguage(language);
  return language;
}

export const LanguageProvider: React.FC<{
  children: React.ReactNode;
  initialLanguage?: string;
}> = ({ children, initialLanguage }) => {
  const [language, setLanguageState] = useState<Language>(() =>
    asLanguage(initialLanguage ?? readStoredLanguage() ?? DEFAULT_LANGUAGE)
  );

  const setLanguage = useCallback((next: string) => {
    const resolved = asLanguage(next);
    setLanguageState(resolved);
    storeLanguage(resolved);
  }, []);

  /** Cycles through the shipped languages. A picker replaces this when the list grows. */
  const toggleLanguage = useCallback(() => {
    const index = LANGUAGE_CODES.indexOf(language);
    const next = asLanguage(LANGUAGE_CODES[(index + 1) % LANGUAGE_CODES.length]);
    setLanguageState(next);
    storeLanguage(next);
  }, [language]);

  const t = useMemo(() => translations[language], [language]);

  useEffect(() => {
    applyDocumentLanguage(language, t.meta.description);
    void setNativeTrayLanguage(language);
  }, [language, t]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, toggleLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
