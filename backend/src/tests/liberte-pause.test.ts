/** 01/01/2027 : malade = aucune baisse jusqu'à « je suis guéri ». Dates et chiffres inventés. npx tsx src/tests/liberte-pause.test.ts */
import assert from 'node:assert/strict';
import { endPause, parsePause, rollPause, startPause, type Pausable } from '../integrations/liberte-pause.js';
import { allowedOn, capCheck, realDrop, parseMedTake, type LibState } from '../integrations/liberte.js';
const mk = (): Pausable => ({ start: '2030-01-01', baseline: 6, steps: [{ from: '2030-01-01', max: 6 }, { from: '2030-01-10', max: 4 }, { from: '2030-01-20', max: 2 }, { from: '2030-01-30', max: 0 }] });
const on = (s: Pausable, d: string) => allowedOn(s as LibState, d);
// la baisse tombe le jour même : annulée, et rien ne baisse pendant 3 semaines de maladie
let s = mk(); startPause(s, '2030-01-30'); assert.equal(s.pause!.level, 2); assert.equal(on(s, '2030-01-30'), 2);
for (let i = 0; i < 40; i++) { const d = new Date(Date.parse('2030-01-30T12:00:00Z') + i * 864e5).toISOString().slice(0, 10); rollPause(s, d); assert.equal(on(s, d), 2, d); assert.equal(realDrop(s as LibState, d), null); }
assert.equal(capCheck(s as LibState, [], '2030-03-10'), null);
// guéri : 7 jours stables, puis la suite
assert.equal(endPause(s, '2030-03-11'), '2030-03-18'); assert.equal(on(s, '2030-03-17'), 2); assert.equal(on(s, '2030-03-18'), 0); assert.equal(s.pause, undefined);
// avant une baisse : niveau gardé, écarts entre étapes gardés
s = mk(); startPause(s, '2030-01-15'); assert.equal(s.pause!.level, 4); rollPause(s, '2030-01-25'); assert.equal(on(s, '2030-01-25'), 4);
endPause(s, '2030-01-26'); assert.deepEqual(s.steps.slice(2), [{ from: '2030-02-02', max: 2 }, { from: '2030-02-12', max: 0 }]);
// une vieille baisse reste acquise : jamais de remontée ; limite personnelle gardée
s = mk(); startPause(s, '2030-01-23'); assert.equal(s.pause!.level, 2);
s = { ...mk(), cap: { from: '2030-01-12', max: 3, at: '' } }; startPause(s, '2030-01-15'); assert.equal(s.pause!.level, 3);
s = mk(); const p = startPause(s, '2030-01-15'); assert.equal(startPause(s, '2030-01-16'), p); assert.equal(endPause(mk(), '2030-01-15'), null);
for (const t of ['je repousse liberté tant que je suis pas guéri', 'Liberté je le repousse temps que je pas guérir', 'je prolonge le programme je suis malade', 'mets liberté en pause', 'c\'est pas possible de diminuer je suis malade', 'je peux pas baisser quand je suis malade', 'je suis encore malade je reporte la baisse'])
  assert.equal(parsePause(t), 'on', t);
for (const t of ['reprends liberté', 'enlève la pause de liberté', 'relance le programme liberté']) assert.equal(parsePause(t), 'off', t);
for (const t of ['je suis malade', 'repousse ma séance je suis malade', 'décale la séance du programme de sport', 'décale mon rdv', 'le client veut prolonger la location', 'j\'ai pris 1 demi', 'baisse le prix de la clio', 'je repousse mon programme de sport', 'je peux pas aller au travail je suis malade', 'liberté c\'est en pause ?'])
  assert.equal(parsePause(t), null, t);
assert.equal(parseMedTake('je repousse liberté tant que je suis pas guéri'), null);
console.log('✅ liberte-pause'); process.exit(0);
