import { useEffect, useRef } from 'react';
import { isQuiet, runFirst, runQuiet } from '../../services/instant.ts';

export { isQuiet };
/** Première lecture d'une page : la copie du jour s'affiche tout de suite, le serveur est lu en même temps (services/instant.ts). */
export const firstLoad = runFirst;
const busy = (): boolean => !!document.querySelector('.dz-sheet') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');

/** Le serveur a répondu autre chose que la copie affichée → la page se remet à jour, sans écran d'attente. Feuille ou champ ouvert : on attend. */
export function useFresh(load: () => unknown): void {
  const fn = useRef(load); fn.current = load;
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const go = () => { t = null; if (busy()) { t = setTimeout(go, 1500); return; } runQuiet(fn.current); };
    const on = () => { if (t) clearTimeout(t); t = setTimeout(go, 60); };
    window.addEventListener('dz:fresh', on);
    return () => { window.removeEventListener('dz:fresh', on); if (t) clearTimeout(t); };
  }, []);
}

/** 26/12 (Kouider : « quand on modifie un truc, que ça modifie vraiment tout ») : la page se remet à jour toute seule quand on revient
 *  dans l'app (ex. après avoir demandé un changement à Dzaryx sur Telegram). Jamais pendant qu'une feuille ou un champ est ouvert. */
export function useLive(load: () => unknown, minAway = 8_000): void {
  const fn = useRef(load); fn.current = load;
  useFresh(load);
  useEffect(() => {
    let left = 0;
    const back = () => {
      if (document.visibilityState === 'hidden') { left = Date.now(); return; }
      if (!left || Date.now() - left < minAway) return;
      left = 0;
      if (busy()) return;
      runQuiet(fn.current);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [minAway]);
}
