// 31/12 Kouider : « il demande une voiture pour 18h, c'est logiquement une location, il ne doit pas poser la question »
import assert from 'node:assert/strict';
import { dateState, notRental, rentalAsked, unclearNeed } from '../integrations/client-signals.js';
import { pushText, refusedProtest } from '../integrations/whatsapp-web.js';
import { topicsOf } from '../integrations/fik-services.js';
for (const t of ["J'ai besoin d'une voiture pour 18h", 'Il me faut une voiture maintenant svp', "besoin d'une voiture tout de suite", 'une voiture pour mes vacances à Oran', 'Je cherche une voiture pour mon séjour',
  "j'arrive à l'aéroport samedi, je veux une voiture", 'une voiture pour quelques jours', 'une voiture pour 24h', 'une voiture pour cet été', "j'atterris vendredi, une voiture svp", 'je suis à pied il me faut une voiture',
  'Le Creta est à combien la journée ?', 'une voiture à 25 euros', 'I need a car now', "I'm interested in renting this vehicle: Jumpy 9 Places - 55 €/day", 'do you have a vehicle for next week', 'necesito un coche para esta tarde',
  'rani hab loto dorka', 'khasni tomobile lyoum', 'sayara lel kra', 'خاصني طوموبيل ضرك', 'أحتاج سيارة الليلة', "J'ai vu votre publicité, je veux louer une voiture", "peu importe la voiture, c'est pour vendredi", "n'importe quelle voiture pour 18h"]) {
  assert.equal(unclearNeed(t), null, t); assert.ok(rentalAsked(t), t); assert.ok(!notRental(t), t);
}
// pas clair : on demande toujours
for (const t of ['Je cherche une voiture', 'une voiture svp', "c'est au sujet d'une voiture à Oran", "j'ai besoin d'une voiture", 'je cherche une voiture neuve', "c'est combien une Golf 2024 livrée à Oran", 'je cherche une voiture à moins de 10000 euros']) assert.equal(unclearNeed(t), 'car', t);
// pas une location
for (const t of ['Je peux venir voir la voiture à vendre à 18h ?', 'je veux acheter une voiture maintenant', 'je veux importer une voiture pour cet été', "j'importe une voiture en mars", 'Je veux vendre ma voiture ce soir', 'je cherche un appartement pour ce soir', 'pack séjour voiture et appartement', 'On vend de la publicité pour votre agence'])
  assert.ok(!rentalAsked(t), t);
for (const t of ['Vous fermez à 18h ?', 'je vous rappelle ce soir', 'appelez moi à 18h']) assert.equal(unclearNeed(t), 'hello', t);
assert.ok(!topicsOf('peu importe la voiture').includes('import')); assert.ok(topicsOf("importation d'une Golf").includes('import'));
// départ et retour
for (const [t, w] of [['une voiture pour 18h', 'start'], ['une voiture pour 18h\nje rends le 6 janvier', 'full'], ['une voiture pour 18h\nle 6 janvier', 'full'], ['une voiture ce soir\nretour dimanche', 'full'], ["une voiture ce soir jusqu'au 8", 'full'],
  ['خاصني طوموبيل ضرك\nحتى 8 جانفي', 'full'], ['une voiture vendredi 8 janvier', 'start'], ['une voiture demain pour 48h', 'full'], ['une voiture demain à 18h', 'start'], ['I land on friday, need a car for a week', 'full'], ['une voiture vendredi pour quinze jours', 'full'], ['une voiture demain pour une dizaine de jours', 'full'], ['une voiture à deux portes', 'none'], ['je veux louer une voiture', 'none'], ['du 5 au 12 janvier', 'full'], ['une voiture pour lundi', 'start'], ['je rends la voiture à 18h', 'none']] as const) assert.equal(dateState(t), w, t);
assert.match(pushText(false, false, true), /âge du conducteur/); assert.doesNotMatch(pushText(false, 'end', true), /disponible|on a une/);
assert.match(refusedProtest('même avec une caution plus grande ?'), /assurance/); assert.equal(refusedProtest('ok merci'), '');
console.log('✅ location évidente'); process.exit(0);
