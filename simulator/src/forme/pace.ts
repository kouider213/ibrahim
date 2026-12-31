// 01/01 — PENDANT la séance : à quelle heure il finit vraiment, quoi raccourcir s'il est en retard, et repousser un exercice si la machine est prise.
// Pur (testé par pace.test.ts). Même calcul que le coach : une série = 0,9 min + son repos.
export interface PaceEx { id: string; name: string; muscle: string; sets: number; reps: string; rest: number; optional?: boolean }
export interface PaceRow { done: boolean; t: string; at?: number; reps?: string }
type Rows = Record<string, PaceRow[]>; type Links = Record<string, boolean>;
export interface Cut { id: string; name: string; from: number; to: number }   // to 0 = retiré
const cardio = (e: PaceEx) => e.muscle === 'cardio' || e.id.startsWith('warmup_');
const work = (r: PaceRow[] | undefined) => (r ?? []).filter(x => x.t !== 'w');
/** Minutes d'une série ; le 1er d'un enchaînement n'a pas de repos. */
const setMin = (e: PaceEx, ss: Links) => 0.9 + (ss[e.id] ? 0 : e.rest / 60);
const left = (e: PaceEx, rows: Rows) => work(rows[e.id]).filter(x => !x.done).length;
const exLeft = (e: PaceEx, rows: Rows, ss: Links, f: number) => cardio(e) ? (left(e, rows) ? Number(rows[e.id]?.[0]?.reps) || 0 : 0) : left(e, rows) * setMin(e, ss) * f;

/** Son rythme réel comparé au calcul : 1 = pareil, 1,3 = 30 % plus lent. Il faut 5 séries faites ; une longue coupure (> 12 min) ne compte pas. */
export function paceFactor(exs: PaceEx[], rows: Rows, ss: Links): number {
  const done = exs.filter(e => !cardio(e)).flatMap(e => work(rows[e.id]).filter(r => r.done && r.at).map(r => ({ at: r.at!, m: setMin(e, ss) }))).sort((a, b) => a.at - b.at);
  if (done.length < 5) return 1;
  let real = 0, plan = 0;
  for (let k = 1; k < done.length; k++) { const gap = (done[k]!.at - done[k - 1]!.at) / 60_000; if (gap > 12) continue; real += gap; plan += done[k - 1]!.m; }
  return plan > 0 ? Math.min(1.6, Math.max(0.8, real / plan)) : 1;
}
/** Minutes qu'il reste (exercices « en plus » non commencés exclus : il choisit). */
export function minutesLeft(exs: PaceEx[], rows: Rows, ss: Links, f = paceFactor(exs, rows, ss)): number {
  return exs.reduce((t, e) => t + (e.optional && !work(rows[e.id]).some(r => r.done) ? 0 : exLeft(e, rows, ss, f)), 0);
}
/** Heure à laquelle il doit avoir fini : fin du créneau si on est dedans, sinon début + durée prévue. */
export function deadline(s: { end?: string; minutes?: number }, start: number): number | null {
  const end = Date.parse(s.end ?? '');
  if (end > start + 10 * 60_000 && end - start < 3 * 3600_000) return end;
  return s.minutes ? start + s.minutes * 60_000 : null;
}
/** Exercices groupés : un enchaînement de deux reste ensemble. */
export function groups<E extends { id: string }>(exs: E[], ss: Links): E[][] {
  const out: E[][] = [];
  exs.forEach((e, k) => { if (k && ss[exs[k - 1]!.id]) out[out.length - 1]!.push(e); else out.push([e]); });
  return out;
}
/** Quoi couper pour gagner `over` minutes : d'abord 2 séries au lieu de 3 en partant de la fin, puis des exercices entiers.
 *  Jamais l'exercice en cours, ni un exercice commencé, ni les 3 premiers (ses zones prioritaires). */
export function shortenPlan(exs: PaceEx[], rows: Rows, ss: Links, current: string, over: number): { cuts: Cut[]; saved: number } {
  const f = paceFactor(exs, rows, ss), main = exs.filter(e => !cardio(e)), keep = new Set(main.slice(0, 3).map(e => e.id));
  const free = groups(exs, ss).filter(g => g.every(e => !cardio(e) && !e.optional && !keep.has(e.id) && e.id !== current && !(rows[e.id] ?? []).some(r => r.done))).reverse();
  const cuts = new Map<string, Cut>(); let saved = 0;
  for (const g of free) {
    if (saved >= over) break;
    for (const e of g) { const n = left(e, rows); if (n > 2) { cuts.set(e.id, { id: e.id, name: e.name, from: n, to: 2 }); saved += (n - 2) * setMin(e, ss) * f; } }
  }
  for (const g of free) {
    if (saved >= over) break;
    for (const e of g) { const n = left(e, rows), now = cuts.get(e.id)?.to ?? n; if (!n) continue; cuts.set(e.id, { id: e.id, name: e.name, from: n, to: 0 }); saved += now * setMin(e, ss) * f; }
  }
  return { cuts: exs.filter(e => cuts.has(e.id)).map(e => cuts.get(e.id)!), saved };
}
/** Machine prise : l'exercice (avec celui auquel il est enchaîné) passe après le suivant. null = rien après. */
export function postpone<E extends PaceEx>(exs: E[], ss: Links, id: string): E[] | null {
  const g = groups(exs, ss), k = g.findIndex(x => x.some(e => e.id === id));
  if (k < 0 || !g[k + 1] || g[k]!.some(cardio) || g[k + 1]!.some(cardio)) return null;
  [g[k], g[k + 1]] = [g[k + 1]!, g[k]!];
  return g.flat();
}
