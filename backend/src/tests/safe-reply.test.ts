/** 28/12 : réponses écrites par le code quand aucun cerveau ne répond. npx tsx src/tests/safe-reply.test.ts */
import assert from 'node:assert/strict';
import { darijaModel, safeReply } from '../integrations/safe-reply.js';
import { claimsAvailability } from '../integrations/no-dispo.js';
import { fixSalam } from '../integrations/human-style.js';
import { FORBIDDEN } from '../integrations/night-guard.js';
const cases: Array<[Parameters<typeof safeReply>[0], RegExp]> = [
  [{ message: 'Bonjour, vous faites l\'importation ?' }, /ici FIK[\s\S]*importation[\s\S]*modèle en tête/],
  [{ message: 'Je veux ramener une Golf 2024 de France, budget 18000 €', already: true }, /^Oui, on s'occupe[\s\S]*revient vers vous/],
  [{ message: 'Bonjour, je cherche un appartement à louer' }, /logement[\s\S]*quartier/],
  [{ message: 'Bonjour, je voudrais louer une voiture' }, /dates[\s\S]*âge/],
  [{ message: 'Bonjour, une voiture du 5 au 12 février' }, /Quel est l'âge/],
  [{ message: 'Bonjour, une voiture du 5 au 12 février', brief: { phase: 'ancien', age: 41 } }, /on revient vers vous/],
  [{ message: 'Le voyant moteur est allumé', brief: { phase: 'pendant', age: 41 }, already: true }, /photo/],
  [{ message: 'J\'ai eu un accident avec la voiture' }, /en sécurité/],
  [{ message: 'Hello, do you import cars from Germany?' }, /^Hello[\s\S]*importing/],
  [{ message: 'Salam, t9ado tjibouli tomobil men França ?' }, /Wah, nedjmou njiboulek loto[\s\S]*modèle/],
  [{ message: 'السلام عليكم، حاب نكري دار في وهران' }, /[؀-ۿ]/],
  [{ message: 'Salam, vous faites l\'importation ?' }, /^Oualikoum salam, ici FIK/],
  [{ message: 'Bonjour, il faut une caution ?' }, /caution/i],
];
for (const [i, re] of cases) {
  const r = safeReply(i); console.log(`« ${i.message} »\n${r}\n`);
  assert.match(r, re); assert.equal(claimsAvailability(r), false, r); assert.equal(FORBIDDEN.test(r), false, r);
  assert.doesNotMatch(r, /undefined|assistant|robot/i);
}
assert.match(darijaModel('Salam, t9ado tjibouli tomobil men França ?'), /njiboulek/); assert.equal(darijaModel('Bonjour, importation ?'), '');
assert.equal(fixSalam('Oualikoum salam Yanis, wah.', '3andkom dar lel kra ?'), 'Salam Yanis, wah.');
assert.equal(fixSalam('Oualikoum salam, oui.', 'Je veux une voiture'), 'Bonjour, oui.'); assert.equal(fixSalam('Oualikoum salam, oui.', 'Salam, une voiture ?'), 'Oualikoum salam, oui.');
assert.equal(fixSalam('Waalikoum salam, oui.', 'Je veux une voiture'), 'Bonjour, oui.'); assert.equal(fixSalam('Bonjour, oui.', 'x'), 'Bonjour, oui.');
console.log('✅ safe-reply'); process.exit(0);
