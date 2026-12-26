/**
 * MODE TEST CLIENT (26/12) — Kouider joue le client depuis son WhatsApp privé et le vrai code lui répond comme à un NOUVEAU client.
 * « test client » → lien envoyé sur ce contact ; « stop test » → tout est effacé. S'arrête seul après 24 h.
 * Rien n'est gardé : pas de DEMANDE, pas de mémoire client, pas de statistiques. Les réservations de test du site vivent dans
 * app_kv (`testbk:<id>`), jamais dans la table bookings : ni chiffre d'affaires, ni voiture bloquée, ni agenda.
 */
import crypto from 'crypto';
import { kvGet, kvSet, kvDel } from './app-store.js';
import { supabase } from './supabase.js';

const KEY = 'wa:test', SITE_KEY = 'site:test', HOURS = 24;
export interface TestState { chat: string; until: number; token: string }
/** Début de la discussion de test : tout ce qui est au-dessus est ignoré. */
export const TEST_MARK = /^(?:🧪\s*)?Test client : c'est parti/;   // WhatsApp retire l'emoji à la relecture

let cache: { at: number; s: TestState | null } = { at: 0, s: null };
export async function testState(): Promise<TestState | null> {
  if (Date.now() - cache.at > 15_000) {
    const s = await kvGet(KEY).then(v => v ? JSON.parse(v) as TestState : null).catch(() => null);
    cache = { at: Date.now(), s };
  }
  return cache.s && cache.s.until > Date.now() ? cache.s : null;
}
export async function isTestChat(chat: string): Promise<boolean> {
  const s = await testState();
  return !!s && s.chat.toLowerCase() === chat.trim().toLowerCase();
}

/** Seulement les messages écrits après le message « 🧪 Test client ». */
export function sinceMark<T extends { me: boolean; text: string }>(msgs: T[]): T[] {
  const i = msgs.map(m => m.me && TEST_MARK.test(m.text.trim())).lastIndexOf(true);
  return i < 0 ? msgs : msgs.slice(i + 1);
}

/** Dzaryx a tout oublié de ce contact : il redevient un inconnu. */
async function forget(chat: string): Promise<void> {
  const c = chat.toLowerCase();
  const keys = [`wa:first:${chat}`, `wa:lastin:${c}`, `wa:handled:${c}`, `wa:botsent:${c}`, `wa:refused:${c}`, `wa:hold:${c}`,
    ...['refus', 'verif', 'manque'].map(s => `wa:auto:${s}:${chat}`)];
  await Promise.all(keys.map(k => kvDel(k).catch(() => {})));
  const W = await import('./whatsapp-web.js');
  await W.dropWaDraft(chat).catch(() => {});
  const p = JSON.parse((await kvGet('wa:pending').catch(() => null)) || 'null') as { chat?: string } | null;
  if (p?.chat?.toLowerCase() === c) await kvSet('wa:pending', '', 60).catch(() => {});
}

export const startText = (token: string): string => `🧪 Test client : c'est parti.
Écris-moi ici comme si tu étais un nouveau client, je réponds comme à un vrai.

Pour simuler une réservation sur le site (rien n'est enregistré dans tes chiffres) :
https://fikconciergerie.com/reservation?test=${token}`;

/** Prépare le test (sans envoyer) et rend le message à écrire sur le contact. */
export async function prepareTest(chat: string): Promise<string> {
  const s: TestState = { chat, until: Date.now() + HOURS * 3600_000, token: crypto.randomBytes(12).toString('hex') };
  await forget(chat);
  await kvSet(KEY, JSON.stringify(s), HOURS * 3600);
  await kvSet(SITE_KEY, JSON.stringify({ token: s.token, until: s.until }), HOURS * 3600);
  cache = { at: Date.now(), s };
  return startText(s.token);
}
export async function stopTest(): Promise<string> {
  const s = await testState();
  if (s) await forget(s.chat);
  await Promise.all([kvDel(KEY), kvDel(SITE_KEY)]);
  cache = { at: Date.now(), s: null };
  const { data } = await supabase.from('app_kv').delete().like('key', 'testbk:%').select('key');
  return `✅ Test client terminé. ${data?.length ? `${data.length} réservation${data.length > 1 ? 's' : ''} de test effacée${data.length > 1 ? 's' : ''}. ` : ''}Tes vrais clients et tes chiffres n'ont pas bougé.`;
}

const SUBJECT = /\b(?:mode|tests?|teste[rz]?|simul\w*)\b.{0,25}\b(?:client|r[ée]servation)\b|\bclient test\b|passer? pour un client/i;
const STOP = /\b(?:stop|arr[êe]te[rz]?|fini[rs]?|termine[rz]?|coupe[rz]?|quitte[rz]?|d[ée]sactive[rz]?)\b/i;
/** Réponse du code à « test client », « recommence le test client », « stop test ». null = ce n'est pas ça. */
export function testOrder(message: string): 'start' | 'stop' | null {
  const m = message.trim();
  if (m.length > 90 || m.includes('?')) return null;
  if (STOP.test(m) && /\b(?:test|simulation)\b/i.test(m)) return 'stop';
  return SUBJECT.test(m) && !/\b(?:pas|combien|comment)\b/i.test(m) ? 'start' : null;
}
export async function testTurn(message: string): Promise<string | null> {
  const o = testOrder(message);
  if (!o) return null;
  if (o === 'stop') return await testState() ? stopTest() : null;
  const chat = (await testState())?.chat ?? ((await kvGet('wa:test_chat').catch(() => null)) || '');
  if (!chat) return 'Dis-moi d\'abord sous quel nom ton WhatsApp privé est enregistré, et je lance le test dessus.';
  const text = await prepareTest(chat);
  const r = await (await import('./whatsapp-web.js')).sendWaToChat(chat, text);
  return r.ok ? `🧪 Test lancé. Regarde ton WhatsApp privé (« ${chat} ») : écris-y comme un client, je réponds comme à un nouveau client. Le lien pour simuler une réservation y est aussi.\n\nMes alertes de test commencent par « 🧪 TEST ». Dis « stop test » quand tu as fini (sinon ça s'arrête seul dans 24 h).`
    : `❌ Le message n'est pas parti sur « ${chat} » : ${r.error ?? 'WhatsApp ne répond pas'}. Réessaie dans une minute.`;
}
