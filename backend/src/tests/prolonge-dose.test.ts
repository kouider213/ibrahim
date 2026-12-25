// 25/12 : « je prolonge… » = garder le niveau, jamais une nouvelle prise (phrases génériques, fautes comprises).
import { parseKeepDose, parseMedTake } from '../integrations/liberte.js';
const KEEP: Array<[string, number]> = [
  ['Je prolonger sa jusqu’à être rétabli temps que je pas guéri je prend 1 demi donc anulle les séance de sport', 1],
  ['je prolonge, 1 demi', 1], ['Tant que je suis malade je reste à 2 demis', 2], ['[Contexte : x]\nje prend un demi jusqu’à ce que je suis guéri', 1]];
const NOT = ['Je pris 1 demi', 'j’en ai repris 1 demi en plus', 'Je prolonge la location de 2 jours', 'je prends encore un demi', 'Je manger un demi sandwich jusqu’à guérison', 'je suis malade annule la séance', 'je peux prolonger à 1 demi ?'];
let ko = 0;
for (const [t, n] of KEEP) if (parseKeepDose(t) !== n) { ko++; console.log('❌ non compris :', t, parseKeepDose(t)); }
for (const t of NOT) if (parseKeepDose(t) !== null) { ko++; console.log('❌ compris à tort :', t); }
if (parseMedTake('Je pris 1 demi')?.n !== 1) { ko++; console.log('❌ prise simple cassée'); }
console.log(ko ? `${ko} ÉCHEC(S)` : `✅ ${KEEP.length + NOT.length + 1} cas OK`);
process.exit(ko ? 1 : 0);
