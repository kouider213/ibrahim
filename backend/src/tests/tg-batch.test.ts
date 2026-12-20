// 20/12 : messages Telegram livrés avec accusé de réception (lot redonné tant qu'il n'est pas confirmé) + choix de la voix des appels
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';   // aucun accès à la vraie base
import assert from 'node:assert/strict';
async function main(): Promise<void> {
  const { queueTelegramMessage, takeTelegramBatch } = await import('../notifications/tg-outbox.js');
  const send = (t: string) => queueTelegramMessage(t, undefined, 'kouider', undefined, true);
  await send('📲 WhatsApp — client test\n« un »');
  const a = await takeTelegramBatch('kouider');
  assert.equal(a.messages.length, 1); assert.ok(a.batch);
  await send('📲 WhatsApp — client test\n« deux »');
  const b = await takeTelegramBatch('kouider');
  assert.equal(b.batch, a.batch, 'pas confirmé → même lot redonné');
  assert.equal((await takeTelegramBatch('kouider', 'autre')).batch, a.batch, 'mauvais accusé → même lot');
  const c = await takeTelegramBatch('kouider', a.batch!);
  assert.notEqual(c.batch, a.batch); assert.match(c.messages[0]!.text, /deux/, 'confirmé → lot suivant, rien de perdu');
  const d = await takeTelegramBatch('kouider', c.batch!);
  assert.equal(d.batch, null); assert.equal(d.messages.length, 0);

  const { pickGeminiLiveModel, CALL_MODEL } = await import('../integrations/live-model.js');
  globalThis.fetch = (async () => new Response(JSON.stringify({ models: ['gemini-2.5-flash-native-audio-latest', 'gemini-3.1-flash-live-preview', 'gemini-3.8-live', 'gemini-4-live', 'gemini-transcribe-live-1']
    .map(n => ({ name: `models/${n}`, supportedGenerationMethods: ['bidiGenerateContent'] })) }))) as typeof fetch;
  assert.equal(await pickGeminiLiveModel('k', undefined, true), CALL_MODEL, 'appel → Live 1');
  assert.equal(await pickGeminiLiveModel('k'), 'models/gemini-3.8-live', 'lecture / PC → 3.8');
  assert.equal(await pickGeminiLiveModel('k', CALL_MODEL, true), 'models/gemini-3.8-live', 'Live 1 refusé → 3.8 tout de suite');
  assert.equal(await pickGeminiLiveModel('k', undefined, true), 'models/gemini-3.8-live', 'et pas réessayé pendant 1 h');
  assert.equal(await pickGeminiLiveModel('k', 'models/gemini-3.8-live', true), 'models/gemini-3.1-flash-live-preview');

  const { geminiEffort } = await import('../integrations/agentic-fallback.js');
  assert.equal(geminiEffort('gemini-helium', false), 'minimal');
  assert.equal(geminiEffort('gemini-3.8-flash', false), 'low');
  console.log('✅ tg-batch OK');
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
