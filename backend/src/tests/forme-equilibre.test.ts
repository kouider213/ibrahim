import assert from 'node:assert/strict';
import { partOf, compter, equilibre } from '../integrations/forme-equilibre.js';
const T: Array<[string, string | null]> = [['Face pull', 'arriere'], ['Élévations postérieures machine', 'arriere'], ['Élévations latérales', null], ['Curl poignets assis', null], ['Extension derrière la tête', 'triceps'], ['Tirage triceps barre droite', 'triceps'], ['Curl marteau', 'biceps'], ['Pull-over poulie haute', 'tire'], ['Écarté poulie basse vers le haut', 'pousse'], ['Dips buste penché', 'pousse'], ['Tirage haut incliné (rowing haltères)', 'tire'], ['Relevés de genoux suspendu', null], ['Développé épaules machine', 'pousse']];
for (const [n, p] of T) assert.equal(partOf(n), p, n);
const f = compter([{ name: 'Développé couché', sets: 30 }, { name: 'Rowing', sets: 28 }, { name: 'Curl barre', sets: 10 }, { name: 'Poulie triceps', sets: 8 }]), p = compter([{ name: 'Face pull', sets: 3 }]);
const e = equilibre(f, p, 8); assert.deepEqual(e.paires.map(x => x.ok), [true, false, true]); assert.match(e.conseil!, /déjà dans tes séances/); assert.match(equilibre(f, compter([]), 8).conseil!, /Remplace/);
assert.equal(equilibre({ ...f, arriere: 8 }, p, 8).conseil, null); assert.equal(equilibre(f, p, 3).paires.length, 0); assert.match(equilibre({ ...f, arriere: 8, triceps: 2, biceps: 20 }, p, 8).conseil!, /triceps/);
console.log('✅ équilibre des muscles'); process.exit(0);
