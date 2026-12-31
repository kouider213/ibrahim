// 31/12 : réservation déjà faite, « appelez-moi », client à l'aéroport, dates en anglais, conditions d'un coup. Phrases inventées.
import assert from 'node:assert/strict';
import { clientAge, dateState, hasBooking, isDelicate, rentalAsked, unclearNeed, wantsCall, wantsCancel } from '../integrations/client-signals.js';
import { answerQuestions } from '../integrations/client-answers.js';
import { firstAuto, nextAuto } from '../integrations/whatsapp-web.js';
void (async () => {
const one = (t: string) => firstAuto({ text: t, last: t, age: clientAge(t), msgs: [], hasMsg: true, full: false, refused: false });
const next = (t: string[], fik: string) => nextAuto({ text: t.join('\n'), last: t.at(-1)!, age: clientAge(t.join('\n')), msgs: [{ me: false, text: t[0]! }, { me: true, text: fik }, { me: false, text: t.at(-1)! }], hasMsg: true, full: false, refused: false });
for (const t of ['Je veux annuler ma réservation', "j'ai réservé une voiture sur votre site, vous confirmez ?", 'Je dois changer mes dates de réservation', 'I booked a car on your website', 'I need to cancel my booking', 'he reservado un coche', 'on a déjà fait une réservation']) {
  assert.ok(hasBooking(t), t); const m = await one(t)!.make(); assert.doesNotMatch(m, /louer|importer|Avec plaisir|25 €|rent, buy|âge/i, m); assert.match(m, /nom|name|nombre/i, m);
}
for (const t of ['je veux faire ma réservation', 'je veux réserver une voiture', "si j'annule ma réservation, l'acompte est rendu ?", 'comment réserver ?', 'on peut annuler ?', 'je veux louer une voiture du 5 au 12 janvier']) assert.ok(!hasBooking(t), t);
assert.ok(wantsCancel('Je veux annuler ma réservation')); assert.ok(!wantsCancel('je veux changer ma réservation'));
const ask = await one('Je veux annuler ma réservation')!.make(), n = next(['Je veux annuler ma réservation', 'au nom de Test, du 5 au 12 janvier'], ask);
assert.equal(n?.step, 'dossier_ok'); assert.match(await n!.make(), /dossier/); assert.equal(next(['Je veux annuler ma réservation', 'merci'], ask), null);
assert.match(await one("Je veux annuler ma réservation, l'acompte est remboursé ?")!.make(), /3 jours/);
// appel
for (const t of ['appelez-moi svp', 'Vous êtes disponible au téléphone ?', 'vous pouvez me rappeler ?', 'call me please', 'عيطلي']) { assert.ok(wantsCall(t), t); assert.equal(unclearNeed(t), 'hello', t); }
for (const t of ['je vous appelle pour une voiture', 'vous êtes disponible en mars ?', "je m'appelle Sami"]) assert.ok(!wantsCall(t), t);
assert.match(await one('Bonjour, rappelez-moi svp')!.make(), /rappelle.*sujet/);
const both = await one('Bonjour, rappelez-moi, je veux louer une voiture')!.make(); assert.match(both, /rappelle/); assert.match(both, /âge/);
// à l'aéroport
for (const t of ["je suis arrivé à l'aéroport, vous êtes où ?", 'I just landed, where are you?', "on est à l'aéroport, où êtes-vous"]) assert.ok(isDelicate(t), t);
for (const t of ["j'arrive à l'aéroport samedi, vous êtes où à Oran ?", 'vous êtes où ?', "vous livrez à l'aéroport ?"]) assert.ok(!isDelicate(t), t);
// dates en anglais
for (const [t, w] of [['from March 3 to March 10', 'full'], ['from the 3rd to the 10th of March', 'full'], ['March 3-10', 'full'], ['arriving April 5th', 'start'], ['du 3 mars au 12 avril', 'full'], ['le 5 mars, 38 ans', 'start'], ['may I ask something', 'none']] as const) assert.equal(dateState(t), w, t);
// conditions et durée
for (const [t, l, re] of [["c'est quoi vos conditions ?", 'fr', /ans minimum.*caution/], ['comment ça marche ?', 'fr', /Nos conditions/], ['how does it work to rent a car?', 'en', /Our terms/], ['combien de jours minimum ?', 'fr', /4 jours minimum/], ['une voiture pour 2 jours ?', 'fr', /4 jours minimum/]] as const) assert.match(answerQuestions(t, l).lines.join(' '), re, t);
assert.equal(answerQuestions("c'est quoi les conditions et la caution ?", 'fr').lines.length, 1);
assert.doesNotMatch(answerQuestions("comment ça marche l'importation ?", 'fr').lines.join(' '), /conditions/); assert.equal(answerQuestions('je la garde pour 2 jours de plus', 'fr').lines.length, 0);
for (const t of ['et si la voiture tombe en panne ?', 'what if the car breaks down? is there a deposit?', 'la clio 5 pour 10 jours', 'je peux aller à Alger avec la voiture ?', 'cc c combien la moins chere ?']) { assert.ok(rentalAsked(t), t); assert.equal(unclearNeed(t), null, t); }
for (const [t, l, re] of [['et si je tombe en panne ?', 'fr', /dépanne et on remplace/], ['Que faites-vous en cas de panne ?', 'fr', /remplace/], ['what if the car breaks down?', 'en', /replace the car/]] as const) assert.match(answerQuestions(t, l).lines.join(' '), re, t);
for (const t of ['je suis en panne, vous pouvez venir ?', 'la voiture est en panne ?']) assert.doesNotMatch(answerQuestions(t, 'fr').lines.join(' '), /En cas de panne/, t);
const { noFalsePromise, onlyAsksAgain } = await import('../integrations/client-brief.js');
assert.equal(noFalsePromise('On arrive ! Vous êtes à quelle porte ?'), "On prévient l'équipe tout de suite. Vous êtes à quelle porte ?");
assert.equal(noFalsePromise("C'est noté, on vous appelle tout de suite pour en parler."), "C'est noté, on vous rappelle dès que possible pour en parler."); assert.equal(noFalsePromise('Quand on arrive à Oran, tout est prêt.'), 'Quand on arrive à Oran, tout est prêt.');
assert.ok(onlyAsksAgain("Indiquez-nous vos dates et l'âge du conducteur svp.")); assert.ok(!onlyAsksAgain('Oui, on livre à l\'aéroport. Donnez-nous vos dates.'));
console.log('✅ dossier client'); process.exit(0);
})();
