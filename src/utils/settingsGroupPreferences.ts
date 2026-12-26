export const SETTINGS_GROUP_STORAGE_KEY = 'cyberfiles_settings_group_open_v1';

export type SettingsGroupOpenPreferences = Record<string, boolean>;

/**
 * Collapsible settings groups remember only the groups the user touched.
 * Missing entries fall back to each group's default, and malformed storage is
 * ignored so a damaged preference file never breaks the panel.
 */
export function readSettingsGroupOpenPreferences(): SettingsGroupOpenPreferences {
  try {
    const raw = window.localStorage.getItem(SETTINGS_GROUP_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const preferences: SettingsGroupOpenPreferences = {};
    for (const [groupId, open] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof open === 'boolean' && /^[a-z][a-zA-Z0-9.]*$/.test(groupId)) {
        preferences[groupId] = open;
      }
    }
    return preferences;
  } catch {
    return {};
  }
}

export function readSettingsGroupOpenPreference(groupId: string): boolean | undefined {
  const preferences = readSettingsGroupOpenPreferences();
  return Object.prototype.hasOwnProperty.call(preferences, groupId) ? preferences[groupId] : undefined;
}

export function writeSettingsGroupOpenPreference(groupId: string, open: boolean): void {
  if (!/^[a-z][a-zA-Z0-9.]*$/.test(groupId)) return;
  try {
    const preferences = readSettingsGroupOpenPreferences();
    if (preferences[groupId] === open) return;
    window.localStorage.setItem(SETTINGS_GROUP_STORAGE_KEY, JSON.stringify({ ...preferences, [groupId]: open }));
  } catch {
    // Storage unavailable or full: the panel still works with in-memory state.
  }
}
