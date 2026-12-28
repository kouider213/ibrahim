/** 28/12 : deux repas différents aux calories proches ne sont plus confondus. npx tsx src/tests/repas-double.test.ts */
import assert from 'node:assert/strict';
import { sameFood } from '../integrations/forme-food.js';
const pizza = { note: 'une pizza au thon et 2 beignets', title: 'Pizza thon et beignets', items: [{ name: 'Pizza au thon' }, { name: 'Beignets' }] };
assert.equal(sameFood('au petit déjeuner des crêpes au miel avec une banane et un bol de lait', pizza), false);
assert.equal(sameFood('pizza thon, deux beignets', pizza), true);
assert.equal(sameFood('250 g de skyr', { note: 'skyr 250g', title: 'Skyr nature', items: [{ name: 'Skyr nature' }] }), true);
assert.equal(sameFood('un café au lait', { title: 'Deux œufs', items: [{ name: 'Œufs' }] }), false);
console.log('✅ repas-double'); process.exit(0);
