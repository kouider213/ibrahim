// LANGUES : calculs purs (répétition espacée, comparaison de prononciation, série). Aucun accès réseau, testé dans langues.test.ts.
import type { Card, Lang, Unit } from './langues-cours.js';
export interface Seen { b: number; due: string; n: number }                 // b = boîte 0-6, due = prochaine révision, n = nombre de passages
export interface Mistake { at: number; said: string; fix: string; fr: string; why: string }
export interface LangState { cards: Record<string, Seen>; days: Record<string, { n: number; fresh: number; talk: number }>; extra: Unit[]; mistakes: Mistake[] }
export type Grade = 'again' | 'ok' | 'easy';
export const STEPS = [1, 2, 4, 8, 16, 35, 70];                              // jours avant la prochaine révision, par boîte
export const NEW_PER_DAY = 8, MAX_DUE = 25, KNOWN_BOX = 3;
export const emptyState = (): LangState => ({ cards: {}, days: {}, extra: [], mistakes: [] });
export const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function graded(prev: Seen | undefined, g: Grade, today: string): Seen {
  const b = g === 'again' ? 0 : Math.min(STEPS.length - 1, (prev ? prev.b + 1 : 0) + (g === 'easy' ? 1 : 0));
  return { b, due: plus(today, STEPS[b]!), n: (prev?.n ?? 0) + 1 };
}
export const dayOk = (d?: { n: number; talk: number }) => !!d && (d.n >= 5 || d.talk >= 3);
/** Jours d'affilée. Aujourd'hui pas encore fait = la série d'hier tient toujours. */
export function streak(days: LangState['days'], today: string): number {
  let d = dayOk(days[today]) ? today : plus(today, -1), n = 0;
  while (dayOk(days[d])) { n++; d = plus(d, -1); }
  return n;
}
export function session(units: Unit[], st: LangState, today: string): { due: Card[]; fresh: Card[] } {
  const all = units.flatMap(u => u.cards);
  const due = all.filter(c => st.cards[c.id] && st.cards[c.id]!.due <= today).sort((a, b) => st.cards[a.id]!.due.localeCompare(st.cards[b.id]!.due)).slice(0, MAX_DUE);
  // Beaucoup de retard → d'abord réviser, moins de nouveau (sinon la pile grossit et on abandonne)
  const room = Math.max(0, (due.length >= MAX_DUE ? 0 : due.length > 15 ? 4 : NEW_PER_DAY) - (st.days[today]?.fresh ?? 0));
  return { due, fresh: all.filter(c => !st.cards[c.id]).slice(0, room) };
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
export const keyOf = (t: string) => rawWords(t).join(' ');
