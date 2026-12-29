import test from 'node:test';
import assert from 'node:assert/strict';
import { plainVerdict, reviewId } from '../integrations/google-reviews.js';

test('avis Google : ce que le code refuse sans demander', () => {
  assert.equal(plainVerdict({ rating: 3, text: 'Voiture correcte mais longue attente' })?.v, 'hide');
  assert.equal(plainVerdict({ rating: 5, text: '' })?.v, 'hide');
  assert.equal(plainVerdict({ rating: 5, text: 'Super, appelez-moi au 0550 12 34 56' })?.v, 'hide');
  assert.equal(plainVerdict({ rating: 5, text: 'Très bien, voir www.autre-agence.com' })?.v, 'hide');
  assert.equal(plainVerdict({ rating: 5, text: 'Service au top, voiture propre du 5 au 12 août 2026.' }), null);
});
test('avis Google : un avis modifié est revérifié', () => {
  const a = { author_url: 'u1', rating: 5, text: 'Parfait' };
  assert.equal(reviewId(a), reviewId({ ...a, time: 9 }));
  assert.notEqual(reviewId(a), reviewId({ ...a, text: 'Finalement décevant' }));
});
