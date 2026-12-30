import assert from 'node:assert/strict';
import { cleanPer100, foodKey, microsOf, monthPart, realBurn, type Per100 } from '../integrations/food-pro.js';
import { missingPrices, mealGaps } from '../integrations/data-match.js';
import type { FoodDay, MealLog } from '../integrations/forme-food.js';
const p100: Per100 = { fi: 4, su: 60, sa: 10, se: 1, ca: 50, fe: 1, mg: 20, k: 100, vc: 0 };
assert.equal(foodKey('Pain de mie (2 tranches)'), foodKey('pain de mie')); assert.equal(foodKey('ESN Flexpresso caramel (30 g)'), 'esn flexpresso caramel');
assert.equal(microsOf({ name: 'x', grams: 100, kcal: 100, p: 1, c: 10, f: 2 }, p100)!.su, 10.5); assert.equal(microsOf({ name: 'x', grams: 1, kcal: 1, p: 0, c: 0, f: 0 }, undefined), null);   // jamais plus de sucres que de glucides
assert.equal(cleanPer100({ ...p100, se: 90 }), null); assert.equal(cleanPer100({ fi: 1 }), null); assert.ok(cleanPer100(p100));
const D = (i: number) => new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString().slice(0, 10);
// mange 1500, perd 0,7 kg par semaine (770 kcal par jour) → brûle 2270
const w = [0, 7, 14, 21].map(i => ({ date: D(i), kg: 80 - i * 0.1 })), days = Array.from({ length: 28 }, (_, i) => ({ date: D(i), eaten: 1500, ok: true }));
assert.equal(realBurn(w, days)!.kcal, 2270); assert.equal(realBurn(w, days)!.kgWeek, -0.7); assert.equal(realBurn(w.slice(0, 3), days), null); assert.equal(realBurn(w, days.map((d, i) => ({ ...d, ok: i % 3 === 0 }))), null);
const fd: FoodDay[] = Array.from({ length: 28 }, (_, i) => ({ date: D(i), eaten: i === 3 ? 200 : 1500, p: 80, proteinGoal: 150, burn: 2300, real: 800, goal: 500, mode: 'deficit', measured: true, meals: 2, today: false, ...(i === 3 ? { incomplete: true } : {}) }));
const ml = (i: number, time: string, kcal: number): MealLog => ({ id: `${i}${time}`, at: i, date: D(i), time, slot: time > '18' ? 'soir' : 'matin', title: 't', items: [{ name: 'Pain (1 tranche)', grams: 100, kcal, p: 30, c: 50, f: 5 }], kcal, p: 30, c: 50, f: 5, confidence: 'moyenne', src: 'texte' });
const m = monthPart(fd, fd.flatMap((_, i) => [ml(i, '09:00', 500), ml(i, '20:00', 1000)]), w, { pain: p100 });
assert.equal(m.month!.logged, 27); assert.equal(m.month!.missing, 1); assert.equal(m.month!.eaten, 1500); assert.equal(m.top[0]!.n, 54); assert.equal(m.top[0]!.share, 100); assert.equal(m.slots.length, 2);
assert.ok(m.notes.some(n => /même chose/.test(n)) && m.notes.some(n => /Protéines/.test(n)) && m.notes.some(n => /après 18 h/.test(n))); assert.equal(m.habits[0]!.value, '9 h 00'); assert.equal(m.micros.length, 9);
assert.equal(monthPart([], [], [], {}).month, null); assert.equal(monthPart([], [], [], {}).notes.length, 0);
assert.deepEqual(missingPrices([25, 45, 60], '<b>25 €/jour</b> 45<!-- --> €/jour'), [60]); assert.deepEqual(missingPrices([25], 'page vide'), []);
assert.deepEqual(mealGaps([{ title: 'a', kcal: 100, items: [{ kcal: 60 }, { kcal: 40 }] }, { title: 'b', kcal: 100, items: [{ kcal: 60 }] }]), ['b']);
console.log('✅ food-pro'); process.exit(0);
