import assert from 'node:assert/strict';
import { rentalAsked, unclearNeed } from '../integrations/client-signals.js';
import { askNeed, firstContactText, previewMissing, rentText } from '../integrations/whatsapp-web.js';
import { HELP, testCommand } from '../integrations/client-test.js';
// 29/12 Kouider : « quand un nouveau client arrive, il ne doit pas proposer directement la location »
for (const t of ['Bonjour', 'Salam', 'Bonsoir, je vous contacte depuis votre site']) assert.equal(unclearNeed(t), 'hello', t);
for (const t of ['Je cherche une voiture', 'Bonjour je veux une voiture svp', 'Je cherche une Clio, une voiture propre']) assert.equal(unclearNeed(t), 'car', t);
for (const t of ["C'est combien ?", 'Vos prix svp']) assert.equal(unclearNeed(t), 'price', t);
for (const t of ["C'est pour louer", 'la location', 'je veux réserver', 'bghit nekri', 'I want to rent', 'du 5 au 12 janvier']) { assert.equal(unclearNeed(t), 'rent', t); assert.ok(!rentalAsked(t), t); }   // 29/12 : une voiture, un appartement, autre ?
for (const t of ["C'est pour louer\nune voiture", 'Je veux louer une voiture', 'une voiture du 5 au 12 janvier', 'I want to rent a car', 'nekri tomobile', 'bghit nekri loto', 'une Clio dispo ?', "j'ai 41 ans", 'une voiture pour 10 jours', 'نكري لوطو', 'quiero alquilar un coche', 'une voiture à réserver', 'location Clio']) { assert.ok(rentalAsked(t), t); assert.equal(unclearNeed(t), null, t); }
for (const t of ['Je veux importer une Golf', 'je veux vendre ma voiture', 'je cherche un appartement à louer', "C'est pour louer\nun appartement", 'louer une villa', 'acheter une voiture', 'je rentre définitivement, CCR']) { assert.ok(!rentalAsked(t), t); assert.equal(unclearNeed(t), null, t); }
for (const r of [false, true, 'en', 'es', 'dz'] as const) for (const a of ['hello', 'rent', 'car', 'price'] as const) {
  const t = firstContactText(r as never, true, true, false, a); assert.ok(t.includes(askNeed(r as never, a))); assert.doesNotMatch(t, /\bdates\b|âge|\bage\b|fechas/i, t);
}
assert.equal(firstContactText(false, true, true, false, 'hello'), 'Bonjour, ici FIK Conciergerie 👋\nComment on peut vous aider ?');
assert.match(rentText(false, true, true), /dates.*âge/);
// message signalé mais pas encore affiché
const shown = [{ text: '#0' }, { text: "J'ai tout oublié." }];
assert.ok(previewMissing('Je cherche une voiture', shown)); assert.ok(previewMissing('\u200eJe cherche une voiture', shown));
assert.ok(!previewMissing('Je cherche une voiture', [...shown, { text: 'Je cherche  une voiture' }]));
assert.ok(previewMissing("c'est pour louer", [{ me: true, text: "C'est pour louer, acheter ou importer une voiture ?" }]));   // la même phrase chez nous ne compte pas
for (const p of ['📷 Photo', 'Photo', '🎤 0:12', '0:12', 'écrit…', "en train d'écrire…", 'Ali écrit…', 'A réagi 👍 à « ok »', 'Appel vocal manqué', '👍', '', 'Audio', 'permis.pdf']) assert.ok(!previewMissing(p, shown), p);
for (const p of ['Combien ?', 'Bonjour vous avez des voitures', "j'écris depuis Lille", '45 ans', '#aide', '¿Hola?', 'Imaginez une voiture', 'Contactez-moi svp', 'Vous avez quoi comme voitures ?', 'Appelez-moi', 'photographe']) assert.ok(previewMissing(p, shown), p);
// « # » en trop = message normal
void (async () => {
  assert.match(HELP, /sans #/);
  const t = await testCommand('#je cherche une voiture', 'x'); assert.deepEqual(t, { run: { text: ['je cherche une voiture'] }, plain: true });
  console.log('✅ accueil client'); process.exit(0);
})();
