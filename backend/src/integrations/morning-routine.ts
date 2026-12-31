import { kvGet, kvGetStrict, kvSet } from './app-store.js';
import { createAnthropic, QUALITY } from './anthropic-compat.js';
import { kouiderDossierText, kouiderDossierTool } from './kouider-dossier.js';
import { createAgendaEvent, deleteAgendaEvent, listAgendaRange, updateAgendaEvent, updateAgendaSeries, shiftAgendaSeries, restoreAgendaRange } from './google-calendar.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { callOwner, getPendingCall } from '../notifications/voice-call.js';

// ROUTINE DU MATIN (demande de Kouider 2026-10-15) : sport chaque matin sauf le jeudi (ouverture du magasin tôt),
// douche + petit-déj avant le travail. Chaque matin à l'heure du réveil, Dzaryx envoie un message de motivation
// (famille, santé, business, mental, citation) et demande « tu es réveillé ? ». Tant qu'il ne répond
// pas (message Telegram/app ou appel décroché), il est considéré endormi : appel au bout de callAfterMin, rappel ensuite.
// Pause (vacances, repos) : outil morning_routine, ou automatique pendant un voyage enregistré (trips.ts).
// Les trajets (salle, travail, aéroport) et le trafic sont suivis par departures.ts à partir de l'agenda FIK.

/** Fuseau de l'endroit où est Kouider (mode Algérie → Africa/Algiers : 1 h de moins que Bruxelles l'été). Liaison vivante : les imports suivent. */
export let TZ = 'Europe/Brussels';
export const setLocalTz = (tz: 'Europe/Brussels' | 'Africa/Algiers'): void => { TZ = tz; };
const CONFIG_KEY = 'routine:config';
const HISTORY_KEY = 'routine:history';
const ACTIVE_KEY = 'kouider:last_active';
const CALENDAR_FLAG = 'routine:calendar:v1';
const DAYS_V2_FLAG = 'routine:days:v5';   // v5 : douche « famille » (dim/lun) séparée de « douche + petit-déj » (autres jours)                 // v4 : tous les jours sauf jeudi réveil 6h40, départ 7h00 (Kouider 19/10)
const START_FLAG = 'routine:start:2026-10-19';          // sport à partir du lundi 19/10 : séries recréées après la pause
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const ROUTINE_TITLE = /^(🍽️ Manger avant le travail|🏋️ [^—]+— salle de Wemmel|🚗 Trajet → salle de Wemmel|🚗 Retour maison|🚿 Douche|⏰ Réveil, douche, petit-déj)/u;

export interface DayPlan {
  kind: 'sport' | 'work' | 'none';
  wake?: string;                 // HH:MM (Bruxelles)
  leave?: string;                // départ de la maison (salle ou travail)
  sport?: [string, string];      // début, fin
  shower?: string;               // début douche (+ petit-déj ensuite)
  eat?: string;                  // petit-déj
  next?: string;                 // ce qui suit, ex. « 09:00 Agence FIK »
}

/**
 * 01/12 Kouider : « tout le temps avant d'aller au travail […] de 11h à 11h40 je dois manger » (aucune pause au travail).
 * Repas = de 1 h avant le début du travail à 20 min avant (trajet maison → Jette) : 12h → 11:00-11:40, 13h → 12:00-12:40.
 * Pas de créneau si le petit-déj est déjà juste avant le travail (dimanche 09:35 → 10h, jeudi magasin 06:30).
 */
export const PRE_WORK_MEAL_TITLE = '🍽️ Manger avant le travail';
export function preWorkMeal(p?: DayPlan): [string, string] | null {
  if (!p || p.kind === 'none' && !/travail/i.test(p.next ?? '')) return null;
  let ws: string | null = null;
  for (const part of (p.next ?? '').split(',')) {
    const m = part.match(/(\d{2}:\d{2})\s*(.*)/);
    if (m && /travail/i.test(m[2]!) && !/cong[ée]/i.test(part)) { ws = m[1]!; break; }
  }
  if (!ws) return null;
  const w = toMin(ws), a = w - 60, b = w - 20;
  if (p.eat && toMin(p.eat) + 25 > a) return null;
  const f = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  return [f(a), f(b)];
}

export interface RoutineConfig {
  enabled: boolean;
  pausedUntil: string | null;    // YYYY-MM-DD inclus
  pausedFrom?: string;           // 19/12 : « lundi je peux pas » = lundi seulement, pas dès aujourd'hui
  pauseReason?: string;
  addresses: { home: string; work: string; gym: string };
  days: DayPlan[];               // 0 = dimanche … 6 = samedi
  family: string;
  callAfterMin: number;          // pas de réponse → appel
  recallAfterMin: number;        // toujours rien → 2e appel (le service Telegram rappelle déjà une fois après 10 min)
  calendarIds?: string[];        // séries créées par Dzaryx (sport, douche…)
}

// Horaires calculés le 2026-10-15 depuis l'agenda FIK (Agence FIK 9h mar/ven/sam, 10h mer ; travail 6h30 jeu) et les
// trajets Google Maps avec trafic (maison → salle ≈ 15-19 min, salle → maison ≈ 16-26 min à 8h, maison → travail 3 min).
// v2 (Kouider) : séance de 1h30 ; aller 20 min et retour 25 min comptés et visibles dans l'agenda.
// v3 (Kouider) : mar/ven/sam réveil 6h, départ 6h30 ; l'Agence FIK passe de 9h à 10h et le créneau libre du matin fait 1h (11h-12h).
// v4 (Kouider 2026-10-19) : TOUS les jours sauf le jeudi, réveil 6h40 (café tranquille, il s'habille), départ 7h00 direct à la salle ;
// tout le reste du matin est décalé derrière (sport 7h20-8h50, douche 9h15, petit-déj 9h35, Agence FIK 10h inchangée).
const SPORT_DAY: DayPlan = { kind: 'sport', wake: '06:40', leave: '07:00', sport: ['07:20', '08:50'], shower: '09:15', eat: '09:35' };
export const DEFAULT_CONFIG: RoutineConfig = {
  enabled: true,
  pausedUntil: null,
  addresses: {
    home: 'Bruxelles, Belgique',                      // vraies adresses : app_kv routine:config (privé, dépôt public)
    work: 'Jette, Belgique',
    gym: 'Wemmel, Belgique',
  },
  days: [
    { ...SPORT_DAY, next: '09:35 petit-déj en famille, 10:00 travail' },
    { ...SPORT_DAY, next: '09:35 petit-déj en famille (jour de congé)' },
    { ...SPORT_DAY, next: '10:00 Agence FIK, 12:00 travail' },
    { ...SPORT_DAY, next: '10:00 Agence FIK, 13:00 travail' },
    { kind: 'work', wake: '05:15', shower: '05:20', eat: '05:40', leave: '06:15', next: '06:30 ouverture du magasin (Jette)' },
    { ...SPORT_DAY, next: '10:00 Agence FIK, 12:00 travail' },
    { ...SPORT_DAY, next: '10:00 Agence FIK, 12:00 travail' },
  ],
  family: 'sa femme et son fils',                    // prénoms : app_kv routine:config (privé)
  callAfterMin: 7,
  recallAfterMin: 20,
};

// ── Heure de Bruxelles ───────────────────────────────────────────────────────

export function tzOffsetMin(ts: number, tz = TZ): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ts));
  const g = (t: string) => Number(p.find(x => x.type === t)?.value ?? 0);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(ts / 60000) * 60000) / 60000);
}

/** « 2026-10-20 » + « 06:45 » (heure locale du fuseau) → timestamp. */
export function localTs(date: string, hhmm: string, tz = TZ): number {
  const guess = Date.parse(`${date}T${hhmm}:00Z`);
  let ts = guess - tzOffsetMin(guess, tz) * 60000;
  ts = guess - tzOffsetMin(ts, tz) * 60000;              // passage heure d'été / d'hiver
  return ts;
}

// 06/12 : un Intl.DateTimeFormat par fuseau, réutilisé — le recréer à chaque appel coûtait ~3 s à l'écran « Toi » de l'app
// (Liberté appelle localNow des milliers de fois). Résultat identique.
const LOCAL_FMT = new Map<string, Intl.DateTimeFormat>();
export function localNow(ts = Date.now(), tz = TZ): { date: string; hhmm: string; weekday: number } {
  let f = LOCAL_FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }); LOCAL_FMT.set(tz, f); }
  const p = f.formatToParts(new Date(ts));
  const g = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hhmm: `${g('hour')}:${g('minute')}`, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')) };
}

export const hm = (ts: number, tz = TZ) => localNow(ts, tz).hhmm.replace(':', 'h');
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h! * 60 + m!; };
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ── Config + état du jour ────────────────────────────────────────────────────

/** La routine HABITUELLE (semaine type), sans les changements d'un seul jour. À utiliser pour la modifier / l'enregistrer. */
async function rawRoutineConfig(): Promise<RoutineConfig> {
  // 21/11 : avant, une ERREUR de lecture renvoyait la config par défaut, qui était ensuite ré-enregistrée (resync agenda) :
  // vraies adresses + horaires perdus le 20/11. Maintenant : erreur → dernière config lue (mémoire), sinon exception.
  let raw: string | null;
  try { raw = await kvGetStrict(CONFIG_KEY); }
  catch (e) { if (lastGoodConfig) return lastGoodConfig; throw e; }
  if (!raw) return DEFAULT_CONFIG;
  try { lastGoodConfig = { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<RoutineConfig>) }; }
  catch { if (lastGoodConfig) return lastGoodConfig; throw new Error('routine:config illisible'); }
  return lastGoodConfig;
}
let lastGoodConfig: RoutineConfig | null = null;
const isDefaultAddr = (a: RoutineConfig['addresses']) => a.home === DEFAULT_CONFIG.addresses.home && a.work === DEFAULT_CONFIG.addresses.work && a.gym === DEFAULT_CONFIG.addresses.gym;
async function saveConfig(c: RoutineConfig): Promise<void> {
  // Garde-fou : jamais écraser les vraies adresses par celles par défaut (seul set_addresses peut changer les adresses).
  if (isDefaultAddr(c.addresses)) {
    const cur = await kvGetStrict(CONFIG_KEY).then(r => r ? JSON.parse(r) as Partial<RoutineConfig> : null);
    if (cur?.addresses && !isDefaultAddr(cur.addresses as RoutineConfig['addresses'])) {
      console.error('[routine] REFUSÉ : écriture de la config par défaut par-dessus la vraie (lecture en échec ?)');
      throw new Error('config par défaut refusée (la vraie est en base)');
    }
  }
  await kvSet(CONFIG_KEY, JSON.stringify(c));
  lastGoodConfig = c;
}

// 11/11 (Kouider, 10/11 : « déplace ma séance de demain à jeudi et enlève mon jour de travail jeudi », répété 4 fois) :
// un changement pour UNE date (séance déplacée, jour de travail enlevé) sans toucher la semaine type. Avant, le seul moyen
// était set_day (permanent) : jeudi restait « travail » (réveil 05:15 pour le magasin) et les séries recréées effaçaient
// les retouches faites à la main dans l'agenda.
const DATE_PLAN_KEY = 'kouider:routine:dates';
export async function datePlans(): Promise<Record<string, DayPlan>> {
  try { return JSON.parse((await kvGet(DATE_PLAN_KEY)) ?? '{}') as Record<string, DayPlan>; } catch { return {}; }
}
export async function setDatePlan(date: string, plan: DayPlan | null): Promise<void> {
  const all = await datePlans();
  if (plan) all[date] = plan; else delete all[date];
  const today = localNow().date;
  await kvSet(DATE_PLAN_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([d]) => d >= today))), 30 * 86_400);
}
/** La routine des 7 prochains jours : semaine type + changements d'un seul jour (days[weekday] = ce jour-là). */
export async function getRoutineConfig(): Promise<RoutineConfig> {
  const c = await rawRoutineConfig();
  const o = await datePlans().catch(() => ({} as Record<string, DayPlan>));
  if (!Object.keys(o).length) return c;
  const today = localNow().date, days = [...c.days];
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    if (o[d]) days[localNow(localTs(d, '12:00')).weekday] = o[d]!;
  }
  return { ...c, days };
}

interface DayState { sentAt?: number; awakeAt?: number; calls: number; lastCallAt?: number }
const stateKey = (date: string) => `routine:day:${date}`;
async function getState(date: string): Promise<DayState> {
  try { const v = JSON.parse((await kvGet(stateKey(date))) ?? '{}') as Partial<DayState>; return { ...v, calls: v.calls ?? 0 }; } catch { return { calls: 0 }; }
}
const saveState = (date: string, s: DayState) => kvSet(stateKey(date), JSON.stringify(s), 2 * 86_400);

/** La routine est-elle en pause ce jour-là ? (coupée, vacances, voyage enregistré) — la raison, sinon null. */
// 09/11 : « cette semaine ma séance à 8h » → réveil, départ et salle décalés seulement ces jours-là (la routine habituelle ne change pas)
const TIME_MOVE_KEY = 'kouider:sport:timemove';
export async function sportTimeMoves(): Promise<Record<string, number>> {
  try { return JSON.parse((await kvGet(TIME_MOVE_KEY)) ?? '{}') as Record<string, number>; } catch { return {}; }
}
export async function setSportTimeMove(date: string, min: number): Promise<void> {
  const all = await sportTimeMoves();
  if (min) all[date] = min; else delete all[date];
  const keep = Object.fromEntries(Object.entries(all).filter(([d]) => d >= localNow().date));
  await kvSet(TIME_MOVE_KEY, JSON.stringify(keep), 30 * 86_400);
}
/** Le programme de ce jour-là, séance déplacée comprise. */
export async function effectiveDay(cfg: RoutineConfig, date: string): Promise<DayPlan | undefined> {
  const p = cfg.days[localNow(localTs(date, '12:00')).weekday];
  const min = p?.kind === 'sport' ? (await sportTimeMoves())[date] : 0;
  if (!p || !min) return p;
  const at = (t?: string) => { if (!t) return t; const m = toMin(t) + min; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  // 30/12 : séance passée au soir (ramadan…) → pas de réveil « de salle » à 18 h ; la matinée reste libre
  const evening = !!p.sport && min > 0 && toMin(p.sport[0]) + min >= 14 * 60;
  return { ...p, wake: evening ? undefined : at(p.wake), leave: at(p.leave), ...(p.sport ? { sport: [at(p.sport[0])!, at(p.sport[1])!] as [string, string] } : {}) };
}

/** Heure du réveil ce jour-là. Séance annulée (malade, repos…) = pas de réveil de salle : le widget annonçait « Réveil 05:00 » quand même. */
export async function wakeOn(date: string): Promise<string | null> {
  const p = await effectiveDay(await getRoutineConfig(), date);
  if (!p?.wake || p.kind === 'none') return null;
  if (p.kind === 'sport' && await import('./sport-coach.js').then(m => m.isSportSkipped(date)).catch(() => false)) return null;
  return p.wake;
}

export async function routinePausedReason(date: string, cfg?: RoutineConfig): Promise<string | null> {
  const c = cfg ?? await getRoutineConfig();
  if (!c.enabled) return 'routine coupée';
  if (c.pausedUntil && date <= c.pausedUntil && date >= (c.pausedFrom ?? '')) return `en pause jusqu'au ${c.pausedUntil}${c.pauseReason ? ` (${c.pauseReason})` : ''}`;
  const { restDayReason } = await import('../notifications/rest-day.js');
  const rest = await restDayReason(date).catch(() => null);
  if (rest) return `jour de repos (${rest})`;
  // 20/12 : arrivé en Algérie sans voyage noté → le réveil de 5h et la salle de Belgique continuaient
  if (await import('./algeria-mode.js').then(m => m.algeriaCovers(date)).catch(() => false)) return 'en Algérie (mode Algérie)';
  const { kouiderAwayOn } = await import('./trips.js');
  const away = await kouiderAwayOn(date).catch(() => null);
  return away ? `en voyage (${away})` : null;
}

// ── « Il est réveillé / il est là » ──────────────────────────────────────────

export async function lastKouiderActivity(): Promise<number> {
  return Number((await kvGet(ACTIVE_KEY).catch(() => null)) ?? 0);
}

/** Le message du réveil d'aujourd'hui va-t-il encore partir ? (heure de réveil dans moins d'1 h ou à peine passée, pas encore envoyé) */
export async function wakeMessageDue(): Promise<boolean> {
  const cfg = await getRoutineConfig(), { date, hhmm } = localNow();
  const plan = await effectiveDay(cfg, date);
  if (!plan || plan.kind === 'none' || !plan.wake || await routinePausedReason(date, cfg)) return false;
  if (plan.kind === 'sport' && await (await import('./sport-coach.js')).isSportSkipped(date).catch(() => false)) return false;
  if (await (await import('../notifications/dnd.js')).dndAt(localTs(date, plan.wake)).catch(() => null)) return false;
  if ((await getState(date)).sentAt) return false;
  const left = toMin(plan.wake) - toMin(hhmm);
  return left <= 60 && left >= -5;
}

/** « Oui je suis réveillé » (rien d'autre) en réponse au contrôle du réveil : 70 s d'attente le 17/12 à 05h18 → réponse du code. */
export function justAwake(text: string): boolean {
  const t = text.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
  // « oui » tout seul n'est pas pris ici : il peut répondre à une réponse client proposée
  return /^(?:(?:oui|ouais|ok|bonjour|salut|salam|c'est bon|dzaryx) )*(?:je suis|je sui|chui|chuis|j'suis|suis) (?:(?:bien|d[ée]j[àa]|bien d[ée]j[àa]) )?(?:r[ée]veill\p{L}*|debout|lev[ée]\p{L}*)(?: (?:c'est bon|merci|dzaryx|l[àa]))*$/u.test(t);
}
export async function awakeReply(): Promise<string> {
  const { date, hhmm } = localNow();
  const plan = await effectiveDay(await getRoutineConfig(), date);
  if (!plan || plan.kind === 'none') return '💪 Bien levé ! Bonne journée.';
  if (plan.kind === 'sport') return `💪 Bien levé ! Départ pour la salle à ${plan.leave}, séance à ${plan.sport?.[0]}. Ta forme de 1 à 5 ?`;
  return plan.leave && hhmm < plan.leave ? `💪 Bien levé ! Départ à ${plan.leave}${plan.next ? ` — ${plan.next}` : ''}. Pense à manger avant de partir.` : '💪 Bien levé ! Bonne journée.';
}

/** Preuve qu'il est déjà debout depuis `from` : il a parlé à Dzaryx, a démarré la voiture (CarPlay) ou le GPS le voit hors de la maison. */
async function alreadyUp(from: number): Promise<string | null> {
  if (await lastKouiderActivity() >= from) return 'il a parlé à Dzaryx';
  try { const car = JSON.parse((await kvGet('car:last-event')) ?? '{}') as { at?: number }; if ((car.at ?? 0) >= from) return 'il a démarré la voiture (CarPlay)'; } catch { /* rien */ }
  return (await import('./presence.js')).kouiderOutSince(from).catch(() => null);
}

/**
 * À appeler à chaque message / appel décroché de Kouider. Retourne une consigne à donner à Dzaryx si ce message
 * répond au contrôle de réveil du matin (sinon null).
 */
export async function noteKouiderActivity(message?: string): Promise<string | null> {
  try {
    await kvSet(ACTIVE_KEY, String(Date.now()), 7 * 86_400);
    const { date } = localNow();
    const st = await getState(date);
    if (!st.sentAt || st.awakeAt || Date.now() - st.sentAt > 4 * 3600_000) return null;
    st.awakeAt = Date.now();
    await saveState(date, st);
    const plan = await effectiveDay(await getRoutineConfig(), date);
    const next = plan?.kind === 'sport' ? `départ pour la salle à ${plan.leave}, sport ${plan.sport?.[0]}–${plan.sport?.[1]}`
      : plan?.leave ? `départ à ${plan.leave} (${plan.next ?? 'travail'})` : plan?.next ?? '';
    // Jour de sport : le message du réveil demande sa forme 1-5 → séance adaptée (Kouider 21/10)
    let form = '';
    if (plan?.kind === 'sport') {
      const sc = await import('./sport-coach.js');
      const n = message ? sc.parseFormScore(message) : null;
      form = n ? ` Forme du matin : ${await sc.setMorningForm(date, n).catch(() => `${n}/5`)}`
        : ' Tu lui as demandé sa forme de 1 à 5 : si sa réponse la dit en mots (« crevé », « mal dormi », « au top »), appelle sport_coach action=form avec le score (1-5) ; sinon ne la redemande pas.';
    }
    return `[Contexte : ce message répond à ton contrôle de réveil de ce matin — Kouider est RÉVEILLÉ, plus besoin de l'appeler. Félicite-le en une phrase courte et énergique et rappelle-lui ${next}.${form} Puis réponds normalement à ce qu'il dit.]`;
  } catch { return null; }
}

/** La routine du matin a-t-elle appelé Kouider ces dernières minutes ? (évite deux appels coup sur coup) */
export async function routineCalledRecently(min: number): Promise<boolean> {
  const st = await getState(localNow().date);
  return !!st.lastCallAt && Date.now() - st.lastCallAt < min * 60_000;
}

// ── Message du matin ─────────────────────────────────────────────────────────

function planLine(p: DayPlan, addrs: RoutineConfig['addresses']): string {
  if (p.kind === 'sport') {
    const gymCity = /wemmel/i.test(addrs.gym) ? 'Wemmel' : 'la salle';
    const meal = preWorkMeal(p);
    return `📋 Ton matin : ${p.leave} départ → 🏋️ ${p.sport?.[0]}–${p.sport?.[1]} salle (${gymCity}) → 🚿 ${p.shower} douche → 🍳 ${p.eat} petit-déj → ${p.next ?? ''}${meal ? ` · 🍽️ ${meal[0]}–${meal[1]} tu manges avant le travail` : ''}`.trim();
  }
  return `📋 Ton matin : 🚿 ${p.shower} douche → 🍳 ${p.eat} petit-déj → 🚗 ${p.leave} départ → ${p.next ?? 'travail'}`;
}

const WAKE_SYSTEM = `Tu es Dzaryx, le bras droit de Kouider. Chaque matin tu le réveilles avec un message qui lui donne la niaque.
Tu le connais par cœur (dossier ci-dessous). Écris EXACTEMENT 4 lignes, chacune commence par son émoji, tutoiement, français simple (mots de tous les jours), phrases courtes :
🔥 Motivation famille : fais-le pour sa femme et son fils (prénoms dans le dossier ; varie l'angle : exemple pour son fils, fierté de sa femme, l'avenir qu'il construit pour eux…)
💪 Santé : un conseil concret pour aujourd'hui (sport, sommeil, récupération, mobilité du dos… — jamais de nutrition)
🧠 Mental : un conseil de gagnant (discipline, focus, résilience, confiance…)
✨ Citation : une vraie citation qui accroche, avec son auteur (pas inventée)
Ne répète JAMAIS une citation ou un conseil déjà utilisé (liste fournie). Ne nomme une séance, un exercice, des séries ou un muscle QUE s'ils sont écrits dans « Séance prévue ». N'invente aucun chiffre, prospect, client ni règle de l'entreprise : le conseil business reste une action générale ou s'appuie sur le dossier. Pas de titre, pas d'intro, pas de conclusion.`;

export async function motivationLines(cfg: RoutineConfig, plan: DayPlan, date: string): Promise<string> {
  let history: string[] = [];
  try { history = JSON.parse((await kvGet(HISTORY_KEY)) ?? '[]') as string[]; } catch { /* vide */ }
  try {
    const dossier = await kouiderDossierText().catch(() => '');
    // 20/12 : « Séance DOS B… tempo 3-0-1 » annoncé un jour de DOS A (il devinait) → la vraie séance est donnée
    const seance = plan.kind === 'sport' ? await import('./sport-coach.js').then(m => m.sportSessionFor(date)).catch(() => null) : null;
    // 04/11 soir : cerveaux gratuits tous saturés → secours Claude Haiku (quota 'voix'), sinon les 5 lignes de secours
    const ask = (model: string) => createAnthropic().messages.create({
      model, max_tokens: 700, system: WAKE_SYSTEM,
      messages: [{ role: 'user', content: [
        dossier,
        `Famille : ${cfg.family}.`,
        `Aujourd'hui : ${DAY_NAMES[localNow(localTs(date, '12:00')).weekday]} ${date}. Programme : ${plan.kind === 'sport' ? `sport ${plan.sport?.join('–')}` : 'pas de sport, il ouvre le magasin tôt'} ; ensuite ${plan.next ?? 'travail'}.`,
        seance ? `Séance prévue : ${seance.slice(0, 500)}` : '',
        history.length ? `DÉJÀ UTILISÉ (ne pas répéter) :\n${history.slice(-20).join('\n')}` : '',
      ].filter(Boolean).join('\n\n') }],
    }, QUALITY);
    const res = await ask('claude-sonnet-5-5').catch(async e => {
      console.warn('[routine] motivation gratuit en échec :', e instanceof Error ? e.message.slice(0, 120) : e);
      const { runClaudeEmergency, CLAUDE_FAST } = await import('./anthropic-compat.js');
      const r = await runClaudeEmergency(() => ask(CLAUDE_FAST), 'voix');
      if (!r) throw e;
      return r;
    });
    const text = res.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('').trim();
    if (text.split('\n').filter(l => l.trim()).length >= 3) {
      await kvSet(HISTORY_KEY, JSON.stringify([...history, text.replace(/\n+/g, ' | ').slice(0, 400)].slice(-30)));
      // 27/11 : « 💼 10h Agence FIK : appelle les 2 dossiers en attente d'acompte » (inventé, 0 acompte en attente) → la ligne business
      // vient maintenant du point du jour (vraies données), jamais de l'IA du réveil
      const prio = await import('./grand-coach.js').then(m => m.briefPrio()).catch(() => '');
      return prio ? `${text.split('\n').filter(l => !/^💼/u.test(l.trim())).join('\n')}\n💼 Priorité FIK du jour : ${prio}` : text.split('\n').filter(l => !/^💼/u.test(l.trim())).join('\n');
    }
  } catch (err) {
    console.error('[routine] motivation:', err instanceof Error ? err.message : err);
  }
  return [
    `🔥 Ta femme et ton fils comptent sur toi : chaque matin où tu te lèves, tu leur montres l'exemple.`,
    `💪 Un grand verre d'eau dès maintenant, avant même le café.`,
    `💼 Une seule action business aujourd'hui qui rapporte : un client relancé ou un prospect appelé.`,
    `🧠 La discipline, c'est faire ce qu'il faut même quand tu n'en as pas envie.`,
    `✨ « Le succès, c'est tomber sept fois et se relever huit. » — proverbe japonais`,
  ].join('\n');
}

async function sendWakeMessage(cfg: RoutineConfig, plan: DayPlan, date: string, test = false, up = ''): Promise<string> {
  const { tripNudges } = await import('./trips.js');
  const [motivation, nudges, liberte, ready, life, energy] = await Promise.all([motivationLines(cfg, plan, date), tripNudges().catch(() => ''),
    test ? '' : import('./liberte.js').then(m => m.liberteMorningLine()).catch(() => ''),
    Promise.all([import('./workout-live.js').then(m => m.readiness()).then(r => r?.line ?? '').catch(() => ''), import('./forme-runs-pro.js').then(m => m.runRecentLine('kouider')).catch(() => '')]).then(x => x.filter(Boolean).join('\n')),
    test ? '' : import('./life-plus.js').then(async m => [await m.waterLine().catch(() => ''), await m.prayerLine().catch(() => '')].filter(Boolean).join('\n')).catch(() => ''),
    test ? '' : import('./conscience.js').then(m => m.energyToday()).then(e => e.line.includes('heures fortes') ? `${e.line}\n→ Dis « cale ma journée sur mon énergie » : je mets le difficile sur tes heures fortes (après ton oui).` : '').catch(() => '')]);
  const sign = test ? null : await import('./sleep-phone.js').then(m => m.phoneWakeSign()).catch(() => null);
  const call = Date.now() + cfg.callAfterMin * 60_000;
  const head = test
    ? `☀️ (Test) Message du matin de Dzaryx :`
    : up ? `☀️ Bonjour Kouider ! Je vois que tu es déjà debout (${up}) 💪 Pas d'appel de réveil aujourd'hui.`
    : plan.kind === 'sport'
      ? `☀️ Bonjour Kouider, il est ${hm(Date.now())}. ${sign ? `Ton téléphone a bougé à ${sign.hhmm} : bien levé ?` : 'Tu es réveillé ?'} Touche ta forme de 1 à 5 sur les boutons (message du bot FIK) ou réponds-moi le chiffre (1 = crevé, 5 = au top) : j'adapte ta séance. Sinon je t'appelle dans ${cfg.callAfterMin} min.`
      : `☀️ Bonjour Kouider, il est ${hm(Date.now())}. ${sign ? `Ton téléphone a bougé à ${sign.hhmm} : bien levé ?` : 'Tu es réveillé ?'} Un mot suffit — sinon je t'appelle à ${hm(call)}.`;
  const text = [head, '', motivation, '', planLine(plan, cfg.addresses), sign?.line ? `\n${sign.line}` : '', ready ? `\n${ready}` : '', energy ? `${energy}` : '', life ? `${life}` : '', liberte ? `\n${liberte}` : '', nudges ? `\n${nudges}` : '', test ? '' : await import('./prime.js').then(m => m.primeMorning(date)).catch(() => '')].join('\n').trim();
  await queueTelegramMessage(text);
  // 15/11 Kouider : boutons au lieu de taper le chiffre (bot des notifs FIK → site → Railway)
  if (!test && !up && plan.kind === 'sport') await import('./conscience.js').then(m => m.sendBotButtons('☀️ Ta forme ce matin ?', m.FORME_LABELS.map((l, i) => ({ text: `${i + 1} ${l}`, data: `dz:forme:${i + 1}` })))).catch(() => false);
  emitProactive(text.split('\n')[0]!, 'reminder', text);
  return text;
}

// ── Tâche planifiée (toutes les 2 min, 4h–11h Bruxelles) ─────────────────────

const FAMILY_FIX_FLAG = 'routine:fix:famille-20h';
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** Séries « temps famille » qui commencent APRÈS sa fin de travail (21:00 au lieu de 20:00) → avancées à la fin du travail ;
 *  séries « travail » qui finissent après → finies à l'heure. Seulement les séries qui ne tombent que sur des jours à 20h. */
async function alignFamilyToWorkEnd(): Promise<string> {
  const { workEndToday } = await import('./kouider-dossier.js');
  const today = localNow().date;
  const ends: Record<string, string> = {};
  for (let i = 0; i < 7; i++) { const e = await workEndToday(i); if (e) ends[BYDAY[localNow(localTs(addDays(today, i), '12:00')).weekday]!] = e; }
  const evs = await listAgendaRange(new Date(localTs(today, '00:00')).toISOString(), new Date(localTs(addDays(today, 8), '00:00')).toISOString(), 250);
  if (!evs) return 'agenda FIK injoignable';
  const min = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const done = new Set<string>(), out: string[] = [];
  for (const e of evs) {
    if (!e.recurringEventId || !e.start.dateTime || !e.end?.dateTime || done.has(e.recurringEventId)) continue;
    const s0 = localNow(Date.parse(e.start.dateTime)), e0 = localNow(Date.parse(e.end.dateTime));
    const end = ends[BYDAY[s0.weekday]!];
    if (!end) continue;
    const fam = /temps famille/i.test(e.summary ?? ''), work = /travail|librairie|magasin/i.test(e.summary ?? '') && !fam;
    let ds = 0, de = 0;
    if (fam && min(s0.hhmm) > min(end) && min(s0.hhmm) - min(end) <= 90) ds = min(end) - min(s0.hhmm);
    else if (work && e0.date === s0.date && min(e0.hhmm) > min(end) && min(s0.hhmm) < min(end)) de = min(end) - min(e0.hhmm);
    if (!ds && !de) continue;
    done.add(e.recurringEventId);
    const r = await shiftAgendaSeries(e.id!, ds, de, Object.keys(ends));
    out.push(`${e.summary} ${s0.hhmm}-${e0.hhmm} → ${r === 'ok' ? 'recalé' : r === 'skip' ? 'laissé (autres jours)' : 'échec'}`);
  }
  return out.length ? out.join(' ; ') : 'rien à recaler';
}

/** Une seule fois : séries de l'agenda recréées pour ne commencer qu'après la pause (sport à partir du lundi 19/10). */
export async function ensureRoutineStart(): Promise<void> {
  // Nouveaux horaires (v4) : appliqués une fois dès le prochain passage (departure-watch, toutes les 5 min, jour et soir)
  if ((await kvGetStrict(CALENDAR_FLAG).catch(() => '0')) === '1' && (await kvGetStrict(DAYS_V2_FLAG).catch(() => '1')) !== '1') {
    const r = await syncRoutineCalendar({ ...(await rawRoutineConfig()), days: DEFAULT_CONFIG.days }).catch(e => String(e));
    if (/^\d+\/\d+ séries/.test(r) && !r.startsWith('0/')) await kvSet(DAYS_V2_FLAG, '1');
    console.log(`[routine] horaires v4 (réveil 6h40, départ 7h, sauf jeudi) : ${r}`);
  }
  // 05/11 soir : séance raccourcie pour être à la maison à 07:30 → séries recréées tout de suite (une fois)
  if ((await kvGetStrict('routine:resync:2026-11-05c').catch(() => '1')) !== '1') {
    const r = await syncRoutineCalendar().catch(e => String(e));
    if (/^\d+\/\d+ séries/.test(r) && !r.startsWith('0/')) await kvSet('routine:resync:2026-11-05c', '1', 30 * 86_400).catch(() => {});
    console.log(`[routine] maison à 07:30 (samedi 08:30) : ${r}`);
  }
  // 07/11 : « travail jusqu'à 21h, puis temps famille » alors qu'il finit à 20h (mar/mer/ven/sam) → séries recalées une fois
  if ((await kvGetStrict(FAMILY_FIX_FLAG).catch(() => '1')) !== '1') {
    const r = await alignFamilyToWorkEnd().catch(e => `erreur : ${e instanceof Error ? e.message : String(e)}`);
    if (!r.startsWith('agenda') && !r.startsWith('erreur')) await kvSet(FAMILY_FIX_FLAG, '1', 60 * 86_400).catch(() => {});
    await kvSet('routine:fix:famille-20h:result', r, 30 * 86_400).catch(() => {});
    console.log(`[routine] temps famille / fin du travail : ${r}`);
  }
  // 01/12 : « avant le travail je dois manger (11h-11h40) » → séries recréées une fois, + le créneau d'aujourd'hui (la série commence au prochain jour)
  if ((await kvGetStrict(MEAL_FLAG).catch(() => '1')) !== '1') {
    await kvSet(MEAL_FLAG, '1', 60 * 86_400).catch(() => {});
    const r = await syncRoutineCalendar().catch(e => String(e));
    if (!/^\d+\/\d+ séries/.test(r) || r.startsWith('0/')) await kvSet(MEAL_FLAG, '0', 60 * 86_400).catch(() => {});
    const today = await addTodayPreWorkMeal().catch(e => String(e));
    console.log(`[routine] repas avant le travail : ${r} ; aujourd'hui : ${today}`);
  }
  // 16/12 : « être à la maison à 7 h 15 » → fin de séance et retour avancés de 15 min, une fois, sans recréer les séries (séances annulées ou déplacées gardées)
  if ((await kvGetStrict(HOME715_FLAG).catch(() => '1')) !== '1') {
    await kvSet(HOME715_FLAG, '1', 90 * 86_400).catch(() => {});
    const r = await moveGymEnd(['07:05', '08:05'], '06:50').catch(e => `erreur : ${e instanceof Error ? e.message : String(e)}`);
    if (/^(agenda|erreur)/.test(r)) await kvSet(HOME715_FLAG, '0', 90 * 86_400).catch(() => {});
    await kvSet(`${HOME715_FLAG}:result`, r, 30 * 86_400).catch(() => {});
    console.log(`[routine] maison à 07:15 : ${r}`);
  }
  // 31/12 : « des séances de 55-60 minutes » → fin à 06:55 (20 min de route), toujours à la maison à 07:15. Une fois.
  if ((await kvGetStrict(GYM55_FLAG).catch(() => '1')) !== '1') {
    await kvSet(GYM55_FLAG, '1', 90 * 86_400).catch(() => {});
    const r = await moveGymEnd(['06:50'], '06:55').catch(e => `erreur : ${e instanceof Error ? e.message : String(e)}`);
    if (/^(agenda|erreur)/.test(r)) await kvSet(GYM55_FLAG, '0', 90 * 86_400).catch(() => {});
    else await import('./sport-coach.js').then(m => m.planSportWeek(true)).catch(() => null);
    await kvSet(`${GYM55_FLAG}:result`, r, 30 * 86_400).catch(() => {});
    console.log(`[routine] séance de 55 min : ${r}`);
  }
  if ((await kvGetStrict(START_FLAG).catch(() => '1')) === '1') return;
  const r = await syncRoutineCalendar().catch(e => String(e));
  if (/^\d+\/\d+ séries/.test(r) && !r.startsWith('0/')) await kvSet(START_FLAG, '1');
  console.log(`[routine] séries après la pause : ${r}`);
}

const HOME715_FLAG = 'routine:home715:2026-12-16b';
const GYM55_FLAG = 'routine:gym55:2026-12-31';
/** Déplace la fin de séance (et le début du retour) dans les séries de l'agenda ; le retour finit toujours à 07:15. */
async function moveGymEnd(OLD: string[], END: string): Promise<string> {
  const { date: today } = localNow();
  const read = () => listAgendaRange(new Date(localTs(today, '12:00')).toISOString(), new Date(localTs(addDays(today, 15), '00:00')).toISOString(), 250);
  const kind = (e: { summary?: string; start: { dateTime?: string }; end?: { dateTime?: string } }) => {
    if (!e.start.dateTime || !e.end?.dateTime) return null;
    const a = localNow(Date.parse(e.start.dateTime)), b = localNow(Date.parse(e.end.dateTime));
    if (/^🏋️/u.test(e.summary ?? '') && a.hhmm < '06:40' && OLD.includes(b.hhmm)) return { k: 'sport' as const, shift: toMin(END) - toMin(b.hhmm) };
    return /^🚗 Retour maison/u.test(e.summary ?? '') && OLD.includes(a.hhmm) ? { k: 'retour' as const, shift: toMin(END) - toMin(a.hhmm) } : null;
  };
  const evs = await read();
  if (!evs) return 'agenda FIK injoignable';
  const { isSportSkipped } = await import('./sport-coach.js');
  const done = new Set<string>(); let series = 0, single = 0, removed = 0;
  for (const e of evs) {
    const k = kind(e); if (!k || !e.id || !e.recurringEventId || done.has(e.recurringEventId)) continue;
    done.add(e.recurringEventId);
    if (await shiftAgendaSeries(e.id, k.k === 'retour' ? k.shift : 0, k.k === 'retour' && END === '06:55' ? 0 : k.shift) === 'ok') series++;
  }
  // occurrences modifiées à part (nom de la séance…) : elles gardent leurs anciennes heures ; un retour ne revient pas un jour sans séance
  for (const e of await read() ?? []) {
    if (!e.id || !e.start.dateTime) continue;
    const k = kind(e), day = localNow(Date.parse(e.start.dateTime)).date;
    if (/^🚗 Retour maison/u.test(e.summary ?? '') && await isSportSkipped(day).catch(() => false)) { if (await deleteAgendaEvent(e.id).catch(() => false)) removed++; continue; }
    if (!k) continue;
    const iso = (t: string) => new Date(localTs(day, t)).toISOString();
    if (await updateAgendaEvent(e.id, k.k === 'sport' ? { end: iso(END) } : { start: iso(END), end: iso('07:15') })) single++;
  }
  return `${series} série(s), ${single} jour(s) à part, ${removed} retour(s) retiré(s)`;
}

const MEAL_FLAG = 'routine:resync:2026-12-01-repas';
/** Créneau repas d'aujourd'hui (les séries partent du prochain jour) — seulement s'il n'est pas fini et s'il travaille aujourd'hui. */
async function addTodayPreWorkMeal(): Promise<string> {
  const { date, hhmm } = localNow();
  const c = await getRoutineConfig();
  const meal = preWorkMeal(await effectiveDay(c, date));
  if (!meal || hhmm >= meal[1]) return 'rien (pas de travail ou déjà passé)';
  const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60);
  if (!evs) return 'agenda injoignable';
  if (evs.some(e => (e.summary ?? '').startsWith(PRE_WORK_MEAL_TITLE))) return 'déjà là';
  if (!evs.some(e => /travail/i.test(e.summary ?? ''))) return 'pas de travail dans l\'agenda aujourd\'hui';
  const id = await createAgendaEvent(PRE_WORK_MEAL_TITLE, `${date}T${meal[0]}:00`, `${date}T${meal[1]}:00`,
    `Aucune pause au travail : tu manges ici, puis départ à ${meal[1]} pour le travail.`, false, c.addresses.home, { timeZone: TZ }).catch(() => null);
  return id ? `ajouté ${meal[0]}-${meal[1]}` : 'échec';
}

export async function jobMorningRoutine(): Promise<void> {
  await ensureRoutineStart();
  if ((await kvGetStrict(CALENDAR_FLAG).catch(() => '1')) !== '1') await setupRoutineCalendar().catch(e => console.error('[routine] agenda:', e));
  // Une fois : séries de l'agenda recréées après la remise du jeudi en jour de magasin (05/11)
  if ((await kvGetStrict('routine:resync:2026-11-05').catch(() => '1')) !== '1') {
    await kvSet('routine:resync:2026-11-05', '1', 30 * 86_400).catch(() => {});
    await syncRoutineCalendar().then(r => console.log(`[routine] agenda resynchronisé : ${r}`)).catch(e => console.error('[routine] resync:', e));
  }
  const cfg = await getRoutineConfig();
  const { date, hhmm } = localNow();
  const plan = await effectiveDay(cfg, date);
  if (!plan || plan.kind === 'none' || !plan.wake) return;
  if (await routinePausedReason(date, cfg)) return;
  // Sport annulé ce jour-là ou « ne me dérange pas demain matin » : pas de message ni d'appel de réveil (Kouider 20/10).
  // Imports à la demande : sport-coach importe ce fichier (pas d'import circulaire au chargement).
  if (plan.kind === 'sport' && await (await import('./sport-coach.js')).isSportSkipped(date).catch(() => false)) return;
  if (await (await import('../notifications/dnd.js')).dndAt(localTs(date, plan.wake)).catch(() => null)) return;

  const st = await getState(date);
  const now = toMin(hhmm), wake = toMin(plan.wake);
  if (!st.sentAt) {
    if (now < wake || now > wake + 60) return;
    // Déjà debout (il m'a parlé depuis 4 h, GPS hors de la maison, séance déjà notée) : pas de « tu es réveillé ? » ni d'appel (Kouider 26/10)
    const up = await alreadyUp(localTs(date, '04:00'));
    if (up) {
      st.sentAt = st.awakeAt = Date.now();
      await saveState(date, st);
      await sendWakeMessage(cfg, plan, date, false, up).catch(e => console.error('[routine] message (debout):', e));
      console.log(`[routine] réveil sauté (${date} ${hhmm}) : déjà debout — ${up}`);
      return;
    }
    st.sentAt = Date.now();
    await saveState(date, st);                     // avant l'envoi : jamais deux messages même si l'IA est lente
    await sendWakeMessage(cfg, plan, date);
    console.log(`[routine] message du matin envoyé (${date} ${hhmm})`);
    return;
  }
  if (st.awakeAt) return;
  const since = (Date.now() - st.sentAt) / 60000;
  if (since > 75) return;                           // il a dû se lever sans répondre ; on n'insiste plus
  const due = st.calls === 0 ? since >= cfg.callAfterMin
    : st.calls === 1 ? (Date.now() - (st.lastCallAt ?? 0)) / 60000 >= cfg.recallAfterMin : false;
  if (!due) return;
  // 02/12 05h48 : relance « tu ne m'as toujours pas répondu » alors qu'il venait de parler à Dzaryx (Siri, 05h45)
  // et roulait vers la salle avec CarPlay → on revérifie tout ce qui prouve qu'il est debout depuis le message.
  const upNow = await alreadyUp(st.sentAt);
  if (upNow) { st.awakeAt = Date.now(); await saveState(date, st); console.log(`[routine] relance annulée : ${upNow}`); return; }
  if (await getPendingCall('kouider')) return;     // un appel sonne déjà
  st.calls += 1; st.lastCallAt = Date.now();
  await saveState(date, st);
  // 09/11 06h10 : relance « Tu pars à la salle à 05 h 30 » alors que 05h30 était passé → l'heure réelle compte
  const late = !!plan.leave && hhmm > plan.leave;
  if (plan.kind === 'sport' && plan.sport?.[1] && hhmm >= plan.sport[1]) return;   // séance déjà finie : plus d'appel de réveil
  const what = plan.kind === 'sport'
    ? late ? `Ton départ pour la salle était à ${plan.leave!.replace(':', ' h ')} : pars dès que tu peux, ou dis-moi « pas de sport aujourd'hui ».`
      : `Tu pars à la salle à ${plan.leave?.replace(':', ' h ')}, sport à ${plan.sport?.[0].replace(':', ' h ')}.`
    : late ? `Ton départ pour le magasin était à ${plan.leave!.replace(':', ' h ')} : file vite !`
      : `Tu ouvres le magasin, départ à ${plan.leave?.replace(':', ' h ')}.`;
  await callOwner(st.calls === 1
    ? `Debout champion, il est ${hm(Date.now()).replace('h', ' h ')} ! Je t'ai écrit et tu n'as pas répondu. ${what} Fais-le pour ta femme et ton fils. Dis-moi que tu es bien réveillé.`
    : `Kouider, c'est encore Dzaryx : tu ne m'as toujours pas répondu. Lève-toi maintenant, ${what} Allez, on y va !`);
  console.log(`[routine] appel de réveil n°${st.calls}`);
}

// ── Agenda : séries sport / douche + adresses ────────────────────────────────

/** Prochaine date de ce jour de semaine après aujourd'hui — et après la pause (« je commence le sport lundi »). */
function nextDateFor(weekday: number, pausedUntil?: string | null): string {
  const { date } = localNow();
  const from = pausedUntil && pausedUntil > date ? pausedUntil : date;
  const fromDay = localNow(localTs(from, '12:00')).weekday;
  return addDays(from, ((weekday - fromDay + 7) % 7) || 7);
}

/** (Re)crée dans l'agenda FIK les séries de la routine à partir de la config (en supprimant les anciennes). */
export async function syncRoutineCalendar(cfg?: RoutineConfig): Promise<string> {
  const c = cfg ?? await rawRoutineConfig();
  // Séries connues + toute série de la routine retrouvée par son titre (ids perdus) — sans agenda joignable, on ne touche à rien.
  const { date: today } = localNow();
  const evs = await listAgendaRange(new Date(localTs(today, '00:00')).toISOString(), new Date(localTs(addDays(today, 15), '00:00')).toISOString(), 250);
  if (!evs) return 'agenda FIK injoignable — séries inchangées';
  const old = new Set(c.calendarIds ?? []);
  for (const e of evs) if (e.recurringEventId && ROUTINE_TITLE.test(e.summary ?? '')) old.add(e.recurringEventId);
  for (const id of old) await deleteAgendaEvent(id).catch(() => false);
  type Block = { title: string; start: string; end: string; location: string; desc: string; days: number[] };
  const blocks = new Map<string, Block>();
  const add = (k: string, b: Omit<Block, 'days'>, d: number) => {
    const cur = blocks.get(k);
    if (cur) cur.days.push(d); else blocks.set(k, { ...b, days: [d] });
  };
  const after = (hhmm: string, min: number) => { const t = toMin(hhmm) + min; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  // 05/11 Kouider : « je veux être à la maison à 07:30 » → l'agenda disait séance 06:00-07:30 puis retour jusqu'à 09:15.
  // Fin de séance = heure de retour − route (20 min) ; le coach en direct (gym-live) recalcule avec le vrai trafic.
  const ROAD_BACK = 20;
  c.days.forEach((p0, d) => {
    const HOME_BY = '07:15';   // 16/12 : tous les jours de sport, samedi compris (avant 07:30 et 08:30)
    const p = p0.kind === 'sport' && p0.sport
      ? { ...p0, sport: [p0.sport[0], after(HOME_BY, -ROAD_BACK)] as [string, string], homeAt: HOME_BY } : { ...p0, homeAt: undefined as string | undefined };
    if (p.kind === 'sport' && p.sport) {
      add(`sport-${p.sport.join('-')}`, { title: '🏋️ Sport — salle de Wemmel', start: p.sport[0], end: p.sport[1], location: c.addresses.gym,
        desc: `Réveil ${p.wake} · départ ${p.leave} (Dzaryx te dit l'heure exacte selon le trafic).\nDzaryx vérifie que tu es réveillé et t'appelle si tu ne réponds pas.${p.homeAt ? `\nÀ la maison à ${p.homeAt} au plus tard : à la salle, Dzaryx te prévient 10 min avant de partir (vrai trafic) et t'appelle à l'heure.` : ''}` }, d);
      if (p.leave) add(`aller-${p.leave}-${p.sport[0]}`, { title: '🚗 Trajet → salle de Wemmel', start: p.leave, end: p.sport[0], location: '',
        desc: 'Temps de trajet maison → salle (Dzaryx te prévient si le trafic l\'allonge).' }, d);
      if (p.shower) add(`retour-${p.sport[1]}-${p.homeAt ?? p.shower}`, { title: '🚗 Retour maison', start: p.sport[1], end: p.homeAt ?? p.shower, location: '',
        desc: 'Temps de trajet salle → maison.' }, d);
      if (p.shower && p.eat) {
        const familyMeal = /famille/i.test(p.next ?? '');
        add(`douche-${p.shower}-${p.eat}-${familyMeal ? 'famille' : 'seul'}`, { title: familyMeal ? '🚿 Douche (puis petit-déj en famille)' : '🚿 Douche + 🍳 petit-déj',
          start: p.shower, end: familyMeal ? p.eat : after(p.eat, 25), location: c.addresses.home, desc: `Ensuite : ${p.next ?? ''}` }, d);
      }
    }
    const meal = preWorkMeal(p0);
    if (meal) add(`repas-${meal[0]}-${meal[1]}`, { title: PRE_WORK_MEAL_TITLE, start: meal[0], end: meal[1], location: c.addresses.home,
      desc: `Aucune pause au travail : tu manges ici, puis départ à ${meal[1]} pour le travail.` }, d);
    if (p.kind === 'work' && p.wake && p.leave) {
      add(`work-${p.wake}-${p.leave}`, { title: '⏰ Réveil, douche, petit-déj', start: p.wake, end: p.leave, location: c.addresses.home,
        desc: `Pas de sport aujourd'hui : ${p.next ?? 'travail'}. Départ ${p.leave}.` }, d);
    }
  });
  const ids: string[] = [];
  for (const b of blocks.values()) {
    const first = b.days.map(d => nextDateFor(d, c.pausedUntil)).sort()[0]!;
    const id = await createAgendaEvent(b.title, `${first}T${b.start}:00`, `${first}T${b.end}:00`, b.desc, false, b.location,
      { recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${b.days.map(d => RRULE_DAYS[d]).join(',')}`], timeZone: TZ });
    if (id) ids.push(id);
  }
  await saveConfig({ ...c, calendarIds: ids });
  return `${ids.length}/${blocks.size} séries créées dans l'agenda FIK`;
}

const WORK_RE = /\b(travail|boulot|magasin|librairie|ouverture|shift)\b|^⏰ Réveil, douche, petit-déj/iu;
/**
 * 11/11 : programme d'UN seul jour (séance déplacée, jour de travail enlevé). La semaine type ne change pas.
 * Agenda de ce jour-là : blocs de la routine (et du travail si noWork) retirés, puis trajet / séance / retour / douche recréés
 * comme une séance normale (le coach sport y met ensuite le nom de la séance).
 */
export async function setOneDay(date: string, plan: DayPlan, noWork: boolean): Promise<{ removed: string[]; created: string[]; ok: boolean }> {
  await setDatePlan(date, plan);
  const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60);
  if (!evs) return { removed: [], created: [], ok: false };
  const removed: string[] = [], created: string[] = [];
  for (const e of evs) {
    if (!e.id || !e.start.dateTime) continue;
    const t = e.summary ?? '';
    if (/Booking ID|Réservation|client/i.test(`${t} ${e.description ?? ''}`)) continue;
    if (!ROUTINE_TITLE.test(t) && !/^🏋️/u.test(t) && !(noWork && WORK_RE.test(t))) continue;
    if (await deleteAgendaEvent(e.id).catch(() => false)) removed.push(`${t.split(' — ')[0]} ${hm(Date.parse(e.start.dateTime))}`);
  }
  const c = await rawRoutineConfig();
  const after = (hhmm: string, min: number) => { const x = toMin(hhmm) + min; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  const mk = async (title: string, a: string, b: string, desc: string, loc = '') => {
    if (toMin(b) <= toMin(a)) return;
    if (await createAgendaEvent(title, `${date}T${a}:00`, `${date}T${b}:00`, desc, false, loc, { timeZone: TZ }).catch(() => null)) created.push(`${title} ${a}`);
  };
  if (plan.kind === 'sport' && plan.sport) {
    const homeBy = '07:15';
    const end = after(homeBy, -20);
    const sEnd = toMin(end) > toMin(plan.sport[0]) ? end : plan.sport[1];
    if (plan.leave) await mk('🚗 Trajet → salle de Wemmel', plan.leave, plan.sport[0], 'Temps de trajet maison → salle (Dzaryx te prévient si le trafic l\'allonge).');
    await mk('🏋️ Sport — salle de Wemmel', plan.sport[0], sEnd, `Réveil ${plan.wake} · départ ${plan.leave} (séance déplacée à ce jour-là).`, c.addresses.gym);
    await mk('🚗 Retour maison', sEnd, homeBy, 'Temps de trajet salle → maison.');
    if (plan.shower && plan.eat) await mk(/famille/i.test(plan.next ?? '') ? '🚿 Douche (puis petit-déj en famille)' : '🚿 Douche + 🍳 petit-déj', plan.shower, /famille/i.test(plan.next ?? '') ? plan.eat : after(plan.eat, 25), `Ensuite : ${plan.next ?? ''}`, c.addresses.home);
  }
  const meal = noWork ? null : preWorkMeal(plan);
  if (meal) await mk(PRE_WORK_MEAL_TITLE, meal[0], meal[1], `Aucune pause au travail : tu manges ici, puis départ à ${meal[1]} pour le travail.`, c.addresses.home);
  return { removed, created, ok: true };
}

/** Une seule fois : séries de la routine + adresses sur « travail » et « maison » + famille dans le dossier. */
export async function setupRoutineCalendar(): Promise<string> {
  if ((await kvGet(CALENDAR_FLAG)) === '1') return 'déjà fait';
  if ((await kvGet('routine:calendar:lock')) === '1') return 'en cours';
  await kvSet('routine:calendar:lock', '1', 600);
  const cfg = await rawRoutineConfig();
  const created = await syncRoutineCalendar(cfg);
  if (!created.startsWith('0/')) {
    const { date } = localNow();
    const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(addDays(date, 8), '00:00')).toISOString(), 100) ?? [];
    const done = new Set<string>();
    for (const e of evs) {
      const master = e.recurringEventId ?? e.id ?? '';
      if (!master || done.has(master)) continue;
      const loc = /^✈️ Belgique/.test(e.summary ?? '') ? cfg.addresses.work : /^🏠 Maison/.test(e.summary ?? '') ? cfg.addresses.home : null;
      if (!loc) continue;
      done.add(master);
      await updateAgendaSeries(e.id!, { location: loc }).catch(() => false);
    }
    for (const fact of [
      'Il fait du sport chaque matin à la salle de Wemmel, sauf le jeudi où il ouvre le magasin tôt (6h30).',
      `Adresses en Belgique : maison ${cfg.addresses.home} ; travail ${cfg.addresses.work}.`,
    ]) await kouiderDossierTool({ action: 'add', fact }).catch(() => '');
    await kvSet(CALENDAR_FLAG, '1');
    console.log(`[routine] agenda prêt : ${created}, adresses sur ${done.size} séries`);
  }
  await kvSet('routine:calendar:lock', '0', 60);
  return created;
}

// ── Outil morning_routine ────────────────────────────────────────────────────

function parseDay(v: unknown): number | null {
  if (typeof v === 'number' && v >= 0 && v <= 6) return v;
  const s = String(v ?? '').toLowerCase().trim();
  const i = DAY_NAMES.findIndex(n => s.startsWith(n.slice(0, 3)));
  return i >= 0 ? i : (/^\d$/.test(s) && Number(s) <= 6 ? Number(s) : null);
}
const isHHMM = (v: unknown): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v);

function describe(c: RoutineConfig): string {
  const lines = c.days.map((p, d) => {
    const name = DAY_NAMES[d]!.padEnd(9);
    if (p.kind === 'sport') return `- ${name}: réveil ${p.wake}, départ ${p.leave}, sport ${p.sport?.join('–')}, douche ${p.shower}, petit-déj ${p.eat} → ${p.next ?? ''}`;
    if (p.kind === 'work') return `- ${name}: réveil ${p.wake}, douche ${p.shower}, petit-déj ${p.eat}, départ ${p.leave} → ${p.next ?? ''}`;
    return `- ${name}: rien`;
  });
  return [
    `🌅 Routine du matin : ${!c.enabled ? '⛔ COUPÉE' : c.pausedUntil ? `⏸️ en pause jusqu'au ${c.pausedUntil}${c.pauseReason ? ` (${c.pauseReason})` : ''}` : '✅ active'}`,
    ...lines,
    `Adresses : 🏠 ${c.addresses.home} · 💼 ${c.addresses.work} · 🏋️ ${c.addresses.gym}`,
    `Contrôle : message à l'heure du réveil, appel si pas de réponse après ${c.callAfterMin} min, rappel ${c.recallAfterMin} min plus tard.`,
  ].join('\n');
}

/** Fin de pause donnée par le cerveau : une année passée est corrigée, une date déjà passée est refusée (null). */
export function pauseUntil(raw: unknown, today: string): string | null {
  const s = String(raw ?? ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  if (s >= today) return s;
  const y = Number(today.slice(0, 4)); return [y, y + 1].map(n => `${n}${s.slice(4)}`).find(d => d >= today && Date.parse(d) - Date.parse(today) < 62 * 86_400_000) ?? null;
}
/** Début de la pause : celui donné, ou le jour même s'il n'a parlé que d'un jour futur (« lundi je peux pas », sans « jusqu'à »). */
export function pauseFrom(raw: unknown, until: string, today: string, said: string): string | undefined {
  const f = pauseUntil(raw, today); if (f) return f <= until && f > today ? f : undefined;
  return until > today && /\b(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i.test(said) && !/jusqu|d'ici|vacances|semaine prochaine/i.test(said) ? until : undefined;
}
export async function morningRoutineTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  if (/houari/i.test(sessionId ?? '')) return '❌ Réservé à Kouider.';
  const action = String(input['action'] ?? 'status');
  const c = await rawRoutineConfig();
  const { date } = localNow();

  if (action === 'pause') {
    // 19/12 : « lundi je peux pas » → until 2025-12-21 (mauvaise année) = aucune pause, réveil à 5 h quand même
    const until = pauseUntil(input['until'], date) ?? addDays(date, Math.max(1, Number(input['days'] ?? 1)) - 1);
    const from = pauseFrom(input['from'], until, date, (await import('./turn-channel.js')).turnSaid() ?? '');
    await saveConfig({ ...c, pausedUntil: until, pausedFrom: from, pauseReason: String(input['reason'] ?? '').slice(0, 80) || undefined });
    return `⏸️ Routine du matin en pause ${from === until ? `le ${until} seulement` : from ? `du ${from} au ${until} inclus` : `jusqu'au ${until} inclus`} : pas de message de réveil, pas d'appel, pas d'alerte de départ pour la salle ou le travail. Elle reprend toute seule le lendemain. Repose-toi bien !`;
  }
  // 11/11 : « cette semaine je travaille pas, enlève tous les trucs du travail » → le cerveau avait mis TOUTE la routine en pause
  // jusqu'au 17 (plus de réveil ni de séance, même celle déplacée à jeudi). Pas de travail = congé jour par jour, sport gardé.
  if (action === 'no_work' || (action === 'pause' && /travail|boulot|taf|bosse|cong[ée]/i.test(String(input['reason'] ?? '')))) {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(input['from'] ?? '')) && String(input['from']) >= date ? String(input['from']) : date;
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(input['until'] ?? '')) ? String(input['until'])
      : input['days'] ? addDays(from, Math.max(1, Number(input['days'])) - 1) : from;
    if (until < from || until > addDays(from, 30)) return '❌ Période invalide (from / until en AAAA-MM-JJ, 31 jours max).';
    const { setDateOff } = await import('./kouider-dossier.js');
    if (action === 'pause' && c.pausedUntil) await saveConfig({ ...c, pausedUntil: null, pausedFrom: undefined, pauseReason: undefined });
    const out: string[] = []; let agendaKo = false;
    const dp = await datePlans();   // séance déjà déplacée à ce jour-là (move_day) → gardée
    for (let d = from; d <= until; d = addDays(d, 1)) {
      const p = dp[d] ?? c.days[localNow(localTs(d, '12:00')).weekday];
      await setDateOff(d, 'pas de travail (Kouider)');
      if (p?.kind === 'sport') await setDatePlan(d, { ...p, next: '09:35 petit-déj en famille (jour de congé)' });
      else await setDatePlan(d, { kind: 'none', next: 'jour de congé' });
      const evs = await listAgendaRange(new Date(localTs(d, '00:00')).toISOString(), new Date(localTs(d, '23:59')).toISOString(), 60);
      if (!evs) agendaKo = true;
      const gone: string[] = [];
      for (const e of evs ?? []) {
        const t = e.summary ?? '';
        if (!e.id || /Booking ID|Réservation|client/i.test(`${t} ${e.description ?? ''}`)) continue;
        if (/\b(travail|boulot|magasin|librairie|ouverture|shift)\b/iu.test(t) || (p?.kind === 'work' && ROUTINE_TITLE.test(t)))
          if (await deleteAgendaEvent(e.id).catch(() => false)) gone.push(t.split(' — ')[0]!);
      }
      out.push(`- ${d} : congé${p?.kind === 'sport' ? ` · séance gardée ${p.sport?.[0] ?? ''} (réveil ${p.wake})` : ' · pas de réveil'}${gone.length ? ` · enlevé ${gone.join(', ')}` : ''}`);
    }
    return [`🏖️ Pas de travail du ${from} au ${until} : congé ces jours-là (la semaine type ne change pas), le SPORT est gardé.`, ...out,
      agendaKo ? '⚠️ L\'agenda FIK ne répond pas : les créneaux de travail n\'ont peut-être pas été enlevés, dis-le-lui.' : ''].filter(Boolean).join('\n');
  }
  // 13/11 21h47 : « tu peux remettre aussi mes horaires de travail je recommence à travailler demain à la librairie » → aucun outil
  // pour défaire no_work, le cerveau a dit « c'est fait » et le garde-fou a bloqué. work_back = congés no_work annulés + travail remis.
  if (action === 'work_back') {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(input['from'] ?? '')) && String(input['from']) >= date ? String(input['from']) : date;
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(input['until'] ?? '')) ? String(input['until']) : addDays(from, 30);
    const { setDateOff, getDateOff } = await import('./kouider-dossier.js');
    const dp = await datePlans();
    const back: string[] = [];
    for (let d = from; d <= until; d = addDays(d, 1)) {
      const off = await getDateOff(d);
      if (off && /travail/i.test(off)) { await setDateOff(d, null); back.push(d); }
      if (dp[d] && /cong[ée]/i.test(dp[d]!.next ?? '')) { await setDatePlan(d, null); if (!back.includes(d)) back.push(d); }
    }
    const restored = await restoreAgendaRange(new Date(localTs(from, '00:00')).toISOString(), new Date(localTs(addDays(until, 1), '00:00')).toISOString(),
      /\b(travail|boulot|magasin|librairie|ouverture|shift)\b|^⏰ Réveil, douche, petit-déj/iu);
    const c2 = await getRoutineConfig();
    const next = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(from, i)).map(d => ({ d, p: c2.days[localNow(localTs(d, '12:00')).weekday] }))
      .filter(x => x.p?.kind === 'work' || /travail|magasin/i.test(x.p?.next ?? '')).slice(0, 4)
      .map(x => `- ${x.d} : ${x.p!.next ?? 'travail'}`);
    return [`✅ Travail remis à partir du ${from}${back.length ? ` (congés annulés : ${back.join(', ')})` : ' (il n\'y avait plus de congé enregistré)'} — la semaine type reprend.`,
      ...next,
      restored === null ? '⚠️ L\'agenda FIK ne répond pas : les créneaux de travail effacés n\'ont peut-être pas été remis, dis-le-lui.'
        : restored.length ? `Agenda : ${restored.length} créneau(x) de travail remis.` : ''].filter(Boolean).join('\n');
  }
  if (action === 'resume' || action === 'on') {
    await saveConfig({ ...c, enabled: true, pausedUntil: null, pausedFrom: undefined, pauseReason: undefined });
    return '▶️ Routine du matin réactivée — je te réveille demain à l\'heure prévue.';
  }
  if (action === 'off') {
    await saveConfig({ ...c, enabled: false });
    return '⛔ Routine du matin coupée jusqu\'à ce que tu me dises de la remettre.';
  }
  if (action === 'set_day') {
    const d = parseDay(input['day']);
    if (d === null) return '❌ Quel jour ? (lundi… dimanche)';
    const p: DayPlan = { ...c.days[d]! };
    if (input['kind'] === 'sport' || input['kind'] === 'work' || input['kind'] === 'none') p.kind = input['kind'];
    // « Jeudi repos » = pas de SPORT, mais le magasin ouvre quand même : un jour de travail ne devient jamais « rien »
    // (31/10 le jeudi était passé à 'none' → plus de réveil le jour d'ouverture, 05/11). Pause = action pause.
    const workKept = p.kind === 'none' && c.days[d]!.kind === 'work' && input['no_work'] !== true;
    if (workKept) p.kind = 'work';
    if (isHHMM(input['wake'])) p.wake = input['wake'];
    if (isHHMM(input['leave'])) p.leave = input['leave'];
    if (isHHMM(input['sport_start']) && isHHMM(input['sport_end'])) p.sport = [input['sport_start'], input['sport_end']];
    if (isHHMM(input['shower'])) p.shower = input['shower'];
    if (isHHMM(input['eat'])) p.eat = input['eat'];
    if (typeof input['next'] === 'string') p.next = input['next'];
    if (p.kind === 'sport' && !p.sport) p.sport = ['07:00', '08:00'];
    // Séance déplacée sans nouveaux réveil/départ : ils suivent avec les mêmes écarts (avant : réveil 6h40 pour une séance à 6h, 26/10)
    const old = c.days[d]!;
    if (p.kind === 'sport' && p.sport && old.sport && old.wake && old.leave && p.sport[0] !== old.sport[0] && !isHHMM(input['wake']) && !isHHMM(input['leave'])) {
      const fmt = (m: number) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
      const s0 = toMin(p.sport[0]);
      p.leave = fmt(s0 - (toMin(old.sport[0]) - toMin(old.leave)));
      p.wake = fmt(toMin(p.leave) - (toMin(old.leave) - toMin(old.wake)));
    }
    const days = [...c.days]; days[d] = p;
    const next = { ...c, days };
    await saveConfig(next);
    const cal = await syncRoutineCalendar(next).catch(e => `agenda non mis à jour (${e instanceof Error ? e.message : e})`);
    return `✅ ${DAY_NAMES[d]} modifié (${cal}).${workKept ? `\nℹ️ ${DAY_NAMES[d]} reste ton jour de travail : pas de sport, mais je te réveille quand même à ${p.wake} pour le magasin. Si tu ne travailles plus ce jour-là, dis-le-moi clairement (« je ne travaille plus le ${DAY_NAMES[d]} »).` : ''}\n${describe(next)}`;
  }
  if (action === 'set_addresses') {
    const a = { ...c.addresses };
    for (const k of ['home', 'work', 'gym'] as const) if (typeof input[k] === 'string' && (input[k] as string).trim()) a[k] = (input[k] as string).trim();
    const next = { ...c, addresses: a };
    await saveConfig(next);
    const cal = await syncRoutineCalendar(next).catch(() => 'agenda non mis à jour');
    return `✅ Adresses enregistrées (${cal}).\n${describe(next)}`;
  }
  if (action === 'set_call_delay') {
    const m = Math.min(30, Math.max(3, Number(input['minutes'] ?? 7)));
    await saveConfig({ ...c, callAfterMin: m });
    return `✅ Si tu ne réponds pas, je t'appelle ${m} min après le message du matin.`;
  }
  if (action === 'test') {
    const plan = c.days[localNow().weekday]!;
    await sendWakeMessage(c, plan.kind === 'none' ? c.days[2]! : plan, date, true);
    return '✅ Message du matin de test envoyé sur Telegram (sans contrôle de réveil ni appel).';
  }
  if (action === 'sync_calendar') return `✅ ${await syncRoutineCalendar(c)}.`;
  const paused = await routinePausedReason(date, c);
  return `${describe(c)}${paused && c.enabled && !c.pausedUntil ? `\n(Aujourd'hui : ${paused})` : ''}`;
}
