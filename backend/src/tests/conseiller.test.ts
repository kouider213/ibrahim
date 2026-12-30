// Le conseiller ne parle que sur des chiffres comptés : logique pure, données inventées.
import assert from 'node:assert/strict';
import { conseils, countCities, type Seen } from '../integrations/conseiller.js';
const base: Seen = { week: 30, usual: 32, sent: 3, asks: 40, young: 1, ages: [], cities: [], services: [], silent: 5, noPubDays: 1, minAge: 35 };
assert.deepEqual(conseils(base), [], 'rien de solide = silence');
assert.equal(conseils({ ...base, young: 7, ages: [21, 30, 28, 33, 50] })[0]!.id, 'jeunes'); assert.match(conseils({ ...base, young: 7, ages: [21, 30, 28, 33, 50] })[0]!.proof, /de 21 à 33 ans/);
assert.equal(conseils({ ...base, week: 12 })[0]!.id, 'visites'); assert.deepEqual(conseils({ ...base, week: null }), []); assert.deepEqual(conseils({ ...base, week: 3, usual: 8 }), [], 'trop peu de monde pour conclure');
assert.deepEqual(conseils({ ...base, cities: [{ city: 'Alger', n: 2 }] }), []); assert.equal(conseils({ ...base, cities: [{ city: 'Alger', n: 4 }] })[0]!.id, 'ville-alger');
assert.equal(conseils({ ...base, silent: 25 })[0]!.id, 'silence');
assert.deepEqual(countCities(['je viens à alger puis Oran', 'ALGER svp', 'en algérie', 'voiture à Béjaia'], ['Oran', 'Alger', 'Béjaïa', 'Mila']), [{ city: 'Alger', n: 2 }, { city: 'Béjaïa', n: 1 }]);
console.log('✅ conseiller'); process.exit(0);
