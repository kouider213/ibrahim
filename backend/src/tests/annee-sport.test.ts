/** « Mon année » dans FORME : chiffres justes, sport seulement (rien de privé ne sort). Run: npx tsx --env-file ../.env src/tests/annee-sport.test.ts */
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';   // aucun accès à la vraie base
import assert from 'node:assert/strict';
import type { AnneeFaits } from '../integrations/annee.js';
async function main(): Promise<void> {
const { anneeSportFrom } = await import('../integrations/annee.js');
const f: AnneeFaits = { an: 2026, seances: 3, tonnes: 1.5, sportDepuis: '2026-10-19', progres: [], sommeil: 6.5, nuits: 4, pas: 9000, poids: null,
  famille: 12, meilleur: { d: '2026-12-01', top: 'PRIVÉ' }, journalDepuis: '2026-10-29', fik: { locations: 3, profit: 999, sansPrix: 0 }, gagne: 777, argentDepuis: null };
const log = [{ date: '2025-12-30', sets: [{ ex: 'Vieux', kg: 100, reps: 100 }] }, { date: '2026-10-19', label: 'Dos', sets: [{ ex: 'Rowing', kg: 50, reps: 10 }, { ex: 'Rowing', kg: 50, reps: 10 }] }, { date: '2026-12-02', sets: [{ ex: 'Curl', kg: 10, reps: 10 }, { ex: 'Tractions', reps: 5 }] }];
const r = anneeSportFrom(f, ['2026-10-19', '2026-10-21', '2026-12-02'], log, '2026-12-27');
assert.deepEqual(r.mois.map(m => [m.m, m.seances]), [['2026-10', 2], ['2026-11', 0], ['2026-12', 1]]);
assert.equal(r.series, 4); assert.deepEqual(r.topExo, { name: 'Rowing', series: 2 }); assert.equal(r.topSeance?.date, '2026-10-19'); assert.equal(r.topSeance?.tonnes, 1); assert.equal(r.jours, 70);
assert.ok(!/PRIVÉ|999|777|famille|fik|gagne|meilleur/.test(JSON.stringify(r)), 'rien de privé');
const vide = anneeSportFrom({ ...f, sportDepuis: null, seances: 0, tonnes: 0 }, [], [], '2026-12-27'); assert.deepEqual([vide.mois, vide.topExo, vide.topSeance, vide.jours], [[], null, null, 0]);
console.log('✅ annee-sport');
process.exit(0);
}
void main().catch(e => { console.error('❌', e); process.exit(1); });
