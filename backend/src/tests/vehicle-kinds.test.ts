/** 29/12 : buggy, jet-ski, bateau en location. Fausse base, aucun réseau. npx tsx src/tests/vehicle-kinds.test.ts */
import assert from 'node:assert';
process.env['SUPABASE_URL'] = 'https://base.test'; process.env['SUPABASE_SERVICE_KEY'] ??= 'x'; process.env['SUPABASE_ANON_KEY'] ??= 'x';
let content: Record<string, unknown> = { autre: 1 };
const kv: Record<string, string> = {}, cars: Array<Record<string, unknown>> = [{ id: 'a', name: 'Clio test', category: 'citadine', base_price: 20, resale_price: 30 }];
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const url = new URL(String(u instanceof Request ? u.url : u)), m = (i?.method ?? 'GET').toUpperCase(), body = i?.body && typeof i.body === 'string' ? JSON.parse(i.body) : null;
  const one = /pgrst\.object/.test(String(new Headers(i?.headers).get('accept'))), J = (x: unknown[]) => new Response(JSON.stringify(one ? x[0] ?? null : x), { status: 200, headers: { 'content-type': 'application/json' } });
  if (/app_kv/.test(url.pathname)) { if (m === 'GET') { const k = url.searchParams.get('key')?.slice(3) ?? ''; return J(kv[k] ? [{ key: k, value: kv[k] }] : []); } for (const r of [body].flat()) if (r) kv[r.key] = r.value; return J([]); }
  if (/site_settings/.test(url.pathname)) { if (m === 'PATCH') { content = body.content; return J([]); } return J([{ content }]); }
  if (/\/rest\/v1\/cars/.test(url.pathname)) { if (m === 'POST') { const n = { id: `00000000-0000-4000-8000-00000000000${cars.length}`, ...body }; cars.push(n); return J([n]); } const q = url.searchParams.get('id'); if (m === 'PATCH') { const c = cars.filter(x => !q || `eq.${x['id']}` === q); c.forEach(x => Object.assign(x, body)); return J(c); } return J(cars.filter(x => !q || `eq.${x['id']}` === q)); }
  if (/fikconciergerie\.com/.test(url.host)) return new Response('', { status: 503 });
  if (/base\.test/.test(url.host)) return J([]);
  throw new Error('réseau coupé : ' + url.href);
}) as typeof fetch;
void (async () => {
  const V = await import('../integrations/vehicle-kinds.js'), { carDescription } = await import('../integrations/car-describe.js'), R = await import('../integrations/rental-rules.js');
  for (const [t, n, w] of [['Jetski', '', 'jet-ski'], ['suv', '', 'SUV'], ['', 'Yamaha jet ski 1100', 'jet-ski'], ['', 'Can-Am buggy', 'buggy'], ['Bateau à moteur', '', 'bateau'], ['', 'Clio 5', ''], ['', 'Quad Polaris', 'quad']] as const) assert.equal(V.cleanCategory(t, n), w);
  for (const c of ['citadine', 'berline', 'SUV', 'familiale', 'utilitaire', 'premium', 'monospace', '', null]) assert.equal(V.isCar(c), true, String(c));
  const d = carDescription({ name: 'Sea-Doo', category: 'jet-ski', seats: 3, fuel: 'essence', transmission: 'automatique' }); assert.doesNotMatch(d, /limatis|Boîte|voiture|aéroport/); assert.match(d, /3 places/);
  assert.match(carDescription({ name: 'Clio', category: 'citadine', fuel: 'essence', transmission: 'manuelle', seats: 5 }), /Climatisation[\s\S]*sans caution/);
  const { executeTool } = await import('../integrations/tool-executor.js');
  const t = await executeTool('add_car', { name: 'Jet-ski Sea-Doo', resale_price: 120, seats: 3, caution: 500, owner: 'moi', condition_en_plus: 'Permis demandé' }, 'test');
  console.log(t);
  const j = cars[1]!; assert.equal(j['category'], 'jet-ski'); assert.equal(j['transmission'], null); assert.equal(j['fuel'], null);
  const c = R.condFor(String(j['id'])); assert.equal(c.deposit, 500); assert.equal(c.min_days, 1); assert.match(c.note, /Permis/);
  assert.equal(R.condFor('a').min_days, 4); assert.equal(R.condFor('a').deposit, 0); assert.equal(content['autre'], 1);
  assert.match(t, /500/); assert.match(t, /1 jour/); assert.doesNotMatch(t, /CarPlay/); assert.match(R.rulesPrompt(), /Jet-ski Sea-Doo : .*500/);
  assert.match(R.ruleText(String(j['description']), String(j['id'])), /[Cc]aution de 500/);
  await executeTool('add_car', { name: 'Yaris', resale_price: 30, base_price: 20 }, 'test'); assert.equal(cars[2]!['category'], 'berline'); assert.equal(cars[2]!['seats'], 5); assert.equal(R.condFor(String(cars[2]!['id'])).min_days, 4);
  console.log('OK vehicle-kinds'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
