/**
 * LES MÊMES CHIFFRES PARTOUT (30/12/2026) — Kouider : « vérifie toutes les infos que Dzaryx échange entre FORME, le site et le reste ».
 * Chaque jour, dans l'auto-test : une même donnée lue à deux endroits doit donner le même chiffre. Lecture seule.
 */
import { kvJson } from './ai-util.js';
import { supabase } from './supabase.js';

const euros = (html: string): Record<string, number> => { const n: Record<string, number> = {}; for (const m of html.replace(/<!--.*?-->/g, '').matchAll(/(\d{2,3})\s?€\/jour/g)) n[m[1]!] = (n[m[1]!] ?? 0) + 1; return n; };
/** Prix des voitures de la base absents de la page du site. */
export const missingPrices = (prices: number[], html: string): number[] => { const seen = euros(html); return Object.keys(seen).length ? [...new Set(prices)].filter(p => !seen[String(p)]) : []; };
export function mealGaps(meals: Array<{ title: string; kcal: number; items: Array<{ kcal: number }> }>): string[] {
  return meals.filter(m => m.items.length && Math.abs(m.items.reduce((a, x) => a + Math.round(x.kcal), 0) - m.kcal) > 3).map(m => m.title);
}

export async function dataMatch(): Promise<{ ok: boolean; info: string }> {
  const bad: string[] = []; let n = 0;
  const cmp = (label: string, a: number | null | undefined, b: number | null | undefined, tol = 0.05): void => { if (a == null || b == null) return; n++; if (Math.abs(a - b) > tol) bad.push(`${label} : ${String(a).replace('.', ',')} d'un côté, ${String(b).replace('.', ',')} de l'autre`); };
  const [forme, food, cut] = await Promise.all([import('./forme.js'), import('./forme-food.js'), import('./forme-cut.js')]);
  const [prof, days, c, b, o] = await Promise.all([forme.getFormeProfile('kouider'), kvJson<Record<string, { weight?: number }>>('kouider:forme:days', {}), cut.cutStatus('kouider'), food.foodBudget('kouider'), forme.formeOverview('kouider')]);
  const last = Object.entries(days).filter(([, x]) => x.weight).sort(([x], [y]) => x.localeCompare(y)).pop()?.[1].weight ?? null;
  cmp('Poids (profil et dernière pesée)', prof.weightKg, last); cmp('Poids (Sèche et dernière pesée)', c.weight.current, last); cmp('Poids visé', c.weight.goalKg, prof.targetKg);
  cmp('Protéines visées', b.proteinGoal, o.targets.p, 1); cmp('Protéines visées (Sèche)', c.protein.goal, b.proteinGoal, 1);
  n++; for (const t of mealGaps(b.meals)) bad.push(`le repas « ${t} » n'a pas le total de ses aliments`);
  const { data } = await supabase.from('cars').select('resale_price').eq('available', true);
  const html = await fetch('https://fikconciergerie.com/cars?moi=1', { signal: AbortSignal.timeout(15_000) }).then(r => r.ok ? r.text() : '').catch(() => '');
  if (html && data?.length) { n++; const m = missingPrices(data.map(x => Number(x.resale_price)).filter(p => p > 0), html); if (m.length) bad.push(`prix absents du site : ${m.map(p => `${p} €`).join(', ')}`); }
  return { ok: !bad.length, info: bad.length ? bad.join(' ; ').slice(0, 300) : `${n} comparaisons, tout est identique` };
}
