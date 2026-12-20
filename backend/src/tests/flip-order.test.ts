/** Recherche pour un client, 19/12 : « cherche une Audi A3 2017 », « le client me paie 12k maximum ». Base en mémoire, rien de réel n'est écrit.
 *  Run: npx tsx --env-file ../.env src/tests/flip-order.test.ts   (LIVE=1 = vraies pages des deux sites) */
import assert from 'node:assert/strict';
process.env['FLIP_TEST'] = '1';
const mem = new Map<string, string>(), asked: string[] = [], real = globalThis.fetch;
const asAd = (id: string, price: number, km: number, y = 2017, model = 'A3', desc = '1.4 TFSI') => ({ id, url: `/fr/offres/${id}`, price: { priceRaw: price }, vehicle: { make: 'Audi', model, modelGroup: model, modelVersionInput: desc, fuel: 'Essence' }, tracking: { firstRegistration: `05-${y}`, mileage: km }, location: { city: 'Bruxelles' }, seller: { type: 'PrivateSeller' } });
const LIST = [asAd('bon', 9000, 120_000), asAd('juste', 11_300, 100_000), asAd('cher', 13_900, 90_000), asAd('vieux', 8000, 120_000, 2015), asAd('autre', 8000, 90_000, 2017, 'A4'), asAd('casse', 7500, 100_000, 2017, 'A3', 'moteur HS')];
let mute = false;
const html = (p: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: p } })}</script>`;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (/supabase\.co/.test(url)) {
    if (/app_kv/.test(url)) {
      if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
      if (m === 'POST') { for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201); }
    }
    return js([], m === 'GET' ? 200 : 201);
  }
  if (/autoscout24|2ememain/.test(url)) { asked.push(url); if (mute) return new Response('', { status: 500 }); if (process.env['LIVE']) return real(u, i);
    if (/\/lst\//.test(url)) { const l = /[?&](?:eq|uph)=/.test(url) ? LIST.filter(x => /toit/.test(x.vehicle.modelVersionInput) && !/uph=/.test(url)) : LIST; return new Response(html({ listings: l, numberOfResults: l.length })); } if (/\/l\/autos/.test(url)) return new Response(html({ searchRequestAndResponse: { listings: [] } }));
    return new Response(html({ listingDetails: { id: 'x', description: 'Voiture en bon état, entretien suivi chez Audi, carnet complet.', vehicle: /offres\/muet/.test(url) ? {} : { transmissionType: /offres\/oui/.test(url) ? 'Automatique' : 'Manuelle' }, seller: { isDealer: false } } })); }
  if (/telegram/.test(url)) throw new Error('Telegram appelé pendant un test');
  return js({}, 500);
}) as typeof fetch;
async function main() {
  const O = await import('../integrations/flip-order.js'), f = await import('../integrations/flip.js'), core = await import('../integrations/flip-core.js'), { estimate, DEFAULT_CFG } = core, { runAsAssociate, _setAssocCfg } = await import('../auth/associate.js'); await (await import('../auth/associate-config.js')).assocConfigReady;
  if (process.env['LIVE']) { const t = Date.now(); console.log(await f.flipTool({ action: 'client', voiture: process.env['Q'] ?? 'Audi a3', annee: process.env['Q'] ? undefined : 2017, prix_client: process.env['P'] ?? '12k', detail: process.env['D'], options: process.env['O'] })); console.log(`\n${Math.round((Date.now() - t) / 1000)} s, ${asked.length} pages`); if (process.env['OUT']) (await import('node:fs')).writeFileSync(process.env['OUT']!, JSON.stringify(await f.flipView())); return; }

  for (const [t, n] of [['12k', 12_000], ['12K €', 12_000], ['12,5k', 12_500], ['12k5', 12_500], ['12 000 €', 12_000], ['12.000', 12_000], [9500, 9500], ['', undefined], ['douze', undefined]] as const) assert.equal(O.euros(t), n, String(t));
  assert.deepEqual(O.readModel('Audi a3 2017'), { model: 'Audi A3', year: 2017 }); assert.deepEqual(O.readModel('Peugeot 2008'), { model: 'Peugeot 2008', year: null }); assert.deepEqual(O.readModel('peugeot 2008 2017'), { model: 'Peugeot 2008', year: 2017 }); assert.deepEqual(O.readModel('vw golf 2018'), { model: 'Volkswagen Golf', year: 2018 });

  // Le prix du client remplace la revente, même sans annonce semblable
  const e = estimate({ id: 'x', year: 2017, km: 100_000, fuel: 'Essence', price: 10_000, city: 'Bruxelles' }, [], DEFAULT_CFG, { client: 12_000 })!;
  assert.equal(e.resale, 12_000); assert.equal(e.profit, 12_000 - 10_000 - e.frais); assert.ok(e.max <= 12_000 - e.frais - DEFAULT_CFG.minProfit && e.max > 12_000 - e.frais - DEFAULT_CFG.minProfit - 50);
  assert.equal(estimate({ id: 'x', year: 2017, km: 1, fuel: '', price: 1 }, [], DEFAULT_CFG), null);

  // « Cherche une Audi A3 2017 », sans prix : la bonne voiture, et il demande le prix du client
  const a = await f.flipTool({ action: 'chercher', voiture: 'Audi a3 2017' });
  assert.match(a, /Audi A3 2017/); assert.match(a, /Combien ton client te paie/); assert.ok(asked.length && asked.every(u => (/audi/.test(u) || /\/offres\//.test(u)) && !/\/lst\/?\?|\/lrp\/api/.test(u)), 'seulement l\'A3, seulement les adresses permises');
  // « Le client veut me payer 12k maximum » : sans redire la voiture
  const b = await f.flipTool({ action: 'client', prix_client: '12k' });
  assert.match(b, /Audi A3 2017 : ton client paie 12 000 € maximum/); assert.match(b, /ne paie pas plus de/); assert.match(b, /offres\/bon/); assert.doesNotMatch(b, /offres\/(?:cher|vieux|autre|casse)/); assert.doesNotMatch(b, /Combien ton client/);
  const v = await f.flipView(), c = v.clients[0]!; assert.ok(v.catalogue.options.length >= 40); assert.equal(v.clients.length, 1); assert.equal(c.client, 12_000);
  const bon = c.offers.find(o => o.id === 'as:bon')!, juste = c.offers.find(o => o.id === 'as:juste')!;
  assert.equal(bon.est!.client, 12_000); assert.equal(bon.good, true, JSON.stringify(bon.verdict)); assert.equal(juste.verdict.k, 'negocier'); assert.ok(c.offers.every(o => o.price <= 12_000 && o.year === 2017));
  // Bénéfice voulu plus haut : le maximum baisse d'autant
  await f.flipTool({ action: 'client', prix_client: 12_000, benefice_min: 1500 }); const bon2 = (await f.flipView()).clients[0]!.offers.find(o => o.id === 'as:bon')!; assert.equal(bon.est!.max - bon2.est!.max, 1050);
  // Le client paie 12 000 €, mais pas une voiture qui en vaut 7 000 ou qui a 280 000 km
  const est = (marche: number | null) => ({ ...bon.est!, marche }); assert.match(core.clientDoubt(est(7000), 90_000)!, /7 000 €/); assert.match(core.clientDoubt(est(null), 280_000)!, /200 000 km/); assert.equal(core.clientDoubt(est(11_500), 90_000), null);
  // Message au client : jamais le prix d'achat, le lien ni la ville ; acompte = ce qu'il risque
  const kit = O.clientKit(bon)!; assert.match(kit.msg, /Prix : 12 000 €/); assert.doesNotMatch(kit.msg, /9 000|http|Bruxelles|bénéfice/); assert.ok(kit.acompte >= 500 && kit.acompte <= 4800);
  assert.equal(O.clientKit({ ...bon, price: 10_500, est: { ...bon.est!, marche: 10_000, frais: 500, rep: { min: 0, max: 0, mid: 0 } } })!.acompte, 1800);
  const f0 = await f.flipCfg();
  // Passage automatique : rien de neuf = silence ; nouvelle voiture = dite une fois ; baisse de prix = dite ; sites muets = liste gardée
  await f.flipTool({ action: 'client', prix_client: 12_000, benefice_min: 450, nom: 'Sami' }); assert.equal((await O.ordersAuto()).length, 0);
  LIST.push(asAd('neuf', 9500, 110_000)); const n1 = (await O.ordersAuto(false))[0]!; assert.deepEqual(n1.offers.map(o => o.id), ['as:neuf']); assert.equal(n1.c.nom, 'Sami');
  const msg = f.alertText(n1.offers[0]!, f0, 'Sami'); assert.match(msg, /Le vendeur demande 9 500 €/); assert.match(msg, /Ton client paie 12 000 €/); assert.ok(msg.length < 1000); assert.equal((await O.ordersAuto()).length, 0);
  LIST.find(x => x.id === 'neuf')!.price.priceRaw = 9000; assert.match(f.alertText((await O.ordersAuto())[0]!.offers[0]!, f0, 'Sami'), /Prix baissé[\s\S]*9 000 € \(avant 9 500 €\)/);
  const nb = (await f.flipView()).clients[0]!.offers.length; mute = true; assert.equal((await O.ordersAuto()).length, 0); mute = false; assert.equal((await f.flipView()).clients[0]!.offers.length, nb);
  await f.flipTool({ action: 'client', suivi: false }); LIST.push(asAd('neuf2', 9100, 111_000)); assert.equal((await O.ordersAuto()).length, 0);
  // Analyse à fond et suivi : le prix du client est gardé
  const an = await f.flipAnalyse({ id: 'as:bon', order: c.id }); assert.equal(an.est!.client, 12_000); assert.match(f.dossierText(an, v.cfg), /Ton client paie : 12 000 €/);
  const d = await f.flipAdd({ offer: 'as:bon', order: c.id }); assert.equal(d.deal.plan!.resale, 12_000);
  // Options : oui / non / à demander, jamais deviné
  const H = await import('../integrations/flip-options.js'), has = (id: string, text: string, equip?: string[]) => H.hasOption(id, { title: 'Audi A3', text }, equip ? { text, photos: [], equip } : undefined);
  assert.equal(has('toit', 'Toit panoramique, GPS'), 'oui'); assert.equal(has('toit', 'sans toit ouvrant'), 'non'); assert.equal(has('toit', 'belle voiture'), '?'); assert.equal(has('toit', 'x', ['Toit ouvrant']), 'oui'); assert.equal(has('cuir', 'volant en cuir'), '?'); assert.equal(has('cuir', 'lederen zetels'), 'oui');
  assert.equal(has('toit', 'x', Array.from({ length: 12 }, (_, i) => `Option ${i}`)), 'non'); assert.equal(has('carnet', 'x', Array.from({ length: 12 }, (_, i) => `Option ${i}`)), '?'); assert.equal(has('sans_acc', 'jamais accidentée'), 'oui');
  assert.deepEqual(H.readOptions('toit ouvrant et sièges en cuir').sort(), ['cuir', 'toit']); for (const o of H.OPTIONS) assert.ok(H.readOptions(o.label).includes(o.id), o.id);
  // Option écrite par lui : trouvée mot à mot, jamais « non » par silence
  assert.equal(has('x:Pack Black', 'avec pack-black et GPS'), 'oui'); assert.equal(has('x:Pack Black', 'sans pack black'), 'non'); assert.equal(has('x:Pack Black', 'x', Array.from({ length: 12 }, (_, i) => `Option ${i}`)), '?'); assert.equal(H.optLabel('x:Pack Black'), 'Pack Black'); assert.ok(!H.isFree('x:<b>'));
  // Boîte : la case ET le texte ; « Android Auto » ou « clim automatique » ne sont pas une boîte automatique
  { const { boxClash: bc } = await import('../integrations/flip-core.js');   // vraies phrases du 20/12
    assert.ok(bc({ title: 'SUZUKI SWIFT 1.4 BENZINE, AUTOMAAT, AIRCO', boite: 'Automatique' }, { text: '• Brandstof: Benzine\n• Transmissie: Manueel\n• Airco' })); assert.ok(bc({ title: 'Polo', boite: 'Automatique' }, { text: 'Boîte de vitesses : manuelle' }));
    for (const [title, boite, text] of [['Polo', 'Boîte manuelle', 'Air conditionné automatique, 5 portes'], ['Yaris automaat', 'Automatique', 'Transmissie: automaat'], ['Clio', 'Boîte manuelle', 'Transmissie: manueel'], ['Aygo', '', 'Belle voiture']] as const) assert.equal(bc({ title, ...(boite ? { boite } : {}) }, { text }), null, title); }
  const { boxOf } = await import('../integrations/flip-core.js'), bx = (title: string, boite?: string, text = '') => boxOf({ title, text, ...(boite ? { boite } : {}) });
  assert.deepEqual([bx('A3 Android Auto', 'Boîte manuelle'), bx('A3 Android Auto, climatisation automatique'), bx('A3 S tronic'), bx('A3', 'Boîte automatique', 'boîte manuelle 6 vitesses'), bx('A3', 'Boîte automatique'), bx('A3', 'Automaat'), bx('A3 handgeschakeld')], ['m', '?', 'a', '?', 'a', 'a', 'm']);
  // Une phrase remplit tout
  const w = O.readWish('Audi A3 2017 à 2019 essence automatique toit ouvrant cuir noire max 12k 150 000 km'); assert.deepEqual([w.model, w.yearMin, w.yearMax, w.fuel, w.boite, w.client, w.km, w.couleurs], ['Audi A3', 2017, 2019, 'essence', 'a', 12_000, 150_000, ['noir']]); assert.deepEqual([...w.must].sort(), ['cuir', 'toit']);
  assert.equal(O.readWish('vw golf gti 2018').model, 'Volkswagen Golf'); assert.equal(O.readWish('vw golf gti 2018').finition.toLowerCase(), 'gti'); assert.deepEqual([O.readWish('Peugeot 2008').model, O.readWish('Peugeot 2008').client], ['Peugeot 2008', undefined]); assert.equal(O.readWish('BMW Série 1 2016').model, 'BMW Serie 1');
  // Formulaire : options exigées, « presque ça » avec sa seule différence, options gardées
  LIST.push(asAd('toit', 9600, 99_000, 2017, 'A3', '1.4 TFSI toit panoramique'), asAd('presque', 9700, 98_000, 2016, 'A3', '1.4 TFSI toit ouvrant'));
  const st = await O.orderStart({ model: 'Audi A3', year: 2017, client: 12_000, fuel: 'essence', crit: { must: ['toit', 'bidon'], plus: ['cuir'], couleurs: ['noir'] } }); const full = await st.done;
  assert.deepEqual(full.crit!.must, ['toit']); assert.equal(full.offers.find(o => o.id === 'as:toit')!.has!['toit'], 'oui'); assert.equal(full.offers.find(o => o.id === 'as:presque')!.presque, 'Année 2016'); assert.ok(full.offers.findIndex(o => o.id === 'as:toit') < full.offers.findIndex(o => o.id === 'as:bon')); assert.ok(full.bilan!.total >= 5);
  assert.match((await f.flipView()).clients[0]!.offers.find(o => o.id === 'as:neuf')!.messages.find(m => m.k === 'questions')?.text ?? '', /confirmer : toit ouvrant/);
  // Tous les filtres d'AutoScout24 : adresse juste, options lues dans la phrase, silence de 2ememain jamais pris pour un « non »
  const Q = await import('../integrations/flip-search.js'), au = Q.asUrl('Audi A3', { seats: 5, owners: 1, euro: 6, inter: ['noir'], since: 3 }); for (const w of ['seatsfrom=5', 'prevownersid=1', 'emclass=6', 'icol=2', 'adage=3']) assert.ok(au.includes(w), w);
  assert.equal(new Set(H.OPTIONS.map(o => o.id)).size, H.OPTIONS.length); assert.ok(H.OPTIONS.length >= 90); assert.deepEqual(H.readOptions('volant en cuir'), ['volant_cuir']); assert.deepEqual(H.readOptions('caméra 360'), ['cam360']);
  const eq12 = Array.from({ length: 12 }, (_, i) => `Option ${i}`), h2 = (id: string) => H.hasOption('accoudoir', { id, title: 'A3', text: 'x' }, { text: 'x', photos: [], equip: eq12 }); assert.equal(h2('em:1'), '?'); assert.equal(h2('as:1'), 'non');
  const st2 = await O.orderStart({ id: full.id, model: 'Audi A3', year: 2017, client: 12_000, crit: { ...full.crit, places: 5, owners: 2, euro: 6, inter: ['noir', 'nimp'], since: 14 } }); const c2 = (await st2.done).crit!; assert.deepEqual([c2.places, c2.owners, c2.euro, c2.inter, c2.since], [5, 2, 6, ['noir'], 14]);
  // À envoyer : le client ne voit ni lien, ni ville, ni prix d'achat ; l'associé voit tout
  const pt = await f.flipPartage({ id: 'as:toit', order: full.id }); assert.match(pt.client!, /Prix : 12 000 €/); assert.doesNotMatch(pt.client!, /offres\/|http|Bruxelles|9 600/); assert.match(pt.associe, /Le vendeur demande 9 600 €/); assert.match(pt.associe, /Le client paie 12 000 €/); assert.match(pt.associe, /offres\/toit/); assert.doesNotMatch(pt.associe, /Sami/);
  await assert.rejects(f.flipPartage({ id: 'as:rien' }), /plus dans la liste/); await assert.rejects(f.flipPhoto('https://exemple.com/a.jpg'), /ne répond pas/);
  // Réponse du client : refusée = plus montrée, avec la raison
  await O.orderStatut(full.id, 'as:toit', 'refusee', 'Couleur'); const aft = (await f.flipView()).clients.find(x => x.id === full.id)!; assert.ok(!aft.offers.some(o => o.id === 'as:toit')); assert.deepEqual(aft.refus, [{ why: 'Couleur', n: 1 }]); await assert.rejects(O.orderStart({ model: 'Audi A3', year: 2019, crit: { yearMax: 2017 } }), /envers/);
  // L'associé ne voit jamais les clients de Kouider
  _setAssocCfg?.({ actif: true, nom: 'Karim' } as never); assert.equal((await runAsAssociate(() => f.flipView())).clients.length, 0);
  // Une phrase de pub n'est pas une panne
  const { troubles } = await import('../integrations/flip-signals.js'); assert.equal(troubles('Avec un souci constant du détail, nous sommes à vos côtés').length, 0); assert.equal(troubles('Petit souci de boîte à froid').length, 1);
  // Erreurs claires, et voiture retirée
  assert.match(await f.flipTool({ action: 'client', voiture: 'Audi', prix_client: 12_000 }), /❌.*marque et le modèle/); assert.match(await f.flipTool({ action: 'client', voiture: 'Audi A3 2017', prix_client: 12 }), /❌ Prix du client/);
  await O.orderDel(c.id); assert.equal((await f.flipView()).clients.length, 0);
  // Automatique demandée : une manuelle jamais, une annonce muette seulement dans « presque ça »
  const box = <T extends { vehicle: object }>(x: T, transmission: string): T => ({ ...x, vehicle: { ...x.vehicle, transmission } });
  LIST.push(box(asAd('man', 9300, 97_000, 2017, 'A3', '1.0 TFSI Android Auto'), 'Boîte manuelle'), asAd('muet', 9400, 96_000), box(asAd('oui', 9500, 95_000), 'Boîte automatique'));
  const st3 = await O.orderStart({ model: 'Audi A3', year: 2017, client: 12_000, crit: { boite: 'a', must: ['x:Pack Black'] } }), c3 = await st3.done;
  assert.deepEqual(c3.offers.map(o => [o.id, o.presque ?? null]).sort(), [['as:muet', 'Boîte à confirmer avec le vendeur'], ['as:oui', null]]); assert.deepEqual(c3.crit!.must, ['x:Pack Black']); assert.ok(c3.offers.every(o => /auto/i.test(o.boite ?? '') || /Boîte à confirmer/.test(o.presque ?? '')));
  await O.orderDel(c3.id);
  console.log('✅ recherche pour un client');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
