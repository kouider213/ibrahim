import assert from 'node:assert/strict';
import { withAddons, SKIN_ABS, type ProgramExercise } from '../integrations/sport-coach.js';
import { weekSets } from '../integrations/forme-skin.js';
const push: ProgramExercise[] = [{ name: 'Dips buste penché', sets: 4, muscle: 'pecs' }, { name: 'Développé décliné', sets: 3, muscle: 'pecs' }];
const abs = (l: ProgramExercise[]) => l.filter(e => e.muscle === 'abdos');
const on = withAddons(push, [{ group: 'abdos', min: 2 }], 'x', true).exercises, off = withAddons(push, [{ group: 'abdos', min: 2 }], 'x', false).exercises;
assert.equal(abs(on).length, 2); assert.equal(abs(on)[0]!.skin, true); assert.equal(abs(on)[0]!.optional, true); assert.equal(abs(on).filter(e => e.skin).length, 1);
assert.equal(new Set(abs(on).map(e => e.name)).size, 2); assert.ok(!abs(off).some(e => e.skin));
assert.equal(abs(withAddons(push, [], 'x', true).exercises).length, 1);                             // mode peau seul
assert.equal(abs(withAddons([{ name: 'Tapis', reps: '20 min', muscle: 'cardio' }], [], 'x', true).exercises).length, 0);   // cardio seul : rien
assert.ok(!SKIN_ABS.some(e => /planche|sol|roue/i.test(e.name)));                                  // jamais au sol
assert.equal(weekSets([{ exercises: on }], 'pecs'), 7); assert.equal(weekSets([{ exercises: on }], 'ventre'), 3); assert.equal(weekSets([{ exercises: off }], 'ventre'), 0);
console.log('✅ mode peau'); process.exit(0);
