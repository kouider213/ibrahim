// 21/12 : les pubs suivent les conditions en vigueur (npx tsx --env-file ../.env src/tests/pub-cond.test.ts)
import assert from 'node:assert/strict';
import { ORIGIN } from '../integrations/agencies-core.js';
import { falseClaims, pubFoot, trueAdvantages } from '../marketing/pub-cond.js';
import { cleanScript } from '../marketing/pub-mg.js';
const PUB = 'Zéro caution à l\'aéroport d\'Oran. Kilométrage illimité, assurance incluse. #sanscautionoran 35 ans minimum';
assert.deepEqual(falseClaims(PUB, ORIGIN, [35]), []);
assert.equal(pubFoot(ORIGIN), "Sans caution · Km illimité · Aéroport d'Oran");
const N = { ...ORIGIN, deposit: 300, km_day: 200, insurance: 'none' as const };
assert.deepEqual(falseClaims(PUB, N, [25]), ['« sans caution »', '« kilométrage illimité »', '« assurance incluse »', '« 35 ans »']);
for (const x of ['SANS CAUTION', 'aucune caution', '0 € de caution', 'zéro dépôt', '#locationsanscaution']) assert.equal(falseClaims(x, N, [35]).length, 1, x);
assert.deepEqual(falseClaims('Une caution est demandée. 200 km par jour.', N, [35]), []);
assert.deepEqual(trueAdvantages(N), ["Aéroport d'Oran"]);
const s = cleanScript({ title: 'x', scenes: [{ k: 'a', type: 'hook', say: 'Tu atterris à Oran bientôt ?' }] as never }, N);
assert.deepEqual(falseClaims(JSON.stringify(s), N, [35]), []);
assert.match(JSON.stringify(cleanScript({ title: 'x', scenes: [{ k: 'a', type: 'hook', say: 'Tu atterris à Oran ?' }] as never })), /Sans caution/);
console.log('✅ pub-cond'); process.exit(0);
