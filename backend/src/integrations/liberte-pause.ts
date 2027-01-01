// 01/01/2027 — « je repousse tant que je ne suis pas guéri » : avant, la limite était gardée 7 jours FIXES puis la baisse tombait, guéri ou pas.
// Ici : PAUSE sans date de fin. Le niveau reste le même, aucune baisse n'arrive, et le plan ne repart que quand LUI se dit guéri.
// Après la guérison : 7 jours stables, puis la suite du plan avec les mêmes écarts. Jamais plus haut que son niveau d'avant.
import { stripCtx } from './strip-ctx.js';

interface Step { from: string; max: number }
export interface Pausable { steps: Step[]; start: string; baseline: number; pause?: LibPause; cap?: { from: string; max: number; at: string } }
export interface LibPause { since: string; level: number; asked?: string; doc?: string }
/** Jours stables entre la guérison et la prochaine baisse. */
export const CALM_DAYS = 7;
/** En pause, la suite est gardée loin devant : ni J-7, ni J-1, ni jour zéro ne peuvent se déclencher. */
const AHEAD = 30;

const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const level = (s: Pausable, d: string) => s.steps.reduce((m, x) => (x.from <= d ? x.max : m), s.baseline);

/** Décale toutes les étapes après `after` pour que la première tombe le jour `first` (écarts gardés). */
function shift(s: Pausable, after: string, first: string): void {
  const next = s.steps.filter(x => x.from > after); if (!next.length) return;
  const d = gap(next[0]!.from, first); for (const x of next) x.from = add(x.from, d);
}
/** Met en pause. Une baisse arrivée aujourd'hui ou hier est annulée (il était déjà malade) ; les plus anciennes restent acquises. */
export function startPause(s: Pausable, today: string): LibPause {
  if (s.pause) return s.pause;
  const recent = s.steps.find((x, i) => i > 0 && x.from >= add(today, -1) && x.from <= today && x.max < level(s, add(x.from, -1)));
  const since = recent ? recent.from : add(today, 1), base = level(s, add(since, -1));
  s.pause = { since: today, level: s.cap && s.cap.from < since ? Math.min(base, s.cap.max) : base };
  shift(s, add(since, -1), add(today, AHEAD));
  return s.pause;
}
/** Rejoué à chaque lecture : tant que la pause dure, la prochaine baisse reste à 30 jours. */
export function rollPause<T extends Pausable | null>(s: T, today: string): T {
  if (s?.pause) shift(s, today, add(today, AHEAD));
  return s;
}
/** Il est guéri : 7 jours stables, puis la suite. Retourne la date de la prochaine baisse. */
export function endPause(s: Pausable, today: string): string | null {
  if (!s.pause) return null;
  delete s.pause; shift(s, today, add(today, CALM_DAYS));
  return s.steps.find(x => x.from > today)?.from ?? null;
}

/** Ses phrases. `on` = mettre en pause, `off` = reprendre. null = il parle d'autre chose. */
export function parsePause(text: string): 'on' | 'off' | null {
  const t = stripCtx(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!t || t.length > 300 || /\?\s*$/.test(t)) return null;
  const sujet = /\bliberte\b|\bpaliers?\b|\b(?:mon|le) programme\b|\bdemi(?:s|e|es)?\b|\bmedocs?\b|\bmedicaments?\b|\bcomprimes?\b/.test(t);
  const malade = /\bmalade\b|\bpas (?:encore )?(?:gueri|guerir|retabli|remis)\b|\bjusqu'?.{0,24}(?:gueri|retabli)|\b(?:tant|temps|tend) que .{0,24}(?:gueri|malade|retabli)/.test(t);
  if (sujet && /\b(?:reprends?|reprendre|relance|redemarre|enleve la pause|fin de (?:la )?pause)\b/.test(t) && /\bliberte\b|\bprogramme\b|\bpause\b/.test(t) && !/\bpas\b/.test(t)) return 'off';
  const geler = /\b(?:repouss|prolong|recul|report|decal|suspend|gele|bloque|arrete de (?:baisser|diminuer))\w*|\b(?:mets?|mettre|en) (?:\w+ ){0,3}pause\b/.test(t);
  const pasBaisser = /\b(?:peux|veux|arrive|possible|faut) (?:\w+ ){0,3}?pas (?:\w+ ){0,3}?(?:baiss|diminu|descend)\w*|\bpas (?:possible )?(?:\w+ ){0,3}?(?:de )?(?:baiss|diminu)\w*/.test(t);
  if (sujet && geler && (malade || /\bliberte\b|\bpaliers?\b|\bprogramme\b/.test(t)) && !/\bseances?\b.{0,20}\bprogramme\b|\bprogramme (?:de )?(?:sport|salle|muscu|seance)/.test(t)) return 'on';
  return malade && (pasBaisser || (geler && /\b(?:baisse|etape|diminution)\b/.test(t))) ? 'on' : null;
}
