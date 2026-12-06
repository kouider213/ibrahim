// MES BIENS (04/12/2026, Kouider) : à qui est chaque voiture / bien que Kouider loue ou vend, et combien il lui reste.
//  - « partenaire » (Houari Douba aujourd'hui, d'autres demain) : le PROPRIÉTAIRE loue aussi de son côté, sans dire quand
//    ni à qui → une voiture sans réservation FIK n'est PAS forcément libre, et peu de locations FIK ≠ parc à l'arrêt.
//  - « moi » : SA voiture / SON bien → tout le bénéfice est à lui, moins les dépenses qu'il note (assurance, entretien…).
//  - « associé » : affaire avec quelqu'un, bénéfice partagé (part de Kouider en %, 50 par défaut).
// Dépenses, documents (échéance) et infos par bien. Stockage app_kv « biens:v1 » (pas de nouvelle table SQL).
// Aucun montant ni nom réel dans ce fichier (dépôt public).
import { randomBytes } from 'crypto';
import { kvGet, kvSet } from './app-store.js';
import { supabase } from './supabase.js';
import { localNow } from './morning-routine.js';

export type OwnerKind = 'partenaire' | 'moi' | 'associe';
export interface Owner { kind: OwnerKind; partner?: string; associe?: string; part?: number; since?: string }
export interface Extra { name: string; type: 'voiture' | 'immo' | 'autre'; info?: string; created: string }
export interface Cost { id: string; asset: string; date: string; eur: number; label: string; cat: string }
export interface Doc { id: string; asset: string; name: string; expiry?: string; note?: string; url?: string; added: string }
interface Store { owners: Record<string, Owner>; extra: Record<string, Extra>; infos: Record<string, string>; costs: Cost[]; docs: Doc[] }

const KEY = 'biens:v1';
const id = () => randomBytes(4).toString('hex');
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function load(): Promise<Store> {
  try {
    const s = JSON.parse((await kvGet(KEY)) ?? '{}') as Partial<Store>;
    return { owners: s.owners ?? {}, extra: s.extra ?? {}, infos: s.infos ?? {}, costs: s.costs ?? [], docs: s.docs ?? [] };
  } catch { return { owners: {}, extra: {}, infos: {}, costs: [], docs: [] }; }
}
const save = (s: Store) => { factsCache = { at: 0, text: '' }; return kvSet(KEY, JSON.stringify(s)); };

interface Asset { key: string; name: string; type: 'voiture' | 'immo' | 'autre'; carId?: string }

async function allAssets(s?: Store): Promise<Asset[]> {
  const st = s ?? await load();
  const { data: cars } = await supabase.from('cars').select('id, name').order('name');
  const out: Asset[] = ((cars ?? []) as Array<{ id: string; name: string }>).map(c => ({ key: `car:${c.id}`, name: c.name, type: 'voiture', carId: c.id }));
  const { data: props } = await supabase.from('properties').select('id, title').limit(100);
  for (const p of (props ?? []) as Array<{ id: string; title?: string }>) out.push({ key: `immo:${p.id}`, name: p.title || 'Bien immobilier', type: 'immo' });
  for (const [k, e] of Object.entries(st.extra)) out.push({ key: k, name: e.name, type: e.type });
  return out;
}

function findAsset(list: Asset[], q: string): Asset | null {
  const n = norm(q);
  if (!n) return null;
  return list.find(a => a.key === q) ?? list.find(a => norm(a.name) === n)
    ?? list.find(a => norm(a.name).includes(n)) ?? list.find(a => n.includes(norm(a.name))) ?? null;
}

/** Propriétaire d'une voiture du parc : explicite, sinon le partenaire lié (PARTENAIRES), sinon « un partenaire ». */
async function partnerOfCar(carId: string): Promise<string | null> {
  try {
    const raw = JSON.parse((await kvGet('partners:v1')) ?? '[]') as Array<{ name: string; offers?: Array<{ car_id?: string | null }> }>;
    return raw.find(p => (p.offers ?? []).some(o => o.car_id === carId))?.name ?? null;
  } catch { return null; }
}
async function ownerOf(a: Asset, s: Store): Promise<Owner> {
  const o = s.owners[a.key];
  if (o) return o;
  if (a.carId) return { kind: 'partenaire', partner: (await partnerOfCar(a.carId)) ?? undefined };
  return a.key.startsWith('immo:') ? { kind: 'partenaire' } : { kind: 'moi' };
}
const ownerText = (o: Owner) => o.kind === 'moi' ? 'à toi (100 % du bénéfice)'
  : o.kind === 'associe' ? `en association avec ${o.associe ?? '?'} (ta part ${o.part ?? 50} %)`
  : `partenaire${o.partner ? ` ${o.partner}` : ''} (il loue aussi de son côté)`;

/** Ce que Kouider garde : bénéfice des locations FIK − dépenses du bien, × sa part si associé. */
export async function assetBilan(a: Asset, s: Store, from: string, to: string) {
  const o = await ownerOf(a, s);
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
  const costs = s.costs.filter(c => c.asset === a.key && c.date >= from && c.date <= to).reduce((t, c) => t + c.eur, 0)
    + (a.carId && o.kind !== 'partenaire' ? (await carCosts(a.carId, from, to)).reduce((t, c) => t + c.eur, 0) : 0);
  const net = o.kind === 'partenaire' ? margin : margin - costs;
  const share = o.kind === 'associe' ? (o.part ?? 50) / 100 : 1;
  return { owner: o, rentals: n, days, revenue: r2(revenue), margin: r2(margin), costs: r2(costs), net: r2(net), mine: r2(net * share), partnerShare: r2(net * (1 - share)) };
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
    const { listUpcomingEvents } = await import('./google-calendar.js');
    const when = (e: { start?: { dateTime?: string; date?: string } }) => String(e.start?.dateTime ?? e.start?.date ?? '');
    const ev = (await listUpcomingEvents(15)).filter(e => when(e) <= `${addDays(localNow().date, 14)}T23:59`);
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
    + "'proprio' + asset + owner (partenaire|moi|associe) [+ partner = nom du partenaire, associe = nom de l'associé, part = sa part en % (50 par défaut)] : « la Clio maintenant c'est la mienne », « je m'associe 50/50 avec X sur la villa ». "
    + "'ajouter' + name + type (voiture|immo|autre) [+ owner, info] : un bien qui n'est pas encore dans le parc ou l'immobilier (« j'ai acheté un F3 à Oran »). "
    + "'depense' + asset + eur + label [+ cat assurance|entretien|reparation|papiers|impots|charges|achat|autre, date] : « 120 € d'assurance pour la Clio » ; 'depense_effacer' + id. "
    + "'document' + asset + name [+ expiry AAAA-MM-JJ, note, url] : carte grise, assurance, contrôle technique, acte, contrat… ; 'document_effacer' + id. "
    + "'info' + asset + text : note libre (kilométrage, numéro de contrat, adresse…). "
    + "PHOTO d'un ticket / d'une facture pour un bien → lis le montant et appelle 'depense'. Pour une voiture du parc, la dépense va dans la caisse (même que record_expense) et l'assurance / le contrôle technique / la vignette avec date vont dans le suivi des papiers (appel 7 j avant). "
    + "'bilan' [+ asset, year] : revenus FIK, dépenses, bénéfice net et SA part (associé). Les voitures des partenaires : il ne garde que la marge et ne note pas leurs dépenses.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action:  { type: 'string', enum: ['liste', 'fiche', 'proprio', 'ajouter', 'depense', 'depense_effacer', 'document', 'document_effacer', 'info', 'bilan'] },
      asset:   { type: 'string', description: 'Nom du bien (« Clio 5 », « F3 Oran »)' },
      owner:   { type: 'string', enum: ['partenaire', 'moi', 'associe'] },
      partner: { type: 'string' }, associe: { type: 'string' }, part: { type: 'number', description: 'Part de Kouider en % (associé)' },
      name:    { type: 'string' }, type: { type: 'string', enum: ['voiture', 'immo', 'autre'] },
      eur:     { type: 'number', description: 'Montant (en € par défaut ; currency=DZD pour des dinars, voitures seulement)' }, currency: { type: 'string', enum: ['EUR', 'DZD'] }, label: { type: 'string' }, cat: { type: 'string' }, date: { type: 'string' },
      expiry:  { type: 'string' }, note: { type: 'string' }, url: { type: 'string' }, text: { type: 'string' }, info: { type: 'string' },
      id:      { type: 'string' }, year: { type: 'number' },
    },
    required: ['action'],
  },
};

export async function mesBiens(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'liste');
  const s = await load();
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
    const withOwner = await Promise.all(list.map(async x => ({ x, o: await ownerOf(x, s) })));
    const own = withOwner.filter(r => r.o.kind !== 'partenaire'), part = withOwner.length - own.length;
    return `🔑 Tes biens à toi (${own.length}) :\n${own.map(r => `• ${r.x.name} — ${ownerText(r.o)}`).join('\n') || "(aucun pour l'instant : quand tu achètes une voiture ou un bien, dis « ajoute ma voiture X » ou « la Clio maintenant c'est la mienne »)"}${part ? `\n(${part} voiture(s)/bien(s) de tes partenaires : ce ne sont PAS tes biens → page PARTENAIRES / outil partners.)` : ''}`;
  }
  if (a === 'ajouter') {
    const name = str('name') || str('asset');
    if (!name) return '❌ name requis.';
    const type = (['voiture', 'immo', 'autre'].includes(str('type')) ? str('type') : 'autre') as Extra['type'];
    const k = `bien:${id()}`;
    s.extra[k] = { name: name.slice(0, 80), type, info: (str('info') || str('text')).slice(0, 500) || undefined, created: today };
    const kind = (['partenaire', 'moi', 'associe'].includes(str('owner')) ? str('owner') : 'moi') as OwnerKind;
    s.owners[k] = { kind, ...(str('partner') ? { partner: str('partner') } : {}), ...(str('associe') ? { associe: str('associe') } : {}), ...(kind === 'associe' ? { part: Number(input['part'] ?? 50) || 50 } : {}), since: today };
    await save(s);
    return `✅ « ${name} » ajouté à tes biens — ${ownerText(s.owners[k]!)}. Tu peux noter ses dépenses et ses documents.`;
  }
  const asset = need();
  if (typeof asset === 'string' && a !== 'bilan' && a !== 'depense_effacer' && a !== 'document_effacer') return asset;
  const A = asset as Asset;

  if (a === 'proprio') {
    const kind = str('owner') as OwnerKind;
    if (!['partenaire', 'moi', 'associe'].includes(kind)) return '❌ owner = partenaire, moi ou associe.';
    const part = kind === 'associe' ? Math.min(99, Math.max(1, Number(input['part'] ?? 50) || 50)) : undefined;
    s.owners[A.key] = { kind, ...(str('partner') ? { partner: str('partner') } : {}), ...(str('associe') ? { associe: str('associe') } : {}), ...(part ? { part } : {}), since: today };
    await save(s);
    // Sa voiture : plus de prix propriétaire → le bénéfice des prochaines réservations = tout le prix client
    if (A.carId && kind !== 'partenaire') await supabase.from('cars').update({ base_price: 0 }).eq('id', A.carId);
    return `✅ ${A.name} : ${ownerText(s.owners[A.key]!)}.${kind !== 'partenaire' ? ' Note ses dépenses (assurance, entretien…) : elles seront retirées de ton bénéfice.' : ''}`;
  }
  if (a === 'depense') {
    const eur = Number(input['eur'] ?? input['amount']);
    if (!(eur > 0)) return '❌ eur (montant) requis.';
    if (A.carId) {
      const cats: Record<string, string> = { papiers: 'autre', impots: 'autre', charges: 'autre', achat: 'autre', controle: 'controle_technique' };
      const { recordExpense } = await import('./expenses.js');
      return recordExpense({ amount: eur, currency: str('currency') || 'EUR', category: cats[str('cat')] ?? (str('cat') || 'autre'), car_name: A.name, label: str('label'), date: str('date') });
    }
    const c: Cost = { id: id(), asset: A.key, date: /^\d{4}-\d{2}-\d{2}$/.test(str('date')) ? str('date') : today, eur: r2(eur), label: (str('label') || str('cat') || 'dépense').slice(0, 120), cat: str('cat') || 'autre' };
    s.costs.push(c); await save(s);
    const o = await ownerOf(A, s);
    return `✅ Dépense notée pour ${A.name} : ${c.eur} € (${c.label}, ${c.date}) [id ${c.id}].${o.kind === 'partenaire' ? ` ⚠️ ${A.name} appartient à un partenaire : cette dépense est à toi seulement si c'est toi qui l'as payée.` : ''}`;
  }
  if (a === 'depense_effacer') {
    const n = s.costs.length; s.costs = s.costs.filter(c => c.id !== str('id'));
    if (s.costs.length === n) return '❌ id de dépense inconnu.';
    await save(s); return '✅ Dépense effacée.';
  }
  if (a === 'document') {
    const name = str('name');
    if (!name || name === A.name) return '❌ name = le document (carte grise, assurance, contrôle technique, acte…).';
    const paper = A.carId ? PAPER_COLS.find(p => p.re.test(name)) : undefined;
    if (paper && /^\d{4}-\d{2}-\d{2}$/.test(str('expiry'))) {
      const { setCarPapers } = await import('./car-papers.js');
      return setCarPapers({ car_name: A.name, [paper.col]: str('expiry') });
    }
    const d: Doc = { id: id(), asset: A.key, name: name.slice(0, 80), ...(/^\d{4}-\d{2}-\d{2}$/.test(str('expiry')) ? { expiry: str('expiry') } : {}), ...(str('note') ? { note: str('note').slice(0, 300) } : {}), ...(str('url') ? { url: str('url') } : {}), added: today };
    s.docs.push(d); await save(s);
    return `✅ Document noté pour ${A.name} : ${d.name}${d.expiry ? `, expire le ${d.expiry} (je te préviens avant)` : ''} [id ${d.id}].`;
  }
  if (a === 'document_effacer') {
    const n = s.docs.length; s.docs = s.docs.filter(d => d.id !== str('id'));
    if (s.docs.length === n) return '❌ id de document inconnu.';
    await save(s); return '✅ Document effacé.';
  }
  if (a === 'info') {
    const t = (str('text') || str('info') || str('note')).slice(0, 800);
    if (!t) return '❌ text requis.';
    s.infos[A.key] = [s.infos[A.key], `${today} : ${t}`].filter(Boolean).join('\n').slice(-3000);
    await save(s); return `✅ Info notée pour ${A.name}.`;
  }
  const year = Number(input['year']) || Number(today.slice(0, 4));
  const from = `${year}-01-01`, to = `${year}-12-31`;
  if (a === 'bilan' && typeof asset === 'string') {
    const rows = await Promise.all(list.map(async x => ({ x, b: await assetBilan(x, s, from, to) })));
    const used = rows.filter(r => (r.b.rentals || r.b.costs) && r.b.owner.kind !== 'partenaire');
    const tot = used.reduce((t, r) => t + r.b.mine, 0);
    return `📊 Bilan ${year} de tes biens (ce que TU gardes) :\n${used.map(r => `• ${r.x.name} — ${r.b.rentals} loc. FIK, ${r.b.days} j : ${r.b.mine} €${r.b.costs ? ` (dépenses ${r.b.costs} €)` : ''}${r.b.owner.kind === 'associe' ? ` · part ${r.b.owner.associe ?? 'associé'} ${r.b.partnerShare} €` : ''}`).join('\n') || '(rien cette année)'}\nTotal pour toi : ${r2(tot)} €.\n(Les voitures des partenaires ne sont pas tes biens : leur marge est dans PARTENAIRES / CA & marge.)`;
  }
  // fiche / bilan d'un bien
  const b = await assetBilan(A, s, from, to);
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
export async function biensOverview(year?: number) {
  const s = await load();
  const list = await allAssets(s);
  const y = year || Number(localNow().date.slice(0, 4));
  const from = `${y}-01-01`, to = `${y}-12-31`, today = localNow().date;
  const assets = await Promise.all(list.map(async a => {
    const b = await assetBilan(a, s, from, to);
    const costs = [...s.costs.filter(c => c.asset === a.key).map(c => ({ ...c, source: 'bien' as const })), ...(a.carId ? await carCosts(a.carId) : [])].sort((x, z) => z.date.localeCompare(x.date)).slice(0, 30);
    const docs = [...(a.carId ? await carPapers(a.carId) : []), ...s.docs.filter(d => d.asset === a.key)]
      .map(d => ({ ...d, daysLeft: d.expiry ? Math.round((Date.parse(d.expiry) - Date.parse(today)) / 86_400_000) : null }));
    return { key: a.key, name: a.name, type: a.type, owner: b.owner, ownerText: ownerText(b.owner), bilan: b, costs, docs, info: s.infos[a.key] ?? s.extra[a.key]?.info ?? '' };
  }));
  const mine = assets.filter(a => a.owner.kind !== 'partenaire');
  const alerts = assets.flatMap(a => a.docs.filter(d => d.daysLeft != null && d.daysLeft <= 30).map(d => ({ asset: a.name, name: d.name, expiry: d.expiry!, daysLeft: d.daysLeft! }))).sort((p, q) => p.daysLeft - q.daysLeft);
  return {
    year: y, assets, alerts,
    totals: {
      mine: r2(mine.reduce((t, a) => t + a.bilan.mine, 0)),
      costs: r2(mine.reduce((t, a) => t + a.bilan.costs, 0)),
      partnerMargin: r2(assets.filter(a => a.owner.kind === 'partenaire').reduce((t, a) => t + a.bilan.margin, 0)),
      own: mine.length, partners: assets.length - mine.length,
    },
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
