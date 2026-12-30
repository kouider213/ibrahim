// Habitudes mesurées : seuils et silence. Données inventées, aucune lecture réseau.
import assert from 'node:assert/strict';
import { learnFrom, type Traces } from '../integrations/appris.js';
const vide: Traces = { sport: {}, jours: [], heures: [], ventes: [], raisons: [] };
assert.deepEqual(learnFrom(vide), []);
const d = (n: number) => new Date(Date.parse('2026-01-05T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);   // 05/01/2026 = lundi
const sport: Record<string, string> = {}; for (let w = 0; w < 5; w++) { sport[d(w * 7)] = 'done'; sport[d(w * 7 + 2)] = w < 2 ? 'done' : 'missed'; }
const s = learnFrom({ ...vide, sport }); assert.match(s[0]!.text, /lundi/); assert.equal(s[0]!.proof, '5 faites sur 5'); assert.match(s[1]!.text, /mercredi/); assert.equal(s.length, 2);
assert.deepEqual(learnFrom({ ...vide, sport: { [d(0)]: 'done', [d(7)]: 'done' } }), [], '2 séances ne prouvent rien');
const jours = Array.from({ length: 20 }, (_, i) => ({ date: d(i), famille: i % 2 ? 0 : 1, pas: i % 2 ? 15000 : 6000, sommeil: i % 2 ? 5.5 : 7, off: i % 2 === 0 }));
assert.deepEqual(learnFrom({ ...vide, jours }).map(f => f.id), ['pas', 'sommeil', 'famille']); assert.equal(learnFrom({ ...vide, jours }).find(f => f.id === 'sommeil')!.proof, '7 h 00 contre 5 h 30');
assert.deepEqual(learnFrom({ ...vide, heures: Array.from({ length: 100 }, (_, i) => i % 24) }), [], 'heures éparpillées = rien');
assert.match(learnFrom({ ...vide, heures: Array.from({ length: 100 }, (_, i) => i < 60 ? 21 : i % 20) })[0]!.text, /entre 2[01] h/);
console.log('✅ appris'); process.exit(0);
