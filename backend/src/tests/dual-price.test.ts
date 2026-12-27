// 27/12 : deux prix. npx tsx src/tests/dual-price.test.ts (SITE_LIB = dossier lib du site : vérifie que le site arrondit pareil)
import { believable, convert, goodRate, pickItems } from '../integrations/dual-price.js';
let ko = 0; const eq = (n: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) { ko++; console.log(`KO ${n} : ${JSON.stringify(a)} au lieu de ${JSON.stringify(b)}`); } };
const at = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
eq('60 000 DA', convert(60000, 'DZD', 275), { n: 220, cur: 'EUR' }); eq('2 450 000 DA', convert(2450000, 'DZD', 275), { n: 8910, cur: 'EUR' }); eq('29 €', convert(29, 'EUR', 275), { n: 8000, cur: 'DZD' }); eq('18 500 €', convert(18500, 'EUR', 275), { n: 5090000, cur: 'DZD' });
eq('petit', convert(500, 'DZD', 275), { n: 1.8, cur: 'EUR' }); eq('sans monnaie = dinars', convert(5000, null, 275), { n: 18, cur: 'EUR' });
for (const x of [null, undefined, 0, -5, 'abc', NaN]) eq(`pas de prix ${x}`, convert(x, 'EUR', 275), null); eq('pas de taux', convert(10, 'EUR', 0), null);
for (let v = 7; v < 9e7; v = Math.ceil(v * 1.31)) for (const c of ['EUR', 'DZD']) { const r = convert(v, c, 275.33)!, real = c === 'EUR' ? v * 275.33 : v / 275.33; if (real > 1 && Math.abs(r.n / real - 1) > 0.055) { ko++; console.log('KO arrondi trop large', v, c, r); } }
eq('taux frais', goodRate({ eur: 275, at: at(3) }), 275); eq('taux vieux', goodRate({ eur: 275, at: at(11) }), null); eq('taux fou', goodRate({ eur: 27, at: at(0) }), null); eq('rien', goodRate(null), null);
eq('taux banque refusé', believable(151, { eur: 275, at: at(1) }), false); eq('hausse normale', believable(281, { eur: 275, at: at(1) }), true); eq('premier', believable(275, null), true); eq('faux', believable(2753, null), false);
const L = ['Clio 5 Essence', 'Clio 4', 'Peugeot 208', 'Renault Clio 4 (2019)', 'Villa avec piscine — Bir El Djir'].map(name => ({ name })), n = (q: string) => pickItems(L, q).map(x => x.name);
eq('clio 5', n('la Clio 5'), ['Clio 5 Essence']); eq('clio 4 exact', n('clio 4'), ['Clio 4']); eq('208', n('la 208'), ['Peugeot 208']); eq('villa', n('la villa'), ['Villa avec piscine — Bir El Djir']); eq('clio = plusieurs', n('clio').length, 3); eq('vide', n('la voiture'), []);
void (async () => {
if (process.env['SITE_LIB']) { const S = await import(`${process.env['SITE_LIB']}/priceBoth.js`); const f = S.convert ?? S.default.convert; for (let v = 3; v < 9e7; v = Math.ceil(v * 1.17)) for (const c of ['EUR', 'DZD']) eq(`site ${v} ${c}`, f(v, c, 275.33), convert(v, c, 275.33)); console.log('site comparé'); }
console.log(ko ? `❌ ${ko} KO` : '✅ deux prix : tout passe'); process.exit(ko ? 1 : 0);
})();
