import assert from 'node:assert/strict';
import { nextRamadan, sunset, pickStart, askText, PLACES } from '../integrations/ramadan.js';
import { isRamadan } from '../integrations/supp-reminder.js';
import type { AgendaEvent } from '../integrations/google-calendar.js';
const B = 'Europe/Brussels', h = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const r = nextRamadan('2026-12-30'); assert.deepEqual(nextRamadan('2027-02-20'), r);
assert.equal(r.start, '2027-02-08'); assert.equal(r.end, '2027-03-08'); assert.ok(!isRamadan('2027-03-09'));
assert.ok(nextRamadan('2027-03-20').start > '2028-01-01');
// couchers de soleil connus, à 3 min près
const near = (d: string, p: { lat: number; lng: number }, tz: string, t: string) => { const [a, b] = t.split(':').map(Number); assert.ok(Math.abs(sunset(d, p, tz) - (a! * 60 + b!)) <= 3, `${d} ${h(sunset(d, p, tz))} ≠ ${t}`); };
near('2026-06-21', PLACES.bxl, B, '22:00'); near('2026-12-21', PLACES.bxl, B, '16:39'); near('2027-03-20', { lat: 0, lng: 0 }, 'UTC', '18:11');
const D = '2027-02-09', ev = (s: string, a: string, b: string, x: object = {}): AgendaEvent => ({ id: s, summary: s, start: { dateTime: `${D}T${a}:00+01:00` }, end: { dateTime: `${D}T${b}:00+01:00` }, ...x }) as AgendaEvent;
const base = [ev('🚗 Trajet → salle de Wemmel', '05:30', '06:00'), ev('🏋️ DOS — salle de Wemmel', '06:00', '07:30'), ev('🚗 Retour maison', '07:30', '07:55'), ev('🚿 Douche', '08:00', '08:20'), ev('Travail', '12:00', '18:00')];
const i = 17 * 60 + 48;
assert.deepEqual(pickStart(D, i, base), { start: '19:45' });
assert.deepEqual(pickStart(D, i, [...base, ev('Dîner chez Karim', '19:30', '20:30')]), { start: '21:00' });      // 30 min de route après le RDV
assert.equal(pickStart(D, i, [...base, ev('RDV client', '20:45', '21:15')]).start, null);      // moins de 45 min avant, trop tard après
const full = pickStart(D, i, [...base, ev('Travail tard', '18:00', '23:00')]); assert.ok(full.start === null && /Travail tard/.test(full.why));
assert.deepEqual(pickStart(D, i, [...base, ev('Note', '19:00', '23:00', { transparency: 'transparent' })]), { start: '19:45' });
const t = askText({ start: r.start, now: false, example: { iftar: '17:48', start: '19:45' } }); assert.ok(/lundi 8 février/.test(t) && /17 h 48/.test(t));
console.log(['2027-02-08', '2027-02-23', '2027-03-08'].map(d => `${d} ftour ${h(sunset(d, PLACES.bxl, B))}`).join(' | ')); console.log('✅ ramadan'); process.exit(0);
