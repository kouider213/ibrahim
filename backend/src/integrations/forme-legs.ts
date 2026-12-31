/**
 * JAMBES 1× PAR SEMAINE, LE BON JOUR (31/12).
 * Pas de séance en plus : 2-3 exercices sur machine ajoutés à UNE séance de la semaine. Le jour choisi = celui où il vient
 * vraiment le plus souvent ET qui est suivi du plus long repos, pour que les courbatures (pic 24-72 h) tombent hors séance.
 * Aucun effet de bord ici : fonctions pures, testées dans tests/forme-legs.test.ts.
 */
export const LEG_IDS = ['leg_press', 'leg_curl', 'calf', 'leg_ext', 'hip_thrust', 'lunges'];
const DAY = 86_400_000;
const T = (d: string) => Date.parse(`${d}T12:00:00Z`);
const wd = (d: string) => new Date(T(d)).getUTCDay();
const gap = (a: string, b: string) => Math.round((T(b) - T(a)) / DAY);
const monday = (d: string) => new Date(T(d) - ((wd(d) + 6) % 7) * DAY).toISOString().slice(0, 10);
export const DAY_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** « Jambes : 1 fois par semaine » (jamais si une règle les exclut). */
export const wantsWeeklyLegs = (rules: Array<{ text: string }>): boolean =>
  rules.some(r => /\bjambes?\b[^.]{0,25}\b(1|une)\s*(fois|x|seance|séance)/i.test(r.text));

/** Présence réelle par jour de la semaine (0-1) : part des semaines suivies où il a fait sa séance ce jour-là. */
export function presence(history: Record<string, string>, today: string, weeks = 10): number[] {
  const seen = Object.keys(history).filter(d => d < today && gap(d, today) <= weeks * 7);
  const n = Math.max(1, new Set(seen.map(monday)).size), out = Array(7).fill(0) as number[];
  for (const d of seen) if (history[d] === 'done') out[wd(d)]!++;
  return out.map(x => Math.min(1, x / n));
}

/** Repos attendu après une séance ce jour-là, sachant à quels jours il vient vraiment. */
export function expectedRest(day: number, p: number[]): number {
  let left = 1, e = 0;
  for (let i = 1; i <= 7; i++) { const q = i === 7 ? 1 : p[(day + i) % 7]!; e += left * q * i; left *= 1 - q; }
  return Math.min(4, e);
}

export interface LegInput { planned: string[]; history: Record<string, string>; today: string; lastLegs: string | null; blocked?: string[]; horizon?: string }
/** Un jour de jambes au plus par semaine (lundi → dimanche), jamais à moins de 5 jours du précédent. */
export function pickLegDays({ planned, history, today, lastLegs, blocked = [], horizon }: LegInput): string[] {
  const p = presence(history, today), out: string[] = [];
  let last = lastLegs;
  const free = [...new Set(planned)].filter(d => d >= today && !blocked.includes(d)).sort();
  for (const w of [...new Set(free.map(monday))]) {
    if (last && monday(last) === w) continue;
    const ok = free.filter(d => monday(d) === w && (!last || gap(last, d) >= 5));
    // Semaine vue en partie seulement : si son meilleur jour n'est pas encore visible, on attend (sinon « mercredi » puis « vendredi »)
    const top = [1, 2, 3, 4, 5, 6, 0].sort((a, b) => p[b]! * expectedRest(b, p) - p[a]! * expectedRest(a, p))[0]!;
    if (horizon && p[top]! > 0 && new Date(T(w) + ((top + 6) % 7) * DAY).toISOString().slice(0, 10) > horizon) continue;
    // 0,15 : un jour où il ne vient presque jamais reste possible s'il n'y a que lui
    const score = (d: string) => (0.15 + p[wd(d)]!) * expectedRest(wd(d), p);
    const best = ok.sort((a, b) => score(b) - score(a) || b.localeCompare(a))[0];
    if (best) { out.push(best); last = best; }
  }
  return out;
}

export interface LegExo { id: string; name: string; muscle: 'jambes'; sets: number; reps: string; rest: number; tip: string; alt: string[]; step: number; optional?: boolean }
/** Volume : tout doux les 2 premières fois (les pires courbatures viennent de la reprise), puis 3 séries. */
export function legBlock(done: number): LegExo[] {
  const start = done < 2, sets = start ? 2 : 3, soft = start ? ' Charge facile : garde 4 répétitions en réserve, on monte la semaine prochaine.' : '';
  return [
    { id: 'leg_press', name: 'Presse à cuisses', muscle: 'jambes', sets, reps: '10-12', rest: 90, step: 5, tip: `Bas du dos collé au dossier, ne descends pas au point où le bassin décolle.${soft}`, alt: ['Hack squat machine (léger)', 'Leg extension'] },
    { id: 'leg_curl', name: 'Leg curl (assis ou allongé)', muscle: 'jambes', sets, reps: '12-15', rest: 60, step: 2.5, tip: `Bassin plaqué, descends en 3 secondes.${soft}`, alt: ['Machine adducteurs'] },
    ...(start ? [] : [{ id: 'calf', name: 'Mollets machine assis', muscle: 'jambes' as const, sets: 2, reps: '15', rest: 45, step: 5, tip: 'Amplitude complète, une pause en haut.', alt: ['Mollets debout à la presse'], optional: true }]),
  ];
}
export const legWhy = (date: string, p: number[]): string => {
  const r = expectedRest(wd(date), p), often = p[wd(date)]! >= 0.5;
  return `Jambes ${DAY_FR[wd(date)]} : ${often ? "tu viens souvent ce jour-là et " : ""}tu as ensuite environ ${Math.max(1, Math.round(r))} jour${Math.round(r) > 1 ? 's' : ''} avant la séance suivante, donc les courbatures passent sans gêner le dos, les pecs et les bras.`;
};
