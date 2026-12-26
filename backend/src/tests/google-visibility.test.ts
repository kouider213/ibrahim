// 26/12 : place sur Google et conseils. Lancer : npx tsx --env-file=../.env --test src/tests/google-visibility.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeQueries, place, visibilityTips } from '../integrations/google-visibility.js';

const row = (key: string, impressions: number, position: number, clicks = 0) => ({ key, impressions, position, clicks });
const site = { visitors: 120, google: 40, car: 30, contact: 12, sent: 3 };

test('places : ancienne place retrouvée, nouvelle recherche = null, tri par affichages', () => {
  const l = mergeQueries([row('suv oran', 10, 6), row('location voiture oran', 50, 9)], [row('suv oran', 4, 12)]);
  assert.deepEqual(l.map(x => [x.q, x.before]), [['location voiture oran', null], ['suv oran', 12]]);
  assert.equal(place(1.2), '1re place'); assert.equal(place(8.6), '9e place'); assert.equal(place(0), '1re place');
});
test('conseils : proche du haut poussé, notre propre nom ignoré, recul signalé', () => {
  const tips = visibilityTips(mergeQueries([row('location voiture oran', 50, 9), row('fik conciergerie', 80, 5), row('9 places oran', 12, 14)], [row('9 places oran', 9, 8)]), null, site);
  assert.ok(tips.some(t => t.title.includes('location voiture oran')));
  assert.ok(!tips.some(t => /fik/i.test(t.title)));
  assert.ok(tips.some(t => t.level === 'warn' && t.title.includes('9 places oran') && t.text.includes('De 8e place à 14e place')));
});
test('peu de visiteurs : on le dit, sans conclure que le site bloque', () => {
  const tips = visibilityTips([], null, { visitors: 5, google: 0, car: 1, contact: 0, sent: 0 });
  assert.equal(tips.length, 1); assert.match(tips[0]!.title, /peu de visiteurs/);
  assert.equal(visibilityTips([], { clicks: 20, seen: 300, pos: 5 }, site)[0]!.level, 'ok');
});
test('dates lisibles dans les demandes', async () => {
  const { periodFr } = await import('../integrations/period-fr.js');
  assert.equal(periodFr('2027-01-11', '2027-01-22'), '11 → 22 janv. 2027');
  assert.equal(periodFr('2026-12-28', '2027-01-04'), '28 déc. 2026 → 4 janv. 2027');
  assert.equal(periodFr('', ''), '');
});
