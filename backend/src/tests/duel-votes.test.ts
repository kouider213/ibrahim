/** 27/12 : votes du duel. Aucune base. npx tsx src/tests/duel-votes.test.ts */
import assert from 'node:assert/strict';
import { duelNums, RESULT_ASK, tally, voteOf, type Duel } from '../marketing/duel-votes.js';
const nums = duelNums([{ type: 'duel', a: ['creta', 'CRETA', '1'], b: ['rduster', 'RENAULT DUSTER', '2'] }, { type: 'duel', a: ['jogger', 'JOGGER', '3'], b: ['berlingo', 'BERLINGO 7 PLACES', '4'] }, { type: 'cta' }]);
assert.equal(nums.length, 4);
const yes: Array<[string, number[]]> = [['2', [2]], ['le 4 !', [4]], ['2️⃣', [2]], ['N°3', [3]], ['1 et 3', [1, 3]], ['2/4', [2, 4]], ['moi je prends le 1', [1]], ['2 direct 🔥', [2]], ['٢', [2]], ['Jogger', [3]], ['le creta', [1]], ['team berlingo 😍', [4]], ['numéro 3', [3]], ['3 sans hésiter', [3]], ['1 3', [1, 3]]];
for (const [t, v] of yes) assert.deepEqual(voteOf(t, nums), v, t);
for (const t of ['2 jours', 'le 2 janvier', 'combien le 2 ?', 'prix', '5', '1 et 2', '12', '24', 'je veux le jogger pour 10 jours', 'le jogger est dispo ?', 'magnifique', '', '👍', '35', 'c\'est combien le 3', 'du 1 au 4'])
  assert.equal(voteOf(t, nums), null, t);
const d: Duel = { id: 'x', title: 't', at: '', nums, votes: { a: [2], b: [2, 3], c: [1], d: [2, 4] } };
const r = tally(d); assert.equal(r.voters, 4); assert.equal(r.rank[0]!.n, 2); assert.equal(r.rank[0]!.v, 3); assert.equal(r.tie, false);
assert.ok(tally({ ...d, votes: { a: [1], b: [2] } }).tie);
assert.ok(RESULT_ASK.test('fais la pub du résultat')); assert.ok(!RESULT_ASK.test('fais une pub duel'));
console.log('✅ duel-votes', yes.length, 'votes reconnus'); process.exit(0);
