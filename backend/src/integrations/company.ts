// 06/12/2026 Kouider : « si plus tard je prends un numéro (NIF…) en Algérie et que j'en fais une vraie société, je dois tout avoir
// comme une vraie société : je rajoute le numéro et il se rajoute partout (site, devis, contrats…) ».
// UNE seule fiche société, rangée dans site_settings.content.company (le site la lit aussi) → brand-info (PDF), site, factures.
// Règles algériennes codées comme RÉGLAGES (statut, taux de TVA) et pas en dur : à valider avec un comptable.
import { supabase } from './supabase.js';
import { kvGet, kvSet } from './app-store.js';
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
  emailPro?: string;
  dateCreation?: string;  // YYYY-MM-DD
  updatedAt?: string;
}

export const STATUS_LABEL: Record<CompanyStatus, string> = {
  aucun: 'Pas encore de société', auto_entrepreneur: 'Auto-entrepreneur', personne_physique: 'Personne physique (commerçant)',
  eurl: 'EURL', sarl: 'SARL', snc: 'SNC', spa: 'SPA',
};
const FIELD_LABEL: Record<string, string> = {
  status: 'statut', raison: 'raison sociale', nomCommercial: 'nom commercial', gerant: 'gérant', capital: 'capital', siege: 'siège',
  rc: 'RC', nif: 'NIF', nis: 'NIS', ai: 'article d\'imposition', carteAE: 'carte auto-entrepreneur', tva: 'TVA', rib: 'RIB', banque: 'banque',
  emailPro: 'email pro', dateCreation: 'date de création',
};

let cache: { at: number; c: Company } | null = null;
export async function getCompany(): Promise<Company> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.c;
  const { data } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  const content = (data?.content ?? {}) as { company?: Company; rc?: string; nif?: string };
  // Anciennes cases RC / NIF de l'admin du site : reprises si la fiche est vide
  const c: Company = { status: 'aucun', ...(content.company ?? {}) };
  if (!c.rc && content.rc?.trim()) c.rc = content.rc.trim();
  if (!c.nif && content.nif?.trim()) c.nif = content.nif.trim();
  cache = { at: Date.now(), c };
  return c;
}

/** Une vraie société = au moins un NIF (ou une carte auto-entrepreneur) : factures, mentions légales, TVA/IFU s'activent. */
export const isRegistered = (c: Company) => !!(c.nif?.trim() || c.carteAE?.trim());
export const displayName = (c: Company) => (c.raison?.trim() || c.nomCommercial?.trim() || 'Fik Conciergerie');

/** Ligne légale imprimée en pied de page de TOUS les documents (vide tant qu'il n'y a rien). */
export function legalLine(c: Company): string {
  const forme = c.status !== 'aucun' && c.status !== 'personne_physique' ? STATUS_LABEL[c.status] : '';
  return [
    forme && !(c.raison ?? '').toUpperCase().includes(forme.toUpperCase()) ? forme : '',
    c.capital?.trim() && ['eurl', 'sarl', 'spa'].includes(c.status) ? `capital ${c.capital.trim()}` : '',
    c.rc?.trim() && `RC ${c.rc.trim()}`, c.nif?.trim() && `NIF ${c.nif.trim()}`, c.nis?.trim() && `NIS ${c.nis.trim()}`,
    c.ai?.trim() && `AI ${c.ai.trim()}`, c.carteAE?.trim() && `Carte AE ${c.carteAE.trim()}`,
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
  if (c.rib && digits(c.rib).length !== 20) w.push(`RIB : ${digits(c.rib).length} chiffres (un RIB algérien en a 20) — vérifie.`);
  if (c.status === 'auto_entrepreneur' && c.tva) w.push('Auto-entrepreneur : l\'IFU remplace la TVA → je mets la TVA à 0 sur les factures.');
  if (['eurl', 'sarl', 'spa'].includes(c.status) && !c.capital) w.push('Société : ajoute le capital (obligatoire sur les documents).');
  return w;
}

export async function setCompany(patch: Partial<Company>): Promise<{ company: Company; warnings: string[] }> {
  const { data } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  const content = { ...((data?.content ?? {}) as Record<string, unknown>) };
  const cur: Company = { status: 'aucun', ...((content['company'] ?? {}) as Partial<Company>) };
  const next: Company = { ...cur };
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in FIELD_LABEL)) continue;
    if (k === 'tva') { const n = Number(v); next.tva = (n === 9 || n === 19 ? n : 0) as 0 | 9 | 19; continue; }
    if (k === 'status') { if (v && String(v) in STATUS_LABEL) next.status = String(v) as CompanyStatus; continue; }
    const s = String(v ?? '').trim().slice(0, 200);
    (next as unknown as Record<string, unknown>)[k] = s || undefined;
  }
  if (next.status === 'auto_entrepreneur') next.tva = 0;
  next.updatedAt = new Date().toISOString();
  content['company'] = next;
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
export function companySteps(c: Company): Array<{ key: string; label: string; done: boolean; why: string }> {
  const ae = c.status === 'auto_entrepreneur';
  return [
    { key: 'statut', label: 'Choisir le statut (auto-entrepreneur, EURL, SARL…)', done: c.status !== 'aucun', why: 'Auto-entrepreneur = simple et IFU 0,5 % du CA, mais plafond 5 M DA/an et activités limitées. EURL/SARL = vraie société, sans plafond, comptabilité obligatoire.' },
    ae
      ? { key: 'carte', label: 'Carte auto-entrepreneur (ANAE)', done: !!c.carteAE, why: 'Inscription au registre national des auto-entrepreneurs.' }
      : { key: 'rc', label: 'Registre du commerce (CNRC)', done: !!c.rc, why: 'Obligatoire pour une société ou un commerçant.' },
    { key: 'nif', label: 'NIF — numéro d\'identification fiscale (impôts)', done: !!c.nif, why: 'Doit figurer sur tes factures.' },
    { key: 'nis', label: 'NIS — numéro statistique (ONS)', done: !!c.nis, why: 'Mention de la facture.' },
    ...(ae ? [] : [{ key: 'ai', label: 'Article d\'imposition', done: !!c.ai, why: 'Remis par l\'inspection des impôts.' }]),
    { key: 'banque', label: 'Compte bancaire pro + RIB', done: !!c.rib, why: 'Séparer l\'argent pro du perso ; le RIB s\'imprime sur les factures pour les virements.' },
    ...(['eurl', 'sarl', 'spa'].includes(c.status) ? [{ key: 'capital', label: 'Capital social', done: !!c.capital, why: 'Obligatoire sur les documents d\'une société.' }] : []),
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
  if (!isRegistered(c) && c.status === 'aucun') return 'SOCIÉTÉ : pas encore de société ni de NIF → jamais de numéro fiscal inventé ; documents = reçus. S\'il donne un numéro (NIF, NIS, RC, AI, RIB, carte auto-entrepreneur) → outil ma_societe action modifier : il se met partout tout seul.';
  return `SOCIÉTÉ : ${STATUS_LABEL[c.status]}${c.raison ? ` « ${c.raison} »` : ''} — ${legalLine(c) || 'numéros incomplets'}. ${taxMention(c)} Factures numérotées : outil ma_societe action facture.`;
}

// ── Outil Dzaryx « ma_societe » ─────────────────────────────────────────────────────────────────────
export const maSocieteTool = {
  name: 'ma_societe',
  description: "SA SOCIÉTÉ (fiche unique recopiée partout : site, devis, contrats, bons de réservation, factures). "
    + "'voir' = la fiche + ce qui manque ; 'modifier' + champs (status auto_entrepreneur|personne_physique|eurl|sarl|snc|spa|aucun, raison, nomCommercial, gerant, capital, siege, rc, nif, nis, ai, carteAE, tva 0|9|19, rib, banque, emailPro, dateCreation) : « mon NIF c'est 0016… », « j'ai fait une SARL au capital de 100 000 DA » ; "
    + "'etapes' = comment devenir une vraie société ; 'obligations' = déclarations, TVA/IFU ; 'facture' + client (nom ou id de réservation) [+ paiement, nif_client, adresse_client, nouvelle=true pour refaire] = facture (ou reçu sans NIF) envoyée en PDF sur Telegram ; 'factures' = liste ; 'plafond' = CA de l'année vs plafond auto-entrepreneur. "
    + "JAMAIS inventer un numéro : seulement ceux qu'il donne.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['voir', 'modifier', 'etapes', 'obligations', 'facture', 'factures', 'plafond'] },
      status: { type: 'string' }, raison: { type: 'string' }, nomCommercial: { type: 'string' }, gerant: { type: 'string' }, capital: { type: 'string' },
      siege: { type: 'string' }, rc: { type: 'string' }, nif: { type: 'string' }, nis: { type: 'string' }, ai: { type: 'string' }, carteAE: { type: 'string' },
      tva: { type: 'number' }, rib: { type: 'string' }, banque: { type: 'string' }, emailPro: { type: 'string' }, dateCreation: { type: 'string' },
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
    c.rib ? `RIB imprimé sur les factures : ${c.rib}` : '',
    `Étapes : ${steps.filter(s => s.done).length}/${steps.length} faites${steps.some(s => !s.done) ? ` — reste : ${steps.filter(s => !s.done).map(s => s.label).join(' ; ')}` : ''}.`,
    ...checkCompany(c).map(w => `⚠️ ${w}`),
  ].filter(Boolean).join('\n');
}

export async function maSociete(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'voir');
  const c = await getCompany();
  if (a === 'voir') return companyText(c);
  if (a === 'modifier') {
    const patch: Partial<Company> = {};
    for (const k of Object.keys(FIELD_LABEL)) if (input[k] !== undefined && input[k] !== null && input[k] !== '') (patch as Record<string, unknown>)[k] = input[k];
    if (!Object.keys(patch).length) return '❌ Rien à modifier : donne le champ (ex. nif, rc, nis, ai, rib, status, raison, capital).';
    const { company, warnings } = await setCompany(patch);
    const changed = Object.keys(patch).map(k => FIELD_LABEL[k]).join(', ');
    return `✅ ${changed} enregistré${Object.keys(patch).length > 1 ? 's' : ''}. C'est maintenant sur le site (pied de page, mentions légales), les devis, contrats, bons de réservation et factures.\n${await companyText(company)}${warnings.length ? '' : ''}`;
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
