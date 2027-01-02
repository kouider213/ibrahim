// 02/01/2027 : un seul compte bancaire, changé à un endroit, suivi partout. Numéros inventés (npx tsx --env-file ../.env src/tests/pay-account.test.ts)
import assert from 'node:assert/strict';
import { accountImage, accountText, cleanRib, parseAccount, payRef } from '../integrations/pay-account.js';
import { checkCompany, isRegistered, legalLine } from '../integrations/company.js';
import { hasIban, ibanOf } from '../integrations/iban.js';
const EX = 'ES91 2100 0418 4502 0005 1332', DZ = '00100234567890123456';
assert.equal(cleanRib(EX.replace(/ /g, '').toLowerCase()), EX); assert.equal(cleanRib(EX.replace(/ /g, '-')), EX);
assert.equal(cleanRib(EX.replace('1332', '1333')), null, 'un chiffre faux = refusé'); assert.equal(cleanRib('1234'), null);
assert.equal(cleanRib(DZ), '001 00234 5678901234 56'); assert.equal(cleanRib('001 00234 5678901234 56'), '001 00234 5678901234 56');
for (const t of [EX, DZ, '001 00234 5678901234 56']) assert.ok(hasIban(`Voici : ${t}\nMerci`), 'jamais lu en vocal');
for (const t of ['+33 6 20 00 00 00', 'du 12 au 20 avril 2027, 550 €', 'NIF 001234567890123']) assert.equal(ibanOf(t), null, t);
const a = parseAccount(`mon nouveau compte\nTitulaire : EURL Démo\nIBAN : ${EX}\nBIC / SWIFT : ABCDESMM\nBanque : Banque Démo`)!;
assert.deepEqual([a.rib, a.titulaire, a.bic, a.banque, a.refVirement], [EX, 'EURL Démo', 'ABCDESMM', 'Banque Démo', undefined]);
assert.equal(parseAccount(`IBAN : ${EX.replace('1332', '1333')}, titulaire : X`), null);
assert.match(accountText(a), /^Titulaire : EURL Démo\nIBAN : ES91[\s\S]*BIC \/ SWIFT : ABCDESMM\nBanque : Banque Démo$/); assert.match(accountText({ rib: DZ }), /^RIB : /);
// référence : provisoire → « Service rendu » ; son compte → numéro de réservation ; son réglage gagne
assert.equal(payRef({}, 'AB12CD34'), 'Service rendu'); assert.equal(payRef(a, 'AB12CD34'), 'AB12CD34');
assert.equal(payRef({ ...a, refVirement: 'Location' }, 'AB12CD34'), 'Location'); assert.equal(payRef({ refVirement: 'numéro de réservation' }, 'AB12CD34'), 'AB12CD34');
assert.match(legalLine({ status: 'sarl', numTva: 'XX123' }), /TVA XX123/); assert.ok(isRegistered({ status: 'sarl', numTva: 'XX123' })); assert.ok(!/ES91/.test(legalLine({ status: 'sarl', rib: EX })), 'compte jamais dans la ligne publique');
assert.match(checkCompany({ status: 'aucun', rib: EX }).join(), /titulaire/);
void accountImage(a).then(b => { assert.ok(b.length > 5000); if (process.argv[2]) void import('node:fs').then(f => f.writeFileSync(process.argv[2]!, Buffer.from(b, 'base64'))); console.log('✅ compte bancaire unique'); });
