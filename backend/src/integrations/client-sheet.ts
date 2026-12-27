/**
 * FICHE CLIENT DE L'APP (27/12/2026) — Kouider : « améliore les fiches client et tout ce qui tourne autour ».
 * La mémoire client (messages, prix donnés, refus, promesses) n'était lisible qu'en demandant à Dzaryx ; elle s'affiche maintenant dans la fiche,
 * avec UNE chose à faire en haut. Rien n'est envoyé au client d'ici.
 */
import { sheetClient, editSheetClient, passportAlert, type Client, type CFacts, type Bk } from './client-memory.js';

const DAY = 86_400_000, HOUR = 3_600_000;
export type ListFact = 'family' | 'prefs' | 'cars' | 'dates' | 'quoted' | 'refused' | 'flags' | 'notes';
export const LIST_FACTS: ListFact[] = ['family', 'prefs', 'cars', 'dates', 'quoted', 'refused', 'flags', 'notes'];
export interface SheetTodo { kind: 'answer' | 'promise' | 'passport' | 'flag'; text: string }

const since = (ms: number): string => { const h = Math.floor(ms / HOUR); return h < 1 ? 'moins d\'une heure' : h < 24 ? `${h} h` : `${Math.floor(h / 24)} jour${h >= 48 ? 's' : ''}`; };
/** Un « merci », « ok », un pouce : la discussion est finie, il n'attend rien. */
const CLOSED = /^(?:[\p{Extended_Pictographic}\uFE0F\u200D\s.!]+|(?:ok(?:ay)?|d'?accord|merci(?: beaucoup| bien)?|parfait|super|[çc]a marche|tr[èe]s bien|entendu|bonne (?:journ[ée]e|soir[ée]e|nuit)|gracias|thanks?(?: you)?|thank you|vale|شكرا|chokran|saha)(?:[\s,.!]|\p{Extended_Pictographic}|\uFE0F)*)+$/iu;

/** Ce qu'il y a à faire pour ce client, le plus important d'abord. Jamais de relance au-delà de 7 jours (sa règle du 26/11). */
export function sheetTodos(c: Pick<Client, 'msgs' | 'promises' | 'facts'>, passport = '', now = Date.now()): SheetTodo[] {
  const out: SheetTodo[] = [];
  const last = c.msgs.filter(m => m.ch !== 'note').at(-1);
  if (last?.dir === 'in' && now - last.at < 7 * DAY && !CLOSED.test(last.text.trim())) out.push({ kind: 'answer', text: `Il attend ta réponse depuis ${since(now - last.at)}` });
  const p = c.promises.filter(x => !x.done && now - x.at < 7 * DAY && !c.msgs.some(m => m.dir === 'out' && m.at > x.at + 60_000)).at(-1);
  if (p) out.push({ kind: 'promise', text: `Promesse à tenir : « ${p.text.slice(0, 140)} »` });
  if (passport) out.push({ kind: 'passport', text: passport.replace(/^🛂\s*/, '') });
  const f = c.facts.flags?.at(-1); if (f) out.push({ kind: 'flag', text: f });
  return out;
}

export interface ClientSheetMemory {
  found: boolean; summary?: string; lang?: string; from?: string; job?: string; referral?: string; tiktok?: string[];
  facts: Partial<Record<ListFact, string[]>>; todos: SheetTodo[]; openPromises: number; first?: number; last?: number; count: number;
  msgs: Array<{ at: number; ch: string; dir: 'in' | 'out'; text: string }>;
}
export const EMPTY: ClientSheetMemory = { found: false, facts: {}, todos: [], openPromises: 0, count: 0, msgs: [] };

export function toSheet(c: Client, bks: Bk[] = [], now = Date.now()): ClientSheetMemory {
  const f: CFacts = c.facts, facts: ClientSheetMemory['facts'] = {};
  for (const k of LIST_FACTS) if (f[k]?.length) facts[k] = f[k];
  return { found: true, summary: f.summary, lang: f.lang, from: f.from, job: f.job, referral: f.referral, tiktok: c.tt, facts,
    todos: sheetTodos(c, passportAlert(c, bks), now), openPromises: c.promises.filter(p => !p.done).length,
    first: c.msgs.length ? c.first : undefined, last: c.msgs.length ? c.last : undefined, count: c.msgs.length,
    msgs: c.msgs.slice(-60).map(m => ({ at: m.at, ch: m.ch, dir: m.dir, text: m.text })) };
}

/** Nom complet ou numéro seulement : un prénom seul pourrait ouvrir la fiche d'un autre. */
export async function clientSheet(name: string, phone: string): Promise<ClientSheetMemory> {
  const r = await sheetClient(name, phone); return r ? toSheet(r.c, r.bks) : EMPTY;
}

/** Correction depuis l'app : ajouter une note / un refus, retirer une info fausse, cocher les promesses. Renvoie la fiche à jour. */
export async function editClientSheet(name: string, phone: string, e: { action: 'ajoute' | 'retire' | 'promesses'; kind?: ListFact; text?: string }): Promise<ClientSheetMemory> {
  await editSheetClient(name, phone, e.action === 'ajoute', c => applyEdit(c, e));
  return clientSheet(name, phone);
}
export function applyEdit(c: Pick<Client, 'facts' | 'promises'>, e: { action: string; kind?: ListFact; text?: string }): void {
  const k = e.kind ?? 'notes', t = String(e.text ?? '').trim().slice(0, 400);
  if (e.action === 'promesses') c.promises.forEach(p => { p.done = true; });
  else if (e.action === 'ajoute' && t) { const l = c.facts[k] ??= []; if (!l.includes(t)) l.push(t); }
  else if (e.action === 'retire' && t) c.facts[k] = (c.facts[k] ?? []).filter(x => x !== String(e.text).trim());
}
