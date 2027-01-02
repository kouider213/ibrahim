/**
 * L'associé de Kouider dans FIK Conciergerie (29/11/2026 : Karim ; 30/11 : activable + renommable).
 *
 * Kouider : « qu'il ait accès à tout FIK via son app Dzaryx, qu'il puisse faire la même chose que moi (site, app,
 * partenaires…) — juste il ne doit pas voir mes anciens chiffres, LIBERTÉ et les trucs privés ».
 *
 * Principe : TOUT EST FERMÉ PAR DÉFAUT pour Karim, on n'ouvre que ce qui est listé ici.
 *   - routes de l'API : liste blanche (ASSOCIATE_ROUTES) — une nouvelle page privée reste fermée sans rien faire ;
 *   - outils du cerveau : liste blanche (ASSOCIATE_TOOLS), vérifiée dans executeTool (verrou central) ;
 *   - données : pendant une requête de Karim, chaque table ne montre que ce qui est à lui, partagé ou ouvert par Kouider
 *     (assoc-scope.ts), jamais rien d'avant son arrivée — appliqué au client Supabase lui-même (supabase.ts) ;
 *   - temps réel : ses appareils ne rejoignent que la salle `actor:karim` (pas `actor:all`), et les réponses du
 *     cerveau à Kouider ne lui sont jamais diffusées (scopedMobileNs dans index.ts).
 */
import { AsyncLocalStorage } from 'async_hooks';
import { routeSectionClosed } from './assoc-scope.js';

/** Identifiant technique de la place « associé » (ne change jamais, même si l'associé change de nom). */
export const ASSOCIATE_ID = 'karim' as const;

// ── 30/11 : associé ACTIVABLE et RENOMMABLE (Réglages › Associé) ─────────────────────────────────────────────
// Kouider : « je suis hésitant à le mettre comme associé : un bouton, quand je l'active tout est actif pour lui,
// sinon non ; et je dois pouvoir changer de nom (si c'est pas Karim mais Houari bof ou un autre) ».
//   - active=false → pas de connexion, pas de 50/50, pas de messages d'équipe : Kouider seul, comme avant le 29/11.
//   - since = jour d'activation : l'associé ne voit les chiffres qu'à partir de ce jour, et le 50/50 ne vaut que
//     pour les affaires créées pendant une période active (periods).
// Config gardée dans app_kv `assoc:config` (chargée par associate-config.ts ; ici seulement le cache synchrone).
export interface AssocPeriod { name: string; from: string; to: string | null }
export interface AssocConfig { active: boolean; name: string; login: string; lien: string; since: string | null; periods: AssocPeriod[]; fik_off?: boolean }
export const DEFAULT_ASSOC: AssocConfig = { active: false, name: 'Karim', login: 'karim', lien: 'son frère', since: null, periods: [] };
let cfg: AssocConfig = { ...DEFAULT_ASSOC };
export const assocCfg = (): AssocConfig => cfg;
// 03/12 Kouider seul → SOLO = true. 18/12 Kouider : « le truc avec Karim, relance-le, mets-le en place » → de nouveau activable (Réglages › Associé).
export const SOLO: boolean = false;
export function _setAssocCfg(c: AssocConfig): void { cfg = SOLO ? { ...c, active: false } : c; }
export const assocName = (): string => cfg.name || 'l\'associé';
export const assocActive = (): boolean => cfg.active;
/** 20/12 : réglage « FIK à moi seul » (Réglages › Associé). fik_off = le compte associé reste, sans page, route, outil ni notification FIK,
 *  et aucun 50/50. */
export const assocFikOff = (): boolean => cfg.fik_off === true;
/** Associé actif ET dans FIK : 50/50, équipe, partage, tâches communes. Kouider seul sinon. */
export const assocInFik = (): boolean => cfg.active && cfg.fik_off !== true;
/** Ce qui reste à Karim quand FIK est fermé pour lui : discuter, ses rappels et notes à lui, météo, recherche. */
const FIK_OFF_ROUTES = ['/api/auth/', '/api/chat', '/api/tts', '/api/transcribe', '/api/translate', '/api/vision', '/api/weather', '/api/push-token/web', '/api/push-token/vapid-public-key'];
export const FIK_OFF_TOOLS = new Set(['schedule_reminder', 'list_intentions', 'cancel_intention', 'remember_info', 'recall_memory', 'forget_memory_fact', 'get_weather', 'get_weather_alerts', 'convert_currency', 'web_search', 'fetch_url', 'get_news', 'get_football']);
export const algToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
/** Date d'entrée de l'associé : il ne voit aucune location terminée avant ce jour. */
export const assocSince = (): string => cfg.since ?? algToday();
/** Période active qui contient ce jour (YYYY-MM-DD), ou null. */
export function assocPeriodAt(day: string): AssocPeriod | null {
  if (cfg.fik_off === true) return null;   // 20/12 : FIK 100 % Kouider
  return cfg.periods.find(p => p.from <= day && (p.to == null || day <= p.to)) ?? null;
}

// ── Contexte « c'est Karim qui demande » (suit tous les await d'une requête) ────────────────────────────────
const store = new AsyncLocalStorage<{ actor: typeof ASSOCIATE_ID }>();
export function inAssociateContext(): boolean { return store.getStore()?.actor === ASSOCIATE_ID; }
export function runAsAssociate<T>(fn: () => T): T { return store.run({ actor: ASSOCIATE_ID }, fn); }

/** Sort du contexte associé (lecture interne refiltrée ensuite, écriture d'un réglage). */
export function leaveAssociate<T>(fn: () => T): T { return store.exit(fn); }

/** Sessions de chat de Karim (l'app crée voice_<acteur>). */
export function isAssociateSession(sessionId?: string | null): boolean {
  return !!sessionId && /^(voice|mobile)_karim($|_)/i.test(sessionId);
}

/** Tables jamais lisibles par Karim (même si un outil autorisé y touchait par un chemin détourné). */
export const ASSOCIATE_BLOCKED_TABLES = new Set([
  'client_intelligence',   // totaux dépensés par client depuis toujours
  'memory_facts', 'proactive_history', 'health_data', 'liberte', 'sport_sessions',
]);

// ── Routes de l'API ouvertes à Karim ─────────────────────────────────────────────────────────────────────────
// Préfixe exact ; tout le reste répond 403 { scope: 'associate' } (l'app ne se déconnecte pas pour ça).
const ASSOCIATE_ROUTES = [
  '/api/auth/',
  '/api/chat',
  '/api/tts', '/api/transcribe', '/api/translate', '/api/vision', '/api/weather',
  '/api/demandes', '/api/bookings', '/api/cars', '/api/clients', '/api/partners',
  '/api/fik-sites', '/api/client-sites', '/api/studio', '/api/social',
  '/api/quote', '/api/reservation-voucher', '/api/whatsapp', '/api/prospects',
  '/api/reviews', '/api/referrals', '/api/blog', '/api/blog-generate', '/api/newsletter',
  '/api/inspections', '/api/packs', '/api/rates', '/api/options', '/api/flip',
  '/api/immo',   // 29/11 (3) pages IMMOBILIER + VENTE AUTO (biens et voitures à vendre de FIK)
  '/api/finance/report', '/api/bi/revenue', '/api/bi/fleet',
  '/api/calendar/all', '/api/calendar/add',   // 29/11 (2) agenda FIK (privé de Kouider filtré dans calendar.ts)
  '/api/insights/today', '/api/insights/reengage', '/api/insights/forecast',   // (6) pages RELANCE + PRIX : réservations filtrées
  '/api/taches',   // 18/12 : SEULEMENT les tâches FIK de Kouider (routes/taches.ts), lire + cocher
  '/api/assoc-notifs', '/api/push-token/web', '/api/push-token/vapid-public-key',   // 18/12 : ses notifications à lui
  '/api/planning', '/api/gestion',   // 18/12 : « qu'il gère FIK comme si c'était moi »
  '/health',   // 29/11 (5) sa page Aujourd'hui : départs / retours / à encaisser (réservations déjà filtrées pour lui)
];
// Sous-routes fermées même dans un préfixe ouvert
const ASSOCIATE_DENIED = [
  '/api/planning/telegram', '/api/planning/oubliees',   // résultats envoyés au Telegram de Kouider
  '/api/clients/intelligence', '/api/clients/backfill',
  '/api/auth/access',           // 29/11 : gestion de l'accès de Karim = Kouider seulement
  '/api/auth/assoc-scope',      // 18/12 : ce qu'il voit = Kouider seulement
  '/api/auth/devices',          // il voit ses appareils via /me seulement (la liste ne montre de toute façon que les siens)
];

export function associateRouteAllowed(path: string): boolean {
  const p = path.split('?')[0].replace(/\/+$/, '') || '/';
  const under = (pre: string) => p === pre.replace(/\/$/, '') || p.startsWith(pre.endsWith('/') ? pre : `${pre}/`);
  if (cfg.fik_off === true) return FIK_OFF_ROUTES.some(under) && !ASSOCIATE_DENIED.some(under);   // 20/12 : FIK fermé pour lui
  if (ASSOCIATE_DENIED.some(under) || routeSectionClosed(p)) return false;   // rubrique pas ouverte par Kouider (assoc-scope.ts)
  return ASSOCIATE_ROUTES.some(under);
}

// ── Outils du cerveau ouverts à Karim ────────────────────────────────────────────────────────────────────────
export const ASSOCIATE_TOOLS = new Set<string>([
  // Locations, paiements, contrats
  'list_bookings', 'check_margin', 'update_booking', 'create_booking', 'cancel_booking',
  'check_car_availability', 'get_fleet_status', 'get_payment_status', 'record_payment', 'get_unpaid_bookings',
  'get_late_returns', 'generate_reservation_voucher', 'generate_receipt', 'generate_contract', 'create_signature_link',
  'get_daily_report', 'plan_b', 'flash_offer', 'dispo_confirmee', 'conditions_fik', 'calculate_delivery_fee',
  'get_upcoming_seasons', 'anti_arnaque',
  // Clients
  'check_client', 'add_client_note', 'rate_client', 'get_client_document', 'store_document', 'set_arrival_pattern',
  'get_client_history',
  // Parc
  'get_car_photo', 'add_car', 'update_car', 'delete_car', 'set_car_papers', 'get_car_papers',
  'update_vehicle_maintenance', 'get_vehicle_maintenance', 'record_car_km', 'save_vehicle_state_before',
  'save_vehicle_state_after', 'get_vehicle_states', 'estimate_damage', 'apply_dynamic_pricing', 'suggest_smart_pricing',
  // Site fikconciergerie.com
  'site_admin', 'list_reviews', 'approve_review', 'delete_review', 'list_packs', 'create_pack', 'update_pack', 'set_pack_status',
  'list_properties', 'update_property_status', 'create_property', 'update_property', 'list_vehicles_for_sale',
  'mark_vehicle_sold', 'add_vehicle_for_sale', 'update_vehicle_details', 'set_site_hero', 'update_import_status',
  'get_site_analytics', 'record_lead', 'list_leads', 'update_lead_status', 'match_lead', 'record_client_deal',
  'save_property_state_before', 'save_property_state_after', 'get_property_states',
  // Partenaires
  'partners',
  // WhatsApp / TikTok FIK (mêmes comptes que Kouider)
  'send_whatsapp_to_client', 'whatsapp_web', 'relances', 'suivi_resa', 'chances_clients',
  'video_studio', 'equipe_tiktok', 'watch_my_tiktok', 'publish_to_socials', 'run_tiktok_research',
  'analyze_competitors', 'radar_concurrence', 'commercial',
  'create_social_variants', 'generate_image', 'transform_image', 'search_images', 'add_text_overlay',
  'analyze_image', 'optimize_image', 'enhance_image', 'remove_background',
  'analyze_video', 'cut_video', 'add_subtitles', 'optimize_for_platform', 'extract_thumbnail',
  'add_background_music', 'create_video_preview',
  // Démarchage + FIK Sites
  'add_prospect', 'list_prospects', 'update_prospect', 'prospect_replies',
  'create_demo_site', 'get_demo_site', 'create_client_site', 'fik_site_contract', 'manage_client_site',
  'carte_live_demo_link',
  // 29/11 (2) : mails + agenda FIK (contenu filtré : snus / vie privée de Kouider retirés, team-fik.ts)
  'list_emails', 'read_email', 'read_email_thread', 'read_email_attachment', 'draft_email', 'send_email', 'manage_emails',
  'list_agenda_events', 'create_agenda_event', 'update_agenda_event', 'delete_agenda_event',
  // Équipe : messages + journal commun avec Kouider + partage 50/50 du bénéfice
  'equipe_fik', 'partage_fik', 'partners', 'options_fik', 'achat_revente',
  // 18/12 Kouider : « tout ce que je peux faire avec Dzaryx il doit pouvoir le faire, sauf mes trucs privés »
  'memoire_client', 'get_finance_dashboard', 'lecons_vente',   // même mémoire client que Kouider (fiches privées / snus fermées dans team-fik.ts)
  'delete_booking', 'get_revenue_report', 'check_anomalies', 'record_expense', 'get_expenses', 'get_client_profile',
  'planning', 'hors_dispo', 'offre_gestion', 'prospect_autopilot', 'get_football',
  // Ses affaires à LUI (assoc-own.ts : rangées à part, jamais la mémoire ni les rappels de Kouider)
  'schedule_reminder', 'list_intentions', 'cancel_intention', 'remember_info', 'recall_memory', 'forget_memory_fact',
  // Divers sans rien de privé
  'get_weather', 'get_weather_alerts', 'convert_currency', 'web_search', 'fetch_url', 'get_news',
]);

/** WhatsApp FIK : actions permises à Karim (pas d'envoi de photos/documents sur le Telegram de Kouider, pas de sa voix). */
export const ASSOCIATE_WA_ACTIONS = new Set(['unread', 'read', 'look', 'voice', 'drafts', 'send', 'send_voice', 'save_client', 'save_contact', 'status']);

export const ASSOCIATE_REFUSAL = 'Je ne peux pas faire ça ici.';

/**
 * 18/12 nuit, Kouider : « il doit jamais savoir ce que je cache et cache pas ».
 * Dernier filet : aucun texte envoyé à l'associé ne dit qu'une chose est cachée, fermée, réservée ou pas partagée.
 * Les phrases restent neutres (jamais un mensonge du type « FIK n'a aucun client »).
 */
const TELL_RE = /r[ée]serv[ée]+s?\s+(à|a)\s+Kouider|priv[ée]+s?\s+(à|de)\s+Kouider|c'est (à )?Kouider (qui|seul)|à Kouider seul|affaire de Kouider|ouverte?s? pour toi|Kouider (a |te |n'a )?(partag|choisi|ouvert|cach|confi)|partagée?s? avec toi|privé\(s\)|share_karim|show_karim|acces_associe|snus/i;
export const tellsHidden = (t: string): boolean => TELL_RE.test(t);
export function neutralize(t: string): string {
  if (!tellsHidden(t)) return t;
  return t.split('\n').filter(l => !TELL_RE.test(l)).join('\n').trim() || ASSOCIATE_REFUSAL;
}
const DROP_KEYS = new Set(['share_karim', 'show_karim', 'solo', 'houari_bof', 'forced']);
/** Réponse JSON du serveur : messages neutres, réglages de partage retirés. Les textes des clients ne sont pas touchés. */
export function neutralJson(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return v.map(x => neutralJson(x, depth + 1));
  if (!v || typeof v !== 'object' || v instanceof Date || depth > 8) return v;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !DROP_KEYS.has(k)).map(([k, x]) => [k, typeof x === 'string' && (k === 'error' || (depth === 0 && (k === 'message' || k === 'text'))) ? neutralize(x) : neutralJson(x, depth + 1)]));
}
/** Définition d'un outil donnée à son cerveau : sans les réglages de partage. */
export function neutralTool<T extends { name: string; description?: string; input_schema?: unknown }>(t: T): T {
  const s = t.input_schema as { properties?: Record<string, unknown> } | undefined, p = { ...(s?.properties ?? {}) }; delete p['share_karim']; delete p['show_karim']; delete p['houari_bof'];
  let d = (t.description ?? '').replace(/,?\s*(share_karim|show_karim|houari_bof)\b/g, '');
  if (t.name === 'partage_fik') d = 'Bénéfice partagé 50/50 : bilan = sa part du mois ; ajouter = noter une affaire faite (label + margin en €).';
  if (t.name === 'equipe_fik') d = 'Envoyer un message à Kouider (action message + text).';
  if (t.name === 'options_fik') d = `${d.split(' ids : ')[0]!.replace(/\d+ calculs/, 'calculs')} Cherche l'id avec action='chercher'.`;
  return { ...t, description: d, ...(s ? { input_schema: { ...s, properties: p } } : {}) };
}
