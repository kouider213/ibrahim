/**
 * 29/12 Kouider : « après une période où je n'ai pas été m'entraîner, comme maintenant car je suis malade, il adapte ma séance quand je reprends ».
 * Rampe de reprise : calculée d'après les VRAIES séances faites (aucun réglage à tenir à jour). Chaque séance faite fait avancer d'une marche ;
 * une séance ratée n'avance pas, un nouvel arrêt recommence la rampe.
 */
export interface Step { kg: number; sets: number; rir: number; max: number }   // part des charges, part des séries, reps gardées en réserve, minutes au plus
export interface Comeback extends Step { n: number; of: number; gap: number; sick: boolean; from: string }
const S = (kg: number, sets: number, rir: number, max: number): Step => ({ kg, sets, rir, max });

/** Marches selon la longueur de l'arrêt (jours entre deux séances) et la maladie. [] = rien à adapter. */
export function rampFor(gap: number, sick: boolean): Step[] {
  if (gap >= 42) return [S(.6, .5, 4, 35), S(.7, .6, 4, 40), S(.75, .75, 3, 45), S(.8, .75, 3, 50), S(.85, 1, 2, 60), S(.9, 1, 2, 60), S(.95, 1, 2, 90)];
  if (gap >= 28) return [S(.65, .5, 4, 35), S(.75, .6, 3, 40), S(.8, .75, 3, 45), S(.9, 1, 2, 60), S(.95, 1, 2, 90)];
  if (sick) return gap >= 12 ? [S(.7, .6, 4, 35), S(.8, .75, 3, 45), S(.9, 1, 2, 60), S(.95, 1, 2, 90)] : gap >= 6 ? [S(.8, .6, 4, 40), S(.9, .8, 3, 50), S(.95, 1, 2, 90)] : gap >= 3 ? [S(.85, .7, 3, 45)] : [];
  if (gap >= 18) return [S(.8, .6, 3, 40), S(.9, .8, 3, 50), S(.95, 1, 2, 90)];
  return gap >= 11 ? [S(.9, .8, 3, 50), S(.95, 1, 2, 90)] : [];
}
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Où il en est dans sa reprise le jour `date`. done = séances faites, planned = séances prévues avant ce jour (elles compteront), ill(d) = malade ce jour-là. */
export function comebackOn(date: string, done: string[], planned: string[], ill: (d: string) => boolean): Comeback | null {
  const days = [...new Set([...done, ...planned])].filter(d => d < date).sort();
  for (let i = days.length - 1, since = 0; i >= 0 && since < 7; i--, since++) {
    const from = days[i]!, to = days[i + 1] ?? date, gap = diff(from, to);
    if (gap < 3) continue;
    let sick = false;
    for (let k = 1; k < gap && k < 60 && !sick; k++) sick = ill(new Date(Date.parse(from) + k * 86_400_000).toISOString().slice(0, 10));
    const ramp = rampFor(gap, sick);
    if (ramp.length) return since < ramp.length ? { ...ramp[since]!, n: since + 1, of: ramp.length, gap, sick, from } : null;
  }
  return null;
}
/** Dates des séances de reprise passées : leurs charges volontairement basses ne deviennent pas la nouvelle référence. */
export function rampDates(done: string[], ill: (d: string) => boolean): Set<string> {
  return new Set([...new Set(done)].filter(d => comebackOn(d, done, [], ill)));
}
export const comebackText = (c: Comeback): string =>
  `🌱 REPRISE ${c.n}/${c.of}, après ${c.gap} jours${c.sick ? ' et une maladie' : ''} : charges à ${Math.round(c.kg * 100)} %${c.sets < 1 ? ', moins de séries' : ''}, garde ${c.rir} reps en réserve.`
  + `${c.n === 1 ? ` Échauffement plus long : 8 min de cardio doux puis 2 séries très légères sur le 1er exercice.${c.sick ? ' Si tu tousses, si tu as de la fièvre ou le cœur qui s\'emballe : tu arrêtes et tu rentres.' : ''}` : ''}`;
/** Tes charges reviennent toutes seules : ce qui l'attend, marche par marche. */
export const rampText = (gap: number, sick: boolean): string => rampFor(gap, sick).map((s, i) => `Séance ${i + 1} : ${Math.round(s.kg * 100)} % de tes charges${s.max < 60 ? `, ${s.max} min` : ''}`).join('\n');
