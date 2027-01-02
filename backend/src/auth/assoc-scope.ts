/**
 * Ce que l'associé voit (18/12/2026, soir).
 *
 * Kouider : « tant que c'est moi qui trouve les partenaires et gère les clients, il doit rien voir. Une fois qu'on rajoute un
 * partenaire avec lui, ou que lui rajoute un bien, il voit les chiffres et les demandes, mais que ceux où il a un pourcentage ou
 * un accès. Et plus tard je peux choisir si je veux qu'il voie ou pas. »
 *
 * RIEN n'est visible par défaut. Trois façons d'ouvrir :
 *   1. c'est à lui (il l'a ajouté)                                          → items « mine »
 *   2. Kouider partage une chose précise (client, location, voiture, bien…) → items « voir » ou « 50 » (50/50)
 *   3. Kouider ouvre toute une rubrique (Réglages › Associé)                → open[]
 * + un partenaire réglé 50/50 ou « il voit » : ses voitures et leurs locations suivent toutes seules.
 * Dans tous les cas : jamais rien d'avant son arrivée, jamais la vie privée (team-fik.ts).
 * Ici : l'état en mémoire et les règles pures. Le filtre des tables est dans integrations/supabase.ts.
 */
export const SECTIONS = [
  { id: 'demandes',    label: 'Toutes les demandes',        sub: 'WhatsApp, TikTok et site, reçues depuis son arrivée' },
  { id: 'locations',   label: 'Toutes les locations',       sub: 'Clients, dates, prix et bénéfices depuis son arrivée' },
  { id: 'parc',        label: 'Toutes les voitures',        sub: 'Le parc avec les prix, sans les locations' },
  { id: 'partenaires', label: 'Tous les partenaires',       sub: 'Leurs coordonnées et leurs offres' },
  { id: 'immobilier',  label: 'Tout l’immobilier',          sub: 'Appartements et maisons' },
  { id: 'vente',       label: 'Toutes les voitures à vendre', sub: 'Page Vente auto' },
  { id: 'clients',     label: 'Mémoire des clients',        sub: 'Fiches et historique, même d’avant son arrivée' },
  { id: 'whatsapp',    label: 'Discussions WhatsApp et TikTok', sub: 'Lire et écrire dans toutes les discussions FIK' },
  { id: 'mails',       label: 'Mails FIK',                  sub: 'Lire, écrire et ranger' },
  { id: 'agenda',      label: 'Agenda FIK',                 sub: 'Les rendez-vous, jamais ta vie privée' },
  { id: 'taches',      label: 'Tes tâches FIK',             sub: 'Les voir et les cocher' },
  { id: 'journal',     label: 'Ce que tu fais sur FIK',     sub: 'Le journal de tes actions' },
  { id: 'tiktok',      label: 'TikTok',                     sub: 'Statistiques, pubs prévues et publiées' },
  { id: 'site',        label: 'Site web',                   sub: 'Avis, visites, parrainage, blog, newsletter, packs' },
  { id: 'demarchage',  label: 'Démarchage',                 sub: 'Les sociétés contactées et leurs réponses' },
  { id: 'sites',       label: 'Sites clients',              sub: 'Démos, abonnements et messages' },
  { id: 'gestion',     label: 'Gestion de biens',           sub: 'La grille et les propriétaires intéressés' },
  { id: 'argent',      label: 'Dépenses et autres affaires', sub: 'Depuis son arrivée' },
] as const;
export type SectionId = typeof SECTIONS[number]['id'];
export type Mode = 'mine' | 'voir' | '50';
export interface Item { m: Mode; at: string; label?: string }
export interface Scope { open: SectionId[]; items: Record<string, Item> }

let scope: Scope = { open: [], items: {} };   // pas encore lu = tout fermé
export const getScope = (): Scope => scope;
export function setScope(s: Partial<Scope> | null | undefined): void {
  const ids = new Set<string>(SECTIONS.map(x => x.id));
  scope = { open: (Array.isArray(s?.open) ? s.open : []).filter(x => ids.has(x)), items: s?.items && typeof s.items === 'object' ? s.items : {} };
}
export const sectionOpen = (id: SectionId): boolean => scope.open.includes(id);

export const itemKey = (table: string, id: string | number): string => `${table}:${id}`;
export const itemMode = (table: string, id: string | number | null | undefined): Mode | null => (id == null ? null : scope.items[itemKey(table, id)]?.m ?? null);
export const idsOf = (table: string): string[] => Object.keys(scope.items).filter(k => k.startsWith(`${table}:`)).map(k => k.slice(table.length + 1));
/** Clé d'un client : les 9 derniers chiffres de son téléphone. */
export const phoneKey = (p?: string | null): string => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };
/** Discussion WhatsApp / TikTok : rangée par interlocuteur (un client qui réécrit plus tard reste confié). */
export const chatId = (ch: string, chat: string): string => `${ch}/${chat.trim().toLowerCase()}`;

// ── Pages et outils qui ne sont pas filtrés ligne par ligne : fermés tant que Kouider n'ouvre pas la rubrique ──
const ROUTE_SECTION: Array<[string, SectionId]> = [
  ['/api/calendar/add', 'agenda'], ['/api/whatsapp', 'whatsapp'], ['/api/prospects', 'demarchage'],
  ['/api/fik-sites', 'sites'], ['/api/client-sites', 'sites'], ['/api/blog-generate', 'site'], ['/api/reviews', 'site'], ['/api/referrals', 'site'], ['/api/blog', 'site'], ['/api/newsletter', 'site'], ['/api/packs', 'site'],
  ['/api/gestion', 'gestion'], ['/api/studio/tiktok', 'tiktok'], ['/api/studio/tiktok-meeting', 'tiktok'],
];
export function routeSectionClosed(path: string): SectionId | null {
  for (const [pre, sec] of ROUTE_SECTION) if ((path === pre || path.startsWith(`${pre}/`)) && !sectionOpen(sec)) return sec;
  return null;
}
const TOOL_SECTION: Record<SectionId, string[]> = {
  demandes: [], locations: [], partenaires: [], immobilier: [], vente: [],   // filtrés ligne par ligne
  parc: ['apply_dynamic_pricing', 'suggest_smart_pricing', 'flash_offer', 'plan_b', 'dispo_confirmee', 'hors_dispo'],
  clients: ['memoire_client', 'get_client_profile', 'check_client', 'get_client_history', 'get_client_document', 'store_document', 'add_client_note', 'rate_client', 'set_arrival_pattern', 'anti_arnaque'],
  whatsapp: ['whatsapp_web', 'send_whatsapp_to_client', 'relances', 'suivi_resa', 'chances_clients'],
  mails: ['list_emails', 'read_email', 'read_email_thread', 'read_email_attachment', 'draft_email', 'send_email', 'manage_emails'],
  agenda: ['list_agenda_events', 'create_agenda_event', 'update_agenda_event', 'delete_agenda_event'],
  taches: [], journal: [],
  tiktok: ['equipe_tiktok', 'watch_my_tiktok', 'publish_to_socials', 'run_tiktok_research', 'analyze_competitors', 'radar_concurrence'],
  site: ['site_admin', 'list_reviews', 'approve_review', 'delete_review', 'list_packs', 'create_pack', 'update_pack', 'set_pack_status', 'set_site_hero', 'get_site_analytics'],
  demarchage: ['add_prospect', 'list_prospects', 'update_prospect', 'prospect_replies', 'prospect_autopilot', 'commercial'],
  sites: ['create_demo_site', 'get_demo_site', 'create_client_site', 'fik_site_contract', 'manage_client_site', 'carte_live_demo_link'],
  gestion: ['offre_gestion'],
  argent: ['get_finance_dashboard', 'get_revenue_report', 'get_daily_report', 'check_anomalies', 'record_expense', 'get_expenses', 'lecons_vente'],
};
const toolSection = new Map<string, SectionId>(Object.entries(TOOL_SECTION).flatMap(([s, l]) => l.map(t => [t, s as SectionId] as [string, SectionId])));
export function toolSectionClosed(name: string): SectionId | null { const s = toolSection.get(name); return s && !sectionOpen(s) ? s : null; }
export const sectionLabel = (id: SectionId): string => SECTIONS.find(s => s.id === id)!.label;
/** Change dès que la portée change (clé des caches de l'associé). */
export const scopeStamp = (): string => { let h = 0; for (const c of `${scope.open.join()}|${Object.entries(scope.items).map(([k, v]) => k + v.m).sort().join()}`) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
