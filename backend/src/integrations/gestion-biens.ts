// GESTION DE BIENS (04/12/2026, Kouider) : FIK gère l'appartement / la maison d'un PROPRIÉTAIRE (location aux voyageurs,
// surtout la diaspora). 1re demande réelle : un propriétaire d'Oran Est avec plusieurs appartements neufs — Kouider
// ne savait pas quel prix proposer → grille décidée le 04/12 : 20 % des loyers encaissés, rien si rien n'est loué.
//  - grille modifiable (app_kv « gestion:grille »), connue de tous les cerveaux (conditions_fik, brouillons WhatsApp, gardien de nuit)
//  - simulateur : ce que le propriétaire gagne par mois / an, ce que FIK touche (argument de vente chiffré)
//  - message prêt (FR / darija latin / arabe) + suivi des propriétaires intéressés (app_kv « gestion:prospects »)
// Aucun nom ni numéro réel dans ce fichier (dépôt public).
import { kvGet, kvGetStrict, kvSet } from './app-store.js';

export interface Grille {
  pct: number;              // commission courte durée, % des loyers encaissés
  pctMulti: number;         // commission à partir de multiFrom biens
  multiFrom: number;
  rienSiVide: boolean;      // pas loué = rien à payer
  menage: string;           // qui paie le ménage
  longueRecherche: string;  // location à l'année : recherche du locataire
  longueGestion: string;    // location à l'année : gestion mensuelle
  inclus: string[];
  meuble: string;           // bien vide
  note: string;
}

export const DEFAULT_GRILLE: Grille = {
  pct: 20, pctMulti: 18, multiFrom: 3, rienSiVide: true,
  menage: 'payé par le voyageur (frais de ménage ajoutés à chaque séjour)',
  longueRecherche: '1 mois de loyer, une seule fois, quand le locataire signe',
  longueGestion: 'sur devis (Kouider en parle avec le propriétaire)',
  inclus: [
    'annonce + photos du bien, mise en avant auprès de nos clients et sur fikconciergerie.com',
    'réponses aux voyageurs et réservations',
    'accueil des voyageurs et remise des clés',
    'ménage et linge entre deux séjours',
    'suivi du bien et petits soucis gérés sur place',
    'relevé chaque mois : séjours, loyers encaissés, commission',
  ],
  meuble: 'bien vide ou jamais habité : il faut le meubler pour la location courte durée ; on peut le conseiller (devis à part)',
  note: '',
};

const KEY = 'gestion:grille', PKEY = 'gestion:prospects';

export async function grille(): Promise<Grille> {
  try { return { ...DEFAULT_GRILLE, ...(JSON.parse((await kvGet(KEY)) ?? '{}') as Partial<Grille>) }; } catch { return { ...DEFAULT_GRILLE }; }
}
export async function saveGrille(patch: Partial<Grille>): Promise<Grille> {
  const g: Grille = { ...DEFAULT_GRILLE, ...(JSON.parse((await kvGetStrict(KEY)) ?? '{}') as Partial<Grille>), ...patch };
  g.pct = clampPct(g.pct, DEFAULT_GRILLE.pct); g.pctMulti = clampPct(g.pctMulti, g.pct); g.multiFrom = Math.max(2, Math.round(Number(g.multiFrom) || 3));
  g.inclus = (g.inclus ?? []).map(s => String(s).trim()).filter(Boolean).slice(0, 15);
  await kvSet(KEY, JSON.stringify(g));
  return g;
}
const clampPct = (n: unknown, d: number) => { const v = Number(n); return Number.isFinite(v) && v > 0 && v < 60 ? Math.round(v * 10) / 10 : d; };

/** Commission appliquée pour n biens. */
export const pctFor = (g: Grille, biens: number) => (biens >= g.multiFrom ? g.pctMulti : g.pct);

/** Texte de la grille pour les cerveaux (seuls tarifs à donner à un propriétaire). */
export async function grilleText(): Promise<string> {
  const g = await grille();
  return [`GRILLE GESTION DE BIENS FIK (propriétaires qui nous confient leur appartement / maison — décidée par Kouider) :`,
    `- Location courte durée (voyageurs, diaspora) : ${g.pct} % des loyers encaissés${g.rienSiVide ? ' ; si le bien n\'est pas loué, le propriétaire ne paie RIEN' : ''}.`,
    `- À partir de ${g.multiFrom} biens confiés : ${g.pctMulti} % sur chacun.`,
    `- Ménage : ${g.menage}.`,
    `- Compris : ${g.inclus.join(' ; ')}.`,
    `- Location à l'année : recherche du locataire = ${g.longueRecherche} ; gestion mensuelle : ${g.longueGestion}.`,
    `- ${g.meuble[0].toUpperCase()}${g.meuble.slice(1)}.`,
    ...(g.note ? [`- ${g.note}`] : []),
    `Rien d'autre (pas de contrat d'exclusivité, de garantie de loyer ni de revenu promis) : ce qui n'est pas dans cette grille, « Kouider vous en parle directement ».`].join('\n');
}

// 08/12 Kouider : le paragraphe « laissez-nous terminer décembre » est SUPPRIMÉ (il ne le voulait qu'une fois, c'est fait).
// Seul reste un garde-fou : si un cerveau le réécrit de lui-même, il est retiré du brouillon.
// 10/12 : seulement la formule « (laissez-nous) terminer décembre » — « fin de décembre » / « après décembre » sont des phrases normales de client
const REPORT_RE = /terminer (?:le mois de )?d[ée]cembre|nkemm?lou chhar|إنهاء شهر ديسمبر/i;
export const hasReportParagraph = (t: string) => REPORT_RE.test(t);
/** Retire d'un brouillon tout paragraphe « terminer décembre » (vide si c'était tout le message → inchangé). */
export function stripReport(text: string): string {
  if (!hasReportParagraph(text)) return text;
  const kept = text.split(/\n{2,}/).filter(p => !hasReportParagraph(p)).join('\n\n').trim();
  return kept || text;
}

// ── Simulateur ─────────────────────────────────────────────────────────────────────────────────────────────
export interface SimIn { biens?: number; prixNuit?: number; occupation?: number; devise?: 'DZD' | 'EUR' }
export interface SimOut { biens: number; prixNuit: number; occupation: number; devise: 'DZD' | 'EUR'; pct: number; nuitsMois: number;
  loyerMois: number; commissionMois: number; proprioMois: number; proprioAn: number; commissionAn: number; parBienMois: number }

export async function simuler(i: SimIn): Promise<SimOut> {
  const g = await grille();
  const biens = Math.max(1, Math.min(50, Math.round(Number(i.biens) || 1)));
  const devise = i.devise === 'EUR' ? 'EUR' : 'DZD';
  const prixNuit = Math.max(0, Number(i.prixNuit) || (devise === 'EUR' ? 45 : 8000));
  const occupation = Math.max(0, Math.min(100, Number(i.occupation) || 50));
  const pct = pctFor(g, biens);
  const nuitsMois = Math.round(30 * occupation / 100 * 10) / 10;
  const loyerMois = Math.round(prixNuit * nuitsMois * biens);
  const commissionMois = Math.round(loyerMois * pct / 100);
  const proprioMois = loyerMois - commissionMois;
  return { biens, prixNuit, occupation, devise, pct, nuitsMois, loyerMois, commissionMois, proprioMois,
    proprioAn: proprioMois * 12, commissionAn: commissionMois * 12, parBienMois: Math.round(proprioMois / biens) };
}
const fmt = (n: number, d: 'DZD' | 'EUR') => `${Math.round(n).toLocaleString('fr-FR').replace(/ /g, ' ')} ${d === 'EUR' ? '€' : 'DA'}`;

export function simText(s: SimOut): string {
  return `${s.biens} bien${s.biens > 1 ? 's' : ''} à ${fmt(s.prixNuit, s.devise)}/nuit, rempli${s.biens > 1 ? 's' : ''} à ${s.occupation} % (≈ ${s.nuitsMois} nuits/mois) :\n`
    + `• loyers encaissés ≈ ${fmt(s.loyerMois, s.devise)}/mois\n• commission FIK ${s.pct} % ≈ ${fmt(s.commissionMois, s.devise)}/mois (${fmt(s.commissionAn, s.devise)}/an)\n`
    + `• pour le propriétaire ≈ ${fmt(s.proprioMois, s.devise)}/mois (${fmt(s.proprioAn, s.devise)}/an), soit ${fmt(s.parBienMois, s.devise)} par bien\n`
    + `(estimation : le remplissage réel dépend de la saison — fort en été et aux fêtes avec la diaspora, plus calme en hiver)`;
}

// ── Message prêt pour le propriétaire ───────────────────────────────────────────────────────────────────────
export type Lang = 'fr' | 'dz' | 'ar';
export async function offreMessage(opts: { lang?: Lang; biens?: number; excuse?: boolean; sim?: SimOut | null } = {}): Promise<string> {
  return offreBase(opts);
}
async function offreBase(opts: { lang?: Lang; biens?: number; excuse?: boolean; sim?: SimOut | null }): Promise<string> {
  const g = await grille(), lang = opts.lang ?? 'fr', n = opts.biens ?? 0;
  const pct = n ? pctFor(g, n) : g.pct;
  if (lang === 'ar') {
    return [opts.excuse ? 'نعتذر على التأخر في الرد.' : '',
      `نعم، هذا بالضبط ما نقوم به. للتسيير الكامل نعمل بالعمولة: ${pct}٪ من مبالغ الكراء المحصّلة${g.rienSiVide ? '، وإذا لم تُؤجَّر الشقة لا تدفع شيئاً' : ''}.`,
      n < g.multiFrom ? `ابتداءً من ${g.multiFrom} شقق: ${g.pctMulti}٪ فقط.` : '',
      'يشمل ذلك: الإعلان والصور، الرد على الزبائن والحجوزات، استقبال المسافرين وتسليم المفاتيح، التنظيف بين الإقامات، ومتابعة الشقة، مع كشف شهري.',
      'لنقدّم لك عرضاً دقيقاً: كم عدد الشقق، ما نوعها (F2، F3…)، وهل هي مفروشة؟'].filter(Boolean).join('\n\n');
  }
  if (lang === 'dz') {
    return [opts.excuse ? 'Smahna 3la le retard f la réponse.' : '',
      `Ih bien sûr, hadi hiya khedmetna. Gestion complète : nakhdou ${pct} % men el kra li yetkhalles${g.rienSiVide ? ', w ila ma tkratch, ma tkhalles walou' : ''}.`,
      n < g.multiFrom ? `Men ${g.multiFrom} appartements w fouq : ${g.pctMulti} % berk.` : '',
      'Fiha : l\'annonce w les photos, les réponses w les réservations, nesta9blou les voyageurs w nsalmoulhom les clés, le ménage bin kol séjour, w ntab3ou l\'appartement, avec un relevé kol chhar.',
      'Bach na3tiwlek offre précise : ch7al 3andek men appartement, wach men type (F2, F3…), w rahom meublés wela la ?'].filter(Boolean).join('\n\n');
  }
  return [opts.excuse ? 'Toutes nos excuses pour le retard de réponse.' : '',
    `Oui bien sûr, c'est exactement ce que nous faisons. Pour une gestion complète, nous fonctionnons à la commission : ${pct} % des loyers encaissés${g.rienSiVide ? ', et si l\'appartement n\'est pas loué, vous ne payez rien' : ''}.`,
    n < g.multiFrom ? `À partir de ${g.multiFrom} appartements confiés : ${g.pctMulti} % seulement.` : '',
    `C'est compris : ${g.inclus.join(', ')}.`,
    opts.sim ? `Pour vous donner une idée : ${opts.sim.biens > 1 ? `${opts.sim.biens} appartements` : 'un appartement'} loué${opts.sim.biens > 1 ? 's' : ''} ${fmt(opts.sim.prixNuit, opts.sim.devise)} la nuit et occupé${opts.sim.biens > 1 ? 's' : ''} ${opts.sim.occupation} % du mois, c'est à peu près ${fmt(opts.sim.proprioMois, opts.sim.devise)} par mois pour vous, après notre commission (estimation : ça dépend de la saison).` : '',
    n ? 'Pour vous faire une offre précise : de quel type sont-ils (F2, F3…), et sont-ils déjà meublés ?' : 'Pour vous faire une offre précise : combien d\'appartements avez-vous, de quel type (F2, F3…), et sont-ils déjà meublés ?'].filter(Boolean).join('\n\n');
}

// ── Propriétaires intéressés ────────────────────────────────────────────────────────────────────────────────
export type PStatus = 'nouveau' | 'offre envoyée' | 'en discussion' | 'signé' | 'perdu';
export interface Prospect { chat: string; text: string; at: string; updated: string; status: PStatus; biens?: number; note?: string; source: string }

export async function prospects(): Promise<Prospect[]> {
  try { return (JSON.parse((await kvGet(PKEY)) ?? '[]') as Prospect[]).sort((a, b) => b.updated.localeCompare(a.updated)); } catch { return []; }
}
/** 26/12 : pour écrire, une lecture en erreur arrête tout (sinon la liste entière serait remplacée), et une écriture à la fois. */
const loadP = async (): Promise<Prospect[]> => JSON.parse((await kvGetStrict(PKEY)) ?? '[]') as Prospect[];
let queue: Promise<unknown> = Promise.resolve();
const oneByOne = <T>(f: () => Promise<T>): Promise<T> => { const r = queue.then(f, f); queue = r.catch(() => {}); return r; };
const saveP = (l: Prospect[]) => kvSet(PKEY, JSON.stringify(l.slice(0, 200)));
const pkey = (s: string) => s.replace(/\D/g, '').slice(-9) || s.toLowerCase().trim();

/** Appelé à chaque message WhatsApp d'un propriétaire (onWaNew) : crée / met à jour sa carte. */
export const recordProspect = (chat: string, text: string, source = 'whatsapp'): Promise<void> => oneByOne(async () => {
  const l = await loadP(), now = new Date().toISOString(), k = pkey(chat);
  const p = l.find(x => pkey(x.chat) === k);
  const n = text.match(/(\d+)\s*(appartements?|apparts?|biens?|logements?|f\d)/i);
  if (p) { p.text = text.slice(0, 600); p.updated = now; if (n) p.biens = Number(n[1]); if (p.status === 'offre envoyée') p.status = 'en discussion'; }
  else l.push({ chat, text: text.slice(0, 600), at: now, updated: now, status: 'nouveau', source, ...(n ? { biens: Number(n[1]) } : {}) });
  await saveP(l);
});
export const updateProspect = (chat: string, patch: Partial<Pick<Prospect, 'status' | 'biens' | 'note' | 'text'>>): Promise<Prospect | null> => oneByOne(async () => {
  const l = await loadP(), p = l.find(x => pkey(x.chat) === pkey(chat));
  if (!p) return null;
  const wasBiens = p.biens ?? 1, signing = patch.status === 'signé' && p.status !== 'signé';
  Object.assign(p, patch, { updated: new Date().toISOString() });
  await saveP(l);
  // 26/12 : déjà signé et son nombre de biens change → sa commission suit la grille, sauf si Kouider l'a réglée à la main
  if (!signing && p.status === 'signé' && patch.biens && patch.biens !== wasBiens) await (async () => {
    const P = await import('./partners.js'), g = await grille(), x = (await P.listPartners()).find(y => y.name === p.chat || samePhone(y.phone, p.chat));
    if (x && x.commission_pct === pctFor(g, wasBiens) && pctFor(g, patch.biens!) !== x.commission_pct) await P.upsertPartner({ commission_pct: pctFor(g, patch.biens!) }, x.id);
  })().catch(e => console.warn('[gestion] commission', e));
  if (signing) await signedToPartner(p).catch(e => console.warn('[gestion] partenaire', e));
  return p;
});

const samePhone = (a: string | undefined, b: string) => { const d = b.replace(/\D/g, ''); return d.length >= 9 && (a ?? '').replace(/\D/g, '').endsWith(d.slice(-9)); };
/** 04/12 : propriétaire SIGNÉ → fiche PARTENAIRE (commission = grille, dégressif selon le nombre de biens) : ses appartements
 *  s'ajoutent ensuite comme offres « immobilier » et chaque location se note avec 💰 Vendre (bénéfice + ce qu'on lui doit). */
async function signedToPartner(p: Prospect): Promise<void> {
  const P = await import('./partners.js');
  const g = await grille();
  const list = await P.listPartners();
  const digits = p.chat.replace(/\D/g, '');
  if (list.some(x => (digits && (x.phone ?? '').replace(/\D/g, '').endsWith(digits.slice(-9))) || x.name === p.chat)) return;
  await P.upsertPartner({ name: p.chat, role: 'Propriétaire — gestion de biens', status: 'actif', city: 'Oran', commission_pct: pctFor(g, p.biens ?? 1),
    ...(digits.length >= 9 ? { phone: p.chat, whatsapp: p.chat } : {}), notes: `Gestion de biens signée le ${new Date().toISOString().slice(0, 10)}. ${p.biens ? `${p.biens} bien(s). ` : ''}${p.note ?? ''}`.trim() });
}
/** Ce contact est-il un propriétaire suivi (gestion de biens) ? */
export async function isProspect(chat: string): Promise<boolean> {
  const k = pkey(chat);
  return (await prospects()).some(x => pkey(x.chat) === k && x.status !== 'signé' && x.status !== 'perdu');
}
export async function deleteProspect(chat: string): Promise<void> { await oneByOne(async () => saveP((await loadP()).filter(x => pkey(x.chat) !== pkey(chat)))); }

// ── Outil du cerveau ───────────────────────────────────────────────────────────────────────────────────────
export const gestionTool = {
  name: 'offre_gestion',
  description: "GESTION DE BIENS (propriétaires qui confient leur appartement / maison à FIK). "
    + "action='grille' : nos tarifs (à donner à un propriétaire qui demande « vos tarifs ? »). "
    + "'simuler' + prixNuit [+ biens, occupation %, devise DZD|EUR] : ce que le propriétaire gagnerait par mois / an et ce que FIK touche. "
    + "'message' [+ lang fr|dz|ar, biens, excuse:true pour s'excuser du retard] : message prêt à envoyer sur WhatsApp, à recopier MOT POUR MOT (puis whatsapp_web send) — à utiliser pour TOUT message à un propriétaire au lieu de l'écrire toi-même. "
    + "'prospects' : propriétaires intéressés et où on en est. 'statut' + chat + status (nouveau|offre envoyée|en discussion|signé|perdu) [+ biens, note]. "
    + "'modifier' + champ(s) à changer (pct, pctMulti, multiFrom, menage, longueRecherche, longueGestion, note) : SEULEMENT si Kouider le demande.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['grille', 'simuler', 'message', 'prospects', 'statut', 'modifier'] },
      prixNuit: { type: 'number' }, biens: { type: 'number' }, occupation: { type: 'number' }, devise: { type: 'string', enum: ['DZD', 'EUR'] },
      lang: { type: 'string', enum: ['fr', 'dz', 'ar'] }, excuse: { type: 'boolean' },
      chat: { type: 'string' }, status: { type: 'string' }, note: { type: 'string' },
      pct: { type: 'number' }, pctMulti: { type: 'number' }, multiFrom: { type: 'number' },
      menage: { type: 'string' }, longueRecherche: { type: 'string' }, longueGestion: { type: 'string' },
    },
    required: ['action'],
  },
};

/** 05/12 crash-test : le cerveau de secours avait réécrit le message (« 15 % », « un court appel ou une rencontre ? »). */
const LOCK = '🔒 TEXTE VERROUILLÉ (validé par Kouider) : montre-le-lui MOT POUR MOT entre « », sans rien ajouter ni réécrire — aucun autre pourcentage, aucune proposition d\'appel / rencontre / visite, pas de formule de politesse en plus. Puis demande « je l\'envoie ? » (whatsapp_web send).';

export async function gestionAction(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'grille');
  if (a === 'grille') return grilleText();
  if (a === 'simuler') return simText(await simuler(input as SimIn));
  if (a === 'message') {
    const sim = input['prixNuit'] ? await simuler(input as SimIn) : null;
    const msg = await offreMessage({ lang: (input['lang'] as Lang) || 'fr', biens: Number(input['biens']) || 0, excuse: !!input['excuse'], sim });
    return `${LOCK}\n« ${msg} »`;
  }
  if (a === 'prospects') {
    const l = await prospects();
    if (!l.length) return 'Aucun propriétaire intéressé pour le moment.';
    return l.slice(0, 15).map(p => `• ${p.chat} — ${p.status}${p.biens ? ` — ${p.biens} bien(s)` : ''} (${p.updated.slice(0, 10)}) : « ${p.text.slice(0, 140)} »${p.note ? ` — note : ${p.note}` : ''}`).join('\n');
  }
  if (a === 'statut') {
    const st = String(input['status'] ?? '') as PStatus;
    const p = await updateProspect(String(input['chat'] ?? ''), { ...(st ? { status: st } : {}), ...(input['biens'] ? { biens: Number(input['biens']) } : {}), ...(input['note'] ? { note: String(input['note']) } : {}) });
    return p ? `✅ ${p.chat} : ${p.status}` : '❌ Propriétaire introuvable.';
  }
  if (a === 'modifier') {
    const keys: Array<keyof Grille> = ['pct', 'pctMulti', 'multiFrom', 'menage', 'longueRecherche', 'longueGestion', 'note'];
    const patch: Partial<Grille> = {};
    for (const k of keys) if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k];
    await saveGrille(patch);
    return `✅ Grille mise à jour.\n${await grilleText()}`;
  }
  return '❌ Action inconnue.';
}
