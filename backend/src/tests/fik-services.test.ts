// 28/12 : réponses aux clients — tous les services, jamais « assistant IA », jamais deux fois la même phrase
import assert from 'node:assert/strict';
import { notRental } from '../integrations/client-signals.js';
import { detectClientLang, langBasis } from '../integrations/client-lang.js';
import * as S from '../integrations/fik-services.js';
import { dropRepeats, sameSentence, topicsOf } from '../integrations/fik-services.js';
import { fikSaid } from '../integrations/night-guard.js';
import { humanize } from '../integrations/human-style.js';
import { recall } from '../integrations/client-memory.js';
import { firstContactText } from '../integrations/whatsapp-web.js';
const T: Array<[string, string]> = [
  ['Bonjour je veux importer une Golf 8 de France', 'import'], ['combien la douane pour une clio essence ?', 'import'], ['je rentre définitivement avec un ccr', 'ccr'],
  ['je veux acheter une voiture en Allemagne', 'import'], ['vous avez des voitures à vendre ?', 'achat'], ['je veux acheter un appartement à Oran', 'immo'],
  ['je veux vendre ma voiture', 'vendre'], ['je cherche un appartement pour 10 jours', 'immo'], ['mon appartement est vide, vous pouvez le louer ?', 'proprio'],
  ['une voiture de mariage le 12 juin', 'mariage'], ['on est une société, il nous faut un chauffeur', 'entreprise'], ['je veux louer une voiture', 'location'], ['Est ce que vous êtes a l\'Algérie ?', ''],
  ['nechri tomobil', 'achat'], ['شقة للكراء', 'immo']];
for (const [s, t] of T) assert.equal(topicsOf(s).join(), t, s);
assert.ok(['immo', 'location'].every(x => topicsOf('je veux louer une voiture et un appartement').includes(x as never)));
const a = 'Bonjour, ici FIK Conciergerie 👋\nOui, notre agence est à Hay Badr, à Oran, ouverte 7j/7. Vous cherchez quoi ?';
assert.equal(dropRepeats('Bonjour ! Oui, notre agence est à Hay Badr, à Oran, ouverte 7j/7. Pour la Golf, il faut moins de 3 ans.', [a]), 'Pour la Golf, il faut moins de 3 ans.');
assert.equal(dropRepeats(a, [a]), '');
assert.equal(dropRepeats('Bonjour, on regarde.', []), 'Bonjour, on regarde.');
assert.match(dropRepeats('Voici : https://fikconciergerie.com/immo. Quel quartier ?', ['Salut.']), /fikconciergerie\.com\/immo/);
assert.ok(!sameSentence('Le prix est de 25 euros par jour pour la Clio', 'La caution est de zéro euro pour toutes les voitures'));
assert.deepEqual(fikSaid('Client : salut\nFIK (accueil automatique) : merci\nFIK : ligne 1\nligne 2\nClient : ok'), ['ligne 1\nligne 2']);
const m = (at: number, text: string) => ({ at, ch: 'wa' as const, dir: 'in' as const, text });
assert.deepEqual(recall([m(1, 'je cherche une Mercedes CLA'), m(2, 'bonjour'), m(3, 'elle a 2 ans')], 'et pour la mercedes ?').map(x => x.at), [1]);
for (const l of [false, true, 'dz', 'en', 'es'] as const) { const t = firstContactText(l as never, true, true, false, true); assert.doesNotMatch(t, /\bIA\b|âge|\bage\b|عمر/i); assert.doesNotMatch(t, /lou(?:er|ez)|location|rent|alquil|tekri|تكري/i); }   // 29/12 : « comment on peut vous aider », jamais la location d'office
assert.equal(humanize('Comptez 3 100 € – 3 550 € de douane — à confirmer.'), 'Comptez 3 100 € à 3 550 € de douane, à confirmer.');
const d28 = new Date('2026-12-28T12:00:00Z');
assert.match(S.ageFact('Golf 8 de mars 2024', d28), /avant mars 2027, soit dans 3 mois.*COURT/);
assert.match(S.ageFact('Golf 8 essence 2024', d28), /demande le mois exact/);
assert.match(S.ageFact('clio de 05/2025', d28), /avant mai 2028/);
assert.doesNotMatch(S.ageFact('clio de 05/2025', d28), /COURT/);
assert.match(S.ageFact('une Clio 2021', d28), /plus possible/);
assert.match(S.ageFact('Polo décembre 2023', d28), /plus possible/);
assert.equal(S.ageFact('budget 2024 €', d28), ''); assert.equal(S.ageFact('bonjour', d28), '');
for (const q of ['Salam khouya, nhab nejbed tomobile men frança, kifach ?', 'Hello, I need an apartment in Oran for 10 days', 'je veux vendre ma clio', 'mon appartement est vide', 'je fais un retour définitif'])
  assert.equal(notRental(q), true, q);
for (const q of ['Je veux louer une voiture du 3 au 8 mars', 'une voiture du 14 au 18 janvier, livrée à la maison', 'nekri tomobile 3 jours', 'une Clio pour demain svp'])
  assert.equal(notRental(q), false, q);
assert.equal(detectClientLang(langBasis('from 10 to 20 July, 5 people', ['Hello, I need an apartment in Oran'])), 'en');
assert.equal(langBasis('Bonjour, merci', ['Hello, I need a car']), 'Bonjour, merci');
assert.equal(langBasis('Clio 4 2019', ['Clio 4 2019']), 'Clio 4 2019');
assert.equal(dropRepeats('Bonjour Samir. On fait le point et on revient vers vous.', ['Merci pour votre message']), 'On fait le point et on revient vers vous.');
assert.equal(dropRepeats('Bonjour Samir. On fait le point et on revient vers vous.', ['Merci pour votre message'], 'Bonjour, du nouveau ?'), 'Bonjour Samir ! On fait le point et on revient vers vous.');
// 28/12 : toutes les façons de demander un service
const C:[string,string][]=[
['Je veux ramener une Golf 2024 de France','import'],['je veux faire venir une clio de belgique','import'],['vous pouvez me trouver une 208 en allemagne et l\'envoyer à oran','import'],['combien pour importer une Audi A3','import'],['Salam nheb njib tomobil men França','import'],['bghit n9aren prix import voiture -3 ans','import'],['voiture moins de 3 ans pour l\'algérie','import'],['I want to ship a car from Germany to Algeria','import'],['quiero llevar un coche de España a Argelia','import'],
['je rentre définitivement en Algérie avec ma voiture','ccr'],
['vous vendez des voitures ?','achat'],['je cherche une clio 4 d\'occasion','achat'],['une voiture à acheter à oran','achat'],['nheb nechri tomobil','achat'],['حاب نشري طوموبيل','achat'],
['je veux vendre ma voiture','vendre'],['nheb nbi3 tomobil ta3i','vendre'],['combien vaut ma 207 je veux la vendre','vendre'],
['vous avez des F3 à louer','immo'],['je cherche une location appartement pour l\'été','immo'],['studio à akid lotfi','immo'],['3andkom dar lel kra','immo'],['villa à vendre','immo'],['terrain à oran ?','immo'],['حاب نكري دار','immo'],['chambre meublée','immo'],
['j\'ai un appartement à Oran que je veux mettre en location','proprio'],['vous gérez les airbnb ?','proprio'],['pouvez vous vous occuper de mon appart quand je suis en france','proprio'],
['voiture + appartement pour 10 jours','pack'],['vous faites voiture et logement ensemble ?','pack'],
['on est une société, il nous faut 3 voitures avec chauffeur','entreprise'],
['voiture pour mon mariage','mariage'],['cortège mariage le 12 juillet','mariage'],['tomobil l3ers','mariage'],
['Bonjour je voudrais louer une voiture','location'],['nheb nekri tomobil','location'],['prix clio par jour','location'],['حاب نكري طوموبيل','location'],['location voiture aéroport oran','location'],['j\'arrive de France le 5, je veux louer une voiture','location'],['je cherche une voiture à louer, j\'arrive de Belgique','location'],['1 semaine clio c combien par jour','location'],

];
for (const [m, w] of C) { const t = topicsOf(m); assert.ok(t[0] === w || (t.length <= 2 && t.includes(w as never)), `${w} → ${t.join() || 'rien'} | ${m}`); }
for (const m of ['Bonjour ça va ?', 'je viens de France avec ma femme', 'la journée se passe bien ?', 'j\'ai envoyé mon passeport de France']) assert.deepEqual(topicsOf(m), [], m);
console.log('OK fik-services'); process.exit(0);
