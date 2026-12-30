// 30/12 : programme 2027 — logique pure, aucune lecture réseau.
import assert from 'node:assert/strict';
import { phasesFor, phaseAt, detailFor, DETAILS, ladder, leverOf } from '../integrations/prime.js';
import { SKIN_ZONES, veinStage, weekSets } from '../integrations/forme-skin.js';
const l = phasesFor('2027-01-01', '2027-06-25');
assert.equal(l.length, 5); assert.equal(l.at(-1)!.to, '2027-06-25');
for (let i = 1; i < l.length; i++) assert.equal(Date.parse(l[i]!.from) - Date.parse(l[i - 1]!.to), 86_400_000, 'aucun trou');
assert.equal(phaseAt(l, '2026-12-30').id, 'repartir'); assert.equal(phaseAt(l, '2027-02-20').id, 'tenir'); assert.equal(phaseAt(l, '2027-06-10').id, 'finir');
for (const dep of ['2027-03-20', '2027-05-10', '2027-07-31']) { const x = phasesFor('2027-01-01', dep); assert.equal(x.at(-1)!.id, 'finir'); assert.ok(x.every(p => p.from <= p.to), dep); }
assert.ok(l.every(p => p.goals['sport']! <= 4 && p.goals['sleep']! <= 6.5), 'ses limites : 4 séances, sommeil réaliste');
assert.equal(detailFor('2027-01-01', '2026-12-30').id, DETAILS[0]!.id); assert.equal(detailFor('2027-01-01', '2028-01-01').id, DETAILS.at(-1)!.id); assert.equal(new Set(DETAILS.map(d => d.id)).size, DETAILS.length);
const L = ladder({ rentals: 11, best3: 0, reviews: 3, papers: 0, papersOf: 10, profit3: 40, cities: 1, abroad: 0 }); assert.equal(L.level, 1); assert.equal(L.steps[0]!.done, true);
const row = (key: string, value: number | null, target: number, dir: 'min' | 'max' = 'min', state = 'manque') => ({ key, value, target, dir, state });
assert.equal(leverOf([row('prot', 0, 3), row('pesee', 1, 4)], { protGoal: 150 })!.key, 'prot');
assert.equal(leverOf([row('prot', null, 3, 'min', 'inconnu')], { protGoal: 150 }), null); assert.equal(leverOf([], { protGoal: 150, sick: true })!.key, 'repos');
const pr = [{ exercises: [{ name: 'Tractions', sets: 4 }, { name: 'Pull-over poulie haute', sets: 3 }, { name: 'Rowing machine', sets: 2 }] }];
assert.equal(weekSets(pr, 'cotes'), 7); assert.equal(weekSets(pr, 'basdos'), 2); assert.equal(SKIN_ZONES.length, 7); assert.match(veinStage(18), /avant-bras/); assert.match(veinStage(null), /Mesure/);
console.log('✅ prime : OK');
process.exit(0);
