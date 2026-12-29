import assert from 'node:assert/strict';
import * as E from '../integrations/equip.js';
import { CAR_OPTS, HOME_OPTS } from '../integrations/equip-list.js';
import { addMissed, answerQuestions } from '../integrations/client-answers.js';
import { listingDetails } from '../integrations/fik-services.js';
// 29/12 Kouider : « quand je rajoute un bien, une voiture, il doit les connaître par cœur… 100 options »
assert.equal(CAR_OPTS.length + HOME_OPTS.length, 105);
assert.equal(new Set([...CAR_OPTS, ...HOME_OPTS].map(o => o[0])).size, 105);
for (const o of [...CAR_OPTS, ...HOME_OPTS]) assert.ok(o.length === 6 && o.every(x => x.trim()), o[0]);
// Chaque nom de la liste se reconnaît lui-même
for (const [k, l] of [['car', CAR_OPTS], ['property', HOME_OPTS]] as const) for (const o of l) assert.ok(E.parseOptions(k, o[1]).keys.includes(o[0]), `${o[0]} : ${o[1]}`);
const p = (k: E.EquipKind, t: string) => E.parseOptions(k, t).keys.sort();
assert.deepEqual(p('car', 'CarPlay, caméra de recul et ISOFIX'), ['camera', 'carplay', 'isofix']);
assert.deepEqual(p('car', 'elle a la clim auto et une caméra 360'), ['camera_360', 'clim_auto']);
assert.deepEqual(p('property', 'wifi, un parking et vue sur mer'), ['parking', 'vue_mer', 'wifi']);
assert.deepEqual(E.parseOptions('property', 'sans ascenseur'), { keys: [], unknown: ['sans ascenseur'] });
assert.deepEqual(E.parseOptions('car', 'minibar').unknown, ['minibar']);
// Ce que demande un client
const a = (k: E.EquipKind, t: string) => E.askedOptions(k, t).sort();
assert.deepEqual(a('car', 'Vous avez une voiture avec CarPlay ?'), ['carplay']);
assert.deepEqual(a('car', "On voyage avec un bébé"), ['isofix']);
assert.deepEqual(a('car', 'nous sommes 7 personnes'), ['7places']);
assert.deepEqual(a('car', 'do you have a car with air conditioning?'), ['clim']);
assert.deepEqual(a('car', 'سيارة فيها بلوتوث'), ['bluetooth']);
assert.deepEqual(a('property', 'un appart avec piscine et wifi'), ['piscine', 'wifi']);
for (const t of ['bonjour je veux louer une voiture économique', 'mon numéro de téléphone', 'une petite voiture pas chère du 3 au 10 mars', 'je viens récupérer la voiture à votre magasin']) assert.deepEqual(a('car', t), [], t);
assert.deepEqual(a('property', 'je vous laisse mon téléphone'), []);
const f = E.askedFacts('car', 'avec CarPlay et toit ouvrant', [{ id: '1', name: 'Clio 5' }, { id: '2', name: 'Creta' }], { '1': ['carplay'] });
assert.match(f, /CarPlay : OUI sur Clio 5\./); assert.doesNotMatch(f, /Creta/); assert.match(f, /Toit ouvrant : noté sur aucune voiture/); assert.match(f, /sans dire que c'est libre/);
assert.equal(E.askedFacts('car', 'bonjour', [], {}), '');
assert.equal(E.optLine({ x: ['carplay', 'isofix'] }, 'x'), ', options : Apple CarPlay, Fixations ISOFIX'); assert.equal(E.optLine({}, 'x'), '');
// Réponse toute prête
const S = { '1': ['carplay'] }, F = [{ id: '1', name: 'Clio 5' }];
assert.equal(E.optionAnswer('elle a CarPlay ?', 'fr', S, F), 'Apple CarPlay : oui, par exemple sur Clio 5.');
assert.equal(E.optionAnswer('elle a un toit ouvrant ?', 'fr', S, F), 'Toit ouvrant : on vérifie et on vous confirme.');
assert.equal(E.optionAnswer('on a un bébé ?', 'fr', S, F), '');
const q = answerQuestions('Bonjour, vous avez une voiture avec CarPlay ?', 'fr'); assert.deepEqual(q.topics, ['options']); assert.equal(q.open.length, 0);
assert.deepEqual(answerQuestions('vous avez un appartement avec piscine et garage ?', 'fr').topics, []);
assert.match(addMissed('Bonjour, on regarde pour vos dates.', 'elle a CarPlay ?', 'fr'), /CarPlay/);
assert.equal(addMissed('Oui, la Clio 5 a CarPlay.', 'elle a CarPlay ?', 'fr'), 'Oui, la Clio 5 a CarPlay.');
// Fiche complète, jamais l'interne
const d = listingDetails('property', { transaction: 'location', type: 'appartement', district: 'Akid', city: 'Oran', surface: 80, bedrooms: 2, floor: 0, deposit: 50000, currency: 'DZD', conditions: 'Familles', notes: 'Partenaire : Xyz', tenant_name: 'Ali', monthly_rent: 9 }, 'Wi-Fi');
for (const x of ['à louer', 'Akid, Oran', '80 m²', '2 chambres', 'rez-de-chaussée', 'options : Wi-Fi', 'conditions : Familles']) assert.ok(d.includes(x), x);
assert.doesNotMatch(d, /Partenaire|Ali|Xyz/);
console.log('equip OK');
