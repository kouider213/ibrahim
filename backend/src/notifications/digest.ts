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
const DIGEST: RegExp[] = [];

export type Route = 'drop' | 'digest' | 'morning' | 'now';

export function routeOf(text: string): Route {
  const t = text.trim();
  if (DROP.some(r => r.test(t))) return 'drop';
  if (DIGEST.some(r => r.test(t))) return 'digest';
  if (inMorningWindow() && MORNING.some(r => r.test(t))) return 'morning';
  return 'now';
}

// 01/12 (Kouider : « oui » à un seul message du matin) : ~9 messages avant 8h (briefing 6h30, auto-test 6h45, démarchage 6h55,
// BI 7h00, saisons, pistes…). Entre 5h30 et 7h30 ces infos SECONDAIRES sont gardées puis envoyées en UN message à 7h30
// (retour de la salle). Jamais gardés : clients, alertes, appels, questions à boutons (1. … 2. …), Liberté.
const MORNING: RegExp[] = [
  /^☀️/, /^📊 (\*)?Business Intelligence/, /^📤 Démarchage du jour/, /^🩺 (Auto-test|Bilan santé de Dzaryx)/,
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
/** 7h30 : le message du matin (briefing en premier). */
export async function jobMorningBundle(): Promise<string> {
  const items = JSON.parse((await kvGet(MORNING_KEY).catch(() => null)) ?? '[]') as Item[];
  if (!items.length) return 'rien à envoyer';
  await kvSet(MORNING_KEY, '[]', 60);
  items.sort((a, b) => (/^☀️/.test(b.text) ? 1 : 0) - (/^☀️/.test(a.text) ? 1 : 0) || a.at - b.at);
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
  return `${items.length} info(s) envoyée(s)`;
}

interface Item { at: number; text: string }

/** Range un message secondaire pour le prochain résumé (doublons app + Telegram fusionnés sur la 1re ligne). */
export async function addToDigest(text: string): Promise<void> {
  const items = JSON.parse((await kvGet(DIGEST_KEY).catch(() => null)) ?? '[]') as Item[];
  const head = text.trim().split('\n')[0]!.slice(0, 80);
  if (items.some(i => i.text.trim().split('\n')[0]!.slice(0, 80) === head)) return;
  items.push({ at: Date.now(), text: text.trim().slice(0, 1500) });
  await kvSet(DIGEST_KEY, JSON.stringify(items.slice(-MAX_ITEMS)), 2 * 86_400);
}

/** 12h30 / 19h : un seul message avec tout ce qui a été rangé. */
export async function jobDigest(): Promise<string> {
  // message du matin resté en attente (serveur redémarré pile à 7h30) → envoyé maintenant plutôt que perdu
  if (!inMorningWindow()) await jobMorningBundle().catch(() => '');
  const items = JSON.parse((await kvGet(DIGEST_KEY).catch(() => null)) ?? '[]') as Item[];
  if (!items.length) return 'rien à envoyer';
  await kvSet(DIGEST_KEY, '[]', 60);
  const text = `📋 Le point (${items.length} info${items.length > 1 ? 's' : ''} rangée${items.length > 1 ? 's' : ''} pour ne pas te déranger)\n\n` +
    items.map(i => i.text).join('\n\n— — —\n\n');
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  await queueTelegramMessage(text.slice(0, 3900), undefined, 'kouider', undefined, true);
  const { emitProactive } = await import('./mobile-push.js');
  emitProactive(`📋 Le point : ${items.length} info${items.length > 1 ? 's' : ''}`, 'info', text, 'kouider', undefined, true);
  return `${items.length} info(s) envoyée(s)`;
}
