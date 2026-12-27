/** 27/12 : TOUTES les conditions réglables par voiture (deux voitures d'un même partenaire, deux règles). Fausse base, aucun réseau. */
import assert from 'node:assert';
process.env['SUPABASE_URL'] = 'https://base.test'; process.env['SUPABASE_SERVICE_KEY'] ??= 'x'; process.env['SUPABASE_ANON_KEY'] ??= 'x';
const kv: Record<string, string> = { 'partners:v1': JSON.stringify([{ cond: { vehicle: { deposit: 300, min_age: 25 } }, offers: [{ type: 'vehicle', title: 'Creta test', car_id: 'b' }, { type: 'vehicle', title: 'Clio test', car_id: 'a' }] }]) };
let content: Record<string, unknown> = { autre: 1 };
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const url = new URL(String(u instanceof Request ? u.url : u)), m = (i?.method ?? 'GET').toUpperCase(), body = i?.body ? JSON.parse(String(i.body)) : null;
  const J = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } }), one = /pgrst\.object/.test(String(new Headers(i?.headers).get('accept')));
  if (/app_kv/.test(url.pathname)) { if (m === 'GET') { const k = url.searchParams.get('key')!.slice(3), r = kv[k] ? [{ key: k, value: kv[k] }] : []; return J(one ? r[0] ?? null : r); } for (const r of [body].flat()) kv[r.key] = r.value; return J([]); }
  if (/site_settings/.test(url.pathname)) { if (m === 'PATCH') { content = body.content; return J([]); } return J(one ? { content } : [{ content }]); }
  if (/\/cars/.test(url.pathname)) return J([{ id: 'a', name: 'Clio test' }, { id: 'b', name: 'Creta test' }, { id: 'c', name: 'Yaris test' }]);
  throw new Error('réseau coupé : ' + url.pathname);
}) as typeof fetch;
async function main() {
  const r = await import('../integrations/rental-rules.js');
  await r.loadRules(true);
  assert.equal(r.condFor('a').deposit, 300); assert.equal(r.minAgeFor('a'), 25);
  const t = await r.conditionsTool({ action: 'changer', car: 'Clio test', caution: 0, km_par_jour: 200, prix_km_sup: 0.5, acompte_jours: 5 });
  assert.match(t, /Conditions de Clio test/); assert.match(t, /200 km par jour/); assert.match(t, /Aucune caution/); assert.match(t, /25 ans/);
  assert.equal((content as { autre: number }).autre, 1, 'les autres réglages du site restent');
  assert.equal(r.condFor('a').deposit, 0); assert.equal(r.condFor('b').deposit, 300); assert.equal(r.condFor('c').deposit, 0); assert.equal(r.condFor(null).km_day, 0);
  assert.equal(r.anyDeposit(), true);
  const x = r.exceptionsText(); assert.match(x, /Clio test : dès 25 ans .*200 km par jour inclus/); assert.match(x, /Creta test : dès 25 ans .*Caution de 300 €/); assert.doesNotMatch(x, /Yaris/);
  assert.match(r.rulesPrompt(), /SES conditions à elle/);
  assert.match(r.ruleText('Sans caution, kilométrage illimité.', 'b'), /300/); assert.equal(r.ruleText('Sans caution, kilométrage illimité.', 'c'), 'Sans caution, kilométrage illimité.');
  const k = await r.carConditions('a'); assert.equal(k.base.cond.deposit, 300); assert.equal(k.own.cond.deposit, 0); assert.equal(k.from, 'Comme son partenaire');
  assert.match(await r.conditionsTool({ action: 'changer', car: 'Clio test', acompte_jours: 99 }), /impossible/); assert.equal(r.condFor('a').advance, 5, 'valeur impossible : rien ne change');
  assert.match(await r.conditionsTool({ action: 'voir', car: 'Creta test' }), /celles de son partenaire/);
  await r.conditionsTool({ action: 'remettre', car: 'Clio test' }); assert.equal(r.condFor('a').deposit, 300); assert.deepEqual((content['rules'] as { cars: object }).cars, {});
  await r.conditionsTool({ action: 'changer', car: 'Yaris test', min_age: 21 }); assert.equal(r.minAgeFor('c'), 21); assert.match(r.exceptionsText('ar'), /Yaris test: ابتداءً من 21 سنة/);
  const { claimsNow, currentCond } = await import('../marketing/pub-cond.js'), now = await currentCond();
  assert.match(claimsNow('La Creta test, sans caution !', now).join(), /sans caution.*Creta test/); assert.deepEqual(claimsNow('La Yaris test, sans caution !', now), []);
  console.log('✅ conditions par voiture'); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
