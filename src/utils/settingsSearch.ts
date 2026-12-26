/** Normalizes settings copy and queries for accent-insensitive substring search. */
export function normalizeSettingsSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    // Keep chord punctuation such as Win+E and Ctrl+F attached to its words,
    // otherwise the single-letter half becomes a token that matches everything.
    .replace(/\s*\+\s*/g, '+')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

export function settingsSearchTokens(query: string): string[] {
  return normalizeSettingsSearch(query).split(' ').filter(Boolean);
}

export function matchesSettingsSearch(corpus: string, tokens: string[]): boolean {
  return tokens.length > 0 && tokens.every(token => corpus.includes(token));
}

/**
 * Filters nested settings search units down to their leaves. A group wrapper
 * also carries the data attribute so a search can target it, but only the
 * individual setting cards should decide visibility and the result count.
 */
export function leafSearchUnits<T extends { contains: (other: T) => boolean }>(units: T[]): T[] {
  return units.filter(unit => !units.some(other => other !== unit && unit.contains(other)));
}
