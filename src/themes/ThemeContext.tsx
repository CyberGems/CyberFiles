import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isTauriDesktop } from '../utils/nativeFileSystem';
import {
  DEFAULT_TINT,
  TINT_STORAGE_KEY,
  applyAppTint,
  isTintId,
  type TintId,
} from './tints';

export type AppTheme = 'cyberfiles' | 'gray' | 'light';
export type { TintId };

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  tint: TintId;
  setTint: (tint: TintId) => void;
}

const STORAGE_KEY = 'cyberfiles_theme';
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function isAppTheme(value: unknown): value is AppTheme {
  return value === 'cyberfiles' || value === 'gray' || value === 'light';
}

function getInitialTheme(): AppTheme {
  const earlyTheme = document.documentElement.dataset.theme;
  if (isAppTheme(earlyTheme)) return earlyTheme;

  try {
    const storedTheme = window.localStorage.getItem(STORAGE_KEY);
    if (isAppTheme(storedTheme)) return storedTheme;
  } catch {
    // Browser privacy settings can disable local storage. The default remains usable.
  }

  return 'cyberfiles';
}

function getInitialTint(): TintId {
  const earlyTint = document.documentElement.dataset.tint;
  if (isTintId(earlyTint)) return earlyTint;

  try {
    const storedTint = window.localStorage.getItem(TINT_STORAGE_KEY);
    if (isTintId(storedTint)) return storedTint;
  } catch {
    // Browser privacy settings can disable local storage. The default remains usable.
  }

  return DEFAULT_TINT;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<AppTheme>(getInitialTheme);
  const [tint, setTint] = useState<TintId>(getInitialTint);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Persisting a preference is optional and must not prevent theme changes.
    }
    if (isTauriDesktop()) {
      void invoke('set_window_theme', { theme }).catch(() => {
        // Native window theme sync is best-effort.
      });
    }
  }, [theme]);

  useEffect(() => {
    applyAppTint(document.documentElement, tint, theme);
    try {
      window.localStorage.setItem(TINT_STORAGE_KEY, tint);
    } catch {
      // Persisting a preference is optional and must not prevent tint changes.
    }
  }, [theme, tint]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, tint, setTint }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
