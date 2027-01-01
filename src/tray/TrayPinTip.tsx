import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ChevronUp, X } from 'lucide-react';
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
import { BrandIcon } from '../components/BrandIcon';

type AppTheme = ThemeMode;

/** Transparent bleed around the card for its box-shadow (matches tray-pin.css). */
const SHELL_PADDING = 44;
const ANIM_ICON_SRC = '/icon.png';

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

function readLang(fallback = navigator.language): Language {
  try {
    return resolveLanguage(window.localStorage.getItem('cyberfiles_lang') ?? fallback) as Language;
  } catch {
    // Storage may be unavailable
    return resolveLanguage(fallback) as Language;
  }
}

export function TrayPinTip() {
  const [automatic, setAutomatic] = useState(true);
  const [dontShow, setDontShow] = useState(true);
  const [theme, setTheme] = useState<AppTheme>(readTheme);
  const [tint, setTint] = useState<TintId>(readTint);
  const [language, setLanguage] = useState<Language>(readLang);
  const [iconReady, setIconReady] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  // The keyframes start when the stage mounts. Wait until the app icon is
  // decoded so the first run never animates an empty slot while it loads.
  useEffect(() => {
    let active = true;
    const image = new Image();
    const ready = () => {
      if (active) setIconReady(true);
    };
    image.onload = ready;
    image.onerror = ready;
    image.src = ANIM_ICON_SRC;
    if (typeof image.decode === 'function') {
      image.decode().then(ready).catch(() => { /* onload/onerror still settle */ });
    }
    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
    };
  }, []);

  const reportHeight = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const height = Math.ceil(el.getBoundingClientRect().height) + SHELL_PADDING * 2;
    void invoke('resize_tray_pin_tip', { height }).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenState: (() => void) | undefined;
    let unlistenTheme: (() => void) | undefined;

    void listen<{ automatic?: boolean; language?: string }>('tray-pin-tip-state', (event) => {
      if (!active) return;
      if (typeof event.payload?.automatic === 'boolean') {
        setAutomatic(event.payload.automatic);
        setDontShow(event.payload.automatic);
      }
      setTheme(readTheme());
      setTint(readTint());
      setLanguage(readLang(event.payload?.language));
      requestAnimationFrame(reportHeight);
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
  }, [reportHeight]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    applyPinTint(document.documentElement, tint, theme);
    document.documentElement.lang = htmlLang(language);
    const raf = requestAnimationFrame(() => reportHeight());
    return () => cancelAnimationFrame(raf);
  }, [theme, tint, language, automatic, reportHeight]);

  const persistSeenIfChecked = useCallback(async () => {
    if (!automatic || !dontShow) return;
    try {
      await invoke('mark_tray_pin_tip_seen');
    } catch {
      // Ignore persistence failures; the tip still closes.
    }
  }, [automatic, dontShow]);

  /* Dismissal must not wait on the persistence write: a slow or rejected
     command would otherwise leave the tip on screen after a button press. */
  const dismiss = useCallback(() => {
    void persistSeenIfChecked();
    void invoke('hide_tray_pin_tip').catch(() => {});
  }, [persistSeenIfChecked]);

  const openSettings = useCallback(() => {
    void persistSeenIfChecked();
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
          <BrandIcon size={18} className="pin-app-icon" />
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

        <div className={iconReady ? 'pin-anim-stage is-ready' : 'pin-anim-stage'} aria-hidden="true">
          <div className="pin-anim-desktop-glow" />

          <div className="pin-overflow-flyout">
            <div className="pin-anim-tile">
              <span className="pin-dummy-dot" />
            </div>
            <div className="pin-anim-tile is-source">
              <img src="/icon.png" alt="" draggable={false} />
            </div>
            <div className="pin-anim-tile">
              <span className="pin-dummy-dot" />
            </div>
            <div className="pin-anim-tile">
              <span className="pin-dummy-dot" />
            </div>
            <div className="pin-anim-tile">
              <span className="pin-dummy-dot" />
            </div>
            <div className="pin-anim-tile">
              <span className="pin-dummy-dot" />
            </div>
          </div>

          <div className="pin-taskbar">
            <span className="pin-tb-chevron">
              <ChevronUp size={11} />
            </span>

            <span className="pin-tb-slot">
              <img src="/icon.png" alt="" draggable={false} />
            </span>

            <span className="pin-tb-sys">
              <svg viewBox="0 0 12 12">
                <path
                  d="M1.5 4.8a6.8 6.8 0 0 1 9 0M3.3 7a4.3 4.3 0 0 1 5.4 0M5.2 9.2a1.3 1.3 0 0 1 1.6 0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="pin-tb-sys">
              <svg viewBox="0 0 12 12">
                <path d="M2 4.6h2l2.6-2.1v7L4 7.4H2z" fill="currentColor" />
                <path
                  d="M8.4 4.2a2.6 2.6 0 0 1 0 3.6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="pin-tb-clock">14:30</span>
          </div>

          <div className="pin-moving-icon">
            <img src="/icon.png" alt="" draggable={false} />
          </div>

          <div className="pin-cursor">
            <svg viewBox="0 0 18 22">
              <path
                d="M2.2 1.8 14.8 11.4 9.1 12.2 11.7 18.1 9.5 19.1 6.9 13.2 2.2 16.5 Z"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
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
          <button type="button" className="pin-btn pin-btn-secondary" onClick={openSettings}>
            <svg
              className="pin-btn-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>{t.trayPinOpenSettings}</span>
          </button>
          <button type="button" className="pin-btn pin-btn-primary" onClick={dismiss}>
            <svg
              className="pin-btn-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 10v12" />
              <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
            </svg>
            <span>{t.trayPinGotIt}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
