// 01/12 : à 16h il a reçu DEUX rappels d'eau en même temps (pause dos + Liberté), 14 min après avoir dit « j'ai déjà bu 1,5 L ».
// Garde commun à tous les rappels d'eau (life-plus 11h30/15h30, Liberté 10h/13h/16h, pause dos).
import { kvGet, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';

const NUDGE_K = 'water:nudge', LOG_K = 'water:lastlog';

/** Litres bus aujourd'hui + objectif (FORME). */
export async function waterToday(): Promise<{ l: number; goal: number }> {
  const f = await import('./forme.js');
  const day = (await f.readDays('kouider').catch(() => ({} as Record<string, { water?: number }>)))[localNow().date];
  const prof = await f.getFormeProfile('kouider').catch(() => null);
  return { l: (day?.water ?? 0) * 0.25, goal: (prof?.waterGoal ?? 8) * 0.25 };
}

/** true = on peut lui envoyer un rappel d'eau maintenant. Pose le verrou (1 rappel max par heure, tous envoyeurs confondus). */
export async function waterNudgeOk(): Promise<boolean> {
  const now = Date.now();
  if (now - Number((await kvGet(NUDGE_K).catch(() => null)) ?? 0) < 60 * 60_000) return false;
  if (now - Number((await kvGet(LOG_K).catch(() => null)) ?? 0) < 60 * 60_000) return false;
  const w = await waterToday().catch(() => null);
  if (w && w.l >= w.goal) return false;
  await kvSet(NUDGE_K, String(now), 86_400).catch(() => {});
  return true;
}

/** Il vient de noter de l'eau. */
export async function waterLogged(): Promise<void> { await kvSet(LOG_K, String(Date.now()), 86_400).catch(() => {}); }
