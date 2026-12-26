/** 26/12 : ouverture immédiate. Une page déjà ouverte aujourd'hui montre sa dernière copie tout de suite, pendant que le serveur
 *  est lu une seule fois derrière ; si la réponse est différente, la page se remet à jour toute seule (événement dz:fresh, ui/live.ts).
 *  Jamais une copie d'hier, jamais une copie d'avant une modification, jamais pour l'associé (ses accès peuvent être fermés). */
import { ymdBxl } from './today.ts';

const WRITE_KEY = 'dz:lastwrite';
let quiet = false, first = false, lastWrite = (() => { try { return Number(localStorage.getItem(WRITE_KEY)) || 0; } catch { return 0; } })();
/** Vrai pendant un rechargement automatique : la page garde son contenu au lieu de remettre l'écran d'attente. */
export const isQuiet = (): boolean => quiet;
export function runQuiet(load: () => unknown): void { quiet = true; try { void load(); } finally { quiet = false; } }
export function runFirst(load: () => unknown): void { first = true; try { void load(); } finally { first = false; } }
/** Envois qui ne changent aucune donnée (« y a-t-il un appel ? », un calcul, un brouillon, l'ordinateur) : ils ne périment pas les copies.
 *  Sans cette liste, la question sur les appels, posée à chaque ouverture, jetait toutes les copies. */
const ASKS = /^\/api\/(call\/|phonecam\/|nexus\/|push-token|demandes\/(wa|tt)-draft|importation\/calc|gestion\/(simuler|message)|whatsapp\/draft|jarvis\/(hud|copilot|live)\b|studio\/ai-edit\/estimate)/;
/** Une modification part (ou vient d'aboutir) : les copies d'avant ne servent plus, même après avoir fermé l'app. */
export function noteWrite(path: string): void {
  if (ASKS.test(path)) return;
  lastWrite = Date.now();
  try { localStorage.setItem(WRITE_KEY, String(lastWrite)); } catch { /* privé */ }
}

const inflight = new Map<string, Promise<unknown>>(), asked = new Map<string, number>();   // asked : heure de la question (une réponse demandée avant une modification est déjà périmée)
export interface Copy<T> { data: T; t: number }

/** Appelé en premier par apiFetch pour une lecture. `null` = lecture normale. */
export function instantRead<T>(path: string, copy: () => Copy<T> | null, net: () => Promise<T>, forget: () => void): Promise<T> | null {
  if (quiet) {   // rechargement juste après une réponse : on reprend cette réponse, sans relire le serveur
    if ((asked.get(path) ?? 0) <= lastWrite) return null;
    const p = inflight.get(path);
    if (p) return p as Promise<T>;
    const c = copy();
    return c && Date.now() - c.t < 3_000 ? Promise.resolve(c.data) : null;
  }
  if (!first) return null;
  const c = copy();
  if (!c || c.t <= lastWrite || ymdBxl(c.t) !== ymdBxl()) return null;
  const old = JSON.stringify(c.data);
  const fresh = () => { try { window.dispatchEvent(new CustomEvent('dz:fresh', { detail: path })); } catch { /* SSR */ } };
  const p = inflight.get(path) ?? net();
  if (!inflight.has(path)) {
    inflight.set(path, p); asked.set(path, Date.now());
    p.then(d => { inflight.delete(path); if (JSON.stringify(d) !== old) fresh(); },
      (e: unknown) => { inflight.delete(path); if (/API 40[13]/.test(String((e as Error)?.message ?? e))) { forget(); try { window.dispatchEvent(new CustomEvent('dz:denied')); } catch { /* SSR */ } } });   // accès refusé : la page repart de zéro, rien d'ancien ne reste
  }
  return Promise.resolve(c.data);
}
