// 28/12 Kouider : « oui, mais uniquement si ça casse rien et que Dzaryx se rappelle de tout comme avant ».
// Journal technique `job_runs` (nom de tâche + heure, rien d'autre) : +7 000 lignes par jour, jamais vidé.
// On ne lit jamais que le DERNIER passage d'une tâche → on retire les passages de plus de 30 jours, et une tâche
// qui n'a pas tourné depuis (saisonnière, annuelle) garde tout son historique. Aucune autre table n'est touchée.
import { supabase } from './supabase.js';

export const KEEP_DAYS = 30;
const DAY = 86_400_000;

/** Limite d'effacement d'une tâche, ou null si on ne touche à rien : son dernier passage doit être plus récent que la limite. */
export function cutoff(lastRun: string | null | undefined, now = Date.now()): string | null {
  const t = Date.parse(lastRun ?? ''), lim = now - KEEP_DAYS * DAY;
  return Number.isFinite(t) && t > lim ? new Date(lim).toISOString() : null;
}

export async function pruneJobRuns(jobs: string[], dry = false): Promise<{ removed: number; errors: number }> {
  let removed = 0, errors = 0;
  const todo = [...new Set(jobs)];
  const clean = async (job: string): Promise<void> => {
    const one = async (asc: boolean) => supabase.from('job_runs').select('started_at').eq('job', job).order('started_at', { ascending: asc }).limit(1);
    const last = await one(false), first = await one(true);
    if (last.error || first.error) { errors++; return; }
    const lim = cutoff((last.data?.[0] as { started_at?: string } | undefined)?.started_at), from = (first.data?.[0] as { started_at?: string } | undefined)?.started_at;
    if (!lim || !from || Date.parse(from) >= Date.parse(lim)) return;
    // par tranches de 5 jours : une seule grosse suppression dépasserait le délai de la base
    for (let a = Date.parse(from); a < Date.parse(lim); a += 5 * DAY) {
      const b = new Date(Math.min(a + 5 * DAY, Date.parse(lim))).toISOString();
      const q = dry ? supabase.from('job_runs').select('*', { count: 'exact', head: true }) : supabase.from('job_runs').delete({ count: 'exact' });
      const r = await q.eq('job', job).lt('started_at', b).gte('started_at', new Date(a).toISOString());
      if (r.error) { errors++; break; }
      removed += r.count ?? 0;
    }
  };
  await Promise.all(Array.from({ length: 4 }, async () => { for (let j = todo.shift(); j; j = todo.shift()) await clean(j); }));
  return { removed, errors };
}
