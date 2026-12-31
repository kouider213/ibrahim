// Un client qui dit juste « merci, à demain » n'attend pas de réponse ; une vraie question, si.
import { isGoodbye } from '../integrations/client-signals.js';
import { conversationOver, onlyGoodbye, phoneReplies, waConversationText } from '../integrations/whatsapp-web.js';
let ko = 0;
const t = (s: string, want: boolean) => { if (isGoodbye(s) !== want) { ko++; console.log('❌', want ? 'devrait être un au revoir :' : 'attend une réponse :', s); } };
for (const s of ['Pas de problème merci bien à bientôt inchallah', 'Merci à bientôt 👋', "D'accord merci mon frère", 'ok parfait, bonne soirée', 'saha khoya barakallah fik', 'شكرا', 'Bonjour\nmerci beaucoup', 'Thank you, see you', 'Très bien merci', 'Pas de soucis', 'pas de problème', "C'est pas grave, une prochaine fois", 'tant pis merci', 'no problem', 'makach mochkil', 'ماكاش مشكل'])
  t(s, true);
for (const s of ['Merci, et pour le siège bébé ?', 'combien', 'ok je prends la Clio', 'Merci je veux réserver', 'à demain 10h', 'projet', "Merci beaucoup j'attends votre retour", 'oui', '', 'pas de souci mais je veux annuler', 'Merci. Vous livrez à Oran', '👍', 'Pas de soucis pour 18h', 'pas de souci, je prends laquelle', 'Ok', "d'accord", 'ok parfait'])
  t(s, false);
// Liste « clients qui attendent » (résumé, appels, messages spontanés) : toutes ses lignes comptent, pas seulement la dernière
for (const [s, want] of [['Pas de souci merci beaucoup à demain inchallah', true], ['Bonjour\nmerci beaucoup', true], ['Vous livrez à l\'aéroport ?\nMerci à demain', false], ['Bonjour', false], ['', false], ['ok', false]] as const)
  if (onlyGoodbye(s) !== want) { ko++; console.log('❌ liste des clients qui attendent :', s); }
// 31/12 : « Pas de soucis » après notre refus = fini ; en réponse à notre question = un accord, on le traite
const c = (since: string[], ours: string, want: boolean) => { if (conversationOver(since, ours) !== want) { ko++; console.log('❌ discussion finie ?', since, ours); } };
c(['Pas de soucis'], 'Désolé, on est complet', true); c(['Merci', 'Pas de soucis'], 'Désolé', true); c(['Pas de soucis'], 'On vous livre à 18h, ça vous va ?', false);
c(['Aucune voiture ?', 'Merci', 'Pas de soucis'], "Il nous manque juste l'âge.", false); c(['Pas de soucis'], '', false);
// Réponses tapées au téléphone : ajoutées au journal, une fois, jamais les vieilles
const th = [{ me: true, text: 'Vieux message' }, { me: false, text: 'une voiture ?' }, { me: true, text: 'Désolé, plus rien' }, { me: false, text: 'Pas de soucis' }];
if (phoneReplies(th, [{ dir: 'in', text: 'une voiture ?' }]).join('|') !== 'Désolé, plus rien') { ko++; console.log('❌ réponse du téléphone'); }
if (phoneReplies(th, [{ dir: 'in', text: 'une voiture ?' }, { dir: 'out', text: 'Désolé, plus rien' }]).length || phoneReplies(th, []).length) { ko++; console.log('❌ réponse déjà notée'); }
const view = waConversationText('x', th); if (!/DISCUSSION TERMINÉE/.test(view) || /je l'envoie/.test(view)) { ko++; console.log('❌ lecture', view.slice(-300)); }
if (ko) process.exit(1);
console.log('✅ au revoir des clients');
process.exit(0);
