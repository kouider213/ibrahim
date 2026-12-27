// 27/12 : parcours du site = mêmes visiteurs que le total ; « regroupe » le soir = encore là au point de midi
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';   // aucun accès à la vraie base
import assert from 'node:assert/strict';
const kv = new Map<string, { key: string; value: string; expires_at: string | null }>();
const view = (s: string, page: string) => ({ page, session_id: s, visitor: 'visiteur', ip_hash: s, country: 'FR', referrer: null, created_at: new Date().toISOString() });
const views = [view('a', '/'), view('a', '/cars/1'), view('a', '#event:engaged'), view('b', '/cars/2'), view('c', '/cars/3'), view('c', '/reservation')];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(input instanceof Request ? input.url : String(input)), key = (u.searchParams.get('key') ?? '').replace(/^eq\./, '');
  let out: unknown = u.pathname.endsWith('/page_views') ? views : [];
  if (u.pathname.endsWith('/app_kv')) {
    if (init?.method === 'POST') { for (const r of [JSON.parse(String(init.body))].flat()) kv.set(r.key, { expires_at: null, ...r }); }
    else if (kv.has(key)) out = [kv.get(key)];
    if (new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object')) out = (out as unknown[])[0] ?? null;
  }
  return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

async function main(): Promise<void> {
  const { dayTraffic } = await import('../integrations/site-traffic.js');
  const t = await dayTraffic();
  assert.deepEqual([t.visitors, t.passive, t.pages, t.funnel.car, t.funnel.resa], [1, 2, 2, 1, 0]);
  views.splice(2, 1);   // aucun signal ce jour-là : tout le monde compte, comme avant
  const old = await dayTraffic();
  assert.deepEqual([old.visitors, old.passive, old.funnel.car], [3, 0, 3]);

  const { addToDigest } = await import('../notifications/digest.js');
  await addToDigest('🔥 Belle affaire : Clio', true);
  await addToDigest('🌙 Ton plan pour demain');
  const items = [...kv.values()].map(r => r.value).filter(v => v.includes('Belle affaire')).map(v => JSON.parse(v) as Array<{ text: string; keep?: boolean }>)[0]!;
  assert.deepEqual(items.map(i => !!i.keep), [true, false]);
  console.log('traffic-digest OK');
}
void main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
