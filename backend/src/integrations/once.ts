import { kvGet, kvSet } from './app-store.js';

/** 20/12 : réseau coupé entre l'enregistrement et la réponse → le téléphone renvoie la même chose. Une clé = une seule écriture ;
 *  le 2e envoi (même en même temps) reçoit le résultat du premier. */
const busy = new Map<string, Promise<void>>();
export async function once<T extends object>(key: string, fn: () => Promise<T>, ttlS = 7 * 86_400): Promise<{ r: T; dup: boolean }> {
  const before = busy.get(key);
  let free = (): void => {};
  const mine = new Promise<void>(res => { free = res; });
  busy.set(key, mine);
  try {
    if (before) await before;
    const was = await kvGet(`once:${key}`);
    if (was) return { r: JSON.parse(was) as T, dup: true };
    const r = await fn();
    await kvSet(`once:${key}`, JSON.stringify(r), ttlS).catch(e => console.error('[once]', key, e instanceof Error ? e.message : e));
    return { r, dup: false };
  } finally { free(); if (busy.get(key) === mine) busy.delete(key); }
}
/** Numéro d'envoi donné par l'app (null si absent ou bizarre : on enregistre comme avant). */
export const sidOf = (v: unknown): string | null => (typeof v === 'string' && /^[\w-]{6,40}$/.test(v) ? v : null);
