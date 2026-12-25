import { translations, type Language } from '../locales/translations';
import { htmlLang, resolveLanguage } from '../locales/languages';

/**
 * Applies the language to the document shell: `<html lang>` and the localized
 * page description. Called before the first React paint and whenever the
 * language changes so metadata never stays on the previous language.
 */
export function applyDocumentLanguage(
  value?: string | null,
  description?: string,
): void {
  const language = resolveLanguage(value) as Language;
  const t = translations[language];
  document.documentElement.lang = htmlLang(language);
  for (const selector of ['meta[name="description"]', 'meta[property="og:description"]']) {
    document.querySelector(selector)?.setAttribute('content', description ?? t.meta.description);
  }
}
