// 21/12 (coupure de 5 min à 14h44) : une tâche qui ne passe qu'une fois par jour et tombe pendant une coupure de la base était perdue
// jusqu'au lendemain. Elle est refaite toute seule au retour de la base (2 h max, une seule fois).
// Jamais refaites : celles qui écrivent à des clients / prospects ou publient, et celles qui ont déjà écrit à Kouider avant de tomber.
import { spokeSince } from '../integrations/bg-context.js';

const OUTWARD = /^(prospect|client|relance|review|commercial|visibility|priority|pub-|tt-|flash|fik-google|nego)|call/;
const MAX_AGE_MS = 2 * 3600_000;
interface Missed { name: string; slot: string; at: number }
let missed: Missed[] = [];
let busy = false;

/** true = gardée, elle sera refaite. false = à signaler à Kouider. */
export function keepMissed(name: string, slot: string, startedAt: number, now = Date.now()): boolean {
  if (OUTWARD.test(name) || slot.endsWith(':base') || spokeSince(name, startedAt)) return false;
  if (!missed.some(m => m.name === name)) missed.push({ name, slot, at: now });
  return true;
}

/** Toutes les minutes : base revenue → les tâches gardées sont refaites l'une après l'autre. */
export async function replayMissed(alive: () => Promise<boolean>, run: (name: string, slot: string) => Promise<void>, now = Date.now()): Promise<string[]> {
  if (busy || !missed.length || !(await alive())) return [];
  busy = true;
  const list = missed; missed = [];
  const done: string[] = [];
  try {
    for (const m of list) {
      if (now - m.at > MAX_AGE_MS) { console.warn(`[db-missed] ${m.name} : trop tard, laissée pour demain`); continue; }
      console.warn(`[db-missed] base revenue → ${m.name} refaite`);
      await run(m.name, `${m.slot}:base`); done.push(m.name);
    }
  } finally { busy = false; }
  return done;
}
