// 25/12 (tâche a8efp) : l'auto-critique ne prend plus « je suis encore … » pour un reproche et exige une vraie phrase de Kouider
import assert from 'node:assert/strict';
import { isReproach, quotedByKouider } from '../integrations/guardian-ops.js';

for (const t of ['Annule la séance de demain je suis encore au travail', 'Annule demain car je suis pas encore rentré', 'Annule tout ça, je suis encore au travail',
  'J\'ai oublié mon badge', 'Il reste encore du temps ?', 'Oui fais ça']) assert.ok(!isReproach(t), t);
for (const t of ['Tu me proposes encore la même chose', 'C\'est encore faux', 'Encore une fois tu te trompes', 'Tu as oublié mon rendez-vous', 'T\'as encore oublié',
  'Non pas ça', 'Ça marche pas', 'Je t\'ai dit demain', 'Pourquoi tu m\'appelles']) assert.ok(isReproach(t), t);

const owns = ['Non, c’est pas ça. Je t’ai dit demain !', 'لا ماشي هكا'];
assert.ok(quotedByKouider('je t\'ai dit demain', owns));
assert.ok(quotedByKouider('ماشي هكا', owns));
for (const q of ['le message est confus pour le client', '', undefined, 'c']) assert.ok(!quotedByKouider(q, owns), String(q));
console.log('✅ auto-critique');
process.exit(0);
