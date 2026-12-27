// 27/12 : « ma photo ou le style du site ». Fausse base en mémoire, aucun réseau.
import assert from 'node:assert';
process.env['SUPABASE_URL'] = 'https://base.test'; process.env['SUPABASE_SERVICE_KEY'] ??= 'x'; process.env['SUPABASE_ANON_KEY'] ??= 'x';
const ID = '11111111-1111-4111-8111-111111111111', A = 'https://res.cloudinary.com/x/a.jpg', B = 'https://res.cloudinary.com/x/b.jpg', C = 'https://res.cloudinary.com/x/c.jpg';
const db = { cover: A as string | null, photos: [{ url: A, position: 0 }, { url: C, position: 1 }], kv: {} as Record<string, string> };
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const url = new URL(String(u instanceof Request ? u.url : u)), m = (i?.method ?? 'GET').toUpperCase(), body = i?.body ? JSON.parse(String(i.body)) : null, q = (k: string) => url.searchParams.get(k)?.replace(/^eq\./, '');
  const J = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } }), one = /pgrst\.object/.test(String(new Headers(i?.headers).get('accept')));
  if (/app_kv/.test(url.pathname)) { if (m === 'GET') { const k = q('key')!, r = db.kv[k] ? [{ key: k, value: db.kv[k] }] : []; return J(one ? r[0] ?? null : r); } for (const r of [body].flat()) db.kv[r.key] = r.value; return J([]); }
  if (/car_photos/.test(url.pathname)) { if (m === 'PATCH') { const hit = db.photos.filter(p => p.url === q('url')); hit.forEach(p => Object.assign(p, body)); return J(hit); } if (m === 'POST') { db.photos.push(...[body].flat()); return J([]); } return J(db.photos); }
  if (/\/cars/.test(url.pathname)) { if (m === 'PATCH') { db.cover = body.image_url; return J([]); } const r = { id: ID, name: 'Voiture test', image_url: db.cover }; return J(one ? r : [r]); }
  throw new Error('réseau coupé : ' + url.pathname);
}) as typeof fetch;
async function main() {
  const m = await import('../integrations/photo-style.js');
  assert.equal(m.ourImage(A), true); assert.equal(m.ourImage('https://base.test/storage/v1/x.jpg'), true);
  for (const bad of ['http://res.cloudinary.com/a.jpg', 'https://127.0.0.1/a', 'https://res.cloudinary.com.evil.test/a', 'nimporte']) assert.equal(m.ourImage(bad), false);
  await assert.rejects(m.stylePhoto('https://autre.test/a.jpg', 'studio'), /ne vient pas du site/);
  assert.match(await m.photoStyleTool({ action: 'choisir', kind: 'car', id: ID, url: A, styled: B }), /style du site/);
  assert.equal(db.cover, B); assert.deepEqual(db.photos.map(p => p.url), [B, C]);
  assert.match(await m.photoStyleTool({ action: 'remettre', kind: 'car', id: ID }), /revenue/);
  assert.equal(db.cover, A); assert.deepEqual(db.photos.map(p => p.url), [A, C]);
  assert.match(await m.photoStyleTool({ action: 'remettre', kind: 'car', id: ID }), /déjà ta photo/);
  await m.swapPhoto('car', ID, C, B); assert.equal(db.cover, A, 'une autre photo ne change pas la principale');
  assert.match(await m.photoStyleTool({ action: 'choisir', kind: 'car', id: ID, url: C, styled: B }), /n'est plus sur l'annonce/);
  assert.match(await m.photoStyleTool({ action: 'garder', name: 'X' }), /On garde/);
  assert.match(await m.photoStyleTool({ name: 'Voiture test' }), /serveur photo ne répond pas/);
  console.log('✅ photo-style'); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
