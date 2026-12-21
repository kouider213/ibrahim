// 20/12 : une panne annoncée en 400 met le modèle en pause, un vrai 400 non (npx tsx --env-file ../.env src/tests/provider-outage.test.ts)
import assert from 'node:assert/strict';
import { isOutage, markSuccess, outagePause, pickModels } from '../integrations/agentic-fallback.js';
import { dropEmptyRentalBlocks } from '../integrations/rentals-quiet.js';
const nvidia = `{"status":400,"title":"Bad Request","detail":"Function id 'x': DEGRADED function cannot be invoked"}`;
const viaOpenRouter = JSON.stringify({ error: { message: 'Provider returned error', code: 400, metadata: { raw: nvidia } } });
assert.ok(isOutage(400, nvidia)); assert.ok(isOutage(400, viaOpenRouter));
for (const c of [429, 503, 404, 410]) assert.ok(isOutage(c));
assert.ok(!isOutage(400, '{"error":"Thinking level MINIMAL is not supported"}'));
assert.ok(!isOutage(0)); assert.ok(!isOutage(500, 'DEGRADED function'));
assert.deepEqual(pickModels('nvidia', ['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3-ultra-550b-a55b']), ['nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-super-vl-120b-a12b']);
assert.deepEqual(pickModels('nvidia', ['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b']), ['qwen/qwen4-35b-a3b']);
// 21/12 : pauses qui doublent, plafonds, remise à zéro, Gemini inchangé
const Q = 'nvidia:test', M = 60_000; let t = 1e12;
assert.deepEqual([0, 1, 2, 3, 4, 5].map(() => outagePause(Q, true, t += 20 * M) / M), [15, 30, 60, 120, 240, 240]);
assert.equal(outagePause(Q, true, t + 5_000) / M, 240);
markSuccess(Q); assert.equal(outagePause(Q, false, t += 20 * M) / M, 15);
assert.deepEqual([0, 1, 2].map(() => outagePause(Q, false, t += 20 * M) / M), [30, 60, 60]);
assert.equal(outagePause(Q, false, t += 9 * 60 * M) / M, 15);
for (let i = 0; i < 4; i++) assert.equal(outagePause('gemini-3.6-flash', false, t += 20 * M) / M, 15);
// rentals-quiet : les blocs qui en parlent partent, le reste (papiers, entretien, saisons) reste
const kept = dropEmptyRentalBlocks('🔮 Très peu, voire aucune location jusqu’au 4 janvier.\n\n🔮 Tu vas avoir un creux entre Noël et Yennayer.\n\n🔮 0 voiture est encore réservée pour cette date.\n\n🔮 Le contrôle technique du Duster tombe le 9 janvier.');
assert.equal(kept, '🔮 Le contrôle technique du Duster tombe le 9 janvier.');
console.log('✅ provider-outage'); process.exit(0);
