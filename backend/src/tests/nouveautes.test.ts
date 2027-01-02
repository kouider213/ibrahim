// 02/01/2027 : conditions changées et nouveautés → les pubs suivent (npx tsx --env-file ../.env src/tests/nouveautes.test.ts)
import assert from 'node:assert/strict';
import { changeMessage, diffSnap, newsText, reviewAd, type Snap } from '../marketing/nouveautes.js';
import { ORIGIN } from '../integrations/agencies-core.js';
import { DEFAULT_RULES, ruleText, useRulesForTest } from '../integrations/rental-rules.js';
import { falseClaims } from '../marketing/pub-cond.js';
const C = { ...ORIGIN }, clio = { kind: 'car' as const, id: '1', name: 'Clio 5' }, a: Snap = { items: [clio], seen: ['car:1', 'car:9'], cond: C, age: 35 };
assert.deepEqual(diffSnap(a, a), { fresh: [], gone: [], cond: [] });
const b: Snap = { items: [clio, { kind: 'car', id: '9', name: 'Duster' }, { kind: 'pack', id: '2', name: 'Pack Aïd' }, { kind: 'city', id: 'alger', name: 'Alger' }], seen: [], cond: { ...C, deposit: 200, min_days: 3 }, age: 30 };
const d = diffSnap(a, b);
assert.deepEqual(d.fresh.map(x => x.name), ['Pack Aïd', 'Alger']);   // Duster déjà connu = remis en ligne, pas nouveau
assert.deepEqual(d.cond, ['âge minimum : 35 → 30 ans', 'caution : aucune → 200 €', 'durée minimum : 4 → 3 jours']);
assert.deepEqual(diffSnap(b, { ...b, items: [clio] }).gone.length, 3);
assert.deepEqual(falseClaims('Location dès 35 ans, 4 jours minimum.', C, [35]), []); assert.deepEqual(falseClaims('4 jours minimum', { ...C, min_days: 3 }, [35]), ['« 4 jours minimum »']);
assert.deepEqual(falseClaims('Ramadan dans 10 jours, 14 jours à Oran', { ...C, min_days: 3 }, [35]), []);
// l'âge passe à 30 ans et la durée à 3 jours
useRulesForTest({ ...DEFAULT_RULES, min_age: 30, cond: { min_days: 3 } });
const now = { cond: { ...C, min_days: 3 }, ages: [30], cars: [] }, cap = 'La corniche d\'Oran 🌅\nLocation dès 35 ans, 4 jours minimum.\n#oran';
const r = reviewAd({ title: 'La corniche', caption: cap, said: 'Kilométrage illimité' }, now, ruleText);
assert.equal(r.state, 'caption'); assert.match(r.state === 'caption' ? r.caption : '', /dès 30 ans, 3 jours minimum/);
assert.deepEqual(reviewAd({ title: 'La corniche', caption: cap, said: 'Zéro caution · Dès 35 ans' }, now, ruleText), { state: 'false', why: ['« 35 ans »'] });
useRulesForTest(DEFAULT_RULES); assert.equal(reviewAd({ title: 'La corniche', caption: cap, said: 'Zéro caution · Dès 35 ans' }, { cond: C, ages: [35], cars: [] }, ruleText).state, 'ok');
const t = changeMessage(d, { fixed: ['La corniche'], bad: [{ id: 'x1', title: 'Zéro caution', at: '2027-01-28T19:30:00Z', why: ['« sans caution »'] }], blind: 1 });
assert.match(t, /Alger/); assert.match(t, /jeudi 28 janvier : « Zéro caution »/); assert.doesNotMatch(t, /undefined|NaN/);
assert.equal(newsText([]), ''); assert.match(newsText([{ kind: 'pack', id: '2', name: 'Pack Aïd', at: '2027-01-02T12:00:00Z' }]), /pack « Pack Aïd » depuis le 2 janvier/);
console.log('✅ nouveautes'); process.exit(0);
