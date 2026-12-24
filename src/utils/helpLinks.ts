import { CYBERFILES_REPO, CYBERGEMS_SITE } from '../tray/suiteApps';

/** Shared destinations for the Help menus in the tray and the in-app More menu. */
export const HELP_URLS = {
  docs: `${CYBERFILES_REPO}/wiki`,
  faq: `${CYBERFILES_REPO}/wiki/FAQ`,
  changelog: `${CYBERFILES_REPO}/blob/main/CHANGELOG.md`,
  website: CYBERGEMS_SITE,
  donate: `${CYBERFILES_REPO}#%EF%B8%8F-donate`,
  issues: `${CYBERFILES_REPO}/issues`,
} as const;
