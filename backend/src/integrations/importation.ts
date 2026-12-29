// IMPORTATION DE VOITURES (26/12/2026, Kouider : « le jour où on importe beaucoup depuis la Chine ou l'Europe »).
// La commande publique (étape, photos, lien de suivi du client) reste dans import_orders, gérée par le site (email auto au client).
// Ici, la partie PRIVÉE, dans app_kv et jamais sur le site : coûts, paiements, marge, bateau, papiers, contrôle des règles.
// La voiture de moins de 3 ans s'importe au nom d'un PARTICULIER résident : FIK accompagne, le client importe.
// Règles et taux = repères de presse vérifiés le 26/12/2026, modifiables, à confirmer avec un transitaire.
import { supabase } from './supabase.js';
import { kvGetStrict, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';
import { law, loadLaw, lawTool, lawText } from './import-law.js';

export type Cur = 'EUR' | 'DZD';
export interface Line { id: string; label: string; amount: number; cur: Cur; paid: boolean; direct: boolean }   // direct = payé par le client lui-même, hors de nos comptes
export interface Pay { id: string; d: string; amount: number; cur: Cur; note?: string }
export interface Priv {
  lines: Line[]; pays: Pay[]; docs: string[];
  price?: number; priceCur?: Cur;           // ce que le client paie à FIK, tout compris
  company?: string; bl?: string; from?: string; to?: string; etd?: string; eta?: string; forwarder?: string; forwarderTel?: string;
  vin?: string; firstReg?: string; cc?: number;
  regime?: 'moins3' | 'ccr'; resident?: boolean | null; first3y?: boolean | null;
  stage?: string; stageAt?: string; note?: string;
  quote?: { no: string; d: string; total: number };   // dernier devis fait pour ce dossier
}
export interface Order { id: string; ref: string; status: string; client: string; phone: string; email: string; city: string; brand: string; model: string; year: number | null; fuel: string; budget: number | null; currency: string; country: string; deadline: string; photos: string[]; notesClient: string; created: string }
export interface Alert { level: 'bad' | 'warn'; text: string }

export const STAGES = ['REQUESTED', 'SEARCHING', 'FOUND', 'PURCHASED', 'SHIPPING', 'CUSTOMS', 'READY', 'DELIVERED'] as const;
export const STAGE_FR: Record<string, string> = { REQUESTED: 'Demande reçue', SEARCHING: 'Recherche', FOUND: 'Trouvée', PURCHASED: 'Achetée', SHIPPING: 'En transport', CUSTOMS: 'En douane', READY: 'Prête', DELIVERED: 'Livrée', CANCELLED: 'Annulée' };
export const DOCS: Array<{ k: string; label: string; hint?: string }> = [
  { k: 'identite', label: "Pièce d'identité du client" },
  { k: 'residence', label: 'Certificat de résidence', hint: 'Pas pour un retour définitif (CCR)' },
  { k: 'facture', label: 'Facture ou contrat de vente', hint: 'Au nom du client' },
  { k: 'cartegrise', label: 'Carte grise étrangère' },
  { k: 'bonetat', label: 'Document de bon état', hint: 'Moins de 3 mois à la douane' },
  { k: 'bl', label: 'Papier du bateau (connaissement)' },
  { k: 'assurance', label: 'Assurance du transport' },
  { k: 'declaration', label: 'Déclaration en douane' },
  { k: 'quittance', label: 'Reçu des droits payés' },
];
const DOC_KEYS = new Set(DOCS.map(d => d.k));
/** Papiers à avoir AVANT la douane. */
const BEFORE = ['identite', 'residence', 'facture', 'cartegrise', 'bonetat', 'bl'];

// ── Réglages : taux indicatifs + taux de change ──
export interface Rates { petit: number; gros: number; electrique: number; utilitaire: number; square?: number; service?: number; checked: string }   // service = son prix habituel par voiture (privé, jamais dans le code)
export const DEFAULT_RATES: Rates = { petit: 19.62, gros: 121.06, electrique: 11.42, utilitaire: 13.66, checked: '2026-12-26' };
const K = 'import:private', KR = 'import:rates';
export async function getImportRates(): Promise<Rates> { const v = await kvGetStrict(KR); return { ...DEFAULT_RATES, ...(v ? JSON.parse(v) as Partial<Rates> : {}) }; }
export async function saveImportRates(b: Record<string, unknown>): Promise<Rates> {
  const r = await getImportRates();
  for (const k of ['petit', 'gros', 'electrique', 'utilitaire'] as const) if (b[k] !== undefined) { const n = num(b[k]); if (n < 0 || n > 400) throw new Error('Un taux est entre 0 et 400 %.'); r[k] = n; }
  if (b['square'] !== undefined) { const n = b['square'] === '' || b['square'] === null ? 0 : num(b['square']); if (n && (n < 50 || n > 1000)) throw new Error('Taux de l\'euro : entre 50 et 1000 DA.'); r.square = n || undefined; }
  if (b['service'] !== undefined) r.service = b['service'] === '' || b['service'] === null ? undefined : amount(b['service']);
  if (['petit', 'gros', 'electrique', 'utilitaire'].some(k => b[k] !== undefined)) r.checked = localNow().date;
  await kvSet(KR, JSON.stringify(r)); return r;
}
/** Taux de l'euro : au square (nos comptes) et officiel (la douane). null = inconnu, jamais inventé. */
export async function euro(r?: Rates): Promise<{ square: number | null; official: number | null }> {
  const x = await import('./exchange-rates.js').then(m => m.getRates()).catch(() => null);
  return { square: (r ?? await getImportRates()).square ?? x?.parallel?.eur_to_dzd ?? null, official: x?.official?.eur_to_dzd ?? null };
}

function num(v: unknown): number { const n = Number(String(v ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')); if (!Number.isFinite(n)) throw new Error('Montant illisible.'); return n; }
const amount = (v: unknown): number => { const n = Math.round(num(v) * 100) / 100; if (n <= 0 || n > 1e9) throw new Error('Montant à écrire en chiffres, plus grand que 0.'); return n; };
const cur = (v: unknown): Cur => (/dz|da|dinar/i.test(String(v ?? '')) ? 'DZD' : 'EUR');
export function isoDate(v: unknown): string {
  const s = String(v ?? '').trim(); if (!s) return '';
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s), iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : s, d = new Date(`${iso}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(+d) || d.toISOString().slice(0, 10) !== iso) throw new Error('Date à écrire comme 25/03/2027.');
  return iso;
}
const uid = () => Math.random().toString(36).slice(2, 10);
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const fr = (d: string) => d.split('-').reverse().join('/');
const plusYears = (d: string, y: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCFullYear(x.getUTCFullYear() + y); return x.toISOString().slice(0, 10); };
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const empty = (): Priv => ({ lines: [], pays: [], docs: [] });

// ── Calculs (sans base, testés) ──
export interface Money { price: number | null; cost: number; margin: number | null; received: number; due: number | null; direct: number; toPay: number; noRate: boolean }
/** Tout en euros. Un montant en dinars sans taux connu → noRate, et rien n'est présenté comme juste. */
export function moneyOf(p: Priv, rate: number | null): Money {
  let noRate = false;
  const eur = (a: number, c?: Cur) => { if (c !== 'DZD') return a; if (!rate) { noRate = true; return 0; } return a / rate; };
  const sum = (l: Array<{ amount: number; cur: Cur }>) => Math.round(l.reduce((t, x) => t + eur(x.amount, x.cur), 0));
  const mine = p.lines.filter(l => !l.direct), cost = sum(mine), received = sum(p.pays), price = p.price ? Math.round(eur(p.price, p.priceCur)) : null;
  return { price, cost, received, direct: sum(p.lines.filter(l => l.direct)), toPay: sum(mine.filter(l => !l.paid)), margin: price == null ? null : price - cost, due: price == null ? null : Math.max(0, price - received), noRate };
}
/** Dernier jour pour déclarer la voiture en douane. */
export const ageLimit = (p: Priv): string | null => (p.firstReg ? plusYears(p.firstReg, p.regime === 'ccr' ? law().ageCcr : law().age) : null);
export function alertsOf(o: Order, p: Priv, m: Money, today: string): Alert[] {
  const out: Alert[] = [], bad = (text: string) => out.push({ level: 'bad', text }), warn = (text: string) => out.push({ level: 'warn', text });
  if (o.status === 'CANCELLED') return out;
  const st = STAGES.indexOf(o.status as typeof STAGES[number]), before = st < STAGES.indexOf('READY'), ccr = p.regime === 'ccr';
  if (before) {
    if (!law().diesel && /diesel|gasoil/i.test(o.fuel)) bad("Diesel : refusé à l'importation");
    if (!ccr && p.resident === false) bad('Le client ne réside pas en Algérie : seul un retour définitif (CCR) est possible');
    if (!ccr && p.first3y === false) bad(`Le client a déjà importé une voiture depuis moins de ${law().every} ans`);
    const lim = ageLimit(p), at = p.eta && p.eta > today ? p.eta : today;
    if (lim) {
      const left = days(at, lim);
      if (left < 0) bad(`Trop vieille : la limite est le ${fr(lim)}${p.eta ? `, le bateau arrive le ${fr(p.eta)}` : ''}`);
      else if (left <= (p.eta ? 21 : 90)) warn(`Limite d'âge le ${fr(lim)} : ${left} j de marge${p.eta ? ' après le bateau' : ''}`);
    }
    if (st >= 2) {
      const miss = [!lim && 'la 1re mise en circulation', !ccr && p.resident == null && 'la résidence du client', !ccr && p.first3y == null && "qu'il n'a pas importé depuis 3 ans"].filter(Boolean);
      if (miss.length) warn(`À vérifier avant de payer : ${miss.join(', ')}`);
    }
  }
  if (st < 3 && p.quote && !m.received && days(p.quote.d, today) >= 3) warn(`Devis du ${fr(p.quote.d)} sans réponse notée : relance le client`);
  if (st >= 3 && m.price != null && !m.received) bad('Voiture achetée, aucun paiement du client noté');
  if (st >= 3 && m.price == null && o.status !== 'DELIVERED') warn('Prix du client pas encore noté');
  if (m.margin != null && m.margin < 0) bad(`Tu perds ${-m.margin} € sur ce dossier`);
  if (o.status === 'DELIVERED' && m.due) bad(`Livrée, il reste ${m.due} € à encaisser`);
  if (o.status === 'SHIPPING') { if (!p.eta) warn("Date d'arrivée du bateau à noter"); else if (p.eta < today) warn(`Bateau attendu depuis le ${fr(p.eta)} : demande au transitaire`); }
  if (o.status === 'CUSTOMS' || (o.status === 'SHIPPING' && p.eta && days(today, p.eta) <= 14)) {
    const miss = DOCS.filter(d => BEFORE.includes(d.k) && !(ccr && d.k === 'residence') && !p.docs.includes(d.k));
    if (miss.length) warn(`${miss.length} papier${miss.length > 1 ? 's' : ''} manquant${miss.length > 1 ? 's' : ''} pour la douane : ${miss.map(d => d.label.toLowerCase()).join(', ')}`);
  }
  const from = p.stage === o.status && p.stageAt ? p.stageAt : o.status === 'REQUESTED' ? o.created : '';   // étape changée ailleurs : durée inconnue, pas de fausse alerte
  const since = from ? days(from.slice(0, 10), today) : 0, max = ({ REQUESTED: 2, SEARCHING: 14, FOUND: 7, PURCHASED: 14, CUSTOMS: 14, READY: 7 } as Record<string, number>)[o.status];
  if (max && since > max) warn(`${STAGE_FR[o.status]} depuis ${since} jours`);
  return m.noRate ? [...out, { level: 'warn', text: 'Taux du dinar inconnu : les montants en DA ne sont pas comptés' }] : out;
}
/** 27/12, Kouider : son prix comprend le transport jusqu'en Algérie, les papiers et son bénéfice, et s'adapte au prix de la voiture. La douane reste à part.
 *  Le transport ne sert donc qu'à calculer la douane : jamais ajouté une 2e fois au total quand il y a un prix de service. */
export const TRANSPORT_USUEL = 1200;
export const transportOf = (v: unknown): unknown => (S(v) ? v : TRANSPORT_USUEL);
/** Le prix écrit pour ce client, sinon son prix habituel. */
export const serviceOf = (v: unknown, r: Rates): unknown => (S(v) ? v : r.service);
export interface CalcIn { price?: unknown; transport?: unknown; service?: unknown; engine?: unknown }
export type Engine = 'petit' | 'gros' | 'electrique' | 'utilitaire';
export interface Calc { base: number; service: number; left: number | null; pct: number; dutyDzd: number | null; duty: number; total: number; totalDzd: number | null; square: number | null; official: number | null }
/** Douane payée en dinars au taux OFFICIEL ; en euros réels, elle coûte moins si les euros sont changés au square. */
export function calc(b: CalcIn, r: Rates, e: { square: number | null; official: number | null }): Calc {
  const n = (v: unknown) => { const x = v === undefined || v === '' || v === null ? 0 : num(v); if (x < 0 || x > 1e7) throw new Error('Montant à vérifier.'); return x; };
  const price = n(b.price); if (!price) throw new Error('Il me faut le prix de la voiture.');
  const eng = (['petit', 'gros', 'electrique', 'utilitaire'].includes(String(b.engine)) ? b.engine : 'petit') as Engine, pct = r[eng], base = price + n(b.transport);
  const dutyDzd = e.official ? Math.round(base * e.official * pct / 100) : null, duty = Math.round(dutyDzd && e.square ? dutyDzd / e.square : base * pct / 100), fee = n(b.service), total = Math.round((fee ? price + fee : base) + duty);
  return { base: Math.round(base), service: fee, left: fee ? Math.round(fee - n(b.transport)) : null, pct, dutyDzd, duty, total, totalDzd: e.square ? Math.round(total * e.square) : null, square: e.square, official: e.official };
}

// ── Lecture / écriture ──
const S = (v: unknown) => String(v ?? '').trim();
function order(r: Record<string, unknown>): Order {
  return { id: S(r['id']), ref: S(r['order_ref']), status: S(r['status']) || 'REQUESTED', client: S(r['client_name']), phone: S(r['client_phone']), email: S(r['client_email']), city: S(r['client_city']), brand: S(r['vehicle_brand']), model: S(r['vehicle_model']),
    year: Number(r['vehicle_year']) || null, fuel: S(r['vehicle_fuel']), budget: Number(r['budget']) || null, currency: S(r['currency']) || 'EUR', country: S(r['country_origin']), deadline: S(r['deadline']), photos: Array.isArray(r['photos']) ? r['photos'].map(String) : [], notesClient: S(r['notes_client']), created: S(r['created_at']) };
}
export async function orders(): Promise<Order[]> {
  const { data, error } = await supabase.from('import_orders').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  return (data as Array<Record<string, unknown>>).map(order);
}
async function privAll(): Promise<Record<string, Priv>> { const v = await kvGetStrict(K); return v ? JSON.parse(v) as Record<string, Priv> : {}; }
export const privOf = async (id: string): Promise<Priv> => ({ ...empty(), ...(await privAll())[id] });
let chain: Promise<unknown> = Promise.resolve();
/** Une écriture à la fois ; lecture ratée = rien n'est écrit. */
function change(id: string, f: (p: Priv) => void): Promise<Priv> {
  const run = async () => { const all = await privAll(), p = { ...empty(), ...all[id] }; f(p); all[id] = p; await kvSet(K, JSON.stringify(all)); return p; };
  const q = chain.then(run, run); chain = q.catch(() => {}); return q;
}
export interface View extends Order { priv: Priv; money: Money; alerts: Alert[]; limit: string | null; track: string }
const SITE = process.env['FIK_SITE_URL'] || 'https://fikconciergerie.com';
export async function importOverview(): Promise<{ orders: View[]; totals: { active: number; sea: number; due: number; margin: number; alerts: number }; rates: Rates; law: { text: string; checked: string }; euro: { square: number | null; official: number | null }; docs: typeof DOCS; stages: Array<{ k: string; label: string }> }> {
  const l = await loadLaw();
  const [os, all, rates] = await Promise.all([orders(), privAll(), getImportRates()]), e = await euro(rates), today = localNow().date;
  const list = os.map(o => { const priv = { ...empty(), ...all[o.id] }, money = moneyOf(priv, e.square); return { ...o, priv, money, alerts: alertsOf(o, priv, money, today), limit: ageLimit(priv), track: `${SITE}/suivi-import/${o.ref}` }; });
  const live = list.filter(o => !['DELIVERED', 'CANCELLED'].includes(o.status)), open = list.filter(o => o.status !== 'CANCELLED');
  return { orders: list, totals: { active: live.length, sea: live.filter(o => ['SHIPPING', 'CUSTOMS'].includes(o.status)).length, due: open.reduce((t, o) => t + (o.money.due ?? 0), 0), margin: live.reduce((t, o) => t + (o.money.margin ?? 0), 0), alerts: open.reduce((t, o) => t + o.alerts.length, 0) },
    rates, law: { text: lawText(l), checked: l.checked }, euro: e, docs: DOCS, stages: [...STAGES, 'CANCELLED'].map(k => ({ k, label: STAGE_FR[k]! })) };
}
const TEXT = ['company', 'bl', 'from', 'to', 'forwarder', 'forwarderTel', 'vin', 'note'] as const, DATES = ['etd', 'eta', 'firstReg'] as const;
export function applyFields(p: Priv, b: Record<string, unknown>): void {
  const v: Partial<Priv> = {};   // tout est vérifié avant de toucher la fiche
  for (const k of TEXT) if (b[k] !== undefined) v[k] = S(b[k]).slice(0, k === 'note' ? 1000 : 120) || undefined;
  for (const k of DATES) if (b[k] !== undefined) v[k] = isoDate(b[k]) || undefined;
  if (v.firstReg && v.firstReg > plusDays(localNow().date, 1)) throw new Error('La 1re mise en circulation ne peut pas être dans le futur.');
  if (b['price'] !== undefined) { v.price = S(b['price']) ? amount(b['price']) : undefined; v.priceCur = cur(b['priceCur'] ?? p.priceCur); }
  if (b['regime'] !== undefined) v.regime = b['regime'] === 'ccr' ? 'ccr' : 'moins3';
  for (const k of ['resident', 'first3y'] as const) if (b[k] !== undefined) v[k] = typeof b[k] === 'boolean' ? b[k] as boolean : null;
  Object.assign(p, v);
}
// ── 27/12 : une annonce à vérifier avant de payer, et le devis écrit du client ──
export interface AdIn { moteur?: unknown; carburant?: unknown; mise_en_circulation?: unknown; date_arrivee?: unknown; regime?: unknown; resident?: unknown; pas_importe_3ans?: unknown }
/** Peut-on importer CETTE voiture pour CE client ? Ce qui n'est pas dit est demandé, jamais supposé. */
export function checkAd(b: AdIn, today: string): { ok: boolean | null; lines: string[]; limit: string | null } {
  const no: string[] = [], ask: string[] = [], good: string[] = [], ccr = b.regime === 'ccr', fuel = S(b.carburant).toLowerCase() || (b.moteur === 'electrique' ? 'électrique' : '');
  if (!ccr && !law().open) no.push("L'importation par un particulier est suspendue en ce moment");
  if (!law().diesel && /diesel|gasoil|gazole/.test(fuel)) no.push(ccr ? 'Diesel : exclu, même avec un CCR (loi de finances 2026)' : 'Diesel : refusé pour les moins de 3 ans');
  else if (fuel) good.push(`Carburant accepté (${fuel})`); else ask.push('le carburant');
  const reg = isoDate(b.mise_en_circulation), at = isoDate(b.date_arrivee), limit = reg ? ageLimit({ ...empty(), firstReg: reg, regime: ccr ? 'ccr' : 'moins3' }) : null;
  if (!limit) ask.push('la date de première immatriculation (jour, mois, année)');
  else {
    const left = days(at && at > today ? at : today, limit);
    if (left <= 0) no.push(`Trop vieille : limite le ${fr(limit)}. La loi 2027 prévoit 6 mois de tolérance, avec 3 % des droits en plus par mois, seulement si elle est expédiée avant cette date`);
    else if (left < (at ? 21 : 120)) ask.push(`Limite d'âge le ${fr(limit)} : ${left} jours, c'est court avec le bateau et la douane`);
    else good.push(`Âge bon jusqu'au ${fr(limit)} (${left} jours)`);
  }
  if (ccr) {   // 29/12 : loi de finances 2026, art. 127
    if (b.moteur === 'gros') no.push('Moteur de plus de 1,8 L : exclu avec un CCR'); else if (b.moteur) good.push('Moteur accepté avec un CCR (1,8 L maximum)'); else ask.push('la taille du moteur (1,8 L maximum avec un CCR)');
  }
  if (!ccr) {
    if (b.resident === false) no.push('Le client ne réside pas en Algérie : seulement avec un retour définitif (CCR)'); else if (b.resident !== true) ask.push("s'il réside en Algérie");
    if (b.pas_importe_3ans === false) no.push(`Il a déjà importé une voiture depuis moins de ${law().every} ans`); else if (b.pas_importe_3ans !== true) ask.push("s'il a déjà importé depuis 3 ans");
  }
  return { ok: no.length ? false : ask.length ? null : true, limit, lines: [...no.map(x => `🔴 ${x}`), ...ask.map(x => `🟠 À vérifier : ${x}`), ...good.map(x => `🟢 ${x}`), ...(ccr ? ["ℹ️ CCR : 3 ans de résidence à l'étranger, jamais utilisé avant, et l'accord du consulat AVANT d'acheter"] : [])] };
}
export interface QuoteLine { label: string; amount: number; currency: string }
/** Lignes du devis client : la douane au taux OFFICIEL, arrondie au-dessus. Jamais le square ni nos coûts. */
export function quoteLines(b: CalcIn & { voiture?: unknown; regime?: unknown }, r: Rates): QuoteLine[] {
  const service = S(b.service) ? num(b.service) : 0; if (service <= 0) throw new Error('Il me faut TON prix de service en euros : je ne le devine pas.');
  const tr = num(transportOf(b.transport)), c = calc({ price: b.price, transport: tr, engine: b.engine }, r, { square: null, official: null }), price = num(b.price);
  const duty = b.regime === 'ccr' ? 0 : Math.ceil((price + tr) * c.pct / 100 / 50) * 50;
  return [{ label: `Voiture : ${S(b.voiture) || 'véhicule choisi'} (payée au vendeur, à votre nom)`, amount: price, currency: 'EUR' },
    ...(duty ? [{ label: 'Droits et taxes de douane (estimation, payés en dinars à la douane)', amount: duty, currency: 'EUR' }] : []),
    { label: "Notre service : recherche, vérifications, transport jusqu'en Algérie, papiers et suivi", amount: service, currency: 'EUR' }];
}
export const quoteNote = (ccr: boolean): string => "Devis d'accompagnement valable 7 jours. La voiture est achetée et déclarée à votre nom. "
  + `${ccr ? "Franchise de douane sous réserve de votre certificat de changement de résidence (CCR), accepté par la douane. " : 'La douane est une estimation : le montant final est fixé par la douane algérienne, qui peut retenir sa propre valeur du véhicule. '}`
  + "Le transport jusqu'en Algérie est compris dans notre service. "
  + 'Aucun paiement avant votre accord écrit. Nous vérifions la voiture, ses papiers et vos droits avant tout achat.';
/** Vérification d'une annonce pour la page de l'app : les réponses, et le coût rendu si le prix est donné. */
export async function checkForApp(b: Record<string, unknown>) {
  const l = await loadLaw(), k = checkAd(b as AdIn, localNow().date), r = await getImportRates();
  return { ...k, checked: l.checked, calc: S(b['price']) && b['engine'] ? calc({ price: b['price'], transport: transportOf(b['transport']), service: serviceOf(b['service'], r), engine: b['engine'] }, r, await euro(r)) : null };
}
/** Ce que comprend le service et les étapes, imprimés sur le devis. Rien qui promette une date ou une place en douane. */
export const SECTIONS = (ccr: boolean) => [
  { h: 'Notre service comprend', items: ['La recherche de la voiture en Europe, ou le contrôle de votre annonce', 'Le contrôle du vendeur, du numéro de châssis et des papiers', `La vérification de vos droits${ccr ? ' avec votre CCR' : ''} avant l'achat`, "Le transport de la voiture jusqu'en Algérie", 'La préparation des papiers pour la douane', 'Un lien pour suivre chaque étape en ligne'] },
  { h: 'Les étapes', items: ['Vous signez ce devis', 'Nous trouvons la voiture et vous envoyons photos et papiers', 'Vous validez, puis la voiture est achetée à votre nom', 'Elle prend le bateau', 'Le transitaire fait la douane avec vous', 'Vous récupérez vos clés à Oran'] },
];
/** Le dossier de ce devis : celui de la page, sinon le seul dossier ouvert au nom de ce client. */
async function orderOf(input: Record<string, unknown>, client: string): Promise<Order | null> {
  const all = await orders().catch(() => [] as Order[]), id = S(input['order']); if (id) return all.find(o => o.id === id) ?? null;
  const same = all.filter(o => !['DELIVERED', 'CANCELLED'].includes(o.status) && o.client.toLowerCase() === client.toLowerCase()); return same.length === 1 ? same[0]! : null;
}
export async function importQuote(input: Record<string, unknown>): Promise<string> {
  const client = S(input['client']); if (!client) return '❌ Au nom de quel client ?';
  const r = await getImportRates(), ccr = input['regime'] === 'ccr';
  if (!ccr && !input['moteur']) return '❌ Quel moteur : 1,8 litre ou moins, plus de 1,8 litre, ou électrique ? La douane en dépend.';
  const car = [input['marque'], input['modele'], input['annee']].map(S).filter(Boolean).join(' '), lines = quoteLines({ price: input['prix'], transport: input['transport'], service: serviceOf(input['service'], r), engine: input['moteur'], voiture: car, regime: input['regime'] }, r);
  const [{ buildQuotePDF }, { getBrandInfo }, { fetchLogoBuffer }, { nextQuoteNo }] = await Promise.all([import('../api/routes/quote.js'), import('./brand-info.js'), import('../api/routes/reservation-voucher.js'), import('./company.js')]);
  const ref = await nextQuoteNo(), pdf = await buildQuotePDF(client, lines, ref, await getBrandInfo(), await fetchLogoBuffer(), { note: quoteNote(ccr), total: 'TOTAL ESTIMÉ', sections: SECTIONS(ccr), sign: true });
  const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
  await queueTelegramFile(pdf.toString('base64'), `Devis-importation-${ref}.pdf`, `🚢 Devis importation ${ref} — ${client}${car ? ` — ${car}` : ''}`);
  const o = await orderOf(input, client), total = lines.reduce((t, l) => t + l.amount, 0);
  // Le devis est noté dans son dossier (relance après 3 jours) ; « Client paie » prend ton service s'il était vide
  if (o) await change(o.id, p => { p.quote = { no: ref, d: localNow().date, total }; if (!p.price) { p.price = lines.at(-1)!.amount; p.priceCur = 'EUR'; } }).catch(e => console.warn('[import] devis non noté :', e));
  return `✅ Devis ${ref} envoyé sur ton Telegram :\n${lines.map(l => `• ${l.label.replace(/ \(.*\)/, '')} : ${eur(l.amount)}`).join('\n')}\nTotal estimé : ${eur(lines.reduce((t, l) => t + l.amount, 0))}. Relis-le avant de l'envoyer au client. Rien n'est parti chez lui.`;
}

export const saveFields = (id: string, b: Record<string, unknown>) => change(id, p => applyFields(p, b));
export const saveLine = (id: string, b: Record<string, unknown>) => change(id, p => {
  const old = p.lines.find(l => l.id === b['id']);
  if (b['remove'] === true) { p.lines = p.lines.filter(l => l.id !== b['id']); return; }
  const one: Line = { id: old?.id ?? uid(), label: S(b['label'] ?? old?.label).slice(0, 60), amount: b['amount'] !== undefined ? amount(b['amount']) : old?.amount ?? 0, cur: b['cur'] !== undefined ? cur(b['cur']) : old?.cur ?? 'EUR', paid: (b['paid'] ?? old?.paid) === true, direct: (b['direct'] ?? old?.direct) === true };
  if (!one.label || !one.amount) throw new Error('Il faut un nom et un montant.');
  p.lines = old ? p.lines.map(l => (l === old ? one : l)) : [...p.lines, one];
});
export const savePay = (id: string, b: Record<string, unknown>) => change(id, p => {
  if (b['remove'] === true) { p.pays = p.pays.filter(x => x.id !== b['id']); return; }
  p.pays = [...p.pays, { id: uid(), d: isoDate(b['d']) || localNow().date, amount: amount(b['amount']), cur: cur(b['cur']), ...(S(b['note']) ? { note: S(b['note']).slice(0, 120) } : {}) }];
});
export const saveDoc = (id: string, k: string, on: boolean) => { if (!DOC_KEYS.has(k)) throw new Error('Papier inconnu.'); return change(id, p => { p.docs = on ? [...new Set([...p.docs, k])] : p.docs.filter(x => x !== k); }); };

const headers = () => ({ 'Content-Type': 'application/json', 'x-service-key': process.env['SUPABASE_SERVICE_KEY'] || '' });
const PUBLIC = new Set(['status', 'client_name', 'client_phone', 'client_email', 'client_city', 'vehicle_brand', 'vehicle_model', 'vehicle_year', 'vehicle_fuel', 'country_origin', 'budget', 'currency', 'notes_client']);
/** Partie vue par le client : passe par le site (il envoie l'email d'étape). */
export async function savePublic(id: string, b: Record<string, unknown>): Promise<void> {
  const patch = Object.fromEntries(Object.entries(b).filter(([k]) => PUBLIC.has(k)).map(([k, v]) => [k, k === 'vehicle_year' ? Number(v) || null : v]));
  if (!Object.keys(patch).length) return;
  if (patch['status'] && !(String(patch['status']) in STAGE_FR)) throw new Error('Étape inconnue.');
  const r = await fetch(`${SITE}/api/update-import-order`, { method: 'POST', headers: headers(), body: JSON.stringify({ id, patch }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Le site a refusé la modification (${r.status}).`);
  if (patch['status']) await noteStage(id, String(patch['status']));
}
/** Date du changement d'étape (page, outil ou Demandes) : sert aux alertes de retard. */
export async function noteStage(id: string, status: string): Promise<void> { await change(id, p => { if (p.stage !== status) { p.stage = status; p.stageAt = localNow().date; } }).catch(() => {}); }
export async function createOrder(b: Record<string, unknown>): Promise<{ id: string; ref: string }> {
  if (!S(b['client_name'])) throw new Error('Il me faut le nom du client.');
  if (!S(b['vehicle_brand']) && !S(b['vehicle_model'])) throw new Error('Il me faut la voiture (marque ou modèle).');
  const r = await fetch(`${SITE}/api/create-import-order`, { method: 'POST', headers: headers(), body: JSON.stringify({ currency: 'EUR', lang: 'fr', ...b, type: 'import' }), signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({})) as { id?: string; ref?: string; error?: string };
  if (!r.ok || !j.id) throw new Error(j.error || `Le site a refusé la création (${r.status}).`);
  return { id: j.id, ref: j.ref ?? '' };
}
export async function deleteOrder(id: string): Promise<void> {
  const { error } = await supabase.from('import_orders').delete().eq('id', id); if (error) throw new Error(error.message);
  const run = async () => { const all = await privAll(); if (all[id]) { delete all[id]; await kvSet(K, JSON.stringify(all)); } };
  const q = chain.then(run, run); chain = q.catch(() => {}); await q;
}
export const carName = (o: Order) => [o.brand, o.model, o.year].filter(Boolean).join(' ') || 'Voiture à trouver';
/** Message prêt pour le client : l'étape et son lien de suivi, jamais une date promise. */
export function clientMessage(o: Order, kind = '', p: Priv = empty()): string {
  const hi = `Bonjour ${o.client.split(' ')[0] || ''}, ici FIK Conciergerie.`.replace('Bonjour ,', 'Bonjour,');
  if (kind === 'papiers') {
    // seulement ce que le CLIENT peut donner, pas les papiers du bateau ou de la douane
    const ask = DOCS.filter(d => ['identite', 'residence', 'facture', 'cartegrise', 'bonetat'].includes(d.k) && !(d.k === 'residence' && p.regime === 'ccr') && !p.docs.includes(d.k));
    if (!ask.length) throw new Error('Tu as déjà tous les papiers du client.');
    return `${hi} Pour avancer sur ${carName(o)}, il nous manque :\n${ask.map(d => `- ${d.label}${d.k === 'bonetat' ? ' (de moins de 3 mois à la douane)' : ''}`).join('\n')}\nVous pouvez nous envoyer une photo bien lisible de chaque papier ici. Merci !`;
  }
  if (kind === 'relance') return `${hi} Avez-vous pu lire notre devis${p.quote ? ` du ${fr(p.quote.d)}` : ''} pour ${carName(o)} ? Si vous avez une question sur le prix, la douane ou les papiers, je vous réponds ici.`;
  const t: Record<string, string> = { REQUESTED: 'votre demande est bien enregistrée', SEARCHING: 'nous cherchons votre voiture', FOUND: 'nous avons trouvé une voiture qui correspond', PURCHASED: 'votre voiture est achetée, nous préparons le transport', SHIPPING: "votre voiture est en route vers l'Algérie", CUSTOMS: 'votre voiture est au dédouanement', READY: 'votre voiture est prête', DELIVERED: 'merci pour votre confiance', CANCELLED: 'votre commande est annulée' };
  return `Bonjour ${o.client.split(' ')[0] || ''}, ici FIK Conciergerie. ${carName(o)} : ${t[o.status] ?? 'votre dossier avance'}.\nVotre suivi : ${SITE}/suivi-import/${o.ref}`.replace('Bonjour ,', 'Bonjour,');
}

// ── Message du matin : seulement ce qui est nouveau (une alerte = une fois par semaine) ──
export async function importMorning(): Promise<string | null> {
  const v = await importOverview(); if (!v.totals.alerts) return null;
  const raw = await kvGetStrict('import:told'), told = raw ? JSON.parse(raw) as Record<string, string> : {}, today = localNow().date, lines: string[] = [];
  for (const o of v.orders) for (const a of o.alerts) {
    const k = `${o.id}:${a.text.replace(/\d+ jours?|\d+ j\b/g, 'N')}`;
    if (told[k] && days(told[k]!, today) < 7) continue;
    if (lines.length >= 4) break;
    told[k] = today; lines.push(`${a.level === 'bad' ? '🔴' : '🟠'} ${carName(o)} (${o.client}) : ${a.text}`);
  }
  if (!lines.length) return null;
  await kvSet('import:told', JSON.stringify(Object.fromEntries(Object.entries(told).filter(([, d]) => days(d, today) < 30))));
  return `🚢 Importations :\n${lines.join('\n')}`;
}

// ── Outil Dzaryx « importation » ──
const eur = (n: number | null) => (n == null ? '?' : `${n.toLocaleString('fr-FR')} €`);
const WARN = '\n(Repères indicatifs : la douane peut retenir sa propre valeur. À confirmer avec un transitaire ou sur alces.douane.gov.dz.)';
export function fiche(o: View): string {
  const p = o.priv, m = o.money;
  return [`🚢 ${carName(o)} · ${o.client || '?'} · ${o.ref}`, `Étape : ${STAGE_FR[o.status] ?? o.status}${o.country ? ` · ${o.country}` : ''}`,
    m.price != null || m.cost ? `Client paie ${eur(m.price)} · coûts ${eur(m.cost)} · ta marge ${eur(m.margin)} · reçu ${eur(m.received)} · reste ${eur(m.due)}` : 'Prix et coûts pas encore notés',
    p.quote ? `Devis ${p.quote.no} du ${fr(p.quote.d)} : ${eur(p.quote.total)}` : '',
    p.lines.length ? `Coûts : ${p.lines.map(l => `${l.label} ${l.amount.toLocaleString('fr-FR')} ${l.cur === 'EUR' ? '€' : 'DA'}${l.direct ? ' (payé par le client)' : l.paid ? ' (payé)' : ''}`).join(' ; ')}` : '',
    p.eta || p.company ? `Transport : ${[p.company, p.from && p.to ? `${p.from} → ${p.to}` : p.to, p.eta && `arrivée le ${fr(p.eta)}`].filter(Boolean).join(' · ')}` : '',
    o.limit ? `Limite d'âge pour la douane : ${fr(o.limit)}` : '', `Papiers : ${p.docs.length}/${DOCS.length}`,
    ...o.alerts.map(a => `${a.level === 'bad' ? '🔴' : '🟠'} ${a.text}`), `Suivi du client : ${o.track}`].filter(Boolean).join('\n');
}
export async function importationTool(input: Record<string, unknown>): Promise<string> {
  const a = S(input['action']) || 'liste';
  try {
    if (a.startsWith('loi')) return await lawTool(a, input);
    await loadLaw();
    if (a === 'regles') return `${lawText(law())}\n\n` + "Règles (vérifiées le 27/12/2026) : moins de 3 ans = réservé aux PARTICULIERS résidant en Algérie, à leur nom, une fois tous les 3 ans, jamais une société. Essence, hybride ou électrique, pas diesel. Âge compté de la 1re immatriculation à la déclaration en douane. Loi de finances 2027 (signée le 20/12/2026, à relire au Journal officiel) : 6 mois de tolérance si la voiture avait moins de 3 ans le jour de l'expédition, avec 3 % des droits en plus par mois. Réductions : 80 % électrique, 50 % jusqu'à 1,8 L, 20 % au-dessus. Revente : 36 mois, sinon rembourser l'avantage (100 %, 66 %, 33 % selon l'année). Retour définitif (CCR) : autre régime, moins de 5 ans. FIK importe seulement d'EUROPE jusqu'à Oran pour le moment (Kouider, 27/12) : pas de Chine, et ne pas pousser l'électrique, peu pratique en Algérie. FIK = accompagnement payé en prestation." + WARN;
    if (a === 'prix_service') { const r = await saveImportRates({ service: input['service'] ?? input['montant'] }); return `✅ Ton prix par voiture importée : ${eur(r.service ?? null)}. Les prochains devis le prennent, sauf si tu en dis un autre.`; }
    if (a === 'devis') return await importQuote(input);
    if (a === 'verifier') {
      const k = checkAd(input as AdIn, localNow().date), r = await getImportRates();
      let cost = ''; if (S(input['prix']) && input['moteur']) { const c = calc({ price: input['prix'], transport: transportOf(input['transport']), service: serviceOf(input['service'], r), engine: input['moteur'] }, r, await euro(r)); cost = `\n💶 Rendue à Oran ≈ ${eur(c.total)}, dont douane ≈ ${eur(c.duty)} (${c.pct} %)`; }
      return `${k.ok === true ? '✅ Importable' : k.ok === false ? '⛔ À ne pas acheter pour ce client' : '🟠 Pas encore sûr : il manque des réponses'}\n${k.lines.join('\n')}${cost}${WARN}`;
    }
    if (a === 'calcul') {
      const r = await getImportRates(), c = calc({ price: input['prix'], transport: transportOf(input['transport']), service: serviceOf(input['service'], r), engine: input['moteur'] }, r, await euro(r));
      return `🧮 Voiture ${eur(num(input['prix']))}${c.service ? ` + ton prix ${eur(c.service)}, transport et papiers compris (il te reste ≈ ${eur(c.left)} après le transport, avant les papiers)` : ` + transport ≈ ${eur(c.base - num(input['prix']))}`}\nDouane ≈ ${c.pct} %${c.dutyDzd ? ` = ${c.dutyDzd.toLocaleString('fr-FR')} DA` : ''}, soit ${eur(c.duty)}${c.square ? ` au square (${c.square} DA)` : ''}\nTotal ≈ ${eur(c.total)}${c.totalDzd ? ` (${c.totalDzd.toLocaleString('fr-FR')} DA)` : ''}${WARN}`;
    }
    if (a === 'creer') { const r = await createOrder({ client_name: input['client'], client_phone: input['telephone'], client_email: input['email'], vehicle_brand: input['marque'], vehicle_model: input['modele'], vehicle_year: input['annee'], vehicle_fuel: input['carburant'], country_origin: input['pays'], budget: input['budget'] }); return `✅ Commande ${r.ref} créée. Suivi du client : ${SITE}/suivi-import/${r.ref}`; }
    const v = await importOverview();
    if (a === 'liste') {
      const l = v.orders.filter(o => !['DELIVERED', 'CANCELLED'].includes(o.status) || o.alerts.length);
      return l.length ? `🚢 ${v.totals.active} en cours · ${v.totals.sea} en transport ou douane · à encaisser ${eur(v.totals.due)} · marge prévue ${eur(v.totals.margin)}\n${l.map(o => `• ${carName(o)} · ${o.client} · ${STAGE_FR[o.status]}${o.alerts.length ? ` · ${o.alerts[0]!.level === 'bad' ? '🔴' : '🟠'} ${o.alerts[0]!.text}` : ''}`).join('\n')}` : 'Aucune importation en cours.';
    }
    const w = S(input['dossier']).toLowerCase().split(/\s+/).filter(x => x.length > 1);
    if (!w.length) return '❌ Quel dossier (client, voiture ou référence) ?';
    const hit = v.orders.filter(o => w.every(x => `${o.ref} ${o.client} ${carName(o)}`.toLowerCase().includes(x))), open = hit.filter(o => !['DELIVERED', 'CANCELLED'].includes(o.status)), pick = open.length ? open : hit;
    if (!pick.length) return `❌ Aucune importation pour « ${S(input['dossier'])} ».`;
    if (pick.length > 1) return `⚠️ Plusieurs dossiers, lequel ?\n${pick.slice(0, 6).map(o => `• ${carName(o)} · ${o.client} · ${o.ref}`).join('\n')}`;
    const o = pick[0]!;
    if (a === 'cout') await saveLine(o.id, { label: input['nom'], amount: input['montant'], cur: input['devise'], paid: input['paye'] === true, direct: input['client_paie'] === true });
    else if (a === 'paiement') await savePay(o.id, { amount: input['montant'], cur: input['devise'], d: input['date'], note: input['note'] });
    else if (a === 'papier') { const q = S(input['papier']).toLowerCase(), d = DOCS.find(x => x.k === q) ?? DOCS.find(x => x.label.toLowerCase().includes(q)); if (!q || !d) return `❌ Papier inconnu : ${DOCS.map(x => x.k).join(', ')}.`; await saveDoc(o.id, d.k, input['fait'] !== false); }
    else if (a === 'modifier') {
      const map: Record<string, string> = { prix_client: 'price', devise: 'priceCur', compagnie: 'company', conteneur: 'bl', depart: 'from', arrivee: 'to', date_depart: 'etd', date_arrivee: 'eta', transitaire: 'forwarder', tel_transitaire: 'forwarderTel', chassis: 'vin', mise_en_circulation: 'firstReg', regime: 'regime', resident: 'resident', pas_importe_3ans: 'first3y', note: 'note' };
      const b = Object.fromEntries(Object.entries(map).filter(([k]) => input[k] !== undefined).map(([k, f]) => [f, input[k]])); if (b['price'] === undefined) delete b['priceCur'];
      const pub = Object.fromEntries(([['carburant', 'vehicle_fuel'], ['annee', 'vehicle_year'], ['marque', 'vehicle_brand'], ['modele', 'vehicle_model'], ['pays', 'country_origin'], ['message_client', 'notes_client'], ['telephone', 'client_phone'], ['email', 'client_email']] as const).filter(([k]) => input[k] !== undefined).map(([k, f]) => [f, input[k]]));
      if (!Object.keys(b).length && !Object.keys(pub).length) return '❌ Rien à changer : dis-moi quoi.';
      if (Object.keys(b).length) await saveFields(o.id, b);
      await savePublic(o.id, pub);
    } else if (a !== 'fiche') return '❌ Action inconnue.';
    const n = (await importOverview()).orders.find(x => x.id === o.id)!;
    return `${a === 'fiche' ? '' : '✅ Noté.\n'}${fiche(n)}`;
  } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
}
