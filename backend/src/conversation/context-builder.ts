import { getConversationHistory, withToolTrace, getActiveRules, getFleet, getBookings, getRecentUserMessages, getRecentEpisodes, supabase } from '../integrations/supabase.js';
import { ME_STYLE } from '../integrations/human-style.js';
import { turnChannel } from '../integrations/turn-channel.js';
import { kouiderDossierText } from '../integrations/kouider-dossier.js';
import { getOranWeather, formatWeatherForContext, getAlgeriaNews, formatNewsForContext, type WeatherData } from '../integrations/web-search.js';
import { getFinancialReport } from '../integrations/finance.js';
import { formatPricingTable } from '../config/pricing.js';
import type { Message } from '../integrations/claude-api.js';
import { loadCompactionSummary } from './compaction.js';
import { detectLanguage } from './language-detector.js';
import { stripCtx, stripNotifs } from '../integrations/strip-ctx.js';
import { buildMemoryContext, type MemoryContextResult } from './memory-selector.js';
import { detectMood, saveMoodSession, type MoodResult } from '../orchestrator/mood-detector.js';
import { getClientProfile } from '../orchestrator/client-intelligence.js';
import { getClientBrain, getActorBrainContext } from '../integrations/client-brain.js';
import { type OrgMember, DEFAULT_MEMBER } from '../orchestrator/org-resolver.js';
import { getSmartReminders } from '../bi/smart-reminders.js';
import { getLearnedRules, formatRulesForContext } from '../integrations/learned-rules.js';
import { redis } from '../queue/queue.js';
import { recentCallsText } from '../notifications/call-memory.js';
import { ORAN_DARIJA_GUIDE, ORAN_KNOWLEDGE, ORAN_TOPIC_RE } from '../config/oran-knowledge.js';

// Cache météo 5 minutes
let weatherCache: { data: WeatherData; ts: number } | null = null;
async function getCachedWeather(): Promise<WeatherData | undefined> {
  if (weatherCache && Date.now() - weatherCache.ts < 5 * 60 * 1000) return weatherCache.data;
  const w = await getOranWeather().catch(() => undefined);
  if (w) weatherCache = { data: w, ts: Date.now() };
  return w;
}

// Cache flotte + réservations + règles 2 minutes
let fleetCache: { data: any[]; ts: number } | null = null;
let bookingsCache: { data: any[]; ts: number } | null = null;
let rulesCache: { data: any[]; ts: number } | null = null;

async function getCachedRules() {
  if (rulesCache && Date.now() - rulesCache.ts < 2 * 60 * 1000) return rulesCache.data;
  const data = await getActiveRules().catch(() => []);
  rulesCache = { data, ts: Date.now() };
  return data;
}

async function getCachedFleet() {
  if (fleetCache && Date.now() - fleetCache.ts < 2 * 60 * 1000) return fleetCache.data;
  const data = await getFleet().catch(() => []);
  fleetCache = { data, ts: Date.now() };
  return data;
}

async function getCachedBookings() {
  if (bookingsCache && Date.now() - bookingsCache.ts < 2 * 60 * 1000) return bookingsCache.data;
  const data = await getBookings({ limit: 50 }).catch(() => []);
  bookingsCache = { data, ts: Date.now() };
  return data;
}

export interface ConversationContext {
  messages:                  Message[];
  systemExtra:               string;
  sessionId:                 string;
  hasInjectedFinancialData:  boolean;
  hasInjectedFleetData:      boolean;
  hasInjectedBookingsData:   boolean;
  mood:                      MoodResult | null;
  actor:                     OrgMember;
}

// Consignes Siri / appel (2 à 3 000 caractères) répétées dans chaque vieux message : l'historique dépassait le seuil
// et relançait un résumé à CHAQUE tour (+5 s, Siri coupé, 28/10). Le message courant garde sa consigne complète.
const PREAMBLE_RE = /^\s*\[(SIRI|APPEL T[ÉE]L[ÉE]PHONIQUE)[\s\S]*?\]\s*/;
// Notes « [Contexte : …] » collées devant ses messages (GPS, brouillon WhatsApp, ne pas déranger…) : valables UNE fois.
// Gardées en entier dans l'historique, le cerveau les rejouait des heures après (14/11 : note GPS de 10h54 « je l'appelle
// dans 20 secondes pour ton brief du matin » ressortie à 20h07 sur un message à propos de mails). Idée reprise du
// « context editing » d'Anthropic (purge du contexte périmé) : dans l'historique il n'en reste que le début, marqué périmé.
const CONTEXT_NOTE_RE = /^(\s*\[(?:au téléphone|via Siri)\]\s*)?((?:\s*\[Contexte\s*:[\s\S]*?\]\s*)+)/i;
function shortPreamble(content: string): string {
  return content
    .replace(PREAMBLE_RE, (_m, k: string) => k === 'SIRI' ? '[via Siri] ' : '[au téléphone] ')
    .replace(CONTEXT_NOTE_RE, (_m: string, pre: string | undefined, m: string) => {
      const head = m.replace(/^\s*\[Contexte\s*:\s*/i, '').split(/(?<=[.:;])\s/)[0]!.replace(/\]\s*$/, '').slice(0, 110).trim();
      return `${pre ?? ''}[contexte périmé, déjà traité — n'y reviens pas : ${head}…] `;
    });
}

// ── Intent detection: action requests need minimal history (avoids echoing old confirmations) ──
const ACTION_INTENT_PATTERNS: RegExp[] = [
  /résumé (du jour|de la journée|journée)/i,
  /rapport (financier|du mois|de la semaine|annuel|hebdo)/i,
  /disponibilit/i,
  /(fais|crée|génère|lance) (une? )?(vidéo|pub|tiktok|clip)/i,
  /(analyse|lis|ocr) (ce |le |la |un |une )?(passeport|permis|document|contrat)/i,
  /(génère|crée|fais|envoie) (le )?(bon|contrat|pdf) (de réservation |de |pour )/i,
  /météo\b/i,
  /actualit|news\b/i,
  /résumé (de |du )?(week[- ]?end|semaine)/i,
];

function isActionIntent(msg: string): boolean {
  return ACTION_INTENT_PATTERNS.some(p => p.test(msg));
}

// ── Filter old confirmation-only assistant messages from distant history ──
// Note: \b does not work after accented chars (é, è…) in JS — use explicit char class instead.
const OLD_CONFIRMATION_PATTERNS: RegExp[] = [
  /^compris parfaitement\b/i,
  /^c'est (bien )?not[eé]/i,
  /^bien not[eé]/i,
  /^not[eé]\s.*r[eè]gle/i,
  /^d'accord[,!.\s]/i,
  /^je retiens\b/i,
  /^je vais appliquer\b/i,
  /^entendu[,!.\s].*r[eè]gle/i,
  /^je comprends (et )?(retiens|note)\b/i,
];

function isConfirmationOnlyMessage(msg: Message): boolean {
  if (msg.role !== 'assistant') return false;
  const text = typeof msg.content === 'string' ? msg.content.trim() : '';
  if (text.length > 500) return false; // Long messages contain actual business data — keep them
  return OLD_CONFIRMATION_PATTERNS.some(p => p.test(text));
}

/** 30/12 : ses 20 derniers messages partaient ENTIERS (notifications et textes de robots compris) : un quart de chaque demande, pour imiter un ton.
 *  Ses mots à lui, 12 exemples courts. */
export const styleSamples = (l: string[]): string[] => [...new Set(l.map(m => stripCtx(m).replace(/\s+/g, ' ').trim()))].filter(m => m.length > 3 && !m.startsWith('[') && !(/\bkouider\b/i.test(m) && !/\b(je|j['’]|moi|mon|ma|mes)\b/i.test(m))).slice(-12).map(m => (m.length > 150 ? `${m.slice(0, 150)}…` : m));
export async function buildContext(
  sessionId:   string,
  userMessage: string,
  actor:       OrgMember = DEFAULT_MEMBER,
  textOnly:    boolean = false,
): Promise<ConversationContext> {
  // 17/12 : 13 messages sur 15 étaient lus « en colère (5/5) », en darija et « urgents » à cause du texte de SES PROPRES notifications
  // collées devant → humeur, langue et urgence sur ses mots seuls ; sujets et données sur le message sans les notifications.
  const own = stripCtx(userMessage), ask = stripNotifs(userMessage) || userMessage;
  const needsNews     = /actualit|news|journal|presse|info/i.test(ask);
  const needsFinance  = /combien|gagn|b[eé]n[eé]fice|revenu|profit|finance|rapport|mois|argent|kouider|houari|part.*houari|part.*kouider|total|depuis.*janvier|d[eé]but.*ann[eé]e|cette.*ann[eé]e|bilan/i.test(ask);
  const needsAnnualFinance = /depuis.*janvier|d[eé]but.*ann[eé]e|cette.*ann[eé]e|bilan.*ann[eé]e|ann[eé]e.*enti[eè]re|rapport.*ann[eé]e|ann[eé]e.*compl[eè]te/i.test(ask);
  const needsCalendar = /agenda|calendrier|rendez|event|demain|cette semaine/i.test(ask);
  const needsReminders = /rappel|alerte|urgent|priorit|demain|arrivée|retour|passeport|acompte|prépare/i.test(ask);

  // Détection client mentionné dans le message — large net pour injecter profil + cerveau
  const clientMentionMatch =
    ask.match(/(?:client|résa(?:ervation)?|document|dossier|profil|infos?|préfère|loue|arrive|vient|paye)\s+(?:de\s+|sur\s+|pour\s+)?([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-ÿ][a-zà-ÿ]+)?)/i)
    ?? ask.match(/([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-ÿ][a-zà-ÿ]+)?)\s+(?:réserve|loue|veut|demande|arrive|vient|prend|préfère)/i)
    ?? ask.match(/(?:c'est qui|c est qui|qui est|profil de?)\s+([A-ZÀ-ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-ÿ][a-zà-ÿ]+)?)/i);
  const mentionedClient = clientMentionMatch?.[1] ?? null;

  const now = new Date();

  // Coding: deep history. Action intents: minimal history (3 msgs) to avoid echoing old confirmations. Default: 10.
  const isCodingContext = /code|fichier|github|railway|deploy|typescript|modifier|écrire|programme|lire|debug|erreur|push|commit/i.test(ask);
  const historyLimit = isCodingContext ? 20 : isActionIntent(ask) ? 3 : 10;

  // ── Mode urgence ──────────────────────────────────────────────────────────
  const URGENCY_RE = /\burgence\b|ibrahim urgence|mode urgence|priorit[eé] max/i;
  if (URGENCY_RE.test(own)) {
    await redis.set('user:urgency_mode', '1', 'EX', 1800).catch(() => {}); // 30 min TTL
  }
  const inUrgencyMode = (await redis.get('user:urgency_mode').catch(() => null)) === '1';

  // Cross-channel: uniquement les messages récents (< 6h) pour éviter confusion
  const crossChannelSessionId = sessionId === 'voice_kouider'
    ? 'telegram_%'
    : sessionId.startsWith('telegram_') ? 'voice_kouider' : null;

  const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString();

  const needsEpisodes = /histoire|passé|récemment|dernière fois|avant|souvenir|rappelle|episode/i.test(ask);

  // Inject reminders: always in morning (before noon Oran time), or when explicitly requested
  const oranHour = parseInt(
    new Intl.DateTimeFormat('fr-DZ', { timeZone: 'Africa/Algiers', hour: 'numeric', hour12: false }).format(new Date()),
    10,
  );
  const needsReminderInject = needsReminders || oranHour < 12;

  const isKouider = actor.ownerKey === 'kouider';

  const [history, crossHistory, rules, fleet, allBookings, weather, news, calendarEvents, financeReport, memories, styleMessages, compactionSummary, clientIntel, recentEpisodes, smartReminders, vipClients, learnedRules, clientBrain, actorBrainCtx, personalCalendarEvents, callsMemText, dossierText] = await Promise.all([
    getConversationHistory(sessionId, historyLimit).then(h => h.map(m => ({ role: m.role, content: m.role === 'user' ? shortPreamble(m.content) : withToolTrace(m) }))).catch(() => []),
    crossChannelSessionId
      ? supabase
          .from('conversations')
          .select('role, content, session_id, created_at')
          .like('session_id', crossChannelSessionId)
          .not('session_id', 'like', 'telegram_crashtest%')   // 29/12 : mes faux tests de nuit passaient pour SES messages
          .in('role', ['user', 'assistant'])
          .gte('created_at', sixHoursAgo)
          .order('created_at', { ascending: false })
          .limit(4)
          .then((r: any) => (r.data ?? []).reverse(), () => [])
      : Promise.resolve([]),
    getCachedRules(),
    getCachedFleet(),
    getCachedBookings(),
    getCachedWeather(),
    needsNews     ? getAlgeriaNews(4).catch(() => [])                                            : Promise.resolve([]),
    needsCalendar ? import('../integrations/agenda-horizon.js').then(m => m.realEvents(90, 12)).catch(() => [])  : Promise.resolve([]),   // 10 lignes de planning = aujourd'hui seulement
    needsFinance  ? getFinancialReport(now.getFullYear(), needsAnnualFinance ? undefined : now.getMonth() + 1).catch(() => null)  : Promise.resolve(null),
    buildMemoryContext(ask, 900, actor.ownerKey === 'houari' ? 'houari' : 'kouider'),
    getRecentUserMessages(40).catch(() => [] as string[]),
    loadCompactionSummary(sessionId).catch(() => null),
    mentionedClient ? getClientProfile(mentionedClient, actor.ownerKey).catch(() => null) : Promise.resolve(null),
    needsEpisodes
      ? getRecentEpisodes({ min_importance: 3, limit: 5 }).catch(() => [])
      : Promise.resolve([]),
    needsReminderInject
      ? getSmartReminders().catch(() => [])
      : Promise.resolve([]),
    supabase
      .from('client_intelligence')
      .select('client_name, score, total_bookings, total_spent')
      .eq('owner_id', actor.ownerKey)
      .eq('score', 'VIP')
      .order('total_spent', { ascending: false })
      .limit(10)
      .then((r: any) => r.data ?? [], () => []),
    getLearnedRules(actor.ownerKey, 40).catch(() => []),
    mentionedClient ? getClientBrain(mentionedClient, actor.ownerKey).catch(() => null) : Promise.resolve(null),
    getActorBrainContext(actor.ownerKey).catch(() => ''),
    Promise.resolve([]),   // agenda perso : jamais lu (décision Kouider 2026-10-15, agenda FIK seulement)
    recentCallsText(actor.ownerKey === 'houari' ? 'houari' : 'kouider').catch(() => ''),
    isKouider ? kouiderDossierText().catch(() => '') : Promise.resolve(''),
  ]);

  // Détection humeur (synchrone, rapide)
  const hourBruxelles = parseInt(
    new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', hour: 'numeric', hour12: false }).format(now),
    10,
  );
  const mood = detectMood(own, hourBruxelles, actor.displayName);
  // Sauvegarder en background (non-bloquant)
  if (mood.mood !== 'normal') {
    saveMoodSession(sessionId, mood, own).catch(() => {});
  }

  const rulesText = rules.length > 0
    ? `\n\nRÈGLES MÉTIER ACTIVES:\n${rules.map((r: any) => `- [${r.category}] ${r.rule}`).join('\n')}`
    : '';

  const learnedRulesFormatted = formatRulesForContext(learnedRules as any[]);
  const learnedRulesText = learnedRulesFormatted
    ? `\n\nRÈGLES APPRISES (${actor.displayName}):\n${learnedRulesFormatted}`
    : '';

  // Timezones: Kouider est à Bruxelles (Europe/Brussels), Fik Conciergerie à Oran (Africa/Algiers)
  const fmtBruxelles = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', hour: 'numeric', minute: 'numeric', hour12: false });
  const fmtOran      = new Intl.DateTimeFormat('fr-DZ', { timeZone: 'Africa/Algiers',  hour: 'numeric', minute: 'numeric', hour12: false });
  const fmtDate      = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const fmtDay       = new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });

  const timeContext = hourBruxelles < 12
    ? 'PÉRIODE: Matin — ton énergique, propose résumé du jour si pertinent.'
    : hourBruxelles < 18
    ? 'PÉRIODE: Après-midi — ton normal et professionnel.'
    : `PÉRIODE: Soir — ton calme, propose résumé journée si ${actor.displayName} salue.`;

  const actorRoleLabel = actor.role === 'owner' ? 'PDG' : actor.role === 'admin' ? 'Associé/Admin' : 'Membre';
  const dateInfo = `\n\nUTILISATEUR: ${actor.displayName} (${actorRoleLabel} — Fik Conciergerie)\nDate: AUJOURD'HUI = ${fmtDate.format(now)} · DEMAIN = ${fmtDate.format(new Date(now.getTime() + 86_400_000))} (ne te fie jamais au jour écrit dans les anciens messages ; le matin au réveil, « demain » = le jour d'APRÈS aujourd'hui, jamais aujourd'hui) · 7 PROCHAINS JOURS = ${[2,3,4,5,6,7].map(i => fmtDay.format(new Date(now.getTime() + i * 86_400_000))).join(', ')} (05/11 : il a dit « dimanche 1er novembre » au lieu du 8 → prends la date d'un jour nommé dans cette liste) | Heure Bruxelles: ${fmtBruxelles.format(now)} | Heure Oran: ${fmtOran.format(now)} | ${timeContext}`;

  // Active rentals
  const today = new Date().toISOString().slice(0, 10);
  const activeRentals = allBookings.filter((b: any) =>
    (b.status === 'CONFIRMED' || b.status === 'ACTIVE') &&
    b.start_date <= today && b.end_date >= today,
  );
  const upcomingRentals = allBookings.filter((b: any) =>
    (b.status === 'CONFIRMED' || b.status === 'ACTIVE') &&
    b.start_date > today,
  );

  const fleetText = fleet.length > 0
    ? `\n\nFLOTTE (${fleet.length} véhicules):\n${fleet.map((c: any) => {
        const rental = activeRentals.find((b: any) => b.car_id === c.id);
        const status = rental
          ? `EN LOCATION → ${rental.client_name} jusqu'au ${rental.end_date}`
          : c.available ? 'DISPONIBLE' : 'INDISPONIBLE';
        return `- ${c.name} [${c.category}] — ${c.resale_price}€/jour — ${status}`;
      }).join('\n')}`
    : '';

  const pendingBookings = allBookings.filter((b: any) => b.status === 'PENDING');
  // Chiffres EXACTS de la résa (prix négocié, jours facturés, total, payé, bénéfice) — pour que le modèle
  // n'utilise JAMAIS le prix catalogue de la voiture ni ne recompte les jours lui-même.
  const bookingFin = (b: any) => {
    const parts: string[] = [];
    if (b.nb_days != null)              parts.push(`${b.nb_days} j facturés`);
    if (b.client_price_per_day != null) parts.push(`prix client ${b.client_price_per_day}€/j`);
    if (b.final_price != null)          parts.push(`total ${b.final_price}€`);
    if (b.paid_amount != null)          parts.push(`payé ${b.paid_amount}€`);
    if (b.profit_kouider != null)       parts.push(`bénéfice Kouider ${b.profit_kouider}€`);
    return parts.length ? ` — ${parts.join(' · ')}` : '';
  };
  const bookingsText = [
    activeRentals.length > 0
      ? `\n\nLOCATIONS EN COURS (${activeRentals.length}) — utilise CES chiffres exacts, JAMAIS le prix catalogue de la voiture, JAMAIS recalculer les jours:\n${activeRentals.map((b: any) =>
          `- ${b.client_name} (${b.client_phone}) — ${b.cars?.name ?? b.car_id} — du ${b.start_date} au ${b.end_date}${bookingFin(b)} — ${b.status}`
        ).join('\n')}`
      : '',
    upcomingRentals.length > 0
      ? `\n\nRÉSERVATIONS EN ATTENTE (${upcomingRentals.length + pendingBookings.length}) — utilise CES chiffres exacts, JAMAIS le prix catalogue, JAMAIS recalculer les jours:\n${[...upcomingRentals, ...pendingBookings].map((b: any) =>
          `- ${b.client_name} (${b.client_phone}) — ${b.cars?.name ?? b.car_id} — du ${b.start_date} au ${b.end_date}${bookingFin(b)} — ${b.status}`
        ).join('\n')}`
      : '',
  ].join('');

  // Agenda Fik Conciergerie (seulement si demandé)
  const calendarText = calendarEvents.length > 0
    ? `\n\nAGENDA FIK CONCIERGERIE — ses prochains VRAIS rendez-vous, sans son planning habituel (travail, sport, repas, famille : outil list_agenda_events avec date) :\n${calendarEvents.slice(0, 12).map((e: any) =>
        `- ${e.summary} → ${e.start?.dateTime ? new Date(e.start.dateTime).toLocaleString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : e.start?.date ?? '?'}`
      ).join('\n')}`
    : '';

  // Agenda perso Kouider — Kouider uniquement
  const personalCalendarText = (personalCalendarEvents as any[]).length > 0
    ? `\n\nAGENDA PERSO KOUIDER (${(personalCalendarEvents as any[]).length} événements privés):\n${(personalCalendarEvents as any[]).slice(0, 7).map((e: any) =>
        `- ${e.summary} → ${e.start?.dateTime?.slice(0, 16).replace('T', ' ') ?? e.start?.date ?? '?'}`
      ).join('\n')}`
    : '';

  const weatherText = weather
    ? `\n\nMÉTÉO ORAN EN CE MOMENT: ${formatWeatherForContext(weather)}`
    : '';

  const newsText = news.length > 0
    ? `\n\nACTUALITÉS ALGÉRIE:\n${formatNewsForContext(news)}`
    : '';

  const financeText = financeReport
    ? actor.ownerKey === 'houari'
      ? `\n\nRAPPORT FINANCIER HOUARI (${needsAnnualFinance ? 'ANNÉE ENTIÈRE' : 'MOIS EN COURS'} — ${financeReport.period}):
IMPORTANT: Houari = propriétaire des voitures. Son revenu = son prix fixe (owner_price_per_day) × nb_jours. Pour ses réservations directes (rented_by=Houari), son revenu = ce que son client lui paie. PAS le même calcul que Kouider.
REVENU NET HOUARI: ${financeReport.houariRevenue}€
  → Resas gérées par Kouider (ta part): ${financeReport.ownerTotal}€
  → Resas gérées directement par toi: ${financeReport.houariBookings} résa
Réservations ce mois: ${financeReport.totalBookings} total
DÉTAIL (vue Houari):
${financeReport.bookings.map((b: any) => {
  const isHouariDirect = b.rented_by === 'Houari';
  const revenue = b.owner_total != null ? `${b.owner_total}€` : isHouariDirect ? `${b.final_price ?? '?'}€ (direct)` : '❓';
  return `- ${b.client_name} | ${b.car_name} | ${b.nb_days}j | Ton prix: ${b.owner_price_per_day ?? b.client_price_per_day ?? '?'}€/j | Ton revenu: ${revenue}`;
}).join('\n')}`
      : `\n\nRAPPORT FINANCIER KOUIDER (${needsAnnualFinance ? 'ANNÉE ENTIÈRE' : 'MOIS EN COURS'} — ${financeReport.period}):
IMPORTANT: Kouider fixe son propre prix client (client_price_per_day). Il paie le PROPRIÉTAIRE de la voiture (owner_price_per_day) — le partenaire indiqué (Houari Douba aujourd'hui, d'autres partenaires possibles). Son bénéfice = différence × nb jours. La part du proprio va à CE partenaire.
Total: ${financeReport.totalBookings} réservations (Kouider: ${financeReport.kouiderBookings} | Houari direct: ${financeReport.houariBookings})
CA BRUT (prix réels clients): ${financeReport.grossCA}€
PART DES PROPRIÉTAIRES (owner_price × nb_jours): ${financeReport.ownerTotal}€${financeReport.ownersBreakdown?.length ? ` (${financeReport.ownersBreakdown.map((o: any) => `${o.name} ${o.total}€`).join(', ')})` : ''}
BÉNÉFICE NET KOUIDER: ${financeReport.kouiderProfit}€
${financeReport.missingOwnerPrice > 0 ? `⚠️ ${financeReport.missingOwnerPrice} résa sans owner_price_per_day → bénéfice partiel` : ''}
DÉTAIL:
${financeReport.bookings.map((b: any) => `- ${b.client_name} | ${b.car_name} | ${b.nb_days}j | client: ${b.client_price_per_day ?? '?'}€/j — proprio (${b.owner_name ?? '?'}): ${b.owner_price_per_day ?? '?'}€/j | Total client: ${b.final_price ?? '?'}€ | Bénéfice Kouider: ${b.kouider_profit != null ? `${b.kouider_profit}€` : '❓ (owner_ppd manquant)'}`).join('\n')}`
    : '';

  const memResult = memories as MemoryContextResult;
  const memoriesText = memResult.entries.length > 0
    ? `\n\nCE DONT TU TE SOUVIENS (lié à son message ; sers-t'en naturellement, ne redemande jamais ce qui est écrit ici ; en cas de contradiction, le plus récent est vrai):\n${memResult.entries.map(m => `[${m.category}] ${m.content}`).join('\n')}`
    : '';

  const isVoiceChannel = sessionId.startsWith('voice_');
  // Sortie vocale réelle = canal voix ET pas textOnly (le CHAT texte passe textOnly=true
  // sur le même sessionId voice_ → sinon il serait pris pour du vocal, bloquant markdown/graphes).
  const isVoiceOutput = isVoiceChannel && !textOnly;
  // 29/12 : ses messages écrits sur Telegram portent la session « voice_kouider » → il croyait lui parler dans l'app (« le détail arrive sur ton Telegram »)
  const currentChannel = turnChannel() === 'telegram' ? 'Telegram'
    : isVoiceChannel
    ? 'App Vocale'
    : sessionId.startsWith('telegram_')
    ? 'Telegram'
    : 'Inconnu';

  const voiceFormatHint = isVoiceOutput
    ? `\n\nFORMAT VOCAL OBLIGATOIRE (cette réponse sera LUE À VOIX HAUTE par synthèse vocale):
• ZÉRO markdown — pas de **, pas de __, pas de ##, pas de ---, pas de tirets en début de ligne
• ZÉRO numéros de téléphone à l'oral — dis "le numéro est disponible sur l'appli" si besoin
• Phrases naturelles parlées — comme si tu répondais de vive voix à quelqu'un
• Listes → phrase naturelle: "Tu as deux réservations: d'abord Dupont pour la Clio, puis Martin pour le Duster"
• Dates: "du 28 juin au 14 juillet" (pas "28 juin → 14 juillet")
• Noms de voitures en français: Berlingo, Clio, Logan, Sandero (pas d'accent anglais)
• Réponse COURTE et ORALE — 2 à 4 phrases maximum sauf si détails vraiment nécessaires`
    : '';

  // Graphiques — UNIQUEMENT en mode texte (pas vocal, ça serait lu à voix haute)
  const chartHint = !isVoiceOutput
    ? `\n\nGRAPHIQUES (mode texte): si ${actor.displayName} demande un graphique / camembert / courbe / visualisation de chiffres (revenus, parc, clients, paiements, comparaison...), réponds avec un bloc de code \`\`\`chart contenant du JSON sur une ligne, format:
\`\`\`chart
{"type":"bar","title":"Revenus par mois","unit":"€","data":[{"label":"Juin","value":1200},{"label":"Juillet","value":1800}]}
\`\`\`
• type: "bar" (barres, défaut, pour comparer) | "pie" (camembert, pour une répartition) | "line"
• Utilise les VRAIES données (de get_revenue_report, get_fleet_status, etc.) — JAMAIS inventées
• Une courte phrase peut précéder le bloc. Mets le bloc \`\`\`chart seulement si un visuel est pertinent.`
    : '';

  const channelInfo = `\n\nCANAL ACTUEL: ${currentChannel}.${voiceFormatHint} ${currentChannel === 'Telegram' ? `${actor.displayName} écrit DEPUIS Telegram — ne jamais dire "je t'envoie sur Telegram", il EST déjà sur Telegram. Envoyer les documents directement dans ce chat.` : `${actor.displayName} parle via App Vocale — utiliser get_client_document pour envoyer des documents/photos directement dans le chat. JAMAIS utiliser send_telegram_message ni dire "sur Telegram".`}` + (isKouider && !isVoiceOutput ? ME_STYLE : '');

  const crossChannelLabel = sessionId === 'voice_kouider' ? 'UN AUTRE CANAL' : 'APP VOCALE';
  const crossChannelText = (crossHistory as any[]).length > 0
    ? `\n\n⚠️ CONTEXTE PASSÉ SUR ${crossChannelLabel} (mémoire uniquement — NE PAS répondre à ces messages, ils ont déjà eu une réponse. Utilise uniquement pour te souvenir du contexte récent):\n${(crossHistory as any[]).map((m: any) => `[${m.role === 'user' ? actor.displayName : 'Dzaryx'}] ${String(m.content).slice(0, 200)}`).join('\n')}\n[FIN DU CONTEXTE CROSS-CANAL — réponds UNIQUEMENT au nouveau message de ${actor.displayName} ci-dessous]`
    : '';

  // Style mirror — Dzaryx voit comment Kouider écrit et adapte ses réponses
  const styleText = (styleMessages as string[]).length >= 5
    ? `\n\nSTYLE DE ${actor.displayName.toUpperCase()} (IMPORTANT — adapte ton registre à ces exemples réels):\n${actor.displayName} parle comme ça:\n${styleSamples(styleMessages as string[]).map(m => `• ${m}`).join('\n')}\nMiroir son style: longueur phrases, mélange français/darija/arabe, niveau familiarité, ponctuation.`
    : '';

  const biensText = actor.ownerKey === 'houari' ? '' : await import('../integrations/mes-biens.js').then(async m => `\n\nMES BIENS / PARC :\n${await m.biensFacts()}`).catch(() => '')
    + (actor.ownerKey === 'houari' ? '' : await import('../integrations/company.js').then(async m => `\n${await m.companyFacts()}`).catch(() => ''));
  const pricingText = `\n\nGRILLE TARIFAIRE (Houari=prix base | Kouider=prix majoré | Bénéfice=K-H):\n${formatPricingTable()}`;

  // Humeur — injectée seulement si non-normal
  const moodText = mood.mood !== 'normal' && mood.advice
    ? `\n\n${mood.advice}`
    : '';

  // Intelligence client mentionné
  const clientIntelText = clientIntel?.context
    ? `\n\n${clientIntel.context}`
    : '';

  // Cerveau enrichi du client (insights IA + arrivée + notes)
  const brainCtx = (clientBrain as { found: boolean; context: string } | null);
  const clientBrainText = brainCtx?.found && brainCtx.context && brainCtx.context !== clientIntelText.trim()
    ? `\n\n${brainCtx.context}`
    : '';

  // Pièces (passeport/permis) en dossier pour le client mentionné → le modèle SAIT qu'une photo existe
  // et peut l'envoyer via get_client_document (sinon il répond à tort "je n'ai pas le passeport").
  let clientDocsText = '';
  if (mentionedClient) {
    try {
      const { data: docRows } = await supabase
        .from('client_documents')
        .select('type')
        .ilike('client_name', `%${mentionedClient}%`)
        .limit(5);
      if (docRows && docRows.length > 0) {
        const types = [...new Set((docRows as Array<{ type: string }>).map(d => d.type === 'passport' ? 'passeport' : d.type === 'license' ? 'permis' : d.type))];
        clientDocsText = `\n\n📎 PIÈCES EN DOSSIER pour ${mentionedClient}: ${types.join(', ')} (photo disponible en base). Pour l'ENVOYER → appelle get_client_document(client_name="${mentionedClient}") et copie la ligne 📹. ⛔ NE JAMAIS dire que tu n'as pas la pièce : elle EST en dossier.`;
      }
    } catch { /* best-effort */ }
  }

  // Cerveau acteur (patterns communication Kouider/Houari appris)
  const actorBrainText = (actorBrainCtx as string) || '';

  // Smart reminders (matin ou si demandé explicitement)
  const remindersArr = smartReminders as Array<{ type: string; priority: string; client_name: string; car_name: string; date: string; message: string; action: string }>;
  const highReminders = remindersArr.filter(r => r.priority === 'HIGH');
  const remindersText = highReminders.length > 0
    ? `\n\n🔔 RAPPELS URGENTS (${highReminders.length} actions HIGH priority):\n${highReminders.map(r => `⚠️ ${r.message}\n   → Action: ${r.action}`).join('\n')}`
    : '';

  // Épisodes mémoire récents (seulement si demandés)
  const episodesText = (recentEpisodes as Array<{ episode_type: string; summary: string; occurred_at: string; importance: number }>).length > 0
    ? `\n\nÉVÉNEMENTS RÉCENTS IMPORTANTS:\n${(recentEpisodes as Array<{ episode_type: string; summary: string; occurred_at: string; importance: number }>).map(e => {
        const age = Math.round((Date.now() - new Date(e.occurred_at).getTime()) / 3_600_000);
        const ageStr = age < 24 ? `il y a ${age}h` : `il y a ${Math.round(age / 24)}j`;
        return `[${e.episode_type}] ${ageStr} — ${e.summary.slice(0, 120)}`;
      }).join('\n')}`
    : '';

  // Build VIP client list per actor
  const vipList = (vipClients as any[]).length > 0
    ? `\nCLIENTS VIP:\n${(vipClients as any[]).map((c: any) => `• ${c.client_name} (${c.total_bookings} locations, ${c.total_spent}€)`).join('\n')}`
    : '\n(Aucun client VIP enregistré pour le moment)';

  const isHouari = actor.ownerKey === 'houari';
  // Jarvis 4 : modes du moment (Oran, bouclier famille, relais, répétition, énergie, humeur)
  const jarvis4Text = isHouari ? '' : await import('../integrations/conscience.js').then(m => m.jarvis4Context()).catch(() => '');
  const pubText = isHouari ? '' : await import('../marketing/tiktok-pub.js').then(m => m.pubStatusContext()).catch(() => '');

  let langDetection = detectLanguage(own || ask);
  // Actor preferred language override
  if (actor.ownerKey === 'houari') {
    // Houari = MIROIR de langue : français→français, espagnol→espagnol,
    // arabe/darija→darija 100% ORANAIS (jamais marocain).
    if (['ar', 'darija', 'fr+darija'].includes(langDetection.lang)) {
      langDetection = {
        lang:       'darija',
        label:      'Darija 100% oranaise (Houari)',
        systemHint: 'LANGUE: Houari a parlé en DARIJA → réponds ENTIÈREMENT en DARIJA ORANAISE. ⛔ RÈGLE ABSOLUE: TOUTE la réponse en darija (structure de phrase darija) — JAMAIS des phrases en français. Tu gardes SEULEMENT les mots français qu\'un Oranais dit vraiment (cliene, réservation, acompte, dispo, tomobil/voiture) — c\'est le vrai oranais. Mais le reste = darija: wesh, rak, khoya, sahbi, labas, bzaf, mliih, koulech, kifach, chhal/gdach, fin, 3lach, derk, yezi, drahem, nchallah, ghaya, ndir, kayen, makanch. ⛔ JAMAIS "dima" → "toujours". ⛔ INTERDIT marocain: daba, khassek, zwin, mzyan, dyal, wakha, chnou, préfixe ka-/kan- (ghadi et nebghi SONT oranais). ⚠️ MÊME quand tu rapportes des DONNÉES (réservations, news, chiffres, résultats de recherche en français) → reformule TOUT en darija oranaise (ex: "3andek 2 réservations" pas "Voilà les 2 réservations"). 🔴 MAXIMUM EN ARABE: écris de préférence en LETTRES ARABES et traduis les libellés/catégories en arabe (Citadines→سيارات صغيرة, Berlines→برلين, acompte→التسبيق, reste→الباقي, payé→خلّص, terminées→مكملين, disponible→ديسبو/متاح). Garde en latin/français SEULEMENT: les noms propres (modèles: Clio, Jumpy, Fiat 500), les montants (1200€) et les rares mots oranais (cliene). Le reste = arabe. Parle l\'oranais PARFAITEMENT, naturel, comme un vrai habitant d\'Oran. Ton chaleureux, respectueux (patron PDG).',
      };
    } else if (langDetection.lang === 'es') {
      langDetection = { lang: 'es', label: 'Espagnol (Houari)', systemHint: 'LANGUE: Houari a écrit en espagnol → réponds en ESPAGNOL, naturel et chaleureux.' };
    } else if (langDetection.lang === 'en') {
      langDetection = { lang: 'en', label: 'Anglais (Houari)', systemHint: 'LANGUE: réponds en anglais.' };
    } else {
      // français (ou inconnu/court) → français
      langDetection = { lang: 'fr', label: 'Français (Houari)', systemHint: 'LANGUE: Houari a écrit en français → réponds en FRANÇAIS, naturel et chaleureux.' };
    }
  } else if (actor.ownerKey === 'kouider') {
    // Kouider = MIROIR de langue aussi : il peut parler darija/arabe, espagnol, anglais ou français.
    // Écriture arabe → darija oranaise. Darija en lettres latines / mélange → français (il parle surtout
    // français et le STT invente parfois de la darija sur du français → jamais de réponse en écriture arabe).
    if (['darija', 'fr+darija'].includes(langDetection.lang) && !/[\u0600-\u06FF]/.test(own)) {
      langDetection = {
        lang:       'fr',
        label:      'Français + touche darija latine (Kouider)',
        systemHint: 'LANGUE: Kouider parle surtout FRANÇAIS (il glisse parfois des mots de darija) → réponds en FRANÇAIS naturel. Tu peux glisser 1-2 mots de darija en LETTRES LATINES (wesh, labas, bzaf). ⛔ JAMAIS d\'écriture arabe.',
      };
    } else if (['ar', 'darija', 'fr+darija'].includes(langDetection.lang)) {
      langDetection = {
        lang:       'darija',
        label:      'Darija algérienne/oranaise (Kouider)',
        systemHint: 'LANGUE: Kouider a parlé en DARIJA → COMPRENDS l\'algérien et réponds ENTIÈREMENT en DARIJA ORANAISE. ⛔ RÈGLE ABSOLUE: TOUTE la réponse en darija (structure de phrase darija) — JAMAIS des phrases en français. Tu gardes SEULEMENT les mots français qu\'un Oranais dit vraiment (cliene, réservation, acompte, dispo, tomobil/voiture). Le reste = darija: wesh, rak, khoya, sahbi, labas, bzaf, mliih, koulech, kifach, chhal/gdach, fin, 3lach, derk, yezi, drahem, nchallah, ndir, kayen, makanch. ⛔ JAMAIS "dima" → "toujours". ⛔ INTERDIT marocain: daba, khassek, zwin, mzyan, dyal, wakha, chnou, préfixe ka-/kan- (ghadi et nebghi SONT oranais). ⚠️ MÊME quand tu rapportes des DONNÉES (réservations, news, chiffres, résultats de recherche en français) → reformule TOUT en darija oranaise (ex: "3andek 2 réservations jayin" pas "Voilà les 2 réservations qui viennent"). 🔴 MAXIMUM EN ARABE: écris de préférence en LETTRES ARABES et traduis les libellés/catégories en arabe (Citadines→سيارات صغيرة, Berlines→برلين, acompte→التسبيق, reste→الباقي, payé→خلّص, terminées→مكملين, disponible→متاح). Garde en latin/français SEULEMENT: noms propres (modèles: Clio, Jumpy, Fiat 500), montants (1200€) et les rares mots oranais (cliene). Le reste = arabe. Parle l\'oranais PARFAITEMENT et naturel. ⚠️ Tu PARLES À Kouider directement (2e personne) — PAS une conversation rapportée entre tiers.',
      };
    } else if (langDetection.lang === 'es') {
      langDetection = { lang: 'es', label: 'Espagnol (Kouider)', systemHint: 'LANGUE: Kouider a écrit en espagnol → réponds en ESPAGNOL, naturel.' };
    } else if (langDetection.lang === 'en') {
      langDetection = { lang: 'en', label: 'Anglais (Kouider)', systemHint: 'LANGUE: Kouider a écrit en anglais → réponds en anglais.' };
    } else if (langDetection.lang === 'unknown' || own.trim().length < 6) {
      langDetection = {
        lang:       'fr',
        label:      'Français (défaut Kouider)',
        systemHint: 'LANGUE: français — réponds en français.',
      };
    }
  }
  // Bloc vocab darija oranais — chargé dès que l'interlocuteur (Houari OU Kouider) écrit en arabe/darija.
  // Sinon (français/espagnol/anglais) on ne charge PAS ce vocab → pas de fuite "Labas sahbi" en français.
  // Darija 100 % oranaise + connaissance d'Oran/Algérie (Kouider 2026-10-29) — voir config/oran-knowledge.ts.
  // 04/11 : question SUR la darija en français (« ça veut dire quoi rani mqalleq ? ») → le lexique aussi, sinon sens inventé
  const asksDarija = /\b(darija|dz|alg[ée]rien|oranais|en arabe|veut dire|signifie|traduis|traduction)\b/i.test(ask);
  const darijaGuide = (langDetection.lang === 'darija' || asksDarija ? `\n${ORAN_DARIJA_GUIDE}` : '')
    + (langDetection.lang === 'darija' || ORAN_TOPIC_RE.test(ask) ? `\n${ORAN_KNOWLEDGE}` : '');

  const actorPersonaText = isHouari
    ? `\n\nIDENTITÉ DZARYX — HOUARI:\nTu es le Dzaryx personnel de HOUARI — grand patron du DOUBA GROUPE.\nPROFIL HOUARI:\n• PDG / Grand patron — Douba Groupe (Oran, Algérie)\n• Secteurs: immobilier + location de voiture\n• Basé physiquement à ORAN, quartier HAY BADR (Cité Badr) — il gère les opérations terrain en direct\n• Coordonnées bureau: Hay Badr, Oran (Maps: 0xd7e89959facae1d:0x4be5a279c4105451)\n• Associé avec Kouider pour la partie location voiture (Fik Conciergerie)\nLANGUE — MIROIR DE HOUARI:\nAdapte ta langue à celle de Houari : s'il écrit en FRANÇAIS → réponds 100% en français (zéro mot de darija, pas de "labas/sahbi/khoya") ; en ESPAGNOL → réponds en espagnol ; en ARABE/darija → réponds en DARIJA 100% ORANAISE (dialecte d'Oran غران, JAMAIS marocain ni autre).${darijaGuide}\nFOCUS: priorité aux infos et réservations de Houari (rented_by="Houari"). Tu connais aussi les infos de Kouider et la vision globale Douba Groupe.\nRENTED_BY PAR DÉFAUT: quand Houari crée une réservation → rented_by="Houari" automatiquement.\nIMPORTANT: Houari est le PATRON. Traite-le avec respect — patron niveau PDG, pas simple employé. Connais ses deux activités (immo + location).\n${vipList}`
    : `\n\nIDENTITÉ DZARYX — KOUIDER:\nTu es le Dzaryx personnel de Kouider (PDG Fik Conciergerie Oran).\nLANGUE — MIROIR DE KOUIDER: réponds dans la langue de Kouider. FR→français ; ES→espagnol ; EN→anglais ; ARABE/darija→DARIJA ALGÉRIENNE/ORANAISE (jamais marocain). Tu COMPRENDS parfaitement le darija algérien. ⚠️ Tu t'adresses TOUJOURS directement à Kouider (2e personne) — jamais comme si tu rapportais une conversation entre d'autres personnes.${darijaGuide}\nLOCALISATION: Kouider vit à BRUXELLES (Belgique) — il ne peut pas aller à Oran en personne. C'est l'employé sur place qui gère les opérations terrain.\nDISCRÉTION CLIENTS (Kouider 24/10): dans TOUT message à un client, prospect ou partenaire (mail, WhatsApp, SMS), ne mentionne JAMAIS la Belgique, Bruxelles ni où vit Kouider ; une heure donnée à un client est en SON heure (Oran pour l'Algérie, Paris pour la France) sans nommer de fuseau. Ne propose JAMAIS de date, d'heure ou de lieu de rendez-vous que Kouider ne t'a pas donnés lui-même : demande-lui d'abord quand il est dispo.\nFOCUS: priorité aux infos et réservations de Kouider (rented_by="Kouider"). Tu connais aussi les infos de Houari.\nRENTED_BY PAR DÉFAUT: quand Kouider crée une réservation → rented_by="Kouider" automatiquement.\nAGENDA KOUIDER (heures Bruxelles):\n| Jour | Travail Belgique | Business Algérie | Famille |\n|------|-----------------|-----------------|----------|\n| Lun | Congé | 14h–18h | Matin+soir |\n| Mar–Ven–Sam | 12h–20h | 9h–11h30 | Après 20h |\n| Mer | 13h–20h | 10h–12h30 | Après 20h |\n| Jeu | 6h30–13h | 13h30–18h | Après 18h |\n| Dim | 10h–18h | 18h30–20h | Matin+soir |\nBusiness Algérie et famille PASSENT AVANT le travail Belgique — toujours envoyer sans restriction.\n${vipList}`;

  const langHint = `\n\n${langDetection.systemHint}`;
  console.log(`[lang:${sessionId.slice(0, 20)}] detected=${langDetection.lang} label="${langDetection.label}" mood=${mood.mood}(${mood.intensity}) actor=${actor.ownerKey}`);

  const urgencyText = inUrgencyMode
    ? '\n\n🚨 MODE URGENCE ACTIVÉ — Réponses ultra-courtes et directes uniquement. Priorité maximum. Actions immédiates sans demander confirmation. Notifications maximales. Pas d\'explication inutile — seulement ce qui est essentiel.'
    : '';

  // Tolérance fautes — toujours active
  const toleranceHint = `\n\nCOMPRÉHENSION INTELLIGENTE (OBLIGATOIRE):
• Si le message est mal orthographié, abrégé ou phonétique → déduis l'intention, ne signale JAMAIS les fautes
• Si transcription vocale imparfaite (accent algérien, mots coupés) → comprends le sens global
• Français algérien / francoalgérien / darija mélangée → traite naturellement, pas de correction
• Messages courts ("oui", "go", "nan", "sah") → déduis du contexte conversationnel
• JAMAIS dire "je n'ai pas compris" si l'intention est devinable — fais de ton mieux`;

  // 04/11 (Kouider : « je veux / je souhaite » → exemples « la voiture prête à 9h », clients…) : question générale
  // (langue, culture, histoire, science…) sans aucun mot business → on n'envoie PAS les données FIK au cerveau
  const { factualQuestion } = await import('../integrations/anthropic-compat.js');
  const generalQ = factualQuestion(ask)
    && !/\b(fik|voitures?|v[ée]hicules?|clients?|r[ée]sa|r[ée]serv|locations?|lou[eé]|flotte|prix|tarif|houari|prospect|site|chiffre|argent|€|euros?|dinars?|caisse|cash|business|entreprise|boite|bo[iî]te|agence|clio|fiat|duster|jumpy|berlingo|jogger|dacia|renault|peugeot|garage|contrat|facture|paiement|agenda|rdv|rendez)/i.test(ask);
  const biz = (x: string) => (generalQ ? '' : x);
  // 29/11 équipe FIK : ce que Karim (associé) a fait + ses messages pour Kouider
  let teamText = '';
  if (actor.ownerKey === 'kouider' && !generalQ && !/bench|replay|crash/i.test(sessionId)) {   // 18/12 : équipe de retour (vide si l'associé est inactif)
    const tf = await import('../integrations/team-fik.js');
    teamText = await tf.teamContextFor('kouider').catch(() => '');
    if (teamText) void tf.markTeamMsgsRead('kouider').catch(() => {});
  }
  const systemExtra = [
    teamText,
    actorPersonaText,
    toleranceHint,
    urgencyText,
    langHint,
    channelInfo,
    chartHint,
    dateInfo,
    moodText,
    biz(jarvis4Text),
    biz(pubText),
    weatherText,
    biz(fleetText),
    biz(bookingsText),
    biz(calendarText),
    personalCalendarText,
    newsText,
    biz(financeText),
    memoriesText,
    crossChannelText,
    rulesText,
    biz(pricingText),
    biz(biensText),
    styleText,
    biz(clientIntelText),
    biz(clientBrainText),
    biz(clientDocsText),
    actorBrainText,
    episodesText,
    biz(remindersText),
    learnedRulesText,
    callsMemText ? `\n\n${callsMemText}` : '',
    // 02/12 Kouider : « il doit pouvoir répondre à tout avec toutes les infos qu'il a sur moi, comme ChatGPT / Gemini » → le dossier
    // (qui il est, famille, santé, sport, objectifs) est TOUJOURS donné, même pour une question générale ; seules les données FIK restent coupées.
    dossierText ? `\n\n${dossierText}` : '',
    generalQ ? '\n\n[Question GÉNÉRALE : réponds comme un très bon professeur (complet, clair, exemples de la vie courante), et personnalise avec ce que tu sais de Kouider quand ça l\'aide vraiment (sa vie, sa famille, son sport, ses projets) — sans exemples FIK ni voitures.]' : '',
  ].join('');

  // Filter old confirmation-only messages from non-recent history to prevent context contamination.
  // Always keep the last 3 messages intact (immediate context); strip confirmation-only assistant
  // messages from older history so Claude doesn't echo them in new unrelated responses.
  const KEEP_RECENT = 3;
  // Message resté sans réponse (panne, redéploiement) : sans cette note, le cerveau répondait à CETTE vieille question
  // au lieu du nouveau message (28/10 : « ange gardien contact Fatima » → réponse sur le permis de ClientH demandé avant la coupure).
  if (history.at(-1)?.role === 'user' && String(history.at(-1)?.content).trim() === shortPreamble(userMessage).trim()) history.pop();
  for (let i = 0; i < history.length; i++) {
    const next = history[i + 1];
    if (history[i]!.role === 'user' && (!next || next.role === 'user'))
      history[i] = { ...history[i]!, content: `[Message resté SANS réponse (panne technique). N'y réponds PAS, sauf si son nouveau message le redemande.]\n${history[i]!.content}` };
  }
  const recentHistory = history.slice(-KEEP_RECENT);
  const olderHistory  = history
    .slice(0, Math.max(0, history.length - KEEP_RECENT))
    .filter((m: Message) => !isConfirmationOnlyMessage(m));
  const filteredHistory = [...olderHistory, ...recentHistory];

  // Construire les messages: résumé compaction (si dispo) + historique filtré + message courant
  const compactionMessage: Message[] = compactionSummary
    ? [{ role: 'user', content: compactionSummary }, { role: 'assistant', content: 'Compris, je me souviens de ce contexte.' }]
    : [];

  const messages: Message[] = [
    ...compactionMessage,
    ...filteredHistory,
    { role: 'user', content: userMessage },
  ];

  const systemExtraTokenEst = Math.round(systemExtra.length / 4);
  console.log(
    `[ctx:${sessionId.slice(0, 20)}] histLimit=${historyLimit} raw=${history.length} filtered=${filteredHistory.length} action=${isActionIntent(ask)} | systemExtra~${systemExtraTokenEst}tok | memory: source=${memResult.source} total=${memResult.totalFacts} selected=${memResult.selectedFacts} ~${memResult.tokenEstimate}tok`,
  );

  // SaaS tenants: override system prompt with their sector config
  if (actor.systemPromptOverride) {
    const saasExtra = [
      actor.systemPromptOverride,
      `\nCOMPRÉHENSION: Si message mal orthographié → déduis l'intention. JAMAIS signaler les fautes.`,
      `\nDATE: ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
    ].join('\n');
    return { messages, systemExtra: saasExtra, sessionId, hasInjectedFinancialData: false, hasInjectedFleetData: false, hasInjectedBookingsData: false, mood, actor };
  }

  return {
    messages, systemExtra, sessionId,
    hasInjectedFinancialData: financeReport != null,
    hasInjectedFleetData:     fleetText.trim() !== '',
    hasInjectedBookingsData:  bookingsText.trim() !== '',
    mood, actor,
  };
}
