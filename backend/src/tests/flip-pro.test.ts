/** Achat-revente, 19/12 : lecture fine, négociation, suivi, documents. Rien de réel n'est écrit. Run: npx tsx --env-file ../.env src/tests/flip-pro.test.ts */
import assert from 'node:assert/strict';
process.env['FLIP_TEST'] = '1';
const mem = new Map<string, string>(), pages = new Map<string, string | number>(), real = globalThis.fetch;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (/supabase\.co/.test(url)) {
    if (/app_kv/.test(url)) {
      if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
      if (m === 'POST') { for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201); }
    }
    return js([], m === 'GET' ? 200 : 201);
  }
  if (/autoscout24|2ememain/.test(url)) { const p = pages.get(url); return typeof p === 'string' ? new Response(p) : new Response('', { status: p ?? 404 }); }
  if (/googleapis|api\.(openai|anthropic|groq)|nvidia|openrouter/.test(url)) return js({}, 500);
  return real(u, i);
}) as typeof fetch;
async function main() {
const S = await import('../integrations/flip-search.js'), s = await import('../integrations/flip-signals.js'), c = await import('../integrations/flip-core.js'), k = await import('../integrations/flip-cost.js'), f = await import('../integrations/flip.js'), R = await import('../integrations/flip-read.js'), D = await import('../integrations/flip-docs.js');
const { _setAssocCfg, runAsAssociate } = await import('../auth/associate.js'); await (await import('../auth/associate-config.js')).assocConfigReady;

// Frais cachés : vraies phrases d'annonces du 19/12
const fee = (t: string) => s.hiddenFees(t).map(x => x.eur).join(',');
assert.equal(fee('Avec controle technique à la vente (formulaire Rose et carpass + 200 euros)'), '200'); assert.equal(fee('démarre et roule très bien.\n+ 150 euros pour le controle technique'), '150');
assert.equal(fee('Un supplément obligatoire de 199 € pour le pack livraison est à ajouter au prix affiché.\nUn supplément obligatoire de 199 € pour le pack'), '199'); assert.equal(fee('Extension de garantie Mondial+ : 1 an pour 500 €'), ''); assert.equal(fee('Prix 1800€, 92.000 km'), '');
// Symptômes et pannes
const ids = (t: string) => k.simpleRepairs(t).map(r => r.id).sort().join(',');
assert.equal(ids('Bon état.\nTémoin moteur'), 'voyant_moteur'); assert.equal(ids('Démarre et roule.Moteur tremble'), 'symptome'); assert.equal(ids('il y a une vibration il faut contrôler bougies ou bobine ou moteur'), 'symptome'); assert.match(ids('MOTORSCHADE / DEGATS MOTEUR'), /^moteur$/);
assert.equal(ids('Problème de cylindre d\'entraînement à démarrage automatique uniquement'), 'demarrage'); for (const t of ['Aucun voyant moteur', 'Pas de vibration', 'Moteur impeccable', 'Démarre très bien']) assert.equal(ids(t), '', t);
assert.ok(c.redFlags('MOTORSCHADE / DEGATS MOTEUR').includes('grosse panne annoncée')); assert.ok(c.redFlags('A VENDRE UNIQUEMENT MARCHAND OU EXPORTATION').length >= 2);
assert.deepEqual(c.redFlags('Le véhicule est prêt à être immatriculé ici o pour export.'), []); assert.deepEqual(c.redFlags('Controle ok ou export'), []); assert.ok(c.redFlags('Pour réparation ou export').length);
assert.ok(s.troubles('véhicule roule il y a une vibration il faut contrôler bougies').length); for (const t of ['Aucun problème', 'Geen gebreken', 'Entretenue par mon mécanicien depuis 10 ans']) assert.deepEqual(s.troubles(t), [], t);
assert.ok(s.troubles('Témoin moteur').length); assert.ok(s.troubles('la kap electric ne fonctionne plus! a prendre').length); assert.ok(!c.sameModel('Peugeot 207', 'Peugeot 207 CC cabriolet', '207')); assert.ok(!c.sameModel('Seat Ibiza', 'Seat Ibiza ST 1.2', 'Ibiza'));
// Distance retrouvée par le nom de la ville
for (const [c0, lo, hi] of [['Auderghem', 3, 15], ['Anvers', 40, 60], ["Braine-l'Alleud", 15, 35], ['Montignies-sur-Sambre (Charleroi)', 55, 80], ['LIÈGE', 100, 130], ['Temse', 35, 60]] as const) { const d0 = k.roadKm(undefined, c0)!; assert.ok(d0 >= lo && d0 <= hi, `${c0} ${d0}`); }
assert.equal(k.roadKm(undefined, 'Trou perdu'), null);
// Contradictions, étranger, arnaque
const ad = { model: 'Ford Fiesta', title: 'Ford Fiesta', price: 2200, year: 2015, km: 140_000 };
assert.match(s.contradictions(ad, '🚗 Ford Fiesta 2017 – manuel').join(), /2017/); assert.match(s.contradictions(ad, 'Prix : 2 900 €').join(), /2 900 €/); assert.match(s.contradictions(ad, 'kilométrage : 210 000').join(), /210 000/); assert.match(s.contradictions(ad, 'Lichtevracht auto').join(), /utilitaire/); assert.deepEqual(s.contradictions(ad, 'Année : 2015, prix : 2200 €, kilométrage : environ 140 000 km, entretien 2024'), []);
assert.match(s.contradictions({ ...ad, model: 'Toyota Yaris', title: 'Toyota Yaris' }, 'TOYOTA YARIS ( DAIHTSU CHARADE )').join(), /Daihatsu/);
assert.equal(s.foreign({ pays: 'NL', text: '' }), 'aux Pays-Bas'); assert.equal(s.foreign({ pays: 'BE', text: 'Le véhicule était immatriculé en France' }), 'en France'); assert.equal(s.foreign({ pays: 'BE', text: 'Belle voiture' }), null);
assert.ok(s.scamSigns('paiement par Western Union').length); assert.ok(s.scamSigns('je suis à l\'étranger').length); assert.deepEqual(s.scamSigns('Pas d\'échange, visible à Jette'), []);
// Car-Pass : texte réel de la page
const cp = 'Km Date\n98 519\t09/11/2026\n91 367 09/02/2026\n82 461 09/05/2025\n73 511 08/04/2024\n67 155 24/03/2023\n47 574 15/09/2021\n45 000 10/10/2020\n33 383 25/03/2019\nContrôle après accident nécessaire Non\nKm: 91 367, Date 09/02/2026 entretien\nCe véhicule a été importé d’occasion de l’étranger.', now = Date.parse('2026-12-19');
const p = s.readCarPass(cp, { km: 98_000 }, now)!; assert.equal(p.n, 8); assert.equal(p.ok, true); assert.equal(p.dernier, 98_519); assert.ok(p.parAn! > 7000 && p.parAn! < 10_000); assert.ok(p.lignes.some(x => /Importée/.test(x)));
assert.match(s.readCarPass('150 000 01/02/2022\n90 000 01/02/2024', {}, now)!.alertes.join(), /reculé/); assert.match(s.readCarPass(cp, { km: 60_000 }, now)!.alertes.join(), /fausse/); assert.equal(s.readCarPass('bonjour'), null); assert.match(s.readCarPass(cp.replace('nécessaire Non', 'nécessaire Oui'), {}, now)!.titre, /pas sans/);
// Offres : montent, jamais au-dessus du maximum
for (const [pr, mx] of [[2500, 2300], [2500, 2800], [1900, 900], [3250, 3850]] as const) for (const a of [[], ['x'], ['x', 'y', 'z']]) { const o = s.offers(pr, mx, a); assert.ok(o.length >= 2); for (let i = 1; i < o.length; i++) assert.ok(o[i]!.eur > o[i - 1]!.eur, `${pr}/${mx}`); assert.ok(o.at(-1)!.eur <= Math.min(pr, mx)); }
assert.deepEqual(s.offers(2000, 0, []), []);
const st = s.priceSteps(3000, 2600, 2700); assert.ok(st[0]!.prix > st[1]!.prix && st[1]!.prix > st[2]!.prix); assert.equal(st[2]!.perte, true);
assert.ok(s.weakPoints({ model: 'Volkswagen Polo', year: 2011, km: 120_000, fuel: 'Essence', title: '' }).some(x => /TSI/.test(x))); assert.ok(!s.weakPoints({ model: 'Volkswagen Polo', year: new Date().getFullYear() - 7, km: 50_000, fuel: 'Essence', title: '' }).length);
// Pages : le texte entier, pas l'extrait coupé ; garage reconnu ; offre publique sans nom
const em = (o: object) => ({ searchRequestAndResponse: { listings: [{ itemId: 'm1', title: 'Toyota Yaris', vipUrl: '/v/autos/toyota/m1-x', priceInfo: { priceCents: 200000, priceType: 'FIXED' }, attributes: [{ key: 'constructionYear', value: '2012' }, { key: 'mileage', value: '100000' }, { key: 'fuel', value: 'Essence' }, { key: 'transmission', value: 'Automatique' }], ...o }] } });
assert.equal(S.parseEM(em({ extendedAttributes: [{ key: 'advertiser', value: 'Entreprise' }] }), 'Toyota Yaris')[0]!.priv, false); assert.equal(S.parseEM(em({ extendedAttributes: [{ key: 'advertiser', value: 'Particulier' }] }), 'Toyota Yaris')[0]!.priv, true); assert.equal(S.parseEM(em({}), 'Toyota Yaris')[0]!.pro, undefined);
const fe = R.ficheEM({ priceInfo: { priceCents: 325000 }, bidsInfo: { bids: [{ value: 270000, user: { nickname: 'Jean Dupont' } }, { value: 220 }] }, seller: { sellerType: 'TRADER', location: { countryAbbreviation: 'BE' } }, carAttributes: { groupedWithIcons: [{ attributes: [{ key: 'euronormBE', value: 'Euro 6' }, { key: 'powerInKiloWatt', value: 44 }] }] }, automotiveTrustIndicators: { qualityMarks: [{ type: 'ACCESS_TO_ALL_ENVIRONMENTAL_ZONES' }] } }, 'J&#x27;ai un souci<br />moteur');
assert.equal(fe.offre, 2700); assert.equal(fe.nOffres, 1); assert.equal(fe.pro, true); assert.equal(fe.euro, 'Euro 6'); assert.equal(fe.hp, 60); assert.equal(fe.lez, true); assert.ok(!JSON.stringify(fe).includes('Dupont')); assert.match(fe.text, /^J'ai un souci\nmoteur$/);
// Comparables : même boîte si possible ; frais cachés et étranger dans le calcul
const comp = (i: number, o: object = {}) => ({ id: `c${i}`, p: 4000 + i * 10, y: 2012, km: 100_000 + i, f: 'Essence', priv: true, ...o }), A = { id: 'a', year: 2012, km: 110_000, fuel: 'Essence', price: 2300 }, cfg = c.DEFAULT_CFG, many = Array.from({ length: 16 }, (_, i) => comp(i));
assert.ok(c.comparables({ ...A, boite: 'Boîte manuelle' }, [...many.map(x => ({ ...x, b: 'm' as const })), ...[20, 21].map(i => comp(i, { b: 'a' }))]).every(x => x.b === 'm'));
const fi = (text: string, o: object = {}) => ({ text, photos: [], v: 2 as const, ...o }), e0 = c.estimate(A, many, cfg, { fiche: fi('Très belle voiture') })!, e1 = c.estimate(A, many, cfg, { fiche: fi('Carpass et CT + 200 euros') })!, e2 = c.estimate(A, many, cfg, { fiche: fi('', { pays: 'NL' }) })!;
assert.equal(e0.profit - e1.profit, 200); assert.equal(e0.max - e1.max, 200); assert.equal(e0.profit - e2.profit, 250); assert.ok(c.estimate(A, many, cfg, { ratio: 0.9 })!.resale < e0.resale);
const full = { ...A, site: '2ememain' as const, url: '', model: 'Toyota Yaris', title: 'Toyota Yaris', city: '', priv: true };
assert.equal(c.verdict(full, e0, [], true, 450, fi('Belle voiture')).k, 'oui'); assert.equal(c.verdict(full, e0, [], true, 450, fi('il y a une vibration il faut contrôler'))  .k, 'verifier'); assert.equal(c.verdict(full, e0, [], true, 450, fi('', { pays: 'NL' })).k, 'verifier'); assert.equal(c.verdict(full, e0, [], true, 450, fi('paiement Western Union')).k, 'non');
// Note : entre 0 et 100, écrasée par un gros défaut ; bénéfice qui baisse avec le temps
const pv = (o: object = {}) => s.proView(full, e0, { minProfit: 450, impot: 0, flags: [], care: [], checked: true, fiche: fi('Belle voiture'.repeat(12)), frais: j => k.sumCosts(k.costLines(cfg, j)), ...o })!;
assert.ok(pv().score > 40 && pv().score <= 100); assert.ok(pv({ flags: ['accidentée'] }).score <= 15); assert.equal(pv({ impot: 33 }).net, Math.round(e0.profit * 0.67)); assert.equal(pv().net, null); assert.ok(pv().scen[1]!.gain > pv().scen[2]!.gain && pv().scen[2]!.gain > pv().scen[3]!.gain); assert.equal(pv().cash, 2300 + e0.frais); assert.equal(s.proView(full, null, {} as never), null);

// Suivi : défaut sur place → prix max plus bas ; étapes ; offres ; visite ; fiche corrigée
const off = { active: false, name: 'Karim', login: 'karim', lien: '', since: null, periods: [] }; _setAssocCfg(off);
const plan = { affiche: 3900, resale: 3700, rapide: 3400, frais: 500, rep: 0, profit: 900, jours: 25, max: 2700 }, today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }), back = (n: number) => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);
mem.set('flip:deals', JSON.stringify([{ id: 'z', at: 'x', by: 'kouider', title: 'Toyota Yaris 2012', etat: 'a_voir', solo: true, frais: [], demande: 2500, km: 98_000, plan, infos: { carburant: 'Essence', boite: 'Boîte manuelle', plus: ['Climatisation', 'Contrôle technique annoncé en ordre'] } }]));
let d = (await f.flipAct('z', 'defaut', { piece: 'pneus' })).deal!; assert.equal(d.trouveEur, 270); assert.equal(d.max, 2400); d = (await f.flipAct('z', 'defaut', { piece: 'pneus' })).deal!; assert.equal(d.max, 2700); await f.flipAct('z', 'defaut', { piece: 'freins' });
await assert.rejects(f.flipAct('z', 'defaut', { piece: 'nimp' }), /inconnu/); await assert.rejects(f.flipAct('z', 'visite', { d: back(3), h: '10:00' }), /passé/); await assert.rejects(f.flipAct('z', 'visite', { d: today, h: '25:00' }), /heure/);
assert.match((await f.flipAct('z', 'visite', { d: today, h: '14:30' })).message, /14h30, et dans ton agenda/); assert.equal((await f.flipNext())!.tag, 'VISITE AUJOURD\'HUI');
await assert.rejects(f.flipAct('z', 'carpass', { texte: 'rien' }), /Copie toute la page/); assert.equal((await f.flipAct('z', 'carpass', { texte: cp })).deal!.carpass!.n, 8);
await assert.rejects(f.flipAct('z', 'offre', { eur: 3000 }), /prix que tu as payé/); await f.flipAct('z', 'achetee', { achat: 2300, le: back(30) }); assert.match((await f.flipAct('z', 'offre', { eur: 3000 })).message, /te resterait 700 €/); assert.match((await f.flipAct('z', 'offre', { eur: 2000 })).message, /perdrais 300 €/);
await f.flipAct('z', 'en_vente', { prix: 3900 }); const l0 = JSON.parse(mem.get('flip:deals')!); assert.equal(l0[0].achatLe, back(30)); l0[0].venteLe = back(21); mem.set('flip:deals', JSON.stringify(l0)); d = (await f.flipDeals())[0]!; assert.equal(d.conseil!.prix, 3650); assert.match((await f.flipNext())!.title, /Baisse à 3 650 €/);
await f.flipAct('z', 'en_vente', { prix: 3650 }); assert.equal((await f.flipDeals())[0]!.conseil, null); await f.flipAct('z', 'modifier', { km: '99 000' }); assert.equal((await f.flipDeals())[0]!.km, 99_000);
// Documents
let a = D.saleAd((await f.flipDeals())[0]!); assert.match(a.fr, /À savoir :\n- Freins/); assert.ok(!/Contrôle technique pour la vente passé|annoncé en ordre/.test(a.fr)); assert.ok(a.manque.length === 2 && a.photos.length === 12);
await f.flipAct('z', 'etape', { etape: 'repare' }); await f.flipAct('z', 'etape', { etape: 'ct_vente' }); a = D.saleAd((await f.flipDeals())[0]!); assert.ok(!/À savoir/.test(a.fr)); assert.match(a.fr, /Contrôle technique pour la vente passé/); assert.match(a.nl, /Gekeurd/);
const pdf = await D.contractPdf((await f.flipDeals())[0]!, { type: 'vente', acheteur: 'Test 😀 Élodie', prix: 3500 }); assert.ok(Buffer.from(pdf.base64, 'base64').subarray(0, 4).toString() === '%PDF'); assert.ok(![...mem.values()].some(v => v.includes('Élodie')));
await f.flipAct('z', 'vendue', { vendu: 3500 }); assert.equal((await f.flipAct('z', 'etape', { etape: 'rendre_plaque' })).message, 'Noté.'); await assert.rejects(f.flipAct('z', 'offre', { eur: 1 }), /déjà vendue/);
const b = f.bilan(await f.flipDeals()); assert.equal(b.rendement, 52); assert.equal(b.ecart, 300); assert.equal((await D.registerXlsx(await f.flipDeals(), null)).n, 1);
// Filtres appliqués tout de suite, annonces cachées qui reviennent, ancienne lecture jamais « va la voir »
const est = { ...e0, profit: 900 }, O = (id: string, o: object = {}) => ({ ...full, id, url: `https://www.2ememain.be/v/autos/x/${id}-y`, est, flags: [], care: [], seenAt: new Date().toISOString(), checked: true, fiche: fi('Belle voiture très propre, entretien suivi, tout est en ordre et elle roule bien'), ...o });
mem.set('flip:ads', JSON.stringify({ at: new Date().toISOString(), looked: 4, notes: [], offers: [O('m1'), O('m2', { fuel: 'Diesel' }), O('m3', { pro: true, priv: false }), O('m4', { fiche: { text: 'x', photos: [] } })] }));
let v = await f.flipView(); assert.equal(v.offers.length, 4); assert.equal(v.offers.find(x => x.id === 'm1')!.good, true); assert.equal(v.offers.find(x => x.id === 'm4')!.good, false); assert.ok(v.marche.length && v.pieces.length > 20 && v.offers[0]!.ana!.offres.length);
await f.setFlipCfg({ essence: true, particulier: true }); assert.deepEqual((await f.flipView()).offers.map(x => x.id).sort(), ['m1', 'm4']); await f.flipHide('m1'); assert.equal((await f.flipView()).caches, 1); await f.flipUnhide(); assert.equal((await f.flipView()).offers.length, 2);
// Outil + associé : il ne voit pas la voiture de Kouider seul, ni ses documents
assert.match(await f.flipTool({ action: 'bilan' }), /1 vendue/); assert.match(await f.flipTool({ action: 'marche' }), /rapportent/); assert.match(await f.flipTool({ action: 'cote', voiture: 'Yaris', annee: 2012 }), /^❌/);
_setAssocCfg({ ...off, active: true, since: today, periods: [{ name: 'Karim', from: today, to: null }] }); await assert.rejects(runAsAssociate(() => f.flipDeal('z')), /introuvable/);
v = await runAsAssociate(() => f.flipView()); assert.equal(v.offers.length, 0); assert.equal(v.marche.length, 0); assert.equal(v.deals.length, 0); assert.equal(v.bilan.rendement, null);
console.log('✅ flip-pro'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
