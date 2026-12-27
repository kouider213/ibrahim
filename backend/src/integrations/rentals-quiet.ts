/**
 * 20/12 : quand aucune location n'est notée, les messages AUTOMATIQUES n'en parlent pas (demande de Kouider)
 * (« aucune location », « remplis les 2 prochaines semaines », « relance tes anciens clients »…).
 * Rien à rallumer : dès qu'une location en cours ou à venir est notée, tout revient seul. S'il pose la question, il a la vraie réponse.
 */
let cache: { at: number; quiet: boolean } | null = null;

export async function rentalsQuiet(): Promise<boolean> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.quiet;
  const { supabase } = await import('./supabase.js');
  const { count, error } = await supabase.from('bookings').select('id', { count: 'exact', head: true })
    .in('status', ['PENDING', 'CONFIRMED', 'ACTIVE']).gte('end_date', new Date().toISOString().slice(0, 10));
  if (error || count == null) return false;   // base muette : comportement normal, rien gardé en mémoire
  cache = { at: Date.now(), quiet: count === 0 };
  return cache.quiet;
}

const EMPTY_RX = /\b(?:aucune?|z[ée]ro|0|pas (?:de|encore de)|tr[èe]s peu(?: de)?|peu de|manque de)\s+(?:\S+\s+){0,2}?(?:locations?|r[ée]servations?|voitures? (?:\S+\s+){0,3}r[ée]serv[ée]e?s?)|\bcreux\b|jours? vides?|offre flash|anciens? clients?/i;
export const speaksOfEmptyRentals = (t: string): boolean => EMPTY_RX.test(t) || /\b0 € sur \d+ €/.test(t);
/** Texte en blocs « 🔮 … » : retire les blocs qui parlent de l'absence de locations. */
export function dropEmptyRentalBlocks(text: string): string {
  return text.split(/(?=🔮)/).filter(b => b.trim() && !EMPTY_RX.test(b)).join('').trim();
}
