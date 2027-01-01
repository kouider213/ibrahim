/** 01/01/2027 : changement d'année partout. Personne et chiffres inventés. npx tsx --env-file ../.env src/tests/nouvelle-annee.test.ts */
import assert from 'node:assert/strict';
import { parseBut, reussites, voeuxText, yearText } from '../integrations/nouvelle-annee.js';
import { anneeParDefaut, type AnneeFaits } from '../integrations/annee.js';
import { mergeSchool, seasonsBetween } from '../integrations/seasons.js';
import { momentOfYear } from '../marketing/tiktok-pub.js';
import { wavesFrom } from '../api/routes/insights.js';
import { trou } from '../integrations/trou.js';
import { feriesBE } from '../integrations/options-vie.js';
const f: AnneeFaits = { an: 2029, seances: 30, tonnes: 90, sportDepuis: '2029-10-03', progres: [{ name: 'Curl', de: 10, a: 20, unit: 'kg' }], sommeil: 6.5, nuits: 20, pas: 12040, poids: { de: 80, a: 76, d1: '2029-10-01', d2: '2029-12-20' }, famille: 12, meilleur: null, journalDepuis: null, fik: { locations: 5, profit: 100, sansPrix: 0 }, gagne: null, argentDepuis: null };
// message du 1er janvier
const t = voeuxText({ an: 2030, f, malade: false, depart: { date: '2030-06-25', sure: false }, but: null });
assert.match(t, /Bonne année Kouider ! On est en 2030/); assert.match(t, /En 2029, tu as fait ça/); assert.match(t, /4 kg perdus/); assert.match(t, /120 séances/); assert.match(t, /175 jours/); assert.match(t, /mon but 2030/); assert.ok(!/undefined|NaN|null/.test(t), t);
assert.match(voeuxText({ an: 2030, f, malade: true, depart: null, but: { text: 'ouvrir mon agence', at: '2030-01-01' } }), /te soigner[\s\S]*Ton but 2030 : ouvrir mon agence/);
assert.ok(!/undefined|NaN/.test(voeuxText({ an: 2030, f: null, malade: false, depart: null, but: null })));
assert.ok(!reussites({ ...f, poids: { de: 76, a: 80, d1: '', d2: '' } }).some(x => /kg perdus/.test(x)));   // jamais une prise de poids présentée comme une réussite
// cerveau
assert.match(yearText('2030-01-01', null, f), /on est en 2030 \(jour 1 sur 365\)[\s\S]*« l'année dernière » = 2029[\s\S]*CE QU'IL A FAIT EN 2029/);
assert.match(yearText('2028-12-31', null, null), /jour 366 sur 366/); assert.ok(!/vient de changer/.test(yearText('2030-02-01', null, null)));
// son but
for (const [s, an, x] of [['mon but 2030 : ouvrir une agence à Oran', 2030, 'ouvrir une agence à Oran'], ["Mon objectif pour cette année c'est de perdre 5 kilos.", 2030, 'perdre 5 kilos'], ['en 2030 je veux vivre de mon business', 2030, 'vivre de mon business'], ['mon but de l\'année : être présent pour ma famille', 2030, 'être présent pour ma famille']] as const) assert.deepEqual(parseBut(s, '2030-01-01'), { an, text: x }, s);
for (const s of ['c\'est quoi mon but 2030 ?', 'en 2030 je pars à Oran', 'mon but c\'est quoi', 'le client veut une voiture en 2030', 'mon objectif du mois 1500 €', 'en 2025 je veux dire que j\'étais bien']) assert.equal(parseBut(s, '2030-01-01'), null, s);
assert.equal(anneeParDefaut('2030-01-05'), 2029); assert.equal(anneeParDefaut('2030-02-01'), 2030);
// fêtes, pubs, vagues : toutes les années
for (const y of [2027, 2028, 2029, 2031]) { const s = seasonsBetween(`${y}-01-01`, `${y}-12-31`).map(x => x.name); for (const k of ['Ramadan', 'Aïd el-Fitr', 'Aïd el-Adha']) assert.ok(s.includes(k), `${y} ${k}`); }
assert.match(momentOfYear(new Date('2027-02-15T12:00:00Z')).label, /^Ramadan/); assert.match(momentOfYear(new Date('2028-02-10T12:00:00Z')).label, /^Ramadan/); assert.match(momentOfYear(new Date('2027-01-02T12:00:00Z')).label, /Nouvel an/);
assert.ok(wavesFrom('2028-01-10').filter(w => w.to >= '2028-01-10').length >= 2); assert.equal(new Set(wavesFrom('2028-01-10').map(w => w.id)).size, wavesFrom('2028-01-10').length);
assert.deepEqual(mergeSchool('France', [{ startDate: '2028-02-05', endDate: '2028-02-20' }, { startDate: '2028-02-12', endDate: '2028-02-27' }, { startDate: '2028-05-01', endDate: '2028-05-02' }], '2027-08-31').map(x => [x.start, x.end]), [['2028-02-05', '2028-02-27']]);
assert.deepEqual(feriesBE(2027).map(x => x[0]), ['2027-01-01', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-07-21', '2027-08-15', '2027-11-01', '2027-11-11', '2027-12-25']); assert.equal(feriesBE(2028)[1]![0], '2028-04-17');
// un texte à trou ne part jamais chez un client
for (const s of ['nous avons vérifié : [résultat].', 'Bonjour {{nom}}', 'Ça fera XX €', 'Bonjour [Prénom du client],']) assert.ok(trou(s), s);
for (const s of ['Bonjour, la Clio est à 35 € par jour.', 'Voir [notre site](https://x.fr)', 'selon [1]', 'Taille XXL', 'Merci 🙏']) assert.equal(trou(s), null, s);
console.log('✅ nouvelle-annee'); process.exit(0);
