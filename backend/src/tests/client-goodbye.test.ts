// Un client qui dit juste « merci, à demain » n'attend pas de réponse ; une vraie question, si.
import { isGoodbye } from '../integrations/client-signals.js';
let ko = 0;
const t = (s: string, want: boolean) => { if (isGoodbye(s) !== want) { ko++; console.log('❌', want ? 'devrait être un au revoir :' : 'attend une réponse :', s); } };
for (const s of ['Pas de problème merci bien à bientôt inchallah', 'Merci à bientôt 👋', "D'accord merci mon frère", 'ok parfait, bonne soirée', 'saha khoya barakallah fik', 'شكرا', 'Bonjour\nmerci beaucoup', 'Thank you, see you', 'Très bien merci'])
  t(s, true);
for (const s of ['Merci, et pour le siège bébé ?', 'combien', 'ok je prends la Clio', 'Merci je veux réserver', 'à demain 10h', 'projet', "Merci beaucoup j'attends votre retour", 'oui', '', 'pas de souci mais je veux annuler', 'Merci. Vous livrez à Oran', '👍', 'Ok', "d'accord", 'ok parfait'])
  t(s, false);
if (ko) process.exit(1);
console.log('✅ au revoir des clients');
