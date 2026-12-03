import registry from './languages.json';

/**
 * One entry per language the app actually ships. Adding a language means adding
 * an entry here and a catalog with the same keys; `scripts/sync-languages.mjs`
 * turns this list into the Rust artifact, so no runtime keeps a second copy.
 */
export interface LanguageEntry {
  code: string;
  nativeName: string;
  htmlLang: string;
  intlLocale: string;
  nsisLanguage: string;
}

interface LanguageRegistry {
  defaultLanguage: string;
  languages: LanguageEntry[];
}

const data: LanguageRegistry = registry;

export const LANGUAGES: readonly LanguageEntry[] = data.languages;

export const DEFAULT_LANGUAGE: string = data.defaultLanguage;

export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map(entry => entry.code);

/** Options for a language picker. The label is the native name, never translated. */
export const LANGUAGE_OPTIONS = LANGUAGES.map(entry => ({
  value: entry.code,
  label: entry.nativeName,
}));

/**
 * The part of a locale that names the language: `es-ES`, `es_MX` and `es` all
 * become `es`, and `pt-BR` becomes `pt` so it can be compared with a code.
 */
export function baseCode(value?: string | null): string {
  return (value ?? '').split(/[-_]/)[0].trim().toLowerCase();
}

/** Resolves any locale or language value to a shipped code, falling back to the default. */
export function resolveLanguage(value?: string | null): string {
  const base = baseCode(value);
  return LANGUAGE_CODES.includes(base) ? base : DEFAULT_LANGUAGE;
}

export function languageInfo(value?: string | null): LanguageEntry {
  const code = resolveLanguage(value);
  return LANGUAGES.find(entry => entry.code === code) ?? LANGUAGES[0];
}

/** Locale for `Intl` formatting. Portuguese is Brazilian, so it is `pt-BR`, not `pt`. */
export function intlLocale(value?: string | null): string {
  return languageInfo(value).intlLocale;
}

/** Value for `document.documentElement.lang`, which expects a full tag such as `pt-BR`. */
export function htmlLang(value?: string | null): string {
  return languageInfo(value).htmlLang;
}
