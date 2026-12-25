import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { LanguageProvider, resolveInitialLanguage } from './locales/LanguageContext';
import { revealDesktopWindow } from './utils/desktopWindow';
import { ThemeProvider } from './themes/ThemeContext';
import { AppErrorBoundary } from './components/AppErrorBoundary';


/* A production build loads hashed chunks, so a window left open across an update can still ask
   for a file that no longer exists. Vite reports that here and one reload picks up the new
   names. In development the server itself is usually gone by then, and reloading would only land
   on a refused connection, so the error boundary explains it instead. */
const CHUNK_RELOAD_KEY = 'cyberfiles_chunk_reload_at_v1';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

window.addEventListener('vite:preloadError', event => {
  if (import.meta.env.DEV) return;
  try {
    const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Date.now() - lastReload < CHUNK_RELOAD_COOLDOWN_MS) return;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

/* The language is resolved before the first render: on a machine set to Spanish, waiting for an
   effect would paint the interface in English for a frame and then swap it. */
async function bootstrap() {
  const initialLanguage = await resolveInitialLanguage();

  /* The interface renders in a plain browser too. Everything that touches the
     file system, the tray or the updater is a Tauri command and reports that
     it is desktop-only, so this window is for inspecting layout, themes,
     language and copy, not for real file work. `BrowserPreviewBanner` inside
     App says exactly that, which is why there is no separate gate here. */
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ThemeProvider>
        <LanguageProvider initialLanguage={initialLanguage}>
          <AppErrorBoundary><App /></AppErrorBoundary>
        </LanguageProvider>
      </ThemeProvider>
    </StrictMode>,
  );

  // Keep the themed shell visible until React has committed its first frame. The
  // native window itself remains hidden until this point in Tauri mode.
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      document.getElementById('root')?.classList.add('cyberfiles-ready');
      void revealDesktopWindow();
    });
  });
}

void bootstrap();
