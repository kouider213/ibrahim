/** 19/12 : un appareil connecté n'est plus bloqué par les autres ; une erreur réseau n'écrit jamais de clé dans les journaux. Aucun réseau. */
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import axios from 'axios';
import type { Request, Response } from 'express';
import { makeRateLimiter } from '../utils/rate-limit.js';
import '../utils/quiet-axios.js';
async function main() {
  const lim = makeRateLimiter(10, 60_000, r => (r.headers['x-who'] as string) ?? null);
  const hit = (ip: string, who?: string) => { let ok = false, code = 0; const res = { setHeader() {}, status(c: number) { code = c; return this; }, json() {} }; lim({ headers: { 'x-forwarded-for': ip, ...(who ? { 'x-who': who } : {}) } } as unknown as Request, res as unknown as Response, () => { ok = true; }); return ok || code; };
  for (let i = 0; i < 10; i++) assert.equal(hit('1.1.1.1'), true);
  assert.equal(hit('1.1.1.1'), 429, 'inconnu : même limite qu\'avant');
  for (let i = 0; i < 50; i++) assert.equal(hit('1.1.1.1', 'kouider'), true, 'connecté, même adresse : pas bloqué par l\'inconnu');
  assert.equal(hit('1.1.1.1', 'kouider'), 429, 'connecté : une limite quand même'); assert.equal(hit('1.1.1.1', 'karim'), true); assert.equal(hit('2.2.2.2'), true);
  const err = await axios.post('http://127.0.0.1:9/chemin-prive?key=CLE_PRIVEE', 'assertion=JETON_PRIVE', { headers: { Authorization: 'Bearer JETON_PRIVE' } }).then(() => null, e => e);
  for (const t of [inspect(err), inspect({ err }, { depth: 5 })]) { assert.doesNotMatch(t, /PRIVE|chemin-prive/); assert.match(t, /AxiosError/); assert.match(t, /127\.0\.0\.1:9/); }
  console.log('✅ limite par appareil et journaux sans clé'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
