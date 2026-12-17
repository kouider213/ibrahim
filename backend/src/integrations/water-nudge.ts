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

/** Il a noté de l'eau dans les 7 derniers jours ? */
export async function usesWater(): Promise<boolean> {
  const days = await import('./forme.js').then(f => f.readDays('kouider')).catch(() => ({} as Record<string, { water?: number }>));
  const min = localNow(Date.now() - 7 * 86_400_000).date;
  return Object.entries(days).some(([d, v]) => d >= min && ((v as { water?: number }).water ?? 0) > 0);
}

/** true = on peut lui envoyer un rappel d'eau maintenant. Pose le verrou (1 rappel max par heure, tous envoyeurs confondus). */
export async function waterNudgeOk(): Promise<boolean> {
  const now = Date.now();
  if (now - Number((await kvGet(NUDGE_K).catch(() => null)) ?? 0) < 60 * 60_000) return false;
  if (now - Number((await kvGet(LOG_K).catch(() => null)) ?? 0) < 60 * 60_000) return false;
  // 17/12 : il n'a plus rien noté depuis le 02/12 et recevait quand même 2-3 rappels par jour → silence tant qu'il ne note pas d'eau.
  // Il note un verre (« j'ai bu 1 L ») → les rappels reviennent tout seuls pour 7 jours.
  if (!(await usesWater())) return false;
  const w = await waterToday().catch(() => null);
  if (w && w.l >= w.goal) return false;
  await kvSet(NUDGE_K, String(now), 86_400).catch(() => {});
  return true;
}

/** Il vient de noter de l'eau. */
export async function waterLogged(): Promise<void> { await kvSet(LOG_K, String(Date.now()), 86_400).catch(() => {}); }
