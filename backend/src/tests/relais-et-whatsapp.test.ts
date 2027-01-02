/** 01/01/2027 : relais quand un cerveau se fige après un outil ; « montre-moi le dernier message WhatsApp ». npx tsx --env-file ../.env src/tests/relais-et-whatsapp.test.ts */
import assert from 'node:assert/strict';
import axios from 'axios';
process.env['GEMINI_API_KEY'] ||= 'test'; process.env['NVIDIA_API_KEY'] ||= 'test'; process.env['DECIDE_OFF'] = '1';
void (async () => {
  const { waShowAsk, lastOf } = await import('../integrations/wa-montre.js');
  for (const [q, r] of [['Dernier message whatsapp', 'un'], ['le dernier message WhatsApp ?', 'un'], ['messages whatsapp', 'liste'], ['nouveaux messages whatsapp ?', 'liste'], ['message whatsapp', null], ['dernier message whatsapp de Dak', null], ['dernier message tiktok', null], ['Montre moi les message whatsapp', 'liste'], ['Montre moi le dernier message whatsapp', 'un'], ['lis-moi le dernier message WhatsApp stp', 'un'], ['j\'ai des nouveaux messages sur whatsapp ?', 'liste'], ['montre le message', null], ['montre moi le message whatsapp de Dak', null], ['envoie un message whatsapp', null], ['montre moi les messages tiktok', null], ['réponds au dernier message whatsapp', null]] as const) assert.equal(waShowAsk(q), r, q);
  assert.deepEqual(lastOf([{ me: false, text: 'a' }, { me: true, text: 'b' }, { me: false, text: 'c' }, { me: false, text: 'd' }]), { client: ['c', 'd'], ours: null });
  assert.deepEqual(lastOf([{ me: false, text: 'a' }, { me: true, text: 'b' }]), { client: ['a'], ours: 'b' });

  const { waShow } = await import('../integrations/wa-montre.js');
  const put: string[] = [], box = (msgs: Array<{ me: boolean; text: string }>, d: { preview: string; draft: string } | null) => ({
    waInbox: async () => ({ chats: [{ name: 'Client Test', preview: msgs.at(-1)!.text, unread: 1, time: '10:00' }], recent: [{ name: 'Client Test', preview: msgs.at(-1)!.text, unread: 1, time: '10:00' }] }),
    readWaChat: async () => msgs, noteWaSeen: async () => {}, waDraftOf: async () => d, setWaPending: async (_: string, x: string) => { put.push(x); } });
  const q = [{ me: false, text: 'Bonjour, quel est le prix pour une semaine ?' }];
  const a = await waShow('un', box(q, { preview: q[0]!.text, draft: 'Bonjour, pour quelles dates ?' }));
  assert.match(a!, /quel est le prix[\s\S]*Réponse prête[\s\S]*« oui »/); assert.deepEqual(put, ['Bonjour, pour quelles dates ?']);
  assert.match((await waShow('un', box(q, { preview: 'un ancien message sans rapport', draft: 'vieux' })))!, /Pas encore répondu/);   // vieux brouillon jamais proposé
  assert.match((await waShow('un', box([...q, { me: true, text: 'Pour quelles dates ?' }], null)))!, /Déjà répondu/);
  assert.match((await waShow('liste', box(q, null)))!, /1 discussion non lue/); assert.equal(put.length, 1);

  if (process.env['BENCH'] || process.argv.includes('--banc')) {   // écrit dans app_kv : seulement au banc (écritures isolées)
    const W = await import('../integrations/whatsapp-web.js');
    await W.setWaPending('Client Banc Test', 'Bonjour, on a bien la Clio 4 disponible pour vos dates.');
    assert.match((await W.handleWaYesNo('oui'))?.reply ?? '', /Pas encore envoyé/);
    assert.match((await W.handleWaYesNo('oui'))?.reply ?? '', /PC cloud ne répond pas/);   // 2e oui : il part (ici, pas de PC cloud)
    assert.equal(await W.handleWaYesNo('montre moi le dernier message whatsapp'), null);
    console.log('garde dispo OK');
  }

  // 1er tour : Gemini demande un outil ; ensuite tout Gemini se fige ; NVIDIA répond
  const calls: string[] = []; let n = 0, T0 = Date.now();
  (axios as unknown as { post: unknown }).post = (url: string, body: { model: string; messages: Array<{ content: unknown }> }, cfg: { signal?: AbortSignal; timeout: number }) => {
    calls.push(`${((Date.now() - T0) / 1000).toFixed(1)}s ${body.model}`);
    if (/generativelanguage/.test(url)) {
      if (!n++) return Promise.resolve({ data: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'outil_de_test', arguments: '{}' } }] } }] } });
      return new Promise((_, rej) => { const t = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })), cfg.timeout); cfg.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('abort')); }); });
    }
    return Promise.resolve({ data: { choices: [{ message: { role: 'assistant', content: JSON.stringify(body.messages.at(-1)!.content).includes('REPRISE') ? 'fini avec le résultat' : 'sans résultat' } }] } });
  };
  const F = await import('../integrations/agentic-fallback.js');
  const t0 = T0 = Date.now(), r = await F.runAgenticFallback([{ role: 'user', content: 'une petite question de test pour le relais' }] as never, '', 'bench_relais');
  const s = (Date.now() - t0) / 1000;
  assert.equal(r.text, 'fini avec le résultat', calls.join(' > ')); assert.equal(r.toolsExecuted.length, 1);
  assert.ok(s < 16, `trop long : ${s} s — ${calls.join(' > ')}`);
  console.log(`relais-et-whatsapp OK (${s.toFixed(1)} s, ${calls.length} appels)`); process.exit(0);
})();
