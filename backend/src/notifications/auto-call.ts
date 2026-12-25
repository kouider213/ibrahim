import { kvGet, kvSet } from '../integrations/app-store.js';
import { callOwner, getPendingCall } from './voice-call.js';
import { isDayOff, isAfterWork, isNoCallDay } from '../integrations/kouider-dossier.js';

// Appels AUTOMATIQUES de Dzaryx à Kouider (sans qu'il demande) — UNIQUEMENT les moments importants
// (choix de Kouider) : récap quotidien de 10h, quelqu'un répond à un de ses mails, nouvelle réservation
// (site / WhatsApp), client qui dit avoir payé l'acompte, retard de retour, impayé urgent, veille de chaque départ et fin de location (18h).
// Pas de visites de site par les prospects : ça reste en notif.
// La notif texte part toujours en plus (emitProactive) — l'appel s'ajoute, il ne remplace rien.
//
// Garde-fous :
// - Jamais la nuit : seulement 8h–22h heure de Bruxelles. La nuit → mis en file, appel groupé à 8h.
// - Pas plus d'un appel auto toutes les 10 min : sinon mis en file, appel groupé ensuite.
// - Max 12 appels auto par jour, et chaque info n'appelle qu'une fois (clé anti-doublon 24 h).
// - Interrupteur : app_kv `autocall:off` = '1' → plus aucun appel auto (les notifs restent).
// - Congés de Kouider (lundi ; jeudi dès 13h ; dimanche dès 18h — 05/11, app_kv `kouider:days_off`) : seuls les appels 'urgent' sonnent ;
//   les 'normal' (idées business, actu, anniversaires, vidange…) sont gardés et dits le prochain jour travaillé.
//
// « J'ai des choses pour toi » : ce qui n'a pas pu être dit par appel (quota, appels coupés, appel manqué)
// ou qui attend dans la file est gardé dans `autocall:inbox`. Quand Kouider appelle Dzaryx, il commence par ça.

const TZ          = 'Europe/Brussels';
const START_HOUR  = 8;
const END_HOUR    = 22;
const MIN_GAP_MS  = 10 * 60_000;
const MAX_PER_DAY = 12;  // 8 → 12 le 2026-10-13 : Kouider veut que Dzaryx appelle plus souvent

const QUEUE_KEY = 'autocall:queue';
const LAST_KEY  = 'autocall:last';
const OFF_KEY   = 'autocall:off';
const INBOX_KEY = 'autocall:inbox';
const HELD_KEY  = 'autocall:held';
const QUIET_KEY = 'autocall:quiet_until';   // « je suis pas dispo, rappelle-moi à 11h » → rien de non urgent ne sonne avant
const WRITTEN_KEY = 'autocall:written';      // raisons d'appels manqués déjà envoyées par écrit
const INBOX_MAX_AGE_MS = 36 * 3_600_000;

export type AutoCallLevel = 'urgent' | 'normal';

function localNow(): { hour: number; day: string } {
  const parts = new Intl.DateTimeFormat('fr-BE', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return { hour: Number(get('hour')), day: `${get('year')}-${get('month')}-${get('day')}` };
}

async function readList(key: string): Promise<string[]> {
  try { return JSON.parse((await kvGet(key)) ?? '[]') as string[]; } catch { return []; }
}
const readQueue = () => readList(QUEUE_KEY);

const localDay = (t: number) => new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));

type InboxItem = { at: number; text: string };
const sameInfo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function readInbox(): Promise<InboxItem[]> {
  try {
    const items = JSON.parse((await kvGet(INBOX_KEY)) ?? '[]') as InboxItem[];
    return items.filter(i => i?.text && Date.now() - i.at < INBOX_MAX_AGE_MS);
  } catch { return []; }
}

/** Garde une info pour le prochain appel de Kouider (« avant tout, j'ai des choses pour toi »). */
export async function addToCallInbox(text: string): Promise<void> {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  const items = (await readInbox()).filter(i => !sameInfo(i.text, clean));
  items.push({ at: Date.now(), text: clean });
  await kvSet(INBOX_KEY, JSON.stringify(items.slice(-10)), 2 * 86_400);
}

/** Appel manqué : tgcall vient d'écrire cette raison sur Telegram. */
export async function noteWritten(text: string): Promise<void> {
  await kvSet(WRITTEN_KEY, JSON.stringify([...(await readList(WRITTEN_KEY)), text.replace(/\s+/g, ' ').trim()].slice(-10)), 6 * 3600);
}

/** L'info va être dite autrement (2e essai d'appel) → on la retire de la boîte. */
export async function removeFromCallInbox(text: string): Promise<void> {
  const items = await readInbox();
  const left = items.filter(i => !sameInfo(i.text, text));
  if (left.length !== items.length) await kvSet(INBOX_KEY, JSON.stringify(left), 2 * 86_400);
}

/**
 * Kouider appelle Dzaryx : tout ce qui l'attend (boîte + file d'appels pas encore passés), dans l'ordre,
 * puis vidé — c'est dit dans cet appel, la file ne fera donc plus sonner pour ça.
 */
// Alerte liée à une heure (« ton RDV est à 13h00… il est 13h10 ») : périmée 1 h après, ou 3 h après sa mise en boîte
function staleTimed(text: string, at?: number): boolean {
  const { hour } = localNow();
  const nowMin = hour * 60 + Number(new Intl.DateTimeFormat('fr-BE', { timeZone: TZ, minute: '2-digit' }).format(new Date()));
  const m = text.match(/il est (\d{1,2}) ?h ?(\d{2})?/i);
  if (m && nowMin - (Number(m[1]) * 60 + Number(m[2] ?? 0)) > 60) return true;
  // 27/11 : récap 06h45 « C'est l'heure du sport… pars à 05h42 » alors qu'il finissait sa séance → l'heure de départ passée = périmé
  const dep = text.match(/\b(?:pars|partir|départ)\b[^.!?]{0,25}? à (\d{1,2}) ?h ?(\d{2})?/i);
  if (dep && nowMin - (Number(dep[1]) * 60 + Number(dep[2] ?? 0)) > 10) return true;
  // Réveil / « il faut partir maintenant » / « l'heure du sport » : ne vaut plus rien 30 min après
  if (at && Date.now() - at > 30 * 60_000 && /il faut partir maintenant|l'heure du sport|debout champion|bien réveillé|départ dans/i.test(text)) return true;
  // 27/11 : récap 05h30 « La Clio … AUJOURD'HUI … WhatsApp (17:08) qui attend depuis 2 h », écrit la veille à 19h20 → un texte daté
  // en relatif (aujourd'hui, ce soir, maintenant, depuis 2 h, dans 40 min) ne vaut plus rien le lendemain
  if (at && localDay(at) !== localNow().day && /aujourd'hui|ce soir|cet après-midi|ce matin|maintenant|tout de suite|depuis \d+ ?(h|min)|dans ~?\d+ ?(h|min)/i.test(text)) return true;
  return !!at && Date.now() - at > 3 * 3_600_000 && /\b(rdv|rendez-vous|retard|départ dans)\b|\b\d{1,2} ?[h:] ?\d{2}\b/i.test(text);
}
// Même alerte répétée (« ton RDV en Belgique est à 13h00… » ×3) → une seule fois
const sameTopic = (a: string, b: string) => sameInfo(a, b) || a.trim().toLowerCase().slice(0, 32) === b.trim().toLowerCase().slice(0, 32);

export async function takeCallInbox(): Promise<string[]> {
  const [inbox, queue, held] = await Promise.all([readInbox(), readQueue(), readList(HELD_KEY)]);
  const all: string[] = [];
  const fresh = [...inbox.filter(i => !staleTimed(i.text, i.at)).map(i => i.text), ...[...queue, ...held].filter(t => !staleTimed(t))];
  for (const t of fresh) {
    const dup = all.findIndex(a => sameTopic(a, t));
    if (dup >= 0) all[dup] = t; else all.push(t);   // garde la version la plus récente
  }
  if (inbox.length) await kvSet(INBOX_KEY, '[]', 60);
  if (queue.length) await kvSet(QUEUE_KEY, '[]', 60);
  if (held.length)  await kvSet(HELD_KEY, '[]', 60);
  return all.slice(-6);
}

/** Kouider n'est pas disponible jusqu'à `until` (ms) : les appels auto non urgents attendent (0 = annuler). */
export async function setQuietUntil(until: number): Promise<void> {
  await kvSet(QUIET_KEY, String(until), Math.max(60, Math.ceil((until - Date.now()) / 1000) + 60));
}
export async function quietUntil(): Promise<number> {
  const v = Number((await kvGet(QUIET_KEY).catch(() => null)) ?? 0);
  return v > Date.now() ? v : 0;
}

// ── 📵 APPRENTISSAGE DES REFUS (09/11) ───────────────────────────────────────────────────────────────────────────────
// Constat dans les journaux : du 7 au 9/11, Kouider a refusé ou laissé sonner 10 appels sur 14 (actus, taux de l'euro, analyse
// snus, check-lists, récap…). Un appel refusé = dérangement + 1 h de silence qui retarde le reste. Dzaryx apprend donc :
// 3 refus DE SUITE pour un même type d'appel → ce type n'appelle plus, il est ÉCRIT sur Telegram (rien n'est perdu).
// Un appel décroché remet le compteur à zéro. Jamais coupés : vital, urgent, et la liste ALWAYS_RING (argent dû, client en
// difficulté, retard de retour, vol, paiement). Au bout de 21 jours un type coupé retente UN appel. « Tu peux m'appeler pour
// tout » remet tout à zéro (resetCallLearning).
const STATS_KEY = 'autocall:stats';
const LASTCAT_KEY = 'autocall:last_cat';
const MUTE_AFTER = 3, MUTE_DAYS = 21;
const ALWAYS_RING = /^(billing|late-return|unpaid-urgent|wa-delicate|waweb-delicate|flight-cancel|flight-delay|wa-deposit|car-papers|intention)$/;
const CAT_LABEL: Record<string, string> = {
  billing: 'les paiements à faire', 'late-return': 'les retards de retour', 'unpaid-urgent': 'les impayés', 'car-papers': 'les papiers des voitures', intention: 'tes rappels',
  news: 'les actus et les bons plans', mentor: 'les idées business du jour', 'daily-recap': 'le récap du jour', 'rental-eve': 'le point de la veille sur les locations',
  'trip-checklist': 'les check-lists des locations', meetprep: 'la préparation de tes rendez-vous', gold: "l'or", mission: 'les missions', goal: 'les objectifs',
  liberte: 'ton programme Liberté', coach: 'les appels du coach', 'mail-reply': 'les réponses à tes mails', 'prospect-dry': 'le démarchage',
  'waweb-booking': 'les demandes de location WhatsApp', 'wa-request': 'les demandes de location WhatsApp', 'site-booking': 'les réservations du site', 'service-km': "l'entretien des voitures",
};
type CatStat = { a: number; d: number; streak: number; muted?: string; told?: boolean };
/** Type d'appel = début de la clé, sans date ni identifiant (« liberte-drop-2026-11-09 » → liberte, « news:xyz » → news). */
export const callCategory = (key: string): string => {
  const head = key.split(':')[0]!.replace(/-\d[\d-]*$/, '');
  return /^liberte/.test(head) ? 'liberte' : /^coach/.test(head) ? 'coach' : head;
};
async function readStats(): Promise<Record<string, CatStat>> { try { return JSON.parse((await kvGet(STATS_KEY)) ?? '{}') as Record<string, CatStat>; } catch { return {}; } }
/** tgcall signale la fin d'un appel : décroché et entendu ('answered') ou refusé / pas décroché ('declined'). */
export async function noteCallOutcome(outcome: 'answered' | 'declined'): Promise<void> {
  let last: { cat: string; at: number } | null = null;
  try { last = JSON.parse((await kvGet(LASTCAT_KEY)) ?? 'null') as { cat: string; at: number } | null; } catch { /* rien */ }
  if (!last || Date.now() - last.at > (outcome === 'answered' ? 20 : 6) * 60_000) return;   // pas un appel automatique récent
  await kvSet(LASTCAT_KEY, '', 1).catch(() => {});
  const st = await readStats();
  const c = st[last.cat] ?? { a: 0, d: 0, streak: 0 };
  if (outcome === 'answered') { c.a++; c.streak = 0; delete c.muted; c.told = false; }
  else { c.d++; c.streak++; if (c.streak >= MUTE_AFTER && !c.muted && !ALWAYS_RING.test(last.cat)) c.muted = new Date().toISOString(); }
  st[last.cat] = c;
  await kvSet(STATS_KEY, JSON.stringify(st), 400 * 86_400);
}
/** « Tu peux m'appeler pour tout » : tous les types d'appel sonnent de nouveau. */
export async function resetCallLearning(): Promise<string> {
  const st = await readStats();
  const muted = Object.entries(st).filter(([, c]) => c.muted).map(([k]) => CAT_LABEL[k] ?? k);
  for (const c of Object.values(st)) { c.streak = 0; delete c.muted; c.told = false; }
  await kvSet(STATS_KEY, JSON.stringify(st), 400 * 86_400);
  return muted.length ? `✅ C'est noté : je peux de nouveau t'appeler pour ${muted.join(', ')}.` : '✅ Aucun type d\'appel n\'était coupé : je t\'appelle déjà pour tout (sauf tes jours et heures sans appel).';
}
/** Ce qu'il a appris de ses refus (pour « pourquoi tu ne m'appelles plus ? »). */
export async function callLearningText(): Promise<string> {
  const st = await readStats();
  const rows = Object.entries(st).filter(([, c]) => c.a + c.d > 0);
  if (!rows.length) return 'Pas encore assez d\'appels pour en tirer une habitude.';
  return rows.map(([k, c]) => `• ${CAT_LABEL[k] ?? k} : ${c.a} décroché(s), ${c.d} refusé(s)${c.muted ? ' → je te l\'écris au lieu d\'appeler' : ''}`).join('\n');
}
/** Ce type d'appel est-il coupé par ses refus ? Si oui : le message part par écrit (et il est prévenu la 1re fois). */
async function mutedByDeclines(cat: string, clean: string): Promise<boolean> {
  if (ALWAYS_RING.test(cat)) return false;
  const st = await readStats();
  const c = st[cat];
  if (!c?.muted) return false;
  if (Date.now() - Date.parse(c.muted) > MUTE_DAYS * 86_400_000) { delete c.muted; c.streak = MUTE_AFTER - 1; c.told = false; await kvSet(STATS_KEY, JSON.stringify(st), 400 * 86_400); return false; }   // on retente UN appel
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  const first = !c.told;
  if (first) { c.told = true; await kvSet(STATS_KEY, JSON.stringify(st), 400 * 86_400); }
  await queueTelegramMessage(`${clean}${first ? `\n\n📵 Tu as refusé mes ${MUTE_AFTER} derniers appels pour ${CAT_LABEL[cat] ?? cat} : à partir de maintenant je te l'écris au lieu de t'appeler. Dis « tu peux m'appeler pour tout » si tu préfères que je sonne.` : ''}`).catch(() => {});
  return true;
}

/** Peut-on faire sonner maintenant ? (heure, pas dispo, écart entre appels, quota, appel déjà en cours) */
async function canRingNow(level: AutoCallLevel = 'normal'): Promise<{ ok: boolean; why?: string }> {
  if ((await kvGet(OFF_KEY)) === '1') return { ok: false, why: 'off' };
  if (level !== 'urgent' && await quietUntil()) return { ok: false, why: 'pas dispo' };
  const { hour, day } = localNow();
  if (hour < START_HOUR || hour >= END_HOUR) return { ok: false, why: 'nuit' };
  const last = Number((await kvGet(LAST_KEY)) ?? 0);
  if (Date.now() - last < MIN_GAP_MS) return { ok: false, why: 'trop rapproché' };
  if (Number((await kvGet(`autocall:count:${day}`)) ?? 0) >= MAX_PER_DAY) return { ok: false, why: 'quota' };
  if (await getPendingCall('kouider')) return { ok: false, why: 'appel en cours' };
  return { ok: true };
}

async function ring(reason: string, vital = false, cat = ''): Promise<void> {
  const { day } = localNow();
  await kvSet(LASTCAT_KEY, cat ? JSON.stringify({ cat, at: Date.now() }) : '', 3600).catch(() => {});
  const countKey = `autocall:count:${day}`;
  await kvSet(LAST_KEY, String(Date.now()), 86_400);
  await kvSet(countKey, String(Number((await kvGet(countKey)) ?? 0) + 1), 2 * 86_400);
  await callOwner(reason, 'kouider', { vital });
}

/**
 * Dzaryx appelle Kouider pour une info importante.
 * @param key    identifiant unique de l'info (ex. `site-booking:<id>`) — n'appelle qu'une fois par 24 h
 * @param spoken phrase dite au décroché, à l'oral, courte, sans emoji ni markdown
 */
export async function autoCall(key: string, spoken: string, opts: { level?: AutoCallLevel; vital?: boolean } = {}): Promise<void> {
  if (process.env['AUTOCALL_DRY_RUN'] === '1') { console.log(`[auto-call] DRY ${key} → ${spoken}`); return; }
  try {
    const dedupe = `autocall:done:${key}`;
    if (await kvGet(dedupe)) return;
    await kvSet(dedupe, '1', 86_400);
    const clean = spoken.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}*_`]/gu, '').replace(/\s+/g, ' ').trim();
    // Appels coupés : rien ne sonne, mais il l'entendra quand il appellera
    if ((await kvGet(OFF_KEY)) === '1') { await addToCallInbox(clean); return; }
    // Jour de congé : on ne dérange pas pour du non urgent → gardé pour le prochain jour travaillé
    // 09/11 : sans niveau = non urgent (le RDV du lundi passait à travers) ; jour sans appel (lundi) : seul le vital sonne
    if ((opts.level !== 'urgent' && (await isDayOff().catch(() => false) || await isAfterWork().catch(() => false))) || (!opts.vital && await isNoCallDay().catch(() => false))) {
      const held = await readList(HELD_KEY);
      if (!held.some(h => sameInfo(h, clean))) held.push(clean);
      await kvSet(HELD_KEY, JSON.stringify(held.slice(-8)), 4 * 86_400);
      console.log(`[auto-call] jour de congé — ${key} gardé pour demain`);
      return;
    }

    const cat = callCategory(key);
    if (!opts.vital && opts.level !== 'urgent' && await mutedByDeclines(cat, clean)) { console.log(`[auto-call] ${key} écrit au lieu d'appeler (type « ${cat} » refusé ${MUTE_AFTER} fois de suite)`); return; }
    const check = await canRingNow(opts.level);
    if (check.ok) {
      await ring(clean, !!opts.vital, cat);
      console.log(`[auto-call] RING ${key}`);
      return;
    }
    if (check.why === 'quota') {
      await addToCallInbox(clean);
      console.log(`[auto-call] quota atteint — ${key} reste en notif + boîte du prochain appel`);
      return;
    }
    const queue = await readQueue();
    queue.push(clean);
    await kvSet(QUEUE_KEY, JSON.stringify(queue.slice(-10)), 2 * 86_400);
    console.log(`[auto-call] en file (${check.why}) ${key}`);
  } catch (err) {
    console.error('[auto-call]', key, err instanceof Error ? err.message : err);
  }
}

/** Tâche planifiée (toutes les 15 min) : appelle avec les infos mises en file (nuit, appels rapprochés). */
export async function flushAutoCalls(): Promise<void> {
  await sendDndRecap().catch(e => console.warn('[auto-call] récap fin de silence:', e instanceof Error ? e.message : e));
  if (await isNoCallDay().catch(() => false)) return;   // 09/11 : le lundi la file attend
  // Fin du congé : ce qui a été gardé (non urgent) rejoint la file, dès 9h le jour travaillé suivant
  const held = await readList(HELD_KEY);
  if (held.length && !(await isDayOff().catch(() => true)) && !(await isAfterWork().catch(() => true)) && localNow().hour >= 9) {
    const q = await readQueue();
    await kvSet(QUEUE_KEY, JSON.stringify([...q, ...held.filter(h => !q.some(x => sameInfo(x, h)))].slice(-10)), 2 * 86_400);
    await kvSet(HELD_KEY, '[]', 60);
  }
  const queue = await readQueue();
  if (!queue.length) return;
  if (!(await canRingNow()).ok) return;
  await kvSet(QUEUE_KEY, '[]', 60);
  const spoken = queue.length === 1
    ? queue[0]!
    : `J'ai ${queue.length} infos pour toi. ${queue.map((q, i) => `${i + 1} : ${q}`).join(' ')}`;
  await ring(spoken);
  console.log(`[auto-call] RING groupé (${queue.length} infos)`);
}

/** Fin du silence d'appel manqué (1 h) : ce qu'il avait à lui dire part en UN message Telegram (24/10 : rien ne revenait). */
async function sendDndRecap(): Promise<void> {
  const { getDnd, DND_RECAP_KEY } = await import('./dnd.js');
  if (!(await kvGet(DND_RECAP_KEY)) || await getDnd()) return;
  await kvSet(DND_RECAP_KEY, '', 1);
  // 25/12 : la raison de l'appel manqué est déjà partie par écrit à la seconde (tgcall) → pas une 2e fois dans le récap
  const written = await readList(WRITTEN_KEY);
  const items = (await takeCallInbox()).filter(t => !written.some(w => sameInfo(w, t)));
  if (!items.length) return;
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  await queueTelegramMessage(`📋 Tu n'avais pas décroché tout à l'heure. Voici ce que j'avais pour toi :\n\n${items.map(t => `• ${t}`).join('\n')}\n\nDis-moi si tu veux que je t'appelle pour en parler.`);
}
