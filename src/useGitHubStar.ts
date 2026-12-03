import { useState } from 'react';

export const githubStarLabels = {
  es: { idle: 'Dar una estrella en GitHub', busy: 'Enviando estrella…', starred: 'Estrella añadida, gracias', opened: 'Completa la estrella en GitHub', error: 'No se pudo abrir GitHub. Reintentar' },
  en: { idle: 'Star on GitHub', busy: 'Starring…', starred: 'Starred, thank you', opened: 'Complete your star on GitHub', error: 'Could not open GitHub. Retry' },
  de: { idle: 'Auf GitHub mit Stern versehen', busy: 'Stern wird gesetzt…', starred: 'Mit Stern versehen, danke', opened: 'Stern auf GitHub abschließen', error: 'GitHub konnte nicht geöffnet werden. Erneut versuchen' },
};
type StarState = keyof typeof githubStarLabels.en;

export function useGitHubStar(request: () => Promise<string>, language: string) {
  const [state, setState] = useState<StarState>('idle');
  const giveStar = async () => {
    if (state === 'busy') return;
    setState('busy');
    try { setState(await request() === 'starred' ? 'starred' : 'opened'); }
    catch (error) { console.error(error); setState('error'); }
  };
  return { giveStar, starState: state, starLabel: (githubStarLabels as Record<string, typeof githubStarLabels.en>)[language]?.[state] ?? githubStarLabels.en[state] };
}
