// 18/12 : la journée du widget (ruban + ce qui vient). Lancer : npx tsx --env-file=../.env src/tests/home-day.test.ts
import assert from 'node:assert/strict';
import { buildDay, eventLabel, skyIcon, tomorrowLine, workStart, type DayInput } from '../integrations/home-day.js';
import { localTs } from '../integrations/morning-routine.js';

const date = '2026-12-18', at = (h: string) => localTs(date, h);
const base: DayInput = { date, now: at('14:30'), work: { s: '12:00', e: '20:00' }, sport: null, events: [], points: [], wake: localTs('2026-12-19', '05:00'), prayers: { Fajr: '06:39', Asr: '14:22', Maghreb: '16:38' } };
const labels = (o: Partial<DayInput>) => buildDay({ ...base, ...o }).next.map(x => `${x.hhmm} ${x.label}`);

assert.deepEqual(labels({}), ['20:00 Fin du travail', '05:00 Réveil']);
assert.deepEqual(labels({ now: at('09:00') }), ['12:00 Travail', '20:00 Fin du travail', '05:00 Réveil']);
assert.deepEqual(labels({ now: at('06:30'), sport: { s: '06:00', e: '07:30' } })[0], '07:30 Fin de séance');
assert.deepEqual(labels({ work: null, wake: null }), []);                                                   // congé : rien d'inventé
assert.equal(labels({ points: [{ time: '18:05', label: 'Client arrive', kind: 'client' }] })[0], '18:05 Client arrive');
assert.equal(labels({ events: [{ s: at('15:00'), e: at('16:00'), label: 'Garage' }] })[0], '15:00 Garage');
assert.equal(buildDay({ ...base, events: [{ s: at('00:00') - 86_400_000, e: at('18:00'), label: 'Location' }] }).blocks.length, 1);   // location de plusieurs jours : jamais un bloc
assert.equal(buildDay(base).prayers.length, 3);
assert.equal(workStart('10:00 Agence FIK, 12:00 travail'), '12:00');
assert.equal(workStart('06:30 ouverture du magasin (Jette)'), '06:30');
assert.equal(workStart('09:35 petit-déj en famille (jour de congé)'), null);
// Écran d'accueil = vu par d'autres : rien de privé
for (const s of ['🕊️ Liberté — étape', 'Santé : complément', '🎯 Objectif perso', '🚗 Client — Clio', '🏋️ HAUT C · PECS', '🇧🇪 Belgique', '']) assert.equal(eventLabel(s), null, s);
for (const s of ['Médecin', '🩺 Dr Martin', 'Santé : prise de sang']) assert.equal(eventLabel(s), 'Rendez-vous', s);
assert.equal(eventLabel('📞 Garage Renault — devis'), 'Garage Renault');
assert.equal(skyIcon(61, false), 'cloud.rain.fill'); assert.equal(skyIcon(0, true), 'moon.stars.fill');
// Heure de départ : avant le travail, et jamais une fois passée
assert.deepEqual(labels({ now: at('09:00'), leave: { at: at('11:35'), to: 'le travail' } }).slice(0, 2), ['11:35 Pars · le travail', '12:00 Travail']);
assert.ok(!labels({ leave: { at: at('11:35'), to: 'le travail' } }).some(x => /Pars/.test(x)));
assert.equal(tomorrowLine({ wake: '05:00', sport: '06:00', work: '12:00', events: [{ h: '10:30', label: 'Garage' }] }), 'réveil 05h00 · séance 06h00 · Garage 10h30 · travail 12h00');
assert.equal(tomorrowLine({ wake: null, sport: null, work: null, events: [] }), '');
console.log('✅ home-day');
process.exit(0);
