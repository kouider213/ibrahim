// 06/12/2026 Kouider : « si plus tard je prends un numéro (NIF…) en Algérie et que j'en fais une vraie société, je dois tout avoir
// comme une vraie société : je rajoute le numéro et il se rajoute partout (site, devis, contrats…) ».
// UNE seule fiche société, rangée dans site_settings.content.company (le site la lit aussi) → brand-info (PDF), site, factures.
// Règles algériennes codées comme RÉGLAGES (statut, taux de TVA) et pas en dur : à valider avec un comptable.
import { supabase } from './supabase.js';
import { kvGet, kvGetStrict, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';

export type CompanyStatus = 'aucun' | 'auto_entrepreneur' | 'personne_physique' | 'eurl' | 'sarl' | 'snc' | 'spa';
export interface Company {
  status: CompanyStatus;
  raison?: string;        // raison sociale (ex. « SARL FIK CONCIERGERIE »)
  nomCommercial?: string; // enseigne (défaut « Fik Conciergerie »)
  gerant?: string;
  capital?: string;       // ex. « 100 000 DA »
  siege?: string;         // adresse du siège (défaut = adresse du site)
  rc?: string;            // registre du commerce (CNRC)
  nif?: string;           // numéro d'identification fiscale (DGI)
  nis?: string;           // numéro d'identification statistique (ONS)
  ai?: string;            // article d'imposition
  carteAE?: string;       // n° de carte auto-entrepreneur (ANAE)
  tva?: 0 | 9 | 19;       // taux appliqué sur les factures (0 = non assujetti / IFU)
  rib?: string;           // RIB pour les virements, imprimé sur les factures
  banque?: string;
  titulaire?: string;     // titulaire du compte (02/01/2027 : compte donné aux clients = ce compte, voir pay-account.ts)
  bic?: string;
  refVirement?: string;   // ce que le client écrit sur le virement ; « numero » = numéro de réservation
  numTva?: string;        // numéro de TVA de la société (le taux, c'est « tva »)
  emailPro?: string;
  dateCreation?: string;  // YYYY-MM-DD
  prep?: string[];        // 06/12 étapes de création cochées à la main (nom, notaire, siège…)
  updatedAt?: string;
}

export const STATUS_LABEL: Record<CompanyStatus, string> = {
  aucun: 'Pas encore de société', auto_entrepreneur: 'Auto-entrepreneur', personne_physique: 'Personne physique (commerçant)',
  eurl: 'EURL', sarl: 'SARL', snc: 'SNC', spa: 'SPA',
};
const FIELD_LABEL: Record<string, string> = {
  status: 'statut', raison: 'raison sociale', nomCommercial: 'nom commercial', gerant: 'gérant', capital: 'capital', siege: 'siège',
  rc: 'RC', nif: 'NIF', nis: 'NIS', ai: 'article d\'imposition', carteAE: 'carte auto-entrepreneur', tva: 'TVA', rib: 'compte bancaire', banque: 'banque', titulaire: 'titulaire du compte', bic: 'BIC', refVirement: 'référence du virement', numTva: 'numéro de TVA',
  emailPro: 'email pro', dateCreation: 'date de création', prep: 'étapes',
};

const BANK_KEYS = ['rib', 'banque', 'titulaire', 'bic', 'refVirement'] as const;   // jamais dans site_settings (lu par tous les visiteurs)
type Bank = Pick<Company, (typeof BANK_KEYS)[number]>;
async function bankInfo(): Promise<Bank> { const r = await kvGetStrict('company:bank'); return r ? JSON.parse(r) as Bank : {}; }

let cache: { at: number; c: Company } | null = null;
export async function getCompany(): Promise<Company> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.c;
  const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (error) { if (cache) return cache.c; throw new Error(error.message); }   // 26/12 : base muette ≠ « pas de société » (une facture sortait en reçu)
  const content = (data?.content ?? {}) as { company?: Company; rc?: string; nif?: string };
  // Anciennes cases RC / NIF de l'admin du site : reprises si la fiche est vide
  const c: Company = { status: 'aucun', ...(content.company ?? {}), ...(await bankInfo()) };
  if (!c.rc && content.rc?.trim()) c.rc = content.rc.trim();
  if (!c.nif && content.nif?.trim()) c.nif = content.nif.trim();
  cache = { at: Date.now(), c };
  return c;
}

/** Une vraie société = au moins un NIF (ou une carte auto-entrepreneur) : factures, mentions légales, TVA/IFU s'activent. */
export const isRegistered = (c: Company) => !!(c.nif?.trim() || c.carteAE?.trim() || c.numTva?.trim());
export const displayName = (c: Company) => (c.raison?.trim() || c.nomCommercial?.trim() || 'Fik Conciergerie');

/** Ligne légale imprimée en pied de page de TOUS les documents (vide tant qu'il n'y a rien). */
export function legalLine(c: Company): string {
  const forme = c.status !== 'aucun' && c.status !== 'personne_physique' ? STATUS_LABEL[c.status] : '';
  return [
    forme && !(c.raison ?? '').toUpperCase().includes(forme.toUpperCase()) ? forme : '',
    c.capital?.trim() && ['eurl', 'sarl', 'spa'].includes(c.status) ? `capital ${c.capital.trim()}` : '',
    c.rc?.trim() && `RC ${c.rc.trim()}`, c.nif?.trim() && `NIF ${c.nif.trim()}`, c.nis?.trim() && `NIS ${c.nis.trim()}`,
    c.ai?.trim() && `AI ${c.ai.trim()}`, c.carteAE?.trim() && `Carte AE ${c.carteAE.trim()}`, c.numTva?.trim() && `TVA ${c.numTva.trim()}`,
  ].filter(Boolean).join(' · ');
}

/** Mention fiscale à mettre sur une facture selon le statut. */
export function taxMention(c: Company): string {
  if (c.status === 'auto_entrepreneur') return 'Auto-entrepreneur — soumis à l\'IFU, TVA non facturée.';
  if (!c.tva) return isRegistered(c) ? 'TVA non applicable (régime déclaré par l\'entreprise).' : '';
  return `TVA ${c.tva} % incluse.`;
}

const digits = (s?: string) => (s ?? '').replace(/\D/g, '');
/** Contrôles simples (pas bloquants si le format officiel change) → avertissements lisibles. */
export function checkCompany(c: Company): string[] {
  const w: string[] = [];
  if (c.nif && digits(c.nif).length !== 15) w.push(`NIF : ${digits(c.nif).length} chiffres (un NIF algérien en a en général 15) — vérifie.`);
  if (c.nis && digits(c.nis).length !== 15) w.push(`NIS : ${digits(c.nis).length} chiffres (en général 15) — vérifie.`);
  if (c.rib && !c.titulaire) w.push('Compte bancaire : ajoute le nom du titulaire, le client en a besoin pour le virement.');
  if (c.rib && !/^[A-Z]{2}/.test(c.rib)) w.push('RIB algérien : vérifie avec ta banque que tes clients d\'Europe peuvent y faire un virement en euros.');
  if (c.status === 'auto_entrepreneur' && c.tva) w.push('Auto-entrepreneur : l\'IFU remplace la TVA → je mets la TVA à 0 sur les factures.');
  if (['eurl', 'sarl', 'spa'].includes(c.status) && !c.capital) w.push('Société : ajoute le capital (obligatoire sur les documents).');
  return w;
}

// ── 26/12 : coordonnées de FIK (les mêmes que le site : site_settings) — modifiables dans MA SOCIÉTÉ, une seule fois pour tout ──
export interface Contact { whatsapp: string; phone: string; email: string; address: string; maps_url: string; instagram: string; tiktok: string; facebook: string }
const CONTACT_KEYS = ['whatsapp', 'phone', 'email', 'address', 'maps_url', 'instagram', 'tiktok', 'facebook'] as const;
export const CONTACT_LABEL: Record<keyof Contact, string> = { whatsapp: 'WhatsApp', phone: 'téléphone algérien', email: 'email', address: 'adresse', maps_url: 'lien Google Maps', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' };
export async function getContact(): Promise<Contact> {
  const { data, error } = await supabase.from('site_settings').select(CONTACT_KEYS.join(', ')).eq('id', 1).single();
  if (error) throw new Error(error.message);
  return Object.fromEntries(CONTACT_KEYS.map(k => [k, String((data as unknown as Record<string, unknown>)[k] ?? '').trim()])) as unknown as Contact;
}
/** Vérifie et met en forme (rien n'est écrit si une valeur est fausse). */
export function cleanContact(b: Record<string, unknown>): Partial<Contact> {
  const out: Partial<Contact> = {};
  for (const k of CONTACT_KEYS) {
    if (!(k in b) || b[k] == null) continue;
    let v = String(b[k]).trim().slice(0, 300);
    if (k === 'whatsapp') { v = v.replace(/\D/g, '').replace(/^00/, ''); if (/^0[567]\d{8}$/.test(v)) v = `213${v.slice(1)}`; if (v.length < 10 || v.length > 15) throw new Error('WhatsApp : écris le numéro complet avec l\'indicatif (ex. +213 5…).'); }
    if (k === 'phone' && v) { const d = v.replace(/\D/g, ''); if (d.length < 8 || d.length > 15) throw new Error('Téléphone : numéro incomplet.'); }
    if (k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new Error('Email : adresse incorrecte.');
    if (k === 'address' && v.length < 8) throw new Error('Adresse trop courte.');
    if (['maps_url', 'instagram', 'tiktok', 'facebook'].includes(k) && v && !/^https?:\/\//i.test(v)) v = k === 'instagram' ? `https://www.instagram.com/${v.replace(/^@/, '')}` : k === 'tiktok' ? `https://www.tiktok.com/@${v.replace(/^@/, '')}` : `https://${v}`;
    out[k] = v;
  }
  return out;
}
/** Enregistre et fait suivre : site, emails du site, PDF, réponses aux clients, Dzaryx. */
export async function setContact(b: Record<string, unknown>): Promise<Contact> {
  const patch = cleanContact(b), cur = await getContact();
  for (const k of CONTACT_KEYS) if (patch[k] === cur[k]) delete patch[k];
  if (!Object.keys(patch).length) return cur;
  // nouvelle adresse sans nouveau lien : le plan suit (sinon le bouton « itinéraire » enverrait à l'ancienne)
  if (patch.address && patch.maps_url === undefined) patch.maps_url = `https://maps.google.com/maps?q=${encodeURIComponent(patch.address)}`;
  const { error } = await supabase.from('site_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1);
  if (error) throw new Error(error.message);
  if (patch.whatsapp && cur.whatsapp) await import('./wa-number.js').then(m => m.rememberOldWa(cur.whatsapp)).catch(() => {});
  if (patch.email && (await getCompany()).emailPro) await setCompany({ emailPro: '' });   // un seul email partout
  (await import('./brand-info.js')).clearBrandCache();
  await (await import('./rental-rules.js')).loadRules(true).catch(() => {});   // le numéro suit dans tous les textes
  await kvSet('nightguard:site', '', 60).catch(() => {});
  return getContact();
}

// ── 26/12 : plusieurs numéros sur le site, un par service (site_settings.content.phones, lu par le site : rien de privé dedans) ──
export const PHONE_SERVICES = { general: 'Général', location: 'Location', vente: 'Vente de voitures', import: 'Importation', immo: 'Immobilier', entreprise: 'Entreprises' } as const;
export type PhoneService = keyof typeof PHONE_SERVICES;
export interface ExtraPhone { id: string; label: string; number: string; wa: boolean; call: boolean; service: PhoneService }
export const MAX_PHONES = 8;
/** Numéro international sans +. « 0551… » et « 041… » = Algérie. */
export function cleanNumber(raw: unknown): string {
  let n = String(raw ?? '').replace(/[^\d+]/g, '').replace(/^\+|^00/, '');
  if (/^0[2-7]\d{7,8}$/.test(n)) n = `213${n.slice(1)}`;
  if (!/^[1-9]\d{8,14}$/.test(n)) throw new Error('Numéro incomplet : écris-le avec l\'indicatif du pays (+213…, +32…).');
  return n;
}
/** Vérifie toute la liste : rien n'est écrit si un numéro est faux ou en double. */
export function cleanPhones(list: unknown, main = ''): ExtraPhone[] {
  if (!Array.isArray(list)) throw new Error('Liste de numéros illisible.');
  if (list.length > MAX_PHONES) throw new Error(`${MAX_PHONES} numéros en plus au maximum.`);
  const seen = new Set([main.replace(/\D/g, '')]);
  return list.map((x, i) => {
    const p = (x ?? {}) as Partial<ExtraPhone>, number = cleanNumber(p.number);
    if (seen.has(number)) throw new Error(`+${number} est déjà affiché.`);
    seen.add(number);
    const wa = p.wa !== false, call = p.call === true;
    if (!wa && !call) throw new Error('Choisis au moins WhatsApp ou Appel.');
    return { id: String(p.id || `p${number.slice(-6)}${i}`).slice(0, 40), label: String(p.label ?? '').trim().slice(0, 40), number, wa, call, service: p.service && p.service in PHONE_SERVICES ? p.service : 'general' };
  });
}
export async function getPhones(): Promise<ExtraPhone[]> {
  const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (error) throw new Error(error.message);
  const l = (data?.content as { phones?: unknown } | null)?.phones;
  return Array.isArray(l) ? l as ExtraPhone[] : [];
}
/** Change la liste (même file d'attente que la fiche société : les deux écrivent dans la même case). */
export const setPhones = (change: (cur: ExtraPhone[]) => unknown[]): Promise<ExtraPhone[]> => {
  const f = async () => {
    const { data, error } = await supabase.from('site_settings').select('content, whatsapp').eq('id', 1).single();
    if (error) throw new Error(error.message);   // lecture ratée = on n'écrit rien
    const content = (data?.content ?? {}) as Record<string, unknown>;
    const next = cleanPhones(change(Array.isArray(content['phones']) ? content['phones'] as ExtraPhone[] : []), String(data?.whatsapp ?? ''));
    const w = await supabase.from('site_settings').update({ content: { ...content, phones: next } }).eq('id', 1);
    if (w.error) throw new Error(w.error.message);
    await (await import('./rental-rules.js')).loadRules(true).catch(() => {});   // isOwnWa : jamais pris pour un client
    return next;
  };
  const p = companyChain.then(f, f); companyChain = p.catch(() => {}); return p;
};
/** Une case de site_settings.content changée sans toucher aux autres (même file d'attente). Lecture ratée = rien n'est écrit. */
export const setContentKey = (key: string, change: (v: unknown) => unknown): Promise<unknown> => {
  const f = async () => {
    const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
    if (error) throw new Error(error.message);
    const content = (data?.content ?? {}) as Record<string, unknown>, next = change(content[key]);
    const w = await supabase.from('site_settings').update({ content: { ...content, [key]: next } }).eq('id', 1);
    if (w.error) throw new Error(w.error.message);
    return next;
  };
  const p = companyChain.then(f, f); companyChain = p.catch(() => {}); return p;
};
export const phonesText = (l: ExtraPhone[]): string => l.map(p => `• ${p.label || PHONE_SERVICES[p.service]} : +${p.number} (${[p.wa && 'WhatsApp', p.call && 'appel'].filter(Boolean).join(' + ')}, ${PHONE_SERVICES[p.service]})`).join('\n');

let companyChain: Promise<unknown> = Promise.resolve();
export const setCompany = (patch: Partial<Company>): Promise<{ company: Company; warnings: string[] }> => { const f = () => setCompany0(patch), p = companyChain.then(f, f); companyChain = p.catch(() => {}); return p; };
async function setCompany0(patch: Partial<Company>): Promise<{ company: Company; warnings: string[] }> {
  const { data, error: e0 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (e0) throw new Error(e0.message);   // 26/12 : lecture ratée = on n'écrit rien (sinon les autres réglages du site seraient effacés)
  const content = { ...((data?.content ?? {}) as Record<string, unknown>) };
  const cur: Company = { status: 'aucun', ...((content['company'] ?? {}) as Partial<Company>), ...(await bankInfo()) };
  const next: Company = { ...cur };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in FIELD_LABEL)) continue;
    if (k === 'tva') { const n = Number(v); next.tva = (n === 9 || n === 19 ? n : 0) as 0 | 9 | 19; continue; }
    if (k === 'prep') { next.prep = Array.isArray(v) ? [...new Set(v.map(String).filter(x => PREP_KEYS.has(x)))] : cur.prep; continue; }
    if (k === 'status') { if (v && String(v) in STATUS_LABEL) next.status = String(v) as CompanyStatus; continue; }
    const s = String(v ?? '').trim().slice(0, 200);
    (next as unknown as Record<string, unknown>)[k] = s || undefined;
  }
  if (next.status === 'auto_entrepreneur') next.tva = 0;
  if (next.rib && next.rib !== cur.rib) {
    const ok = (await import('./pay-account.js')).cleanRib(next.rib);
    if (!ok) throw new Error('Compte bancaire : ce numéro est faux ou incomplet (IBAN, ou RIB de 20 chiffres). Rien n\'est changé.');
    next.rib = ok;
  }
  // autre compte : l'ancien titulaire, l'ancien BIC et l'ancienne référence ne restent jamais collés au nouveau numéro
  if (cur.rib && next.rib !== cur.rib) for (const k of ['titulaire', 'bic', 'banque'] as const) if (!patch[k]) next[k] = undefined;
  if (next.rib !== cur.rib && !patch.refVirement) next.refVirement = undefined;   // « service rendu » = tant que son compte n'est pas là
  next.updatedAt = new Date().toISOString();
  // 18/12 : RIB et banque à part — site_settings est lu par tous les visiteurs du site
  const open: Company = { ...next }, bank = Object.fromEntries(BANK_KEYS.map(k => [k, next[k]]));
  for (const k of BANK_KEYS) delete open[k];
  if (BANK_KEYS.some(k => next[k] !== cur[k])) await kvSet('company:bank', JSON.stringify(bank));
  content['company'] = open;
  // Les cases RC / NIF de l'admin du site restent synchronisées (pied de page du site, mentions légales)
  content['rc'] = next.rc ?? ''; content['nif'] = next.nif ?? '';
  const { error } = await supabase.from('site_settings').update({ content }).eq('id', 1);
  if (error) throw new Error(error.message);
  cache = null;
  (await import('./brand-info.js')).clearBrandCache();
  return { company: next, warnings: checkCompany(next) };
}

// ── Montant en lettres (obligatoire sur une facture) ───────────────────────────────────────────────
const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
function below100(n: number): string {
  if (n <= 16) return U[n]!;
  if (n < 20) return `dix-${U[n - 10]}`;
  const t = Math.floor(n / 10), u = n % 10;
  const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  if (t === 7 || t === 9) return `${T[t]}${t === 7 && u === 1 ? '-et-' : '-'}${below100(10 + u)}`;
  if (u === 0) return t === 8 ? 'quatre-vingts' : T[t]!;
  if (u === 1 && t !== 8) return `${T[t]}-et-un`;
  return `${T[t]}-${U[u]}`;
}
function below1000(n: number): string {
  const c = Math.floor(n / 100), r = n % 100;
  const head = c === 0 ? '' : c === 1 ? 'cent' : `${U[c]} cent${r === 0 ? 's' : ''}`;
  return [head, r ? below100(r) : ''].filter(Boolean).join(' ') || 'zéro';
}
export function numberToFrench(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'zéro';
  const parts: string[] = [];
  const mds = Math.floor(n / 1e9), mns = Math.floor((n % 1e9) / 1e6), ks = Math.floor((n % 1e6) / 1000), r = n % 1000;
  if (mds) parts.push(`${below1000(mds)} milliard${mds > 1 ? 's' : ''}`);
  if (mns) parts.push(`${below1000(mns)} million${mns > 1 ? 's' : ''}`);
  if (ks) parts.push(ks === 1 ? 'mille' : `${below1000(ks).replace(/cents$/, 'cent').replace(/vingts$/, 'vingt')} mille`);
  if (r) parts.push(below1000(r));
  return parts.join(' ');
}
export function amountInWords(amount: number, currency: string): string {
  const cur = /eur|€/i.test(currency) ? ['euro', 'euros', 'centime'] : ['dinar algérien', 'dinars algériens', 'centime'];
  const whole = Math.floor(amount), cents = Math.round((amount - whole) * 100);
  const w = `${numberToFrench(whole)} ${whole > 1 ? cur[1] : cur[0]}`;
  const txt = cents ? `${w} et ${numberToFrench(cents)} ${cur[2]}${cents > 1 ? 's' : ''}` : w;
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

// ── Numérotation des factures : continue, sans trou, par année (FIK-2027-0001) ─────────────────────────
export interface InvoiceRec { no: string; bookingId: string; date: string; client: string; ttc: number; currency: string; url?: string; kind: 'facture' | 'recu' }
const SEQ_K = (y: string) => `company:invoice_seq:${y}`;
const LIST_K = 'company:invoices';
export async function invoiceList(): Promise<InvoiceRec[]> { try { return JSON.parse((await kvGet(LIST_K)) ?? '[]') as InvoiceRec[]; } catch { return []; } }
export async function nextInvoiceNo(kind: 'facture' | 'recu'): Promise<string> {
  const y = localNow().date.slice(0, 4);
  const k = kind === 'facture' ? SEQ_K(y) : `${SEQ_K(y)}:recu`;
  const n = (Number(await kvGet(k)) || 0) + 1;
  await kvSet(k, String(n));
  return `${kind === 'facture' ? 'FIK' : 'REC'}-${y}-${String(n).padStart(4, '0')}`;
}
/** 06/12 : devis numérotés comme une vraie société (DEV-AAAA-NNNN), compteur séparé des factures. */
export async function nextQuoteNo(): Promise<string> {
  const y = localNow().date.slice(0, 4);
  const k = `${SEQ_K(y)}:devis`;
  const n = (Number(await kvGet(k)) || 0) + 1;
  await kvSet(k, String(n));
  return `DEV-${y}-${String(n).padStart(4, '0')}`;
}
export async function recordInvoice(r: InvoiceRec): Promise<void> {
  const l = await invoiceList();
  l.push(r);
  await kvSet(LIST_K, JSON.stringify(l.slice(-2000)));
}

// ── Plafond auto-entrepreneur (5 M DA/an selon la loi 22-23 + LF 2024 ; réglable) ──────────────────────────
export const AE_CEILING_DA = 5_000_000;
export async function yearRevenueDA(year = Number(localNow().date.slice(0, 4))): Promise<number> {
  const { data } = await supabase.from('bookings').select('final_price,total_price,currency,status,start_date')
    .gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`);
  const rate = Number(await kvGet('perso:eur_da_rate').catch(() => null)) || 270;
  return Math.round((data ?? []).filter(b => !/annul|cancel|refus/i.test(String(b.status ?? '')))
    .reduce((t, b) => { const v = Number(b.final_price ?? b.total_price ?? 0); return t + (/dzd|da/i.test(String(b.currency ?? '')) ? v : v * rate); }, 0));
}

// ── « Devenir une vraie société » : étapes + obligations selon le statut (texte prudent, à valider) ───────────
export interface CompanyStep { key: string; label: string; done: boolean; why: string; manual: boolean; phase: 'avant' | 'creation' | 'apres' }
// Étapes cochées à la main (aucun numéro ne les prouve). Repères généraux — à valider avec notaire/comptable.
const PREP: Array<{ key: string; label: string; why: string; phase: CompanyStep['phase']; when?: (c: Company) => boolean }> = [
  { key: 'activite', phase: 'avant', label: 'Vérifier les activités réglementées', why: 'Location de véhicules, agent immobilier, vente de véhicules d\'occasion : chacune a son code d\'activité et peut demander une autorisation. Demande au CNRC/notaire avant les statuts.' },
  { key: 'comptable', phase: 'avant', label: 'Choisir un comptable à Oran', why: 'Il conseille le statut, le taux de TVA et fait les déclarations (G50, bilan).' },
  { key: 'nom', phase: 'avant', label: 'Réserver le nom (CNRC — Sidjilcom)', why: 'Attestation de dénomination : première pièce du dossier.', when: c => c.status !== 'auto_entrepreneur' },
  { key: 'siege', phase: 'avant', label: 'Siège en Algérie (bail au nom de la société)', why: 'Le local d\'Oran : contrat de location ou domiciliation, au nom de la future société.', when: c => c.status !== 'auto_entrepreneur' },
  { key: 'notaire', phase: 'creation', label: 'Statuts chez le notaire', why: 'Objet social (location, conciergerie, immobilier…), capital, gérant, siège.', when: c => ['aucun', 'eurl', 'sarl', 'snc', 'spa'].includes(c.status) },
  { key: 'depot', phase: 'creation', label: 'Dépôt du capital à la banque', why: 'Attestation de dépôt pour le dossier CNRC.', when: c => ['aucun', 'eurl', 'sarl', 'spa'].includes(c.status) },
  { key: 'casnos', phase: 'apres', label: 'Affiliation CASNOS du gérant', why: 'Sécurité sociale des non-salariés (CNAS si tu embauches).' },
  { key: 'assurance', phase: 'apres', label: 'Assurances au nom de la société', why: 'Véhicules loués et responsabilité civile pro : un client accidenté ne doit jamais tomber sur toi personnellement.' },
  { key: 'contrats', phase: 'apres', label: 'Contrats écrits avec les propriétaires', why: 'Les voitures des partenaires louées par la société : qui assure, qui paie quoi, ta commission.' },
  { key: 'belgique', phase: 'apres', label: 'Déclarer en Belgique (tant que tu y habites)', why: 'Compte bancaire algérien à la BNB + revenus dans ta déclaration : la convention Belgique–Algérie évite de payer deux fois. Demande à un conseiller fiscal belge.' },
];
const PREP_KEYS = new Set(PREP.map(p => p.key));

export function companySteps(c: Company): CompanyStep[] {
  const ae = c.status === 'auto_entrepreneur';
  const on = new Set(c.prep ?? []);
  const man = (phase: CompanyStep['phase']) => PREP.filter(p => p.phase === phase && (!p.when || p.when(c))).map(p => ({ key: p.key, label: p.label, why: p.why, phase, manual: true, done: on.has(p.key) }));
  const auto = (key: string, label: string, done: boolean, why: string): CompanyStep => ({ key, label, done, why, manual: false, phase: 'creation' });
  return [
    { ...auto('statut', 'Choisir le statut (auto-entrepreneur, EURL, SARL…)', c.status !== 'aucun', 'Auto-entrepreneur = simple et IFU 0,5 % du CA, mais plafond 5 M DA/an et activités limitées. EURL = vraie société à toi seul, sans plafond, comptabilité obligatoire.'), phase: 'avant' },
    ...man('avant'),
    ...man('creation'),
    ae ? auto('carte', 'Carte auto-entrepreneur (ANAE)', !!c.carteAE, 'Inscription au registre national des auto-entrepreneurs.')
       : auto('rc', 'Registre du commerce (CNRC)', !!c.rc, 'Obligatoire pour une société ou un commerçant.'),
    auto('nif', 'NIF — numéro d\'identification fiscale (impôts)', !!c.nif, 'Doit figurer sur tes factures.'),
    auto('nis', 'NIS — numéro statistique (ONS)', !!c.nis, 'Mention de la facture.'),
    ...(ae ? [] : [auto('ai', 'Article d\'imposition', !!c.ai, 'Remis par l\'inspection des impôts.')]),
    ...(['eurl', 'sarl', 'spa'].includes(c.status) ? [auto('capital', 'Capital social', !!c.capital, 'Obligatoire sur les documents d\'une société.')] : []),
    { ...auto('banque', 'Compte bancaire pro + RIB', !!c.rib, 'Séparer l\'argent pro du perso ; le RIB s\'imprime sur les factures pour les virements.'), phase: 'apres' },
    ...man('apres'),
  ];
}
export function companyObligations(c: Company): string[] {
  if (c.status === 'aucun') return ['Tant que tu n\'as pas de numéro, je fais des REÇUS (pas des factures) et aucun numéro fiscal n\'apparaît nulle part.'];
  if (c.status === 'auto_entrepreneur') return [
    'IFU 0,5 % du chiffre d\'affaires (pas des bénéfices) — déclaration et paiement selon le calendrier des impôts.',
    `Plafond ${AE_CEILING_DA.toLocaleString('fr-FR')} DA de CA par an : je te préviens à 80 %.`,
    'Cotisation sécurité sociale des non-salariés (CASNOS).',
    'Garder une trace de chaque recette (je numérote tes factures automatiquement).',
  ];
  return [
    'Déclaration fiscale mensuelle (G50) avant le 20 de chaque mois — ton comptable te dira si tu es au mensuel ou au trimestriel.',
    c.tva ? `TVA ${c.tva} % sur tes factures (à reverser chaque mois).` : 'Vérifie avec ton comptable le taux de TVA de ta location (19 % normal, 9 % pour certains services touristiques jusqu\'à fin 2027).',
    'Comptabilité tenue + bilan annuel (comptable agréé conseillé).',
    'Cotisation CASNOS du gérant ; CNAS si tu embauches.',
    'Factures numérotées sans trou et conservées 10 ans (je les archive).',
  ];
}

/** Ce que le cerveau sait de la société (dossier). */
export async function companyFacts(): Promise<string> {
  const c = await getCompany().catch(() => null);
  if (!c) return '';
  const notaire = ' Création : forme conseillée EURL s\'il est seul, SARL avec un associé ; SEL = NON (réservée aux professions libérales : avocats, médecins). Dossier pour le notaire = outil ma_societe action dossier_notaire (PDF sur Telegram) ; « enlève/ajoute/remets … dans le dossier » = même action avec retirer/ajouter/annuler, puis le nouveau PDF part tout seul.';
  if (!isRegistered(c) && c.status === 'aucun') return 'SOCIÉTÉ : pas encore de société ni de NIF → jamais de numéro fiscal inventé ; documents = reçus. S\'il donne un numéro (NIF, NIS, RC, AI, RIB, carte auto-entrepreneur) → outil ma_societe action modifier : il se met partout tout seul.' + notaire;
  return `SOCIÉTÉ : ${STATUS_LABEL[c.status]}${c.raison ? ` « ${c.raison} »` : ''} — ${legalLine(c) || 'numéros incomplets'}. ${taxMention(c)} Factures numérotées : outil ma_societe action facture.`;
}

// ── Outil Dzaryx « ma_societe » ─────────────────────────────────────────────────────────────────────
export const maSocieteTool = {
  name: 'ma_societe',
  description: "SA SOCIÉTÉ (fiche unique recopiée partout : site, devis, contrats, bons de réservation, factures). "
    + "'voir' = la fiche + ce qui manque ; 'modifier' + champs (status auto_entrepreneur|personne_physique|eurl|sarl|snc|spa|aucun, raison, nomCommercial, gerant, capital, siege, rc, nif, nis, ai, carteAE, tva 0|9|19 (le TAUX), numTva (le NUMÉRO de TVA), rib (IBAN ou RIB) + titulaire + bic + banque, refVirement, whatsapp, telephone (numéro algérien), email, adresse (agence), instagram, tiktok, facebook, dateCreation) — « vide » efface un champ — : « mon NIF c'est 0016… », « j'ai fait une SARL au capital de 100 000 DA » ; "
    + "'etapes' = comment devenir une vraie société ; 'cocher'/'decocher' + etape = étape faite à la main (« j'ai réservé le nom », « le notaire c'est fait ») ; 'obligations' = déclarations, TVA/IFU ; 'facture' + client (nom ou id de réservation) [+ paiement, nif_client, adresse_client, nouvelle=true pour refaire] = facture (ou reçu sans NIF) envoyée en PDF sur Telegram ; 'factures' = liste ; 'plafond' = CA de l'année vs plafond auto-entrepreneur ; 'dossier_notaire' = dossier PDF pro pour le notaire (activités, fonctionnement, travail avec les propriétaires, forme EURL/SARL — SEL = non, objet social, questions, documents, étapes) envoyé sur Telegram ; « dossier/document pour le notaire », « présenter FIK au notaire », « refais-le ». Options : associe (prénom → SARL) ; retirer (« enlève X du dossier » : mots ou phrase, plusieurs séparés par ; — toute puce/phrase/partie qui les contient disparaît) ; ajouter + partie (« ajoute … dans la partie … ») ; annuler (« remets X ») ; reset=true (toutes les modifs effacées) ; voir_modifs=true. Les modifs sont GARDÉES pour les prochaines versions. Déjà voulu par Kouider (08/12) : pas de prénoms de partenaires, pas de chiffres, pas d'adresse tant qu'il n'a pas de local ; FIK travaille avec des propriétaires pour le moment et compte le devenir ; adresse = siège de la fiche (modifier siege). "
    + "PLUSIEURS NUMÉROS sur le site : 'numeros' = la liste ; 'ajouter_numero' + numero [+ nom_numero, service, appel, sans_whatsapp] = un numéro EN PLUS (le principal ne change pas ; pour le CHANGER = modifier whatsapp) ; 'enlever_numero' + numero. "
    + "COMPTE BANCAIRE donné aux clients pour l'acompte ET imprimé sur les factures : « voici mon nouveau compte », « change le compte bancaire » = modifier avec rib, titulaire, bic, banque (tout ce qu'il donne, chiffres exacts) ; « rib » vide = retour au compte provisoire. RÉFÉRENCE que le client écrit sur le virement : refVirement (texte exact, ou « numero » = numéro de réservation). 'compte' = lire le compte et la référence donnés aujourd'hui. "
    + "JAMAIS inventer un numéro : seulement ceux qu'il donne.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['voir', 'modifier', 'compte', 'etapes', 'cocher', 'decocher', 'obligations', 'facture', 'factures', 'plafond', 'dossier_notaire', 'numeros', 'ajouter_numero', 'enlever_numero'] },
      numero: { type: 'string', description: 'ajouter_numero / enlever_numero : le numéro en plus' }, nom_numero: { type: 'string', description: 'nom affiché sur le site (ex. « Importation »)' }, service: { type: 'string', enum: Object.keys(PHONE_SERVICES), description: 'pages du site qui ouvrent ce WhatsApp' }, appel: { type: 'boolean', description: 'on peut aussi appeler' }, sans_whatsapp: { type: 'boolean' },
      etape: { type: 'string', description: 'cocher/decocher : activite|comptable|nom|siege|notaire|depot|casnos|assurance|contrats|belgique' },
      status: { type: 'string' }, raison: { type: 'string' }, nomCommercial: { type: 'string' }, gerant: { type: 'string' }, capital: { type: 'string' },
      siege: { type: 'string' }, rc: { type: 'string' }, nif: { type: 'string' }, nis: { type: 'string' }, ai: { type: 'string' }, carteAE: { type: 'string' },
      tva: { type: 'number' }, rib: { type: 'string' }, banque: { type: 'string' }, titulaire: { type: 'string' }, bic: { type: 'string' }, refVirement: { type: 'string', description: 'référence que le client écrit sur le virement' }, numTva: { type: 'string', description: 'numéro de TVA' }, emailPro: { type: 'string' }, dateCreation: { type: 'string' },
      whatsapp: { type: 'string' }, telephone: { type: 'string' }, email: { type: 'string' }, adresse: { type: 'string' }, instagram: { type: 'string' }, tiktok: { type: 'string' }, facebook: { type: 'string' },
      associe: { type: 'string', description: 'dossier_notaire : prénom de l\'associé (SARL) ; vide = seul (EURL)' },
      retirer: { type: 'string', description: 'dossier_notaire : mots/phrases à enlever, séparés par ;' }, ajouter: { type: 'string', description: 'dossier_notaire : texte à ajouter' }, partie: { type: 'string', description: 'dossier_notaire : partie où ajouter (ex. activités, propriétaires, questions)' }, annuler: { type: 'string', description: 'dossier_notaire : modif à défaire (mots)' }, reset: { type: 'boolean' }, voir_modifs: { type: 'boolean' },
      client: { type: 'string' }, paiement: { type: 'string' }, nif_client: { type: 'string' }, adresse_client: { type: 'string' }, nouvelle: { type: 'boolean' },
    },
    required: ['action'],
  },
};

export async function companyText(c: Company): Promise<string> {
  const steps = companySteps(c);
  return [
    `🏢 ${STATUS_LABEL[c.status]}${c.raison ? ` — ${c.raison}` : ''}`,
    legalLine(c) ? `Sur tous tes documents : ${legalLine(c)}` : 'Aucun numéro légal pour l\'instant → rien n\'apparaît sur le site ni les documents, et je fais des REÇUS (pas des factures).',
    taxMention(c) ? `Factures : ${taxMention(c)}` : '',
    c.rib ? `Compte donné aux clients et imprimé sur les factures : ${c.rib}${c.titulaire ? ` (${c.titulaire})` : ''}` : '',
    `Étapes : ${steps.filter(s => s.done).length}/${steps.length} faites${steps.some(s => !s.done) ? ` — reste : ${steps.filter(s => !s.done).map(s => s.label).join(' ; ')}` : ''}.`,
    ...checkCompany(c).map(w => `⚠️ ${w}`),
  ].filter(Boolean).join('\n');
}

/** Ce que les clients reçoivent aujourd'hui, mot pour mot. */
export async function accountNow(): Promise<string> {
  const P = await import('./pay-account.js'), p = await P.payAccount(), c = await getCompany();
  return p ? `🏦 Compte donné aux clients (${p.own ? 'compte de ta société, aussi sur les factures' : 'compte provisoire, pas sur les factures'}) :\n${p.text}\nRéférence demandée au client : ${P.refText(c)}` : '❓ Aucun compte bancaire enregistré.';
}

export async function maSociete(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'voir');
  const c = await getCompany();
  if ((a === 'compte' || BANK_KEYS.some(k => input[k])) && (await import('../auth/associate.js')).inAssociateContext()) return '❌ Réservé à Kouider.';
  if (a === 'compte') return accountNow();
  if (a === 'voir') { const l = await getPhones(); return `${await companyText(c)}${l.length ? `\nNuméros en plus sur le site :\n${phonesText(l)}` : ''}`; }
  if (/numero/.test(a)) {
    const LIM = '\nJe ne lis que le WhatsApp principal : les messages reçus sur ces autres numéros arrivent seulement sur leur téléphone.';
    if (a === 'numeros') { const l = await getPhones(); return l.length ? `📞 En plus du WhatsApp principal :\n${phonesText(l)}${LIM}` : 'Aucun numéro en plus : le site montre seulement le WhatsApp principal.'; }
    try {
      const n = cleanNumber(input['numero']);
      if (a === 'enlever_numero') {
        if (!(await getPhones()).some(p => p.number === n)) return `❌ +${n} n'est pas dans les numéros en plus.`;
        const l = await setPhones(cur => cur.filter(p => p.number !== n)); return `✅ +${n} enlevé du site. ${l.length ? `Il reste :\n${phonesText(l)}` : 'Il ne reste que le WhatsApp principal.'}`;
      }
      const l = await setPhones(cur => {
        const old = cur.find(p => p.number === n), one = { ...old, number: n, label: input['nom_numero'] ?? old?.label ?? '', service: input['service'] ?? old?.service ?? 'general', wa: input['sans_whatsapp'] === undefined ? old?.wa ?? true : input['sans_whatsapp'] !== true, call: input['appel'] ?? (old?.call ?? input['sans_whatsapp'] === true) };
        return old ? cur.map(p => (p === old ? one : p)) : [...cur, one];
      });
      return `✅ Sur le site d'ici quelques minutes :\n${phonesText(l)}${LIM}`;
    } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
  }
  if (a === 'dossier_notaire') {
    const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : undefined);
    return (await import('./notaire-dossier.js')).sendNotaireDossier({ associe: str('associe'), retirer: str('retirer'), ajouter: str('ajouter'), partie: str('partie'), annuler: str('annuler'), reset: input['reset'] === true, modifs: input['voir_modifs'] === true });
  }
  if (a === 'modifier') {
    const patch: Partial<Company> = {};
    for (const k of Object.keys(FIELD_LABEL)) if (input[k] !== undefined && input[k] !== null && input[k] !== '' && k !== 'emailPro') (patch as Record<string, unknown>)[k] = /^(vide|efface|supprime|aucun numéro)$/i.test(String(input[k])) ? '' : input[k];
    const ct = Object.fromEntries(([['whatsapp', 'whatsapp'], ['telephone', 'phone'], ['email', 'email'], ['emailPro', 'email'], ['adresse', 'address'], ['instagram', 'instagram'], ['tiktok', 'tiktok'], ['facebook', 'facebook']] as const).filter(([k]) => input[k]).map(([k, c2]) => [c2, /^(vide|efface|supprime)$/i.test(String(input[k])) ? '' : input[k]])) as Partial<Contact>;
    let ctTxt = '';
    if (Object.keys(ct).length) { try { const n = await setContact(ct); ctTxt = `✅ ${Object.keys(ct).map(k => `${CONTACT_LABEL[k as keyof Contact]} : ${n[k as keyof Contact] || 'effacé'}`).join(' · ')}. Changé sur le site, les documents et dans mes réponses aux clients.${ct['whatsapp'] ? ' ⚠️ RESTE À FAIRE : relier ce nouveau numéro au PC cloud, sinon je ne vois pas les messages qu\'il reçoit → propose-le tout de suite (whatsapp_web connect). À changer par Kouider lui-même : bio TikTok, Instagram, Facebook, fiche Google.' : ''}`; } catch (e) { return `❌ ${e instanceof Error ? e.message : e}`; } }
    if (ctTxt && !Object.keys(patch).length) return ctTxt;
    if (!Object.keys(patch).length) return '❌ Rien à modifier : donne le champ (ex. nif, rc, nis, ai, rib, status, raison, capital).';
    let company: Company, warnings: string[];
    try { ({ company, warnings } = await setCompany(patch)); } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
    const bankOnly = Object.keys(patch).every(k => (BANK_KEYS as readonly string[]).includes(k));
    if (bankOnly) return `${ctTxt ? `${ctTxt}\n` : ''}✅ C'est changé partout : messages de RIB aux clients, photo du compte${company.rib ? ', factures' : ''}.\n${await accountNow()}${warnings.filter(w => /compte|RIB/i.test(w)).map(w => `\n⚠️ ${w}`).join('')}\nRelis chaque chiffre. Les messages déjà envoyés ne changent pas.`;
    const changed = Object.keys(patch).map(k => FIELD_LABEL[k]).join(', ');
    return `${ctTxt ? `${ctTxt}\n` : ''}✅ ${changed} enregistré${Object.keys(patch).length > 1 ? 's' : ''}. C'est maintenant sur le site (pied de page, mentions légales), les devis, contrats, bons de réservation et factures.\n${await companyText(company)}${warnings.length ? '' : ''}`;
  }
  if (a === 'cocher' || a === 'decocher') {
    const k = String(input['etape'] ?? '').trim();
    if (!PREP_KEYS.has(k)) return `Étape inconnue. Possibles : ${[...PREP_KEYS].join(', ')}.`;
    const set = new Set(c.prep ?? []); if (a === 'cocher') set.add(k); else set.delete(k);
    const r = await setCompany({ prep: [...set] });
    const st = companySteps(r.company);
    return `${a === 'cocher' ? '✅' : '⬜'} ${PREP.find(p => p.key === k)!.label}. Étapes : ${st.filter(x => x.done).length}/${st.length}.`;
  }
  if (a === 'etapes') return companySteps(c).map(s => `${s.done ? '✅' : '⬜'} ${s.label} — ${s.why}`).join('\n') + '\n(À valider avec un comptable : les règles peuvent changer avec la loi de finances.)';
  if (a === 'obligations') return `📋 ${STATUS_LABEL[c.status]} :\n${companyObligations(c).map(x => `• ${x}`).join('\n')}\n(Repères généraux, à valider avec ton comptable.)`;
  if (a === 'plafond') {
    const ca = await yearRevenueDA();
    const pct = Math.round((ca / AE_CEILING_DA) * 100);
    return `📈 CA ${new Date().getFullYear()} enregistré : ${ca.toLocaleString('fr-FR')} DA (≈, réservations non annulées). Plafond auto-entrepreneur : ${AE_CEILING_DA.toLocaleString('fr-FR')} DA → ${pct} %.${c.status === 'auto_entrepreneur' ? '' : ' (Utile seulement si tu choisis le statut auto-entrepreneur.)'}`;
  }
  if (a === 'factures') {
    const l = (await invoiceList()).slice(-15).reverse();
    return l.length ? `🧾 Dernières pièces :\n${l.map(r => `• ${r.no} — ${r.date} — ${r.client} — ${r.ttc} ${/eur/i.test(r.currency) ? '€' : 'DA'}${r.url ? ` — ${r.url}` : ''}`).join('\n')}` : 'Aucune facture ni reçu fait pour l\'instant.';
  }
  if (a === 'facture') {
    const q = String(input['client'] ?? '').trim();
    if (!q) return '❌ Pour quel client (nom ou réservation) ?';
    const inv = await import('./invoice.js');
    const bk = await inv.findBookingFor(q);
    if (!bk) return `❌ Aucune réservation trouvée pour « ${q} ».`;
    const r = await inv.makeInvoice({ bookingId: bk.id, payment: input['paiement'] as string | undefined, clientNif: input['nif_client'] as string | undefined, clientAddress: input['adresse_client'] as string | undefined, force: input['nouvelle'] === true });
    const label = r.rec.kind === 'facture' ? 'Facture' : 'Reçu (pas de NIF → ce n\'est pas une facture)';
    if (r.buffer) {
      const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
      await queueTelegramFile(r.buffer.toString('base64'), `${r.rec.no}.pdf`, `🧾 ${label} ${r.rec.no} — ${r.rec.client}`).catch(() => {});
    }
    return r.existing
      ? `ℹ️ ${bk.client_name} a déjà sa pièce ${r.rec.no} du ${r.rec.date}${r.rec.url ? ` : ${r.rec.url}` : ''}. (Une seule par réservation pour garder la numérotation sans trou ; « nouvelle=true » seulement si elle est fausse.)`
      : `✅ ${label} ${r.rec.no} — ${r.rec.client} — ${r.rec.ttc} ${/eur/i.test(r.rec.currency) ? '€' : 'DA'} : envoyée sur Telegram${r.rec.url ? ` (${r.rec.url})` : ''}.`;
  }
  return '❌ action inconnue.';
}

/** Job quotidien : plafond auto-entrepreneur (80 % / 100 %) — une seule alerte par palier et par an. */
export async function jobCompanyWatch(): Promise<string> {
  const c = await getCompany();
  if (c.status !== 'auto_entrepreneur') return 'pas AE';
  const y = localNow().date.slice(0, 4);
  const pct = (await yearRevenueDA()) / AE_CEILING_DA;
  const step = pct >= 1 ? '100' : pct >= 0.8 ? '80' : '';
  if (!step) return `${Math.round(pct * 100)} %`;
  const k = `company:ae_alert:${y}:${step}`;
  if (await kvGet(k)) return 'déjà prévenu';
  await kvSet(k, '1');
  const { tg } = await import('./ai-util.js');
  await tg(step === '100'
    ? `⚠️ Plafond auto-entrepreneur atteint (${AE_CEILING_DA.toLocaleString('fr-FR')} DA de CA en ${y}). Parle à un comptable : au-delà, il faut passer en société (EURL/SARL) ou au registre du commerce.`
    : `📈 Tu es à 80 % du plafond auto-entrepreneur pour ${y}. Prépare le passage en EURL/SARL avec un comptable si ça continue.`);
  return `alerte ${step}`;
}
