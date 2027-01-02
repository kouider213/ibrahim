// 02/01/2027 : suivi des réservations + étude des jours (npx tsx --env-file ../.env src/tests/resa-suivi.test.ts)
import assert from 'node:assert/strict';
import { claimsAvailability, claimsBooked } from '../integrations/no-dispo.js';
import { siteAck, nextStep, stepText, waitStep, waitText, otherCarText, bankText, proofText, bankWish, PROMISED, longDay, type Resa, type Seen } from '../integrations/resa-suivi.js';
import { ibanOf } from '../integrations/iban.js';
import { awaitsDeposit, isHeld } from '../integrations/hold.js';
import { DEFAULT_RULES, useRulesForTest } from '../integrations/rental-rules.js';
useRulesForTest(DEFAULT_RULES);
import { verdict, reaction, studyText, busyHours, type DayRow } from '../marketing/etude-jour.js';
import { badLesson } from '../marketing/tiktok-growth.js';
const fr = `Bonjour, je viens de faire une demande de réservation sur votre site.\n\n*Véhicule :* Berlingo\n*Départ :* lundi 19 avril 2027\n*Retour :* jeudi 29 avril 2027\n*Durée :* 10 jours\n*Total estimé :* 550 € (+ options sur demande)\n\n*Nom :* DUPONT jean\n*Âge :* 40 ans\n\nVol AH1234 à 21:00\n\n*Référence :* ABCD1234\nSuivi : https://fikconciergerie.com/suivi/aaaaaaaa-0000-4000-8000-000000000000`;
const a = siteAck(fr)!;
assert.match(a, /^Bonjour Dupont Jean, ici FIK Conciergerie/); assert.match(a, /🚗 Berlingo\n📅 Du lundi 19 avril 2027 au jeudi 29 avril 2027\n💰 Total estimé : 550 €\n✈️ Vol AH1234/); assert.match(a, /suivi\/aaaaaaaa/);
assert.doesNotMatch(a, /disponible|25 €|55 €|Houari/i); assert.equal(siteAck('Bonjour, vous avez une voiture ?'), null);
assert.match(siteAck('Hello, I have just sent a booking request on your website.\n\n*Vehicle :* Clio\n*Pick-up :* Monday 1 March 2027\n*Return :* Friday 5 March 2027')!, /^Hello, this is FIK/);
assert.match(siteAck('السلام عليكم، أرسلت الآن طلب حجز عبر موقعكم.\n\n*السيارة :* Clio\n*الانطلاق :* 1 مارس\n*العودة :* 5 مارس')!, /تم تسجيل طلبك/);
const b = (o: Partial<Resa> = {}): Resa => ({ id: 'x', car_id: null, client_name: 'jean DUPONT', client_phone: '+33600000000', client_lang: 'fr', start_date: '2027-04-19', end_date: '2027-04-29', status: 'CONFIRMED', final_price: 550, paid_amount: 0, client_price_per_day: 55, currency: 'EUR', notes: null, created_at: '2027-01-02T10:00:00Z', ...o });
const D = 86_400_000, t0 = Date.parse('2027-01-02T10:00:00Z'), st = (o: Partial<Resa>, s: Seen, d: string, now = Date.parse(`${d}T10:00:00Z`), adv = 3) => nextStep(b(o), s, d, now, adv);
assert.equal(st({ status: 'PENDING' }, {}, '2027-04-18'), null);
assert.equal(st({}, { conf: t0 }, '2027-01-03'), null); assert.equal(st({}, { conf: t0 }, '2027-01-04'), 'acompte1');
assert.equal(st({}, { conf: t0, acompte1: t0 + 2 * D }, '2027-01-06'), null); assert.equal(st({}, { conf: t0, acompte1: t0 + 2 * D }, '2027-01-09'), 'acompte2'); assert.equal(st({}, { conf: t0, acompte1: 1, acompte2: 1 }, '2027-02-09'), null);
assert.equal(st({}, { conf: t0 }, '2027-01-04', undefined, 0), null);   // pas d'acompte chez ce propriétaire
assert.equal(st({ paid_amount: 165 }, { conf: t0 }, '2027-01-03'), 'acompte_ok'); assert.equal(st({ paid_amount: 165 }, { conf: t0, acompte_ok: 1 }, '2027-01-20'), null);
assert.equal(st({ paid_amount: 165 }, { acompte_ok: 1 }, '2027-04-12'), 'j7'); assert.equal(st({ paid_amount: 165 }, { acompte_ok: 1, j7: 1 }, '2027-04-18'), 'j1'); assert.equal(st({ paid_amount: 165 }, { acompte_ok: 1, j1: 1, j7: 1 }, '2027-04-18'), null);
// sans acompte : jamais « votre voiture vous attend », un seul dernier rappel dans la dernière semaine
assert.equal(st({}, { conf: t0, acompte1: 1, acompte2: 1 }, '2027-04-13'), 'acompte3'); assert.equal(st({}, { acompte3: 1 }, '2027-04-15'), null); assert.equal(st({}, { acompte3: 1 }, '2027-04-18'), null);
assert.equal(st({}, {}, '2027-04-18', undefined, 0), 'j1');   // pas d'acompte demandé : suivi normal
// règle du 02/01/2027 : acceptée ≠ bloquée
const T = '2027-01-02'; assert.ok(awaitsDeposit(b(), T)); assert.ok(!isHeld(b(), T)); assert.ok(isHeld(b({ paid_amount: 165 }), T)); assert.ok(isHeld(b({ payment_status: 'PAID' }), T)); assert.ok(isHeld({ ...b(), rented_by: 'Houari' }, T));
assert.ok(isHeld(b(), '2027-04-19')); assert.ok(isHeld(b({ status: 'ACTIVE' }), T)); assert.ok(!isHeld(b({ status: 'PENDING' }), T)); assert.ok(!awaitsDeposit(b({ status: 'PENDING' }), T)); assert.ok(!isHeld(b({ status: 'REJECTED' }), T));
assert.match(stepText(b(), 'acompte1', 3), /pas encore bloqué/); assert.match(stepText(b(), 'acompte3', 3), /n'est donc pas bloqué/);
for (const l of ['fr', 'en', 'es', 'ar']) { assert.doesNotMatch(otherCarText(b({ client_lang: l }), 'Berlingo'), /undefined|Houari/); assert.match(bankText(b({ client_lang: l, id: '39d5c0af-0000' }), 'IBAN TEST', 165, 'Service rendu'), /165[\s\S]*IBAN TEST[\s\S]*Service rendu/); }
assert.equal(st({}, {}, '2027-04-20'), 'plus1'); assert.equal(st({}, {}, '2027-04-22'), null); assert.equal(st({}, {}, '2027-04-28'), 'retour'); assert.equal(st({}, { retour: 1 }, '2027-04-28'), null);
assert.match(stepText(b(), 'acompte1', 3), /acompte de 3 jours \(165 €\), déduit du total/); assert.match(stepText(b({ paid_amount: 165 }), 'acompte_ok', 3), /paiement de 165 €.*\n?[\s\S]*385 €/);
assert.doesNotMatch(stepText(b({ paid_amount: 550 }), 'j1', 3), /Reste/); assert.match(stepText(b({ notes: '📍 Prise : Aéroport d\'Oran\n✈️ Vol AH1234 arrivée : 21:00' }), 'j7', 3), /à l'aéroport d'Oran.*AH1234, arrivée à 21:00/);
for (const l of ['fr', 'en', 'es', 'ar']) for (const s of ['acompte_ok', 'acompte1', 'acompte2', 'acompte3', 'j7', 'j1', 'plus1', 'retour'] as const) { const t = stepText(b({ client_lang: l }), s, 3); assert.doesNotMatch(t, /undefined|NaN|Houari|disponible|\d{4}-\d\d-\d\d|null/, `${l} ${s}`); }
assert.equal(longDay('2027-03-01'), 'lundi 1er mars');
const w = (h: number, s: Seen = {}) => waitStep(b({ status: 'PENDING' }), s, '2027-01-03', t0 + h * 3_600_000);
assert.equal(w(1), null); assert.equal(w(3), 'att1'); assert.equal(w(3, { att1: 1 }), null); assert.equal(w(30, { att1: 1 }), 'att2'); assert.equal(w(80, { att1: 1, att2: 1 }), 'att3'); assert.equal(w(200, { att3: 1 }), null);
assert.ok(PROMISED.test('Le Berlingo est bien disponible')); assert.ok(!PROMISED.test('On vérifie et on vous répond ici')); assert.match(waitText(b(), true, t0 + 6 * 3_600_000), /en attente » depuis 6 h/);
// ── étude : un écart de hasard n'est jamais annoncé comme sûr
const one = [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, v: day === 4 ? 621 : 680 })); assert.equal(verdict(one).sure, false);
const many = Array.from({ length: 42 }, (_, i) => ({ day: i % 7, v: 600 + (i * 37 % 90) })); assert.equal(verdict(many).sure, false);
const real = Array.from({ length: 42 }, (_, i) => ({ day: i % 7, v: (i % 7 === 5 ? 1400 : 600) + (i * 37 % 90) })), v = verdict(real); assert.equal(v.best, 5); assert.equal(v.sure, true);
assert.equal(verdict([]).best, null); assert.equal(verdict([{ day: 1, v: 0 }, { day: 2, v: 0 }]).best, null);
const p = (at: string, title: string, likes: number, plays = 700) => ({ at, title, plays, likes, comments: 0, shares: 0, saves: 0 }); assert.equal(reaction(p('2027-01-01T19:30:00Z', 'x', 7)), 10);
const rows: DayRow[] = Array.from({ length: 28 }, (_, i) => ({ d: new Date(Date.parse('2027-01-01T12:00:00Z') - i * D).toISOString().slice(0, 10), visitors: 10, car: 2, site: 0, wa: i % 2, tt: 0, social: 1, countries: [['FR', 6], ['DZ', 4]] as Array<[string, number]>, hours: i % 2 ? [20] : [] }));
const full = studyText(rows, [p('2027-01-01T19:30:00Z', 'Importer sa voiture 🚗 #oran', 12), p('2026-12-31T19:30:00Z', 'Autre', 1)], 'Pays : FR 46 % · Âges : 35-44 37 %', true);
assert.match(full, /14 demandes : WhatsApp 14/); assert.match(full, /France 60 %, Algérie 40 %/); assert.match(full, /Importer sa voiture/); assert.doesNotMatch(full, /NaN|undefined|—/);
assert.match(studyText(rows, [p('2027-01-01T19:30:00Z', 'Importer', 12)], undefined, false), /^📈 Étude d'hier, vendredi 1er janvier\n• Pub « Importer » : 700 vues/); assert.equal(busyHours(rows)?.pct, 100); assert.equal(studyText([], [], undefined, true), '');
assert.ok(badLesson('La prochaine fois, affiche le prix dès le début.', 15)); assert.ok(!badLesson('Garde cette accroche, elle parle de la famille.', 15));
for (const t of ['Envoyez-moi votre RIB svp', 'Bonjour, quelles sont vos coordonnées bancaires ?', 'Comment je fais pour vous verser l\'acompte ?', 'Can you send your bank details?', 'je n\'ai pas encore fait le virement, envoyez le rib', 'Sus datos bancarios por favor']) assert.equal(bankWish(t), 'rib', t);
// 02/01/2027 Kouider : « toujours demander la preuve du virement », dans chaque langue ; et jamais « réservé » avant l'argent
for (const l of ['fr', 'en', 'es', 'ar']) for (const x of [bankText(b({ client_lang: l }), 'IBAN TEST', 165, 'Service rendu'), proofText(b({ client_lang: l }))]) { assert.match(x, /preuve du virement|proof of transfer|justificante|إثبات التحويل/, x); assert.ok(!claimsBooked(x) && !claimsAvailability(x), x); assert.doesNotMatch(x, /undefined|Houari/); }
for (const t of ['J\'ai fait le virement ce matin', 'Le virement est fait', 'je viens de faire le virement de l\'acompte', 'Voici la preuve de virement', 'I have sent the deposit', 'C\'est bon j\'ai payé l\'acompte']) assert.equal(bankWish(t), 'paye', t);
for (const t of ['Je ferai le virement demain', 'Je n\'ai pas encore payé l\'acompte', 'Merci beaucoup', 'Vous avez une Clio ?', 'Quand je vais faire le virement, la voiture est à moi ?', 'J\'arrive à 15h']) assert.equal(bankWish(t), null, t);
const EX = 'ES91 2100 0418 4502 0005 1332';   // IBAN d'exemple public
assert.equal(ibanOf(`Titulaire : X\nIBAN : ${EX}\nBIC / SWIFT : ABCDESMM`), EX.replace(/ /g, '')); assert.equal(ibanOf(`${EX.replace(/ /g, '')} BIC ABCD`), EX.replace(/ /g, ''));
assert.equal(ibanOf('ES92 2100 0418 4502 0005 1332'), null); assert.equal(ibanOf('Bonjour, la Clio du 12 au 20 avril, 550 €. Réf AB12CD34'), null);
console.log('✅ resa-suivi + étude'); process.exit(0);
