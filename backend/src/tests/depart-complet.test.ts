// Le grand départ de bout en bout, dans une base et un agenda INVENTÉS en mémoire : rien ne sort de ce fichier.
import assert from 'node:assert/strict';
import http from 'node:http';
import axios from 'axios';
import { generateKeyPairSync } from 'node:crypto';
const kv = new Map<string, string>(), events = new Map<string, { id: string; summary: string; start: unknown; end: unknown }>(); let calDown = false, n = 0;
const srv = http.createServer((q, r) => { let b = ''; q.on('data', c => b += c); q.on('end', () => {
  const u = new URL(q.url!, 'http://x'), key = (u.searchParams.get('key') ?? '').replace(/^eq\./, ''), one = /vnd\.pgrst\.object/.test(String(q.headers.accept));
  r.setHeader('content-type', 'application/json');
  if (!u.pathname.endsWith('/app_kv')) return void r.end(one ? 'null' : '[]');
  if (q.method === 'POST') { for (const x of [JSON.parse(b)].flat()) kv.set(x.key, x.value); r.statusCode = 201; return void r.end(); }
  if (q.method === 'DELETE') { kv.delete(key); return void r.end('[]'); }
  const rows = kv.has(key) ? [{ key, value: kv.get(key), expires_at: null }] : [];
  r.end(JSON.stringify(one ? rows[0] ?? null : rows)); }); });
async function main() {
  await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { SUPABASE_URL: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, SUPABASE_SERVICE_KEY: 'inventee', ANTHROPIC_API_KEY: 'inventee', MOBILE_ACCESS_TOKEN: 'x'.repeat(40), PC_AGENT_TOKEN: 'x'.repeat(40), WEBHOOK_SECRET: 'x'.repeat(40), SESSION_SECRET: 'x'.repeat(40),
    PUSHOVER_USER_KEY: 'x', PUSHOVER_APP_TOKEN: 'x', ELEVENLABS_API_KEY: 'x', ELEVENLABS_VOICE_ID: 'x', GITHUB_TOKEN: 'x', GITHUB_OWNER: 'x', GITHUB_DEFAULT_REPO: 'x', BACKEND_URL: 'http://127.0.0.1:1', WS_URL: 'ws://127.0.0.1:1', JOBS_ENABLED: 'false', TELEGRAM_BOT_TOKEN: '',
    GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', GOOGLE_REFRESH_TOKEN: 'x', GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'faux@exemple.test', private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) }) });
  const adapter = async (c: { url?: string; method?: string; data?: string }) => {
    const ok = (data: unknown, status = 200) => ({ data, status, statusText: '', headers: {}, config: c as never });
    if (/oauth2|token/.test(c.url ?? '')) return ok({ access_token: 'faux', expires_in: 3600 });
    if (calDown || !/googleapis/.test(c.url ?? '')) throw new Error('coupé');
    const id = /events\/([^?]+)/.exec(c.url!)?.[1];
    if (/delete/i.test(c.method ?? '')) { events.delete(id!); return ok('', 204); }
    if (/post/i.test(c.method ?? '')) { const e = { id: `e${++n}`, ...JSON.parse(c.data!) }; events.set(e.id, e); return ok(e); }
    return ok({ items: [...events.values()] });
  };
  const { localNow } = await import('../integrations/morning-routine.js'), D = await import('../integrations/depart.js'), T = await import('../integrations/taches.js'), F = await import('../integrations/fr-commands.js');
  axios.interceptors.request.use(c => { c.adapter = adapter as never; return c; });   // posé en dernier : plus aucune vraie requête
  const today = localNow().date, plus = (k: number) => new Date(Date.parse(`${today}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10), fr = (d: string) => `${+d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const A = plus(170), B = plus(174), C = plus(230), get = (k: string) => JSON.parse(kv.get(k) ?? 'null');
  const say = async (m: string) => (await F.frCommand(m, 'telegram_kouider'))?.text ?? '';
  kv.set('kouider:prime', JSON.stringify({ depart: A, start: today })); kv.set('kouider:forme:goals', JSON.stringify({ zones: [], priority: [], chat: [], history: [], at: 0, note: `Prêt pour le départ vers le ${A.slice(8)}/${A.slice(5, 7)}/${A.slice(0, 4)}.` }));
  events.set('dentiste', { id: 'dentiste', summary: 'Dentiste', start: { dateTime: `${plus(180)}T10:00:00Z` }, end: {} });

  assert.match(await D.departLine(), /PAS confirmée/);
  assert.match(await say('c’est quand mon départ ?'), /à confirmer/);
  // 1. pas sûr : rien dans l'agenda, aucune tâche
  assert.match(await say(`je pars vers le ${fr(B)}`), /à confirmer/); assert.equal(events.size, 1); assert.equal((await T.tachesList()).upcoming.length, 0);
  // 2. sûr, aller et retour en une phrase
  const r = await say(`je pars le ${fr(B)} et je rentre le ${fr(C)}`); assert.match(r, /C'est noté/); assert.match(r, /Dentiste/); assert.ok(!/Pas réussi/.test(r), r);
  assert.equal(get('kouider:prime').depart, B); assert.equal(get('kouider:forme:goals').wantBy, B); assert.ok(get('kouider:forme:goals').note.includes(`${B.slice(8)}/${B.slice(5, 7)}/${B.slice(0, 4)}`));
  assert.equal(events.size, 3); const n7 = (await T.tachesList()).upcoming.length; assert.equal(n7, 7);
  const trips = await import('../integrations/trips.js'), alg = await import('../integrations/algeria-mode.js');
  assert.match(await trips.kouiderAwayOn(plus(200)) ?? '', /Oran/); assert.equal(await trips.kouiderAwayOn(plus(100)), null); assert.equal(await alg.algReturn(plus(200)), C);
  // 3. la date bouge : tout suit, aucun doublon, une tâche faite n'est pas redemandée
  await T.tacheAct(get('kouider:depart').tasks.papiers, 'done');
  await say(`finalement je pars le ${fr(A)}`); assert.equal(events.size, 3); assert.equal((await T.tachesList()).upcoming.length, 6); assert.equal(get('kouider:depart').back, C, 'le retour est gardé');
  await say(`je rentre le ${fr(plus(240))}`); assert.equal(get('kouider:depart').back, plus(240)); assert.equal(get('kouider:depart').sure, true); assert.equal(events.size, 3);
  // 4. date loin de l'ancienne : il demande, « non » ne change rien, « oui » applique
  const far = plus(40); assert.match(await say(`je pars le ${fr(far)}`), /C'est ton grand départ/); assert.equal(get('kouider:depart').date, A); await say('non'); assert.equal(get('kouider:depart').date, A);
  await say(`je pars le ${fr(far)}`); await say('oui'); assert.equal(get('kouider:depart').date, far);
  // 5. un vrai billet confirme, sans doublon dans l'agenda, et coche « prendre les billets »
  const ts = (d: string) => Date.parse(`${d}T10:00:00Z`), tz = 'Europe/Brussels';
  assert.match(await D.departFromTicket({ from: 'Lille', to: 'Oran', departAt: ts(plus(42)), tz }, { departAt: ts(plus(90)), tz }), /C'est noté/); assert.equal(events.size, 1); assert.ok(!(await T.tachesList()).upcoming.some(t => /billets/.test(t.text)));
  assert.equal(await D.departFromTicket({ from: 'Oran', to: 'Lille', departAt: ts(plus(90)), tz }), '', 'un vol retour n’est pas un départ');
  // 6. agenda en panne : il le dit, le reste est fait
  calDown = true; const p = await say(`mon départ c'est le ${fr(plus(50))}`); assert.match(p, /Pas réussi : ton agenda/); assert.equal(get('kouider:prime').depart, plus(50)); calDown = false;
  await D.departRetry(); assert.equal(get('kouider:depart').retry, false); assert.equal([...events.values()].filter(e => /Départ/.test(e.summary)).length, 1, 'rattrapé le lendemain');
  // 7. annulé : plus rien dans l'agenda ni dans les tâches
  assert.match(await say('mon départ est annulé'), /n'est plus sûr/); assert.equal(events.size, 1); assert.equal((await T.tachesList()).upcoming.length, 0); assert.equal(await trips.kouiderAwayOn(plus(60)), null);
  // 8. un associé ne peut rien voir ni changer
  assert.ok(!/départ|pars/i.test((await F.frCommand('c’est quand mon départ', 'karim_app'))?.text ?? ''));
  console.log('✅ grand départ de bout en bout'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
