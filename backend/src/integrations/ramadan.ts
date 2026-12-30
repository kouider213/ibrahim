/**
 * 🌙 RAMADAN DANS FORME (30/12) — ses séances de 6 h passent après le ftour, plus courtes, SEULEMENT après son oui.
 * L'heure du ftour (coucher du soleil) est calculée pour chaque jour ; la séance commence 1 h 45 après, quand l'agenda est libre.
 * Une question avec boutons une semaine avant ; ensuite l'interrupteur est dans FORME. Ce qu'il déplace lui-même n'est jamais touché.
 */
import { kvGet, kvSet } from './app-store.js';
import { kvJson, kvPut } from './ai-util.js';
import { localNow, localTs, TZ, tzOffsetMin } from './morning-routine.js';
import { isRamadan } from './supp-reminder.js';
import { computeDayMove } from './sport-coach.js';
import type { AgendaEvent } from './google-calendar.js';

const KEY = 'kouider:forme:ramadan';
export const AFTER_IFTAR = 105, LAST_START = 21 * 60 + 30, MINUTES = 60;
interface Cfg { on: boolean; asked?: string; moved: Record<string, string>; busy?: Record<string, string> }
const cfgNow = async (): Promise<Cfg> => ({ on: false, moved: {}, ...await kvJson<Partial<Cfg>>(KEY, {}) });
const addDays = (s: string, n: number) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const PLACES = { bxl: { lat: 50.88, lng: 4.32 }, oran: { lat: 35.7, lng: -0.63 } };

/** Le ramadan en cours ou le prochain (dates calculées : le vrai début peut varier d'un jour). */
export function nextRamadan(today: string): { start: string; end: string } {
  let s = today;
  if (isRamadan(today)) while (isRamadan(addDays(s, -1))) s = addDays(s, -1);
  else while (!isRamadan(s)) s = addDays(s, 1);
  let e = s; while (isRamadan(addDays(e, 1))) e = addDays(e, 1);
  return { start: s, end: e };
}
/** Coucher du soleil en minutes depuis minuit, heure locale (formule NOAA, à 1-2 min près). */
export function sunset(date: string, p: { lat: number; lng: number }, tz: string = TZ): number {
  const noon = Date.parse(`${date}T12:00:00Z`), n = Math.floor((noon - Date.UTC(Number(date.slice(0, 4)), 0, 1)) / 86_400_000), r = Math.PI / 180;
  const g = (2 * Math.PI / 365) * (n + 0.25);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(p.lat * r) * Math.cos(dec)) - Math.tan(p.lat * r) * Math.tan(dec)) / r;
  return Math.round(720 - 4 * (p.lng - ha) - eq + tzOffsetMin(noon, tz));
}
/** Première heure possible après le ftour ; trajet de 30 min compris. null + raison si la soirée est prise. */
export function pickStart(date: string, iftar: number, evs: AgendaEvent[]): { start: string } | { start: null; why: string } {
  let why = 'soirée déjà prise';
  for (let m = Math.ceil((iftar + AFTER_IFTAR) / 15) * 15; m <= LAST_START; m += 15) {
    const at = localTs(date, hhmm(m)), road = at - 30 * 60_000;
    const onRoad = evs.find(e => e.start.dateTime && e.end?.dateTime && e.transparency !== 'transparent' && !/^(🚗|🏋️|🚿|🟢)/u.test(e.summary ?? '') && Date.parse(e.start.dateTime) < at && Date.parse(e.end.dateTime) > road);
    if (onRoad) { why = `${(onRoad.summary ?? 'un rendez-vous').slice(0, 50)} à cette heure`; continue; }
    const mv = computeDayMove(evs, at, null, MINUTES * 60_000);
    if (mv.ok) return { start: hhmm(m) };
    why = mv.why;
  }
  return { start: null, why };
}
const place = async (date: string) => (await import('./algeria-mode.js').then(m => m.algeriaCovers(date)).catch(() => false)) ? PLACES.oran : PLACES.bxl;

/** Déplace les séances des 7 prochains jours (seulement si c'est activé). */
export async function applyRamadan(): Promise<string> {
  const c = await cfgNow(); if (!c.on) return 'non activé';
  const S = await import('./sport-coach.js'), R = await import('./morning-routine.js'), { listAgendaRange } = await import('./google-calendar.js');
  const { slots } = await S.planSportWeek(false), his = await R.sportTimeMoves(), { date: today } = localNow(), done: string[] = [];
  c.busy = Object.fromEntries(Object.entries(c.busy ?? {}).filter(([d]) => d >= today)); c.moved = Object.fromEntries(Object.entries(c.moved).filter(([d]) => d >= today));
  for (const s of slots) {
    if (!isRamadan(s.date) || Date.parse(s.start) < Date.now() || c.moved[s.date] || his[s.date]) continue;   // déjà fait, ou déplacée par lui
    const iftar = sunset(s.date, await place(s.date)); if (toMin(localNow(Date.parse(s.start)).hhmm) >= iftar) continue;
    const evs = await listAgendaRange(new Date(localTs(s.date, '00:00')).toISOString(), new Date(localTs(s.date, '23:59')).toISOString(), 60).catch(() => null);
    if (!evs) continue;
    const p = pickStart(s.date, iftar, evs);
    if (p.start === null) { c.busy[s.date] = p.why; continue; }
    const r = await S.moveSportTime({ start: p.start, date: s.date, minutes: MINUTES });
    if (r.startsWith('✅')) { c.moved[s.date] = p.start; delete c.busy[s.date]; done.push(s.date); } else c.busy[s.date] = 'l\'agenda a refusé, je réessaie demain';
  }
  await kvPut(KEY, c);
  return `${done.length} séance(s) déplacée(s)`;
}
/** L'interrupteur. Coupé : les séances que Dzaryx avait déplacées reviennent à leur heure ; les siennes ne bougent pas. */
export async function setRamadan(on: boolean): Promise<string> {
  const c = await cfgNow(), { date: today } = localNow(), r = nextRamadan(today);
  if (on) {
    await kvPut(KEY, { ...c, on: true, asked: r.start });
    await applyRamadan();
    const v = await ramadanView(), l = v.days.filter(d => d.moved).map(d => `• ${frDay(d.date)} : ftour ${say(d.iftar)}, séance ${say(d.start!)}`);
    return `✅ Ramadan : tes séances passent après le ftour, 1 h maximum, mêmes charges et moins de séries.${l.length ? `\n${l.join('\n')}` : `\nElles se déplacent toutes seules à partir du ${frDay(r.start)}.`}\nTu peux couper ça dans FORME, page Séance.`;
  }
  const S = await import('./sport-coach.js'), R = await import('./morning-routine.js'), cfg = await R.getRoutineConfig(), his = await R.sportTimeMoves(), left: Record<string, string> = {}; let back = 0;
  for (const [d, t] of Object.entries(c.moved)) {
    const base = cfg.days[localNow(localTs(d, '12:00')).weekday]?.sport?.[0]; if (d < today || !base) continue;
    if (toMin(base) + (his[d] ?? 0) !== toMin(t)) continue;   // il l'a remise ailleurs lui-même
    if (Date.parse(new Date(localTs(d, base)).toISOString()) < Date.now()) continue;   // l'heure du matin est passée : on garde ce soir
    if ((await S.moveSportTime({ start: base, date: d })).startsWith('✅')) back++; else left[d] = t;
  }
  await kvPut(KEY, { ...c, on: false, asked: r.start, moved: left, busy: {} });
  return `✅ D'accord, tes séances gardent leur heure habituelle pendant le ramadan.${back ? ` ${back} séance${back > 1 ? 's remises' : ' remise'} à l'heure normale.` : ''}${Object.keys(left).length ? ' ⚠️ L\'agenda a refusé une partie du changement : réessaie dans un moment.' : ''}`;
}
const frDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const say = (t: string) => t.replace(':', ' h ');

export interface RamadanView { show: boolean; on: boolean; now: boolean; start: string; end: string; in: number; days: Array<{ date: string; iftar: string; start?: string; moved: boolean; busy?: string }>; example: { iftar: string; start: string } }
export async function ramadanView(today = localNow().date): Promise<RamadanView> {
  const c = await cfgNow(), r = nextRamadan(today), left = Math.round((Date.parse(r.start) - Date.parse(today)) / 86_400_000);
  const S = await import('./sport-coach.js'), st = await S.plannedSlots().catch(() => []), days: RamadanView['days'] = [];
  for (const s of st) if (isRamadan(s.date)) days.push({ date: s.date, iftar: hhmm(sunset(s.date, await place(s.date))), start: localNow(Date.parse(s.start)).hhmm, moved: !!c.moved[s.date], ...(c.busy?.[s.date] ? { busy: c.busy[s.date]! } : {}) });
  const d0 = today > r.start ? today : r.start, i = sunset(d0, await place(d0));
  return { show: left <= 14, on: c.on, now: left <= 0, start: r.start, end: r.end, in: Math.max(0, left), days, example: { iftar: hhmm(i), start: hhmm(Math.ceil((i + AFTER_IFTAR) / 15) * 15) } };
}

export const RAMADAN_LABELS = ['Oui, après le ftour', 'Non, garde mes heures'];
export const askText = (v: Pick<RamadanView, 'start' | 'example' | 'now'>) => `🌙 ${v.now ? 'Le ramadan a commencé' : `Le ramadan commence vers le ${frDay(v.start)} (à un jour près)`}. Ta séance de sport du matin tomberait à jeun.\n\nJe peux la mettre après le ftour : ftour à ${say(v.example.iftar)}, séance à ${say(v.example.start)}, 1 h maximum, mêmes charges et moins de séries. Je regarde ton agenda chaque jour avant de la placer.\n\nJe le fais pour tout le mois ?`;
/** Toutes les 5 min : la question une seule fois, puis le placement une fois par jour. */
export async function jobRamadan(): Promise<string> {
  const { date, hhmm: t } = localNow(), r = nextRamadan(date), left = (Date.parse(r.start) - Date.parse(date)) / 86_400_000, c = await cfgNow();
  if (left > 7) { if (c.on && left > 60) await kvPut(KEY, { on: false, moved: {}, ...(c.asked ? { asked: c.asked } : {}) }); return 'pas encore'; }   // ramadan fini : on redemandera l'an prochain
  if (c.on) {
    const k = `kouider:forme:ramadan:${date}`; if (t < '03:00' || await kvGet(k)) return 'fait';
    await kvSet(k, '1', 2 * 86_400); return applyRamadan();
  }
  if (c.asked === r.start || t < '14:00' || t >= '21:00') return 'rien';
  if (!(await import('../notifications/dnd.js').then(d => d.dndAllowsMessage()).catch(() => true))) return 'silence';
  await kvPut(KEY, { ...c, asked: r.start });   // avant l'envoi : jamais deux fois
  const text = askText(await ramadanView(date));
  if (!(await import('./conscience.js').then(m => m.sendBotButtons(text, RAMADAN_LABELS.map((x, i) => ({ text: x, data: `dz:ramadan:${i + 1}` })))).catch(() => false)))
    await import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(`${text}\nTu peux l'activer dans FORME, page Séance.`, undefined, 'kouider', undefined, true));
  return 'question envoyée';
}
