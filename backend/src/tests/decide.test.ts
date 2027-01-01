// 30/12 : Decision 2 (decide.ts) — faux serveur, aucun appel réel. npx tsx src/tests/decide.test.ts
process.env['NODE_ENV'] = 'test'; process.env['GEMINI_API_KEY'] = 'k1'; process.env['GEMINI_API_KEYS'] = 'k2';
import assert from 'node:assert/strict';
async function main() {
const D = await import('../integrations/decide.js');
const { isDelicate } = await import('../integrations/client-signals.js');
const F = await import('../integrations/agentic-fallback.js');
const { Dzaryx_TOOLS } = await import('../integrations/tools.js');
const { runInBackground } = await import('../integrations/bg-context.js');
let calls = 0, answer: (q: Record<string, { criteria?: Record<string, string> }>, k: string) => Response | Promise<Response> = () => new Response('{}', { status: 500 });
globalThis.fetch = (async (_u: string, i: RequestInit) => { calls++; return answer(JSON.parse(String(i.body)).questions, (i.headers as Record<string, string>)['x-goog-api-key']!); }) as typeof fetch;
const ok = (answers: unknown) => new Response(JSON.stringify({ answers }));

// Google en panne : même choix d'outils qu'avant
const q = 'chui creve jai fermer loeil que 4h', names = (m: number) => F.pickFallbackTools(Dzaryx_TOOLS, q, m).map(t => t.name);
const before = names(40);
await F.warmPick(q, Dzaryx_TOOLS); assert.deepEqual(names(40), before);
// il répond : l'outil est proposé, la question ne dépasse jamais 255 choix, et on ne redemande pas pour le même texte
answer = qs => { for (const x of Object.values(qs)) assert.ok(Object.keys(x.criteria!).length <= 255);
  return ok({ h0: { probabilities: { sommeil: 0.9, forme: 0.05 } }, h1: { probabilities: { list_bookings: 0.001 } } }); };
await F.warmPick(q, Dzaryx_TOOLS); assert.equal(names(8)[0], 'sommeil'); assert.deepEqual(D.chosenTools(q), ['sommeil', 'forme']);
const c0 = calls; await F.warmPick(q, Dzaryx_TOOLS); assert.equal(calls, c0);
await runInBackground('test', () => F.warmPick('une autre phrase de tache de fond', Dzaryx_TOOLS)); assert.equal(calls, c0);
// quota d'une clé atteint : la suivante répond
let bad = ''; answer = (_q, k) => { if (!bad || bad === k) { bad = k; return new Response('', { status: 429 }); } return ok({ hot: { noul: 0.98 } }); };
const t1 = 'rani wahdi f trig w lil dja wach ndir'; assert.equal(isDelicate(t1), false); await D.warmHot(` ${t1} `); assert.equal(isDelicate(t1), true);
answer = () => ok({ hot: { noul: 0.2 } }); await D.warmHot('mon vol a 3h de retard'); assert.equal(isDelicate('mon vol a 3h de retard'), false);
const c1 = calls; await D.warmHot('[photo]'); assert.equal(calls, c1);
// « c'est noté »
answer = () => ok({ lie: { noul: 0.97 }, claim: { noul: 0.95 } });
assert.equal(await D.inventedAction('jai mangé une paella', "C'est noté pour la paella !", []), true);
const c2 = calls; assert.equal(await D.inventedAction('x', "C'est noté !", [{ success: true }]), false); assert.equal(await D.inventedAction('x', 'Il fait 12 degrés.', []), false); assert.equal(calls, c2);
answer = () => ok({ lie: { noul: 0.82 }, claim: { noul: 0.53 } }); assert.equal(await D.inventedAction('x', "On a noté hier que c'est dur.", []), false);
// serveur qui ne répond pas : on n'attend pas plus que prévu
globalThis.fetch = ((_u: string, i: RequestInit) => new Promise((_r, no) => i.signal!.addEventListener('abort', () => no(new Error('abort'))))) as typeof fetch;
const at = Date.now(); assert.equal(await D.decide('x', {}, 400), null); assert.ok(Date.now() - at < 900);
console.log('decide : ok'); process.exit(0);
}
void main().catch(e => { console.error(e); process.exit(1); });
