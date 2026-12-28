import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fiveTags, findOnTiktok, pubCaption } from '../marketing/tiktok-pub.js';
import * as A from '../marketing/import-ads.js';
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const engine = readFileSync('../pubmg/engine.html', 'utf8');
for (const { id, script: s } of A.IMPORT_ADS) {
  assert.equal(s.scenes.at(-1)!.type, 'cta', id); assert.match(s.scenes.at(-1)!.say, /fik conciergerie point com\.$/);
  assert.equal(new Set(s.scenes.map(x => x.k)).size, s.scenes.length, id);
  assert.ok(s.scenes.reduce((n, x) => n + x.say.split(/\s+/).length, 0) <= 52, `${id} trop longue`);
  for (const x of s.scenes) {
    assert.ok(engine.includes(`sc.type === '${x.type}'`), `${id} ${x.type}`);
    const cues = [...((x['cues'] as string[]) ?? []), ...((x['rows'] as unknown[][]) ?? []).map(r => String(r[1])), ...((x['shots'] as string[][]) ?? []).slice(1).map(q => q[0]!), ...(x['stamp'] ? [(x['stamp'] as string[])[1]!] : [])];
    for (const c of cues) assert.ok(x.say.split(/\s+/).some(w => norm(w).includes(norm(c))), `${id}/${x.k} : repère « ${c} » pas dit`);
    for (const q of (x['seq'] as string[][]) ?? []) { assert.ok(x.say.split(/\s+/).some(w => norm(w).includes(q[0]!)), `${id} ${q[0]}`); assert.ok(existsSync(`../pubmg/cars/${q[1]}.jpg`), q[1]); }
    if (id.startsWith('import-') && !A.BUSINESS_IDS.includes(id)) assert.ok(x.type !== 'cars' && !('bg' in x) && !('car' in x) && !('cars' in x), `${id} : voiture de la flotte`);
  }
  if (A.BUSINESS_IDS.includes(id)) { assert.match(s.scenes.map(x => x.say).join(' '), /importe/i, id); assert.doesNotMatch(JSON.stringify(s), /soci[ée]t[ée]|location|flotte|on en parle/i, id); }   // 27/12 : elles PROPOSENT d'importer un véhicule, sans promettre un parc
  const txt = JSON.stringify(s); assert.doesNotMatch(txt, /€|euros?\b|dinars?|\bDA\b|\+?\d{8,}|disponible|belgi|bruxelles|garanti|[ée]lectrique|hybride rechargeable|diesel|\bchin|geely|chery/i, id);
}
// 28/12 : descriptions — 5 hashtags max, mots recherchés d'abord, débuts tous différents (reconnaissance d'une pub en ligne)
const caps = A.IMPORT_ADS.map(a => pubCaption({ caption: `${a.script.caption}\n\n${a.script.hashtags.join(' ')}` }));
for (const [i, c] of caps.entries()) {
  assert.equal((c.match(/#[\p{L}\p{N}_]+/gu) ?? []).length, 5, A.IMPORT_IDS[i]); assert.match(c.split('\n')[0]!, /alg[ée]rie|oran/i); assert.match(c, /#fikconciergerie\n\n📲/);
  assert.deepEqual(caps.filter(o => findOnTiktok([{ desc: o, create_time: 1000 }], c, 1000_000)), [c], `${A.IMPORT_IDS[i]} confondue`);
}
assert.equal(fiveTags('a #b #c #d #é #f #g\n#h fin'), 'a #b #c #d #é #f\n fin');
const c0: A.Campaign = { on: true, start: '2026-12-27', auto: false, done: [] };
assert.equal(A.dueAd(null, 'x'), null); assert.equal(A.dueAd({ ...c0, on: false }, 'x'), null); assert.equal(A.dueAd(c0, '2026-12-27'), 'import-reve');
let c = A.advance(c0, '2026-12-27'); assert.equal(A.dueAd(c, '2026-12-27'), null); assert.equal(A.dueAd(c, '2026-12-28'), 'import-test');
for (let i = 1; i < A.IMPORT_IDS.length; i++) c = A.advance(c, `d${i}`); assert.equal(c.on, false); assert.equal(c.done.length, A.IMPORT_IDS.length); assert.equal(A.dueAd(c, 'z'), null);
const w = (t: string) => A.campAsk(t); assert.deepEqual([w('lance la campagne importation'), w('arrete la campagne'), w('publie la campagne toute seule'), w('demande-moi avant chaque pub de la campagne'), w('ou en est la campagne'), w('publie la campagne'), w('lance une campagne whatsapp')], ['lance', 'stop', 'auto', 'manuel', 'etat', null, null]);
// une pub reçue avec sa musique n'est pas refabriquée, et l'ordre continue
const got = A.advance(c0, 'a', 'import-test'); assert.equal(A.nextAd(got), 'import-reve'); assert.equal(A.nextAd(A.advance(got, 'b')), 'import-business'); assert.equal(A.advance(got, 'b', 'import-test').done.length, 1);
console.log('✅ pubs importation + campagne'); process.exit(0);
