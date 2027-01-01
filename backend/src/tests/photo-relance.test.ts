/** 01/01/2027 : photo lue pour un cerveau sans yeux, relance client sans dispo promise. npx tsx --env-file ../.env src/tests/photo-relance.test.ts */
import assert from 'node:assert/strict';
import { readingNote } from '../integrations/photo-memory.js';
import { safeRelance } from '../integrations/relance-clients.js';
assert.equal(readingNote(null), null); assert.equal(readingNote({ kind: 'autre', desc: ' ', text: '' }), null);
const n = readingNote({ kind: 'capture', desc: 'Un e-mail', text: 'Can I add you?' })!;
assert.match(n, /capture[\s\S]*Un e-mail[\s\S]*Can I add you\?/);
void (async () => {
const fr = 'Bonjour je cherche une voiture pour ce week-end';
const bad = 'Salam, on a bien la Clio 4 diesel qui rentre samedi à 35 €/jour, ça vous va ?';
assert.match(await safeRelance('Test', bad, fr, false), /toujours une voiture à Oran \?[\s\S]*on vérifie/);
assert.equal(await safeRelance('Test', bad, fr, true), bad);   // confirmé par Kouider
const ok = 'Salam, vous avez vos dates ? On vérifie pour vous.';
assert.equal(await safeRelance('Test', ok, fr, false), ok);
console.log('photo-relance OK'); process.exit(0);
})();
