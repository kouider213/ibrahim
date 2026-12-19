/**
 * Ce que l'associé fait sur FIK → Kouider est prévenu sur Telegram (18/12 : « quand lui répond ou fait quelque chose, je dois le savoir »).
 * Seulement les actions FIK (réponse à un client, réservation, voiture, partenaire, pub…). Jamais ses rappels, ses notes ni ses questions à Dzaryx : c'est à lui.
 * Rien n'est affiché dans l'app de l'associé, mais on ne lui ment pas : sa fiche dit que chaque action FIK est notée pour les deux.
 */
import { assocActive, assocName } from '../auth/associate.js';
import { isPrivate } from './team-fik.js';

const buf: string[] = []; let timer: NodeJS.Timeout | null = null;
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
async function flush(): Promise<void> {
  timer = null; const l = buf.splice(0); if (!l.length || !assocActive()) return;
  const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
  await queueTelegramMessage(`👥 ${assocName()} vient de faire sur FIK :\n${l.slice(0, 15).map(x => `• ${x}`).join('\n')}${l.length > 15 ? `\n… et ${l.length - 15} autre(s)` : ''}`, undefined, 'kouider', undefined, true);
}
/** Regroupe 90 secondes d'actions dans un seul message. */
export function audit(line: string): void {
  if (!line || isPrivate(line)) return;
  if (buf[buf.length - 1] !== line) buf.push(line);
  timer ??= setTimeout(() => { void flush().catch(e => console.error('[assoc-audit]', e instanceof Error ? e.message : e)); }, 90_000);
}

type O = Record<string, unknown>;
const KEYS = ['client_name', 'chat', 'company', 'name', 'title', 'car_name', 'title_fr', 'label', 'subject', 'vehicle', 'model'];
const pick = (o: unknown, d = 0): string => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return '';
  for (const k of KEYS) { const v = (o as O)[k]; if (typeof v === 'string' && v.trim()) return cut(v, 60); }
  if (d < 1) for (const v of Object.values(o)) { const r = pick(v, d + 1); if (r) return r; }
  return '';
};
const VERB: Record<string, string> = { POST: 'a ajouté', PUT: 'a modifié', PATCH: 'a modifié', DELETE: 'a supprimé' };
const THING: Array<[RegExp, string]> = [[/^bookings/, 'une location'], [/^cars/, 'une voiture du parc'], [/^clients\/leads/, 'une demande'], [/^clients\/documents/, 'un document client'], [/^clients/, 'une fiche client'],
  [/^partners\/[^/]+\/offers/, 'une offre de partenaire'], [/^partners/, 'un partenaire'], [/^immo\/vehicles/, 'une voiture à vendre'], [/^immo/, 'un bien immobilier'], [/^reviews/, 'un avis'], [/^referrals/, 'un code parrain'],
  [/^blog/, 'un article du blog'], [/^packs/, 'un pack'], [/^inspections/, 'un état des lieux'], [/^calendar/, 'un rendez-vous'], [/^taches/, 'une tâche FIK'], [/^gestion/, 'la gestion de biens'], [/^planning/, 'le planning'],
  [/^flip/, 'une voiture d\'achat-revente'], [/^fik-sites|^client-sites/, 'un site client'], [/^prospects/, 'un prospect'], [/^demandes/, 'une demande']];
const SPECIAL: Array<[RegExp, (b: O) => string]> = [
  [/^demandes\/wa-reply$/, b => `a répondu sur WhatsApp à ${b['chat']} : « ${cut(String(b['text'] ?? ''), 400)} »`], [/^demandes\/tt-reply$/, b => `a répondu sur TikTok à ${b['chat']} : « ${cut(String(b['text'] ?? ''), 400)} »`],
  [/^bookings\/[^/]+\/payments$/, b => `a noté un paiement${b['amount'] ? ` de ${b['amount']} €` : ''}`], [/^bookings\/[^/]+\/status$/, b => `a mis une location en « ${b['status']} »`], [/^demandes\/update$/, b => `a mis une demande en « ${b['status'] ?? 'modifiée'} »`],
  [/^newsletter\/send$/, b => `a envoyé la newsletter « ${cut(String(b['subject'] ?? ''), 80)} »`], [/^prospects\/[^/]+\/reply$/, () => 'a répondu à un prospect'], [/^prospects\/[^/]+\/whatsapp\/send$/, () => 'a écrit à un prospect sur WhatsApp'],
  [/^studio\/(pub-tiktok|render|edit|ai-edit)$/, b => `a lancé une vidéo${b['idea'] ? ` : « ${cut(String(b['idea']), 100)} »` : ''}`], [/^studio\/my-pub$/, () => 'a envoyé une pub à publier'], [/^studio\/pub-action$/, b => (b['action'] === 'pub_mg' ? 'a lancé une pub' : b['action'] === 'pub_skip' ? 'a annulé la pub du jour' : '')],
  [/^studio\/publish-tiktok$/, b => (b['decline'] ? 'a refusé une pub' : 'publie une pub sur TikTok')], [/^quote\/pdf$/, () => 'a fait un devis'], [/^reservation-voucher\/pdf$/, () => 'a fait un bon de réservation'], [/^gestion\/grille/, () => 'a changé la grille de gestion de biens'],
  [/^auth\/password$/, () => 'a changé son mot de passe']];
/** Lectures déguisées en POST, ou choses à lui : pas d'alerte. */
const SILENT = /^(chat|auth(?!\/password)|tts|transcribe|translate|vision|assoc-notifs|push-token|options|social|blog-generate|rates|studio\/(plan|upload|ai-edit\/estimate|tiktok-meeting|my-pub\/waiting|rush)|demandes\/(wa-draft|tt-draft)|gestion\/(simuler|message)|planning\/oubliees|flip\/(scan|hide|unhide|cote|registre|deals\/[^/]+\/annonce)|cars\/(describe|photos|session-photos|send-photos)|bookings\/import|clients\/scan|prospects\/[^/]+\/(whatsapp|dismiss-reply)$|fik-sites\/[^/]+\/(open-admin|messages)|blog\/cover|immo\/[^/]+\/[^/]+\/photos|calendar\/sync)/;
/** Phrase pour une requête de l'app qui a réussi. Vide = rien à dire. */
export function describeRoute(method: string, url: string, body: unknown, reply: unknown): string {
  const p = url.split('?')[0]!.replace(/^\/api\//, '').replace(/\/+$/, ''), b = (body && typeof body === 'object' ? body : {}) as O;
  if (!VERB[method] || SILENT.test(p)) return '';
  const who = pick(b) || pick(reply), sp = SPECIAL.find(([re]) => re.test(p));
  if (sp) { const t = sp[1](b); return t && who && !t.includes(who) && !/wa-reply|tt-reply/.test(p) ? `${t} (${who})` : t; }
  const thing = THING.find(([re]) => re.test(p))?.[1]; if (!thing) return '';
  const verb = method === 'POST' && /\/(act|action|delete|sold|deal|paid|link-cars|status|[^/]+\/(acheter|vendre))$/.test(p) ? (/delete$/.test(p) ? 'a supprimé' : 'a modifié') : VERB[method]!;
  return `${verb} ${thing}${who ? ` : ${who}` : ''}`;
}
/** Action faite en parlant à Dzaryx. */
export const auditTool = (name: string, input: O, result: string): void => {
  const to = String(input['chat'] ?? input['to'] ?? input['client_name'] ?? input['phone'] ?? ''), text = String(input['text'] ?? input['message'] ?? input['body'] ?? '');
  audit(/^(whatsapp_web|send_whatsapp_to_client|send_email)$/.test(name) && text ? `a écrit à ${to || 'un client'} : « ${cut(text, 400)} »` : `${cut(result.replace(/[*_#]/g, ''), 260)}`);
};
