/** 19/12 : conditions par ville. Condition d'origine = texte identique ; condition changée = plus une seule ancienne promesse, dans les 4 langues. */
import assert from 'node:assert';
import { COUNTRIES, ORIGIN, cleanCond, condIsOrigin, condLines, condText, daysTxt, money, phoneDigits, phoneShow, type Cond } from '../integrations/agencies-core.js';
import * as R from '../integrations/rental-rules.js';
const FR = ['Sans caution', 'Aucune caution exigée — zéro dépôt de garantie.', 'Pas de caution bloquée, pas de mauvaise surprise.', 'Location de voiture à Oran sans caution : prix et conditions', 'Contrairement à la plupart des agences, nous ne demandons aucune caution. La confiance est au cœur.', 'Non, aucune caution n\'est bloquée sur votre compte. Un acompte de 3 jours suffit.', 'Non. La location se fait sans caution.', 'Kilométrage illimité, assurance tous risques incluse, sans caution.', 'Oui, le kilométrage est illimité sur toute l\'Algérie.', 'La livraison est offerte à l\'aéroport d\'Oran.', 'Livraison GRATUITE à l\'aéroport', 'Acompte de 3 jours de location pour confirmer, déduit du total.', 'Durée minimum 4 jours ; conducteur de 35 ans.', 'En location, aucun argent bloqué. Zéro dépôt.', '2. DOCUMENTS: passeport conservé. Aucune caution ni dépôt d\'argent n\'est demandé.', 'Aucune caution n\'est demandée. Dites-moi.'];
const EN = ['No deposit', 'No security deposit is required. Tell me.', 'On rentals, no money blocked on your account. Zero deposit required.', 'no-deposit car rental', 'Unlike most agencies, we ask for no deposit. Trust.', 'Unlimited mileage, insurance included, no deposit.', 'A 3-day deposit to confirm.', 'A deposit equal to 3 rental days is required.', 'Car rental in Oran with no deposit: prices', 'free handover at Oran airport', 'Book without a deposit.'];
const ES = ['Sin fianza', 'En el alquiler, ningún depósito. Confiamos en usted.', 'Kilometraje ilimitado, seguro incluido, sin fianza.', 'A diferencia de la mayoría de las agencias, no pedimos ninguna fianza. La confianza.', 'Anticipo de 3 días para confirmar.', 'Alquiler de coches en Orán sin fianza: precios', 'Seguro a todo riesgo en nuestros vehículos, sin ninguna fianza.', 'En el alquiler, ningún dinero bloqueado en su cuenta. Cero depósito.', 'Km ilimitados'];
const AR = ['بدون كفالة', 'بدون كفالة — لا وديعة ضمان.', 'لا، لا تُحجز أي كفالة على حسابك. تسبقة 3 أيام تكفي لحجز السيارة.', 'كيلومتراج غير محدود، تأمين مشمول، بدون كفالة.', 'خلافاً لأغلب الوكالات، لا نطلب أي كفالة. الثقة.', 'نعم، المسافة غير محدودة في كامل الجزائر.', 'التوصيل مجاني في مطار وهران.', 'ولا نطلب أي ضمان. أعطني', 'تسبيق 3 أيام كراء للتأكيد', 'تأمين شامل، كيلومترات غير محدودة، بدون ضمان'];
const OLD = /sans (?:aucune )?caution|aucune caution|pas de caution|z[ée]ro d[ée]p|aucun argent|no[- ](?:security )?deposit|without a deposit|zero deposit|no money|sin (?:ninguna )?fianza|ninguna? fianza|ning[uú]n dep|cero dep|بدون (?:كفالة|ضمان)|لا نطلب|لا تُحجز|illimit|unlimited|ilimitad|غير محدود|tous risques|todo riesgo|تأمين شامل|gratuit|offerte|\bfree\b|مجان|\b3[- ](?:jours|days?|d[íi]as|rental)|3 أيام|\b4 jours/i;
const c: Cond = { ...ORIGIN, deposit: 300, advance: 2, min_days: 5, km_day: 200, km_extra: 0.2, airport_fee: 30, insurance: 'basic', licence_years: 2, note: 'Plein obligatoire' };
async function main() {
  const { WIDGET_BASE_PROMPT } = await import('../api/routes/widget.js');
  const { MESSAGES } = await import('../integrations/options-messages.js');
  const { acompteOf } = await import('../integrations/finance.js');
  R.useRulesForTest(R.DEFAULT_RULES);
  const ctx = { name: 'Ali', car: 'Clio', start: '1', end: '5', acompte: '90 €', solde: '60 €', jours: 4, review: 'https://g.page/r/x' };
  const msgs = () => MESSAGES.flatMap(m => (['fr', 'en', 'ar'] as const).map(l => m.text[l](ctx)));
  const all = [...FR, ...EN, ...ES, ...AR, WIDGET_BASE_PROMPT], before = msgs();
  for (const t of all) { assert.equal(condText(t, ORIGIN), t); assert.equal(condText(t, null), t); assert.equal(R.ruleText(t), t); }
  for (const t of all) {
    const r = condText(t, c); assert.notEqual(r, t); assert.doesNotMatch(r, OLD, `${t.slice(0, 90)} → ${r.match(OLD)?.[0]} · ${r.slice(0, 160)}`); assert.doesNotMatch(r, /[\u0000-\u0008]|undefined|NaN| {2,}\S*$/); assert.equal(condText(r, c), r, `stable : ${r.slice(0, 120)}`);
  }
  // une seule condition changée ne touche pas les autres
  const one = (p: Partial<Cond>, t: string, x: string) => assert.equal(condText(t, { ...ORIGIN, ...p }), x);
  one({ deposit: 300 }, 'Kilométrage illimité, assurance incluse, sans caution.', 'Kilométrage illimité, assurance incluse, caution de 300 €.'); one({ km_day: 150 }, 'Kilométrage illimité · Sans caution', '150 km par jour inclus · Sans caution');
  one({ advance: 1 }, 'Acompte de 3 jours de location pour confirmer.', 'Acompte de 1 jour de location pour confirmer.'); one({ advance: 0 }, 'Acompte de 3 jours de location pour confirmer, déduit du total.', 'Aucun acompte demandé.'); one({ min_days: 1 }, 'Location de 4 jours minimum', 'Location de 1 jour minimum');
  one({ airport_fee: 20 }, 'Siège bébé gratuit, livraison gratuite à l\'aéroport', 'Siège bébé gratuit, livraison payante (20 € par trajet) à l\'aéroport'); one({ insurance: 'none' }, 'Assurance incluse', 'Assurance en supplément');
  // ce qui ne parle pas de location de voiture ne bouge pas
  for (const t of ['Un acompte peut être demandé (par exemple 50% du prix estimé ou du montant convenu).', 'Caution, charges, durée et conditions sont indiquées sur chaque annonce.', 'Estimation gratuite de votre bien', 'internet illimité', 'Siège bébé (offert)', 'Acompte reçu, réservation sécurisée.', 'Free estimate', 'Livraison sous 4 jours']) assert.equal(condText(t, { ...c, insurance: 'full' }), t);
  // lignes claires, 4 langues
  for (const l of ['fr', 'en', 'es', 'ar'] as const) { const a = condLines(c, l); assert.equal(a.length, 8); assert.match(a.join(' '), /300.*200.*30/s); assert.equal(condLines(ORIGIN, l).length, 6); }
  assert.match(condLines(c)[3]!, /0,20 €/); assert.equal(money(20000, 'DZD'), '20 000 DA'); assert.equal(daysTxt(1), '1 jour'); assert.equal(daysTxt(12, 'ar'), '12 يوماً');
  // réglages : valeurs impossibles jamais gardées
  assert.deepEqual(cleanCond({ deposit: -5, advance: 99, min_days: 0, km_day: 'x', insurance: 'zzz', cur: 'USD', note: '  ' }), {}); assert.deepEqual(cleanCond({ deposit: '250', km_extra: 0.256 }), { deposit: 250, km_extra: 0.26 }); assert.ok(condIsOrigin({ ...ORIGIN, cur: 'DZD' }));
  assert.throws(() => R.mergeCond({}, { deposit: 'x' }), /caution/i); assert.deepEqual(R.mergeCond({ deposit: 100 }, { deposit: null, km_extra: '0,25' }), { km_extra: 0.25 });
  // conditions générales changées : tout suit, acompte compris ; puis retour à l'identique
  assert.equal(acompteOf({ final_price: 300, client_price_per_day: 30 }), 90);
  R.useRulesForTest(R.cleanRules({ cond: { ...c } }), '213551234567');
  assert.equal(acompteOf({ final_price: 300, client_price_per_day: 30 }), 60); for (const t of msgs()) assert.doesNotMatch(t, OLD, t.slice(0, 200));
  assert.match(R.ruleText(WIDGET_BASE_PROMPT), /\+213 551 23 45 67/); assert.doesNotMatch(R.ruleText(WIDGET_BASE_PROMPT), /466/); assert.match(R.rulesPrompt(), /CONDITIONS GÉNÉRALES[\s\S]*300 €/); assert.match(R.describeRules(), /Caution de 300 €/);
  R.useRulesForTest(R.DEFAULT_RULES); assert.deepEqual(msgs(), before);
  // numéros
  for (const [raw, k, out] of [['0551 23 45 67', 'DZ', '213551234567'], ['+213 (0) 551 23 45 67', 'DZ', '213551234567'], ['00213551234567', 'DZ', '213551234567'], ['213551234567', 'DZ', '213551234567'], ['612345678', 'ES', '34612345678'], ['+34 612 345 678', 'DZ', '34612345678'], ['+32 466 31 14 69', 'ES', '32466311469'], ['06 12 34 56 78', 'FR', '33612345678'], ['041 33 44 55', 'DZ', '21341334455'], ['0612345678', 'MA', '212612345678'], ['20 123 456', 'TN', '21620123456'], ['912 345 678', 'PT', '351912345678'], ['0532 123 45 67', 'TR', '905321234567'], ['', 'DZ', ''], ['12', 'DZ', null], ['abc', 'ES', null], ['+34 12', 'ES', null], ['055123456789012', 'DZ', null]] as const) assert.equal(phoneDigits(raw, k), out, `${raw} ${k}`);
  for (const k of Object.keys(COUNTRIES)) assert.ok(phoneShow(`${COUNTRIES[k]!.prefix}612345678`).startsWith(`+${COUNTRIES[k]!.prefix} `)); assert.equal(phoneShow('32466311469'), '+32 466 31 14 69');
  console.log('✅ conditions'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
