import { useState } from 'react';
import { translations, type Language } from './locales/translations';

/** The five states the star button cycles through. Keys live in the catalog. */
export type StarState = 'idle' | 'busy' | 'starred' | 'opened' | 'error';

/**
 * Star button. The labels come from the `githubStar` namespace of the shipped
 * catalogs, so every language the app ships carries them. They used to sit in a
 * local table with three languages (es, en, de), which left French, Italian and
 * Portuguese falling back to English.
 */
export function useGitHubStar(request: () => Promise<string>, language: string) {
  const [state, setState] = useState<StarState>('idle');
  const giveStar = async () => {
    if (state === 'busy') return;
    setState('busy');
    try {
      setState((await request()) === 'starred' ? 'starred' : 'opened');
    } catch (error) {
      console.error(error);
      setState('error');
    }
  };
  const t = translations[language as Language] ?? translations.en;
  return { giveStar, starState: state, starLabel: t.githubStar[state] };
}
