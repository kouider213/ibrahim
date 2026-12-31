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

const MON: Array<[RegExp, number]> = [[/^jan/i, 1], [/^f[ée]v|^feb/i, 2], [/^mar/i, 3], [/^a[vp]r/i, 4], [/^ma[iy]/i, 5], [/^juin|^jun/i, 6], [/^juil|^jul/i, 7], [/^ao|^aug/i, 8], [/^sep/i, 9], [/^oct/i, 10], [/^nov/i, 11], [/^d[ée]c/i, 12]];
/** 31/12 : une demande « du 21/12 au 28/12 » restait « à traiter » après le 28. Dernier jour demandé, ou null au moindre doute (mois absent, date illisible) : elle reste alors visible.
 * Sans année, la date est la prochaine à partir du jour où il l'a écrite. */
export function lastDayAsked(text: string, saidAt: number): number | null {
  const l = text.split('\n').reverse().find(x => { const m = RANGE.exec(x); return !!m && DATED.test(m[0]); });
  if (!l) return null;
  const one = new RegExp(`(?<![\\d.,])(\\d{1,2})(?:er)?(?:\\s*[/.-]\\s*(\\d{1,2})(?:\\s*[/.-]\\s*(\\d{2,4}))?|\\s+(${MONTH})\\.?(?:\\s+(20\\d\\d))?)(?![\\d])`, 'giu');
  const read = (d: number, m: number, y?: number): number | null => {
    if (d < 1 || d > 31 || m < 1 || m > 12) return null;
    if (y) return Date.UTC(y < 100 ? 2000 + y : y, m - 1, d);
    const year = new Date(saidAt).getUTCFullYear(), t = Date.UTC(year, m - 1, d);
    return t >= saidAt - 2 * DAY ? t : Date.UTC(year + 1, m - 1, d);
  };
  const all: number[] = [];
  for (const m of text.matchAll(one)) { const t = read(Number(m[1]), m[2] ? Number(m[2]) : MON.find(([re]) => re.test(m[4]!))?.[1] ?? 0, m[3] ? Number(m[3]) : m[5] ? Number(m[5]) : undefined); if (t === null) return null; all.push(t); }
  const end = RANGE.exec(l)![2]!;
  if (/^\d{1,2}(?:er)?$/.test(end.trim())) {   // « du 29 décembre au 2 » : le 2 du mois d'après
    if (!all.length) return null;
    const a = new Date(Math.max(...all)), e = parseInt(end, 10); all.push(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + (e < a.getUTCDate() ? 1 : 0), e));
  }
  return all.length ? Math.max(...all) : null;
}
/** Ses dates sont passées depuis au moins un jour entier, et il n'a rien écrit depuis. */
export function datesOver(d: Waitable & { created_at?: string }, now = Date.now()): boolean {
  const said = Date.parse(d.created_at ?? d.updated_at ?? ''), end = Number.isFinite(said) ? lastDayAsked(d.text ?? '', said) : null;
  return end !== null && now > end + 2 * DAY && !(Date.parse(d.updated_at ?? '') > end);
}
