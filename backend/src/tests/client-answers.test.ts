/** 27/12 : questions d'un client → réponses exactes des conditions en vigueur ; autres langues ; dates et âge. Phrases inventées, sans base. */
import assert from 'node:assert';
import { answerQuestions as A, addMissed as M, factsFor } from '../integrations/client-answers.js';
import * as D from '../integrations/no-dispo.js';
import { dropRepeats as R } from '../integrations/fik-services.js';
import { detectClientLang as L, otherLang } from '../integrations/client-lang.js';
import { clientAge, dateState, isComplaint, isDelicate, justHello } from '../integrations/client-signals.js';
import { cleanRules, useRulesForTest } from '../integrations/rental-rules.js';
useRulesForTest(cleanRules({}));
const t = (s: string) => A(s, L(s)).topics.sort().join();
{ // 29/12 : question connue oubliée → réponse exacte ajoutée ; déjà répondue → rien ne change
    assert.match(M('Bonjour ! Vous avez déjà vos dates ?', 'vous avez des sièges bébé ?', 'fr'), /^Bonjour ! Le siège bébé .*gratuit.* Vous avez déjà vos dates \?$/);
  for (const ok of ['Oui, le siège bébé est gratuit.', 'Oui, on a des sièges pour enfants, c\'est offert.']) assert.equal(M(ok, 'vous avez des sièges bébé ?', 'fr'), ok);
  assert.match(A('Confirmez-moi que la voiture est réservée, sinon je prends ailleurs', 'fr').topics.join(), /confirme/); assert.doesNotMatch(t('J\'ai réservé pour août, je confirme mes dates ?'), /confirme/);
  for (const l of ['fr', 'en', 'es', 'darija_ar', 'darija_latin'] as const) assert.equal(D.claimsAvailability(A('Vous me confirmez que c\'est réservé ?', l).lines[0]!), false);
  assert.ok(isDelicate('J\'ai perdu la clé')); assert.ok(!isDelicate('Et si je perds la clé ?')); assert.ok(!isDelicate('Vous donnez deux clés ?'));
  // paiement : acompte par virement instantané, reste en espèces à Oran
  for (const q of ['Je peux payer comment ? Carte, espèces, dinars ?', 'On peut payer en liquide ?', 'Can I pay cash?', '¿Puedo pagar en efectivo?']) assert.match(t(q), /paiement/, q);
  // 29/12 Kouider : « les 2, il paye en euros et dinars » → oui aux deux, seul le taux et la carte se confirment
  for (const [q, l, w] of [['Je peux payer en dinars ?', 'fr', /en euros ou en dinars/], ['Vous acceptez les dinars ?', 'fr', /en euros ou en dinars/], ['Can I pay in dinars?', 'en', /euros or dinars/], ['¿Puedo pagar en dinares?', 'es', /euros o en dinares/]] as const) { const r = A(q, l).lines.join(' '); assert.match(r, w, q); assert.doesNotMatch(r, /moyen de paiement|payment method|medio de pago/, q); }
  assert.match(A('Je paie en dinars, à quel taux ?', 'fr').lines.join(' '), /taux de change, on vous le confirme/); assert.match(A('Je peux payer par carte ?', 'fr').lines.join(' '), /moyen de paiement précis/);
  assert.match(A('Je paie comment ?', 'fr').lines[0]!, /virement instantané[\s\S]*espèces à votre arrivée à Oran/);
  // ses deux règles : retour plus tôt = remboursé ; voiture qui ne plaît pas = solution, changée SI une autre est libre
  for (const q of ['Je peux rendre la voiture plus tôt et être remboursé ?', 'Et si je ramène la voiture avant la fin ?', 'Can I return the car earlier?', '¿Puedo devolver el coche antes?', 'نقدر نرجع السيارة قبل الوقت؟']) assert.equal(t(q), 'retour_avant', q);
  for (const q of ['et si la voiture me plait pas ?', 'Et si elle ne me plaît pas', 'What if I don\'t like the car?', 'واش ندير إذا السيارة ما عجبتنيش؟']) assert.equal(t(q), 'plait_pas', q);
  for (const q of ['Je peux annuler et être remboursé ?', 'Le prix de la voiture ne me plaît pas, vous pouvez baisser ?', 'On peut arriver plus tôt à l\'agence ?']) assert.doesNotMatch(t(q), /retour_avant|plait_pas/, q);
  for (const l of ['fr', 'en', 'es', 'darija_ar', 'darija_latin'] as const) for (const q of ['et si la voiture me plait pas ?', 'je peux rendre la voiture plus tôt ?']) { const x = A(q, l).lines[0]!; assert.ok(x); assert.equal(D.claimsAvailability(x), false, x); }
  assert.match(M('On vous confirme ce point très vite !', 'et si la voiture me plait pas ?', 'fr'), /si une autre est libre/); assert.equal(M('Pas de souci, on vous la change si une autre est libre.', 'et si la voiture me plait pas ?', 'fr'), 'Pas de souci, on vous la change si une autre est libre.');
  assert.equal(M('D\'accord, à bientôt.', 'merci à bientôt', 'fr'), 'D\'accord, à bientôt.');
  assert.equal(D.claimsAvailability('Oui, un siège bébé est disponible gratuitement.'), false); assert.equal(D.claimsAvailability('Le siège bébé est disponible et la Clio est disponible.'), true); assert.equal(D.claimsAvailability('La Clio est disponible.'), true);
  assert.match(R('Il faut vos dates, l\'âge et un acompte de 3 jours. Le reste se paie à la remise des clés.', ['Il faut vos dates et l\'âge.'], ''), /acompte[\s\S]*reste/);
}
assert.equal(t('Bonjour, il y a une caution ?'), 'caution'); assert.match(A('Il y a une caution ?', 'fr').lines[0]!, /il n'y en a pas/);
assert.equal(t('Hola, ¿hay que dejar fianza? tengo 42 años'), 'caution'); assert.match(A('¿Hay que dejar fianza?', 'es').lines[0]!, /No pedimos fianza/);
assert.equal(t('Et si mon vol a du retard ?'), 'retard'); assert.equal(t('ok et je paie comment ? carte ou espèces ?'), 'paiement');
assert.equal(t('السلام عليكم، واش لازم نخلي الباسبور؟'), 'passeport');
assert.equal(t('Bonjour, je voudrais louer du 14 au 18, j\'ai mon passeport et mon permis.'), '', 'une phrase qui n\'est pas une question ne reçoit rien');
assert.equal(t('Bonjour, on peut avoir la voiture à l\'aéroport ? et un siège bébé ?'), 'aeroport,siege');
assert.match(A('Faut-il un permis international avec un permis canadien ?', 'fr').lines[0]!, /on vérifie et on vous confirme/, 'pas écrit dans les conditions = jamais oui ni non');
assert.equal(A('Je peux prendre mon chien dans la voiture ?', 'fr').open.length, 1); assert.match(factsFor('Je peux prendre mon chien dans la voiture ?'), /NI oui NI non/);
assert.equal(A('C\'est combien la Clio ?', 'fr').price, true); assert.equal(A('C\'est combien la Clio ?', 'fr').lines.length, 0);
assert.match(factsFor('le kilométrage est limité ?'), /illimité/); assert.equal(factsFor('merci beaucoup'), '');
assert.equal(isComplaint('j\'ai peur des arnaques franchement'), false); assert.equal(isComplaint('vous êtes une arnaque, je veux mon remboursement'), true); assert.equal(isComplaint('c\'est une arnaque'), true);
assert.match(A('et je paie comment ? j\'ai peur des arnaques', 'fr').lines.join(' '), /acompte de 3 jours.*vraie agence/);
assert.equal(A('Bonjour, une voiture le 14 janvier svp ?', 'fr').open.length, 0);
// un seul conducteur par location (27/12)
for (const s of ['Ma femme peut conduire aussi ?', 'je veux ajouter un deuxième conducteur', 'on peut être deux conducteurs ?', 'Can my wife drive too?', '¿Mi mujer puede conducir también?', 'هل يمكن سائق ثاني؟', 'un 2eme chauffeur c est possible ?']) { assert.equal(t(s), 'conducteur2', s); assert.equal(A(s, L(s)).open.length, 0, s); }
for (const s of ['je viens avec ma femme et 3 enfants, il y a une caution ?', 'je peux conduire dans toute l\'Algérie ?', 'quel âge pour le conducteur ?']) assert.ok(!t(s).includes('conducteur2'), s);
// une voiture qui a SES conditions
useRulesForTest(cleanRules({ cars: { a: { name: 'Clio test', cond: { deposit: 200, km_day: 150, advance: 5 }, passport: false } } }));
assert.match(A('La Clio test, il y a une caution ? et les km ?', 'fr').lines.join(' '), /200 €.*150 km/); assert.match(A('Il y a une caution ?', 'fr').lines[0]!, /il n'y en a pas/);
assert.match(A('Clio test : vous gardez le passeport ?', 'fr').lines[0]!, /rendu tout de suite/);
// langues
const lang: Array<[string, string]> = [['Guten Tag, ich möchte ein Auto mieten', 'allemand'], ['Hallo, ik wil graag een auto huren van 14 tot 20 januari', 'néerlandais'], ['Ciao, avete una macchina dal 14 al 20 gennaio?', 'italien'], ['Olá, preciso alugar um carro, tenho 42 anos', 'portugais'], ['Здравствуйте, нужна машина', 'russe'], ['你好，我想租车', 'chinois'], ['Merhaba, araba kiralamak istiyorum', 'turc']];
for (const [s, n] of lang) { assert.equal(otherLang(s), n, s); assert.equal(L(s), 'autre', s); }
for (const [s, l] of [['Bonjour, une voiture du 14 au 18 svp', 'fr'], ['Hello, I need a car from 14 to 18 January', 'en'], ['hola quanto cuesta un coche 5 dias', 'es'], ['Salam wach kayen clio men 14 hata 18', 'darija_latin'], ['Slm ch7al la voiture', 'darija_latin'], ['ok merci', 'fr'], ['Clio 5', 'fr'], ['Je suis allemand, une voiture automatique', 'fr'], ['pour ma femme et moi', 'fr'], ['Bonjour per favor', 'fr']] as const) assert.equal(L(s), l, s);
// dates et âge
for (const s of ['vom 14. bis 20. Januar', 'van 14 tot 20 januari', 'dal 14 al 20 gennaio', 'j\'arrive le 14 janvier à 2h du matin, retour le 25', 'une voiture le 14 janvier svp ?\njusqu au 20, 45 ans', 'du 14 au 18 janvier']) assert.equal(dateState(s), 'full', s);
for (const s of ['le 14 janvier', 'le 14 janvier, retour à 14h', 'le 14 janvier pour 9 gens']) assert.equal(dateState(s), 'start', s);
for (const [s, n] of [['ich bin 45', 45], ['ik ben 39', 39], ['ho 50 anni', 50], ['ich bin 45 Jahre alt', 45], ['tengo 42 años', 42], ['ik ben 14 dagen daar', null], ['mi hijo de 20 años', null], ['tenho 42 anos', 42]] as const) assert.equal(clientAge(s), n, s);
assert.equal(justHello('Hallo, guten Tag'), true);
console.log('✅ réponses aux questions + langues'); process.exit(0);
