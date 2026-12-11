import { invoke } from '@tauri-apps/api/core';

/** Off means "show the window at boot" too: an absent value stays minimized. */
export const START_MINIMIZED_ON_STARTUP_STORAGE_KEY = 'cyberfiles_start_minimized_on_startup_v1';
export const WIN_E_OPEN_BEHAVIOR_STORAGE_KEY = 'cyberfiles_win_e_open_behavior_v1';

export type WinEOpenBehavior = 'focus' | 'new-tab-this-pc' | 'new-tab-default';

/** The shape Rust serializes. Serde sends camelCase, so these are the names. */
export interface LaunchContext {
  startup: boolean;
  /** Serialized by Rust, which uses it for the one-instance handoff. */
  winE?: boolean;
  targetPath?: string | null;
}

export function getLaunchTargetPath(context: LaunchContext | null | undefined): string | null {
  if (!context) return null;
  return context.targetPath || null;
}

function isTauriDesktop() {
  return '__TAURI_INTERNALS__' in window;
}

/** How this run was launched, or null outside the desktop app / on failure. */
export async function fetchLaunchContext(): Promise<LaunchContext | null> {
  if (!isTauriDesktop()) return null;
  try {
    return await invoke<LaunchContext>('get_launch_context');
  } catch {
    return null;
  }
}

/** Reads the Windows Run entry, so the toggle always mirrors the system. */
export async function fetchAutostartStatus(): Promise<boolean> {
  return await invoke<boolean>('get_autostart_status');
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
  return await invoke<boolean>('set_autostart', { enabled });
}

/** Reads the Explorer context-menu registration back from the registry. */
export async function fetchExplorerIntegrationStatus(): Promise<boolean> {
  return await invoke<boolean>('get_explorer_integration_status');
}

export async function setExplorerIntegration(enabled: boolean): Promise<boolean> {
  return await invoke<boolean>('set_explorer_integration', { enabled });
}

export type WindowsFolderHandlerStatus = 'unavailable' | 'off' | 'on' | 'needsRestore';

export interface FolderHandlerException {
  path: string;
  includeSubfolders: boolean;
}

export function fetchWindowsFolderHandler(): Promise<WindowsFolderHandlerStatus> {
  return invoke<WindowsFolderHandlerStatus>('get_windows_folder_handler');
}

export function setWindowsFolderHandler(enabled: boolean): Promise<WindowsFolderHandlerStatus> {
  return invoke<WindowsFolderHandlerStatus>('set_windows_folder_handler', { enabled });
}

export async function fetchWindowsFolderHandlerExceptions(): Promise<FolderHandlerException[]> {
  if (!isTauriDesktop()) return [];
  return invoke<FolderHandlerException[]>('get_windows_folder_handler_exceptions');
}

export async function setWindowsFolderHandlerExceptions(
  exceptions: FolderHandlerException[],
): Promise<FolderHandlerException[]> {
  if (!isTauriDesktop()) return [];
  return invoke<FolderHandlerException[]>('set_windows_folder_handler_exceptions', { exceptions });
}

export function fetchWindowsWinEHandler(): Promise<WindowsFolderHandlerStatus> {
  return invoke<WindowsFolderHandlerStatus>('get_windows_win_e_handler');
}

export function setWindowsWinEHandler(enabled: boolean): Promise<WindowsFolderHandlerStatus> {
  return invoke<WindowsFolderHandlerStatus>('set_windows_win_e_handler', { enabled });
}

export function readStartMinimizedOnStartup(): boolean {
  try {
    return window.localStorage.getItem(START_MINIMIZED_ON_STARTUP_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeStartMinimizedOnStartup(enabled: boolean): void {
  try {
    window.localStorage.setItem(START_MINIMIZED_ON_STARTUP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Storage can be unavailable in restricted modes; the default stays minimized.
  }
}

export function readWinEOpenBehavior(): WinEOpenBehavior {
  try {
    const saved = window.localStorage.getItem(WIN_E_OPEN_BEHAVIOR_STORAGE_KEY);
    if (saved === 'new-tab-this-pc' || saved === 'new-tab-default') return saved;
    return 'focus';
  } catch {
    return 'focus';
  }
}

export function writeWinEOpenBehavior(behavior: WinEOpenBehavior): void {
  try {
    window.localStorage.setItem(WIN_E_OPEN_BEHAVIOR_STORAGE_KEY, behavior);
  } catch {
    // Storage can be unavailable in restricted modes; the default stays 'focus'.
  }
}
