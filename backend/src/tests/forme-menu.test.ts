import assert from 'node:assert/strict';
import { ING, DISHES, macros, buildMenu, refit, shopping, parseMenu, type BuildCtx } from '../integrations/forme-menu.js';
for (const d of DISHES) { for (const k of Object.keys(d.i)) assert.ok(ING[k], `${d.id} : ${k}`); assert.ok(d.how.length && d.s.length); const m = macros(d); assert.ok(m.kcal > 100 && m.kcal < 800, `${d.id} ${m.kcal}`); if (!d.s.includes('collation')) assert.ok(m.p >= 24, `${d.id} protéines ${m.p}`); }
const all = JSON.stringify([ING, DISHES]).toLowerCase();
assert.ok(!/porc|jambon|lardon|bacon|vin |bière|alcool|gélatine|—/.test(all), 'halal');
for (const i of Object.values(ING)) if (/poulet|dinde|bœuf|agneau|foie|merguez/i.test(i.n)) assert.ok(/halal/.test(i.n) && i.r === 'Boucherie halal', i.n);
const base: BuildCtx = { start: '2030-01-07', kcal: 1800, protein: 145, prefs: { people: 5, no: ['kebda'], love: ['sardines'] }, light: ['2030-01-12', '2030-01-13'], habits: { oeuf: 20, poulet: 10 } };
for (let salt = 0; salt < 60; salt++) {
  const m = buildMenu({ ...base, salt });
  assert.equal(m.days.length, 7);
  let kc = 0, pr = 0;
  for (const [n, d] of m.days.entries()) {
    assert.deepEqual(d.meals.map(x => x.slot), ['matin', 'midi', 'collation', 'soir']);
    assert.equal(new Set(d.meals.map(x => x.id)).size, 4, 'pas deux fois le même plat dans la journée');
    assert.ok(!d.meals.some(x => x.id === 'kebda'), 'plat refusé jamais proposé');
    if (n) assert.notEqual(d.meals[3]!.id, m.days[n - 1]!.meals[3]!.id);
    const t = d.meals.map(x => macros(DISHES.find(y => y.id === x.id)!, x.x)); const k = t.reduce((a, x) => a + x.kcal, 0);
    if (d.light) assert.ok(k <= 1950 && d.meals.every(x => x.x <= 1)); else assert.ok(Math.abs(k - 1800) < 150, `${k}`);
    kc += k; pr += t.reduce((a, x) => a + x.p, 0);
  }
  assert.ok(pr / 7 > 120, `protéines ${pr / 7}`);
}
const ram = buildMenu({ ...base, ramadan: ['2030-01-08'] });
assert.deepEqual(ram.days[1]!.meals.map(x => x.slot), ['soir', 'collation', 'matin']);
const m = buildMenu(base), l1 = shopping(m, 1), l5 = shopping(m, 5);
const kg = (l: typeof l1) => l.length; assert.ok(kg(l1) === kg(l5) && l5.some((x, i) => x.qty !== l1[i]!.qty), 'plus de monde = plus de quantité');
assert.ok(shopping(m, 5, '2030-01-13').length < l5.length, 'jours passés retirés');
const g = buildMenu({ ...base, kcal: 2250 }), x0 = g.days[0]!.meals[3]!.x, id0 = g.days[0]!.meals[3]!.id;
assert.ok(!refit(g, 2200, 145, base.start) && refit(g, 1750, 145, base.start) && g.days[0]!.meals[3]!.x < x0 && g.days[0]!.meals[3]!.id === id0, 'portions suivent l objectif');
const T = '2030-01-07';   // lundi
assert.deepEqual(parseMenu('Donne moi mon menu de la semaine', T), { k: 'semaine' });
assert.deepEqual(parseMenu('ma liste de courses', T), { k: 'courses' });
assert.deepEqual(parseMenu('On mange quoi ce soir ?', T), { k: 'jour', date: T, slot: 'soir' });
assert.deepEqual(parseMenu('change le repas de demain soir', T), { k: 'swap', date: '2030-01-08', slot: 'soir' });
assert.deepEqual(parseMenu('j\'aime pas le repas de jeudi soir', T), { k: 'refuse', date: '2030-01-10', slot: 'soir' });
for (const no of ['ajoute du lait à la liste de courses', 'j\'ai mangé des œufs ce soir', 'le menu du restaurant ce soir', 'j\'ai pris 60 pour les courses', 'rappelle moi de manger ce soir', 'je peux manger une pizza ce soir ?', 'tu fais quoi demain', 'mets le menu du site en arabe']) assert.equal(parseMenu(no, T), null, no);
console.log('✅ menus et liste de courses');
process.exit(0);
