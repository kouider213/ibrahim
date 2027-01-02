/** 27/12 : questions d'un client → réponses exactes des conditions en vigueur ; autres langues ; dates et âge. Phrases inventées, sans base. */
import { seatsAnswer } from '../integrations/equip.js';
import assert from 'node:assert';
import { answerQuestions as A, addMissed as M, factsFor } from '../integrations/client-answers.js';
import * as D from '../integrations/no-dispo.js';
import { dropRepeats as R } from '../integrations/fik-services.js';
import { detectClientLang as L, otherLang } from '../integrations/client-lang.js';
import { clientAge, dateState, isComplaint, isDelicate, justHello, isPraise, rentalAsked, unclearNeed } from '../integrations/client-signals.js';
import { vouvoie } from '../integrations/human-style.js';
import { birthDateAge } from '../integrations/whatsapp-web.js';
import { cleanRules, useRulesForTest } from '../integrations/rental-rules.js';
useRulesForTest(cleanRules({}));
const t = (s: string) => A(s, L(s)).topics.sort().join();
{ // 02/01/2027 : plein, accident (question, pas urgence), jours d'ouverture
  for (const [q, id] of [['Il faut rendre avec le plein ?', 'carburant'], ["L'essence est comprise ?", 'carburant'], ['Is it full tank to full tank?', 'carburant'], ["En cas d'accident ça se passe comment ?", 'accident'], ["Et si j'ai un accident ?", 'accident'], ['What if I have an accident?', 'accident'],
    ['Bonjour vous êtes ouvert le dimanche ?', 'ouverture'], ['Vous travaillez le vendredi ?', 'ouverture'], ["C'est quoi vos horaires ?", 'ouverture'], ['Are you open on Sunday?', 'ouverture']] as const) assert.equal(t(q), id, q);
  for (const q of ["J'ai eu un accident, je fais quoi ?", 'Vous avez une voiture essence ?', 'Elle est essence ou diesel ?', "L'appartement est ouvert le dimanche ?", 'Je peux venir dimanche ?', 'En plein été il y a des voitures ?']) assert.doesNotMatch(t(q), /carburant|accident|ouverture/, q);
  assert.ok(isDelicate("J'ai eu un accident avec la voiture"));
  for (const q of ['le plein ?', "et si j'ai un accident ?", 'vous êtes ouvert le dimanche ?']) for (const l of ['fr', 'en', 'es', 'darija_ar', 'darija_latin'] as const) { const x = A(q, l).lines[0] ?? ''; assert.ok(x, `${l} ${q}`); assert.equal(D.claimsAvailability(x) || D.claimsBooked(x), false, x); }
}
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
{ // 29/12 : ses trois réponses (annulation, commission de vente, permis algérien)
  for (const q of ['Je peux annuler et être remboursé ?', 'Si j\'annule, l\'acompte est remboursé ?', 'L\'acompte est remboursable ?', 'Et si j\'annule ?', 'Can I cancel and get my advance back?', '¿Y si cancelo?', '¿Me devuelven el anticipo?', 'إذا نلغي ترجعولي التسبيق؟', 'ida nannuli traj3ouli l\'acompte ?']) { assert.equal(t(q), 'annulation', q); assert.match(A(q, L(q)).lines.join(' '), /3/, q); assert.equal(A(q, L(q)).open.length, 0, q); }
  for (const q of ['Et si vous annulez ma réservation ?', 'Si mon vol est annulé, vous faites quoi ?', 'Je peux annuler la location de l\'appartement ?', 'On peut annuler une importation ?']) assert.doesNotMatch(t(q), /annulation/, q);
  for (const q of ['Vous prenez combien de commission pour vendre ma voiture ?', 'C\'est quoi votre commission ?', 'What is your commission to sell my car?', '¿Qué comisión cobran?', 'شحال العمولة؟']) { assert.equal(t(q), 'commission', q); const x = A(q, L(q)); assert.doesNotMatch(x.lines[0]!, /\d|%/); assert.equal(x.price, false, q); }
  for (const q of ['Vous prenez quelle commission sur le loyer de mon appartement ?', 'Quelle commission pour une importation ?']) assert.doesNotMatch(t(q), /commission/, q);
  for (const q of ['Le permis algérien est accepté ?', 'J\'ai un permis de conduire algérien, c\'est bon ?', 'Do you accept an Algerian driving licence?', '¿Vale el carné argelino?', 'رخصة السياقة الجزائرية مقبولة؟']) { assert.equal(t(q), 'permis_algerien', q); assert.match(A(q, L(q)).lines[0]!, /Oui|Yes|Sí|نعم|Ih/); }
  for (const q of ['Je peux rendre la voiture en avance ?', 'Si je rends la voiture en avance vous remboursez ?']) assert.equal(t(q), 'retour_avant', q); assert.equal(t('Je récupère mon avance si j\'annule ?'), 'annulation');
  assert.equal(t('Le permis belge est accepté ?'), 'permis_etranger'); assert.equal(t('Je peux payer un acompte par virement ?'), 'paiement');
  assert.match(M('On vous confirme ce point.', 'Si j\'annule je récupère l\'acompte ?', 'fr'), /3 jours avant/); const okA = 'Oui, si vous annulez 3 jours avant, on vous rend l\'acompte.'; assert.equal(M(okA, 'Si j\'annule je récupère l\'acompte ?', 'fr'), okA);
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
for (const q of ['vous avez reçu mon passeport ?', 'did you get my passport received?', 'wsal le passeport ?']) assert.doesNotMatch(A(q, q.startsWith('did') ? 'en' : 'fr').lines.join(' '), /gardé|kept|rendu/, q);
assert.match(A('Clio test : vous gardez le passeport ?', 'fr').lines[0]!, /rendu tout de suite/);
// langues
const lang: Array<[string, string]> = [['Guten Tag, ich möchte ein Auto mieten', 'allemand'], ['Hallo, ik wil graag een auto huren van 14 tot 20 januari', 'néerlandais'], ['Ciao, avete una macchina dal 14 al 20 gennaio?', 'italien'], ['Olá, preciso alugar um carro, tenho 42 anos', 'portugais'], ['Здравствуйте, нужна машина', 'russe'], ['你好，我想租车', 'chinois'], ['Merhaba, araba kiralamak istiyorum', 'turc']];
for (const [s, n] of lang) { assert.equal(otherLang(s), n, s); assert.equal(L(s), 'autre', s); }
for (const [s, l] of [['Bonjour, une voiture du 14 au 18 svp', 'fr'], ['Hello, I need a car from 14 to 18 January', 'en'], ['hola quanto cuesta un coche 5 dias', 'es'], ['Salam wach kayen clio men 14 hata 18', 'darija_latin'], ['Slm ch7al la voiture', 'darija_latin'], ['ok merci', 'fr'], ['Clio 5', 'fr'], ['Je suis allemand, une voiture automatique', 'fr'], ['pour ma femme et moi', 'fr'], ['Bonjour per favor', 'fr']] as const) assert.equal(L(s), l, s);
// 29/12 : l'âge sur la ligne d'après n'efface plus la date de retour ; un montant n'est toujours pas une date
for (const s of ['du 15 fevrier au 25\n41 ans', 'men 15 fevrier hta 25\n3omri 41', 'men 15 fevrier 7ata 25 3omri 41', 'du 15 février au 25\n41', 'le 3 mars, retour le 12\n38 ans']) { assert.equal(dateState(s), 'full', s); }
for (const s of ['entre 10 et 15 000 €', 'budget 10 à 15 000', 'on est 4 à 5 personnes', 'j\'ai de 40 à 45 ans']) assert.equal(dateState(s), 'none', s);
// arrivée de nuit, dite avec l'heure
for (const s of ['Do you deliver at the airport at 2am?', '¿Se puede recoger a las 2 de la mañana?', 'on arrive à 3h30, c\'est possible ?', 'vous êtes là à 23h ?']) assert.match(t(s), /nuit/, s);
for (const s of ['c\'est à 2h de route ?', 'on peut venir à 14h ?', 'I am 38, is it ok?', 'Can I come at 10am?', '¿a las 10 de la mañana?', 'à 9h du matin c\'est bon ?', 'on peut passer à 2h de l\'après-midi ?']) assert.doesNotMatch(t(s), /nuit/, s);
// places : écrites sur les fiches, jamais « libre »
{ const F = [{ id: '1', name: 'Creta', seats: 5 }, { id: '2', name: 'Berlingo', seats: 7 }, { id: '3', name: 'Jumpy 9 Places', seats: 9 }, { id: '4', name: 'Fiat 500', seats: 4 }];
  assert.match(seatsAnswer('il y a combien de places ?', 'fr', F), /5 places.*7 places \(Berlingo\) et 9 places \(Jumpy\)/); assert.equal(seatsAnswer('le Berlingo a combien de places ?', 'fr', F), 'Cette voiture a 7 places.');
  assert.equal(seatsAnswer('combien de places ?', 'fr', []), '');
  for (const k of ['fr', 'en', 'es', 'ar', 'dz'] as const) assert.equal(D.claimsAvailability(seatsAnswer('combien de places ?', k, F)), false, k); }
assert.equal(t('nkhales b dinar normal ?'), 'paiement'); assert.equal(L('nkhales b dinar normal ?'), 'darija_latin');
// un client content : ses remerciements ne sont pas une demande, et son avis a le vrai lien
for (const s of ['merci pour la voiture tout etait parfait', 'Merci beaucoup pour tout', 'Thank you for everything', 'Gracias por todo', 'tout était nickel merci']) assert.equal(isPraise(s), true, s);
for (const s of ['merci', 'ok parfait merci', 'Bonjour je veux louer une voiture merci', 'merci pour votre réponse', 'merci pour la voiture, du 5 au 10 mars', 'c\'est parfait, merci']) assert.equal(isPraise(s), false, s);
assert.equal(t('je peux laisser un avis ou ?'), 'laisser_avis'); assert.match(A('je peux laisser un avis ou ?', 'fr').lines[0]!, /g\.page/); assert.equal(t('vous avez des avis ?'), 'lire_avis');
assert.equal(t('Quel est votre avis sur la Creta ?'), '');
assert.equal(isPraise('merci tout s\'est bien passé'), true); assert.match(A('je veux louer une voiture mais je suis pas rassuré', 'fr').lines.join(' '), /vraie agence/);
// dates et âge
for (const s of ['vom 14. bis 20. Januar', 'van 14 tot 20 januari', 'dal 14 al 20 gennaio', 'j\'arrive le 14 janvier à 2h du matin, retour le 25', 'une voiture le 14 janvier svp ?\njusqu au 20, 45 ans', 'du 14 au 18 janvier']) assert.equal(dateState(s), 'full', s);
for (const s of ['le 14 janvier', 'le 14 janvier, retour à 14h', 'le 14 janvier pour 9 gens']) assert.equal(dateState(s), 'start', s);
for (const [s, n] of [['ich bin 45', 45], ['ik ben 39', 39], ['ho 50 anni', 50], ['ich bin 45 Jahre alt', 45], ['tengo 42 años', 42], ['ik ben 14 dagen daar', null], ['mi hijo de 20 años', null], ['tenho 42 anos', 42]] as const) assert.equal(clientAge(s), n, s);
assert.equal(justHello('Hallo, guten Tag'), true);
// 29/12 (3) : papiers perdus = incident ; « lkraya » = louer ; le retard de vol dit une seule fois ; carte de crédit ; vouvoiement ; âge exact au 1er janvier
for (const s of ['Bonjour, j ai perdu les papiers de la voiture', 'on m\'a volé la carte grise', 'I lost the car papers', 'day3et les papiers']) assert.equal(isDelicate(s), true, s);
for (const s of ['il faut quels papiers ?', 'j\'envoie mes papiers', 'si je perds les papiers, on fait quoi ?']) assert.equal(isDelicate(s), false, s);
for (const s of ['Salam, chhal lkraya ta3 Clio 10 jours ?', 'chhal lkra ta3 loto']) assert.equal(rentalAsked(s), true, s);
assert.equal(unclearNeed('chhal ?'), 'price');
{ const r = 'Pas de souci, donnez-nous votre numéro de vol et on vous attend à l\'arrivée !'; assert.equal(M(r, 'Mon vol a du retard, ça pose problème ?', 'fr'), r); }
assert.equal(t('Do you accept credit card?'), 'paiement'); assert.match(A('Do you accept credit card?', 'en').lines[0]!, /cash.*we will confirm/i);
assert.equal(vouvoie('Pour 20 jours, passe nous voir à l\'agence qu\'on regarde ce qu\'on peut faire pour toi !', 'vous pouvez me faire un prix ?'), 'Pour 20 jours, passez nous voir à l\'agence qu\'on regarde ce qu\'on peut faire pour vous !');
for (const [a, b] of [['Tu peux nous donner tes dates ?', 'Vous pouvez nous donner vos dates ?'], ['Si tu veux, on t\'attend avec ta voiture.', 'Si vous voulez, on vous attend avec votre voiture.'], ['C\'est noté, t\'as quel âge ?', 'C\'est noté, vous avez quel âge ?'], ['Dis-nous quand tu arrives.', 'Dites-nous quand vous arrivez.']] as const) assert.equal(vouvoie(a, 'Bonjour, une voiture ?'), b);
for (const s of ['On passe vous voir à l\'aéroport.', 'Quel est ton budget si tu grignotes ?', 'La voiture est prête, on vous attend.']) assert.equal(vouvoie(s, 'Bonjour'), s, s);   // rien à changer, ou verbe inconnu → phrase d'origine
assert.equal(vouvoie('Tu peux nous donner tes dates ?', 'salut tu peux me faire un prix ?'), 'Tu peux nous donner tes dates ?');
{ const f = (days: number) => { const x = new Date(Date.now() + days * 86_400_000); return `né le ${x.getDate()}/${x.getMonth() + 1}/${x.getFullYear() - 35}`; };   // il aura 35 ans dans … jours
  for (const [d, n] of [[100, 34], [330, 34], [20, 35], [-5, 35], [-200, 35]] as const) assert.equal(birthDateAge(f(d)), n, `${d} j`); }
// 29/12 « vous prenez combien pour la Creta ? » recevait la phrase sur la commission de vente
{ const ids = (t: string, l = 'fr') => A(t, l as never).topics.join();
  const want: Array<[string, string, string?]> = [['Bonjour vous prenez combien pour la creta ?', ''], ['pour vendre ma voiture vous prenez combien ?', 'commission'], ['combien vous prenez sur la vente ?', 'commission'], ['on peut aller a mostaganem avec ?', 'algerie'], ['w nekhles kifach', 'paiement', 'darija_latin'], ['kifach nkhelsek ?', 'paiement', 'darija_latin']];
  for (const [t, w, l] of want) if (ids(t, l) !== w) { console.error('KO', t, '→', ids(t, l)); process.exit(1); } }
console.log('✅ réponses aux questions + langues'); process.exit(0);
