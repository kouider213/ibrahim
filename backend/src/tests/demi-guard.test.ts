// 10/12 (1lk32) : « demi + aliment » ≠ demi-comprimé. Phrases réelles (formes génériques, sans données de santé).
import { looksLikeMedText, parseMedTake } from '../integrations/liberte.js';
import { isMealReport } from '../integrations/forme-food.js';
const MED = ['Je pris 2 demi', 'Je pris 2 demis', 'Non c’est faux je pris que 3 demi', 'Je déjà pris 3 demi mais je vais pas prendre plus',
  'Hier j’avais réussi à tenir avec 2 demi j’etait trop fiert de moi', 'Augmente le programme à 4 demi autorisé', 'Aujaurdhui je pris que 3 demi',
  'Je suis réveillé je pris 4 demis', 'Je rajoute un demi est bu 2l d’eau', 'Là je pris 4 demi se matin est 2 demi a 12h', 'Je pris un demi',
  'je déjà pris 4 demi depuis que je commencer le travail', 'Je vais rajouter un demi de plus', 'Je viens de prendre 2 demi je dois plus prendre après',
  'Je pris 7 demi comprime est bu 2l d’eau', 'Je me bat la pour pas prendre de demi', 'Je pris combien de demis jusqu’à maintenant', '7 demi pris', 'jé pris 2 demie', 's’il te plait note je pris 2 demi'];
const FOOD = ['Je manger 1 tartiné chocolat 1 demi fromage', '1 demi tartine fromage et une tartine au chocolat', 'Je manger un demi blanc de poulet avec 3 cuillères de riz',
  'Lait demi-écrémé 250 g', 'une demi pastèque', 'j’ai mangé une demi-portion de couscous', 'Je mange une demi galette', 'une demi-heure de vélo', 'un demi avocat et 2 œufs'];
let ko = 0;
for (const t of MED) if (!looksLikeMedText(t)) { ko++; console.log('❌ MED non vu :', t); }
for (const t of FOOD) if (looksLikeMedText(t)) { ko++; console.log('❌ ALIMENT pris pour un comprimé :', t); }
for (const t of ['Je manger 1 tartiné chocolat 1 demi fromage', 'je mange une demi pastèque']) if (!isMealReport(t)) { ko++; console.log('❌ repas non détecté :', t); }
for (const t of ['je mange 2 demi', 'Je manger un demi comprimé']) if (isMealReport(t)) { ko++; console.log('❌ demi-comprimé pris pour un repas :', t); }
if (parseMedTake('Je pris 2 demi')?.n !== 2) { ko++; console.log('❌ parseMedTake 2 demi'); }
console.log(ko ? `${ko} ÉCHEC(S)` : `✅ ${MED.length + FOOD.length + 5} cas OK`);
process.exit(ko ? 1 : 0);
