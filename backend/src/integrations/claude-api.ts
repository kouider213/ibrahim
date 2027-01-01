import Anthropic from '@anthropic-ai/sdk';
import { ruleText } from './rental-rules.js';
import { neutralTool } from '../auth/associate.js';
import { JARVIS3_NAMES } from './jarvis3-tools.js';
import { Dzaryx } from '../config/constants.js';
import { Dzaryx_TOOLS } from './tools.js';
import { executeTool } from './tool-executor.js';
import { randomUUID } from 'crypto';
import { compactIfNeeded, emergencyCompact, needsCompaction } from '../conversation/compaction.js';
import { trackTokenUsage } from '../monitoring/cost-tracker.js';
import { createAnthropic } from './anthropic-compat.js';

const client = createAnthropic();

export interface Message {
  role: 'user' | 'assistant';
  content: string | Anthropic.ContentBlockParam[];
}

export interface ToolExecution {
  name:    string;
  success: boolean;
  result:  string;
}

export interface ClaudeResponse {
  text:              string;
  inputTokens:       number;
  outputTokens:      number;
  cacheReadTokens?:  number;
  cacheWriteTokens?: number;
  thinkingTokens?:   number;
  stopReason:        string;
  mode?:             'fast' | 'normal' | 'thinking';
  citations?:        CitationInfo[];
  toolsExecuted:     ToolExecution[];  // ← tracking réel des outils appelés
}

// ── Citation info pour traçabilité ────────────────────────────────────────────
export interface CitationInfo {
  text:       string;
  source:     string;
  startIndex: number;
  endIndex:   number;
}

// ── Tool streaming callback ───────────────────────────────────────────────────
export type ToolStartCallback = (toolName: string, toolInput: Record<string, unknown>) => void;
export type ToolDoneCallback  = (toolName: string, result: string) => void;

// ── System prompt avec cache_control — mis en cache côté Anthropic ──────────
const CACHED_SYSTEM: Anthropic.TextBlockParam[] = [
  {
    type:          'text',
    text:          ruleText(Dzaryx.SYSTEM_PROMPT as string),
    // 1 h au lieu de 5 min (2026-10-22) : Kouider écrit souvent à plus de 5 min d'écart → ~30k jetons réécrits
    // dans le cache à chaque message (62 % de la facture du jour). Écriture 1 h = 2× l'entrée, relue ensuite à 0,1×.
    cache_control: { type: 'ephemeral', ttl: '1h' } as Anthropic.CacheControlEphemeral,
  },
];

/** Ce que Kouider a VRAIMENT dit : sans les consignes « [APPEL TÉLÉPHONIQUE EN COURS …] » / « [SIRI …] » / « [Contexte : …] » ajoutées
 *  devant (elles contiennent « aujourd'hui », « réponse »… et déclenchaient à tort recherche web, réflexion ou Sonnet). */
function spokenText(content: unknown): string {
  let t = typeof content === 'string' ? content : '';
  for (let i = 0; i < 3; i++) {
    const m = t.match(/^\s*\[(?:APPEL T[ÉE]L[ÉE]PHONIQUE|SIRI|Contexte|via Siri|au téléphone)[\s\S]*?\]\s*/);
    if (!m) break;
    t = t.slice(m[0].length);
  }
  return t;
}

// ══════════════════════════════════════════════════════════════════════════════
// FEATURE 1: FAST MODE — Questions simples = réponse ultra-rapide avec Haiku
// ══════════════════════════════════════════════════════════════════════════════
function isFastModeEligible(messages: Message[]): boolean {
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUser) return false;
  const content = lastUser.content;
  const text = (typeof content === 'string' ? content : '').toLowerCase().trim();

  // "oui"/"envoie" en réponse à une question de Dzaryx (ex: "Je l'envoie ?") = confirmation
  // d'action → il faut les outils (sinon le mail/WhatsApp validé ne part jamais)
  const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant');
  // Kouider 25/10 : « Je te fais la conversion si tu veux. » → « Oui » partait en mode rapide SANS outils (« je n'ai pas d'outil de change »).
  // Une offre de Dzaryx ne finit pas toujours par « ? » : tout oui/ok qui suit un message de Dzaryx garde les outils.
  if (lastAssistant && /^\W*(oui|ok|okay|ouais|go|vas[- ]y|envoie|envoi|confirme|valide|c'est bon|parfait|yes|d'accord|wesh|ah oui)\b/i.test(text)) return false;

  // Jamais fast mode pour les questions — nécessite contexte business + outils
  if (/^(qui|quel|quoi|comment|combien|où|quand|est-ce|pourquoi|lequel|laquelle|which|who|what|how|when|where|why|كم|من|ما|كيف|متى|أين)/i.test(text)) return false;

  // Questions courtes (< 30 chars) sans action business
  if (text.length < 30) {
    const needsAction = /réserv|booking|modifi|change|crée|créer|créé|génère|générer|généré|génér|bon|bonz|voucher|contrat|supprimer|annuler|rapport|finance|combien|météo|actualité|cherche|search|trouve|image|photo|montre|affiche|liste|list|envoie|rappel|remind|web|internet|info|client|voiture|véhicule|vehicule|bien|biens|immobil|appart|villa|maison|terrain|local|vente|vendre|vendu|louer|loué|location|parc|stock|dispo|doc|passeport|permis|agenda|paiement|facture|revenu|revenus|bénéfice|profit|gagné|gain|argent|chiffre|recette|encaissé|dette|caisse|trésorerie|obsidian|vault|nexus|mail|e-mail|gmail|connect|appel|téléphon|prospect|démarch|demarch|r[ée]pond|euro|dinar|\bda\b|dzd|taux|change|devise|million|whats?app|message/i.test(text);
    if (!needsAction) return true;
  }

  // Réponses purement conversationnelles — sans besoin d'outils
  const simplePatterns = /^(oui|non|ok|d'accord|parfait|merci|cool|super|nice|bien|compris|test|rien|salut|hello|bonjour|bonsoir|ciao|bye|wesh|salam|cv|ca va|ça va|\?|yo|ouais|nope|nan|quoi de neuf|quoi de 9|je t'écoute|alors)$/i;
  if (simplePatterns.test(text)) return true;

  return false;
}

// ══════════════════════════════════════════════════════════════════════════════
// FEATURE 2: ADAPTIVE THINKING — Budget de réflexion selon complexité
// ══════════════════════════════════════════════════════════════════════════════
type ComplexityLevel = 'none' | 'low' | 'medium' | 'high';

export function analyzeComplexity(messages: Message[]): { level: ComplexityLevel; budget: number } {
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUser) return { level: 'none', budget: 0 };

  const text = spokenText(lastUser.content).toLowerCase();

  // HIGH: Stratégie, optimisation, analyse approfondie
  if (/stratégi|optimis|analyse complète|plan d'action|business plan|prévision annuelle|comment améliorer|استراتيج|تحسين|تحليل|خطة|تطوير/i.test(text)) {
    return { level: 'high', budget: 6000 };
  }

  // MEDIUM: Tâches de codage — thinking aide à planifier avant d'écrire → moins d'erreurs → moins de redéploiements
  if (/debug.*erreur|typescript.*error|fix.*bug|implémenter.*feature|architecture|refactor|crée.*fichier|ajoute.*fonction|modifie.*code|écris.*fonction/i.test(text)) {
    return { level: 'medium', budget: 4000 };
  }

  // MEDIUM: Calculs financiers — un simple lookup data + calcul ne nécessite pas un gros budget
  if (/combien.*gagn|bénéfice|rentabilité|comparaison|rapport financier|revenu.*mois|كم|ربح|مدخول|مقارنة|تقرير/i.test(text)) {
    return { level: 'low', budget: 2500 };
  }
  if (/recommand|conseil|suggestion|meilleur|quel.*choix/i.test(text)) {
    return { level: 'low', budget: 3000 };
  }

  // LOW: Questions de contexte, résumés
  if (/résumé|recap|qu'est-ce que|explique|c'est quoi|ملخص|اشرح/i.test(text)) {
    return { level: 'low', budget: 1500 };
  }

  // NONE: Questions factuelles, actions simples
  return { level: 'none', budget: 0 };
}


// ══════════════════════════════════════════════════════════════════════════════
// FEATURE 3: CERVEAU SELON LA DEMANDE (2026-10-22, Kouider : « +310 €/mois c'est trop »)
// Quotidien (résas, dispo, agenda, rappels, WhatsApp, appels…) → Haiku 5.5 (~20× moins cher), mêmes outils.
// Réflexion, conseils, textes envoyés à d'autres, photos, recherche web, code → Sonnet 5.5.
// Interrupteur app_kv « billing:chat_model » : 'auto' (défaut) | 'sonnet' (tout sur Sonnet comme avant).
// ══════════════════════════════════════════════════════════════════════════════
const SONNET_RE = /r[ée]fl[ée]chi|analys|ton avis|tu en pense|penses?[- ]tu|pourquoi|compar|conseil|d[ée]cid|id[ée]e|strat[ée]g|optimis|am[ée]lior|rentab|projet|invest|business|n[ée]goci|r[ée]dige|[ée]cri[st]|r[ée]ponds?[- ]lui|r[ée]pond[- ]?(au|à|a)|propos|envo\w* (un|une|le|la|sa|ma) (nouvel |nouveau )?(e-?mail|mail|courrier|message|r[ée]ponse)|lettre|devis|contrat|annonce|post\b|site|document|pdf|pr[ée]sentation|plan\b|dossier|explique|r[ée]sum|claude|sonnet|en d[ée]tail|code|bug|github|deploy|typescript|whats?app/i;
const SPORT_RE = /sport|s[ée]ance|entra[iî]n|muscu|salle|gym|forme\b|exercice|cardio|course|courir|footing|abdos?|pompes|squat|d[ée]velopp[ée]|s[ée]rie|r[ée]p[ée]tition|repos|deload|programme|routine|poids|kilo|calories|prot[ée]ine|repas|nutrition|r[ée]gime|coach/i;
const BUSINESS_RE = /fik|client|r[ée]serv|r[ée]sas?\b|location|lou(er|é|e)\b|voiture|v[ée]hicule|flotte|prix|tarif|paiement|pay[ée]|caution|facture|revenu|chiffre|b[ée]n[ée]fice|marge|argent|dette|prospect|d[ée]march|vente|vendre|achat|acheter|commande|houari|partenaire|fournisseur|concierg|immo|appart|dinar|euro|\bda\b|taux|budget|march[ée]|concurren|clientèle|commercial|mentor/i;
let chatModeCache: { mode: string; at: number } = { mode: 'auto', at: 0 };
async function chatMode(): Promise<string> {
  if (Date.now() - chatModeCache.at > 60_000) {
    try {
      const { kvGet } = await import('./app-store.js');
      chatModeCache = { mode: (await kvGet('billing:chat_model')) ?? 'auto', at: Date.now() };
    } catch { chatModeCache.at = Date.now(); }
  }
  return chatModeCache.mode;
}
export function setChatModeCache(mode: string): void { chatModeCache = { mode, at: Date.now() }; }

const CLAUDE_FAST_EMERGENCY = 'claude-haiku-5-5';
export function pickChatModel(messages: Message[], o: { thinking: boolean; web: boolean; image: boolean }): { model: string; why: string } {
  if (o.thinking) return { model: 'claude-sonnet-5-5', why: 'réflexion' };
  if (o.web)      return { model: 'claude-sonnet-5-5', why: 'recherche web' };
  if (o.image)    return { model: 'claude-sonnet-5-5', why: 'photo' };
  const last = [...messages].reverse().find(m => m.role === 'user');
  const text = spokenText(last?.content).replace(/whats?app business/gi, 'WhatsApp');
  if (!text.trim())         return { model: 'claude-sonnet-5-5', why: 'contenu riche' };
  if (text.length > 350)    return { model: 'claude-sonnet-5-5', why: 'long message' };
  if (SONNET_RE.test(text)) return { model: 'claude-sonnet-5-5', why: 'demande importante' };
  // Kouider 25/10 : « les trucs pas importants restent sur Haiku, mais la routine sport et le business passent par Sonnet »
  if (SPORT_RE.test(text)) return { model: 'claude-sonnet-5-5', why: 'sport' };
  if (BUSINESS_RE.test(text)) return { model: 'claude-sonnet-5-5', why: 'business' };
  // Retouche d'un texte qui partira chez un client (« enlève le bonjour », « mets-le plus pro ») → Sonnet ;
  // un simple « oui envoie » reste sur Haiku (l'envoi exige le texte exact déjà relu, rien ne part de travers)
  const prev = [...messages].reverse().find(m => m.role === 'assistant');
  const raw = typeof last?.content === 'string' ? last.content : '';
  const prevText = (typeof prev?.content === 'string' ? prev.content : '') + ' ' + raw.slice(0, raw.length - text.length);
  const lookup = /^\W*(quel|qu['’]|quoi|est[- ]ce|as[- ]tu|lis|li\b|v[ée]rifie|regarde|consulte|montre|c['’]est (quoi|fait)|supprim|annul|rappelle|confirm)/i.test(text.trim());
  const yesNo = /^\W*(oui|ok|ouais|non|nan|vas[- ]y|go|envoie|envoi|valide|confirme|c'est bon|parfait|annule)\b[\w\s'’-]{0,20}$/i.test(text.trim());
  // « Oui » à « je l'envoie ? » (WhatsApp, mail) : Haiku répondait « WhatsApp pas connecté » sans lancer l'outil (25/10) → Sonnet
  // « Oui » / « ok » qui suit une proposition sport ou business garde le même cerveau que la proposition
  const prevClean = prevText.replace(/\[note interne[^\]]*\]/g, '');
  if (yesNo && SPORT_RE.test(prevClean)) return { model: 'claude-sonnet-5-5', why: 'sport (suite)' };
  if (yesNo && BUSINESS_RE.test(prevClean)) return { model: 'claude-sonnet-5-5', why: 'business (suite)' };
  if (yesNo && /envo|confirm/i.test(prevText.replace(/\[note interne[^\]]*\]/g, ''))) return { model: 'claude-sonnet-5-5', why: 'confirmation d\'envoi' };
  if (/\bpro\b|enl[eè]ve|rajoute|ajoute|reformul|corrige|modifie|change (le|la|les|ce)|plus (court|long|poli|gentil|chaleureux)|\bton (plus|moins)\b|\bsur un ton\b/i.test(text)
      || (!yesNo && !lookup && /je l.envoie|à envoyer|relecture|r[ée]ponse propos[ée]e|brouillon/i.test(prevText))) {
    return { model: 'claude-sonnet-5-5', why: 'texte pour un client' };
  }
  return { model: 'claude-haiku-5-5', why: 'quotidien' };
}

// ══════════════════════════════════════════════════════════════════════════════
// FEATURE 4: WEB SEARCH NATIF ANTHROPIC — Server Tool automatique
// ══════════════════════════════════════════════════════════════════════════════
export function needsWebSearch(messages: Message[]): boolean {
  const lastUser = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUser) return false;

  const text = spokenText(lastUser.content).toLowerCase();

  // Pas « aujourd'hui », « anthropic », « cours », « résultat » seuls : « mails envoyés aujourd'hui », « reçu Anthropic »… sont internes
  const webSearchPatterns = /actualités?|news|dernières nouvelles|claude.*nouveau|openai|gpt|prix.*actuel|bourse|événement|match|score|météo.*monde|température.*à|qui a gagné|résultat (du|des|de l)[a-zà-ü ]*(match|élection|vote|bac)|élection/i;

  return webSearchPatterns.test(text);
}

// Server tool web_search natif Anthropic
const ANTHROPIC_WEB_SEARCH_TOOL: Anthropic.Tool = {
  type: 'web_search_20260209' as any,
  name: 'web_search',
} as any;

// Recherche d'outils (BM25) — les outils hors CORE_TOOLS sont envoyés avec defer_loading
const DEFER_THRESHOLD = 60;
const TOOL_SEARCH_TOOL: Anthropic.Tool = { type: 'tool_search_tool_bm25_20251119', name: 'tool_search_tool_bm25' } as any;
const TOOL_SEARCH_HINT =
  "Une partie de tes outils est cachée pour aller plus vite : avant de dire que tu ne peux pas faire quelque chose, " +
  "cherche l'outil adapté avec tool_search_tool_bm25 (requête courte en français, ex. « kilométrage voiture », « contrat signature »).";
// Kouider 25/10 (« Dzaryx doit redevenir aussi performant que la semaine passée ») : conversion inventée (15 900 €) puis
// « je n'ai pas d'outil de change », et message WhatsApp lu sans réponse proposée.
const MONEY_WA_HINT =
  "ARGENT : toute conversion dinar ↔ euro passe par un outil (gold_watch action change = square du jour, ou convert_currency), jamais un chiffre de tête. "
  + "En Algérie « 230 millions » = millions de centimes = 2 300 000 DA ; un client qui écrit « budget 2 300 000 » parle en DA. Donne DA + € au square directement, sans demander « tu veux ? ». "
  + "WHATSAPP : quand tu donnes à Kouider un message client resté sans réponse, ajoute TOUJOURS une réponse proposée (courte, polie, au nom de FIK) et demande « je lui envoie ? ». "
  + "NOS CONDITIONS (location, acompte, caution, papiers, livraison, adresse, vente, immobilier, packs) : outil conditions_fik = texte exact du site, à appeler avant de les donner ou de les écrire à un client ; jamais « je n'ai pas de fiche de conditions ». "
  + "IDÉES : quand Kouider lâche une envie en passant (« ce serait bien que… », « j'aimerais qu'un jour tu… », « il faudrait que… », « dommage que tu ne… ») sur ce que tu pourrais faire, termine ta réponse par « Je me le code cette nuit ? » ; à son oui → se_coder add avec son idée complète. "
  + "ASSISTANT UNIVERSEL (il a arrêté ChatGPT et Gemini pour toi) : « envoie-moi / montre-moi une photo, un lien, un site, une vidéo de X » → envoie_moi (vraies photos sur Telegram ou dans l'app). Calculs, %, crédit, TVA, unités, dates, J-x, Ramadan/Aïd, heure ailleurs, prière d'une ville, QR code, mot de passe, zakat, listes → boite_a_outils (jamais de tête). Question générale (santé, droit, histoire, tech, recette, traduction, rédaction, code, conseil) : réponds aussi bien qu'eux — d'abord la réponse directe en 1-2 phrases, puis l'essentiel structuré, chiffres vérifiés par un outil, jamais « je ne peux pas » sans avoir cherché l'outil. "
  + "Après son oui : lance whatsapp_web send TOUT DE SUITE. Ne dis jamais « pas connecté » ou « je ne peux pas » sans qu'un outil l'ait répondu à CE tour.";
const CORE_TOOLS = new Set([
  // Locations, flotte, clients, argent
  'list_bookings', 'create_booking', 'update_booking', 'cancel_booking', 'check_car_availability', 'get_fleet_status', 'check_margin',
  'get_client_profile', 'get_client_brain', 'add_client_note', 'check_client', 'get_client_history',
  'get_payment_status', 'record_payment', 'get_unpaid_bookings', 'get_late_returns', 'get_financial_report',
  'get_revenue_report', 'get_daily_report', 'record_expense', 'get_expenses',
  // Communication, agenda, mails
  'send_whatsapp_to_client', 'send_telegram_message', 'call_me', 'pause_calls', 'schedule_reminder', 'mes_taches', 'mes_achats', 'promos_air_algerie', 'voyage', 'mon_analyse',
  'list_emails', 'read_email', 'read_email_thread', 'read_email_attachment', 'manage_emails', 'draft_email', 'send_email', 'examine_message', 'create_calendar_event', 'list_calendar_events',
  // Mémoire et PC
  'remember_info', 'recall_memory', 'search_conversations', 'create_intention', 'list_intentions',
  'set_private_mode', 'show_my_memory', 'send_nexus_command', 'nexus_screenshot', 'ping_nexus',
  'web_search', 'assign_task', 'list_team_tasks', 'create_goal', 'save_procedure',
  // Se décrire sans inventer + documents
  'list_my_capabilities', 'acces_associe', 'options_fik', 'mes_outils', 'equipe_fik', 'partage_fik', 'envoie_moi', 'boite_a_outils', 'mots_vocaux', 'whatsapp_web', 'conditions_fik', 'convert_currency', 'business_mentor', 'quotidien', 'kouider_dossier', 'life_coach', 'liberte', 'vitalite', 'vie', 'ma_semaine', 'mes_records', 'mes_biens', 'ma_societe', 'mes_documents', 'offre_gestion', 'grand_coach', 'mes_finances', 'projet_business', 'family_care', 'papa_time', 'forme', 'run_self_test', 'get_upcoming_seasons', 'cloud_pc', 'watch_page', 'web_routine', 'air_algerie_search', 'air_algerie_watch', 'gold_watch', 'protocol', 'photo_memory', 'anti_arnaque', 'meetings', 'gardien_nuit', 'negociateur', 'predictions', 'rappel_lieu', 'escouade', ...JARVIS3_NAMES, 'create_google_doc', 'send_doc_pdf', 'business_simulator', 'partners', 'create_google_sheet', 'create_presentation_doc', 'create_demo_site', 'get_demo_site', 'carte_live_demo_link', 'create_client_site', 'manage_client_site', 'fik_site_contract', 'flash_offer', 'billing', 'morning_routine', 'sport_coach', 'gps_assistant', 'travel',
  // Position live (Telegram) + trajet avec trafic réel
  'get_my_location', 'iphone', 'radars', 'get_travel_time', 'list_agenda_events', 'update_agenda_event', 'delete_agenda_event',
]);

export const CORE_TOOL_NAMES = [...CORE_TOOLS];   // grand ménage du mois (self-dev.ts)

// ── Extraction des citations depuis la réponse ────────────────────────────────
function extractCitations(content: Anthropic.ContentBlock[]): CitationInfo[] {
  const citations: CitationInfo[] = [];

  for (const block of content) {
    if ((block as any).type === 'citation') {
      const citationBlock = block as any;
      citations.push({
        text:       citationBlock.cited_text ?? '',
        source:     citationBlock.source?.title ?? citationBlock.source?.url ?? 'source inconnue',
        startIndex: citationBlock.start_index ?? 0,
        endIndex:   citationBlock.end_index ?? 0,
      });
    }
  }

  return citations;
}

// ── Tool-use chat (agentic loop) avec Tool Streaming + Compaction ────────────
export async function chatWithTools(
  messages:       Message[],
  systemExtra?:   string,
  sessionId?:     string,
  onToolStart?:   ToolStartCallback,
  onToolDone?:    ToolDoneCallback,
  onTextChunk?:   (chunk: string) => void,
  imageBase64?:   string,
  imageMime?:     string,
  toolOverride?:  Anthropic.Tool[],  // Phase 3: agent-specific tool subset
  scope?:         { system: string; allow: Set<string> },   // 29/11 associé Karim : ses consignes (sans la vie de Kouider) + ses outils seulement
): Promise<ClaudeResponse> {

  const sid = sessionId ?? randomUUID();

  // ══════════════════════════════════════════════════════════════════════════
  // FAST MODE CHECK — Questions simples → Haiku sans outils
  // ══════════════════════════════════════════════════════════════════════════
  const baseSystem: Anthropic.TextBlockParam[] = scope ? [{ type: 'text', text: scope.system }] : CACHED_SYSTEM;
  if (isFastModeEligible(messages)) {
    console.log('[claude] ⚡ FAST MODE: Question simple détectée');
    const systemBlocks: Anthropic.TextBlockParam[] = [...baseSystem];
    if (systemExtra) systemBlocks.push({ type: 'text', text: systemExtra });

    const response = await client.messages.create({
      model:      'claude-haiku-5-5',
      max_tokens: 512,
      system:     systemBlocks,
      messages:   messages.map(m => ({ role: m.role, content: m.content })),
    });

    const text = response.content
      .filter(b => b.type === 'text')
      .map(b => (b as Anthropic.TextBlock).text)
      .join('');

    return {
      text,
      inputTokens:  response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      stopReason:   response.stop_reason ?? 'end_turn',
      mode:         'fast',
      toolsExecuted: [],  // fast mode: aucun outil appelé
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // COMPACTION: Si historique trop long, résumer avant d'envoyer à Claude
  // ══════════════════════════════════════════════════════════════════════════
  let processedMessages = messages;
  if (sid.startsWith('voice_') && needsCompaction(messages)) {
    // Voix / Siri : pas de résumé par IA (+4 s à chaque tour, le Raccourci Siri abandonne vers 17 s — 28/10) → 10 derniers messages
    let i = Math.max(0, messages.length - 10);
    while (i < messages.length - 1 && (messages[i].role !== 'user' || typeof messages[i].content !== 'string')) i++;
    processedMessages = messages.slice(i);
    console.log(`[compaction] voix : historique coupé ${messages.length} → ${processedMessages.length} messages (sans résumé)`);
  } else if (needsCompaction(messages)) {
    console.log(`[compaction] Historique trop long (${messages.length} msgs) — compaction en cours…`);
    processedMessages = await compactIfNeeded(messages, sid);
    console.log(`[compaction] Réduit à ${processedMessages.length} messages`);
  }

  // Build system array with caching on the main system prompt
  const systemBlocks: Anthropic.TextBlockParam[] = [...baseSystem];
  if (systemExtra) {
    systemBlocks.push({ type: 'text', text: systemExtra });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ADAPTIVE THINKING: Ajuster le budget selon la complexité
  // Mode vocal (voice_) = priorité VITESSE : pas de réflexion étendue (elle ajoute
  // plusieurs secondes avant le premier mot). Les outils + gates anti-hallucination
  // garantissent déjà l'exactitude des données. Le texte garde la réflexion.
  // ══════════════════════════════════════════════════════════════════════════
  const isVoiceTurn = sid.startsWith('voice_');
  const complexity = analyzeComplexity(processedMessages);
  const useThinking = !isVoiceTurn && complexity.level !== 'none';
  const thinkingBudget = isVoiceTurn ? 0 : complexity.budget;

  // ══════════════════════════════════════════════════════════════════════════
  // WEB SEARCH NATIF: Ajouter le server tool si nécessaire
  // ══════════════════════════════════════════════════════════════════════════
  const useWebSearch = needsWebSearch(processedMessages);

  // Phase 3 : l'agent choisi (Réservations, Finance…) donne ses outils PRÉFÉRÉS (chargés d'office), mais TOUS les autres
  // restent trouvables par la recherche d'outils. Avant, l'agent ne voyait que son sous-ensemble → « je n'ai pas d'outil
  // WhatsApp / pour supprimer un événement / pour ta position » selon les mots de la phrase.
  const preferred = toolOverride ? new Set(toolOverride.map(t => t.name)) : null;
  const activeDzaryxTools = scope ? Dzaryx_TOOLS.filter(t => scope.allow.has(t.name)).map(neutralTool) : Dzaryx_TOOLS;
  const baseTools = useWebSearch
    ? activeDzaryxTools.filter(t => t.name !== 'web_search')
    : activeDzaryxTools;
  // Recherche d'outils côté serveur : au-delà de DEFER_THRESHOLD outils (route « Général » = les 201),
  // seuls les outils courants restent chargés ; les autres sont trouvés à la demande par le modèle.
  // ~35 000 tokens d'outils en moins par message, et moins de confusion entre outils voisins.
  const useToolSearch = baseTools.length > DEFER_THRESHOLD;
  // Ordre pensé pour le cache (28/10) : outils → consignes → historique forment UN préfixe. Avant, les outils de l'agent du
  // moment (Réservations, Finance…) et le retrait de web_search étaient mélangés aux outils de base → chaque changement de
  // sujet réécrivait tout le cache (outils + 35k de consignes, ~95 % de la facture). Maintenant : les outils de base, toujours
  // dans le même ordre, d'abord (point de cache 1 h sur le dernier), puis ce qui varie. Mêmes outils chargés qu'avant.
  const stableCore = activeDzaryxTools.filter(t => CORE_TOOLS.has(t.name) && t.name !== 'web_search');
  const coreNames  = new Set(stableCore.map(t => t.name));
  const scopedTools: Anthropic.Tool[] = useToolSearch
    ? [TOOL_SEARCH_TOOL,
       ...stableCore.map((t, i) => (i === stableCore.length - 1 ? ({ ...t, cache_control: { type: 'ephemeral', ttl: '1h' } } as Anthropic.Tool) : t)),
       ...baseTools.filter(t => !coreNames.has(t.name) && (t.name === 'web_search' || preferred?.has(t.name))),
       ...baseTools.filter(t => !coreNames.has(t.name) && t.name !== 'web_search' && !preferred?.has(t.name)).map(t => ({ ...t, defer_loading: true } as Anthropic.Tool))]
    : baseTools;
  if (useToolSearch) systemBlocks.push({ type: 'text', text: TOOL_SEARCH_HINT });
  if (!scope) systemBlocks.push({ type: 'text', text: MONEY_WA_HINT });
  const tools: Anthropic.Tool[] = useWebSearch
    ? [...scopedTools, ANTHROPIC_WEB_SEARCH_TOOL]
    : scopedTools;

  let apiMessages: Anthropic.MessageParam[] = processedMessages.map(m => ({
    role:    m.role,
    content: m.content,
  }));

  // Guard: ignore oversized images (Claude limit ~5 MB decoded ≈ 6.7 MB base64)
  if (imageBase64 && imageBase64.length > 6_700_000) {
    console.warn('[vision] Image trop grande (%d chars b64) — ignorée', imageBase64.length);
    imageBase64 = undefined;
  }

  // Inject live camera frame into the last user message if provided
  if (imageBase64) {
    const mime = (imageMime ?? 'image/jpeg') as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
    const lastIdx = apiMessages.length - 1;
    const lastMsg = apiMessages[lastIdx];
    if (lastMsg && lastMsg.role === 'user') {
      const textContent = typeof lastMsg.content === 'string' ? lastMsg.content : '';
      apiMessages[lastIdx] = {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime, data: imageBase64 } },
          { type: 'text', text: textContent || '(Que vois-tu sur cette image ?)' },
        ],
      };
      console.log('[vision] 📷 Frame caméra injectée dans le message utilisateur');
    }
  }

  const pick = (await chatMode()) === 'sonnet'
    ? { model: 'claude-sonnet-5-5', why: 'tout sur Sonnet (réglage)' }
    : pickChatModel(processedMessages, { thinking: useThinking, web: useWebSearch, image: !!imageBase64 });
  const _cmp = await import('./anthropic-compat.js');
  let chatModel = _cmp.inClaudeEmergency() && !_cmp.claudeOnDemand() ? CLAUDE_FAST_EMERGENCY : pick.model;   // « utilise Claude » → choix normal   // secours : toujours le moins cher
  console.log(`[claude] 🧭 cerveau : ${chatModel} (${pick.why})`);

  let inputTokens      = 0;
  let outputTokens     = 0;
  let cacheReadTokens  = 0;
  let cacheWriteTokens = 0;
  let thinkingTokens   = 0;
  let finalText        = '';
  let allCitations: CitationInfo[] = [];
  const toolsExecuted: ToolExecution[] = [];  // ← tracking réel

  if (useThinking) {
    const lastContent = processedMessages[processedMessages.length - 1]?.content;
    const preview = typeof lastContent === 'string' ? lastContent.slice(0, 60) : '[image]';
    console.log(`[claude] 🧠 ADAPTIVE THINKING: ${complexity.level} (${thinkingBudget} tokens) pour: "${preview}..."`);
  }
  if (useWebSearch)  console.log('[claude] 🌐 WEB SEARCH NATIF: Activé pour cette requête');

  // Agentic loop — max 30 tool rounds (more for coding tasks)
  const lastText = (processedMessages.at(-1)?.content ?? '').toString().toLowerCase();
  const isCodingTask = /code|fichier|github|modifier|écrire|lire|debug|railway|deploy|typescript|push|commit|programme|script/i.test(lastText);
  const maxRounds = isCodingTask ? 30 : 15;
  const loopDeadline = Date.now() + 5 * 60_000; // 5 min wall-clock max
  // Garde-fou anti-boucle (idée OpenClaw) : même outil + mêmes arguments → 3 erreurs identiques d'affilée
  // ou 4 appels identiques = on prévient le modèle ; s'il insiste, on arrête la boucle.
  const loopSeen = new Map<string, { calls: number; lastErr: string; streak: number; warned: boolean }>();
  let loopStop = '';

  for (let round = 0; round < maxRounds; round++) {
    if (Date.now() > loopDeadline) {
      console.warn('[claude] ⏱ Wall-clock timeout — agentic loop interrompu après 5 min');
      break;
    }
    let response: Awaited<ReturnType<typeof client.messages.create>> | null = null;
    let currentMessages = apiMessages;

    let streamChunkEmitted = false;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const createParams: Anthropic.MessageCreateParamsNonStreaming = {
          model:      chatModel,
          max_tokens: 16000,
          system:     systemBlocks,
          tools:      tools,
          messages:   currentMessages,
          // Cache automatique de la fin de la conversation : à chaque tour d'outil, consignes du jour + historique
          // + résultats déjà vus sont RELUS (0,1×) au lieu d'être repayés plein tarif (~11k jetons par tour avant)
          cache_control: { type: 'ephemeral' },
          // Haiku au quotidien : effort moyen (choix d'outils fiable) plutôt que « low » par défaut
          ...(chatModel === 'claude-haiku-5-5' ? { output_config: { effort: 'medium' } } : {}),
        } as Anthropic.MessageCreateParamsNonStreaming;

        if (useThinking && thinkingBudget > 0) {
          (createParams as any).thinking = {
            type:          'enabled',
            budget_tokens: thinkingBudget,
          };
        }

        const stream = client.messages.stream(createParams as any);
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            streamChunkEmitted = true;
            onTextChunk?.(event.delta.text);
          }
        }
        response = await stream.finalMessage();
        break;
      } catch (err) {
        if (streamChunkEmitted) throw err;
        const status = (err as { status?: number }).status;
        if (chatModel === 'claude-haiku-5-5' && attempt < 2 && status !== 429 && !/credit balance/i.test(String((err as Error).message))) {
          console.warn(`[claude] Haiku a échoué (${status ?? 'réseau'}) → Sonnet prend le relais`);
          chatModel = 'claude-sonnet-5-5';
          continue;
        }
        if (status === 429 && attempt < 2) {
          console.warn(`[claude] Rate limit 429 — attente 65s (tentative ${attempt + 1}/3)`);
          await new Promise(r => setTimeout(r, 65_000));
        } else if (status === 529 && attempt < 2) {
          console.warn(`[claude] Overloaded 529 — attente 30s (tentative ${attempt + 1}/3)`);
          await new Promise(r => setTimeout(r, 30_000));
        } else if (status === 422 && attempt < 2) {
          console.warn('[claude] Context trop long 422 — emergency compaction');
          const emergencyMessages = await emergencyCompact(
            currentMessages.map(m => ({
              role: m.role as 'user' | 'assistant',
              content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
            })),
            sid,
          );
          currentMessages = emergencyMessages.map(m => ({
            role:    m.role,
            content: m.content,
          }));
          console.log(`[compaction] Emergency: réduit à ${currentMessages.length} messages`);
        } else {
          throw err;
        }
      }
    }
    if (!response) throw new Error('Claude API unavailable after retries');

    inputTokens  += response.usage.input_tokens;
    outputTokens += response.usage.output_tokens;

    const usage = response.usage as Anthropic.Usage & {
      cache_read_input_tokens?:     number;
      cache_creation_input_tokens?: number;
    };
    if (usage.cache_read_input_tokens)     cacheReadTokens  += usage.cache_read_input_tokens;
    if (usage.cache_creation_input_tokens) cacheWriteTokens += usage.cache_creation_input_tokens;

    // Track cost per API call (fire-and-forget)
    trackTokenUsage(
      chatModel,
      response.usage.input_tokens,
      response.usage.output_tokens,
      usage.cache_read_input_tokens ?? 0,
      usage.cache_creation_input_tokens ?? 0,
      `chat-${sid.replace(/[_:].*$/, '')}`,
    ).catch(() => {});

    if (usage.cache_read_input_tokens || usage.cache_creation_input_tokens) {
      console.log(`[claude-cache] read=${usage.cache_read_input_tokens ?? 0} write=${usage.cache_creation_input_tokens ?? 0} regular=${response.usage.input_tokens}`);
    }

    const thinkingBlocks = response.content.filter((b: any) => b.type === 'thinking');
    if (thinkingBlocks.length > 0) {
      const totalThinking = thinkingBlocks.reduce((sum: number, b: any) => sum + (b.thinking?.length ?? 0), 0);
      thinkingTokens += Math.ceil(totalThinking * 0.25);
      console.log(`[claude-thinking] ${thinkingBlocks.length} blocs de réflexion (${thinkingTokens} tokens estimés)`);
    }

    const textBlocks = response.content.filter(b => b.type === 'text');
    finalText = textBlocks.map(b => (b as Anthropic.TextBlock).text).join('');
    // Sonnet 5.5 peut décliner une demande (stop_reason « refusal ») même après le repli serveur
    if ((response.stop_reason as string) === 'refusal' && !finalText.trim()) {
      console.warn('[claude] refus du modèle :', JSON.stringify((response as any).stop_details ?? {}));
      finalText = "Je ne peux pas traiter cette demande telle quelle. Reformule-la autrement et je réessaie.";
    }

    const citations = extractCitations(response.content);
    if (citations.length > 0) {
      allCitations = [...allCitations, ...citations];
      console.log(`[claude-citations] ${citations.length} citation(s) extraite(s)`);
    }

    if (response.stop_reason === 'end_turn' || response.stop_reason === 'stop_sequence') {
      const mode = useThinking ? 'thinking' : 'normal';
      return {
        text: finalText,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        thinkingTokens,
        stopReason: response.stop_reason,
        mode,
        citations: allCitations.length > 0 ? allCitations : undefined,
        toolsExecuted,
      };
    }

    if (response.stop_reason !== 'tool_use') {
      const mode = useThinking ? 'thinking' : 'normal';
      return {
        text: finalText,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        thinkingTokens,
        stopReason: response.stop_reason ?? 'end_turn',
        mode,
        citations: allCitations.length > 0 ? allCitations : undefined,
        toolsExecuted,
      };
    }

    const toolUseBlocks = response.content.filter(b => b.type === 'tool_use') as Anthropic.ToolUseBlock[];
    if (!toolUseBlocks.length) break;

    apiMessages = [...apiMessages, { role: 'assistant', content: response.content }];

    for (const block of toolUseBlocks) {
      if (onToolStart) {
        console.log(`[tool-stream] ▶ START: ${block.name}`);
        onToolStart(block.name, block.input as Record<string, unknown>);
      }
    }

    const toolResults: Anthropic.ToolResultBlockParam[] = await Promise.all(
      toolUseBlocks.map(async (block) => {
        // Le web_search natif Anthropic arrive en bloc `server_tool_use` (filtré plus haut) :
        // un bloc `tool_use` nommé web_search est notre outil local (Tavily & co) → on l'exécute.
        console.log(`[tools] Executing: ${block.name}`, block.input);
        let raw: string;
        let toolSuccess = false;
        for (let t = 0; ; t++) {
          try {
            raw = await executeTool(block.name, block.input as Record<string, unknown>, sid);
            // Considéré succès si pas de "Tool error:" et ne commence pas par ❌
            toolSuccess = !raw.startsWith('Tool error:') && !raw.trimStart().startsWith('❌');
            break;
          } catch (toolErr) {
            if (t >= 2) { raw = `Tool error: ${toolErr instanceof Error ? toolErr.message : String(toolErr)}`; toolSuccess = false; break; }
            await new Promise(r => setTimeout(r, 1_000 * 2 ** t));
          }
        }
        let content = typeof raw === 'string' ? raw : JSON.stringify(raw);

        const loopKey = `${block.name}:${JSON.stringify(block.input ?? {})}`;
        const ls = loopSeen.get(loopKey) ?? { calls: 0, lastErr: '', streak: 0, warned: false };
        ls.calls++;
        if (toolSuccess) { ls.streak = 0; ls.lastErr = ''; }
        else { const e = content.slice(0, 200); ls.streak = e === ls.lastErr ? ls.streak + 1 : 1; ls.lastErr = e; }
        loopSeen.set(loopKey, ls);
        if (ls.streak >= 3 || ls.calls >= 4) {
          if (ls.warned) {
            loopStop = `⚠️ J'ai arrêté : l'outil ${block.name} tournait en rond (${ls.streak >= 3 ? 'même erreur répétée' : 'même appel répété'}). Dernier résultat : ${content.slice(0, 200)}`;
          } else {
            ls.warned = true;
            console.warn(`[loop-guard] ${block.name} répété (calls=${ls.calls}, streak=${ls.streak})`);
            content += `\n\n[GARDE-FOU] Tu as déjà appelé ${block.name} avec exactement ces arguments ${ls.calls} fois`
              + `${ls.streak >= 3 ? ` (même erreur ${ls.streak} fois)` : ''}. Ne le rappelle plus ainsi : change d'approche ou explique le problème à Kouider.`;
          }
        }

        // ── Execution trace obligatoire ─────────────────────────────────
        toolsExecuted.push({ name: block.name, success: toolSuccess, result: content.slice(0, 300) });
        console.log(`[execution-trace] tool_name=${block.name} tool_called=true tool_success=${toolSuccess} result="${content.slice(0, 100).replace(/\n/g, '↵')}"`);

        console.log(`[tools] Result: ${content.slice(0, 200)}`);

        if (onToolDone) {
          console.log(`[tool-stream] ✅ DONE: ${block.name}`);
          onToolDone(block.name, content.slice(0, 500));
        }

        return {
          type:        'tool_result' as const,
          tool_use_id: block.id,
          content,
        };
      }),
    );

    apiMessages = [...apiMessages, { role: 'user', content: toolResults }];
    if (loopStop) { console.warn(`[loop-guard] boucle arrêtée : ${loopStop.slice(0, 120)}`); finalText = loopStop; break; }
  }

  const mode = useThinking ? 'thinking' : 'normal';
  return {
    text: finalText || 'Désolé, erreur interne.',
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    thinkingTokens,
    stopReason: 'end_turn',
    mode,
    citations: allCitations.length > 0 ? allCitations : undefined,
    toolsExecuted,
  };
}

// ── Simple chat (no tools) ────────────────────────────────────
export async function chat(
  messages:     Message[],
  systemExtra?: string,
): Promise<ClaudeResponse> {
  const systemBlocks: Anthropic.TextBlockParam[] = [...CACHED_SYSTEM];
  if (systemExtra) systemBlocks.push({ type: 'text', text: systemExtra });

  const response = await client.messages.create({
    model:      'claude-haiku-5-5',
    max_tokens: 1024,
    system:     systemBlocks,
    messages,
  });

  const text = response.content
    .filter(b => b.type === 'text')
    .map(b => (b as { type: 'text'; text: string }).text)
    .join('');


  return {
    text,
    inputTokens:  response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    stopReason:   response.stop_reason ?? 'end_turn',
    toolsExecuted: [],
  };
}

// Streaming version — calls onChunk for each text delta, returns full response
export async function chatStream(
  messages:     Message[],
  systemExtra:  string | undefined,
  onChunk:      (chunk: string) => void,
): Promise<ClaudeResponse> {
  const systemBlocks: Anthropic.TextBlockParam[] = [...CACHED_SYSTEM];
  if (systemExtra) systemBlocks.push({ type: 'text', text: systemExtra });

  let fullText     = '';
  let inputTokens  = 0;
  let outputTokens = 0;
  let stopReason   = 'end_turn';

  const stream = client.messages.stream({
    model:      'claude-haiku-5-5',
    max_tokens: 1024,
    system:     systemBlocks,
    messages,
  });

  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      fullText += event.delta.text;
      onChunk(event.delta.text);
    } else if (event.type === 'message_start') {
      inputTokens = event.message.usage.input_tokens;
    } else if (event.type === 'message_delta') {
      outputTokens = event.usage.output_tokens;
      stopReason   = event.delta.stop_reason ?? 'end_turn';
    }
  }

  trackTokenUsage('claude-haiku-5-5', inputTokens, outputTokens, 0, 0, 'chat-rapide').catch(() => {});
  return { text: fullText, inputTokens, outputTokens, stopReason, toolsExecuted: [] };
}

export async function detectIntent(userMessage: string, context: string): Promise<{
  intent:  string;
  action?: string;
  params?: Record<string, unknown>;
  requiresValidation: boolean;
}> {
  const prompt = `Analyse ce message et retourne un JSON structuré pour exécuter l'action.

CONTEXTE ACTUEL (réservations, flotte, agenda):
${context}

Message utilisateur: "${userMessage}"

ACTIONS DISPONIBLES:
- update_reservation: params = { id (UUID de la réservation), + champs à modifier: client_name, end_date, start_date, car_id, final_price, rented_by, status, notes }
- create_reservation: params = { client_name, vehicle_id, vehicle_name, start_date, end_date, daily_rate }
- cancel_reservation: params = { id }
- list_reservations: params = { status?, vehicle_id?, date? }
- check_availability: params = { vehicle_id, start_date, end_date }
- get_financial_report: params = { year?, month? } — DÉCLENCHER POUR: "rapport financier", "combien j'ai gagné", "bénéfice depuis janvier", "total depuis début d'année", "part Houari", "part Kouider", "bilan", "chiffre d'affaires"
- set_booking_owner: params = { id, rented_by: "Kouider"|"Houari" }
- store_document: params = { clientPhone, clientName, type, fileName, base64 }
- read_site_file: params = { path }
- update_site_file: params = { path, content, message? }
- generate_tiktok: params = { topic, vehicle_name? }
- learn_rule: params = { instruction }
- reply_to_client: TOUJOURS requiresValidation=true

IMPORTANT: Si update_reservation → trouve l'ID UUID dans le contexte en cherchant par nom client ou véhicule mentionné.
IMPORTANT: Si message contient "depuis janvier", "début d'année", "cette année" → get_financial_report sans month param (rapport annuel).

Retourne UNIQUEMENT un JSON valide:
{
  "intent": "reservation|financial_report|content_generation|pc_command|query|conversation|rule_learning",
  "action": "action_name_or_null",
  "params": {},
  "requiresValidation": false,
  "reasoning": "courte explication"
}`;

  const response = await client.messages.create({
    model:      'claude-haiku-5-5',
    max_tokens: 256,
    messages:   [{ role: 'user', content: prompt }],
  });
  const res = {
    text: response.content
      .filter(b => b.type === 'text')
      .map(b => (b as { type: 'text'; text: string }).text)
      .join(''),
  };

  try {
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON found');
    return JSON.parse(jsonMatch[0]) as {
      intent:  string;
      action?: string;
      params?: Record<string, unknown>;
      requiresValidation: boolean;
    };
  } catch {
    return { intent: 'conversation', requiresValidation: false };
  }
}

export async function generateTikTokContent(topic: string, vehicleName?: string): Promise<string> {
  const res = await chat([{
    role:    'user',
    content: `Crée un script TikTok engageant pour Fik Conciergerie Oran.
Sujet: ${topic}
${vehicleName ? `Véhicule: ${vehicleName}` : ''}
Format: accroche + contenu 30 secondes + CTA.
Style: énergie, luxe, algérien moderne.`,
  }]);
  return res.text;
}

export async function learnRule(
  userInstruction: string,
): Promise<{ category: string; rule: string; conditions: object; action: object }> {
  const res = await chat([{
    role:    'user',
    content: `Transforme cette instruction métier en règle structurée JSON.

Instruction: "${userInstruction}"

Retourne UNIQUEMENT ce JSON:
{
  "category": "reservation|validation|pricing|communication|general",
  "rule": "description courte de la règle",
  "conditions": {},
  "action": {}
}`,
  }]);

  try {
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON');
    return JSON.parse(jsonMatch[0]) as {
      category:   string;
      rule:       string;
      conditions: object;
      action:     object;
    };
  } catch {
    return {
      category:   'general',
      rule:       userInstruction,
      conditions: {},
      action:     {},
    };
  }
}
