// 31/12 : qui attend VRAIMENT une réponse ? (page DEMANDES, résumés, rattrapage). Règles pures, testées dans demande-wait.test.ts.
import { isGoodbye } from './client-signals.js';

export type Wait = 'nouveau' | 'reecrit' | 'promis' | null;
/** Notre dernier message promet de revenir vers lui : la balle est chez nous, même s'il a dit merci. */
export const PROMISE = /revien(?:t|drons|s|dra)\s+vers|on (?:regarde|v[ée]rifie)\b|we(?:'ll| will) (?:check|look)|get back to you|nroddoulek|nerja3lek|n[ée]chouf|نردولك|نرجعولك|نشوفو|le respond(?:emos|eremos)|lo miramos/i;
const DAY = 86_400_000;

export interface Waitable { status?: string; text?: string; updated_at?: string; replied_at?: string }
/** null = rien à faire pour l'instant. `lastOut` = notre dernier message connu dans cette discussion. */
export function waitOf(d: Waitable, lastOut?: { at: number; text: string } | null, now = Date.now()): Wait {
  const st = (d.status ?? 'nouveau').toLowerCase();
  if (/^(?:new|nouveau|pending|requested)$/.test(st)) return 'nouveau';
  if (!/^contact/.test(st)) return null;
  const last = (d.text ?? '').split('\n').filter(x => x.trim()).at(-1) ?? '';
  if (d.replied_at && d.updated_at && Date.parse(d.updated_at) - Date.parse(d.replied_at) > 60_000 && !isGoodbye(last)) return 'reecrit';
  if (lastOut && PROMISE.test(lastOut.text) && now - lastOut.at < 21 * DAY) return 'promis';
  return null;
}

const MONTH = 'janv(?:ier)?|f[ée]v(?:rier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[uû]t|sept?(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?|january|february|march|april|may|june|july|august|september|october|november|december';
const D = `\\d{1,2}(?:er)?(?:\\s*[/.-]\\s*\\d{1,2}(?:\\s*[/.-]\\s*\\d{2,4})?|\\s+(?:${MONTH})\\.?(?:\\s+20\\d\\d)?)?`;
const RANGE = new RegExp(`(?<![\\d.,])(${D})\\s*(?:au|aux|jusqu['’ ]?(?:au|à|a)|→|-|–|to|hata|7ata|حتى|الى|إلى)\\s*(${D})(?!\\s*(?:ans|€|da\\b|\\d))`, 'iu');
const DATED = new RegExp(`(?:${MONTH})|\\d\\s*[/.]\\s*\\d`, 'iu');
/** Ses dates telles qu'il les a écrites (« 12 au 19 janvier 2027 ») : jamais devinées. */
export function askedDates(text: string): string {
  for (const l of text.split('\n').reverse()) { const m = RANGE.exec(l); if (m && (DATED.test(m[0]) || /\bdu\s+\d/i.test(l))) return `${m[1]!.trim()} au ${m[2]!.trim()}`.slice(0, 48); }
  return '';
}
