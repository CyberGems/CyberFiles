import { invoke } from '@tauri-apps/api/core';
import { isTauriDesktop } from './nativeFileSystem';

/** Legacy web-storage key kept only so an existing install migrates once. */
export const LEGACY_ONBOARDING_STORAGE_KEY = 'cyberfiles_onboarding_complete';

export interface OnboardingResolution {
  completed: boolean;
  migratedLegacy: boolean;
}

/**
 * The native settings file is the source of truth. An older build stored the
 * flag in localStorage; the first read with that flag set migrates it instead
 * of showing the guide again.
 */
export function resolveOnboardingCompletion(
  nativeCompleted: boolean,
  legacyCompleted: boolean,
): OnboardingResolution {
  if (!nativeCompleted && legacyCompleted) {
    return { completed: true, migratedLegacy: true };
  }
  return { completed: nativeCompleted, migratedLegacy: false };
}

function readLegacyOnboardingCompleted(): boolean {
  try {
    return window.localStorage.getItem(LEGACY_ONBOARDING_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function clearLegacyOnboardingCompleted(): void {
  try {
    window.localStorage.removeItem(LEGACY_ONBOARDING_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in restricted modes.
  }
}

export async function loadOnboardingCompleted(): Promise<boolean> {
  if (!isTauriDesktop()) {
    return readLegacyOnboardingCompleted();
  }

  let nativeCompleted: boolean;
  try {
    nativeCompleted = await invoke<boolean>('get_onboarding_completed');
  } catch {
    return readLegacyOnboardingCompleted();
  }

  const resolution = resolveOnboardingCompletion(nativeCompleted, readLegacyOnboardingCompleted());
  if (resolution.migratedLegacy) {
    try {
      const saved = await invoke<boolean>('set_onboarding_completed', { completed: true });
      if (saved) clearLegacyOnboardingCompleted();
    } catch {
      // Keep the legacy flag so the migration retries on the next launch.
    }
  } else if (resolution.completed) {
    clearLegacyOnboardingCompleted();
  }
  return resolution.completed;
}

export async function saveOnboardingCompleted(completed = true): Promise<boolean> {
  if (!isTauriDesktop()) {
    try {
      if (completed) {
        window.localStorage.setItem(LEGACY_ONBOARDING_STORAGE_KEY, 'true');
      } else {
        window.localStorage.removeItem(LEGACY_ONBOARDING_STORAGE_KEY);
      }
      return true;
    } catch {
      return false;
    }
  }

  const saved = await invoke<boolean>('set_onboarding_completed', { completed });
  if (saved === completed) clearLegacyOnboardingCompleted();
  return saved === completed;
}
