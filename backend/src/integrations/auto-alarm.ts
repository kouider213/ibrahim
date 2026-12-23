/**
 * ⏰ ALARME AUTOMATIQUE (16/12, Kouider : « il crée lui-même les alarmes tous les jours via mon agenda sans que je lui demande,
 * et les coupe quand il voit que je suis réveillé »).
 * Son raccourci « Dzaryx faire » passe chaque fois qu'il ferme Telegram (GET /phone-do) : on y glisse l'alarme de demain à partir
 * de 20 h (une alarme iPhone sonne à la PROCHAINE fois qu'il est cette heure → jamais trop tôt dans la journée).
 * L'heure est calculée par le code (routine + agenda), jamais par l'IA. Rien à lever = pas d'alarme.
 * Couper (`alarm_off`) demande un bloc de plus dans son raccourci : sans lui, l'élément est simplement ignoré.
 */
import { kvJson, kvPut, tg } from './ai-util.js';
import { localNow, localTs } from './morning-routine.js';

const STATE = 'iphone:auto-alarm', CFG = 'iphone:auto-alarm:cfg', MANUAL = 'iphone:manual-alarm';
export interface AlarmPlan { time: string; why: string }
export interface AlarmState { date: string; time: string; why: string; sentAt: number; offAt?: number; n?: number }
/** 16/12 (Kouider : « au moins 3, avec 5 min de décalage, pour être sûr que je suis réveillé ») : toute alarme part par 3. */
export const SERIES = 3, STEP_MIN = 5;
export const alarmSeries = (time: string, n = SERIES): string[] => Array.from({ length: n }, (_, i) => fromMin((toMin(time) + i * STEP_MIN) % 1440));
interface Ev { summary?: string; start: { dateTime?: string }; transparency?: string }
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const say = (t: string) => `${Number(t.slice(0, 2))} h${t.slice(3, 5) === '00' ? '' : ` ${t.slice(3, 5)}`}`;

const RDV_RE = /\b(rdv|rendez[- ]vous|m[ée]decin|docteur|dr|dentiste|h[ôo]pital|clinique|notaire|banque|commune|analyses?|prise de sang)\b/iu;
const NOT_HIM_RE = /client|r[ée]servation|booking|location|🔑|🚗|🎬|🎯|🧠|😴/iu;

/** L'heure de lever d'un jour, à partir de la routine et de l'agenda (null = rien ne l'oblige à se lever tôt). Pure, testée. */
export function planAlarm(o: {
  date: string; kind: 'sport' | 'work' | 'none'; wake?: string | null; sport?: [string, string] | null; sportSkipped: boolean; paused: boolean;
  events: Ev[] | null; flightAt?: number | null; at: (ts: number) => { date: string; hhmm: string };
}): AlarmPlan | null {
  const cands: AlarmPlan[] = [];
  const evs = (o.events ?? []).flatMap(e => { if (!e.start.dateTime) return []; const l = o.at(Date.parse(e.start.dateTime)); return l.date === o.date ? [{ t: e.summary ?? '', hhmm: l.hhmm, free: e.transparency === 'transparent' }] : []; });
  if (!o.paused && o.wake) {
    if (o.kind === 'sport' && !o.sportSkipped) {
      const gym = evs.find(e => /^🏋️/u.test(e.t));
      // l'agenda a raison : créneau enlevé = pas d'alarme ; créneau déplacé = lever décalé d'autant
      if (gym || !o.events) {
        const t = toMin(o.wake) + (gym && o.sport ? toMin(gym.hhmm) - toMin(o.sport[0]) : 0);
        if (t >= 3 * 60 && t < 11 * 60) cands.push({ time: fromMin(t), why: 'salle' });
      }
    } else if (o.kind === 'work') cands.push({ time: o.wake, why: 'travail' });
  }
  for (const e of evs) if (!e.free && e.hhmm >= '05:00' && e.hhmm < '10:00' && RDV_RE.test(e.t) && !NOT_HIM_RE.test(e.t)) cands.push({ time: fromMin(toMin(e.hhmm) - 75), why: e.t.replace(/^[^\p{L}\d]+/u, '').slice(0, 40) });
  if (o.flightAt) { const l = o.at(o.flightAt - 3.75 * 3600_000); if (l.date === o.date && l.hhmm < '11:00') cands.push({ time: l.hhmm, why: 'vol' }); }
  return cands.sort((a, b) => a.time.localeCompare(b.time))[0] ?? null;
}

export async function alarmFor(date: string): Promise<AlarmPlan | null> {
  const mr = await import('./morning-routine.js');
  const cfg = await mr.getRoutineConfig();
  const plan = await mr.effectiveDay(cfg, date);
  const [paused, sportSkipped, events, trips, dnd] = await Promise.all([
    mr.routinePausedReason(date, cfg).catch(() => null),
    import('./sport-coach.js').then(m => m.isSportSkipped(date)).catch(() => false),
    import('./google-calendar.js').then(m => m.listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '12:00')).toISOString(), 60)).catch(() => null),
    import('./trips.js').then(m => m.readTrips()).catch(() => []),
    plan?.wake ? import('../notifications/dnd.js').then(m => m.dndAt(localTs(date, plan.wake!))).catch(() => null) : null,
  ]);
  const flightAt = trips.filter(t => t.who === 'kouider' && t.kind === 'flight' && localNow(t.departAt).date === date).map(t => t.departAt).sort()[0] ?? null;
  return planAlarm({ date, kind: plan?.kind ?? 'none', wake: plan?.wake ?? null, sport: plan?.sport ?? null, sportSkipped, paused: !!paused || !!dnd, events, flightAt, at: ts => localNow(ts) });
}

const enabled = async () => (await kvJson<{ on?: boolean }>(CFG, {})).on !== false;
/** Sa propre alarme demandée ce soir (« réveille-moi à 6 h ») passe devant l'automatique. */
export async function noteManualAlarm(time: string): Promise<void> { await kvPut(MANUAL, { at: Date.now(), time }); }
const nextNight = () => { const n = localNow(); return n.hhmm < '03:00' ? n.date : addDays(n.date, 1); };
async function manualTonight(): Promise<string | null> {
  const m = await kvJson<{ at: number; time: string } | null>(MANUAL, null);
  return m && Date.now() - m.at < 12 * 3600_000 && m.time >= '03:00' && m.time < '11:00' ? m.time : null;
}

/** 23/12 : son raccourci a-t-il le bloc qui coupe une alarme ? Tant que non : on ouvre Horloge et on le lui DIT (3 alarmes ont sonné
 *  alors qu'il était malade : la coupure était envoyée, l'iPhone l'ignorait, et personne ne l'avait prévenu). */
const OFF_BLOCK = 'iphone:off-block';
export const hasOffBlock = async (): Promise<boolean> => (await kvJson<boolean>(OFF_BLOCK, false).catch(() => false)) === true;
export const CLOCK_URL = 'clock-alarm://';
export const offItems = (s: Pick<AlarmState, 'time' | 'n'>, block: boolean): AlarmItem[] => [
  ...alarmSeries(s.time, s.n ?? 1).map(time => ({ do: 'alarm_off' as const, time, label: 'Dzaryx' })),
  ...(block ? [] : [{ do: 'open' as const, time: '', label: 'Horloge', url: CLOCK_URL }]),
];
export const alarmLeftText = (s: Pick<AlarmState, 'time' | 'n'>, block: boolean): string => {
  const l = alarmSeries(s.time, s.n ?? 1), many = l.length > 1;
  return block ? `⏰ ${many ? 'Tes alarmes' : 'Ton alarme'} de ${l.map(say).join(', ')} : touche le lien (ou ferme Telegram) et ton iPhone ${many ? 'les' : 'la'} coupe.`
    : `⚠️ ${many ? `Tes ${l.length} alarmes` : 'Ton alarme'} de ${l.map(say).join(', ')} ${many ? 'sont' : 'est'} encore sur ton iPhone et je ne peux pas ${many ? 'les' : 'la'} couper moi-même. Touche le lien (ou ferme Telegram) : Horloge s'ouvre, désactive-${many ? 'les' : 'la'}.`;
};
/** Séance annulée / repos : les alarmes déjà posées pour ce jour n'ont plus de raison → la phrase à lui dire ('' = rien à couper). */
export async function alarmsAfterCancel(date: string): Promise<string> {
  const st = await kvJson<AlarmState | null>(STATE, null), now = localNow();
  if (!st || st.date !== date || st.offAt || (date === now.date && now.hhmm > alarmSeries(st.time, st.n ?? 1).at(-1)!)) return '';
  if (await alarmFor(date)) return '';                       // travail, RDV, vol : il doit quand même se lever
  await import('./iphone-actions.js').then(m => m.markPhoneQueued());
  return alarmLeftText(st, await hasOffBlock());
}

export type AlarmItem = { do: 'alarm' | 'alarm_off' | 'open'; time: string; label: string; url?: string };
/** Appelé à chaque passage du raccourci : ce qu'il faut ajouter (alarme de demain, ou coupure).
 *  `save` n'est appelé QUE si la réponse part vraiment : sinon Dzaryx croirait l'alarme posée et il ne serait pas réveillé. */
export async function alarmsForPull(pending: string[]): Promise<{ items: AlarmItem[]; save: () => Promise<void> }> {
  const { date, hhmm } = localNow(), out: AlarmItem[] = [];
  let next: AlarmState | null = null;
  const done = () => ({ items: out, save: async () => { if (next) await kvPut(STATE, next); } });
  if (!await enabled()) return done();
  const st = await kvJson<AlarmState | null>(STATE, null);
  // levé tout seul : simple coupure ; lever annulé : Horloge s'ouvre en plus si son raccourci ne sait pas couper
  const off = async (s: AlarmState, cancelled: boolean) => { out.push(...offItems(s, !cancelled || await hasOffBlock())); };
  // Séance annulée après minuit, avant que ça sonne
  if (st && st.date === date && !st.offAt && hhmm < st.time && !await alarmFor(date)) { await off(st, true); next = { ...st, offAt: Date.now() }; return done(); }
  // Matin : il a parlé à Dzaryx → l'alarme (ou sa répétition) n'a plus rien à faire
  if (st && st.date === date && !st.offAt && hhmm >= '04:00' && toMin(hhmm) <= toMin(st.time) + 60) {
    const last = await import('./morning-routine.js').then(m => m.lastKouiderActivity()).catch(() => 0);
    if (last >= localTs(date, '04:00')) { await off(st, false); next = { ...st, offAt: Date.now() }; }
    return done();
  }
  if (hhmm < '20:00' && hhmm >= '03:00') return done();
  const target = nextNight();
  const cur = st?.date === target && !st.offAt ? st : null;
  const manual = await manualTonight();
  const want = manual ? null : await alarmFor(target);
  if (cur && cur.time !== want?.time) { await off(cur, !want); next = { ...cur, offAt: Date.now() }; }
  // même heure mais série incomplète (alarme seule envoyée avant les séries de 3) → seulement celles qui manquent
  const have = want && cur?.time === want.time ? cur.n ?? 1 : 0;
  if (want && have < SERIES && !(target === date && want.time <= hhmm)) {
    for (const t of alarmSeries(want.time).slice(have)) if (!pending.includes(t)) out.push({ do: 'alarm', time: t, label: 'Dzaryx' });
    next = { date: target, time: want.time, why: want.why, sentAt: Date.now(), n: SERIES };
  }
  return done();
}

/** 22 h 35 : le raccourci n'est pas passé ce soir → un seul message ; le fermer suffit à créer l'alarme. */
export async function jobAlarmReminder(): Promise<void> {
  const { date, hhmm } = localNow();
  if (hhmm < '22:35' || hhmm >= '23:00' || !await enabled() || await manualTonight()) return;
  const target = addDays(date, 1), st = await kvJson<AlarmState | null>(STATE, null);
  const want = await alarmFor(target).catch(() => null);
  if (!want || (st?.date === target && !st.offAt && st.time === want.time)) return;
  const K = 'iphone:auto-alarm:told';
  if (await kvJson<string>(K, '') === target) return;
  await kvPut(K, target);
  await tg(`⏰ Tes ${SERIES} alarmes de demain (${alarmSeries(want.time).map(say).join(', ')} — ${want.why}) sont prêtes. Ferme Telegram et elles se mettent toutes seules.`);
}

/** « mes alarmes automatiques », « arrête les alarmes automatiques ». */
export async function autoAlarmTool(on: unknown): Promise<string> {
  if (on !== undefined) await kvPut(CFG, { on: !(on === false || /^(0|false|off|non)$/i.test(String(on))) });
  if (!await enabled()) return '⏰ Alarmes automatiques COUPÉES. Il peut les remettre quand il veut (« remets les alarmes automatiques »).';
  const target = nextNight(), st = await kvJson<AlarmState | null>(STATE, null), manual = await manualTonight(), want = manual ? null : await alarmFor(target);
  return `⏰ Alarmes automatiques ACTIVES. Prochain réveil (${target}) : ${manual ? `celui qu'il a demandé, ${say(manual)}` : want ? `${alarmSeries(want.time).map(say).join(', ')} (${want.why} — ${SERIES} alarmes, ${STEP_MIN} min entre chaque)` : 'aucun, rien ne l\'oblige à se lever tôt'}. `
    + (st?.date === target && !st.offAt ? 'Déjà envoyé à son iPhone.' : 'Pas encore sur son iPhone : il part à partir de 20 h, dès qu\'il ferme Telegram.');
}
