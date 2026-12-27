// 27/12 : un seul message le dimanche soir (npx tsx --env-file ../.env src/tests/sunday.test.ts)
import assert from 'node:assert/strict';
import { holdForSunday, isWeekly, sundayOk, numbersOf, composeSunday, plainSunday, weekDetailAsk, weekSayAsk } from '../notifications/sunday.js';
import { phantomGuard } from '../conversation/response-guard.js';
const sun = Date.parse('2026-12-27T18:00:00Z'), late = Date.parse('2026-12-27T20:14:30Z'), mon = Date.parse('2026-12-28T18:00:00Z');
for (const t of ['🧭 REVUE DE VIE — semaine du lun.', '🧭 GPS de vie\n• x', '📊 TA SEMAINE SNUS', '🧠 TA SEMAINE DANS LA TÊTE (', '🦊 La semaine de X', '🕊️ Bilan LIBERTÉ de la semaine — jour 1', '⚠️ En retard sur ton objectif', '😴 Bilan sommeil de la semaine', '⏳ Banque du temps (7 jours)', '🗓️ MA SEMAINE+ — bilan', '🤵 Ce que j\'ai fait pour toi cette semaine', '🎬 RÉUNION DE TON ÉQUIPE TIKTOK']) { assert.ok(holdForSunday(t, sun), t); assert.ok(!holdForSunday(t, mon)); assert.ok(!holdForSunday(t, late)); }
for (const t of ['📲 WhatsApp — nouveau client', '🚨 PROBLÈME', '💳 À payer', '🎬 Ta pub est prête', '✅ « Du port » est publiée sur ton TikTok', '🏠 Bien rentré !', '🔥 Belle affaire : Clio', '1. ✅ Pris', '🚗 Sortie de ton lundi ?']) assert.ok(!isWeekly(t), t);
assert.deepEqual(numbersOf('12 345 pas, 1.5 kg, 1,5 kg, 05h00'), ['12345', '1.5', '1.5', '5', '0']);
const src = 'Sport : 2 séances, note moyenne 60 sur 100. 12 345 pas mercredi. Maison : 10.6 heures. Liberté : 5 jours sur 7 dans ton plan.';
const good = `Semaine calme, et c'est normal. ${'Tu as quand même bien tenu et tu as été présent à la maison. '.repeat(3)}Ta note est à 60 sur 100, avec 11 heures à la maison.`;
assert.ok(sundayOk(good, src)); assert.ok(!sundayOk(good.replace('60', '72'), src)); assert.ok(!sundayOk(`${good} N'hésite pas.`, src)); assert.ok(!sundayOk('court', src));
const items = [{ at: 2, text: '📊 TA SEMAINE SNUS\nRien vendu cette semaine.' }, { at: 1, text: `🧭 REVUE DE VIE — semaine\n${src}` }, { at: 3, text: '🕊️ Bilan LIBERTÉ de la semaine\nlun. ✅\nmar. ✅' }];
(async () => {
let seen = ''; const a = await composeSunday(items, async s => { seen = s; return good; });
assert.ok(!/LIBERT|Liberté/.test(seen)); assert.match(seen, /Maison : 10/); assert.ok(a.includes(good)); assert.match(a, /2 jours dans ton plan/); assert.match(a, /1 à 3 choses/);
const b = await composeSunday(items, async () => { throw new Error('saturé'); }); assert.match(b, /REVUE DE VIE/); assert.match(b, /Rien vendu/);   // IA en panne : le message part quand même
assert.ok(plainSunday(Array(40).fill({ at: 1, text: `📊 Bilan sport\n${'x'.repeat(200)}` })).length < 3500);
for (const t of ['détaille ma semaine', 'Détaille moi ma semaine', 'montre-moi le détail de ma semaine']) assert.ok(weekDetailAsk(t), t);
for (const t of ['montre ma semaine de sport', 'ma semaine', 'détaille la facture']) assert.ok(!weekDetailAsk(t), t);
for (const t of ['Résume moi la semaine', 'résume ma semaine', 'Tu trouve que ma semaine était comment ?', 'c\'était comment ma semaine ?', 'Fais moi le bilan de ma semaine', 'bilan de la semaine']) assert.ok(weekSayAsk(t), t);
for (const t of ['ma semaine', 'cette semaine', 'mauvaise semaine, adapte la semaine prochaine', 'résume la semaine de Karim', 'comment sera ma semaine prochaine', 'fais le planning de la semaine', 'qui arrive cette semaine']) assert.ok(!weekSayAsk(t), t);
const ko = [{ name: 'iphone', success: true, result: '❌ Réservé à toi en direct.' }] as never[], oui = [{ name: 'iphone', success: true, result: '✅ Alarme 06:00' }] as never[];
assert.match(phantomGuard("C'est noté, je t'ai programmé 3 alarmes à partir de 06:00.", ko, 'mets un réveil à 6h', 't'), /pas marché/);
assert.ok(!/pas marché, rien/.test(phantomGuard("C'est noté, je t'ai programmé 3 alarmes à partir de 06:00.", oui, 'mets un réveil à 6h', 't')));
assert.match(phantomGuard("Je n'ai pas réussi à mettre le réveil.", ko, 'mets un réveil à 6h', 't'), /pas réussi/);
console.log('✅ sunday'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
