// MES BIENS (04/12/2026, Kouider) : à qui est chaque voiture / bien que Kouider loue ou vend, et combien il lui reste.
//  - « partenaire » (Houari Douba aujourd'hui, d'autres demain) : le PROPRIÉTAIRE loue aussi de son côté, sans dire quand
//    ni à qui → une voiture sans réservation FIK n'est PAS forcément libre, et peu de locations FIK ≠ parc à l'arrêt.
//  - « moi » : SA voiture / SON bien → tout le bénéfice est à lui, moins les dépenses qu'il note (assurance, entretien…).
//  - « associé » : affaire avec quelqu'un, bénéfice partagé (part de Kouider en %, 50 par défaut).
// Dépenses, documents (échéance) et infos par bien. Stockage app_kv « biens:v1 » (pas de nouvelle table SQL).
// Aucun montant ni nom réel dans ce fichier (dépôt public).
import { randomBytes } from 'crypto';
import { kvGet, kvGetStrict, kvSet } from './app-store.js';
import { ownersIndex } from './partners.js';
import { supabase } from './supabase.js';
import { localNow } from './morning-routine.js';

export type OwnerKind = 'partenaire' | 'moi' | 'associe';
export interface Owner { kind: OwnerKind; partner?: string; associe?: string; part?: number; since?: string; prev_base?: number }   // prev_base : prix propriétaire d'avant « à moi », remis si la voiture repart chez un partenaire
export interface Extra { name: string; type: 'voiture' | 'immo' | 'autre'; info?: string; created: string }
export interface Cost { id: string; asset: string; date: string; eur: number; label: string; cat: string }
export interface Doc { id: string; asset: string; name: string; expiry?: string; note?: string; url?: string; added: string }
/** 26/12 : ce que le bien lui a coûté et ce qu'il vaut aujourd'hui (en €) → patrimoine, plus-value, rendement. */
export interface Fin { achat?: number; valeur?: number; date?: string }
interface Store { fin: Record<string, Fin>; owners: Record<string, Owner>; extra: Record<string, Extra>; infos: Record<string, string>; costs: Cost[]; docs: Doc[] }

const KEY = 'biens:v1';
const id = () => randomBytes(4).toString('hex');
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const parse = (raw: string | null): Store => { const s = JSON.parse(raw ?? '{}') as Partial<Store>; return { owners: s.owners ?? {}, extra: s.extra ?? {}, infos: s.infos ?? {}, costs: s.costs ?? [], docs: s.docs ?? [], fin: s.fin ?? {} }; };
async function load(): Promise<Store> { try { return parse(await kvGet(KEY)); } catch { return parse(null); } }
/** 26/12 : UNE seule façon d'écrire. On relit la dernière version (une erreur de lecture arrête tout, elle ne passe plus pour « vide »),
 *  une modification après l'autre. */
let chain: Promise<unknown> = Promise.resolve();
function change<T>(f: (s: Store) => T | Promise<T>): Promise<T> {
  const run = async () => { const s = parse(await kvGetStrict(KEY)), r = await f(s); await kvSet(KEY, JSON.stringify(s)); clearBiensFacts(); return r; };
  const p = chain.then(run, run); chain = p.catch(() => {}); return p;
}
export function clearBiensFacts(): void { factsCache = { at: 0, text: '' }; }
/** La voiture / le bien est maintenant chez un partenaire (PARTENAIRES, PARC, IMMOBILIER) : on oublie « à moi ». */
export async function forgetOwners(keys: string[]): Promise<void> {
  if (!Object.keys((await load()).owners).some(k => keys.includes(k))) return;
  await change(s => { for (const k of keys) delete s.owners[k]; });
}
/** Voiture / bien supprimé ailleurs : propriétaire, infos, documents et valeur partent ; les dépenses notées restent dans le bilan. */
export async function forgetAsset(key: string): Promise<void> {
  const s0 = await load();
  if (!s0.owners[key] && !s0.infos[key] && !s0.fin[key] && !s0.docs.some(d => d.asset === key)) return;
  await change(s => { delete s.owners[key]; delete s.infos[key]; delete s.fin[key]; s.docs = s.docs.filter(d => d.asset !== key); });
}

interface Asset { key: string; name: string; type: 'voiture' | 'immo' | 'autre'; carId?: string; photo?: string; place?: string }

async function allAssets(s?: Store): Promise<Asset[]> {
  const st = s ?? await load();
  const { data: cars } = await supabase.from('cars').select('id, name, image_url').order('name');
  const out: Asset[] = ((cars ?? []) as Array<{ id: string; name: string; image_url?: string | null }>).map(c => ({ key: `car:${c.id}`, name: c.name, type: 'voiture', carId: c.id, ...(c.image_url ? { photo: c.image_url } : {}) }));
  const { data: props } = await supabase.from('properties').select('id, title, image_url, city, district').limit(200);
  for (const p of (props ?? []) as Array<{ id: string; title?: string; image_url?: string | null; city?: string; district?: string }>) out.push({ key: `immo:${p.id}`, name: p.title || 'Bien immobilier', type: 'immo', ...(p.image_url ? { photo: p.image_url } : {}), place: [p.district, p.city].filter(Boolean).join(', ') || undefined });
  for (const [k, e] of Object.entries(st.extra)) out.push({ key: k, name: e.name, type: e.type });
  return out;
}

function findAsset(list: Asset[], q: string): Asset | null {
  const n = norm(q);
  if (!n) return null;
  return list.find(a => a.key === q) ?? list.find(a => norm(a.name) === n)
    ?? list.find(a => norm(a.name).includes(n)) ?? list.find(a => n.includes(norm(a.name))) ?? null;
}

type Idx = Map<string, { id: string; name: string; pct: number | null }>;
/** Propriétaire : « à moi / en association » = noté ici ; sinon le partenaire qui l'a dans sa fiche (PARTENAIRES), avec son nom d'aujourd'hui. */
function ownerOf(a: Asset, s: Store, idx: Idx): Owner & { partner_id?: string; pct?: number | null } {
  const o = s.owners[a.key], p = idx.get(a.key);
  if (o && o.kind !== 'partenaire') return o;
  if (p) return { kind: 'partenaire', partner: p.name, partner_id: p.id, pct: p.pct };
  if (o) return o;
  return a.carId || a.key.startsWith('immo:') ? { kind: 'partenaire' } : { kind: 'moi' };
}
const ownerText = (o: Owner) => o.kind === 'moi' ? 'à toi (100 % du bénéfice)'
  : o.kind === 'associe' ? `en association avec ${o.associe ?? '?'} (ta part ${o.part ?? 50} %)`
  : `partenaire${o.partner ? ` ${o.partner}` : ''} (il loue aussi de son côté)`;

/** Ce que Kouider garde : bénéfice des locations FIK − dépenses du bien, × sa part si associé. */
export async function assetBilan(a: Asset, s: Store, from: string, to: string, idx: Idx, journal: Income[]) {
  const o = ownerOf(a, s, idx);
  let revenue = 0, margin = 0, days = 0, n = 0;
  if (a.carId) {
    const { data } = await supabase.from('bookings').select('final_price, profit_kouider, nb_days, rented_by, status, start_date')
      .eq('car_id', a.carId).gte('start_date', from).lte('start_date', to);
    for (const b of (data ?? []) as Array<{ final_price?: number; profit_kouider?: number; nb_days?: number; rented_by?: string; status?: string }>) {
      if (b.rented_by === 'Houari' || /CANCEL/i.test(b.status ?? '')) continue;
      n++; days += Number(b.nb_days ?? 0); revenue += Number(b.final_price ?? 0);
      // Sa voiture : pas de prix propriétaire, tout le prix client est à lui
      margin += o.kind === 'partenaire' ? Number(b.profit_kouider ?? 0) : Number(b.final_price ?? 0);
    }
  }
  // 26/12 : loyers et recettes d'un appartement / autre bien = lignes de MON ARGENT reliées à ce bien
  let kept = 0;
  if (!a.carId) for (const e of journal.filter(x => x.key === a.key && x.d >= from && x.d <= to)) { n++; revenue += e.client; margin += o.kind === 'partenaire' ? e.mine : e.client; kept += e.mine; }
  const costs = s.costs.filter(c => c.asset === a.key && c.date >= from && c.date <= to).reduce((t, c) => t + c.eur, 0)
    + (a.carId && o.kind !== 'partenaire' ? (await carCosts(a.carId, from, to)).reduce((t, c) => t + c.eur, 0) : 0);
  const net = o.kind === 'partenaire' ? margin : margin - costs;
  const share = o.kind === 'associe' ? (o.part ?? 50) / 100 : 1;
  if (!a.carId && o.kind !== 'partenaire' && kept) return { owner: o, rentals: n, days, revenue: r2(revenue), margin: r2(margin), costs: r2(costs), net: r2(net), mine: r2(kept - costs * share), partnerShare: r2(net - (kept - costs * share)) };
  return { owner: o, rentals: n, days, revenue: r2(revenue), margin: r2(margin), costs: r2(costs), net: r2(net), mine: r2(net * share), partnerShare: r2(net * (1 - share)) };
}

interface Income { key: string; id: number; d: string; client: number; mine: number; label: string }
/** Recettes notées dans MON ARGENT pour un bien : { src: 'property' } (page IMMOBILIER) ou { src: 'bien' } (page MES BIENS). */
async function incomes(): Promise<Income[]> {
  const l = JSON.parse((await kvGet('perso:journal').catch(() => null)) ?? '[]') as Array<{ d: string; t: string; amount: number; client?: number; label?: string; at?: number; ref?: { src: string; id: string } }>;
  return l.filter(e => e.t === 'vente' && (e.ref?.src === 'property' || e.ref?.src === 'bien')).map(e => ({ key: e.ref!.src === 'bien' ? e.ref!.id : `immo:${e.ref!.id}`, id: e.at ?? 0, d: e.d, client: e.client ?? e.amount, mine: e.amount, label: e.label ?? 'Recette' }));
}

// Les dépenses d'une voiture du parc vont dans la CAISSE (cash_entries + car_id, outil record_expense, même caisse que
// l'app et le site) — pas de doublon ici. Les biens hors parc (immo, « autre ») gardent leurs dépenses dans biens:v1.
interface CarCost { id: string; date: string; eur: number; label: string; cat: string; source: 'caisse' }
async function daRate(): Promise<number> {
  try { return (await (await import('./real-profit.js')).profitCfg()).rate || 275; } catch { return 275; }
}
async function carCosts(carId: string, from = '2000-01-01', to = '2100-01-01'): Promise<CarCost[]> {
  const { data, error } = await supabase.from('cash_entries').select('id, category, label, amount, currency, entry_date').eq('kind', 'expense').eq('car_id', carId).gte('entry_date', from).lte('entry_date', to);
  if (error) return [];
  const rate = await daRate();
  return ((data ?? []) as Array<{ id: string; category?: string; label?: string; amount: number; currency?: string; entry_date: string }>).map(e => ({
    id: e.id, date: e.entry_date, eur: r2(String(e.currency ?? 'DZD').toUpperCase() === 'EUR' ? Number(e.amount) : Number(e.amount) / rate),
    label: e.label || e.category || 'dépense', cat: e.category || 'autre', source: 'caisse' as const }));
}
const PAPER_COLS: Array<{ col: 'insurance_expiry' | 'technical_expiry' | 'vignette_expiry'; name: string; re: RegExp }> = [
  { col: 'insurance_expiry', name: 'Assurance', re: /assurance/i },
  { col: 'technical_expiry', name: 'Contrôle technique', re: /contr[oô]le|technique|\bct\b/i },
  { col: 'vignette_expiry', name: 'Vignette', re: /vignette/i },
];
async function carPapers(carId: string): Promise<Doc[]> {
  const { data } = await supabase.from('cars').select('insurance_expiry, technical_expiry, vignette_expiry').eq('id', carId).maybeSingle();
  const row = (data ?? {}) as Record<string, string | null>;
  return PAPER_COLS.filter(p => row[p.col]).map(p => ({ id: `papier:${p.col}`, asset: `car:${carId}`, name: p.name, expiry: row[p.col]!, added: '', note: 'suivi des papiers (appel 7 j avant)' }));
}

// ── Contexte pour le cerveau, l'Escouade et les dossiers ─────────────────────────────────────────────────
/** Règles + biens à lui / en association (court). */
let factsCache: { at: number; text: string } = { at: 0, text: '' };
export async function biensFacts(): Promise<string> {
  if (Date.now() - factsCache.at < 5 * 60_000 && factsCache.text) return factsCache.text;
  const s = await load();
  const own = Object.entries(s.owners).filter(([, o]) => o.kind !== 'partenaire');
  const names = new Map((await allAssets(s).catch(() => [] as Asset[])).map(a => [a.key, a.name]));
  const lines = [
    "PARC FIK = voitures des PARTENAIRES (Houari Douba aujourd'hui, d'autres plus tard) : le propriétaire loue AUSSI ses voitures de son côté, sans dire à Kouider quand ni à qui. Donc une voiture sans réservation FIK n'est PAS forcément libre, et peu de locations FIK ≠ « parc à l'arrêt » / « 0 % d'occupation » / « voitures qui dorment » : ne conclus JAMAIS ça, ne propose pas de « remplir 16 voitures ». Pour une date précise : « je vérifie auprès du propriétaire ». Même règle pour chaque futur partenaire.",
    "BIENS À LUI : si un jour une voiture ou un bien est à Kouider (outil mes_biens owner=moi), TOUT le bénéfice est à lui, moins les dépenses notées (assurance, entretien, papiers…). EN ASSOCIATION (owner=associe) : bénéfice − dépenses, partagé selon sa part (50 % par défaut).",
  ];
  if (own.length) lines.push(`Ses biens : ${own.map(([k, o]) => `${names.get(k) ?? s.extra[k]?.name ?? k} — ${ownerText(o)}`).join(' ; ')}.`);
  const soon = s.docs.filter(d => d.expiry && d.expiry <= addDays(localNow().date, 30)).map(d => `${names.get(d.asset) ?? d.asset} : ${d.name} expire le ${d.expiry}`);
  if (soon.length) lines.push(`Documents qui expirent sous 30 j : ${soon.join(' ; ')}.`);
  factsCache = { at: Date.now(), text: lines.join('\n') };
  return factsCache.text;
}
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Sa situation réelle pour proposer quelque chose de faisable : où il est, son agenda, son argent, ses biens. */
export async function kouiderSituation(): Promise<string> {
  const parts: string[] = [];
  try {
    const place = await (await import('./taches-lies.js')).currentPlace();
    parts.push(place === 'algerie'
      ? 'OÙ IL EST : en ce moment en Algérie (Oran).'
      : "OÙ IL EST : il vit à l'ÉTRANGER (en Europe, salarié avec un emploi fixe, jours de repos lundi et jeudi après-midi) ; FIK tourne à Oran À DISTANCE. Tout plan doit marcher depuis l'étranger (téléphone, WhatsApp, partenaires sur place) ou attendre un voyage. Démarchage FIK Sites : France et Algérie seulement.");
  } catch { /* */ }
  try {
    const { realEvents } = await import('./agenda-horizon.js');   // 15 « prochains événements » = 1 jour et demi de planning, pas 14 jours
    const when = (e: { start?: { dateTime?: string; date?: string } }) => String(e.start?.dateTime ?? e.start?.date ?? '');
    const ev = (await realEvents(15, 15)).filter(e => when(e) <= `${addDays(localNow().date, 14)}T23:59`);
    if (ev.length) parts.push(`SON AGENDA (14 j) : ${ev.map(e => `${when(e).slice(0, 16).replace('T', ' ')} ${e.summary ?? ''}`).join(' ; ')}.`);
  } catch { /* agenda injoignable */ }
  try {
    // 04/12 : l'Escouade lisait « capital » comme l'objectif et « 110 € ce mois » (au 4 du mois) comme son revenu → plan absurde.
    const { monArgentOverview } = await import('./mon-argent.js');
    const o = await monArgentOverview();
    const fin = JSON.parse((await kvGet('perso:finances')) ?? '{}') as { salary?: number; monthlySaving?: number };
    const avg6 = o.months6?.length ? Math.round(o.months6.reduce((t, m) => t + m.amount, 0) / o.months6.length) : null;
    parts.push([
      "SON ARGENT (privé : pour calibrer, ne jamais l'écrire dans un document pour des tiers) :",
      `- CE QU'IL A DÉJÀ (capital = compte + cash + à récupérer) : ${Math.round(o.balances.total)} €. Ce n'est PAS son objectif.`,
      fin.salary ? `- Salaire net : ${Math.round(fin.salary)} €/mois (emploi salarié à l'étranger)${fin.monthlySaving ? ` ; épargne prévue ${Math.round(fin.monthlySaving)} €/mois` : ''}.` : '- Il a un salaire fixe (emploi salarié à l\'étranger).',
      (() => { const fik = (o.year.bySource as Array<{ id?: string; cat?: string; amount: number }>).find(x => (x.id ?? x.cat) === 'fik')?.amount ?? 0;
        return `- FIK (sa marge, 12 derniers mois) : ${Math.round(fik)} € au total ≈ ${Math.round(fik / 12)} €/mois — chiffre déjà calculé, ne le refais pas.`; })(),
      `- Revenus hors salaire (ventes perso + FIK) : mois dernier ${Math.round(o.month.prev)} €, moyenne 6 mois ${avg6 ?? '?'} €/mois (le mois en cours vient de commencer : ne le prends pas comme référence).`,
      o.depart ? `- SON OBJECTIF : s'installer à Oran avec sa famille, maison PUIS voiture payées — somme totale à réunir ≈ ${Math.round(o.depart.upfront)} € ; il en a ${o.depart.pct ?? '?'} % ; date réaliste au rythme actuel : ${o.depart.label ?? 'non calculée'}.` : "- SON OBJECTIF : s'installer à Oran (maison puis voiture payées).",
      '- Propose des mises de départ payables sans toucher à sa réserve ; montre ce que chaque idée fait gagner par mois et combien de mois elle avance son départ.',
    ].join('\n'));
  } catch { /* */ }
  try {
    const { tarifsText } = await import('./site-tarifs.js');
    parts.push(`FIK SITES — SES VRAIS TARIFS (le CLIENT paie, jamais Kouider ; n'utilise pas de prix trouvés sur le web) :\n${(await tarifsText()).slice(0, 2200)}\nProspects : France ET Algérie (Oran : hôtels, agences, commerces) — jamais la Belgique.`);
  } catch { /* */ }
  parts.push(await biensFacts().catch(() => ''));
  return parts.filter(Boolean).join('\n');
}

// ── Outil du cerveau ─────────────────────────────────────────────────────────────────────────────────────
export const mesBiensTool = {
  name: 'mes_biens',
  description: "MES BIENS de Kouider : à qui est chaque voiture / bien immobilier, ses DÉPENSES, ses DOCUMENTS et ce qu'il lui rapporte vraiment. "
    + "action='liste' : tous les biens avec leur propriétaire. 'fiche' + asset : tout sur un bien (propriétaire, bilan de l'année, dépenses, documents, infos). "
    + "'proprio' + asset + owner (partenaire|moi|associe) [+ partner = nom du partenaire, associe = nom de l'associé, part = sa part en % (50 par défaut)] : « la Clio maintenant c'est la mienne », « je m'associe 50/50 avec X sur la villa » ; partenaire = nom d'un partenaire de la page Partenaires [+ pct ou owner_price]. Changé d'un coup dans PARC, Partenaires, Immobilier et les bénéfices. "
    + "'modifier' + asset [+ new_name, type, achat, valeur, achat_date] : renommer, prix d'achat, valeur. 'supprimer' + asset + confirm. 'recette' + asset + eur [+ label, date] : loyer ou vente d'un bien (pas une voiture : ses locations viennent des réservations). "
    + "'depense_modifier' / 'document_modifier' + id + les champs à changer. "
    + "'ajouter' + name + type (voiture|immo|autre) [+ owner, info] : un bien qui n'est pas encore dans le parc ou l'immobilier (« j'ai acheté un F3 à Oran »). "
    + "'depense' + asset + eur + label [+ cat assurance|entretien|reparation|papiers|impots|charges|achat|autre, date] : « 120 € d'assurance pour la Clio » ; 'depense_effacer' + id. "
    + "'document' + asset + name [+ expiry AAAA-MM-JJ, note, url] : carte grise, assurance, contrôle technique, acte, contrat… ; 'document_effacer' + id. "
    + "'info' + asset + text : note libre (kilométrage, numéro de contrat, adresse…). "
    + "PHOTO d'un ticket / d'une facture pour un bien → lis le montant et appelle 'depense'. Pour une voiture du parc, la dépense va dans la caisse (même que record_expense) et l'assurance / le contrôle technique / la vignette avec date vont dans le suivi des papiers (appel 7 j avant). "
    + "'bilan' [+ asset, year] : revenus FIK, dépenses, bénéfice net et SA part (associé). Les voitures des partenaires : il ne garde que la marge et ne note pas leurs dépenses.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action:  { type: 'string', enum: ['liste', 'fiche', 'proprio', 'ajouter', 'modifier', 'supprimer', 'recette', 'depense', 'depense_modifier', 'depense_effacer', 'document', 'document_modifier', 'document_effacer', 'info', 'bilan'] },
      asset:   { type: 'string', description: 'Nom du bien (« Clio 5 », « F3 Oran »)' },
      owner:   { type: 'string', enum: ['partenaire', 'moi', 'associe'] },
      partner: { type: 'string' }, associe: { type: 'string' }, part: { type: 'number', description: 'Part de Kouider en % (associé)' },
      name:    { type: 'string' }, type: { type: 'string', enum: ['voiture', 'immo', 'autre'] },
      eur:     { type: 'number', description: 'Montant (en € par défaut ; currency=DZD pour des dinars, voitures seulement)' }, currency: { type: 'string', enum: ['EUR', 'DZD'] }, label: { type: 'string' }, cat: { type: 'string' }, date: { type: 'string' },
      expiry:  { type: 'string' }, note: { type: 'string' }, url: { type: 'string' }, text: { type: 'string' }, info: { type: 'string' },
      id:      { type: 'string' }, year: { type: 'number' }, new_name: { type: 'string' }, achat: { type: 'number', description: "Prix d'achat en €" }, valeur: { type: 'number', description: 'Valeur aujourd\'hui en €' }, achat_date: { type: 'string' },
      pct:     { type: 'number', description: 'proprio partenaire : part de Kouider en % du prix client' }, owner_price: { type: 'number', description: 'proprio partenaire : ce que touche le propriétaire' }, replace: { type: 'boolean' }, confirm: { type: 'boolean' },
    },
    required: ['action'],
  },
};

const isDate = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x);
const numIn = (v: unknown): number | null => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.').replace(/\s/g, '')); return Number.isFinite(n) ? n : null; };
const partOf = (v: unknown) => Math.min(99, Math.max(1, Number(v ?? 50) || 50));
/** Montant en € (currency=DZD → converti au taux du square). */
async function toEur(i: Record<string, unknown>): Promise<number | null> {
  const n = numIn(i['eur'] ?? i['amount']); if (!n || n <= 0) return null;
  return String(i['currency'] ?? '').toUpperCase() === 'DZD' ? (await import('./partners.js')).dzdToEur(n) : r2(n);
}
/** Prix d'achat / valeur donnés (vide = effacer), undefined si rien n'est donné. */
function finOf(i: Record<string, unknown>): Fin | undefined {
  const f: Fin = {}; let any = false;
  for (const k of ['achat', 'valeur'] as const) if (k in i) { any = true; const n = numIn(i[k]); f[k] = n != null && n >= 0 ? n : undefined; }
  if ('achat_date' in i) { any = true; f.date = isDate(String(i['achat_date'])) ? String(i['achat_date']) : undefined; }
  return any ? f : undefined;
}

/** 26/12 : changer le propriétaire = UNE action qui met tout d'accord : MES BIENS, la fiche PARTENAIRE, le prix propriétaire du PARC ou
 *  d'IMMOBILIER, la grille de Dzaryx et le partage avec l'associé. Avant, chaque page notait le propriétaire dans son coin. */
async function setOwner(A: Asset, w: { kind: OwnerKind; partner?: string; associe?: string; part?: unknown; pct: number | null; price: number | null }): Promise<string> {
  const P = await import('./partners.js'), today = localNow().date, before = (await load()).owners[A.key], immo = A.key.startsWith('immo:') ? A.key.slice(5) : '';
  const mk = (extra: Partial<Owner> = {}): Owner => ({ kind: w.kind, ...(w.partner && w.kind === 'partenaire' ? { partner: w.partner } : {}), ...(w.kind === 'associe' ? { associe: w.associe || before?.associe, part: partOf(w.part ?? before?.part) } : {}), since: before?.kind === w.kind ? before.since ?? today : today, ...extra });
  if (!A.carId && !immo) { const o = mk(); await change(s => { s.owners[A.key] = o; }); return `✅ ${A.name} : ${ownerText(o)}.`; }

  let car: { base_price: number | null; resale_price: number | null; seats: number | null } | null = null, prop: { price: number | null; currency: string | null; transaction: string | null; price_type: string | null } | null = null;
  if (A.carId) { const { data, error } = await supabase.from('cars').select('base_price, resale_price, seats').eq('id', A.carId).single(); if (error) return `❌ ${error.message}`; car = data; }
  else { const { data, error } = await supabase.from('properties').select('price, currency, transaction, price_type').eq('id', immo).single(); if (error) return `❌ ${error.message}`; prop = data; }
  const ref = { ...(A.carId ? { car_id: A.carId } : { property_id: immo }), title: A.name, client: car ? car.resale_price : prop!.price, currency: (car || prop!.currency === 'EUR' ? 'EUR' : 'DZD') as 'EUR' | 'DZD',
    unit: car ? 'jour' : prop!.transaction === 'vente' ? 'vente' : prop!.price_type === 'jour' ? 'nuit' : 'mois', seats: car?.seats };
  const setBase = async (v: number) => { const { error } = await supabase.from('cars').update({ base_price: v }).eq('id', A.carId!); if (error) throw new Error(error.message); await (await import('../config/pricing.js')).refreshPricing(); };
  const setCost = async (v: number | null) => { await (await import('../api/routes/immo.js')).setPropertyCost(immo, v); };

  if (w.kind !== 'partenaire') {
    await P.changeOwner(ref, { partner: null });
    const o = mk(A.carId ? { prev_base: before?.prev_base ?? (car!.base_price || undefined) } : {});
    await change(s => { s.owners[A.key] = o; });
    if (A.carId) await setBase(0); else await setCost(0);
    return `✅ ${A.name} : ${ownerText(o)}. Changé partout : ${A.carId ? 'PARC, Partenaires, prix et bénéfices' : 'Immobilier, Partenaires et bénéfices'}. Note ses dépenses : elles seront retirées de ton bénéfice.`;
  }
  const cur = (await P.ownersIndex()).get(A.key), none = w.partner === 'aucun', to = none ? undefined : w.partner || cur?.id;
  if (none) await P.changeOwner(ref, { partner: null });   // autre propriétaire, pas un partenaire enregistré
  if (!to) {
    if (A.carId && none) { await change(s => { delete s.owners[A.key]; }); if (w.price != null) await setBase(w.price); return `✅ ${A.name} : à un autre propriétaire.`; }
    if (A.carId) return '❌ Chez quel partenaire ? Donne son nom (il doit être dans la page Partenaires).';
    await change(s => { delete s.owners[A.key]; }); await setCost(w.price); return `✅ ${A.name} : à un autre propriétaire.`;
  }
  // prix du propriétaire : le % ou le prix donné, sinon celui d'avant « à moi », sinon la commission du partenaire
  const list = await P.listPartners(), target = P.findPartner(list, to), stay = target && cur?.id === target.id;
  const price = w.price ?? (w.pct == null && !stay && (cur?.pct ?? target?.commission_pct) == null ? before?.prev_base ?? (car?.base_price || null) : null);
  if (A.carId && !stay && w.pct == null && price == null && target && target.commission_pct == null) return `❌ Combien ${target.name} touche-t-il par jour pour ${A.name} ? Donne son prix (owner_price) ou ta part en % (pct).`;
  const r = await P.changeOwner(ref, { partner: to, pct: w.pct, ownerPrice: price });
  await change(s => { delete s.owners[A.key]; });
  if (A.carId && r.ownerPrice != null) await setBase(r.ownerPrice); else if (immo) await setCost(r.ownerPrice);
  return `✅ ${A.name} : ${ownerText({ kind: 'partenaire', partner: r.partner ?? undefined })}. Changé partout : ${A.carId ? 'PARC' : 'Immobilier'}, Partenaires, prix et bénéfices.${r.ownerPrice != null ? ` ${r.partner} touche ${r.ownerPrice} ${ref.currency === 'EUR' ? '€' : 'DA'} par ${ref.unit}.` : ''}`;
}

export async function mesBiens(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'liste');
  const [s, idx] = await Promise.all([load(), ownersIndex()]);
  const list = await allAssets(s);
  const today = localNow().date;
  const str = (k: string) => String(input[k] ?? '').trim();
  const need = (): Asset | string => {
    const q = str('asset') || str('name');
    const f = findAsset(list, q);
    return f ?? `❌ Je ne trouve pas « ${q} ». Biens : ${list.map(x => x.name).join(', ')}. (Nouveau bien → action ajouter.)`;
  };

  // 06/12 Kouider : « faut pas que les biens de mes partenaires soient dans mes biens » → liste = SES biens (à lui / en association)
  if (a === 'liste') {
    const withOwner = list.map(x => ({ x, o: ownerOf(x, s, idx) }));
    const own = withOwner.filter(r => r.o.kind !== 'partenaire'), part = withOwner.length - own.length;
    return `🔑 Tes biens à toi (${own.length}) :\n${own.map(r => `• ${r.x.name} — ${ownerText(r.o)}`).join('\n') || "(aucun pour l'instant : quand tu achètes une voiture ou un bien, dis « ajoute ma voiture X » ou « la Clio maintenant c'est la mienne »)"}${part ? `\n(${part} voiture(s)/bien(s) de tes partenaires : ce ne sont PAS tes biens → page PARTENAIRES / outil partners.)` : ''}`;
  }
  if (a === 'ajouter') {
    const name = str('name') || str('asset');
    if (!name) return '❌ name requis.';
    const type = (['voiture', 'immo', 'autre'].includes(str('type')) ? str('type') : 'autre') as Extra['type'];
    const k = `bien:${id()}`, kind = (['partenaire', 'moi', 'associe'].includes(str('owner')) ? str('owner') : 'moi') as OwnerKind;
    const o: Owner = { kind, ...(str('partner') ? { partner: str('partner') } : {}), ...(str('associe') ? { associe: str('associe') } : {}), ...(kind === 'associe' ? { part: partOf(input['part']) } : {}), since: today };
    const f = finOf(input);
    await change(st => {
      st.extra[k] = { name: name.slice(0, 80), type, info: (str('info') || str('text')).slice(0, 500) || undefined, created: today };
      st.owners[k] = o; if (f) st.fin[k] = f;
    });
    return `✅ « ${name} » ajouté à tes biens — ${ownerText(o)}. Tu peux noter ses recettes, ses dépenses et ses documents.`;
  }
  const asset = need();
  if (typeof asset === 'string' && !['bilan', 'depense_effacer', 'depense_modifier', 'document_effacer', 'document_modifier'].includes(a)) return asset;
  const A = asset as Asset;

  if (a === 'proprio') {
    const kind = str('owner') as OwnerKind;
    if (!['partenaire', 'moi', 'associe'].includes(kind)) return '❌ owner = partenaire, moi ou associe.';
    return setOwner(A, { kind, partner: str('partner') || undefined, associe: str('associe') || undefined, part: input['part'], pct: numIn(input['pct']), price: numIn(input['owner_price']) });
  }
  if (a === 'modifier') {   // 26/12 : nom, type, prix d'achat, valeur → changé partout (PARC / IMMOBILIER / site pour une voiture ou un bien publié)
    const name = str('new_name').slice(0, 80), f = finOf(input), done: string[] = [];
    if (name && name !== A.name) {
      if (A.carId) {
        const { error } = await supabase.from('cars').update({ name }).eq('id', A.carId); if (error) return `❌ ${error.message}`;
        await (await import('./rental-rules.js')).renameCarRule(A.carId, name).catch(() => {});
        void import('../config/pricing.js').then(m => m.refreshPricing()).catch(() => {});
      } else if (A.key.startsWith('immo:')) { const { error } = await supabase.from('properties').update({ title: name, name }).eq('id', A.key.slice(5)); if (error) return `❌ ${error.message}`; await import('./listings.js').then(m => m.refreshSoon('property')).catch(() => {}); }
      else await change(st => { if (st.extra[A.key]) st.extra[A.key]!.name = name; });
      done.push(`nom : ${name}`);
    }
    const type = str('type') as Extra['type'];
    if (A.key.startsWith('bien:') && ['voiture', 'immo', 'autre'].includes(type) && type !== A.type) { await change(st => { if (st.extra[A.key]) st.extra[A.key]!.type = type; }); done.push('type'); }
    if (f) { await change(st => { const n = { ...st.fin[A.key], ...f }; for (const k of Object.keys(n) as Array<keyof Fin>) if (n[k] == null) delete n[k]; if (Object.keys(n).length) st.fin[A.key] = n; else delete st.fin[A.key]; }); done.push('prix d\'achat et valeur'); }
    return done.length ? `✅ ${name || A.name} : ${done.join(', ')} — changé partout.` : 'ℹ️ Rien à changer.';
  }
  if (a === 'supprimer') {
    if (!A.key.startsWith('bien:')) return `❌ ${A.name} est ${A.carId ? 'une voiture du PARC : supprime-la dans PARC' : 'un bien de la page IMMOBILIER : supprime-le là-bas'}, il disparaîtra d'ici tout seul. S'il n'est plus à toi, change plutôt son propriétaire.`;
    if (input['confirm'] !== true) return `⚠️ Supprimer « ${A.name} » de tes biens, avec ses documents et ses dépenses ? Rappelle avec confirm=true après le oui de Kouider.`;
    await change(st => { delete st.extra[A.key]; delete st.owners[A.key]; delete st.infos[A.key]; delete st.fin[A.key]; st.docs = st.docs.filter(d => d.asset !== A.key); st.costs = st.costs.filter(c => c.asset !== A.key); });
    return `✅ « ${A.name} » supprimé. L'argent déjà noté dans Mon argent n'a pas bougé.`;
  }
  if (a === 'recette') {   // loyer, vente… → MON ARGENT (sa vraie part), et le bilan du bien le lit là-bas
    if (A.carId) return `❌ Les locations de ${A.name} viennent des RÉSERVATIONS : ajoute la réservation, son bénéfice arrive ici tout seul.`;
    const eur = await toEur(input); if (!eur) return '❌ Montant requis.';
    const o = ownerOf(A, s, idx); if (o.kind === 'partenaire') return `❌ ${A.name} est à un partenaire : note la vente dans PARTENAIRES, ta part se calcule toute seule.`;
    const mine = o.kind === 'associe' ? r2(eur * (o.part ?? 50) / 100) : eur;
    const label = `${A.name} · ${str('label') || 'recette'}`.slice(0, 60), ref = A.key.startsWith('immo:') ? { src: 'property', id: A.key.slice(5), title: A.name } : { src: 'bien', id: A.key, title: A.name };
    const { monArgentAdd } = await import('./mon-argent.js');
    const t = await monArgentAdd({ cat: 'appartement', client: eur, owner: r2(eur - mine), label, date: str('date') || undefined, ref, houari_bof: true });
    return `✅ ${A.name} : ${eur} € reçus${mine !== eur ? `, dont ${mine} € pour toi` : ''}. Mon argent : ${t}`;
  }
  if (a === 'depense') {
    const raw = numIn(input['eur'] ?? input['amount']);
    if (!raw || raw <= 0) return '❌ eur (montant) requis.';
    if (A.carId) {
      const cats: Record<string, string> = { papiers: 'autre', impots: 'autre', charges: 'autre', achat: 'autre', controle: 'controle_technique' };
      const { recordExpense } = await import('./expenses.js');
      return recordExpense({ amount: raw, currency: str('currency') || 'EUR', category: cats[str('cat')] ?? (str('cat') || 'autre'), car_id: A.carId, label: str('label') || str('cat'), date: str('date') });
    }
    const eur = await toEur(input); if (!eur) return '❌ Taux du dinar introuvable pour le moment : réessaie, ou donne le montant en euros.';
    const c: Cost = { id: id(), asset: A.key, date: isDate(str('date')) ? str('date') : today, eur, label: (str('label') || str('cat') || 'dépense').slice(0, 120), cat: str('cat') || 'autre' };
    await change(st => { st.costs.push(c); });
    const o = ownerOf(A, s, idx);
    return `✅ Dépense notée pour ${A.name} : ${c.eur} € (${c.label}, ${c.date}) [id ${c.id}].${o.kind === 'partenaire' ? ` ⚠️ ${A.name} appartient à un partenaire : cette dépense est à toi seulement si c'est toi qui l'as payée.` : ''}`;
  }
  if (a === 'depense_effacer' || a === 'depense_modifier') {
    const cid = str('id'), del = a === 'depense_effacer', patch = { eur: await toEur(input), label: str('label').slice(0, 120), cat: str('cat'), date: isDate(str('date')) ? str('date') : '' };
    const hit = await change(st => {
      const c = st.costs.find(x => x.id === cid); if (!c) return false;
      if (del) st.costs = st.costs.filter(x => x !== c); else Object.assign(c, patch.eur ? { eur: patch.eur } : {}, patch.label ? { label: patch.label } : {}, patch.cat ? { cat: patch.cat } : {}, patch.date ? { date: patch.date } : {});
      return true;
    });
    if (!hit) {   // dépense d'une voiture : elle vit dans la caisse → même ligne changée partout (CAISSE, CA & marge, MES BIENS)
      if (!cid) return '❌ id de dépense inconnu.';
      const { data: e } = await supabase.from('cash_entries').select('id').eq('id', cid).eq('kind', 'expense').not('car_id', 'is', null).maybeSingle();
      if (!e) return '❌ id de dépense inconnu.';
      const raw = numIn(input['eur'] ?? input['amount']);
      const { error } = del ? await supabase.from('cash_entries').delete().eq('id', cid)
        : await supabase.from('cash_entries').update({ ...(raw ? { amount: raw, currency: str('currency') === 'DZD' ? 'DZD' : 'EUR' } : {}), ...(patch.label ? { label: patch.label } : {}), ...(patch.date ? { entry_date: patch.date } : {}) }).eq('id', cid);
      if (error) return `❌ ${error.message}`;
      return del ? '✅ Dépense effacée (de la caisse aussi).' : '✅ Dépense modifiée (dans la caisse aussi).';
    }
    return del ? '✅ Dépense effacée.' : '✅ Dépense modifiée.';
  }
  if (a === 'document') {
    const name = str('name');
    if (!name || name === A.name) return '❌ name = le document (carte grise, assurance, contrôle technique, acte…).';
    const paper = A.carId ? PAPER_COLS.find(p => p.re.test(name)) : undefined;
    if (paper && isDate(str('expiry'))) {   // par la voiture elle-même, pas par son nom (« Clio 5 » ≠ « Clio 5 Alpine »)
      const { error } = await supabase.from('cars').update({ [paper.col]: str('expiry') }).eq('id', A.carId!); if (error) return `❌ ${error.message}`;
      return `✅ ${A.name} : ${paper.name} jusqu'au ${str('expiry')} (je te préviens avant).`;
    }
    const d: Doc = { id: id(), asset: A.key, name: name.slice(0, 80), ...(isDate(str('expiry')) ? { expiry: str('expiry') } : {}), ...(str('note') ? { note: str('note').slice(0, 300) } : {}), ...(str('url') ? { url: str('url') } : {}), added: today };
    await change(st => { st.docs.push(d); });
    return `✅ Document noté pour ${A.name} : ${d.name}${d.expiry ? `, expire le ${d.expiry} (je te préviens avant)` : ''} [id ${d.id}].`;
  }
  if (a === 'document_effacer' || a === 'document_modifier') {
    const did = str('id'), del = a === 'document_effacer', col = did.startsWith('papier:') ? PAPER_COLS.find(p => p.col === did.slice(7)) : undefined;
    if (col) {
      if (typeof asset === 'string' || !A.carId) return '❌ Précise la voiture (asset).';
      if (!del && !isDate(str('expiry'))) return '❌ Donne la nouvelle date.';
      const { error } = await supabase.from('cars').update({ [col.col]: del ? null : str('expiry') }).eq('id', A.carId); if (error) return `❌ ${error.message}`;
      return del ? `✅ ${col.name} retirée.` : `✅ ${A.name} : ${col.name} jusqu'au ${str('expiry')}.`;
    }
    const ok = await change(st => {
      const d = st.docs.find(x => x.id === did); if (!d) return false;
      if (del) st.docs = st.docs.filter(x => x !== d);
      else { if (str('name')) d.name = str('name').slice(0, 80); if ('expiry' in input) { if (isDate(str('expiry'))) d.expiry = str('expiry'); else delete d.expiry; } if ('note' in input) { if (str('note')) d.note = str('note').slice(0, 300); else delete d.note; } }
      return true;
    });
    if (ok && !del) await kvGetStrict('biens:docs:sent').then(async v => { const m = JSON.parse(v ?? '{}') as Record<string, string>; if (m[did]) { delete m[did]; await kvSet('biens:docs:sent', JSON.stringify(m)); } }).catch(() => {});   // nouvelle date = nouveaux rappels
    return ok ? (del ? '✅ Document effacé.' : '✅ Document modifié.') : '❌ id de document inconnu.';
  }
  if (a === 'info') {
    const t = (str('text') || str('info') || str('note')).slice(0, 3000);
    if (input['replace'] === true) { await change(st => { if (t) st.infos[A.key] = t; else delete st.infos[A.key]; if (st.extra[A.key]) delete st.extra[A.key]!.info; }); return `✅ Notes de ${A.name} enregistrées.`; }
    if (!t) return '❌ text requis.';
    await change(st => { st.infos[A.key] = [st.infos[A.key], `${today} : ${t.slice(0, 800)}`].filter(Boolean).join('\n').slice(-3000); });
    return `✅ Info notée pour ${A.name}.`;
  }
  const year = Number(input['year']) || Number(today.slice(0, 4));
  const from = `${year}-01-01`, to = `${year}-12-31`, inc = await incomes();
  if (a === 'bilan' && typeof asset === 'string') {
    const rows = await Promise.all(list.map(async x => ({ x, b: await assetBilan(x, s, from, to, idx, inc) })));
    const used = rows.filter(r => (r.b.rentals || r.b.costs) && r.b.owner.kind !== 'partenaire');
    const tot = used.reduce((t, r) => t + r.b.mine, 0);
    return `📊 Bilan ${year} de tes biens (ce que TU gardes) :\n${used.map(r => `• ${r.x.name} — ${r.b.rentals} loc. FIK, ${r.b.days} j : ${r.b.mine} €${r.b.costs ? ` (dépenses ${r.b.costs} €)` : ''}${r.b.owner.kind === 'associe' ? ` · part ${r.b.owner.associe ?? 'associé'} ${r.b.partnerShare} €` : ''}`).join('\n') || '(rien cette année)'}\nTotal pour toi : ${r2(tot)} €.\n(Les voitures des partenaires ne sont pas tes biens : leur marge est dans PARTENAIRES / CA & marge.)`;
  }
  // fiche / bilan d'un bien
  const b = await assetBilan(A, s, from, to, idx, inc);
  const costs = [...s.costs.filter(c => c.asset === A.key), ...(A.carId ? await carCosts(A.carId) : [])].sort((x, y) => x.date.localeCompare(y.date)).slice(-10);
  const docs = [...(A.carId ? await carPapers(A.carId) : []), ...s.docs.filter(d => d.asset === A.key)];
  return [
    `🔑 ${A.name} — ${ownerText(b.owner)}`,
    `${year} : ${b.rentals} location(s) FIK, ${b.days} j, encaissé ${b.revenue} € → ${b.owner.kind === 'partenaire' ? `ta marge ${b.margin} €` : `bénéfice ${b.net} € après ${b.costs} € de dépenses`}${b.owner.kind === 'associe' ? ` → ta part ${b.mine} €, ${b.owner.associe ?? 'associé'} ${b.partnerShare} €` : ''}.`,
    costs.length ? `Dépenses : ${costs.map(c => `${c.date} ${c.label} ${c.eur} € [${c.id}]`).join(' ; ')}` : 'Dépenses : aucune notée.',
    docs.length ? `Documents : ${docs.map(d => `${d.name}${d.expiry ? ` (exp. ${d.expiry})` : ''} [${d.id}]`).join(' ; ')}` : 'Documents : aucun noté.',
    s.infos[A.key] ? `Infos :\n${s.infos[A.key]}` : '',
  ].filter(Boolean).join('\n');
}

// ── Page MES BIENS de l'app (04/12) ──────────────────────────────────────────────────────────────────────
/** Propriétaires notés ici (à moi / en association) — léger, pour les fiches du PARC et d'IMMOBILIER. */
export const ownersNoted = async (): Promise<Record<string, Owner>> => (await load()).owners;
export async function biensOverview(year?: number) {
  const [s, idx, inc] = await Promise.all([load(), ownersIndex(), incomes()]);
  const list = await allAssets(s);
  const y = year || Number(localNow().date.slice(0, 4));
  const from = `${y}-01-01`, to = `${y}-12-31`, today = localNow().date;
  const assets = await Promise.all(list.map(async a => {
    const b = await assetBilan(a, s, from, to, idx, inc);
    const costs = [...s.costs.filter(c => c.asset === a.key).map(c => ({ ...c, source: 'bien' as const })), ...(a.carId ? await carCosts(a.carId) : [])].sort((x, z) => z.date.localeCompare(x.date)).slice(0, 30);
    const docs = [...(a.carId ? await carPapers(a.carId) : []), ...s.docs.filter(d => d.asset === a.key)]
      .map(d => ({ ...d, daysLeft: d.expiry ? Math.round((Date.parse(d.expiry) - Date.parse(today)) / 86_400_000) : null }));
    return { key: a.key, name: a.name, type: a.type, owner: b.owner, ownerText: ownerText(b.owner), bilan: b, costs, docs, info: s.infos[a.key] ?? s.extra[a.key]?.info ?? '', photo: a.photo, place: a.place, fin: s.fin[a.key] ?? {}, custom: a.key.startsWith('bien:'),
      incomes: inc.filter(e => e.key === a.key).sort((x, z) => z.d.localeCompare(x.d)).slice(0, 30) };
  }));
  const mine = assets.filter(a => a.owner.kind !== 'partenaire');
  const alerts = mine.flatMap(a => a.docs.filter(d => d.daysLeft != null && d.daysLeft <= 30).map(d => ({ key: a.key, asset: a.name, name: d.name, expiry: d.expiry!, daysLeft: d.daysLeft! }))).sort((p, q) => p.daysLeft - q.daysLeft);
  return {
    year: y, assets, alerts,
    totals: {
      mine: r2(mine.reduce((t, a) => t + a.bilan.mine, 0)),
      costs: r2(mine.reduce((t, a) => t + a.bilan.costs, 0)),
      partnerMargin: r2(assets.filter(a => a.owner.kind === 'partenaire').reduce((t, a) => t + a.bilan.margin, 0)),
      own: mine.length, partners: assets.length - mine.length,
      revenue: r2(mine.reduce((t, a) => t + a.bilan.revenue, 0)),
      // sa part seulement (associé)
      value: r2(mine.reduce((t, a) => t + (a.fin.valeur ?? a.fin.achat ?? 0) * (a.owner.kind === 'associe' ? (a.owner.part ?? 50) / 100 : 1), 0)),
      paid: r2(mine.reduce((t, a) => t + (a.fin.achat ?? 0) * (a.owner.kind === 'associe' ? (a.owner.part ?? 50) / 100 : 1), 0)),
    },
    partners: (await import('./partners.js').then(m => m.listPartners()).catch(() => [])).map(p => ({ id: p.id, name: p.name, pct: p.commission_pct ?? null })),
  };
}

/** Part de Kouider par voiture (associé → part %, sinon 1) : MON ARGENT compte sa VRAIE part. */
export async function carShares(): Promise<Map<string, number>> {
  const s = await load();
  const m = new Map<string, number>();
  for (const [k, o] of Object.entries(s.owners)) if (k.startsWith('car:') && o.kind === 'associe') m.set(k.slice(4), (o.part ?? 50) / 100);
  return m;
}

/** Tous les matins : documents des biens (hors papiers voiture, déjà suivis avec appel) à J-30, J-7, J-1 et expirés → message. */
export async function jobBiensDocs(): Promise<string> {
  const s = await load();
  const today = localNow().date;
  const names = new Map((await allAssets(s)).map(a => [a.key, a.name]));
  const sent = JSON.parse((await kvGet('biens:docs:sent')) ?? '{}') as Record<string, string>;
  const out: string[] = [];
  for (const d of s.docs) {
    if (!d.expiry) continue;
    const left = Math.round((Date.parse(d.expiry) - Date.parse(today)) / 86_400_000);
    const step = left < 0 ? 'exp' : left <= 1 ? 'j1' : left <= 7 ? 'j7' : left <= 30 ? 'j30' : '';
    if (!step || sent[d.id] === step) continue;
    sent[d.id] = step;
    out.push(`• ${names.get(d.asset) ?? 'Bien'} — ${d.name} : ${left < 0 ? `EXPIRÉ depuis ${-left} j` : left === 0 ? "expire AUJOURD'HUI" : `expire dans ${left} j (${d.expiry.slice(8, 10)}/${d.expiry.slice(5, 7)})`}`);
  }
  if (!out.length) return 'rien';
  await kvSet('biens:docs:sent', JSON.stringify(sent));
  const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
  await queueTelegramMessage(`📄 Documents de tes biens à renouveler :\n${out.join('\n')}\n\nQuand c'est fait, dis-moi la nouvelle date d'expiration.`);
  return `${out.length} alerte(s)`;
}
