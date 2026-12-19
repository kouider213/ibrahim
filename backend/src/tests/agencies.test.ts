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
  assert.deepEqual(content()['agencies'], { list: [], cars: {}, hidden: ['c2'] }); assert.ok(isHidden('c2')); assert.equal(agencyOf('c2'), null); assert.ok(isOran('c1')); assert.ok(!isOran('c2'));
  await bad(A.agencyOpen('barcelone'), /Adresse.*Personne.*Tribunal.*assurance.*contrat.*société/i);
  await bad(A.agencyEdit('barcelone', { maps_url: 'javascript:x' }), /https/); await bad(A.agencyEdit('barcelone', { min_age: 12 }), /18 et 80/);
  await A.agencyEdit('barcelone', { address: 'Calle Ejemplo 1, 08001 Barcelona', manager: 'Privé Test', manager_phone: '+34 600 000 000', court: 'los juzgados de Barcelona', min_age: 28, notes: 'secret', checks: { promises: true, conditions: true, insurance: true, contract: true } });
  await bad(A.agencyOpen('barcelone'), /société/); await A.agencyEdit('barcelone', { checks: { company: true } }); await A.agencyOpen('barcelone');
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
  await A.agencyClose('barcelone'); await A.agencyCar('c2', 'oran'); await A.agencyDel('barcelone'); await A.agencyDel('alger'); assert.equal(content()['agencies'], undefined); assert.deepEqual(msgs('c2'), before);
  assert.match(await A.agencesTool({ action: 'ajouter', ville: 'Alicante' }), /en préparation/); assert.match(await A.agencesTool({ action: 'ouvrir', ville: 'alicante' }), /confirmation/); assert.match(await A.agencesTool({ action: 'voir' }), /Alicante.*invisible/);
  // 7. contenu cassé → Oran, jamais d'erreur
  for (const x of [null, 'x', { list: 'x' }, { list: [{ id: '../x', city: 'a' }], cars: { c1: 'zzz' } }]) assert.deepEqual(cleanState(x).cars, {});
  setAgencyState(null);
  const Assoc = await import('../auth/associate.js'); assert.ok(!Assoc.ASSOCIATE_TOOLS.has('agences'));
  console.log('✅ agencies'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
