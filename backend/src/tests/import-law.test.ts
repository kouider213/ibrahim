// La loi d'importation suivie toute seule : ce qui a le droit de changer le site, et ce qui ne l'a pas. Sans réseau, sans base, sans IA.
import assert from 'node:assert/strict';
import * as L from '../integrations/import-law.js';
import { adLetter, IMPORT_IDS } from '../marketing/import-ads.js';
import { checkAd } from '../integrations/importation.js';

async function main() {
const c = (key: L.LawKey, to: number | boolean, quote: string, site = 'www.tsa-algerie.com'): L.Claim => ({ key, to, quote, url: `https://${site}/a`, site, d: '2027-02-01' });
const ok = (key: L.LawKey, to: number | boolean, q: string) => L.proven(c(key, to, q), `Titre. Avant. ${q} Après.`);
// Vraies formes de phrases
assert.ok(ok('electrique', 90, "Les véhicules électriques bénéficient désormais d'une réduction de 90 % des droits de douane."));
assert.ok(ok('petit', 40, 'La réduction passe à 40 % pour les véhicules essence de cylindrée inférieure ou égale à 1 800 cm3.'));
assert.ok(ok('gros', 10, 'Une réduction de 10 % s’applique aux véhicules de cylindrée supérieure à 1 800 cm3.'));
assert.ok(ok('age', 5, 'Les particuliers peuvent maintenant importer un véhicule de moins de cinq ans depuis le 1er février.'));
assert.ok(ok('cc', 2, 'Le seuil de cylindrée est relevé à 2 000 cm3 pour les véhicules à essence.'));
assert.ok(ok('diesel', true, 'Les véhicules diesel de moins de trois ans sont désormais autorisés à l’importation.'));
assert.ok(ok('open', false, "L'importation des véhicules de moins de 3 ans est suspendue à compter de ce jour."));
assert.ok(ok('ageCcr', 7, 'Avec un certificat de changement de résidence (CCR), le véhicule peut avoir jusqu’à 7 ans.'));
// Refusées : projet, chiffre absent, phrase inventée, mauvais sujet, sens contraire, valeur folle
assert.ok(!ok('age', 5, 'Le projet de loi propose de passer à des véhicules de moins de cinq ans pour les particuliers.'));
assert.ok(!ok('age', 5, 'Les véhicules de moins de cinq ans pourraient être autorisés pour les particuliers.'));
assert.ok(!ok('electrique', 90, 'Les véhicules électriques bénéficient d’une réduction importante des droits, en % du prix.'));
assert.ok(!L.proven(c('age', 5, 'Les particuliers peuvent importer un véhicule de moins de cinq ans.'), 'Un article qui dit tout autre chose sur les voitures.'));
assert.ok(!ok('age', 5, 'Pour un changement de résidence, le véhicule doit avoir moins de 5 ans à la date du retour.'));
assert.ok(!ok('diesel', true, 'Les véhicules diesel de moins de trois ans ne sont pas autorisés à l’importation.'));
assert.ok(!ok('petit', 400, 'La réduction est de 400 % pour les véhicules de cylindrée inférieure à 1 800 cm3.'));
assert.ok(!ok('petit', 20, 'La réduction est de 20 % pour les véhicules dont la cylindrée est supérieure à 1 800 cm3.'));
// Deux journaux différents ou une source officielle
const q = 'x'; assert.ok(!L.enough([c('age', 5, q)])); assert.ok(!L.enough([c('age', 5, q, 'tsa-algerie.com'), c('age', 5, q)]));
assert.ok(L.enough([c('age', 5, q), c('age', 5, q, 'www.algerie-eco.com')])); assert.ok(L.enough([c('age', 5, q, 'www.aps.dz')])); assert.ok(!L.enough([c('age', 5, q, 'faux-aps.dz.example.com')]));
// Sujet : l'Algérie, pas la Chine ni les États-Unis
assert.ok(L.aboutLaw('Voiture de moins de 3 ans importée : ce qui change', "En Algérie, la douane applique un nouveau décret sur l'importation des véhicules."));
assert.ok(!L.aboutLaw('Etats-Unis : les importations de voitures chinoises interdites', 'Une loi américaine interdit ces véhicules.'));
assert.ok(!L.aboutLaw('Transport de voyageurs : les opérateurs en grève', "En Algérie, l'importation de véhicules et la douane sont citées."));
// Fiche abîmée = règle connue ; taux recalculé ; annulation exacte
const l = L.cleanLaw({ petit: 999, age: 4, diesel: 'oui', log: 'x', doubt: { key: 'zz' }, checked: 'hier' }); assert.deepEqual([l.petit, l.age, l.diesel, l.log.length, l.doubt, l.checked], [50, 4, false, 0, null, '2026-12-27']);
assert.deepEqual(L.cleanLaw(null), L.DEFAULT_LAW);
assert.equal(L.scaleRate(19.62, 'petit', 50, 50, 19.62), 19.62); assert.equal(L.scaleRate(19.62, 'petit', 50, 0, 19.62), 39.24); assert.equal(L.scaleRate(L.scaleRate(19.62, 'petit', 50, 25, 19.62), 'petit', 25, 50, 19.62), 19.62);
assert.equal(L.scaleRate(0, 'petit', 100, 50, 19.62), 19.62);
// Pubs : lettres, et celles qui disent une règle changée
assert.equal(adLetter('import-douane'), 'F'); assert.equal(adLetter(IMPORT_IDS[14]!), 'O'); assert.equal(adLetter('zz'), '');
assert.deepEqual(L.staleAds(L.DEFAULT_LAW), []); assert.deepEqual(L.staleAds({ ...L.DEFAULT_LAW, petit: 40 }), ['import-douane']);
for (const ids of Object.values(L.ADS_SAY)) for (const id of ids!) assert.ok(IMPORT_IDS.includes(id), id);
// Vérification d'une annonce : règles d'aujourd'hui inchangées
assert.equal(checkAd({ carburant: 'essence', mise_en_circulation: '2025-06-15', resident: true, pas_importe_3ans: true }, '2026-12-27').ok, true);
assert.equal(checkAd({ carburant: 'diesel', mise_en_circulation: '2025-06-15', resident: true, pas_importe_3ans: true }, '2026-12-27').ok, false);
const xml = '<rss><channel><item><title><![CDATA[Loi &amp; voiture]]></title><link>https://a.dz/x</link><pubDate>Mon, 14 Dec 2026 10:00:00 +0000</pubDate><description>Texte</description><source url="https://www.algerie360.com">A</source></item></channel></rss>';
assert.deepEqual(L.parseFeed(xml, 's'), [{ title: 'Loi & voiture', url: 'https://a.dz/x', site: 'www.algerie360.com', d: '2026-12-14', text: 'Texte' }]);
assert.match(L.lawText(L.DEFAULT_LAW), /Petit moteur|petit moteur/); assert.match(L.lawText(L.DEFAULT_LAW), /Diesel : refusé/);
console.log("✅ loi d'importation");
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
