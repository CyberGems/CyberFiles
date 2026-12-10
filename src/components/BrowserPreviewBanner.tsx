import { Monitor } from 'lucide-react';
import { useLanguage } from '../locales/LanguageContext';

/**
 * Shown only when the renderer runs outside the Tauri shell, which happens when
 * a developer or an agent opens the Vite dev server in a browser to inspect the
 * interface.
 *
 * The app is a Windows desktop application: everything that touches the file
 * system, the tray, the registry or the updater lives in Rust, and in a browser
 * none of it is available. The interface still renders so layout, themes,
 * language and copy can be checked, but every real action reports that it is
 * desktop-only. This band says so, and it is not dismissible on purpose.
 *
 * It is a banner rather than a full-screen gate so the panes, modals and
 * menus below stay reachable for that inspection.
 */
export function BrowserPreviewBanner() {
  const { t } = useLanguage();

  return (
    <div
      role="status"
      aria-live="polite"
      className="browser-preview-banner flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1 text-center text-[11px] font-medium text-amber-200"
    >
      <Monitor className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
      <span>
        {t.core.browserPreviewNotice}
      </span>
    </div>
  );
}
