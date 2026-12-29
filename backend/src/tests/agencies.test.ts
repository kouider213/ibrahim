/** 19/12 : plusieurs villes. Oran seul = aucun texte ne bouge ; autre ville = plus un mot d'Oran. Base en mémoire, aucun réseau. */
import assert from 'node:assert';
import { COUNTRIES, PRESETS, agencyIn, agencyOf, carPlace, cleanState, deCity, isHidden, isOran, placeText, setAgencyState, tzOfCar, type Agency } from '../integrations/agencies-core.js';
import { supabase } from '../integrations/supabase.js';
// ── fausse base ──
const db: Record<string, Array<Record<string, unknown>>> = {
  app_kv: [], site_settings: [{ id: 1, content: { rules: { min_age: 35, passport: true, cars: {} }, autre: 'à garder' } }],
  cars: [{ id: 'c1', name: 'Clio Test', image_url: 'x', resale_price: 30, available: true }, { id: 'c2', name: 'Ibiza Test', image_url: 'x', resale_price: 40, available: true }, { id: 'c3', name: 'Sans Photo', image_url: null, resale_price: 40, available: true }], bookings: [],
};
let failWrite = '';
(supabase as unknown as { from: unknown }).from = (t: string) => {
  let rows = db[t]!, up: Record<string, unknown> | null = null, one = false, err: { message: string } | null = null; const eqs: Array<[string, unknown]> = [];
  const q: Record<string, unknown> = {
    select: () => q, order: () => q, limit: () => q, not: () => q, gte: () => q, lte: () => q, in: () => q, eq: (k: string, v: unknown) => { eqs.push([k, v]); return q; },
    single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; }, update: (v: Record<string, unknown>) => { up = v; return q; },
    upsert: (v: Record<string, unknown>) => { const i = rows.findIndex(r => r['key'] === v['key']); if (i >= 0) rows[i] = v; else rows.push(v); return q; },
    then: (ok: (r: unknown) => void) => { rows = rows.filter(r => eqs.every(([k, v]) => r[k] === v)); if (up) { if (failWrite === t) err = { message: 'panne' }; else rows.forEach(r => Object.assign(r, up)); } ok({ data: structuredClone(one ? rows[0] ?? null : rows), error: err }); },
  };
  return q;
};
const content = () => db['site_settings']![0]!['content'] as Record<string, any>;
async function main() {
  const { WIDGET_BASE_PROMPT } = await import('../api/routes/widget.js');
  const { MESSAGES } = await import('../integrations/options-messages.js');
  const R = await import('../integrations/rental-rules.js');
  const A = await import('../integrations/agencies.js');
  const { clientFlightsFromNotes } = await import('../integrations/flight-live.js');
  R.useRulesForTest(R.DEFAULT_RULES);
  const ctx = (carId?: string) => ({ name: 'Ali', car: 'Clio', start: '1', end: '5', acompte: '90 €', solde: '60 €', jours: 4, review: 'https://g.page/r/x', ...(carId ? { carId } : {}) });
  const msgs = (car?: string) => MESSAGES.flatMap(m => (['fr', 'en', 'ar'] as const).map(l => m.text[l](ctx(car))));
  const TXT = ['Rue Derbouz Draoua Houari, Hay Badr, Oran 31300, Algérie', 'Récupérez à notre agence de Hay Badr (rue Derbouz Draoua Houari) ou à l\'aéroport d\'Oran.', 'Livraison GRATUITE: Aéroport Ahmed Ben Bella (Es-Sénia) uniquement', 'l\'aéroport d\'Oran Es-Sénia', 'aéroport d\'Oran (Ahmed Ben Bella, Es-Sénia)',
    'les tribunaux d\'Oran sont seuls compétents', 'circulation dans toute l\'Algérie', 'Kilométrage illimité en Algérie', 'Oran airport', 'Our Hay Badr agency in Oran, Algeria', 'التسليم في مطار وهران', 'وكالة حي بدر، وهران، الجزائر', 'Agence Fik Conciergerie — Hay Badr, Oran', 'AutoLux Location — Oran, Algerie',
    'https://maps.google.com/maps?q=M8GM%2BQMV+Oran+Algeria', 'شارع دربوز دراوة، حوّاري، وهران 31300، الجزائر', 'Location à Oran', 'Entrega en el aeropuerto de Orán', 'الجزائر'];
  // 1. Oran seul : identique, au caractère près
  const before = msgs();
  for (const t of [...TXT, WIDGET_BASE_PROMPT]) { assert.equal(carPlace(t, 'c1'), t); assert.equal(R.ruleText(t, 'c1'), t); }
  assert.deepEqual(msgs('c1'), before); assert.doesNotMatch(R.rulesPrompt(), /NOS AGENCES/); assert.equal(tzOfCar('c1'), 'Africa/Algiers'); assert.ok(isOran('c1'));
  // 2. toutes les villes prêtes : plus un mot d'Oran (sauf quand c'est vraiment l'aéroport d'Oran)
  assert.ok(PRESETS.length > 60); assert.equal(new Set(PRESETS.map(p => p.id)).size, PRESETS.length);
  for (const p of PRESETS) {
    assert.ok(p.city_ar && p.city_en && p.city_es && p.airport && /^[A-Z]{3}$/.test(p.iata), p.city);
    const a: Agency = { ...p, address: '12 rue Exemple, 16000' };
    for (const t of [...TXT, WIDGET_BASE_PROMPT, ...before]) {
      const r = placeText(t, a); assert.doesNotMatch(r, /[\u0001\u0002]/);
      if (p.airport !== 'Oran') assert.doesNotMatch(r, /\bOr[aá]n\b|ORAN|وهران/, `${p.city} : ${r.slice(0, 200)}`);
      assert.doesNotMatch(r, /Hay Badr|حي بدر|Derbouz|Ben Bella|S[ée]nia/, `${p.city} : ${t.slice(0, 80)}`);
      if (p.country === 'ES') assert.doesNotMatch(r, /\bAlg[ée]rie\b|Algeria|الجزائر/, `${p.city} : ${r.slice(0, 160)}`);
    }
  }
  const alger = PRESETS.find(p => p.id === 'alger')!, bcn = PRESETS.find(p => p.id === 'barcelone')!, blida = PRESETS.find(p => p.id === 'blida')!;
  assert.equal(placeText('à l\'aéroport d\'Oran', alger), 'à l\'aéroport d\'Alger'); assert.equal(placeText('circulation dans toute l\'Algérie, à Oran', bcn), 'circulation dans toute l\'Espagne, à Barcelone');
  assert.equal(placeText('à l\'aéroport d\'Oran', blida), 'à l\'aéroport d\'Alger'); assert.equal(placeText('les tribunaux d\'Oran sont', bcn), 'les tribunaux de Barcelone sont');
  assert.equal(placeText('Oran', { ...bcn, city: 'Le Mans' }), 'Le Mans'); assert.equal(deCity('Le Mans'), 'du Mans');
  assert.equal(placeText(TXT[0]!, { ...bcn, address: 'Calle de Oran 5, Barcelona' }), 'Calle de Oran 5, Barcelona');   // une vraie adresse n'est jamais retouchée
  for (const c of Object.values(COUNTRIES)) assert.ok(Intl.DateTimeFormat('fr', { timeZone: c.tz }));
  // 3. parcours complet : ajouter, donner une voiture, compléter, ouvrir
  const bad = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: Error) => { assert.match(e.message, re); return true; }); };
  await bad(A.agencyAdd({ city: 'Oran' }), /principale/); await bad(A.agencyAdd({ city: 'Perpète', country: '' }), /Dans quel pays/);
  await A.agencyAdd({ city: 'Barcelone' }); await A.agencyAdd({ city: 'alger' }); await bad(A.agencyAdd({ city: 'Barcelone' }), /déjà/);
  assert.equal(content()['agencies'], undefined, 'rien de public tant que rien n\'est ouvert');
  await A.agencyCar('c2', 'barcelone');
  // une ville en préparation n'a AUCUN effet : rien de public, la voiture reste louée à Oran, conditions comprises
  await A.agencyEdit('barcelone', { cond: { deposit: 500, min_days: 2 }, min_age: 22 }); await A.countryEdit('ES', { cond: { km_day: 100 }, min_age: 25 });
  assert.equal(content()['agencies'], undefined); assert.ok(!isHidden('c2')); assert.ok(isOran('c2')); assert.equal(agencyOf('c2'), null); assert.equal(R.minAgeFor('c2'), 35); assert.equal(R.rulesPrompt().includes('Barcelone'), false);
  for (const t of [...TXT, WIDGET_BASE_PROMPT]) assert.equal(R.ruleText(t, 'c2'), t); assert.deepEqual(msgs('c2'), before);
  await A.countryEdit('ES', { cond: { km_day: null }, min_age: null }); await A.agencyEdit('barcelone', { cond: { deposit: '', min_days: null }, min_age: null });
  // cachée exprès, puis remise
  await A.agencyCar('c2', 'barcelone', true); assert.deepEqual(content()['agencies'], { list: [], cars: {}, hidden: ['c2'] }); assert.ok(isHidden('c2')); assert.ok(!isOran('c2')); assert.equal((await A.agenciesView()).cars.find(c => c.id === 'c2')!.hidden, true);
  await A.agencyCar('c2', 'barcelone', false); assert.equal(content()['agencies'], undefined); assert.ok(!isHidden('c2'));
  await bad(A.agencyOpen('barcelone'), /Adresse.*Personne.*Tribunal.*assurance.*contrat.*société/i);
  { const mapOf = async () => (await A.agenciesView()).list.find(x => x.id === 'barcelone')!; const was = await mapOf();
    await A.agencyEdit('barcelone', { address: 'Carrer Test 1', maps_url: 'https://maps.app.goo.gl/abc' }); assert.match((await mapOf()).maps_url, /abc/);
    await A.agencyEdit('barcelone', { address: 'Carrer Test 2', maps_url: 'https://maps.app.goo.gl/abc' }); assert.equal((await mapOf()).maps_url, '', 'nouvelle adresse : jamais l\'ancienne carte');
    await A.agencyEdit('barcelone', { address: was.address, maps_url: was.maps_url }); }
  await bad(A.agencyEdit('barcelone', { maps_url: 'javascript:x' }), /https/); await bad(A.agencyEdit('barcelone', { min_age: 12 }), /18 et 80/);
  await A.agencyEdit('barcelone', { address: 'Calle Ejemplo 1, 08001 Barcelona', manager: 'Privé Test', manager_phone: '+34 600 000 000', court: 'los juzgados de Barcelona', min_age: 28, notes: 'secret', checks: { promises: true, conditions: true, insurance: true, contract: true } });
  await bad(A.agencyOpen('barcelone'), /société/); await A.agencyEdit('barcelone', { checks: { company: true } });
  db['bookings'] = [{ car_id: 'c2' }]; await bad(A.agencyOpen('barcelone'), /Oran : Ibiza Test/); db['bookings'] = [];
  await A.agencyOpen('barcelone');
  // numéros : indicatif ajouté, faux numéro refusé, e-mail vérifié, et tout suit dans les textes
  await bad(A.agencyEdit('barcelone', { whatsapp: '12' }), /numéro/); await bad(A.agencyEdit('barcelone', { manager_phone: 'x' }), /numéro/); await bad(A.agencyEdit('barcelone', { email: 'bob' }), /e-mail/);
  const w = await A.agencyEdit('barcelone', { whatsapp: '612 345 678', phone: '+34 931 00 00 00', email: 'bcn@example.com' }); assert.equal(w.whatsapp, '34612345678'); assert.equal(w.phone, '34931000000');
  assert.match(R.ruleText('WhatsApp +32 466 31 14 69, https://wa.me/32466311469', 'c2'), /\+34 612 34 56 78, https:\/\/wa\.me\/34612345678/); assert.equal(R.ruleText('WhatsApp +32466311469', 'c1'), 'WhatsApp +32466311469');
  // conditions : ville > pays > origine ; l'Espagne ne suit jamais Oran
  await A.countryEdit('ES', { cond: { deposit: 300, km_day: 200, advance: 2 } }); assert.equal(R.condFor('c2').deposit, 300); assert.equal(R.condFor('c1').deposit, 0);
  await A.agencyEdit('barcelone', { cond: { deposit: 450, note: 'Carte au nom du conducteur' } }); assert.deepEqual([R.condFor('c2').deposit, R.condFor('c2').km_day], [450, 200]);
  assert.match(R.rulesPrompt(), /Caution de 450 €[\s\S]*200 km[\s\S]*Carte au nom/); assert.match(R.ruleText('Sans caution', 'c2'), /Caution de 450 €/); assert.equal(R.ruleText('Sans caution', 'c1'), 'Sans caution');
  await A.generalEdit({ cond: { deposit: 100 } }); assert.equal(R.condFor('c1').deposit, 100); assert.equal(R.condFor('c2').deposit, 450); await A.agencyEdit('barcelone', { cond: { deposit: null } }); await A.countryEdit('ES', { cond: { deposit: null } }); assert.equal(R.condFor('c2').deposit, 0, 'l\'Espagne ne suit pas Oran');
  assert.equal(content()['agencies'].list[0].id, 'barcelone'); await A.generalEdit({ cond: { deposit: null } }); assert.equal(content()['rules'].cond, undefined);
  await bad(A.agencyEdit('barcelone', { cond: { deposit: 'beaucoup' } }), /caution/i); await bad(A.countryEdit('DZ', {}), /Algérie/); await bad(A.generalEdit({ cond: { min_days: 0 } }), /durée/i);
  await A.countryEdit('ES', { cond: { km_day: null, advance: null } }); await A.agencyEdit('barcelone', { cond: { note: '' } }); assert.ok(R.condFor('c2').km_day === 0);
  // deux monnaies jamais mélangées
  await A.countryEdit('ES', { cond: { deposit: 400 } }); await bad(A.agencyEdit('barcelone', { cond: { cur: 'DZD', deposit: null } }), /dinars[\s\S]*la caution/); await A.countryEdit('ES', { cond: { deposit: null } });
  const pub = JSON.stringify(content()['agencies']); assert.doesNotMatch(pub, /Privé Test|600 000|secret|alger|checks/, 'le privé reste privé'); assert.equal(content()['autre'], 'à garder'); assert.equal(content()['agencies'].cars.c2, 'barcelone');
  // 4. conditions et messages de la ville
  assert.equal(R.minAgeFor('c2'), 28); assert.equal(R.passportFor('c2'), false); assert.equal(R.minAgeFor('c1'), 35); assert.equal(R.minAgeAny(), 28); assert.match(R.ageNote(30), /voitures de Barcelone/);
  assert.match(R.rulesPrompt(), /NOS AGENCES[\s\S]*Barcelone \(Espagne\)[\s\S]*28 ans/); assert.equal(tzOfCar('c2'), 'Europe/Madrid');
  for (const t of msgs('c2')) assert.doesNotMatch(t, /\bOran\b|وهران|35 ans|35 سنة|at least 35/); assert.deepEqual(msgs('c1'), before);
  assert.equal(agencyIn('bonjour je veux une voiture à barcelone svp')?.id, 'barcelone'); assert.equal(agencyIn('une voiture à Oran'), null);
  // 5. vol d'un client
  const fl = (car_id: string, notes: string) => clientFlightsFromNotes({ id: 'b', car_id, client_name: 'X', start_date: '2026-12-20', end_date: '2026-12-27', notes });
  const seg = 'Vueling Oran (ORN) → Barcelone (BCN), départ 20/12 10:00, arrivée 20/12 12:15';
  assert.deepEqual(fl('c2', seg).map(t => [t.title.split(' ')[0], t.to]), [['Arrivée', 'Barcelone']]); assert.equal(fl('c2', 'vol VY1234, prise, arrivée 12:00')[0]!.to, 'Barcelone');
  assert.equal(fl('c1', 'vol AH1061, prise, arrivée 14:05')[0]!.to, 'Oran');
  // 6. protections
  db['bookings'] = [{ car_id: 'c2' }]; await bad(A.agencyClose('barcelone'), /location/); await bad(A.agencyCar('c2', 'oran'), /location/); db['bookings'] = [];
  await bad(A.agencyEdit('barcelone', { address: '' }), /ouverte/); await bad(A.agencyCar('c2', 'oran'), /dernière voiture/); await bad(A.agencyDel('barcelone'), /Ferme/);
  failWrite = 'site_settings'; await bad(A.agencyClose('barcelone'), /panne/); failWrite = ''; assert.equal((await A.agenciesView()).list.find(a => a.id === 'barcelone')!.open, true, 'panne = retour en arrière');
  await A.agencyClose('barcelone'); assert.deepEqual(content()['agencies'], { list: [], cars: {}, hidden: ['c2'] }, 'ville refermée : ses voitures ne reviennent pas seules à Oran'); await A.agencyCar('c2', 'oran'); await A.agencyDel('barcelone'); await A.agencyDel('alger'); assert.equal(content()['agencies'], undefined); assert.deepEqual(msgs('c2'), before);
  assert.match(await A.agencesTool({ action: 'ajouter', ville: 'Alicante' }), /en préparation/); assert.match(await A.agencesTool({ action: 'voiture', ville: 'Alicante', voiture: 'ibiza' }), /reste louée à Oran/); assert.match(await A.agencesTool({ action: 'modifier', ville: 'alicante', caution: 200, km_par_jour: 150 }), /Caution de 200 €.*150 km/); assert.match(await A.agencesTool({ action: 'conditions_pays', pays: 'Espagne', caution: 250 }), /Caution de 250 €/); await A.agencyCar('c2', 'oran'); assert.match(await A.agencesTool({ action: 'ouvrir', ville: 'alicante' }), /confirmation/); assert.match(await A.agencesTool({ action: 'voir' }), /Alicante.*en préparation/);
  // 6 bis. chaque ville a ses voitures, partenaires (plusieurs), biens, services et objectifs
  const AS = await import('../integrations/agency-assets.js'), P = await import('../integrations/partners.js');
  const L = PRESETS.filter(p => ['alger', 'barcelone', 'alicante'].includes(p.id));
  for (const [t, id] of [['', 'oran'], ['Oran', 'oran'], ['Hay Badr, Oran', 'oran'], ['ALGER centre', 'alger'], ['Algiers', 'alger'], ['الجزائر', null], ['Barcelona', 'barcelone'], ['وهران', 'oran'], ['Tlemcen', null], ['Algérie', null]] as const) assert.equal(AS.cityOf(t, L), id, t);
  const of = (o: object) => ({ id: 'o', type: 'service', title: 'x', photos: [], owner_price: 1, client_price: 2, unit: 'jour', currency: 'EUR', available: true, ...o });
  const pt = (id: string, name: string, city: string, offers: object[] = [], status = 'actif') => ({ id, name, city, status, offers: offers.map(of), created_at: '', updated_at: '' });
  await A.agencyAdd({ city: 'Alger' }); for (const c of ['c1', 'c2', 'c3']) if ((await A.agenciesView()).cars.find(x => x.id === c)?.agency !== 'oran') await A.agencyCar(c, 'oran');
  db['app_kv'] = db['app_kv']!.filter(r => r['key'] !== 'partners:v1');
  db['app_kv'].push({ key: 'partners:v1', value: JSON.stringify([pt('p1', 'Oranais Test', '', [{ type: 'vehicle', car_id: 'c1' }]), pt('p2', 'Algérois Un', 'Alger', [{ type: 'activity', title: 'Balade test' }]), pt('p3', 'Algérois Deux', 'alger', [], 'en pause'), pt('p4', 'Ailleurs Test', 'Tlemcen')]) });
  db['car_photos'] = []; db['properties'] = [{ id: 'b1', title: 'Villa test', city: 'Alger', status: 'disponible', price: 9, currency: 'DZD' }, { id: 'b2', title: 'Vendue', city: 'Alger', status: 'vendu' }]; db['vehicles_for_sale'] = [{ id: 'v1', brand: 'Seat', model: 'Test', city: null, status: 'disponible' }];
  db['bookings'] = [];
  let C = (await A.agenciesView()).content!; assert.ok(C, 'contenu lu');
  assert.deepEqual(C.cities['alger']!.partners.map(p => p.name), ['Algérois Un', 'Algérois Deux']); assert.deepEqual(C.cities['oran']!.partners.map(p => p.name), ['Oranais Test']); assert.deepEqual(C.loose.partners.map(p => p.name), ['Ailleurs Test']);
  assert.deepEqual(C.cities['alger']!.properties.map(p => p.title), ['Villa test']); assert.deepEqual(C.cities['alger']!.services.map(p => p.title), ['Balade test']); assert.equal(C.cities['oran']!.sales.length, 1);
  // objectifs : séparés par ville, faux nombre refusé, vide = retiré
  await A.agencyGoals('alger', { partners: 4, profit: '1 500', cars: 2 }); await A.agencyGoals('oran', { cars: 20 }); await bad(A.agencyGoals('alger', { cars: 'plein' }), /nombre/); await bad(A.agencyGoals('paris', { cars: 1 }), /existe pas/);
  C = (await A.agenciesView()).content!; const g = (id: string, k: string) => C.cities[id]!.goals.find(x => x.key === k)!;
  assert.deepEqual([g('alger', 'partners').now, g('alger', 'partners').target, g('alger', 'profit').target, g('oran', 'cars').target, g('oran', 'partners').target], [1, 4, 1500, 20, null]);
  await A.agencyGoals('alger', { cars: '' }); C = (await A.agenciesView()).content!; assert.equal(g('alger', 'cars').target, null); assert.equal(g('alger', 'partners').target, 4);
  // ranger une fiche ; une voiture créée pour une ville fermée n'est jamais louée à Oran
  await A.agencyAssign({ kind: 'partner', id: 'p4', city: 'alger' }); assert.equal((await A.agenciesView()).content!.cities['alger']!.partners.length, 3); await bad(A.agencyAssign({ kind: 'partner', id: 'p4', city: 'nulle' }), /existe pas/);
  db['cars']!.push({ id: 'c9', name: 'Neuve Test', image_url: 'x', resale_price: 30, available: false }); assert.deepEqual(await A.carToCity('c9', 'alger', true), { city: 'Alger', open: false }); assert.ok(isHidden('c9') && !isOran('c9')); assert.equal(db['cars']!.find(c => c['id'] === 'c9')!['available'], true);
  // rien de privé ne sort ; l'outil dit tout
  assert.doesNotMatch(JSON.stringify(content()), /Algérois|partners|goals|1500|since/);
  assert.match(await A.agencesTool({ action: 'voir', ville: 'alger' }), /Algérois Un, Algérois Deux, en pause[\s\S]*Villa test[\s\S]*Neuve Test[\s\S]*partenaires actifs 2 sur 4/); assert.match(await A.agencesTool({ action: 'objectif', ville: 'Oran', objectif_locations_mois: 12 }), /locations ce mois-ci 0 sur 12/); assert.match(await A.agencesTool({ action: 'voir', ville: 'Tlemcen' }), /introuvable/);
  await bad(P.addOffer('p1', { type: 'vehicle', title: 'X', add_to_fleet: true, currency: 'DZD' }), /euros/);
  await A.agencyCar('c9', 'oran'); await A.agencyDel('alger'); assert.equal((await A.agenciesView()).content!.loose.partners.length, 3, 'ville supprimée : ses partenaires ne disparaissent pas');
  // 7. contenu cassé → Oran, jamais d'erreur
  for (const x of [null, 'x', { list: 'x' }, { list: [{ id: '../x', city: 'a' }], cars: { c1: 'zzz' } }]) assert.deepEqual(cleanState(x).cars, {});
  setAgencyState(null);
  const Assoc = await import('../auth/associate.js'); assert.ok(!Assoc.ASSOCIATE_TOOLS.has('agences'));
  console.log('✅ agencies'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
