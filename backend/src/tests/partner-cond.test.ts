/** 20/12 : conditions par partenaire, par type d'offre et par offre (« les voitures pas chères dès 18 ans »). Sans base. */
import assert from 'node:assert';
import { cleanRules, useRulesForTest, usePartnerCarsForTest, minAgeFor, passportFor, condFor, minAgeAny, carsForAge, ruleText } from '../integrations/rental-rules.js';
import { cleanOfferCond, cleanTypeConds, effectiveCond, condSummary } from '../integrations/partner-cond.js';
// nettoyage : âge hors 18-80 ignoré, champs vides ignorés, rien de réglé = null
assert.equal(cleanOfferCond({ min_age: 16 }), null);
assert.deepEqual(cleanOfferCond({ min_age: '18', passport: false, deposit: '' }), { min_age: 18, passport: false });
assert.deepEqual(cleanTypeConds({ vehicle: { min_age: 25 }, property: { deposit: 20000, cur: 'DZD' }, bidon: { min_age: 30 } }), { vehicle: { min_age: 25 }, property: { deposit: 20000, cur: 'DZD' } });
// partenaire : véhicules 25 ans ; la petite voiture : 18 ans ; le jet-ski suit « activités »
const p = { cond: cleanTypeConds({ vehicle: { min_age: 25, deposit: 300 }, activity: { min_age: 21, note: 'Gilet obligatoire' } }) };
assert.deepEqual(effectiveCond(p, { type: 'vehicle', cond: { min_age: 18 } }), { min_age: 18, deposit: 300 });
assert.deepEqual(effectiveCond(p, { type: 'vehicle' }), { min_age: 25, deposit: 300 });
assert.deepEqual(effectiveCond(p, { type: 'property' }), {});
assert.match(condSummary(effectiveCond(p, { type: 'activity' }), 'activity').join(', '), /21 ans minimum, Gilet obligatoire/);
// chaîne des règles : PARC > offre/partenaire > ville > générale
useRulesForTest(cleanRules({ min_age: 35, passport: true, cars: { c3: { name: 'Clio', min_age: 30 } } }));
usePartnerCarsForTest({ c1: { name: 'Picanto', min_age: 18, passport: false, deposit: 100 }, c2: { name: 'Creta', min_age: 25 }, c3: { name: 'Clio', min_age: 20 } });
assert.equal(minAgeFor('c1'), 18); assert.equal(passportFor('c1'), false); assert.equal(condFor('c1').deposit, 100);
assert.equal(minAgeFor('c2'), 25); assert.equal(passportFor('c2'), true);
assert.equal(minAgeFor('c3'), 30, 'l\'exception du PARC passe avant le partenaire');
assert.equal(minAgeFor('autre'), 35);
assert.equal(minAgeAny(), 18, 'un client de 18 ans n\'est pas refusé : la Picanto l\'accepte');
assert.deepEqual(carsForAge(19).map(c => c.name).sort(), ['Picanto']);
assert.deepEqual(carsForAge(26).map(c => c.name).sort(), ['Creta', 'Picanto']);
assert.match(ruleText('Âge minimum : 35 ans.', 'c1'), /18 ans/);
assert.equal(ruleText('Âge minimum : 35 ans.', 'autre'), 'Âge minimum : 35 ans.');
console.log('✅ conditions par partenaire et par offre');
process.exit(0);
