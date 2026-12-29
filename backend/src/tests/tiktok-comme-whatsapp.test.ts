// 29/12 Kouider : « TikTok doit répondre comme WhatsApp ». npx tsx --env-file ../.env src/tests/tiktok-comme-whatsapp.test.ts (aucun envoi, aucun cerveau)
import assert from 'node:assert/strict';
import { firstAuto, nextAuto, dispoAgain, refusedProtest } from '../integrations/whatsapp-web.js';
import { TT_AUTO_RE, withPriceRange } from '../integrations/tiktok-web.js';
void (async () => {
const f = (text: string, age: number | null = null) => firstAuto({ text, last: text, age, msgs: [], hasMsg: true, full: false, refused: false });
assert.match(await f('Bonjour, il y a une caution ? une voiture du 14 au 18 janvier')!.make(), /caution[\s\S]*âge du conducteur/);
assert.ok(f('Bonjour, du 14 au 18 janvier, 41 ans', 41)!.complete); assert.ok(f('une clio, j\'ai 24 ans', 24)!.declined);
assert.match(await f('Slm')!.make(), /aider|n3awnouk/);
for (const t of ['On a eu un accident', 'Je vends ma villa à Oran', 'C\'est un robot ?']) assert.equal(f(t), null, t);
const msgs = [{ me: false, text: 'une voiture du 14 au 18 janvier' }, { me: true, text: 'Il nous manque juste l\'âge du conducteur' }, { me: false, text: '41 ans' }];
assert.equal(nextAuto({ text: 'une voiture du 14 au 18 janvier\n41 ans', last: '41 ans', age: 41, msgs, hasMsg: true, full: false, refused: false })!.step, 'verif');
assert.equal(nextAuto({ text: 'une voiture\n24 ans', last: '24 ans', age: 24, msgs, hasMsg: true, full: false, refused: false })!.step, 'refus');
assert.ok(dispoAgain({ last: 'c\'est dispo ?', text: 'louer une voiture du 14 au 18 janvier, 41 ans\nc\'est dispo ?', age: 41, reply: '', msgs: [{ me: true, text: 'On regarde et on revient vers vous très vite.' }] }));
assert.match(refusedProtest('pourquoi ?'), /assurance/); assert.equal(refusedProtest('ok merci'), '');
assert.match(withPriceRange('Bonjour.', 'fr'), /25 € à 55 €|€ par jour/);
for (const t of ['arrête de répondre seul sur tiktok', 'Ne réponds plus seul sur TikTok', 'réponds seul sur tiktok', 'désactive les réponses automatiques tiktok']) assert.match(t, TT_AUTO_RE);
for (const t of ['montre les messages tiktok', 'réponds à Sami sur tiktok', 'publie sur tiktok']) assert.doesNotMatch(t, TT_AUTO_RE);
console.log('✅ tiktok-comme-whatsapp'); process.exit(0);
})();
