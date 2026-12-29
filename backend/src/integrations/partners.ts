// PARTENAIRES de Kouider (Houari, Karim…) : qui ils sont et tout ce qu'ils lui proposent
// (véhicules, immobilier, services, activités…), avec photos, prix payé au partenaire et prix client.
// Stockage : app_kv « partners:v1 » (pas d'accès SQL pour une nouvelle table).
// Un véhicule peut être lié à une voiture du PARC (cars) : ses prix/photos/dispo viennent alors de cars
// (resale_price = client, base_price = partenaire) et une modification ici met à jour le parc et le site.
// Un bien peut être publié dans properties (site immobilier) ; le prix partenaire reste ici.
import { randomBytes } from 'crypto';
import { v2 as cloudinary } from 'cloudinary';
import { kvGet, kvGetStrict, kvSet } from './app-store.js';
import { supabase, refreshAssociateHiddenCars } from './supabase.js';
import { env } from '../config/env.js';
import { redis } from '../queue/queue.js';
import { inAssociateContext, assocName, assocInFik } from '../auth/associate.js';
import { sectionOpen } from '../auth/assoc-scope.js';

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME ?? '',
  api_key:    env.CLOUDINARY_API_KEY    ?? '',
  api_secret: env.CLOUDINARY_API_SECRET ?? '',
});

import { cleanOfferCond, cleanTypeConds, condSummary, effectiveCond, type OfferCond, type TypeConds } from './partner-cond.js';
export const OFFER_TYPES = ['vehicle', 'property', 'service', 'activity', 'other'] as const;
export type OfferType = typeof OFFER_TYPES[number];
export const OFFER_LABEL: Record<OfferType, string> = { vehicle: 'Véhicule', property: 'Immobilier', service: 'Service', activity: 'Activité', other: 'Autre' };
export const PARTNER_STATUS = ['actif', 'en discussion', 'en pause', 'terminé'] as const;

export interface Offer {
  id: string; type: OfferType; title: string; description?: string; photos: string[];
  owner_price: number | null;          // ce que Kouider paie au partenaire
  client_price: number | null;         // ce que Kouider fait payer au client
  unit: string;                        // jour, nuit, mois, personne, prestation, heure…
  currency: 'EUR' | 'DZD';
  capacity?: number | null;            // places, personnes, chambres…
  location?: string; conditions?: string; available: boolean;
  cond?: OfferCond | null;             // 20/12 : conditions propres à cette offre (passent avant celles du partenaire)
  car_id?: string | null; property_id?: string | null;
  // 04/12 (Kouider : « il doit faire le calcul seul de mon pourcentage sur le prix que le client paye ») :
  // commission_pct = SA part en % du prix client → prix partenaire calculé tout seul (et poussé au PARC pour une voiture).
  // pct_from_partner = la part suit la commission de la fiche partenaire. 100 % = c'est à lui (jet ski à lui, etc.).
  commission_pct?: number | null; pct_from_partner?: boolean;
  sales?: Sale[];                      // ventes notées (« 2 h de jet ski à 8 000 DA ») → bénéfice dans Mon argent
  created_at: string; updated_at: string;
}
/** Une vente / location notée sur une offre : ce que le client a payé, ce qui revient au partenaire, ce qui reste à Kouider. */
export interface Sale { id: string; d: string; qty: number; client: number; owner: number; kouider: number; currency: 'EUR' | 'DZD'; eur: number; label?: string; paid?: boolean; at: string }
export interface Partner {
  id: string; name: string; role?: string; status: typeof PARTNER_STATUS[number];
  phone?: string; whatsapp?: string; email?: string; city?: string; address?: string;
  payment_terms?: string;              // ex. « paiement à la fin de chaque location, cash »
  commission_pct?: number | null;      // si le partenaire travaille à la commission
  deposit?: string; contract?: string; since?: string; rating?: number | null; notes?: string;
  // 29/11 : photo pour le reconnaître, surnom (« Houari Douba » ≠ « Houari bof »), bénéfice partagé avec Karim ou non
  photo?: string; nickname?: string; share_karim?: boolean; show_karim?: boolean;
  cond?: TypeConds;                    // 20/12 : conditions du partenaire par type d'offre (véhicule, immobilier, activité…)
  offers: Offer[]; created_at: string; updated_at: string;
}
export type PartnerView = Partner & { stats: { offers: number; byType: Partial<Record<OfferType, number>>; avgMarginPct: number | null; bilan?: ReturnType<typeof partnerBilan> } };

const KEY = 'partners:v1';
const now = () => new Date().toISOString();
const newId = () => randomBytes(6).toString('hex');
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown, max = 2000) => (v == null ? undefined : String(v).trim().slice(0, max) || undefined);

async function load(): Promise<Partner[]> {
  try { return JSON.parse((await kvGet(KEY)) ?? '[]') as Partner[]; } catch { return []; }
}
/** 26/12 : avant d'ÉCRIRE, une lecture en erreur doit s'arrêter là (kvGet la prenait pour « aucun partenaire » : le prochain
 *  enregistrement aurait effacé tout le monde). Et une écriture après l'autre : deux modifications en même temps ne s'écrasent plus. */
const loadW = async (): Promise<Partner[]> => JSON.parse((await kvGetStrict(KEY)) ?? '[]') as Partner[];
let chain: Promise<unknown> = Promise.resolve();
const locked = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, 60_000).unref?.())]); return p; };
async function save(list: Partner[]): Promise<void> { await kvSet(KEY, JSON.stringify(list)); void refreshAssociateHiddenCars(); void import('./rental-rules.js').then(m => m.syncPartnerRules()).catch(() => {}); void import('./mes-biens.js').then(m => m.clearBiensFacts()).catch(() => {}); }   // 20/12 : conditions de leurs voitures → site
/** 20/12 : voiture supprimée du parc → l'offre « véhicule » qui la représentait chez son partenaire disparaît aussi. */
export const forgetCar = (carId: string): Promise<string[]> => locked(() => forgetCar0(carId));
async function forgetCar0(carId: string): Promise<string[]> {
  const list = await loadW(), gone: string[] = [];
  for (const p of list) { const n = p.offers.length; p.offers = p.offers.filter(o => o.car_id !== carId); if (p.offers.length !== n) { gone.push(p.name); p.updated_at = now(); } }
  if (gone.length) await save(list);
  return gone;
}
/** 29/11 (4) Kouider « tout cacher » : un partenaire qu'il ne partage pas avec Karim (share_karim=false) est invisible pour Karim. */
const hiddenForKarim = (p: Partner | undefined | null): boolean => !!p && p.share_karim !== true && p.show_karim !== true && !sectionOpen('partenaires') && inAssociateContext();

export function findPartner(list: Partner[], q: string): Partner | null {
  const n = norm(q);
  if (!n) return null;
  return list.find(p => p.id === q) ?? list.find(p => norm(p.name) === n) ?? list.find(p => norm(p.name).startsWith(n))
    ?? list.find(p => norm(p.name).includes(n)) ?? null;
}
function findOffer(p: Partner, q: string): Offer | null {
  const n = norm(q);
  return p.offers.find(o => o.id === q) ?? p.offers.find(o => norm(o.title) === n) ?? p.offers.find(o => norm(o.title).includes(n)) ?? null;
}

/** Photos : base64 ou URL → URLs Cloudinary (les URL https sont gardées telles quelles). */
export async function uploadPhotos(photos: unknown, folder: string): Promise<string[]> {
  const out: string[] = [];
  for (const p of (Array.isArray(photos) ? photos : []).slice(0, 15)) {
    const s = String(p ?? '');
    if (/^https?:\/\//.test(s)) { out.push(s); continue; }
    if (s.length < 100) continue;
    const up = await cloudinary.uploader.upload(s.startsWith('data:') ? s : `data:image/jpeg;base64,${s}`, { folder });
    out.push(up.secure_url);
  }
  return out;
}

/** Photos jointes dans le chat (cache 15 min de /api/cars/session-photos) — vidé après usage. */
export async function takeSessionPhotos(sessionId?: string): Promise<string[]> {
  if (!sessionId) return [];
  const key = `session:photos:${sessionId}`;
  try {
    const raw = await redis.get(key);
    if (!raw) return [];
    await redis.del(key).catch(() => {});
    return JSON.parse(raw) as string[];
  } catch { return []; }
}

// ── Lecture (offres liées au parc / à l'immobilier = données fraîches) ─────
type CarRow = { id: string; name: string; category: string | null; base_price: number | null; resale_price: number | null; image_url: string | null; available: boolean | null; seats: number | null; fuel: string | null; transmission: string | null };

type PropRow = { id: string; title: string | null; name: string | null; price: number | null; currency: string | null; status: string | null; image_url: string | null; district: string | null; city: string | null };
async function liveProps(list: Partner[]): Promise<Map<string, PropRow>> {
  const ids = list.flatMap(p => p.offers.map(o => o.property_id).filter(Boolean)) as string[];
  if (!ids.length) return new Map();
  const { data } = await supabase.from('properties').select('id, title, name, price, currency, status, image_url, district, city').in('id', ids);
  return new Map(((data ?? []) as PropRow[]).map(x => [x.id, x]));
}
/** 26/12 : bien de la page IMMOBILIER → nom, prix, monnaie, photo et statut viennent de sa fiche (avant : la copie du jour où il
 *  avait été rattaché, donc un prix changé dans IMMOBILIER restait l'ancien chez le partenaire). */
export function liveProperty(o: Offer, im: PropRow, p: Partner): Offer {
  const n: Offer = { ...o, title: im.title || im.name || o.title, client_price: im.price ?? o.client_price, currency: im.currency === 'EUR' ? 'EUR' : 'DZD',
    available: !['loue', 'loué', 'vendu', 'indisponible'].includes(String(im.status ?? '')), location: im.district || o.location,
    photos: [...new Set([...(im.image_url ? [im.image_url] : []), ...o.photos])] };
  applyPct(n, p);
  return n;
}
export async function listPartners(): Promise<PartnerView[]> {
  const list = (await load()).filter(p => !hiddenForKarim(p));
  const carIds = list.flatMap(p => p.offers.map(o => o.car_id).filter(Boolean)) as string[];
  const cars = new Map<string, CarRow>();
  const photos = new Map<string, string[]>();
  if (carIds.length) {
    const { data } = await supabase.from('cars').select('id, name, category, base_price, resale_price, image_url, available, seats, fuel, transmission').in('id', carIds);
    for (const c of (data ?? []) as CarRow[]) cars.set(c.id, c);
    const { data: ph } = await supabase.from('car_photos').select('car_id, url, position').in('car_id', carIds).order('position');
    for (const r of (ph ?? []) as { car_id: string; url: string }[]) photos.set(r.car_id, [...(photos.get(r.car_id) ?? []), r.url]);
  }
  const props = await liveProps(list);
  return list.map(p => {
    const offers = p.offers.map(o => {
      const im = o.property_id ? props.get(o.property_id) : undefined;
      if (im) return liveProperty(o, im, p);
      const c = o.car_id ? cars.get(o.car_id) : undefined;
      if (!c) return o;
      const ph = photos.get(c.id) ?? [];
      return {
        ...o, title: c.name, owner_price: c.base_price, client_price: c.resale_price, available: c.available !== false, currency: 'EUR' as const,
        capacity: c.seats ?? o.capacity, photos: [...new Set([...(c.image_url ? [c.image_url] : []), ...ph, ...o.photos])],
        description: o.description || [c.category, c.fuel, c.transmission].filter(Boolean).join(' · '),
      };
    });
    const margins = offers.filter(o => o.client_price && o.owner_price != null && o.owner_price <= o.client_price).map(o => (o.client_price! - o.owner_price!) / o.client_price! * 100);
    const byType: Partial<Record<OfferType, number>> = {};
    for (const o of offers) byType[o.type] = (byType[o.type] ?? 0) + 1;
    return { ...p, offers, stats: { offers: offers.length, byType, avgMarginPct: margins.length ? Math.round(margins.reduce((a, b) => a + b, 0) / margins.length) : null, bilan: inAssociateContext() ? undefined : partnerBilan(p) } };
  });
}

// ── Écriture ────────────────────────────────────────────────────────────────
function partnerFields(b: Record<string, unknown>): Partial<Partner> {
  const f: Partial<Partner> = {};
  const set = <K extends keyof Partner>(k: K, v: Partner[K] | undefined) => { if (v !== undefined) f[k] = v; };
  set('name', str(b['name'], 80));
  set('role', str(b['role'], 120));
  if (b['status'] && PARTNER_STATUS.includes(b['status'] as Partner['status'])) f.status = b['status'] as Partner['status'];
  for (const k of ['phone', 'whatsapp', 'email', 'city', 'address', 'payment_terms', 'deposit', 'contract', 'since', 'notes', 'nickname'] as const) {
    if (k in b) f[k] = str(b[k]) ?? '';
  }
  if ('commission_pct' in b) f.commission_pct = num(b['commission_pct']);
  if ('share_karim' in b) f.share_karim = b['share_karim'] === true || b['share_karim'] === 'true';
  if ('show_karim' in b) f.show_karim = b['show_karim'] === true || b['show_karim'] === 'true';
  if ('cond' in b) f.cond = cleanTypeConds(b['cond']);
  if (b['remove_photo'] === true) f.photo = '';
  if ('rating' in b) { const r = num(b['rating']); f.rating = r == null ? null : Math.max(1, Math.min(5, Math.round(r))); }
  return f;
}

export const upsertPartner = (b: Record<string, unknown>, id?: string, extraPhoto?: string, actor?: string): Promise<Partner> => locked(() => upsertPartner0(b, id, extraPhoto, actor));
async function upsertPartner0(b: Record<string, unknown>, id?: string, extraPhoto?: string, actor?: string): Promise<Partner> {
  const list = await loadW();
  const fields = partnerFields(b);
  // 29/11 (3) : seul Kouider choisit « partagé avec Karim / à moi seul ». Ce que Karim crée est toujours partagé.
  if (actor === 'karim' || inAssociateContext()) { delete fields.share_karim; delete fields.show_karim; if (!id) fields.share_karim = true; }
  else if (!id) fields.share_karim ??= false;   // 18/12 soir : un partenaire trouvé par Kouider est à lui seul et caché, sauf s'il choisit 50/50
  // photo de la personne : base64 (app) ou photo envoyée dans le chat
  const ph = extraPhoto ?? (b['photo'] ? (await uploadPhotos([b['photo']], 'partners/faces'))[0] : undefined);
  if (ph) fields.photo = ph;
  if (id) {
    const p = list.find(x => x.id === id);
    if (!p || hiddenForKarim(p)) throw new Error('Partenaire introuvable');
    const oldName = p.name;
    const pctChanged = 'commission_pct' in fields && fields.commission_pct !== p.commission_pct;
    Object.assign(p, fields, { updated_at: now() });
    if (pctChanged) {   // 04/12 : les offres qui suivent la commission du partenaire sont recalculées (et le PARC pour ses voitures)
      for (const o of p.offers.filter(x => x.pct_from_partner)) {
        if (o.car_id) {
          const { data: car } = await supabase.from('cars').select('resale_price').eq('id', o.car_id).single();
          const rp = (car as { resale_price: number | null } | null)?.resale_price; if (rp != null) o.client_price = rp;
        }
        if (o.property_id) { const im = (await liveProps([p])).get(o.property_id); if (im?.price != null) o.client_price = im.price; }
        applyPct(o, p);
        if (o.car_id && o.owner_price != null) await supabase.from('cars').update({ base_price: o.owner_price }).eq('id', o.car_id);
      }
      void import('../config/pricing.js').then(m => m.refreshPricing()).catch(() => {});
    }
    await save(list);
    if (fields.name && fields.name !== oldName) for (const o of p.offers.filter(x => x.property_id))   // nouveau nom : la note de ses biens suit
      await supabase.from('properties').update({ notes: `Partenaire : ${p.name}` }).eq('id', o.property_id!).eq('notes', `Partenaire : ${oldName}`);
    if ('cond' in fields) {   // 20/12 : ses biens sur le site et les règles de ses voitures suivent tout de suite
      for (const o of p.offers.filter(x => x.property_id)) await supabase.from('properties').update({ conditions: offerCondText(p, o) || null }).eq('id', o.property_id!);
      await import('./rental-rules.js').then(m => m.syncPartnerRules()).catch(e => console.warn('[partenaires] conditions du site', e));
    }
    return p;
  }
  if (!fields.name) throw new Error('Le nom du partenaire est obligatoire');
  if (findPartner(list, fields.name) && !hiddenForKarim(findPartner(list, fields.name)) && norm(findPartner(list, fields.name)!.name) === norm(fields.name)) throw new Error(`« ${fields.name} » existe déjà`);
  const p: Partner = { id: newId(), status: 'actif', offers: [], created_at: now(), updated_at: now(), ...fields, name: fields.name };
  list.push(p);
  await save(list);
  return p;
}

export const deletePartner = (id: string): Promise<void> => locked(() => deletePartner0(id));
async function deletePartner0(id: string): Promise<void> {
  const list = await loadW();
  await save(list.filter(p => p.id !== id));
}

function offerFields(b: Record<string, unknown>): Partial<Offer> {
  const f: Partial<Offer> = {};
  if (b['type'] && OFFER_TYPES.includes(b['type'] as OfferType)) f.type = b['type'] as OfferType;
  if ('title' in b) f.title = str(b['title'], 120) ?? '';
  for (const k of ['description', 'location', 'conditions'] as const) if (k in b) f[k] = str(b[k]) ?? '';
  if ('owner_price' in b) f.owner_price = num(b['owner_price']);
  if ('client_price' in b) f.client_price = num(b['client_price']);
  if ('capacity' in b) f.capacity = num(b['capacity']);
  if (b['unit']) f.unit = String(b['unit']).trim().slice(0, 30);
  if (b['currency'] === 'DZD' || b['currency'] === 'EUR') f.currency = b['currency'];
  if ('available' in b) f.available = b['available'] !== false && b['available'] !== 'false';
  if ('commission_pct' in b) { const c = num(b['commission_pct']); f.commission_pct = c == null ? null : Math.max(0, Math.min(100, c)); }
  if ('cond' in b) f.cond = cleanOfferCond(b['cond']);
  return f;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Part de Kouider (%) pour une offre : la sienne, sinon celle de la fiche partenaire si l'offre la suit. */
export function offerPct(o: Offer, p: Partner): number | null {
  if (o.commission_pct != null) return o.commission_pct;
  return o.pct_from_partner && p.commission_pct != null ? p.commission_pct : null;
}
/** Prix partenaire recalculé depuis le prix client et le % (rien si pas de % : marge fixe tapée à la main). */
function applyPct(o: Offer, p: Partner): void {
  const pct = offerPct(o, p);
  if (pct != null && o.client_price != null) o.owner_price = r2(o.client_price * (1 - pct / 100));
}
/** 04/12 : prix client d'une voiture changé ailleurs (page PRIX, outil Dzaryx) → si elle est « en % » chez un partenaire,
 *  nouveau prix partenaire (base_price) calculé seul. null = voiture à prix fixe ou sans partenaire. */
export const carPctOwner = (carId: string, resale: number): Promise<number | null> => locked(() => carPctOwner0(carId, resale));
async function carPctOwner0(carId: string, resale: number): Promise<number | null> {
  const list = await loadW();
  for (const p of list) for (const o of p.offers) {
    if (o.car_id !== carId) continue;
    const pct = offerPct(o, p);
    if (pct == null) return null;
    o.client_price = resale; o.owner_price = r2(resale * (1 - pct / 100)); o.updated_at = now();
    await save(list);
    return o.owner_price;
  }
  return null;
}

/** 26/12 : le prix du propriétaire d'une voiture a été écrit à la main (PARC, Dzaryx, simulateur). Si ça ne correspond plus au %,
 *  la voiture passe à « prix fixe » : avant, l'ancien % revenait tout seul au prochain changement de prix. */
export const carPriceSet = (carId: string, resale: number | null, base: number | null): Promise<void> => locked(async () => {
  if (base == null) return;
  const list = await loadW();
  for (const p of list) for (const o of p.offers) {
    if (o.car_id !== carId) continue;
    const pct = offerPct(o, p), want = pct != null && resale != null ? r2(resale * (1 - pct / 100)) : null;
    if (pct != null && (want == null || Math.abs(want - base) > 0.05)) { o.commission_pct = null; o.pct_from_partner = false; }
    else if (o.owner_price === base && o.client_price === (resale ?? o.client_price)) return;
    o.owner_price = base; if (resale != null) o.client_price = resale; o.updated_at = now();
    await save(list); return;
  }
});

/** Bien supprimé de la page IMMOBILIER → son offre chez le partenaire disparaît aussi (ses ventes notées restent, sans le lien). */
export const forgetProperty = (id: string): Promise<string[]> => locked(async () => {
  const list = await loadW(), gone: string[] = [];
  for (const p of list) { const l = unlink(p, o => o.property_id === id); if (l) gone.push(p.name); }
  if (gone.length) await save(list);
  return gone;
});
/** Enlève une voiture / un bien de chez un partenaire. Des ventes notées dessus ? L'offre reste, fermée et sans lien (l'argent dû ne se perd pas). */
function unlink(p: Partner, is: (o: Offer) => boolean): boolean {
  const hit = p.offers.filter(is);
  if (!hit.length) return false;
  p.offers = p.offers.filter(o => !hit.includes(o) || (o.sales?.length ?? 0) > 0);
  for (const o of hit) { o.car_id = null; o.property_id = null; o.available = false; o.updated_at = now(); }
  p.updated_at = now();
  return true;
}
export interface OwnerChange { partner?: string | null; pct?: number | null; ownerPrice?: number | null }
/** UNE seule façon de changer le propriétaire d'une voiture / d'un bien (MES BIENS, PARC, IMMOBILIER, Dzaryx) :
 *  enlevé de l'ancien partenaire, rangé chez le nouveau, prix recalculé. partner null = plus chez aucun partenaire. */
export const changeOwner = (a: { car_id?: string; property_id?: string; title: string; client: number | null; currency: 'EUR' | 'DZD'; unit: string; seats?: number | null }, c: OwnerChange): Promise<{ partner: string | null; ownerPrice: number | null }> => locked(async () => {
  const list = await loadW(), is = (o: Offer) => (a.car_id ? o.car_id === a.car_id : !!a.property_id && o.property_id === a.property_id);
  const to = c.partner ? findPartner(list, c.partner) : null;
  if (c.partner && !to) throw new Error(`Partenaire « ${c.partner} » introuvable. Partenaires : ${list.map(x => x.name).join(', ') || 'aucun'}. Ajoute-le d'abord dans PARTENAIRES.`);
  let changed = false;
  for (const p of list) if (p !== to) changed = unlink(p, is) || changed;
  let price: number | null = null;
  if (to) {
    let o = to.offers.find(is);
    if (!o) {
      o = { id: newId(), type: a.car_id ? 'vehicle' : 'property', title: a.title, photos: [], owner_price: null, client_price: a.client, unit: a.unit, currency: a.currency, capacity: a.seats ?? null, available: true,
        car_id: a.car_id ?? null, property_id: a.property_id ?? null, created_at: now(), updated_at: now(), ...(c.pct == null && c.ownerPrice == null && to.commission_pct != null ? { pct_from_partner: true } : {}) };
      to.offers.push(o);
    }
    o.client_price = a.client;
    if (c.pct != null) { if (c.pct !== offerPct(o, to)) { o.commission_pct = c.pct === to.commission_pct ? null : c.pct; o.pct_from_partner = c.pct === to.commission_pct; } }
    else if (c.ownerPrice != null) { o.commission_pct = null; o.pct_from_partner = false; o.owner_price = c.ownerPrice; }
    applyPct(o, to); o.updated_at = now(); to.updated_at = now(); price = o.owner_price; changed = true;
  }
  if (changed) await save(list);
  return { partner: to?.name ?? null, ownerPrice: price };
});
/** Partenaire de chaque voiture / bien : « car:<id> » ou « immo:<id> » → nom et id. */
export async function ownersIndex(): Promise<Map<string, { id: string; name: string; pct: number | null }>> {
  const m = new Map<string, { id: string; name: string; pct: number | null }>();
  for (const p of await load()) for (const o of p.offers) { const k = o.car_id ? `car:${o.car_id}` : o.property_id ? `immo:${o.property_id}` : ''; if (k) m.set(k, { id: p.id, name: p.name, pct: offerPct(o, p) }); }
  return m;
}

/** Ce que rapporte une unité : bénéfice de Kouider, part du partenaire, % réel. */
export function unitProfit(o: Offer): { kouider: number; owner: number; pct: number } | null {
  if (o.client_price == null || o.owner_price == null || o.client_price <= 0) return null;
  const k = r2(o.client_price - o.owner_price);
  return { kouider: k, owner: o.owner_price, pct: Math.round(k / o.client_price * 1000) / 10 };
}

const DEFAULT_UNIT: Record<OfferType, string> = { vehicle: 'jour', property: 'nuit', service: 'prestation', activity: 'personne', other: 'prestation' };

/** Ajoute une offre. add_to_fleet (véhicule) → nouvelle voiture dans le PARC + site ; publish_site (bien) → site immobilier. */
export const addOffer = (partnerId: string, b: Record<string, unknown>, extraPhotos: string[] = []): Promise<{ partner: Partner; offer: Offer; linked?: string }> => locked(() => addOffer0(partnerId, b, extraPhotos));
async function addOffer0(partnerId: string, b: Record<string, unknown>, extraPhotos: string[] = []): Promise<{ partner: Partner; offer: Offer; linked?: string }> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  if (!p || hiddenForKarim(p)) throw new Error('Partenaire introuvable');
  const f = offerFields(b);
  const type = f.type ?? 'other';
  if (!f.title) throw new Error("Le nom de l'offre est obligatoire (ex. « Clio 5 », « Villa Aïn Turck », « Tournée sur la corniche »)");
  const id = newId();
  const photos = [...extraPhotos, ...(await uploadPhotos(b['photos'], `partners/${p.id}/${id}`))];
  const offer: Offer = {
    id, type, title: f.title, description: f.description, photos, owner_price: f.owner_price ?? null, client_price: f.client_price ?? null,
    unit: f.unit ?? DEFAULT_UNIT[type], currency: f.currency ?? 'EUR', capacity: f.capacity ?? null, location: f.location, conditions: f.conditions, ...(f.cond ? { cond: f.cond } : {}),
    available: f.available ?? true, car_id: null, property_id: null, created_at: now(), updated_at: now(),
    ...(f.commission_pct != null ? { commission_pct: f.commission_pct } : f.owner_price == null && p.commission_pct != null ? { pct_from_partner: true } : {}),
  };
  applyPct(offer, p);
  let linked: string | undefined;
  // 19/12 : chaque ville a ses voitures. Partenaire d'Alger = voiture d'Alger, jamais mise en location à Oran par erreur.
  const ag = type === 'vehicle' || type === 'property' ? await import('./agencies.js') : null, town = ag ? await ag.cityIdOf(p.city) : null, away = town && town !== 'oran' ? town : null;
  if (type === 'vehicle' && (b['add_to_fleet'] === true || b['add_to_fleet'] === 'true')) {
    if (offer.currency === 'DZD') throw new Error('Le parc est en euros : donne les prix de cette voiture en euros.');
    if (town === null) throw new Error(`${p.city} n'est pas encore dans la page AGENCES : ajoute cette ville, ou écris « Oran » sur sa fiche si la voiture se loue à Oran.`);
    const VK = await import('./vehicle-kinds.js'), cat = VK.cleanCategory(str(b['category'], 30), offer.title) || 'citadine', nbSeats = num(b['seats']) ?? offer.capacity ?? (VK.isCar(cat) ? 5 : null);   // 29/12 : un bateau sans nombre de places n'en a pas 5 inventées
    const { data, error } = await supabase.from('cars').insert({
      name: offer.title, category: cat, available: away ? false : offer.available,
      base_price: offer.owner_price ?? 0, resale_price: offer.client_price ?? 0, description: offer.description || (await import('./car-describe.js')).carDescription({ name: offer.title, category: cat, fuel: str(b['fuel'], 20), transmission: str(b['transmission'], 20), seats: nbSeats }), currency: 'EUR',
      seats: nbSeats, fuel: str(b['fuel'], 20) ?? null, transmission: str(b['transmission'], 20) ?? null,
      image_url: photos[0] ?? null, created_at: now(),
    }).select('id').single();
    if (error) throw new Error(`Ajout au parc impossible : ${error.message}`);
    offer.car_id = (data as { id: string }).id;
    await VK.afterCreate({ id: offer.car_id, name: offer.title, category: cat }, offer.cond?.min_days != null ? { min_days: offer.cond.min_days } : {});
    const at = away ? await ag!.carToCity(offer.car_id, away, offer.available) : null;
    if (photos.length) await supabase.from('car_photos').insert(photos.map((url, i) => ({ car_id: offer.car_id, url, position: i })));
    linked = !at || at.open || inAssociateContext() ? 'ajoutée au PARC et au site' : `ajoutée au PARC, pour ${at.city}, cachée du site jusqu'à l'ouverture de la ville`;
  }
  if (type === 'property' && b['property_id']) {   // 04/12 : bien DÉJÀ sur la page IMMOBILIER → rattaché à ce partenaire
    offer.property_id = String(b['property_id']).slice(0, 60);
    linked = 'rattaché au bien de la page IMMOBILIER';
  } else if (type === 'property' && (b['publish_site'] === true || b['publish_site'] === 'true')) {
    const { data, error } = await supabase.from('properties').insert({
      title: offer.title, name: offer.title, type: str(b['property_type'], 30) ?? 'appartement', transaction: 'location', status: 'disponible',
      price: offer.client_price, price_type: /jour|nuit/i.test(offer.unit) ? 'jour' : 'mois', currency: offer.currency,
      city: str(b['city'], 60) ?? str(p.city, 60) ?? 'Oran', district: offer.location ?? null, description: offer.description ?? null,
      conditions: offerCondText(p, offer) || null, image_url: photos[0] ?? null, notes: `Partenaire : ${p.name}`,
      monthly_rent: offer.unit === 'mois' ? offer.client_price : null,
    }).select('id').single();
    if (error) throw new Error(`Publication immobilier impossible : ${error.message}`);
    offer.property_id = (data as { id: string }).id;
    if (photos.length) await supabase.from('property_photos').insert(photos.map((url, i) => ({ property_id: offer.property_id, url, position: i })));
    linked = 'publié sur le site (immobilier)';
    await import('./listings.js').then(m => m.refreshSoon('property')).catch(() => {});
  }
  if (offer.property_id) for (const q of list) unlink(q, x => x.property_id === offer.property_id);   // un bien = un seul propriétaire
  p.offers.push(offer);
  p.updated_at = now();
  await save(list);
  if (offer.property_id) await import('./mes-biens.js').then(m => m.forgetOwners([`immo:${offer.property_id}`])).catch(() => {});
  return { partner: p, offer, linked };
}

export const updateOffer = (partnerId: string, offerId: string, b: Record<string, unknown>, extraPhotos: string[] = []): Promise<Offer> => locked(() => updateOffer0(partnerId, offerId, b, extraPhotos));
async function updateOffer0(partnerId: string, offerId: string, b: Record<string, unknown>, extraPhotos: string[] = []): Promise<Offer> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  const o = p?.offers.find(x => x.id === offerId);
  if (!p || !o || hiddenForKarim(p)) throw new Error('Offre introuvable');
  const f = offerFields(b);
  const added = [...extraPhotos, ...(await uploadPhotos(b['photos'], `partners/${p.id}/${o.id}`))];
  if (Array.isArray(b['remove_photos'])) { const rm = new Set((b['remove_photos'] as unknown[]).map(String)); o.photos = o.photos.filter(u => !rm.has(u)); }
  // 04/12 : prix partenaire tapé à la main → marge fixe ; un % donné → prix partenaire recalculé seul
  if (f.commission_pct === undefined && f.owner_price != null) { o.commission_pct = null; o.pct_from_partner = false; }
  if (f.commission_pct !== undefined) { if (f.commission_pct == null) delete f.owner_price; o.pct_from_partner = false; }
  else if (offerPct(o, p) != null) delete f.owner_price;
  Object.assign(o, f, { photos: [...o.photos, ...added], updated_at: now() });
  if (o.car_id && offerPct(o, p) != null && f.client_price === undefined) {
    const { data: car } = await supabase.from('cars').select('resale_price').eq('id', o.car_id).single();
    const rp = (car as { resale_price: number | null } | null)?.resale_price;
    if (rp != null) o.client_price = rp;
  }
  const before = o.owner_price;
  applyPct(o, p);
  if (o.owner_price !== before || (offerPct(o, p) != null && f.client_price !== undefined)) f.owner_price = o.owner_price;
  if (o.car_id) {
    // Véhicule du parc : la source de vérité reste cars (site + app + Carte live)
    const upd: Record<string, unknown> = {};
    if (f.owner_price !== undefined) upd['base_price'] = f.owner_price ?? 0;
    if (f.client_price !== undefined) upd['resale_price'] = f.client_price ?? 0;
    if (f.title) upd['name'] = f.title;
    if (f.available !== undefined) upd['available'] = f.available;
    if (Object.keys(upd).length) {
      const { error } = await supabase.from('cars').update(upd).eq('id', o.car_id);
      if (error) throw new Error(error.message);
      void import('../config/pricing.js').then(m => m.refreshPricing());
    }
    if (added.length) {
      const { data: last } = await supabase.from('car_photos').select('position').eq('car_id', o.car_id).order('position', { ascending: false }).limit(1);
      const start = last?.length ? Number((last[0] as { position: number }).position) + 1 : 0;
      await supabase.from('car_photos').insert(added.map((url, i) => ({ car_id: o.car_id, url, position: start + i })));
    }
  }
  if (o.property_id) {
    const upd: Record<string, unknown> = {};
    if (f.client_price !== undefined) { upd['price'] = f.client_price; if (o.unit === 'mois') upd['monthly_rent'] = f.client_price; }
    if (f.currency) upd['currency'] = f.currency;
    if (f.title) { upd['title'] = f.title; upd['name'] = f.title; }
    if (f.available !== undefined) upd['status'] = f.available ? 'disponible' : 'loue';
    if (f.cond !== undefined || f.conditions !== undefined) upd['conditions'] = offerCondText(p, o) || null;
    if (Object.keys(upd).length) { const { error } = await supabase.from('properties').update(upd).eq('id', o.property_id); if (error) throw new Error(error.message); await import('./listings.js').then(m => m.refreshSoon('property')).catch(() => {}); }
  }
  p.updated_at = now();
  await save(list);
  if (f.cond !== undefined && o.car_id) await import('./rental-rules.js').then(m => m.syncPartnerRules()).catch(e => console.warn('[partenaires] conditions du site', e));
  return o;
}

/** Retire l'offre du partenaire. La voiture/le bien lié reste sur le site sauf remove_linked=true. */
export const deleteOffer = (partnerId: string, offerId: string, removeLinked = false): Promise<string | undefined> => locked(() => deleteOffer0(partnerId, offerId, removeLinked));
async function deleteOffer0(partnerId: string, offerId: string, removeLinked = false): Promise<string | undefined> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  const o = p?.offers.find(x => x.id === offerId);
  if (!p || !o || hiddenForKarim(p)) throw new Error('Offre introuvable');
  let note: string | undefined;
  if (removeLinked && o.car_id) {   // 20/12 : nettoyage complet, et jamais une voiture qui a des locations / de l'argent noté
    const r = await (await import('./car-delete.js')).deleteCarEverywhere(o.car_id, { keepPartnerOffer: true });
    if (!r.ok && !('missing' in r)) note = `${r.name} a un historique (${r.history}) : offre retirée, mais la voiture reste dans le PARC (comptes justes). Retire-la du site si besoin.`;
  }
  if (removeLinked && o.property_id) { const { error } = await supabase.from('properties').delete().eq('id', o.property_id); if (error) throw new Error(error.message); await import('./mes-biens.js').then(m => m.forgetAsset(`immo:${o.property_id}`)).catch(() => {}); await import('./listings.js').then(m => m.refreshSoon('property')).catch(() => {}); }
  p.offers = p.offers.filter(x => x.id !== offerId);
  p.updated_at = now();
  await save(list);
  return note;
}

/** Rattache des voitures existantes du PARC à un partenaire (ex. les 15 voitures de Houari). */
export const linkCars = (partnerId: string, carIds: string[]): Promise<number> => locked(() => linkCars0(partnerId, carIds));
async function linkCars0(partnerId: string, carIds: string[]): Promise<number> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  if (!p || hiddenForKarim(p)) throw new Error('Partenaire introuvable');
  const taken = new Set(list.flatMap(x => x.offers.map(o => o.car_id)).filter(Boolean));
  const { data } = await supabase.from('cars').select('id, name, seats').in('id', carIds);
  let n = 0;
  for (const c of (data ?? []) as { id: string; name: string; seats: number | null }[]) {
    if (taken.has(c.id)) continue;
    p.offers.push({ id: newId(), type: 'vehicle', title: c.name, photos: [], owner_price: null, client_price: null, unit: 'jour', currency: 'EUR',
      capacity: c.seats, available: true, car_id: c.id, property_id: null, created_at: now(), updated_at: now() });
    n++;
  }
  p.updated_at = now();
  await save(list);
  await import('./mes-biens.js').then(m => m.forgetOwners(carIds.map(c => `car:${c}`))).catch(() => {});   // plus « à moi » : il est à ce partenaire
  return n;
}

// ── 04/12 : VENTES sur une offre → bénéfice calculé seul + noté dans Mon argent + ce qu'on doit au partenaire ──
/** Dinars → euros au taux du square (même source que l'or), sinon le taux parallèle. */
export async function dzdToEur(da: number): Promise<number | null> {
  const gold = await import('./gold.js').then(m => m.goldMarket()).catch(() => null);
  let rate = gold?.eurDzd ?? null;
  if (!rate) rate = await import('./exchange-rates.js').then(m => m.getRates()).then(r => r?.parallel?.eur_to_dzd ?? null).catch(() => null);
  return rate ? r2(da / rate) : null;
}

/** Note une vente : qty unités au prix client (ou un total libre) → part partenaire / bénéfice de Kouider → Mon argent. */
export const sellOffer = (partnerId: string, offerId: string, b: { qty?: unknown; total?: unknown; date?: unknown; label?: unknown; record?: boolean }): Promise<{ sale: Sale; text: string }> => locked(() => sellOffer0(partnerId, offerId, b));
async function sellOffer0(partnerId: string, offerId: string, b: { qty?: unknown; total?: unknown; date?: unknown; label?: unknown; record?: boolean }): Promise<{ sale: Sale; text: string }> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  const o = p?.offers.find(x => x.id === offerId);
  if (!p || !o || hiddenForKarim(p)) throw new Error('Offre introuvable');
  if (o.car_id) {   // prix d'une voiture du PARC = cars
    const { data: car } = await supabase.from('cars').select('base_price, resale_price').eq('id', o.car_id).single();
    const c = car as { base_price: number | null; resale_price: number | null } | null;
    if (c?.resale_price != null) o.client_price = c.resale_price;
    if (c?.base_price != null && offerPct(o, p) == null) o.owner_price = c.base_price;
    applyPct(o, p);
  }
  if (o.property_id) { const im = (await liveProps([p])).get(o.property_id); if (im) Object.assign(o, { client_price: im.price ?? o.client_price, currency: im.currency === 'EUR' ? 'EUR' : 'DZD' }); applyPct(o, p); }
  const qty = Math.max(0.5, Math.min(1000, num(b.qty) ?? 1));
  const total = num(b.total);
  const pct = offerPct(o, p);
  const client = r2(total != null && total > 0 ? total : (o.client_price ?? 0) * qty);
  if (!(client > 0)) throw new Error(`Pas de prix client pour « ${o.title} » : donne le total payé par le client (total).`);
  // % → part de Kouider sur le vrai total ; marge fixe → prix partenaire × quantité
  const owner = pct != null ? r2(client * (1 - pct / 100)) : o.owner_price != null ? r2(o.owner_price * qty) : null;
  if (owner == null) throw new Error(`Je ne sais pas combien revient à ${p.name} pour « ${o.title} » : donne son prix (owner_price) ou ton % (commission_pct).`);
  if (owner > client) throw new Error(`Le partenaire toucherait plus que ce que paie le client (${owner} > ${client}) : vérifie les prix.`);
  const kouider = r2(client - owner);
  const eur = o.currency === 'DZD' ? await dzdToEur(kouider) : kouider;
  if (eur == null) throw new Error('Taux du dinar introuvable pour le moment : réessaie dans un instant.');
  const d = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : new Date().toISOString().slice(0, 10);
  const sale: Sale = { id: newId(), d, qty, client, owner, kouider, currency: o.currency, eur, ...(b.label ? { label: String(b.label).slice(0, 80) } : {}), paid: owner === 0, at: now() };
  o.sales = [...(o.sales ?? []), sale].slice(-200);
  p.updated_at = now();
  await save(list);
  const cur = o.currency === 'DZD' ? 'DA' : '€', f = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} ${cur}`;
  let money = '';
  if (b.record !== false && eur > 0) {
    const ma = await import('./mon-argent.js');
    const label = `${o.title}${p.name ? ` · ${p.name}` : ''}`.slice(0, 60);
    const ref = o.property_id ? { src: 'property', id: o.property_id, title: o.title } : undefined;
    if (o.type === 'property') {
      const cEur = o.currency === 'DZD' ? await dzdToEur(client) : client;
      money = await ma.monArgentAdd({ cat: 'appartement', client: cEur ?? eur, owner: r2((cEur ?? eur) - eur), label, ref, houari_bof: true }).catch(e => `(Mon argent : ${e instanceof Error ? e.message : e})`);
    } else money = await ma.monArgentAdd({ cat: 'service', amount: eur, label, houari_bof: true }).catch(e => `(Mon argent : ${e instanceof Error ? e.message : e})`);
  }
  const text = `✅ ${o.title} — ${qty} ${o.unit}${qty > 1 && !/[sx]$/.test(o.unit) ? 's' : ''} : le client paie ${f(client)}\n`
    + `• ${p.name} : ${f(owner)}${owner > 0 ? ' (à lui donner)' : ''}\n• TON BÉNÉFICE : ${f(kouider)}${pct != null ? ` (${pct} %)` : ''}${o.currency === 'DZD' ? ` ≈ ${Math.round(eur)} €` : ''}`
    + (money ? `\n💰 Mon argent : ${money}` : '');
  return { sale, text };
}

/** Ce que Kouider doit encore à chaque partenaire (ventes notées pas encore payées). */
export async function partnerDebts(): Promise<Array<{ partner: string; id: string; EUR: number; DZD: number; sales: number }>> {
  return (await load()).filter(p => !hiddenForKarim(p)).map(p => {
    const open = p.offers.flatMap(o => (o.sales ?? []).filter(s => !s.paid && s.owner > 0).map(s => ({ ...s, cur: o.currency })));
    return { partner: p.name, id: p.id, EUR: r2(open.filter(s => s.cur === 'EUR').reduce((a, s) => a + s.owner, 0)), DZD: r2(open.filter(s => s.cur === 'DZD').reduce((a, s) => a + s.owner, 0)), sales: open.length };
  }).filter(x => x.sales > 0);
}
/** « J'ai payé Houari » → toutes ses ventes en attente (ou une seule) passent payées. */
export const markPartnerPaid = (partnerId: string, saleId?: string): Promise<number> => locked(() => markPartnerPaid0(partnerId, saleId));
async function markPartnerPaid0(partnerId: string, saleId?: string): Promise<number> {
  const list = await loadW();
  const p = list.find(x => x.id === partnerId);
  if (!p) throw new Error('Partenaire introuvable');
  let n = 0;
  for (const o of p.offers) for (const s of o.sales ?? []) if (!s.paid && (!saleId || s.id === saleId)) { s.paid = true; n++; }
  await save(list);
  return n;
}
/** Bilan d'un partenaire : ventes, total client, sa part, bénéfice de Kouider (par devise). */
export function partnerBilan(p: Partner): { sales: number; byCur: Record<string, { client: number; owner: number; kouider: number; owed: number }>; eur: number } {
  const byCur: Record<string, { client: number; owner: number; kouider: number; owed: number }> = {};
  let n = 0, eur = 0;
  for (const o of p.offers) for (const s of o.sales ?? []) {
    const c = (byCur[s.currency] ??= { client: 0, owner: 0, kouider: 0, owed: 0 });
    c.client = r2(c.client + s.client); c.owner = r2(c.owner + s.owner); c.kouider = r2(c.kouider + s.kouider); if (!s.paid) c.owed = r2(c.owed + s.owner);
    n++; eur = r2(eur + s.eur);
  }
  return { sales: n, byCur, eur };
}

// ── Outil Dzaryx « partners » ───────────────────────────────────────────────
const money = (n: number | null | undefined, cur = 'EUR') => (n == null ? '?' : `${Math.round(n * 10) / 10} ${cur === 'DZD' ? 'DA' : '€'}`);
/** Texte des conditions d'une offre pour la fiche publique (bien immobilier) : conditions réglées + texte libre. */
export const offerCondText = (p: Partner, o: Offer): string => [condSummary(effectiveCond(p, o), o.type, o.currency).join(', '), o.conditions].filter(x => x?.trim()).join('. ');
export function offerLine(o: Offer, p?: Partner): string {
  const cl = p ? condSummary(effectiveCond(p, o), o.type, o.currency) : [];
  const m = o.client_price != null && o.owner_price != null ? o.client_price - o.owner_price : null;
  const pct = o.commission_pct ?? null;
  return `• [${OFFER_LABEL[o.type]}] ${o.title}${pct === 100 ? ' (à toi)' : pct != null || o.pct_from_partner ? ` (ta part ${pct ?? 'du partenaire'} %)` : ''}${o.available ? '' : ' (indisponible)'} — partenaire ${money(o.owner_price, o.currency)} · client ${money(o.client_price, o.currency)} /${o.unit}${m != null ? ` · marge ${money(m, o.currency)}${o.client_price ? ` (${Math.round(m / o.client_price * 100)} %)` : ''}` : ''}${o.capacity ? ` · ${o.capacity} pers./places` : ''}${o.location ? ` · ${o.location}` : ''}${o.photos.length ? ` · ${o.photos.length} photo(s)` : ''}${o.car_id ? ' · dans le PARC' : ''}${o.property_id ? ' · sur le site' : ''}${cl.length ? ` · conditions : ${cl.join(', ')}` : ''}`;
}
function partnerText(p: PartnerView): string {
  const info = [p.role, p.city, p.phone && `📞 ${p.phone}`, p.whatsapp && `WhatsApp ${p.whatsapp}`, p.email, p.payment_terms && `Paiement : ${p.payment_terms}`,
    p.commission_pct != null && `Commission ${p.commission_pct} %`, p.deposit && `Caution : ${p.deposit}`, p.contract && `Contrat : ${p.contract}`, p.since && `Depuis ${p.since}`,
    p.rating && `${'★'.repeat(p.rating)}`].filter(Boolean).join(' · ');
  const extra = [p.nickname && `Surnom : ${p.nickname}`, inAssociateContext() || !assocInFik() ? '' : p.share_karim !== true ? `Bénéfice : à Kouider seul (pas de partage avec ${assocName()})` : `Bénéfice : partagé 50/50 avec ${assocName()}`, p.photo && 'photo enregistrée'].filter(Boolean).join(' · ');
  return `🤝 ${p.name} (${p.status})\n${extra}${info ? `\n${info}` : ''}${p.notes ? `\nNotes : ${p.notes}` : ''}\n${p.offers.length ? p.offers.map(o => offerLine(o, p)).join('\n') : 'Aucune offre enregistrée.'}${p.stats.avgMarginPct != null ? `\nMarge moyenne : ${p.stats.avgMarginPct} %` : ''}`;
}

export async function partnersTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  const action = String(input['action'] ?? 'list');
  try {
    const list = await listPartners();
    const who = String(input['partner'] ?? input['name'] ?? '').trim();
    const p = who ? findPartner(list, who) as PartnerView | null : null;
    const needP = () => { if (!p) throw new Error(who ? `Partenaire « ${who} » introuvable. Partenaires : ${list.map(x => x.name).join(', ') || 'aucun'}.` : 'Précise le partenaire (partner).'); return p; };
    switch (action) {
      case 'list':
        if (!list.length) return 'Aucun partenaire enregistré. Ajoute-en un avec action add_partner (ou dans l\'app : page PARTENAIRES).';
        return list.map(x => `🤝 ${x.name} (${x.status}) — ${x.role ?? ''} ${x.city ?? ''} · ${x.stats.offers} offre(s) : ${Object.entries(x.stats.byType).map(([t, n]) => `${n} ${OFFER_LABEL[t as OfferType].toLowerCase()}${n > 1 && t !== 'property' ? 's' : ''}`).join(', ') || '—'}${x.stats.avgMarginPct != null ? ` · marge moy. ${x.stats.avgMarginPct} %` : ''}`).join('\n');
      case 'show': return partnerText(needP());
      case 'add_partner': {
        const np = await upsertPartner(input);
        return `✅ Partenaire « ${np.name} » ajouté. Ajoute ses offres (véhicules, biens, services, activités) avec action add_offer, ou dans l'app : page PARTENAIRES.`;
      }
      case 'update_partner': {
        const face = input['set_photo'] === true ? (await takeSessionPhotos(sessionId))[0] : undefined;
        if (input['set_photo'] === true && !face) return 'Envoie-moi d\'abord la photo de la personne dans le chat, puis redemande.';
        const up = await upsertPartner(input['new_name'] ? { ...input, name: input['new_name'], photo: undefined } : { ...input, name: undefined, photo: undefined }, needP().id, face);
        return `✅ Fiche de ${up.name} mise à jour${face ? ' (photo ajoutée)' : ''}.`;
      }
      case 'remove_partner': {
        if (inAssociateContext()) return 'Retirer un partenaire, c\'est Kouider qui le fait.';
        if (input['confirm'] !== true) return `⚠️ Supprimer ${needP().name} et ses ${p!.offers.length} offre(s) de la liste des partenaires ? (les voitures/biens restent sur le site). Rappelle avec confirm=true après le oui de Kouider.`;
        await deletePartner(needP().id);
        return `🗑️ ${p!.name} retiré des partenaires.`;
      }
      case 'add_offer': {
        const photos = await takeSessionPhotos(sessionId);
        const r = await addOffer(needP().id, input, photos);
        return `✅ Ajouté chez ${r.partner.name}${r.linked ? ` (${r.linked})` : ''} :\n${offerLine(r.offer)}`;
      }
      case 'update_offer': {
        const o = findOffer(needP(), String(input['offer'] ?? input['title'] ?? ''));
        if (!o) return `❌ Offre introuvable chez ${p!.name}. Offres : ${p!.offers.map(x => x.title).join(', ')}.`;
        const photos = await takeSessionPhotos(sessionId);
        const body = { ...input }; delete body['title'];
        if (input['new_title']) body['title'] = input['new_title'];
        const u = await updateOffer(p!.id, o.id, body, photos);
        return `✅ Offre mise à jour${u.car_id ? ' (parc et site aussi)' : ''} :\n${offerLine(u)}`;
      }
      case 'remove_offer': {
        const o = findOffer(needP(), String(input['offer'] ?? input['title'] ?? ''));
        if (!o) return `❌ Offre introuvable chez ${p!.name}.`;
        if (input['confirm'] !== true) return `⚠️ Retirer « ${o.title} » de chez ${p!.name}${o.car_id || o.property_id ? (input['remove_linked'] === true ? ' ET du site' : ' (elle reste sur le site)') : ''} ? Rappelle avec confirm=true après le oui de Kouider.`;
        const note = await deleteOffer(p!.id, o.id, input['remove_linked'] === true);
        return `🗑️ « ${o.title} » retiré de chez ${p!.name}.${note ? `\n⚠️ ${note}` : ''}`;
      }
      case 'link_cars': {
        const names = Array.isArray(input['cars']) ? (input['cars'] as unknown[]).map(String) : [];
        const { data } = await supabase.from('cars').select('id, name');
        const all = (data ?? []) as { id: string; name: string }[];
        const ids = names.length && !names.includes('all') ? all.filter(c => names.some(n => norm(c.name).includes(norm(n)))).map(c => c.id) : all.map(c => c.id);
        const n = await linkCars(needP().id, ids);
        return `✅ ${n} voiture(s) du parc rattachée(s) à ${p!.name}.`;
      }
      case 'vendre': {   // 04/12 : « j'ai vendu 2 h de jet ski chez X à 8 000 DA » → bénéfice calculé + Mon argent
        const o = findOffer(needP(), String(input['offer'] ?? input['title'] ?? ''));
        if (!o) return `❌ Offre introuvable chez ${p!.name}. Offres : ${p!.offers.map(x => x.title).join(', ') || 'aucune'}.`;
        return (await sellOffer(p!.id, o.id, { qty: input['qty'], total: input['total'], date: input['date'], label: input['label'] })).text;
      }
      case 'dettes': {
        const d = await partnerDebts();
        if (!d.length) return '✅ Tu ne dois rien à tes partenaires (toutes les ventes notées sont payées).';
        return '💸 Ce que tu dois encore à tes partenaires :\n' + d.map(x => `• ${x.partner} : ${[x.EUR ? `${Math.round(x.EUR)} €` : '', x.DZD ? `${Math.round(x.DZD).toLocaleString('fr-FR')} DA` : ''].filter(Boolean).join(' + ')} (${x.sales} vente${x.sales > 1 ? 's' : ''})`).join('\n');
      }
      case 'payer': {
        const n = await markPartnerPaid(needP().id);
        return n ? `✅ ${n} vente(s) de ${p!.name} marquée(s) payée(s).` : `Rien à payer à ${p!.name}.`;
      }
      case 'bilan': {
        const b = partnerBilan(needP());
        if (!b.sales) return `Aucune vente notée avec ${p!.name} pour le moment.`;
        return `📊 ${p!.name} — ${b.sales} vente(s)\n` + Object.entries(b.byCur).map(([c, v]) => { const u = c === 'DZD' ? 'DA' : '€'; return `• ${c} : clients ${Math.round(v.client).toLocaleString('fr-FR')} ${u} · ${p!.name} ${Math.round(v.owner).toLocaleString('fr-FR')} ${u} · TON BÉNÉFICE ${Math.round(v.kouider).toLocaleString('fr-FR')} ${u}${v.owed ? ` · encore dû : ${Math.round(v.owed).toLocaleString('fr-FR')} ${u}` : ''}`; }).join('\n') + `\nTotal bénéfice ≈ ${Math.round(b.eur)} €`;
      }
      case 'search': {
        const q = norm(String(input['query'] ?? ''));
        const type = input['type'] as OfferType | undefined;
        const hits = list.flatMap(x => x.offers.filter(o => (!type || o.type === type) && (!q || norm(`${o.title} ${o.description ?? ''} ${o.location ?? ''}`).includes(q))).map(o => `${offerLine(o, x)} — chez ${x.name}${x.phone ? ` (${x.phone})` : ''}`));
        return hits.length ? hits.slice(0, 40).join('\n') : 'Aucune offre trouvée chez les partenaires.';
      }
      default: return `❌ action inconnue : ${action}`;
    }
  } catch (err) {
    return `❌ Partenaires : ${err instanceof Error ? err.message : String(err)}`;
  }
}
