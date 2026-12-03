import en from './en.json';
import es from './es.json';
import de from './de.json';
import fr from './fr.json';
import it from './it.json';
import pt from './pt.json';

/**
 * One catalog per shipped language, loaded from `src/locales/<code>.json`.
 *
 * `en.json` is the key reference: typing `es` against it turns a missing or
 * extra key into a `tsc` error, so a shipped locale can never fall back to
 * English silently. Adding a language means adding a `languages.json` entry, a
 * catalog with the same keys and one line here.
 */
const esCatalog: typeof en = es;
const deCatalog: typeof en = de;
const frCatalog: typeof en = fr;
const itCatalog: typeof en = it;
const ptCatalog: typeof en = pt;

export const translations = {
  es: esCatalog,
  de: deCatalog,
  fr: frCatalog,
  it: itCatalog,
  pt: ptCatalog,
  en,
};

export type Language = keyof typeof translations;
