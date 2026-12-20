/** Tour de la voiture, négociation, comparaison, achats (20/12). app_kv en mémoire, réseau coupé. Run: npx tsx --env-file ../.env src/tests/car-tour.test.ts */
import assert from 'node:assert/strict';
const mem = new Map<string, string>();
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (!/supabase\.co/.test(url)) throw new Error('réseau coupé'); if (!/app_kv/.test(url)) return js([], m === 'GET' ? 200 : 201);
  if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
  if (m === 'POST') for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201);
}) as typeof fetch;
async function main() {
  const T = await import('../integrations/car-tour.js'), K = await import('../integrations/flip-talk.js'), A = await import('../integrations/achats.js');
  for (const t of ['tour', 'Le tour de la voiture', 'fais le tour complet', 'regarde la carrosserie', 'elle a des défauts ?']) assert.ok(T.asksTour(t), t);
  for (const t of ['état des lieux départ Clio', 'retour voiture Benali', 'on fait un tour demain à Oran', 'bonjour']) assert.ok(!T.asksTour(t), t);
  const raw = { defauts: [{ piece: 'rouille', ou: 'bas de caisse', image: 2, sur: true }, { piece: 'licorne', image: 1 }, { piece: 'pneus', image: 9, sur: true }], km: '152 340 km', voyants: ['huile', 'x'], zones: ['avant'] }, a = T.cleanLook(raw, 3);
  assert.equal(a.vus.length, 1); assert.equal(a.km, 152340); assert.deepEqual(a.voyants, ['huile']); assert.ok(a.manque.includes('moteur')); assert.equal(T.cleanLook(null, 3).vus.length, 0); assert.equal(T.cleanLook({ km: 88 }, 1).km, null);
  const g = T.agree(a, T.cleanLook({ ...raw, km: 152341, defauts: [...raw.defauts, { piece: 'phare', ou: 'avant', image: 1, sur: true }] }, 3)); assert.equal(g.km, null); assert.equal(g.vus.find(v => v.piece === 'rouille')!.sur, true); assert.equal(g.vus.find(v => v.piece === 'phare')!.sur, false); assert.equal(T.agree(a, null).vus[0]!.sur, false);
  const car = { id: 'x', title: 'Yaris 2010', km: 180000, demande: 2500, max: 2400 }, t = T.tourText(car, T.agree(a, a), 3); assert.match(t, /moins que l'annonce/); assert.match(t, /passe de/); assert.match(t, /Propose/); assert.doesNotMatch(t, /undefined|NaN|null/);
  assert.match(T.tourText({ ...car, trouve: ['rouille'] }, T.agree(a, a), 3), /Ce que je vois/); assert.doesNotMatch(T.tourText({ ...car, trouve: ['rouille'] }, T.agree(a, a), 3), /passe de/); assert.match(T.tourText(null, T.cleanLook({}, 1), 1), /pas bien la voiture/); assert.match(T.tourText(null, T.cleanLook({ zones: ['avant'] }, 1), 1), /pas de défaut/);
  // Négociation : jamais au-dessus du maximum, jamais sous son offre
  const c = { title: 'Yaris', max: 2400 }; assert.match(K.answer(c, 2300), /bon pour toi/); assert.match(K.answer(c, 2800, 2100), /2.250/); assert.match(K.answer(c, 2800, 2400), /Ne monte plus/); assert.match(K.answer({ title: 'Y', max: null }, 2000), /pas de prix maximum/);
  for (let il = 1500; il <= 4000; il += 70) for (const moi of [null, 1200, 1900, 2150, 2350]) { const n = K.answer(c, il, moi).match(/Propose ([\d\s\u00a0]+)/)?.[1]; if (n) { const v = Number(n.replace(/\D/g, '')); assert.ok(v <= 2400 && v < il && (moi == null || v > moi), `${il}/${moi} → ${v}`); } }
  const p = { resale: 3500, frais: 200, rep: 100, profit: 700, jours: 20 }, cmp = K.compareCars([{ title: 'A', demande: 2500, max: 2400, plan: { ...p, profit: 300 } }, { title: 'B', demande: 2000, max: 2400, plan: p }, { title: 'C', max: null }]); assert.match(cmp, /prendrais B/); assert.ok(cmp.indexOf('2. A') > 0 && cmp.indexOf('3. C') > 0); assert.doesNotMatch(cmp, /undefined|NaN|null/);
  // Achats
  const n = '2026-12-20'; let x = A.makeAchat({ quoi: 'téléphone', en_ligne: true, date: '2026-12-18' }, n); assert.equal(x.retour, '2027-01-01'); assert.equal(x.garantie, '2028-12-18');
  x = A.makeAchat({ quoi: 'frigo', pays: 'DZ', prix: 90000, date: n }, n); assert.equal(x.retour, null); assert.equal(x.garantie, null); assert.equal(x.dev, 'DA'); assert.equal(A.makeAchat({ quoi: 'pull', date: n }, n).retour, null); assert.equal(A.makeAchat({ quoi: 'pull', date: '2027-05-05' }, n).d, n); assert.equal(A.plusMonths('2026-01-31', 1), '2026-02-28'); assert.equal(A.makeAchat({ quoi: 'vélo', occasion: true }, n).garantie, null);
  assert.match(await A.achatsTool({ action: 'ajouter', quoi: 'casque audio', magasin: 'Coolblue', prix: 99, en_ligne: true }), /Retour possible/); assert.match(await A.achatsTool({ action: 'ajouter', quoi: 'casque audio', magasin: 'Coolblue', prix: 99, en_ligne: true }), /Déjà/); assert.match(await A.achatsTool({ action: 'garantie', quoi: 'mon casque' }), /garantie légale/); assert.equal(await A.achatsMorning(), null);
  const old = JSON.parse(JSON.parse(JSON.stringify(mem.get('perso:achats')))); old[0].retour = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10); mem.set('perso:achats', JSON.stringify(old)); assert.match((await A.achatsMorning())!, /renvoyer/); assert.equal(await A.achatsMorning(), null); assert.match(await A.achatsTool({ action: 'supprimer', quoi: 'casque' }), /retiré/);
  console.log('✅ car-tour'); process.exit(0);
}
void main().catch(e => { console.error(e); process.exit(1); });
