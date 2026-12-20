// 20/12 : une panne annoncée en 400 met le modèle en pause, un vrai 400 non (npx tsx --env-file ../.env src/tests/provider-outage.test.ts)
import assert from 'node:assert/strict';
import { isOutage, pickModels } from '../integrations/agentic-fallback.js';
const nvidia = `{"status":400,"title":"Bad Request","detail":"Function id 'x': DEGRADED function cannot be invoked"}`;
const viaOpenRouter = JSON.stringify({ error: { message: 'Provider returned error', code: 400, metadata: { raw: nvidia } } });
assert.ok(isOutage(400, nvidia)); assert.ok(isOutage(400, viaOpenRouter));
for (const c of [429, 503, 404, 410]) assert.ok(isOutage(c));
assert.ok(!isOutage(400, '{"error":"Thinking level MINIMAL is not supported"}'));
assert.ok(!isOutage(0)); assert.ok(!isOutage(500, 'DEGRADED function'));
assert.deepEqual(pickModels('nvidia', ['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3-ultra-550b-a55b']), ['nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-super-vl-120b-a12b']);
assert.deepEqual(pickModels('nvidia', ['z-ai/glm-5.3-flash', 'qwen/qwen4-35b-a3b']), ['qwen/qwen4-35b-a3b']);
console.log('✅ provider-outage'); process.exit(0);
