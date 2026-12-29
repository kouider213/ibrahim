/** 29/12 : un client attend → jamais bloqué par deux cerveaux saturés en même temps. Cerveaux inventés, aucun appel réseau. */
import assert from 'node:assert';
import { clientOrder, hedgedRace, noteClientBrain } from '../integrations/agentic-fallback.js';
const e = (key: string, model: string, qid = model) => ({ key, model, qid });
const L = [e('gemini', 'a', 'a#1'), e('gemini', 'b'), e('gemini', 'a', 'a#2'), e('gemini', 'c'), e('nvidia', 'n'), e('gemini', 'x-lite'), e('gemini', 'x-lite', 'x#1'), e('groq', 'g')];
const wait = (ms: number, ok: boolean) => (sig: AbortSignal) => new Promise<string>((res, rej) => { const t = setTimeout(() => ok ? res('ok') : rej(new Error('503')), ms); sig.addEventListener('abort', () => { clearTimeout(t); rej(new Error('annulé')); }); });
async function main() {
  const o = clientOrder(L); assert.deepEqual(o.map(x => x.qid), ['a#1', 'b', 'x-lite', 'c', 'n', 'g', 'a#2', 'x#1']); assert.equal(o.length, L.length, 'aucun cerveau perdu');
  noteClientBrain('c'); assert.equal(clientOrder(L)[0]!.model, 'c'); assert.equal(clientOrder(L, Date.now() + 20 * 60_000)[0]!.model, 'a', 'oublié après 15 min');
  const plan: Record<string, (s: AbortSignal) => Promise<string>> = { 'a#1': wait(900, false), b: wait(900, false), 'x-lite': wait(30, true) };
  const go = (max?: number) => { const t = Date.now(); return hedgedRace(o, (x, s) => (plan[x.qid] ?? wait(30, true))(s), () => 50, max).then(r => ({ r, ms: Date.now() - t })); };
  const fast = await go(3), slow = await go();
  assert.ok('value' in fast.r && fast.r.ep.qid === 'x-lite' && fast.ms < 400, `client : ${fast.ms} ms`); assert.ok(slow.ms > 800, 'autres usages : inchangé, deux à la fois');
  const all = await hedgedRace([1, 2, 3], () => Promise.reject(new Error('non')), () => 20, 3); assert.ok('error' in all && all.next === 3);
  console.log('✅ client servi vite'); process.exit(0);
}
main().catch(x => { console.error('❌', x); process.exit(1); });
