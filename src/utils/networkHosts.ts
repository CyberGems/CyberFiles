import type { SavedNetworkHost } from '../types';
import { getUncHostRoot, normalizeFolderPathKey } from './fileSystem';

export const SAVED_NETWORK_HOSTS_STORAGE_KEY = 'cyberfiles_saved_network_hosts_v1';
export const MAX_SAVED_NETWORK_HOSTS = 50;

export function readSavedNetworkHosts(): SavedNetworkHost[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(SAVED_NETWORK_HOSTS_STORAGE_KEY) || 'null');
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    const hosts: SavedNetworkHost[] = [];
    for (const value of saved) {
      if (typeof value === 'string') {
        const hostRoot = getUncHostRoot(value);
        if (!hostRoot) continue;
        const key = normalizeFolderPathKey(hostRoot);
        if (seen.has(key)) continue;
        seen.add(key);
        hosts.push({ path: hostRoot });
      } else if (value && typeof value === 'object') {
        const candidate = value as Record<string, unknown>;
        if (typeof candidate.path !== 'string') continue;
        const hostRoot = getUncHostRoot(candidate.path);
        if (!hostRoot) continue;
        const key = normalizeFolderPathKey(hostRoot);
        if (seen.has(key)) continue;
        seen.add(key);
        const alias = typeof candidate.alias === 'string' && candidate.alias.trim()
          ? candidate.alias.trim().slice(0, 80)
          : undefined;
        const note = typeof candidate.note === 'string' && candidate.note.trim()
          ? candidate.note.trim().slice(0, 160)
          : undefined;
        const pinned = candidate.pinned === true ? true : undefined;
        hosts.push({ path: hostRoot, alias, note, pinned });
      }
      if (hosts.length === MAX_SAVED_NETWORK_HOSTS) break;
    }
    return hosts;
  } catch {
    return [];
  }
}

/* Remembering a host adds it to the front and removes any older entry with the same root. */
export function upsertSavedNetworkHost(hosts: SavedNetworkHost[], hostPath: string): SavedNetworkHost[] {
  const hostRoot = getUncHostRoot(hostPath);
  if (!hostRoot) return hosts;
  const key = normalizeFolderPathKey(hostRoot);
  const existing = hosts.find(item => normalizeFolderPathKey(item.path) === key);
  const entry: SavedNetworkHost = existing ? { ...existing, path: hostRoot } : { path: hostRoot };
  return [
    entry,
    ...hosts.filter(item => normalizeFolderPathKey(item.path) !== key),
  ].slice(0, MAX_SAVED_NETWORK_HOSTS);
}

export function removeSavedNetworkHost(hosts: SavedNetworkHost[], hostPath: string): SavedNetworkHost[] {
  const key = normalizeFolderPathKey(hostPath);
  return hosts.filter(existing => normalizeFolderPathKey(existing.path) !== key);
}

export function updateSavedNetworkHost(
  hosts: SavedNetworkHost[],
  hostPath: string,
  updates: { alias?: string; note?: string; pinned?: boolean },
): SavedNetworkHost[] {
  const hostRoot = getUncHostRoot(hostPath);
  if (!hostRoot) return hosts;
  const key = normalizeFolderPathKey(hostRoot);
  const alias = updates.alias?.trim().slice(0, 80) || undefined;
  const note = updates.note?.trim().slice(0, 160) || undefined;
  const existingIndex = hosts.findIndex(item => normalizeFolderPathKey(item.path) === key);
  if (existingIndex >= 0) {
    const next = [...hosts];
    const current = next[existingIndex];
    next[existingIndex] = {
      ...current,
      path: hostRoot,
      alias: 'alias' in updates ? alias : current.alias,
      note: 'note' in updates ? note : current.note,
      pinned: 'pinned' in updates ? (updates.pinned ? true : undefined) : current.pinned,
    };
    return next;
  }
  return [
    {
      path: hostRoot,
      alias,
      note,
      pinned: updates.pinned ? true : undefined,
    },
    ...hosts,
  ].slice(0, MAX_SAVED_NETWORK_HOSTS);
}

export function togglePinnedSavedNetworkHost(hosts: SavedNetworkHost[], hostPath: string): SavedNetworkHost[] {
  const hostRoot = getUncHostRoot(hostPath);
  if (!hostRoot) return hosts;
  const key = normalizeFolderPathKey(hostRoot);
  const existingIndex = hosts.findIndex(item => normalizeFolderPathKey(item.path) === key);
  if (existingIndex >= 0) {
    const next = [...hosts];
    const current = next[existingIndex];
    next[existingIndex] = { ...current, pinned: current.pinned ? undefined : true };
    return next;
  }
  return [{ path: hostRoot, pinned: true }, ...hosts].slice(0, MAX_SAVED_NETWORK_HOSTS);
}
