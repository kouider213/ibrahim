import assert from 'node:assert/strict';
import { momentsOf, reminderText, reminderButtons, isRamadan, workLeave } from '../integrations/supp-reminder.js';
import type { DayPlan } from '../integrations/morning-routine.js';
const h = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const S = (next: string): DayPlan => ({ kind: 'sport', wake: '05:00', leave: '05:30', sport: ['06:00', '07:30'], next });
const fri = S('10:00 Agence FIK, 12:00 travail'), mon = S('09:35 petit-déj en famille (jour de congé)');
const list = (...a: Parameters<typeof momentsOf>) => momentsOf(...a).map(m => `${m.why} ${h(m.at)}`).join(', ');
assert.equal(list(fri, '06:00'), 'salle 05:10, travail 11:20');
assert.equal(list(fri, null), 'travail 11:20');                       // séance annulée
assert.equal(list(fri, '17:00'), 'salle 16:10');       // séance déplacée l'après-midi
assert.equal(list(mon, '06:00'), 'salle 05:10, matin 09:35');
assert.equal(list({ kind: 'work', leave: '06:15', next: '06:30 ouverture du magasin (Jette)' }, null), 'travail 05:55');
assert.equal(list({ kind: 'none', leave: '05:30', sport: ['06:00', '07:30'], next: '09:35 petit-déj en famille, 10:00 travail' }, null), 'travail 09:20');
assert.equal(list({ kind: 'none', next: 'jour de congé' }, null), 'matin 09:35');
assert.equal(list(fri, null, { away: true }), 'matin 09:35');
assert.equal(list(fri, '06:00', { ramadan: true }), 'ftour 19:00');
assert.equal(workLeave({ kind: 'none', next: '10:00 travail en congé' }), null);
assert.ok(isRamadan('2027-02-20') && !isRamadan('2026-12-19') && !isRamadan('2027-03-15'));
const n = { creatine: 'ta créatine (3 g)', whey: 'ta protéine (1 dose)' };
assert.equal(reminderText(momentsOf(fri, '06:00')[0]!, n), '🥤 Avant la salle (départ 5 h 30) : prends ta créatine (3 g) + ta protéine (1 dose).');
assert.equal(reminderButtons(n).length, 4); assert.equal(reminderButtons({ whey: 'x' }).length, 2);
assert.ok(reminderButtons(n).every(b => /^dz:[a-z0-9]{1,16}:[1-5]$/.test(b.data)));
console.log('✅ supp-reminder'); process.exit(0);
