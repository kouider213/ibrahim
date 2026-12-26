// Lancer : npx tsx --env-file=../.env src/tests/langues.test.ts
import assert from 'node:assert/strict';
import { COURSE, SCENES } from '../integrations/langues-cours.js';
import { audioCards, cleanUnit, fixUnit, compareSpeech, emptyState, graded, keyOf, nextIn, noteWords, session, streak, toughWords } from '../integrations/langues-core.js';
const D = '2026-03-10';
for (const l of ['es', 'en'] as const) {
  const c = COURSE[l].flatMap(u => u.cards);
  assert.ok(COURSE[l].every(u => u.cards.length === 10), l); assert.ok(c.every(x => x.t && x.fr), l);
  assert.equal(new Set(c.map(x => keyOf(x.t))).size, c.length, `doublon ${l}`);
}
const a = graded(undefined, 'ok', D); assert.deepEqual(a, { b: 0, due: '2026-03-11', n: 1 });
assert.equal(graded(a, 'ok', '2026-03-11').due, '2026-03-13'); assert.equal(graded({ b: 5, due: D, n: 9 }, 'again', D).b, 0); assert.equal(graded({ b: 6, due: D, n: 9 }, 'easy', D).b, 6);
const st = emptyState(); assert.equal(session(COURSE.es, st, D).fresh.length, 8); assert.equal(session(COURSE.es, st, D).due.length, 0);
for (const c of COURSE.es.flatMap(u => u.cards).slice(0, 30)) st.cards[c.id] = { b: 0, due: D, n: 1 };
assert.deepEqual([session(COURSE.es, st, D).due.length, session(COURSE.es, st, D).fresh.length], [25, 0]);   // retard : on révise d'abord
st.days = { [D]: { n: 0, fresh: 0, talk: 0 }, '2026-03-09': { n: 6, fresh: 0, talk: 0 }, '2026-03-08': { n: 0, fresh: 0, talk: 3 }, '2026-03-06': { n: 9, fresh: 0, talk: 0 } };
assert.equal(streak(st.days, D), 2);
assert.equal(compareSpeech('¿Cómo te llamas?', 'como te llamas').score, 100);
assert.deepEqual(compareSpeech('Hablo un poco de español.', 'hablo poco español').words.map(w => w.ok), [true, false, true, false, true]);
assert.equal(compareSpeech("It's up to you.", 'its up to you').score, 100); assert.equal(compareSpeech('Hola', '').score, 0);
assert.equal(compareSpeech("I've been living here for ten years.", 'ive been living here for 10 years').score, 100);
const cards = Array.from({ length: 8 }, (_, i) => ({ t: `Frase número ${'abcdefgh'[i]}`, fr: 'x' }));
assert.equal(cleanUnit({ title: 'T', cards }, 'es', 1, new Set())!.cards.length, 8); assert.equal(cleanUnit({ title: 'T', cards }, 'es', 1, new Set(cards.map(c => keyOf(c.t)))), null); assert.equal(cleanUnit(null, 'es', 1, new Set()), null);
const st2 = emptyState(); st2.mistakes = [1, 2, 3, 4].map(at => ({ at, said: 'x', fix: `Quiero ${'abcd'[at - 1]}.`, fr: 'Je veux', why: '' })); const U = [fixUnit('es', st2.mistakes), ...COURSE.es];
assert.deepEqual(session(U, st2, D).fresh.map(c => c.id).slice(0, 4), ['es-m1', 'es-m2', 'es-m3', 'es-1-1']); assert.equal(session(U, st2, D).fresh.length, 8);
st2.cards['es-1-1'] = { b: 1, due: D, n: 2 }; st2.cards['es-1-2'] = { b: 0, due: D, n: 2 }; assert.deepEqual(session(COURSE.es, st2, D).due.map(c => !!c.ear), [true, false]);
assert.deepEqual(audioCards(COURSE.es, st2, 3).map(c => c.id), ['es-1-2', 'es-1-1', 'es-1-3']);
assert.deepEqual(nextIn(undefined), { again: 1, ok: 1, easy: 2 }); assert.deepEqual(nextIn({ b: 2, due: D, n: 3 }), { again: 1, ok: 8, easy: 16 });
const mots = {}; for (let i = 0; i < 3; i++) noteWords(mots, [{ w: '¿Puedes', ok: false }, { w: 'repetir?', ok: true }, { w: 'yo', ok: false }]);
assert.deepEqual(toughWords(mots, COURSE.es).map(x => [x.w, x.ko, x.card.t.includes('puedes')]), [['puedes', 3, true]]);   // « yo » trop court, « repetir » reconnu
assert.equal(new Set(SCENES.map(x => x.id)).size, SCENES.length); assert.ok(SCENES.every(x => x.goals.length === 3));
console.log('✅ langues'); process.exit(0);
