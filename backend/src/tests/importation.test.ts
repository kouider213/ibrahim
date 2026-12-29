import assert from 'node:assert/strict';
import * as I from '../integrations/importation.js';
import { cleanNumber, cleanPhones, phonesText } from '../integrations/company.js';
import { JARVIS4_NAMES } from '../integrations/jarvis4-tools.js';

async function main() {
const T = '2027-03-10';
const O = (x: Partial<I.Order> = {}): I.Order => ({ id: 'a', ref: 'IMP-1', status: 'SEARCHING', client: 'Client Test', phone: '', email: '', city: '', brand: 'Golf', model: '8', year: 2025, fuel: 'essence', budget: null, currency: 'EUR', country: '', deadline: '', photos: [], notesClient: '', created: '2027-03-09T10:00:00Z', ...x });
const P = (x: Partial<I.Priv> = {}): I.Priv => ({ ...I.empty(), ...x });
const al = (o: I.Order, p: I.Priv, rate: number | null = 250) => I.alertsOf(o, p, I.moneyOf(p, rate), T).map(a => a.text).join(' | ');
const line = (amount: number, cur: I.Cur = 'EUR', x: Partial<I.Line> = {}): I.Line => ({ id: 'l', label: 'x', amount, cur, paid: false, direct: false, ...x });

// Marge : ce que le client paie lui-même n'y entre pas ; dinars convertis ; taux inconnu = signalé, jamais deviné
let m = I.moneyOf(P({ price: 3000, lines: [line(1000, 'EUR', { paid: true }), line(250_000, 'DZD'), line(15_000, 'EUR', { direct: true })], pays: [{ id: 'p', d: T, amount: 500, cur: 'EUR' }] }), 250);
assert.deepEqual([m.cost, m.margin, m.direct, m.toPay, m.received, m.due, m.noRate], [2000, 1000, 15_000, 1000, 500, 2500, false]);
m = I.moneyOf(P({ lines: [line(250_000, 'DZD')] }), null); assert.equal(m.noRate, true); assert.equal(m.margin, null); assert.equal(m.due, null);

// 27/12 : son prix habituel remplit le devis, un prix écrit pour ce client passe avant, rien de connu = refus
{ const R = { ...I.DEFAULT_RATES, service: 900 }, q = (service: unknown, r: I.Rates) => I.quoteLines({ price: 15000, transport: 1000, engine: 'petit', service: I.serviceOf(service, r) }, r).at(-1)!.amount;
  assert.equal(q(undefined, R), 900); assert.equal(q('', R), 900); assert.equal(q('700', R), 700); assert.throws(() => q(undefined, I.DEFAULT_RATES), /TON prix/); }

// 27/12 : devis sans réponse, papiers à demander, relance
const Qt = { no: 'D1', d: '2027-03-06', total: 20000 }; assert.match(al(O(), P({ quote: Qt })), /Devis du 06\/03\/2027 sans réponse/); assert.doesNotMatch(al(O(), P({ quote: { ...Qt, d: '2027-03-08' } })), /sans réponse/);
assert.doesNotMatch(al(O(), P({ quote: Qt, pays: [{ id: 'p', d: T, amount: 1, cur: 'EUR' }] })), /sans réponse/); assert.doesNotMatch(al(O({ status: 'PURCHASED' }), P({ quote: Qt })), /sans réponse/);
const ask = I.clientMessage(O(), 'papiers', P({ docs: ['identite'], regime: 'ccr' })); assert.match(ask, /Carte grise/); assert.doesNotMatch(ask, /identité|résidence|connaissement|Reçu/); assert.throws(() => I.clientMessage(O(), 'papiers', P({ docs: ['identite', 'residence', 'facture', 'cartegrise', 'bonetat'] })), /déjà tous/);
assert.match(I.clientMessage(O(), 'relance', P({ quote: Qt })), /devis du 06\/03\/2027/); assert.match(I.clientMessage(O()), /suivi-import/);

// Règle des 3 ans : jusqu'à l'arrivée du bateau
assert.equal(I.ageLimit(P({ firstReg: '2024-04-01' })), '2027-04-01'); assert.equal(I.ageLimit(P({ firstReg: '2024-04-01', regime: 'ccr' })), '2029-04-01');
assert.match(al(O(), P({ firstReg: '2024-04-01', eta: '2027-04-10' })), /Trop vieille/);
assert.match(al(O(), P({ firstReg: '2024-04-01', eta: '2027-03-25' })), /7 j de marge après le bateau/);
assert.equal(al(O(), P({ firstReg: '2026-01-01' })), '');
assert.match(al(O({ fuel: 'Diesel' }), P()), /Diesel/); assert.match(al(O(), P({ resident: false })), /ne réside pas/); assert.equal(al(O(), P({ resident: false, regime: 'ccr' })), '');
assert.match(al(O(), P({ first3y: false })), /déjà importé/);
assert.match(al(O({ status: 'PURCHASED' }), P({ price: 2000 })), /À vérifier avant de payer.*aucun paiement/s);
assert.match(al(O({ status: 'SHIPPING' }), P()), /arrivée du bateau à noter/); assert.match(al(O({ status: 'SHIPPING' }), P({ eta: '2027-03-01' })), /attendu depuis le 01\/03\/2027/);
assert.match(al(O({ status: 'CUSTOMS' }), P()), /6 papiers manquants/);
assert.match(al(O({ status: 'DELIVERED' }), P({ price: 2000 })), /il reste 2000 €/); assert.equal(al(O({ status: 'CANCELLED', fuel: 'diesel' }), P()), '');
assert.equal(al(O({ status: 'FOUND', created: '2026-01-01' }), P({ firstReg: '2026-01-01', resident: true, first3y: true })), '', 'étape changée ailleurs : pas de faux retard');
assert.match(al(O({ status: 'FOUND' }), P({ stage: 'FOUND', stageAt: '2027-02-20' })), /Trouvée depuis 18 jours/);

// Calcul de la douane
const E = { square: 250, official: 150 };
let c = I.calc({ price: '15 000', transport: 1000, service: '500', engine: 'petit' }, I.DEFAULT_RATES, E);
assert.deepEqual([c.base, c.dutyDzd, c.duty, c.total], [16_000, 470_880, 1884, 17_384]); assert.deepEqual([c.service, c.left], [500, -500]);
// 27/12 : son prix comprend déjà le transport et les papiers → jamais compté deux fois ; sans prix, le transport reste dans le total
assert.equal(I.calc({ price: 15000, transport: 1200, service: 5, engine: 'petit' }, I.DEFAULT_RATES, E).left, -1195); assert.equal(I.calc({ price: 15000, transport: 1000, engine: 'petit' }, I.DEFAULT_RATES, E).total, 17_884);
c = I.calc({ price: 10_000, engine: 'gros' }, I.DEFAULT_RATES, { square: null, official: null }); assert.deepEqual([c.duty, c.dutyDzd, c.totalDzd], [12_106, null, null]);
assert.throws(() => I.calc({}, I.DEFAULT_RATES, E)); assert.throws(() => I.calc({ price: 'abc' }, I.DEFAULT_RATES, E));

// 27/12 : annonce à vérifier + devis client
const ad = (x: I.AdIn) => I.checkAd({ carburant: 'essence', mise_en_circulation: '15/06/2026', resident: true, pas_importe_3ans: true, ...x }, T);
assert.equal(ad({}).ok, true); assert.equal(ad({}).limit, '2029-06-15'); assert.equal(ad({ carburant: 'diesel' }).ok, false); assert.equal(ad({ resident: undefined }).ok, null); assert.match(ad({ resident: undefined }).lines.join(), /réside/);
assert.equal(ad({ mise_en_circulation: '01/02/2024' }).ok, false); assert.match(ad({ mise_en_circulation: '01/02/2024' }).lines[0]!, /tolérance/); assert.equal(ad({ mise_en_circulation: '01/05/2024' }).ok, null); assert.equal(ad({ mise_en_circulation: undefined }).ok, null);
assert.equal(ad({ regime: 'ccr', resident: false, moteur: 'petit', mise_en_circulation: '01/02/2024' }).ok, true); assert.equal(ad({ regime: 'ccr', moteur: 'gros', mise_en_circulation: '01/02/2024' }).ok, false); assert.equal(ad({ regime: 'ccr', moteur: 'petit', carburant: 'diesel', mise_en_circulation: '01/02/2024' }).ok, false); assert.equal(ad({ mise_en_circulation: '01/06/2024', date_arrivee: '10/06/2027' }).ok, false);
const ql = I.quoteLines({ price: 15000, transport: 1000, service: 900, engine: 'petit', voiture: 'Golf 8' }, I.DEFAULT_RATES);
assert.deepEqual(ql.map(l => l.amount), [15000, 3150, 900]); assert.match(ql.at(-1)!.label, /transport.*papiers/); assert.doesNotMatch(JSON.stringify(ql) + I.quoteNote(false), /square|marge|bénéfice/i);
assert.throws(() => I.quoteLines({ price: 15000, engine: 'petit' }, I.DEFAULT_RATES), /service/); assert.deepEqual(I.quoteLines({ price: 9000, service: 500, regime: 'ccr' }, I.DEFAULT_RATES).map(l => l.amount), [9000, 500]);
assert.match(I.quoteNote(false), /transport .* compris dans notre service/); assert.match(I.quoteNote(true), /CCR/);

// Saisie : tout est vérifié avant d'écrire
const p = P(); assert.throws(() => I.applyFields(p, { company: 'X', eta: '31/02/2027' })); assert.equal(p.company, undefined);
I.applyFields(p, { eta: '5/4/2027', price: '2 500,50', priceCur: 'DZD', resident: true }); assert.deepEqual([p.eta, p.price, p.priceCur, p.resident], ['2027-04-05', 2500.5, 'DZD', true]);
I.applyFields(p, { price: '', resident: null }); assert.deepEqual([p.price, p.resident], [undefined, null]); assert.throws(() => I.applyFields(p, { firstReg: '2099-01-01' }));

// Le client ne voit ni coût, ni marge, ni date promise
const msg = I.clientMessage(O({ status: 'SHIPPING' })); assert.match(msg, /suivi-import\/IMP-1/); assert.doesNotMatch(msg, /€|marge|\d{2}\/\d{2}\/\d{4}/);
assert.ok(JARVIS4_NAMES.includes('importation'));
assert.match(await I.importationTool({ action: 'regles' }), /PARTICULIERS/);
const J = await import('../integrations/jarvis4-tools.js'); assert.match(String(await J.runJarvis4Tool('importation', { action: 'liste' }, 'houari-1')), /Réservé/);

// Plusieurs numéros
assert.equal(cleanNumber('0551 23 45 67'), '213551234567'); assert.equal(cleanNumber('00 33 6 12 34 56 78'), '33612345678'); assert.equal(cleanNumber('041 23 45 67'), '21341234567'); assert.throws(() => cleanNumber('12345'));
const l = cleanPhones([{ number: '+213551234567', service: 'import' }, { number: '+33612345678', wa: false, call: true, service: 'xx', label: ' Bureau ' }], '32400000000');
assert.deepEqual(l.map(x => [x.service, x.wa, x.call, x.label]), [['import', true, false, ''], ['general', false, true, 'Bureau']]); assert.match(phonesText(l), /Importation : \+213551234567/);
assert.throws(() => cleanPhones([{ number: '+32400000000' }], '32400000000'), /déjà/); assert.throws(() => cleanPhones([{ number: '+213551234567' }, { number: '0551234567' }]), /déjà/); assert.throws(() => cleanPhones([{ number: '+213551234567', wa: false }]), /au moins/);
console.log('✅ importation + numéros'); process.exit(0);
}
void main();
