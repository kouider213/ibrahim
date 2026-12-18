// 18/12 : base coupée → les compteurs et listes ne repartent plus de zéro. Fausse base en mémoire, aucun réseau.
// Lancer : npx tsx --env-file=../.env src/tests/kv-redis-panne.test.ts
process.env['SUPABASE_URL'] = 'https://base-de-test.invalid';
import assert from 'node:assert/strict';
type Row = { key: string; value: string; expires_at: string | null };
const db = new Map<string, Row>(); let mode: 'ok' | 'coupée' | '521' = 'ok', reads = 0, calls = 0;
const J = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (u: unknown, init: RequestInit = {}) => {
  calls++;
  if (mode === 'coupée') return new Response('{"message":"coupée"}', { status: 400 });
  if (mode === '521') return new Response('<html>Web server is down</html>', { status: 521 });
  const url = new URL(String(u instanceof Request ? u.url : u)), k = url.searchParams.get('key') ?? '';
  const keys = k.startsWith('eq.') ? [k.slice(3)] : k.startsWith('in.') ? k.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, '')) : null;
  if (init.method === 'POST') { for (const r of [JSON.parse(String(init.body))].flat() as Row[]) db.set(r.key, { ...r, expires_at: r.expires_at ?? null }); return J([]); }
  if (init.method === 'DELETE') { for (const x of keys ?? []) db.delete(x); return J([]); }
  reads++;
  return J([...db.values()].filter(r => !keys || keys.includes(r.key)));
}) as typeof fetch;
const put = (key: string, value: string) => db.set(key, { key, value, expires_at: null });

async function main(): Promise<void> {
  const { KvRedis } = await import('../queue/kv-redis.js');
  const r = new KvRedis();
  put('depense', '52.65'); put('vus', '["a","b"]'); put('liste', '\u001eL["vieux"]'); put('ens', '\u001eS["x"]'); put('efface', '1'); put('jamais-ecrit', 'vrai');
  mode = 'coupée';
  await r.incrbyfloat('depense', 0.02); await r.incrbyfloat('depense', 0.01);
  assert.equal(await r.get('vus'), null); await r.set('vus', '["c"]');                       // lu « vide » puis réécrit : le cas du 18/12
  await r.lpush('liste', 'neuf'); await r.sadd('ens', 'y'); await r.get('efface'); await r.del('efface');
  await r.get('jamais-ecrit'); await r.set('neuve', 'n');
  await r.flush();
  assert.equal(db.get('depense')!.value, '52.65', 'base coupée : rien ne bouge');
  mode = 'ok';
  await r.flush(); await r.flush();
  assert.ok(Math.abs(Number(db.get('depense')!.value) - 52.68) < 1e-6, `compteur : ${db.get('depense')!.value}`);
  assert.equal(db.get('vus')!.value, '["a","b"]', 'la vraie liste est gardée');
  assert.equal(db.get('conflit:vus')!.value, '["c"]', "l'autre est mise de côté, pas perdue");
  assert.equal(db.get('liste')!.value, '\u001eL["neuf","vieux"]');
  assert.equal(db.get('ens')!.value, '\u001eS["x","y"]');
  assert.ok(!db.has('efface')); assert.equal(db.get('neuve')!.value, 'n');
  assert.equal(await r.get('jamais-ecrit'), 'vrai', 'relue au retour (avant : « vide » jusqu\'au redémarrage)');
  assert.equal(await r.get('vus'), '["a","b"]');
  // Hors panne : rien ne change
  await r.set('vus', '["z"]'); await r.incr('depense'); await r.flush();
  assert.equal(db.get('vus')!.value, '["z"]'); assert.ok(Math.abs(Number(db.get('depense')!.value) - 53.68) < 1e-6);

  // Une clé lue une seule fois par affichage ; une écriture annule la copie
  const { kvGet, kvSet, withKvSnapshot } = await import('../integrations/app-store.js');
  await withKvSnapshot(async () => {
    reads = 0; await Promise.all([1, 2, 3, 4].map(() => kvGet('ens'))); assert.equal(reads, 1);
    await kvSet('ens', 'nouveau'); assert.equal(await kvGet('ens'), 'nouveau');
  });
  reads = 0; await kvGet('ens'); await kvGet('ens'); assert.equal(reads, 2, 'ailleurs : toujours relu');

  // 521 = panne : plus d'attente, et retour normal
  const { makeBreakerFetch, dbReachable } = await import('../integrations/db-breaker.js');
  const f = makeBreakerFetch(); mode = '521';
  for (let i = 0; i < 3; i++) await f('https://base-de-test.invalid/');
  assert.equal(dbReachable(), false); calls = 0;
  for (let i = 0; i < 10; i++) assert.equal((await f('https://base-de-test.invalid/')).status, 500);
  assert.equal(calls, 0, 'aucune requête inutile'); mode = 'ok';
  const real = Date.now; Date.now = () => real() + 16_000;
  assert.equal((await f('https://base-de-test.invalid/')).status, 200); assert.equal(dbReachable(), true); Date.now = real;
  console.log('✅ kv-redis-panne');
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
