// npx tsx --env-file ../.env src/tests/stt-vocab.test.ts — nettoyage du lexique des vocaux (aucun réseau)
import assert from 'node:assert';
import { cleanWord, uniq, carWord } from '../integrations/stt-vocab.js';

assert.equal(cleanWord('Mercedes CLS — Mariage'), 'Mercedes CLS');
assert.equal(cleanWord('Amine (frère de Sofiane)'), 'Amine');
assert.equal(cleanWord('+213 555 12 34 56'), '');
assert.equal(cleanWord('a@b.fr'), '');
assert.equal(cleanWord('ok'), '');
assert.equal(cleanWord(null), '');
assert.equal(cleanWord('Es-Sénia'), 'Es-Sénia');
assert.equal(carWord('Dacia Duster'), 'Duster');
assert.equal(carWord('Clio 4 Diesel'), 'Clio 4');
assert.equal(carWord('Jumpy 9 Places'), 'Jumpy');
assert.equal(carWord('Fiat 500 X'), 'Fiat 500 X');
assert.deepEqual(uniq(['Duster', 'duster', 'Créta', 'Creta', 'Oran'], 10), ['Duster', 'Créta', 'Oran']);
assert.equal(uniq(['Un Deux', 'Trois', 'Quatre'], 2).length, 2);
console.log('✅ stt-vocab');
process.exit(0);
