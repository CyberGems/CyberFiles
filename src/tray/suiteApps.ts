/**
 * Published CyberGems apps shown in the tray menu's "More from CyberGems" view.
 * Mirrors the suite catalog used by the other CyberGems apps so the lists stay
 * consistent across the family.
 *
 * Only the identity lives here. The one-line description is a user-facing string
 * and comes from the `suiteAppShort` catalog namespace, keyed by `slug`, so it
 * exists in every shipped language. It used to be an inline `{ es, en }` pair,
 * which left German, French, Italian and Portuguese reading English.
 */
export interface SuiteApp {
  slug: string;
  name: string;
  site: string;
}

export interface SuiteManifestApp extends SuiteApp {
  repo?: string;
  wiki?: string;
  tagline?: Record<string, string>;
}

export interface SuiteManifest {
  updated?: string;
  count?: number;
  apps: SuiteManifestApp[];
}

export const SUITE_UPDATED = '2026-10-24';

export const SUITE_APPS: SuiteApp[] = [
  { slug: 'cyberclock', name: 'CyberClock', site: 'https://cybergems.org/apps/cyberclock/' },
  { slug: 'cyberfeeds', name: 'CyberFeeds', site: 'https://cybergems.org/apps/cyberfeeds/' },
  {
    slug: 'cyberlauncher',
    name: 'CyberLauncher',
    site: 'https://cybergems.org/apps/cyberlauncher/',
  },
  { slug: 'cybermanager', name: 'CyberManager', site: 'https://cybergems.org/apps/cybermanager/' },
  { slug: 'cybernotes', name: 'CyberNotes', site: 'https://cybergems.org/apps/cybernotes/' },
  { slug: 'cyberpaste', name: 'CyberPaste', site: 'https://cybergems.org/apps/cyberpaste/' },
  { slug: 'cyberpdf', name: 'CyberPDF', site: 'https://cybergems.org/apps/cyberpdf/' },
  { slug: 'cybersnap', name: 'CyberSnap', site: 'https://cybergems.org/apps/cybersnap/' },
  { slug: 'cybertray', name: 'CyberTray', site: 'https://cybergems.org/apps/cybertray/' },
  { slug: 'cyberviewer', name: 'CyberViewer', site: 'https://cybergems.org/apps/cyberviewer/' },
  { slug: 'cyberwall', name: 'CyberWall', site: 'https://cybergems.org/apps/cyberwall/' },
];

export const CYBERGEMS_SITE = 'https://cybergems.org';
export const CYBERGEMS_APPS = 'https://cybergems.org/#apps';
export const CYBERFILES_REPO = 'https://github.com/CyberGems/CyberFiles';
