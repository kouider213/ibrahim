/**
 * Équipe FIK : Kouider + Karim (associé, 29/11/2026).
 *
 * Kouider : « il doit avoir accès au WhatsApp et autre de FIK Conciergerie et tout ce qui est en rapport avec le
 * business, sauf le truc du SNUS, et qu'on puisse se partager les infos ».
 *
 *  1. Filtre privé : dans ce que Karim lit (WhatsApp, mails, agenda FIK), tout ce qui parle de snus ou de la vie
 *     privée de Kouider (santé, LIBERTÉ, sport, famille) est retiré.
 *  2. Journal commun : chaque action business qui MODIFIE quelque chose (réservation, client, voiture, message
 *     envoyé, partenaire…) est notée avec son auteur ; chaque cerveau voit ce que l'autre a fait (48 h).
 *  3. Messages entre associés : outil equipe_fik (« dis à Karim que… » / « préviens Kouider que… »).
 */
import { kvGet, kvSet } from './app-store.js';
import { assocName, assocActive } from '../auth/associate.js';
import { mentionsHiddenCar } from './supabase.js';
import { sectionOpen } from '../auth/assoc-scope.js';

// ── 1. Filtre privé ───────────────────────────────────────────────────────────────────────────────────────────
/** Snus (produits et marques vendus par Kouider) — jamais visible pour Karim. */
const SNUS_RE = /\b(snus|velo|pablo|zyn|killa|siberia|pouch(es)?|sachets? (de )?nicotine|nicotine)\b/i;
/** Vie privée de Kouider (agenda / mails). */
const PRIVATE_RE = /(m[ée]decin|docteur|prise de sang|analyse(s)? (de )?sang|ordonnance|pharmacie|lib[eé]rt[eé]|sevrage|m[ée]dicament|psy|kin[ée]|salle de sport|s[ée]ance (de )?sport|🏋|🏠 maison|temps famille|ibrahim|anniversaire de ma femme|perso\b)/i;

export const isSnus = (s: string) => SNUS_RE.test(s);
export const isPrivate = (s: string) => SNUS_RE.test(s) || PRIVATE_RE.test(s);
/** 29/11 (6) : le planning de vie que Dzaryx pose dans l'agenda FIK (salle, trajets, douche, travail en Belgique, coucher,
 *  créneaux « Libre — RDV possibles », bloc « Agence FIK — business Algérie ») + tout lieu en Belgique → jamais pour Karim. */
const ROUTINE_RE = /(belgi|bruxelles|brussel|jette|laeken|wemmel|— travail|\btravail\b|salle de sport|\bsalle\b|trajet|retour maison|douche|petit[- ]d[ée]j|r[ée]veil|au lit|coucher|sommeil|sieste|libre — rdv|rdv possibles|agence fik — business|business alg[ée]rie|temps famille|en famille|\brepas\b)/i;
/** 29/11 (7) Kouider : l'agenda de Karim = SEULEMENT le travail FIK (locations, remise / retour de voiture, RDV client,
 *  demandes, livraisons, devis, visites…). Liste blanche : un événement qui ne parle pas clairement de FIK est caché. */
const FIK_EVENT_RE = /(r[ée]servation fik|booking id|\bclient|location|lou[ée]|remise|r[ée]cup[ée]r|restitution|\bretour (de |du |v[ée]hicule|voiture)|v[ée]hicule|voiture|a[ée]roport|livraison|d[ée]part client|arriv[ée]e client|devis|contrat|caution|[ée]tat des lieux|demande|r[ée]sa\b|visite|appartement|\bappart|maison [àa] vendre|terrain|vente|achat|prospect|partenaire|fik sites|site client|signature|paiement|acompte)/i;
/** 18/12 Kouider : « regarde que Karim a pas accès à des trucs privés et à mes tâches du jour, sauf si c'est pour FIK ».
 *  Mots de la vie perso : le texte est caché, sauf s'il parle clairement d'un client / d'une location FIK (FIK_STRONG_RE). */
const LIFE_RE = /\b(dentiste|h[ôo]pital|clinique|vaccin|opticien|femme|[ée]pouse|hayati|maman|papa|m[èe]re|p[èe]re|parents?|fils|fille|enfants?|fr[èe]re|s(?:œ|oe)ur|tonton|tante|cousine?s?|beau[- ]?(?:p[èe]re|fr[èe]re)|belle[- ]?(?:m[èe]re|s(?:œ|oe)ur|famille)|famille|[ée]cole|cr[èe]che|cadeau|anniversaire|mariage|restaurant|resto|vacances|billets?|vol|passeport|visa|carte d.identit[ée]|mairie|commune|banque|imp[ôo]ts?|salaire|fiche de paie|cong[ée]s?|mutuelle|cpas|loyer|courses|coiffeur|mosqu[ée]e|pri[èe]re|ramadan|a[ïi]d|objectif|[ée]pargne|cr[ée]dit|dette|meubles?|lit|ma (?:voiture|maison|clio)|mon (?:appart\w*|permis)|chez moi)(?![\p{L}])/iu;
const FIK_STRONG_RE = /(\bclient|\blocations?\b|\blou[ée]e?s?\b|r[ée]servation|\br[ée]sa\b|booking id|remise (?:de |du |des )?(?:la |v[ée]hicule|voiture|cl[ée])|restitution|devis|caution|[ée]tat des lieux|prospect|partenaire|\bfik\b|fikconciergerie|acompte|tiktok)/i;
export const isPersonal = (s: string): boolean => isPrivate(s) || (LIFE_RE.test(s) && !FIK_STRONG_RE.test(s));
/** Une tâche de Kouider que l'associé a le droit de voir : rangée « FIK », vraiment FIK, rien de perso, pas une voiture cachée. */
export const isFikTask = (t: { text: string; cat: string; who?: string | null }): boolean =>
  t.cat === 'fik' && isFikEvent({ summary: t.text, description: t.who ?? '' }) && !mentionsHiddenCar(t.text);
/** Codes, mots de passe, alertes de connexion, banque, salaire : jamais dans les mails montrés à l'associé. */
const SECRET_MAIL_RE = /(code (?:de |d.)?(?:v[ée]rification|s[ée]curit[ée]|connexion|confirmation|acc[èe]s|validation)|verification code|security code|one[- ]time|\botp\b|\b2fa\b|mot de passe|password|passcode|alerte de s[ée]curit[ée]|security alert|nouvelle connexion|new (?:sign|log)[- ]?in|api key|cl[ée] api|relev[ée] (?:de compte|bancaire)|fiche de paie|salaire|mutuelle|imp[ôo]ts?\b)/i;

export function isFikEvent(e: { summary?: string | null; description?: string | null; location?: string | null }): boolean {
  const all = `${e.summary ?? ''} ${e.description ?? ''} ${e.location ?? ''}`;
  if (isPersonal(all) || isKouiderRoutine(e.summary ?? '') || isKouiderRoutine(e.location ?? '')) return false;
  return FIK_EVENT_RE.test(all);
}
/** Un événement de l'agenda que l'associé a le droit de voir (copies Google des réservations retirées : elles viennent de la base). */
export const seenByAssociate = (e: { summary?: string | null; description?: string | null; location?: string | null }): boolean =>
  sectionOpen('agenda') && isFikEvent(e) && !/booking id/i.test(e.description ?? '') && !mentionsHiddenCar(`${e.summary ?? ''} ${e.description ?? ''}`);
export const isKouiderRoutine = (s: string) => ROUTINE_RE.test(s) || /^\s*(🍳|🍽️|🥜|🍲|🧠|😴|🏋️|🚿|⏰|🟢)/u.test(s);

/** Outils dont le résultat est filtré pour Karim. */
const READ_FILTERED = new Set(['whatsapp_web', 'list_emails', 'read_email', 'read_email_thread', 'read_email_attachment', 'list_agenda_events', 'memoire_client']);

/** Résultat d'outil tel que Karim a le droit de le voir. */
export function filterForAssociate(name: string, input: Record<string, unknown>, result: string): string {
  if (!READ_FILTERED.has(name) || !result) return result;
  const action = String(input['action'] ?? '');
  // Une discussion / un mail entier qui parle de snus ou de vie privée → fermé en entier
  const whole = (name === 'whatsapp_web' && ['read', 'look', 'voice'].includes(action)) || (name === 'memoire_client' && !['liste', 'cherche'].includes(action || 'fiche'))
    || name === 'read_email' || name === 'read_email_thread' || name === 'read_email_attachment';
  const mail = /email/.test(name);
  if (whole) {
    return isPrivate(result) || (mail && SECRET_MAIL_RE.test(result)) ? '🔒 Cette discussion est privée à Kouider (hors FIK).' : result;
  }
  // Listes : on retire les lignes / blocs concernés
  const blocks = result.split(/\n(?=\s*(?:[•\-–*]|\d+[.)]|📧|📅|🗓|✉️))/);
  const kept = blocks.filter(b => !isPrivate(b) && !(mail && SECRET_MAIL_RE.test(b)) && !(name === 'list_agenda_events' && /\d{1,2}[:h]\d{2}|\d{4}-\d{2}-\d{2}|📅|🗓/u.test(b) && !isFikEvent({ summary: b.replace(/^\s*(?:[•\-–*]|\d+[.)]|📅|🗓)\s*/u, '') })));
  const removed = blocks.length - kept.length;
  return removed ? `${kept.join('\n')}\n(${removed} élément(s) privé(s) de Kouider masqué(s))` : result;
}

/** Envoi : Karim n'écrit pas dans une discussion snus / privée. */
export function associateSendBlocked(_name: string, input: Record<string, unknown>): string | null {
  if (_name === 'manage_emails' && input['query']) return '🔒 Ranger les mails par recherche, c\'est Kouider (des mails privés pourraient partir avec). Donne-moi les mails un par un.';
  const txt = [input['text'], input['chat'], input['subject'], input['body'], input['to'], input['title'], input['summary']]
    .map(v => String(v ?? '')).join(' ');
  if (SNUS_RE.test(txt)) return '🔒 Le snus, c\'est à Kouider seulement.';
  return null;
}

// ── 2. Journal commun ─────────────────────────────────────────────────────────────────────────────────────────
export type TeamWho = 'kouider' | 'karim';
interface TeamEntry { who: TeamWho; at: string; tool: string; what: string }
const LOG_KEY = 'fik:team_log';
const MSG_KEY = 'fik:team_msgs';

/** Outils business qui MODIFIENT quelque chose (les lectures ne sont pas notées). */
const WRITE_RE = /^(create|update|delete|cancel|record|add|mark|set|approve|send|rate|store|apply|publish|generate_contract|generate_reservation_voucher|dispo_confirmee|hors_dispo|flash_offer|save_vehicle|save_property|match_lead|manage_client_site|fik_site_contract)/;

export function isTeamWrite(name: string, input: Record<string, unknown>): boolean {
  const a = String(input['action'] ?? '');
  if (name === 'planning') return /ajouter|retirer/.test(a);
  if (name === 'offre_gestion') return /enregistrer|modifier|save|update/.test(a);
  if (name === 'whatsapp_web') return ['send', 'send_voice', 'send_file', 'save_client'].includes(a);
  if (name === 'partners' || name === 'site_admin' || name === 'video_studio') return /^(add|create|update|delete|remove|set|publish|accept|refuse|confirm)/.test(a);
  return WRITE_RE.test(name);
}

function describe(_name: string, input: Record<string, unknown>, result: string): string {
  const keys = ['client_name', 'chat', 'name', 'car', 'car_name', 'model', 'title', 'start_date', 'end_date', 'action', 'status', 'text'];
  const bits = keys.map(k => input[k]).filter(v => v != null && v !== '').map(v => String(v).slice(0, 60));
  const res = result.replace(/\s+/g, ' ').slice(0, 140);
  return `${bits.join(' · ')}${bits.length ? ' → ' : ''}${res}`.slice(0, 240);
}

async function readLog(): Promise<TeamEntry[]> {
  try { return JSON.parse((await kvGet(LOG_KEY)) ?? '[]') as TeamEntry[]; } catch { return []; }
}

export async function logTeamAction(who: TeamWho, name: string, input: Record<string, unknown>, result: string): Promise<void> {
  // jamais de snus / privé dans le journal commun ; un RDV n'y va que s'il parle clairement de FIK (18/12)
  if (isPersonal(JSON.stringify(input)) || isPersonal(result.slice(0, 400))) return;
  if (/agenda_event/.test(name) && !isFikEvent({ summary: String(input['title'] ?? ''), description: String(input['description'] ?? ''), location: String(input['location'] ?? '') })) return;
  const log = await readLog();
  const cutoff = Date.now() - 7 * 86_400_000;
  const next = [...log.filter(e => Date.parse(e.at) > cutoff), { who, at: new Date().toISOString(), tool: name, what: describe(name, input, result) }].slice(-200);
  await kvSet(LOG_KEY, JSON.stringify(next));
}

/** Ce que `forWho` peut lire du journal : pour l'associé, re-contrôlé à la lecture (privé, voitures cachées). */
const logFor = async (forWho: TeamWho): Promise<TeamEntry[]> => (await readLog()).filter(e => e.who === other(forWho) && (forWho !== 'karim' || (sectionOpen('journal') && !isPersonal(e.what) && !mentionsHiddenCar(e.what))));

const fmtTime = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const other = (w: TeamWho): TeamWho => (w === 'kouider' ? 'karim' : 'kouider');
const label = (w: TeamWho) => (w === 'kouider' ? 'Kouider' : assocName());

/** Bloc de contexte pour le cerveau de `forWho` : ce que l'autre associé a fait + ses messages non lus. */
export async function teamContextFor(forWho: TeamWho, hours = 48): Promise<string> {
  if (!assocActive()) return '';   // 30/11 : pas d'associé actif → pas d'équipe
  const since = Date.now() - hours * 3_600_000;
  const done = (await logFor(forWho)).filter(e => Date.parse(e.at) > since).slice(-15);
  const tasks = forWho === 'karim' ? await import('./taches.js').then(m => m.tachesFik()).then(t => [...t.late, ...t.today, ...t.upcoming, ...t.nodate].slice(0, 12)).catch(() => []) : [];
  const msgs = (await readMsgs()).filter(m => m.to === forWho && !m.read);
  if (!done.length && !msgs.length && !tasks.length) return '';
  const lines: string[] = [`👥 ÉQUIPE FIK — ${label(other(forWho))} (associé) :`];
  if (msgs.length) lines.push(`Messages de ${label(other(forWho))} pour toi (transmets-les au début de ta réponse) :`, ...msgs.map(m => `• ${fmtTime(m.at)} : « ${m.text} »`));
  if (tasks.length) lines.push('Tâches FIK de Kouider (ses tâches privées ne sont pas ici et tu n\'en parles pas) :', ...tasks.map(t => `• ${t.text} — ${t.label}`));
  if (done.length) lines.push(`Ce que ${label(other(forWho))} a fait sur FIK (${hours} h) :`, ...done.map(e => `• ${fmtTime(e.at)} ${e.tool} : ${e.what}`));
  lines.push('Tiens-en compte (ne refais pas ce qui est déjà fait, ne contredis pas une réponse déjà envoyée à un client).');
  return lines.join('\n');
}

// ── 3. Messages entre associés ────────────────────────────────────────────────────────────────────────────────
interface TeamMsg { from: TeamWho; to: TeamWho; at: string; text: string; read?: boolean }
async function readMsgs(): Promise<TeamMsg[]> {
  try { return JSON.parse((await kvGet(MSG_KEY)) ?? '[]') as TeamMsg[]; } catch { return []; }
}
/** Marque comme lus les messages adressés à `who` (appelé après qu'ils ont été montrés à son cerveau). */
export async function markTeamMsgsRead(who: TeamWho): Promise<void> {
  const msgs = await readMsgs();
  if (!msgs.some(m => m.to === who && !m.read)) return;
  await kvSet(MSG_KEY, JSON.stringify(msgs.map(m => (m.to === who ? { ...m, read: true } : m))));
}

export const equipeFikTool = {
  name: 'equipe_fik',
  description: "Équipe FIK Conciergerie : Kouider et son associé (seulement s'il est activé dans Réglages › Associé). action='message' : transmettre un message à l'autre associé (« dis à mon associé que… », « préviens Kouider que… ») — il le reçoit tout de suite. action='journal' : ce que l'autre a fait sur FIK ces derniers jours (réservations, clients, messages envoyés…). Jamais rien de privé ni de snus.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['message', 'journal'] },
      text:   { type: 'string', description: 'message : le texte à transmettre' },
      days:   { type: 'number', description: 'journal : nombre de jours (défaut 2)' },
    },
    required: ['action'],
  },
};

export async function equipeFik(input: Record<string, unknown>, from: TeamWho): Promise<string> {
  const to = other(from);
  if (!assocActive()) return 'Aucun associé actif pour l\'instant : active-le dans Réglages › Associé de l\'app.';
  if (input['action'] === 'journal') {
    const days = Math.min(7, Math.max(1, Number(input['days'] ?? 2)));
    const since = Date.now() - days * 86_400_000;
    const done = (await logFor(from)).filter(e => Date.parse(e.at) > since);
    if (from === 'karim' && !sectionOpen('journal')) return '🔒 Le journal de Kouider n\'est pas ouvert pour toi. Tu peux lui envoyer un message.';
    return done.length ? `Ce que ${label(to)} a fait (${days} j) :\n${done.map(e => `• ${fmtTime(e.at)} ${e.tool} : ${e.what}`).join('\n')}` : `${label(to)} n'a rien modifié sur FIK ces ${days} derniers jours.`;
  }
  const text = String(input['text'] ?? '').trim().slice(0, 1000);
  if (!text) return 'Quel message transmettre ?';
  if (from === 'karim' && SNUS_RE.test(text)) return '🔒 Le snus, c\'est à Kouider seulement.';
  const msgs = (await readMsgs()).slice(-100);
  msgs.push({ from, to, at: new Date().toISOString(), text });
  await kvSet(MSG_KEY, JSON.stringify(msgs));
  if (to === 'kouider') {
    const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
    await queueTelegramMessage(`👥 Message de ${assocName()} : ${text}`).catch(() => {});
  } else {
    const { emitToSession } = await import('../conversation/orchestrator.js');
    emitToSession('voice_karim', `📩 Message de Kouider : ${text}`);
    void import('./assoc-notifs.js').then(m => m.notifyAssociate({ kind: 'equipe', title: 'Message de Kouider', body: text, page: 'text' })).catch(() => {});   // 18/12 : sonne aussi app fermée
  }
  return `✅ Message transmis à ${label(to)}${to === 'kouider' ? ' (Telegram)' : ' (il le verra dans son app et Dzaryx le lui redira)'}.`;
}
