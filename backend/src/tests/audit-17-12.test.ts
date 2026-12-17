/** Corrections du 17/12 (audit FORME + Dzaryx). Aucune donnée réelle, rien d'envoyé. Run: npx tsx src/tests/audit-17-12.test.ts */
import assert from 'assert';
import { missIsBonus, isIncompleteDay } from '../integrations/session-target.js';
import { routeOf } from '../notifications/digest.js';
let ok = 0, ko = 0;
const t = (n: string, f: () => unknown) => { try { f(); ok++; console.log('✅', n); } catch (e) { ko++; console.log('❌', n, (e as Error).message); } };
t('5 créneaux, 1re pas faite → il en reste 4 : bonus', () => assert.equal(missIsBonus(0, 4), true));
t('2 faites, 0 créneau restant → pas faite', () => assert.equal(missIsBonus(2, 0), false));
t('3 faites, vendredi sauté → bonus', () => assert.equal(missIsBonus(3, 0), true));
t('1 faite, 1 restant → compte', () => assert.equal(missIsBonus(1, 1), false));
t('536 kcal notées = il manque un repas', () => assert.equal(isIncompleteDay(536, 2), true));
t('rien noté = pas la même chose', () => assert.equal(isIncompleteDay(0, 0), false));
t('1 200 kcal = journée normale', () => assert.equal(isIncompleteDay(1200, 3), false));
for (const m of ['📦 C\'est le moment de recommander (un modèle…', '📡 Radar : 5 offre(s)', '🚗 Voiture à pousser aujourd\'hui : Clio', '🚘 Bonnes affaires trouvées :', '📈 Opportunité — Contrats', '🌐 Site fikconciergerie.com — aujourd\'hui', '🗳️ Tes votes du jour', '🔮 Demain (jeudi 17/12)', '🌙 Ton plan pour demain'])
  t(`rangé : ${m.slice(0, 34)}`, () => assert.ok(['digest', 'morning'].includes(routeOf(m))));
for (const m of ['📲 WhatsApp — +33 6 00 00 00 00', '🎵 TikTok — client', '🥩 Protéines : 32 g', '⏰ Rappel', '🌙 Avant de dormir', '🌙 Gardien de nuit — +33', '⚠️ Risque — Grève', '🚗 le travail à 13h00 — pars à 12h40.', '📸 Radar fixe dans 300 m', '📬 Tes mails du jour', '🌙 Il reste :'])
  t(`tout de suite : ${m.slice(0, 34)}`, () => assert.equal(routeOf(m), 'now'));
console.log(`\n${ok} ok, ${ko} ko`); process.exit(ko ? 1 : 0);
