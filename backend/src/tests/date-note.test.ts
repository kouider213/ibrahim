// 20/12 : « du 15 au 20 » = la prochaine période, calculée par le code ; jamais une date passée pour une dispo
import assert from 'node:assert/strict';
import { nextRange, pastRange, dateNote } from '../integrations/date-note.js';
const nov = new Date('2026-11-05T09:00:00Z'), dec = new Date('2026-12-20T00:30:00+01:00');
const T: Array<[string, Date, string | null]> = [
  ['la fiat 500x elle est dispo du 15 au 20 ?', nov, '2026-11-15>2026-11-20'],
  ['un client veut la i10 du 9 au 14, elle est libre ?', nov, '2026-11-09>2026-11-14'],
  ['la jumpy est libre du 22 au 26 décembre ?', nov, '2026-12-22>2026-12-26'],
  ['quelles voitures sont libres du 2 au 7 janvier ?', nov, '2027-01-02>2027-01-07'],
  ['dispo du 15 au 20 ?', dec, '2026-12-15>2026-12-20'],        // dernier jour = aujourd'hui : encore en cours
  ['dispo du 10 au 15 ?', dec, '2027-01-10>2027-01-15'],
  ['libre du 28 au 3 ?', dec, '2026-12-28>2027-01-03'],
  ['libre du 28 au 3 janvier ?', dec, '2026-12-28>2027-01-03'],
  ['libre du 28 décembre au 3 janvier ?', dec, '2026-12-28>2027-01-03'],
  ['dispo du 5 au 12 juillet', dec, '2027-07-05>2027-07-12'], ['dispo du 5 au 12 juin', dec, '2027-06-05>2027-06-12'],
  ['dispo du 29 au 31 ?', new Date('2027-02-03T12:00:00Z'), '2027-03-29>2027-03-31'],
  ['dispo du 1er août au 10 août ?', dec, '2027-08-01>2027-08-10'], ['dispo du 5 au 9 mars', dec, '2027-03-05>2027-03-09'], ['dispo du 5 au 9 mai', dec, '2027-05-05>2027-05-09'],
  ["combien j'ai gagné du 1 au 15 ?", dec, null], ['dispo demain ?', dec, null], ['elle est libre du 18/12 au 22/12 ?', dec, null], ['dispo du 45 au 50', dec, null],
];
for (const [q, now, want] of T) { const r = nextRange(q, now); assert.equal(r && `${r.from}>${r.to}`, want, q); }
assert.match(dateNote('salut', dec), /dimanche 20 décembre 2026 \(2026-12-20\)\.\]/);
assert.match(pastRange('2026-01-09', '2026-01-14', nov)!, /^❌ Dates passées/);
assert.equal(pastRange('2026-11-01', '2026-11-05', nov), null);
assert.equal(pastRange('2027-01-02', '2027-01-07', nov), null);
assert.equal(pastRange('demain', undefined, nov), null);
console.log(`✅ date-note OK (${T.length + 5} contrôles)`);
