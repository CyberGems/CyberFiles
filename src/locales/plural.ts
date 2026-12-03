import { intlLocale } from './languages';

/**
 * Pick the catalog form that matches the CLDR plural category of `count`, so the
 * selection follows the active language instead of a hard-coded `count === 1`.
 * The shipped catalogs provide the `one` and `other` forms.
 */
export function plural<T>(language: string, count: number, one: T, other: T): T {
  return new Intl.PluralRules(intlLocale(language)).select(count) === 'one' ? one : other;
}
