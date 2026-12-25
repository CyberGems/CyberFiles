import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkResource, SavedNetworkHost } from '../types';
import { getUncHostRoot, normalizeFolderPathKey } from '../utils/fileSystem';
import { isTauriDesktop, listNativeNetworkResources, probeNativeNetworkHosts } from '../utils/nativeFileSystem';
import {
  SAVED_NETWORK_HOSTS_STORAGE_KEY,
  readSavedNetworkHosts,
  removeSavedNetworkHost,
  togglePinnedSavedNetworkHost,
  updateSavedNetworkHost,
  upsertSavedNetworkHost,
} from '../utils/networkHosts';

export type NetworkHostStatus = { online: boolean; latencyMs?: number; checking?: boolean };

/** Network discovery, saved host metadata and host reachability probes for the panes. */
export function useNetworkHosts() {
  const [networkResources, setNetworkResources] = useState<NetworkResource[]>([]);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [networkHostStatuses, setNetworkHostStatuses] = useState<Record<string, NetworkHostStatus>>({});
  const networkDiscoveryInFlight = useRef(false);
  const networkLoaded = useRef(false);
  const [savedNetworkHosts, setSavedNetworkHosts] = useState<SavedNetworkHost[]>(readSavedNetworkHosts);
  const savedNetworkHostsRef = useRef(savedNetworkHosts);
  savedNetworkHostsRef.current = savedNetworkHosts;

  const runNetworkHostProbes = useCallback(async (hostPaths: string[]) => {
    if (!isTauriDesktop()) return;
    const uniquePaths: string[] = [];
    const seen = new Set<string>();
    for (const raw of hostPaths) {
      const root = getUncHostRoot(raw);
      if (!root) continue;
      const key = normalizeFolderPathKey(root);
      if (seen.has(key)) continue;
      seen.add(key);
      uniquePaths.push(root);
    }
    if (uniquePaths.length === 0) return;
    setNetworkHostStatuses(previous => {
      const next = { ...previous };
      for (const path of uniquePaths) {
        const key = normalizeFolderPathKey(path);
        next[key] = { online: next[key]?.online ?? false, latencyMs: next[key]?.latencyMs, checking: true };
      }
      return next;
    });
    try {
      const results = await probeNativeNetworkHosts(uniquePaths);
      setNetworkHostStatuses(previous => {
        const next = { ...previous };
        const returnedKeys = new Set<string>();
        for (const result of results) {
          const key = normalizeFolderPathKey(result.path);
          returnedKeys.add(key);
          next[key] = { online: result.online, latencyMs: result.latencyMs, checking: false };
        }
        for (const path of uniquePaths) {
          const key = normalizeFolderPathKey(path);
          if (!returnedKeys.has(key)) {
            next[key] = { online: false, checking: false };
          }
        }
        return next;
      });
    } catch {
      setNetworkHostStatuses(previous => {
        const next = { ...previous };
        for (const path of uniquePaths) {
          const key = normalizeFolderPathKey(path);
          if (next[key]) next[key] = { ...next[key], checking: false };
        }
        return next;
      });
    }
  }, []);

  const rememberNetworkHost = useCallback((value: string) => {
    const hostRoot = getUncHostRoot(value);
    if (!hostRoot) return;
    setSavedNetworkHosts(previous => upsertSavedNetworkHost(previous, hostRoot));
    void runNetworkHostProbes([hostRoot]);
  }, [runNetworkHostProbes]);

  const handleRemoveSavedNetworkHost = useCallback((hostPath: string) => {
    setSavedNetworkHosts(previous => removeSavedNetworkHost(previous, hostPath));
  }, []);

  const handleUpdateSavedNetworkHost = useCallback((hostPath: string, updates: { alias?: string; note?: string; pinned?: boolean }) => {
    setSavedNetworkHosts(previous => updateSavedNetworkHost(previous, hostPath, updates));
  }, []);

  const handleTogglePinNetworkHost = useCallback((hostPath: string) => {
    setSavedNetworkHosts(previous => togglePinnedSavedNetworkHost(previous, hostPath));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_NETWORK_HOSTS_STORAGE_KEY, JSON.stringify(savedNetworkHosts));
    } catch {
      // Saved network hosts remain available for the current session.
    }
  }, [savedNetworkHosts]);

  const refreshNetworkResources = useCallback(async () => {
    if (!isTauriDesktop() || networkDiscoveryInFlight.current) return;
    networkDiscoveryInFlight.current = true;
    setNetworkLoading(true);
    void runNetworkHostProbes(savedNetworkHostsRef.current.map(item => item.path));
    try {
      const resources = await listNativeNetworkResources();
      setNetworkResources(resources);
      const allHostPaths = [
        ...savedNetworkHostsRef.current.map(item => item.path),
        ...resources.filter(res => res.kind === 'host').map(res => res.path),
      ];
      void runNetworkHostProbes(allHostPaths);
    } catch {
      // Keep previously discovered resources if LAN discovery fails.
    } finally {
      networkDiscoveryInFlight.current = false;
      setNetworkLoading(false);
    }
  }, [runNetworkHostProbes]);

  return {
    networkResources,
    networkLoading,
    networkHostStatuses,
    networkLoaded,
    savedNetworkHosts,
    savedNetworkHostsRef,
    setSavedNetworkHosts,
    runNetworkHostProbes,
    rememberNetworkHost,
    handleRemoveSavedNetworkHost,
    handleUpdateSavedNetworkHost,
    handleTogglePinNetworkHost,
    refreshNetworkResources,
  };
}
