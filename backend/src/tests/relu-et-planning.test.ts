/** 01/01/2027 : « Oui » sur un texte réécrit dans le chat, et planning sport affiché sans attendre. Données inventées. npx tsx --env-file ../.env src/tests/relu-et-planning.test.ts */
import assert from 'node:assert/strict';
import { reluDansLeChat } from '../integrations/wa-relu.js';
import { planAge } from '../integrations/sport-coach.js';
import { routeOf } from '../notifications/digest.js';
const now = Date.parse('2030-05-05T10:10:00Z'), chat = '+000000000111', txt = "Salam,\n\nAprès vérification, c'est bon pour vos dates.\n\nQuel style de véhicule souhaitez-vous ?";
const shown = { role: 'assistant', created_at: '2030-05-05T10:05:00Z', content: "---\n**Message proposé pour +000 000 00 01 11 :**\n\n> « Salam,\n> \n> Après vérification, c’est bon pour vos dates.\n> \n> Quel style de véhicule souhaitez-vous ? »\n\n---\nJe l'envoie ?" };
const say = (content: string, created_at = '2030-05-05T10:06:00Z') => ({ role: 'user', content, created_at });
assert.equal(reluDansLeChat([shown, say('Oui')], chat, txt, now), true);
assert.equal(reluDansLeChat([shown, say('[Contexte : x]\nOui envoie')], chat, txt, now), true);
for (const [turns, c, t, n] of [
  [[shown, say('Non')], chat, txt, now], [[shown, say('Oui mais change le début')], chat, txt, now], [[shown, say('ok attends')], chat, txt, now], [[shown], chat, txt, now],   // pas de oui clair
  [[shown, say('Oui')], chat, txt.replace('style', 'type'), now], [[shown, say('Oui')], chat, 'Salam', now],                       // un mot changé / trop court
  [[shown, say('Oui')], '+000000999888', txt, now],                                                                               // autre client
  [[shown, say('Oui')], chat, txt, now + 30 * 60_000], [[shown, say('Oui'), { ...shown, content: 'Autre chose ?', created_at: '2030-05-05T10:07:00Z' }], chat, txt, now],   // trop vieux / on est passé à autre chose
] as const) assert.equal(reluDansLeChat([...turns], c, t, n), false);
const T = Date.parse('2030-05-05T12:00:00Z');
assert.equal(planAge(undefined, T), 'attendre'); assert.equal(planAge(T - 5 * 60_000, T), 'frais'); assert.equal(planAge(T - 2 * 3600_000, T), 'derriere'); assert.equal(planAge(T - 7 * 3600_000, T), 'attendre');
assert.equal(planAge(Date.parse('2030-05-04T21:50:00Z'), Date.parse('2030-05-04T22:40:00Z')), 'attendre');   // minuit passé à Bruxelles : le planning d'hier ne s'affiche jamais
assert.equal(routeOf('🪞 Le rapport du mois : qui tu es\n…'), 'digest'); assert.equal(routeOf('📅 TON VRAI REVENU — 12/2026'), 'digest'); assert.equal(routeOf('💬 Nouveau client'), 'now');
console.log('✅ relu-et-planning'); process.exit(0);
