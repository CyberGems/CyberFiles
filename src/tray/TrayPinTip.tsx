import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Check, ChevronUp, X } from 'lucide-react';
import { translations, type Language } from '../locales/translations';
import { htmlLang, resolveLanguage } from '../locales/languages';
import {
  DEFAULT_TINT,
  TINT_STORAGE_KEY,
  applyPinTint,
  normalizeTintId,
  type ThemeMode,
  type TintId,
} from '../themes/tints';

type AppTheme = ThemeMode;

const TRAY_PIN_SEEN_KEY = 'cyberfiles_tray_pin_tip_seen';

function readTheme(): AppTheme {
  try {
    const v = window.localStorage.getItem('cyberfiles_theme');
    if (v === 'gray' || v === 'light' || v === 'cyberfiles') return v;
  } catch {
    // Storage may be unavailable
  }
  return 'cyberfiles';
}

function readTint(): TintId {
  try {
    return normalizeTintId(window.localStorage.getItem(TINT_STORAGE_KEY));
  } catch {
    // Storage may be unavailable
  }
  return DEFAULT_TINT;
}

function readLang(): Language {
  try {
    return resolveLanguage(window.localStorage.getItem('cyberfiles_lang')) as Language;
  } catch {
    // Storage may be unavailable
    return resolveLanguage(null) as Language;
  }
}

export function TrayPinTip() {
  const [automatic, setAutomatic] = useState(true);
  const [dontShow, setDontShow] = useState(true);
  const [theme, setTheme] = useState<AppTheme>(readTheme);
  const [tint, setTint] = useState<TintId>(readTint);
  const [language, setLanguage] = useState<Language>(readLang);
  const cardRef = useRef<HTMLDivElement>(null);

  const reportHeight = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const height = Math.ceil(el.getBoundingClientRect().height) + 24;
    void invoke('resize_tray_pin_tip', { height }).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenState: (() => void) | undefined;
    let unlistenTheme: (() => void) | undefined;

    void listen<{ automatic?: boolean }>('tray-pin-tip-state', (event) => {
      if (!active) return;
      if (typeof event.payload?.automatic === 'boolean') {
        setAutomatic(event.payload.automatic);
        setDontShow(event.payload.automatic);
      }
      setTheme(readTheme());
      setTint(readTint());
      setLanguage(readLang());
    }).then((fn) => {
      if (active) unlistenState = fn;
      else fn();
    });

    void listen<string>('cyberfiles-theme-changed', (event) => {
      if (!active) return;
      const v = event.payload;
      if (v === 'gray' || v === 'light' || v === 'cyberfiles') setTheme(v);
    }).then((fn) => {
      if (active) unlistenTheme = fn;
      else fn();
    });

    const onStorage = (event: StorageEvent) => {
      if (event.key === 'cyberfiles_theme') setTheme(readTheme());
      if (event.key === TINT_STORAGE_KEY) setTint(readTint());
      if (event.key === 'cyberfiles_lang') setLanguage(readLang());
    };
    window.addEventListener('storage', onStorage);

    return () => {
      active = false;
      unlistenState?.();
      unlistenTheme?.();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    applyPinTint(document.documentElement, tint, theme);
    document.documentElement.lang = htmlLang(language);
    const raf = requestAnimationFrame(() => reportHeight());
    return () => cancelAnimationFrame(raf);
  }, [theme, tint, language, automatic, reportHeight]);

  const persistSeenIfChecked = useCallback(() => {
    if (!automatic || !dontShow) return;
    try {
      window.localStorage.setItem(TRAY_PIN_SEEN_KEY, 'true');
    } catch {
      // Ignore storage failures
    }
  }, [automatic, dontShow]);

  const dismiss = useCallback(() => {
    persistSeenIfChecked();
    void invoke('hide_tray_pin_tip').catch(() => {});
  }, [persistSeenIfChecked]);

  const openSettings = useCallback(() => {
    persistSeenIfChecked();
    void invoke('open_tray_pin_settings').catch(() => {});
  }, [persistSeenIfChecked]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismiss]);

  const t = translations[language].trayMenu;

  return (
    <div className="pin-root">
      <div ref={cardRef} className="pin-card" role="dialog" aria-labelledby="pin-title">
        <div className="pin-header">
          <img className="pin-app-icon" src="/icon.png" alt="" draggable={false} />
          <h2 id="pin-title" className="pin-title">
            {t.trayPinTitle}
          </h2>
          <button
            type="button"
            className="pin-close"
            aria-label={t.trayPinClose}
            onClick={dismiss}
          >
            <X size={13} />
          </button>
        </div>

        <p className="pin-body">
          {t.trayPinBodyBefore}
          <span className="pin-chevron-inline" aria-hidden="true">
            <ChevronUp size={11} />
          </span>
          {t.trayPinBodyAfter}
        </p>

        <div className="pin-anim-stage" aria-hidden="true">
          <div className="pin-overflow-flyout">
            <span className="pin-dummy-dot" />
            <span className="pin-dummy-dot is-ghost" />
            <span className="pin-dummy-dot" />
            <span className="pin-dummy-dot" />
            <span className="pin-dummy-dot" />
          </div>

          <div className="pin-taskbar">
            <div className="pin-tb-chevron">
              <ChevronUp size={11} />
            </div>
            <div className="pin-tb-slot">
              <div className="pin-pinned-check">
                <Check size={8} strokeWidth={3} />
              </div>
            </div>
            <div className="pin-tb-tray-icons">
              <span className="pin-mini-bar" />
              <span className="pin-mini-bar is-short" />
            </div>
            <div className="pin-tb-clock" />
          </div>

          <div className="pin-moving-icon">
            <img src="/icon.png" alt="" draggable={false} />
          </div>

          <div className="pin-cursor">
            <span className="pin-click-ring" />
            <svg viewBox="0 0 24 24">
              <path d="M5 3 L5 19 L9.4 14.8 L12.3 20.8 L14.5 19.7 L11.6 13.8 L17 13.8 Z" />
            </svg>
          </div>
        </div>

        {automatic && (
          <label className="pin-dont-show">
            <input
              type="checkbox"
              checked={dontShow}
              onChange={(event) => setDontShow(event.target.checked)}
              className="pin-check-input"
            />
            <span className="pin-check-box" aria-hidden="true">
              <svg viewBox="0 0 12 12">
                <path
                  d="M2.5 6.2 4.8 8.5 9.5 3.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="pin-check-label">{t.trayPinDontShow}</span>
          </label>
        )}

        <div className="pin-actions">
          <button type="button" className="pin-btn pin-btn-secondary" onClick={dismiss}>
            {t.trayPinGotIt}
          </button>
          <button type="button" className="pin-btn pin-btn-primary" onClick={openSettings}>
            {t.trayPinOpenSettings}
          </button>
        </div>
      </div>
    </div>
  );
}
