/**
 * OPTIONS FIK (18/12/2026, Kouider : « rajoute des options auxquelles j'aurais pas pensé, au moins 70 »).
 *
 * Une seule page (OPTIONS) et un seul outil (options_fik) au lieu de 70 outils : le cerveau ne s'y perd pas.
 * Règles : calculé par le code sur les vraies données, rien d'inventé ; LECTURE SEULE (aucune option n'écrit, n'envoie ni ne modifie rien) ;
 * jamais de disponibilité dans un texte destiné à un client ; 1 jour = 24 h, le jour du retour ne compte pas.
 * L'associé passe par le même code : le client Supabase filtre déjà ce qu'il a le droit de voir.
 * Réglages de chacun dans app_kv `options:<acteur>` : favoris + envoi automatique (éteint par défaut, rangé dans le message groupé).
 */
import { condFor, minAgeFor, ruleText } from './rental-rules.js';
import { agencyOf, carPlace, isHidden, openAgencies } from './agencies-core.js';
import { supabase } from './supabase.js';
import { kvJson, kvPut } from './ai-util.js';
import { daysTxt } from './agencies-core.js';
import { computeBookingFinancials, dueOf, acompteOf, rentalDays } from './finance.js';
import { periodShare } from './phase5-finance.js';
import { inAssociateContext, assocCfg } from '../auth/associate.js';
import { sectionOpen, type SectionId } from '../auth/assoc-scope.js';
import { isPrivate } from './team-fik.js';
import { isDemoName, isFakePhone } from './relance-clients.js';
import { registerMore } from './options-fik-2.js';
import { MESSAGES, type Lang, type MsgCtx } from './options-messages.js';

// ── Types ───────────────────────────────────────────────────────────────────
export type FieldType = 'voiture' | 'nombre' | 'date' | 'texte' | 'client' | 'langue' | 'mois';
export interface Field { k: string; label: string; type: FieldType; def?: string | number; opt?: boolean }
export interface OptionResult { text: string; message?: string; phone?: string }
export interface Option { id: string; cat: Cat; title: string; hint: string; fields?: Field[]; auto?: boolean; run: (a: Args) => Promise<OptionResult | string> }
type Args = Record<string, unknown>;
export const CATS = ['Argent', 'Voitures', 'Clients', 'Messages prêts', 'Partenaires', 'Immobilier', 'Terrain', 'Site et avis', 'Publicité', 'Prospects', 'Équipe', 'Contrôles', 'Calendrier'] as const;
export type Cat = typeof CATS[number];

interface Car { id: string; name: string; base_price: number | null; resale_price: number | null; category: string | null; seats: number | null; fuel: string | null; transmission: string | null;
  available: boolean | null; description: string | null; image_url: string | null; created_at: string | null; insurance_expiry: string | null; technical_expiry: string | null; vignette_expiry: string | null }
interface Bk { id: string; car_id: string | null; client_name: string; client_email: string | null; client_phone: string | null; client_age: number | null; client_passport: string | null; start_date: string; end_date: string;
  final_price: number | null; status: string | null; notes: string | null; created_at: string | null; rented_by: string | null; payment_status: string | null; paid_amount: number | null; nb_days: number | null;
  client_price_per_day: number | null; owner_price_per_day: number | null; discount_applied: number | null; currency: string | null; client_lang: string | null }

// ── Outils de base ──────────────────────────────────────────────────────────
const DAY = 86_400_000;
export const todayDZ = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T12:00:00Z`) - Date.parse(`${a.slice(0, 10)}T12:00:00Z`)) / DAY);
const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const eur = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
const da = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} DA`;
const pct = (n: number) => `${Math.round(n)} %`;
const pl = (n: number, s: string, p = `${s}s`) => `${n.toLocaleString('fr-FR')} ${Math.abs(n) >= 2 ? p : s}`;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const phoneKey = (p?: string | null) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };
const ul = (l: string[], max = 25) => [...l.slice(0, max).map(x => `• ${x}`), ...(l.length > max ? [`… et ${l.length - max} de plus`] : [])].join('\n');
const rank = (l: string[], max = 20) => l.slice(0, max).map((x, i) => `${i + 1}. ${x}`).join('\n');
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v);

export class OptionError extends Error {}
function num(a: Args, k: string, def: number | null, label: string, min = 0, max = 1e9): number {
  const raw = a[k];
  if (raw == null || raw === '') { if (def == null) throw new OptionError(`Il me manque : ${label}.`); return def; }
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[\s€]/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new OptionError(`${label} : nombre entre ${min} et ${max.toLocaleString('fr-FR')} attendu.`);
  return n;
}
function date(a: Args, k: string, def: string): string {
  const raw = String(a[k] ?? '').trim(); if (!raw) return def;
  const m = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const v = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : raw;
  if (!isDate(v)) throw new OptionError('Date attendue, par exemple 25/12/2026.');
  return v;
}
function month(a: Args, k: string, def: string): string {
  const v = String(a[k] ?? '').trim() || def;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new OptionError('Mois attendu au format 2026-12.');
  return v;
}

async function read<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new OptionError('La base ne répond pas pour le moment, réessaie dans une minute.');   // jamais « 0 » à la place d'une panne
  return (data ?? []) as T[];
}
const getCars = () => read<Car>(supabase.from('cars').select('id,name,base_price,resale_price,category,seats,fuel,transmission,available,description,image_url,created_at,insurance_expiry,technical_expiry,vignette_expiry').order('name'));
const DEAD = /^(REJECTED|CANCELLED|CANCELED)$/i;
async function getBks(withDead = false): Promise<Bk[]> {
  const l = await read<Bk>(supabase.from('bookings').select('id,car_id,client_name,client_email,client_phone,client_age,client_passport,start_date,end_date,final_price,status,notes,created_at,rented_by,payment_status,paid_amount,nb_days,client_price_per_day,owner_price_per_day,discount_applied,currency,client_lang').order('start_date').limit(5000));
  return l.map(b => ({ ...b, client_name: (b.client_name ?? '').trim() || 'Sans nom' })).filter(b => withDead || !DEAD.test(b.status ?? ''));
}
/** Les locations de FIK (pas celles que le propriétaire loue lui-même), en euros. */
const fik = (l: Bk[]) => l.filter(b => (b.rented_by ?? 'Kouider') !== 'Houari' && (b.currency ?? 'EUR') === 'EUR' && !/^PENDING$/i.test(b.status ?? ''));
const fin = (b: Bk) => computeBookingFinancials(b);
const margin = (b: Bk) => fin(b).fik_margin;
const days = (b: Bk) => rentalDays(b.start_date, b.end_date, b.nb_days);
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
const carMargin = (c: Car) => c.resale_price != null && c.base_price != null ? c.resale_price - c.base_price : null;
const group = <T>(l: T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of l) { const k = f(x); m.set(k, [...(m.get(k) ?? []), x]); } return m; };
const counts = (l: string[]) => [...group(l, x => x)].map(([k, v]) => [k, v.length] as [string, number]).sort((a, b) => b[1] - a[1]);
const clientKey = (b: Bk) => phoneKey(b.client_phone) || norm(b.client_name);
const NO_BK = 'Aucune location enregistrée pour ce calcul.';

async function pickCar(a: Args, k = 'voiture'): Promise<Car> {
  const q = String(a[k] ?? '').trim(); if (!q) throw new OptionError('Choisis une voiture.');
  const cars = await getCars(), n = norm(q);
  const exact = cars.find(c => c.id === q || norm(c.name) === n); if (exact) return exact;
  const l = cars.filter(c => n.split(' ').every(w => norm(c.name).split(' ').some(x => x.startsWith(w))));
  if (l.length === 1) return l[0]!;
  throw new OptionError(l.length ? `Laquelle : ${l.map(c => c.name).join(', ')} ?` : `Je ne trouve pas « ${q} » dans le parc.`);
}
async function pickBooking(a: Args): Promise<{ b: Bk; car: string }> {
  const q = String(a['client'] ?? '').trim(); if (!q) throw new OptionError('Choisis un client.');
  const [bks, cars] = await Promise.all([getBks(), getCars()]);
  const byId = bks.find(b => b.id === q), pk = phoneKey(q), n = norm(q);
  const hit = byId ? [byId] : bks.filter(b => (pk && phoneKey(b.client_phone) === pk) || (n && n.split(' ').every(w => norm(b.client_name).split(' ').includes(w))));
  if (!hit.length) throw new OptionError(`Je ne trouve pas de location au nom de « ${q} ».`);
  if (new Set(hit.map(clientKey)).size > 1) throw new OptionError(`Plusieurs clients correspondent : ${[...new Set(hit.map(b => b.client_name))].join(', ')}. Donne le nom complet.`);
  // sa location en cours ou à venir, sinon la dernière
  const t = todayDZ(), b = hit.find(x => x.end_date.slice(0, 10) >= t) ?? hit[hit.length - 1]!;
  return { b, car: cars.find(c => c.id === b.car_id)?.name ?? 'voiture' };
}
const lang = (a: Args, b?: Bk): Lang => { const v = String(a['langue'] ?? '').toLowerCase() || (b?.client_lang ?? 'fr'); return v.startsWith('en') ? 'en' : v.startsWith('ar') ? 'ar' : 'fr'; };

// ── Champs réutilisés ───────────────────────────────────────────────────────
const F = {
  car: { k: 'voiture', label: 'Voiture', type: 'voiture' } as Field, client: { k: 'client', label: 'Client', type: 'client' } as Field,
  lang: { k: 'langue', label: 'Langue', type: 'langue', def: 'fr' } as Field,
  n: (k: string, label: string, def?: number, opt = false): Field => ({ k, label, type: 'nombre', ...(def != null ? { def } : {}), ...(opt ? { opt } : {}) }),
};
const O: Option[] = [];
const opt = (cat: Cat, id: string, title: string, hint: string, run: Option['run'], fields?: Field[], auto = !fields?.length) => O.push({ id, cat, title, hint, run, ...(fields ? { fields } : {}), auto });

// ── ARGENT ──────────────────────────────────────────────────────────────────
opt('Argent', 'objectif_jours', 'Combien de jours louer pour mon objectif', 'Ex. 1 000 € de bénéfice = combien de jours', async a => {
  const goal = num(a, 'objectif', 1000, 'Objectif en €', 1);
  const [cars, bks] = await Promise.all([getCars(), getBks()]);
  const ms = cars.map(carMargin).filter((x): x is number => x != null && x > 0);
  const done = fik(bks).filter(b => margin(b) != null), d = sum(done, days), real = d ? sum(done, b => margin(b)!) / d : 0;
  if (!ms.length) return 'Il manque les prix des voitures pour calculer.';
  const cat = sum(ms, x => x) / ms.length;
  const need = (x: number) => Math.ceil(goal / x);
  return `Objectif : ${eur(goal)} de bénéfice\n\n• Avec tes prix affichés (${eur(cat)} de bénéfice par jour en moyenne) : ${pl(need(cat), 'jour')} de location`
    + (real > 0 ? `\n• Au rythme réel de tes ${pl(done.length, 'location')} (${eur(real)} par jour) : ${pl(need(real), 'jour')}` : '')
    + `\n\nRéparti sur ${pl(cars.length, 'voiture')} : environ ${pl(Math.ceil(need(real > 0 ? real : cat) / cars.length), 'jour')} par voiture.`;
}, [F.n('objectif', 'Objectif de bénéfice (€)', 1000)]);
opt('Argent', 'prix_plancher', 'Prix le plus bas par voiture', 'Le prix sous lequel ne jamais descendre', async a => {
  const min = num(a, 'minimum', 5, 'Bénéfice minimum par jour', 0, 1000);
  const l = (await getCars()).filter(c => c.base_price != null);
  return `Prix à ne pas dépasser vers le bas pour garder ${eur(min)} par jour :\n${ul(l.map(c => `${c.name} : ${eur(c.base_price! + min)}${c.resale_price != null ? (c.resale_price >= c.base_price! + min ? ` (affiché ${eur(c.resale_price)}, remise possible ${eur(c.resale_price - c.base_price! - min)})` : ` ⚠️ affiché ${eur(c.resale_price)}, déjà en dessous`) : ''}`))}`;
}, [F.n('minimum', 'Bénéfice minimum par jour (€)', 5)]);
opt('Argent', 'remise_max', 'Quelle remise je peux accepter', 'Avant de dire oui au client', async a => {
  const c = await pickCar(a), d = num(a, 'jours', 7, 'Nombre de jours', 1, 365), min = num(a, 'minimum', 3, 'Bénéfice minimum par jour', 0, 1000);
  if (c.base_price == null || c.resale_price == null) return `Il manque un prix pour ${c.name}.`;
  const floor = c.base_price + min, r = c.resale_price - floor;
  if (r <= 0) return `${c.name} : aucune remise possible. À ${eur(c.resale_price)} par jour, tu gagnes ${eur(c.resale_price - c.base_price)}.`;
  return `${c.name}, ${pl(d, 'jour')} à ${eur(c.resale_price)} = ${eur(c.resale_price * d)}\n\n• Prix le plus bas : ${eur(floor)} par jour, soit ${eur(floor * d)}\n• Remise maximum : ${eur(r * d)} (${pct(r / c.resale_price * 100)})\n• Ton bénéfice : ${eur((c.resale_price - c.base_price) * d)} sans remise, ${eur(min * d)} au plus bas`;
}, [F.car, F.n('jours', 'Nombre de jours', 7), F.n('minimum', 'Bénéfice minimum par jour (€)', 3)]);
opt('Argent', 'simuler_location', 'Simuler une location', 'Total client, acompte, propriétaire, bénéfice', async a => {
  const c = await pickCar(a), d = num(a, 'jours', 7, 'Nombre de jours', 1, 365), p = num(a, 'prix', c.resale_price, 'Prix par jour', 1, 5000);
  const total = p * d, own = c.base_price != null ? c.base_price * d : null, k = condFor(c.id);
  return `${c.name}, ${pl(d, 'jour')} à ${eur(p)} par jour\n\n• Le client paie : ${eur(total)}\n${k.advance ? `• Acompte (${daysTxt(k.advance)}) : ${eur(Math.min(total, p * k.advance))}\n• Solde à la remise : ${eur(Math.max(0, total - p * k.advance))}` : '• Pas d\'acompte : il paie comme il veut'}`
    + (own != null ? `\n• Part du propriétaire : ${eur(own)}\n• Bénéfice FIK : ${eur(total - own)}${total <= own ? ' ⚠️ tu ne gagnes rien à ce prix' : ''}` : '\n• Prix propriétaire inconnu : bénéfice impossible à calculer')
    + (d < k.min_days ? `\n\nAttention : le site demande ${daysTxt(k.min_days)} minimum.` : '');
}, [F.car, F.n('jours', 'Nombre de jours', 7), F.n('prix', 'Prix par jour (vide = prix affiché)', undefined, true)]);
opt('Argent', 'classement_marge', 'Voitures qui rapportent le plus par jour', 'Classement de tout le parc', async () => {
  const l = (await getCars()).map(c => ({ c, m: carMargin(c) })).filter((x): x is { c: Car; m: number } => x.m != null).sort((a, b) => b.m - a.m);
  return l.length ? rank(l.map(x => `${x.c.name} : ${eur(x.m)} par jour (${pct(x.m / x.c.resale_price! * 100)} du prix)`), 50) : 'Aucun prix complet dans le parc.';
});
opt('Argent', 'marges_faibles', 'Voitures qui rapportent trop peu', 'Celles à renégocier ou à augmenter', async a => {
  const s = num(a, 'seuil', 7, 'Seuil', 0, 1000);
  const l = (await getCars()).map(c => ({ c, m: carMargin(c) })).filter(x => x.m != null && x.m < s).sort((x, y) => x.m! - y.m!);
  return l.length ? `${pl(l.length, 'voiture')} sous ${eur(s)} par jour :\n${ul(l.map(x => `${x.c.name} : ${eur(x.m!)} → à ${eur(x.c.base_price! + s)} par jour, tu atteins ${eur(s)}`))}` : `Toutes tes voitures rapportent au moins ${eur(s)} par jour.`;
}, [F.n('seuil', 'Bénéfice minimum voulu par jour (€)', 7)], true);
opt('Argent', 'benefice_moyen', 'Mes vraies moyennes', 'Par jour, par location, par client', async () => {
  const l = fik(await getBks()), ok = l.filter(b => margin(b) != null); if (!ok.length) return NO_BK;
  const d = sum(ok, days), m = sum(ok, b => margin(b)!), ca = sum(ok, b => fin(b).final_price ?? 0);
  return `Sur ${pl(ok.length, 'location')} :\n• Durée moyenne : ${(d / ok.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jours\n• Payé par le client : ${eur(ca / ok.length)} en moyenne, ${eur(ca / d)} par jour\n• Bénéfice : ${eur(m / ok.length)} par location, ${eur(m / d)} par jour\n• Sur 100 € payés, il te reste ${eur(m / ca * 100)}`
    + (l.length > ok.length ? `\n\n${pl(l.length - ok.length, 'location')} sans prix complet, non comptée(s).` : '');
});
const inMonth = (l: Bk[], ym: string) => {
  const from = `${ym}-01`, to = add(`${ym === '9999-12' ? ym : new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 1)).toISOString().slice(0, 7)}-01`, -1);
  const part = l.map(b => ({ b, s: b.start_date.slice(0, 10) <= to && b.end_date.slice(0, 10) >= from ? periodShare(b.start_date, b.end_date, from, to) : 0 })).filter(x => x.s > 0);
  return { n: part.length, ca: sum(part, x => (fin(x.b).final_price ?? 0) * x.s), m: sum(part, x => (margin(x.b) ?? 0) * x.s), d: sum(part, x => days(x.b) * x.s) };
};
opt('Argent', 'comparer_mois', 'Comparer deux mois', 'Locations, encaissements, bénéfice', async a => {
  const t = todayDZ().slice(0, 7), prev = add(`${t}-01`, -1).slice(0, 7), m1 = month(a, 'mois1', t), m2 = month(a, 'mois2', prev);
  const l = fik(await getBks()), x = inMonth(l, m1), y = inMonth(l, m2);
  const line = (n: string, p: number, q: number, f: (v: number) => string) => `• ${n} : ${f(p)} contre ${f(q)}${q ? ` (${p >= q ? '+' : ''}${pct((p - q) / q * 100)})` : ''}`;
  return `${monthName(m1)} contre ${monthName(m2)}\n\n${[line('Locations', x.n, y.n, String), line('Jours loués', x.d, y.d, v => String(Math.round(v))), line('Payé par les clients', x.ca, y.ca, eur), line('Bénéfice FIK', x.m, y.m, eur)].join('\n')}\n\nUne location à cheval sur deux mois est répartie jour par jour.`;
}, [{ k: 'mois1', label: 'Premier mois (vide = ce mois)', type: 'mois', opt: true }, { k: 'mois2', label: 'Deuxième mois (vide = mois dernier)', type: 'mois', opt: true }], true);
opt('Argent', 'mois_par_mois', 'Mon année mois par mois', 'Le meilleur mois, le plus calme', async () => {
  const y = todayDZ().slice(0, 4), l = fik(await getBks()), now = Number(todayDZ().slice(5, 7));
  const r = Array.from({ length: now }, (_, i) => { const ym = `${y}-${String(i + 1).padStart(2, '0')}`; return { ym, ...inMonth(l, ym) }; });
  if (!r.some(x => x.n)) return NO_BK;
  const best = [...r].sort((a, b) => b.m - a.m)[0]!;
  return `${r.map(x => `• ${monthName(x.ym)} : ${x.n ? `${eur(x.m)} de bénéfice, ${pl(Math.round(x.d), 'jour loué', 'jours loués')}` : 'rien'}`).join('\n')}\n\nTotal : ${eur(sum(r, x => x.m))} de bénéfice. Meilleur mois : ${monthName(best.ym)}.`;
});
opt('Argent', 'durees', 'Locations courtes ou longues ?', 'Ce qui rapporte le plus', async () => {
  const ok = fik(await getBks()).filter(b => margin(b) != null); if (!ok.length) return NO_BK;
  const g = [['Moins de 7 jours', 0, 6], ['7 à 13 jours', 7, 13], ['14 jours et plus', 14, 9999]] as const;
  return `${g.map(([n, x, z]) => { const l = ok.filter(b => days(b) >= x && days(b) <= z), d = sum(l, days), m = sum(l, b => margin(b)!); return `• ${n} : ${l.length ? `${pl(l.length, 'location')}, ${eur(m / l.length)} chacune, ${eur(m / d)} par jour` : 'aucune'}`; }).join('\n')}\n\nUne location longue, c'est un seul départ et un seul retour à faire.${ok.length < 20 ? `\nSeulement ${ok.length} locations : c'est une tendance, pas une certitude.` : ''}`;
});
opt('Argent', 'du_proprietaires', 'Ce qui revient aux propriétaires', 'Locations en cours et à venir', async () => {
  const t = todayDZ(), [bks, cars] = await Promise.all([getBks(), getCars()]);
  const l = fik(bks).filter(b => b.end_date.slice(0, 10) >= t); if (!l.length) return 'Aucune location en cours ou à venir enregistrée.';
  const own = await import('./fik-split.js').then(m => m.carOwners());
  return `${[...group(l, b => own.get(b.car_id ?? '')?.name ?? 'Propriétaire non noté')].map(([n, v]) => `${n} : ${eur(sum(v, b => fin(b).owner_total ?? 0))}\n${ul(v.map(b => `${cars.find(c => c.id === b.car_id)?.name ?? '?'}, ${fr(b.start_date)} → ${fr(b.end_date)} : ${fin(b).owner_total != null ? eur(fin(b).owner_total!) : 'prix propriétaire manquant'}`))}`).join('\n\n')}`;
});
opt('Argent', 'entrees_30j', 'Argent attendu dans les 30 jours', 'Ce que les clients doivent encore payer', async () => {
  const t = todayDZ(), l = fik(await getBks()).filter(b => b.start_date.slice(0, 10) >= t && b.start_date.slice(0, 10) <= add(t, 30) && dueOf(b) > 0);
  return l.length ? `${eur(sum(l, dueOf))} attendus :\n${ul(l.map(b => `${b.client_name}, le ${fr(b.start_date)} : ${eur(dueOf(b))}`))}` : 'Aucun paiement attendu sur les locations enregistrées des 30 prochains jours.';
});
opt('Argent', 'jours_vides', 'Ce que coûtent les jours sans location', 'Sur les 30 prochains jours', async () => {
  const t = todayDZ(), to = add(t, 29), [cars, bks] = await Promise.all([getCars(), getBks()]);
  const r = cars.map(c => { const taken = new Set<string>(); for (const b of bks.filter(x => x.car_id === c.id)) for (let d = b.start_date.slice(0, 10); d < b.end_date.slice(0, 10); d = add(d, 1)) if (d >= t && d <= to) taken.add(d); return { c, free: 30 - taken.size, m: carMargin(c) ?? 0 }; }).sort((a, b) => b.free * b.m - a.free * a.m);
  return `D'après les locations enregistrées, si rien ne change : ${eur(sum(r, x => x.free * x.m))} de bénéfice possible non réalisé.\n\n${rank(r.map(x => `${x.c.name} : ${pl(x.free, 'jour')} sans location, soit ${eur(x.free * x.m)}`), 8)}\n\nLes voitures louées directement par le propriétaire ou pas encore saisies ne sont pas vues ici.`;
});
opt('Argent', 'hausse_prix', 'Et si j\'augmente de quelques euros ?', 'L\'effet sur une année comme celle-ci', async a => {
  const e = num(a, 'euros', 2, 'Hausse par jour', 0.5, 200), y = todayDZ().slice(0, 4), l = fik(await getBks()).filter(b => b.start_date.startsWith(y)); if (!l.length) return NO_BK;
  const d = sum(l, days), m = sum(l, b => margin(b) ?? 0), avg = m / d;
  return `+${eur(e)} par jour sur les ${pl(d, 'jour loué', 'jours loués')} de ${y} :\n• Bénéfice : ${eur(m)} → ${eur(m + d * e)} (+${eur(d * e)})${avg > 0 ? `\n• Tu pourrais perdre jusqu'à ${pct(e / (avg + e) * 100)} des jours de location et gagner encore autant qu'avant` : ''}`;
}, [F.n('euros', 'Hausse par jour (€)', 2)]);
opt('Argent', 'prix_dinars', 'Mes prix en dinars', 'Toutes les voitures, au taux du marché', async a => {
  const r = await import('./exchange-rates.js').then(m => m.getRates()).catch(() => null);
  const given = a['taux'] != null && a['taux'] !== '', par = r?.parallel?.eur_to_dzd ?? null;
  const rate = given ? num(a, 'taux', null, 'Taux', 50, 2000) : par; const off = r?.official?.eur_to_dzd;
  if (!rate) throw new OptionError(`Je n'ai pas le taux du marché en ce moment${off ? ` (officiel : 1 € = ${off} DA)` : ''}. Donne-moi ton taux, par exemple 280.`);
  return `1 € = ${rate.toLocaleString('fr-FR')} DA (${given ? 'ton taux' : 'taux du marché'})\n\n${ul((await getCars()).filter(c => c.resale_price).map(c => `${c.name} : ${da(c.resale_price! * rate)} par jour (${eur(c.resale_price!)})`), 50)}`;
}, [F.n('taux', 'Taux : 1 € = … DA (vide = marché)', undefined, true)]);
opt('Argent', 'grille_long_sejour', 'Grille de prix long séjour', '7, 14, 21 et 30 jours avec remise', async a => {
  const c = await pickCar(a); if (c.base_price == null || c.resale_price == null) return `Il manque un prix pour ${c.name}.`;
  return `${c.name} (prix affiché ${eur(c.resale_price)}) :\n\n${([[7, 0], [14, 4], [21, 7], [30, 10]] as const).map(([d, r]) => { const p = Math.max(c.base_price! + 1, Math.round(c.resale_price! * (1 - r / 100))); return `• ${d} jours : ${eur(p)} par jour = ${eur(p * d)}, bénéfice ${eur((p - c.base_price!) * d)}`; }).join('\n')}\n\nProposition de calcul, pas un tarif enregistré. Le prix ne descend jamais sous celui du propriétaire + 1 €.`;
}, [F.car]);
opt('Argent', 'acheter_ou_louer', 'Acheter ma propre voiture : rentable quand ?', 'Comparé à celle d\'un partenaire', async a => {
  const p = num(a, 'achat', null, 'Prix d\'achat', 1), j = num(a, 'prix', 40, 'Prix client par jour', 1, 5000), f = num(a, 'frais', 100, 'Frais par mois', 0, 100000), d = num(a, 'jours', 15, 'Jours loués par mois', 1, 31);
  const net = j * d - f; if (net <= 0) return `Avec ${pl(d, 'jour')} par mois à ${eur(j)}, les frais mangent tout : la voiture ne se rembourse jamais.`;
  const mo = p / net;
  return `Voiture à ${eur(p)}, louée ${pl(d, 'jour')} par mois à ${eur(j)} :\n• Il te reste ${eur(net)} par mois après ${eur(f)} de frais\n• Elle est remboursée en ${mo.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois (${pl(Math.ceil(mo * d), 'jour')} de location)\n\nCalcul simple : il ne compte ni la revente, ni une grosse panne, ni les mois vides.`;
}, [F.n('achat', 'Prix d\'achat (€)'), F.n('prix', 'Prix client par jour (€)', 40), F.n('jours', 'Jours loués par mois', 15), F.n('frais', 'Frais par mois (€)', 100)]);

// ── VOITURES ────────────────────────────────────────────────────────────────
opt('Voitures', 'palmares', 'Palmarès des voitures', 'Jours loués et bénéfice réel de chacune', async () => {
  const [cars, bks] = await Promise.all([getCars(), getBks()]);
  const r = cars.map(c => { const l = fik(bks).filter(b => b.car_id === c.id); return { c, n: l.length, d: sum(l, days), m: sum(l, b => margin(b) ?? 0) }; }).filter(x => x.n).sort((a, b) => b.m - a.m);
  return r.length ? rank(r.map(x => `${x.c.name} : ${eur(x.m)}, ${pl(x.n, 'location')}, ${pl(x.d, 'jour')}`)) : NO_BK;
});
opt('Voitures', 'jamais_louees', 'Voitures jamais louées par FIK', 'À pousser ou à retirer', async () => {
  const [cars, bks] = await Promise.all([getCars(), getBks()]), l = cars.filter(c => !fik(bks).some(b => b.car_id === c.id));
  return l.length ? `${pl(l.length, 'voiture')} sur ${cars.length} :\n${ul(l.map(c => `${c.name}${carMargin(c) != null ? ` (${eur(carMargin(c)!)} par jour de bénéfice)` : ''}`))}` : 'Toutes les voitures ont déjà été louées au moins une fois.';
});
opt('Voitures', 'derniere_location', 'Depuis quand chaque voiture n\'a pas tourné', 'La plus oubliée en premier', async () => {
  const t = todayDZ(), [cars, bks] = await Promise.all([getCars(), getBks()]);
  const r = cars.map(c => { const l = fik(bks).filter(b => b.car_id === c.id); const cur = l.some(b => b.start_date.slice(0, 10) <= t && b.end_date.slice(0, 10) >= t); const last = l.map(b => b.end_date.slice(0, 10)).filter(d => d < t).sort().pop(); return { c, cur, d: last ? gap(last, t) : null }; }).sort((a, b) => Number(a.cur) - Number(b.cur) || (b.d ?? 1e9) - (a.d ?? 1e9));
  return r.length ? ul(r.map(x => `${x.c.name} : ${x.cur ? 'louée en ce moment' : x.d == null ? 'jamais louée' : `il y a ${pl(x.d, 'jour')}`}`), 50) : 'Aucune voiture.';
});
opt('Voitures', 'fiches_incompletes', 'Fiches voitures à compléter', 'Photo, description, prix, places…', async () => {
  const l = (await getCars()).map(c => ({ c, m: [!c.image_url && 'photo', !(c.description ?? '').trim() && 'description', c.resale_price == null && 'prix client', c.base_price == null && 'prix propriétaire', !c.seats && 'places', !c.fuel && 'carburant', !c.transmission && 'boîte', !c.category && 'catégorie'].filter(Boolean) })).filter(x => x.m.length);
  return l.length ? ul(l.map(x => `${x.c.name} : il manque ${x.m.join(', ')}`)) : 'Toutes les fiches sont complètes.';
});
opt('Voitures', 'photos_voitures', 'Nombre de photos par voiture', 'Au moins 4 angles rassurent un client', async () => {
  const [cars, ph] = await Promise.all([getCars(), read<{ car_id: string; url: string }>(supabase.from('car_photos').select('car_id,url'))]);
  const r = cars.map(c => ({ c, n: new Set([...(c.image_url ? [c.image_url] : []), ...ph.filter(p => p.car_id === c.id).map(p => p.url)]).size })).sort((a, b) => a.n - b.n);
  return `${pl(r.filter(x => x.n < 4).length, 'voiture')} avec moins de 4 photos.\n${ul(r.map(x => `${x.c.name} : ${pl(x.n, 'photo')}`), 50)}`;
});
opt('Voitures', 'comparer_voitures', 'Comparer deux voitures', 'Prix, bénéfice, places, historique', async a => {
  const [x, y, bks] = await Promise.all([pickCar(a), pickCar(a, 'voiture2'), getBks()]);
  const v = (c: Car) => { const l = fik(bks).filter(b => b.car_id === c.id); return `${c.name}\n• ${c.resale_price != null ? eur(c.resale_price) : '?'} par jour, bénéfice ${carMargin(c) != null ? eur(carMargin(c)!) : '?'}\n• ${c.seats ?? '?'} places, ${c.fuel?.toLowerCase() ?? '?'}, boîte ${c.transmission?.toLowerCase() ?? '?'}\n• ${l.length ? `${pl(l.length, 'location')}, ${pl(sum(l, days), 'jour')}` : 'jamais louée'}`; };
  const d = (carMargin(x) ?? 0) - (carMargin(y) ?? 0);
  return `${v(x)}\n\n${v(y)}\n\n${d === 0 ? 'Même bénéfice par jour.' : `La plus rentable pour toi : ${(d > 0 ? x : y).name} (+${eur(Math.abs(d))} par jour).`}`;
}, [F.car, { k: 'voiture2', label: 'Deuxième voiture', type: 'voiture' }]);
opt('Voitures', 'trouver_voiture', 'Quelle voiture pour ce client ?', 'Selon le nombre de personnes et le budget', async a => {
  const p = num(a, 'personnes', null, 'Nombre de personnes', 1, 60), b = num(a, 'budget', 1e6, 'Budget par jour', 1);
  const cars = await getCars(), l = cars.filter(c => (c.seats ?? 0) >= p && c.resale_price != null && c.resale_price <= b).sort((x, y) => (carMargin(y) ?? 0) - (carMargin(x) ?? 0));
  if (!l.length) { const c = cars.filter(x => (x.seats ?? 0) >= p && x.resale_price != null).sort((x, y) => x.resale_price! - y.resale_price!)[0]; return c ? `Rien sous ${eur(b)} pour ${pl(p, 'personne')}. La moins chère : ${c.name} à ${eur(c.resale_price!)}.` : `Aucune voiture du parc pour ${pl(p, 'personne')}.`; }
  return `La plus rentable pour toi en premier :\n${rank(l.map(c => `${c.name} : ${c.seats} places, ${eur(c.resale_price!)} par jour${carMargin(c) != null ? `, bénéfice ${eur(carMargin(c)!)}` : ''}`))}\n\nVérifie les dates avant de proposer.`;
}, [F.n('personnes', 'Nombre de personnes', 5), F.n('budget', 'Budget max par jour (€)', undefined, true)]);
opt('Voitures', 'repartition', 'Ce qu\'il y a dans mon parc', 'Catégories, boîtes, carburants, prix', async () => {
  const c = await getCars(); if (!c.length) return 'Aucune voiture.'; const f = (k: (x: Car) => string | null) => counts(c.map(x => (k(x) ?? 'non noté').toLowerCase())).map(([n, v]) => `${n} ${v}`).join(', '), p = c.map(x => x.resale_price).filter((x): x is number => x != null);
  return `${pl(c.length, 'voiture')}\n• Catégories : ${f(x => x.category)}\n• Boîtes : ${f(x => x.transmission)}\n• Carburants : ${f(x => x.fuel)}${p.length ? `\n• Prix : de ${eur(Math.min(...p))} à ${eur(Math.max(...p))}, ${eur(sum(p, x => x) / p.length)} en moyenne` : ''}\n• 7 places ou plus : ${c.filter(x => (x.seats ?? 0) >= 7).map(x => x.name).join(', ') || 'aucune'}`;
});
const specs = (c: Car, l: Lang): string => {
  const auto = /^auto/i.test(c.transmission ?? ''), diesel = /diesel/i.test(c.fuel ?? '');
  return (l === 'fr' ? [c.seats && `${c.seats} places`, c.transmission && (auto ? 'boîte automatique' : 'boîte manuelle'), c.fuel && (diesel ? 'diesel' : c.fuel.toLowerCase())]
    : l === 'en' ? [c.seats && `${c.seats} seats`, c.transmission && (auto ? 'automatic' : 'manual'), c.fuel && (diesel ? 'diesel' : /essence/i.test(c.fuel) ? 'petrol' : c.fuel.toLowerCase())]
      : [c.seats && `${c.seats} مقاعد`, c.transmission && (auto ? 'أوتوماتيك' : 'عادي'), c.fuel && (diesel ? 'ديزل' : /essence/i.test(c.fuel) ? 'بنزين' : c.fuel)]).filter(Boolean).join(l === 'ar' ? '، ' : ', ');
};
const INCL: Record<Lang, string> = {
  fr: 'Assurance comprise, kilométrage illimité, aucune caution. Remise gratuite à l\'aéroport d\'Oran. Conducteur de 35 ans minimum.\nEnvoyez-nous vos dates et nous vérifions pour vous.',
  en: 'Insurance included, unlimited mileage, no security deposit. Free handover at Oran airport. Minimum driver age 35.\nSend us your dates and we will check for you.',
  ar: 'التأمين مشمول، كيلومترات غير محدودة، بدون ضمان. التسليم مجاني في مطار وهران. عمر السائق 35 سنة على الأقل.\nأرسل لنا التواريخ ونتحقق لك.',
};
const PER: Record<Lang, string> = { fr: 'par jour', en: 'per day', ar: 'لليوم' };
opt('Voitures', 'fiche_client', 'Fiche d\'une voiture à envoyer', 'Français, anglais ou arabe', async a => {
  const c = await pickCar(a), l = lang(a); const t = `${c.name}\n${specs(c, l)}${c.resale_price != null ? `\n${eur(c.resale_price)} ${PER[l]}` : ''}\n\n${ruleText(INCL[l], c.id)}`;
  return { text: 'Fiche prête. Elle ne promet pas que la voiture est disponible.', message: t };
}, [F.car, F.lang]);
opt('Voitures', 'catalogue', 'Liste de toutes les voitures à envoyer', 'Avec les prix, dans la langue du client', async a => {
  const l = lang(a), c = (await getCars()).filter(x => x.resale_price != null && x.available !== false && !isHidden(x.id)).sort((x, y) => x.resale_price! - y.resale_price!);
  return { text: `${pl(c.length, 'voiture')}, de la moins chère à la plus chère.`, message: `${(openAgencies().length ? { fr: 'Nos voitures', en: 'Our cars', ar: 'سياراتنا' } : { fr: 'Nos voitures à Oran', en: 'Our cars in Oran', ar: 'سياراتنا في وهران' })[l]}\n\n${c.map(x => `• ${x.name}${agencyOf(x.id) ? `, ${agencyOf(x.id)![l === 'fr' ? 'city' : l === 'en' ? 'city_en' : 'city_ar']}` : ''} (${specs(x, l)}) : ${eur(x.resale_price!)} ${PER[l]}`).join('\n')}\n\n${INCL[l]}` };
}, [F.lang]);
opt('Voitures', 'papiers', 'Papiers des voitures', 'Assurance, contrôle technique, vignette', async () => {
  const t = todayDZ(), c = await getCars(), P = [['assurance', 'insurance_expiry'], ['contrôle technique', 'technical_expiry'], ['vignette', 'vignette_expiry']] as const;
  const known = c.flatMap(x => P.filter(([, k]) => x[k]).map(([n, k]) => ({ n: x.name, p: n, d: String(x[k]).slice(0, 10) }))).sort((a, b) => a.d.localeCompare(b.d)), miss = c.length * 3 - known.length;
  return `${known.length ? ul(known.map(x => `${x.n}, ${x.p} : ${x.d < t ? `⚠️ expiré depuis le ${fr(x.d)}` : `${fr(x.d)}, dans ${pl(gap(t, x.d), 'jour')}`}`)) : 'Aucune date enregistrée pour le moment.'}${miss ? `\n\n${pl(miss, 'date inconnue', 'dates inconnues')} : dis-moi par exemple « assurance de la Creta jusqu'au 12/03/2027 » et je te préviendrai avant.` : ''}`;
});

// ── CLIENTS ─────────────────────────────────────────────────────────────────
const real = (l: Bk[]) => l.filter(b => !isDemoName(b.client_name));
const perClient = (l: Bk[]) => [...group(real(fik(l)), clientKey).values()].map(v => ({ name: v[v.length - 1]!.client_name, v, n: v.length, d: sum(v, days), m: sum(v, b => margin(b) ?? 0), last: v.map(b => b.end_date.slice(0, 10)).sort().pop()! }));
opt('Clients', 'fideles', 'Clients fidèles', 'Ceux qui sont revenus', async () => {
  const l = perClient(await getBks()).filter(c => c.n >= 2).sort((a, b) => b.n - a.n || b.m - a.m);
  return l.length ? ul(l.map(c => `${c.name} : ${pl(c.n, 'location')}, ${pl(c.d, 'jour')}, dernière fin le ${fr(c.last)}`)) : 'Aucun client n\'est encore revenu deux fois.';
});
opt('Clients', 'meilleurs_clients', 'Clients qui rapportent le plus', 'Bénéfice réel par client', async () => {
  const l = perClient(await getBks()).sort((a, b) => b.m - a.m); return l.length ? rank(l.map(c => `${c.name} : ${eur(c.m)} de bénéfice, ${pl(c.d, 'jour')}`), 15) : NO_BK;
});
opt('Clients', 'a_reprendre', 'Anciens clients à recontacter', 'Contents, mais pas revus depuis longtemps', async a => {
  const t = todayDZ(), n = num(a, 'jours', 60, 'Nombre de jours', 1, 3650), l = perClient(await getBks()).filter(c => gap(c.last, t) >= n && !c.v.some(b => b.end_date.slice(0, 10) >= t)).sort((x, y) => y.m - x.m);
  return l.length ? `${ul(l.map(c => `${c.name} : il y a ${pl(gap(c.last, t), 'jour')}${c.v.some(b => phoneKey(b.client_phone)) ? '' : ' (pas de téléphone)'}`))}\n\nL'option « Reprendre un ancien client » prépare le message.` : `Aucun ancien client sans nouvelle depuis ${pl(n, 'jour')}.`;
}, [F.n('jours', 'Depuis au moins … jours', 60)], true);
interface Doc { booking_id: string | null; client_phone: string | null; client_name: string | null; type: string | null; extracted_data: Record<string, unknown> | null }
/** Documents des seuls clients visibles (l'associé ne voit que les siens). */
async function docsFor(bks: Bk[]): Promise<Doc[]> {
  const d = await read<Doc>(supabase.from('client_documents').select('booking_id,client_phone,client_name,type,extracted_data'));
  if (!inAssociateContext()) return d;
  const ids = new Set(bks.map(b => b.id)), ph = new Set(bks.map(b => phoneKey(b.client_phone)).filter(Boolean));
  return d.filter(x => (x.booking_id && ids.has(x.booking_id)) || ph.has(phoneKey(x.client_phone)));
}
/** « 07.12.1987 », « 2029-05-25 », « 25 06 1982 » → ISO ; null si ambigu ou illisible (on ne devine pas). */
export function docDate(v: unknown): string | null {
  const s = String(v ?? '').trim(); let m = s.match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})$/);
  let r: string | null = null;
  if (m) r = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  else if ((m = s.match(/^(\d{1,2})\D(\d{1,2})\D(\d{4})$/))) r = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return r && isDate(r) ? r : null;
}
const docsOf = (b: Bk, d: Doc[]) => d.filter(x => x.booking_id === b.id || (phoneKey(b.client_phone) && phoneKey(x.client_phone) === phoneKey(b.client_phone)) || (!!x.client_name && norm(x.client_name) === norm(b.client_name)));
opt('Clients', 'pieces_manquantes', 'Papiers manquants avant un départ', 'Passeport et permis des prochaines locations', async () => {
  const t = todayDZ(), bks = await getBks(), l = real(fik(bks)).filter(b => b.end_date.slice(0, 10) >= t); if (!l.length) return 'Aucune location en cours ou à venir enregistrée.';
  const docs = await docsFor(bks), r = l.map(b => { const k = docsOf(b, docs).map(d => d.type ?? ''); return { b, m: [!k.some(x => /pass/i.test(x)) && 'passeport', !k.some(x => /licen|permis/i.test(x)) && 'permis'].filter(Boolean) }; }).filter(x => x.m.length);
  return r.length ? ul(r.map(x => `${x.b.client_name}, départ le ${fr(x.b.start_date)} : ${x.m.join(' et ')}`)) : 'Passeport et permis reçus pour toutes les locations en cours et à venir.';
});
opt('Clients', 'papiers_expires', 'Passeports et permis expirés', 'Lus sur les documents déjà reçus', async () => {
  const t = todayDZ(), docs = await docsFor(await getBks()), out = new Map<string, string>(); let bad = 0;
  for (const d of docs) { const raw = d.extracted_data?.['date_expiration']; if (!raw) continue; const e = docDate(raw); if (!e) { bad++; continue; } if (e <= add(t, 180)) out.set(`${norm(d.client_name ?? '')}${d.type}${e}`, `${d.client_name ?? 'Client'}, ${/pass/i.test(d.type ?? '') ? 'passeport' : 'permis'} : ${e < t ? `⚠️ expiré le ${fr(e)}` : `expire le ${fr(e)}`}`); }
  return `${out.size ? ul([...out.values()]) : `Aucun document expiré ou qui expire dans les 6 mois, sur ${pl(docs.length, 'document')}.`}${bad ? `\n\n${pl(bad, 'date illisible', 'dates illisibles')} : à regarder toi-même.` : ''}`;
});
opt('Clients', 'controle_age', 'Contrôle de l\'âge', 'Conducteurs trop jeunes ou âge inconnu', async () => {
  const t = todayDZ(), l = real(fik(await getBks())).filter(b => b.end_date.slice(0, 10) >= t), y = l.filter(b => b.client_age != null && b.client_age < minAgeFor(b.car_id)), u = l.filter(b => b.client_age == null);
  if (!l.length) return 'Aucune location en cours ou à venir enregistrée.';
  return [y.length && `⚠️ Trop jeunes pour leur voiture :\n${ul(y.map(b => `${b.client_name}, ${b.client_age} ans, départ le ${fr(b.start_date)}`))}`, u.length && `Âge inconnu :\n${ul(u.map(b => `${b.client_name}, départ le ${fr(b.start_date)}`))}`].filter(Boolean).join('\n\n') || 'Tous les conducteurs ont l\'âge demandé pour leur voiture.';
});
opt('Clients', 'doublons_clients', 'Clients en double', 'Même téléphone, noms différents', async () => {
  const g = [...group((await getBks(true)).filter(b => phoneKey(b.client_phone)), b => phoneKey(b.client_phone)).values()].map(v => [...new Map(v.map(b => [norm(b.client_name), b.client_name])).values()]).filter(n => n.length > 1);
  return g.length ? ul(g.map(n => n.join(' = '))) : 'Aucun doublon : chaque téléphone correspond à un seul nom.';
});
opt('Clients', 'clients_incomplets', 'Coordonnées manquantes', 'Téléphone, e-mail, passeport, âge', async () => {
  const l = perClient(await getBks()).map(c => ({ c, m: [!c.v.some(b => phoneKey(b.client_phone)) && 'téléphone', !c.v.some(b => b.client_email?.includes('@')) && 'e-mail', !c.v.some(b => b.client_passport) && 'n° de passeport', !c.v.some(b => b.client_age) && 'âge'].filter(Boolean) })).filter(x => x.m.length);
  return l.length ? ul(l.map(x => `${x.c.name} : ${x.m.join(', ')}`)) : 'Toutes les fiches clients sont complètes.';
});
opt('Clients', 'habitudes_client', 'Habitudes d\'un client', 'Ses voitures, durées et prix', async a => {
  const { b } = await pickBooking(a), [bks, cars] = await Promise.all([getBks(), getCars()]), v = fik(bks).filter(x => clientKey(x) === clientKey(b)); if (!v.length) return NO_BK;
  const d = sum(v, days);
  return `${b.client_name}\n• ${pl(v.length, 'location')}, ${pl(d, 'jour')} au total\n• Voitures : ${counts(v.map(x => cars.find(c => c.id === x.car_id)?.name ?? '?')).map(([n, k]) => `${n}${k > 1 ? ` (${k} fois)` : ''}`).join(', ')}\n• Prix moyen : ${eur(sum(v, x => fin(x).final_price ?? 0) / d)} par jour\n• Vient en : ${[...new Set(v.map(x => new Date(`${x.start_date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' })))].join(', ')}\n• Bénéfice FIK : ${eur(sum(v, x => margin(x) ?? 0))}`;
}, [F.client]);

// ── MESSAGES PRÊTS ──────────────────────────────────────────────────────────
const REVIEW = 'https://g.page/r/CSluTI58e1CwEBM/review';
for (const m of MESSAGES) {
  opt('Messages prêts', m.id, m.title, m.hint, async a => {
    let c: MsgCtx = { name: '', car: '', start: '', end: '', acompte: '', solde: '', jours: 0, review: REVIEW }, phone: string | undefined, warn = '', l = lang(a);
    if (m.client) {
      const { b, car } = await pickBooking(a); l = lang(a, b);
      const cur = (b.currency ?? 'EUR') === 'DZD' ? da : eur, t = todayDZ();
      c = { name: (b.client_name.trim().split(/\s+/)[0] ?? ''), car, start: fr(b.start_date), end: fr(b.end_date), acompte: cur(acompteOf(b)), solde: cur(dueOf(b)), jours: days(b), review: REVIEW, id: b.id, ...(b.car_id ? { carId: b.car_id } : {}) };
      phone = b.client_phone && phoneKey(b.client_phone) && !isFakePhone(b.client_phone) ? b.client_phone : undefined;
      if (m.id === 'msg_espace' && !['CONFIRMED', 'ACTIVE'].includes(b.status ?? '')) return `La location de ${b.client_name} n'est pas confirmée : le lien agenda s'ouvre seulement après ton accord.`;
      if (m.id === 'msg_solde' && dueOf(b) <= 0) return `${b.client_name} n'a plus rien à payer : pas de message à envoyer.`;
      if (m.id === 'msg_acompte' && !condFor(b.car_id).advance) return 'Aucun acompte n\'est demandé en ce moment : tes clients paient comme ils veulent. « Remets l\'acompte » pour revenir.';
      if (m.id === 'msg_acompte' && (b.final_price == null || dueOf(b) <= 0)) return b.final_price == null ? `Il manque le prix de la location de ${b.client_name}.` : `${b.client_name} a déjà tout payé : pas d'acompte à demander.`;
      if (['msg_arrivee', 'msg_acompte'].includes(m.id) && b.start_date.slice(0, 10) < t) warn = ' ⚠️ Cette location a déjà commencé ou est finie.';
      else if (['msg_retour', 'msg_prolonger'].includes(m.id) && b.end_date.slice(0, 10) < t) warn = ' ⚠️ Cette location est déjà finie.';
      warn = `\nLocation utilisée : ${car}, du ${c.start} au ${c.end}.${warn}${phone ? '' : ' Pas de téléphone valable dans sa fiche.'}`;
    }
    return { text: `Message prêt, à relire. Rien n'est envoyé.${warn}`, message: m.text[l](c), ...(phone ? { phone } : {}) };
  }, [...(m.client ? [F.client] : []), F.lang], false);
}
opt('Messages prêts', 'msg_fete', 'Souhaiter une fête', 'Aïd, Ramadan, Yennayer, nouvel an…', async a => {
  const q = norm(String(a['fete'] ?? '')), l = lang(a), y = Number(todayDZ().slice(0, 4)) + (todayDZ().slice(5) > '06-30' ? 1 : 0);
  const T: Record<Lang, string> = /ramadan/.test(q) ? { fr: 'Ramadan Moubarak à vous et à votre famille.', en: 'Ramadan Mubarak to you and your family.', ar: 'رمضان مبارك لك ولعائلتك.' }
    : /yennayer/.test(q) ? { fr: 'Assegas Ameggaz, bonne fête de Yennayer à vous et à votre famille.', en: 'Assegas Ameggaz, happy Yennayer to you and your family.', ar: 'أسقاس أمقاز، يناير سعيد لك ولعائلتك.' }
      : /annee|nouvel an|an$/.test(q) ? { fr: `Bonne année ${y} à vous et à votre famille.`, en: `Happy New Year ${y} to you and your family.`, ar: `سنة ${y} سعيدة لك ولعائلتك.` }
        : { fr: 'Aïd Moubarak à vous et à votre famille.', en: 'Eid Mubarak to you and your family.', ar: 'عيد مبارك لك ولعائلتك.' };
  return { text: 'Message prêt, à relire.', message: `${T[l]}\n\n${{ fr: 'Toute l\'équipe FIK Conciergerie, Oran', en: 'The FIK Conciergerie team, Oran', ar: 'فريق FIK Conciergerie، وهران' }[l]}` };
}, [{ k: 'fete', label: 'Fête (Aïd, Ramadan, Yennayer, nouvelle année)', type: 'texte', def: 'Aïd' }, F.lang]);

// ── TERRAIN ─────────────────────────────────────────────────────────────────
const check = (id: string, title: string, hint: string, l: string[], cat: Cat = 'Terrain') => opt(cat, id, title, hint, async () => ({ text: 'Liste prête, à cocher ou à envoyer à la personne sur place.', message: `${title}\n\n${l.map(x => `☐ ${x}`).join('\n')}` }), undefined, false);
check('check_depart', 'Liste avant de remettre une voiture', '12 points, rien d\'oublié', ['Voiture lavée dedans et dehors', 'Niveau de carburant noté et pris en photo', 'Compteur pris en photo', 'Pression et état des pneus', 'Roue de secours, cric, clé', 'Feux, clignotants, essuie-glaces', 'Climatisation et chauffage testés', 'Papiers de la voiture dans la boîte à gants', 'Passeport et permis du client vérifiés (35 ans minimum)', 'Contrat signé', 'Solde encaissé', 'Date, heure et lieu du retour confirmés avec le client']);
check('check_retour', 'Liste au retour d\'une voiture', 'Avant de rendre le passeport', ['Tour complet de la voiture avec les photos du départ', 'Carburant comparé au départ', 'Compteur pris en photo', 'Intérieur : sièges, tapis, coffre', 'Objets oubliés : boîte à gants, portières, sous les sièges', 'Voyants du tableau de bord', 'Clés et papiers récupérés', 'Passeport rendu au client', 'Avis Google demandé', 'Prochain passage demandé au client']);
check('check_photos', 'Les photos à prendre au départ', 'Pour éviter toute dispute', ['Avant', 'Arrière', 'Côté gauche', 'Côté droit', 'Les 4 angles (4 photos)', 'Chaque rayure existante, de près', 'Les 4 jantes', 'Pare-brise', 'Compteur et carburant allumés', 'Sièges avant', 'Sièges arrière', 'Coffre ouvert avec la roue de secours']);
check('check_aeroport', 'Liste remise à l\'aéroport d\'Oran', 'Le jour de l\'arrivée du client', ['Numéro de vol et heure vérifiés', 'Téléphone du client qui marche en Algérie', 'Point de rendez-vous envoyé', 'Voiture sur place avant l\'atterrissage', 'Contrat et stylo', 'Monnaie prête si le client paie le solde en espèces', 'Téléphone chargé pour les photos', 'Siège bébé si demandé']);
check('check_passation', 'Liste pour confier une remise à quelqu\'un', 'Si tu n\'es pas sur place', ['Nom et téléphone du client', 'Voiture, clés et papiers', 'Heure et lieu exacts', 'Montant à encaisser, dans quelle monnaie', 'Documents à vérifier', 'Photos à m\'envoyer avant de donner les clés', 'Qui appeler en cas de problème']);
opt('Terrain', 'calcul_dates', 'Calculer la date de retour', 'Jours facturés sans se tromper', async a => {
  const s = date(a, 'depart', todayDZ()), d = num(a, 'jours', 7, 'Nombre de jours', 1, 365), e = add(s, Math.round(d));
  return `Départ : ${day(s)}\nRetour : ${day(e)}\nFacturé : ${pl(Math.round(d), 'jour')}\n\n1 jour = 24 h : le jour du retour ne compte pas.`;
}, [{ k: 'depart', label: 'Date de départ', type: 'date', opt: true }, F.n('jours', 'Nombre de jours', 7)]);
opt('Terrain', 'mouvements_semaine', 'Départs et retours des 7 jours', 'Qui, quelle voiture, quel jour', async () => {
  const t = todayDZ(), to = add(t, 6), [bks, cars] = await Promise.all([getBks(), getCars()]), name = (b: Bk) => cars.find(c => c.id === b.car_id)?.name ?? '?';
  const l = fik(bks).flatMap(b => [{ d: b.start_date.slice(0, 10), x: `départ ${name(b)}, ${b.client_name}${dueOf(b) > 0 ? `, ${eur(dueOf(b))} à encaisser` : ''}` }, { d: b.end_date.slice(0, 10), x: `retour ${name(b)}, ${b.client_name}` }]).filter(m => m.d >= t && m.d <= to).sort((a, b) => a.d.localeCompare(b.d));
  return l.length ? [...group(l, m => m.d)].map(([d, v]) => `${day(d)}\n${ul(v.map(m => m.x))}`).join('\n\n') : 'Aucun départ ni retour enregistré dans les 7 prochains jours.';
});

// ── SITE ET AVIS ────────────────────────────────────────────────────────────
interface View { page: string | null; device: string | null; country: string | null; session_id: string | null; created_at: string; visitor: string | null }
async function views(n: number): Promise<View[]> {
  const from = `${add(todayDZ(), -n)}T00:00:00Z`, out: View[] = [];
  for (let i = 0; i < 10; i++) { const p = await read<View>(supabase.from('page_views').select('page,device,country,session_id,created_at,visitor').eq('visitor', 'visiteur').gte('created_at', from).order('created_at').range(i * 1000, i * 1000 + 999)); out.push(...p); if (p.length < 1000) break; }
  return out;
}
const pages = (v: View[]) => v.filter(x => x.page && !x.page.startsWith('#event:'));
const carViews = (v: View[], cars: Car[]) => cars.map(c => ({ c, n: new Set(pages(v).filter(x => x.page!.startsWith('/cars/') && x.page!.includes(c.id)).map(x => x.session_id ?? x.created_at)).size })).sort((a, b) => b.n - a.n);
const perVisit = (v: View[], f: (x: View) => string) => { const m = new Map<string, View>(); for (const x of pages(v)) { const k = x.session_id ?? x.created_at; if (!m.has(k)) m.set(k, x); } return [...m.values()].map(f); };
const NOTE = '\n\nRobots et appareils de FIK non comptés.';
opt('Site et avis', 'site_semaine', 'Visites du site, jour par jour', 'Les 7 derniers jours', async () => {
  const { dayTraffic } = await import('./site-traffic.js'), r = await Promise.all([6, 5, 4, 3, 2, 1, 0].map(async i => ({ d: add(todayDZ(), -i), t: await dayTraffic(-i) })));
  return `${r.map(x => `• ${day(x.d)} : ${pl(x.t.visitors, 'visiteur')}${x.t.funnel.contact ? `, ${pl(x.t.funnel.contact, 'contact')}` : ''}${x.t.funnel.sent ? `, ${pl(x.t.funnel.sent, 'demande')}` : ''}`).join('\n')}\n\nTotal : ${pl(sum(r, x => x.t.visitors), 'visiteur')}, ${pl(sum(r, x => x.t.funnel.car), 'visite')} d'une page voiture, ${pl(sum(r, x => x.t.funnel.sent), 'demande')}.${NOTE}`;
});
opt('Site et avis', 'site_voitures', 'Voitures les plus regardées', 'Sur les 30 derniers jours', async () => {
  const [v, c] = await Promise.all([views(30), getCars()]), r = carViews(v, c).filter(x => x.n); return r.length ? `${rank(r.map(x => `${x.c.name} : ${pl(x.n, 'visite')}`))}${NOTE}` : 'Aucune page voiture ouverte par un vrai visiteur sur 30 jours.';
});
opt('Site et avis', 'vues_sans_location', 'Regardées mais jamais louées', 'Prix ou photos à revoir', async () => {
  const [v, c, b] = await Promise.all([views(30), getCars(), getBks()]), r = carViews(v, c).filter(x => x.n && !fik(b).some(y => y.car_id === x.c.id)); return r.length ? `${ul(r.map(x => `${x.c.name} : ${pl(x.n, 'visite')} en 30 jours, ${x.c.resale_price != null ? `${eur(x.c.resale_price)} par jour` : 'sans prix'}, aucune location`))}\n\nLes gens s'y intéressent : regarde d'abord le prix et les photos.${NOTE}` : 'Aucune voiture dans ce cas.';
});
opt('Site et avis', 'site_pays', 'D\'où viennent les visiteurs', 'Pays, 30 derniers jours', async () => {
  const l = perVisit(await views(30), x => x.country ?? 'inconnu'); return l.length ? `${pl(l.length, 'visite')}\n${ul(counts(l).map(([n, k]) => `${n} : ${k} (${pct(k / l.length * 100)})`), 12)}${NOTE}` : 'Aucune visite sur 30 jours.';
});
opt('Site et avis', 'site_heures', 'À quelle heure les gens visitent', 'Pour savoir quand publier', async () => {
  const l = perVisit(await views(30), x => new Date(x.created_at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', hour: '2-digit' }).replace(/\D/g, '')); if (!l.length) return 'Aucune visite sur 30 jours.';
  return `Heures les plus actives (heure d'Oran) :\n${rank(counts(l).slice(0, 6).map(([h, n]) => `${Number(h)} h : ${pl(n, 'visite')}`))}${l.length < 60 ? `\n\nSeulement ${pl(l.length, 'visite')} : à prendre comme une indication.` : ''}${NOTE}`;
});
opt('Site et avis', 'site_appareils', 'Téléphone ou ordinateur ?', 'Comment les clients regardent le site', async () => {
  const l = perVisit(await views(30), x => ({ mobile: 'téléphone', desktop: 'ordinateur', tablet: 'tablette' }[x.device ?? ''] ?? x.device ?? 'inconnu')); return l.length ? `${ul(counts(l).map(([n, k]) => `${n} : ${pct(k / l.length * 100)} (${k})`))}${NOTE}` : 'Aucune visite sur 30 jours.';
});
interface Rev { client_name: string | null; rating: number | null; comment: string | null; approved: boolean | null; created_at: string; verified: boolean | null }
const revs = () => read<Rev>(supabase.from('reviews').select('client_name,rating,comment,approved,created_at,verified').order('created_at', { ascending: false }));
opt('Site et avis', 'avis_bilan', 'Bilan des avis du site', 'Note moyenne et derniers avis', async () => {
  const l = (await revs()).filter(r => r.rating != null && r.approved); if (!l.length) return 'Aucun avis publié.';
  return `${(sum(l, r => r.rating!) / l.length).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} sur 5, ${pl(l.length, 'avis', 'avis')}\n${[5, 4, 3, 2, 1].map(n => `• ${n} étoile${n > 1 ? 's' : ''} : ${l.filter(r => Math.round(r.rating!) === n).length}`).join('\n')}\n\nDernier avis : il y a ${pl(gap(l[0]!.created_at, todayDZ()), 'jour')}.${l.some(r => r.verified) ? '' : '\nAucun n\'est marqué « vérifié ».'}`;
});
opt('Site et avis', 'avis_attente', 'Avis à valider', 'Reçus mais pas encore publiés', async () => { const l = (await revs()).filter(r => !r.approved); return l.length ? ul(l.map(r => `${r.client_name ?? 'Anonyme'}, ${r.rating ?? '?'}/5 : « ${(r.comment ?? '').slice(0, 140)} »`)) : 'Aucun avis en attente.'; });
opt('Site et avis', 'avis_negatifs', 'Avis à 3 étoiles ou moins', 'Pour répondre et corriger', async () => { const l = (await revs()).filter(r => r.rating != null && r.rating <= 3); return l.length ? ul(l.map(r => `${r.client_name ?? 'Anonyme'}, ${r.rating}/5, ${fr(r.created_at)} : « ${(r.comment ?? '').slice(0, 200)} »`)) : 'Aucun avis à 3 étoiles ou moins.'; });

// ── PUBLICITÉ ───────────────────────────────────────────────────────────────
const tagName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '');
opt('Publicité', 'pub_legende', 'Légende TikTok prête', 'Texte + mots-clés d\'une voiture', async a => {
  const c = await pickCar(a); return { text: 'Légende prête à coller.', message: `${c.name} ${carPlace('à Oran', c.id)}${c.resale_price != null ? `, ${eur(c.resale_price)} par jour` : ''} 🚗\n${specs(c, 'fr')}. Aucune caution, kilométrage illimité, remise à l'aéroport.\nEnvoie tes dates en message.\n\n${agencyOf(c.id) ? `#${tagName(agencyOf(c.id)!.city).toLowerCase()} #locationvoiture` : '#oran #locationvoitureoran #algerie'} #diaspora #${tagName(c.name).toLowerCase()} #fikconciergerie` };
}, [F.car]);
opt('Publicité', 'pub_accroches', '8 premières phrases pour une vidéo', 'Les 2 secondes qui décident', async a => {
  const c = await pickCar(a), p = c.resale_price != null ? eur(c.resale_price) : 'ce prix';
  return { text: 'Dis-en une face caméra, dès la première seconde.', message: carPlace(rank([`Tu atterris à Oran et ta voiture t'attend à l'aéroport : ${c.name}.`, 'Louer une voiture à Oran sans caution, oui, c\'est possible.', `${p} par jour à Oran : voilà ce que tu as.`, 'Ne loue pas de voiture à Oran avant d\'avoir posé cette question : « il y a une caution ? »', `${c.seats ?? 5} places pour la famille : ${c.name}, regarde.`, agencyOf(c.id) ? 'Kilométrage illimité : tu vas où tu veux.' : 'Kilométrage illimité : Oran, Tlemcen, Alger, tu vas où tu veux.', 'Tu viens de France pour les vacances ? Regarde ça avant de réserver.', `${c.name} : trois choses à vérifier avant de louer.`]), c.id) };
}, [F.car]);
opt('Publicité', 'pub_statut', 'Statut WhatsApp prêt', 'Court, pour toute ta liste de contacts', async a => { const c = await pickCar(a); return { text: 'Statut prêt, à poser sur une vraie photo.', message: `${c.name} ${carPlace('à Oran', c.id)}${c.resale_price != null ? `, ${eur(c.resale_price)} par jour` : ''}.\n${specs(c, 'fr')}, sans caution.\nEnvoie-moi tes dates, je vérifie.` }; }, [F.car]);
opt('Publicité', 'pub_semaine', 'Quelle voiture montrer chaque jour', '7 jours, selon visites et bénéfice', async () => {
  const [v, c] = await Promise.all([views(30), getCars()]), r = carViews(v, c).map(x => ({ c: x.c, n: x.n, s: (carMargin(x.c) ?? 0) * (1 + x.n) })).sort((a, b) => b.s - a.s).slice(0, 7), t = todayDZ();
  return r.length ? `${r.map((x, i) => `• ${day(add(t, i + 1))} : ${x.c.name} (${eur(carMargin(x.c) ?? 0)} par jour, ${pl(x.n, 'visite')})`).join('\n')}\n\nOrdre = bénéfice par jour × intérêt des visiteurs sur 30 jours.` : 'Aucune voiture.';
});
opt('Publicité', 'pub_tournage', 'Plan de tournage de 20 secondes', '6 plans simples au téléphone', async a => { const c = await pickCar(a); return { text: 'Plan prêt. De vrais plans de la vraie voiture.', message: `${c.name}, 20 secondes, téléphone à la verticale\n\n1. 0 à 2 s : avant de la voiture, tu dis la phrase forte\n2. 2 à 5 s : tour lent côté conducteur\n3. 5 à 9 s : intérieur, volant puis sièges arrière\n4. 9 à 12 s : coffre ouvert avec une valise\n5. 12 à 16 s : clé dans la main, « sans caution »\n6. 16 à 20 s : la voiture part, « envoie tes dates »\n\nLe matin ou en fin d'après-midi, dos au soleil, plaque pas visible de près.` }; }, [F.car]);

// ── PROSPECTS ───────────────────────────────────────────────────────────────
interface Pro { company: string; status: string | null; segment: string | null; city: string | null; email: string | null; phone: string | null; site_visits: number | null; replied_at: string | null; last_contacted_at: string | null }
const pros = () => read<Pro>(supabase.from('prospects').select('company,status,segment,city,email,phone,site_visits,replied_at,last_contacted_at').limit(5000));
const ST: Record<string, string> = { a_contacter: 'à contacter', contacte: 'contactés', a_repondu: 'ont répondu', interesse: 'intéressés', client: 'clients', refus: 'refus', stop: 'à ne plus contacter' };
opt('Prospects', 'prospects_etat', 'Où en est le démarchage', 'Par étape, avec le taux de réponse', async () => {
  const l = await pros(); if (!l.length) return 'Aucun prospect.'; const sent = l.filter(p => p.last_contacted_at).length, rep = l.filter(p => p.replied_at).length;
  return `${pl(l.length, 'prospect')}\n${ul(counts(l.map(p => ST[p.status ?? ''] ?? p.status ?? '?')).map(([n, k]) => `${n} : ${k}`))}${sent ? `\n\nTaux de réponse : ${pct(rep / sent * 100)} (${rep} sur ${sent} contactés)` : ''}`;
});
opt('Prospects', 'prospects_types', 'Quel type de société répond le mieux', 'Pour viser juste', async () => {
  const N: Record<string, string> = { proprietaire_appart: 'propriétaires d\'appartement', loueur_voitures: 'loueurs de voitures', agence_voyage: 'agences de voyage', entreprise: 'entreprises', grand_compte: 'grands comptes', organisme: 'organismes', site_web: 'sites web', autre: 'autres' };
  const r = [...group(await pros(), p => p.segment ?? 'autre')].map(([k, v]) => ({ k, n: v.filter(p => p.last_contacted_at).length, r: v.filter(p => p.replied_at).length })).filter(x => x.n).sort((a, b) => b.r / b.n - a.r / a.n); return r.length ? ul(r.map(x => `${N[x.k] ?? x.k} : ${pct(x.r / x.n * 100)} (${x.r} sur ${x.n})${x.n < 10 ? ', trop peu pour conclure' : ''}`)) : 'Aucun prospect contacté.';
});
opt('Prospects', 'prospects_chauds', 'Prospects les plus chauds', 'Ont répondu ou visité le site', async () => { const l = (await pros()).filter(p => !['client', 'refus', 'stop'].includes(p.status ?? '') && (p.replied_at || (p.site_visits ?? 0) > 0)).sort((a, b) => Number(!!b.replied_at) - Number(!!a.replied_at) || (b.site_visits ?? 0) - (a.site_visits ?? 0)); return l.length ? ul(l.map(p => `${p.company}${p.city ? ` (${p.city})` : ''} : ${[p.replied_at && `a répondu le ${fr(p.replied_at)}`, (p.site_visits ?? 0) > 0 && pl(p.site_visits!, 'visite du site', 'visites du site')].filter(Boolean).join(', ')}`)) : 'Personne n\'a répondu ni visité le site pour le moment.'; });
opt('Prospects', 'prospects_villes', 'Prospects par ville', 'Où tu es déjà présent', async () => ul(counts((await pros()).map(p => p.city?.trim() || 'ville inconnue')).map(([n, k]) => `${n} : ${k}`), 15) || 'Aucun prospect.');
opt('Prospects', 'prospects_sans_contact', 'Prospects sans moyen de contact', 'Ni e-mail ni téléphone', async () => { const l = (await pros()).filter(p => !p.email && !p.phone && !['refus', 'stop'].includes(p.status ?? '')); return l.length ? `${pl(l.length, 'prospect')} à compléter :\n${ul(l.map(p => `${p.company}${p.city ? ` (${p.city})` : ''}`))}` : 'Tous les prospects ont un e-mail ou un téléphone.'; });

// ── ÉQUIPE ──────────────────────────────────────────────────────────────────
opt('Équipe', 'partage_mois', 'Partage du mois avec l\'associé', 'Qui touche quoi, location par location', async a => import('./fik-split.js').then(m => m.splitBilan(month(a, 'mois', todayDZ().slice(0, 7)))), [{ k: 'mois', label: 'Mois (vide = ce mois)', type: 'mois', opt: true }], true);
opt('Équipe', 'simuler_partage', 'Simuler un partage', 'Avant de conclure une affaire à deux', async a => { const c = num(a, 'client', null, 'Prix payé par le client', 0), o = num(a, 'cout', 0, 'Coût', 0), p = num(a, 'part', 50, 'Part de l\'associé', 0, 100), b = c - o; if (b <= 0) return `Aucun bénéfice à partager : le client paie ${eur(c)}, l'affaire coûte ${eur(o)}.`; return `Bénéfice : ${eur(b)}\n• Kouider : ${eur(b * (1 - p / 100))} (${pct(100 - p)})\n• ${assocCfg().name || 'Associé'} : ${eur(b * p / 100)} (${pct(p)})\n\nSimulation : rien n'est enregistré.`; }, [F.n('client', 'Prix payé par le client (€)'), F.n('cout', 'Prix d\'achat ou du propriétaire (€)', 0), F.n('part', 'Part de l\'associé (%)', 50)]);
opt('Équipe', 'journal_equipe', 'Ce que l\'autre a fait cette semaine', 'Réservations, clients, messages', async () => import('./team-fik.js').then(m => m.equipeFik({ action: 'journal', days: 7 }, inAssociateContext() ? 'karim' : 'kouider')));
opt('Équipe', 'repartir_taches', 'Se répartir la semaine', 'Départs et retours, un chacun son tour', async () => {
  const t = todayDZ(), to = add(t, 6), [bks, cars] = await Promise.all([getBks(), getCars()]), me = 'Kouider', him = assocCfg().name || 'Associé';
  const l = fik(bks).flatMap(b => { const n = cars.find(c => c.id === b.car_id)?.name ?? '?'; return [{ d: b.start_date.slice(0, 10), x: `départ ${n}, ${b.client_name}` }, { d: b.end_date.slice(0, 10), x: `retour ${n}, ${b.client_name}` }]; }).filter(m => m.d >= t && m.d <= to).sort((a, b) => a.d.localeCompare(b.d));
  return l.length ? `${[...group(l, m => m.d)].map(([d, v], i) => `${day(d)} : ${i % 2 ? him : me}\n${ul(v.map(m => m.x))}`).join('\n\n')}\n\nProposition : celui qui est là un jour fait tous les mouvements du jour.` : 'Aucun départ ni retour enregistré dans les 7 prochains jours.';
});
opt('Équipe', 'passation', 'Résumé FIK à transmettre', 'La situation en un message', async () => {
  const t = todayDZ(), [bks, cars, d] = await Promise.all([getBks(), getCars(), demandes()]), l = fik(bks), cur = l.filter(b => b.start_date.slice(0, 10) <= t && b.end_date.slice(0, 10) >= t), next = l.filter(b => b.start_date.slice(0, 10) > t && b.start_date.slice(0, 10) <= add(t, 14)), n = (b: Bk) => cars.find(c => c.id === b.car_id)?.name ?? '?';
  return { text: 'Résumé prêt, sans rien de privé.', message: `FIK, point du ${fr(t)}\n\nEn location : ${cur.length ? `\n${ul(cur.map(b => `${n(b)}, ${b.client_name}, retour le ${fr(b.end_date)}`))}` : 'aucune enregistrée'}\n\nDéparts des 14 jours : ${next.length ? `\n${ul(next.map(b => `${fr(b.start_date)} ${n(b)}, ${b.client_name}${dueOf(b) > 0 ? `, ${eur(dueOf(b))} à encaisser` : ''}`))}` : 'aucun enregistré'}\n\nDemandes à traiter : ${d.filter(x => isNew(x)).length}` };
});

// ── CONTRÔLES ───────────────────────────────────────────────────────────────
interface Dem { who: string; src: string; status: string; at: string; phone: boolean; waiting: boolean }
async function demandes(): Promise<Dem[]> {
  const { listWaDemandes } = await import('./wa-demandes.js');
  const [wa, tt, leads] = await Promise.all([listWaDemandes('whatsapp'), listWaDemandes('tiktok'), read<{ client_name: string | null; client_phone: string | null; status: string | null; created_at: string }>(supabase.from('client_leads').select('client_name,client_phone,status,created_at').limit(1000))]);
  const chat = (l: typeof wa, src: string) => l.filter(d => !inAssociateContext() || !isPrivate(`${d.chat} ${d.text}`)).map(d => ({ who: d.chat, src, status: d.status, at: d.updated_at, phone: !!d.phone, waiting: !d.replied_at || d.updated_at > d.replied_at }));
  return [...chat(wa, 'WhatsApp'), ...chat(tt, 'TikTok'), ...leads.map(l => ({ who: l.client_name ?? 'Sans nom', src: 'Site', status: l.status ?? 'nouveau', at: l.created_at, phone: !!phoneKey(l.client_phone), waiting: true }))];
}
const isNew = (d: Dem) => /^(nouveau|new)$/i.test(d.status);
opt('Contrôles', 'demandes_etat', 'État des demandes clients', 'WhatsApp, TikTok et site', async () => { const l = await demandes(); return l.length ? [...group(l, d => d.src)].map(([s, v]) => `${s} (${v.length})\n${ul(counts(v.map(d => d.status)).map(([n, k]) => `${n} : ${k}`))}`).join('\n\n') : 'Aucune demande.'; });
opt('Contrôles', 'demandes_attente', 'Demandes les plus anciennes sans réponse', 'La plus vieille en premier', async () => { const l = (await demandes()).filter(d => isNew(d) && d.waiting).sort((a, b) => a.at.localeCompare(b.at)); return l.length ? ul(l.map(d => { const n = Math.floor((Date.now() - Date.parse(d.at)) / DAY); return `${d.who} (${d.src}) : depuis ${n >= 1 ? pl(n, 'jour') : 'aujourd\'hui'}`; })) : 'Aucune nouvelle demande en attente.'; });
opt('Contrôles', 'taux_conclusion', 'Combien de demandes deviennent des locations', 'Par canal', async () => { const l = await demandes(); return l.length ? `${[...group(l, d => d.src)].map(([s, v]) => { const c = v.filter(d => /^(conclu|won|converted)/i.test(d.status)).length; return `• ${s} : ${c} sur ${v.length} (${pct(c / v.length * 100)})`; }).join('\n')}\n\nSeules les demandes marquées « conclu » comptent : marque-les quand tu signes.` : 'Aucune demande.'; });
opt('Contrôles', 'controle_locations', 'Erreurs dans les locations', 'Dates, prix, voiture, paiement', async () => {
  const [bks, cars] = await Promise.all([getBks(), getCars()]), ids = new Set(cars.map(c => c.id));
  const l = bks.map(b => { const d = gap(b.start_date, b.end_date); return { b, e: [d < 0 && 'retour avant le départ', b.nb_days != null && d >= 0 && Math.abs(b.nb_days - Math.max(1, d)) > 1 && `${b.nb_days} jours notés mais ${d} entre les dates`, b.final_price == null && 'prix manquant', !(b.owner_price_per_day && b.owner_price_per_day > 0) && b.rented_by !== 'Houari' && 'prix propriétaire manquant', (margin(b) ?? 1) < 0 && 'location à perte', b.final_price != null && b.client_price_per_day && Math.abs(b.client_price_per_day * days(b) - b.final_price) > 1 && `total ${b.final_price} mais ${b.client_price_per_day} × ${days(b)} = ${b.client_price_per_day * days(b)}`, (!b.car_id || !ids.has(b.car_id)) && 'voiture introuvable'].filter(Boolean) }; }).filter(x => x.e.length);
  return l.length ? `${pl(l.length, 'location')} à vérifier :\n${ul(l.map(x => `${x.b.client_name}, ${fr(x.b.start_date)} : ${x.e.join(', ')}`))}` : `Aucune erreur sur ${pl(bks.length, 'location')}.`;
});
opt('Contrôles', 'doubles', 'Voiture louée deux fois en même temps', 'Toutes les locations à venir', async () => {
  const t = todayDZ(), [bks, cars] = await Promise.all([getBks(), getCars()]), l = bks.filter(b => b.end_date.slice(0, 10) >= t && b.car_id), out: string[] = [];
  l.forEach((x, i) => l.slice(i + 1).forEach(y => { if (x.car_id === y.car_id && x.start_date.slice(0, 10) < y.end_date.slice(0, 10) && y.start_date.slice(0, 10) < x.end_date.slice(0, 10)) out.push(`${cars.find(c => c.id === x.car_id)?.name ?? '?'} : ${x.client_name} (${fr(x.start_date)} → ${fr(x.end_date)}) et ${y.client_name} (${fr(y.start_date)} → ${fr(y.end_date)})`); }));
  return out.length ? `⚠️ ${ul(out)}` : 'Aucune voiture réservée deux fois sur les mêmes dates.';
});
opt('Contrôles', 'controle_prix', 'Erreurs dans les prix', 'Voiture à perte ou sans prix', async () => { const l = (await getCars()).map(c => ({ c, e: c.resale_price == null ? 'pas de prix client' : c.base_price == null ? 'pas de prix propriétaire' : c.resale_price <= c.base_price ? `vendue ${eur(c.resale_price)}, coûte ${eur(c.base_price)}` : '' })).filter(x => x.e); return l.length ? ul(l.map(x => `${x.c.name} : ${x.e}`)) : 'Tous les prix sont cohérents.'; });
opt('Contrôles', 'controle_telephones', 'Numéros de téléphone douteux', 'Trop courts, faux ou absents', async () => { const l = [...new Map(real(await getBks()).filter(b => !phoneKey(b.client_phone) || isFakePhone(b.client_phone) || String(b.client_phone).replace(/\D/g, '').length > 15).map(b => [norm(b.client_name), b])).values()]; return l.length ? ul(l.map(b => `${b.client_name} : ${b.client_phone || 'aucun numéro'}`)) : 'Tous les numéros sont exploitables.'; });
opt('Contrôles', 'voitures_sans_proprio', 'Voitures sans propriétaire noté', 'Sinon le partage est faux', async () => { const [cars, own] = await Promise.all([getCars(), import('./fik-split.js').then(m => m.carOwners())]), l = cars.filter(c => !own.has(c.id)); return l.length ? `${ul(l.map(c => c.name))}\n\nRelie-les dans la page Partenaires.` : 'Chaque voiture a son propriétaire.'; });
opt('Contrôles', 'bilan_controles', 'Tout contrôler d\'un coup', 'Les 7 contrôles en un seul résultat', async () => {
  const ids = ['controle_locations', 'doubles', 'controle_prix', 'controle_telephones', 'voitures_sans_proprio', 'fiches_incompletes', 'demandes_attente'];
  const r = await Promise.all(ids.map(async id => { const o = byId.get(id)!; const x = await o.run({}); return { t: o.title, x: typeof x === 'string' ? x : x.text }; })), ok = (s: string) => /^(Aucun|Aucune|Tous|Toutes|Chaque)\b/.test(s);
  return `${r.filter(x => ok(x.x)).length} contrôles sur ${r.length} sans problème\n\n${r.map(x => ok(x.x) ? `✅ ${x.t}` : `⚠️ ${x.t}\n${x.x}`).join('\n\n')}`;
});

// ── CALENDRIER ──────────────────────────────────────────────────────────────
const seasons = async (n: number) => import('./seasons.js').then(m => m.seasonsBetween(todayDZ(), add(todayDZ(), n)));
opt('Calendrier', 'prochains_pics', 'Prochaines périodes fortes', 'Vacances et fêtes, avec le compte à rebours', async () => { const t = todayDZ(), l = (await seasons(240)).filter(s => s.kind !== 'nationale'); return ul(l.map(s => `${s.name} : ${fr(s.start)} → ${fr(s.end)}, ${s.start <= t ? 'en cours' : `dans ${pl(gap(t, s.start), 'jour')}`}`)) || 'Aucune période connue dans les 8 mois.'; });
opt('Calendrier', 'remplissage_pics', 'Remplissage des prochaines périodes fortes', 'Selon les locations enregistrées', async () => { const { occupancy } = await import('./seasons.js'), l = (await seasons(240)).filter(s => s.kind === 'diaspora').slice(0, 6), r = await Promise.all(l.map(async s => ({ s, o: await occupancy(s.start < todayDZ() ? todayDZ() : s.start, s.end) }))); return r.length ? `${ul(r.map(x => `${x.s.name} : ${pct(x.o.pct)} du parc`))}\n\nUne location pas encore saisie n'est pas comptée.` : 'Aucune période connue.'; });
opt('Calendrier', 'quand_preparer', 'Quand commencer la pub des prochaines fêtes', '6 semaines avant, jour précis', async () => { const t = todayDZ(), l = (await seasons(300)).filter(s => s.kind === 'diaspora' || s.name.startsWith('Aïd')).filter(s => s.start > t); return ul(l.map(s => { const d = add(s.start, -42); return `${s.name} (${fr(s.start)}) : ${d <= t ? 'commence maintenant' : `commence le ${fr(d)}`}`; })) || 'Rien à préparer.'; });
opt('Calendrier', 'jours_feries', 'Prochains jours fériés en Algérie', 'Dates religieuses à un jour près', async () => { const l = (await seasons(365)).filter(s => s.kind !== 'diaspora' && s.name !== 'Ramadan').map(s => { const m = s.note.match(/le (\d{4}-\d{2}-\d{2})/); return { n: s.name, d: m?.[1] ?? s.start, r: s.kind === 'fete' }; }).concat([{ n: 'Nouvel an', d: `${Number(todayDZ().slice(0, 4)) + 1}-01-01`, r: false }, ...[0, 1].map(i => ({ n: 'Fête du Travail', d: `${Number(todayDZ().slice(0, 4)) + i}-05-01`, r: false }))]).filter(x => x.d >= todayDZ() && x.d <= add(todayDZ(), 365)).sort((a, b) => a.d.localeCompare(b.d)); return ul(l.map(x => `${day(x.d)} ${x.d.slice(0, 4)} : ${x.n}${x.r ? ' (à un jour près)' : ''}`)); });

// ── Suite (options-fik-2.ts) ────────────────────────────────────────────────
const KIT = { opt, check, F, num, date, month, read, getCars, getBks, pickCar, pickBooking, fik, fin, margin, days, sum, carMargin, group, counts, clientKey, eur, da, pct, pl, ul, rank, fr, day, monthName, add, gap, norm, todayDZ, views, demandes, isNew, NO_BK, OptionError, dueOf };
export type Kit = typeof KIT;
registerMore(KIT);

// ── Accès ───────────────────────────────────────────────────────────────────
export const OPTIONS: readonly Option[] = O;
const byId = new Map(O.map(o => [o.id, o]));
/** L'associé ne voit que les options utiles pour lui : jamais celles qui parlent du partage, ni d'une partie fermée (elles répondraient « 0 »). */
const KOUIDER_ONLY = /^(assoc_|ctl_partage$|part_dependance$|voitures_sans_proprio$|repartir_taches$|bilan_controles$)/;
const CAT_SECTION: Partial<Record<Cat, SectionId>> = { 'Site et avis': 'site', Prospects: 'demarchage' };
const ID_SECTION: Record<string, SectionId> = { journal_equipe: 'journal' };
const visible = (o: Option): boolean => { if (!inAssociateContext()) return true; const s = ID_SECTION[o.id] ?? CAT_SECTION[o.cat]; return !KOUIDER_ONLY.test(o.id) && (!s || sectionOpen(s)); };
export const visibleCats = () => CATS.filter(c => O.some(o => o.cat === c && visible(o)));
export const publicList = () => O.filter(visible).map(({ run: _r, ...o }) => o);

export async function runOption(id: string, args: Args = {}): Promise<OptionResult & { id: string; title: string }> {
  const o = byId.get(id); if (!o || !visible(o)) throw new OptionError('Option inconnue.');
  const r = await o.run(args);
  return { id, title: o.title, ...(typeof r === 'string' ? { text: r } : r) };
}
/** Choix proposés dans les formulaires. */
export async function optionChoices(): Promise<{ cars: string[]; clients: Array<{ id: string; label: string }> }> {
  const [c, b] = await Promise.all([getCars(), getBks()]), seen = new Set<string>();
  return { cars: c.map(x => x.name), clients: [...b].reverse().filter(x => { const k = clientKey(x); if (seen.has(k)) return false; seen.add(k); return true; }).map(x => ({ id: x.id, label: x.client_name })) };
}

// ── Favoris + envoi automatique ─────────────────────────────────────────────
export type Freq = 'jour' | 'lundi';
export interface Prefs { fav: string[]; auto: Record<string, Freq> }
export type Who = 'kouider' | 'karim';
const PK = (w: Who) => `options:${w}`;
export async function getPrefs(w: Who): Promise<Prefs> { const p = await kvJson<Partial<Prefs>>(PK(w), {}); return { fav: (p.fav ?? []).filter(i => byId.has(i)), auto: Object.fromEntries(Object.entries(p.auto ?? {}).filter(([i]) => byId.has(i))) }; }
export async function setPref(w: Who, id: string, ch: { fav?: boolean; auto?: Freq | null }): Promise<Prefs> {
  const o = byId.get(id); if (!o) throw new OptionError('Option inconnue.');
  const p = await getPrefs(w);
  if (ch.fav !== undefined) p.fav = ch.fav ? [...new Set([...p.fav, id])] : p.fav.filter(x => x !== id);
  if (ch.auto !== undefined) {
    if (ch.auto && w === 'karim') throw new OptionError('L\'envoi automatique n\'est pas possible ici.');
    if (ch.auto && !o.auto) throw new OptionError('Cette option a besoin d\'un choix (client, voiture…) : elle ne peut pas partir toute seule.');
    if (ch.auto) p.auto[id] = ch.auto; else delete p.auto[id];
  }
  await kvPut(PK(w), p); return p;
}
/** 12h20 : les options réglées par Kouider rejoignent le message groupé de 12h30 (jamais un message de plus). */
export async function jobOptionsAuto(): Promise<string> {
  const p = await getPrefs('kouider'), monday = new Date().toLocaleDateString('en-US', { timeZone: 'Europe/Brussels', weekday: 'short' }) === 'Mon';
  const ids = Object.entries(p.auto).filter(([, f]) => f === 'jour' || monday).map(([i]) => i); if (!ids.length) return 'rien de réglé';
  const { addToDigest } = await import('../notifications/digest.js'); let n = 0;
  for (const id of ids) try { const r = await runOption(id); await addToDigest(`📌 ${r.title}\n${r.text.slice(0, 1200)}`); n++; } catch (e) { console.warn(`[options] ${id}:`, e instanceof Error ? e.message : e); }
  return `${n}/${ids.length} ajoutée(s) au message groupé`;
}

// ── Outil de Dzaryx ─────────────────────────────────────────────────────────
export function searchOptions(q: string, max = 8): Option[] {
  const w = norm(q).split(' ').filter(x => x.length > 2).map(x => x.replace(/[sx]$/, ''));
  return O.filter(visible).map(o => { const t = norm(`${o.title} ${o.id.replace(/_/g, ' ')}`), h = norm(`${o.hint} ${o.cat}`); return { o, s: sum(w, x => (t.includes(x) ? 2 : 0) + (h.includes(x) ? 1 : 0)) }; }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, max).map(x => x.o);
}
export async function optionsFik(input: Args): Promise<string> {
  const who: Who = inAssociateContext() ? 'karim' : 'kouider', id = String(input['id'] ?? '');
  try {
    switch (input['action']) {
      case 'lancer': { const r = await runOption(id, input); return `${r.title}\n\n${r.text}${r.message ? `\n\n— Message prêt —\n${r.message}` : ''}`; }
      case 'favori': await setPref(who, id, { fav: true }); return `✅ « ${byId.get(id)!.title} » est dans tes favoris.`;
      case 'auto': { const f = input['frequence'] === 'lundi' ? 'lundi' : input['frequence'] === 'non' ? null : 'jour'; await setPref(who, id, { auto: f }); return f ? `✅ « ${byId.get(id)!.title} » arrivera ${f === 'jour' ? 'chaque jour' : 'chaque lundi'} dans le message groupé de 12h30.` : `✅ « ${byId.get(id)!.title} » ne partira plus toute seule.`; }
      case 'chercher': { const l = searchOptions(String(input['texte'] ?? '')); return l.length ? l.map(o => `${o.id} : ${o.title} (${o.hint})${o.fields ? ` — champs : ${o.fields.map(f => f.k).join(', ')}` : ''}`).join('\n') : 'Aucune option ne correspond.'; }
      default: return `${publicList().length} options (page OPTIONS de l'app) :\n${visibleCats().map(c => `${c} : ${O.filter(o => o.cat === c && visible(o)).map(o => o.title).join(' ; ')}`).join('\n')}`;
    }
  } catch (e) { if (e instanceof OptionError) return e.message; throw e; }
}
