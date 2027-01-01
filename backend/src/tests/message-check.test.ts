/** 01/01/2027 : examen d'un message reçu. Messages inventés. npx tsx --env-file ../.env src/tests/message-check.test.ts */
import assert from 'node:assert/strict';
import { phantomGuard } from '../conversation/response-guard.js';
import { ageText, asksAboutMessage, followsMessage, isReceivedMessage, messageSigns, rootDomain, settle, verdictText } from '../integrations/message-check.js';
for (const [a, b] of [['Leo <leo@guide-exemple.info>', 'guide-exemple.info'], ['https://www.exemple.co.uk/x?y', 'exemple.co.uk'], ['shop.exemple.com', 'exemple.com'], ['Bonjour toi', null], ['localhost', null], ['http://127.0.0.1/', null]] as const) assert.equal(rootDomain(a), b, a);
const guide = 'Hi there,\nOur guide shows local places. Can I add you? It is free. Write "yes" and I will add you.';
const s = messageSigns(guide, 'leo@guide-exemple.info'); assert.equal(s.graves.length, 0); assert.equal(s.prudence.length, 2, JSON.stringify(s));
for (const x of ['Votre compte est suspendu, cliquez ici', 'Send the verification code', 'Payez par Western Union', 'Voici notre nouveau RIB', 'You have won 2 million dollars']) assert.ok(messageSigns(x).graves.length, x);
for (const x of ['Bonjour Kouider, on se voit jeudi à 14h pour le contrat ?', 'Merci pour votre retour, je vous rappelle demain.']) assert.deepEqual(messageSigns(x), { graves: [], prudence: [] }, x);
const cap = { kind: 'capture d\'écran', desc: 'Capture d\'écran d\'un e-mail reçu', text: guide };
assert.ok(isReceivedMessage(cap));
assert.ok(!isReceivedMessage({ ...cap, desc: 'Carte d\'embarquement reçue par e-mail' })); assert.ok(!isReceivedMessage({ kind: 'objet', desc: 'Assiette de pâtes', text: '' })); assert.ok(!isReceivedMessage(null));
for (const x of ['', 'Voici une photo.', 'c\'est fiable ?', 'je réponds quoi']) assert.ok(asksAboutMessage(x) || x === 'je réponds quoi', x);
assert.ok(asksAboutMessage('je lui réponds quoi')); assert.ok(!asksAboutMessage('ajoute ce rendez-vous à mon agenda')); assert.ok(!asksAboutMessage('regarde la voiture'));
// le code garde le dernier mot
const g = settle({ fiable: 'oui', conseil: 'repondre', reponse: 'Yes' }, { graves: ['x'], prudence: [] }, 4000, true);
assert.equal(g.fiable, 'non'); assert.equal(g.conseil, 'ignorer'); assert.equal(g.reponse, undefined);
assert.equal(settle({ fiable: 'oui', conseil: 'repondre', reponse: 'Ok' }, { graves: [], prudence: [] }, 20, false).fiable, 'douteux');
assert.equal(settle({ fiable: 'oui', conseil: 'repondre', reponse: 'Ok' }, { graves: [], prudence: [] }, 20, true).fiable, 'oui');
assert.equal(settle({ fiable: 'plutot', conseil: 'repondre', reponse: '' }, { graves: [], prudence: [] }, 900, false).conseil, 'verifier');
assert.match(verdictText(settle({ fiable: 'plutot', conseil: 'repondre', reponse: 'Hello' }, { graves: [], prudence: [] }, 900, false), ['a'], true), /Plutôt fiable[\s\S]*réponds\.[\s\S]*Je l'envoie \?/);
assert.match(verdictText({ fiable: 'plutot', conseil: 'repondre', reponse: 'Hello' }, [], true, false, 'leo@guide-exemple.info'), /Je l'envoie à leo@guide-exemple\.info[\s\S]*« oui »/);
assert.doesNotMatch(verdictText(g, [], false), /Je l'envoie|undefined/);
assert.equal(ageText(1), '1 jour'); assert.equal(ageText(400), '13 mois'); assert.equal(ageText(1200), '3 ans');
for (const x of ['Oui regarde le site', 'vérifie ce mail', 'va voir son site stp']) assert.ok(followsMessage(x), x);
for (const x of ['regarde notre site', 'regarde le site exemple.com', 'vérifie mes mails', 'regarde la voiture', 'vérifie le message du client']) assert.ok(!followsMessage(x), x);
// navigateur seulement lancé : aucun résultat annoncé
const run = [{ name: 'browser_task', success: true, result: '🌐 C\'est parti sur le navigateur' }] as Parameters<typeof phantomGuard>[1];
assert.match(phantomGuard('J\'ai analysé le site. Il est sérieux.', run, 'regarde le site', 't'), /Je suis dessus/);
assert.equal(phantomGuard('C\'est parti, je te préviens.', run, 'regarde le site', 't'), 'C\'est parti, je te préviens.');
console.log('message-check OK'); process.exit(0);
