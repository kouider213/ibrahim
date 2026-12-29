// 29/12 : il parle à Kouider comme un humain, et sait qu'il écrit sur Telegram. npx tsx src/tests/ton-kouider.test.ts
import assert from 'node:assert/strict';
import { mealSaid, plainTalk } from '../integrations/human-style.js';
for (let i = 0; i < 3; i++) { const m = mealSaid({ title: '2 bonbons', kcal: 55, p: 1 }, 1345, i * 1000); assert.match(m, /2 bonbons, 55 kcal et 1 g de protéines\. Il te reste 1345 kcal/); assert.doesNotMatch(m, /FORME|Telegram|—/); }
assert.match(mealSaid({ title: 'x', kcal: 900, p: 3 }, -120, 0), /dépasses de 120 kcal/); assert.match(mealSaid({ title: 'x', kcal: 9, p: 3 }, 90, 0), /ne te reste que 90/);
assert.equal(plainTalk('Il te reste **1063 kcal** pour **finir**.'), 'Il te reste 1063 kcal pour finir.');
const long = `**Titre**\n- a\n- b`; assert.equal(plainTalk(long), long);
assert.equal(plainTalk('« **brouillon** »'), '« brouillon »');
console.log('OK ton-kouider'); process.exit(0);
