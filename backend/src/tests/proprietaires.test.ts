/** 26/12 : « quand on modifie un truc, ça modifie vraiment tout ». Propriétaire, prix, nom, commission, suppression : MES BIENS, PARTENAIRES,
 *  PARC et IMMOBILIER doivent toujours dire la même chose. Base en mémoire, aucune vraie donnée ni réseau.
 *  Run: npx tsx --env-file ../.env src/tests/proprietaires.test.ts */
import assert from 'node:assert';
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {
  app_kv: [], bookings: [], cash_entries: [], car_photos: [], property_photos: [], car_views: [], reminders: [],
  cars: [{ id: 'c1', name: 'Auto Un', base_price: 30, resale_price: 40, available: true, seats: 5 }, { id: 'c2', name: 'Auto Un Plus', base_price: 20, resale_price: 50, available: true, seats: 5 }],
  properties: [{ id: 'p1', title: 'Villa', name: 'Villa', price: 10000, currency: 'DZD', status: 'disponible', transaction: 'location', price_type: 'jour' }],
  site_settings: [{ id: 1, whatsapp: '32400000000', phone: '', email: 'a@b.com', address: 'Adresse de départ', maps_url: 'x', instagram: '', tiktok: '', facebook: '', content: { rules: { min_age: 35 }, autre: 'à garder' } }],
};
let down = false;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = new URL(String(u instanceof Request ? u.url : u)), m = (i?.method ?? 'GET').toUpperCase(), t = url.pathname.split('/').pop()!;
  if (!/supabase\.co$/.test(url.hostname)) throw new Error('réseau coupé');
  const h = new Headers(i?.headers), one = /pgrst\.object/.test(h.get('accept') ?? '');
  const J = (x: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(x), { status, headers: { 'content-type': 'application/json', 'content-range': `*/${Array.isArray(x) ? x.length : 1}` } });
  if (down) return J({ message: 'base en panne' }, 500);
  const rows = (db[t] ??= []);
  const f = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'columns', 'or', 'offset'].includes(k));
  const ok = (r: Row) => f.every(([k, v]) => { const [, op, x] = v.match(/^((?:not\.)?\w+)\.(.*)$/s)!; const c = r[k];
    return op === 'eq' ? String(c) === x : op === 'in' ? x!.replace(/[()"]/g, '').split(',').includes(String(c)) : op === 'gte' ? String(c) >= x! : op === 'lte' ? String(c) <= x! : op === 'not.is' ? c != null : true; });
  const hit = rows.filter(ok), body = i?.body ? JSON.parse(String(i.body)) as Row | Row[] : null;
  if (m === 'PATCH') hit.forEach(r => Object.assign(r, body));
  if (m === 'DELETE') db[t] = rows.filter(r => !ok(r));
  if (m === 'POST') { const add = [body].flat() as Row[]; for (const a of add) { const old = t === 'app_kv' ? rows.find(r => r['key'] === a['key']) : undefined; if (old) Object.assign(old, a); else rows.push({ id: `n${rows.length}`, ...a }); } return J(one ? rows.at(-1) : add, 201); }
  if (one) return hit[0] ? J(hit[0]) : J({ code: 'PGRST116', message: 'aucune ligne', details: '0 rows' }, 406);
  return J(hit);
}) as typeof fetch;

async function main() {
  const P = await import('../integrations/partners.js'), B = await import('../integrations/mes-biens.js'), C = await import('../integrations/company.js'), kvs = await import('../integrations/app-store.js');
  const base = (id: string) => db['cars']!.find(c => c['id'] === id)!['base_price'];
  const view = async () => ({ biens: (await B.biensOverview()).assets, part: await P.listPartners() });
  const own = async (k: string) => (await view()).biens.find(a => a.key === k)!.owner;
  const a = await P.upsertPartner({ name: 'Samir' }), b = await P.upsertPartner({ name: 'Nadia', commission_pct: 25 });
  await P.linkCars(a.id, ['c1', 'c2']);
  assert.equal((await own('car:c1')).partner, 'Samir');

  // nom du partenaire changé → le même nom partout
  await P.upsertPartner({ name: 'Samir Auto' }, a.id);
  assert.equal((await own('car:c1')).partner, 'Samir Auto');

  // « elle est à moi » : plus chez le partenaire, prix propriétaire 0, jamais partagée
  assert.match(await B.mesBiens({ action: 'proprio', asset: 'car:c1', owner: 'moi' }), /✅/);
  assert.equal(base('c1'), 0); assert.equal((await own('car:c1')).kind, 'moi');
  assert.ok(!(await view()).part.some(p => p.offers.some(o => o.car_id === 'c1')), 'plus chez le partenaire');
  assert.ok((await (await import('../integrations/fik-split.js')).soloCarIds()).has('c1'));
  assert.equal(base('c2'), 20, 'l\'autre voiture au nom proche n\'a pas bougé');

  // rendue au partenaire : son ancien prix revient
  assert.match(await B.mesBiens({ action: 'proprio', asset: 'car:c1', owner: 'partenaire', partner: 'Samir Auto' }), /✅/);
  assert.equal(base('c1'), 30); assert.equal((await own('car:c1')).partner, 'Samir Auto');

  // chez Nadia (25 %) → prix calculé ; sa commission change → le prix suit
  await B.mesBiens({ action: 'proprio', asset: 'car:c1', owner: 'partenaire', partner: 'Nadia', pct: 25 });
  assert.equal(base('c1'), 30); assert.equal((await own('car:c1')).partner, 'Nadia');
  await P.upsertPartner({ commission_pct: 50 }, b.id); assert.equal(base('c1'), 20);
  // prix propriétaire écrit à la main → devient un prix fixe, la commission ne l'écrase plus
  db['cars']![0]!['base_price'] = 33; await P.carPriceSet('c1', 40, 33);
  await P.upsertPartner({ commission_pct: 10 }, b.id); assert.equal(base('c1'), 33);
  // rattachée depuis PARTENAIRES : « à moi » est oublié
  await B.mesBiens({ action: 'proprio', asset: 'car:c1', owner: 'moi' }); await P.linkCars(b.id, ['c1']);
  assert.equal((await own('car:c1')).kind, 'partenaire');
  // partenaire inconnu → refus, rien ne bouge
  assert.match(await B.mesBiens({ action: 'proprio', asset: 'car:c2', owner: 'partenaire', partner: 'Inconnu' }).catch(e => `❌ ${e.message}`), /❌/);
  assert.equal((await own('car:c2')).partner, 'Samir Auto');

  // immobilier : prix et statut changés sur la fiche du bien → le partenaire voit la même chose
  await B.mesBiens({ action: 'proprio', asset: 'immo:p1', owner: 'partenaire', partner: 'Nadia', pct: 20 });
  Object.assign(db['properties']![0]!, { price: 12000, status: 'loue', title: 'Villa bleue' });
  const o = (await view()).part.find(p => p.name === 'Nadia')!.offers.find(x => x.property_id === 'p1')!;
  assert.deepEqual([o.title, o.client_price, o.owner_price, o.available], ['Villa bleue', 12000, 9600, false]);
  await P.forgetProperty('p1'); assert.ok(!(await view()).part.some(p => p.offers.some(x => x.property_id === 'p1')));

  // un bien à lui : renommer, valeur, dépense, document, supprimer
  await B.mesBiens({ action: 'ajouter', name: 'F3 test', type: 'immo', owner: 'associe', associe: 'Ali', part: 50, achat: 40000 });
  let f = (await view()).biens.find(x => x.name === 'F3 test')!;
  await B.mesBiens({ action: 'modifier', asset: f.key, new_name: 'F3 neuf', valeur: 50000 });
  await B.mesBiens({ action: 'depense', asset: f.key, eur: 100, label: 'Eau' }); f = (await view()).biens.find(x => x.key === f.key)!;
  await B.mesBiens({ action: 'depense_modifier', id: f.costs[0]!.id, eur: 200 });
  await B.mesBiens({ action: 'recette', asset: f.key, eur: 1000, label: 'Loyer' });
  const ov = await B.biensOverview(); f = ov.assets.find(x => x.key === f.key)!;
  assert.deepEqual([f.name, f.bilan.revenue, f.bilan.costs, f.bilan.mine, ov.totals.value], ['F3 neuf', 1000, 200, 400, 25000]);
  await B.mesBiens({ action: 'supprimer', asset: f.key, confirm: true }); assert.ok(!(await view()).biens.some(x => x.key === f.key));

  // société : coordonnées et numéros, les autres réglages du site restent
  await C.setContact({ whatsapp: '0551 23 45 67', address: 'Nouvelle adresse 1, Oran' }); await C.setCompany({ nif: '000', status: 'eurl' });
  const s = db['site_settings']![0]!; assert.equal(s['whatsapp'], '213551234567'); assert.match(String(s['maps_url']), /Nouvelle/); assert.equal((s['content'] as Row)['autre'], 'à garder');
  const br = await (await import('../integrations/brand-info.js')).getBrandInfo(); assert.equal(br.address, 'Nouvelle adresse 1, Oran'); assert.match(br.legal, /NIF 000/); assert.equal(br.registered, true);
  assert.match((await import('../integrations/rental-rules.js')).ruleText('WhatsApp +32 466 31 14 69'), /213/);
  await assert.rejects(C.setContact({ email: 'pas un email' }));

  // plusieurs modifications en même temps : aucune perdue
  await Promise.all(['A', 'B', 'D', 'E'].map(n => P.upsertPartner({ name: `Simultané ${n}` })));
  assert.equal((await P.listPartners()).filter(p => p.name.startsWith('Simultané')).length, 4);
  // base en panne : l'écriture est refusée et rien n'est effacé
  const avant = await kvs.kvGet('partners:v1'); down = true;
  await assert.rejects(P.upsertPartner({ name: 'Pendant la panne' })); await assert.rejects(C.setCompany({ nif: '1' })); await assert.rejects(B.mesBiens({ action: 'ajouter', name: 'x' }));
  down = false; assert.equal(await kvs.kvGet('partners:v1'), avant);
  console.log('✅ propriétaires, prix, noms et société : tout suit partout');
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
