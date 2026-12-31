// 20/12/2026 — MODE ALGÉRIE (Kouider : « quand j'arrive il passe en mode Algérie, tout ce qui est Belgique reste pour la Belgique,
// il me propose des partenaires avec un vrai potentiel et des trucs qui font avancer FIK, et je peux le mettre en on et off »).
// L'état reste dans `mode:oran` (déjà lu partout par oranActive). Ici : les réglages, l'interrupteur et ce qui s'arrête côté Belgique.
// Rien n'est supprimé : réveil, séances et travail belges reprennent tout seuls au retour.
import { kvJson, kvPut } from './ai-util.js';
import { localNow, setLocalTz } from './morning-routine.js';

const ON = 'mode:oran', CFG = 'algerie:cfg';
/** by : 'gps' = allumé en arrivant, 'main' = allumé par lui (même depuis la Belgique, pour préparer). seen = déjà vu en Algérie depuis l'allumage. */
export interface AlgState { since: number; by?: 'gps' | 'main'; seen?: boolean }
/** offStay : éteint à la main pendant ce séjour → ne se rallume pas tout seul avant le prochain voyage. */
export interface AlgCfg { auto: boolean; partners: boolean; ideas: boolean; offStay?: boolean }
export const algCfg = async (): Promise<AlgCfg> => ({ auto: true, partners: true, ideas: true, ...(await kvJson<Partial<AlgCfg>>(CFG, {})) });
export const algState = (): Promise<AlgState | null> => kvJson<AlgState | null>(ON, null);
const applyTz = (on: boolean) => setLocalTz(on ? 'Africa/Algiers' : 'Europe/Brussels');
/** Au démarrage du serveur : l'heure de Kouider = celle de l'endroit où il est (l'été, Oran a 1 h de moins que Bruxelles). */
export async function initAlgeria(): Promise<void> { applyTz(!!(await algState())); }

/** Décision pure (testée) : que faire quand une position GPS arrive ? */
export function gpsStep(here: boolean, s: AlgState | null, c: AlgCfg, at: number): 'on' | 'off' | 'seen' | 'reset' | null {
  if (here) return s ? (s.seen === false ? 'seen' : null) : c.auto && !c.offStay ? 'on' : null;
  if (c.offStay) return 'reset';
  return s && s.seen !== false && at - s.since > 3600_000 ? 'off' : null;   // allumé depuis la Belgique pour préparer : reste allumé jusqu'au voyage
}
/** Telegram en direct et l'app peuvent envoyer la position en même temps : une à la fois, sinon deux messages de bienvenue. */
let turn: Promise<unknown> = Promise.resolve();
export function algeriaGps(here: boolean, at: number): Promise<'on' | 'off' | null> { const r = turn.then(() => gps(here, at)); turn = r.catch(() => null); return r; }
async function gps(here: boolean, at: number): Promise<'on' | 'off' | null> {
  const s = await algState(), c = await algCfg(), step = gpsStep(here, s, c, at);
  if (step === 'on') { await kvPut(ON, { since: at, by: 'gps', seen: true } satisfies AlgState); applyTz(true); return 'on'; }
  if (step === 'off') { await kvPut(ON, null); applyTz(false); return 'off'; }
  if (step === 'seen') await kvPut(ON, { ...s!, seen: true });
  if (step === 'reset') await kvPut(CFG, { ...c, offStay: false });
  return null;
}

/** Interrupteur à la main. */
export async function setAlgeria(on: boolean, inDz: boolean): Promise<void> {
  const c = await algCfg();
  await kvPut(ON, on ? { since: Date.now(), by: 'main', seen: inDz } satisfies AlgState : null);
  await kvPut(CFG, { ...c, offStay: !on && inDz });
  applyTz(on);
}
export async function setAlgOption(k: 'auto' | 'partners' | 'ideas', v: boolean): Promise<void> { await kvPut(CFG, { ...(await algCfg()), [k]: v }); }

/** Est-il vraiment en Algérie d'après son téléphone (position de moins de 12 h) ? null = on ne sait pas. */
export async function inAlgeriaNow(): Promise<{ here: boolean; lat: number; lng: number; city: string; at: number } | null> {
  const l = await import('./location.js').then(m => m.getLocation('kouider')).catch(() => null);
  if (!l || Date.now() - Date.parse(l.updated_at) > 12 * 3600_000) return null;
  return { here: l.lat >= 18 && l.lat <= 37.5 && l.lng >= -9 && l.lng <= 12, lat: l.lat, lng: l.lng, city: l.city ?? '', at: Date.parse(l.updated_at) };
}
/** Date de retour si un voyage est noté. */
export async function algReturn(date = localNow().date): Promise<string | null> {
  const { readTrips } = await import('./trips.js');
  return (await readTrips()).find(t => t.who === 'kouider' && t.pauseFrom && t.pauseTo && t.pauseFrom <= date && date <= t.pauseTo)?.pauseTo
    ?? await import('./depart.js').then(async D => { const d = await D.getDepart(); return D.goneOn(d, date) ? d!.back : null; }).catch(() => null);
}
/** Ce jour-là, est-il en mode Algérie (donc ni travail, ni réveil, ni salle belges) ? Sans date de retour connue : aujourd'hui et demain seulement. */
export async function algeriaCovers(date: string): Promise<boolean> {
  if (!(await algState())) return false;
  const today = localNow().date;
  if (date < today) return false;
  const back = await algReturn(today).catch(() => null);
  return back ? date <= back : Date.parse(date) - Date.parse(today) <= 86_400_000;
}
/** Événements de sa vie en Belgique écrits dans l'agenda : cachés de « Aujourd'hui » tant qu'il est là-bas, jamais supprimés. */
export const BELGIAN_EVENT = /\b(travail|librairie|basic[- ]?fit|salle de sport|s[ée]ance|r[ée]veil|avant le travail|trajet|poubelles?|colruyt|lidl|aldi|delhaize)\b/i;
