// Messages écrits envoyés à Kouider depuis le compte Telegram de Dzaryx.
// Le service tgcall (VPS) les récupère à chaque /api/call/pending (toutes les quelques secondes) et les envoie.
// Sert aux résultats qui arrivent après coup : mise à jour de Nexus, capture d'écran du PC demandée en appel…
import { kvDel, kvGet, kvGetStrict, kvSet } from '../integrations/app-store.js';
import { dndAllowsMessage, getDnd } from './dnd.js';
import { noteBackgroundMessage } from '../integrations/bg-context.js';

export interface TgOutMessage { text: string; image?: string; file?: { url: string; name: string; voice?: boolean }; album?: { url: string }[]; location?: { lat: number; lng: number; title: string; address: string } }   // image = JPEG en base64 ; file = lien que tgcall télécharge et envoie en document

const key = (actor: string) => `tg:outbox:${actor}`;
const MAX_IMAGE_B64 = 900_000;

async function read(actor: string): Promise<TgOutMessage[]> {
  try { return JSON.parse((await kvGet(key(actor))) ?? '[]') as TgOutMessage[]; }
  catch { return []; }
}

// « Ne pas déranger » (dnd.ts) : les messages pour Kouider attendent ici, puis partent d'un bloc à la fin du silence
const HELD_KEY = 'tg:outbox:held';
const HELD_MAX_AGE_MS = 4 * 3600_000;    // au-delà, l'info est périmée (« je te vois partir… ») : jetée
type Held = TgOutMessage & { at: number };

async function readHeld(): Promise<Held[]> {
  try { return (JSON.parse((await kvGet(HELD_KEY)) ?? '[]') as Held[]).filter(h => Date.now() - h.at < HELD_MAX_AGE_MS); }
  catch { return []; }
}

async function push(actor: string, m: TgOutMessage, passShield = false): Promise<void> {
  noteBackgroundMessage();
  // 05/12 : slice(0, N) peut couper un emoji en deux → demi-emoji refusé par Telegram (message de 20h00 perdu) → retiré
  if (m.text) m = { ...m, text: m.text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '') };
  // 09/11 : le bouclier famille (automatique) ne retient plus les messages des clients WhatsApp ; « ne me dérange pas » oui
  // 26/11 (Kouider : « Dzaryx m'a pas prévenu qu'il a partagé la vidéo ») : la réponse à SON choix (pub publiée à l'heure qu'il a
  // choisie) était gardée par le bouclier jusqu'à 22h30 → passShield la laisse passer (bouclier seulement, pas « ne me dérange pas »)
  const clientDuringShield = (passShield || /^(📲 WhatsApp|🌙 Gardien de nuit) — /u.test(m.text)) && (await getDnd())?.why === 'bouclier famille';
  if (actor === 'kouider' && !clientDuringShield && !(await dndAllowsMessage())) {
    const held = await readHeld();
    held.push({ ...m, at: Date.now() });
    await kvSet(HELD_KEY, JSON.stringify(held.slice(-15)), 86_400);
    return;
  }
  const list = await read(actor);
  list.push(m);
  await kvSet(key(actor), JSON.stringify(list.slice(-10)), 24 * 3600);
  if (actor === 'kouider' && m.text) { await logSent(m.text).catch(() => {}); await import('../integrations/topic-guard.js').then(t => t.noteSaid(m.text)).catch(() => {}); await import('../integrations/msg-tri.js').then(t => t.noteKind(m.text)).catch(() => {}); }
}

/** Journal des 3 dernières heures envoyées à Kouider : la Conscience s'en sert pour ne pas répéter. */
async function logSent(text: string): Promise<void> {
  let l: Array<{ at: number; text: string }> = [];
  try { l = JSON.parse((await kvGet('tg:sentlog')) ?? '[]') as Array<{ at: number; text: string }>; } catch { /* vide */ }
  l.push({ at: Date.now(), text: text.slice(0, 240) });
  await kvSet('tg:sentlog', JSON.stringify(l.filter(x => Date.now() - x.at < 3 * 3600_000).slice(-40)), 4 * 3600);
}

export async function queueTelegramMessage(text: string, image?: string, actor = 'kouider', file?: TgOutMessage['file'], bypassDigest = false, passShield = false): Promise<void> {
  noteBackgroundMessage();   // même rangé dans un message groupé, il a « parlé »
  if (actor === 'karim') actor = 'kouider';   // 18/12 : pub / montage lancé par l'associé → copie pour Kouider ; l'associé, lui, est prévenu dans l'app
  if (actor === 'kouider') {   // 21/11 : surnoms interdits (« mon rebeu ») retirés de tout ce qui part
    const bw = await import('../conversation/banned-words.js');
    text = bw.scrubBanned(text, await bw.loadBanned().catch(() => []));
    text = (await import('../conversation/family-guard.js')).scrubParentCalls(text);   // 05/12 parents sous son toit
  }
  if (actor === 'kouider') {   // 27/12 : type de message que Kouider a coupé ou rangé lui-même (msg-tri.ts)
    const mode = await import('../integrations/msg-tri.js').then(m => m.choiceFor(text)).catch(() => null);
    if (mode === 'off') { console.log(`[msg-tri] coupé par Kouider : ${text.slice(0, 50)}`); return; }
    if (mode === 'digest' && !image && !file) { await (await import('./digest.js')).addToDigest(text, true); return; }
  }
  if (actor === 'kouider' && !image && !file) {   // 27/12 : les bilans du dimanche soir = UN message à 21 h 15 (sunday.ts)
    const sun = await import('./sunday.js');
    if (sun.holdForSunday(text)) { try { await sun.addToSunday(text); return; } catch (e) { console.warn('[dimanche] pas gardé, envoyé :', e instanceof Error ? e.message : e); } }
  }
  if (actor === 'kouider' && !bypassDigest && !image && !file) {   // tri anti-bruit (digest.ts)
    const { routeOf, addToDigest, addToMorning } = await import('./digest.js');
    const route = routeOf(text);
    if (route === 'drop') return;
    if (route === 'digest') { await addToDigest(text); return; }
    if (route === 'morning') { await addToMorning(text); return; }
    if (route === 'app') { (await import('./mobile-push.js')).emitProactive(text.split('\n')[0]!, 'info', text); return; }
  }
  await push(actor, { text: text.slice(0, 4000), ...(image && image.length <= MAX_IMAGE_B64 ? { image } : {}), ...(file ? { file } : {}) }, passShield);
}

/** Album de photos (liens publics, ex. Cloudinary) : tgcall l'envoie par groupes de 10, légende sur la 1re. */
export async function queueTelegramAlbum(text: string, urls: string[], actor = 'kouider'): Promise<void> {
  await push(actor, { text: text.slice(0, 1000), album: urls.slice(0, 50).map(url => ({ url })) });
}

/** Point GPS (lieu épinglé, s'ouvre dans Maps/Waze) envoyé sur Telegram. */
export async function queueTelegramLocation(lat: number, lng: number, title: string, address: string, actor = 'kouider'): Promise<void> {
  await push(actor, { text: '', location: { lat, lng, title: title.slice(0, 100), address: address.slice(0, 200) } });
}

export async function takeTelegramMessages(actor: string): Promise<TgOutMessage[]> {
  const list = await read(actor);
  if (list.length) await kvSet(key(actor), '[]', 60);
  if (actor !== 'kouider' || !(await kvGet(HELD_KEY))) return list;
  if (await getDnd()) return list;                       // silence pas fini : les messages gardés attendent
  const held = await readHeld();
  await kvSet(HELD_KEY, '[]', 60);
  if (!held.length) return list;
  const t = (ts: number) => new Date(ts).toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
  // UN seul message récap (Kouider 20/10 : « il m'a envoyé plusieurs messages d'un coup ») : les textes sont regroupés,
  // seuls photos / fichiers / points GPS restent à part. Doublons et alertes sport d'un jour annulé jetés.
  const { isSportSkipped } = await import('../integrations/sport-coach.js');
  const { localNow } = await import('../integrations/morning-routine.js');
  const keep: Held[] = [];
  for (const h of held) {
    if (/^(🏋️|⏰ Ta séance|💪)/u.test(h.text) && await isSportSkipped(localNow(h.at).date).catch(() => false)) continue;
    if (!h.image && !h.file && !h.album && !h.location && keep.some(k => k.text === h.text)) continue;
    // Discussion WhatsApp déjà lue/traitée avec Kouider depuis (07/11 : 2 réponses différentes au même client) → jetée
    const wa = /^📲 WhatsApp — (.+?)(?: \(\d+ non lus\))?\n/u.exec(h.text);
    if (wa) { const done = Number(await kvGet(`wa:handled:${wa[1]!.toLowerCase()}`).catch(() => null) ?? 0); if (done > h.at) continue; }
    keep.push(h);
  }
  if (!keep.length) return list;
  const texts = keep.filter(h => !h.image && !h.file && !h.album && !h.location && h.text.trim());
  const media = keep.filter(h => h.image || h.file || h.album || h.location).map(({ at: _at, ...m }) => m);
  // « (06h19 → 06h19) » quand tout tient dans la même minute : une seule heure (22/10)
  const from = t(keep[0]!.at), to = t(keep[keep.length - 1]!.at);
  const head = `🔔 Pendant ton silence${from === to ? '' : ` (${from} → ${to})`}, j'ai gardé ça pour toi :`;
  // Les lignes d'agenda « • 06h20 … » déjà passées au moment de l'envoi sont retirées (le récap arrivait à 6h28 avec 6h20 et 6h30)
  const nowHm = t(Date.now());
  const fresh = (txt: string) => txt.split('\n').filter(l => { const m = /^\s*•\s*(\d{2}h\d{2})\s/.exec(l); return !m || m[1]! >= nowHm; }).join('\n');
  // Récap découpé en messages de 4000 caractères max : rien de ce qui a été gardé n'est perdu.
  const parts: string[] = [head];
  for (const h of texts) {
    const item = `• ${t(h.at)} — ${fresh(h.text).trim()}`.slice(0, 3900);
    if (parts[parts.length - 1]!.length + 2 + item.length > 4000) parts.push(item);
    else parts[parts.length - 1] += `\n\n${item}`;
  }
  // Plusieurs messages gardés : un récap clair « ce que tu as raté / ce qui compte aujourd'hui » (Kouider 22/10) ;
  // la liste brute reste le secours si l'IA ne répond pas.
  const clear = texts.length >= 2 ? await clearRecap(parts.join('\n\n')).catch(() => null) : null;
  return [...(clear ? [{ text: clear }] : parts.map(text => ({ text }))), ...media, ...list];
}

// 20/12 (veille hebdo, idée OpenClaw « un rappel survit à un redémarrage pendant l'envoi ») : la file était vidée AVANT la livraison.
// Réponse perdue en route (délai dépassé, redéploiement Railway) = messages perdus sans trace. Maintenant le lot donné reste
// « en vol » (mémoire + app_kv) jusqu'à ce que le service Telegram confirme l'avoir reçu ; sinon il est redonné tel quel.
interface Batch { id: string; messages: TgOutMessage[] }
const flightKey = (actor: string) => `tg:outbox:enroute:${actor}`;
const flight = new Map<string, Batch | null>();   // absent = pas encore relu depuis le démarrage (une seule lecture de la base)
export function forgetFlight(): void { flight.clear(); }   // tests : simule un redémarrage

export async function takeTelegramBatch(actor: string, got?: string): Promise<{ batch: string | null; messages: TgOutMessage[] }> {
  let cur = flight.get(actor) ?? null;
  if (!flight.has(actor)) {
    try { cur = JSON.parse((await kvGetStrict(flightKey(actor))) || 'null') as Batch | null; flight.set(actor, cur); }
    catch { cur = null; }   // base injoignable : on relira au prochain tour, les nouveaux messages partent quand même
  }
  if (cur && got === cur.id) {
    flight.set(actor, null);
    await kvDel(flightKey(actor)).catch(() => {});   // raté : le service Telegram reconnaît le lot déjà reçu
    cur = null;
  }
  if (cur) return { batch: cur.id, messages: cur.messages };
  const messages = await takeTelegramMessages(actor);
  if (!messages.length) return { batch: null, messages };
  const next: Batch = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, messages };
  flight.set(actor, next);
  await kvSet(flightKey(actor), JSON.stringify(next), 4 * 3600).catch(() => {});
  return { batch: next.id, messages };
}

async function clearRecap(raw: string): Promise<string | null> {
  const { createAnthropic } = await import('../integrations/anthropic-compat.js');
  const now = new Date().toLocaleString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const res = await createAnthropic().messages.create({
    model: 'claude-haiku-5-5', max_tokens: 700,
    system: `Tu es Dzaryx, l'assistant de Kouider. Pendant qu'il ne voulait pas être dérangé, tu as gardé des messages. Il est ${now}. `
      + 'Réécris-les en UN message Telegram court, en français simple, sans markdown (pas de ** ni #) :\n'
      + '🔔 Pendant ton silence\n\nCe que tu as raté d\'important :\n• …\n\nCe qui compte aujourd\'hui :\n• …\n'
      + 'Règles : garde chaque info utile (noms, montants, heures, liens) sans rien inventer ; supprime le périmé (heures déjà passées, « je te vois partir », « bien arrivé ») et les doublons ; '
      + 'une section vide est omise ; maximum 10 puces en tout.',
    messages: [{ role: 'user', content: raw.slice(0, 12_000) }],
  });
  const out = res.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('').trim();
  return out.length > 20 ? out.slice(0, 4000) : null;
}

/** 26/11 : « Partage-la au meilleur moment » (pub reçue par notification) → le cerveau a pris « la » pour le bilan calories :
 *  il ne voyait pas ses propres notifications. Message court de Kouider → les notifications des 45 dernières minutes en contexte. */
export async function recentNotifNote(message: string): Promise<string> {
  if (!message || message.trim().length > 140) return '';
  let l: Array<{ at: number; text: string }> = [];
  try { l = JSON.parse((await kvGet('tg:sentlog')) ?? '[]') as Array<{ at: number; text: string }>; } catch { return ''; }
  const recent = l.filter(x => Date.now() - x.at < 45 * 60_000 && x.text.trim()).slice(-4);
  if (!recent.length) return '';
  const hm = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit' });
  return `[Notifications AUTOMATIQUES que tu lui as envoyées ces 45 dernières minutes (pas dans l'historique de la conversation) :\n${recent.map(x => `${hm(x.at)} « ${x.text.replace(/\s+/g, ' ').slice(0, 200)} »`).join('\n')}\nSi sa phrase y répond (« la », « ça », « vas-y », « partage-la »…), c'est de CETTE notification qu'il parle, pas du dernier message de la conversation. Sinon ignore ce bloc.]\n`;
}
