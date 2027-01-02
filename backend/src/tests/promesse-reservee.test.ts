// 02/01/2027 : « à demain », « c'est réservé », « on vous la garde » à un client sans acompte (npx tsx --env-file ../.env src/tests/promesse-reservee.test.ts)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { claimsBooked, checkingText, fullText, stillChecking, withoutDispo } from '../integrations/no-dispo.js';
import { answerQuestions } from '../integrations/client-answers.js';
import { stepText, type Resa, type Step } from '../integrations/resa-suivi.js';

const BAD = ['Parfait, à demain inchallah !', "Salam, c'est bon pour vous, à demain à l'aéroport inchAllah", 'Votre voiture est réservée, on vous attend dimanche', "C'est confirmé pour le 12 janvier 👍",
  "On vous la garde jusqu'à demain", 'La Clio est à vous du 12 au 19', 'Votre réservation est confirmée', "C'est noté, la voiture vous attendra à l'aéroport", 'See you tomorrow at the airport!', 'Your car is booked',
  'Your booking is confirmed.', "Saha, ghodwa nchallah f l'aéroport", 'La tomobile rahi m7ajouza lik', 'السيارة محجوزة لك', 'Su coche está reservado', 'On vous a réservé le Duster', 'Pas de souci merci beaucoup à demain inchallah', "We'll hold the car for you", 'Nous vous attendons à l’aéroport'];
const OK = ["La voiture sera réservée à votre nom dès réception de l'acompte", "Une fois l'acompte reçu, votre réservation est confirmée", 'Bonne route, à bientôt !', 'On vérifie et on vous confirme', 'Réservez sur fikconciergerie.com',
  "Le véhicule n'est pas encore bloqué", 'Votre réservation est confirmée pour quelles dates ?', 'Nous serons à l’aéroport pour la remise des clés', 'Merci pour votre message 👍 On regarde votre demande et on revient vers vous très vite.',
  'Votre demande est bien enregistrée', "Nous attendons vos dates et l'âge du conducteur", 'Le prix est de 35 € par jour, assurance incluse', 'Just let us know your exact dates in April whenever you have them so we can check availability.', 'Vous pouvez la rendre demain à 10 h', 'السيارة مازال ماشي محجوزة', 'Nous répondons jusqu’à demain midi',
  'La caution est bloquée ? Non, aucune caution chez nous.', 'Votre permis est valide', 'La livraison à l’aéroport est gratuite'];
for (const t of BAD) assert.ok(claimsBooked(t), `passe encore : ${t}`);
for (const t of OK) assert.ok(!claimsBooked(t), `bloqué à tort : ${t}`);
// Nos propres textes ne se bloquent pas
for (const l of ['fr', 'en', 'es', 'arabe', 'darija_ar', 'darija_latin'] as const) {
  for (const t of [checkingText(l), fullText(l), stillChecking(l)]) assert.ok(!claimsBooked(t), t);
  for (const q of ['Vous me confirmez que c\'est réservé ?', 'et si j\'annule ?', 'vous prenez une caution ?', 'je peux payer comment ?', 'comment ça se passe à l\'aéroport ?']) for (const x of answerQuestions(q, l).lines) assert.ok(!claimsBooked(x), x);
}
const b = { id: 'x', car_id: null, client_name: 'Ali Test', client_phone: null, start_date: '2027-04-19', end_date: '2027-04-29', status: 'CONFIRMED', final_price: 550, paid_amount: 0, client_price_per_day: 55, notes: null, created_at: '2027-01-02', cars: { name: 'Berlingo' } } as Resa;
for (const l of ['fr', 'en', 'es', 'ar']) for (const s of ['acompte1', 'acompte2', 'acompte3'] as Step[]) assert.ok(!claimsBooked(stepText({ ...b, client_lang: l }, s, 3)), stepText({ ...b, client_lang: l }, s, 3));
// On enlève la promesse, on garde le reste
const r = withoutDispo("Bonjour, le tarif est de 35 € par jour avec l'assurance incluse. C'est réservé pour vous, à demain !", 'Je veux une voiture du 12 au 19 janvier, 41 ans');
assert.ok(/35 €/.test(r) && !claimsBooked(r), r);
// Aucun canal ne garde l'ancien contrôle « dispo » seul
for (const f of ['whatsapp-web', 'tiktok-web', 'inbox', 'relance-clients']) { const s = readFileSync(`src/integrations/${f}.ts`, "utf8"); assert.ok(!/claimsAvailability\([^)]*\) && !\(await/.test(s), `${f} : contrôle partiel`); assert.ok(/overPromises\(/.test(s), f); }
console.log('✅ promesse de réservation'); process.exit(0);
