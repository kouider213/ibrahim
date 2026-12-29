import assert from 'node:assert/strict';
import * as R from '../integrations/rental-rules.js';
import { ORIGIN, cleanCond, condLines, condText, withPay } from '../integrations/agencies-core.js';
// 29/12 Kouider : « un truc que je peux activer directement via Dzaryx et qui va le changer partout sans erreur »
for (const m of ['active le paiement libre', 'Active le paiement libre stp', 'Dzaryx, mets le paiement libre', 'laisse les clients payer comme ils veulent', 'les clients peuvent payer comme ils veulent', 'on accepte tous les moyens de paiement', 'active en plus le paiement libre']) assert.equal(R.payOrder(m), 'free', m);
for (const m of ["remets l'acompte", 'remets l’acompte', 'désactive le paiement libre', 'enlève le paiement libre', 'plus de paiement libre', 'remets le paiement normal']) assert.equal(R.payOrder(m), 'normal', m);
for (const m of ['le paiement libre est activé ?', 'est-ce que le paiement libre est activé', "c'est quoi le paiement libre ?"]) assert.equal(R.payOrder(m), 'see', m);
for (const m of ["n'active pas le paiement libre", 'plus tard je compte faire en sorte que les clients puissent payer comme ils veulent', 'le client a payé', "combien d'acompte pour Ali ?", 'paiement reçu 200 €', "l'acompte de Karim est arrivé", 'bonjour']) assert.equal(R.payOrder(m), null, m);

const off = R.cleanRules({}), on = R.cleanRules({ cond: { pay: 'free' } });
assert.equal(R.cleanRules({ cond: { pay: 'x' } }).cond?.pay, undefined);
const TXT = ['Acompte de 3 jours pour confirmer.', "Non, aucune caution n'est bloquée sur votre compte. Un acompte de 3 jours suffit pour bloquer le véhicule.", 'Un acompte équivalent à 3 jours de location est demandé pour confirmer et bloquer votre véhicule. Ce montant est déduit du prix total lors de la remise des clés.', 'A 3-day deposit to confirm.', 'Anticipo de 3 días de alquiler para confirmar, descontado del total.', 'تسبيق 3 أيام كراء للتأكيد، يُخصم من المجموع.', "Pour la location, un acompte bloque la réservation, le reste à la prise."];
R.useRulesForTest(on);
assert.equal(R.condFor(null).advance, 0); assert.match(R.rulesPrompt(), /AUCUN acompte obligatoire/); assert.doesNotMatch(R.rulesPrompt(), /acompte de 3 jours|acompte par virement/i);
for (const t of TXT) { const o = R.ruleText(t); assert.doesNotMatch(o, /3 (?:jours|d[íi]as|أيام)|3-day|montant est déduit|acompte|تسبيق|anticipo/i, o); assert.match(o, /instant|فوري/i, o); }
assert.match(R.ruleText(TXT[1]!), /^Non, aucune caution/);
for (const t of ['Annulation plus de 3 jours avant le départ : acompte remboursé ou reporté.', "Un acompte peut être demandé (par exemple 50% du prix estimé ou du montant convenu)."]) assert.equal(R.ruleText(t), t);   // annulation, commande de voiture : rien ne bouge
const c = withPay({ ...ORIGIN, ...cleanCond({ pay: 'free' }) });
for (const l of ['fr', 'en', 'es', 'ar'] as const) { assert.equal(condLines(c, l).length, 6); assert.match(condLines(c, l)[1]!, /instant|فوري/i); }
R.useRulesForTest(off);
for (const t of TXT) assert.equal(R.ruleText(t), t);
assert.equal(R.condFor(null).advance, 3); assert.match(R.rulesPrompt(), /acompte par virement bancaire instantané, le reste en espèces/); assert.equal(condText('Acompte requis', ORIGIN), 'Acompte requis');
console.log('✅ interrupteur paiement'); process.exit(0);
