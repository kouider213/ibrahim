// 17/12 : réveil, humeur sur ses mots seuls, relais entre cerveaux. Lecture seule (aucun envoi).
import { justAwake, awakeReply, wakeMessageDue } from '../integrations/morning-routine.js';
import { stripCtx, stripNotifs } from '../integrations/strip-ctx.js';
import { detectMood } from '../orchestrator/mood-detector.js';
import { isKnowledgeQuestion } from '../integrations/world-facts.js';
import { relayOrder, fallbackEndpoints } from '../integrations/agentic-fallback.js';
let ko = 0; const t = (n: string, c: boolean, i: unknown = '') => { console.log(`${c ? '✅' : '❌'} ${n}`, c ? '' : i); if (!c) ko++; };
async function main() {
  for (const s of ['Oui je suis réveiller', 'oui je suis réveillé', 'je suis debout', 'Bonjour, je suis bien levé', 'chui réveillé merci']) t(`réveillé : ${s}`, justAwake(s));
  for (const s of ['oui', 'ok', 'je suis réveillé depuis 4 h, mal dormi', 'oui envoie au client', 'je suis à la salle', 'je suis levé mais crevé']) t(`pas pris : ${s}`, !justAwake(s));
  const notif = '[Notifications AUTOMATIQUES que tu lui as envoyées : « ⚠️ URGENT !!! problème, marre, retard » [1]]\n[Message cité : « ma caisse »]\nJe manger 2 toast';
  t('mots seuls', stripCtx(notif) === 'Je manger 2 toast', stripCtx(notif));
  t('message cité gardé', stripNotifs(notif) === '[Message cité : « ma caisse »] Je manger 2 toast', stripNotifs(notif));
  t('humeur = pas en colère', detectMood(stripCtx(notif), 11).mood !== 'angry', detectMood(stripCtx(notif), 11));
  t('relais = autre modèle', relayOrder([{ model: 'a' }, { model: 'a' }, { model: 'b' }, { model: 'b' }]).map(e => e.model).join('') === 'abab');
  t('relais 1 seul modèle', relayOrder([{ model: 'a' }, { model: 'a' }]).length === 2 && relayOrder([]).length === 0);
  for (const q of ['ça va comment les résas ? c\'est quoi la suite', 'ma journée était comment ?', 'comment va mon business ce mois']) t(`pas d'internet : ${q}`, !isKnowledgeQuestion(q));
  t('internet gardé', isKnowledgeQuestion('pourquoi mon poids stagne en ce moment ?'));
  console.log('cerveaux :', fallbackEndpoints().slice(0, 4).map(e => e.name).join(' → '));
  console.log('réponse réveil :', await awakeReply()); console.log('message réveil à venir :', await wakeMessageDue());
  console.log(ko ? `❌ ${ko} échec(s)` : '✅ tout passe'); process.exit(ko ? 1 : 0);
}
void main();
