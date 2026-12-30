import assert from 'node:assert/strict';
import { lignes, parseBord, type Brut } from '../integrations/bord.js';
const B: Brut = { sleep: 6, steps: 9000, seances: 2, ventes: 100, depenses: 20, demandes: 3, louees: 1, famille: 2, jours: 7 };
const l = lignes('semaine', B, { ...B, sleep: 7, ventes: 50, depenses: 0 }, { sick: false, poids: '70 kg', attente: 2 });
assert.deepEqual(l.map(x => x.sens), ['moins', 'mieux', 'pareil', 'pareil']); assert.match(l[0]!.main, /^6 h 00/); assert.match(l[0]!.act, /23 h/); assert.match(l[2]!.act, /2 demandes/);
assert.match(lignes('jour', { ...B, sleep: null, ventes: 0, famille: 0 }, B, { sick: true, poids: null, attente: 0 })[0]!.act, /Guéris/); assert.equal(lignes('jour', { ...B, sleep: null }, B, { sick: false, poids: null, attente: 0 })[0]!.sens, null);
assert.equal(parseBord('où j\'en suis ?'), 'semaine'); assert.equal(parseBord('Mon tableau de bord du mois'), 'mois'); for (const t of ['où j\'en suis de mes objectifs', 'où j\'en suis dans liberté', 'le tableau de bord de la voiture est allumé et je sais pas quoi faire du tout aide moi']) assert.equal(parseBord(t), null, t);
console.log('✅ bord'); process.exit(0);
