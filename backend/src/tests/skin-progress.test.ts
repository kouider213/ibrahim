// 31/12 : séries faites, force par zone, priorité, identifiants d'exercice. Lancer : npx tsx --env-file=.env src/tests/skin-progress.test.ts (aucune écriture)
import assert from 'node:assert/strict';
import { doneWeekSets, skinPriority, zoneForce } from '../integrations/forme-skin.js';
const day = (date: string, ...ex: string[]) => ({ date, sets: ex.flatMap(e => [{ ex: e }, { ex: e }]) }), id = (x: string) => x;
const log = [day('2026-01-01', 'Dips', 'Dips'), day('2026-02-01', 'Dips', 'Face pull'), day('2026-02-08', 'Développé couché (barre)', 'Papillon'), day('2026-02-15', 'Tractions', 'Papillon inversé'), day('2026-02-20', 'Écarté poulie haute vers le bas', 'Dips')];
assert.equal(doneWeekSets(log, id, 'pecs'), 3);                                       // 2 + 4 + 0 + 4 = 10 sur 4 semaines ; janvier hors fenêtre, papillon inversé = dos
assert.equal(doneWeekSets(log.slice(0, 2), id, 'pecs'), null);                        // trop peu de séances : on ne dit rien
assert.equal(zoneForce([], 'pecs'), null); assert.equal(zoneForce([{ name: 'Curl barre', pct: 9 }], 'pecs'), null);
const f = zoneForce([{ name: 'Papillon', pct: 0, kg: 60, reps: 12 }, { name: 'Développé couché (barre)', pct: 25, kg: 50, reps: 12 }, { name: 'Dips buste penché', pct: -4, kg: 5, reps: 8 }], 'pecs')!;
assert.equal(f.pct, 0); assert.equal(f.best.pct, 25);                                 // le milieu, pas le meilleur
const base = { ill: false, measured: true, due: false, protein: null, late: null, rate: null };
assert.equal(skinPriority({ ...base, ill: true, measured: false }).id, 'repos');      // malade : jamais une demande d'effort
assert.equal(skinPriority({ ...base, measured: false }).id, 'pli'); assert.equal(skinPriority({ ...base, late: { label: 'Abdos', done: 3, plan: 12 } }).id, 'zone'); assert.equal(skinPriority(base).id, 'ok');
console.log('✅ peau : progrès'); process.exit(0);
