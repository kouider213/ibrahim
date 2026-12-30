// Prix à la pièce réglable + relances qui comptent les jours : logique pure, aucune lecture réseau.
import assert from 'node:assert/strict';
import { parsePrix, prixAt, piecesFrom, tarifFor } from '../integrations/snus-prix.js';
import { dueSilence, isSearch, lateOptions, cleanQuery, shopSearch } from '../integrations/assidu.js';
import { parseMoneyCommand } from '../integrations/argent-direct.js';
import { snusPrice } from '../integrations/mon-argent.js';
const P = (t: string) => { const r = parsePrix(t); return r ? [r.normal, r.low] : null; };
assert.deepEqual(P('je vais passer le prix du snus entre 6 et 8'), [8, 6]); assert.deepEqual(P('je passe le snus à 8, 6 pour les fidèles'), [8, 6]);
assert.deepEqual(P('prix du snus : 7€'), [7, 5]); assert.deepEqual(P('augmente le snus à 7,5'), [7.5, 5]);
for (const t of ['hier j\'ai vendu 20 snus', 'snus 170', '3 pièces à 7', 'combien je vends le snus ?', 'le prix d\'achat du snus passe à 4', 'passe-moi le sel à 8', 'je passe chercher le snus à 18h30', 'prix du snus à 200']) assert.equal(P(t), null, t);
assert.equal(prixAt('2026-01-01').normal, 6); assert.equal(piecesFrom({ d: '2026-12-01', amount: 60 }), 10); assert.equal(piecesFrom({ d: '2026-12-01', amount: 60, qty: 12 }), 12);
assert.deepEqual(tarifFor(3, 7), { tarif: 'libre', total: 21 }); assert.deepEqual(tarifFor(3, 5), { tarif: 'cinq' }); assert.deepEqual(tarifFor(3, undefined, true), { tarif: 'lot' });
const seven = parseMoneyCommand('3 pièces à 7 €'); assert.equal(seven?.pieces?.total, 21); assert.equal(parseMoneyCommand('7 pièces')?.pieces?.tarif, 'normal'); assert.equal(parseMoneyCommand('10 pièces à 5')?.pieces?.tarif, 'cinq');
assert.equal(snusPrice(12, 'normal').amount, 72); assert.equal(snusPrice(11, 'lot').amount, 55); assert.equal(snusPrice(9, 'lot').amount, 54);
assert.equal(dueSilence(2, undefined, '2026-12-30'), false); assert.equal(dueSilence(3, undefined, '2026-12-30'), true); assert.equal(dueSilence(5, '2026-12-28', '2026-12-30'), false); assert.equal(dueSilence(7, '2026-12-26', '2026-12-30'), true); assert.equal(dueSilence(15, '2026-12-26', '2026-12-30'), false);
assert.ok(isSearch('Acheter cadeau') && isSearch('Cherche un lit') && !isSearch('Appeler le médecin')); assert.equal(lateOptions({ id: 'x', text: 'Cherche un lit' })[1]!.input['action'], 'aide'); assert.equal(lateOptions({ id: 'x', text: 'Appeler la banque' }).length, 4);
assert.equal(cleanQuery('cadeau pour Nadia bijou, nadia', ['Nadia']), 'cadeau pour bijou,');
assert.equal(shopSearch(' lit été '), 'https://www.amazon.com.be/s?language=fr_BE&k=lit+%C3%A9t%C3%A9');
console.log('✅ assidu'); process.exit(0);
