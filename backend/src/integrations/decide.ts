/**
 * 30/12/2026 : Gemini Decision 2 (gratuit, 200/min et 10 000/jour par projet ; les gros Gemini gratuits s'arrêtent à 20/jour).
 * Il n'écrit rien : il trie et vérifie. Trois usages, tous mesurés avant d'être branchés :
 *  - warmTools : le bon outil parmi ~320 (69 phrases jamais vues : 66 dans ses 4 premiers choix, contre 44 avec la seule table tool-intents) ;
 *  - inventedAction : « c'est noté » alors qu'aucun outil n'a tourné (06/12, un repas jamais compté passait les filtres) ;
 *  - warmHot : client en panne, accidenté, seul au rendez-vous ou furieux, en français, arabe, darija ou anglais.
 * Règle : il AJOUTE au tri du code, il n'enlève rien. Pas de réponse à temps = tout marche comme avant.
 */
import { backgroundJob } from './bg-context.js';
import { noteHot } from './client-signals.js';

type Question = { type: 'noul'; instructions: string } | { type: 'choice'; instructions: string; criteria: Record<string, string> };
type Answer = { noul?: number; choice?: string; probabilities?: Record<string, number> };
interface Tool { name: string; description?: string }

const URL_ = 'https://generativelanguage.googleapis.com/v1beta/decisions';
const keys = (): string[] => process.env['DECIDE_OFF'] === '1' ? [] : [...new Set([process.env['GEMINI_API_KEY'], ...(process.env['GEMINI_API_KEYS'] ?? '').split(',')].map(k => k?.trim()).filter((k): k is string => !!k))];
const rest = new Map<string, number>();   // clé → pas avant (quota par minute)
let turn = 0;

function count(kind: string): void {
  if (process.env['NODE_ENV'] === 'test') return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
  void import('../queue/queue.js').then(m => m.redis.incr(`decide:${day}:${kind}`)).catch(() => {});
}

/** null = pas de réponse à temps (clé absente, quota, panne) : l'appelant garde son tri habituel. */
export async function decide(input: string, questions: Record<string, Question>, ms: number): Promise<Record<string, Answer> | null> {
  const until = Date.now() + ms, all = keys();
  for (let i = 0; i < all.length; i++) {
    const k = all[turn++ % all.length]!, left = until - Date.now();
    if ((rest.get(k) ?? 0) > Date.now()) continue;
    if (left < 150) break;
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k },
        body: JSON.stringify({ model: 'gemini-decision-2', input, questions }).replace(/(?<!\\)\\ud[89a-f][0-9a-f]{2}/gi, ''), signal: AbortSignal.timeout(left) });
      if (r.ok) return ((await r.json()) as { answers?: Record<string, Answer> }).answers ?? null;
      if (r.status === 429) { rest.set(k, Date.now() + 30_000); continue; }
      if (r.status === 401 || r.status === 403) { rest.set(k, Date.now() + 3_600_000); continue; }
      console.warn(`[decide] ${r.status} ${(await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}`);
      if (r.status < 500) return null;   // texte refusé par le filtre de Google, demande invalide : une autre clé ne changerait rien
    } catch { break; }   // délai dépassé ou réseau coupé
  }
  count('sans-reponse');
  return null;
}

// ── 1. Le bon outil ─────────────────────────────────────────────────────────
const picks = new Map<string, string[]>();
const short = (d = '') => d.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const ASK = "Message de Kouider (français avec fautes, argot, parfois darija) à son assistant personnel, qui gère sa vie et son agence de location de voitures FIK à Oran. Quel outil faut-il utiliser ?";
const pickKey = (text: string) => text.slice(-1200);

/** Outils choisis pour ce texte, du plus probable au moins probable ([] si pas demandé ou pas de réponse). */
export const chosenTools = (text: string): string[] => picks.get(pickKey(text)) ?? [];

/** À attendre avant pickFallbackTools : 0,5 s en général, 1,5 s au plus. Les tâches de fond n'y passent pas. */
export async function warmTools(text: string, tools: Tool[]): Promise<void> {
  const key = pickKey(text);
  if (!key.trim() || tools.length < 60 || picks.has(key) || backgroundJob()) return;
  const parts = Math.ceil(tools.length / 170), q: Record<string, Question> = {};   // 255 choix au plus par question
  for (let p = 0; p < parts; p++) q[`h${p}`] = { type: 'choice', instructions: ASK, criteria: Object.fromEntries(tools.filter((_, i) => i % parts === p).map(t => [t.name, short(t.description)])) };
  const a = await decide(key, q, 1_500);
  if (!a) return;
  const best = Object.values(a).flatMap(x => Object.entries(x.probabilities ?? {})).filter(([, v]) => v >= 0.01).sort((x, y) => y[1] - x[1]).slice(0, 6).map(x => x[0]);
  picks.set(key, best);
  if (picks.size > 200) picks.delete(picks.keys().next().value as string);
  count('outils');
}

// ── 2. « C'est noté » sans avoir rien fait ──────────────────────────────────
const CLAIM = /not[ée]|enregistr|ajout|programm|envoy|supprim|annul|enlev|retir|d[ée]plac|d[ée]cal|modifi|corrig|activ|cr[ée][ée]|mis à jour|c.est (?:fait|bon|parti)|je m.en occupe/i;
/** Vrai seulement si AUCUN outil ni action du code n'a réussi à ce tour et que la réponse prétend avoir agi. */
export async function inventedAction(user: string, reply: string, done: Array<{ success: boolean }>): Promise<boolean> {
  if (done.some(t => t.success) || !CLAIM.test(reply)) return false;
  let own = user, prev = ''; while (own !== prev) { prev = own; own = own.replace(/\[[^\[\]]*\]/g, ' '); }   // ses mots, sans les blocs du système
  const a = await decide(`Message : ${own.trim().slice(-600)}\nOutils exécutés : aucun\nRéponse : ${reply.slice(0, 900)}`, {
    claim: { type: 'noul', instructions: "L'assistant affirme-t-il avoir lui-même exécuté à l'instant une action demandée (noté, enregistré, ajouté, déplacé, supprimé, envoyé, programmé, activé) ?" },
    lie: { type: 'noul', instructions: "L'assistant affirme-t-il avoir fait une action (noté, envoyé, ajouté, supprimé, programmé) alors que la liste des outils exécutés est vide, en échec (❌), ou ne contient aucun outil capable de cette action ?" },
  }, 2_000);
  const yes = (a?.['lie']?.noul ?? 0) >= 0.9 && (a?.['claim']?.noul ?? 0) >= 0.8;
  if (yes) { count('invention'); console.warn(`[decide] action inventée : « ${reply.slice(0, 80).replace(/\n/g, ' ')} »`); }
  return yes;
}
export const NOT_DONE = "⚠️ Je n'ai rien enregistré à ce tour. Si tu voulais que je le fasse, redis-le-moi en une phrase.";

// ── 3. Client en détresse ───────────────────────────────────────────────────
const seen = new Set<string>();
const HOT = "Message d'un client à une agence de location de voitures (français, arabe, darija ou autre). Le client a-t-il EN CE MOMENT un vrai problème grave qui demande qu'un humain l'appelle tout de suite : panne, accident, blessé, bloqué sur la route, personne au rendez-vous, police, vol, ou client très en colère ? Une simple question, une demande de réservation ou un paiement ne compte pas.";
/** À attendre avant isDelicate(texte) : si le client est en détresse, isDelicate répond ensuite oui pour ces textes. */
export async function warmHot(...texts: string[]): Promise<void> {
  const list = [...new Set(texts.map(t => t.trim()))].filter(t => t.replace(/\[[^\]]*\]/g, '').trim().length >= 8 && !seen.has(t));
  await Promise.all(list.map(async t => {
    const a = await decide(t.slice(-700), { hot: { type: 'noul', instructions: HOT } }, 4_000);
    if (!a) return;
    seen.add(t); if (seen.size > 500) seen.delete(seen.values().next().value as string);
    if ((a['hot']?.noul ?? 0) >= 0.85) { noteHot(t); count('client-urgent'); console.warn('[decide] client en détresse détecté'); }
  }));
}
