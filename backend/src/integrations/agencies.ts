/**
 * AGENCES FIK, LE RÉGLAGE (19/12/2026) : préparer une ville en privé, lui donner ses voitures, puis l'ouvrir aux clients.
 * Privé (app_kv « agencies:v1 ») : tout. Public (site_settings.content.agencies) : seulement les agences ouvertes.
 * Une ville en préparation n'a AUCUN effet : rien de public, et ses voitures restent louées à Oran. On peut cacher une voiture exprès
 * (déjà partie là-bas, par exemple). À l'ouverture, les voitures de la ville passent d'Oran à la ville.
 * Conditions : celles de la ville, sinon celles de son pays, sinon les conditions générales (Algérie) ou d'origine (autre pays).
 */
import { supabase } from './supabase.js';
import { kvGetStrict, kvSet } from './app-store.js';
import { COUNTRIES, ORAN, ORIGIN, PRESETS, aCity, ageOk, cleanAgency, cleanCond, condLines, deCity, emailOk, phoneDigits, phoneShow, setAgencyState, slug, type Agency, type Cond, type CondPatch } from './agencies-core.js';
import { condInput, condOf, loadRules, mergeCond, minAgeFor, passportFor, rules, setRules } from './rental-rules.js';

import { GOALS, cityContent, cityOf, cleanGoals, setCity, type CityContent, type GoalKey, type Goals } from './agency-assets.js';

export class AgencyError extends Error {}
export const CHECKS = {
  promises: 'Les conditions de cette ville sont relues : caution, acompte, durée, kilomètres, aéroport, assurance',
  conditions: 'L\'âge minimum et la règle du passeport sont vérifiés pour cette ville',
  insurance: 'L\'assurance des voitures couvre la location dans ce pays',
  contract: 'Le contrat de location est validé par un professionnel du pays',
  company: 'La société ou l\'autorisation de louer est en règle dans ce pays',
} as const;
export type Check = keyof typeof CHECKS;
export interface Draft extends Agency { open: boolean; manager: string; manager_phone: string; notes: string; checks: Partial<Record<Check, boolean>>; created: string }
export interface CountryRule { min_age: number | null; passport: boolean | null; cond: CondPatch }
interface Store { list: Draft[]; cars: Record<string, string>; hide: string[]; countries: Record<string, CountryRule>;
  goals: Record<string, Goals>;      // objectifs par ville (« oran » compris)
  since: Record<string, string> }    // voiture → jour où elle a commencé à louer dans sa ville (avant : ses locations comptent pour Oran)
const KEY = 'agencies:v1';

function cleanStore(raw: unknown): Store {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Store>;
  const list = (Array.isArray(r.list) ? r.list : []).flatMap((x): Draft[] => {
    const a = cleanAgency(x), d = x as Partial<Draft>;
    return a ? [{ ...a, open: d.open === true, manager: String(d.manager ?? '').trim().slice(0, 80), manager_phone: String(d.manager_phone ?? '').trim().slice(0, 30), notes: String(d.notes ?? '').trim().slice(0, 1500),
      checks: Object.fromEntries(Object.keys(CHECKS).filter(k => d.checks?.[k as Check] === true).map(k => [k, true])), created: String(d.created ?? '') }] : [];
  });
  const ids = new Set(list.map(a => a.id));
  const cars = Object.fromEntries(Object.entries(r.cars ?? {}).filter(([, v]) => ids.has(v)));
  const countries = Object.fromEntries(Object.entries(r.countries ?? {}).filter(([k]) => COUNTRIES[k] && k !== 'DZ').map(([k, v]) => [k, { min_age: ageOk(v?.min_age), passport: typeof v?.passport === 'boolean' ? v.passport : null, cond: cleanCond(v?.cond) }]));
  return { list, cars, hide: (Array.isArray(r.hide) ? r.hide.map(String) : []).filter(c => cars[c] && !list.find(a => a.id === cars[c])!.open), countries,
    goals: Object.fromEntries(Object.entries(r.goals ?? {}).filter(([k]) => k === ORAN || ids.has(k)).map(([k, v]) => [k, cleanGoals(v)])),
    since: Object.fromEntries(Object.entries(r.since ?? {}).filter(([c, d]) => cars[c] && /^\d{4}-\d{2}-\d{2}$/.test(String(d)))) };
}
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
// Base injoignable → erreur, jamais une liste vide (sinon la sauvegarde suivante effacerait tout)
const read = async (): Promise<Store> => { const v = await kvGetStrict(KEY); return cleanStore(v ? JSON.parse(v) : null); };
let chain: Promise<unknown> = Promise.resolve();
/** Une modification à la fois : on relit, on change, on range, on publie. */
function change<R>(f: (s: Store) => R | Promise<R>): Promise<R> {
  const run = chain.then(async () => { const s = await read(), old = JSON.stringify(s), r = await f(s); await kvSet(KEY, JSON.stringify(s)); try { await publish(s); } catch (e) { await kvSet(KEY, old).catch(() => {}); throw e; } return r; });
  chain = run.catch(() => {});
  return run;
}
/** Agence avec les conditions de son pays. Autre pays que l'Algérie : âge et passeport toujours écrits, pour ne jamais suivre Oran par surprise. */
export function resolved(s: Pick<Store, 'countries'>, a: Agency): Agency {
  const c = s.countries[a.country], dz = a.country === 'DZ';
  return { ...cleanAgency(a)!, min_age: a.min_age ?? c?.min_age ?? (dz ? null : 35), passport: a.passport ?? c?.passport ?? (dz ? null : false), cond: { ...c?.cond, ...a.cond } };
}
/** Ce que le site et les clients ont le droit de voir. Rien d'ouvert et rien de caché exprès = rien du tout. */
export function publicPart(s: Pick<Store, 'list' | 'cars' | 'hide' | 'countries'>): { list: Agency[]; cars: Record<string, string>; hidden: string[] } {
  const open = s.list.filter(a => a.open), ids = new Set(open.map(a => a.id));
  return { list: open.map(a => resolved(s, a)), cars: Object.fromEntries(Object.entries(s.cars).filter(([, v]) => ids.has(v))), hidden: s.hide.filter(c => s.cars[c] && !ids.has(s.cars[c]!)) };
}
async function publish(s: Store): Promise<void> {
  const pub = publicPart(s), { data, error: e1 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (e1) throw new Error(e1.message);   // lecture ratée = on n'écrit rien (les autres réglages du site seraient effacés)
  const content = { ...((data?.content as Record<string, unknown>) ?? {}) };
  if (pub.list.length || pub.hidden.length) content['agencies'] = pub; else delete content['agencies'];
  if (JSON.stringify(content['agencies']) !== JSON.stringify((data?.content as Record<string, unknown> | null)?.['agencies'])) {
    const { error } = await supabase.from('site_settings').update({ content }).eq('id', 1);
    if (error) throw new Error(error.message);
  }
  setAgencyState(pub);
}

interface Car { id: string; name: string; image_url: string | null; resale_price: number | null; available: boolean | null }
const getCars = async (): Promise<Car[]> => { const { data, error } = await supabase.from('cars').select('id, name, image_url, resale_price, available').order('name'); if (error) throw new Error(error.message); return (data ?? []) as Car[]; };
const LIVE = '(CANCELLED,REFUSED,REJECTED,COMPLETED)';
const liveBookings = async (): Promise<Array<{ car_id: string }>> => {
  const { data, error } = await supabase.from('bookings').select('car_id').gte('end_date', new Date(Date.now() + 3600_000).toISOString().slice(0, 10)).not('status', 'in', LIVE);
  if (error) throw new Error(error.message); return (data ?? []) as Array<{ car_id: string }>;
};

export interface Step { id: string; label: string; ok: boolean; kind: 'info' | 'cars' | 'check' }
/** Ce qu'il faut pour ouvrir. Tout doit être vrai : un client ne doit jamais arriver sur une ville à moitié prête. */
export function steps(a: Draft, cars: Car[]): Step[] {
  const ready = cars.filter(c => c.image_url && Number(c.resale_price) > 0 && c.available !== false).length;
  const checks: Check[] = a.country === 'DZ' ? ['promises', 'conditions'] : ['promises', 'conditions', 'insurance', 'contract', 'company'];
  return [
    { id: 'address', label: 'Adresse de l\'agence ou du point de remise', ok: a.address.length > 5, kind: 'info' },
    { id: 'airport', label: 'Aéroport où on livre', ok: !!a.airport, kind: 'info' },
    { id: 'manager', label: 'Personne sur place, avec son téléphone', ok: !!a.manager && a.manager_phone.replace(/\D/g, '').length >= 8, kind: 'info' },
    ...(a.country === 'DZ' ? [] : [{ id: 'court', label: 'Tribunal compétent, écrit dans le contrat', ok: a.court.length > 5, kind: 'info' as const }]),
    { id: 'cars', label: 'Au moins une voiture avec photo et prix', ok: ready > 0, kind: 'cars' },
    ...checks.map(k => ({ id: k, label: CHECKS[k], ok: a.checks[k] === true, kind: 'check' as const })),
  ];
}
/** Ce que la ville aurait si elle ne réglait rien elle-même (montré en gris dans la page). */
const inherited = (s: Store, a: Agency) => { const x = resolved(s, { ...a, min_age: null, passport: null, cond: {} }), r = rules(); return { min_age: x.min_age ?? r.min_age, passport: x.passport ?? r.passport, cond: condOf(x, r) }; };
/** Toutes les règles d'une ville, en français clair. */
const ruleLines = (a: Agency): string[] => { const r = rules(); return [`Conducteur de ${a.min_age ?? minAgeFor(null, r)} ans minimum.`, a.passport ?? passportFor(null, r) ? 'Passeport gardé pendant la location.' : 'Passeport vérifié puis rendu.', ...condLines(condOf(a, r))]; };
export async function agenciesView() {
  const [s, cars, books, r] = await Promise.all([read(), getCars(), liveBookings(), loadRules(true)]);
  const openIds = new Set(s.list.filter(a => a.open).map(a => a.id)), n = (id: string) => books.filter(b => { const c = s.cars[b.car_id]; return (c && openIds.has(c) ? c : ORAN) === id; }).length;
  // Contenu illisible = la page marche quand même, et le dit
  const content: CityContent | null = await cityContent({ list: s.list, cars: s.cars, since: s.since, goals: s.goals, carIds: cars.map(c => c.id) }).catch(e => { console.error('[agences] contenu des villes:', e instanceof Error ? e.message : e); return null; });
  const mine = (id: string) => cars.filter(c => (s.cars[c.id] ?? ORAN) === id);
  return {
    oran: { cars: mine(ORAN).length, bookings: n(ORAN), min_age: r.min_age, passport: r.passport, cond: r.cond ?? {}, lines: condLines(condOf(null, r)) },
    list: s.list.map(a => ({ ...a, country_name: COUNTRIES[a.country]!.name.fr, steps: steps(a, mine(a.id)), cars: mine(a.id).map(c => c.id), bookings: n(a.id),
      whatsapp: phoneShow(a.whatsapp), phone: phoneShow(a.phone), base: inherited(s, a), lines: ruleLines(resolved(s, a)) })),
    cars: cars.map(c => ({ id: c.id, name: c.name, image_url: c.image_url, agency: s.cars[c.id] ?? ORAN, hidden: s.hide.includes(c.id), ready: !!c.image_url && Number(c.resale_price) > 0 })),
    presets: PRESETS.filter(p => !s.list.some(a => a.id === p.id)).map(p => ({ id: p.id, city: p.city, country: p.country, airport: p.airport })),
    countries: Object.entries(COUNTRIES).map(([id, c]) => ({ id, name: c.name.fr, prefix: c.prefix, rule: s.countries[id] ?? null, lines: id === 'DZ' ? [] : ruleLines({ ...resolved(s, { ...PRESETS[0]!, country: id, cond: {}, min_age: null, passport: null }), country: id }) })),
    origin: ORIGIN, content,
  };
}
const must = (s: Store, id: string): Draft => { const a = s.list.find(x => x.id === id); if (!a) throw new AgencyError('Cette ville n\'existe pas.'); return a; };

export const agencyAdd = (b: Record<string, unknown>): Promise<Draft> => change(s => {
  const city = String(b['city'] ?? '').trim(), id = slug(city), country = String(b['country'] ?? '').toUpperCase();
  if (!id) throw new AgencyError('Donne le nom de la ville.');
  if (id === ORAN) throw new AgencyError('Oran est déjà ton agence principale.');
  if (s.list.some(a => a.id === id)) throw new AgencyError(`${city} est déjà dans ta liste.`);
  const p = PRESETS.find(x => x.id === id && (!country || x.country === country));
  if (!p && !COUNTRIES[country]) throw new AgencyError(`Dans quel pays est ${city} ? Pays prêts : ${Object.values(COUNTRIES).map(c => c.name.fr).join(', ')}.`);
  const a: Draft = { ...(p ?? cleanAgency({ id, city, country })!), open: false, manager: '', manager_phone: '', notes: '', checks: {}, created: new Date().toISOString() };
  s.list.push(a); return a;
});
const patchCond = (old: CondPatch, p: Record<string, unknown>): CondPatch => { try { return mergeCond(old, p); } catch (e) { throw new AgencyError(e instanceof Error ? e.message : String(e)); } };
/** Deux monnaies mélangées : un montant repris de la règle du dessus (300 €) ne doit jamais devenir 300 DA. */
const CASH = { deposit: 'la caution', km_extra: 'le prix du kilomètre en plus', airport_fee: 'le prix de l\'aéroport' } as const;
const sameCur = (city: string, own: CondPatch, base: Cond): void => {
  if (!own.cur || own.cur === base.cur) return;
  const miss = (Object.keys(CASH) as Array<keyof typeof CASH>).filter(k => own[k] === undefined && base[k] > 0).map(k => CASH[k]);
  if (miss.length) throw new AgencyError(`${city} est réglée en ${own.cur === 'DZD' ? 'dinars' : 'euros'}, mais ces montants viennent d'une règle en ${base.cur === 'DZD' ? 'dinars' : 'euros'} : ${miss.join(', ')}. Écris-les aussi pour ${city}.`);
};
/** Conditions de tout un pays : ses villes les suivent, sauf ce qu'une ville règle elle-même. L'Algérie suit les conditions générales. */
export const countryEdit = (id: string, b: Record<string, unknown>): Promise<CountryRule> => change(s => {
  if (!COUNTRIES[id]) throw new AgencyError('Pays inconnu.');
  if (id === 'DZ') throw new AgencyError('L\'Algérie suit tes conditions générales : change-les dans Oran.');
  const c: CountryRule = s.countries[id] ?? { min_age: null, passport: null, cond: {} };
  if ('min_age' in b) { const n = b['min_age']; if (n != null && n !== '' && ageOk(n) === null) throw new AgencyError('L\'âge doit être entre 18 et 80 ans.'); c.min_age = ageOk(n); }
  if (b['passport'] === null || typeof b['passport'] === 'boolean') c.passport = b['passport'];
  if (b['cond'] && typeof b['cond'] === 'object') c.cond = patchCond(c.cond, b['cond'] as Record<string, unknown>);
  if (c.min_age === null && c.passport === null && !Object.keys(c.cond).length) delete s.countries[id]; else s.countries[id] = c;
  for (const a of s.list) if (a.country === id) sameCur(a.city, a.cond, inherited(s, a).cond);
  return c;
});
/** Conditions générales (Oran et toute l'Algérie) : effet immédiat partout. */
export async function generalEdit(b: Record<string, unknown>): Promise<void> {
  const n = b['min_age']; if (n != null && n !== '' && ageOk(n) === null) throw new AgencyError('L\'âge doit être entre 18 et 80 ans.');
  const cond = b['cond'] && typeof b['cond'] === 'object' ? b['cond'] as Record<string, unknown> : null;
  if (cond) {   // vérifie avant d'écrire
    const next = { ...ORIGIN, ...patchCond((await loadRules(true)).cond ?? {}, cond) };
    for (const a of (await read()).list) if (a.country === 'DZ') sameCur(a.city, a.cond, next);
  }
  await setRules({ ...('min_age' in b ? { min_age: ageOk(n) } : {}), ...(b['passport'] === null || typeof b['passport'] === 'boolean' ? { passport: b['passport'] } : {}), ...(cond ? { cond } : {}) });
}
const FIELDS = ['city', 'city_ar', 'city_en', 'city_es', 'airport', 'airport_ar', 'airport_en', 'airport_es', 'iata', 'address', 'maps_url', 'whatsapp', 'phone', 'email', 'court', 'manager', 'manager_phone', 'notes'] as const;
export const agencyEdit = (id: string, b: Record<string, unknown>): Promise<Draft> => change(async s => {
  const a = must(s, id), before = a.country, moved = typeof b['address'] === 'string' && b['address'].trim() !== a.address, sameMap = typeof b['maps_url'] !== 'string' || b['maps_url'].trim() === a.maps_url;
  for (const f of FIELDS) if (typeof b[f] === 'string') (a as unknown as Record<string, unknown>)[f] = b[f];
  if (moved && sameMap) a.maps_url = '';   // 29/12 : nouvelle adresse sans nouveau lien → la carte suit l'adresse, jamais l'ancien lien
  if (typeof b['airport'] === 'string' && !('airport_ar' in b)) {   // aéroport changé → ses autres langues suivent (connu) ou reprennent le même nom
    const k = PRESETS.find(p => p.city === String(b['airport']).trim() || p.airport === String(b['airport']).trim()), same = k?.city === String(b['airport']).trim();
    Object.assign(a, { airport_ar: (same ? k?.city_ar : k?.airport_ar) ?? b['airport'], airport_en: (same ? k?.city_en : k?.airport_en) ?? b['airport'], airport_es: (same ? k?.city_es : k?.airport_es) ?? b['airport'], ...(k && typeof b['iata'] !== 'string' ? { iata: k.iata } : {}) });
  }
  if (typeof b['maps_url'] === 'string' && b['maps_url'].trim() && !/^https:\/\//.test(b['maps_url'].trim())) throw new AgencyError('Le lien Google Maps doit commencer par https://');
  // Un numéro mal tapé est refusé, jamais effacé en silence ; l'indicatif du pays est ajouté tout seul
  for (const f of ['whatsapp', 'phone', 'manager_phone'] as const) if (typeof b[f] === 'string') {
    const d = phoneDigits(b[f], a.country); if (d === null) throw new AgencyError(`Ce numéro n'est pas bon : « ${String(b[f]).trim()} ». Écris-le en entier, avec l'indicatif (+${COUNTRIES[a.country]!.prefix} …).`);
    a[f] = f === 'manager_phone' ? phoneShow(d) : d;
  }
  if (typeof b['email'] === 'string' && b['email'].trim() && !emailOk(b['email'].trim())) throw new AgencyError('Cette adresse e-mail n\'est pas bonne.');
  if (b['cond'] && typeof b['cond'] === 'object') { a.cond = patchCond(a.cond, b['cond'] as Record<string, unknown>); sameCur(a.city, a.cond, inherited(s, a).cond); }
  if ('min_age' in b) { const n = b['min_age']; if (n != null && n !== '' && !(Number(n) >= 18 && Number(n) <= 80)) throw new AgencyError('L\'âge doit être entre 18 et 80 ans.'); a.min_age = n == null || n === '' ? null : Math.round(Number(n)); }
  if (b['passport'] === null || typeof b['passport'] === 'boolean') a.passport = b['passport'];
  if (b['checks'] && typeof b['checks'] === 'object') for (const k of Object.keys(CHECKS) as Check[]) { const v = (b['checks'] as Record<string, unknown>)[k]; if (typeof v === 'boolean') a.checks[k] = v; }
  const i = s.list.indexOf(a), clean = cleanStore({ list: [a] }).list[0];
  if (!clean) throw new AgencyError('Le nom de la ville ne peut pas être vide.');
  s.list[i] = { ...clean, country: before };
  if (clean.open) {   // une ville ouverte ne doit jamais perdre une info obligatoire
    const miss = steps(s.list[i]!, (await getCars()).filter(c => s.cars[c.id] === id)).filter(x => !x.ok);
    if (miss.length) throw new AgencyError(`${clean.city} est ouverte aux clients : ferme-la d'abord, ou garde « ${miss[0]!.label} ».`);
  }
  return s.list[i]!;
});
export const agencyOpen = (id: string): Promise<Draft> => change(async s => {
  const a = must(s, id), miss = steps(a, (await getCars()).filter(c => s.cars[c.id] === id)).filter(x => !x.ok);
  if (miss.length) throw new AgencyError(`Pas encore prête. Il manque : ${miss.map(m => m.label).join(' ; ')}.`);
  // Ses voitures étaient encore louées à Oran : un client déjà réservé ne doit pas voir son contrat changer de ville
  const ids = new Set(Object.entries(s.cars).filter(([, v]) => v === id).map(([c]) => c)), busy = new Set((await liveBookings()).map(b => b.car_id).filter(c => ids.has(c)));
  if (busy.size) { const n = (await getCars()).filter(c => busy.has(c.id)).map(c => c.name); throw new AgencyError(`Location en cours ou à venir à Oran : ${n.join(', ')}. Ouvre la ville après, ou remets cette voiture à Oran.`); }
  a.open = true; s.hide = s.hide.filter(c => !ids.has(c)); for (const c of ids) s.since[c] ??= today(); return a;
});
const noClients = async (s: Store, id: string, what: string) => {
  const mine = new Set(Object.entries(s.cars).filter(([, v]) => v === id).map(([c]) => c)), n = (await liveBookings()).filter(b => mine.has(b.car_id)).length;
  if (n) throw new AgencyError(`${n} location${n > 1 ? 's' : ''} en cours ou à venir dans cette ville : ${what} après.`);
};
export const agencyClose = (id: string): Promise<Draft> => change(async s => { const a = must(s, id); await noClients(s, id, 'ferme-la'); a.open = false;
  // Ses voitures sont là-bas : elles ne reviennent pas toutes seules sur le site d'Oran
  s.hide = [...new Set([...s.hide, ...Object.keys(s.cars).filter(c => s.cars[c] === id)])]; return a; });
export const agencyDel = (id: string): Promise<{ ok: true }> => change(async s => {
  const a = must(s, id), real = new Set((await getCars()).map(c => c.id));
  for (const c of Object.keys(s.cars)) if (!real.has(c)) { delete s.cars[c]; s.hide = s.hide.filter(x => x !== c); }   // voiture supprimée du parc
  if (a.open) throw new AgencyError('Ferme d\'abord la ville aux clients.');
  if (Object.values(s.cars).includes(id)) throw new AgencyError('Remets d\'abord ses voitures à Oran ou dans une autre ville.');
  s.list = s.list.filter(x => x !== a); delete s.goals[id]; return { ok: true };
});
/** Donner une voiture à une ville (« oran » = retour à Oran). Refusé si un client l'a réservée : son contrat changerait de ville. */
/** hide (ville en préparation) : true = cachée du site, false = reste louée à Oran en attendant. Sans précision : rien ne change pour les clients. */
export const agencyCar = (carId: string, id: string, hide?: boolean): Promise<{ car: string; city: string }> => change(async s => {
  const car = (await getCars()).find(c => c.id === carId); if (!car) throw new AgencyError('Voiture introuvable.');
  const to = id === ORAN ? null : must(s, id), from = s.cars[carId] ?? ORAN;
  const left = s.list.find(a => a.id === from), setHide = () => { if (hide === undefined && from === id) return; s.hide = s.hide.filter(c => c !== carId); if (hide && to && !to.open) s.hide.push(carId); };
  if (from === id) { setHide(); return { car: car.name, city: to?.city ?? 'Oran' }; }
  if ((to?.open || left?.open) && (await liveBookings()).some(b => b.car_id === carId)) throw new AgencyError(`La ${car.name} a une location en cours ou à venir : change-la de ville après.`);
  if (to) s.cars[carId] = to.id; else delete s.cars[carId];
  if (to?.open) s.since[carId] = today(); else delete s.since[carId];
  setHide();
  if (left?.open && !steps(left, (await getCars()).filter(c => s.cars[c.id] === from)).find(x => x.id === 'cars')!.ok) throw new AgencyError(`C'est la dernière voiture ${deCity(left.city)}, qui est ouverte aux clients : ferme la ville d'abord.`);
  return { car: car.name, city: to?.city ?? 'Oran' };
});

/** Voiture qu'on vient de créer POUR une ville : rangée là-bas, et cachée tant que la ville n'est pas ouverte. Jamais louée à Oran par erreur. */
export const agencyNewCar = (carId: string, id: string): Promise<{ city: string; open: boolean }> => change(s => {
  const a = must(s, id); s.cars[carId] = a.id; if (a.open) s.since[carId] = today(); else s.hide.push(carId);
  return { city: a.city, open: a.open };
});
/** 20/12 : voiture supprimée du parc → elle sort aussi de sa ville (et du site). */
export const agencyForgetCar = (carId: string): Promise<void> => change(s => { delete s.cars[carId]; delete s.since[carId]; s.hide = s.hide.filter(c => c !== carId); });
/** Crée la ligne « cars » indisponible, la range, puis la rend disponible : à aucun moment un client ne la voit à Oran. */
export async function carToCity(carId: string, id: string, available: boolean): Promise<{ city: string; open: boolean }> {
  try {
    const r = await agencyNewCar(carId, id);
    if (available) { const { error } = await supabase.from('cars').update({ available: true }).eq('id', carId); if (error) throw new Error(error.message); }
    return r;
  } catch (e) { await supabase.from('cars').delete().eq('id', carId); throw e; }   // rien à moitié : il peut recommencer
}
/** Ville d'un texte (« Alger centre » → alger). null = pas dans la liste. */
export const cityIdOf = async (text?: string | null): Promise<string | null> => cityOf(text, (await read()).list);
export const agencyExists = async (id: string): Promise<boolean> => id === ORAN || (await read()).list.some(a => a.id === id);

/** Objectifs d'une ville. Champ vide ou 0 = objectif retiré. */
export const agencyGoals = (id: string, b: Record<string, unknown>): Promise<Goals> => change(s => {
  if (id !== ORAN) must(s, id);
  const g: Goals = { ...s.goals[id] };
  for (const k of Object.keys(GOALS) as GoalKey[]) if (k in b) {
    const raw = String(b[k] ?? '').replace(/\s/g, '').replace(',', '.'), n = Number(raw);
    if (raw && !(n >= 0 && n <= 1_000_000)) throw new AgencyError(`Objectif pas bon : « ${String(b[k])} ». Écris un nombre.`);
    if (Math.round(n) > 0) g[k] = Math.round(n); else delete g[k];
  }
  if (Object.keys(g).length) s.goals[id] = g; else delete s.goals[id];
  return g;
});
export async function agencyAssign(b: Record<string, unknown>): Promise<void> {
  const id = String(b['city'] ?? ''), city = id === ORAN ? 'Oran' : must(await read(), id).city;
  if (!(await setCity(String(b['kind'] ?? ''), String(b['id'] ?? ''), city))) throw new AgencyError('Fiche introuvable.');
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Tout ce qu'une ville a, pour les réponses de Dzaryx. */
function inside(v: Awaited<ReturnType<typeof agenciesView>>, id: string, full = false): string {
  const c = v.content?.cities[id]; if (!c) return '\n  Contenu de la ville illisible pour le moment : ne rien inventer.';
  const names = (l: string[]) => l.length ? `${l.length}${full ? ` (${l.slice(0, 25).join(', ')}${l.length > 25 ? '…' : ''})` : ''}` : 'aucun';
  const goals = c.goals.filter(g => g.target);
  return `\n  Partenaires : ${names(c.partners.map(p => `${p.name}${p.status === 'actif' ? '' : `, ${p.status}`}`))}. Biens : ${names(c.properties.map(p => p.title))}. Autos à vendre : ${names(c.sales.map(p => p.title))}. Services et activités : ${names(c.services.map(p => p.title))}.`
    + (full ? `\n  Voitures : ${v.cars.filter(x => x.agency === id).map(x => x.name).join(', ') || 'aucune'}.\n  Ce mois-ci : ${c.month.rentals} location(s), ${c.month.profit} € de bénéfice${c.month.profit_da ? ` + ${c.month.profit_da} DA` : ''}.` : '')
    + (goals.length ? `\n  Objectifs : ${goals.map(g => `${g.label.toLowerCase()}${g.month ? ' ce mois-ci' : ''} ${g.now} sur ${g.target}${g.unit ? ` ${g.unit}` : ''}`).join(' ; ')}.` : full ? '\n  Aucun objectif fixé.' : '');
}
function describe(v: Awaited<ReturnType<typeof agenciesView>>): string {
  return `Oran (principale, ouverte) : ${v.oran.cars} voitures, ${v.oran.bookings} locations en cours ou à venir.${inside(v, ORAN)}`
    + v.list.map(a => { const miss = a.steps.filter(s => !s.ok); return `\n${a.city}, ${a.country_name} : ${a.open ? 'OUVERTE aux clients' : 'en préparation, invisible pour les clients'}, ${a.cars.length} voiture(s)${a.open ? `, ${a.bookings} location(s)` : ''}.\n  Conditions : ${a.lines.join(' ')}${miss.length ? `\n  Il manque : ${miss.map(m => m.label).join(' ; ')}.` : a.open ? '' : '\n  Tout est prêt : il peut l\'ouvrir.'}${inside(v, a.id)}`; }).join('')
    + (v.list.length ? '' : `\nAucune autre ville pour l'instant. ${v.presets.length} villes d'Algérie et d'Espagne sont prêtes à ajouter.`)
    + (v.content?.loose.partners.length ? `\nPartenaires dont la ville n'est pas dans AGENCES : ${v.content.loose.partners.map(p => `${p.name} (${p.city})`).join(', ')}.` : '');
}
/** Outil agences (Kouider seulement). */
export async function agencesTool(input: Record<string, unknown>): Promise<string> {
  const act = String(input['action'] ?? 'voir'), v = await agenciesView(), want = norm(String(input['ville'] ?? '')), a = v.list.find(x => norm(x.city) === want || x.id === slug(want));
  try {
    const id = a?.id ?? (want === 'oran' ? ORAN : null);
    if (act === 'voir') return id ? `${a ? `${a.city}, ${a.country_name} : ${a.open ? 'OUVERTE aux clients' : 'en préparation, invisible pour les clients'}.` : 'Oran (principale, ouverte).'}${inside(v, id, true)}${a ? `\n  Conditions : ${a.lines.join(' ')}` : ''}` : want ? `❌ Ville introuvable. Dans la liste : ${['Oran', ...v.list.map(x => x.city)].join(', ')}.` : describe(v);
    if (act === 'objectif') {
      if (!id) return `❌ Pour quelle ville ? Dans la liste : ${['Oran', ...v.list.map(x => x.city)].join(', ')}.`;
      const F: Record<string, GoalKey> = { objectif_voitures: 'cars', objectif_partenaires: 'partners', objectif_biens: 'properties', objectif_locations_mois: 'rentals', objectif_benefice_mois: 'profit' };
      const b = Object.fromEntries(Object.entries(F).filter(([k]) => input[k] != null).map(([k, g]) => [g, input[k]]));
      if (!Object.keys(b).length) return '❌ Quel objectif ? Nombre de voitures, de partenaires, de biens, de locations par mois, ou bénéfice par mois en euros.';
      await agencyGoals(id, b); return `✅ Objectifs ${deCity(a?.city ?? 'Oran')} enregistrés.${inside(await agenciesView(), id)}`;
    }
    if (act === 'ajouter') { const d = await agencyAdd({ city: input['ville'], country: Object.entries(COUNTRIES).find(([k, c]) => [k, c.name.fr].map(norm).includes(norm(String(input['pays'] ?? ''))))?.[0] }); return `✅ ${d.city} ajoutée, en préparation (invisible pour les clients). ${d.airport ? `Aéroport proposé : ${d.airport}${d.iata ? ` (${d.iata})` : ''}, à vérifier. ` : ''}Il manque : ${steps(d, []).filter(s => !s.ok).map(s => s.label).join(' ; ')}.`; }
    if (act === 'voiture') {
      const q = norm(String(input['voiture'] ?? '')), m = v.cars.filter(c => q && (norm(c.name) === q || norm(c.name).includes(q))), pick = m.length === 1 ? m[0] : m.find(c => norm(c.name) === q);
      if (!pick) return m.length ? `❌ Plusieurs voitures : ${m.map(c => c.name).join(', ')}. Laquelle ?` : '❌ Voiture introuvable.';
      if (!a && want !== 'oran') return '❌ Cette ville n\'est pas dans la liste : ajoute-la d\'abord.';
      const hide = typeof input['cacher'] === 'boolean' ? input['cacher'] : undefined, r = await agencyCar(pick.id, a?.id ?? ORAN, hide);
      return !a || a.open ? `✅ ${r.car} est maintenant ${aCity(r.city)}.` : `✅ ${r.car} est prévue pour ${r.city}. ${hide ? 'Elle est cachée du site.' : 'Elle reste louée à Oran jusqu\'à l\'ouverture de la ville (il peut aussi la cacher du site).'}`;
    }
    const cond = condInput(input);
    if (act === 'conditions_pays') {
      const k = Object.entries(COUNTRIES).find(([c, x]) => [c, x.name.fr].map(norm).includes(norm(String(input['pays'] ?? ''))))?.[0]; if (!k) return '❌ Quel pays ?';
      const b = { ...(input['age_minimum'] != null ? { min_age: input['age_minimum'] } : {}), ...(typeof input['passeport_garde'] === 'boolean' ? { passport: input['passeport_garde'] } : {}), ...(Object.keys(cond).length ? { cond } : {}) };
      if (Object.keys(b).length) await countryEdit(k, b); const c = (await agenciesView()).countries.find(x => x.id === k)!;
      return k === 'DZ' ? 'L\'Algérie suit les conditions générales (outil conditions_location).' : `${Object.keys(b).length ? '✅ ' : ''}Conditions ${COUNTRIES[k]!.de}, suivies par ses villes : ${c.lines.join(' ')}`;
    }
    if (!a) return `❌ Ville introuvable. Dans la liste : ${['Oran', ...v.list.map(x => x.city)].join(', ')}.`;
    if (act === 'modifier') {
      const p: Record<string, unknown> = {}; const put = (k: string, f: string) => { if (input[k] != null && input[k] !== '') p[f] = input[k]; };
      put('adresse', 'address'); put('maps', 'maps_url'); put('whatsapp', 'whatsapp'); put('telephone', 'phone'); put('email', 'email'); put('aeroport', 'airport'); put('responsable', 'manager'); put('tel_responsable', 'manager_phone'); put('tribunal', 'court'); put('note', 'notes'); put('age_minimum', 'min_age');
      if (typeof input['passeport_garde'] === 'boolean') p['passport'] = input['passeport_garde'];
      const ok = String(input['confirme'] ?? '').split(/[,; ]+/).filter(k => k in CHECKS); if (ok.length) p['checks'] = Object.fromEntries(ok.map(k => [k, true]));
      if (Object.keys(cond).length) p['cond'] = cond;
      if (!Object.keys(p).length) return '❌ Rien à changer : dis-moi quoi (adresse, WhatsApp, téléphone, aéroport, responsable, âge minimum, passeport, caution, acompte, durée, kilomètres…).';
      await agencyEdit(a.id, p); return `✅ ${a.city} mise à jour.\n${describe(await agenciesView())}`;
    }
    if (act === 'ouvrir') { if (input['confirm'] !== true) return `Demande-lui confirmation : ouvrir ${a.city} la montre à tous les clients (site, réponses, Google). Puis rappelle avec confirm=true.`; await agencyOpen(a.id); return `✅ ${a.city} est ouverte : elle apparaît sur le site (quelques minutes) et dans les réponses aux clients.`; }
    if (act === 'fermer') { await agencyClose(a.id); return `✅ ${a.city} est fermée : les clients ne la voient plus.`; }
    if (act === 'supprimer') { if (input['confirm'] !== true) return `Demande-lui confirmation avant de supprimer ${a.city}, puis rappelle avec confirm=true.`; await agencyDel(a.id); return `✅ ${a.city} supprimée de la liste.`; }
    return '❌ Action inconnue.';
  } catch (e) { if (e instanceof AgencyError) return `❌ ${e.message}`; throw e; }
}
