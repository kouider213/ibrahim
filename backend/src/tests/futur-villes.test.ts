/** 20/12 : le jour où une ville d'Espagne ouvre, messages, reçus et rappels suivent ; avec Oran seul, rien ne bouge. Aucune écriture, aucun envoi. */
import assert from 'node:assert/strict';
import { ORIGIN, PRESETS, setAgencyState } from '../integrations/agencies-core.js';
async function main() {
  const CL = await import('../integrations/client-lang.js'), ND = await import('../integrations/no-dispo.js'), wa = await import('../integrations/whatsapp-web.js');
  const R = await import('../integrations/rental-rules.js'), { receiptData } = await import('../integrations/phase5-finance.js'), { generateSoldeMessage } = await import('../queue/jobs/proactive-jobs.js');
  const { isBookingRequest } = await import('../integrations/whatsapp.js');
  R.useRulesForTest(R.DEFAULT_RULES); setAgencyState(null);
  // 1. langue : l'espagnol est reconnu, les autres ne bougent pas
  for (const t of ['Hola, quiero alquilar un coche del 3 al 8 de enero', 'Buenos días, ¿cuánto cuesta el Clio?', 'hola precio por favor', 'Tengo 40 años, gracias', 'Necesito un coche en el aeropuerto']) assert.equal(CL.detectClientLang(t), 'es', t);
  for (const [t, l] of [['Bonjour, une voiture disponible du 3 au 8 ?', 'fr'], ['18 hata 22 décembre', 'darija_latin'], ['salam chhal la clio', 'darija_latin'], ['Hello, how much for a car from 3 to 8 January?', 'en'], ['واش كاين طوموبيل', 'darija_ar'],
    ['merci', 'fr'], ['ok', 'fr'], ['Je suis disponible demain', 'fr'], ['j\'ai 40 ans, merci', 'fr'], ['Salam rani nheb nekri loto', 'darija_latin'], ['Do you have a car available?', 'en'], ['', 'fr']] as const) assert.equal(CL.detectClientLang(t), l, t);
  // 2. textes tout prêts : chacun dans sa langue, et jamais une dispo promise
  for (const t of [ND.checkingText('es'), ND.fullText('es'), CL.askDatesAge('es'), wa.declineText('es'), wa.firstContactText('es', true, true, true)]) { assert.equal(CL.detectClientLang(t), 'es', t); assert.ok(!ND.claimsAvailability(t), t); }
  for (const t of [wa.declineText('en'), wa.firstContactText('en', true, true, false)]) assert.equal(CL.detectClientLang(t), 'en', t);
  assert.ok(ND.FULL_RE.test(ND.fullText('es'))); assert.match(wa.declineText('es'), /35 años/); assert.match(wa.declineText('en'), /\b35\b/);
  assert.equal(wa.declineText(wa.readyLang('bonjour')), wa.declineText(false)); assert.equal(wa.declineText(wa.readyLang('salam wach kayen')), wa.declineText('dz')); assert.equal(wa.declineText(wa.readyLang('السلام عليكم')), wa.declineText(true));
  assert.match(wa.firstContactText(false, true, false, false), /^Bonjour, ici FIK[\s\S]*vos dates/); assert.match(wa.firstContactText('dz', true, true, false), /^Salam, hna FIK/);
  assert.equal(wa.clientAge('Tengo 40 años'), 40); assert.equal(wa.clientAge('j\'ai 24 ans'), 24); assert.equal(wa.clientAge('2 coches 5 plazas'), null);
  assert.ok(wa.hasDates('del 3 al 8 de enero')); assert.ok(wa.hasDates('du 3 au 8')); assert.ok(!wa.hasDates('hola, quiero alquilar un coche')); assert.ok(isBookingRequest('quiero alquilar un coche')); assert.ok(!isBookingRequest('hola'));
  // 3. reçu et rappel : Oran en euros, argent vraiment reçu
  const b = { id: 'abcd1234-1', client_name: 'Essai', start_date: '2026-11-01', end_date: '2026-11-05', nb_days: 4, final_price: 120, paid_amount: 90, payment_status: 'PAID', status: 'COMPLETED', currency: 'EUR', car_id: 'c1', cars: { name: 'Clio Test' } };
  let r = receiptData(b); assert.deepEqual([r.days, r.total, r.paid, r.due, r.status, r.place], [4, '120 €', '120 €', '0 €', 'payé en entier', 'Oran, Algérie']);
  r = receiptData({ ...b, start_date: '2099-01-01', end_date: '2099-01-05', status: 'CONFIRMED', payment_status: 'PARTIAL' }); assert.deepEqual([r.paid, r.due, r.status], ['90 €', '30 €', 'acompte reçu, solde à payer']);
  assert.match(receiptData({ ...b, currency: 'DZD', final_price: 30000 }).total, /DA$/);
  assert.match(generateSoldeMessage('Essai', 50, 'Clio', 1, 2, 'c1', 'EUR'), /50 €[\s\S]*Fik Conciergerie Oran$/);
  // 4. Alicante ouverte, avec ses conditions : la ville et la caution suivent, Oran ne change pas
  const alc = PRESETS.find(p => p.id === 'alicante')!;
  setAgencyState({ list: [{ ...alc, address: 'Calle Ejemplo 1, Alicante', min_age: 25, cond: { deposit: 300 } }], cars: { c2: 'alicante' }, hidden: [] });
  assert.match(receiptData({ ...b, car_id: 'c2' }).place, /Alicante, Espagne/); assert.equal(receiptData(b).place, 'Oran, Algérie');
  assert.match(generateSoldeMessage('Essai', 50, 'Clio', 2, 3, 'c2', 'EUR'), /Fik Conciergerie Alicante$/); assert.match(generateSoldeMessage('Essai', 50, 'Clio', 2, 3, 'c1'), /Oran$/);
  assert.match(R.rulesPrompt(), /Alicante \(Espagne\)[\s\S]*25 ans/); assert.equal(R.condFor('c2').deposit, 300); assert.equal(R.condFor('c1').deposit, ORIGIN.deposit);
  console.log('✅ futur-villes'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
