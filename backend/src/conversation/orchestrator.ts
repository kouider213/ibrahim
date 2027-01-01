import { plainTalk } from '../integrations/human-style.js';
import { stripCtx } from '../integrations/strip-ctx.js';
import { withTurnMedia } from '../integrations/turn-channel.js';
import { buildContext }                          from './context-builder.js';
import { preprocessMessage, setPendingAction }    from './engine-v2.js';
import { autoExtractMemory }                      from './auto-memory.js';
import { noteOwnerTurn }                          from './self-learning.js';
import { checkMentionIntentions }                 from '../integrations/intentions.js';
import { isPrivate }                              from '../integrations/privacy.js';
import { proceduresContext }                      from '../integrations/procedures.js';
import { openTasksContext }                       from '../integrations/team-tasks.js';
import { trackEpisode }                           from './episode-tracker.js';
import { type OrgMember, DEFAULT_MEMBER }        from '../orchestrator/org-resolver.js';
import { scrubBanned } from './banned-words.js';
import { scrubParentCalls } from './family-guard.js';
import { inventedAction, NOT_DONE } from '../integrations/decide.js';
import { guardResponse, applyScopeGuard, phantomGuard, PHANTOM_REFUSAL, earlyToolAvailabilityCheck, stripWorkBreak, fixLanguageSlips } from './response-guard.js';
import { checkAntiHallucination, fastPathGuard, localizeGuard, FAST_PATH_REFUSAL, type HallucinationCheck, type GuardLang } from '../orchestrator/anti-hallucination.js';
import { detectLanguage } from './language-detector.js';

type HallucinationReason = HallucinationCheck['reason'];

// Langue miroir pour les messages de garde : Houari = miroir total, Kouider = FR sauf es/en.
function guardLangFor(userMessage: string, actor: { ownerKey?: string }): GuardLang {
  // Miroir pour les deux interlocuteurs (Houari ET Kouider), sur SES mots seulement : les consignes
  // injectées « [Contexte : …] » faussaient la détection (30/10 : refus en arabe à Kouider sur un message français).
  const own = userMessage.replace(/^(\s*\[[^\]]*\]\s*)+/, '').trim() || userMessage;
  const l = detectLanguage(own).lang;
  // Kouider : darija seulement s'il écrit en lettres arabes (même règle que context-builder).
  if (actor.ownerKey === 'kouider' && !/[\u0600-\u06FF]/.test(own)) {
    if (l === 'es') return 'es';
    if (l === 'en') return 'en';
    return 'fr';
  }
  if (['ar', 'darija', 'fr+darija'].includes(l)) return 'darija';
  if (l === 'es') return 'es';
  if (l === 'en') return 'en';
  return 'fr';
}

// Traduit un message de garde (refus) dans la langue de l'interlocuteur.
function localizeGuardMessage(text: string, reason: HallucinationReason, lang: GuardLang): string {
  if (lang === 'fr') return text;
  const byReason = localizeGuard(reason, lang);
  if (byReason) return byReason;
  if (text === PHANTOM_REFUSAL)   return localizeGuard('phantom_action', lang) ?? text;
  if (text === FAST_PATH_REFUSAL) return localizeGuard('fast_path', lang) ?? text;
  return text;
}
import { chatWithTools }                         from '../integrations/claude-api.js';
import { saveConversationTurn }                  from '../integrations/supabase.js';
import { withKvSnapshot } from '../integrations/app-store.js';
import { inSandbox }                             from '../integrations/crash-test-sandbox.js';
import { synthesizeVoiceStream }                 from '../notifications/dispatcher.js';
import { classifyRequest, callGroq, callGroqVision, callGemini, callClaudeVision, callOpenAI, callOpenAIVision, isGroqAvailable, isClaudeAvailable, isOpenAIAvailable } from '../integrations/llm-router.js';
import { routeToAgent, detectAgentFromHistory, buildAgentSystem } from '../agents/core-router.js';
import { needsMultiAgent, selectAgents, runMultiAgent }           from '../agents/multi-agent-orchestrator.js';
import type { Namespace }                        from 'socket.io';
import { SOCKET_EVENTS }                         from '../config/constants.js';
import { redis }                                 from '../queue/queue.js';
import { saveBeforeState, saveAfterState }        from '../integrations/vehicle-state.js';
import { executeImageToImage }                    from '../integrations/image-to-image.js';
import { markCorrectionTurn }                      from '../utils/correction-turn.js';
import { scanIdentity }                            from '../integrations/tool-executor.js';
import { savePropertyBeforeState, savePropertyAfterState } from '../integrations/property-state.js';

let _io: Namespace | null = null;
let _reqCounter = 0;

function nextRequestId(): string { return `req_${Date.now()}_${++_reqCounter}`; }

function detectSourceChannel(sessionId: string): 'telegram' | 'mobile_voice' | 'mobile_text' | 'backend_internal' {
  if (sessionId.startsWith('telegram_'))  return 'telegram';
  if (sessionId.startsWith('voice_'))     return 'mobile_voice';
  if (sessionId.startsWith('mobile_'))    return 'mobile_text';
  return 'backend_internal';
}

export function initOrchestrator(io: Namespace): void {
  _io = io;
  // 03/12 : photos / liens d'envoie_moi garantis dans la réponse du chat de l'app (si le cerveau oublie de les recopier)
  const emit = io.emit.bind(io);
  (io as unknown as { emit: (ev: string, ...args: unknown[]) => boolean }).emit = (ev: string, ...args: unknown[]) => {
    const p = args[0] as { text?: unknown } | undefined;
    if (ev === SOCKET_EVENTS.TEXT_COMPLETE && p && typeof p.text === 'string') args[0] = { ...p, text: withTurnMedia(p.text) };
    return (emit as (ev: string, ...a: unknown[]) => boolean)(ev, ...args);
  };
}

/** 29/11 : émission vers l'app pour le cerveau de l'associé (même namespace filtré). */
export function emitMobile(ev: string, payload: Record<string, unknown>): void { _io?.emit(ev, payload); }

export function emitToSession(sessionId: string, text: string): void {
  _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text });
  _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
}

export interface OrchestratorResponse {
  text:   string;
  status: 'done' | 'error';
}

// ── Mapping outil → message lisible pour l'UI ────────────────────────────────
const TOOL_LABELS: Record<string, string> = {
  list_bookings:        '📋 Récupération des réservations…',
  create_booking:       '✍️ Création de la réservation…',
  update_booking:       '✏️ Modification de la réservation…',
  cancel_booking:       '❌ Annulation en cours…',
  delete_booking:       '🗑️ Suppression…',
  get_financial_report: '💰 Calcul du rapport financier…',
  get_revenue_report:   '📊 Analyse des revenus…',
  get_finance_dashboard:'📈 Tableau de bord financier…',
  check_car_availability:'🚗 Vérification disponibilité…',
  get_weather:          '🌤️ Récupération météo…',
  get_travel_time:      '🗺️ Calcul temps de trajet…',
  get_news:             '📰 Chargement actualités…',
  remember_info:        '🧠 Mémorisation…',
  recall_memory:        '🧠 Consultation mémoire…',
  learn_rule:           '📚 Apprentissage règle…',
  web_search:           '🔍 Recherche internet…',
  fetch_url:            '🌐 Lecture page web…',
  github_read_file:     '📂 Lecture fichier code…',
  github_write_file:    '💾 Écriture fichier code…',
  github_list_files:    '📁 Navigation dossier…',
  github_search_code:   '🔎 Recherche dans le code…',
  railway_wait_deploy:  '🚀 Déploiement en cours… (2-3 min)',
  railway_get_logs:     '📋 Récupération logs Railway…',
  supabase_execute:     '🗄️ Requête base de données…',
  send_whatsapp_to_client: '📱 Envoi WhatsApp…',
  send_email:           '📧 Envoi du mail…',
  store_document:       '📄 Stockage document…',
  get_client_document:  '📄 Récupération document…',
  send_telegram_message:'📱 Envoi sur Telegram…',
  get_payment_status:   '💳 Vérification paiements…',
  record_payment:       '💳 Enregistrement paiement…',
  generate_receipt:     '🧾 Génération reçu…',
  get_late_returns:     '🚨 Vérification retards de retour…',
  generate_reservation_voucher: '📄 Génération bon de réservation PDF…',
  get_unpaid_bookings:  '⚠️ Vérification impayés…',
  check_anomalies:      '🔍 Détection anomalies…',
  analyze_image:        '🖼️ Analyse image…',
  optimize_image:       '🖼️ Optimisation image…',
  enhance_image:        '✨ Amélioration image…',
  remove_background:    '🎨 Suppression arrière-plan…',
  add_text_overlay:     '📝 Ajout texte sur image…',
  create_social_variants: '📱 Création variantes réseaux…',
  analyze_video:        '🎬 Analyse vidéo…',
  cut_video:            '✂️ Découpe vidéo…',
  merge_videos:         '🎞️ Fusion vidéos…',
  add_subtitles:        '💬 Génération sous-titres…',
  optimize_for_platform: '📱 Optimisation plateforme…',
  extract_thumbnail:    '🖼️ Extraction miniature…',
  add_background_music: '🎵 Ajout musique…',
  create_video_preview: '🎬 Création aperçu vidéo…',
  publish_to_socials:   '🚀 Publication TikTok…',
};

function getToolLabel(toolName: string): string {
  return TOOL_LABELS[toolName] ?? `🔧 ${toolName}…`;
}

// ── Processeur principal ──────────────────────────────────────────────────────
/** « ange gardien contact Prénom +32 400 00 00 00 si je réponds plus » → { name, number }, sinon null. */
export function angelContactCommand(msg: string): { name: string; number: string } | null {
  const m = msg.match(/ange\s+gardien\b[^+\d]*?contact\s+(?:d['’]urgence\s+)?(?:c['’]est\s+|:\s*)?([\p{L}][\p{L}' -]{0,30}?)\s*:?\s*((?:\+|00)?\d[\d\s.()\/-]{7,20}\d)/iu);
  return m ? { name: m[1]!.trim(), number: m[2]!.trim() } : null;
}

/** « j'ai rechargé Claude de 50 $ », « 14$ je rajoute sur Claude », « mis 20 dollars sur claude » → montant, sinon null. */
export function claudeRechargeAmount(msg: string): number | null {
  if (!/claude|anthropic/i.test(msg) || !/recharg|rajout|ajout|remis|mis |mettre|crédit|credit|pay[ée]/i.test(msg)) return null;
  const m = msg.match(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:\$|€|usd|dollars?|euros?)/i) ?? msg.match(/(?:\$|€)\s*(\d{1,4}(?:[.,]\d{1,2})?)/);
  if (!m) return null;
  const v = parseFloat(m[1]!.replace(',', '.'));
  return v > 0 && v <= 2000 ? v : null;
}

/** « [VISAGE : … Kouider …] » si un visage connu est sur l'image (tgcall/face.py, appelé par le PC cloud), sinon ''. */
async function faceHint(imageBase64: string, sessionId: string): Promise<string> {
  const { isCloudPcOnline, cloudEmit } = await import('../actions/handlers/cloudpc-relay.js');
  if (!isCloudPcOnline() || imageBase64.length > 12_000_000) return '';
  const live = sessionId.startsWith('voice_');
  if (live && await redis.get(`face:checked:${sessionId}`).catch(() => null)) return '';
  const r = await cloudEmit<{ ok: boolean; hint?: string }>('cloud:face', { b64: imageBase64 }, 4_000);
  if (live && r.hint) await redis.set(`face:checked:${sessionId}`, '1', 'EX', 300).catch(() => {});
  return r.ok ? r.hint ?? '' : '';
}

export async function processMessage(
  userMessage:  string,
  sessionId:    string,
  textOnly    = false,
  imageBase64?: string,
  imageMime   = 'image/jpeg',
  actor:        OrgMember = DEFAULT_MEMBER,
): Promise<OrchestratorResponse> {
  await import('../integrations/turn-channel.js').then(async t => t.setTurnSaid((await import('../integrations/strip-ctx.js')).stripCtx(userMessage))).catch(() => {});
  // 27/12 : deux demandes dans un message → ce que le code sait faire est fait, le reste part au cerveau (avant : la 2e était oubliée en silence)
  const several = !imageBase64 && actor.ownerKey !== 'houari' && !/houari|karim|assoc/i.test(sessionId) && !inSandbox()
    ? await doSeveral(userMessage, sessionId).catch(() => null) : null;
  let res: OrchestratorResponse;
  if (several && !several.rest) res = { text: several.text, status: 'done' };
  else {
    res = await processMessageInner(several?.rest ?? userMessage, sessionId, textOnly, imageBase64, imageMime, actor);
    if (several && res?.text) { res.text = `${several.text}\n\n${res.text}`; }
  }
  if (several) { _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: res.text }); _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId }); }
  // 14/11 panier de compléments : liens accueil/Google → vraies pages produit (le code répare, le cerveau n'avait que l'accueil)
  try {
    const ha = await import('../integrations/health-advisor.js');
    if (res?.text && actor.ownerKey !== 'houari' && !sessionId.toLowerCase().includes('houari') && ha.isSupplementBuy(userMessage)) res.text = await ha.fixBasketLinks(res.text);
  } catch { /* garde la réponse telle quelle */ }
  return res;
}

async function doSeveral(raw: string, sessionId: string): Promise<{ text: string; rest: string } | null> {
  const M = await import('../integrations/multi-ask.js');
  if (M.splitAsks(raw).length < 2 || (await import('../integrations/open-question.js')).isOpenQuestion(raw)) return null;
  if (M.splitAsks(raw).every((await import('../integrations/depart.js')).aboutTrip)) return null;   // « je pars le … et je rentre le … » = une seule chose
  const { frCommand } = await import('../integrations/fr-commands.js');
  const r = await M.runAsks(raw, p => frCommand(p, sessionId));
  if (!r) return null;
  const text = r.done.map(d => d.text).join('\n\n');
  await saveConversationTurn(sessionId, 'user', r.done.map(d => d.ask).join(' ; ')).catch(() => {});
  await saveConversationTurn(sessionId, 'assistant', text).catch(() => {});
  console.log(`[multi] ${r.done.length} demande(s) faites par le code${r.rest ? ', reste pour le cerveau' : ''}`);
  return { text, rest: r.rest };
}

async function processMessageInner(
  userMessage:  string,
  sessionId:    string,
  textOnly    = false,
  imageBase64?: string,
  imageMime   = 'image/jpeg',
  actor:        OrgMember = DEFAULT_MEMBER,
): Promise<OrchestratorResponse> {

  const requestId     = nextRequestId();
  const source_channel = detectSourceChannel(sessionId);
  const guardLang     = guardLangFor(userMessage, actor);
  console.log(
    `[orch:${requestId}] source_channel=${source_channel} session=${sessionId} msg="${userMessage.slice(0, 80)}"`,
  );

  // ── Visage : qui est sur la photo ? (empreinte locale au VPS via le PC cloud, Kouider 27/10) ──
  // Telegram l'ajoute déjà (tgcall) ; caméra en direct : une fois toutes les 5 min, pas à chaque image
  if (imageBase64 && !userMessage.includes('[VISAGE')) {
    const hint = await faceHint(imageBase64, sessionId).catch(() => '');
    if (hint) userMessage = `${hint}\n${userMessage}`.trim();
  }
  // 06/12 : « décris-moi / tu me reconnais ? » → son portrait appris de ses photos FORME
  if (!/houari/i.test(sessionId)) {
    const ph = await import('../integrations/self-portrait.js').then(m => m.portraitHint(userMessage)).catch(() => '');
    if (ph) userMessage = `${ph}\n${userMessage}`.trim();
  }

  // 10/11 05h50 « je prie 5 demis déjà » (= pris) → « qu'Allah accepte ta prière » : faute de frappe corrigée avant tout cerveau
  userMessage = userMessage.replace(/\b(je|j'ai|j’ai)(\s+d[ée]j[àa])?\s+(prie|pri|prix|prit)\b(?=[^.?!\n]{0,25}?\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s*(demi|comprim|cachet|m[ée]doc))/gi, '$1$2 pris');

  // 1. Notifier "thinking" immédiatement
  _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId });

  // 1b. Conversation Engine V2 — normalize + entity extraction + pending action resolution
  const v2 = await preprocessMessage(userMessage, sessionId).catch(() => null);
  const effectiveMessage = v2?.processedMessage ?? userMessage;
  const v2ContextAddition = v2?.contextAddition ?? '';

  // 2. Construire le contexte + sauvegarder le message user en parallèle
  const actorUserId = actor.ownerKey === 'houari' || sessionId.toLowerCase().includes('houari') ? 'houari' : 'kouider';
  // Mode privé : rien n'est retenu (mémoire auto, apprentissage) et les messages seront effacés à la fin du mode
  const privateMode = await isPrivate(actorUserId, sessionId).catch(() => false);
  const sandbox = inSandbox();   // crash-test : ni mémoire auto ni apprentissage, sans la consigne du mode privé
  // 05/11 VITESSE : « j'ai bu 2 L », « j'ai pris 8 demis » mettaient 9-15 s alors que le code répond seul → le contexte
  // (agenda, flotte, mémoire, procédures…) se charge EN MÊME TEMPS que les raccourcis, attendu seulement si le cerveau répond.
  const ctxP = withKvSnapshot(() => buildContext(sessionId, effectiveMessage, actor, textOnly), `ctx:${actorUserId}`);   // 30/12 : lectures groupées
  ctxP.catch(() => {});
  // Rappels déclenchés par ce que dit Kouider/Houari (« quand je parle de la Clio, rappelle-moi le pneu »)
  // + procédures apprises qui concernent ce message, + tâches en attente de Houari
  const notesP = Promise.all([
    checkMentionIntentions(userMessage, actorUserId).catch(() => ''),
    proceduresContext(userMessage, actorUserId).catch(() => ''),
    openTasksContext(actorUserId).catch(() => ''),
  ]);
  await saveConversationTurn(sessionId, 'user', userMessage).catch((err: unknown) =>
    console.error('[orchestrator] user save error:', err),
  );
  // Auto-extract memory facts from user message (non-blocking, background)
  if (!privateMode && !sandbox) void autoExtractMemory(userMessage, actorUserId).catch(() => {});
  // Apprentissage automatique : relecture de la conversation 10 min après le dernier message
  if (!privateMode && !sandbox) noteOwnerTurn(sessionId, actorUserId);
  const pre: string[] = [];   // consignes du code pour le cerveau, la plus récente en tête (appliquées quand le contexte est prêt)

  // Inject V2 pending-action context into system extra if present
  // « 14 $ je rajoute sur Claude » (24/10) : le cerveau répondait « noté » sans rien enregistrer → plus d'alerte « crédit bas ».
  // Recharge Claude détectée ici, enregistrée pour de vrai dans À PAYER (solde estimé + alerte avant 0).
  const recharge = actorUserId === 'kouider' && !sandbox ? claudeRechargeAmount(userMessage) : null;
  if (recharge !== null) {
    const { updateBilling } = await import('../integrations/billing.js');
    const done = await updateBilling('anthropic', { balance: recharge }).catch(e => `échec : ${e instanceof Error ? e.message : e}`);
    pre.unshift(`[Système : recharge Claude de ${recharge} $ ENREGISTRÉE dans la page À PAYER (${done}). Confirme-le en une phrase ; je préviendrai Kouider quand il restera moins de 3 $.]`);
  }
  // « Ange gardien contact Fatima +32… » (28/10) : le cerveau ignorait la phrase et repartait sur la question d'avant
  // (heure d'arrivée d'un client) → contact jamais enregistré. Enregistré ici pour de vrai, sans dépendre du modèle.
  const angel = actorUserId === 'kouider' && !sandbox ? angelContactCommand(userMessage) : null;
  if (angel) {
    const { angelTool } = await import('../integrations/gps-life.js');
    const done = await angelTool({ action: 'contact', name: angel.name, number: angel.number }).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    // Réponse directe, sans le cerveau : même avec la consigne, il repartait sur une vieille question et envoyait des papiers clients
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // 🛠️ « oui atelier abc12 » : son accord avant toute modification du code
  const work = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/self-dev.js')).parseAtelier(userMessage) : null;
  if (work) {
    const done = await (await import('../integrations/self-dev.js')).answerAtelier(work).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // 😴 SOMMEIL par message (04/11) : « bonne nuit » le soir = coucher, 1er message du matin = réveil → nuit calculée
  if (actorUserId === 'kouider' && !sandbox) {
    const sleepReply = await (await import('../integrations/sleep-phone.js')).sleepFromMessage(userMessage).catch(() => null);
    if (sleepReply) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: sleepReply });
      saveConversationTurn(sessionId, 'assistant', sleepReply).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: sleepReply, status: 'done' };
    }
  }
  // 🚗 Qui est dans la voiture / vacances (04/11) : « je suis avec Houari », « on est en famille », « je suis en vacances »
  if (actorUserId === 'kouider' && !sandbox) {
    // 11/11 : « coupe le CarPlay » / « réactive le CarPlay » / « CarPlay à chaque démarrage »
    const car = await (await import('../integrations/car-voice-mode.js')).carVoiceCommand(userMessage).catch(() => null)
      ?? await (await import('../integrations/car-company.js')).companyFromMessage(userMessage).catch(() => null);
    if (car?.direct) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: car.reply });
      saveConversationTurn(sessionId, 'assistant', car.reply).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: car.reply, status: 'done' };
    }
  }
  // GPS de vie en phrases normales (« j'ai épargné 17 000 », « je pèse 78 », « départ 20 % », « où j'en suis de mes objectifs ? »)
  // → mis à jour pour de vrai par le code, réponse directe (le cerveau seul ne le faisait pas de façon fiable)
  // 02/12 « il n'est pas assez open » : une question à RÉFLÉCHIR (hypothèse, calcul, conseil…) ne prend aucun raccourci à réponse
  // figée (argent, GPS de vie, prix voiture, commandes) → le cerveau répond librement avec ses vrais chiffres (open-question.ts)
  const openQ = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/open-question.js')).isOpenQuestion(userMessage) : false;
  const lifeCmd = actorUserId === 'kouider' && !sandbox && !openQ ? (await import('../integrations/foresight.js')).parseLifeGoalCommand(userMessage) : null;
  if (lifeCmd) {
    const done = await (await import('../integrations/foresight.js')).runLifeGoalCommand(lifeCmd).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // ARGENT en phrases normales (02/11 : « hier j'ai fait 300 avec le snus, je suis à 2 400 en cash », « combien j'ai gagné hier ? »,
  // « quel jour je gagne le plus ? », « je suis à combien tout confondu ? ») → enregistré / calculé par le CODE sur ses vraies données
  // (le cerveau disait « ✅ Noté » sans rien noter, puis inventait « 7 950 € »)
  // RAPPELS / RDV / NE PAS DÉRANGER / SOMMEIL / SOIRÉE À DEUX en phrase normale (05/11 banc : mauvais outil ou faux « noté »)
  const codeActions: Array<{ name: string; success: boolean; result: string }> = [];   // 13/11 : actions faites par le CODE avant le cerveau → la garde « c'est fait sans outil » ne les bloque pas
  let worldChecked = false;   // 06/11 : le code a déjà cherché sur internet → la garde « pas d'outil = inventé » ne s'applique pas
  let codeHint = '';   // consigne du code (fr-commands) : remise aussi À CÔTÉ de la question (04/11 : noyée dans le système, ignorée)
  if (actorUserId === 'kouider' && !sandbox) {
    const fc = await (await import('../integrations/fr-commands.js')).frCommand(userMessage, sessionId).catch(() => null);
    if (fc?.direct && !openQ) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: fc.text });
      saveConversationTurn(sessionId, 'assistant', fc.text).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: fc.text, status: 'done' };
    }
    if (fc) codeHint = fc.text;
    if (fc) pre.unshift(`DÉJÀ FAIT / CONSIGNE DU CODE pour ce message : ${fc.text}\nNe relance pas le même outil ; réponds à Kouider avec ça (court).`);
  }
  // « MA JOURNÉE 8/10 » (05/11 banc : « c'est top » sans rien noter) → noté par le code ; s'il raconte plus, le cerveau répond aussi
  const dayNote = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/mon-esprit.js')).parseDayNote(userMessage) : null;
  if (dayNote) {
    const done = await (await import('../integrations/mon-esprit.js')).espritTool({ action: 'noter', score: dayNote.score, ...(dayNote.top ? { top: dayNote.top } : {}), ...(dayNote.famille ? { famille: dayNote.famille } : {}), ...(dayNote.date ? { date: dayNote.date } : {}) }).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    if (!dayNote.rest) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
    pre.unshift(`DÉJÀ FAIT PAR LE CODE (ne rappelle PAS esprit noter) : ${done}\nDis-le en une demi-phrase puis réponds chaleureusement à ce qu'il raconte (court, une question au plus).`);
  }
  // 18/12 : lien d'annonce AutoScout24 / 2ememain collé → lecture complète par le code (défauts, frais, prix conseillé, bénéfice final)
  if (actorUserId === 'kouider' && !sandbox) {
    const url = (await import('../integrations/flip.js')).adLink(stripCtx(userMessage));
    if (url) {
      const text = await (await import('../integrations/flip.js')).flipTool({ action: 'analyser', url });
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text });
      saveConversationTurn(sessionId, 'assistant', text).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text, status: 'done' };
    }
  }
  // PRIX D'UNE VOITURE (05/11 banc) : « la Clio 4 diesel on la loue combien ? » → « pas accès aux données » → lu dans la flotte
  if (actorUserId === 'kouider' && !sandbox && !openQ) {
    const cp = await import('../integrations/car-price-direct.js');
    const price = await cp.bestCarAnswer(userMessage).catch(() => null) ?? await cp.carPriceAnswer(userMessage).catch(() => null);
    if (price) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: price });
      saveConversationTurn(sessionId, 'assistant', price).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: price, status: 'done' };
    }
  }
  const prixCmd = actorUserId === 'kouider' && !sandbox && !privateMode ? (await import('../integrations/snus-prix.js')).parsePrix(userMessage) : null;
  if (prixCmd) {
    const done = await (await import('../integrations/snus-prix.js')).setPrix(prixCmd.normal, prixCmd.low, prixCmd.from).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  const moneyCmd = actorUserId === 'kouider' && !sandbox && !privateMode && !openQ ? (await import('../integrations/argent-direct.js')).parseMoneyCommand(userMessage) : null;
  if (moneyCmd) {
    const done = await (await import('../integrations/argent-direct.js')).runMoneyCommand(moneyCmd).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // 09/11 : apprentissage des refus d'appel — « tu peux m'appeler pour tout » le remet à zéro, « pourquoi tu m'appelles plus » l'explique
  if (actorUserId === 'kouider' && !sandbox && userMessage.length < 120) {
    const tt = userMessage.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const reset = /\btu peux (?:de nouveau |me |m )*(?:re)?appeler pour tout\b|\b(?:re)?appelle moi pour tout\b|\bremets? tous les appels\b/.test(tt);
    const why = !reset && /\bpourquoi tu (?:ne )?(?:m |me )?appelles? (?:plus|pas)\b|\bquels? appels? (?:tu as |t as )?coupe/.test(tt);
    if (reset || why) {
      const ac = await import('../notifications/auto-call.js');
      const done = reset ? await ac.resetCallLearning() : `📞 Ce que j'ai appris de tes réponses à mes appels :\n${await ac.callLearningText()}\n\nAprès 3 refus de suite pour un même sujet, je te l'écris au lieu de sonner (jamais pour l'urgent). Dis « tu peux m'appeler pour tout » pour tout remettre.`;
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
  }
  const callRule = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/kouider-dossier.js')).parseCallRule(userMessage) : null;
  if (callRule) {   // 09/11 : « le lundi tu m'appelles jamais » → le cerveau avait répondu sur la séance de sport, rien retenu
    const done = await (await import('../integrations/kouider-dossier.js')).runCallRule(callRule).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  const sportMove = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/sport-coach.js')).parseSportMove(userMessage) : null;
  if (sportMove) {   // 09/11 : le changement d'heure de la semaine est fait par le code, réponse = ce qui a vraiment changé
    const sc = await import('../integrations/sport-coach.js');
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
    const done = await sc.moveSportTime(sportMove.week ? { start: sportMove.start, week: true } : sportMove.weekday != null ? { start: sportMove.start, weekday: sportMove.weekday } : { start: sportMove.start, date: tomorrow }).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // LIBERTÉ en phrase normale (03/11 : « Je pris 6 demi aujourd'hui » → le cerveau a noté 6 DATTES dans le compteur calories)
  // → la prise est notée par le CODE dans Liberté, réponse directe
  // 28/11 « Augmente le programme à 4 demi autorisé » → le cerveau a répondu « c'est mis à jour » sans rien changer → fait par le CODE
  const allowRaise = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/liberte.js')).parseAllowRaise(userMessage) : null;
  if (allowRaise) {
    const lib = await import('../integrations/liberte.js');
    const done = await lib.liberteTool({ action: 'autoriser', n: allowRaise }, 'kouider').catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // 25/12 : « je prolonge… et annule les séances » → plan prolongé par le CODE,
  // confirmé à part (le cerveau l'avait oublié dans sa réponse), puis le cerveau fait le reste de la demande
  const keepDose = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/liberte.js')).parseKeepDose(userMessage) : null;
  if (keepDose) {
    const done = await (await import('../integrations/liberte.js')).liberteTool({ action: 'prolonger', n: keepDose, malade: /malade|gu[ée]ri|r[ée]tabli/i.test(stripCtx(userMessage)) }, 'kouider').catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    if (/s[ée]ance|sport|salle|agenda|rappel|travail|r[ée]veil|alarme|rdv|rendez|envoi|appelle/i.test(stripCtx(userMessage))) {
      await import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(done, undefined, 'kouider', undefined, true)).catch(() => {});
      pre.unshift(`DÉJÀ FAIT PAR LE CODE et déjà confirmé à part sur Telegram (n'appelle PAS liberte, n'en reparle pas) : ${done}\nOccupe-toi seulement du RESTE de son message.`);
    } else {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
  }
  // 01/01/2027 « je repousse Liberté tant que je suis pas guéri » (sans chiffre) → pause par le CODE
  const gel = actorUserId === 'kouider' && !sandbox && !keepDose ? (await import('../integrations/liberte-pause.js')).parsePause(userMessage) : null;
  if (gel) {
    const lib = await import('../integrations/liberte.js');
    const done = await (gel === 'on' ? lib.pauseLiberte() : lib.resumeLiberte()).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    if (done) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
  }
  // 01/01/2027 « mon but 2027 : … » → gardé par le CODE, lu ensuite par tous les cerveaux
  const but = actorUserId === 'kouider' && !sandbox ? (await import('../integrations/nouvelle-annee.js')).parseBut(userMessage) : null;
  if (but) {
    const done = await (await import('../integrations/nouvelle-annee.js')).setBut(but).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // 30/12 : boutons de confirmation par le CODE
  if (actorUserId === 'kouider' && !sandbox && (await import('../integrations/liberte.js')).parseFinish(userMessage)) {
    const done = await (await import('../integrations/liberte.js')).askFinish().catch(() => '');
    if (done) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
  }
  const medCmd = actorUserId === 'kouider' && !sandbox && !keepDose ? (await import('../integrations/liberte.js')).parseMedTake(userMessage) : null;
  if (medCmd?.rest) {
    // Il dit autre chose que la prise (moral, travail…) : le code note, le cerveau RÉPOND à ce qu'il vit
    const done = await (await import('../integrations/liberte.js')).runMedTake(medCmd).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    // 04/11 banc : le cerveau dramatisait (« rentre chez toi », journée dure lancée tout seul) → s'il ne dit QUE son ressenti
    // (aucune demande), le soutien est écrit sans outils, cadré, et la réponse part directement
    const feel = userMessage.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/\b(marre|moral|peux plus|peut plus|en peux|fatigu|crev|epuis|stress|dur|deprim|triste|craque|ras le bol|ras-le-bol|travail|boulot|taf)\b/.test(feel)
        && !/\b(rappelle|envoie|ajoute|mets|appelle|note|cherche|reserve|annule|programme|dis a|previens)\b/.test(feel)) {
      const { ai } = await import('../integrations/ai-util.js');
      const support = await ai(`Kouider (ton ami, tu le tutoies, darija oranaise légère possible) t'écrit : « ${stripCtx(userMessage).slice(0, 400)} ».
Sa prise est déjà notée. Réponds en 3 phrases maximum, comme un ami proche : montre que tu comprends ce qu'il ressent (le travail, la fatigue), rappelle-lui avec une phrase concrète qu'il tient le coup et pourquoi il fait tout ça (sa femme, Ibrahim, leur avenir à Oran), puis UNE question douce pour qu'il en parle.
INTERDIT : lui dire de rentrer chez lui ou de quitter le travail, proposer d'appeler quelqu'un, dramatiser, faire la morale sur le comprimé, donner des chiffres de dose, liste ou titre.`, { max: 400, emergency: 'chat' }).catch(() => '');
      if (support.trim()) {
        const text = `${done}\n\n${support.trim()}`;
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text });
        saveConversationTurn(sessionId, 'assistant', text).catch(() => {});
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text, status: 'done' };
      }
    }
    pre.unshift(`DÉJÀ FAIT PAR LE CODE pour ce message (ne rappelle PAS liberte prise) : ${done}\n« prie / pri / prix / prit » dans son message = il a PRIS (faute de frappe), JAMAIS une prière. Dis-le en une demi-phrase au plus (sans chiffres en liste), puis réponds VRAIMENT à ce qu'il dit d'autre : son moral, sa fatigue, son travail. Comme un ami proche, chaleureux, sans juger ni faire la morale sur le comprimé : montre que tu as compris ce qu'il ressent, une phrase de soutien concrète, et une seule question pour qu'il en parle. Court, pas de liste, pas de titre. NE DRAMATISE PAS (04/11 banc : « rentre chez toi », « on appelle quelqu'un pour venir te chercher ») : il est au travail et va finir sa journée ; pas de conseil de partir, pas d'appel à la famille, aucun outil (ni family_care ni pause) sauf s'il le demande ; 3-4 phrases max.`);
  } else if (medCmd) {
    const done = await (await import('../integrations/liberte.js')).runMedTake(medCmd).catch(e => `❌ échec : ${e instanceof Error ? e.message : e}`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
    saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: done, status: 'done' };
  }
  // « vérifie si ClientH a bien son permis » = lecture seule : get_client_document n'envoie rien (le modèle oubliait send:false)
  const { setDocReadOnly } = await import('../integrations/tool-executor.js');
  setDocReadOnly(sessionId, /v[ée]rifi|regarde|est-ce qu|a bien|existe|il y a|c'est quand|quelle heure|valide|expir/i.test(userMessage)
    && !/envoi|envoy|montre|transf|partage|donne|fais.?voir|photo/i.test(userMessage));
  // SPORT annulé en phrase normale (03/11 : « annulé ma séance de sport de demain je me repose » → le cerveau a dit
  // « ✅ annulée » sans appeler l'outil, la séance restait dans l'agenda) → fait par le CODE, le cerveau reçoit le résultat
  const sportCancel = actorUserId === 'kouider' && !sandbox ? await import('../integrations/sport-coach.js').then(async m => m.parseSportCancel(userMessage) ?? await m.sportCancelAgain(userMessage)).catch(() => null) : null;
  if (sportCancel) {
    const r = await (await import('../integrations/sport-coach.js')).runSportCancel(sportCancel, userMessage)
      .then(x => { sportCancel.date = x.date; return x.text; })   // « demain » à 00h10 = le jour de son réveil
      .catch(e => `❌ échec de l'annulation : ${e instanceof Error ? e.message : e}`);
    // 23/11 Kouider : « je vais pas à la salle demain mais il faut quand même qu'il me fasse des exercices maison »
    const homeTxt = !/^❌/.test(r) && sportCancel.reason !== 'malade' && sportCancel.date >= (await import('../integrations/morning-routine.js')).localNow().date
      ? await import('../integrations/forme-home.js').then(async h => `\n\n${h.homeSessionText(await h.homeSessionFor(sportCancel.date))}`).catch(() => '') : '';
    if (!/^❌/.test(r)) codeActions.push({ name: 'sport_coach', success: true, result: `${r}${homeTxt ? `${homeTxt}\n(→ donne-lui cette séance maison telle quelle)` : ''}` });
    // 21/11 7h27 : « Je pas été m'entraîner aujourd'hui annulé ma séance » → séance bien annulée par le code, mais le cerveau
    // a répondu « comme demain c'est ton jour de repos… » sans jamais dire « annulée ». Message court = juste l'annulation
    // → le CODE répond lui-même, clair et sûr.
    const own = userMessage.replace(/\[[^\]]*\]/g, ' ').trim();
    if (!/^❌/.test(r) && own.length <= 140 && !own.includes('?')) {
      // 30/11 « annule la séance de demain car j'ai un rdv à l'ONE » → le RDV n'est plus ignoré (heure demandée ou mis dans l'agenda)
      const rdvTxt = await import('../integrations/coeur-humain.js').then(m => m.rdvFromCancel(userMessage, sportCancel.date)).catch(() => '');
      const msg = r + (rdvTxt ? (rdvTxt.startsWith('\n') ? rdvTxt : `\n\n${rdvTxt}`) : '') + homeTxt;
      console.log(`[orch:${requestId}] SPORT_CANCEL code reply ${sportCancel.date}`);
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
      saveConversationTurn(sessionId, 'assistant', msg, { tools: ['sport_coach ✅'] }).catch(() => {});
      if (!textOnly) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(msg, sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: msg, status: 'done' };
    }
    pre.unshift(`DÉJÀ FAIT PAR LE CODE pour ce message (ne rappelle PAS sport_coach skip/rest pour ce jour) : ${r}\nConfirme-le-lui en une phrase avec CE résultat exact, puis réponds au reste de son message.`);
  }
  // 11/12 TOUR DE TAILLE (« taille 91 », réponse au rappel du dimanche) → noté par le CODE dans FORME, réponse directe
  if (actorUserId === 'kouider' && !imageBase64) {
    const fm = await import('../integrations/forme.js');
    const cm = fm.parseWaist(userMessage);
    if (cm != null) {
      if (sandbox) {
        codeActions.push({ name: 'forme', success: true, result: '✅ (banc) tour de taille noté par le code' });
        pre.unshift(`DÉJÀ FAIT PAR LE CODE : tour de taille ${cm} cm noté dans FORME (banc). Ne rappelle PAS forme. Confirme en une phrase.`);
      } else {
        const msg = await fm.formeTool({ action: 'log', kind: 'measures', measures: { taille: cm } }).catch(e => `❌ ${e instanceof Error ? e.message : e}`);
        console.log(`[orch:${requestId}] WAIST code-logged ${cm} cm`);
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
        saveConversationTurn(sessionId, 'assistant', msg, { tools: ['forme ✅'] }).catch(() => {});
        if (!textOnly) {
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
          await streamAudioSentences(msg, sessionId);
          _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
        }
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text: msg, status: 'done' };
      }
    }
  }
  // 09/12 REPAS dit en phrase (« Je manger une salade… ») → enregistré par le CODE : le cerveau gratuit de secours répondait
  // « c'est noté, c'est enregistré » sans appeler forme meal_text (contrôle de nuit 08/12) → repas perdu du compteur.
  if (actorUserId === 'kouider' && !imageBase64) {
    const ff = await import('../integrations/forme-food.js');
    const meal = ff.isMealReport(userMessage);
    if (meal && !(await import('../integrations/liberte.js')).looksLikeMedText(meal)) {
      if (sandbox) {
        codeActions.push({ name: 'forme', success: true, result: '✅ (banc) repas enregistré par le code' });
        pre.unshift('DÉJÀ FAIT PAR LE CODE : ce repas est enregistré dans FORME (banc de test). Ne rappelle PAS forme meal_text. Confirme en une phrase courte, sans inventer de détail ni de chiffre.');
      } else {
        // coach:true → la fiche + le mot du coach partent sur Telegram (comme une photo de plat) ; le code répond court, sans cerveau
        // (le cerveau gratuit de secours ignorait la consigne : « Miam, ça a l'air bon ! » sans dire que c'était noté)
        const r = await ff.logMealText('kouider', meal, undefined, undefined, { coach: 'later' }).catch(e => { console.warn('[meal-code]', e instanceof Error ? e.message : e); return null; });
        if (r && /^(?:✅|ℹ️)/.test(r.message)) {
          // doublon (même repas déjà noté il y a < 5 min) : le message du compteur suffit
          ff.codeMeal.at = Date.now(); ff.codeMeal.message = r.message;
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: r.message });
          saveConversationTurn(sessionId, 'assistant', r.message, { tools: ['forme ✅'] }).catch(() => {});
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: r.message, status: 'done' };
        }
        if (r) {
          ff.codeMeal.at = Date.now(); ff.codeMeal.message = r.message;
          const tgOn = sessionId.startsWith('telegram') || (await import('../integrations/turn-channel.js')).turnChannel() === 'telegram';
          const msg = (await import('../integrations/human-style.js')).mealSaid(r.meal, r.budget.left) + (tgOn ? '' : ' Le détail et mon conseil arrivent sur ton Telegram.');
          console.log(`[orch:${requestId}] MEAL code-logged + code reply « ${meal.slice(0, 60)} »`);
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
          saveConversationTurn(sessionId, 'assistant', msg, { tools: ['forme ✅'] }).catch(() => {});
          if (!textOnly) {
            _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
            await streamAudioSentences(msg, sessionId);
            _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
          }
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: msg, status: 'done' };
        }
      }
    }
  }
  // 30/11 CŒUR HUMAIN : avec qui il est, RDV sans heure (texte / vocal / photo), fiches des gens + agenda, nouvelles à prendre, ressentis
  if (actorUserId === 'kouider') {
    const h = await import('../integrations/coeur-humain.js').then(m => m.humanTurn(userMessage, { sessionId, imageBase64, imageMime, privateMode, sandbox })).catch(e => { console.warn('[coeur]', e instanceof Error ? e.message : e); return null; });
    if (h?.done && !/^❌/.test(h.done)) codeActions.push({ name: 'coeur', success: true, result: h.done });
    // juste l'heure (« c'est à 10h », photo de la convocation) → le code répond seul, même si les cerveaux sont saturés
    const ownH = userMessage.replace(/\[[^\]]*\]/g, ' ').trim();
    if (h?.done && ownH.length <= 80 && !ownH.includes('?')) {
      const msg = /^❌/.test(h.done) ? h.done : `${h.done} 👍`;
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
      saveConversationTurn(sessionId, 'assistant', msg, { tools: ['coeur ✅'] }).catch(() => {});
      if (!textOnly) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(msg, sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: msg, status: 'done' };
    }
    if (h?.notes) pre.push(h.notes);
    for (const x of [...(h?.pre ?? [])].reverse()) pre.unshift(x);
  }
  // 03/11 question de conseil → réponse « comme ChatGPT » (personnalisée FORME, illustrée, format Telegram propre). La consigne
  // va À CÔTÉ de sa question : noyée dans le prompt système, le cerveau gratuit l'ignorait (### bruts, aucun chiffre à lui).
  const ctx = await ctxP;
  if (privateMode) ctx.systemExtra = `MODE PRIVÉ ACTIF : n'enregistre RIEN en mémoire (remember_info, learn_rule…) sauf si l'utilisateur le demande explicitement dans ce message.\n\n${ctx.systemExtra ?? ''}`.trim();
  const extraNotes = (await notesP).filter(Boolean).join('\n\n');
  if (extraNotes) ctx.systemExtra = `${extraNotes}\n\n${ctx.systemExtra ?? ''}`.trim();
  if (pre.length) ctx.systemExtra = `${pre.join('\n\n')}\n\n${ctx.systemExtra ?? ''}`.trim();
  if (actorUserId === 'kouider' && !(sessionId.startsWith('voice_') && !textOnly)) {
    const [rich, health, world, week, alg, lib, open, garantie] = await Promise.all([   // 02/12 : ordre = ordre des promesses (world et health étaient inversés)
      import('../integrations/rich-answer.js').then(m => m.richAnswerHint(userMessage)).catch(() => ''),
      // 11/11 « quelle protéine / créatine prendre, quel complément pour moi » → tout son dossier santé à côté de la question
      import('../integrations/health-advisor.js').then(m => m.healthAdvisorHint(userMessage)).catch(() => ''),
      import('../integrations/world-facts.js').then(m => m.worldFactsHint(userMessage)).catch(() => ''),   // 06/11 recherche faite par le code
      // 13/11 « mauvaise semaine, adapte la semaine prochaine », « la librairie fermée par la police, je m'y sens mal » → semaine replanifiée + coach + article
      import('../integrations/coach-week.js').then(m => m.weekCoachHint(userMessage, { sandbox })).catch(() => ({ hint: '', acted: false })),
      // 15/11 « rester en Belgique ou partir vivre en Algérie, quand ? » → son plan calculé (plus de seuils inventés)
      import('../integrations/algerie-plan.js').then(m => m.algerieAdviceHint(userMessage)).catch(() => ''),
      // 15/11 « je n'arrive plus à baisser mes médicaments » → statut Liberté réel + prochaine baisse, à côté de sa phrase
      import('../integrations/liberte.js').then(m => m.liberteStruggleHint(userMessage)).catch(() => ''),
      import('../integrations/open-question.js').then(async m => m.clientPointHint(userMessage) || (openQ ? await m.openQuestionHint(userMessage) : '')).catch(() => ''),
      import('../integrations/achats.js').then(m => m.garantieHint(userMessage)).catch(() => ''),   // 20/12 date de garantie inventée
    ]);
    if (week.acted) codeActions.push({ name: 'sport_coach', success: true, result: '✅ semaine prochaine replanifiée par le code' });
    // 15/11 : chiffres fournis par le code (statut Liberté, plan Algérie, dossier santé) = vérifiés → pas remplacés par « pas accès aux données »
    // 02/12 : question ouverte (hypothèse, calcul, conseil) = un raisonnement, pas une donnée inventée → pas remplacé par « pas accès aux données »
    worldChecked = /RÉSULTATS RECHERCHE INTERNET/.test(world) || !!lib || !!alg || !!health || !!open;
    const last = ctx.messages[ctx.messages.length - 1];
    const hint = [codeHint, garantie, open, week.hint, lib, alg, world, health, rich].filter(Boolean).join('\n\n');
    if (hint && last && last.role === 'user' && typeof last.content === 'string') last.content = `${last.content}\n\n[Consigne pour ta réponse, pas un message de Kouider :\n${hint}]`;
  }
  if (v2ContextAddition) {
    ctx.systemExtra = `${v2ContextAddition}\n\n${ctx.systemExtra ?? ''}`.trim();
  }

  // ── Admin confirmation gate (V2) ─────────────────────────────────────────
  // Hard gate: delete/destructive actions require explicit confirm before Claude runs
  if (v2?.entities.isAdminAction && v2.entities.action === 'delete' && !v2.pendingResolved) {
    const clientHint = v2.entities.clientName ? ` pour **${v2.entities.clientName}**` : '';
    const carHint    = v2.entities.carName    ? ` (${v2.entities.carName})`           : '';
    await setPendingAction(sessionId, {
      type:       'delete_confirm',
      clientName: v2.entities.clientName ?? undefined,
      carName:    v2.entities.carName    ?? undefined,
      metadata:   { originalMessage: userMessage },
    });
    const confirmMsg = `⚠️ Action de suppression détectée${clientHint}${carHint}.\n\nConfirme avec **oui** pour procéder, ou **non** pour annuler.`;
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: confirmMsg });
    saveConversationTurn(sessionId, 'assistant', confirmMsg).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: confirmMsg, status: 'done' };
  }

  // ── Early tool-availability gate ─────────────────────────────────────────
  // Blocks requests that require unavailable APIs (e.g. TikTok without Apify key)
  // BEFORE invoking Claude — prevents any chance of hallucinated data.
  const earlyBlock = earlyToolAvailabilityCheck(effectiveMessage, requestId);
  if (earlyBlock) {
    console.log(`[orch:${requestId}] EARLY_BLOCK tool_unavailable`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: earlyBlock });
    saveConversationTurn(sessionId, 'assistant', earlyBlock).catch(() => {});
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: earlyBlock, status: 'done' };
  }

  // ── Cache image in Redis so tool-executor can access it ────────────────────
  if (imageBase64) {
    redis.set(`session:image:${sessionId}`, JSON.stringify({ base64: imageBase64, mime: imageMime }), 'EX', 300).catch(() => {});
  }
  // Mémoire photographique : chaque photo envoyée par Kouider (pas la caméra en direct) est rangée et retrouvable
  if (imageBase64 && actorUserId === 'kouider' && !privateMode && !sandbox
      && !(sessionId.startsWith('voice_') && !userMessage.includes('[Photo envoyée par écrit sur Telegram'))) {
    const caption = userMessage.replace(/\[VISAGE[^\]]*\]/g, '').trim();
    void import('../integrations/photo-memory.js').then(m => m.rememberPhoto(imageBase64, imageMime, caption)).catch(() => {});
  }

  // 01/01 : capture d'un message reçu → examen complet par le code (faits, avis, réponse en brouillon), quel que soit le cerveau du moment
  if (actorUserId === 'kouider' && !privateMode && !sandbox
      && (!imageBase64 || !sessionId.startsWith('voice_') || userMessage.includes('[Photo envoyée par écrit sur Telegram'))) {
    const { stripCtx } = await import('../integrations/strip-ctx.js'), said = stripCtx(userMessage);
    const checked = await import('../integrations/message-check.js').then(m => imageBase64 ? m.examinePhoto(imageBase64, imageMime ?? 'image/jpeg', said, sessionId) : m.examineAgain(said, sessionId))
      .catch(e => { console.warn('[message-check]', e instanceof Error ? e.message : e); return null; });
    if (checked) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: checked });
      saveConversationTurn(sessionId, 'assistant', checked, { tools: ['examine_message ✅'] }).catch(() => {});
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: checked, status: 'done' };
    }
  }

  // ── Inspection pre-check (photo + état avant/après keywords) — véhicule OU bien ─
  const INSPECTION_BEFORE_RE = /[eé]tat\s+(v[eé]hicule|voiture|bien|appartement|maison|villa|avant)|inspection\s+(avant|initiale|d[eé]part)|d[eé]part\s+v[eé]hicule|[eé]tat\s+des\s+lieux.*(entr[eé]e|avant)?|entr[eé]e\s+locataire/i;
  const INSPECTION_AFTER_RE  = /retour\s+(v[eé]hicule|bien)|v[eé]rifie?\s+retour|[eé]tat\s+(retour|apr[eè]s|fin)|inspection\s+(retour|apr[eè]s|fin)|[eé]tat\s+des\s+lieux.*(sortie|apr[eè]s)|sortie\s+locataire/i;
  const PROPERTY_RE = /\b(bien|appartement|appart|studio|maison|villa|local|immeuble|f[2-5]\b|[eé]tat\s+des\s+lieux|locataire|logement)\b/i;
  if (imageBase64 && (INSPECTION_BEFORE_RE.test(userMessage) || INSPECTION_AFTER_RE.test(userMessage))) {
    const isBefore = INSPECTION_BEFORE_RE.test(userMessage) && !INSPECTION_AFTER_RE.test(userMessage);
    const isProperty = PROPERTY_RE.test(userMessage) &&
      !/(?:Clio|Logan|Duster|Sandero|Polo|Peugeot|Symbol|M[eé]gane|Kangoo|Picasso|Golf|Berlingo|v[eé]hicule|voiture)/i.test(userMessage);
    const clientM  = userMessage.match(/(?:de|pour|client|locataire)\s+([A-ZÀ-Öa-zà-öéèêëàâùûüîïœ]+(?:\s+[A-ZÀ-Öa-zà-öéèêëàâùûüîïœ]+)?)/i);
    const carM     = userMessage.match(/(?:Clio|Logan|Duster|Sandero|Polo|Peugeot|Symbol|Mégane|Megane|Kangoo|Picasso|Golf|Renault|Volkswagen|Dacia|Hyundai|Kia|Toyota|Citroën|Ford|Fiat|Seat|Skoda|Berlingo)[^\s,]*/i);
    const propM    = userMessage.match(/(?:appartement|appart|studio|maison|villa|local|immeuble|logement|bien)[^,.]*/i);
    const clientName = clientM?.[1] ?? 'Inconnu';
    const subject    = isProperty ? (propM?.[0]?.trim() ?? 'Bien') : (carM?.[0] ?? 'Véhicule');
    const ownerKey   = actor.ownerKey ?? 'kouider';
    console.log(`[inspection] kind=${isProperty ? 'property' : 'vehicle'} type=${isBefore ? 'before' : 'after'} client=${clientName} subject=${subject}`);
    try {
      const imgs = [{ base64: imageBase64, mime: imageMime }];
      const result = isProperty
        ? (isBefore
            ? await savePropertyBeforeState(clientName, subject, imgs, ownerKey)
            : await savePropertyAfterState(clientName, subject, imgs, ownerKey))
        : (isBefore
            ? await saveBeforeState(clientName, subject, imgs, ownerKey)
            : await saveAfterState(clientName, subject, imgs, ownerKey));
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: result.message });
      saveConversationTurn(sessionId, 'assistant', result.message).catch(() => {});
      if (!textOnly) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(result.message, sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: result.message, status: 'done' };
    } catch (e) {
      console.error('[vehicle-inspection] error:', e);
    }
  }

  // ── Garde-fou SCAN PIÈCE D'IDENTITÉ / PERMIS (photo + mot-clé) ────────────────
  // Photo d'un permis/passeport → OCR + calcul âge + contrôle assurance (≥35) + validité.
  // tolère les typos: passeport/passport/pasport/paseport, permis, carte/pièce d'identité, CIN
  const ID_SCAN_RE = /\b(permis|pas+e?port|(carte|pi[èe]ce).{0,4}identit|cin)\b/i;
  // 16/11 : les raccourcis photo ne lisent que SES mots, pas les consignes [entre crochets] ajoutées par le code
  // (« Tu voit une différence » + 3 photos du corps → retouche lancée à cause de « « modifie mon agenda » » du contexte ne-pas-déranger).
  const ownWords = userMessage.replace(/\[[^\]]*\]/g, ' ').trim();
  markCorrectionTurn(sessionId, userMessage);   // 28/11 : message modifié dans Telegram → un nouveau rappel remplace l'ancien

  // ── Surnoms / mots interdits (21/11) : « Plus jamais tu m'appelle mon rebeu » était compris comme « ne m'appelle plus
  // au téléphone » → réponse fausse puis « ⚠️ Je n'ai pas exécuté cette action ». Le CODE comprend et enregistre.
  const bw = await import('./banned-words.js');
  const bannedList = await bw.loadBanned().catch(() => [] as string[]);
  const banReq = !imageBase64 && actorUserId === 'kouider' ? bw.detectBanRequest(ownWords) : null;
  if (banReq) {
    const msg = sandbox ? `Compris, je ne t'appellerai plus jamais « ${banReq.word} ».` : await bw.applyBanRequest(banReq).catch(() => `Compris, je ne t'appellerai plus jamais « ${banReq.word} ».`);
    console.log(`[orch:${requestId}] BANNED_WORD pre-route ${banReq.kind} "${banReq.word}"`);
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
    saveConversationTurn(sessionId, 'assistant', msg).catch(() => {});
    if (!textOnly) {
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
      await streamAudioSentences(msg, sessionId);
      _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
    }
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: msg, status: 'done' };
  }
  if (bannedList.length && actorUserId === 'kouider') ctx.systemExtra = `${bw.bannedFact(bannedList)}\n\n${ctx.systemExtra ?? ''}`.trim();

  // ── Raccourci ALARME iPhone (18/11) : « mets une alarme à 23h59 » ─────────────
  // Le cerveau de secours (Claude sans crédit, Gemini 503) avait créé un RAPPEL au lieu de l'alarme.
  // Ici le code met l'alarme dans la file du raccourci « Dzaryx Faire », quel que soit le modèle.
  const ALARM_RE = /^\s*(?:(?:mets?|mettre|r[èe]gle|programme|cr[ée]e|ajoute|fais)(?:[- ]moi)?\s+(?:une\s+|l'|un\s+|mon\s+|mes\s+|des\s+|les\s+)?(?:alarme|r[ée]veil)s?|r[ée]veille[- ]moi)\s+(?:demain\s+(?:matin\s+)?)?(?:à|a|pour)\s+(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*(?:demain(?:\s+matin)?)?\s*[.!]?\s*$/i;
  const alarmM = !imageBase64 ? ALARM_RE.exec(ownWords) : null;
  if (alarmM) {
    try {
      const ia = await import('../integrations/iphone-actions.js');
      if (ia.phoneAllowed(sessionId)) {
        const r = await ia.queuePhoneAction({ action: 'alarm', time: `${alarmM[1]}:${alarmM[2] ?? '00'}` });
        if (typeof r !== 'string') {
          const msg = `C'est fait ⏰ ${r.series ? `${r.series.split(', ').length} alarmes sur ton iPhone : ${r.series.replace(/:/g, 'h')}` : `alarme à ${(r.time ?? '').replace(':', 'h')} sur ton iPhone`}. ${r.series ? "Elles se créent" : "Elle se crée"} dès que tu fermes Telegram.`;
          console.log(`[orch:${requestId}] ALARM pre-route time=${r.time}`);
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: msg });
          saveConversationTurn(sessionId, 'assistant', msg).catch(() => {});
          if (!textOnly) {
            _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
            await streamAudioSentences(msg, sessionId);
            _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
          }
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: msg, status: 'done' };
        }
      }
    } catch (e) {
      console.error(`[orch:${requestId}] ALARM pre-route failed:`, e);
    }
  }

  if (imageBase64 && ID_SCAN_RE.test(ownWords)) {
    const isPermis = /permis|license|licence/i.test(ownWords);
    console.log(`[orch:${requestId}] ID_SCAN pre-route isPermis=${isPermis}`);
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: '📋 Lecture du document…' });
    try {
      const buf = Buffer.from(imageBase64, 'base64');
      const scanRes = await scanIdentity(buf, imageMime, isPermis, sessionId);
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: scanRes });
      saveConversationTurn(sessionId, 'assistant', scanRes).catch(() => {});
      if (!textOnly && scanRes.length > 0) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(scanRes, sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: scanRes, status: 'done' };
    } catch (e) {
      console.error(`[orch:${requestId}] ID_SCAN pre-route failed:`, e);
    }
  }

  // ── Garde-fou ÉDITION D'IMAGE (photo jointe + intention de retouche) ──────────
  // Quand une photo est envoyée avec une demande de modification, on appelle
  // DIRECTEMENT gpt-image-1 edit — Claude ne peut plus se tromper d'outil
  // (avant: il piochait une photo stock via search_images).
  const EDIT_IMG_RE    = /\b(modifie|modifier|[ée]dite|edite|retouche|retoucher|enl[èe]ve|enlever|transforme|remplace|mets?[- ]?(moi|nous|le|la|les)|change\s+(le\s+|mon\s+|ma\s+|mes\s+)?(fond|d[ée]cor|arri[èe]re|visage|couleur|t[êe]te|coiffure))\b/i;
  const SUBJECT_EDIT_RE = /\b(enl[èe]ve|enlever|rends?[- ]?moi|rajeuni|vieilli|barbe|cheveux|coiffure|lunettes?|b[ée]ret|chapeau|casquette|maquillage|visage|peau|sourire|costume|habille)\b/i;
  const SCENE_RE        = /\b(fond|d[ée]cor|arri[èe]re|plage|ville|nuit|coucher|paysage|montagne|d[ée]sert|neige|for[êe]t|studio|mur|piscine|bureau|rue|route)\b/i;
  if (imageBase64 && EDIT_IMG_RE.test(ownWords)
      && !INSPECTION_BEFORE_RE.test(ownWords) && !INSPECTION_AFTER_RE.test(ownWords)) {
    // garantir que l'image est bien en cache (le set plus haut n'est pas attendu)
    await redis.set(`session:image:${sessionId}`, JSON.stringify({ base64: imageBase64, mime: imageMime }), 'EX', 300).catch(() => {});
    const styleEdit = (SUBJECT_EDIT_RE.test(ownWords) || !SCENE_RE.test(ownWords)) ? 'realistic' : 'background_only';
    console.log(`[orch:${requestId}] IMAGE_EDIT pre-route style=${styleEdit} msg="${userMessage.slice(0, 60)}"`);
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: '🎨 Retouche image (gpt-image-1)…' });
    try {
      const editRes = await executeImageToImage({ prompt: ownWords, style: styleEdit, strength: 0.5 }, sessionId);
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: editRes });
      saveConversationTurn(sessionId, 'assistant', editRes).catch(() => {});
      if (!textOnly && editRes.length > 0) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(editRes.replace(/https?:\/\/\S+/g, ''), sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: editRes, status: 'done' };
    } catch (e) {
      console.error(`[orch:${requestId}] IMAGE_EDIT pre-route failed:`, e);
      // continue vers le flux normal en cas d'échec inattendu
    }
  }

  // 🎭 Entraînement à la vente + 🛣️ chemin des clients (30/12) : après toutes les commandes (repas, argent, rappels…), donc une partie ouverte ne les bloque jamais
  if (actorUserId === 'kouider' && !sandbox && !imageBase64) {
    const V = await import('../integrations/vente-coach.js'), C = await import('../integrations/conseiller.js'), B = await import('../integrations/bord.js'), E = await import('../integrations/etude-voiture.js'), G = await import('../integrations/conge.js'), M = await import('../integrations/forme-menu.js'), menu = M.parseMenu(ownWords), ask = V.parseVente(ownWords), per = B.parseBord(ownWords), etude = E.parseEtude(ownWords), conge = G.parseConge(ownWords);
    const done = await (etude ? Promise.resolve(E.lancerEtude(etude)) : conge ? G.congeText(conge) : menu ? M.menuText(menu) : per ? B.bordText(per) : ask === 'start' ? V.startVente() : ask ? V.venteProgres() : C.parseParcours(ownWords) ? C.parcoursText() : V.venteTurn(ownWords)).catch(e => { console.warn('[vente]', e instanceof Error ? e.message : e); return null; });
    if (done) {
      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: done });
      saveConversationTurn(sessionId, 'assistant', done).catch(() => {});
      if (!textOnly) { _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId }); await streamAudioSentences(done, sessionId); _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId }); }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: done, status: 'done' };
    }
  }

  // ── Multi-Agent path — cross-domain analysis ─────────────────────────────
  // 04/12 : « Lance l'escouade pour devenir riche » partait en multi-agents (texte inventé, AUCUN outil) parce que le test lisait
  // aussi le bloc de notifications injecté (FIK, stratégie, Oran…). On ne teste que SES mots, et une demande d'escouade va à l'outil.
  if (!imageBase64 && !/\bescouade|squad\b/i.test(ownWords) && needsMultiAgent(ownWords)) {
    const agentIds = selectAgents(ownWords) as Parameters<typeof runMultiAgent>[2];
    console.log(`[orch:${requestId}] MULTI-AGENT ▶ agents=[${agentIds.join(',')}]`);
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: `🤖 Multi-agents: ${agentIds.length} spécialistes...` });

    try {
      const report = await runMultiAgent(effectiveMessage, ctx.systemExtra, agentIds, requestId);
      const multiText = guardResponse(report.fusedResponse, effectiveMessage, requestId);
      const safeMulti = phantomGuard(multiText, codeActions, effectiveMessage, requestId);

      // Execution trace
      console.log(`[multi-agent-trace] request_id=${requestId} agents=${agentIds.length} succeeded=${report.agentsSucceeded} cost=$${report.totalCostUsd.toFixed(6)} ms=${report.totalLatencyMs}`);

      _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: safeMulti });
      saveConversationTurn(sessionId, 'assistant', safeMulti).catch(() => {});
      if (!textOnly && safeMulti.length > 0) {
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
        await streamAudioSentences(safeMulti, sessionId);
        _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
      }
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
      return { text: safeMulti, status: 'done' };
    } catch (maErr) {
      console.error(`[orch:${requestId}] multi-agent failed, falling through to single-agent:`, maErr);
      // Fall through to single-agent path below
    }
  }

  // ── LLM Router — choose provider ──────────────────────────────────────────
  const route = classifyRequest(userMessage, !!imageBase64, ctx.messages.length);
  console.log(`[router] provider=${route.provider} reason="${route.reason}" fallback=${route.fallback}`);

  // ── Fast path cascade: Groq/Gemini/OpenAI before any Claude call ─────────
  // Caméra+voix EN DIRECT (session voice_ + image): on force toujours la cascade vision
  // rapide (Claude Haiku en premier) même sans clé Gemini → réponse rapide garantie.
  // Le scanner texte (avec outils possibles) garde son routing normal.
  const _isLiveVisionTurn = !!imageBase64 && sessionId.startsWith('voice_') && !userMessage.includes('[Photo envoyée par écrit sur Telegram');
  if (_isLiveVisionTurn || (route.fastPath && route.provider === 'groq')) {
    const fastToday = new Date().toISOString().slice(0, 10);

    type FP = { key: string; fn: () => Promise<string> };
    const fpCascade: FP[] = [];

    if (imageBase64) {
      // Vision = Claude d'abord. Secours : Groq vision, puis Gemini — Gemini seulement si Claude a échoué
      // (Kouider 21/10/2026 : OK pour Gemini sur les photos quand Claude est en panne).
      // Claude Haiku 4.5 = rapide + natif images.
      console.log(`[VISION_RUNTIME] source=mobile_scanner base64_length=${imageBase64.length} mime=${imageMime} claude=${isClaudeAvailable()} groq=${isGroqAvailable()}`);
      if (isClaudeAvailable())   fpCascade.push({ key: 'claude',        fn: () => callClaudeVision(userMessage, ctx.systemExtra, imageBase64, imageMime) });
      if (isGroqAvailable())     fpCascade.push({ key: 'groq-vision',   fn: () => callGroqVision(userMessage, ctx.systemExtra, imageBase64, imageMime) });
      if (process.env['GEMINI_API_KEY']) fpCascade.push({ key: 'gemini-vision', fn: () => callGemini(userMessage, ctx.systemExtra, imageBase64, imageMime) });
      if (isOpenAIAvailable())   fpCascade.push({ key: 'openai-vision', fn: () => callOpenAIVision(userMessage, ctx.systemExtra, imageBase64, imageMime) });
    } else {
      // Texte rapide = Groq uniquement. Si échec → fallthrough vers Claude (boucle agentique). JAMAIS Gemini/OpenAI.
      if (isGroqAvailable()) fpCascade.push({ key: 'groq', fn: () => callGroq(userMessage, ctx.systemExtra) });
    }

    for (const fp of fpCascade) {
      if (imageBase64) console.log(`[VISION_RUNTIME] provider_attempt=${fp.key}`);
      try {
        const fastText = await fp.fn();
        redis.incr(`provider:calls:${fastToday}:${fp.key}`).catch(() => {});
        const guarded1  = guardResponse(fastText, userMessage, requestId);
        // Vision: la réponse décrit le contenu de l'IMAGE (pas une requête DB).
        // Les guards business (phantom/fastPath) feraient des faux positifs sur
        // une capture qui parle de dispo/dates/montants → on les saute pour la vision.
        const safeText  = oranize(localizeGuardMessage(imageBase64
          ? guarded1
          : worldChecked ? phantomGuard(guarded1, codeActions, userMessage, requestId) : fastPathGuard(phantomGuard(guarded1, codeActions, userMessage, requestId), userMessage, requestId), null, guardLang), actor);
        if (imageBase64) {
          console.log(`[VISION_RUNTIME] ${fp.key}_status=success chars=${safeText.length}`);
        }
        // Garde bloquée = le cerveau rapide a parlé de données sans outil → le cerveau avec outils reprend le tour
        // (29/10 : « La promesse a été tenue » → « ⚠️ Je n'ai pas accès aux données en temps réel… » envoyé tel quel)
        if (!imageBase64 && safeText.startsWith('⚠️')) {
          console.warn(`[MOBILE_RUNTIME] fast_path=${fp.key} guard blocked → agentic loop session=${sessionId}`);
          break;
        }
        console.log(`[MOBILE_RUNTIME] channel=${source_channel} session=${sessionId} provider=${fp.key} fast_path=true router_used=true legacy=false`);
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: safeText });
        saveConversationTurn(sessionId, 'assistant', safeText).catch(() => {});
        if (!textOnly && safeText.length > 0) {
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
          await streamAudioSentences(safeText, sessionId);
          _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
        }
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text: safeText, status: 'done' };
      } catch (fpErr) {
        const _axErr = fpErr as { response?: { status?: number; data?: unknown }; message?: string };
        if (imageBase64) {
          console.warn(`[VISION_RUNTIME] ${fp.key}_status=failed http=${_axErr.response?.status ?? 'network'} reason=${JSON.stringify(_axErr.response?.data ?? {}).slice(0, 400)} msg="${_axErr.message ?? ''}" session=${sessionId}`);
        } else {
          console.warn(`[MOBILE_RUNTIME] fast_path=${fp.key} FAILED status=${_axErr.response?.status ?? 'network'} body=${JSON.stringify(_axErr.response?.data ?? {}).slice(0, 100)} session=${sessionId} — trying next`);
        }
      }
    }

    // Vision fast-path cascade failed → fall through to full Claude agentic loop
    // The agentic loop (chatWithTools) injects imageBase64 via the Anthropic SDK (claude-api.ts)
    if (imageBase64) {
      console.warn(`[VISION_RUNTIME] fast_cascade_failed — falling to agentic Claude (SDK) session=${sessionId} claude=${isClaudeAvailable()} groq=${isGroqAvailable()}`);
    } else {
      console.warn(`[MOBILE_RUNTIME] all fast providers exhausted — falling to Claude. session=${sessionId}`);
    }
  }

  // ── Phase 3: CoreRouter — pick specialized agent ──────────────────────────
  const agentRoute   = routeToAgent(userMessage) ?? { agent: null, agentTools: undefined, label: '🤖 Dzaryx' };
  // History agent: only activate when NO keyword matched current message
  // (priority override removed — caused CLIENTS_AGENT to be hijacked by BOOKING_AGENT from old booking history)
  const historyAgent = detectAgentFromHistory(ctx.messages);
  if (!agentRoute.agent && historyAgent) {
    const { withAlways } = await import('../agents/core-router.js');
    agentRoute.agentTools = withAlways(historyAgent.toolNames);
    agentRoute.label = historyAgent.name;
    agentRoute.agent = historyAgent;
  }
  const agentSystemExtra = buildAgentSystem(agentRoute, ctx.systemExtra);
  console.log(`[agent] ${agentRoute.label} — ${agentRoute.agentTools?.length ?? 'all'} tools — history_override=disabled`);

  // Callbacks réutilisables (appel principal + retry anti-hallucination)
  const onToolStart = (toolName: string, _toolInput: Record<string, unknown>) => {
    const label = getToolLabel(toolName);
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: label });
    console.log(`[tool-stream] ▶ ${label}`);
  };
  const onToolDone = (_toolName: string, _result: string) => {
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: null });
  };
  const onTextChunk = (chunk: string) => {
    _io?.emit(SOCKET_EVENTS.TEXT_CHUNK, { sessionId, chunk });
  };

  // 3. Claude répond avec Tool Streaming temps réel
  let response: Awaited<ReturnType<typeof chatWithTools>>;
  try {
    // Crédit Claude épuisé (23/10 : « Petit souci technique » à 6h42) : on n'attend plus l'échec de Claude à chaque
    // message, on part tout de suite sur le secours — sinon Telegram abandonnait avant la réponse (> 90 s)
    // 05/11 (Kouider) : « utilise Claude pour cette question » → Claude pour CE message seulement (10/jour), puis gratuit à nouveau
    const askClaude = actorUserId === 'kouider' && !sandbox && /\b(utilise|prends|passe (par|sur)|avec|demande (à|a)|via|réponds? avec)\s+(le cerveau\s+)?claude\b(?!\s*code)|\bclaude\s+(pour|sur)\s+(cette|ça|ca|ce)\b/i.test(userMessage);
    if (askClaude) {
      const ask = await (await import('../integrations/anthropic-compat.js')).runClaudeOnDemand(() => chatWithTools(ctx.messages,
        `${agentSystemExtra ?? ''}\n\n[Kouider a demandé que TU (Claude) répondes à ce message. Ne commente pas ce choix, réponds à sa question.]`,
        sessionId, onToolStart, onToolDone, onTextChunk, imageBase64, imageMime, agentRoute.agentTools)).catch(e => { console.error('[claude-demande] échec :', e instanceof Error ? e.message : e); return null; });
      if (!ask) throw new Error('Claude à la demande : quota du jour atteint ou crédit vide');
      response = ask;
    } else {
    if ((await import('../integrations/anthropic-compat.js')).claudeKnownDead()) throw new Error('crédit Claude épuisé (connu)');
    // Claude revient après une coupure → il reçoit une fois ce que le secours a fait entre-temps
    const handoffMod = await import('../integrations/brain-handoff.js');
    const backNote = await handoffMod.returnNote();
    response = await chatWithTools(
      ctx.messages,
      backNote ? `${agentSystemExtra ?? ''}\n\n${backNote}` : agentSystemExtra,
      sessionId,
      onToolStart,
      onToolDone,
      onTextChunk,
      imageBase64,
      imageMime,
      agentRoute.agentTools,   // Phase 3: scoped tool subset
    );
    if (backNote) void handoffMod.clearReturnNote();
    }
  } catch (claudeErr) {
    const _cAxErr = claudeErr as { response?: { status?: number; data?: unknown } };
    console.error(`[PROVIDER_ROUTER] provider=claude FAILED status=${_cAxErr.response?.status ?? 'unknown'} body=${JSON.stringify(_cAxErr.response?.data ?? {}).slice(0, 200)} msg="${claudeErr instanceof Error ? claudeErr.message : String(claudeErr)}" session=${sessionId}`);

    // ── Fallback chain: Groq → OpenAI → Gemini ────────────────────────────
    const today = new Date().toISOString().slice(0, 10);
    redis.incr(`provider:fallback:${today}:claude`).catch(() => {});
    console.warn(`[provider-monitor] Claude failed — entering fallback chain. session=${sessionId}`);

    // ── Fallback AGENTIQUE (priorité) : mêmes outils sur provider gratuit ──
    // Crédits Claude morts → Dzaryx garde toute sa puissance (résas, finance, photos…)
    try {
      const { isAgenticFallbackAvailable, runAgenticFallback } = await import('../integrations/agentic-fallback.js');
      // 🚑 05/11 (Kouider « oui ») : gros Gemini épuisés → il ne reste que des petits cerveaux qui répondent mal (photo du
      // matin) → Claude Haiku d'abord, 6 fois/jour max (~20 c). Au-delà, ou si Haiku échoue, les petits cerveaux comme avant.
      // 07/11 (Kouider « oui ») : les 6 places sont GARDÉES pour les questions importantes (argent, résas, clients, photos,
      // conseils…) — avant, « je pars bientôt » et 3 retours de « ne pas déranger » les avaient toutes brûlées, puis les vraies
      // questions du soir sont tombées sur les petits cerveaux qui ont inventé. Plus de place → on ne devine pas : question gardée.
      const fbMod = await import('../integrations/agentic-fallback.js');
      const weakOnly = actorUserId === 'kouider' && !sandbox && !fbMod.bigGeminiAvailable();
      const important = weakOnly && fbMod.importantAsk(userMessage, !!imageBase64);
      if (weakOnly && !important) console.log(`[claude-emergency] faible : message banal → petits cerveaux, place Claude gardée session=${sessionId}`);
      if (important) {
        const compat = await import('../integrations/anthropic-compat.js');
        const em = await compat.runClaudeEmergency(() => chatWithTools(ctx.messages, agentSystemExtra, sessionId, onToolStart, onToolDone, onTextChunk, imageBase64, imageMime, agentRoute.agentTools), 'faible').catch(e => { console.error('[claude-emergency] faible — échec :', e instanceof Error ? e.message : e); return null; });
        if (em?.text) {
          console.warn(`[claude-emergency] faible : gros Gemini épuisés → réponse Claude Haiku session=${sessionId}`);
          const emText = oranize(localizeGuardMessage(phantomGuard(guardResponse(em.text, userMessage, requestId, em.toolsExecuted), [...(em.toolsExecuted ?? []), ...codeActions], userMessage, requestId), null, guardLang), actor);
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: emText });
          saveConversationTurn(sessionId, 'assistant', emText, { tools: (em.toolsExecuted ?? []).map((t: { name: string; success: boolean }) => `${t.name} ${t.success ? '✅' : '❌'}`) }).catch(() => {});
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: emText, status: 'done' };
        }
        // plus de place Claude (ou Haiku en échec) sur une question importante → gardée, jamais devinée par un petit cerveau
        const keepTxt = await (await import('../integrations/brain-retry.js')).keepImportant(sessionId, userMessage, Date.now() - 6 * 60_000).catch(() => null);
        if (keepTxt) {
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: keepTxt });
          saveConversationTurn(sessionId, 'assistant', keepTxt).catch(() => {});
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: keepTxt, status: 'done' };
        }
      }
      if (isAgenticFallbackAvailable()) {
        const runAg = (extra?: string, skip?: string[]) => runAgenticFallback(
          ctx.messages, extra ?? agentSystemExtra, sessionId,
          agentRoute.agentTools, onToolStart, onToolDone,
          imageBase64 ? { base64: imageBase64, mime: imageMime ?? 'image/jpeg' } : undefined, skip,
        );
        let agRes = await runAg();
        if (agRes.blind && imageBase64) {   // 01/01 : photo que personne n'a pu lire → gardée et rejouée, jamais « c'est quoi sur la photo ? »
          const wait = actorUserId === 'kouider' && !sandbox && !privateMode
            ? await (await import('../integrations/brain-retry.js')).keepPhoto(sessionId, userMessage, imageBase64, imageMime ?? 'image/jpeg').catch(() => null) : null;
          const txt = wait ?? 'Je n\'arrive pas à ouvrir ta photo pour le moment. Renvoie-la-moi dans quelques minutes.';
          _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: txt });
          saveConversationTurn(sessionId, 'assistant', txt).catch(() => {});
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
          return { text: txt, status: 'done' };
        }
        // Le secours a répondu « de tête » sur une donnée métier → la garde l'aurait remplacé par « je n'ai pas accès aux
        // données en temps réel » (27/10 : « je vois pas qu'il a été envoyé ? »). On lui redonne UNE chance, outils obligatoires.
        // 29/10 : jusqu'à 2 relances, chacune sur un AUTRE cerveau (le même modèle faible réinventait pareil → « pas accès aux données »)
        const skip: string[] = [];
        // 04/11 banc : « je te prépare un programme… je t'envoie le lien tout de suite » sans aucun outil = promesse vide → relance aussi
        const emptyPromise = (t: string) => t.length < 900 && /\b(je (te )?(pr[ée]pare|fais|r[ée]dige|monte|concocte|m'en occupe)|je t'envoie|je reviens (vers toi|avec)|donne[- ]moi (juste )?(une|deux) (petite )?(seconde|minute))/i.test(t) && /\b(tout de suite|maintenant|dans (une|deux|quelques) (seconde|minute)|je t'envoie|lien|google doc|pdf|d[ée]tail propre)/i.test(t);
        for (let retry = 0; retry < 2 && !agRes.toolsExecuted.length && !worldChecked && (fastPathGuard(agRes.text, userMessage, requestId) === FAST_PATH_REFUSAL || emptyPromise(agRes.text)); retry++) {
          if (agRes.model) skip.push(agRes.model);
          if (emptyPromise(agRes.text)) {
            const again = await runAg(`${agentSystemExtra ?? ''}\n\n[OBLIGATOIRE À CE TOUR : ta réponse précédente PROMETTAIT un travail (« je te prépare… je t'envoie… ») sans le faire. Écris MAINTENANT la réponse complète elle-même dans ce message, ou appelle l'outil qui la produit. Aucune promesse.]`, [...skip]).catch(() => null);
            if (!again) break;
            agRes = again;
            continue;
          }
          const again = await runAg(`${agentSystemExtra ?? ''}\n\n[OBLIGATOIRE À CE TOUR : ta réponse précédente donnait des faits sans avoir appelé d'outil. Appelle d'abord l'outil qui vérifie (ex. whatsapp_web read pour voir si un message est parti, list_bookings pour une résa, get_revenue_report pour l'argent gagné, forme pour une photo de lui), puis réponds avec ce que l'outil a renvoyé.]`, [...skip]).catch(() => null);
          if (!again) break;
          agRes = again;
        }
        redis.incr(`provider:calls:${today}:agentic-${agRes.provider}`).catch(() => {});
        redis.incr(`provider:fallback:${today}:agentic-${agRes.provider}:success`).catch(() => {});
        console.warn(`[MOBILE_RUNTIME] channel=${source_channel} session=${sessionId} provider=agentic-${agRes.provider} fast_path=false fallback=true router_used=true legacy=false`);
        let agGuarded = guardResponse(agRes.text, userMessage, requestId, agRes.toolsExecuted);
        let agPhantom = phantomGuard(agGuarded, [...agRes.toolsExecuted, ...codeActions], userMessage, requestId);
        // 30/12 : 2e regard (Decision 2) sur les « c'est noté » que les mots-clés laissent passer (06/12 : repas annoncé noté, jamais compté)
        const agDone = () => [...agRes.toolsExecuted, ...codeActions];
        let agLied = !imageBase64 && agPhantom !== PHANTOM_REFUSAL && await inventedAction(userMessage, agPhantom, agDone()).catch(() => false);
        // 21/11 : « Plus jamais tu m'appelle mon rebeu » → « j'ai annulé ton appel » inventé → message mort « ⚠️ Je n'ai pas
        // exécuté cette action ». Comme le cerveau principal : 1 relance qui relit SON message et agit vraiment ou répond simplement.
        if (agPhantom === PHANTOM_REFUSAL || agLied) {
          const again = await runAg(`${agentSystemExtra ?? ''}\n\n[OBLIGATOIRE À CE TOUR : ton brouillon affirmait une action faite SANS outil. Relis SON DERNIER message mot à mot : « ${userMessage.slice(-300)} ». Comprends-le comme un humain (sens le plus naturel ; « m'appelle X » peut vouloir dire « me nommer X »). Ne traite pas les sujets des messages précédents. Si une action est demandée, appelle l'outil qui la fait ; sinon réponds simplement, sans prétendre avoir fait quoi que ce soit. Si c'est vraiment ambigu, pose UNE question courte.]`, [...skip]).catch(() => null);
          if (again?.text) {
            const g = guardResponse(again.text, userMessage, requestId, again.toolsExecuted);
            const p = phantomGuard(g, [...again.toolsExecuted, ...codeActions], userMessage, requestId);
            if (p !== PHANTOM_REFUSAL) { agRes = again; agGuarded = g; agPhantom = p; console.log(`[orch:${requestId}] agentic phantom retry SUCCESS`);
              agLied = await inventedAction(userMessage, p, agDone()).catch(() => false); }
          }
        }
        if (agLied && agPhantom !== PHANTOM_REFUSAL) agPhantom = `${agPhantom.trim()}\n\n${NOT_DONE}`;
        // fastPathGuard = « aucun outil n'a tourné » : ici les vrais outils ont lu Supabase, ne pas bloquer leur réponse
        // Demande d'avis (« quel tarif lui proposer ? », « tu en penses quoi ? ») : un montant conseillé n'est pas une donnée
        // inventée → pas de blocage (22/10 : deux conseils remplacés par « je n'ai pas accès aux données en temps réel »)
        const agAdvice  = /tu en pense|penses?[- ]tu|tu pense|ton avis|conseil|propos|quel (tarif|prix)|combien (je|on) (devrais|peu|doi)|int[ée]ressant/i.test(userMessage);
        const agChecked = agRes.toolsExecuted.length > 0 || agAdvice || worldChecked ? agPhantom : fastPathGuard(agPhantom, userMessage, requestId);
        // 23/11 18h28 : les filtres ont vidé la réponse du secours → il a reçu « … ». Jamais de réponse vide.
        const agSafe    = oranize(localizeGuardMessage(agChecked, null, guardLang), actor).trim()
          || oranize(agRes.text, actor).trim() || 'Je t\'ai bien lu 👍';
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: agSafe });
        saveConversationTurn(sessionId, 'assistant', agSafe, { tools: agRes.toolsExecuted.map(t => `${t.name} ${t.success ? '✅' : '❌'}`) }).catch(() => {});
        // Gardé pour le retour de Claude (note de passation inverse)
        void import('../integrations/brain-handoff.js').then(h => h.recordFallbackTurn(agRes.provider, userMessage, agSafe,
          agRes.toolsExecuted.map(t => `${t.name} ${t.success ? '✅' : '❌'}`))).catch(() => {});
        if (!textOnly && agSafe.length > 0) {
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
          await streamAudioSentences(agSafe, sessionId);
          _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
        }
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text: agSafe, status: 'done' };
      }
    } catch (agErr) {
      console.error(`[agentic-fallback] FAILED — fallback texte simple. msg="${agErr instanceof Error ? agErr.message.slice(0, 150) : String(agErr)}" session=${sessionId}`);
    }

    const fallbackProviders: Array<{ name: string; key: string; fn: () => Promise<string> }> = [];
    // Fallback en renfort : Groq d'abord (rapide), puis OpenAI GPT-4o si dispo. Claude a déjà échoué ici.
    if (isGroqAvailable())   fallbackProviders.push({ name: 'Groq LLaMA3', key: 'groq',   fn: () => callGroq(userMessage, ctx.systemExtra) });
    if (isOpenAIAvailable()) fallbackProviders.push({ name: 'OpenAI GPT-4o', key: 'openai', fn: () => callOpenAI([{ role: 'user', content: userMessage }], ctx.systemExtra) });

    for (const fb of fallbackProviders) {
      console.warn(`[router] Attempting ${fb.name} fallback…`);
      try {
        const fallbackText = await fb.fn();
        // Track successful fallback in Redis
        redis.incr(`provider:calls:${today}:${fb.key}`).catch(() => {});
        redis.incr(`provider:fallback:${today}:${fb.key}:success`).catch(() => {});
        console.warn(`[MOBILE_RUNTIME] channel=${source_channel} session=${sessionId} provider=${fb.key} fast_path=false fallback=true router_used=true legacy=false`);
        const guarded1     = guardResponse(fallbackText, userMessage, requestId);
        // Fallback providers = aucun outil → phantom + fast-path business data guard
        const phantom1     = phantomGuard(guarded1, codeActions, userMessage, requestId);
        let safeText       = oranize(localizeGuardMessage(worldChecked ? phantom1 : fastPathGuard(phantom1, userMessage, requestId), null, guardLang), actor);
        // Dernier secours = AUCUN outil : sur une question métier il répondait de tête (28/10 7h32 : « le passeport n'est pas
        // encore enregistré » alors qu'il l'était) → Kouider doit savoir que ce n'est pas vérifié
        // 29/10 : seulement sur une vraie question de données — un message perso (« je suis sous pression, sport en
        // Algérie… ») matchait « sport/algérie » et recevait l'étiquette ⚠️ comme une panne
        const dataAsk = /r[ée]serv|booking|voiture|client|factur|paiement|caisse|financ|revenu|b[ée]n[ée]fice|profit|gagn[ée]|prospect|\bmails?\b|whatsapp|pass?e?ports?|permis|contrat|document|agenda|\brdv\b|dispo|envoy/i.test(userMessage);
        if (route.reason === 'tools required' && dataAsk && safeText !== FAST_PATH_REFUSAL && !safeText.startsWith('⚠️')) {
          safeText = `⚠️ Réponse de secours NON vérifiée (je n'ai pas accès à tes données là, le cerveau principal est hors service) :\n${safeText}`;
        }
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: safeText });
        saveConversationTurn(sessionId, 'assistant', safeText).catch(() => {});
        if (!textOnly && safeText.length > 0) {
          _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
          await streamAudioSentences(safeText, sessionId);
          _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
        }
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text: safeText, status: 'done' };
      } catch (fbErr) {
        const _fbAxErr = fbErr as { response?: { status?: number; data?: unknown }; message?: string };
        console.error(`[PROVIDER_ROUTER] provider=${fb.key} FAILED status=${_fbAxErr.response?.status ?? 'network'} body=${JSON.stringify(_fbAxErr.response?.data ?? {}).slice(0, 200)} msg="${_fbAxErr.message ?? ''}" session=${sessionId}`);
      }
    }

    console.error(`[MOBILE_RUNTIME] channel=${source_channel} session=${sessionId} ALL_PROVIDERS_FAILED error=true router_used=true legacy=false`);
    // 🚑 Dernier secours payant : Claude Haiku, 5 fois/jour max, seulement pour Kouider (04/11 « vraiment en cas d'urgence »)
    if (actorUserId === 'kouider' && !sandbox) {
      const compat = await import('../integrations/anthropic-compat.js');
      const em = await compat.runClaudeEmergency(() => chatWithTools(ctx.messages, agentSystemExtra, sessionId, onToolStart, onToolDone, onTextChunk, imageBase64, imageMime, agentRoute.agentTools)).catch(e => { console.error('[claude-emergency] échec :', e instanceof Error ? e.message : e); return null; });
      if (em?.text) {
        const emText = oranize(localizeGuardMessage(phantomGuard(guardResponse(em.text, userMessage, requestId, em.toolsExecuted), [...(em.toolsExecuted ?? []), ...codeActions], userMessage, requestId), null, guardLang), actor);
        _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: emText });
        saveConversationTurn(sessionId, 'assistant', emText, { tools: (em.toolsExecuted ?? []).map((t: { name: string; success: boolean }) => `${t.name} ${t.success ? '✅' : '❌'}`) }).catch(() => {});
        _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
        return { text: emText, status: 'done' };
      }
    }
    // 05/11 : la question n'est plus perdue — gardée et rejouée dès qu'un cerveau revient (brain-retry.ts, job */5)
    const errorText = actorUserId === 'kouider' && !sandbox
      ? await (await import('../integrations/brain-retry.js')).keepForLater(sessionId, userMessage, Date.now() - 6 * 60_000).catch(() => `⚠️ Service temporairement indisponible. Réessaie dans quelques secondes.`)
      : `⚠️ Service temporairement indisponible. Réessaie dans quelques secondes.`;
    _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: errorText });
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });
    return { text: errorText, status: 'error' };
  }

  // Log thinking tokens si Extended Thinking utilisé
  if (response.thinkingTokens && response.thinkingTokens > 0) {
    console.log(`[orch:${requestId}] Extended Thinking: ${response.thinkingTokens} tokens`);
  }

  // ── Pipeline de garde réutilisable (appel principal + retry) ──────────────
  const runGuards = (resp: typeof response) => {
    const g1 = guardResponse(resp.text, userMessage, requestId, resp.toolsExecuted);
    const g2 = applyScopeGuard(g1, userMessage, requestId);
    const g3 = phantomGuard(g2, [...resp.toolsExecuted, ...codeActions], userMessage, requestId);
    // Quand le context-builder a pré-injecté de VRAIES données (finance / flotte / résas),
    // on les traite comme des appels d'outils réussis → pas de faux blocage anti-hallu
    // sur un résumé qui cite la flotte ou les réservations déjà fournies dans le contexte.
    const toolsForGate = [...resp.toolsExecuted];
    const ensureTool = (name: string, when: boolean) => {
      if (when && !toolsForGate.some(t => t.name === name)) {
        toolsForGate.push({ name, success: true, result: 'context-injected' });
      }
    };
    ensureTool('get_financial_report', ctx.hasInjectedFinancialData);
    ensureTool('get_fleet_status',     ctx.hasInjectedFleetData);
    ensureTool('list_bookings',        ctx.hasInjectedBookingsData);
    // Vision: la réponse décrit l'IMAGE → ne pas la traiter comme une affirmation DB.
    const hallu = imageBase64
      ? { blocked: null as string | null, reason: null as HallucinationReason }
      : checkAntiHallucination(g3, toolsForGate, userMessage, requestId);
    return { phantomText: g3, hallu };
  };

  let { phantomText, hallu: halluCheck } = runGuards(response);

  // ── Auto-retry "vrai cerveau" ─────────────────────────────────────────────
  // Si une garde bloque parce que Claude a affirmé sans appeler l'outil → on ne
  // renvoie PAS un message mort. On relance Claude en l'OBLIGEANT à appeler le bon
  // outil, puis on répond avec les vraies données. (1 seul retry, jamais en vision.)
  if (!imageBase64 && halluCheck.blocked && halluCheck.reason) {
    const FORCE_TOOL: Record<string, string> = {
      car_avail_claim:        'check_car_availability (et au besoin list_bookings)',
      booking_count_claim:    'list_bookings',
      financial_claim_no_data:'get_financial_report',
      payment_claim:          'get_payment_status ou get_unpaid_bookings',
      system_state_claim:     "l'outil de données approprié (list_bookings, check_car_availability, get_financial_report…)",
    };
    const forceTool = FORCE_TOOL[halluCheck.reason];
    if (forceTool) {
      console.log(`[orch:${requestId}] anti-hallu retry → forcing tool: ${forceTool} (reason=${halluCheck.reason})`);
      _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: '🔍 Vérification base de données…' });
      const retrySystem = `${agentSystemExtra}\n\n⚠️ OBLIGATION ABSOLUE: pour répondre à ce message tu DOIS d'abord appeler l'outil ${forceTool}. N'affirme AUCUN chiffre, disponibilité, statut de paiement ni état système sans avoir exécuté cet outil et obtenu un résultat réel. Appelle l'outil MAINTENANT, puis réponds avec les vraies données. `
        + `Ne traite QUE le DERNIER message de Kouider (« ${userMessage.slice(-300)} ») : ne reprends pas un sujet des messages précédents.`;
      try {
        const retry = await chatWithTools(
          ctx.messages, retrySystem, sessionId,
          onToolStart, onToolDone, onTextChunk,
          undefined, imageMime,
          undefined,   // tous les outils dispo pour le retry
        );
        const retryGuards = runGuards(retry);
        if (!retryGuards.hallu.blocked) {
          console.log(`[orch:${requestId}] anti-hallu retry SUCCESS — real data fetched tools=[${retry.toolsExecuted.map(t => t.name).join(',')}]`);
          response   = retry;
          phantomText = retryGuards.phantomText;
          halluCheck = retryGuards.hallu;
        } else {
          console.log(`[orch:${requestId}] anti-hallu retry still blocked (${retryGuards.hallu.reason})`);
        }
      } catch (retryErr) {
        console.error(`[orch:${requestId}] anti-hallu retry failed:`, retryErr);
      }
    }
  }

  // ── Auto-retry anti-« fantôme » : Claude a dit « c'est envoyé / j'ai créé » sans appeler l'outil.
  // Avant : réponse morte « ⚠️ Je n'ai pas exécuté cette action » (vu 3 fois d'affilée sur « oui envoie-lui »,
  // « envoie-moi le reçu Anthropic »). Maintenant : 1 relance qui l'oblige à VRAIMENT agir ou à dire honnêtement pourquoi il ne peut pas.
  // 30/12 : 2e regard (Decision 2) sur les « c'est noté » que les mots-clés laissent passer
  let lied = !imageBase64 && !halluCheck.blocked && phantomText !== PHANTOM_REFUSAL && await inventedAction(userMessage, phantomText, [...response.toolsExecuted, ...codeActions]).catch(() => false);
  if (!imageBase64 && (phantomText === PHANTOM_REFUSAL || lied) && !halluCheck.blocked) {
    console.log(`[orch:${requestId}] phantom retry → forcing real tool call`);
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'thinking', sessionId, toolLabel: '🔁 Je le fais vraiment…' });
    const retrySystem = `${agentSystemExtra}\n\n⚠️ Ton brouillon de réponse au DERNIER message de Kouider affirmait une action (envoyé, créé, modifié, programmé…) SANS avoir appelé l'outil. `
      + `Son DERNIER message : « ${userMessage.slice(-300)} ». Ne traite QUE ce dernier message : les actions des messages précédents sont déjà faites, ne les refais pas et n'en reparle pas. `
      + `Cette fois : appelle RÉELLEMENT l'outil qui fait l'action demandée (cherche-le avec la recherche d'outils si besoin : mails/pièces jointes, WhatsApp, agenda, Telegram, rappels…), `
      + `puis confirme seulement ce que le résultat de l'outil confirme. Si aucun outil ne permet de le faire, dis-le simplement et propose l'alternative la plus proche, sans prétendre l'avoir fait.`;
    try {
      const retry = await chatWithTools(ctx.messages, retrySystem, sessionId, onToolStart, onToolDone, onTextChunk, undefined, imageMime, undefined);
      const retryGuards = runGuards(retry);
      if (retryGuards.phantomText !== PHANTOM_REFUSAL && !retryGuards.hallu.blocked) {
        console.log(`[orch:${requestId}] phantom retry SUCCESS tools=[${retry.toolsExecuted.map(t => t.name).join(',')}]`);
        response = retry; phantomText = retryGuards.phantomText; halluCheck = retryGuards.hallu;
        lied = await inventedAction(userMessage, phantomText, [...retry.toolsExecuted, ...codeActions]).catch(() => false);
      } else {
        console.log(`[orch:${requestId}] phantom retry still blocked`);
      }
    } catch (retryErr) {
      console.error(`[orch:${requestId}] phantom retry failed:`, retryErr);
    }
    if (lied && phantomText !== PHANTOM_REFUSAL) phantomText = `${phantomText.trim()}\n\n${NOT_DONE}`;
  }

  const safeText     = oranize(localizeGuardMessage(halluCheck.blocked ?? phantomText, halluCheck.reason, guardLang), actor);
  // Log trace complète
  const phantomBlocked = phantomText === PHANTOM_REFUSAL;
  console.log(
    `[execution-trace] {` +
    `"execution_trace_id":"${requestId}",` +
    `"source_channel":"${source_channel}",` +
    `"session":"${sessionId}",` +
    `"tools_called":[${response.toolsExecuted.map(t => `"${t.name}"`).join(',')}],` +
    `"write_tool_success":${response.toolsExecuted.some(t => t.success)},` +
    `"response_allowed":${!halluCheck.blocked && !phantomBlocked},` +
    `"phantom_blocked":${phantomBlocked},` +
    `"hallucination_blocked":${halluCheck.reason ?? 'none'}` +
    `}`,
  );
  console.log(`[orch:${requestId}] done len=${safeText.length} guard3_phantom=${phantomBlocked} guard4_hallu=${halluCheck.reason ?? 'none'}`);

  // 4. Émettre le texte IMMÉDIATEMENT dès que Claude a répondu
  _io?.emit(SOCKET_EVENTS.TEXT_COMPLETE, { sessionId, text: safeText });

  // 5. Sauvegarder en base + épisode mémoire (non-bloquant)
  saveConversationTurn(sessionId, 'assistant', safeText, { tools: response.toolsExecuted.map(t => `${t.name} ${t.success ? '✅' : '❌'}`) }).catch((err: unknown) =>
    console.error('[orchestrator] save error:', err),
  );
  if (!sandbox) trackEpisode({
    sessionId,
    userMessage,
    aiResponse:    safeText,
    toolsExecuted: response.toolsExecuted,
    source:        source_channel === 'telegram' ? 'telegram' : 'app',
    actorUserId,
  }).catch(() => {});

  // 6. Audio ElevenLabs (seulement si app mobile, pas Telegram)
  if (!textOnly && safeText.length > 0) {
    _io?.emit(SOCKET_EVENTS.STATUS, { status: 'speaking', sessionId });
    await streamAudioSentences(safeText, sessionId);
    _io?.emit(SOCKET_EVENTS.AUDIO_COMPLETE, { sessionId });
  }

  // 7. Idle
  _io?.emit(SOCKET_EVENTS.STATUS, { status: 'idle', sessionId });

  return { text: safeText, status: 'done' };
}

export async function streamAudioSentences(text: string, sessionId: string): Promise<void> {
  const SENTENCE_END = /([.!?…]+\s+|[.!?…]+$)/g;
  const sentences: string[] = [];
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = SENTENCE_END.exec(text)) !== null) {
    const end      = match.index + match[0].length;
    const sentence = text.slice(last, end).trim();
    if (sentence) sentences.push(sentence);
    last = end;
  }
  if (last < text.length) {
    const remaining = text.slice(last).trim();
    if (remaining) sentences.push(remaining);
  }

  let anyAudio = false;
  for (const sentence of sentences) {
    const ok = await synthesizeVoiceStream(sentence, (chunk) => {
      _io?.emit(SOCKET_EVENTS.AUDIO_CHUNK, {
        sessionId,
        chunk:    chunk.toString('base64'),
        mimeType: 'audio/mpeg',
      });
    }).catch((err: unknown) => { console.error('[orchestrator] audio error:', err); return false; });
    if (ok) anyAudio = true;
    // Signal client to flush+play this sentence immediately without waiting for all
    _io?.emit(SOCKET_EVENTS.AUDIO_SENTENCE_DONE, { sessionId });
  }
  // Tout TTS serveur mort (ElevenLabs + Gemini) → le device parle lui-même
  if (!anyAudio && text.trim().length > 0) {
    console.warn('[orchestrator] TTS serveur indisponible → fallback voix device');
    _io?.emit(SOCKET_EVENTS.TTS_FALLBACK, { sessionId, text });
  }
}

// Oranise le texte : corrige les mots non-oranais (dima → toujours) et les tournures
// marocaines courantes. Garde le mélange français/oranais naturel.
// Pour tout le monde depuis 2026-10-29 (Kouider : « il parle marocain, il doit parler algérien »).
const MOROCCAN_AR: Array<[string, string]> = [
  ['ديال', 'تاع'], ['ديالي', 'تاعي'], ['ديالك', 'تاعك'], ['دابا', 'درك'], ['واخا', 'واه'],
  ['مزيان', 'مليح'], ['مزيانة', 'مليحة'], ['شنو', 'واش'], ['خاصك', 'لازمك'], ['خاصني', 'لازمني'], ['طوموبيل', 'لوطو'], ['الطوموبيل', 'لوطو'], ['نستناك', 'نقارعك'],
];
function oranize(text: string, _actor?: { ownerKey?: string }): string {
  if (!text) return text;
  let out = text
    .replace(/\bdima\b/gi, 'toujours')
    .replace(/\bda[iï]men\b/gi, 'toujours')
    .replace(/\bdaba\b/gi, 'derk')
    .replace(/\bkhass?ek\b/gi, 'lazmek')
    .replace(/\bt[ou]mobil(?:e|a)?\b/gi, 'loto')
    .replace(/\bdyal\b/gi, 'ta3')
    .replace(/\bwakha\b/gi, 'yesah');
  for (const [ma, dz] of MOROCCAN_AR) out = out.replace(new RegExp(`(^|[^\\u0621-\\u065F])${ma}(?![\\u0621-\\u065F])`, 'g'), `$1${dz}`);
  const k = _actor?.ownerKey === 'kouider';
  return scrubBanned(fixLanguageSlips(stripWorkBreak(k ? plainTalk(scrubParentCalls(out)) : out), k));
}
