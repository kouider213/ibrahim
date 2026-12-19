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
    if (/\/lst\//.test(url)) return new Response(html({ listings: LIST })); if (/\/l\/autos/.test(url)) return new Response(html({ searchRequestAndResponse: { listings: [] } }));
    return new Response(html({ listingDetails: { id: 'x', description: 'Voiture en bon état, entretien suivi chez Audi, carnet complet.', vehicle: { transmissionType: 'Manuelle' }, seller: { isDealer: false } } })); }
  if (/telegram/.test(url)) throw new Error('Telegram appelé pendant un test');
  return js({}, 500);
}) as typeof fetch;
async function main() {
  const O = await import('../integrations/flip-order.js'), f = await import('../integrations/flip.js'), core = await import('../integrations/flip-core.js'), { estimate, DEFAULT_CFG } = core, { runAsAssociate, _setAssocCfg } = await import('../auth/associate.js'); await (await import('../auth/associate-config.js')).assocConfigReady;
  if (process.env['LIVE']) { const t = Date.now(); console.log(await f.flipTool({ action: 'client', voiture: 'Audi a3', annee: 2017, prix_client: '12k' })); console.log(`\n${Math.round((Date.now() - t) / 1000)} s, ${asked.length} pages`); if (process.env['OUT']) (await import('node:fs')).writeFileSync(process.env['OUT']!, JSON.stringify(await f.flipView())); return; }

  for (const [t, n] of [['12k', 12_000], ['12K €', 12_000], ['12,5k', 12_500], ['12k5', 12_500], ['12 000 €', 12_000], ['12.000', 12_000], [9500, 9500], ['', undefined], ['douze', undefined]] as const) assert.equal(O.euros(t), n, String(t));
  assert.deepEqual(O.readModel('Audi a3 2017'), { model: 'Audi A3', year: 2017 }); assert.deepEqual(O.readModel('Peugeot 2008'), { model: 'Peugeot 2008', year: null }); assert.deepEqual(O.readModel('peugeot 2008 2017'), { model: 'Peugeot 2008', year: 2017 }); assert.deepEqual(O.readModel('vw golf 2018'), { model: 'Volkswagen Golf', year: 2018 });

  // Le prix du client remplace la revente, même sans annonce semblable
  const e = estimate({ id: 'x', year: 2017, km: 100_000, fuel: 'Essence', price: 10_000, city: 'Bruxelles' }, [], DEFAULT_CFG, { client: 12_000 })!;
  assert.equal(e.resale, 12_000); assert.equal(e.profit, 12_000 - 10_000 - e.frais); assert.ok(e.max <= 12_000 - e.frais - DEFAULT_CFG.minProfit && e.max > 12_000 - e.frais - DEFAULT_CFG.minProfit - 50);
  assert.equal(estimate({ id: 'x', year: 2017, km: 1, fuel: '', price: 1 }, [], DEFAULT_CFG), null);

  // « Cherche une Audi A3 2017 », sans prix : la bonne voiture, et il demande le prix du client
  const a = await f.flipTool({ action: 'chercher', voiture: 'Audi a3 2017' });
  assert.match(a, /Audi A3 2017/); assert.match(a, /Combien ton client te paie/); assert.ok(asked.length && asked.every(u => (/audi/.test(u) || /\/offres\//.test(u)) && !u.includes('?')), 'seulement l\'A3, seulement les adresses permises');
  // « Le client veut me payer 12k maximum » : sans redire la voiture
  const b = await f.flipTool({ action: 'client', prix_client: '12k' });
  assert.match(b, /Audi A3 2017 : ton client paie 12 000 € maximum/); assert.match(b, /ne paie pas plus de/); assert.match(b, /offres\/bon/); assert.doesNotMatch(b, /offres\/(?:cher|vieux|autre|casse)/); assert.doesNotMatch(b, /Combien ton client/);
  const v = await f.flipView(), c = v.clients[0]!; assert.equal(v.clients.length, 1); assert.equal(c.client, 12_000);
  const bon = c.offers.find(o => o.id === 'as:bon')!, juste = c.offers.find(o => o.id === 'as:juste')!;
  assert.equal(bon.est!.client, 12_000); assert.equal(bon.good, true, JSON.stringify(bon.verdict)); assert.equal(juste.verdict.k, 'negocier'); assert.ok(c.offers.every(o => o.price <= 12_000 && o.year === 2017));
  // Bénéfice voulu plus haut : le maximum baisse d'autant
  await f.flipTool({ action: 'client', prix_client: 12_000, benefice_min: 1500 }); const bon2 = (await f.flipView()).clients[0]!.offers.find(o => o.id === 'as:bon')!; assert.equal(bon.est!.max - bon2.est!.max, 1050);
  // Le client paie 12 000 €, mais pas une voiture qui en vaut 7 000 ou qui a 280 000 km
  const est = (marche: number | null) => ({ ...bon.est!, marche }); assert.match(core.clientDoubt(est(7000), 90_000)!, /7 000 €/); assert.match(core.clientDoubt(est(null), 280_000)!, /200 000 km/); assert.equal(core.clientDoubt(est(11_500), 90_000), null);
  // Message au client : jamais le prix d'achat, le lien ni la ville ; acompte = ce qu'il risque
  const kit = O.clientKit(bon)!; assert.match(kit.msg, /Prix : 12 000 €/); assert.doesNotMatch(kit.msg, /9 000|http|Bruxelles|bénéfice/); assert.ok(kit.acompte >= 500 && kit.acompte <= 4800);
  assert.equal(O.clientKit({ ...bon, price: 10_500, est: { ...bon.est!, marche: 10_000, frais: 500, rep: { min: 0, max: 0, mid: 0 } } })!.acompte, 1800);
  // Passage automatique : rien de neuf = silence ; nouvelle voiture = dite une fois ; baisse de prix = dite ; sites muets = liste gardée
  await f.flipTool({ action: 'client', prix_client: 12_000, benefice_min: 450, nom: 'Sami' }); assert.equal(await O.ordersAuto(), null);
  LIST.push(asAd('neuf', 9500, 110_000)); const n1 = await O.ordersAuto(); assert.match(n1!, /offres\/neuf/); assert.match(n1!, /Sami/); assert.doesNotMatch(n1!, /offres\/bon/); assert.equal(await O.ordersAuto(), null);
  LIST.find(x => x.id === 'neuf')!.price.priceRaw = 9000; assert.match((await O.ordersAuto())!, /Prix baissé/);
  const nb = (await f.flipView()).clients[0]!.offers.length; mute = true; assert.equal(await O.ordersAuto(), null); mute = false; assert.equal((await f.flipView()).clients[0]!.offers.length, nb);
  await f.flipTool({ action: 'client', suivi: false }); LIST.push(asAd('neuf2', 9100, 111_000)); assert.equal(await O.ordersAuto(), null);
  // Analyse à fond et suivi : le prix du client est gardé
  const an = await f.flipAnalyse({ id: 'as:bon', order: c.id }); assert.equal(an.est!.client, 12_000); assert.match(f.dossierText(an, v.cfg), /Ton client paie : 12 000 €/);
  const d = await f.flipAdd({ offer: 'as:bon', order: c.id }); assert.equal(d.deal.plan!.resale, 12_000);
  // L'associé ne voit jamais les clients de Kouider
  _setAssocCfg?.({ actif: true, nom: 'Karim' } as never); assert.equal((await runAsAssociate(() => f.flipView())).clients.length, 0);
  // Une phrase de pub n'est pas une panne
  const { troubles } = await import('../integrations/flip-signals.js'); assert.equal(troubles('Avec un souci constant du détail, nous sommes à vos côtés').length, 0); assert.equal(troubles('Petit souci de boîte à froid').length, 1);
  // Erreurs claires, et voiture retirée
  assert.match(await f.flipTool({ action: 'client', voiture: 'Audi', prix_client: 12_000 }), /❌.*marque et le modèle/); assert.match(await f.flipTool({ action: 'client', voiture: 'Audi A3 2017', prix_client: 12 }), /❌ Prix du client/);
  await O.orderDel(c.id); assert.equal((await f.flipView()).clients.length, 0);
  console.log('✅ recherche pour un client');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
