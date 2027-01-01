import assert from 'node:assert/strict';
import { agendaHorizon, realEvents, isLifeBlock, pickForTool } from '../integrations/agenda-horizon.js';
import { allRows } from '../integrations/all-rows.js';
const now = Date.parse('2027-01-01T10:00:00Z'), DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();
type E = { id: string; summary: string; recurringEventId?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } };
const db: E[] = [];
const add = (id: string, summary: string, d: number, h: number, rec?: string) => db.push({ id, summary, ...(rec ? { recurringEventId: rec } : {}), start: { dateTime: iso(now + d * DAY + h * 3600_000) }, end: { dateTime: iso(now + d * DAY + (h + 1) * 3600_000) } });
for (let d = -40; d < 420; d++) ['✈️ Belgique — travail', '🟢 Libre — RDV possibles', '🏠 Maison — temps famille', '🍽️ Manger avant le travail', '🚗 Retour maison'].forEach((s, i) => add(`r${i}_${d}`, s, d, i + 1, `r${i}`));
add('dent', 'Dentiste Jette', 15, 2); add('ete', '🚗 Client Exemple — Fiat 500', 200, 3); add('passe', 'Banque à Bruxelles', -12, 1); add('loin', 'Trop loin', 410, 1); add('pub', '🎬 Pub TikTok — exemple', 2, 1);
db.push({ id: 'jour', summary: 'Anniversaire client', start: { date: '2027-06-01' }, end: { date: '2027-06-02' } });
const t = (x: E['start']) => Date.parse(x.dateTime ?? `${x.date}T00:00:00Z`);
const read = async (a: string, b: string) => db.filter(e => t(e.end) > Date.parse(a) && t(e.start) < Date.parse(b));

void (async () => {
const all = (await agendaHorizon(read, now))!, ids = all.map(e => e.id);
for (const id of ['dent', 'ete', 'passe', 'jour']) assert(ids.includes(id), id);
assert(!ids.includes('loin')); assert.equal(new Set(ids).size, ids.length, 'aucun doublon');
assert(all.filter(isLifeBlock).every(e => t(e.start) <= now + 62 * DAY && t(e.end) > now - DAY), 'planning de vie : 2 mois seulement');
assert.deepEqual(all.map(e => t(e.start)), all.map(e => t(e.start)).sort((a, b) => a - b), 'dans l\'ordre');
assert.deepEqual((await realEvents(30, 40, read, now)).map(e => e.id), ['dent'], 'ni planning, ni pub, ni passé');
assert.equal(await agendaHorizon(async () => null, now), null, 'agenda illisible = null, jamais « vide »');
// la partie lointaine en panne : le proche reste
assert((await agendaHorizon(async (a, b) => { if (Date.parse(a) > now) throw new Error('panne'); return read(a, b); }, now))!.some(e => e.id === 'dent'));

assert(!isLifeBlock({ summary: 'Banque à Bruxelles' })); assert(!isLifeBlock({ summary: 'RDV travail avec le comptable' }));
assert(isLifeBlock({ summary: '🏋️ PECS — salle de Wemmel' })); assert(!isLifeBlock({ summary: '🏠 Exemple — appartement' }));

const two = db.filter(e => t(e.start) > now && t(e.start) < now + 14 * DAY + 2 * DAY), p = pickForTool(two, 16, 50);
assert.deepEqual(p.list.map(e => e.id).sort(), ['dent', 'pub']); assert.match(p.note, /80 blocs/);
assert.equal(pickForTool(two.slice(0, 20), 14, 50).note, '');
assert.equal(pickForTool(two, 2, 5).list.length, two.length, 'un jour précis : tout');

// l'associé : seulement ce qui parle de FIK
const { runAsAssociate } = await import('../auth/associate.js');
const k = await runAsAssociate(() => realEvents(300, 40, read, now)) as E[];
assert(!k.some(e => e.id === 'dent'), 'un rendez-vous privé ne sort jamais pour l\'associé');
let calls = 0; const rows = Array.from({ length: 2345 }, (_, i) => i);
const r = await allRows<number>(async (a, b) => { calls++; return { data: rows.slice(a, b + 1), error: null }; });
assert.equal(r.data.length, 2345); assert.equal(calls, 3);
assert.equal((await allRows(async () => ({ data: null, error: { message: 'x' } }))).error?.message, 'x');
console.log('✅ agenda-horizon');
process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
