import { dailyAsk } from '../integrations/daily-answers.js';
const cars = ['Clio 4', 'Clio 5', 'Dacia Duster', 'Jogger', 'Fiat 500 X'];
const yes: Array<[string, string]> = [['merci', 'merci'], ['Ok merci khouya !', 'merci'], ["t'es là ?", 'la'], ['qui arrive demain', 'moves:1:1'], ['Quels clients arrivent cette semaine ?', 'moves:0:7'], ['qui rend la voiture demain', 'moves:1:1'],
  ['résultat du duel', 'duel'], ['qui gagne le duel ?', 'duel'], ['fais la pub du résultat', 'duelpub'], ["c'est quoi le plan aujourd'hui", 'plan:0'], ['résume moi ma journée', 'plan:0'], ["j'ai quoi demain ?", 'plan:1'], ["qu'est-ce que j'ai de prévu après demain", 'plan:2'], ['il me reste combien de snus', 'stock'], ['combien il me reste de snus', 'stock'],
  ['et le jogger il est où', 'car:Jogger'], ['qui a la fiat 500 x', 'car:Fiat 500 X'], ['où est le duster ?', 'car:Dacia Duster'], ['annule ce que tu viens de faire', 'undo'], ['annule le dernier rappel', 'undo'], ['mes rappels', 'rappels'], ['donne moi les messages à envoyer aux clients', 'msgs'], ['prépare les messages pour les clients de demain', 'msgs'], ['quel client je dois relancer', 'msgs'], ["qui n'a pas payé ?", 'unpaid'], ['qui me doit de l\'argent', 'unpaid'], ["qu'est-ce que tu as fait aujourd'hui", 'did'], ['tu as fait quoi aujourd\'hui', 'did'], ['refais la pub avec un autre style', 'style'], ['il me manque quoi pour demain', 'moves:1:1']];
// ambigu, autre sujet ou vraie question → au cerveau
const no = ['ok', 'oui vas y', 'où est ma femme', 'la clio elle est où', 'merci mais tu as oublié le client', "c'est quoi le plan pour gagner plus d'argent", 'qui a gagné le match hier', 'où est le resto le plus proche', "j'ai quoi comme séance demain", 'annule la réservation de demain',
  'combien il me reste à payer', "combien j'ai vendu de snus", 'qui part avec moi demain au ciné et à quelle heure on y va', "qu'est-ce que je fais demain si le client ne vient pas", 'merci de rappeler le client demain', 'envoie un message pour les clients qui ont annulé', 'qui a pas payé son loyer', "qu'est-ce que tu as fait hier avec le duster", 'refais la pub en plus court'];
import { readFileSync, existsSync } from 'node:fs';
let ko = 0;
const A = '../simulator/src/services/clientMessages.ts', B = 'src/integrations/client-messages.ts';
if (existsSync(A) && readFileSync(A, 'utf8') !== readFileSync(B, 'utf8')) { ko++; console.log('KO clientMessages.ts et client-messages.ts ne sont plus identiques'); }
 const f = (x: string) => { const a = dailyAsk(x, cars) as Record<string, unknown> | null; return a ? [a.k, a.car ?? a.from, a.k === 'moves' ? a.days : undefined].filter(v => v !== undefined).join(':') : ''; };
for (const [q, w] of yes) if (f(q) !== w) { ko++; console.log('KO', q, '→', f(q), 'attendu', w); }
for (const q of no) if (f(q)) { ko++; console.log('KO (doit aller au cerveau)', q, '→', f(q)); }
console.log(ko ? `${ko} KO` : `✅ ${yes.length + no.length} phrases OK`); process.exit(ko ? 1 : 0);
