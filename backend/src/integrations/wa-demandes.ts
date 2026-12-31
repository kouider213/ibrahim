// 24/11 Kouider : « les demandes WhatsApp vont dans les DEMANDES aussi » (avant : seulement celles du site).
// Une fiche par discussion WhatsApp tant qu'elle est ouverte ; un nouveau message du même client met la fiche à jour.
// Stockage : app_kv (clé wa:demandes ; tt:demandes pour TikTok, 24/11), pas de table Supabase à créer.
import { datesOver } from './demande-wait.js';
import { minAgeAny } from './rental-rules.js';
import { isGoodbye } from './client-signals.js';
import { kvGet, kvSet } from './app-store.js';
import { inAssociateContext, assocSince } from '../auth/associate.js';
import { itemMode, chatId, sectionOpen } from '../auth/assoc-scope.js';

export interface WaDemande {
  id: string; chat: string; phone?: string; text: string; status: string;
  lang: 'fr' | 'ar' | 'en'; created_at: string; updated_at: string; count: number;
  via?: 'dm' | 'comment'; video?: string;   // TikTok : message privé ou commentaire (+ vidéo commentée)
  replied_at?: string;   // 27/11 : heure de NOTRE dernière réponse — le client réécrit après (updated_at > replied_at) = vraiment à traiter
}
export type Channel = 'whatsapp' | 'tiktok';

const KEYS: Record<Channel, string> = { whatsapp: 'wa:demandes', tiktok: 'tt:demandes' };
const MAX = 200;
export const WA_CLOSED = new Set(['conclu', 'perdu', 'refusé', 'sans suite']);

const DAYS60 = 60 * 86_400_000;
/** 20/12 : un client refusé qui réécrit = UNE fiche (5 personnes comptaient pour 11 refus). La plus récente garde tout ; les autres statuts ne bougent pas. */
export function mergeRefused(list: WaDemande[]): WaDemande[] {
  const out: WaDemande[] = [];
  for (const d of [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const k = d.status === 'refusé' && (d.via ?? 'dm') === 'dm' ? out.find(x => x.status === 'refusé' && (x.via ?? 'dm') === 'dm' && sameClient(x.chat, d.chat) && Date.parse(d.created_at) - Date.parse(x.updated_at) < DAYS60) : undefined;
    if (!k) { out.push({ ...d }); continue; }
    if (!k.text.includes(d.text)) { k.text = `${k.text}\n${d.text}`.slice(-800); k.count += d.count; }
    if (d.updated_at > k.updated_at) k.updated_at = d.updated_at;
    if ((d.replied_at ?? '') > (k.replied_at ?? '')) k.replied_at = d.replied_at;
  }
  return out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

async function all(ch: Channel = 'whatsapp'): Promise<WaDemande[]> {
  try { const r = await kvGet(KEYS[ch]); return r ? mergeRefused(JSON.parse(r) as WaDemande[]) : []; } catch { return []; }
}
async function save(list: WaDemande[], ch: Channel = 'whatsapp'): Promise<void> {
  await kvSet(KEYS[ch], JSON.stringify(list.slice(0, MAX)));
}

/** Le texte du client ressemble à une demande (location, prix, dispo, achat, import…) ? */
export function looksLikeDemande(text: string): boolean {
  return /voiture|v[ée]hicule|louer|location|ch[3e7h]?al|che3al|شحال|kayen|loto|tomobil|tonobil|clio|boite|boîte|places|semaine|jours|disponib|r[ée]serv|dispo|prix|tarif|combien|devis|achat|acheter|import|appart|logement|s[ée]jour|aéroport|aeroport|kra|كراء|طوموبيل|لوطو|سيارة|حجز|سعر|rent\b|rental|price|booking/i.test(text);
}

function phoneOf(chat: string): string | undefined {
  return /^\+?[\d\s().-]{8,}$/.test(chat) ? chat.replace(/[^\d+]/g, '') : undefined;
}
function langOf(text: string): WaDemande['lang'] {
  if (/[؀-ۿ]/.test(text)) return 'ar';
  if (/\b(hello|hi|car|rent|price|please|available)\b/i.test(text) && !/\b(bonjour|voiture|prix|merci)\b/i.test(text)) return 'en';
  return 'fr';
}

/** Ajoute ou met à jour la demande WhatsApp de ce client. status = 'refusé' pour un refus d'âge. */
export async function recordWaDemande(chat: string, text: string, status = 'nouveau'): Promise<void> {
  if (await import('./client-test.js').then(m => m.isTestChat(chat)).catch(() => false)) return;   // 26/12 mode test client
  await recordDemande('whatsapp', chat, text, status);
}

/** Même chose pour n'importe quel canal. `at` = date réelle du message (reprise de l'historique). */
// Plusieurs messages arrivent en même temps (reprise TikTok : 5 d'un coup → 1 seul gardé) : on écrit l'un après l'autre.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}

export function recordDemande(ch: Channel, chat: string, text: string, status = 'nouveau',
  extra: { via?: WaDemande['via']; video?: string; at?: string } = {}): Promise<boolean> {
  // 26/11 : « de la part de X » → X devient client prioritaire (priority-referral)
  void import('./priority-referral.js').then(m => m.detectReferral(chat, text)).catch(() => {});
  return serial(() => recordDemandeNow(ch, chat, text, status, extra)).then(ok => { if (ok) void import('./assoc-notifs.js').then(m => m.assocSoon()).catch(() => {}); return ok; });
}

async function recordDemandeNow(ch: Channel, chat: string, text: string, status: string,
  extra: { via?: WaDemande['via']; video?: string; at?: string }): Promise<boolean> {
  const clean = text.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, 500);
  if (!chat || !clean) return false;
  if (await isIgnoredChat(ch, chat)) return false;   // 08/12 : supprimé par Kouider → jamais repris
  const list = await all(ch);
  const now = extra.at || new Date().toISOString();
  let i = list.findIndex(d => d.chat.toLowerCase() === chat.toLowerCase() && !WA_CLOSED.has(d.status) && (d.via ?? 'dm') === (extra.via ?? 'dm'));
  // 17/12 : refusé à 25 ans, il répond « mais c'est pas possible » → une NOUVELLE demande se créait et devenait la priorité du Grand Coach.
  // Refusé = reste refusé (son message est ajouté à sa fiche), sauf s'il écrit un autre âge ≥ 35 : là c'est Kouider qui tranche (alerte).
  if (i < 0 && (status === 'nouveau' || status === 'refusé') && (extra.via ?? 'dm') === 'dm') {
    const r = list.findIndex(d => sameClient(d.chat, chat) && d.status === 'refusé' && Date.parse(now) - Date.parse(d.updated_at) < DAYS60);
    if (r >= 0 && (status === 'refusé' || !(await saysOldEnough(clean)))) { i = r; status = 'refusé'; }
  }
  if (i >= 0) {
    const d = list[i]!;
    if (d.text.endsWith(clean)) {   // même message signalé deux fois (seul le statut peut changer : « sans suite »)
      if (status === 'nouveau' || d.status === status) return false;
      d.status = status; await save(list, ch); return true;
    }
    d.text = `${d.text}\n${clean}`.slice(-800);
    d.updated_at = now; d.count += 1;
    if (status !== 'nouveau') d.status = status;
    list.splice(i, 1); list.unshift(d);
  } else {
    list.unshift({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, chat, phone: ch === 'whatsapp' ? phoneOf(chat) : undefined,
      text: clean, status, lang: langOf(clean), created_at: now, updated_at: now, count: 1,
      ...(extra.via ? { via: extra.via } : {}), ...(extra.video ? { video: extra.video } : {}) });
  }
  list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  await save(list, ch);
  return true;
}

/** L'associé ne voit que les clients confiés par Kouider (ou tout, depuis son arrivée, si la rubrique est ouverte), jamais ses ventes privées. */
export async function listWaDemandes(ch: Channel = 'whatsapp'): Promise<WaDemande[]> {
  const list = await all(ch);
  if (!inAssociateContext()) return list;
  const { isPrivate } = await import('./team-fik.js'), { visiblePhone } = await import('./supabase.js');
  const every = sectionOpen('demandes') || sectionOpen('whatsapp'), since = assocSince();
  return list.filter(d => (itemMode('chat', chatId(ch, d.chat)) || visiblePhone(d.phone) || (every && d.updated_at >= since)) && !isPrivate(`${d.chat} ${d.text}`));
}

export function updateWaDemande(id: string, status: string, ch: Channel = 'whatsapp'): Promise<boolean> {
  return serial(async () => {
  const list = await all(ch);
  const d = list.find(x => x.id === id);
  if (!d) return false;
  d.status = status;
  if (status === 'contacté') d.replied_at = new Date().toISOString();
  await save(list, ch);
  return true;
  });
}

export function deleteWaDemande(id: string, ch: Channel = 'whatsapp'): Promise<boolean> {
  return serial(async () => {
  const list = await all(ch);
  const next = list.filter(x => x.id !== id);
  if (next.length === list.length) return false;
  await save(next, ch);
  return true;
  });
}

async function saysOldEnough(text: string): Promise<boolean> {
  const wa = await import('./whatsapp-web.js');
  const a = wa.birthDateAge(text) ?? wa.clientAge(text);
  return a !== null && a >= minAgeAny();
}

/** Même client ? Nom de discussion identique, ou mêmes 9 derniers chiffres pour un numéro. */
export function sameClient(a: string, b: string): boolean {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const da = a.replace(/\D/g, ''), db = b.replace(/\D/g, '');
  return da.length >= 9 && db.length >= 9 && da.slice(-9) === db.slice(-9);
}

/** 24/11 : statut mis à jour tout seul — réponse WhatsApp envoyée → « contacté » ; réservation créée → « conclu ».
 *  Seulement si la demande est encore à un statut de `from` (on ne rouvre jamais une demande close). */
export function markDemande(chatOrPhone: string, status: string, from: string[], ch: Channel = 'whatsapp'): Promise<boolean> {
  return serial(async () => {
    if (!chatOrPhone) return false;
    const list = await all(ch);
    const d = list.find(x => sameClient(x.chat, chatOrPhone) && (from.includes(x.status) || (status === 'contacté' && x.status === 'contacté')));   // nouvelle réponse → replied_at rafraîchi
    if (!d) return false;
    d.status = status;
    if (status === 'contacté') d.replied_at = new Date().toISOString();
    await save(list, ch);
    return true;
  });
}

/** Titre d'une demande : la dernière vraie demande du client (pas « Non merci » ni « [photo] »). */
export function demandeTitle(text: string): string {
  const some = text.split('\n').filter(l => !/^\[/.test(l)), said = some.filter(l => !isGoodbye(l)), lines = said.length ? said : some;
  const pick = [...lines].reverse().find(l => looksLikeDemande(l)) ?? [...lines].reverse().find(l => l.length >= 20) ?? lines[lines.length - 1];
  return (pick || 'Message').slice(0, 140);
}

/** 24/11 Kouider : « relance pas les anciens messages, note-les en sans suite ». Demande ouverte sans nouveau message
 *  depuis `days` jours → « sans suite » (rangée dans les terminées, jamais relancée automatiquement). */
export function archiveStale(days = 30): Promise<number> {
  return serial(async () => {
    let n = 0;
    for (const ch of ['whatsapp', 'tiktok'] as Channel[]) {
      const list = await all(ch);
      let changed = false;
      for (const d of list) if (!WA_CLOSED.has(d.status) && (datesOver(d) || Date.now() - Date.parse(d.updated_at) > (d.status === 'nouveau' ? 60 : days) * 86_400_000))   /* 31/12 : jamais répondu = reste visible 60 jours */ { d.status = 'sans suite'; changed = true; n++; }
      if (changed) await save(list, ch);
    }
    return n;
  });
}

// ── 08/12 Kouider : « Dzaryx me parle à chaque fois d'un message TikTok de Sirine qui n'existe pas, supprime ce truc ».
// Supprimer = toutes les fiches de cette discussion partent ET le nom va dans une liste « ignorés » (kv tt:ignore / wa:ignore) :
// si TikTok ou WhatsApp la refait remonter, elle n'est plus jamais reprise (ni Telegram, ni relance, ni vocal du matin).
const IGN: Record<Channel, string> = { whatsapp: 'wa:ignore', tiktok: 'tt:ignore' };
/** Nom sans emoji/accents/espaces : « Sherine💍 » → « sherine ». */
export const chatKey = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]!; d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length]!;
}
/** « Sirine » trouve « Sherine💍 » (orthographe à l'oral ou au clavier). */
export function chatMatches(chat: string, query: string): boolean {
  const a = chatKey(chat), q = chatKey(query);
  if (a.length < 3 || q.length < 3) return false;   // « S » ne doit pas trouver « Sirine »
  if (a.includes(q) || q.includes(a)) return true;
  return lev(a, q) <= (q.length >= 6 ? 2 : 1);
}
export async function ignoredChats(ch: Channel): Promise<string[]> {
  try { return JSON.parse((await kvGet(IGN[ch])) ?? '[]') as string[]; } catch { return []; }
}
export async function isIgnoredChat(ch: Channel, chat: string): Promise<boolean> {
  const k = chatKey(chat);
  return !!k && (await ignoredChats(ch)).includes(k);
}
/** 10/12 : UN seul client visé. Nom exact (ou numéro) d'abord ; sinon un seul nom approchant ; plusieurs → on demande.
 *  (« supprime Ali » effaçait aussi Khalil et Natalia, et les ignorait pour toujours.) */
export function pickChat(chats: Array<{ chat: string; phone?: string | null }>, query: string): { keys: Set<string>; ambiguous: string[] } {
  const q = chatKey(query), digits = query.replace(/\D/g, '');
  const byKey = new Map<string, string>();
  for (const c of chats) if (chatKey(c.chat)) byKey.set(chatKey(c.chat), c.chat);
  const exact = [...byKey.keys()].filter(k => k === q);
  const phone = digits.length >= 8 ? chats.filter(c => c.phone?.includes(digits)).map(c => chatKey(c.chat)) : [];
  if (exact.length || phone.length) return { keys: new Set([...exact, ...phone]), ambiguous: [] };
  const fuzzy = [...byKey.keys()].filter(k => chatMatches(byKey.get(k)!, query));
  if (fuzzy.length > 1) return { keys: new Set(), ambiguous: fuzzy.map(k => byKey.get(k)!) };
  return { keys: new Set(fuzzy), ambiguous: [] };
}
/** Demandes WA + TikTok de toutes les chaînes, pour choisir le client visé. */
export async function pickDemandeChat(query: string, only?: Channel): Promise<{ keys: Set<string>; ambiguous: string[] }> {
  const chats: Array<{ chat: string; phone?: string | null }> = [];
  for (const ch of (only ? [only] : ['tiktok', 'whatsapp']) as Channel[]) chats.push(...(await all(ch)));
  return pickChat(chats, query);
}
/** Supprime les demandes de ce client (WhatsApp + TikTok) et ne les reprend plus. Renvoie les noms supprimés ;
 *  si plusieurs clients différents correspondent, ne supprime rien et renvoie leurs noms dans `ambiguous`. */
export async function forgetChat(query: string, only?: Channel): Promise<Array<{ ch: Channel; chat: string; n: number }> & { ambiguous?: string[] }> {
  const out: Array<{ ch: Channel; chat: string; n: number }> & { ambiguous?: string[] } = [];
  const pick = await pickDemandeChat(query, only);
  if (pick.ambiguous.length) { out.ambiguous = pick.ambiguous; return out; }
  if (!pick.keys.size) return out;
  for (const ch of (only ? [only] : ['tiktok', 'whatsapp']) as Channel[]) {
    await serial(async () => {
      const list = await all(ch);
      const hit = new Map<string, number>();
      for (const d of list) if (pick.keys.has(chatKey(d.chat))) hit.set(d.chat, (hit.get(d.chat) ?? 0) + 1);
      if (!hit.size) return;
      await save(list.filter(d => !hit.has(d.chat)), ch);
      const ign = await ignoredChats(ch);
      for (const c of hit.keys()) { const k = chatKey(c); if (k && !ign.includes(k)) ign.push(k); }
      await kvSet(IGN[ch], JSON.stringify(ign.slice(-200)));
      for (const [chat, n] of hit) out.push({ ch, chat, n });
    });
  }
  return out;
}
