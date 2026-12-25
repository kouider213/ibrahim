// 25/12 : le widget suit l'agenda du jour ; malade = pas de déficit. Lancer : npx tsx --env-file=../.env src/tests/journee-reelle.test.ts
import assert from 'node:assert/strict';
import { workFromEvents } from '../integrations/kouider-dossier.js';
import { sickIn } from '../integrations/sport-coach.js';
import { ROUTINE } from '../integrations/wow.js';

const ev = (summary: string, s: string, e: string) => ({ summary, start: { dateTime: `${s}:00+01:00` }, end: { dateTime: `${e}:00+01:00` } });
const w = workFromEvents([
  ev('✈️ Belgique — travail', '2026-12-25T10:00', '2026-12-25T15:00'), ev('🏢 Agence FIK — business Algérie', '2026-12-25T15:30', '2026-12-25T16:30'),
  ev('✈️ Belgique — travail', '2026-12-26T12:00', '2026-12-26T20:00'), ev('🍽️ Manger avant le travail', '2026-12-26T11:00', '2026-12-26T11:40'),
]);
assert.deepEqual(w, { '2026-12-25': { s: '10:00', e: '15:00' }, '2026-12-26': { s: '12:00', e: '20:00' } });
assert.deepEqual(workFromEvents([{ summary: '✈️ Belgique — travail' }]), {});
const skips = { '2026-03-10': 'malade / douleur', '2026-03-13': 'repos' };
assert.deepEqual(['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13'].map(d => sickIn(skips, d)), [true, true, true, false, false]);
for (const s of ['🏠 Maison — temps famille', '✈️ Belgique — travail', '🏢 Agence FIK']) assert.ok(ROUTINE.test(s), s);
for (const s of ['✈️ Vol Bruxelles', '📞 Garage — devis']) assert.ok(!ROUTINE.test(s), s);
console.log('✅ journee-reelle');
process.exit(0);
