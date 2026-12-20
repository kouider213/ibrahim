/** Achat-revente auto (18/12). Rien de réel n'est écrit : app_kv est remplacé par une mémoire. Run: npx tsx --env-file ../.env src/tests/flip.test.ts */
import assert from 'node:assert/strict';
const mem = new Map<string, string>(), real = globalThis.fetch;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (/supabase\.co/.test(url)) {
    if (/app_kv/.test(url)) {
      if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
      if (m === 'POST') { for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201); }
    }
    return js([], m === 'GET' ? 200 : 201);
  }
  if (/autoscout24|2ememain/.test(url)) throw new Error('réseau coupé');
  return real(u, i);
}) as typeof fetch;
async function main() {
const c = await import('../integrations/flip-core.js'), f = await import('../integrations/flip.js');
const { _setAssocCfg, runAsAssociate, associateRouteAllowed, ASSOCIATE_TOOLS } = await import('../auth/associate.js');
const { assocConfigReady } = await import('../auth/associate-config.js'); await assocConfigReady;

// Défauts écrits dans l'annonce
for (const t of ['Moteur HS, à remorquer', 'boite de vitesse à refaire', 'Motor defect', 'moteur endommagé', 'Peugeot 208 refuser pour le CO', 'CT refusé pour cause de CO', 'vendue pour export', 'zonder keuring', 'véhicule accidenté', 'ne démarre plus', 'joint de culasse', 'wagen met schade', 'prix marchand']) assert.ok(c.redFlags(t).length, t);
for (const t of ['Jamais accidentée, carnet complet', 'geen schade, 1ste eigenaar', 'Moteur à chaîne très fiable', 'aucune panne, contrôle technique OK', 'Contrôle technique vierge pour la vente', 'Start en rijdt zeer goed', 'embrayage neuf, moteur impeccable', 'non accidenté']) assert.deepEqual(c.redFlags(t), [], t);
// Modèles
assert.ok(c.sameModel('Toyota Yaris', 'x', 'Yaris')); assert.ok(!c.sameModel('Toyota Yaris', 'Toyota Auris', 'Auris')); assert.ok(c.sameModel('Peugeot 208', 'Peugeot 208 1.2')); assert.ok(!c.sameModel('Peugeot 208', 'Peugeot 2008')); assert.ok(!c.sameModel('Hyundai i10', 'Hyundai i100')); assert.ok(c.sameModel('Citroen C3', 'CITROËN C3')); assert.ok(!c.sameModel('Citroen C3', 'Citroen C3 Pluriel', 'C3'));
assert.equal(c.cleanKm('145', 2007), null); assert.equal(c.cleanKm('95000', 2007), 95000);
// Estimation : jamais de chiffre sous 5 annonces comparables, revente prudente
const comp = (i: number, o: Partial<import('../integrations/flip-core.js').Comp> = {}) => ({ id: `c${i}`, p: 4000 + i * 10, y: 2012, km: 100_000 + i, f: 'Essence', priv: true, ...o });
const ad = { id: 'a', year: 2012, km: 110_000, fuel: 'Essence', price: 2500 }, cfg = c.DEFAULT_CFG;
assert.equal(c.estimate(ad, [1, 2, 3, 4].map(i => comp(i)), cfg), null);
const e = c.estimate(ad, Array.from({ length: 16 }, (_, i) => comp(i)), cfg)!; assert.ok(e.resale >= 3650 && e.resale <= 3900, String(e.resale)); assert.equal(e.profit, e.resale - 2500 - e.frais); assert.equal(e.frais, e.couts.reduce((x, y) => x + y.eur, 0)); assert.ok(e.max + 450 + e.frais <= e.resale && e.max > 2500); assert.ok(e.sure);
assert.ok(e.affiche > e.resale && e.rapide < e.resale && e.pire < e.profit);
// Frais, réparations, délai
const k = await import('../integrations/flip-cost.js'), ids = (t: string) => k.simpleRepairs(t).map(r => r.id).sort().join(',');
assert.deepEqual(e.couts.map(x => x.k), ['trajet', 'plaque', 'assurance', 'papiers', 'prepa', 'imprevus']);
assert.deepEqual(k.costLines({ ...cfg, garde: 'prive' }, 30).map(x => x.k), ['trajet', 'papiers', 'prepa', 'imprevus']);
assert.equal(k.costLines({ ...cfg, garde: 'prive' }, 30, { text: '', photos: [], lat: 51.2194, lon: 4.4025 })[0]!.eur, 320);   // Anvers, sur plateau
assert.equal(ids('Embrayage à refaire. Pneus neufs'), 'embrayage'); assert.equal(ids('Airco defect, remmen te vervangen'), 'clim,freins'); assert.equal(ids('Perd de l\'huile'), 'fuite_huile');
for (const t of ['Embrayage neuf, freins remplacés', 'Rien à prévoir sur les freins', 'Jamais accidentée, aucune rouille', 'Distribution faite à 90 000 km', 'geen roest, banden nieuw']) assert.equal(ids(t), '', t);
const txt = 'Belle Yaris. Koppeling slipt, te vervangen.';
assert.equal(k.checkRepairs([{ id: 'embrayage', phrase: 'Koppeling slipt' }, { id: 'turbo', phrase: 'turbo mort' }, { id: 'inconnu', phrase: 'Belle Yaris' }], txt, 'texte').length, 1);   // phrase inventée ou pièce inconnue = jetée
const er = c.estimate(ad, Array.from({ length: 16 }, (_, i) => comp(i)), cfg, { repairs: k.checkRepairs([{ id: 'embrayage', phrase: 'Koppeling slipt' }], txt, 'texte') })!;
assert.equal(er.rep.mid, 800); assert.ok(er.profit <= e.profit - 800 && er.max <= e.max - 800 && er.pire < e.pire - 1000); assert.ok(er.delai.jours > e.delai.jours);
assert.ok(c.estimate(ad, Array.from({ length: 16 }, (_, i) => comp(i)), cfg, { fiche: { text: '', photos: [], median: 3000 } })!.resale <= 2850);
assert.equal(k.lezBanned({ fuel: 'Diesel', year: 2012 }), true); assert.equal(k.lezBanned({ fuel: 'Diesel', year: 2018 }), false); assert.equal(k.lezBanned({ fuel: 'Diesel', year: 2015 }), null); assert.equal(k.lezBanned({ fuel: 'Diesel', year: 2014 }, 'Euro 6'), false); assert.equal(k.lezBanned({ fuel: 'Essence', year: 2008 }), false);
// Avis : jamais « oui » sans lecture, avec gros défaut ou prix douteux
const A = { ...ad, site: '2ememain' as const, url: '', model: 'Toyota Yaris', title: 'Toyota Yaris', city: '', priv: true, price: 2300 }, E = c.estimate(A, Array.from({ length: 16 }, (_, i) => comp(i)), cfg)!;
assert.equal(c.verdict(A, E, [], true, 450).k, 'oui'); assert.equal(c.verdict(A, E, [], false, 450).k, 'verifier'); assert.equal(c.verdict(A, E, ['accidentée'], true, 450).k, 'non'); assert.equal(c.verdict({ ...A, price: 1500 }, c.estimate({ ...A, price: 1500 }, Array.from({ length: 16 }, (_, i) => comp(i)), cfg)!, [], true, 450).k, 'verifier');
assert.equal(c.verdict({ ...A, price: 2900 }, c.estimate({ ...A, price: 2900 }, Array.from({ length: 16 }, (_, i) => comp(i)), cfg)!, [], true, 450).k, 'negocier'); assert.equal(c.verdict(A, null, [], true, 450).k, 'verifier');
assert.equal(c.kmSlope(Array.from({ length: 12 }, (_, i) => comp(i, { km: 60_000 + i * 10_000, p: 5000 - i * 200 }))), -0.02);
// Lien collé
assert.ok(f.adLink('https://www.2ememain.be/v/autos/kia/m2470058555-kia-picanto elle vaut le coup ?')); assert.ok(f.adLink('https://www.autoscout24.be/fr/offres/toyota-yaris-x'));
assert.equal(f.adLink('ajoute-la https://www.2ememain.be/v/autos/kia/m1-x'), null); assert.equal(f.adLink('https://evil.be/v/autoscout24.be/offres/x'), null); assert.equal(f.adLink('https://www.autoscout24.be/fr/lst/toyota'), null);
await assert.rejects(f.flipAnalyse({ url: 'https://exemple.be/v/1' }), /AutoScout24 ou 2ememain/); await assert.rejects(f.flipAnalyse({ url: 'https://www.2ememain.be/v/autos/x/m1-y' }), /ouvrir cette annonce/);
assert.ok(c.estimate(ad, Array.from({ length: 16 }, (_, i) => comp(i, { priv: false })), cfg)!.resale < e.resale);
assert.equal(c.comparables(ad, [comp(1), comp(2, { p: 4010, km: 100_001 }), comp(3, { y: 2016 }), comp(4, { f: 'Diesel' }), comp(5, { km: 250_000 })]).length, 1);
assert.ok(c.firstOffer(2500, e.max) < 2500); assert.ok(c.firstOffer(2500, 1800) <= 1800);

// Associé éteint : tout à Kouider, même si l'associé est activé plus tard
const off = { active: false, name: 'Karim', login: 'karim', lien: '', since: null, periods: [] }, today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const onCfg = { ...off, active: true, since: today, periods: [{ name: 'Karim', from: today, to: null }] };
_setAssocCfg(off);
const a = (await f.flipAdd({ title: 'Toyota Yaris 2010', demande: 2500 })).deal; assert.equal(a.solo, true); assert.equal(a.shared, false);
await assert.rejects(f.flipAct(a.id, 'vendue', { vendu: 3000 }), /prix que tu as payé/);
await assert.rejects(f.flipAct(a.id, 'achetee', { achat: 'abc' }), /montant/);
await f.flipAct(a.id, 'achetee', { achat: '2 300', karim: 1000 });
await f.flipAct(a.id, 'frais', { eur: '150,50', label: 'Contrôle technique' });
let v = (await f.flipAct(a.id, 'en_vente', { prix: 3200 })).deal!; assert.equal(v.math.cout, 2450.5); assert.equal(v.math.prevu, 749.5); assert.equal(v.math.paye.karim, 0); assert.equal(v.math.parts!.karim, 0);
_setAssocCfg(onCfg); assert.equal((await f.flipDeals()).find(d => d.id === a.id)!.shared, false);
assert.equal((await runAsAssociate(() => f.flipDeals())).length, 0); await assert.rejects(runAsAssociate(() => f.flipAct(a.id, 'note', { note: 'x' })), /introuvable/);
await assert.rejects(runAsAssociate(() => f.setFlipCfg({ budget: 1 })), /Kouider/);

// Associé actif : chacun reprend ce qu'il a mis + la moitié du bénéfice
const b = (await f.flipAdd({ title: 'Kia Picanto 2012', solo: false })).deal; assert.equal(b.shared, true);   // 18/12 soir : partagée seulement si Kouider le choisit
await f.flipAct(b.id, 'achetee', { achat: 2000, karim: 800 }); await runAsAssociate(() => f.flipAct(b.id, 'frais', { eur: 100, label: 'Pneus' }));
const sold = await f.flipAct(b.id, 'vendue', { vendu: 2900 }); v = sold.deal!; assert.equal(v.math.gain, 800); assert.deepEqual(v.math.parts, { kouider: 400, karim: 400 }); assert.deepEqual(v.math.rendre, { kouider: 1600, karim: 1300 }); assert.equal(v.math.rendre!.kouider + v.math.rendre!.karim, 2900);
const journal = () => JSON.parse(mem.get('perso:journal') ?? '[]') as Array<{ amount: number }>, splits = () => JSON.parse(mem.get('fik:split_deals') ?? '[]') as Array<{ karim: number }>;
assert.equal(journal().length, 1); assert.equal(journal()[0]!.amount, 800); assert.equal(splits()[0]!.karim, 400);
await assert.rejects(f.flipAct(b.id, 'vendue', { vendu: 2900 }), /déjà vendue/); assert.equal(journal().length, 1); await assert.rejects(f.flipAct(b.id, 'supprimer', {}), /historique/);
// Voiture à lui seul vendue pendant que l'associé est actif : rien pour l'associé
await f.flipAct(a.id, 'vendue', { vendu: 3000 }); assert.equal(splits()[1]!.karim, 0); assert.equal(journal().length, 2);
// Perte : rien dans Mon argent
_setAssocCfg(off); const p = (await f.flipAdd({ title: 'Opel Corsa' })).deal; await f.flipAct(p.id, 'achetee', { achat: 1500 }); assert.match((await f.flipAct(p.id, 'vendue', { vendu: 1200 })).message, /perte de 300/); assert.equal(journal().length, 2);
assert.equal(f.totals(await f.flipDeals()).vendues, 3);
// Deux ajouts en même temps : aucun perdu
await Promise.all([1, 2, 3].map(i => f.flipAdd({ title: `Test ${i}` }))); assert.equal((await f.flipDeals()).length, 6);
// Réglages + site coupé : jamais de faux résultat
await assert.rejects(f.setFlipCfg({ models: ['Yaris'] }), /marque et le modèle/); assert.equal((await f.setFlipCfg({ budget: 3000 })).budget, 3000); assert.equal((await f.flipCfg()).kmMax, 180_000);
await f.setFlipCfg({ models: ['Toyota Yaris'] }); mem.set('flip:ads', JSON.stringify({ at: 'x', offers: [{ id: 'old' }], looked: 1, notes: [] })); f._resetFlip(); const s = await f.flipScan(); assert.equal(s.offers.length, 1); assert.match(s.notes[0]!, /rien renvoyé/);
assert.match(await f.flipTool({ action: 'vendue', voiture: 'inexistante', montant: 1 }), /^❌/);
assert.ok(associateRouteAllowed('/api/flip/deals')); assert.ok(ASSOCIATE_TOOLS.has('achat_revente'));
// Widget : en dernier, jamais au travail ni en congé
const { decideNext } = await import('../integrations/home-next.js');
const w = (mode: 'libre' | 'travail' | 'conge') => decideNext({ inbox: [], late: [], today: [], actions: [], skipped: [], mode, date: today, hhmm: '10:00', flip: { k: 'affaire:x', tag: 'T', title: 'Yaris', why: 'w', url: 'https://x' } });
assert.equal(w('libre')[0]!.kind, 'affaire'); assert.equal(w('travail').length, 0); assert.equal(w('conge').length, 0);
console.log('✅ flip'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
