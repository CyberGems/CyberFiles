import { AppWindow, Check, FolderSync, Monitor, Palette, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useLanguage } from '../locales/LanguageContext';
import { LANGUAGE_OPTIONS } from '../locales/languages';
import { type AppTheme, useTheme } from '../themes/ThemeContext';
import { TINTS } from '../themes/tints';
import { isTauriDesktop } from '../utils/nativeFileSystem';
import { saveOnboardingCompleted } from '../utils/onboardingState';
import {
  fetchExplorerIntegrationStatus,
  setExplorerIntegration,
} from '../utils/systemIntegration';
import { DEFAULT_SESSION_PROFILE_ID, type StartupBehavior, type TabSessionProfile } from '../utils/workspaceProfiles';
import { DialogButton } from './DialogButton';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import { ThemePreview } from './ThemePreview';
import { Tooltip } from './Tooltip';

interface OnboardingWelcomeProps {
  isOpen: boolean;
  onComplete: () => void;
  folderStyleLocked: boolean;
  onFolderStyleLockedChange: (enabled: boolean) => void;
  startupBehavior: StartupBehavior;
  onStartupBehaviorChange: (behavior: StartupBehavior) => void;
  startupSessionId: string;
  onStartupSessionIdChange: (sessionId: string) => void;
  sessions: TabSessionProfile[];
}

type OnboardingStep = 0 | 1 | 2;

const themes: AppTheme[] = ['cyberfiles', 'gray', 'light'];

export function OnboardingWelcome({
  isOpen,
  onComplete,
  folderStyleLocked,
  onFolderStyleLockedChange,
  startupBehavior,
  onStartupBehaviorChange,
  startupSessionId,
  onStartupSessionIdChange,
  sessions,
}: OnboardingWelcomeProps) {
  const { t, language, setLanguage } = useLanguage();
  const { theme, setTheme, tint, setTint } = useTheme();
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef<OnboardingStep>(0);
  const initialExplorerIntegrationRef = useRef<boolean | null>(null);
  const [step, setStep] = useState<OnboardingStep>(0);
  const [explorerIntegrationEnabled, setExplorerIntegrationEnabled] = useState(false);
  const [explorerLoaded, setExplorerLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savedSessions = sessions.filter(session => session.id !== DEFAULT_SESSION_PROFILE_ID);
  const selectedSession = savedSessions.find(session => session.id === startupSessionId);

  const startupLabels = useMemo<Record<StartupBehavior, string>>(() => ({
    continue: t.onboarding.startupContinue,
    home: t.onboarding.startupHome,
    session: t.onboarding.startupSession,
  }), [t.onboarding.startupContinue, t.onboarding.startupHome, t.onboarding.startupSession]);

  useEffect(() => {
    if (!isOpen) return;
    stepRef.current = 0;
    setStep(0);
    setSaving(false);
    setError(null);
    setExplorerLoaded(false);
    setExplorerIntegrationEnabled(false);
    initialExplorerIntegrationRef.current = null;
    let cancelled = false;
    void fetchExplorerIntegrationStatus()
      .then(status => {
        if (cancelled) return;
        initialExplorerIntegrationRef.current = status;
        setExplorerIntegrationEnabled(status);
        setExplorerLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setExplorerLoaded(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const finish = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (isTauriDesktop() && explorerLoaded) {
        const changed = initialExplorerIntegrationRef.current === null
          || initialExplorerIntegrationRef.current !== explorerIntegrationEnabled;
        if (changed) {
          const actual = await setExplorerIntegration(explorerIntegrationEnabled);
          if (actual !== explorerIntegrationEnabled) {
            throw new Error('explorer integration was not saved');
          }
          initialExplorerIntegrationRef.current = actual;
        }
      }
      const completed = await saveOnboardingCompleted(true);
      if (!completed) {
        throw new Error('onboarding completion was not saved');
      }
      setSaving(false);
      onComplete();
    } catch {
      setSaving(false);
      setError(t.onboarding.saveError);
    }
  }, [saving, explorerLoaded, explorerIntegrationEnabled, onComplete, t.onboarding.saveError]);

  const handleEscape = useCallback(() => {
    void finish();
  }, [finish]);

  useDialogFocusTrap(panelRef, isOpen, handleEscape);

  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => headingRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, step]);

  const goNext = useCallback(() => {
    setStep(current => current < 2 ? (current + 1) as OnboardingStep : current);
  }, []);

  const goBack = useCallback(() => {
    setStep(current => current > 0 ? (current - 1) as OnboardingStep : current);
  }, []);

  // Step arrows work from anywhere in the dialog except text fields, selects
  // and radio groups, where the arrows keep their native meaning. Enter
  // advances or finishes only when focus is not on a control that handles it.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.closest('input, select, textarea, [contenteditable="true"]');
      const inRadioGroup = target?.closest('[role="radiogroup"]');
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        if (typing || inRadioGroup) return;
        event.preventDefault();
        setStep(current => event.key === 'ArrowRight'
          ? Math.min(2, current + 1) as OnboardingStep
          : Math.max(0, current - 1) as OnboardingStep);
        return;
      }
      if (event.key === 'Enter' && !event.repeat && !event.isComposing) {
        if (target?.closest('button, input, select, textarea, a, summary, [contenteditable="true"], [role="radio"]')) return;
        event.preventDefault();
        if (stepRef.current < 2) {
          setStep(current => Math.min(2, current + 1) as OnboardingStep);
        } else {
          void finish();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, finish]);

  const chooseStartupBehavior = (behavior: StartupBehavior) => {
    onStartupBehaviorChange(behavior);
    if (behavior === 'session' && !savedSessions.some(session => session.id === startupSessionId)) {
      const firstSession = savedSessions[0];
      if (firstSession) onStartupSessionIdChange(firstSession.id);
    }
  };

  const moveRadio = (
    event: ReactKeyboardEvent<HTMLElement>,
    index: number,
    count: number,
    select: (next: number) => void,
  ) => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (index + delta + count) % count;
    select(next);
    const group = event.currentTarget.closest('[role="radiogroup"]');
    const radios = group ? Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')) : [];
    radios[next]?.focus();
  };

  if (!isOpen) return null;

  const startupOptions: Array<{
    id: StartupBehavior;
    icon: typeof Monitor;
    label: string;
    description: string;
  }> = [
    { id: 'continue', icon: FolderSync, label: t.onboarding.startupContinue, description: t.onboarding.startupContinueDescription },
    { id: 'home', icon: Monitor, label: t.onboarding.startupHome, description: t.onboarding.startupHomeDescription },
    ...(savedSessions.length > 0
      ? [{ id: 'session' as const, icon: FolderSync, label: t.onboarding.startupSession, description: t.onboarding.startupSessionDescription }]
      : []),
  ];

  const stepItems = [
    { number: '1', title: t.onboarding.stepAppearance, icon: Palette },
    { number: '2', title: t.onboarding.stepNavigation, icon: FolderSync },
    { number: '3', title: t.onboarding.stepReady, icon: Check },
  ];

  const selectedStartupLabel = startupBehavior === 'session' && selectedSession
    ? `${startupLabels.session}: ${selectedSession.name}`
    : startupLabels[startupBehavior];

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#080d16]/88 p-4 backdrop-blur-md sm:p-6">
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        data-onboarding-step={step}
        style={{ height: 'min(664px, calc(100vh - 32px))' }}
        className="flex w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-neutral-700/80 bg-[var(--cyberfiles-dialog-background)] shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none"
      >
        <header className="flex items-start justify-between gap-3 border-b border-neutral-800 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <BrandIcon size={34} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-[13.5px] tracking-[0.2px] text-neutral-100"><BrandWordmark /></div>
              <div className="mt-0.5 text-[11px] text-neutral-400">{t.onboarding.sidebarSubtitle}</div>
            </div>
          </div>
          <button
            type="button"
            aria-label={t.onboarding.close}
            disabled={saving}
            onClick={() => void finish()}
            className="rounded-lg p-2 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <nav aria-label={t.onboarding.stepsLabel} className="border-b border-neutral-800 px-5 py-3">
          <ol className="grid grid-cols-3 gap-2">
            {stepItems.map((item, index) => {
              const Icon = item.icon;
              const active = step === index;
              return (
                <li key={item.number}>
                  <button
                    type="button"
                    onClick={() => setStep(index as OnboardingStep)}
                    aria-current={active ? 'step' : undefined}
                    className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                      active
                        ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100'
                        : 'border-neutral-800 bg-neutral-950/40 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                    }`}
                  >
                    <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
                      active
                        ? 'border-cyan-300 bg-cyan-300 text-neutral-950'
                        : index < step
                          ? 'border-cyan-700 bg-cyan-950/70 text-cyan-200'
                          : 'border-neutral-700 bg-neutral-950/50 text-neutral-500'
                    }`}>
                      {index < step ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 truncate">{item.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {step === 0 && (
            <div>
              <div className="flex items-center gap-2 text-cyan-300">
                <Palette className="h-4 w-4" />
                <span className="text-xs font-semibold uppercase tracking-wider">{t.onboarding.stepAppearance}</span>
              </div>
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1} className="mt-2 text-xl font-semibold tracking-tight text-neutral-100 outline-none sm:text-2xl">
                {t.onboarding.appearanceTitle}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-400">{t.onboarding.appearanceDescription}</p>

              <label className="mt-4 grid gap-1.5 text-xs font-medium text-neutral-300">
                {t.settings.language}
                <select
                  value={language}
                  onChange={event => setLanguage(event.target.value)}
                  style={{ colorScheme: theme === 'light' ? 'light' : 'dark' }}
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 outline-none focus:border-cyan-400"
                >
                  {LANGUAGE_OPTIONS.map(option => (
                    <option key={option.value} value={option.value} className="bg-neutral-900 text-neutral-100">{option.label}</option>
                  ))}
                </select>
              </label>

              <div className="mt-4 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3">
                <div className="text-xs font-medium text-neutral-200">{t.settings.themeSection}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.themeSectionDescription}</p>
                <div role="radiogroup" aria-label={t.settings.themeSection} className="mt-2 grid gap-3 sm:grid-cols-3">
                  {themes.map((option, index) => {
                    const selected = theme === option;
                    const copy = t.settings[option];
                    return (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setTheme(option)}
                        onKeyDown={event => moveRadio(event, index, themes.length, next => setTheme(themes[next]))}
                        className={`w-full rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${selected ? 'border-cyan-400 bg-cyan-950/35 ring-1 ring-cyan-400/25' : 'border-neutral-700 bg-neutral-950/50 hover:border-neutral-500'}`}
                      >
                        <ThemePreview theme={option} tint={tint} />
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-neutral-100">{copy.name}</span>
                          {selected && <Check className="h-4 w-4 flex-shrink-0 text-cyan-300" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="my-3 h-px bg-neutral-800" />

                <div className="text-xs font-medium text-neutral-200">{t.settings.accentTint}</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">{t.settings.accentTintDescription}</p>
                <div role="radiogroup" aria-label={t.settings.accentTint} className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                  {TINTS.map((item, index) => {
                    const selected = tint === item.id;
                    const swatch = theme === 'light' ? item.swatchLight : item.swatchDark;
                    return (
                      <Tooltip key={item.id} label={t.settings.tints[item.id]} placement="top">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={t.settings.tints[item.id]}
                          onClick={() => setTint(item.id)}
                          onKeyDown={event => moveRadio(event, index, TINTS.length, next => setTint(TINTS[next].id))}
                          className={`h-7 w-7 cursor-pointer rounded-full border border-white/15 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                            selected ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-neutral-950' : ''
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      </Tooltip>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <div className="flex items-center gap-2 text-cyan-300">
                <FolderSync className="h-4 w-4" />
                <span className="text-xs font-semibold uppercase tracking-wider">{t.onboarding.stepNavigation}</span>
              </div>
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1} className="mt-2 text-xl font-semibold tracking-tight text-neutral-100 outline-none sm:text-2xl">
                {t.onboarding.navigationTitle}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-400">{t.onboarding.navigationDescription}</p>

              <label className={`mt-4 flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${folderStyleLocked ? 'border-cyan-700/70 bg-cyan-950/25' : 'border-neutral-700 bg-neutral-950/60 hover:border-neutral-600'}`}>
                <input
                  type="checkbox"
                  checked={folderStyleLocked}
                  onChange={event => onFolderStyleLockedChange(event.target.checked)}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                />
                <span>
                  <span className="block text-sm font-semibold text-neutral-100">{t.onboarding.keepFolderStyle}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-neutral-400">{t.onboarding.keepFolderStyleDescription}</span>
                </span>
              </label>

              <div className="mt-4 text-xs font-semibold uppercase tracking-wider text-neutral-400">{t.onboarding.startupTitle}</div>
              <p className="mt-1 text-xs leading-relaxed text-neutral-500">{t.onboarding.startupDescription}</p>
              <div role="radiogroup" aria-label={t.onboarding.startupTitle} className="mt-2 grid gap-2">
                {startupOptions.map(option => {
                  const Icon = option.icon;
                  const selected = startupBehavior === option.id;
                  return (
                    <label key={option.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-xs transition-colors ${selected ? 'border-cyan-700/70 bg-cyan-950/25' : 'border-neutral-800 bg-neutral-950/60 hover:border-neutral-700'}`}>
                      <input
                        type="radio"
                        name="onboarding-startup-behavior"
                        value={option.id}
                        checked={selected}
                        onChange={() => chooseStartupBehavior(option.id)}
                        className="mt-0.5 h-4 w-4 flex-shrink-0 accent-cyan-400 focus:ring-cyan-400"
                      />
                      <Icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${selected ? 'text-cyan-300' : 'text-neutral-500'}`} />
                      <span className="min-w-0">
                        <span className="block font-medium text-neutral-100">{option.label}</span>
                        <span className="mt-0.5 block leading-relaxed text-neutral-400">{option.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {startupBehavior === 'session' && savedSessions.length > 0 && (
                <div className="mt-2 rounded-xl border border-neutral-800 bg-neutral-950/60 px-3.5 py-3">
                  <label className="block text-xs font-medium text-neutral-200" htmlFor="onboarding-startup-session-select">{t.onboarding.startupChooseSession}</label>
                  <select
                    id="onboarding-startup-session-select"
                    value={startupSessionId}
                    onChange={event => onStartupSessionIdChange(event.target.value)}
                    style={{ colorScheme: theme === 'light' ? 'light' : 'dark' }}
                    className="mt-2 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 outline-none focus:border-cyan-400"
                  >
                    {savedSessions.map(session => <option key={session.id} value={session.id} className="bg-neutral-900 text-neutral-100">{session.name}</option>)}
                  </select>
                </div>
              )}

              <div className="mt-4 border-t border-neutral-800 pt-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  <AppWindow className="h-4 w-4 text-cyan-300" />
                  {t.onboarding.integrationTitle}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-500">{t.onboarding.integrationDescription}</p>
                <label className={`mt-2 flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${explorerIntegrationEnabled ? 'border-cyan-700/70 bg-cyan-950/25' : 'border-neutral-700 bg-neutral-950/60 hover:border-neutral-600'}`}>
                  <input
                    type="checkbox"
                    checked={explorerIntegrationEnabled}
                    onChange={event => {
                      setExplorerIntegrationEnabled(event.target.checked);
                      setExplorerLoaded(true);
                    }}
                    className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 accent-cyan-400 focus:ring-cyan-400"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-neutral-100">{t.onboarding.explorerIntegration}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-neutral-400">{t.onboarding.explorerIntegrationDescription}</span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="flex items-center gap-2 text-cyan-300">
                <Check className="h-4 w-4" />
                <span className="text-xs font-semibold uppercase tracking-wider">{t.onboarding.stepReady}</span>
              </div>
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1} className="mt-2 text-xl font-semibold tracking-tight text-neutral-100 outline-none sm:text-2xl">
                {t.onboarding.readyTitle}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-neutral-400">{t.onboarding.readyDescription}</p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{t.onboarding.summaryFolderStyle}</div>
                  <div className="mt-1.5 text-sm font-semibold text-neutral-100">{folderStyleLocked ? t.onboarding.enabled : t.onboarding.disabled}</div>
                  <div className="mt-1 text-xs leading-relaxed text-neutral-400">{t.onboarding.keepFolderStyle}</div>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{t.onboarding.summaryStartup}</div>
                  <div className="mt-1.5 text-sm font-semibold text-neutral-100">{selectedStartupLabel}</div>
                  <div className="mt-1 text-xs leading-relaxed text-neutral-400">{t.onboarding.startupTitle}</div>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-3.5 sm:col-span-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{t.onboarding.summaryExplorerIntegration}</div>
                  <div className="mt-1.5 text-sm font-semibold text-neutral-100">{explorerIntegrationEnabled ? t.onboarding.enabled : t.onboarding.disabled}</div>
                  <div className="mt-1 text-xs leading-relaxed text-neutral-400">{t.onboarding.explorerIntegration}</div>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-cyan-900/50 bg-cyan-950/20 p-3.5 text-sm leading-relaxed text-cyan-100/80">{t.onboarding.readyHint}</div>
            </div>
          )}
        </div>

        <footer className="border-t border-neutral-800 px-5 py-4">
          {error && (
            <p role="alert" className="mb-3 rounded-lg border border-rose-900/70 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DialogButton variant="secondary" size="compact" shortcut="Esc" disabled={saving} onClick={() => void finish()}>
              {t.onboarding.skip}
            </DialogButton>
            <div className="ml-auto flex items-center gap-2">
              {step > 0 && (
                <DialogButton variant="secondary" size="compact" disabled={saving} onClick={goBack}>
                  {t.onboarding.back}
                </DialogButton>
              )}
              {step < 2 ? (
                <DialogButton variant="primary" size="compact" shortcut="Enter" disabled={saving} onClick={goNext}>
                  {t.onboarding.next}
                </DialogButton>
              ) : (
                <DialogButton variant="primary" size="compact" shortcut="Enter" disabled={saving} onClick={() => void finish()}>
                  {t.onboarding.finish}
                </DialogButton>
              )}
            </div>
          </div>
        </footer>
      </section>
    </div>
  );
}
