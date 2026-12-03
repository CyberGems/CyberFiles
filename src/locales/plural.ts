import { intlLocale } from './languages';

const rulesByLocale = new Map<string, Intl.PluralRules>();

function rulesFor(language: string): Intl.PluralRules {
  const locale = intlLocale(language);
  let rules = rulesByLocale.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    rulesByLocale.set(locale, rules);
  }
  return rules;
}

/**
 * Pick the catalog form that matches the CLDR plural category of `count`, so the
 * selection follows the active language instead of a hard-coded `count === 1`.
 * The shipped catalogs provide the `one` and `other` forms.
 */
export function plural<T>(language: string, count: number, one: T, other: T): T {
  return rulesFor(language).select(count) === 'one' ? one : other;
}
