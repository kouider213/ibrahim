// 20/12 : podcast, lien TikTok, traduction d'un document, vraie recherche internet
import assert from 'node:assert/strict';
import { asksTiktok, parseTiktok } from '../integrations/tiktok-read.js';
import { asksTranslate, chunks, lostNumbers, docTranslateTurn } from '../integrations/doc-translate.js';
import { asksPodcast, parseScript } from '../integrations/podcast.js';
import { cleanBody } from '../integrations/db-breaker.js';
import { clientCite } from '../integrations/brain-retry.js';
import { palierAsk, sportAsk, sportSkipAsk } from '../integrations/fr-commands.js';
import { parseNews, parseYahoo } from '../integrations/web-search-provider.js';
(async () => {
assert.deepEqual(sportSkipAsk("Anulle ma séance d’aujourd’hui"), { day: "aujourd'hui", reason: 'repos' }); assert.deepEqual(sportSkipAsk('Anulle tout pas de sport ⚽️'), { day: null, reason: 'repos' });
assert.deepEqual(sportSkipAsk("Je suis pas bien aujourd'hui je saute la séance"), { day: "aujourd'hui", reason: 'malade / douleur' }); assert.equal(sportSkipAsk("Je peut pas m'entraîner demain décale la séance")?.day, 'demain'); assert.equal(sportSkipAsk('annule ma séance de mardi')?.day, 'mardi');
for (const t of ['pas de sport', 'annule mon rappel sport', "j'ai annulé ma séance hier ?", 'annule la réservation de Samir', 'Cette semaine je pas été m’entraîner car Ibrahim était malade et lundi je peut pas aussi', "j'annule la location de demain"]) assert.equal(sportSkipAsk(t), null, t);
assert.deepEqual(sportAsk("Combien de séances j'ai fait cette semaine"), { semaine: 0 }); assert.deepEqual(sportAsk('Quel est mon record au développé couché ?'), { record: 'developpe couche' }); assert.equal(sportAsk('combien de séances par semaine je dois faire'), null); assert.equal(sportAsk('mon record de ventes fik en un mois avec houari'), null);
assert.equal(palierAsk("C'est quand je passe à 0,5 demi"), 0.5); assert.equal(palierAsk('quand je passe à zéro ?'), 0); assert.equal(palierAsk('quand je passe à 75 kg'), null); assert.equal(palierAsk('quand je passe à la salle'), null);
assert.equal(clientCite('Fais-moi le point complet sur le client Test Karim (+33600000000) : ses locations'), 'Test Karim'); assert.equal(clientCite('un client me demande une info sur la Clio'), null); assert.equal(clientCite('le point sur le client +33 6 00 00 00 00'), '+33600000000');
const entier = (x: string) => !/\p{Surrogate}/u.test(x);
for (const v of ['ok 🎵', 'coupé 🎵'.slice(0, 7), 'é\\ud83d tapé', JSON.stringify({ a: '🎵'.slice(0, 1) }), 'a\u0000b']) { const c = cleanBody(JSON.stringify({ v })); assert.ok(entier((JSON.parse(c) as { v: string }).v)); if (entier(v) && !v.includes('\u0000')) assert.equal((JSON.parse(c) as { v: string }).v, v); }
const L = 'https://www.tiktok.com/@x/video/123';
assert.equal(asksTiktok(L)?.url, L); assert.equal(asksTiktok('https://vm.tiktok.com/ZMabc/ tu en penses quoi ?')?.q, 'tu en penses quoi ?');
for (const t of [`j'ai partagé une pub ${L}`, `publie ça ${L}`, `c'est ma pub ${L}`, 'https://tiktok.com.evil.com/@x/video/1', 'regarde mes stats tiktok']) assert.equal(asksTiktok(t), null, t);
const page = (u: string) => `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { id: '1', desc: 'd', author: { uniqueId: 'a' }, stats: { playCount: 10 }, video: { duration: 5, playAddr: u } } } } } })}</script>`;
assert.equal(parseTiktok(page('https://v16.tiktok.com/x'))?.videos.length, 1); assert.equal(parseTiktok(page('http://169.254.169.254/x'))?.videos.length, 0); assert.equal(parseTiktok(page('https://eviltiktok.com/x'))?.videos.length, 0); assert.equal(parseTiktok('<html>'), null);
assert.equal(asksTranslate('Traduis'), 'fr'); assert.equal(asksTranslate('traduis en arabe'), 'ar'); assert.equal(asksTranslate('tu peux me traduire ça en français'), 'fr'); assert.equal(asksTranslate('regarde ce document'), null); assert.equal(asksTranslate('c\'est une traduction '.repeat(12)), null);
assert.deepEqual(lostNumbers('le 14/11/2026, 152.340 km', 'le 14/11/2026 : 152 340 km'), []); assert.deepEqual(lostNumbers('48,70 EUR', 'presque 50 euros'), ['48,70']); assert.deepEqual(lostNumbers('١٥ يوم', '15 jours'), []);
assert.equal(chunks('a'.repeat(10_000)).join('').length, 10_000); assert.ok(chunks(('x'.repeat(99) + '\n').repeat(100)).every(c => c.length <= 4500));
assert.equal(await docTranslateTurn('traduis bonjour en arabe', []), null);                                   // une phrase : le cerveau, comme avant
assert.equal(await docTranslateTurn('[Document PDF reçu sur Telegram : « a.pdf ». Si c\'est…]\n\n\ntraduis ce mot', []), null);   // « traduis » écrit DANS le document
assert.equal(asksPodcast('Fais-moi un podcast sur la créatine')?.sujet, 'la créatine'); assert.equal(asksPodcast('fais un podcast de ça')?.ca, true); assert.equal(asksPodcast('podcast : la retraite')?.sujet, 'la retraite');
assert.equal(asksPodcast('fais en un podcast')?.ca, true); assert.equal(asksPodcast('tu connais un bon podcast ?'), null); assert.equal(asksPodcast('podcast de 5 min sur les pompes')?.sujet, 'les pompes');
const D = (leg: string, tx: string) => `[Document PDF reçu sur Telegram : « a.pdf ». Si c'est un menu.]\n${leg}\n\n${tx}`;
assert.equal(asksPodcast(D('', 'Podcast : faire un site\n\n' + 'x'.repeat(300))), null); assert.equal(asksPodcast(D('fais un podcast', 'x'.repeat(300)))?.texte?.length, 300);
assert.equal(await docTranslateTurn(D('', 'Traduction jurée\n\n' + 'x'.repeat(300)), []), null);
assert.deepEqual(parseScript('Titre\nA: Salut (rire)\n**B:** Oui\nfin'), [{ v: 'A', t: 'Salut' }, { v: 'B', t: 'Oui' }]);
const y = 'menu\n## Search Results\n\n1.   [![Image 1](https://s.yimg.com/a.svg) a.be https://a.be › x ### Titre **un**](https://rd.search.yahoo.com/_ylt=A/RV=2/RU=https%3a%2f%2fa.be%2fx/RK=0/RS=z-) Extrait ici.\n2.   ### People also ask\n*   [Help](https://help.yahoo.com/kb)\n';
assert.deepEqual(parseYahoo(y), [{ title: 'Titre un', url: 'https://a.be/x', snippet: 'Extrait ici.' }]); assert.deepEqual(parseYahoo('[Home](https://www.yahoo.com) menu'), []); assert.deepEqual(parseYahoo('## Search Results\n\n1. ## We had temporary problems searching'), []);
assert.equal(parseNews('<item><title>A &amp; B - Le Soir</title><pubDate>Wed, 16 Dec 2026 13:24:00 GMT</pubDate><source url="x">Le Soir</source></item>')[0]?.title, 'A & B'); assert.equal(parseNews('rien').length, 0);
console.log('✅ nouveautes-ia : tout est bon'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
