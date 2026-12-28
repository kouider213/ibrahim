/** 28/12 Kouider : « 100 % oranais, jamais marocain ». npx tsx src/tests/oranais.test.ts */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MOROCCAN, ORAN_CLIENT_RULE, oranais } from '../utils/oranais.js';
import { detectClientLang, askDatesAge, langRule } from '../integrations/client-lang.js';
import { safeReply } from '../integrations/safe-reply.js';
import { checkingText } from '../integrations/no-dispo.js';
import { firstContactText, missingText, declineText } from '../integrations/whatsapp-web.js';
import { fixSalam } from '../integrations/human-style.js';

for (const [a, b] of [
  ['Wach khassek tomobil ?', 'Wach lazmek loto ?'], ['La tomobil dyalek, daba', 'Loto ta3ek, drouk'], ['Chno bghit ndir', 'Chawala rani baghi ndir'],
  ['Wach men modèle t7eb ?', 'Chawala le modèle tebghi ?'], ['n9ado nji', 'nedjmou nji'], ['nstennawek f l\'aéroport', 'nqar3ouk f l\'aéroport'],
  ['واش خاصك طوموبيل ديالك دابا؟', 'واش لازمك لوطو تاعك دروك؟'], ['شنو باغي', 'شوالا باغي'], ['الطوموبيل', 'لوطو'], ['نستناوك', 'نقارعوك'],
] as const) assert.equal(oranais(a), b);
// ce qui se dit à Oran ne bouge pas
for (const ok of ['Rani ghadi nji ghodwa, winta tkoun ?', 'غادي نشوفو ونردولك خبر، وقتاش تجي؟', 'Wah, kayen bezaf, bessah machi drouk', 'Saha khouya, sahit']) assert.equal(oranais(ok), ok);
assert.match(ORAN_CLIENT_RULE, /ghadi/); assert.doesNotMatch(langRule('Salam khouya, chhal lkra ?'), /INTERDIT[^.]*ghadi/);

// toutes les réponses prêtes : aucun mot marocain, et reconnues comme de la darija
const out: string[] = [];
for (const m of ['Salam khouya, tnedjmou tjibouli loto men França ?', 'nheb nechri tomobil', 'nheb nbi3 loto ta3i', '3andkom dar lel kra f wahran ?', 'Salam, nheb nekri loto', 'loto l3ers kayen ?', 'Salam khouya rani hna',
  'السلام عليكم، حاب نكري دار في وهران', 'حاب نشري طوموبيل', 'واش راكم خويا', 'راني باغي سيارة للكراء']) out.push(safeReply({ message: m }));
for (const l of ['darija_latin', 'darija_ar'] as const) out.push(askDatesAge(l), checkingText(l, ''));
for (const r of ['dz', true] as const) out.push(firstContactText(r, true, true, true), firstContactText(r, true, true, false, true), missingText(r, 'end', true), missingText(r, true, false), declineText(r));
for (const t of out) { console.log(t + '\n'); assert.doesNotMatch(t, MOROCCAN, t); assert.equal(oranais(t), t, t); assert.match(detectClientLang(t), /darija/, t); }
assert.match(fixSalam('Wah, n9ado njiboulek tomobil', 'Salam'), /nedjmou njiboulek loto/);
assert.equal(fixSalam('Oui, on a noté le modèle.', 'Bonjour'), 'Oui, on a noté le modèle.');

// et dans le code : aucune phrase « darija » écrite à la main avec un mot marocain
for (const f of readdirSync('src/integrations').filter(x => x.endsWith('.ts'))) for (const [n, line] of readFileSync(`src/integrations/${f}`, 'utf8').split('\n').entries())
  for (const m of line.matchAll(/(?:darija_latin|darija_ar|dz|ar): ?(['`])((?:\\.|(?!\1).)*)\1/g)) assert.doesNotMatch(m[2]!, MOROCCAN, `${f}:${n + 1} ${m[2]}`);
console.log('✅ oranais'); process.exit(0);
