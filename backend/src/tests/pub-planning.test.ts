// 27/12 : 1 pub par jour, jamais deux fois la même (npx tsx --env-file ../.env src/tests/pub-planning.test.ts)
import assert from 'node:assert/strict';
import { bestPostSlots, canRetry, findOnTiktok, firstFreeDay, swapSlots, dayTaken, SURE_FAIL, type PubSlot } from '../marketing/tiktok-pub.js';
import { printSimilarity, SAME_VIDEO } from '../marketing/pub-print.js';
const day = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
// 15 pubs envoyées d'un coup = 15 jours différents, jamais le jeudi (repos)
const T0 = new Date('2026-12-27T17:30:00Z'), days = [...new Set(bestPostSlots(T0, 40, 45, 400).map(x => day(x.at)))], taken = new Set<string>();
for (let i = 0; i < 15; i++) taken.add(firstFreeDay(days, taken, new Set([4])));
assert.equal(taken.size, 15); assert.ok(![...taken].some(d => new Date(d + 'T12:00:00Z').getUTCDay() === 4));
assert.equal(firstFreeDay(days, new Set(days), new Set()), days.at(-1));   // tout pris : jamais ce soir
const l = bestPostSlots(T0, 40, 12, 400);
assert.match(l.find(x => day(x.at) === '2027-01-05')!.label, /^mardi 5\/01/); assert.match(l.find(x => day(x.at) === '2026-12-28')!.label, /^demain/);
// calendrier : échange de dates, jamais 2 le même jour
const D = (n: number, h = 19) => { const d = new Date(Date.now() + n * 86_400_000); d.setUTCHours(h, 30, 0, 0); return d.toISOString(); };
const mk = (id: string, n: number): PubSlot => ({ jobId: id, at: D(n), mode: 'publish', title: id });
const base = [mk('a', 2), mk('b', 3), mk('c', 4)], one = (x: PubSlot[]) => assert.equal(new Set(x.map(s => day(s.at))).size, x.length);
const sw = swapSlots(base, mk('a', 4), D(9)); one(sw.list); assert.equal(sw.list.find(s => s.jobId === 'c')!.at, D(2)); assert.equal(sw.moved!.title, 'c');
const neu = swapSlots(base, mk('z', 3), D(9)); one(neu.list); assert.equal(neu.list.length, 4); assert.equal(neu.list.find(s => s.jobId === 'b')!.at, D(9));
const hour = swapSlots(base, { ...mk('a', 2), at: D(2, 11) }, D(9)); assert.equal(hour.moved, undefined); assert.equal(hour.list.length, 3);
assert.equal(dayTaken(base, 'a', D(2)), undefined); assert.equal(dayTaken(base, 'z', D(2, 11))!.jobId, 'a');
// en ligne ? par la légende, pas une ancienne
const t = Date.parse('2026-12-27T19:30:00Z'), cap = "Tu choisis la voiture, on t'accompagne jusqu'au port. 🚢🔑";
assert.ok(findOnTiktok([{ desc: `${cap} #oran`, create_time: t / 1000 + 40 }], cap, t));
assert.equal(findOnTiktok([{ desc: `${cap} #oran`, create_time: t / 1000 - 90_000 }], cap, t), null);
assert.equal(findOnTiktok([{ desc: 'Autre pub de voiture à Oran', create_time: t / 1000 + 40 }], cap, t), null);
assert.ok(canRetry('❌ Pas publiée sur TikTok : puzzle')); assert.ok(canRetry("❌ Pas publiée sur TikTok : page d'import TikTok introuvable.")); for (const x of ['❌ Pub « x » introuvable, pas publiée.', '❌ Pas publiée sur TikTok : vidéo introuvable (404).']) assert.ok(!canRetry(x)); for (const x of ['⛔ même vidéo', "⚠️ Je n'ai pas publié", '✅ publiée', 'ℹ️ déjà']) assert.ok(!canRetry(x));
assert.ok(SURE_FAIL.test('TikTok déconnecté du PC cloud')); assert.ok(!SURE_FAIL.test('pas de confirmation de TikTok après 2 min')); assert.ok(!SURE_FAIL.test('operation has timed out'));
// mêmes plans mais pas dans le même ordre = deux vidéos différentes ; même vidéo décalée d'une seconde = la même
const h = ['0000000000000000', 'ffffffffffffffff', '00000000ffffffff', 'ffffffff00000000', '0f0f0f0f0f0f0f0f', 'f0f0f0f0f0f0f0f0', '3333333333333333', 'cccccccccccccccc'], P = (x: string[]) => ({ n: x.length, h: x });
assert.equal(printSimilarity(P(h), P(h)), 1); assert.ok(printSimilarity(P(h), P(h.slice(1))) >= SAME_VIDEO); assert.ok(printSimilarity(P(h), P([...h].reverse())) < SAME_VIDEO);
console.log('✅ pub-planning'); process.exit(0);
