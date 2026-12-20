/** Capital achat-revente. Rien de réel n'est lu ni écrit. Run: npx tsx --env-file ../.env src/tests/flip-capital.test.ts */
import assert from 'node:assert/strict';
process.env['FLIP_TEST'] = '1';
const mem = new Map<string, string>(); let down = false; const real = globalThis.fetch;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (/supabase\.co/.test(url)) {
    if (/app_kv/.test(url)) {
      const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? '');
      if (m === 'GET') { if (down && k === 'flip:capital') return js({ message: 'panne' }, 400); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
      if (m === 'POST') { for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201); }
    }
    return js([], m === 'GET' ? 200 : 201);
  }
  if (/localhost|127\.0\.0\.1/.test(url)) return real(u, i);
  return js({}, 500);
}) as typeof fetch;
async function main() {
  const C = await import('../integrations/flip-capital.js'), f = await import('../integrations/flip.js'), { runAsAssociate, _setAssocCfg, ASSOCIATE_TOOLS } = await import('../auth/associate.js'); await (await import('../auth/associate-config.js')).assocConfigReady;
  const off = { active: false, name: 'Karim', login: 'karim', lien: '', since: null, periods: [] }; _setAssocCfg(off);
  const car = (id: string, o: object) => ({ id, at: 'x', by: 'kouider', title: `Test ${id}`, etat: 'achetee', solo: true, frais: [], ...o });
  // Départ avec une voiture déjà payée (1 000 €) et une déjà vendue : rien compté deux fois
  mem.set('flip:deals', JSON.stringify([car('a', { achat: 1000, achatPar: { kouider: 1000, karim: 0 }, achatLe: '2026-12-01' }), car('v', { etat: 'vendue', achat: 500, achatPar: { kouider: 500, karim: 0 }, vendu: 900, venduLe: '2026-12-02' })]));
  assert.deepEqual(await C.capitalView(), { on: false }); await assert.rejects(C.capitalAct({ quoi: 'but', eur: 5000 }), /combien tu commences/); await assert.rejects(C.capitalAct({ quoi: 'mis', eur: 'abc' }), /montant/);
  let c = (await C.capitalAct({ quoi: 'depart', eur: '2 000' })).capital; assert.deepEqual([c.total, c.dispo, c.bloque, c.gain], [3000, 2000, 1000, 0]);
  await assert.rejects(C.capitalAct({ quoi: 'depart', eur: 5 }), /déjà suivi/);
  await f.flipAct('a', 'frais', { eur: 100, label: 'Pneus' }); c = await C.capitalView() as typeof c; assert.deepEqual([c.total, c.dispo, c.bloque], [3000, 1900, 1100]);
  await f.flipAct('a', 'vendue', { vendu: 1700 }); c = await C.capitalView() as typeof c; assert.deepEqual([c.total, c.dispo, c.bloque, c.gain], [3600, 3600, 0, 600]); assert.equal(c.courbe.at(-1), 3600);
  // Impôts et TVA gardés de côté
  await f.setFlipCfg({ impot: 25 }); c = await C.capitalView() as typeof c; assert.equal(c.garder, 150); assert.equal(c.total, 3450);
  await f.setFlipCfg({ inscrit: true }); c = await C.capitalView() as typeof c; assert.equal(c.garder, 121 + r2((600 - 121) * 0.25)); await f.setFlipCfg({ impot: 0, inscrit: false });
  // Objectif, reprise, FIK, erreur corrigée
  c = (await C.capitalAct({ quoi: 'but', eur: 10_000 })).capital; assert.equal(c.reste, 6400); assert.equal(c.vrai, false); assert.equal(c.parVente, 450); assert.equal(c.ventes, 15); assert.equal(c.mois, null);
  await assert.rejects(C.capitalAct({ quoi: 'repris', eur: 4000 }), /3 600 €/); c = (await C.capitalAct({ quoi: 'fik', eur: 600 })).capital; assert.deepEqual([c.total, c.fik, c.reste], [3000, 600, 6400]);
  c = (await C.capitalAct({ quoi: 'retirer', id: c.mv[0]!.id })).capital; assert.deepEqual([c.total, c.fik], [3600, 0]);
  const two = await Promise.all([C.capitalAct({ quoi: 'mis', eur: 10 }), C.capitalAct({ quoi: 'mis', eur: 20 })]); assert.equal(two[1]!.capital.total, 3630);
  // 3 vraies ventes → vraie moyenne et durée ; une perte compte ; partage 50/50 = sa moitié seulement
  const K = { le: '2026-01-01', base: {}, ignore: [], mv: [{ id: '1', d: '2026-01-01', eur: 3000, k: 'mis' as const }], but: 9000 }, cfg = await f.flipCfg(), s = (id: string, gain: number, o: object = {}) => ({ id, title: id, etat: 'vendue' as const, achat: 1000, vendu: 1000 + gain, venduLe: '2026-02-01', achatLe: '2026-01-02', math: { cout: 1000, gain, prevu: null, paye: { kouider: 1000, karim: 0 }, parts: gain > 0 ? { kouider: gain, karim: 0 } : null, rendre: null, jours: 30, ...o } });
  c = C.capital(K, [s('1', 600), s('2', 600), s('3', 600)], cfg); assert.deepEqual([c.total, c.vrai, c.parVente, c.ventes, c.mois], [4800, true, 600, 7, 7]); assert.ok(c.etapes.find(e => e.id === 'trois')!.fait);
  c = C.capital(K, [s('1', -400), s('2', 600, { parts: { kouider: 300, karim: 300 }, paye: { kouider: 500, karim: 500 } })], cfg); assert.equal(c.total, 2900);
  c = C.capital(K, [s('1', -400, { paye: { kouider: 500, karim: 500 } })], cfg); assert.equal(c.total, 2800);
  c = C.capital(K, [s('1', -400), s('2', -400), s('3', -400)], cfg); assert.equal(c.ventes, null); assert.ok(!c.etapes.find(e => e.id === 'trois')!.fait);   // ventes à perte : aucune promesse
  c = C.capital({ ...K, mv: [] , but: null }, [], cfg); assert.equal(c.total, 0); assert.equal(c.pct, null); assert.match(C.suivant(c), /Il te manque/); assert.ok(Math.abs(c.besoin - cfg.budget - c.frais) < 1);
  // Outil ; panne = jamais « 0 € » ni départ effacé ; associé : rien
  assert.match(await C.capitalTool({ action: 'voir' }), /pas encore une moyenne réelle/); const before = mem.get('flip:capital'); down = true; assert.equal('capital' in await f.flipView(), false); await assert.rejects(C.capitalAct({ quoi: 'mis', eur: 5 })); down = false; assert.equal(mem.get('flip:capital'), before);
  await f.setFlipCfg({ budget: 2350 }); assert.equal((await f.flipView()).cfg.budget, 2350); assert.ok('capital' in await f.flipView());
  const id = (await f.flipAdd({ title: 'Opel Corsa 2010' })).deal.id; assert.match(await f.flipTool({ action: 'achetee', voiture: id, montant: 1000 }), /Ton capital voitures : 3 630 €, dont 2 630 €/); assert.match(await f.flipTool({ action: 'vendue', voiture: id, montant: 1500 }), /Ton capital voitures : 4 130 €/);
  const today = new Date().toLocaleDateString('en-CA'); _setAssocCfg({ ...off, active: true, since: today, periods: [{ name: 'Karim', from: today, to: null }] });
  const v = await runAsAssociate(() => f.flipView()); assert.equal('capital' in v, false); assert.equal(v.cfg.budget, 4000); await assert.rejects(runAsAssociate(() => C.capitalAct({ quoi: 'mis', eur: 5 })), /Action inconnue/); assert.ok(!ASSOCIATE_TOOLS.has('capital_voitures'));
  // Ses phrases : jamais prises pour l'épargne ni la caisse
  const { parseLifeGoalCommand: L } = await import('../integrations/foresight.js'), { parseMoneyCommand: M } = await import('../integrations/argent-direct.js');
  for (const t of ['je mets 200 € de côté pour les voitures', "j'ai mis 300 de côté pour l'achat-revente", 'ajoute 150 € au capital voitures', 'c\'est combien mon capital voitures ?', 'où en est mon capital achat revente']) { assert.equal(L(t), null, t); assert.equal(M(t), null, t); }
  assert.deepEqual(L('je mets 200 € de côté'), { kind: 'epargne', value: 200, add: true }); assert.deepEqual(L("j'ai 17 000 de côté"), { kind: 'epargne', value: 17000, add: false }); assert.equal(M('mon capital total ?')?.ask?.kind, 'total');
  console.log('✅ flip-capital'); process.exit(0);
}
const r2 = (n: number) => Math.round(n * 100) / 100;
main().catch(e => { console.error('❌', e); process.exit(1); });
