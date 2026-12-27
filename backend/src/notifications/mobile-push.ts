import type { Namespace } from 'socket.io';
import { supabase } from '../integrations/supabase.js';
import { kvGet, kvSet } from '../integrations/app-store.js';
import { env } from '../config/env.js';
import { sendFcm, isFcmToken } from './fcm.js';
import { getWebSub, getAllWebSubs, sendWebPush } from './web-push-service.js';
import { routeOf, addToDigest, addToMorning } from './digest.js';

let _io: Namespace | null = null;

export function initMobilePush(io: Namespace): void {
  _io = io;
}

export type ProactiveType = 'morning' | 'alert' | 'reminder' | 'info';
export type ProactiveActor = 'kouider' | 'houari' | 'karim' | 'all';   // 'all' = Kouider + Houari, jamais l'associé

const PUSH_TOKEN_KEY    = 'mobile:expo_push_token';
const PUSH_TOKEN_PREFIX = 'mobile:expo_push_token:';

// Jetons stockés dans Supabase (app_kv) : Upstash Redis saturé = plus aucun jeton lisible = plus aucune notif.
export async function storePushToken(token: string, actorId = 'kouider'): Promise<void> {
  await Promise.all([
    kvSet(`${PUSH_TOKEN_PREFIX}${actorId}`, token),
    actorId === 'kouider' ? kvSet(PUSH_TOKEN_KEY, token) : Promise.resolve(),
  ]);
  console.log(`[mobile-push] Push token stored for ${actorId}: ${token.slice(0, 30)}…`);
}

export async function getPushToken(actorId = 'kouider'): Promise<string | null> {
  const token = await kvGet(`${PUSH_TOKEN_PREFIX}${actorId}`);
  if (token) return token;
  if (actorId === 'kouider') return kvGet(PUSH_TOKEN_KEY);
  return null;
}

async function getTokensForActor(target: ProactiveActor): Promise<string[]> {
  const actors = target === 'all' ? ['kouider', 'houari'] : [target];
  const results = await Promise.all(actors.map(a => getPushToken(a)));
  const seen = new Set<string>();
  const tokens: string[] = [];
  // Legacy fallback for kouider
  if (target === 'all' || target === 'kouider') {
    const legacy = await kvGet(PUSH_TOKEN_KEY);
    if (legacy) { seen.add(legacy); tokens.push(legacy); }
  }
  for (const t of results) {
    if (t && !seen.has(t)) { seen.add(t); tokens.push(t); }
  }
  return tokens;
}

async function sendExpoPush(
  title: string, body: string,
  data?: Record<string, string>,
  target: ProactiveActor = 'all',
): Promise<void> {
  const tokens = await getTokensForActor(target);
  if (tokens.length === 0) return;

  const expoTokens = tokens.filter(t => !isFcmToken(t));
  const fcmTokens  = tokens.filter(t => isFcmToken(t));

  for (const token of fcmTokens) {
    sendFcm(token, title, body, data).catch(err =>
      console.error('[mobile-push] FCM error:', err instanceof Error ? err.message : String(err)),
    );
  }

  if (expoTokens.length === 0) return;

  const payloads = expoTokens.map(to => ({
    to, title, body, data: data ?? {}, sound: 'default', priority: 'high',
  }));

  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body:    JSON.stringify(payloads.length === 1 ? payloads[0] : payloads),
  });

  if (!res.ok) {
    console.error('[mobile-push] Expo push failed:', await res.text());
  } else {
    await res.json();
  }
}

async function sendTargetedWebPush(
  title: string, body: string,
  data?: Record<string, string>,
  target: ProactiveActor = 'all',
  options?: Parameters<typeof sendWebPush>[4],
): Promise<void> {
  const actors = target === 'all' ? ['kouider', 'houari'] : [target];
  const subs = target === 'all'
    ? await getAllWebSubs()
    : (await Promise.all(actors.map(a => getWebSub(a)))).filter(Boolean) as Awaited<ReturnType<typeof getWebSub>>[];

  await Promise.all(
    (subs as NonNullable<Awaited<ReturnType<typeof getWebSub>>>[]).map(sub =>
      sendWebPush(sub, title, body, data, options),
    ),
  );
}

/**
 * Push direct (sans historique ni préférences par type) + événement Socket.IO dans la room de l'acteur.
 * Sert aux appels de Dzaryx : la notif doit sonner tout de suite et expirer vite (TTL court).
 */
export async function pushToActor(
  title: string, body: string, data: Record<string, string>,
  target: ProactiveActor, socketEvent?: { name: string; payload: unknown }, ttlSeconds = 120,
): Promise<void> {
  if (_io && socketEvent) _io.to(target === 'all' ? 'actor:all' : `actor:${target}`).emit(socketEvent.name, socketEvent.payload);
  await Promise.allSettled([
    sendExpoPush(title, body, data, target),
    sendTargetedWebPush(title, body, data, target, { TTL: ttlSeconds, urgency: 'high' }),
  ]);
}

type HistoryItem = { text: string; type: ProactiveType; timestamp: string; targetActor?: string; deepLink?: string };

/** 30 dernières notifications (Supabase `proactive_history`) : celles pour 'all' + celles de l'acteur. */
export async function getRecentProactives(actor?: string): Promise<HistoryItem[]> {
  try {
    let q = supabase.from('proactive_history').select('actor, type, text, deep_link, created_at')
      .order('created_at', { ascending: false }).limit(30);
    if (actor && actor !== 'all') q = q.in('actor', ['all', actor]);
    const { data } = await q;
    let items: HistoryItem[] = (data ?? []).map((r: { actor: string; type: string; text: string; deep_link: string | null; created_at: string }) => ({
      text: r.text, type: r.type as ProactiveType, timestamp: r.created_at, targetActor: r.actor, deepLink: r.deep_link ?? undefined,
    }));
    // For houari: exclude global items about Kouider's own business/agenda
    const houariNoise = /aucun impayé|aucun retard|tous les clients sont à jour|ont rendu leur véhicule à temps|aucune alerte|tout est en ordre|agenda|temps famille|travail belgique|trajet travail|soirée|météo|briefing matinal|conseil du jour|coûts claude|bénéfice|chiffre d'affaires|tiktok|marketing|vidéo prête|démarchage/i;
    if (actor === 'houari') items = items.filter(m => m.targetActor === 'houari' || !houariNoise.test(m.text));
    return items.reverse();
  } catch { return []; }
}

/**
 * Send a proactive message to the app (Socket.IO + push).
 * targetActor: 'kouider' | 'houari' | 'all' (default 'all')
 */
export function emitProactive(
  text: string,
  type: ProactiveType = 'info',
  chatText?: string,
  targetActor: ProactiveActor = 'kouider',
  deepLink?: string,
  bypassDigest = false,
): void {
  const timestamp   = new Date().toISOString();
  const chatPayload = chatText ?? text;
  // Tri anti-bruit (digest.ts) : inutile → rien ; secondaire → historique sans sonner, envoyé dans le point de 12h30 / 19h
  let digest = false;
  if (targetActor === 'kouider' && !bypassDigest) {
    const route = routeOf(chatPayload);
    if (route === 'drop') { console.log(`[mobile-push] inutile, pas envoyé : ${chatPayload.slice(0, 50)}`); return; }
    if (route === 'digest') { digest = true; void addToDigest(chatPayload).catch(() => {}); }
    if (route === 'app') digest = true;   // historique de l'app seulement
    if (route === 'morning') { digest = true; void addToMorning(chatPayload).catch(() => {}); }
  }

  // Historique durable (Supabase) — chaque acteur ne voit que les siennes + celles pour 'all'
  void supabase.from('proactive_history')
    .insert({ actor: targetActor, type, text: chatPayload, deep_link: deepLink ?? null, created_at: timestamp })
    .then(({ error }) => { if (error) console.error('[mobile-push] historique:', error.message); });

  // Socket.IO — emit only to targeted actor's room (server-side filtering)
  if (_io) {
    const room = targetActor === 'all' ? 'actor:all' : `actor:${targetActor}`;
    _io.to(room).emit('Dzaryx:proactive', { text: chatPayload, type, timestamp, targetActor, deepLink });
  }

  const title = type === 'morning'  ? '☀️ Dzaryx — Bonjour'
              : type === 'alert'    ? '🚨 Dzaryx — Alerte'
              : type === 'reminder' ? '🔔 Dzaryx — Rappel'
              : '📱 Dzaryx';

  if (digest) { console.log(`[mobile-push] rangé pour le point : ${chatPayload.slice(0, 50)}`); return; }
  // Respecte les préférences de notif (par type) avant de pousser
  void Promise.all([pushTypeEnabled(targetActor, type), targetActor === 'kouider' ? import('./dnd.js').then(m => m.getDnd()).catch(() => null) : null,
    targetActor === 'kouider' ? import('../integrations/msg-tri.js').then(m => m.choiceFor(chatPayload)).catch(() => null) : null]).then(([enabled, dnd, choice]) => {
    if (choice) {   // 27/12 : type de message que Kouider a coupé ou rangé (msg-tri.ts) → historique de l'app seulement
      console.log(`[mobile-push] ${choice === 'off' ? 'coupé' : 'rangé'} par Kouider : ${chatPayload.slice(0, 50)}`);
      if (choice === 'digest') void addToDigest(chatPayload, true).catch(() => {});
      return;
    }
    if (!enabled) { console.log(`[mobile-push] type ${type} désactivé pour ${targetActor} — push sauté`); return; }
    if (dnd) { console.log('[mobile-push] ne pas déranger — push sauté (reste dans l\'historique)'); return; }
    // deepLink dans la notif → un tap ouvre directement la bonne page de l'app
    const data: Record<string, string> = deepLink ? { text, type, deepLink } : { text, type };
    sendExpoPush(title, text, data, targetActor).catch(err =>
      console.error('[mobile-push] push error:', err instanceof Error ? err.message : String(err)));
    sendTargetedWebPush(title, text, data, targetActor).catch(err =>
      console.error('[mobile-push] web-push error:', err instanceof Error ? err.message : String(err)));
  });

  console.log(`[mobile-push] Proactive (${type}) → ${targetActor}: ${text.slice(0, 60)}…`);
}

// ── Préférences de notification (par type, par acteur) ──────────────────────
const PREFS_KEY = (actor: string) => `push:prefs:${actor}`;
export type PushPrefs = Record<ProactiveType, boolean>;
const DEFAULT_PREFS: PushPrefs = { morning: true, alert: true, reminder: true, info: true };

export async function getPushPrefs(actorId = 'kouider'): Promise<PushPrefs> {
  try { const raw = await kvGet(PREFS_KEY(actorId)); return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) as Partial<PushPrefs> } : { ...DEFAULT_PREFS }; }
  catch { return { ...DEFAULT_PREFS }; }
}
export async function setPushPrefs(actorId: string, prefs: Partial<PushPrefs>): Promise<PushPrefs> {
  const merged = { ...(await getPushPrefs(actorId)), ...prefs };
  try { await kvSet(PREFS_KEY(actorId), JSON.stringify(merged)); } catch { /* ignore */ }
  return merged;
}
async function pushTypeEnabled(target: ProactiveActor, type: ProactiveType): Promise<boolean> {
  const actors = target === 'all' ? ['kouider', 'houari'] : [target];
  for (const a of actors) { const p = await getPushPrefs(a); if (p[type]) return true; }
  return false;
}

/**
 * Proactif émis par l'agent PC Nexus (watchdog, task-runner, vision-loop, relay…).
 * Désactivé par défaut (anti-spam) : Nexus renvoyait les mêmes alertes en boucle.
 * Réactiver avec NEXUS_PROACTIVE_ENABLED=true sur Railway si besoin un jour.
 */
export function emitNexusProactive(
  text: string,
  type: ProactiveType = 'info',
  chatText?: string,
  targetActor: ProactiveActor = 'kouider',
): void {
  if (env.NEXUS_PROACTIVE_ENABLED !== 'true') {
    // Silencieux : on log seulement, aucune notif poussée.
    console.log(`[mobile-push] Nexus proactive SUPPRIMÉ (NEXUS_PROACTIVE_ENABLED!=true): ${text.slice(0, 60)}…`);
    return;
  }
  emitProactive(text, type, chatText, targetActor);
}
