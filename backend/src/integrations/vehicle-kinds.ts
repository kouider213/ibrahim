/**
 * GENRE D'UN VÉHICULE À LOUER (29/12, Kouider : « le jour où je veux rajouter un buggy, un jet-ski, un bateau ou autre, que ce soit possible et parfait »).
 * Le genre vient de la catégorie. Même logique que lib/vehicleKinds.js du site (garder les deux d'accord).
 */
export type Kind = 'car' | 'buggy' | 'quad' | 'moto' | 'jetski' | 'bateau' | 'autre';
export const CATEGORIES = ['citadine', 'berline', 'SUV', 'familiale', 'utilitaire', 'premium', 'buggy', 'quad', 'moto', 'jet-ski', 'bateau', 'autre'] as const;
const flat = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
export function kindOf(category: unknown): Kind {
  const c = flat(category);
  if (/jet.?ski|scooter des mers/.test(c)) return 'jetski';
  if (/bateau|boat|yacht|zodiac|rigide|voilier/.test(c)) return 'bateau';
  if (/buggy|ssv/.test(c)) return 'buggy';
  if (/quad|atv/.test(c)) return 'quad';
  if (/moto|scooter/.test(c)) return 'moto';
  if (/^autre|velo|trottinette|remorque|caravane/.test(c)) return 'autre';
  return 'car';
}
export const isCar = (category: unknown): boolean => kindOf(category) === 'car';
export const isWater = (category: unknown): boolean => ['jetski', 'bateau'].includes(kindOf(category));
/** « Jetski », « Suv », « moto de mer » dit comme il vient → la catégorie du site. Inconnue = gardée telle quelle. */
export function cleanCategory(raw: unknown, name = ''): string {
  const c = flat(raw), known = CATEGORIES.find(x => flat(x) === c); if (known) return known;
  const k = kindOf(c || name);
  if (k !== 'car') return k === 'jetski' ? 'jet-ski' : k;
  return String(raw ?? '').trim();
}
/** Un jet-ski ou un buggy ne se loue pas 4 jours minimum comme une voiture : 1 jour, sauf s'il a dit autre chose. */
export function firstCond(category: unknown, cond: Record<string, unknown> = {}): Record<string, unknown> {
  return isCar(category) || cond['min_days'] != null ? cond : { min_days: 1, ...cond };
}
/** Juste après la création : conditions propres au véhicule. '' = tout est bon, sinon la phrase à lui dire. */
export async function afterCreate(car: { id: string; name: string; category?: string | null }, cond: Record<string, unknown> = {}, more: { min_age?: number; passport?: boolean } = {}): Promise<string> {
  const c = firstCond(car.category, cond);
  if (!Object.keys(c).length && more.min_age == null && more.passport == null) return '';
  try { await (await import('./rental-rules.js')).setRules({ ...more, ...(Object.keys(c).length ? { cond: c } : {}) }, { id: car.id, name: car.name }); return ''; }
  catch (e) { return `⚠️ ${car.name} est ajouté, mais ses conditions (caution, durée) ne sont pas enregistrées : ${e instanceof Error ? e.message : String(e)}`; }
}
