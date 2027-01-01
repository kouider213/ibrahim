import { stripCtx } from './strip-ctx.js';
// QUESTION GARDÉE quand tous les cerveaux gratuits sont saturés (05/11/2026, banc « comme Kouider ») : avant, Dzaryx répondait
// « ⚠️ Service temporairement indisponible. Réessaie dans quelques secondes. » et la question était perdue. Maintenant elle
// est gardée, rejouée toutes les 5 min (6 essais, 6 h max) et la réponse part sur Telegram dès qu'un cerveau revient.
// Jamais rejouée si un outil qui ÉCRIT a déjà tourné à ce tour (pas de résa / mail en double).
import { kvDel, kvGet, kvSet } from './app-store.js';

const KEY = 'brain:retry-queue';
interface Q { sessionId: string; message: string; at: number; tries: number; waitBig?: boolean; photo?: string }
const READ_ONLY = /^(list|get|check|read|search|recall|show|find|fetch|watch|web_search|gold_watch|demain|esprit|travel)/;

async function drop(it: Q): Promise<void> {
  await kvSet(KEY, JSON.stringify((await readQ()).filter(x => !(x.at === it.at && x.sessionId === it.sessionId))));
  if (it.photo) await kvDel(it.photo).catch(() => {});
}
async function readQ(): Promise<Q[]> { try { return JSON.parse((await kvGet(KEY)) ?? '[]') as Q[]; } catch { return []; } }

// ── Questions EN COURS quand le serveur s'arrête (redéploiement) ─────────────────────────────────────────────
const INFLIGHT = new Map<string, { sessionId: string; message: string; at: number }>();
let hooked = false;
export function inflightStart(sessionId: string, message: string): string {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  INFLIGHT.set(id, { sessionId, message: message.slice(0, 2000), at: Date.now() });
  if (!hooked) { hooked = true; void import('../queue/queue.js').then(m => m.shutdownHooks.push(saveInflight)).catch(() => {}); }
  return id;
}
export function inflightEnd(id: string): void { INFLIGHT.delete(id); }
/** Appelé au SIGTERM : chaque question encore sans réponse (et sans outil qui ÉCRIT déjà lancé) → file de rejeu. */
export async function saveInflight(): Promise<void> {
  if (!INFLIGHT.size) return;
  const { redis } = await import('../queue/queue.js');
  const q = (await readQ()).filter(x => Date.now() - x.at < 6 * 3600_000);
  for (const it of INFLIGHT.values()) {
    if (Date.now() - it.at < 1500) continue;   // arrivée pendant l'arrêt : le client renverra
    const hist = await redis.lrange(`action:history:${it.sessionId}`, 0, 30).catch(() => [] as string[]);
    const wrote = hist.some(h => { try { const x = JSON.parse(h) as { toolName: string; success: boolean; timestamp: number }; return x.timestamp >= it.at && x.success && !READ_ONLY.test(x.toolName); } catch { return false; } });
    if (wrote) continue;                          // déjà agi (cash, résa…) : jamais rejoué → pas de doublon
    if (!q.some(x => x.sessionId === it.sessionId && x.message === it.message)) q.push({ sessionId: it.sessionId, message: it.message, at: it.at, tries: 0 });
  }
  await kvSet(KEY, JSON.stringify(q.slice(-10))).catch(() => {});
  console.log(`[brain-retry] arrêt du serveur : ${INFLIGHT.size} question(s) en cours gardée(s) pour après le redémarrage`);
}

/** 20/12 : « fais-moi le point sur le client X » pendant une saturation → sa fiche réelle tout de suite, le conseil viendra après. */
export function clientCite(raw: string): string | null {
  const t = stripCtx(raw); if (t.length > 400 || !/\b(?:point|fiche|r[ée]sum[ée]|historique|infos?|locations?)\b/i.test(t)) return null;
  return /\bclient(?:e)?\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+){0,2})/u.exec(t)?.[1] ?? (/\bclient/i.test(t) ? /\+?\d[\d .]{8,16}\d/.exec(t)?.[0].replace(/[ .]/g, '') ?? null : null);
}
async function enAttendant(sessionId: string, message: string): Promise<string> {
  const who = /houari|karim|assoc/i.test(sessionId) ? null : clientCite(message); if (!who) return '';
  const { memoireClientTool } = await import('./client-memory.js');
  const f = await Promise.race([memoireClientTool({ action: 'fiche', client: who, messages: 5 }), new Promise<string>(r => setTimeout(r, 12_000, ''))]).catch(() => '');
  return f && !/^(?:❌|Je n'ai aucune trace)/.test(f) ? `\n\nEn attendant, voici ce que j'ai de sûr :\n${f.replace(/\n*\[Si tu conseilles[\s\S]*$/, '').slice(0, 2800)}` : '';
}

type Act = { toolName: string; success: boolean; timestamp: number; result?: string };
/** 27/12 : « J'ai quand même fait : morning_routine » → le vrai résultat de l'action, sans nom technique. */
export function doneText(acts: Array<{ toolName: string; result?: string }>): string {
  const lines = [...new Set(acts.slice().reverse().map(a => {
    const r = (a.result ?? '').replace(/\[[^\]]*\]?/g, '').split('\n').map(l => l.trim()).filter(Boolean)[0] ?? '';
    return r.length > 6 && !/^[{["]/.test(r) ? r.slice(0, 180) : '';
  }).filter(Boolean))];
  return lines.length ? `${lines.join('\n')}\n\nC'est fait. Si tu voulais autre chose avec, redis-le-moi : je suis débordé, je préfère ne rien inventer.`
    : 'J\'ai fait ce que tu m\'as demandé, mais je suis débordé et je n\'ai pas le détail sous la main. Regarde dans l\'app, ou redemande-moi dans quelques minutes.';
}

/** Appelé quand plus aucun cerveau ne répond. Renvoie le texte à donner à Kouider tout de suite. */
export async function keepForLater(sessionId: string, message: string, since: number): Promise<string> {
  const { redis } = await import('../queue/queue.js');
  const hist = await redis.lrange(`action:history:${sessionId}`, 0, 30).catch(() => [] as string[]);
  const wrote = hist.map(h => { try { return JSON.parse(h) as Act; } catch { return null; } })
    .filter((x): x is Act => !!x && x.timestamp >= since && x.success && !READ_ONLY.test(x.toolName));
  if (wrote.length) {
    return doneText(wrote);
  }
  const q = (await readQ()).filter(x => Date.now() - x.at < 6 * 3600_000);
  if (!q.some(x => x.sessionId === sessionId && x.message === message.slice(0, 2000))) q.push({ sessionId, message: message.slice(0, 2000), at: Date.now(), tries: 0 });   // rejouée par le job : on garde son compteur d'essais
  await kvSet(KEY, JSON.stringify(q.slice(-10)));
  return '⏳ J\'ai bien ta question, mais il me faut quelques minutes : je suis débordé. Je te réponds ici sur Telegram tout seul, pas besoin de la renvoyer.' + await enAttendant(sessionId, message);
}

/** 07/11 (Kouider « oui ») : question IMPORTANTE, gros Gemini épuisés ET plus de place Claude → on ne laisse pas les petits
 *  cerveaux inventer. Gardée jusqu'au retour d'un gros Gemini (quota remis vers 9h), 18 h max, puis réponse sur Telegram. */
export async function keepImportant(sessionId: string, message: string, since: number): Promise<string> {
  const { redis } = await import('../queue/queue.js');
  const hist = await redis.lrange(`action:history:${sessionId}`, 0, 30).catch(() => [] as string[]);
  const wrote = hist.some(h => { try { const x = JSON.parse(h) as { toolName: string; success: boolean; timestamp: number }; return x.timestamp >= since && x.success && !READ_ONLY.test(x.toolName); } catch { return false; } });
  if (wrote) return keepForLater(sessionId, message, since);
  const q = (await readQ()).filter(x => Date.now() - x.at < (x.waitBig ? 18 : 6) * 3600_000);
  const msg = message.slice(0, 2000);
  if (!q.some(x => x.sessionId === sessionId && x.message === msg)) q.push({ sessionId, message: msg, at: Date.now(), tries: 0, waitBig: true });
  await kvSet(KEY, JSON.stringify(q.slice(-10)));
  console.warn(`[brain-retry] question importante gardée : gros Gemini épuisés + plus de place Claude → pas de réponse devinée session=${sessionId}`);
  return '⏳ Celle-là est importante, je ne veux pas te répondre au hasard. Je la garde et je te réponds ici sur Telegram dès que je peux bien réfléchir. Pas besoin de la renvoyer.' + await enAttendant(sessionId, message);
}

/** 01/01 : photo reçue pendant que tous les cerveaux qui voient sont saturés → gardée 6 h avec l'image, rejouée par le job. */
export async function keepPhoto(sessionId: string, message: string, base64: string, mime: string): Promise<string> {
  const q = (await readQ()).filter(x => Date.now() - x.at < (x.waitBig ? 18 : 6) * 3600_000);
  const msg = message.slice(0, 6000);   // la consigne photo fait déjà ~1 700 caractères, ses mots sont à la fin
  if (!q.some(x => x.photo && x.sessionId === sessionId && x.message === msg && x.tries > 0)) {   // rejeu en cours : on garde son compteur
    const at = Date.now(), photo = `brain:retry-photo:${at}`;
    await kvSet(photo, JSON.stringify({ base64, mime }), 6 * 3600);
    q.push({ sessionId, message: msg, at, tries: 0, photo });
    await kvSet(KEY, JSON.stringify(q.slice(-10)));
  }
  return '⏳ J\'ai bien ta photo, mais je n\'arrive pas à l\'ouvrir tout de suite. Je réessaie tout seul et je te réponds ici sur Telegram, pas besoin de la renvoyer.';
}

/** Job toutes les 5 min : rejoue la plus ancienne question gardée. */
export async function jobBrainRetry(): Promise<string> {
  const q = (await readQ()).filter(x => Date.now() - x.at < (x.waitBig ? 18 : 6) * 3600_000 && x.tries < 6);
  if (!q.length) { await kvSet(KEY, '[]').catch(() => {}); return 'rien'; }
  const item = q[0]!;
  // question importante : rejouée seulement quand un gros Gemini est revenu (sinon les petits cerveaux réinventeraient)
  if (item.waitBig && !(await import('./agentic-fallback.js')).bigGeminiAvailable()) { await kvSet(KEY, JSON.stringify(q)); return 'attend un gros Gemini'; }
  item.tries++;
  await kvSet(KEY, JSON.stringify(q));
  const { processWithOrchestration } = await import('../orchestrator/orchestrator-engine.js');
  const img = item.photo ? await kvGet(item.photo).then(v => v ? JSON.parse(v) as { base64: string; mime: string } : null).catch(() => null) : null;
  if (item.photo && !img) { await drop(item); return 'photo expirée'; }
  const r = await processWithOrchestration(item.message, item.sessionId, true, img?.base64, img?.mime).catch(() => null);
  const text = String(r?.text ?? '');
  if (!text || /^⏳ (?:J'ai bien ta (?:question|photo)|Celle-là est importante)|cerveaux gratuits sont saturés|Service temporairement indisponible/.test(text)) return `toujours saturé (essai ${item.tries})`;
  await drop(item);
  const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
  const hh = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(new Date(item.at));
  const said = stripCtx(item.message).replace(/^Voici une photo\.?$/, '').slice(0, 140);
  await queueTelegramMessage(`↩️ Ta ${item.photo ? 'photo' : 'question'} de ${hh}${said ? ` : « ${said} »` : ''}\n\n${text}`, undefined, 'kouider', undefined, true);
  return 'répondu';
}
