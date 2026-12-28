// 28/12 : bilan de pub comparé au même âge, leçon « trop courte » refusée, fin de mesure recontrôlée avant d'alerter
import assert from 'node:assert/strict';
import { badLesson, sameAgeMedian } from '../marketing/tiktok-growth.js';
import { announcesEnd, stillTrue } from '../integrations/business-mentor.js';
void (async () => {
  assert.equal(sameAgeMedian([592, 631, 600, 682, 662, 708].map(plays => ({ plays }))), 662);
  assert.equal(sameAgeMedian([{ plays: 5 }]), null);
  assert.ok(badLesson("Elle n'a pas marché parce qu'elle est trop courte", 11));
  assert.ok(badLesson('garde le port mais allonge la vidéo', 11));
  assert.ok(badLesson('ajoute un appel clair avec le numéro de Kouider', 30));
  assert.ok(!badLesson('Elle est trop longue, coupe à 15 secondes', 48));
  assert.ok(!badLesson('Montre la voiture dès la première image', 11));
  const visa = { title: "Fin de l'exemption de visa pour les binationaux franco-algériens", country: 'Algérie', what: "La mesure dérogatoire permettant aux binationaux d'entrer en Algérie avec un passeport étranger valide et des documents algériens périmés sans visa s'arrête le 31 décembre 2026." };
  assert.ok(announcesEnd(visa));
  assert.ok(!announcesEnd({ title: 'Nouveau vol Lille-Oran', what: 'Air Algérie ouvre une ligne en mars.' }));
  assert.equal(await stillTrue(visa, async () => '{"verdict":"prolonge"}'), false);
  assert.equal(await stillTrue(visa, async () => ''), false);
  assert.equal(await stillTrue(visa, async () => '{"verdict":"confirme"}'), true);
  if (process.argv[2] === 'web') console.log('recherche réelle, envoyée ?', await stillTrue(visa));
  console.log('OK bilan-veille'); process.exit(0);
})();
