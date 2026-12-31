import { createHash, randomInt, timingSafeEqual } from 'crypto';
/**
 * DOUBLE CONTRÔLE À LA CONNEXION (31/12) : mot de passe juste sur un appareil nouveau → code à 6 chiffres envoyé au propriétaire sur Telegram.
 * Les appareils déjà connectés gardent leur jeton : rien ne change pour eux. LOGIN_CODE=0 sur le serveur coupe ce contrôle (secours).
 */
export interface CodeState { h: string; exp: number; tries: number; sent: number; first: number }
export const TTL = 10 * 60_000, MAX_TRIES = 5, GAP = 30_000;
const KEY = 'auth:login-code';
export const hashCode = (code: string, exp: number): string => createHash('sha256').update(`${exp}:${code}`).digest('hex');
export type Verdict = 'ok' | 'faux' | 'expire';
export function check(st: CodeState | null, code: string, now: number): Verdict {
  if (!st || now > st.exp || st.tries >= MAX_TRIES) return 'expire';
  const a = Buffer.from(hashCode(code.replace(/\D/g, ''), st.exp)), b = Buffer.from(st.h);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'faux';
}
export const codeRequired = (): boolean => process.env['LOGIN_CODE'] !== '0';

async function read(): Promise<CodeState | null> {
  const { kvGet } = await import('../integrations/app-store.js');
  try { return JSON.parse((await kvGet(KEY)) ?? 'null') as CodeState | null; } catch { return null; }
}
async function write(s: CodeState | null): Promise<void> { const { kvSet } = await import('../integrations/app-store.js'); await kvSet(KEY, JSON.stringify(s)); }

/** Envoie un code (30 s minimum entre deux). Le 2e envoi passe par l'autre bot, au cas où le premier canal est en panne. */
export async function sendCode(device: string): Promise<string> {
  const now = Date.now(), st = await read();
  if (st && now < st.exp && now - st.sent < GAP) return 'Code déjà envoyé sur ton Telegram, regarde tes messages.';
  const again = !!st && now < st.exp, code = String(randomInt(0, 1_000_000)).padStart(6, '0'), exp = now + TTL;
  await write({ h: hashCode(code, exp), exp, tries: 0, sent: now, first: again ? st.first : now });
  const text = `🔐 Code de connexion à l’app Dzaryx : ${code}\n\nDemandé par : ${device}. Valable 10 minutes.\nSi ce n’est pas toi, ne donne ce code à personne et change ton mot de passe dans Réglages.`;
  const main = () => import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(text, undefined, 'kouider', undefined, true, true));
  if (again && await import('../integrations/conscience.js').then(m => m.sendBotButtons(text, [{ text: 'Vu', data: 'noop' }])).catch(() => false)) return 'Nouveau code envoyé sur Telegram (bot de secours aussi).';
  await main();
  return 'Un code à 6 chiffres vient d’arriver sur ton Telegram.';
}
export async function verifyCode(code: string): Promise<Verdict> {
  const st = await read(), v = check(st, code, Date.now());
  if (v === 'ok') await write(null); else if (v === 'faux' && st) await write({ ...st, tries: st.tries + 1 });
  return v;
}
