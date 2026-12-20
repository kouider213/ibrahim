// Test : une séance envoyée 2 fois (réponse perdue, ou 2 envois en même temps) n'est écrite qu'une fois. Clé de test jetable.
import { once, sidOf } from '../integrations/once.js';
import { kvDel } from '../integrations/app-store.js';
const key = `test:${Date.now()}`; let n = 0, bad = 0;
const ok = (l: string, c: boolean) => { if (!c) bad++; console.log(c ? '✅' : '❌', l); };
const fn = async () => { n++; await new Promise(r => setTimeout(r, 200)); return { prs: ['x'], n }; };
void (async () => {
const [a, b] = await Promise.all([once(key, fn, 60), once(key, fn, 60)]);
ok('2 envois en même temps : 1 écriture', n === 1 && !a.dup && b.dup && b.r.n === 1);
const c = await once(key, fn, 60); ok('renvoi plus tard : même réponse', n === 1 && c.dup && c.r.prs[0] === 'x');
let k = 0; const bang = async () => { if (!k++) throw new Error('boum'); return { v: 1 }; };
await once(`${key}b`, bang, 60).catch(() => {}); const d = await once(`${key}b`, bang, 60); ok('échec puis réessai : écrit', !d.dup && d.r.v === 1);
ok('numéro vérifié', sidOf('1766250000000') === '1766250000000' && sidOf('a b') === null && sidOf(5) === null);
await kvDel(`once:${key}`); await kvDel(`once:${key}b`);
console.log(bad ? `❌ ${bad}` : '✅ tout passe'); process.exit(bad ? 1 : 0);
})();
