// 01/01/2027 — « j'ai changé mes heures de travail et j'avais encore du temps libre et FIK pendant le travail ».
// Une seule règle pour tous les chemins (phrase, outil du cerveau, appli) : quand le travail d'UN jour change, le reste de la journée suit.
// Chaque bloc repart de son heure NORMALE (celle de sa série), puis s'écarte du travail : changer d'avis trois fois redonne toujours la bonne journée.
// Seuls les blocs de son planning bougent (FIK, libre, famille, repas). Un vrai rendez-vous n'est jamais touché : il est signalé.
import { localNow, localTs, PRE_WORK_MEAL_TITLE } from './morning-routine.js';
import type { AgendaEvent } from './google-calendar.js';
import { kvJson, kvPut } from './ai-util.js';

export type Kind = 'famille' | 'fik' | 'libre';
export interface Bloc { id: string; title: string; kind: Kind; s: number; e: number; bs: number; be: number }   // minutes : maintenant (s,e) et d'habitude (bs,be)
export interface Move { id: string; title: string; kind: Kind; s: number; e: number }
type Span = [number, number];
const MIN: Record<Kind, number> = { famille: 30, fik: 30, libre: 30 };
const SOIR = 22 * 60, MATIN = 8 * 60;
const hits = (a: Span, b: Span) => a[0] < b[1] && a[1] > b[0];
export const kindOf = (t: string): Kind | null => /^🟢/u.test(t) ? 'libre' : /^🏢\s*Agence FIK/u.test(t) ? 'fik' : /^🏠\s*Maison/u.test(t) ? 'famille' : null;

/** La journée autour du travail. `baseEnd` = fin habituelle du travail ce jour-là. `busy` = sport, rendez-vous… (jamais déplacés). null dans `off` = plus de place. */
export function layDay(blocs: Bloc[], work: Span, baseEnd: number | null, busy: Span[]): { moves: Move[]; off: Bloc[] } {
  const placed = new Map<string, Span>(), off: Bloc[] = [], wait: Bloc[] = [];
  for (const b of blocs) {
    if (!hits([b.bs, b.be], work)) { placed.set(b.id, [b.bs, b.be]); continue; }
    const avant: Span = [b.bs, Math.min(b.be, work[0])], apres: Span = [Math.max(b.bs, work[1]), b.be];
    const best = apres[1] - apres[0] >= avant[1] - avant[0] ? apres : avant;
    if (best[1] - best[0] >= Math.min(MIN[b.kind], b.be - b.bs)) placed.set(b.id, best); else wait.push(b);
  }
  // FIK d'abord, puis libre, puis famille : juste après le travail, sinon le matin avant
  const order: Kind[] = ['fik', 'libre', 'famille'];
  let after = work[1];
  for (const b of wait.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.bs - y.bs)) {
    const len = b.be - b.bs, others = () => [...busy, ...[...placed].filter(([id]) => blocs.find(x => x.id === id)!.kind !== 'famille').map(([, v]) => v)];
    const fit = (from: number, to: number): Span | null => { for (let t = from; t + len <= to; t += 15) if (!others().some(o => hits([t, t + len], o))) return [t, t + len]; return null; };
    const late = work[1] >= 20 * 60, p = (late ? fit(MATIN, work[0] - 20) : null) ?? fit(work[1], SOIR) ?? fit(MATIN, work[0] - 20);
    if (!p) { off.push(b); continue; }
    placed.set(b.id, p); if (p[0] >= work[1]) after = Math.max(after, p[1]);
  }
  // il finit plus tôt : ce qui commençait à la fin du travail (la famille en premier) commence dès maintenant
  if (baseEnd != null && work[1] < baseEnd) {
    const first = blocs.filter(b => placed.has(b.id) && b.bs >= baseEnd && b.bs <= baseEnd + 60).sort((a, b) => Number(b.kind === 'famille') - Number(a.kind === 'famille') || a.bs - b.bs)[0];
    if (first) { let from = after; for (const r of busy.filter(r => r[0] < from + 30 && r[1] > from).sort((a, b) => a[0] - b[0])) from = Math.max(from, r[1]); if (first.be - from >= 30) placed.set(first.id, [from, placed.get(first.id)![1]]); }
  }
  // la famille commence après les blocs FIK / libre déplacés
  for (const b of blocs.filter(x => x.kind === 'famille' && placed.has(x.id))) { const v = placed.get(b.id)!; if (wait.length && v[0] < after && v[0] >= work[1] && v[1] - after >= 30) placed.set(b.id, [after, v[1]]); }
  return { moves: blocs.filter(b => placed.has(b.id)).map(b => ({ id: b.id, title: b.title, kind: b.kind, s: placed.get(b.id)![0], e: placed.get(b.id)![1] })).filter(m => { const b = blocs.find(x => x.id === m.id)!; return b.s !== m.s || b.e !== m.e; }), off };
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, say = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}`;
type Api = Pick<typeof import('./google-calendar.js'), 'listAgendaRange' | 'updateAgendaEvent' | 'deleteAgendaEvent' | 'agendaSeriesSpan' | 'restoreAgendaRange'>;
const NOM: Record<Kind, string> = { famille: 'Famille', fik: 'FIK', libre: 'Libre pour un RDV' };

/** Appelé après TOUT changement des heures de travail d'un jour. Retourne ce qui a suivi, en clair ('' = rien à changer). */
export async function followWork(date: string, api?: Api, only?: string, known?: { start: string; end: string }): Promise<string> {
  const G = api ?? await import('./google-calendar.js');
  const [from, to] = [new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString()];
  const min = (iso: string) => { const l = localNow(Date.parse(iso)); return l.date < date ? 0 : l.date > date ? 24 * 60 : Number(l.hhmm.slice(0, 2)) * 60 + Number(l.hhmm.slice(3)); };
  const key = `agenda:suivi:${date}`, gone = await kvJson<string[]>(key, []);
  let evs = await G.listAgendaRange(from, to, 80); if (!evs) return '';
  // des blocs retirés par nous un peu plus tôt : on les remet d'abord, puis on refait la journée
  if (gone.length) { await G.restoreAgendaRange(from, to, new RegExp(`^(?:${gone.map(g => g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`, 'u')).catch(() => null); await kvPut(key, [], 86_400); evs = await G.listAgendaRange(from, to, 80) ?? evs; }
  const timed = evs.filter(e => e.id && e.start?.dateTime && e.end?.dateTime), works = timed.filter(e => /belgique.*travail/i.test(e.summary ?? ''));
  const w = works.find(e => e.id === only) ?? works[0]; if (!w) return '';
  // l'agenda vient d'être changé : on part des heures écrites, même si Google renvoie encore les anciennes
  if (known && w.id === only) { w.start = { ...w.start, dateTime: new Date(localTs(date, known.start)).toISOString() }; w.end = { ...w.end, dateTime: new Date(localTs(date, known.end)).toISOString() }; }
  const now = (e: AgendaEvent): Span => [min(e.start.dateTime!), min(e.end.dateTime!)];
  const work: Span = [Math.min(...works.map(e => now(e)[0])), Math.max(...works.map(e => now(e)[1]))];
  const usual = async (e: AgendaEvent): Promise<Span> => {
    const x = e.recurringEventId ? await G.agendaSeriesSpan(e.id!, e.recurringEventId).catch(() => null) : null;
    return x && localNow(x.start).date === date ? [min(new Date(x.start).toISOString()), Math.min(24 * 60, min(new Date(x.start).toISOString()) + x.minutes)] : now(e);
  };
  const wBase = await usual(w), blocs: Bloc[] = [], busy: Span[] = [], clash: string[] = [], out: string[] = [];
  const meal = timed.find(e => (e.summary ?? '').startsWith(PRE_WORK_MEAL_TITLE));
  for (const e of timed) {
    const t = e.summary ?? '', k = kindOf(t), n = now(e);
    if (works.includes(e) || e === meal) continue;
    if (k) { const [bs, be] = await usual(e); blocs.push({ id: e.id!, title: t, kind: k, s: n[0], e: n[1], bs, be }); continue; }
    if (/^(?:🧠|🎬|😴|📬|🎯|💧|🥜)/u.test(t) || (e.transparency === 'transparent')) continue;   // petits rappels : ne bloquent rien
    busy.push(n); if (hits(n, work)) clash.push(`${t.split(' — ')[0]} à ${say(n[0])}`);
  }
  const day = (m: number) => `${date}T${hhmm(Math.min(m, 23 * 60 + 59))}:00`, iso = (m: number) => new Date(localTs(date, day(m).slice(11, 16))).toISOString();
  // repas : 1 h avant le travail, sauf si le petit-déjeuner ou la séance est déjà là
  if (meal) {
    const a = work[0] - 60, b = work[0] - 20, n = now(meal);
    if (a < 6 * 60 || busy.some(x => hits([a, b], x))) { if (await G.deleteAgendaEvent(meal.id!)) { gone.push(meal.summary); out.push('🍽️ Repas d\'avant le travail retiré : ton petit-déjeuner est juste avant.'); } }
    else { if ((n[0] !== a || n[1] !== b) && await G.updateAgendaEvent(meal.id!, { start: iso(a), end: iso(b) })) out.push(`🍽️ Repas avant le travail : ${say(a)}.`); busy.push([a, b]); }
  }
  const { moves, off } = layDay(blocs, work, wBase[1], busy), ko: string[] = [];
  for (const m of moves) (await G.updateAgendaEvent(m.id, { start: iso(m.s), end: iso(m.e) })) ? out.push(`${{ famille: '🏠', fik: '🏢', libre: '🟢' }[m.kind]} ${NOM[m.kind]} : ${say(m.s)} → ${say(m.e)}.`) : ko.push(NOM[m.kind]);
  for (const b of off) if (await G.deleteAgendaEvent(b.id)) { gone.push(b.title); out.push(`${NOM[b.kind]} retiré ce jour-là : plus de place.`); } else ko.push(NOM[b.kind]);
  if (gone.length) await kvPut(key, [...new Set(gone)], Math.max(2, Math.ceil((Date.parse(date) - Date.now()) / 86_400_000) + 3) * 86_400);
  if (clash.length) out.push(`⚠️ Tombe pendant ton travail : ${clash.slice(0, 3).join(' ; ')}. Je déplace ?`);
  if (ko.length) out.push(`❌ L'agenda a refusé : ${ko.join(', ')}. Redemande-moi dans un moment.`);
  return out.join('\n');
}
