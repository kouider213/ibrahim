// @ts-expect-error lancé par node, pas par le navigateur
import assert from 'node:assert/strict';
import { oneRm, kgFor, ramp, levelOf, LEVELS, weightPlan, ffmi, match, AREAS, stepOf } from './calc.ts';
assert.equal(Math.round(oneRm(50, 12)), 70); assert.equal(Math.round(kgFor(oneRm(50, 12), 12)), 50); assert.equal(oneRm(60, 1), 60);
assert.deepEqual(ramp(50, 2.5), [{ kg: 25, reps: 10 }, { kg: 35, reps: 6 }, { kg: 42.5, reps: 3 }]);
for (const k of [2, 4, 6, 10, 50]) assert.ok(ramp(k, 2).every(x => x.kg < k));
assert.deepEqual(levelOf(5, [1, 5, 12, 20]), { n: 2, next: 12, pct: 0 }); assert.equal(levelOf(30, [1, 5, 12, 20]).next, null); assert.equal(levelOf(0, [1, 5]).n, 0);
const p = weightPlan(73.5, 68, 0.5, 72); assert.equal(p.goal, 72); assert.equal(p.weeks, 5); assert.equal(weightPlan(72, 75, 0.25, 72).gain, true); assert.equal(weightPlan(72, 72, 0.5, 72).weeks, 0);
assert.ok(Math.abs(ffmi(73.5, 18, 169) - 21.8) < 0.1);
const lev = (n: string) => LEVELS.find(l => l.re.test(n))?.id;
assert.equal(lev('Développé couché (barre)'), 'couche'); assert.equal(lev('Développé couché machine convergente (Supine Press)'), undefined); assert.equal(lev('Tractions assistées machine'), undefined); assert.equal(lev('Développé couché barre décliné'), undefined);
for (const q of ['peau en trop', 'la peau', 'perte de peau']) assert.ok(match(q, 'Peau et muscle peau en trop ventre relachee perte'), q);
assert.ok(!match('genou', 'Peau et muscle')); assert.ok(match('épaules', 'douleur epaule'));
assert.ok(AREAS.find(a => a.id === 'epaule')!.avoid.test('Développé incliné haltères')); assert.ok(!AREAS.find(a => a.id === 'dos')!.avoid.test('Tirage poulie haute'));
for (const a of AREAS) for (const i of a.instead) assert.ok(!a.avoid.test(i), `${a.id} : ${i} conseillé et déconseillé`);
assert.equal(stepOf('Curl marteau'), 2); assert.equal(stepOf('Papillon'), 2.5);
console.log('calc OK');
