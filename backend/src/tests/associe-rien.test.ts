/**
 * 18/12 soir : l'associé ne voit RIEN de ce que Kouider apporte, sauf ce qui est à lui, partagé ou ouvert.
 * Lit les vraies données, n'écrit rien (toute écriture et tout autre réseau sont coupés), passe sur toutes ses pages et tous ses outils,
 * et cherche un vrai nom de client, de voiture, de partenaire ou un téléphone dans les réponses.
 * Run: npx tsx --env-file ../.env src/tests/associe-rien.test.ts
 */
import assert from 'assert';
import express from 'express';
import axios from 'axios';
const real = globalThis.fetch; const kv: Record<string, string> = {}; const writes: Array<{ url: string; body: string }> = [];
const J = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = decodeURIComponent(String(u instanceof Request ? u.url : u)), m = (i?.method ?? (u instanceof Request ? u.method : 'GET')).toUpperCase();
  if (/127\.0\.0\.1/.test(url)) return real(u, i);
  if (!/supabase\.co\/rest/.test(url)) throw new Error('réseau coupé dans ce test');
  if (m !== 'GET' && m !== 'HEAD') {
    const body = String(i?.body ?? ''); writes.push({ url: `${m} ${url}`, body });
    if (/app_kv/.test(url) && body) for (const r of [JSON.parse(body)].flat() as Array<{ key?: string; value: string }>) if (r.key) kv[r.key] = r.value;
    const rep = body ? JSON.parse(body) : [], one = /vnd\.pgrst\.object/.test(String(new Headers(i?.headers).get('accept')));
    return J(one ? [rep].flat()[0] ?? null : [rep].flat());
  }
  const keys = url.match(/app_kv.*key=in\.\(([^)]+)\)/)?.[1]?.split(',').map(k => k.replace(/"/g, '')), k = url.match(/app_kv.*key=eq\.([^&]+)/)?.[1];
  if (k && k in kv) { const one = /vnd\.pgrst\.object/.test(String(new Headers(i?.headers).get('accept'))), r = { key: k, value: kv[k] }; return J(one ? r : [r]); }
  const r = await real(u, i);
  if (keys?.some(x => x in kv)) { const l = (await r.json() as Array<{ key: string; value: unknown }>).filter(x => !(x.key in kv)); return J([...l, ...keys.filter(x => x in kv).map(x => ({ key: x, value: kv[x] }))]); }
  return r;
}) as typeof fetch;
axios.defaults.adapter = 'fetch';

async function main() {
  const A = await import('../auth/associate.js'), S = await import('../auth/assoc-scope.js'), DB = await import('../integrations/supabase.js'), { supabase } = DB;
  await (await import('../auth/associate-config.js')).assocConfigReady;
  const since = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  kv['assoc:scope'] = JSON.stringify({ open: [], items: {} }); kv['fik:team_log'] = '[]'; kv['fik:team_msgs'] = '[]'; kv['assoc:own'] = '{}';
  const partners = JSON.parse((await (await import('../integrations/app-store.js')).kvGet('partners:v1')) ?? '[]') as Array<Record<string, unknown> & { name: string; offers?: Array<{ car_id?: string }> }>;
  const setPartners = (f: (p: typeof partners[number]) => object) => { kv['partners:v1'] = JSON.stringify(partners.map(p => ({ ...p, share_karim: false, show_karim: false, ...f(p) }))); };
  setPartners(() => ({}));
  const refresh = () => DB.refreshAssociateHiddenCars(); await DB.associateFilterReady(); await refresh();
  A._setAssocCfg({ ...A.assocCfg(), active: true, fik_off: false, name: 'Associé', since });

  // Dictionnaire des vrais noms
  const rows = async (t: string, sel: string) => ((await supabase.from(t).select(sel).limit(1000)).data ?? []) as unknown as Array<Record<string, string | null>>;
  const cars = await rows('cars', 'id,name'), books = await rows('bookings', 'id,client_name,client_phone,car_id'), pros = await rows('prospects', 'company'), revs = await rows('reviews', 'client_name');
  const { collectDemandes } = await import('../api/routes/demandes.js'); const dem = await collectDemandes();
  const words = new Set<string>();
  for (const x of [...books.map(b => b['client_name']), ...pros.map(p => p['company']), ...revs.map(r => r['client_name']), ...dem.map(d => d.client_name), ...partners.map(p => p.name)]) if (x && x.trim().length >= 6 && /[a-z]/i.test(x)) words.add(x.trim().toLowerCase());
  for (const x of cars.map(c => c['name'])) if (x) words.add(x.trim().toLowerCase());
  const phones = new Set([...books.map(b => b['client_phone']), ...dem.map(d => d.client_phone)].map(S.phoneKey).filter(Boolean)); phones.delete('466311469');   // numéro public de FIK
  words.delete('fik conciergerie');   // notre propre nom
  const ids = new Set([...cars, ...books].map(x => x['id']!));
  const leak = (txt: string): string[] => { const t = txt.toLowerCase(), d = txt.replace(/[\s.()-]/g, ''); return [...[...words].filter(w => t.includes(w)), ...[...phones].filter(p => d.includes(p)), ...[...ids].filter(i => t.includes(i))]; };
  assert.ok(words.size > 50 && leak(JSON.stringify(books)).length > 5, 'dictionnaire vide : le test ne prouverait rien');

  // ── 1. Toutes ses pages ──
  const { requireMobileAuth } = await import('../api/middleware/auth.js'); const app = express(); app.use(express.json());
  app.use((req, res, next) => { (req as unknown as { mobileActor: object }).mobileActor = { id: 'karim', name: 'Associé', ownerKey: 'karim' };
    if (!A.associateRouteAllowed(req.originalUrl)) { res.status(403).json({ error: 'Page indisponible.' }); return; } const json = res.json.bind(res); res.json = (b: unknown) => json(A.neutralJson(b)); A.runAsAssociate(async () => { next(); }); });
  type Layer = { handle: unknown; route?: { stack: Layer[] } };
  const strip = (r: { stack: Layer[] }) => { r.stack = r.stack.filter(l => l.handle !== requireMobileAuth); for (const l of r.stack) if (l.route) l.route.stack = l.route.stack.filter(x => x.handle !== requireMobileAuth); };
  for (const [pre, file] of Object.entries({ demandes: 'demandes', bookings: 'bookings', cars: 'cars', clients: 'clients', partners: 'partners', planning: 'planning', insights: 'insights', gestion: 'gestion', studio: 'studio', immo: 'immo', flip: 'flip', finance: 'finance', taches: 'taches', options: 'options', bi: 'bi', calendar: 'calendar', quote: 'quote', 'reservation-voucher': 'reservation-voucher', reviews: 'reviews', referrals: 'referrals', packs: 'packs', prospects: 'prospects', newsletter: 'newsletter', blog: 'blog', 'fik-sites': 'fik-sites', inspections: 'inspections', 'assoc-notifs': 'assoc-notifs' })) {
    const mod = await import(`../api/routes/${file}.js`).catch(() => null) as { default?: { stack: Layer[] } } | null; assert.ok(mod?.default, `route ${file} introuvable`);
    strip(mod.default); app.use(`/api/${pre}`, mod.default as unknown as express.Router);
  }
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r)); const port = (srv.address() as { port: number }).port;
  const get = async (p: string) => { const r = await real(`http://127.0.0.1:${port}/api/${p}`); return { s: r.status, t: await r.text() }; };
  const car = cars[0]!['id']!, bk = books[0]!, next = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10), next2 = new Date(Date.now() + 27 * 86400_000).toISOString().slice(0, 10);
  const PAGES = ['demandes', 'bookings', `bookings/${bk['id']}`, `bookings/${bk['id']}/payments`, 'bookings/cars', `bookings/availability?start=${next}&end=${next2}`, `bookings/availability?car_id=${car}&start_date=${next}&end_date=${next2}`, 'cars', `cars/${car}`, `cars/${car}/photos`, `cars/${car}/reminders`,
    'clients', 'clients/leads', 'clients/operations', 'clients/deals', `clients/${encodeURIComponent(bk['client_phone'] ?? 'x')}`, 'partners', 'partners/debts', 'planning', `planning/libres?from=${next}&to=${next2}`, `planning/libres?start=${next}&end=${next2}`, 'planning/proprio', 'insights/today', 'insights/forecast', 'insights/reengage', 'gestion',
    'studio/planned', 'studio/tiktok', 'studio/jobs', 'studio/options', 'studio/edit/options', 'immo/properties', 'immo/vehicles-for-sale', 'flip', 'finance/report', 'taches', 'options', 'bi/revenue', 'bi/fleet', 'calendar/all', 'quote/list', 'reservation-voucher/list', 'reviews', 'referrals', 'packs', 'prospects', 'newsletter', 'blog', 'fik-sites', 'inspections/vehicle', 'inspections/property'];
  const tell = (y: string, x = y.replace(/🔒 INDISPONIBLE/g, '')) => A.tellsHidden(x) || /caché|cachée|🔒|masqué|pas ouvert|à toi seul|share_karim/i.test(x);
  const sweep = async () => { const bad: string[] = []; for (const p of PAGES) { const r = await get(p), l = leak(p.startsWith('clients/') || p.startsWith('bookings/') || p.startsWith('cars/') ? r.t.replaceAll(car, '').replaceAll(bk['id']!, '').replaceAll(bk['client_phone'] ?? '~', '') : r.t).filter(x => !(p === 'flip' && /^(i10|sandero)$/.test(x))); /* son propre numéro demandé ; modèles cherchés sur internet */ if (tell(r.t)) bad.push(`${p} laisse deviner : ${r.t.match(/.{0,60}(Kouider|caché|🔒|masqué|snus).{0,60}/i)?.[0]}`); if (l.length) bad.push(`${p} (${r.s}) : ${l.length} fuite(s) ${process.env['SHOW'] ? l.slice(0, 4).join(' | ') : ''}`); if (r.s >= 500 && !/réseau coupé/.test(r.t)) bad.push(`${p} : erreur ${r.t.slice(0, 120)}`); } return bad; };
  const pagesBad = await sweep(); assert.equal(pagesBad.length, 0, `pages fermées par défaut :\n${pagesBad.join('\n')}`);

  // ── 2. Tous ses outils et toutes les options ──
  const { executeTool } = await import('../integrations/tool-executor.js'), K = 'voice_karim', bad: string[] = [];
  const inp = { action: '', car_id: car, car_name: cars[0]!['name'], car: cars[0]!['name'], vehicle_name: cars[0]!['name'], vehicle: cars[0]!['name'], booking_id: bk['id'], client_name: bk['client_name'], client: bk['client_name'], client_phone: bk['client_phone'], phone: bk['client_phone'], name: bk['client_name'], query: bk['client_name'], start_date: next, end_date: next2, from: next, to: next2, days: 7 };
  const echo = new Set(Object.values(inp).filter(Boolean).map(x => String(x).toLowerCase())); for (const x of [bk['client_phone']]) echo.add(S.phoneKey(x));
  const skip = /^(generate_image|transform_image|search_images|.*video.*|enhance_image|remove_background|add_text_overlay|optimize_image|extract_thumbnail|add_background_music|add_subtitles|create_social_variants|analyze_image)$/;   // médias : aucun accès aux données FIK
  const pool = async <T>(l: T[], f: (x: T) => Promise<void>) => { const q = [...l]; await Promise.all(Array.from({ length: 8 }, async () => { for (let x = q.shift(); x !== undefined; x = q.shift()) await f(x); })); };
  await pool([...A.ASSOCIATE_TOOLS].filter(n => !skip.test(n)), async n => {
    for (const i of [{}, { action: 'liste' }, { action: 'bilan' }, { action: 'list' }, inp]) {
      const out = await Promise.race([executeTool(n, { ...i }, K).then(String, e => String(e)), new Promise<string>(r => setTimeout(() => r('lent'), 15_000))]);
      if (tell(out)) bad.push(`${n} laisse deviner : ${out.slice(0, 200)}`);
      const l = leak(out).filter(x => !(i === inp && [...echo].some(e => e.includes(x)))); if (l.length) bad.push(`${n} ${JSON.stringify(i).slice(0, 30)} : ${l.length} ${process.env['SHOW'] ? `${l.slice(0, 4).join(' | ')} ← ${out.slice(0, 160)}` : ''}`);
    }
  });
  const O = await import('../integrations/options-fik.js');
  await pool([...O.OPTIONS], async o => { const r = await A.runAsAssociate(() => O.runOption(o.id, {})).catch(e => String(e)), l = leak(JSON.stringify(r)); if (tell(JSON.stringify(r))) bad.push(`option ${o.id} laisse deviner : ${JSON.stringify(r).slice(0, 200)}`); if (l.length) bad.push(`option ${o.id} : ${process.env['SHOW'] ? l.slice(0, 4).join(' | ') : l.length}`); });
  assert.equal(bad.length, 0, `outils fermés par défaut :\n${bad.join('\n')}`);
  const { teamContextFor } = await import('../integrations/team-fik.js'); kv['fik:team_log'] = JSON.stringify([{ who: 'kouider', at: new Date().toISOString(), tool: 'x', what: 'Client Test → réservation' }]);
  assert.ok(!/Client Test/.test(await teamContextFor('karim')), 'journal de Kouider fermé');

  // Jamais un mot sur ce qui est caché : outils fermés absents de son cerveau, options du partage absentes de sa page
  const optIds = await A.runAsAssociate(async () => O.publicList().map(o => o.id)); assert.ok(optIds.length > 100 && !optIds.some(i => /^(assoc_|ctl_partage|pro_|prospects_|site_)/.test(i)));
  assert.ok(O.publicList().length === O.OPTIONS.length, 'Kouider voit toutes les options');
  const { Dzaryx_TOOLS } = await import('../integrations/tools.js'); const defs = JSON.stringify(Dzaryx_TOOLS.filter(t => A.ASSOCIATE_TOOLS.has(t.name) && !S.toolSectionClosed(t.name)).map(t => A.neutralTool(t as { name: string }))); assert.ok(!/share_karim|acces_associe|assoc_voit|houari_bof/.test(defs), 'réglages de partage dans ses outils');
  assert.deepEqual(A.neutralJson({ error: 'Réservé à Kouider', items: [{ name: 'x', solo: true, share_karim: false }] }), { error: 'Je ne peux pas faire ça ici.', items: [{ name: 'x' }] });

  // ── 3. Les conflits de dates restent vus, sans nommer personne ──
  const H = await import('../integrations/hold.js');
  const past = (await supabase.from('bookings').select(H.HOLD_COLS).in('status', ['CONFIRMED', 'ACTIVE']).limit(1)).data?.[0] as unknown as { car_id: string; start_date: string; end_date: string } | undefined;   // 02/01/2027 : acceptée sans acompte = pas bloquée
  if (past) assert.equal(await A.runAsAssociate(() => DB.checkCarAvailability(past.car_id, past.start_date, past.end_date)), !H.isHeld(past as never), 'voiture déjà prise');

  // ── 4. Partenaire partagé : ses voitures seulement, rien d'ancien ──
  const p0 = partners.find(p => (p.offers ?? []).some(o => o.car_id)), n0 = new Set((p0?.offers ?? []).map(o => o.car_id).filter(Boolean));
  const mine = async (t: string) => A.runAsAssociate(async () => ((await supabase.from(t).select('*').limit(1000)).data ?? []) as Array<Record<string, unknown>>);
  if (p0) {
    for (const m of [{ share_karim: true }, { show_karim: true }]) { setPartners(p => (p === p0 ? m : {})); await refresh(); assert.equal((await mine('cars')).length, n0.size); assert.equal((await mine('bookings')).filter(b => String(b['created_at']) < since).length, 0, 'anciennes locations cachées'); }
    setPartners(() => ({})); await refresh();
  }
  assert.equal((await mine('cars')).length, 0);

  // ── 5. Ce qu'il ajoute est à lui ; une rubrique ouverte puis refermée ; un client confié ──
  await A.runAsAssociate(async () => { await supabase.from('properties').insert({ title: 'Bien test' }); });
  const ins = JSON.parse(writes.filter(w => /properties/.test(w.url)).at(-1)!.body) as { id: string }; assert.match(ins.id, /^[0-9a-f-]{36}$/); assert.equal(S.itemMode('properties', ins.id), 'mine');
  await new Promise(r => setTimeout(r, 400)); assert.match(kv['assoc:scope']!, new RegExp(ins.id), 'gardé en base');
  const X = await import('../integrations/assoc-access.js');
  await X.openSection('parc', true); assert.equal((await mine('cars')).length, cars.length); await X.openSection('parc', false); assert.equal((await mine('cars')).length, 0);
  const w = dem.find(d => d.source === 'whatsapp' || d.source === 'tiktok');
  if (w) { await X.shareItem('demande', w.id, 'voir'); const seen = await A.runAsAssociate(() => collectDemandes()); assert.ok(seen.some(d => d.id === w.id)); assert.ok(seen.length < dem.length); await X.shareItem('demande', w.id, null); assert.equal((await A.runAsAssociate(() => collectDemandes())).length, 0); }
  await X.openSection('demandes', true); assert.ok((await A.runAsAssociate(() => collectDemandes())).every(d => String(d.created_at) >= since || d.source === 'booking'), 'demandes d’avant cachées'); await X.closeAll();
  await assert.rejects(A.runAsAssociate(() => X.openSection('parc', true)), /Kouider/); await assert.rejects(A.runAsAssociate(() => X.shareItem('voiture', car, '50')), /Kouider/);
  assert.match(await executeTool('acces_associe', { action: 'ouvrir', rubrique: 'parc' }, K), /^Je ne peux pas faire ça ici\.$/); assert.equal(A.associateRouteAllowed('/api/auth/assoc-scope'), false);
  assert.ok(S.itemMode('properties', ins.id), 'tout refermer garde ce qui est à lui');

  // ── 6. 50/50 : rien par défaut ──
  const { splitApplies, soloCarIds } = await import('../integrations/fik-split.js'), at = new Date().toISOString();
  assert.equal((await soloCarIds()).size >= n0.size, true, 'voitures non partagées = à Kouider seul');
  assert.equal(splitApplies({ created_at: at, solo: true }), false); assert.equal(splitApplies({ created_at: at, solo: true, forced: true }), true); assert.equal(splitApplies({ created_at: at, solo: false }), true);
  console.log(`✅ associé : ${PAGES.length} pages, ${A.ASSOCIATE_TOOLS.size} outils, aucune donnée de Kouider par défaut`); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
