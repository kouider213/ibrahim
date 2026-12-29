// 27/12 : LES ANNONCES DU SITE (voitures à vendre + immobilier), une seule logique pour l'app, Telegram et les partenaires.
// - ce qui est écrit est toujours rangé pareil (carburant, boîte, type, statut, prix) → les filtres du site marchent ;
// - on retrouve l'annonce comme on en parle (« la Renault Clio 4 », « l'appart de Hay Badr ») sans jamais prendre la mauvaise ;
// - après chaque écriture le site est refait tout de suite, et Dzaryx regarde vraiment la page avant de dire « c'est en ligne ».
import { supabase } from './supabase.js';
import type { SiteKind } from './site-sync.js';

export type ListingKind = 'property' | 'sale';
type Row = Record<string, any>;
const SITE = 'https://fikconciergerie.com';
export const TABLE = { property: 'properties', sale: 'vehicles_for_sale' } as const;
const PATH = { property: '/immo', sale: '/vente-voitures' } as const;
export const listingUrl = (kind: ListingKind, id: string) => `${SITE}${PATH[kind]}/${id}`;

export const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** « 2 450 000 », « 2.450.000 DA », « 85 m² » → nombre ; rien de lisible → undefined. */
export function toNum(v: unknown): number | null | undefined {
  if (v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : undefined;
  let s = String(v).replace(/(da|dzd|eur|€|km|m²|m2)\s*$/i, '').replace(/[\s\u00a0\u202f']/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  s = s.replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
}
const STATUS: Record<string, string> = {
  disponible: 'disponible', libre: 'disponible', dispo: 'disponible', 'en ligne': 'disponible', vendu: 'vendu', vendue: 'vendu', loue: 'loue', louee: 'loue',
  reserve: 'reserve', reservee: 'reserve', bientot: 'coming_soon', coming_soon: 'coming_soon', 'coming soon': 'coming_soon', en_travaux: 'coming_soon', 'en travaux': 'coming_soon',
};
export function normStatus(kind: ListingKind, s: unknown): string | undefined {
  const k = STATUS[norm(s)];
  return kind === 'sale' && k === 'loue' ? undefined : k;
}
export const STATUS_FR: Record<string, string> = { disponible: 'disponible', loue: 'loué', vendu: 'vendu', reserve: 'réservé', coming_soon: 'bientôt' };
export function normFuel(s: unknown): string | null {
  const k = norm(s); if (!k) return null;
  if (/plug|rechargeable/.test(k)) return 'Hybride rechargeable';
  if (/hybrid/.test(k)) return 'Hybride';
  if (/electri/.test(k)) return 'Électrique';
  if (/gpl|gaz\b|sirghaz/.test(k)) return 'GPL';
  if (/diesel|gasoil|gazole|mazout|hdi|tdi|dci/.test(k)) return 'Diesel';
  if (/essence|petrol|benzin/.test(k)) return 'Essence';
  return String(s).trim();
}
export function normGear(s: unknown): string | null {
  const k = norm(s); if (!k) return null;
  return /auto|dsg|bva|eat/.test(k) ? 'Automatique' : /manu|bvm/.test(k) ? 'Manuelle' : String(s).trim();
}
export function normType(s: unknown): string {
  const k = norm(s);
  if (!k || /^(appart|f\d|t\d|flat)/.test(k)) return 'appartement';
  if (/^(local|commerc|magasin|boutique)/.test(k)) return 'local';
  return k;
}
const cap = (s: string) => (s === s.toLowerCase() ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const NUMS = { property: ['price', 'surface', 'rooms', 'bedrooms', 'bathrooms', 'floor', 'deposit', 'charges_amount'], sale: ['price', 'year', 'mileage'] };
const TEXTS = { property: ['title', 'city', 'district', 'address', 'description', 'conditions', 'min_duration', 'image_url', 'tenant_name', 'notes'], sale: ['brand', 'model', 'city', 'description', 'condition', 'image_url'] };
const NEVER_EMPTY = new Set(['title', 'brand', 'model']);

/** Seulement les champs connus, bien rangés. `bad` = valeurs illisibles (jamais écrites en silence). */
export function cleanListing(kind: ListingKind, b: Row): { fields: Row; bad: string[] } {
  const fields: Row = {}, bad: string[] = [];
  for (const k of NUMS[kind]) if (k in b && b[k] !== undefined) { const n = toNum(b[k]); if (n === undefined) bad.push(k); else fields[k] = n === null || k === 'price' && n === 0 ? null : n; }
  if (fields['year'] && (fields['year'] < 1950 || fields['year'] > new Date().getFullYear() + 1)) { bad.push('year'); delete fields['year']; }
  for (const k of TEXTS[kind]) if (k in b && b[k] !== undefined) { const t = String(b[k] ?? '').trim(); if (t || !NEVER_EMPTY.has(k)) fields[k] = t || null; }
  if (fields['city']) fields['city'] = cap(fields['city']);
  if (b['featured'] !== undefined && b['featured'] !== null) fields['featured'] = b['featured'] === true || b['featured'] === 'true';
  if (b['currency']) { const c = norm(b['currency']); fields['currency'] = /eur|€/.test(c) ? 'EUR' : 'DZD'; }
  if (b['status']) { const s = normStatus(kind, b['status']); if (s) fields['status'] = s; else bad.push('status'); }
  if (kind === 'sale') {
    if (b['fuel'] !== undefined) fields['fuel'] = normFuel(b['fuel']);
    if (b['transmission'] !== undefined) fields['transmission'] = normGear(b['transmission']);
  } else {
    if (b['type']) fields['type'] = normType(b['type']);
    if (b['transaction']) fields['transaction'] = /vente|vendre|achat/.test(norm(b['transaction'])) ? 'vente' : 'location';
    if (b['price_type']) fields['price_type'] = /jour|nuit/.test(norm(b['price_type'])) ? 'jour' : /total/.test(norm(b['price_type'])) ? 'total' : 'mois';
    if (b['charges_included'] !== undefined && b['charges_included'] !== null) fields['charges_included'] = b['charges_included'] === true || b['charges_included'] === 'true';
  }
  return { fields, bad };
}
/** Vente = prix total ; location = par mois ou par jour. Le loyer interne suit le prix. `name` = ancien double du titre. */
export function derived(fields: Row, before: Row = {}): Row {
  const f = { ...fields };
  if (f['title']) f['name'] = f['title'];
  if (['price', 'transaction', 'price_type'].some(k => k in f)) {
    const m = { ...before, ...f }, sale = m['transaction'] === 'vente';
    const per = sale ? 'total' : m['price_type'] === 'jour' ? 'jour' : 'mois';
    f['price_type'] = per; f['monthly_rent'] = per === 'mois' ? m['price'] ?? null : null;
  }
  return f;
}

export const nameOf = (kind: ListingKind, r: Row): string => kind === 'property'
  ? r['title'] || r['name'] || 'Bien'
  : `${norm(r['model']).startsWith(`${norm(r['brand'])} `) ? '' : `${r['brand']} `}${r['model']}${r['year'] ? ` (${r['year']})` : ''}`;

const FILLER = new Set('le la les l un une de du des d a au aux en pour sur mon ma mes notre nos ce cet cette vendre vente louer location voiture voitures vehicule annonce bien immo immobilier site qui est elle il celle celui avec et'.split(' '));
const TYPE_WORD: Record<string, string> = { appart: 'appartement', appartement: 'appartement', villa: 'villa', maison: 'maison', studio: 'studio', local: 'local', terrain: 'terrain', bureau: 'bureau', duplex: 'duplex' };
const words = (s: unknown) => norm(s).replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').split(' ').filter(Boolean);
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b) || a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++miss > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return miss + (a.length - i) + (b.length - j) <= 1;
}
/** Tous les mots précis doivent coller (« Clio 5 » ne tombe jamais sur la Clio 4). `close` = ce qui ressemble, à proposer. */
export function matchListing(kind: ListingKind, rows: Row[], query: string): { hits: Row[]; close: Row[] } {
  if (/^[0-9a-f-]{36}$/i.test(query.trim())) return { hits: rows.filter(r => r['id'] === query.trim()), close: [] };
  const all = words(query).filter(w => !FILLER.has(w)), soft = kind === 'property' ? all.filter(w => TYPE_WORD[w]) : [], hard = all.filter(w => !soft.includes(w));
  const scored = rows.map(r => {
    const bag = kind === 'property' ? words([r['title'], r['name'], r['district'], r['city'], r['address'], r['type']].join(' ')) : words([r['brand'], r['model'], r['year'], r['city'], r['fuel'], r['transmission'], r['brand'] === 'Volkswagen' ? 'vw' : '', r['brand'] === 'Mercedes-Benz' ? 'mercedes' : ''].join(' '));
    const has = (w: string) => bag.some(x => TYPE_WORD[w] ? x === w : near(w, x)) || (w.length >= 4 && bag.some(x => x.startsWith(w)));
    return { r, n: hard.filter(has).length, t: soft.filter(w => norm(r['type']) === TYPE_WORD[w] || has(w)).length };
  });
  let hits = scored.filter(x => (hard.length ? x.n === hard.length : soft.length > 0 && x.t === soft.length));
  const top = Math.max(0, ...hits.map(x => x.t)); hits = hits.filter(x => x.t === top);
  if (hits.length > 1) { const open = hits.filter(x => !['vendu', 'loue'].includes(norm(x.r['status']))); if (open.length === 1) hits = open; }
  return { hits: hits.map(x => x.r), close: hits.length ? [] : scored.filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 4).map(x => x.r) };
}
/** L'annonce, ou la phrase à répondre (rien trouvé / plusieurs). */
export async function findListing(kind: ListingKind, query: string): Promise<Row | string> {
  const { data, error } = await supabase.from(TABLE[kind]).select('*').order('created_at', { ascending: false }).limit(300);
  if (error) return `❌ Je n'ai pas pu lire les annonces (${error.message}). Rien n'a été changé.`;
  const rows = (data ?? []) as Row[], what = kind === 'property' ? 'bien' : 'voiture à vendre';
  if (!rows.length) return `ℹ️ Il n'y a encore aucun${kind === 'property' ? '' : 'e'} ${what} sur le site.`;
  const { hits, close } = matchListing(kind, rows, query);
  const line = (r: Row) => `• ${nameOf(kind, r)}${r['district'] ? ` — ${r['district']}` : ''}${r['price'] ? ` · ${priceText(r)}` : ''} · ${STATUS_FR[normStatus(kind, r['status']) ?? ''] ?? r['status']}`;
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) return `⚠️ Plusieurs annonces correspondent à « ${query} » :\n${hits.slice(0, 8).map(line).join('\n')}\nPrécise laquelle. Rien n'a été changé.`;
  return `❌ Aucun${kind === 'property' ? '' : 'e'} ${what} ne correspond à « ${query} ».${close.length ? `\nLes plus proches :\n${close.map(line).join('\n')}` : ''}\nRien n'a été changé.`;
}

const grp = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/** Prix en clair, avec la façon de parler d'Algérie : « 2 450 000 DA (245 millions) ». */
export function priceText(r: Row): string {
  if (!r['price']) return 'prix sur demande';
  const n = Number(r['price']), eur = r['currency'] === 'EUR', m = n / 10_000;
  const per = r['transaction'] && r['transaction'] !== 'vente' ? (r['price_type'] === 'jour' ? '/jour' : '/mois') : '';
  return `${grp(n)} ${eur ? '€' : 'DA'}${per}${!eur && m >= 1 && Number.isInteger(m * 10) ? ` (${m >= 1000 && Number.isInteger(m / 100) ? `${String(m / 1000).replace('.', ',')} milliard${m >= 2000 ? 's' : ''}` : `${String(m).replace('.', ',')} million${m >= 2 ? 's' : ''}`} de centimes)` : ''}`;
}

/** Refait les pages publiques tout de suite (sinon : 30 s et une première visite). Jamais bloquant. */
export async function refreshSite(kind: SiteKind): Promise<boolean> {
  const token = process.env['INTERNAL_API_TOKEN'];
  if (!token) return false;
  try {
    const r = await fetch(`${SITE}/api/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-token': token }, body: JSON.stringify({ kind }), signal: AbortSignal.timeout(12_000) });
    return r.ok;
  } catch { return false; }
}
const soon = new Map<string, NodeJS.Timeout>();
/** Plusieurs écritures de suite (fiche puis photos) = un seul rafraîchissement. */
export function refreshSoon(kind: SiteKind): void {
  clearTimeout(soon.get(kind));
  const t = setTimeout(() => { soon.delete(kind); void refreshSite(kind); }, 1200); t.unref?.(); soon.set(kind, t);
}
/** Regarde la vraie page du site. La phrase dit ce qui a été VU, pas ce qui est espéré. */
export async function siteLine(kind: ListingKind, id: string): Promise<string> {
  const url = listingUrl(kind, id);
  await refreshSite(kind);
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`${SITE}${PATH[kind]}?moi=1`, { signal: AbortSignal.timeout(8_000) });
      if (r.ok && (await r.text()).includes(id)) return `🌐 Vérifié, c'est en ligne : ${url}`;
    } catch { /* site lent : on le dit */ }
    if (!i) await new Promise(r => setTimeout(r, 1500));
  }
  return `🌐 Enregistré. Je n'ai pas encore vu l'annonce sur la page du site, elle s'y met d'ici une minute : ${url}`;
}

const FR: Record<string, string> = {
  price: 'prix', title: 'titre', description: 'description', address: 'adresse', city: 'ville', district: 'quartier', surface: 'surface', rooms: 'pièces', bedrooms: 'chambres', bathrooms: 'salles de bain',
  floor: 'étage', conditions: 'conditions', deposit: 'caution', min_duration: 'durée minimum', charges_included: 'charges comprises', charges_amount: 'charges', featured: 'en avant', type: 'type', transaction: 'transaction',
  price_type: 'prix par', currency: 'monnaie', status: 'statut', brand: 'marque', model: 'modèle', year: 'année', mileage: 'kilométrage', fuel: 'carburant', transmission: 'boîte', condition: 'état', image_url: 'photo principale',
};
const show = (k: string, v: unknown, r: Row): string => v == null || v === '' ? 'vide' : typeof v === 'boolean' ? (v ? 'oui' : 'non') : k === 'price' ? priceText(r) : k === 'status' ? STATUS_FR[String(v)] ?? String(v) : k === 'floor' && Number(v) === 0 ? 'rez-de-chaussée' : k === 'price_type' ? ({ jour: 'jour', mois: 'mois', total: 'prix total' } as Row)[String(v)] : k === 'transaction' ? (v === 'vente' ? 'à vendre' : 'à louer')
  : ['mileage', 'surface', 'deposit', 'charges_amount'].includes(k) ? `${grp(Number(v))}${k === 'mileage' ? ' km' : k === 'surface' ? ' m²' : r['currency'] === 'EUR' ? ' €' : ' DA'}` : String(v).length > 60 ? `${String(v).slice(0, 57)}…` : String(v);
/** « prix : 2 500 000 DA → 2 300 000 DA » pour chaque champ vraiment changé. */
export function changes(before: Row, after: Row, keys: string[]): string[] {
  return keys.filter(k => FR[k] && String(before[k] ?? '') !== String(after[k] ?? '')).map(k => `• ${FR[k]} : ${show(k, before[k], before)} → ${show(k, after[k], after)}`);
}
const missing = (kind: ListingKind, r: Row, photos: number): string => {
  const m = kind === 'property'
    ? [!r['price'] && 'le prix', !r['surface'] && 'la surface', !r['district'] && 'le quartier', !r['description'] && 'une description', !photos && 'des photos']
    : [!r['price'] && 'le prix', !r['year'] && "l'année", r['mileage'] == null && 'le kilométrage', !r['fuel'] && 'le carburant', !r['transmission'] && 'la boîte', !photos && 'des photos'];
  const l = m.filter(Boolean) as string[];
  return l.length ? `\n💡 Il manque ${l.join(', ')} : une annonce complète attire plus de clients.` : '';
};
const badText = (bad: string[]) => bad.length ? `\n⚠️ Pas compris, donc pas écrit : ${bad.map(k => FR[k] ?? k).join(', ')}.` : '';

type Attach = (id: string) => Promise<number>;
export async function createListing(kind: ListingKind, input: Row, attach?: Attach): Promise<string> {
  const { fields, bad } = cleanListing(kind, input);
  if (kind === 'property' ? !fields['title'] || !fields['transaction'] : !fields['brand'] || !fields['model']) return kind === 'property' ? '❌ Il me faut un titre et si c\'est à louer ou à vendre.' : '❌ Il me faut la marque et le modèle.';
  if (bad.includes('price')) return '❌ Je n\'ai pas compris le prix, rien n\'a été ajouté. Redis-le en chiffres.';
  // Dit deux fois (ou message renvoyé) : pas deux annonces identiques
  const { data: rows } = await supabase.from(TABLE[kind]).select('*').order('created_at', { ascending: false }).limit(50);
  const same = ((rows ?? []) as Row[]).find(r => norm(nameOf(kind, r)) === norm(nameOf(kind, fields)) && norm(r['district']) === norm(fields['district']) && String(r['price'] ?? '') === String(fields['price'] ?? '') && (kind === 'property' ? r['transaction'] === fields['transaction'] : String(r['mileage'] ?? '') === String(fields['mileage'] ?? '')) && normStatus(kind, r['status']) === 'disponible');
  if (same) { const n = attach ? await attach(same['id']) : 0; return `ℹ️ Cette annonce existe déjà : ${nameOf(kind, same)}. Je n'en ai pas créé une deuxième.${n ? ` 📸 ${n} photo${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}.` : ''}\n${await siteLine(kind, same['id'])}`; }
  const base: Row = { city: 'Oran', currency: 'DZD', status: 'disponible', ...(kind === 'property' ? { type: 'appartement' } : {}) };
  for (const k of Object.keys(base)) if (fields[k] == null) fields[k] = base[k];
  const row = kind === 'property' ? derived(fields) : fields;
  const { data, error } = await supabase.from(TABLE[kind]).insert([row]).select('*').single();
  if (error || !data) return `❌ L'annonce n'a pas été ajoutée (${error?.message ?? 'pas de réponse'}).`;
  const r = data as Row, n = attach ? await attach(r['id']) : 0;
  const what = kind === 'property' ? `${r['transaction'] === 'vente' ? 'à vendre' : 'à louer'}, ${[r['district'], r['city']].filter(Boolean).join(', ')}` : `à vendre, ${r['city']}`;
  return `✅ ${nameOf(kind, r)} — ${what} · ${priceText(r)}${n ? ` · 📸 ${n} photo${n > 1 ? 's' : ''}` : ''}\n${await siteLine(kind, r['id'])}${missing(kind, r, n)}${badText(bad)}\n💡 Dis-moi ses options (${kind === 'property' ? 'Wi-Fi, clim, parking, vue sur mer' : 'CarPlay, caméra, clim, première main'}…) : je les mets sur sa fiche et je m'en sers avec les clients.`;
}

export async function updateListing(kind: ListingKind, query: string, input: Row, attach?: Attach): Promise<string> {
  const given: Row = Object.fromEntries(Object.entries(input).filter(([, v]) => v != null && v !== ''));   // champ vide = pas parlé, jamais effacé
  delete given['status'];
  for (const k of Array.isArray(input['clear']) ? (input['clear'] as string[]) : []) if (FR[k] && !NEVER_EMPTY.has(k) && k !== 'status') given[k] = '';
  const { fields, bad } = cleanListing(kind, given);
  if (!Object.keys(fields).length && !attach) return bad.length ? `❌ Pas compris : ${bad.map(k => FR[k] ?? k).join(', ')}. Rien n'a été changé.` : '❌ Dis-moi ce qu\'il faut changer (prix, photo, description, km…).';
  const found = await findListing(kind, query);
  if (typeof found === 'string') return found;
  const upd: Row = kind === 'property' ? { ...derived(fields, found), updated_at: new Date().toISOString() } : fields;
  let after = found;
  if (Object.keys(fields).length) {
    const { data, error } = await supabase.from(TABLE[kind]).update(upd).eq('id', found['id']).select('*').single();
    if (error || !data) return `❌ Pas modifié (${error?.message ?? 'pas de réponse'}).`;
    after = data as Row;
  }
  const n = attach ? await attach(found['id']) : 0, diff = changes(found, after, Object.keys(upd));
  if (!diff.length && !n) return `ℹ️ ${nameOf(kind, after)} : rien à changer, c'était déjà comme ça.${attach ? ' Je n\'ai pas trouvé de nouvelle photo : envoie-la-moi puis redis-le.' : ''}${badText(bad)}`;
  return `✅ ${nameOf(kind, after)} — changé :\n${diff.join('\n')}${n ? `${diff.length ? '\n' : ''}• 📸 ${n} photo${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}` : ''}\n${await siteLine(kind, after['id'])}${badText(bad)}`;
}

export async function setListingStatus(kind: ListingKind, query: string, status: unknown): Promise<{ row: Row; status: string; text: string } | string> {
  const s = normStatus(kind, status);
  if (!s) return `❌ Statut pas compris : ${String(status)}. Rien n'a été changé.`;
  const found = await findListing(kind, query);
  if (typeof found === 'string') return found;
  const { error } = await supabase.from(TABLE[kind]).update({ status: s, ...(kind === 'property' ? { updated_at: new Date().toISOString() } : {}) }).eq('id', found['id']);
  if (error) return `❌ Pas modifié (${error.message}).`;
  const line = await siteLine(kind, found['id']);
  const e = kind === 'sale' ? 'e' : '';
  const label = s === 'vendu' ? `VENDU${e.toUpperCase()}` : s === 'loue' ? 'LOUÉ' : s === 'reserve' ? `RÉSERVÉ${e.toUpperCase()}` : s === 'coming_soon' ? '« Bientôt »' : 'DISPONIBLE';
  return { row: found, status: s, text: `✅ ${nameOf(kind, found)} marqué${e} ${label}.${['vendu', 'loue'].includes(s) ? ' L\'annonce passe à la fin de la page, sans bouton de contact.' : ''}\n${line}` };
}

export async function deleteListing(kind: ListingKind, id: string): Promise<void> {
  if (kind === 'sale') await supabase.from('vehicle_sale_photos').delete().eq('vehicle_id', id);
  const { error } = await supabase.from(TABLE[kind]).delete().eq('id', id);
  if (error) throw error;
  await import('./equip.js').then(m => m.forgetEquip(id)).catch(() => {});
  if (kind === 'property') await import('./partners.js').then(m => m.forgetProperty(id)).catch(e => console.warn('[immo] offre partenaire', e));
  await import('./mes-biens.js').then(m => m.forgetAsset(`${kind === 'property' ? 'immo' : 'vente'}:${id}`)).catch(() => {});
  refreshSoon(kind);
}
export async function removeListing(kind: ListingKind, query: string, confirm: boolean): Promise<string> {
  const found = await findListing(kind, query);
  if (typeof found === 'string') return found;
  const stays = kind === 'property' ? await import('./stays.js').then(async m => (await m.listStays(found['id'])).filter(s => s.status === 'CONFIRMED' && s.to > m.todayOran())).catch(() => []) : [];
  if (!confirm) return `${stays.length ? `⚠️ ${stays.length} réservation${stays.length > 1 ? 's' : ''} à venir sur ce bien (${stays.map(s => s.name).join(', ')}).\n` : ''}❓ Je supprime pour toujours « ${nameOf(kind, found)} » du site (${priceText(found).replace(/ \(.*/, '')}), photos comprises ? Réponds oui. Si c'est vendu ou loué, je peux juste le marquer, l'annonce reste.`;
  try { await deleteListing(kind, found['id']); } catch (e) { return `❌ Pas supprimé (${e instanceof Error ? e.message : String((e as Row)?.['message'] ?? e)}).`; }
  await refreshSite(kind);
  return `✅ « ${nameOf(kind, found)} » est supprimé${kind === 'sale' ? 'e' : ''} du site.`;
}
