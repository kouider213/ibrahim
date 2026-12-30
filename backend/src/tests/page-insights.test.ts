// 30/12 : « En chiffres » + peau. Lancer : npx tsx --env-file=../.env src/tests/page-insights.test.ts (aucune écriture)
import assert from 'node:assert/strict';
import { carsIn, carFamily, countryOfPhone, leadsAfter, median, missingFor, tally, topicsOf, pubTopic } from '../integrations/page-insights.js';
import { foldKind } from '../integrations/forme-skin.js';
const fleet = ['Clio 5 Alpine', 'Clio 4 Diesel', 'Clio campus', 'Fiat 500 X', 'Dacia Duster', 'i10', 'Jumpy 9 Places'];
assert.deepEqual(carsIn('Salam, une clio svp', fleet), ['Clio']);           // une fois, pas trois
assert.deepEqual(carsIn('la 500x ou le duster ?', fleet), ['500', 'Duster']);
assert.deepEqual(carsIn('mon budget est 500 euros', fleet), []);            // un prix n'est pas une Fiat 500
assert.deepEqual(carsIn('bonjour', fleet), []);
assert.equal(carFamily('Renault Duster'), 'Duster');
assert.equal(countryOfPhone('+33 6 12 34 56 78'), 'France'); assert.equal(countryOfPhone('00213 661 00 00 00'), 'Algérie'); assert.equal(countryOfPhone('0612345678'), ''); assert.equal(countryOfPhone(null), '');
assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 10]), 2.5); assert.equal(median([]), 0);
assert.deepEqual(tally(['a', 'b', 'a', null, '']), [{ label: 'a', n: 2 }, { label: 'b', n: 1 }]);
const t = Date.parse('2026-12-01T19:30:00Z'), H = 3_600_000;
assert.equal(leadsAfter(new Date(t).toISOString(), [t - H, t + H, t + 47 * H, t + 49 * H], t + 100 * H), 2);
assert.equal(leadsAfter(new Date(t).toISOString(), [t + H], t + 10 * H), null);   // 48 h pas passées : on ne dit pas « 0 »
assert.deepEqual(missingFor('Bonjour, je voudrais louer'), ['ses dates', 'l’âge du conducteur', 'le type de voiture']);
assert.deepEqual(missingFor('du 12 au 20 janvier, j\'ai 40 ans', { car: true }), []);
assert.deepEqual(topicsOf('C’est combien sans caution ?'), ['Le prix', 'La caution']);
assert.equal(pubTopic('Tu peux importer cette voiture ?'), 'Importation'); assert.equal(pubTopic('Ton appartement à Oran est vide ?'), 'Gestion de biens'); assert.equal(pubTopic('Fiat 500X Oran Aéroport'), 'Location');
assert.equal(foldKind(8), 'peau'); assert.equal(foldKind(15), 'mixte'); assert.equal(foldKind(25), 'gras');
console.log('✅ page-insights'); process.exit(0);
