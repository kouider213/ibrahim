// npx tsx --env-file ../.env src/tests/json-safe.test.ts
import assert from 'node:assert/strict';
import http from 'node:http';
import axios from 'axios';
import { wholeBody, wholeJson, wholeText } from '../integrations/json-safe.js';
void (async () => {
const cut = 'Ce soir 🥣'.slice(0, 9), b = { model: 'x', messages: [{ role: 'user', content: cut }, { role: 'user', content: '👨‍👩‍👦 é عربي' }], n: 1, z: null };
assert.equal(wholeText(cut), 'Ce soir '); const f = wholeBody(b); assert.equal(f.messages[0]!.content, 'Ce soir '); assert.equal(f.messages[1], b.messages[1]); assert.equal(b.messages[0]!.content, cut);
const ok = { a: ['🥣', { b: 'x' }] }; assert.equal(wholeBody(ok), ok); const buf = Buffer.from('a'); assert.equal(wholeBody(buf), buf);
assert.doesNotMatch(JSON.stringify(b, wholeJson), /\\ud[89a-f]/);
const srv = http.createServer((q, r) => { let t = ''; q.on('data', d => t += d); q.on('end', () => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ t })); }); }).listen(0);
await new Promise(r => srv.once('listening', r));
const { data } = await axios.post<{ t: string }>(`http://127.0.0.1:${(srv.address() as { port: number }).port}`, b, { proxy: false });
assert.doesNotMatch(data.t, /\\ud[89a-f]/); assert.match(data.t, /👨‍👩‍👦/); console.log('✅ json-safe'); process.exit(0);
})();
