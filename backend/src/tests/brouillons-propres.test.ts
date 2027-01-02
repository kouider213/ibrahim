// 02/01/2027 : réponses prêtes sans trou, sans doublon, sans vieux texte ; jamais « on avait une Clio dispo » (npx tsx --env-file ../.env src/tests/brouillons-propres.test.ts)
import assert from 'node:assert/strict';
import { cleanDrafts } from '../integrations/whatsapp-web.js';
import { claimsAvailability } from '../integrations/no-dispo.js';
const now = Date.parse('2027-01-02T18:00:00Z'), d = (chat: string, draft: string, at: string) => ({ chat, preview: '', draft, at });
const r = cleanDrafts({
  a: d('+33 6 00 00 00 01', 'Salam, quel style de voiture ?', '2027-01-02T13:00:00Z'), b: d('WhatsApp +33 6 00 00 00 01', 'Un texte plus ancien', '2027-01-01T13:00:00Z'),
  c: d('+33 6 00 00 00 02', 'Nous avons vérifié : [résultat].', '2027-01-02T13:00:00Z'), e: d('Client', 'Très vieux', '2026-12-29T13:00:00Z'),
}, now);
assert.deepEqual(Object.values(r).map(x => x.draft), ['Salam, quel style de voiture ?']);
for (const t of ['Salam, on avait une Clio 4 diesel dispo pour aujourd\'hui samedi à 35 €/jour', 'à partir du 15/01 on a plus de choix', 'We still had a Clio available for your dates', 'Nous avions une Golf libre cette semaine', 'Tenemos un coche disponible', 'on a la Golf qui rentre samedi']) assert.ok(claimsAvailability(t), t);
for (const t of ['On vérifie la dispo et on revient vers vous', 'We\'ll check availability for you!', 'On avait noté vos dates, êtes-vous toujours intéressé ?', 'On a bien reçu votre message, on vérifie la disponibilité', 'For 14 days, the total is between 350 € and 770 € depending on the car, with no deposit', 'On a besoin de vos dates pour voir si une voiture est libre', 'We have noted your dates and we are checking availability', 'Nous avons noté vos dates, on regarde les disponibilités']) assert.ok(!claimsAvailability(t), t);
console.log('✅ brouillons propres'); process.exit(0);
