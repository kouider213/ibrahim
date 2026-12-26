// LANGUES : calculs purs (répétition espacée, comparaison de prononciation, série). Aucun accès réseau, testé dans langues.test.ts.
import type { Card, Lang, Unit } from './langues-cours.js';
export interface Seen { b: number; due: string; n: number }                 // b = boîte 0-6, due = prochaine révision, n = nombre de passages
export interface Mistake { at: number; said: string; fix: string; fr: string; why: string }
export interface LangState { cards: Record<string, Seen>; days: Record<string, { n: number; fresh: number; talk: number }>; extra: Unit[]; mistakes: Mistake[]; mots?: Record<string, { ok: number; ko: number }>; scenes?: Record<string, number> }
export type Grade = 'again' | 'ok' | 'easy';
export const STEPS = [1, 2, 4, 8, 16, 35, 70];                              // jours avant la prochaine révision, par boîte
export const NEW_PER_DAY = 8, MAX_DUE = 25, KNOWN_BOX = 3;
export const emptyState = (): LangState => ({ cards: {}, days: {}, extra: [], mistakes: [] });
export const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function graded(prev: Seen | undefined, g: Grade, today: string): Seen {
  const b = g === 'again' ? 0 : Math.min(STEPS.length - 1, (prev ? prev.b + 1 : 0) + (g === 'easy' ? 1 : 0));
  return { b, due: plus(today, STEPS[b]!), n: (prev?.n ?? 0) + 1 };
}
/** Dans combien de jours la phrase revient, selon le bouton touché : affiché sous chaque bouton. */
export const nextIn = (prev: Seen | undefined): Record<Grade, number> => ({ again: STEPS[graded(prev, 'again', '2026-01-01').b]!, ok: STEPS[graded(prev, 'ok', '2026-01-01').b]!, easy: STEPS[graded(prev, 'easy', '2026-01-01').b]! });
/** Mots que le micro n'a pas reconnus. Ce n'est PAS une note d'accent : un mot compte seulement s'il rate souvent. */
export function noteWords(m: Record<string, { ok: number; ko: number }>, l: Array<{ w: string; ok: boolean }>): void {
  for (const x of l) { const k = x.w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); if (k.length < 3) continue; const v = (m[k] ??= { ok: 0, ko: 0 }); if (x.ok) v.ok++; else v.ko++; }
  const keys = Object.keys(m); if (keys.length > 400) for (const k of keys.sort((a, b) => m[a]!.ko - m[b]!.ko).slice(0, keys.length - 400)) delete m[k];
}
export function toughWords(m: Record<string, { ok: number; ko: number }> | undefined, units: Unit[], n = 8): Array<{ w: string; ko: number; card: Card }> {
  const cards = units.flatMap(u => u.cards), has = (t: string, w: string) => t.toLowerCase().split(/[^\p{L}\p{N}'’-]+/u).includes(w);
  return Object.entries(m ?? {}).filter(([, v]) => v.ko >= 2 && v.ko > v.ok).sort((a, b) => (b[1].ko - b[1].ok) - (a[1].ko - a[1].ok)).flatMap(([w, v]) => { const card = cards.find(c => has(c.t, w)); return card ? [{ w, ko: v.ko, card }] : []; }).slice(0, n);
}
export const dayOk = (d?: { n: number; talk: number }) => !!d && (d.n >= 5 || d.talk >= 3);
/** Jours d'affilée. Aujourd'hui pas encore fait = la série d'hier tient toujours. */
export function streak(days: LangState['days'], today: string): number {
  let d = dayOk(days[today]) ? today : plus(today, -1), n = 0;
  while (dayOk(days[d])) { n++; d = plus(d, -1); }
  return n;
}
export function session(units: Unit[], st: LangState, today: string): { due: Card[]; fresh: Card[] } {
  const all = units.flatMap(u => u.cards), fixes = new Set(units.filter(u => u.fixes).flatMap(u => u.cards.map(c => c.id)));
  const due = all.filter(c => st.cards[c.id] && st.cards[c.id]!.due <= today).sort((a, b) => st.cards[a.id]!.due.localeCompare(st.cards[b.id]!.due)).slice(0, MAX_DUE);
  // Beaucoup de retard → d'abord réviser, moins de nouveau (sinon la pile grossit et on abandonne)
  const room = Math.max(0, (due.length >= MAX_DUE ? 0 : due.length > 15 ? 4 : NEW_PER_DAY) - (st.days[today]?.fresh ?? 0));
  // Ses propres fautes d'abord (3 par jour au plus), puis la suite du cours
  const left = all.filter(c => !st.cards[c.id]), own = left.filter(c => fixes.has(c.id)).slice(0, 3);
  // Une révision sur trois (phrase déjà un peu connue) se fait à l'oreille : il comprend sans lire
  return { due: due.map(c => { const s = st.cards[c.id]!; return s.b >= 1 && s.n % 3 === 2 ? { ...c, ear: true } : c; }), fresh: [...own, ...left.filter(c => !fixes.has(c.id))].slice(0, room) };
}

// La transcription écrit souvent « 10 » quand il dit « ten » ou « diez » : même mot
const NUM: Record<string, string> = Object.fromEntries(['one uno un una', 'two dos', 'three tres', 'four cuatro', 'five cinco', 'six seis', 'seven siete', 'eight ocho', 'nine nueve', 'ten diez'].flatMap((l, i) => l.split(' ').map(w => [w, String(i + 1)])).concat([['twenty', '20'], ['treinta', '30'], ['thirty', '30']]));
const words = (t: string) => rawWords(t).map(w => NUM[w] ?? w);
const rawWords = (t: string) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
/** Ce qu'il devait dire contre ce que le micro a compris : mots reconnus, dans l'ordre. */
export function compareSpeech(target: string, heard: string): { score: number; words: Array<{ w: string; ok: boolean }> } {
  const shown = target.split(/\s+/).filter(w => words(w).length), A = shown.map(w => words(w).join('')), B = words(heard);
  const m = Array.from({ length: A.length + 1 }, () => new Array<number>(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) m[i]![j] = A[i] === B[j] ? m[i + 1]![j + 1]! + 1 : Math.max(m[i + 1]![j]!, m[i]![j + 1]!);
  const ok = new Set<number>();
  for (let i = 0, j = 0; i < A.length && j < B.length;) { if (A[i] === B[j]) { ok.add(i); i++; j++; } else if (m[i + 1]![j]! >= m[i]![j + 1]!) i++; else j++; }
  return { score: A.length ? Math.round(ok.size / A.length * 100) : 0, words: shown.map((w, i) => ({ w, ok: ok.has(i) })) };
}

/** Unité écrite par l'IA : gardée seulement si elle est complète, propre et sans doublon. */
export function cleanUnit(raw: unknown, lang: Lang, n: number, known: Set<string>): Unit | null {
  const r = raw as { title?: unknown; cards?: unknown } | null;
  if (!r || typeof r.title !== 'string' || !Array.isArray(r.cards)) return null;
  const seen = new Set(known), cards: Card[] = [];
  for (const c of r.cards as Array<Record<string, unknown>>) {
    const t = String(c?.['t'] ?? '').trim(), fr = String(c?.['fr'] ?? '').trim(), tip = String(c?.['tip'] ?? '').trim(), k = words(t).join(' ');
    if (!k || !fr || t.length > 90 || fr.length > 110 || seen.has(k)) continue;
    seen.add(k); cards.push({ id: `${lang}-x${n}-${cards.length + 1}`, t, fr, ...(tip ? { tip: tip.slice(0, 110) } : {}) });
  }
  return cards.length >= 6 ? { id: `${lang}-x${n}`, title: r.title.trim().slice(0, 40), cards: cards.slice(0, 10) } : null;
}
/** Fautes de conversation → cartes à apprendre comme les autres. */
export const fixUnit = (l: Lang, m: Mistake[]): Unit => ({ id: `${l}-m`, title: 'Mes corrections', fixes: true, cards: m.filter(x => x.fr && x.fix.length <= 110).map(x => ({ id: `${l}-m${x.at}`, t: x.fix, fr: x.fr, ...(x.why ? { tip: x.why } : {}) })) });
/** Audio à écouter en voiture : 12 phrases, d'abord les plus fragiles déjà vues, puis les prochaines. */
export function audioCards(units: Unit[], st: LangState, n = 12): Card[] {
  const all = units.flatMap(u => u.cards), seen = all.filter(c => st.cards[c.id]).sort((a, b) => st.cards[a.id]!.b - st.cards[b.id]!.b || st.cards[a.id]!.due.localeCompare(st.cards[b.id]!.due));
  return [...seen, ...all.filter(c => !st.cards[c.id])].slice(0, n);
}
export const keyOf = (t: string) => rawWords(t).join(' ');
