// npx tsx scripts/agences-e2e.mts <dossier sitemotion> [dossier captures] : porte Vercel + API + écrans, base en mémoire (aucune vraie donnée, aucun 2e backend)
import express from 'express'; import cookieParser from 'cookie-parser'; import { createRequire } from 'module'; import { createHash } from 'crypto'; import { readFileSync } from 'fs'; import { resolve } from 'path';
import type { Deps } from '../src/agences/store.js';
const req = createRequire(import.meta.url), { agencesRouter } = req('../src/api/routes/agences.ts') as typeof import('../src/api/routes/agences.js'), { agencies } = req('../src/agences/store.ts') as typeof import('../src/agences/store.js');
const root = resolve(import.meta.dirname, '../..'), out = process.argv[3] ?? '', AG = process.argv[2]!, sha = (s: string) => createHash('sha256').update(s).digest('hex');
const { chromium } = createRequire(import.meta.url)(root + '/pubmg/node_modules/playwright-core');
let ko = 0; const t = (n: string, ok: unknown, v: unknown = '') => { if (!ok) ko++; console.log(ok ? 'ok ' : 'KO ', n, ok ? '' : v); };
const M = new Map<string, string>(), KEY = 'a'.repeat(64), N = 'Houari Boumediene';
const deps: Deps = { kv: { get: async k => M.get(k) ?? null, set: async (k, v) => { M.set(k, v); }, del: async k => { M.delete(k); } }, photo: async () => 'https://example.com/x.jpg',
  ask: async s => (/Tu traduis/.test(s) ? { action: 'libres', from: '', to: '' } : { sait: false, reponse: '' }) };
M.set('agc:owner', sha(KEY));
const A = agencies(deps), fiche = JSON.parse(readFileSync(`${root}/sitemotion/${AG}/out/fiche.json`, 'utf8'));
await A.create({ name: `${AG}`, city: 'Oran' }); await A.patch(`${AG}`, a => { const { slug: _s, ...f } = fiche; Object.assign(a, f, { sites: ['motion', 'vitrine'], site: 'motion' }); }); await A.create({ name: 'Autre Agence', city: 'Alger' });
const app = express(); app.use(express.json({ limit: '20mb' }), cookieParser()); app.use('/api/agences', agencesRouter(deps)); app.use('/api', agencesRouter(deps));
const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.on('listening', r)); const U = `http://localhost:${(srv.address() as { port: number }).port}`;
process.env['GATE'] = sha(KEY); process.env['API'] = U;
const gate = (await import(root + '/agences/middleware.js')).default as (r: Request) => Promise<Response | undefined>;
app.use(async (q, s) => {
  let p = q.path;
  if (!p.startsWith('/_t/')) { const r = await gate(new Request(U + q.originalUrl, { headers: { cookie: q.headers.cookie ?? '' } })); if (r) { const w = r.headers.get('x-middleware-rewrite'); if (!w) { r.headers.forEach((v, k) => s.set(k, v)); return void s.status(r.status).send(await r.text()); } p = new URL(w).pathname; } }
  s.sendFile(root + '/agences/public' + p, e => { if (e && !s.headersSent) s.status(404).end(); });
});
const get = (p: string, c = '') => fetch(U + p, { headers: { cookie: c }, redirect: 'manual' }), post = (p: string, b: unknown, c = '') => fetch(U + p, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: c }, body: JSON.stringify(b) });
const me = `fk=${KEY}`;
// ── Qui voit quoi ──
for (const p of ['/', `/${AG}/`, `/${AG}/espace/`, `/${AG}/vitrine/`, `/_m/${AG}/index.html`, `/_m/${AG}/i/logo.png`, '/?k=' + 'b'.repeat(64)]) t('inconnu refusé ' + p.slice(0, 28), (await get(p)).status === 404);
t('mauvais cookie refusé', (await get('/', 'fk=' + 'b'.repeat(64))).status === 404);
const lk = await get('/?k=' + KEY); t('lien secret : cookie puis adresse propre', lk.status === 303 && !/k=/.test(lk.headers.get('location')!) && /HttpOnly/i.test(lk.headers.get('set-cookie')!));
t('Kouider voit tout', (await Promise.all(['/', `/${AG}/`, `/${AG}/espace/`, `/${AG}/vitrine/`, `/_m/${AG}/i/logo.png`].map(p => get(p, me)))).every(r => r.status === 200));
t('fiche privée cachée', !(await (await get(`/api/public/${AG}`)).json()).name); t('demande refusée sur site privé', (await post(`/api/public/${AG}/demande`, {})).status === 404);
t('API fermée', (await Promise.all([get('/api/fik'), get(`/api/a/${AG}`), post(`/api/fik/${AG}`, { action: 'public', v: true }), post(`/api/a/${AG}`, { op: 'boss', t: 'x' })])).every(r => r.status === 401));
const acc = async (id: string, e: string) => await (await post('/api/fik/' + id, { action: 'account', email: e }, me)).json() as { email: string; password: string };
const c1 = await acc(`${AG}`, 'a@test.dz'), c2 = await acc('autre-agence', 'b@test.dz');
const log = async (id: string, c: { email: string; password: string }) => { const r = await post('/api/login', { id, ...c }); return { s: r.status, c: (r.headers.get('set-cookie') ?? '').split(';')[0]! }; };
const s1 = await log(`${AG}`, c1), s2 = await log('autre-agence', c2);
t('patrons connectés', s1.s === 200 && s2.s === 200); t('mauvaise agence refusée', (await log(`${AG}`, c2)).s === 401);
t('patron 1 voit la sienne', (await get(`/api/a/${AG}`, s1.c)).status === 200);
t('patron 2 ne voit ni ne modifie la 1', (await get(`/api/a/${AG}`, s2.c)).status === 401 && (await post(`/api/a/${AG}`, { op: 'price', car: 'rolls', p: 1 }, s2.c)).status === 401);
t('patron ≠ Kouider', (await get('/api/fik', s1.c)).status === 401 && (await get('/', s1.c)).status === 404);
t('mot de passe jamais renvoyé', !/"pw"|account/.test(await (await get(`/api/a/${AG}`, s1.c)).text()));
await post(`/api/fik/${AG}`, { action: 'status', v: 'paused' }, me); t('suspendue = patron bloqué', (await get(`/api/a/${AG}`, s1.c)).status === 403); await post(`/api/fik/${AG}`, { action: 'status', v: 'live' }, me);
await acc(`${AG}`, 'a@test.dz'); t('nouveau mot de passe = ancienne session fermée', (await get(`/api/a/${AG}`, s1.c)).status === 401);
const v0 = await A.view(`${AG}`); t('agenda iPhone : clé obligatoire', (await get(`/api/cal/${AG}/faux.ics`)).status === 404 && /BEGIN:VCALENDAR/.test(await (await get(`/api/cal/${AG}/${v0!.agency.cal}.ics`)).text()));
// ── Écrans ──
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const day = (k: number) => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10), fr = (k: number) => day(k).split('-').reverse().slice(0, 2).join('/');
for (const [n, w, h, m, o] of [['tel', 390, 844, true, 0], ['pc', 1440, 860, false, 20]] as const) {
  const c = await b.newContext({ locale: 'fr-FR', viewport: { width: w, height: h }, isMobile: m, hasTouch: m }), E = await c.newPage();
  const watch = (x: any) => { x.on('pageerror', (e: Error) => t(`${n} erreur ${e.message}`, 0)); x.on('response', (r: any) => { if (r.status() >= 400 && !r.url().includes('favicon')) t(`${n} ${r.status()} ${r.url().slice(-50)}`, 0); }); };
  watch(E); const pic = async (x: any, k: string) => { await x.waitForTimeout(500); if (out) await x.screenshot({ path: `${out}/${n}-${k}.png` }); }, wide = async (x: any, k: string) => t(`${n} ${k} sans débordement`, await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await E.goto(`${U}/?k=${KEY}`); await E.waitForSelector('article'); t(n + ' page de gestion', (await E.locator('article').count()) === 2); await pic(E, '0-gestion'); await wide(E, 'gestion');
  const p = await c.newPage(); watch(p); await p.goto(U + `/${AG}/`); await p.waitForFunction(() => document.querySelector('#load')!.classList.contains('ok')); await pic(p, '1-motion'); await wide(p, 'motion'); t(n + ' bouton Réserver entier', await p.evaluate(() => { const r = document.querySelector('header .btn')!.getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; }));
  for (const [s, k] of [['#flotte', '2-flotte'], ['#vitre', '3-vitre'], ['#reserver', '4-demande']] as const) { await p.evaluate((s: string) => scrollTo(0, document.querySelector(s)!.getBoundingClientRect().top + scrollY), s); await p.waitForTimeout(1200); await pic(p, k); }
  t(n + ' site sans agenda ni assistant', !/agenda|assistant/i.test(await p.evaluate(() => document.body.innerText)));
  const send = async (x: any, car: string) => { await x.selectOption('[name=car]', car); await x.fill('[name=a]', day(5 + o)); await x.fill('[name=b]', day(8 + o)); await x.fill('[name=who]', N); await x.fill('[name=tel]', '0600000000'); await x.click('form .b, form .btn, form button'); };
  await send(p, 'cayenne'); await p.waitForFunction(() => /Demande reçue/.test(document.body.innerText)); await pic(p, '5-envoyee');
  const V = await c.newPage(); watch(V); await V.goto(U + `/${AG}/vitrine/`); await V.waitForSelector('.c'); await pic(V, '6-vitrine'); await wide(V, 'vitrine'); await send(V, 'bmw'); await V.waitForSelector('.ok');
  await E.goto(U + `/${AG}/espace/`); await E.waitForSelector('.rq'); t(n + ' les 2 demandes sont arrivées', (await E.locator('.rq').count()) >= 2); await pic(E, '7-jour'); await wide(E, 'jour');
  const go = (v: string) => E.evaluate(`go('${v}')`), ask = async (s: string): Promise<string> => { const r = await E.evaluate(`askBoss(${JSON.stringify(s)}).then(()=>DB.boss.at(-1).t)`) as string; console.log('   patron >', s, '\n     ', r.replace(/\n/g, ' | ')); return r; };
  await go('boss'); t(n + ' accepter', /accepté/.test(await ask('accepte la Porsche'))); t(n + ' tarif', /90/.test(await ask('mets la rolls à 90 000 DA')));
  t(n + ' double refusée', /Impossible/.test(await ask(`ajoute la Porsche du ${fr(6 + o)} au ${fr(7 + o)} pour ${N}`))); await ask('Les demandes'); await ask('il reste quoi comme bagnoles'); await pic(E, '8-assistant'); await wide(E, 'assistant');
  const cl = async (conv: string | null, s: string) => { const r = await E.evaluate(`api({op:'client',conv:${JSON.stringify(conv)},t:${JSON.stringify(s)}}).then(r=>({c:r.conv,t:conv(r.conv).m.at(-1).t}))`) as { c: string; t: string }; console.log('   client >', s, '\n     ', r.t.replace(/\n/g, ' | ')); return r; };
  const k = await cl(null, 'Salam, la rolls combien ?'); t(n + ' prix saisi donné', /90/.test(k.t)); t(n + ' prix absent jamais inventé', !/\d/.test((await cl(k.c, 'et la ferrari combien ?')).t.replace(/296/g, ''))); t(n + ' voiture prise', /prise|m7jouz/.test((await cl(k.c, `la porsche du ${fr(5 + o)} au ${fr(7 + o)}`)).t)); t(n + ' question inconnue transmise', /transmets|nb3at/.test((await cl(k.c, 'vous acceptez les chiens ?')).t));
  for (const [v, l] of [['agenda', '9-agenda'], ['cars', '10-voitures'], ['msg', '11-messages'], ['regl', '12-reglages']] as const) { await go(v); await pic(E, l); await wide(E, v); }
  await go('msg'); await E.click('.cv >> nth=0'); await pic(E, '13-conversation'); await wide(E, 'conversation');
  if (n === 'tel') { await E.evaluate(`api({op:'car',id:'p308',name:'<img src=x onerror=alert(1)>',tag:'x',info:'y'})`); await p.reload(); await p.waitForTimeout(1500); t('nom piégé : aucune balise créée', !(await p.locator('img[src="x"]').count())); await E.evaluate(`api({op:'car',id:'p308',name:'Peugeot 308',tag:'Tous les jours',info:'Automatique · 5 places'})`); }
  await c.close();
}
await b.close(); srv.close(); console.log(ko ? `${ko} ÉCHEC(S)` : 'TOUT EST BON'); process.exit(ko ? 1 : 0);
