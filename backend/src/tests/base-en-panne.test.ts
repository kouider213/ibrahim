// 17/12 : base Supabase injoignable → secours mémoire, réponses rapides, dates en arabe
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';
import assert from 'node:assert/strict';
async function main(): Promise<void> {
const { kvGet, kvSet } = await import('../integrations/app-store.js');
const { dbReachable } = await import('../integrations/db-breaker.js');
const { hasDates, clientAge } = await import('../integrations/whatsapp-web.js');
const { queueTelegramMessage, takeTelegramMessages } = await import('../notifications/tg-outbox.js');

await kvSet('wa:first:test', '1', 60);
assert.equal(await kvGet('wa:first:test'), '1', 'clé WhatsApp gardée en mémoire');
await assert.rejects(kvSet('routine:config', '{}'), 'les autres clés échouent toujours');
for (let i = 0; i < 3; i++) await kvSet('wa:first:test', '1', 60);
assert.equal(dbReachable(), false);
const t = Date.now();
for (let i = 0; i < 20; i++) await kvGet(`x:${i}`);
assert.ok(Date.now() - t < 2000, `20 lectures en ${Date.now() - t} ms`);
await queueTelegramMessage('📲 WhatsApp — client test\n« bonjour »', undefined, 'kouider', undefined, true);
assert.equal((await takeTelegramMessages('kouider')).length, 1, 'alerte Telegram livrée sans la base');
assert.equal((await takeTelegramMessages('kouider')).length, 0, 'une seule fois');

for (const s of ['من 29 حتي 2', '29ديسمبر حتي 2 جا نفى', 'من ٢٩ ديسمبر', '18 hata 22 décembre', 'du 7 au 15', '29/12']) assert.ok(hasDates(s), s);
for (const s of ['راني باغي سيارة عاءلية 9مقاعد كراء 4 ايام', 'عمر ساءق 48سنة', 'bonjour']) assert.ok(!hasDates(s), s);
assert.equal(clientAge('عمر ساءق 48سنة'), 48);
const ND = await import('../integrations/no-dispo.js');
const now = new Date('2026-12-17T14:00:00Z');
for (const [x, d] of [['من 29 حتي 2\n29ديسمبر حتي 2 جا نفى', '2026-12-29'], ['من 29 حتي 2', '2026-12-29'], ['18 hata 22 décembre', '2026-12-18'], ['du 28 au 3 janvier', '2026-12-28'],
  ['du 29/12 au 05/01', '2026-12-29'], ['du 5 au 12 janvier', '2027-01-05'], ['20 décembre svp', '2026-12-20'], ['du 10 au 20 février', '2027-02-10'], ['راني باغي سيارة 9مقاعد كراء 4 ايام', null], ['bonjour, 5 à 7 places', null], ["j'ai 48 ans", null]] as Array<[string, string | null]>)
  assert.equal(ND.startDay(x, now), d, x);
assert.ok(ND.isFull('du 28 au 3 janvier', now)); assert.ok(!ND.isFull('du 5 au 12 janvier', now));
for (const l of ['fr', 'en', 'arabe', 'darija_ar', 'darija_latin'] as const) { assert.ok(ND.FULL_RE.test(ND.fullText(l)), l); assert.ok(!ND.claimsAvailability(ND.fullText(l)), l); }
// 21/12 : page d'erreur 522 → erreur propre, reconnue comme une coupure ; jamais une vraie erreur de tâche
const { makeBreakerFetch, isDbOutage } = await import('../integrations/db-breaker.js');
let bk = 522;
const bf = makeBreakerFetch(async () => new Response(bk === 200 ? '[]' : '<!DOCTYPE html><title>supabase.co | 522</title>', { status: bk }));
assert.ok(isDbOutage((await (await bf('https://x')).json() as { message: string }).message), '522 → coupure');
assert.ok(isDbOutage('app_kv gc:sent:principes:2026-12-21: TypeError: fetch failed (base injoignable)'));
assert.ok(isDbOutage('app_kv perso:taches:lieu: lecture en erreur juste avant, rien écrit pour ne pas effacer les vraies données'));
for (const m of ['Request failed with status code 400', 'timeout of 15000ms exceeded', 'TypeError: fetch failed', "Cannot read properties of undefined (reading 'x')"]) assert.ok(!isDbOutage(m), m);
const { reportIncident } = await import('../notifications/incident-call.js');
await reportIncident('rejection:x', 'Erreur imprévue', 'app_kv a: TypeError: fetch failed (base injoignable)');
assert.equal((await takeTelegramMessages('kouider')).length, 0, 'coupure : pas de message');
await reportIncident('rejection:vrai', 'Erreur imprévue', 'Cannot read properties of undefined');
assert.equal((await takeTelegramMessages('kouider')).length, 1, 'vrai bug : message');
console.log('✅ base-en-panne OK');
process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
