/**
 * CE QUE CHAQUE VILLE A (19/12/2026, Kouider : « chaque ville a ses propres véhicules, ses biens, ses partenaires, ses objectifs,
 * et on peut avoir plusieurs partenaires par ville »). Privé : rien d'ici ne part sur le site ni chez les clients.
 * Voitures : rangées dans agencies:v1. Partenaires, biens et autos à vendre : leur champ « ville ». Sans ville = Oran.
 */
import { supabase } from './supabase.js';
import { ORAN, type Agency } from './agencies-core.js';
import { listPartners, OFFER_LABEL, type OfferType } from './partners.js';

export const GOALS = {
  cars: { label: 'Voitures', unit: '', month: false }, partners: { label: 'Partenaires actifs', unit: '', month: false }, properties: { label: 'Biens immobiliers', unit: '', month: false },
  rentals: { label: 'Locations', unit: '', month: true }, profit: { label: 'Bénéfice des locations', unit: '€', month: true },
} as const;
export type GoalKey = keyof typeof GOALS;
export type Goals = Partial<Record<GoalKey, number>>;
export const cleanGoals = (x: unknown): Goals => Object.fromEntries((Object.keys(GOALS) as GoalKey[]).flatMap(k => { const n = Math.round(Number((x as Goals | null)?.[k])); return n > 0 && n <= 1_000_000 ? [[k, n]] : []; }));

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** « Alger », « Villa, Alger centre », « Algiers » → alger. Rien d'écrit = Oran. Ville pas encore dans AGENCES = null. */
export function cityOf(text: string | null | undefined, list: Array<Pick<Agency, 'id' | 'city' | 'city_ar' | 'city_en' | 'city_es'>>): string | null {
  const t = norm(text ?? ''); if (!t) return ORAN;
  const names = [...list.flatMap(a => [a.id, a.city, a.city_ar, a.city_en, a.city_es].map(n => [norm(n ?? ''), a.id] as const)), [ORAN, ORAN] as const, [norm('وهران'), ORAN] as const].filter(([n]) => n);
  return names.find(([n]) => n === t)?.[1]
    ?? names.map(([n, id]) => ({ id, at: ` ${t} `.indexOf(` ${n} `), len: n.length })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at || b.len - a.len)[0]?.id ?? null;
}

export interface CityPartner { id: string; name: string; role: string; status: string; photo: string | null; city: string; home: boolean; offers: string; karim: '50' | 'voir' | null }   // karim : page Kouider seulement (route /api/agencies)
export interface CityThing { id: string; title: string; sub: string; price: number | null; currency: string; image_url: string | null; city: string }
export interface CityAssets {
  partners: CityPartner[]; properties: CityThing[]; sales: CityThing[]; services: CityThing[];
  month: { rentals: number; profit: number; profit_da: number };
  goals: Array<{ key: GoalKey; label: string; unit: string; month: boolean; target: number | null; now: number }>;
}
interface In { list: Agency[]; cars: Record<string, string>; since: Record<string, string>; goals: Record<string, Goals>; carIds: string[] }
export interface CityContent { cities: Record<string, CityAssets>; loose: { partners: CityPartner[]; properties: CityThing[]; sales: CityThing[] } }

const rows = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Array<Record<string, unknown>>> => { const { data, error } = await q; if (error) throw new Error(error.message); return (data ?? []) as Array<Record<string, unknown>>; };
const S = (v: unknown) => (v == null ? '' : String(v));
export async function cityContent(s: In): Promise<CityContent> {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number) as [number, number];
  const [partners, props, sales, rep] = await Promise.all([
    listPartners(),
    rows(supabase.from('properties').select('id, title, name, city, district, transaction, status, price, currency, image_url')),
    rows(supabase.from('vehicles_for_sale').select('id, brand, model, year, city, status, price, currency, image_url')),
    import('./finance.js').then(f => f.getFinancialReport(y, m)),   // même règle que la page Revenus : au prorata des jours du mois
  ]);
  const carCity = (id: string) => s.cars[id] ?? ORAN;
  const blank = (): CityAssets => ({ partners: [], properties: [], sales: [], services: [], month: { rentals: 0, profit: 0, profit_da: 0 }, goals: [] });
  const cities: Record<string, CityAssets> = Object.fromEntries([ORAN, ...s.list.map(a => a.id)].map(id => [id, blank()]));
  const loose: CityContent['loose'] = { partners: [], properties: [], sales: [] };

  for (const p of partners) {
    const home = cityOf(p.city, s.list), kinds: Partial<Record<OfferType, number>> = {};
    for (const o of p.offers) kinds[o.type] = (kinds[o.type] ?? 0) + 1;
    const card: CityPartner = { id: p.id, name: p.name, role: p.role ?? '', status: p.status, photo: p.photo || null, city: p.city ?? '', home: true, karim: p.share_karim === true ? '50' : p.show_karim === true ? 'voir' : null,
      offers: Object.entries(kinds).map(([t, n]) => `${n} ${OFFER_LABEL[t as OfferType].toLowerCase()}${n > 1 && t !== 'property' ? 's' : ''}`).join(', ') };
    if (home) cities[home]!.partners.push(card); else loose.partners.push(card);
    // Un partenaire qui a aussi une voiture dans une autre ville compte dans les deux
    for (const id of new Set(p.offers.flatMap(o => (o.car_id && s.carIds.includes(o.car_id) ? [carCity(o.car_id)] : [])))) if (id !== home) cities[id]?.partners.push({ ...card, home: false });
    if (home) for (const o of p.offers) if (o.type !== 'vehicle' && o.type !== 'property')
      cities[home]!.services.push({ id: o.id, title: o.title, sub: `${OFFER_LABEL[o.type]} · ${p.name}`, price: o.client_price, currency: o.currency, image_url: o.photos[0] ?? null, city: p.city ?? '' });
  }
  const put = (kind: 'properties' | 'sales', r: Record<string, unknown>, title: string, sub: string) => {
    const t: CityThing = { id: S(r['id']), title, sub, price: r['price'] == null ? null : Number(r['price']), currency: S(r['currency']) || 'DZD', image_url: S(r['image_url']) || null, city: S(r['city']) }, id = cityOf(t.city, s.list);
    (id ? cities[id]![kind] : loose[kind]).push(t);
  };
  const ST: Record<string, string> = { disponible: 'disponible', libre: 'disponible', loue: 'loué', 'loué': 'loué', vendu: 'vendu', coming_soon: 'bientôt' };
  for (const r of props) if (S(r['status']) !== 'vendu') put('properties', r, S(r['title']) || S(r['name']) || 'Bien', [r['transaction'] === 'vente' ? 'À vendre' : 'À louer', S(r['district']), ST[S(r['status'])] ?? S(r['status'])].filter(Boolean).join(' · '));
  for (const r of sales) if (S(r['status']) !== 'vendu') put('sales', r, [r['brand'], r['model'], r['year']].filter(Boolean).join(' '), ST[S(r['status'])] ?? S(r['status']));

  for (const b of rep.bookings) {
    if (b.rented_by === 'Houari') continue;
    // Une location faite quand la voiture était encore à Oran reste à Oran
    const id = b.car_id ?? '', since = s.since[id], c = cities[since && S(b.start_date).slice(0, 10) >= since ? carCity(id) : ORAN]!, part = (b.kouider_profit ?? 0) * (b.share ?? 1);
    c.month.rentals++; if (b.currency === 'DZD') c.month.profit_da += part; else c.month.profit += part;
  }
  for (const [id, c] of Object.entries(cities)) {
    c.month.profit = Math.round(c.month.profit); c.month.profit_da = Math.round(c.month.profit_da);
    const now: Record<GoalKey, number> = { cars: s.carIds.filter(x => carCity(x) === id).length, partners: c.partners.filter(p => p.status === 'actif').length, properties: c.properties.length, rentals: c.month.rentals, profit: c.month.profit };
    c.goals = (Object.keys(GOALS) as GoalKey[]).map(k => ({ key: k, ...GOALS[k], target: s.goals[id]?.[k] ?? null, now: now[k] }));
  }
  return { cities, loose };
}

/** Ranger un partenaire, un bien ou une auto à vendre dans une ville (on écrit le nom de la ville sur sa fiche). */
export async function setCity(kind: string, id: string, city: string): Promise<boolean> {
  if (kind === 'partner') { await (await import('./partners.js')).upsertPartner({ city }, id); return true; }
  const table = kind === 'property' ? 'properties' : kind === 'sale' ? 'vehicles_for_sale' : null; if (!table) return false;
  const { data, error } = await supabase.from(table).update({ city }).eq('id', id).select('id'); if (error) throw new Error(error.message);
  await import('./listings.js').then(m => m.refreshSoon(kind === 'sale' ? 'sale' : 'property')).catch(() => {});
  return !!data?.length;
}
