/**
 * MÉMOIRE CLIENT TOTALE (06/12/2026) — Kouider : « Dzaryx doit se rappeler de nos anciens clients, de TOUT : chaque message,
 * chaque info, chaque détail. On ne reprend jamais à zéro, on ne repropose jamais un truc que le client a refusé,
 * et si je demande les infos d'un client il me les donne. Même leur visage via le passeport. »
 *
 * Une fiche par personne (app_kv `cmem:<id>`, index `cmem:idx`), quel que soit le canal :
 *  - TOUS les messages gardés pour toujours (WhatsApp, TikTok, site, notes) — avant : 45 jours max dans wa:convlog ;
 *  - les faits retenus (langue, famille, préférences, prix déjà donnés, dates demandées, REFUS, promesses de FIK, alertes) ;
 *  - ses réservations et papiers lus en direct dans Supabase (bookings, client_documents, client_intelligence) ;
 *  - visage appris depuis la photo du passeport (empreinte locale sur le VPS, tgcall/faceprints/clients — jamais dans le repo).
 * Le contexte est injecté dans chaque brouillon WhatsApp / TikTok / gardien de nuit, et l'outil `memoire_client` répond à Kouider.
 */
import { kvJson, kvPut, ai, jsonOf } from './ai-util.js';
import { supabase } from './supabase.js';

export type Ch = 'wa' | 'tt' | 'site' | 'note' | 'call';
export interface CMsg { at: number; ch: Ch; dir: 'in' | 'out'; text: string }
export interface CPromise { at: number; text: string; done?: boolean }
export interface CFacts {
  lang?: string; from?: string; job?: string;
  family?: string[];      // femme, enfants, 2e conducteur, qui l'accompagne
  prefs?: string[];       // boîte auto, 7 places, diesel, siège bébé…
  cars?: string[];        // voitures demandées / louées
  dates?: string[];       // dates demandées (« 12/12 → 20/12 »)
  quoted?: string[];      // prix déjà donnés par FIK (« Clio 28 €/j le 12/11 »)
  refused?: string[];     // ce qu'il a REFUSÉ — ne jamais le reproposer
  flags?: string[];       // alertes (retard de paiement, âge refusé, client à problème…)
  notes?: string[];       // tout autre détail utile (vol, hôtel, habitudes)
  referral?: string;      // venu de la part de…
  summary?: string;       // qui c'est en 2-3 phrases
}
export interface Client {
  id: string; name: string; names: string[]; phones: string[]; tt: string[]; chats: string[]; emails: string[];
  first: number; last: number; msgs: CMsg[]; facts: CFacts; factsAt: number; promises: CPromise[];
  /** Numéros écrits dans un message : JAMAIS une preuve d'identité (n'importe qui peut taper celui d'un autre). */
  said?: string[];
  face?: { at: string; n: number }; passport?: { number?: string; expiry?: string; birth?: string; nationality?: string };
}
interface Idx { id: string; name: string; names: string[]; phones: string[]; tt: string[]; chats: string[]; last: number; n: number; face?: boolean }

const IDX = 'cmem:idx';
const KEY = (id: string) => `cmem:${id}`;
const MAX_MSGS = 1500;
const DAY = 86_400_000;

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}+ ]/gu, ' ').replace(/\s+/g, ' ').trim();
/** 9 derniers chiffres = même numéro (+33 6 12… / 06 12… / 0033…). */
export const phoneKey = (p: string) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 8 && d.length <= 15 && !/^(\d)\1+$/.test(d) ? d.slice(-9) : ''; };
const isPhoneChat = (chat: string) => /^\+?[\d\s().-]{8,}$/.test(chat.trim());
const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const dfr = (t: number | string) => new Date(t).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', year: 'numeric' });

// Écritures l'une après l'autre (un client écrit 5 messages d'affilée → 5 appels en même temps).
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> { const n = chain.then(fn, fn); chain = n.catch(() => {}); return n; }

/** Son numéro de test n'a pas de fiche client (30/12). */
const notMe = async (ch: Ch, chat: string): Promise<boolean> => ch !== 'wa' || !(await import('./client-test.js').then(m => m.isMyTestChat(chat)).catch(() => false));
const loadIdx = async (): Promise<Idx[]> => {
  const l = await kvJson<Idx[]>(IDX, []), T = await import('./client-test.js').catch(() => null); if (!T) return l;
  const mine = await Promise.all(l.map(x => x.chats.length === 1 && x.chats[0]!.length < 40 ? T.isMyTestChat(x.chats[0]!).catch(() => false) : false));
  return l.filter((_, i) => !mine[i]);
};
export const loadClient = (id: string) => kvJson<Client | null>(KEY(id), null);
async function saveClient(c: Client, idx?: Idx[]): Promise<void> {
  c.msgs = c.msgs.sort((a, b) => a.at - b.at).slice(-MAX_MSGS);
  await kvPut(KEY(c.id), c);
  const list = idx ?? await loadIdx();
  const e: Idx = { id: c.id, name: c.name, names: c.names.slice(0, 8), phones: c.phones, tt: c.tt, chats: c.chats.slice(0, 8), last: c.last, n: c.msgs.length, face: !!c.face };
  const i = list.findIndex(x => x.id === c.id);
  if (i >= 0) list[i] = e; else list.push(e);
  await kvPut(IDX, list);
}

function matchIdx(list: Idx[], q: { phone?: string; chat?: string; tt?: string; name?: string }): Idx | undefined {
  const pk = q.phone ? phoneKey(q.phone) : '';
  if (pk) { const m = list.find(x => x.phones.some(p => phoneKey(p) === pk)); if (m) return m; }
  if (q.tt) { const t = norm(q.tt); const m = list.find(x => x.tt.some(y => norm(y) === t)); if (m) return m; }
  if (q.chat) { const t = norm(q.chat); const m = list.find(x => x.chats.some(y => norm(y) === t)); if (m) return m; }
  if (q.name && norm(q.name).split(' ').length >= 2) {   // nom complet seulement (un prénom seul = trop de Mohamed)
    const t = norm(q.name); const m = list.find(x => x.names.some(y => norm(y) === t)); if (m) return m;
  }
  return undefined;
}

function blank(name: string, now = Date.now()): Client {
  return { id: nid(), name, names: name ? [name] : [], phones: [], tt: [], chats: [], emails: [], first: now, last: now, msgs: [], facts: {}, factsAt: 0, promises: [] };
}
const addU = (arr: string[], v?: string | null) => { const s = String(v ?? '').trim(); if (s && !arr.some(x => norm(x) === norm(s))) arr.push(s); };

/** Trouve (ou crée) la fiche d'une discussion. ch = canal, chat = nom de la discussion (numéro, contact, pseudo TikTok). */
async function resolve(ch: Ch, chat: string, create = true): Promise<{ c: Client; idx: Idx[] } | null> {
  const idx = await loadIdx();
  const phone = isPhoneChat(chat) ? chat : undefined;
  const m = matchIdx(idx, ch === 'tt' ? { tt: chat } : { phone, chat, name: phone ? undefined : chat });
  if (m) { const c = await loadClient(m.id); if (c) return { c, idx }; }
  if (!create) return null;
  const c = blank(phone ? '' : chat);
  if (phone) addU(c.phones, phone);
  if (ch === 'tt') addU(c.tt, chat); else addU(c.chats, chat);
  if (!c.name) c.name = chat;
  return { c, idx };
}

/** Fusionne b dans a (même personne vue sur TikTok puis WhatsApp, ou numéro donné dans un message). */
async function merge(a: Client, b: Client, idx: Idx[]): Promise<Client> {
  if (a.id === b.id) return a;
  for (const k of ['names', 'phones', 'tt', 'chats', 'emails'] as const) for (const v of b[k]) addU(a[k], v);
  a.msgs = [...a.msgs, ...b.msgs];
  a.promises = [...a.promises, ...b.promises];
  for (const [k, v] of Object.entries(b.facts) as Array<[keyof CFacts, unknown]>) {
    const cur = a.facts[k];
    if (Array.isArray(v)) { const arr = (Array.isArray(cur) ? cur : []) as string[]; for (const x of v as string[]) addU(arr, x); (a.facts as Record<string, unknown>)[k] = arr; }
    else if (v && !cur) (a.facts as Record<string, unknown>)[k] = v;
  }
  a.first = Math.min(...[a.first, b.first].filter(Boolean), Date.now()); a.last = Math.max(a.last, b.last);
  a.face ??= b.face; a.passport ??= b.passport; a.factsAt = 0;
  if (isPhoneChat(a.name) && !isPhoneChat(b.name)) a.name = b.name;
  const i = idx.findIndex(x => x.id === b.id); if (i >= 0) idx.splice(i, 1);
  await kvPut(KEY(b.id), null).catch(() => {});
  // visage en double : on garde celui de la fiche gardée (sinon celui de b reste, il porte un nom de la fiche)
  if (a.face && b.face) void import('../actions/handlers/cloudpc-relay.js').then(m => m.isCloudPcOnline() ? m.cloudEmit('cloud:face_forget', { id: b.id }, 20_000) : null).catch(() => {});
  return a;
}

const REFUSE_RE = /\b(non merci|trop cher|c'?est cher|pas int[ée]ress[ée]|[çc]a (ne )?m'?int[ée]resse pas|je vais voir ailleurs|j'?ai (d[ée]j[àa] )?trouv[ée]|plus besoin|annul|laisse tomber|pas pour moi|je ne prends pas|je prends pas|pas cette voiture|une autre voiture|ghali|ghalia|ma bghitch|mabghitch|غالي|ما بغيتش|لا شكرا)\b/i;
const PROMISE_RE = /\b(on (vous |te )?(rappelle|recontacte|revient vers|confirme|envoie)|je (vous |te )?(rappelle|recontacte|reviens vers|confirme|envoie)|nous (vous )?(rappelons|confirmons|revenons))\b/i;
const PHONE_IN_TEXT = /(?:\+|00)\s?\d{2,3}[\s.-]?\d(?:[\s.-]?\d{2}){3,4}|\b0[5-7](?:[\s.-]?\d{2}){4}\b/g;
const EMAIL_IN_TEXT = /[\w.+-]+@[\w-]+\.[\w.]{2,}/g;

/**
 * Retient un message (entrant ou sortant). Appelé par le journal WhatsApp, TikTok, le site.
 * Dédoublonné : même texte, même sens, dans les 10 minutes → ignoré.
 */
export function remember(ch: Ch, chat: string, dir: 'in' | 'out', text: string, at = Date.now()): Promise<void> {
  const t = String(text ?? '').trim();
  if (!chat || !t || /^fik[_ ]?conciergerie$/i.test(chat.trim())) return Promise.resolve();
  return serial(async () => {
    if (!await notMe(ch, chat)) return;
    const r = await resolve(ch, chat); if (!r) return;
    const { c, idx } = r;
    if (c.msgs.some(m => m.dir === dir && m.text === t.slice(0, 1500) && Math.abs(m.at - at) < 10 * 60_000)) return;
    if (!c.msgs.length) { c.first = at; c.last = at; }   // fiche neuve : la vraie date du message, pas « maintenant »
    c.msgs.push({ at, ch, dir, text: t.slice(0, 1500) });
    c.last = Math.max(c.last, at); c.first = c.first ? Math.min(c.first, at) : at;
    if (dir === 'in') {
      // 29/12 vie privée : un numéro tapé dans un message n'ouvre plus la fiche de son propriétaire (avant : les deux fiches étaient réunies).
      // Il est gardé à part, montré à Kouider, qui peut réunir les fiches lui-même (action « fusionne »).
      for (const p of t.match(PHONE_IN_TEXT) ?? []) if (!c.phones.some(x => phoneKey(x) === phoneKey(p))) addU(c.said ??= [], p.replace(/[^\d+]/g, ''));
      for (const e of t.match(EMAIL_IN_TEXT) ?? []) addU(c.emails, e.toLowerCase());
      // Refus clair → retenu tout de suite (le tri IA de la nuit précise ensuite ce qui a été refusé)
      if (REFUSE_RE.test(t)) {
        const lastOut = [...c.msgs].reverse().find(m => m.dir === 'out' && m.at < at);
        c.facts.refused ??= [];
        addU(c.facts.refused, `${dfr(at)} : « ${t.slice(0, 140)} »${lastOut ? ` (en réponse à : « ${lastOut.text.slice(0, 120)} »)` : ''}`);
      }
    } else if (PROMISE_RE.test(t)) {
      c.promises.push({ at, text: t.slice(0, 200) });
      c.promises = c.promises.slice(-30);
    }
    await saveClient(c, idx);
  }).catch(e => console.warn('[cmem] remember:', e instanceof Error ? e.message : e));
}

/**
 * Discussion lue en entier (WhatsApp / TikTok) → les messages qu'on n'a pas encore sont ajoutés, y compris les réponses
 * que Kouider a tapées LUI-MÊME sur son téléphone (avant : seules celles envoyées par Dzaryx étaient gardées).
 * Pas d'heure exacte dans la lecture : heure approximative (maintenant, dans l'ordre).
 */
export function rememberThread(ch: Ch, chat: string, msgs: Array<{ me: boolean; text: string }>): Promise<void> {
  const list = msgs.filter(m => m.text?.trim() && !/^\[(message vocal|photo|document|pièce jointe)/i.test(m.text));
  if (!chat || !list.length || /^fik[_ ]?conciergerie$/i.test(chat.trim())) return Promise.resolve();
  return serial(async () => {
    if (!await notMe(ch, chat)) return;
    const r = await resolve(ch, chat); if (!r) return;
    const { c, idx } = r;
    // 28/12 : WhatsApp Web perd les emojis à la relecture → le même message était gardé deux fois. Comparé sur les lettres et chiffres.
    const sg = (d: string, t: string) => `${d}|${t.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase().slice(0, 200) || t.trim()}`;
    const recent = c.msgs.slice(-120).map(m => sg(m.dir, m.text));
    const now = Date.now(); let added = 0;
    list.forEach((m, i) => {
      const k = sg(m.me ? 'out' : 'in', m.text);
      if (recent.includes(k)) return;
      c.msgs.push({ at: now - (list.length - i) * 1000, ch, dir: m.me ? 'out' : 'in', text: m.text.trim().slice(0, 1500) });
      recent.push(k); added++;
    });
    if (!added) return;
    c.last = now; c.first = c.first || now;
    await saveClient(c, idx);
  }).catch(e => console.warn('[cmem] thread:', e instanceof Error ? e.message : e));
}

/** Rattache une identité connue (nom complet du passeport, numéro, pseudo) à la fiche d'une discussion. */
export function linkIdentity(q: { ch?: Ch; chat?: string; phone?: string; name?: string; tt?: string; email?: string;
  passport?: Client['passport'] }): Promise<string | null> {
  return serial(async () => {
    const idx = await loadIdx();
    let m = matchIdx(idx, { phone: q.phone, tt: q.tt, chat: q.chat, name: q.name });
    let c = m ? await loadClient(m.id) : null;
    // 06/12 : faux clients des tests (TEST_FIN_EUR, 0600000011…) jamais en mémoire
    if (/^test[\s_]|^demo\b/i.test(q.name ?? '') || /^0600000\d{3}$/.test(String(q.phone ?? '').replace(/\D/g, ''))) return null;
    if (!c) { c = blank(q.name || q.chat || q.phone || q.tt || 'Client', 0); }
    // Une 2e fiche correspond aussi (ex. nom du passeport déjà connu par une ancienne résa) → fusion
    for (const other of [matchIdx(idx, { name: q.name }), matchIdx(idx, { phone: q.phone }), matchIdx(idx, { chat: q.chat })]) {
      if (other && other.id !== c.id) { const o = await loadClient(other.id); if (o) c = await merge(c, o, idx); }
    }
    if (q.name && !/^client\b|inconnu/i.test(q.name)) { addU(c.names, q.name); if (isPhoneChat(c.name) || /^client\b/i.test(c.name) || c.name.length < q.name.length) c.name = q.name; }
    if (q.phone) addU(c.phones, q.phone.replace(/[^\d+]/g, ''));
    if (q.chat) (q.ch === 'tt' ? addU(c.tt, q.chat) : addU(c.chats, q.chat));
    if (q.tt) addU(c.tt, q.tt);
    if (q.email) addU(c.emails, q.email.toLowerCase());
    if (q.passport) c.passport = { ...c.passport, ...Object.fromEntries(Object.entries(q.passport).filter(([, v]) => v)) };
    await saveClient(c, idx);
    m = undefined;
    return c.id;
  }).catch(e => { console.warn('[cmem] link:', e instanceof Error ? e.message : e); return null; });
}

export async function findClient(q: string): Promise<Client | null> {
  const s = String(q ?? '').trim(); if (!s) return null;
  const idx = await loadIdx();
  let m = matchIdx(idx, { phone: phoneKey(s) ? s : undefined, chat: s, tt: s, name: s });
  if (!m) {   // recherche souple : prénom seul, morceau du pseudo
    const n = norm(s);
    const hits = idx.filter(x => [...x.names, ...x.chats, ...x.tt, x.name].some(y => { const k = norm(y); return k === n || k.split(' ').includes(n) || (n.length >= 4 && k.includes(n)); }));
    if (hits.length) m = hits.sort((a, b) => b.last - a.last)[0];
  }
  return m ? loadClient(m.id) : null;
}

/** Fiche de l'app : la personne EXACTE (numéro ou nom complet), jamais une recherche souple. */
export async function sheetClient(name: string, phone: string): Promise<{ c: Client; bks: Bk[] } | null> {
  const m = matchIdx(await loadIdx(), { phone, chat: name, tt: name, name }); if (!m) return null;
  const c = await loadClient(m.id); return c ? { c, bks: await bookingsOf(c).catch(() => [] as Bk[]) } : null;
}
export async function editSheetClient(name: string, phone: string, create: boolean, fn: (c: Client) => void): Promise<boolean> {
  const m = matchIdx(await loadIdx(), { phone, chat: name, tt: name, name });
  const id = m?.id ?? (create && (phoneKey(phone) || norm(name).split(' ').length >= 2) ? await linkIdentity({ name, phone: phone || undefined }) : null);
  if (!id) return false;
  return serial(async () => { const c = await loadClient(id); if (!c) return false; fn(c); await saveClient(c); return true; });
}

// ── Données Supabase (réservations, papiers, ancien cerveau client) ────────────────────────────────────────────
export interface Bk { client_name: string | null; client_phone: string | null; start_date: string | null; end_date: string | null; status: string | null; final_price: number | null; total_price: number | null; payment_status: string | null; notes: string | null; client_age: number | null; car_id?: string | null; paid_amount?: number | null; rented_by?: string | null; cars?: { name?: string } | null }
export async function bookingsOf(c: Client): Promise<Bk[]> {
  const ors: string[] = [];
  for (const p of c.phones) { const k = phoneKey(p); if (k) ors.push(`client_phone.ilike.%${k.slice(-8)}%`); }
  for (const n of c.names) if (norm(n).split(' ').length >= 2) ors.push(`client_name.ilike.${n.replace(/[,()%]/g, ' ').trim()}`);
  if (!ors.length) return [];
  const { data } = await supabase.from('bookings').select('client_name, client_phone, start_date, end_date, status, final_price, total_price, payment_status, notes, client_age, car_id, paid_amount, rented_by, cars(name)')
    .or(ors.join(',')).order('start_date', { ascending: false }).limit(20);
  return (data ?? []) as unknown as Bk[];
}
async function docsOf(c: Client): Promise<Array<{ type: string; created_at: string; extracted_data: Record<string, unknown> | null; file_url: string }>> {
  const ors: string[] = [];
  for (const p of c.phones) { const k = phoneKey(p); if (k) ors.push(`client_phone.ilike.%${k.slice(-8)}%`); }
  for (const n of c.names) if (norm(n).split(' ').length >= 2) ors.push(`client_name.ilike.${n.replace(/[,()%]/g, ' ').trim()}`);
  if (!ors.length) return [];
  const { data } = await supabase.from('client_documents').select('type, created_at, extracted_data, file_url').or(ors.join(',')).limit(10);
  return (data ?? []) as Array<{ type: string; created_at: string; extracted_data: Record<string, unknown> | null; file_url: string }>;
}
async function intelOf(c: Client): Promise<{ notes?: string | null; ai_insights?: unknown; payment_reliability?: string | null; negotiation_style?: string | null } | null> {
  const ors: string[] = [];
  for (const p of c.phones) { const k = phoneKey(p); if (k) ors.push(`client_phone.ilike.%${k.slice(-8)}%`); }
  for (const n of c.names) if (norm(n).split(' ').length >= 2) ors.push(`client_name.ilike.${n.replace(/[,()%]/g, ' ').trim()}`);
  if (!ors.length) return null;
  const { data } = await supabase.from('client_intelligence').select('notes, ai_insights, payment_reliability, negotiation_style').or(ors.join(',')).limit(1);
  return (data?.[0] ?? null) as never;
}
const bkLine = (b: Bk) => `${b.cars?.name ?? 'voiture'} du ${String(b.start_date ?? '').slice(0, 10).split('-').reverse().join('/')} au ${String(b.end_date ?? '').slice(0, 10).split('-').reverse().join('/')}`
  + `${b.final_price ?? b.total_price ? ` — ${b.final_price ?? b.total_price} €` : ''}${b.status ? ` (${String(b.status).toLowerCase()})` : ''}`;
const REAL_BK = (b: Bk) => !/annul|cancel|refus/i.test(String(b.status ?? ''));
const todayIso = () => new Date().toISOString().slice(0, 10);
/** « 14/05/2034 », « 2034-05-14 », « 14.05.2034 » → AAAA-MM-JJ (ou ''). */
export function isoDate(s?: string | null): string {
  const t = String(s ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})/); if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return '';
}
const nextBooking = (bks: Bk[]) => bks.filter(b => REAL_BK(b) && String(b.end_date ?? '').slice(0, 10) >= todayIso()).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))[0];
/** Passeport périmé ou qui expire avant la fin de sa prochaine location → alerte pour Kouider. */
export function passportAlert(c: Client, bks: Bk[]): string {
  const exp = isoDate(c.passport?.expiry); if (!exp) return '';
  const nb = nextBooking(bks); const end = String(nb?.end_date ?? '').slice(0, 10);
  if (exp < todayIso()) return `🛂 Passeport PÉRIMÉ depuis le ${exp.split('-').reverse().join('/')} — demande-lui le nouveau`;
  if (end && exp <= end) return `🛂 Son passeport expire le ${exp.split('-').reverse().join('/')}, avant la fin de sa location (${end.split('-').reverse().join('/')})`;
  return '';
}

// ── Contexte pour les brouillons ────────────────────────────────────────────────────────────────────────────────
/**
 * Bloc « on le connaît déjà » pour le cerveau qui prépare la réponse. '' = premier contact (rien à rappeler).
 * shownMsgs = messages déjà visibles dans la discussion (pas besoin de les répéter).
 */
/** Tout ce que FIK a écrit à cette personne (30 derniers messages), pour ne jamais le redire. */
export async function sentTo(ch: Ch, chat: string): Promise<string[]> {
  const r = await resolve(ch, chat, false);
  return r ? r.c.msgs.filter(m => m.dir === 'out').slice(-30).map(m => m.text) : [];
}
/** Vieux messages qui parlent du même sujet que `about` (« la Clio dont on parlait » il y a 3 mois). */
export function recall(msgs: CMsg[], about: string, max = 8): CMsg[] {
  const w = [...new Set(norm(about).split(' ').filter(x => x.length > 3 && !/^(bonjour|bonsoir|salam|merci|voudrais|voiture|avec|pour|vous|dans|cest|est-ce|svp)$/.test(x)))];
  if (!w.length) return [];
  return msgs.map(m => ({ m, n: w.filter(x => norm(m.text).includes(x)).length })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || b.m.at - a.m.at).slice(0, max).map(x => x.m).sort((a, b) => a.at - b.at);
}
export async function clientMemoryContext(ch: Ch, chat: string, shownMsgs = 12, about = ''): Promise<string> {
  try {
    const r = await resolve(ch, chat, false); if (!r) return '';
    const c = r.c;
    const bks = await bookingsOf(c).catch(() => [] as Bk[]);
    const older = c.msgs.slice(0, Math.max(0, c.msgs.length - shownMsgs));
    const earlierTalk = older.length > 0 && Date.now() - older[0]!.at > 2 * 3600_000;
    const f = c.facts, line = (m: CMsg) => `[${dfr(m.at)} ${m.ch === 'tt' ? 'TikTok' : m.ch === 'wa' ? 'WhatsApp' : m.ch}] ${m.dir === 'in' ? 'Client' : 'FIK'} : ${m.text.slice(0, 260)}`;
    const hasFacts = !!(f.summary || f.refused?.length || f.quoted?.length || f.family?.length || f.prefs?.length || f.notes?.length || f.flags?.length);
    if (!bks.length && !earlierTalk && !hasFacts && !c.promises.some(p => !p.done)) return '';
    const B = await import('./client-brief.js'), verified = ch === 'wa' && (isPhoneChat(chat) || bks.length > 0);
    // 29/12 : TikTok = un pseudo que n'importe qui peut prendre. Rien de sa fiche ne sort (nom, notes, proches, locations, messages WhatsApp) : la discussion ouverte suffit.
    if (ch === 'tt') {
      const L = ['🧠 Pseudo déjà vu sur TikTok, identité NON prouvée : ne dis jamais son nom, ses dates, sa voiture, son paiement ni rien d\'une ancienne discussion. Pour parler d\'une réservation, demande-lui son numéro de réservation.'];
      if (c.msgs.every(m => m.ch === 'tt')) { if (c.facts.lang) L.push(`🗣️ Langue : ${c.facts.lang}`); if (c.facts.refused?.length) L.push(`⛔ Il a REFUSÉ — ne le repropose JAMAIS : ${c.facts.refused.slice(-3).join(' ; ')}`); }
      return L.join('\n');
    }
    const brief = B.briefOf(c, bks);
    const L: string[] = [`🧠 MÉMOIRE CLIENT — on CONNAÎT déjà cette personne (${c.name}${c.names.length > 1 ? `, aussi « ${c.names.filter(n => n !== c.name).slice(0, 2).join(' », « ')} »` : ''}). ${c.first ? `Premier contact le ${dfr(c.first)}.` : ''}`,
      'RÈGLES : ne repars JAMAIS de zéro, ne te re-présente pas, ne redemande pas ce qu\'il a déjà donné (dates, âge, papiers, nom), parle-lui comme quelqu\'un qu\'on connaît (sans en faire trop), reste cohérent avec ce qu\'on lui a déjà dit. Ne cite pas cette fiche telle quelle au client.'];
    const where = B.briefText(brief, verified); if (where) L.push(where);
    // TikTok : un pseudo ne prouve pas qui écrit (n'importe qui peut taper le numéro d'un autre) → ses locations ne sont même pas données au cerveau
    const real = verified ? bks.filter(REAL_BK) : [];
    if (real.length) L.push(`🚗 Il a déjà loué chez nous ${real.length} fois : ${real.slice(0, 4).map(bkLine).join(' ; ')}. C'est un client qui revient → chaleureux (« content de vous revoir »).`);
    const nb = verified ? nextBooking(bks) : undefined; if (nb) L.push(`📅 Il a une location À VENIR / EN COURS : ${bkLine(nb)} — ne lui redemande pas ses dates.`);
    if (f.summary) L.push(`👤 ${f.summary}`);
    if (f.lang) L.push(`🗣️ Langue : ${f.lang}`);
    if (f.family?.length) L.push(`👨‍👩‍👧 Proches : ${f.family.join(' ; ')}`);
    if (f.prefs?.length) L.push(`⭐ Préférences : ${f.prefs.join(' ; ')}`);
    if (f.dates?.length) L.push(`📅 Dates déjà demandées : ${f.dates.slice(-4).join(' ; ')}`);
    if (f.quoted?.length) L.push(`💶 Prix déjà donnés (RESTE COHÉRENT, ne donne pas un autre prix pour la même chose) : ${f.quoted.slice(-5).join(' ; ')}`);
    if (f.refused?.length) L.push(`⛔ Il a REFUSÉ — ne le repropose JAMAIS : ${f.refused.slice(-6).join(' ; ')}`);
    const open = c.promises.filter(p => !p.done && Date.now() - p.at < 30 * DAY);
    if (open.length) L.push(`🤝 FIK lui avait promis : ${open.slice(-3).map(p => `${dfr(p.at)} « ${p.text.slice(0, 120)} »`).join(' ; ')} — tiens la promesse ou excuse-toi du retard.`);
    if (f.flags?.length) L.push(`🚩 À savoir (ne pas le dire au client) : ${f.flags.join(' ; ')}`);
    if (f.notes?.length) L.push(`📝 ${f.notes.slice(-6).join(' ; ')}`);
    if (f.referral) L.push(`🤝 Venu de la part de ${f.referral}.`);
    if (earlierTalk) L.push(`💬 Nos échanges d'avant (du plus ancien au plus récent) :\n${older.slice(-24).map(line).join('\n')}`);
    const ex = B.examplesFor(verified ? brief.phase : 'connu'); if (ex) L.push(ex);
    const more = about ? recall(older.slice(0, -24), about) : [];
    if (more.length) L.push(`🔎 Plus ancien, sur le même sujet :\n${more.map(line).join('\n')}`);
    return L.join('\n');
  } catch (e) { console.warn('[cmem] context:', e instanceof Error ? e.message : e); return ''; }
}

/** Ce qu'on sait déjà de cette personne (âge, papiers, où en est sa location). null = inconnue ou mémoire muette. */
export async function clientBrief(ch: Ch, chat: string): Promise<import('./client-brief.js').Brief | null> {
  try {
    const r = await resolve(ch, chat, false); if (!r) return null;
    if (ch === 'tt' && r.c.msgs.some(m => m.ch !== 'tt')) return null;   // pseudo TikTok ≠ preuve d'identité
    return (await import('./client-brief.js')).briefOf(r.c, ch === 'tt' ? [] : await bookingsOf(r.c).catch(() => [] as Bk[]));
  } catch { return null; }
}
/** Son vrai nom, si la discussion n'affiche qu'un numéro. '' sinon. */
export async function clientName(ch: Ch, chat: string): Promise<string> {
  try { const r = await resolve(ch, chat, false); return r && isPhoneChat(chat) && !isPhoneChat(r.c.name) && !/^client\b/i.test(r.c.name) ? r.c.name : ''; } catch { return ''; }
}

/** Ligne courte pour la notif Telegram de Kouider : « 🔁 Déjà client : … · ⛔ a refusé : … ». '' si inconnu. */
export async function clientBanner(ch: Ch, chat: string): Promise<string> {
  try {
    const r = await resolve(ch, chat, false); if (!r) return '';
    const c = r.c;
    const bks = (await bookingsOf(c).catch(() => [] as Bk[])).filter(REAL_BK);
    const prevDays = new Set(c.msgs.filter(m => Date.now() - m.at > 6 * 3600_000).map(m => new Date(m.at).toISOString().slice(0, 10))).size;
    const parts: string[] = [];
    if (bks.length) parts.push(`🔁 Déjà client : ${bks.length} location${bks.length > 1 ? 's' : ''} (dernière : ${bkLine(bks[0]!)})`);
    else if (prevDays) parts.push(`🔁 On s'est déjà parlé (${prevDays} jour${prevDays > 1 ? 's' : ''} d'échanges depuis le ${dfr(c.first)})`);
    const nb = nextBooking(bks); if (nb) parts.push(`📅 Location à venir / en cours : ${bkLine(nb)}`);
    const pa = passportAlert(c, bks); if (pa) parts.push(pa);
    if (c.names.length && !isPhoneChat(c.name) && norm(c.name) !== norm(chat)) parts.push(`👤 ${c.name}`);
    if (c.facts.refused?.length) parts.push(`⛔ a refusé : ${c.facts.refused.slice(-2).map(x => x.replace(/\s*\(en réponse à.*$/, '')).join(' ; ')}`);
    if (c.facts.flags?.length) parts.push(`🚩 ${c.facts.flags.slice(-2).join(' ; ')}`);
    const open = c.promises.filter(p => !p.done && Date.now() - p.at < 30 * DAY);
    if (open.length) parts.push(`🤝 promis : « ${open.at(-1)!.text.slice(0, 90)} »`);
    return parts.join('\n');
  } catch { return ''; }
}

/** Une ligne « ce qu'il faut savoir » sur un client (rappel d'arrivée / retour). '' si rien. */
export async function clientOneLiner(nameOrPhone: string): Promise<string> {
  try {
    const c = await findClient(nameOrPhone); if (!c) return '';
    const bks = (await bookingsOf(c).catch(() => [] as Bk[]));
    const n = bks.filter(REAL_BK).length;
    const bits = [n > 1 ? `${n}e location chez nous` : '', passportAlert(c, bks), c.facts.family?.slice(0, 2).join(', ') ?? '', c.facts.prefs?.slice(0, 2).join(', ') ?? '',
      c.facts.flags?.length ? `🚩 ${c.facts.flags.slice(-1)[0]}` : '', c.face ? 'visage connu (photo → je confirme que c\'est lui)' : ''].filter(Boolean);
    return bits.length ? `🧠 ${bits.join(' · ')}` : '';
  } catch { return ''; }
}

/** Le brouillon repropose-t-il une voiture qu'il a refusée ? → avertissement pour Kouider (ou ''). */
export async function refusalWarning(ch: Ch, chat: string, draft: string): Promise<string> {
  try {
    const r = await resolve(ch, chat, false); if (!r || !draft) return '';
    const refused = (r.c.facts.refused ?? []).map(x => x.replace(/\(en réponse à.*$/, '')).join(' ').toLowerCase();
    if (!refused) return '';
    const { data: cars } = await supabase.from('cars').select('name').limit(80);
    const models = [...new Set((cars ?? []).map(x => String((x as { name?: string }).name ?? '').toLowerCase().split(/\s+/).find(w => w.length >= 3 && !/^(renault|peugeot|dacia|fiat|hyundai|kia|citroen|citroën|toyota|seat|skoda|volkswagen|vw)$/.test(w)) ?? '').filter(Boolean))];
    const hit = models.filter(m => refused.includes(m) && draft.toLowerCase().includes(m));
    return hit.length ? `⚠️ Attention : la réponse parle de ${hit.join(', ')} alors qu'il l'avait refusé(e) avant.` : '';
  } catch { return ''; }
}

/** Une promesse de FIK (« on vous rappelle demain ») a été tenue : on écrit au client → promesses ouvertes closes. */
export function closePromises(ch: Ch, chat: string): Promise<void> {
  return serial(async () => {
    const r = await resolve(ch, chat, false); if (!r) return;
    let changed = false;
    for (const p of r.c.promises) if (!p.done && Date.now() - p.at > 60_000) { p.done = true; changed = true; }
    if (changed) await saveClient(r.c, r.idx);
  }).catch(() => {});
}

// ── Tri IA : messages → faits (la nuit, quelques clients par appel, quota gratuit) ─────────────────────────────
interface Extract { summary?: string; lang?: string; from?: string; job?: string; family?: string[]; prefs?: string[]; cars?: string[]; dates?: string[]; quoted?: string[]; refused?: string[]; flags?: string[]; notes?: string[]; referral?: string; full_name?: string }
export async function refreshFacts(c: Client): Promise<boolean> {
  const fresh = c.msgs.filter(m => m.at > c.factsAt);
  if (!fresh.length) return false;
  const talk = c.msgs.slice(-80).map(m => `[${dfr(m.at)}] ${m.dir === 'in' ? 'CLIENT' : 'FIK'} : ${m.text.slice(0, 400)}`).join('\n');
  const raw = await ai(`Tu tiens la fiche d'un client de FIK Conciergerie (location de voitures à Oran). Voici la fiche actuelle (JSON) puis TOUTE la discussion (WhatsApp/TikTok).
Mets la fiche à jour : garde ce qui est encore vrai, ajoute chaque nouveau détail utile pour lui répondre plus tard comme quelqu'un qui se souvient de tout.
Fiche actuelle : ${JSON.stringify(c.facts).slice(0, 3000)}
Discussion :
${talk.slice(-9000)}

Réponds UNIQUEMENT ce JSON (listes courtes, phrases courtes, en français, dates JJ/MM/AAAA) :
{"summary":"qui c'est en 2 phrases DATÉES au passé (d'où il vient, ce qu'il a loué/demandé et quand, comment ça s'est passé) — jamais « en cours » ni « actuellement »","full_name":"nom complet s'il l'a donné, sinon vide","lang":"langue et alphabet dans lesquels il écrit","from":"ville/pays où il vit si dit","job":"","family":["proches cités : femme, enfants (prénom/âge), 2e conducteur…"],"prefs":["préférences : boîte auto, 7 places, siège bébé, diesel…"],"cars":["voitures demandées ou louées"],"dates":["dates demandées : 12/12/2026 → 20/12/2026"],"quoted":["prix que FIK lui a DÉJÀ donnés avec la date : Clio 28 €/j (12/11/2026)"],"refused":["ce qu'il a REFUSÉ ou dit ne pas vouloir, avec la raison : Duster refusé, trop cher (12/11/2026)"],"flags":["alertes pour FIK : âge < 35 refusé, n'a pas payé, ton agressif… (vide si rien)"],"notes":["tout autre détail : vol, heure d'arrivée, hôtel, occasion (mariage), habitudes"],"referral":"de la part de qui, si dit"}
N'invente RIEN : seulement ce qui est écrit dans la discussion. Un refus = le CLIENT a dit non à quelque chose de précis.`, { max: 1500 }).catch(() => '');
  const o = jsonOf<Extract>(raw);
  if (!o) return false;
  const f = c.facts;
  const lst = (k: 'family' | 'prefs' | 'cars' | 'dates' | 'quoted' | 'refused' | 'flags' | 'notes', cap: number) => {
    const arr = [...(o[k] ?? []).filter(x => typeof x === 'string' && x.trim())];
    // les refus captés en direct (avec la citation) restent tant que l'IA n'a pas mieux
    for (const x of f[k] ?? []) if (!arr.some(y => norm(y) === norm(x)) && (k === 'refused' ? /«/.test(x) && arr.length < 3 : false)) arr.push(x);
    if (arr.length) f[k] = arr.slice(-cap);
  };
  lst('family', 8); lst('prefs', 10); lst('cars', 10); lst('dates', 8); lst('quoted', 10); lst('refused', 10); lst('flags', 6); lst('notes', 15);
  for (const k of ['summary', 'lang', 'from', 'job', 'referral'] as const) if (o[k]?.trim()) f[k] = o[k]!.trim();
  if (o.full_name && norm(o.full_name).split(' ').length >= 2) { addU(c.names, o.full_name); if (isPhoneChat(c.name) || /^client\b/i.test(c.name)) c.name = o.full_name; }
  c.factsAt = Date.now();
  return true;
}

/** Même numéro de passeport sur 2 fiches = même personne → fusion (sûr). Renvoie le nombre de fusions. */
export function mergeSamePassport(): Promise<number> {
  return serial(async () => {
    const idx = await loadIdx(); const seen = new Map<string, Client>(); let n = 0;
    for (const e of [...idx]) {
      const c = await loadClient(e.id); const num = String(c?.passport?.number ?? '').replace(/\s/g, '').toUpperCase();
      if (!c || num.length < 6) continue;
      const a = seen.get(num);
      if (a) { const m = await merge(a, c, idx); await kvPut(KEY(m.id), m); seen.set(num, m); n++; } else seen.set(num, c);
    }
    if (n) { for (const c of seen.values()) await saveClient(c, idx); }
    return n;
  });
}

/** 07:20 : promesses faites à un client depuis plus de 20 h sans aucun message de FIK depuis → rappel à Kouider (message du matin). */
export async function jobClientPromises(): Promise<string> {
  const idx = await loadIdx(); const late: string[] = [];
  for (const e of idx.filter(x => Date.now() - x.last < 10 * DAY)) {
    const c = await loadClient(e.id); if (!c) continue;
    for (const p of c.promises.filter(p => !p.done && Date.now() - p.at > 20 * 3600_000 && Date.now() - p.at < 7 * DAY)) {
      if (c.msgs.some(m => m.dir === 'out' && m.at > p.at + 60_000)) { p.done = true; continue; }
      late.push(`• ${c.name} : « ${p.text.slice(0, 120)} » (${dfr(p.at)})`);
    }
  }
  if (!late.length) return 'aucune promesse en retard';
  const { tg } = await import('./ai-util.js');
  await tg(`🤝 Promesses faites à des clients, pas encore tenues :\n${late.slice(0, 8).join('\n')}\n\nDis « lis WhatsApp X » pour lui répondre, ou « c'est fait pour X ».`);
  return `${late.length} promesse(s) rappelée(s)`;
}

/** Job de nuit : met à jour les fiches qui ont de nouveaux messages (au plus `max`). */
export async function jobClientMemory(max = 40): Promise<string> {
  const merged = await mergeSamePassport().catch(() => 0);
  const idx = await loadIdx();
  let done = 0, seen = 0;
  for (const e of idx.sort((a, b) => b.last - a.last)) {
    if (done >= max) break;
    const c = await loadClient(e.id); if (!c || !c.msgs.some(m => m.at > c.factsAt)) continue;
    seen++;
    if (await refreshFacts(c).catch(() => false)) { await serial(async () => { const cur = await loadClient(c.id); if (!cur) return; cur.facts = c.facts; cur.factsAt = c.factsAt; cur.names = c.names; cur.name = c.name; await saveClient(cur); }); done++; }
  }
  return `${done}/${seen} fiche(s) client mises à jour (${idx.length} au total, ${merged} doublon(s) fusionné(s))`;
}

// ── Visage (passeport) ──────────────────────────────────────────────────────────────────────────────────────────
/** Photo de passeport / carte d'identité → empreinte du visage sur le VPS (via le PC cloud). Silencieux si hors ligne. */
export async function enrollFaceFromDoc(q: { name: string; phone?: string | null; url?: string; b64?: string }): Promise<boolean> {
  try {
    if (!q.url && !q.b64) return false;
    const id = await linkIdentity({ name: q.name, phone: q.phone ?? undefined }); if (!id) return false;
    const { isCloudPcOnline, cloudEmit } = await import('../actions/handlers/cloudpc-relay.js');
    if (!isCloudPcOnline()) return false;
    const c = await loadClient(id);
    const r = await cloudEmit<{ ok: boolean; n?: number; error?: string }>('cloud:face_enroll', { id, name: c?.name || q.name, url: q.url, b64: q.b64 }, 60_000);
    if (!r.ok) { console.log(`[cmem] visage ${q.name} : ${r.error ?? 'aucun visage'}`); return false; }
    await serial(async () => { const cur = await loadClient(id); if (!cur) return; cur.face = { at: new Date().toISOString(), n: r.n ?? 1 }; await saveClient(cur); });
    return true;
  } catch (e) { console.warn('[cmem] visage:', e instanceof Error ? e.message : e); return false; }
}

// ── Fiche complète pour Kouider ─────────────────────────────────────────────────────────────────────────────────
export async function clientCard(c: Client, withMsgs = 15): Promise<string> {
  const [bks, docs, intel] = await Promise.all([bookingsOf(c).catch(() => []), docsOf(c).catch(() => []), intelOf(c).catch(() => null)]);
  const f = c.facts;
  const L: string[] = [`👤 ${c.name}${c.names.length > 1 ? ` (aussi : ${c.names.filter(n => n !== c.name).join(', ')})` : ''}`];
  if (c.phones.length) L.push(`📞 ${c.phones.join(' · ')}`);
  if (c.said?.length) L.push(`📱 A écrit ce numéro (pas vérifié) : ${c.said.slice(-3).join(' · ')}`);
  if (c.tt.length) L.push(`🎵 TikTok : ${c.tt.join(', ')}`);
  if (c.emails.length) L.push(`✉️ ${c.emails.join(', ')}`);
  L.push(c.first ? `🗓️ 1er message ${dfr(c.first)} · dernier ${dfr(c.last)} · ${c.msgs.length} message(s) gardé(s)` : '🗓️ Aucun message gardé (connu par ses réservations / papiers).');
  if (f.summary) L.push(`\n${f.summary}`);
  const real = bks.filter(REAL_BK);
  L.push(real.length ? `\n🚗 Locations (${real.length}) :\n${real.map(b => `• ${bkLine(b)}${b.payment_status ? ` · ${String(b.payment_status).toLowerCase()}` : ''}`).join('\n')}` : '\n🚗 Pas encore de location chez nous.');
  const nb = nextBooking(bks as Bk[]); if (nb) L.push(`📅 Prochaine location : ${bkLine(nb)}`);
  const pa = passportAlert(c, bks as Bk[]); if (pa) L.push(`⚠️ ${pa}`);
  const canceled = bks.filter(b => !REAL_BK(b)); if (canceled.length) L.push(`❌ Annulées : ${canceled.map(bkLine).join(' ; ')}`);
  const pp = docs.find(d => /passport|passeport|identit/i.test(d.type))?.extracted_data as Record<string, unknown> | undefined;
  if (pp || c.passport) {
    const g = (k: string) => String(pp?.[k] ?? '').trim();
    L.push(`🛂 Passeport${g('nationalite') || c.passport?.nationality ? ` ${g('nationalite') || c.passport?.nationality}` : ''}${g('date_naissance') || c.passport?.birth ? ` · né le ${g('date_naissance') || c.passport?.birth}` : ''}${g('date_expiration') || c.passport?.expiry ? ` · expire ${g('date_expiration') || c.passport?.expiry}` : ''}`);
  }
  if (docs.length) L.push(`📁 Papiers au dossier : ${[...new Set(docs.map(d => d.type))].join(', ')}`);
  L.push(c.face ? `🙂 Visage connu (appris du passeport le ${dfr(c.face.at)}) : envoie-moi une photo de lui et je te dis si c'est bien lui.` : '🙂 Visage pas encore appris (il faut la photo du passeport).');
  const row = (label: string, a?: string[]) => { if (a?.length) L.push(`${label} ${a.join(' ; ')}`); };
  if (f.lang) L.push(`🗣️ ${f.lang}`); if (f.from) L.push(`📍 Vit à ${f.from}`); if (f.job) L.push(`💼 ${f.job}`);
  row('👨‍👩‍👧 Proches :', f.family); row('⭐ Préférences :', f.prefs); row('🚙 Voitures demandées :', f.cars); row('📅 Dates demandées :', f.dates);
  row('💶 Prix donnés :', f.quoted); row('⛔ A refusé :', f.refused); row('🚩 Alertes :', f.flags); row('📝 Détails :', f.notes);
  if (f.referral) L.push(`🤝 De la part de ${f.referral}`);
  const open = c.promises.filter(p => !p.done); if (open.length) L.push(`🤝 Promesses en cours : ${open.slice(-3).map(p => `${dfr(p.at)} « ${p.text.slice(0, 100)} »`).join(' ; ')}`);
  if (intel?.notes) L.push(`🧠 Notes : ${String(intel.notes).slice(0, 400)}`);
  if (intel?.payment_reliability) L.push(`💳 Paiement : ${intel.payment_reliability}`);
  if (withMsgs && c.msgs.length) L.push(`\n💬 Derniers messages :\n${c.msgs.slice(-withMsgs).map(m => `${dfr(m.at)} ${m.ch === 'tt' ? '🎵' : m.ch === 'wa' ? '📲' : '🌐'} ${m.dir === 'in' ? 'Lui' : 'FIK'} : ${m.text.slice(0, 200)}`).join('\n')}`);
  return L.join('\n');
}

/** Outil `memoire_client` (Kouider) : fiche, recherche, liste, notes, refus, oubli, clients qui reviennent. */
export async function memoireClientTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'fiche');
  const who = String(input['client'] ?? input['name'] ?? input['phone'] ?? '').trim();
  const text = String(input['text'] ?? input['query'] ?? '').trim();
  if (action === 'liste') {
    const idx = (await loadIdx()).sort((a, b) => b.last - a.last);
    if (!idx.length) return 'Aucune fiche client pour le moment.';
    return `🧠 ${idx.length} client(s) en mémoire (les plus récents) :\n${idx.slice(0, 25).map(e => `• ${e.name}${e.phones[0] ? ` (${e.phones[0]})` : ''} — ${e.n ? `${e.n} msg, dernier ${dfr(e.last)}` : 'réservations/papiers'}${e.face ? ' 🙂' : ''}`).join('\n')}`;
  }
  if (action === 'cherche') {
    const q = norm(text || who); if (!q) return '❌ Que dois-je chercher ? (text)';
    const words = q.split(' ').filter(w => w.length >= 3);
    const idx = await loadIdx(); const hits: string[] = [];
    for (const e of idx) {
      const c = await loadClient(e.id); if (!c) continue;
      const hay = norm(`${JSON.stringify(c.facts)} ${c.msgs.map(m => m.text).join(' ')}`);
      const score = words.filter(w => hay.includes(w)).length;
      if (score && score >= Math.ceil(words.length * 0.6)) {
        const m = [...c.msgs].reverse().find(x => words.some(w => norm(x.text).includes(w)));
        hits.push(`• ${c.name}${c.phones[0] ? ` (${c.phones[0]})` : ''}${m ? ` — ${dfr(m.at)} « ${m.text.slice(0, 120)} »` : ''}`);
      }
    }
    return hits.length ? `🔎 ${hits.length} client(s) pour « ${text || who} » :\n${hits.slice(0, 20).join('\n')}` : `Aucun client trouvé pour « ${text || who} ».`;
  }
  if (action === 'doublons') {
    const merged = await mergeSamePassport().catch(() => 0);
    const { isCloudPcOnline, cloudEmit } = await import('../actions/handlers/cloudpc-relay.js');
    const r = isCloudPcOnline() ? await cloudEmit<{ ok: boolean; pairs?: Array<[string, string, number]> }>('cloud:face_dups', {}, 30_000).catch(() => null) : null;
    const all = r?.pairs ?? [];
    // ≥ 0,95 = la MÊME photo de papier enregistrée 2 fois sous 2 noms → même personne, fusion sûre
    let same = 0;
    for (const [a, b, sc] of all.filter(p => p[2] >= 0.95)) {
      const ca = await findClient(a), cb = await findClient(b);
      if (ca && cb && ca.id !== cb.id) { await serial(async () => { const idx = await loadIdx(); const m = await merge(ca, cb, idx); await saveClient(m, idx); }); await import('../actions/handlers/cloudpc-relay.js').then(m => m.cloudEmit('cloud:face_forget', { id: cb.id }, 20_000)).catch(() => {}); same++; void sc; }
    }
    const pairs = all.filter(p => p[2] < 0.95);
    if (same) return `✅ ${merged + same} fiche(s) en double fusionnée(s) (même passeport / même photo).` + (pairs.length ? `\n🙂 Visages ressemblants : ${pairs.map(([a, b, sc]) => `${a} ↔ ${b} (${Math.round(sc * 100)} %)`).join(' ; ')}` : '');
    return `${merged ? `✅ ${merged} fiche(s) en double fusionnée(s) (même n° de passeport).\n` : ''}`
      + (pairs.length ? `🙂 Visages très ressemblants (même personne ? ou frères — à toi de dire) :\n${pairs.map(([a, b, s]) => `• ${a} ↔ ${b} (${Math.round(s * 100)} %)`).join('\n')}\nDis « fusionne X et Y » si c'est la même personne.` : 'Aucun visage en double.');
  }
  if (action === 'fusionne') {
    const a = await findClient(who), b = await findClient(text);
    if (!a || !b || a.id === b.id) return '❌ Donne les deux clients (client = le 1er, text = le 2e).';
    await serial(async () => { const idx = await loadIdx(); const m = await merge(a, b, idx); await saveClient(m, idx); });
    await import('../actions/handlers/cloudpc-relay.js').then(m => m.cloudEmit('cloud:face_forget', { id: b.id }, 20_000)).catch(() => {});
    return `✅ ${b.name} fusionné dans la fiche de ${a.name}.`;
  }
  if (action === 'reviennent') {
    // Clients qui ont loué ce mois-ci (± 1 mois) une année d'avant → suggestion pour Kouider seulement, rien n'est envoyé
    const now = new Date(); const ms = [now.getMonth() + 1, now.getMonth() + 2].map(m => ((m - 1) % 12) + 1);
    const { data } = await supabase.from('bookings').select('client_name, client_phone, start_date, cars(name)').lt('start_date', `${now.getFullYear()}-01-01`).limit(500);
    const rows = ((data ?? []) as unknown as Bk[]).filter(b => b.start_date && ms.includes(Number(b.start_date.slice(5, 7))));
    if (!rows.length) return 'Aucun ancien client n\'avait loué à cette période les années d\'avant.';
    return `🔁 Ils avaient loué à cette période l'an dernier (à toi de voir si tu leur écris — je n'envoie rien) :\n${rows.slice(0, 15).map(b => `• ${b.client_name}${b.client_phone ? ` (${b.client_phone})` : ''} — ${bkLine(b)}`).join('\n')}`;
  }
  if (!who) return '❌ De quel client parles-tu ? (client = nom, numéro ou pseudo TikTok)';
  let c = await findClient(who);
  if (!c && action === 'fiche') {
    // Pas encore de fiche mémoire : peut-être un ancien client des réservations → on crée la fiche depuis la résa
    const { data } = await supabase.from('bookings').select('client_name, client_phone').or(`client_name.ilike.%${who.replace(/[,()%]/g, ' ')}%,client_phone.ilike.%${phoneKey(who).slice(-8) || '§§§'}%`).limit(1);
    const b = data?.[0] as { client_name?: string; client_phone?: string } | undefined;
    if (b?.client_name) { const id = await linkIdentity({ name: b.client_name, phone: b.client_phone ?? undefined }); c = id ? await loadClient(id) : null; }
  }
  if (!c) return `Je n'ai aucune trace de « ${who} » (ni message, ni réservation). Donne-moi son numéro ou son pseudo TikTok.`;
  if (action === 'fiche') {
    if (c.msgs.some(m => m.at > c!.factsAt) && Date.now() - c.factsAt > 3600_000 && await refreshFacts(c).catch(() => false)) {
      const cc = c; await serial(async () => { const cur = await loadClient(cc.id); if (!cur) return; cur.facts = cc.facts; cur.factsAt = cc.factsAt; cur.names = cc.names; cur.name = cc.name; await saveClient(cur); });
    }
    // 16/12 : conseil « dis-lui qu'une voiture l'attend » → contraire à sa règle (seul Houari sait ce qui est libre)
    return `${await clientCard(c, Number(input['messages'] ?? 15))}\n\n[Si tu conseilles un message à ce client : ne promets JAMAIS une voiture (« une voiture t'attend », « on a », « disponible ») → demande ses dates, on vérifie et on revient vers lui.]`;
  }
  if (action === 'messages') return c.msgs.length ? `💬 ${c.name} — ${c.msgs.length} message(s) :\n${c.msgs.slice(-Number(input['messages'] ?? 40)).map(m => `${dfr(m.at)} ${m.ch === 'tt' ? '🎵' : m.ch === 'wa' ? '📲' : '🌐'} ${m.dir === 'in' ? 'Lui' : 'FIK'} : ${m.text.slice(0, 300)}`).join('\n')}` : `Aucun message gardé pour ${c.name}.`;
  if (action === 'promesse_faite') {
    const id = c.id; await serial(async () => { const cur = await loadClient(id); if (!cur) return; cur.promises.forEach(p => { p.done = true; }); await saveClient(cur); });
    return `✅ Promesses à ${c.name} cochées.`;
  }
  if (action === 'note' || action === 'refus' || action === 'alerte') {
    if (!text) return '❌ Quoi retenir ? (text)';
    const id = c.id;
    await serial(async () => {
      const cur = await loadClient(id); if (!cur) return;
      const k = action === 'refus' ? 'refused' : action === 'alerte' ? 'flags' : 'notes';
      cur.facts[k] ??= []; addU(cur.facts[k]!, `${text} (${dfr(Date.now())}, dit par Kouider)`);
      await saveClient(cur);
    });
    return `✅ Retenu pour ${c.name} : ${text}`;
  }
  if (action === 'oublie') {
    if (input['confirm'] !== true) return `⚠️ Ça efface TOUT ce que je sais de ${c.name} (${c.msgs.length} messages, fiche, visage). Redis « oui efface ${c.name} » pour confirmer (confirm=true).`;
    const id = c.id, name = c.name;
    await serial(async () => { const idx = await loadIdx(); await kvPut(KEY(id), null); await kvPut(IDX, idx.filter(x => x.id !== id)); });
    await import('../actions/handlers/cloudpc-relay.js').then(m => m.cloudEmit('cloud:face_forget', { id }, 20_000)).catch(() => {});
    return `🗑️ ${name} oublié (messages, fiche et visage effacés). Ses réservations restent dans la comptabilité.`;
  }
  return '❌ action inconnue (fiche, messages, cherche, liste, note, refus, alerte, promesse_faite, doublons, fusionne, reviennent, oublie)';
}

/** 17/12 : une location en cours ou à venir → jamais « on est complet » à ce client. Base muette = on ne sait pas → vrai. */
export async function hasUpcomingBooking(ch: Ch, chat: string): Promise<boolean> {
  try {
    if (!(await import('./db-breaker.js')).dbReachable()) return true;
    const r = await resolve(ch, chat, false); if (!r) return false;
    const today = new Date().toISOString().slice(0, 10);
    return (await bookingsOf(r.c)).filter(REAL_BK).some(b => String(b.end_date ?? '').slice(0, 10) >= today);
  } catch { return true; }
}
/** 02/01 : une voiture est-elle VRAIMENT bloquée pour lui (acompte reçu, location en cours) ? Accepté sans acompte = non. */
export async function hasHeldBooking(ch: Ch, chat: string): Promise<boolean> {
  const r = await resolve(ch, chat, false); if (!r) return false;
  const [{ isHeld }, { loadRules }] = await Promise.all([import('./hold.js'), import('./rental-rules.js')]); await loadRules();
  const today = new Date().toISOString().slice(0, 10);
  return (await bookingsOf(r.c)).some(b => String(b.end_date ?? '').slice(0, 10) >= today && isHeld(b));
}
/**
 * 07/12 Kouider : « Dzaryx ne doit JAMAIS répondre seul à un client avec qui on a déjà parlé sans mon accord ».
 * Déjà parlé = la fiche garde une réponse de FIK qui n'est pas un message automatique de Dzaryx (isBot), ou une location.
 * Retourne la raison (pour Telegram / les logs), '' si c'est un nouveau client.
 */
export async function priorHumanContact(ch: Ch, chat: string, isBot: (text: string) => boolean): Promise<string> {
  try {
    const r = await resolve(ch, chat, false); if (!r) return '';
    const c = r.c;
    const human = c.msgs.filter(m => m.dir === 'out' && !isBot(m.text));
    if (human.length) return `FIK lui a déjà répondu (${human.length} message${human.length > 1 ? 's' : ''}, dès le ${dfr(human[0]!.at)})`;
    const bks = (await bookingsOf(c).catch(() => [] as Bk[])).filter(REAL_BK);
    if (bks.length) return `déjà client (${bks.length} location${bks.length > 1 ? 's' : ''})`;
    // il écrit le numéro d'un client connu : c'est peut-être lui, peut-être pas → Kouider décide, Dzaryx ne répond pas seul
    for (const p of c.said ?? []) {
      const k = phoneKey(p); if (!k) continue;
      if (r.idx.some(x => x.id !== c.id && x.phones.some(y => phoneKey(y) === k))) return 'il a écrit le numéro d\'un client connu (à vérifier)';
      if ((await bookingsOf({ ...c, phones: [p], names: [] }).catch(() => [] as Bk[])).length) return 'il a écrit le numéro d\'un client connu (à vérifier)';
    }
    return '';
  } catch { return ''; }
}
