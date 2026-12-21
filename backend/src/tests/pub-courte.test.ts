// 21/12 : pubs courtes par défaut (npx tsx --env-file ../.env src/tests/pub-courte.test.ts)
import assert from 'node:assert/strict';
import { shorten, wantsLong, SHORT_WORDS } from '../marketing/pub-mg.js';
import { refusalFact } from '../marketing/tiktok-pub.js';
import { fleetLine } from '../marketing/market-research.js';
const w = (n: number) => Array(n).fill('mot').join(' ');
const mk = (l: Array<[string, number]>) => l.map(([type, n]) => ({ type, say: w(n) }));
// vraie pub du 21/12 (30,4 s) : accroche et appel à réserver gardés, urgence et site partis
const a = shorten(mk([['hook', 11], ['photo', 13], ['check', 14], ['site', 14], ['urg', 15], ['cta', 13]]));
assert.deepEqual(a.map(x => x.type), ['hook', 'photo', 'check', 'cta']);
const ok = mk([['hook', 8], ['strike', 9], ['check', 9], ['cta', 8]]);
assert.equal(SHORT_WORDS, 34); assert.deepEqual(shorten(ok), ok);
assert.equal(refusalFact([]), '');
assert.match(refusalFact([{ id: 'a', title: 'X', reason: 'trop longue', at: new Date().toISOString() }]), /« X » → trop longue/);
assert.equal(refusalFact([{ id: 'a', title: 'X', reason: 'vieux', at: '2020-01-01' }]), '');
assert.ok(!wantsLong('')); assert.ok(!wantsLong('une pub pour la Clio')); assert.ok(!wantsLong('pub de 15 secondes'));
assert.ok(wantsLong('une pub plus longue')); assert.ok(wantsLong('pub de 40 secondes')); assert.ok(wantsLong('', 'vitrine'));
// jamais le prix du propriétaire dans un texte de pub
assert.equal(fleetLine([{ name: 'Voiture A', category: 'berline', resale_price: 99, base_price: 11 } as never]), 'Voiture A (berline, 99 €/jour)');
console.log('✅ pub-courte'); process.exit(0);
