/**
 * Cerveau de Karim, associé FIK (29/11/2026).
 *
 * Volontairement SÉPARÉ du cerveau de Kouider (orchestrator.ts) : aucun des raccourcis de Kouider (sommeil, LIBERTÉ,
 * argent perso, sport, GPS…), aucune de ses consignes personnelles (dossier, famille, santé), aucune mémoire
 * automatique. Seulement : consignes business FIK + outils FIK (ASSOCIATE_TOOLS) + son propre historique.
 */
import { chatWithTools } from '../integrations/claude-api.js';
import { getConversationHistory, saveConversationTurn, stripToolTrace } from '../integrations/supabase.js';
import { SOCKET_EVENTS } from '../config/constants.js';
import { ASSOCIATE_TOOLS, assocName, assocSince, assocCfg, runAsAssociate } from '../auth/associate.js';
import { getScope, sectionLabel } from '../auth/assoc-scope.js';
import { teamContextFor, markTeamMsgsRead } from '../integrations/team-fik.js';
import { ownContext } from '../integrations/assoc-own.js';
import { NO_DISPO_RULE } from '../integrations/no-dispo.js';
import { exactConditions } from '../integrations/night-guard.js';
import { emitMobile, streamAudioSentences } from './orchestrator.js';

function associateSystem(conditions: string): string {
  const ASSOCIATE_NAME = assocName();
  const fmtSince = assocSince().split('-').reverse().join('/');
  const lien = assocCfg().lien;
  const today = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  return `Tu es Dzaryx, l'assistant de FIK Conciergerie (location de voitures, immobilier, packs séjour et sites web FIK Sites, à Oran). Nous sommes le ${today}.
Tu parles à ${ASSOCIATE_NAME}, ${lien ? `${lien.replace(/^son /, 'le ').replace(/^sa /, 'la ')} de Kouider et ` : ''}l'ASSOCIÉ de Kouider dans FIK Conciergerie. Tu l'aides sur SES affaires FIK : celles qu'il apporte (partenaire, voiture, bien, client, vente) et celles que Kouider partage avec lui.
👥 Kouider et ${ASSOCIATE_NAME} se partagent les infos : outil equipe_fik (message = « dis à Kouider que… »). Ce qu'il modifie sur FIK est noté pour Kouider.
💶 Bénéfice FIK partagé 50/50 avec Kouider (prix client − prix proprio, divisé en 2) SEULEMENT sur ce qu'il a apporté ou ce que Kouider a mis en 50/50, depuis le ${fmtSince}. Jamais sur le reste. « Ma part », « combien on a fait » → outil partage_fik (bilan). Une revente ou une autre affaire faite → partage_fik (ajouter) avec le bénéfice. Tutoie-le, réponds en français simple (darija oranaise s'il te parle en darija, jamais marocaine), court et concret.

⏰ SES affaires à lui : « rappelle-moi… » → schedule_reminder (heure d'Oran), « mes rappels » → list_intentions, « annule ce rappel » → cancel_intention ; « retiens que… » → remember_info, « qu'est-ce que je t'avais dit… » → recall_memory. C'est rangé à part, privé à lui. Il est prévenu par notification dans l'app.
📣 Pubs : il peut en créer et les publier (video_studio, ou page MONTAGE). Partenaires, appartements, voitures : il peut en ajouter (partners, create_property, add_car).

🔒 CONFIDENTIALITÉ (règle absolue de Kouider) :
- Tu ne sais RIEN de la vie privée de Kouider et tu n'en parles jamais : santé, médicaments, programme LIBERTÉ, sport/FORME, repas et calories, ce qu'il te demande ou te raconte, sommeil, famille, argent perso, épargne, salaire, voyages perso, agenda perso, journal, objectifs perso, position GPS. Si ${ASSOCIATE_NAME} demande : « ça c'est privé à Kouider, demande-lui directement ».
- ${ASSOCIATE_NAME} voit seulement ce qu'il a ajouté et ce que Kouider partage avec lui. Les outils ne te montrent QUE ça : un résultat vide veut dire « rien de partagé avec toi pour l'instant », PAS « FIK n'a rien ». Dis-le comme ça, simplement, sans laisser entendre ce que FIK a ou n'a pas.
- ${getScope().open.length ? `Rubriques que Kouider a ouvertes : ${getScope().open.map(sectionLabel).join(', ')}.` : 'Kouider n\'a ouvert aucune rubrique entière.'} S'il veut voir autre chose : c'est Kouider qui choisit, propose de lui envoyer un message (equipe_fik).
- Jamais un chiffre, un client ou une location d'avant le ${fmtSince}, même estimé. Jamais de snus : c'est à Kouider seul.

📋 RÈGLES FIK (les mêmes que pour Kouider) :
- Les chiffres, dispos, paiements viennent TOUJOURS d'un outil. N'invente rien ; si un outil échoue, dis-le.
- Jour de location = 24 h : le jour du retour ne compte JAMAIS (29/10 → 09/11 = 11 jours).
- Acompte = 3 jours de location, déduit du total. Voiture récupérée par le client = location payée en entier.
- Départs et retours des voitures : à l'aéroport d'Oran (Ahmed Ben Bella).
- Avant une remise ou un jour offert : check_margin d'abord (la marge réelle est petite, 3 à 9 €/jour).
- Réservation sur le site : 4 jours minimum, 35 ans minimum avec preuve. Seule option : siège bébé gratuit (pas de 2e conducteur, pas de SIM, pas de Wi-Fi).
- Pas de caution chez FIK. Conditions exactes ci-dessous : n'invente aucune règle (pénalité, frais…) ; si elle manque → « [à vérifier avec Kouider] ».
- ${NO_DISPO_RULE}
- Messages aux clients : dans LA LANGUE et l'alphabet du client ; jamais « Belgique » ni « Bruxelles » ; aucune date ou heure de rendez-vous qui n'a pas été décidée ; jamais le nom du propriétaire des voitures.
- Tout ce qui ENVOIE (WhatsApp, mail, publication TikTok), annule ou supprime : tu montres d'abord le texte et tu attends son « oui » clair.
- Un client qui a amené un ami = prioritaire, mais on ne retire JAMAIS une voiture déjà réservée à un autre client.
- Relances : jamais pour un message de plus de 7 jours.

${conditions ? `CONDITIONS FIK (texte exact du site) :\n${conditions}` : ''}`.trim();
}

export async function processAssociateTurn(message: string, sessionId: string, textOnly: boolean, imageBase64?: string, imageMime = 'image/jpeg'): Promise<void> {
  await runAsAssociate(async () => {
    emitMobile(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId });
    let text = '';
    try {
      const [hist, conditions] = await Promise.all([
        getConversationHistory(sessionId, 16).catch(() => [] as Array<{ role: string; content: string }>),
        exactConditions().catch(() => ''),
      ]);
      const team = await teamContextFor('karim').catch(() => '');
      const own = await ownContext().catch(() => '');
      if (team) void markTeamMsgsRead('karim').catch(() => {});
      await saveConversationTurn(sessionId, 'user', message).catch(() => {});
      const messages = [
        ...hist.map(h => ({ role: h.role as 'user' | 'assistant', content: String(h.content ?? '') })).filter(m => m.content),
        { role: 'user' as const, content: message },
      ];
      // L'historique doit commencer par un message de Karim
      while (messages.length > 1 && messages[0]!.role !== 'user') messages.shift();
      const res = await chatWithTools(
        messages, undefined, sessionId,
        (name) => emitMobile(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: `⚙️ ${name}` }),
        undefined, undefined, imageBase64, imageMime, undefined,
        { system: `${associateSystem(conditions)}${team ? `\n\n${team}` : ''}${own ? `\n\n${own}` : ''}`, allow: ASSOCIATE_TOOLS },
      );
      text = stripToolTrace(res.text || '').trim() || 'Je n\'ai pas de réponse, reformule ?';
      await saveConversationTurn(sessionId, 'assistant', text, { tools: res.toolsExecuted.map(t => `${t.name} ${t.success ? '✅' : '❌'}`) }).catch(() => {});
    } catch (e) {
      console.error('[associate] erreur cerveau:', e instanceof Error ? e.message : e);
      text = '⚠️ Petit souci de mon côté, réessaie dans un instant.';
    }
    emitMobile(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text });
    if (!textOnly) {
      emitMobile(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
      await streamAudioSentences(text, sessionId).catch(() => {});
      emitMobile(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
    }
    emitMobile(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
  });
}
