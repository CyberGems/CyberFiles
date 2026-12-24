import { getTauriVersion } from '@tauri-apps/api/app';

/** Copies the same diagnostic lines shown by the About dialog and the Help menus. */
export function collectDiagnostics(language: string): Promise<string> {
  const lines = [`CyberFiles ${__APP_VERSION__}`];
  return getTauriVersion()
    .then(version => { lines.push(`Tauri: ${version}`); })
    .catch(() => { /* The browser build has no Tauri runtime to report. */ })
    .then(() => {
      const chrome = /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1];
      if (chrome) lines.push(`WebView: Chromium ${chrome}`);
      const windowsRelease = /Windows NT ([\d.]+)/.exec(navigator.userAgent)?.[1];
      lines.push(`OS: ${windowsRelease ? `Windows ${windowsRelease}` : navigator.platform || 'unknown'}`);
      lines.push(`Locale: ${language}`);
      return lines.join('\n');
    });
}

export async function copyDiagnosticInfo(language: string): Promise<boolean> {
  try {
    const text = await collectDiagnostics(language);
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
