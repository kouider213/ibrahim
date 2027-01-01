// Moins de messages, mais mieux (Kouider 24/10 : 346 messages en 7 jours, les importants se perdaient).
// Chaque message proactif est trié :
//  - 'drop'   : inutile (progression « image en cours », « aucune donnée », « journée terminée ») → jamais envoyé ;
//  - 'digest' : secondaire (bilans, stats, agenda, véhicules inactifs…) → gardé, envoyé en UN résumé à 12h30 et 19h ;
//  - 'now'    : tout le reste (clients, argent, réponses à ses demandes, alertes, rappels) → tout de suite, comme avant.
import { kvGet, kvSet } from '../integrations/app-store.js';

const DIGEST_KEY = 'digest:pending';
const MAX_ITEMS = 25;

const DROP: RegExp[] = [
  /^🎨 .{0,40}en cours/,                         // une image = 3 messages « en cours » (gpt-image, DALL-E, Flux) avant « Image prête »
  /Anomalies financières:\s*Aucune donnée/,
  /^✅ Journée terminée/,
  /Préparation du RDV[\s\S]{0,120}ORAL\s*:\s*AUCUN\s*$/,
  /^✅ Coûts Claude API aujourd'hui : \$0\.0/,
];

// Kouider 25/10 : « le message direct remet-les » → plus rien n'attend 12h30/19h, tout part tout de suite (seul l'inutile reste filtré).
// 17/12 : « fait tout ça » (audit : ~29 messages/jour) → les infos NON URGENTES sont regroupées à 12h30 et 21h15. Jamais ici : clients,
// alertes, rappels à l'heure, questions à boutons, repas, Liberté, réponses à ses demandes (bypass).
const DIGEST: RegExp[] = [
  /^📦 C'est le moment de recommander/, /^📡 Radar/, /^🚗 Voiture à pousser/, /^🚘 Bonnes affaires/, /^📈 (\*?Opportunité|Patterns)/, /^🗺️ Plan —/, /^💡 \d+ pistes/,
  /^🪞 Le rapport du mois/, /^📅 TON VRAI REVENU/,   // 01/01/2027 : 5 bilans séparés le 1er du mois avant midi → dans le message groupé
  /^🌐 Site fik/i, /^🗳️ Tes votes/, /^🔮 Demain/, /^🌙 Ton plan pour demain/, /^💱 /,
  /^🔧 (RAPPORT ENTRETIEN|Véhicules immobilisés)/, /^🚗 \d+ véhicule\(s\) sans location/, /^🕵️ VEILLE/, /^📅 Saisons/,
  /^📊 \*?(Rapport hebdo|Ta semaine FIK|Bilan démarchage|RAPPORT MARKETING)/,
];

// 12/12 (« un seul message le matin ») : déjà dit dans le message de 7h30 (le coach donne les chiffres, le briefing dit « hier j'ai envoyé… »)
// ou visible dans sa page → gardé dans l'historique de l'app, sans notification ni Telegram.
const APP_ONLY: RegExp[] = [
  /^📊 \*?Business Intelligence/, /^(📤 )?Démarchage du jour/, /^🔎 \*?Opportunités business/, /^🌅 Ta nuit/, /Rapport BI quotidien déjà envoyé/,
];

export type Route = 'drop' | 'digest' | 'morning' | 'app' | 'now';

export function routeOf(text: string): Route {
  const t = text.trim();
  if (DROP.some(r => r.test(t))) return 'drop';
  if (DIGEST.some(r => r.test(t))) return 'digest';
  if (inMorningWindow() && MORNING.some(r => r.test(t))) return 'morning';
  if (APP_ONLY.some(r => r.test(t))) return 'app';
  return 'now';
}

// 01/12 (Kouider : « oui » à un seul message du matin) : ~9 messages avant 8h (briefing 6h30, auto-test 6h45, démarchage 6h55,
// BI 7h00, saisons, pistes…). Entre 5h30 et 7h30 ces infos SECONDAIRES sont gardées puis envoyées en UN message à 7h30
// (retour de la salle). Jamais gardés : clients, alertes, appels, questions à boutons (1. … 2. …), Liberté.
const MORNING: RegExp[] = [
  /^☀️/, /^🌅 Ta nuit/, /^⚖️ Équilibre/, /^🩺 (Auto-test|Bilan santé de Dzaryx)/,
  /^💡 /, /^📅 Saisons qui arrivent/, /^📊 Bilan \p{L}+ \d{4}/u, /^📈 Opportunité/,
];
const MORNING_KEY = 'morning:bundle';
function inMorningWindow(): boolean {
  const hm = new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
  return hm >= '05:30' && hm < '07:30';
}
export async function addToMorning(text: string): Promise<void> {
  const items = JSON.parse((await kvGet(MORNING_KEY).catch(() => null)) ?? '[]') as Item[];
  const head = text.trim().split('\n')[0]!.slice(0, 80);
  if (items.some(i => i.text.trim().split('\n')[0]!.slice(0, 80) === head)) return;   // app + Telegram = 1 seule fois
  items.push({ at: Date.now(), text: text.trim().slice(0, 1800) });
  await kvSet(MORNING_KEY, JSON.stringify(items.slice(-12)), 12 * 3600);
}
function inMorningSend(): boolean {
  const hm = new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
  return hm >= '07:30' && hm < '08:00';
}
/** Le briefing répétait les chiffres du coach et des statistiques internes (notifications envoyées, vitesse de réponse). */
export function trimMorning(t: string, withCoach: boolean): string {
  if (!/Sbahhek/.test(t)) return t;
  return t.split('\n').filter(l => !/notification\(s\) envoyée|Démarchage au total|^⚡ \*?Mes réponses hier/.test(l)
    && !(withCoach && /^(💰 \*?Bénéfice|💡 \*?Conseil)/.test(l))).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** 7h30 : le message du matin (briefing en premier). */
export async function jobMorningBundle(): Promise<string> {
  const items = JSON.parse((await kvGet(MORNING_KEY).catch(() => null)) ?? '[]') as Item[];
  if (!items.length) return 'rien à envoyer';
  await kvSet(MORNING_KEY, '[]', 60);
  items.sort((a, b) => (/^☀️/.test(b.text) ? 1 : 0) - (/^☀️/.test(a.text) ? 1 : 0) || a.at - b.at);
  for (const i of items) i.text = trimMorning(i.text, items.some(x => /^☀️ LE GRAND COACH/.test(x.text)));
  // 12/12 : tâches du jour + clients qui attendent DANS ce message (avant : liste à 8h, brief avant le travail, récap à 10h)
  if (inMorningSend()) {
    for (const f of [
      () => import('../integrations/taches.js').then(m => m.morningTasks()),
      () => import('../integrations/whatsapp-web.js').then(m => m.waPendingDrafts()).then(w => w.length ? `📲 WhatsApp sans réponse :\n${w.slice(0, 5).map(x => `• ${x.chat} : « ${x.preview.slice(0, 90)} »`).join('\n')}` : null),
    ]) { const t = await f().catch(e => { console.error('[morning-bundle]', e instanceof Error ? e.message : e); return null; }); if (t) items.push({ at: Date.now(), text: t }); }
  }
  const text = items.map(i => i.text).join('\n\n— — —\n\n');
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  // Telegram coupe à 4000 caractères : on envoie en morceaux, sans couper une info au milieu
  let chunk = '';
  for (const part of text.split('\n\n— — —\n\n')) {
    if (chunk && chunk.length + part.length > 3800) { await queueTelegramMessage(chunk, undefined, 'kouider', undefined, true); chunk = ''; }
    chunk = chunk ? `${chunk}\n\n— — —\n\n${part}` : part;
  }
  if (chunk) await queueTelegramMessage(chunk.slice(0, 4000), undefined, 'kouider', undefined, true);
  const { emitProactive } = await import('./mobile-push.js');
  emitProactive(`☀️ Ton matin : ${items.length} info${items.length > 1 ? 's' : ''}`, 'morning', text, 'kouider', undefined, true);
  void sendMorningVoice(text).catch(e => console.error('[morning-voice]', e instanceof Error ? e.message : e));
  return `${items.length} info(s) envoyée(s)`;
}

/** 06/12 Kouider (vidéo « OpenJarvis te lit ta journée ») : le message du matin AUSSI en vocal (≈ 30-40 s) sur Telegram.
 *  Remplace le vocal du coach de 7h15 (un seul vocal le matin). « plus de vocal le matin » → kv morning:voice_off. */
export async function sendMorningVoice(text: string, deliver?: (buf: Buffer, say: string) => Promise<void>): Promise<boolean> {
  if ((await kvGet('morning:voice_off').catch(() => null)) === '1') return false;
  const { runReadOnlyAgent } = await import('../integrations/readonly-agent.js');
  const r = await runReadOnlyAgent(`Message du matin de Kouider :\n${text.slice(0, 6000)}`, {
    sessionId: 'morning_voice', maxRounds: 1, maxTokens: 500,
    system: `Tu écris le texte d'un VOCAL de 30 à 40 secondes (90 à 120 mots) qui résume à Kouider le message du matin ci-dessous, comme un assistant qui lui lit sa journée pendant qu'il se prépare.
Commence par « Bonjour Kwider. » (écris Kwider, c'est la prononciation). Dans l'ordre et seulement si c'est dans le message : la priorité du jour ; les rendez-vous, arrivées, retours de voitures et tâches qui comptent aujourd'hui (avec l'heure) ; le ou les clients qui attendent une réponse (nom et depuis quand) ; une alerte importante (argent, papier, paiement). Termine par une phrase courte d'encouragement.
Français parlé, phrases courtes, AUCUN emoji, aucun symbole, aucune liste, aucun lien, nombres écrits simplement. N'invente rien. Ne parle JAMAIS de médicaments, de santé, du programme Liberté, de poids ni de montants personnels (épargne, fortune) : ce vocal peut être écouté à voix haute.
Réponds UNIQUEMENT avec le texte à lire.` }).catch(() => null);
  let say = (r?.text ?? '').trim().replace(/[*_#>`]/g, '').replace(/\p{Extended_Pictographic}/gu, '');
  if (say.length < 60) say = await import('../integrations/grand-coach.js').then(m => m.briefVoice()).catch(() => '');
  if (!say) return false;
  const D = await import('./dispatcher.js');
  const buf = (await D.synthesizeVoiceRemy(say)) ?? (await D.synthesizeVoiceGemini(say));
  if (!buf) return false;
  if (deliver) { await deliver(buf, say); return true; }   // essai local : rien envoyé
  const { sendAudio } = await import('../integrations/my-voice.js');
  await sendAudio(buf, '🎧 Ta journée en 30 secondes', `matin-${new Date().toISOString().slice(0, 10)}.${buf.subarray(0, 4).toString() === 'RIFF' ? 'wav' : 'mp3'}`, true);
  return true;
}

interface Item { at: number; text: string; keep?: boolean }   // keep = rangé par SON choix (« regroupe ») : jamais périmé avant le point suivant

/** Range un message secondaire pour le prochain résumé (doublons app + Telegram fusionnés sur la 1re ligne). */
export async function addToDigest(text: string, keep = false): Promise<void> {
  const items = JSON.parse((await kvGet(DIGEST_KEY).catch(() => null)) ?? '[]') as Item[];
  const head = text.trim().split('\n')[0]!.slice(0, 80);
  if (items.some(i => i.text.trim().split('\n')[0]!.slice(0, 80) === head)) return;
  items.push({ at: Date.now(), text: text.trim().slice(0, 2200), ...(keep ? { keep } : {}) });
  await kvSet(DIGEST_KEY, JSON.stringify(items.slice(-MAX_ITEMS)), 2 * 86_400);
}

/** 12h30 / 21h15 : un seul message avec tout ce qui a été rangé. */
export async function jobDigest(): Promise<string> {
  // message du matin resté en attente (serveur redémarré pile à 7h30) → envoyé maintenant plutôt que perdu
  if (!inMorningWindow()) await jobMorningBundle().catch(() => '');
  // plus de 12 h = périmé (« demain » rangé hier soir) → jeté
  const items = (JSON.parse((await kvGet(DIGEST_KEY).catch(() => null)) ?? '[]') as Item[]).filter(i => Date.now() - i.at < (i.keep ? 24 : 12) * 3600_000);
  await kvSet(DIGEST_KEY, '[]', 60);
  const midi = await import('../integrations/grand-coach.js').then(m => m.middayForDigest()).catch(() => '');
  // 27/12 : dimanche soir, les messages auxquels il ne répond jamais (msg-tri.ts) — dans ce point, jamais un message de plus
  const bxl = new Date().toLocaleString('en-GB', { timeZone: 'Europe/Brussels', weekday: 'short', hour: '2-digit' });
  const tri = /^Sun.*2[012]/.test(bxl) ? await import('../integrations/msg-tri.js').then(m => m.weeklyTri()).catch(() => '') : '';
  if (tri) items.push({ at: Date.now(), text: tri });
  // 27/12 : dimanche soir, « le point » part DANS le message de la semaine ; resté en attente (redémarrage) → envoyé au point suivant
  const eve = /^Sun\D*2[123]$/.test(bxl);
  if (!/^Sun\D*(1[789]|20)$/.test(bxl)) {
    const sent = await import('./sunday.js').then(m => m.sendSunday(eve ? items.map(i => i.text) : [])).catch(e => { console.error('[dimanche]', e instanceof Error ? e.message : e); return false; });
    if (sent && eve) return 'message du dimanche envoyé';
  }
  if (!items.length && midi) { await (await import('./tg-outbox.js')).queueTelegramMessage(midi, undefined, 'kouider', undefined, true); return 'point de midi seul'; }
  if (!items.length) return 'rien à envoyer';
  if (midi) items.unshift({ at: Date.now(), text: midi });
  const text = `📋 Le point (${items.length} info${items.length > 1 ? 's' : ''} rangée${items.length > 1 ? 's' : ''} pour ne pas te déranger)\n\n` +
    items.map(i => i.text).join('\n\n— — —\n\n');
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  // Telegram coupe à 4000 caractères → en morceaux, sans couper une info au milieu
  let chunk = '';
  for (const part of text.split('\n\n— — —\n\n')) {
    if (chunk && chunk.length + part.length > 3800) { await queueTelegramMessage(chunk, undefined, 'kouider', undefined, true); chunk = ''; }
    chunk = chunk ? `${chunk}\n\n— — —\n\n${part}` : part;
  }
  if (chunk) await queueTelegramMessage(chunk.slice(0, 4000), undefined, 'kouider', undefined, true);
  const { emitProactive } = await import('./mobile-push.js');
  emitProactive(`📋 Le point : ${items.length} info${items.length > 1 ? 's' : ''}`, 'info', text, 'kouider', undefined, true);
  return `${items.length} info(s) envoyée(s)`;
}
