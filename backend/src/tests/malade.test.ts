/** 29/12 : mode malade, journal de maladie, reprise après un arrêt. npx tsx src/tests/malade.test.ts (mémoire simulée, rien n'est écrit) */
import assert from 'node:assert/strict';
import { comebackOn, comebackText, rampDates, rampFor } from '../integrations/forme-comeback.js';
import { illAdvice, illOn } from '../integrations/sport-coach.js';
import { missionOf } from '../integrations/liberte.js';
import { sickAsk } from '../integrations/fr-commands.js';

const none = () => false, flu = (d: string) => d >= '2026-03-08' && d <= '2026-03-14';
// rampe : charges qui montent, jamais plus de 95 % avant la fin, plus long arrêt = départ plus bas
for (const [g, s] of [[3, true], [7, true], [17, true], [30, false], [50, true], [12, false], [20, false]] as Array<[number, boolean]>) { const r = rampFor(g, s); assert.ok(r.length, `${g}`); r.forEach((x, i) => { assert.ok(x.kg <= .95 && x.sets <= 1); if (i) assert.ok(x.kg > r[i - 1]!.kg && x.rir <= r[i - 1]!.rir); }); }
assert.deepEqual(rampFor(5, false), []); assert.deepEqual(rampFor(10, false), []); assert.ok(rampFor(17, true)[0]!.kg < rampFor(20, false)[0]!.kg);
// 17 jours d'arrêt dont une grippe : 4 séances, puis plus rien
const done = ['2026-02-26', '2026-03-01'], plan = ['2026-03-18', '2026-03-19', '2026-03-21', '2026-03-25', '2026-03-26'];
const at = (d: string) => comebackOn(d, done, plan, flu);
assert.deepEqual(plan.map(d => at(d)?.n ?? 0), [1, 2, 3, 4, 0]); assert.equal(at('2026-03-18')!.gap, 17); assert.ok(at('2026-03-18')!.sick);
assert.match(comebackText(at('2026-03-18')!), /REPRISE 1\/4.*17 jours et une maladie.*70 %.*Échauffement/s); assert.doesNotMatch(comebackText(at('2026-03-21')!), /Échauffement|fièvre/);
// séance ratée = la marche ne bouge pas ; nouvel arrêt = la rampe recommence
assert.equal(comebackOn('2026-03-21', [...done, '2026-03-18'], [], flu)!.n, 2); assert.equal(comebackOn('2026-04-10', [...done, '2026-03-18'], [], flu)!.n, 1);
assert.equal(comebackOn('2026-03-05', ['2026-02-26', '2026-03-01', '2026-03-03'], [], none), null); assert.equal(comebackOn('2026-03-05', [], [], none), null);
assert.deepEqual([...rampDates([...done, '2026-03-18', '2026-03-19', '2026-03-21', '2026-03-25', '2026-03-27'], flu)], plan.slice(0, 4));
// interrupteur : sans limite de jours, et les jours passés restent des jours de maladie dans les bilans
assert.ok(illOn({ skips: {}, ill: { since: '2026-03-01' } }, '2026-04-20')); assert.ok(!illOn({ skips: {}, ill: { since: '2026-03-05' } }, '2026-03-04'));
const after = { skips: { '2026-03-10': 'malade' }, wellAt: '2026-03-15', sickPast: [{ since: '2026-03-08', until: '2026-03-14' }] };
assert.ok(illOn(after, '2026-03-12')); assert.ok(!illOn(after, '2026-03-15'));
// conseils
const N = Date.parse('2026-03-12T18:00:00Z'), e = (h: number, temp?: number, feel?: number) => ({ at: new Date(N - h * 3_600_000).toISOString(), ...(temp ? { temp } : {}), ...(feel ? { feel } : {}) });
assert.match(illAdvice([e(1, 40.2)], 1, N).text, /médecin maintenant/); assert.match(illAdvice([e(50, 38.4), e(26, 38.6), e(1, 38.2)], 3, N).text, /3 jours/); assert.match(illAdvice([e(1, 38.3)], 1, N).text, /salle attendra/);
assert.equal(illAdvice([e(30, undefined, 2), e(1, 36.8, 4)], 4, N).tone, 'good'); assert.equal(illAdvice([], 2, N).tone, 'ok'); assert.equal(illAdvice([], 12, N).tone, 'warn');
// ses phrases
for (const t of ['je suis malade', 'Active le mode malade', 'salam je suis encore malade', 'j\'ai la grippe', 'mets le mode malade', 'je suis tombé malade']) assert.equal(sickAsk(t), 'on', t);
for (const t of ['désactive le mode malade', 'je suis guéri', 'c\'est bon je suis guéri', 'je suis plus malade', 'enlève le mode malade']) assert.equal(sickAsk(t), 'off', t);
assert.equal(sickAsk('je vais mieux'), 'better'); assert.deepEqual(sickAsk('j\'ai 38,5 de fièvre'), { temp: 38.5 }); assert.deepEqual(sickAsk('température 37.2'), { temp: 37.2 });
for (const t of ['mon fils est malade', 'je suis malade de rire', 'annule ma séance je suis malade', 'je suis malade ?', 'si je suis malade tu fais quoi', 'j\'ai 38 ans', 'le client est malade', 'je suis à 37 km', 'je suis guéri ?', 'ma femme va mieux']) assert.equal(sickAsk(t), null, t);
// 29/12 : la mission du jour ne demande jamais d'effort quand on est malade
for (let d = 1; d <= 28; d++) assert.doesNotMatch(missionOf({ start: '2026-03-01' }, `2026-03-${String(d).padStart(2, '0')}`, true), /sport|eau froide|marche|dehors|sortie/);
console.log('✅ malade'); process.exit(0);
