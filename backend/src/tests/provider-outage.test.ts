// 20/12 : une panne annoncée en 400 met le modèle en pause, un vrai 400 non (npx tsx --env-file ../.env src/tests/provider-outage.test.ts)
import assert from 'node:assert/strict';
import { isOutage } from '../integrations/agentic-fallback.js';
const nvidia = `{"status":400,"title":"Bad Request","detail":"Function id 'x': DEGRADED function cannot be invoked"}`;
const viaOpenRouter = JSON.stringify({ error: { message: 'Provider returned error', code: 400, metadata: { raw: nvidia } } });
assert.ok(isOutage(400, nvidia)); assert.ok(isOutage(400, viaOpenRouter));
for (const c of [429, 503, 404, 410]) assert.ok(isOutage(c));
assert.ok(!isOutage(400, '{"error":"Thinking level MINIMAL is not supported"}'));
assert.ok(!isOutage(0)); assert.ok(!isOutage(500, 'DEGRADED function'));
console.log('✅ provider-outage'); process.exit(0);
