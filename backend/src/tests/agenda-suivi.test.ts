/** 01/01/2027 : le travail d'un jour change → toute la journée suit. Agenda inventé en mémoire. npx tsx --env-file ../.env src/tests/agenda-suivi.test.ts */
import assert from 'node:assert/strict';
import { followWork, layDay, type Bloc, type Kind } from '../integrations/agenda-suivi.js';
import { parseDayHours } from '../integrations/day-hours.js';
import { localTs } from '../integrations/morning-routine.js';

// ── phrases
const T = '2030-03-01';   // un vendredi
for (const [t, s, e, d] of [['Je changer mes horaires de travail je fait 10h 15h aujaurdhui', '10:00', '15:00', T], ['aujourd\'hui je travail de 10h à 15', '10:00', '15:00', T], ['demain je bosse 9h30-17h', '09:30', '17:00', '2030-03-02'],
  ['je travaille lundi de 8 à 12', '08:00', '12:00', '2030-03-04'], ['demain je travaille de 10h à 15h', '10:00', '15:00', '2030-03-02'], ['aujourd hui je commence le travail à 10h je termine à 15h', '10:00', '15:00', T]] as const)
  assert.deepEqual(parseDayHours(t, T), { date: d, start: s, end: e }, t);
for (const t of ['je travaille aujourd\'hui à 10h 15', 'je travaille de 10h à 15h ?', 'le travail 10h 15h', 'hier j\'ai travaillé 10h 15h', 'je travaille aujourd\'hui et rdv client 10h 15h', 'mets mon rdv demain 10h 15h', 'je travaille tous les jours 10h 15h', 'aujourd\'hui j\'ai fait 20 locations au travail'])
  assert.equal(parseDayHours(t, T), null, t);

// ── règle
const M = (h: number, m = 0) => h * 60 + m, H = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
const b = (id: string, kind: Kind, s: number, e: number): Bloc => ({ id, title: id, kind, s, e, bs: s, be: e });
const ven = () => [b('fik', 'fik', M(10), M(11)), b('libre', 'libre', M(11), M(12)), b('soir', 'libre', M(20), M(21)), b('fam', 'famille', M(20), M(23))];
const lay = (bl: Bloc[], w: [number, number], be: number, busy: Array<[number, number]> = []) => { const r = layDay(bl, w, be, busy); return { ...Object.fromEntries(r.moves.map(m => [m.id, `${H(m.s)}-${H(m.e)}`])), ...(r.off.length ? { off: r.off.map(x => x.id).join() } : {}) }; };
assert.deepEqual(lay(ven(), [M(10), M(15)], M(20)), { fik: '15:00-16:00', libre: '16:00-17:00', fam: '17:00-23:00' });   // son cas du 1er janvier
assert.deepEqual(lay(ven(), [M(12), M(20)], M(20)), {});   // journée normale : rien ne bouge
assert.deepEqual(lay(ven(), [M(12), M(18)], M(20)), { fam: '18:00-23:00' });   // finit plus tôt
assert.deepEqual(lay(ven(), [M(14), M(22)], M(20)), { soir: '8:00-9:00', fam: '22:00-23:00' });   // finit tard
assert.deepEqual(lay(ven(), [M(10), M(15)], M(20), [[M(15), M(16)]]), { fik: '16:00-17:00', libre: '17:00-18:00', fam: '18:00-23:00' });   // un RDV juste après
// jamais un bloc pendant le travail, quelle que soit l'heure ; et rejouer depuis une journée déjà déplacée donne pareil
for (let s = 6; s <= 16; s++) for (let e = s + 2; e <= 23; e++) {
  const r = layDay(ven(), [M(s), M(e)], M(20), [[M(6), M(7)]]), now = ven().filter(x => !r.off.some(o => o.id === x.id)).map(x => { const m = r.moves.find(y => y.id === x.id); return m ? { ...x, s: m.s, e: m.e } : x; });
  for (const x of now) { assert.ok(x.e <= M(s) || x.s >= M(e), `${s}-${e} ${x.id} ${H(x.s)}-${H(x.e)}`); assert.ok(x.e > x.s && x.s >= M(8) && x.e <= M(23), `${s}-${e} ${x.id}`); }
  assert.deepEqual(layDay(now, [M(s), M(e)], M(20), [[M(6), M(7)]]).moves, [], `${s}-${e} stable`);
}

// ── de bout en bout, agenda en mémoire (été : heure belge ≠ heure d'Oran)
type Ev = { id: string; summary: string; recurringEventId?: string; transparency?: string; start: { dateTime: string }; end: { dateTime: string }; gone?: boolean };
const D = '2030-07-05', at = (t: string) => new Date(localTs(D, t)).toISOString();
const ser = (k: string, sum: string, a: string, z: string, x: Partial<Ev> = {}): Ev => ({ id: `${k}_${at(a).replace(/[-:]/g, '').replace('.000', '')}`, recurringEventId: k, summary: sum, start: { dateTime: at(a) }, end: { dateTime: at(z) }, ...x });
const db: Ev[] = [ser('w', '✈️ Belgique — travail', '12:00', '20:00'), ser('f', '🏢 Agence FIK — business Algérie', '10:00', '11:00'), ser('l', '🟢 Libre — RDV possibles', '11:00', '12:00', { transparency: 'transparent' }), ser('m', '🍽️ Manger avant le travail', '11:00', '11:40'),
  ser('h', '🏠 Maison — temps famille', '20:00', '23:00'), ser('d', '🚿 Douche + 🍳 petit-déj', '09:15', '10:00'), { id: 'rdv', summary: 'Dentiste', start: { dateTime: at('13:00') }, end: { dateTime: at('13:30') } }];
const len = new Map(db.map(e => [e.recurringEventId, (Date.parse(e.end.dateTime) - Date.parse(e.start.dateTime)) / 60000]));
const G = { listAgendaRange: async () => structuredClone(db.filter(e => !e.gone)), updateAgendaEvent: async (id: string, u: { start?: string; end?: string }) => { const e = db.find(x => x.id === id)!; if (u.start) e.start.dateTime = u.start; if (u.end) e.end.dateTime = u.end; return true; },
  deleteAgendaEvent: async (id: string) => { db.find(x => x.id === id)!.gone = true; return true; }, restoreAgendaRange: async (_a: string, _b: string, re: RegExp) => { const l = db.filter(e => e.gone && re.test(e.summary)); l.forEach(e => { e.gone = false; }); return l.map(e => e.summary); },
  agendaSeriesSpan: async (id: string, m: string) => ({ start: Date.parse(id.split('_')[1]!.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z')), minutes: len.get(m)! }) } as never;
const see = (k: string) => { const e = db.find(x => x.id.startsWith(`${k}_`))!; return e.gone ? 'retiré' : [e.start, e.end].map(x => new Date(x.dateTime).toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })).join('-'); };
const work = (a: string, z: string) => { const w = db[0]!; w.start.dateTime = at(a); w.end.dateTime = at(z); return followWork(D, G); };
async function main() {
  const r = await work('10:00', '15:00');
  assert.deepEqual(['f', 'l', 'h', 'm'].map(see), ['15:00-16:00', '16:00-17:00', '17:00-23:00', 'retiré']); assert.match(r, /Dentiste à 13h/); assert.match(r, /FIK : 15h → 16h/);
  const r2 = await work('12:00', '20:00');   // il change d'avis : tout redevient normal, le repas revient
  assert.deepEqual(['f', 'l', 'h', 'm'].map(see), ['10:00-11:00', '11:00-12:00', '20:00-23:00', '11:00-11:40'], r2);
  console.log('✅ agenda-suivi'); process.exit(0);
}
void main();
