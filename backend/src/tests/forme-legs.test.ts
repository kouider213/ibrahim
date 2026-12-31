import assert from 'node:assert/strict';
import { pickLegDays, legBlock, wantsWeeklyLegs, presence, expectedRest } from '../integrations/forme-legs.js';
// Données inventées : vient lundi et vendredi, presque jamais samedi
const history: Record<string, string> = {};
for (let i = 1; i <= 8; i++) { const m = Date.UTC(2030, 0, 7) - i * 7 * 86_400_000; const d = (n: number) => new Date(m + n * 86_400_000).toISOString().slice(0, 10); history[d(0)] = 'done'; history[d(4)] = 'done'; if (i % 2) history[d(1)] = 'done'; history[d(5)] = i === 1 ? 'done' : 'missed'; }
const week = ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-11', '2030-01-12'];
const p = presence(history, '2030-01-07');
assert.ok(p[1]! === 1 && p[5]! === 1 && p[6]! < 0.2);
assert.ok(expectedRest(5, p) > expectedRest(1, p));
assert.deepEqual(pickLegDays({ planned: week, history, today: '2030-01-07', lastLegs: null }), ['2030-01-11'], 'vendredi, pas samedi où il ne vient pas');
assert.deepEqual(pickLegDays({ planned: week, history, today: '2030-01-12', lastLegs: null }), ['2030-01-12'], 'vendredi raté → samedi');
assert.deepEqual(pickLegDays({ planned: week, history, today: '2030-01-12', lastLegs: '2030-01-11' }), [], 'une seule fois par semaine');
assert.deepEqual(pickLegDays({ planned: [...week, '2030-01-14', '2030-01-18'], history, today: '2030-01-12', lastLegs: null }), ['2030-01-12', '2030-01-18'], 'au moins 5 jours entre deux');
assert.deepEqual(pickLegDays({ planned: week, history, today: '2030-01-07', lastLegs: null, blocked: ['2030-01-11'] }).includes('2030-01-11'), false);
assert.deepEqual(pickLegDays({ planned: ['2030-01-12', '2030-01-14', '2030-01-16'], history, today: '2030-01-10', lastLegs: '2030-01-11', horizon: '2030-01-17' }), [], 'vendredi pas encore visible : on attend');
assert.deepEqual(pickLegDays({ planned: [], history: {}, today: '2030-01-07', lastLegs: null }), []);
assert.ok(legBlock(0).every(e => e.sets === 2) && legBlock(0).length === 2 && legBlock(2)[0]!.sets === 3);
assert.ok(!JSON.stringify([legBlock(0), legBlock(5)]).match(/\bsol\b|—/));
assert.ok(wantsWeeklyLegs([{ text: 'Jambes : 1 fois par semaine' }]) && !wantsWeeklyLegs([{ text: 'Plus de jambes' }]));
console.log('✅ jambes 1× par semaine, le bon jour');
process.exit(0);
