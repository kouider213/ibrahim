import { useEffect, useRef } from 'react';

let silent = false;
/** Vrai pendant un rechargement automatique : la page garde son contenu au lieu de remettre l'écran d'attente. */
export const isQuiet = (): boolean => silent;

/** 26/12 (Kouider : « quand on modifie un truc, que ça modifie vraiment tout ») : la page se remet à jour toute seule quand on revient
 *  dans l'app (ex. après avoir demandé un changement à Dzaryx sur Telegram). Jamais pendant qu'une feuille ou un champ est ouvert. */
export function useLive(load: () => unknown, minAway = 8_000): void {
  const fn = useRef(load); fn.current = load;
  useEffect(() => {
    let left = 0;
    const back = () => {
      if (document.visibilityState === 'hidden') { left = Date.now(); return; }
      if (!left || Date.now() - left < minAway) return;
      left = 0;
      if (document.querySelector('.dz-sheet') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;
      silent = true; try { void fn.current(); } finally { silent = false; }
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [minAway]);
}
