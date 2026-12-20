// 🕰 18/12 Kouider : « il doit être indispensable à la vie, et un affichage incroyable ». Le haut du widget dit QUOI faire ; ceci dit OÙ il en est
// dans sa journée : un ruban (sport, travail, rendez-vous, maintenant) et ce qui vient, avec l'heure exacte (le compte à rebours tourne sur l'iPhone).
// Aucune donnée nouvelle à tenir à jour : routine, séance, agenda FIK, tâches à heure fixe, arrivées clients, prières, météo.
import { localNow, localTs } from './morning-routine.js';

export type DayKind = 'sport' | 'work' | 'rdv' | 'tache' | 'client' | 'reveil' | 'route';
export interface DayBlock { s: string; e: string; kind: DayKind; label: string }
export interface DayInput {
  date: string; now: number; work: { s: string; e: string } | null; sport: { s: string; e: string } | null;
  events: Array<{ s: number; e: number; label: string }>;
  points: Array<{ time: string; label: string; kind: 'tache' | 'client' }>; wake: number | null; prayers: Record<string, string>;
  leave?: { at: number; to: string } | null;
}
export interface DayView { blocks: DayBlock[]; next: Array<{ at: number; hhmm: string; label: string; kind: DayKind }>; prayers: Array<{ n: string; hhmm: string; at: number }> }

const ROUTINE = /^(🟢|🏠|🚿|⏰|🍽️|😴|🕌|🧘|📚|🚗)/u;
const PRIVATE = /libert[ée]|m[ée]dic|pharma|traitement|dose|sevrage|sant[ée]|vitalit|🕊️|objectif perso|appel perso|rdv perso/i;
const KNOWN = /^🏋|\bs[ée]ance\b|\bsalle\b|\bhaut [a-c]\b|\bbas [a-c]\b|\bpecs\b|\bcardio\b|basic.?fit|^\P{L}*(?:belgique|travail|magasin|libre|au lit|dodo|sommeil|r[ée]veil|sport)\b/iu;   // déjà montrés par la routine
/** Rendez-vous médical : l'heure compte, la raison ne regarde personne. */
export const MEDICAL = /m[ée]decin|docteur|\bdr\b|h[oô]pital|clinique|prise de sang|dentiste|\bkin[ée]|psy|radio(?:logie|graphie)|\bIRM\b/i;
/** Seulement ce qui peut s'afficher sur un écran d'accueil ; null = on ne montre pas. */
export function eventLabel(summary: string): string | null {
  if (summary && !ROUTINE.test(summary) && MEDICAL.test(summary)) return 'Rendez-vous';
  if (!summary || ROUTINE.test(summary) || PRIVATE.test(summary) || KNOWN.test(summary)) return null;
  return summary.replace(/^[^\p{L}\d]+/u, '').split(' — ')[0]!.trim().slice(0, 30) || null;
}
/** « 10:00 Agence FIK, 12:00 travail » → 12:00. */
export const workStart = (next: string): string | null => {
  for (const p of next.split(',')) { const m = p.match(/(\d{2}:\d{2})\s*(.*)/); if (m && /travail|magasin|ouverture/i.test(m[2]!) && !/agence|cong[ée]/i.test(m[2]!)) return m[1]!; }
  return null;
};

/** Ses heures de travail aujourd'hui ; null = congé, pause ou Oran. */
export async function workToday(): Promise<{ s: string; e: string } | null> {
  const { date, weekday } = localNow();
  const [kd, mr] = await Promise.all([import('./kouider-dossier.js'), import('./morning-routine.js')]);
  const [cfg, hard, dateOff, from, end, oran] = await Promise.all([mr.getRoutineConfig(), kd.isHardDay(), kd.isDateOff(), kd.dayOffFrom(), kd.workEndToday(), import('./gps-life.js').then(m => m.oranActive())]);
  if (!cfg.enabled || (cfg.pausedUntil && cfg.pausedUntil >= date) || oran || hard || dateOff) return null;
  const s = workStart(cfg.days[weekday]?.next ?? ''), e = end ?? from;
  return s && e && e > s ? { s, e } : null;
}
/** Journée de travail pas finie (avant ou pendant, jusqu'à 30 min de la fin) : il ne « rentre » pas, même à côté du magasin. */
export const workNotDone = (w: { s: string; e: string } | null, hhmm: string): boolean => {
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  return !!w && min(hhmm) < min(w.e) - 30;
};

export function buildDay(i: DayInput): DayView {
  const at = (h: string) => localTs(i.date, h), hm = (t: number) => localNow(t).hhmm;
  const spans: Array<{ s: number; e: number; kind: DayKind; label: string }> = [];
  if (i.sport) spans.push({ s: at(i.sport.s), e: at(i.sport.e), kind: 'sport', label: 'Séance' });
  if (i.work && i.work.e > i.work.s) spans.push({ s: at(i.work.s), e: at(i.work.e), kind: 'work', label: 'Travail' });
  const end = at('23:59');
  for (const ev of i.events) if (ev.e > ev.s && ev.e - ev.s <= 12 * 3600_000 && ev.e > at('00:00') && ev.s < end) spans.push({ s: Math.max(ev.s, at('00:00')), e: Math.min(ev.e, end), kind: 'rdv', label: ev.label });
  spans.sort((a, b) => a.s - b.s);
  const next: DayView['next'] = [];
  for (const b of spans) {
    if (b.s > i.now) next.push({ at: b.s, hhmm: hm(b.s), label: b.label, kind: b.kind });
    if (b.e > i.now && b.kind !== 'rdv') next.push({ at: b.e, hhmm: hm(b.e), label: b.kind === 'work' ? 'Fin du travail' : 'Fin de séance', kind: b.kind });
  }
  for (const p of i.points) if (/^\d{2}:\d{2}$/.test(p.time) && at(p.time) > i.now) next.push({ at: at(p.time), hhmm: p.time, label: p.label, kind: p.kind });
  if (i.leave && i.leave.at > i.now) next.push({ at: i.leave.at, hhmm: hm(i.leave.at), label: `Pars · ${i.leave.to}`, kind: 'route' });
  if (i.wake && i.wake > i.now) next.push({ at: i.wake, hhmm: hm(i.wake), label: 'Réveil', kind: 'reveil' });
  const NAMES: Record<string, string> = { Dohr: 'Dohr', Asr: 'Asr', Maghreb: 'Maghreb', Icha: 'Icha', Fajr: 'Fajr' };
  return {
    blocks: spans.map(b => ({ s: hm(b.s), e: hm(b.e), kind: b.kind, label: b.label })),
    next: next.sort((a, b) => a.at - b.at).slice(0, 8),
    prayers: Object.entries(i.prayers).filter(([n, h]) => NAMES[n] && /^\d{2}:\d{2}$/.test(h)).map(([n, h]) => ({ n: NAMES[n]!, hhmm: h, at: at(h) })),
  };
}

// Heures de prière et météo : mêmes chiffres pour tout le monde → gardés en mémoire, pas redemandés à chaque rafraîchissement
let pray: { date: string; v: Record<string, string> } | null = null;
let meteo: { at: number; v: { temp: number; icon: string; label: string } } | null = null;
const soon = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ms))]).catch(() => null);

async function prayersOf(date: string): Promise<Record<string, string>> {
  if (pray?.date === date) return pray.v;
  const line = await (await import('./life-plus.js')).prayerLine(date);   // '' si coupé dans ses réglages
  const v = Object.fromEntries([...line.matchAll(/(\p{L}+) (\d{2}:\d{2})/gu)].map(m => [m[1]!, m[2]!]));
  if (Object.keys(v).length) pray = { date, v };
  return v;
}
export const skyIcon = (code: number, night: boolean): string => code === 0 ? (night ? 'moon.stars.fill' : 'sun.max.fill') : code <= 2 ? (night ? 'cloud.moon.fill' : 'cloud.sun.fill') : code === 3 ? 'cloud.fill'
  : code <= 48 ? 'cloud.fog.fill' : code <= 57 ? 'cloud.drizzle.fill' : code <= 67 ? 'cloud.rain.fill' : code <= 77 ? 'cloud.snow.fill' : code <= 82 ? 'cloud.rain.fill' : code <= 86 ? 'cloud.snow.fill' : 'cloud.bolt.rain.fill';
async function weather(hhmm: string): Promise<{ temp: number; icon: string; label: string } | null> {
  if (meteo && Date.now() - meteo.at < 30 * 60_000) return meteo.v;
  const loc = await (await import('./location.js')).getLocation('kouider');
  let pos = loc && Date.now() - Date.parse(loc.updated_at) < 3 * 3600_000 ? { lat: loc.lat, lng: loc.lng } : null;
  if (!pos) { const cfg = await (await import('./morning-routine.js')).getRoutineConfig(); pos = cfg.addresses.home ? await (await import('./departures.js')).geocode(cfg.addresses.home) : null; }
  const w = pos && await (await import('./forme-runs-pro.js')).weatherAt(pos.lat, pos.lng, Date.now());
  if (!w) return null;
  meteo = { at: Date.now(), v: { temp: w.temp, icon: skyIcon(w.code, hhmm < '07:30' || hhmm >= '18:00'), label: w.label } };
  return meteo.v;
}

/** Demain en une ligne : « réveil 05h00 · séance 06h00 · travail 12h00 ». Vide = rien de prévu à heure fixe. */
export function tomorrowLine(i: { wake: string | null; sport: string | null; work: string | null; events: Array<{ h: string; label: string }> }): string {
  const h = (s: string) => s.replace(':', 'h');
  const l = [...(i.sport ? [{ h: i.sport, t: 'séance' }] : []), ...(i.work ? [{ h: i.work, t: 'travail' }] : []), ...i.events.map(e => ({ h: e.h, t: e.label }))].sort((a, b) => a.h.localeCompare(b.h));
  return [...(i.wake ? [`réveil ${h(i.wake)}`] : []), ...l.map(x => `${x.t} ${h(x.h)}`)].slice(0, 4).join(' · ');
}

export async function homeDay(): Promise<DayView & { meteo: { temp: number; icon: string; label: string } | null; tomorrow: string }> {
  const now = Date.now(), { date, hhmm, weekday } = localNow(now);
  const [kd, mr, sc, hn] = await Promise.all([import('./kouider-dossier.js'), import('./morning-routine.js'), import('./sport-coach.js'), import('./home-next.js')]);
  const tmr = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const [cfg, hard, dateOff, from, end, oran, sport, log, evs, t, wake, prayers, sky, road, off1, sport1] = await Promise.all([
    mr.getRoutineConfig(), kd.isHardDay(), kd.isDateOff(), kd.dayOffFrom(), kd.workEndToday(), import('./gps-life.js').then(m => m.oranActive()),
    sc.sportToday(date).catch(() => null), sc.readSportLog().catch(() => []),
    soon(import('./google-calendar.js').then(m => m.listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(tmr, '23:59')).toISOString(), 50)), 5000),
    import('./taches.js').then(m => m.tachesList()).catch(() => null), hn.nextWake(hhmm).catch(() => null),
    soon(prayersOf(date), 4000), soon(weather(hhmm), 5000),
    soon(hn.roadNow(hhmm), 5000), Promise.all([kd.isHardDay(1), kd.isDateOff(1)]).then(x => x.some(Boolean)), sc.sportToday(tmr).catch(() => null),
  ]);
  const paused = !cfg.enabled || (!!cfg.pausedUntil && cfg.pausedUntil >= date) || !!oran;
  const s = paused || hard || dateOff ? null : workStart(cfg.days[weekday]?.next ?? ''), e = end ?? from;
  const done = log.some(l => l.date === date);
  const wakeDay = hhmm < '04:00' ? date : tmr, plan1 = cfg.days[(weekday + 1) % 7];
  const { BELGIAN_EVENT } = await import('./algeria-mode.js');
  const evsOk = (evs ?? []).filter(x => !oran || !BELGIAN_EVENT.test(x.summary ?? '')).flatMap(x => { const label = x.transparency !== 'transparent' && x.start.dateTime && x.end.dateTime ? eventLabel(x.summary ?? '') : null; return label ? [{ s: Date.parse(x.start.dateTime!), e: Date.parse(x.end.dateTime!), label }] : []; });
  const tomorrow = paused ? '' : tomorrowLine({
    wake: plan1 && plan1.kind !== 'none' ? plan1.wake ?? null : null, work: off1 ? null : workStart(plan1?.next ?? ''),
    sport: sport1?.slot && !sport1.skipped ? localNow(Date.parse(sport1.slot.start)).hhmm : null,
    events: evsOk.filter(x => localNow(x.s).date === tmr && x.e - x.s <= 12 * 3600_000).map(x => ({ h: localNow(x.s).hhmm, label: x.label })),
  });
  const day = buildDay({
    leave: road?.leaveAt && road.to ? { at: road.leaveAt, to: road.to } : null,
    date, now, work: s && e ? { s, e } : null,
    sport: sport?.slot && !sport.skipped && !done && !oran ? { s: localNow(Date.parse(sport.slot.start)).hhmm, e: localNow(Date.parse(sport.slot.end)).hhmm } : null,
    events: evsOk,
    points: [...(t?.today ?? []).flatMap(x => x.time && (MEDICAL.test(x.text) || !PRIVATE.test(x.text)) ? [{ time: x.time, label: MEDICAL.test(x.text) ? 'Rendez-vous' : x.text.slice(0, 30), kind: 'tache' as const }] : []),
      ...(t?.moves ?? []).flatMap(m => m.date === date && m.time ? [{ time: m.time, label: `${m.client.split(/\s+/)[0]} ${m.kind === 'arrivee' ? 'arrive' : 'rend la voiture'}`, kind: 'client' as const }] : [])],
    wake: wake && !paused ? localTs(wakeDay, wake) : null, prayers: prayers ?? {},
  });
  return { ...day, meteo: sky, tomorrow };
}
