import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { readSettingsGroupOpenPreference, writeSettingsGroupOpenPreference } from '../../utils/settingsGroupPreferences';

export const SETTINGS_CARD_CLASS = 'rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2.5 text-xs leading-relaxed text-neutral-400';

const CHECKBOX_CLASS = 'mt-0.5 h-4 w-4 flex-shrink-0 rounded border-neutral-600 bg-neutral-950 disabled:cursor-not-allowed';

interface SettingsCardProps {
  children: ReactNode;
  className?: string;
  searchUnit?: boolean;
}

export function SettingsCard({ children, className = '', searchUnit = true }: SettingsCardProps) {
  return (
    <div data-settings-search-unit={searchUnit ? '' : undefined} className={`${SETTINGS_CARD_CLASS} ${className}`.trim()}>
      {children}
    </div>
  );
}

interface SettingsGroupProps {
  label: string;
  description?: string;
  children: ReactNode;
  className?: string;
  first?: boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  forceOpen?: boolean;
  persistenceKey?: string;
}

export function SettingsGroup({
  label,
  description,
  children,
  className = '',
  first = false,
  collapsible = false,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  forceOpen = false,
  persistenceKey,
}: SettingsGroupProps) {
  const contentId = useId();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(() => (
    (persistenceKey ? readSettingsGroupOpenPreference(persistenceKey) : undefined) ?? defaultOpen
  ));
  const open = controlledOpen ?? uncontrolledOpen;
  const expanded = forceOpen || open;
  const showToggle = collapsible && !forceOpen;

  const toggle = () => {
    if (!showToggle) return;
    const next = !open;
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
      if (persistenceKey) writeSettingsGroupOpenPreference(persistenceKey, next);
    }
    onOpenChange?.(next);
  };

  return (
    <section className={`${first ? '' : 'border-t border-neutral-800 pt-4'} ${className}`.trim()}>
      {showToggle ? (
        <h4 data-settings-group-label className="text-xs font-semibold uppercase tracking-wide text-neutral-400">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={toggle}
            className="flex w-full items-center justify-between gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50"
          >
            <span>{label}</span>
            <ChevronDown className={`h-3.5 w-3.5 flex-shrink-0 transition-transform ${expanded ? '' : '-rotate-90'}`} aria-hidden="true" />
          </button>
        </h4>
      ) : (
        <h4 data-settings-group-label className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{label}</h4>
      )}
      {description && (
        <p className="mb-3 mt-1 text-xs leading-relaxed text-neutral-400">{description}</p>
      )}
      <div id={contentId} hidden={!expanded} className={`${description ? '' : 'mt-2 '}space-y-2`}>{children}</div>
    </section>
  );
}

interface SettingsToggleCardProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  accent?: 'cyan' | 'rose';
  searchUnit?: boolean;
  className?: string;
  action?: ReactNode;
  children?: ReactNode;
}

export function SettingsToggleCard({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  accent = 'cyan',
  searchUnit = true,
  className = '',
  action,
  children,
}: SettingsToggleCardProps) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <SettingsCard searchUnit={searchUnit} className={className}>
      <div className="flex items-start justify-between gap-3">
        <label className={`flex min-w-0 flex-1 items-start gap-2.5 ${disabled ? '' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={event => onChange(event.target.checked)}
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            className={`${CHECKBOX_CLASS} ${accent === 'rose' ? 'accent-rose-500 focus:ring-rose-400' : 'accent-cyan-400 focus:ring-cyan-400'}`}
          />
          <span className="min-w-0">
            <span id={titleId} className="block text-[13px] font-medium text-neutral-200">{label}</span>
            <span id={descriptionId} className="mt-1 block">{description}</span>
          </span>
        </label>
        {action}
      </div>
      {children}
    </SettingsCard>
  );
}

interface SettingsMessageProps {
  children: ReactNode;
  tone?: 'muted' | 'error' | 'success';
  role?: 'alert' | 'status';
  className?: string;
}

export function SettingsMessage({ children, tone = 'muted', role, className = '' }: SettingsMessageProps) {
  const toneClass = tone === 'error' ? 'text-rose-300' : tone === 'success' ? 'text-emerald-300' : 'text-neutral-400';
  const resolvedRole = role ?? (tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined);
  return <p role={resolvedRole} className={`mt-1 pl-6 text-[11px] ${toneClass} ${className}`.trim()}>{children}</p>;
}

export interface SettingsChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  preview?: ReactNode;
  extra?: ReactNode;
}

interface SettingsChoiceGridProps<T extends string> {
  name: string;
  legend: string;
  value: T;
  onChange: (value: T) => void;
  onPreview?: (target: HTMLElement) => void;
  options: Array<SettingsChoiceOption<T>>;
  columns?: string;
  searchUnit?: boolean;
}

export function SettingsChoiceGrid<T extends string>({
  name,
  legend,
  value,
  onChange,
  onPreview,
  options,
  columns = 'grid-cols-1 sm:grid-cols-3',
  searchUnit = false,
}: SettingsChoiceGridProps<T>) {
  return (
    <fieldset data-settings-search-unit={searchUnit ? '' : undefined} className={`grid gap-2 ${columns}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map(option => {
        const selected = value === option.value;
        return (
          <label
            key={option.value}
            className={`relative flex min-w-0 cursor-pointer flex-col rounded-md border px-3 py-2.5 text-left transition-colors focus-within:ring-2 focus-within:ring-cyan-500/50 ${
              selected
                ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100'
                : 'border-neutral-700 bg-neutral-900/60 text-neutral-300 hover:border-neutral-600 hover:bg-neutral-800/70'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={(event) => {
                onPreview?.(event.currentTarget);
                onChange(option.value);
              }}
              className="sr-only"
            />
            {option.preview}
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              {selected && <Check className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />}
              <span>{option.label}</span>
            </span>
            {option.description && (
              <span className={`mt-1 block text-[11px] leading-relaxed ${selected ? 'text-cyan-100/80' : 'text-neutral-400'}`}>
                {option.description}
              </span>
            )}
            {option.extra}
          </label>
        );
      })}
    </fieldset>
  );
}

interface SettingsPillOption<T extends string> {
  value: T;
  label: string;
}

interface SettingsPillGroupProps<T extends string> {
  name: string;
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<SettingsPillOption<T>>;
  variant?: 'pills' | 'segmented';
  className?: string;
}

export function SettingsPillGroup<T extends string>({
  name,
  legend,
  value,
  onChange,
  options,
  variant = 'pills',
  className = '',
}: SettingsPillGroupProps<T>) {
  const groupClass = variant === 'segmented'
    ? `inline-flex max-w-full flex-wrap rounded-lg border border-neutral-700 bg-neutral-950/60 p-1 ${className}`.trim()
    : `flex flex-wrap gap-1.5 ${className}`.trim();
  return (
    <fieldset className={groupClass}>
      <legend className="sr-only">{legend}</legend>
      {options.map(option => {
        const selected = value === option.value;
        const labelClass = variant === 'segmented'
          ? `inline-flex cursor-pointer items-center rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-within:ring-2 focus-within:ring-cyan-500/50 ${
            selected ? 'bg-cyan-950 text-cyan-200' : 'text-neutral-400 hover:text-neutral-100'
          }`
          : `inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors focus-within:ring-2 focus-within:ring-cyan-500/50 ${
            selected
              ? 'border-cyan-700 bg-cyan-950/45 text-cyan-100'
              : 'border-neutral-700 bg-neutral-900/60 text-neutral-300 hover:border-neutral-600'
          }`;
        return (
          <label key={option.value} className={labelClass}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <span>{option.label}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
