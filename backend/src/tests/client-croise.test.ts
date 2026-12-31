// 31/12 : un message du client arrivé pendant l'envoi de notre réponse n'est plus perdu (discussions inventées)
import assert from 'node:assert/strict';
void (async () => {
const { crossedMessages } = await import('../integrations/whatsapp-web.js');
const c = (text: string) => ({ me: false, text }), f = (text: string) => ({ me: true, text }), bot = (t: string) => t.startsWith('BOT');
const get = (m: Array<{ me: boolean; text: string }>, prev: string | null) => crossedMessages(m, prev, bot).map(x => x.text);
assert.deepEqual(get([c('salam'), c('une réservation'), c('du 1 au 11 janvier'), f('BOT quoi ?'), c('voiture')], 'une réservation'), ['du 1 au 11 janvier']);
assert.deepEqual(get([c('salam'), c('une réservation'), f('BOT quoi ?'), c('voiture')], 'une réservation'), [], 'rien de croisé');
assert.deepEqual(get([c('salam'), c('et la caution ?'), f('Non, aucune caution'), c('merci')], 'salam'), [], 'Kouider a répondu');
assert.deepEqual(get([c('ok'), c('A'), f('BOT 1'), c('B'), f('BOT 2'), c('C')], 'A'), ['B'], 'entre deux réponses');
assert.deepEqual(get([c('A'), f('BOT 1'), c('C')], null), []); assert.deepEqual(get([c('A'), f('BOT 1'), c('C')], 'jamais vu'), []); assert.deepEqual(get([c('A'), c('B')], 'A'), []);
console.log('✅ messages croisés'); process.exit(0);
})();
