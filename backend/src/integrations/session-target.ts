// 17/12 (audit + « fait tout ça ») : le programme prévoyait 4-5 séances, Kouider en fait 2-3 → un « raté » chaque semaine.
// Objectif vrai = 3 séances par semaine ; tout ce qui dépasse est un BONUS : pas fait = jamais un échec, jamais d'appel.
export const SESSIONS_TARGET = 3;

/** Pas venu ce jour-là : est-ce que les 3 séances restent faites / faisables avec les autres créneaux de la semaine ? */
export function missIsBonus(doneThisWeek: number, laterSlots: number, target = SESSIONS_TARGET): boolean {
  return doneThisWeek + laterSlots >= target;
}

/** Journée où il manque sûrement un repas : notée, mais sous 850 kcal → on le lui demande, et elle ne compte pas dans les moyennes. */
export const MISSING_MEAL_KCAL = 850;
export const isIncompleteDay = (kcal: number, meals: number): boolean => meals > 0 && kcal < MISSING_MEAL_KCAL;
