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
console.log('✅ base-en-panne OK');
process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
