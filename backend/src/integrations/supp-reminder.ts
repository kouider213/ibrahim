/**
 * 🥤 CRÉATINE + PROTÉINE (18/12, Kouider : « un rappel tous les jours : avant le sport les jours de sport, les autres jours avant de
 * partir au travail »). UN message par jour, 20 min avant de partir, avec boutons qui notent la prise dans FORME.
 * Séance annulée / fenêtre ratée → avant le travail ; ni salle ni travail → 9h35 (petit-déj). Ramadan : le soir après le ftour.
 * Déjà noté → pas redemandé. « arrête le rappel créatine » → forme action supp_reminder on=false.
 */
import { kvGet, kvSet } from './app-store.js';
import { kvJson, kvPut } from './ai-util.js';
import { localNow, type DayPlan } from './morning-routine.js';

const CFG = 'kouider:forme:supp-reminder', SENT = (d: string) => `kouider:forme:supp-reminder:${d}`;
export const BEFORE_LEAVING = 20;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const say = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;

export interface Moment { why: 'salle' | 'travail' | 'matin' | 'ftour'; at: number; until: number; leave?: number }
export function isRamadan(date: string): boolean {
  return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)).startsWith('9');
}
/** Départ pour le travail ce jour-là (minutes), null = il ne travaille pas. */
export function workLeave(p?: DayPlan): number | null {
  if (!p) return null;
  if (p.kind === 'work') return p.leave ? toMin(p.leave) : null;
  for (const part of (p.next ?? '').split(',')) {
    const m = part.match(/(\d{2}:\d{2})\s*(.*)/);
    if (m && /travail/i.test(m[2]!) && !/cong[ée]/i.test(part)) return toMin(m[1]!) - 20;   // trajet maison → travail
  }
  return null;
}
/** Les moments possibles du jour, dans l'ordre. gym = heure de début de la séance du jour (null = pas de salle / annulée). */
export function momentsOf(p: DayPlan | undefined, gym: string | null, o: { ramadan?: boolean; away?: boolean } = {}): Moment[] {
  if (o.ramadan) return [{ why: 'ftour', at: 19 * 60, until: 21 * 60 }];
  const out: Moment[] = [];
  if (gym) {
    const trip = p?.sport && p.leave && p.kind === 'sport' ? Math.max(0, toMin(p.sport[0]) - toMin(p.leave)) : 30;
    const leave = toMin(gym) - trip;
    out.push({ why: 'salle', at: leave - BEFORE_LEAVING, until: leave, leave });
  }
  const w = o.away ? null : workLeave(p);
  if (w !== null) out.push({ why: 'travail', at: w - BEFORE_LEAVING, until: w, leave: w });
  else out.push({ why: 'matin', at: 9 * 60 + 35, until: 12 * 60 });
  return out.filter(x => x.at >= out[0]!.at);   // séance l'après-midi : on attend la salle, pas de rappel avant le travail
}

export interface Need { whey?: string; creatine?: string }
export function reminderText(m: Moment, n: Need): string {
  const what = [n.creatine, n.whey].filter(Boolean).join(' + ');
  const head = m.why === 'salle' ? `Avant la salle (départ ${say(m.leave!)})` : m.why === 'travail' ? `Avant de partir au travail (départ ${say(m.leave!)})`
    : m.why === 'ftour' ? 'Après le ftour' : 'Ce matin';
  return `🥤 ${head} : prends ${what}.`;
}
export function reminderButtons(n: Need): Array<{ text: string; data: string }> {
  return [
    ...(n.whey && n.creatine ? [{ text: '✅ Les deux prises', data: 'dz:prise:1' }] : []),
    ...(n.creatine ? [{ text: '✅ Créatine prise', data: 'dz:prise:2' }] : []),
    ...(n.whey ? [{ text: '✅ Protéine prise', data: 'dz:prise:3' }] : []),
    { text: 'Pas aujourd\'hui', data: 'dz:prise:4' },
  ];
}
export const TAKE_LABELS = ['Les deux prises', 'Créatine prise', 'Protéine prise', 'Pas aujourd\'hui'];

/** Clic sur un bouton : noté dans FORME (jamais 2 fois la créatine ; whey du rappel 1 seule fois par jour). */
export async function tookSupp(n: number): Promise<string> {
  if (n === 4) return '👌 Pas aujourd\'hui, noté. On reprend demain.';
  const f = await import('./forme-food.js'), { date } = localNow(), out: string[] = [];
  if (n === 1 || n === 2) { await f.takeSupp('kouider', 'creatine'); out.push('✅ Créatine cochée pour aujourd\'hui.'); }
  if (n === 1 || n === 3) {
    const k = `${SENT(date)}:whey`;
    if (await kvGet(k)) out.push('✅ Protéine déjà notée.');
    else { await kvSet(k, '1', 2 * 86_400); out.push(await f.wheyDose('kouider', 1)); }
  }
  return out.join('\n');
}

export async function suppReminderTool(on: unknown): Promise<string> {
  if (on !== undefined) await kvPut(CFG, { on: on !== false && on !== 'false' });
  return (await kvJson<{ on: boolean }>(CFG, { on: true })).on
    ? '✅ Rappel créatine + protéine ACTIF tous les jours : 20 min avant de partir à la salle les jours de sport, 20 min avant de partir au travail les autres jours (9h35 s\'il n\'y a ni salle ni travail).'
    : '✅ Rappel créatine + protéine arrêté.';
}

/** Toutes les 5 min (departure-watch). */
export async function jobSuppReminder(): Promise<string> {
  const { date, hhmm } = localNow(), now = toMin(hhmm);
  if (now < 4 * 60 || now >= 22 * 60 || await kvGet(SENT(date))) return 'rien';
  if (!(await kvJson<{ on: boolean }>(CFG, { on: true })).on) return 'off';
  const R = await import('./morning-routine.js');
  const [plan, sp, away] = await Promise.all([R.getRoutineConfig().then(c => R.effectiveDay(c, date)), import('./sport-coach.js').then(m => m.sportToday(date)),
    import('./trips.js').then(m => m.kouiderAwayOn(date)).catch(() => null)]);
  const rest = await import('../notifications/rest-day.js').then(m => m.restDayReason(date)).catch(() => null);
  const gym = sp.slot && !sp.skipped && !sp.arrived && !rest && !away ? localNow(Date.parse(sp.slot.start)).hhmm : null;
  const m = momentsOf(plan, gym, { ramadan: isRamadan(date), away: !!away || !!rest }).find(x => now >= x.at && now <= x.until);
  if (!m) return 'pas l\'heure';
  if (!(await import('../notifications/dnd.js').then(d => d.dndAllowsMessage()).catch(() => true))) return 'silence';
  const f = await import('./forme-food.js');
  const [products, taken, meals] = await Promise.all([f.myProducts('kouider'), f.suppTaken('kouider', date), f.mealsOf('kouider', date)]);
  const w = products.find(p => p.slot === 'whey' && p.kind === 'food' && p.p > 0), c = products.find(p => p.slot === 'creatine');
  const hadWhey = !!w && meals.some(x => x.title.includes(w.brand.slice(0, 20)) || (x.items ?? []).some(i => i.name.includes(w.brand)));
  const need: Need = {
    ...(c && !taken.includes('creatine') ? { creatine: `ta créatine (${c.dose} ${c.unit})` } : {}),
    ...(w && !hadWhey ? { whey: `ta protéine (1 dose de ${w.dose} ${w.unit} = ${Math.round(w.p)} g)` } : {}),
  };
  await kvSet(SENT(date), '1', 2 * 86_400);   // avant l'envoi : jamais deux fois
  if (!need.whey && !need.creatine) return 'déjà pris';
  const text = reminderText(m, need);
  const { sendBotButtons } = await import('./conscience.js');
  if (!(await sendBotButtons(text, reminderButtons(need)).catch(() => false)))
    await import('../notifications/tg-outbox.js').then(t => t.queueTelegramMessage(`${text}\nDis-moi « c'est pris » et je le note.`, undefined, 'kouider', undefined, true));
  return `envoyé (${m.why})`;
}
