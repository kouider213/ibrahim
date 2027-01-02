/**
 * Agentic Fallback — boucle outils complète sur providers GRATUITS.
 * Utilisé quand Claude est mort (crédits épuisés, 401/429, panne) pour que
 * Dzaryx garde TOUTE sa puissance : mêmes outils, mêmes données Supabase.
 *
 * Providers (API compatible OpenAI chat/completions + tool calling) :
 *   1. Gemini via endpoint OpenAI-compat (free tier) — plusieurs modèles, car un
 *      modèle seul est souvent en 503 (surcharge) ou 429 (quota du jour)
 *   2. Groq openai/gpt-oss-120b (free tier, 8 000 tokens/min → prompt court,
 *      peu d'outils, historique tronqué)
 *   3. NVIDIA, Mistral, Cerebras, OpenRouter (free tier, 27-29/10/2026) — modèle choisi tout seul dans leur liste
 *      (les noms changent tous les mois), sautés 15 min sur quota/panne
 *   4. OpenAI gpt-4o (payant — dernier recours si crédits restants)
 */
import { intentTools } from './tool-intents.js';
import { chosenTools, warmTools } from './decide.js';
import { ruleText } from './rental-rules.js';
import { backgroundJob } from './bg-context.js';
import { cleanModelText } from '../utils/clean-text.js';
import axios from 'axios';
import './json-safe.js';   // emoji coupé réparé avant chaque envoi
import type Anthropic from '@anthropic-ai/sdk';
import { Dzaryx } from '../config/constants.js';
import { Dzaryx_TOOLS } from './tools.js';
import { executeTool } from './tool-executor.js';
import type { Message, ToolExecution, ToolStartCallback, ToolDoneCallback } from './claude-api.js';
import { groqSystemPrompt } from './compact-prompt.js';
import { freeModeOn } from './anthropic-compat.js';

const GROQ_KEY   = process.env['GROQ_API_KEY'];
const GEMINI_KEY = process.env['GEMINI_API_KEY'];
// 29/10 : quota Gemini gratuit = par projet Google → GEMINI_API_KEYS (clés séparées par des virgules, autres projets
// AI Studio, sans carte) multiplie le quota des gros modèles. Le quota du jour était vide dès 8 h avec une seule clé.
const GEMINI_KEYS = [...new Set([GEMINI_KEY, ...(process.env['GEMINI_API_KEYS'] ?? '').split(',')].map(k => k?.trim()).filter((k): k is string => !!k))];
const OPENAI_KEY = process.env['OPENAI_API_KEY'];
const CEREBRAS_KEY   = process.env['CEREBRAS_API_KEY'];
const NVIDIA_KEY     = process.env['NVIDIA_API_KEY'];
const OPENROUTER_KEY = process.env['OPENROUTER_API_KEY'];
const MISTRAL_KEY    = process.env['MISTRAL_API_KEY'];

const MAX_TOOL_ROUNDS = 10;   // 29/10 : 6 → 10, les cerveaux gratuits enchaînent autant d'outils que Claude

interface OAIToolCall {
  id:       string;
  type:     'function';
  function: { name: string; arguments: string };
}

type OAIPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

interface OAIMessage {
  role:          'system' | 'user' | 'assistant' | 'tool';
  content:       string | OAIPart[] | null;
  tool_calls?:   OAIToolCall[];
  tool_call_id?: string;
}

interface FallbackEndpoint {
  key:     'groq' | 'gemini' | 'openai' | 'cerebras' | 'nvidia' | 'openrouter' | 'mistral';
  name:    string;
  url:     string;
  model:   string;
  apiKey:  string;
  /** Identifiant de quota (modèle, + n° de clé Gemini) */
  qid?:    string;
  /** Petit quota (Groq) : prompt court, peu d'outils, historique et résultats tronqués */
  compact?: boolean;
  /** Voit les images (image_url) */
  vision?: boolean;
  /** Contexte plus petit : moins d'outils, descriptions courtes */
  toolMax?: number;
  descMax?: number;
}

const GEMINI_URL    = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
// 20/12 (veille hebdo) : gemini-helium (sorti le 18/12, gratuit) en 1er et gemini-3.8-flash ajouté = 2 quotas gratuits de plus par clé.
// gemini-3.5-flash retiré : Google l'envoie désormais sur 3.6-flash (déjà dans la liste). Testés le même jour : neon et carbon = pas d'offre
// gratuite, hydrogen figé (40 s).
// gemini-flash-latest en dernier : le 23/10 il restait figé sans répondre (30 s+) pendant que les « lite » répondaient
const GEMINI_MODELS = ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];

// Modèle à quota épuisé (429), surchargé (503) ou figé → sauté 15 min au lieu d'être réessayé à chaque message
const quotaUntil = new Map<string, number>();
export function markQuotaExhausted(model: string, ms = 15 * 60_000): void { quotaUntil.set(model, Date.now() + ms); persistQuota(); }
// 10/11 : cette liste ne vivait qu'en mémoire → remise à zéro à chaque redéploiement Railway (10 le 09/11 au soir) et
// les messages suivants refaisaient le tour de tous les Gemini déjà épuisés avant de répondre. Gardée dans app_kv.
const QUOTA_KV = 'brain:quota_until';
let quotaSaveT: ReturnType<typeof setTimeout> | null = null;
function persistQuota(): void {
  if (quotaSaveT) return;
  quotaSaveT = setTimeout(() => {
    quotaSaveT = null;
    const now = Date.now();
    const o = Object.fromEntries([...quotaUntil].filter(([, t]) => t > now));
    import('./app-store.js').then(m => m.kvSet(QUOTA_KV, JSON.stringify(o), 26 * 3600)).catch(() => {});
  }, 2000);
  quotaSaveT.unref?.();
}
import('./app-store.js').then(m => m.kvGet(QUOTA_KV)).then(v => {
  const now = Date.now();
  for (const [k, t] of Object.entries(JSON.parse(v ?? '{}') as Record<string, unknown>)) {
    if (typeof t === 'number' && t > now && t > (quotaUntil.get(k) ?? 0)) quotaUntil.set(k, t);
  }
}).catch(() => {});
/** Panne qui dure = modèle mis en pause. 20/12 : NVIDIA annonce la sienne en 400 (« DEGRADED function cannot be invoked »), jamais mis en pause
 *  avant → réessayé à chaque message, et les essais gratuits du jour d'OpenRouter (même modèle derrière) vidés dès 7 h 33. Un 400 normal reste réessayé. */
export const isOutage = (status: number, detail = '') => [429, 503, 404, 410].includes(status) || (status === 400 && /DEGRADED function/i.test(detail));
// 21/12 : NVIDIA en panne depuis la veille était réessayé toutes les 15-20 min, et « figé » coûtait jusqu'à 60 s à chaque fois (28 essais perdus en
// une matinée). Échecs qui se suivent → pause doublée : 15, 30, 60 min… (4 h max si la panne est annoncée, 1 h si juste figé). Une réponse remet à zéro.
// Gemini n'est pas concerné : ses « saturé » durent quelques minutes.
const strikes = new Map<string, { n: number; at: number }>();
export function outagePause(qid: string, announced: boolean, now = Date.now()): number {
  if (!qid.includes(':')) return 15 * 60_000;
  const s = strikes.get(qid);
  const n = s && now - s.at < 60_000 ? s.n : s && now - s.at < 8 * 3600_000 ? s.n + 1 : 1;   // échecs de la même minute (appels en parallèle) = un seul
  strikes.set(qid, { n, at: now });
  return Math.min(15 * 60_000 * 2 ** (n - 1), (announced ? 4 : 1) * 3600_000);
}
export function markSuccess(qid: string): void { strikes.delete(qid); }
/** Modèle absent du compte (404) ou retiré (410) : sauté 24 h au lieu de coûter un appel à chaque message (Kimi, 29/10). */
// 29/10 : quota gratuit Gemini = 20 requêtes/jour/modèle, Google dit quand il revient (« Please retry in 20h3m43s »).
// Avant : sauté 15 min puis réessayé à chaque message toute la journée (une requête perdue par message).
export function markFailure(qid: string, status?: number, detail?: string): void {
  if (status === 404 || status === 410) return markQuotaExhausted(qid, 24 * 3600_000);
  const m = detail?.match(/retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i);
  const ms = m ? ((+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0))) * 1000 : 0;
  if (status === 429 && /PerDay/i.test(detail ?? '')) return markQuotaExhausted(qid, Math.min(Math.max(ms, 3600_000), 24 * 3600_000));
  // 13/11 : OpenRouter dit « free-models-per-day » (sans délai) → réessayé toutes les 15 min pour un 429 sûr ; revient à 00:00 UTC
  if (status === 429 && /per-day/i.test(detail ?? '')) {
    const midnight = new Date(); midnight.setUTCHours(24, 1, 0, 0);
    return markQuotaExhausted(qid, Math.max(midnight.getTime() - Date.now(), 15 * 60_000));
  }
  markQuotaExhausted(qid, Math.min(Math.max(ms, status === 429 ? 15 * 60_000 : outagePause(qid, status === 400)), 24 * 3600_000));
}
/** Gemini : « minimal » = rapide, mais gemini-flash-latest et 3.8-flash le refusent (400 « Thinking level MINIMAL is not supported »). */
const NO_MINIMAL = /^gemini-(flash-latest|3\.8-flash)$/;
export const geminiEffort = (model: string, deep: boolean) => deep ? 'medium' : NO_MINIMAL.test(model) ? 'low' : 'minimal';
const usable = (model: string) => (quotaUntil.get(model) ?? 0) < Date.now();
/** Un « gros » Gemini (pas lite) est encore disponible. false = il ne reste que les petits cerveaux gratuits (05/11). */
export function bigGeminiAvailable(): boolean {
  return GEMINI_KEYS.length > 0 && GEMINI_MODELS.some(m => !/lite/.test(m) && GEMINI_KEYS.some((_, k) => usable(k ? `${m}#${k}` : m)));
}

// ── Fournisseurs gratuits ajoutés le 27/10 : le modèle est pris dans leur liste du moment (préférences dans l'ordre),
// relue toutes les 6 h ; avant la 1re lecture, la 1re préférence connue sert par défaut.
interface FreeProvider { key: 'cerebras' | 'nvidia' | 'openrouter' | 'mistral'; name: string; apiKey?: string; base: string; prefs: RegExp[]; fallback: string; toolMax: number; descMax: number }
const FREE_PROVIDERS: FreeProvider[] = [
  // 29/10 : sur le compte de Kouider seul nemotron-3-ultra répond (Kimi/Mistral = 404, GLM/DeepSeek figés)
  { key: 'nvidia',     name: 'NVIDIA',     apiKey: NVIDIA_KEY,     base: 'https://integrate.api.nvidia.com/v1',
    // 20/12 : Ultra en panne (DEGRADED) et GLM 5.3 figé (50 s) = plus aucun NVIDIA. Essais réels : Super VL 20/21 en 1 à 11 s (1 calcul d'argent faux
    // → les questions importantes attendent toujours un gros cerveau), Qwen 4 en réserve ; Kimi K3.1, GLM 5.3, Step 5, MiniMax figés.
    prefs: [/^nvidia\/nemotron-3-ultra/, /^nvidia\/nemotron-3\.5-super-vl/, /^qwen\/qwen4-35b/], fallback: 'nvidia/nemotron-3-ultra-550b-a55b', toolMax: 60, descMax: 500 },
  { key: 'mistral',    name: 'Mistral',    apiKey: MISTRAL_KEY,    base: 'https://api.mistral.ai/v1',
    prefs: [/^mistral-large-latest$/, /^mistral-medium-latest$/, /^magistral-medium-latest$/], fallback: 'mistral-large-latest', toolMax: 80, descMax: 600 },
  { key: 'cerebras',   name: 'Cerebras',   apiKey: CEREBRAS_KEY,   base: 'https://api.cerebras.ai/v1',
    prefs: [/gpt-oss-120b/, /qwen-3-235b.*instruct/, /glm/, /llama-3\.3-70b/], fallback: 'gpt-oss-120b', toolMax: 40, descMax: 400 },
  { key: 'openrouter', name: 'OpenRouter', apiKey: OPENROUTER_KEY, base: 'https://openrouter.ai/api/v1',
    // 29/10 : super-vl = rapide (4 s) et voit les photos → 2e modèle, passe devant quand il y a une image
    prefs: [/^nvidia\/nemotron-3-ultra/, /^nvidia\/nemotron-3\.5-super-vl/, /^deepseek\//, /^qwen\/qwen3/, /^thinkingmachines\/inkling:/, /^google\/gemma-4-31b/], fallback: 'nvidia/nemotron-3-ultra-550b-a55b:free', toolMax: 60, descMax: 500 },
];
const freeModels = new Map<string, string[]>();   // fournisseur → 2 meilleurs modèles du moment

/** Les 2 meilleurs modèles d'un fournisseur parmi ceux que son compte propose, dans l'ordre des préférences. */
export function pickModels(key: string, ids: string[]): string[] {
  const picked = (FREE_PROVIDERS.find(p => p.key === key)?.prefs ?? []).map(re => ids.find(id => re.test(id))).filter((id): id is string => !!id);
  return [...new Set(picked)].slice(0, 2);
}
// 20/12 : Qwen 3.8 = un 2e quota gratuit chez Groq, 0,2 à 0,5 s
const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];

async function refreshFreeModels(): Promise<void> {
  for (const p of FREE_PROVIDERS) {
    if (!p.apiKey) continue;
    try {
      const { data } = await axios.get(`${p.base}/models`, { headers: { Authorization: `Bearer ${p.apiKey}` }, timeout: 15_000 });
      let rows = (data?.data ?? []) as Array<{ id: string; supported_parameters?: string[] }>;
      // OpenRouter : seulement les modèles gratuits qui savent appeler des outils
      if (p.key === 'openrouter') rows = rows.filter(m => m.id.endsWith(':free') && (m.supported_parameters ?? []).includes('tools'));
      const ids = rows.map(m => m.id);
      const picked = pickModels(p.key, ids);
      if (picked.length) freeModels.set(p.key, picked);
      console.log(`[agentic-fallback] ${p.name} : ${freeModels.get(p.key)?.join(', ') ?? 'aucun modèle reconnu'}`);
    } catch (e) {
      console.warn(`[agentic-fallback] ${p.name} liste des modèles :`, e instanceof Error ? e.message : e);
    }
  }
}
if (FREE_PROVIDERS.some(p => p.apiKey)) {
  void refreshFreeModels();
  setInterval(() => void refreshFreeModels(), 6 * 3600_000).unref();
}

/** 17/12 (« oui je suis réveillé » : 70 s) : quand le 1er Gemini traîne, le relais lançait le MÊME modèle figé avec une autre clé.
 *  → le 2e de la liste est le premier AUTRE modèle ; le reste garde l'ordre de puissance. */
export function relayOrder<E extends { model: string }>(eps: E[]): E[] {
  const other = eps.findIndex(e => e.model !== eps[0]?.model);
  return other > 1 ? [eps[0]!, eps[other]!, ...eps.filter((_, i) => i !== 0 && i !== other)] : eps;
}

export function fallbackEndpoints(): FallbackEndpoint[] {
  const list: FallbackEndpoint[] = [];
  // Classés par PUISSANCE, pas par fournisseur (29/10) : Gemini « lite » inventait des voitures et sautait les outils
  // finances quand les gros Gemini avaient épuisé leur quota du jour → Nemotron Ultra (NVIDIA/OpenRouter) passe avant.
  const gemini = (lite: boolean) => {
    const eps: FallbackEndpoint[] = [];
    for (const model of GEMINI_MODELS) if (/lite/.test(model) === lite) GEMINI_KEYS.forEach((apiKey, k) => {
      const qid = k ? `${model}#${k}` : model;
      if (usable(qid)) eps.push({ key: 'gemini', name: `Gemini ${model}${k ? ` (clé ${k + 1})` : ''}`, url: GEMINI_URL, model, qid, apiKey, vision: true });
    });
    list.push(...relayOrder(eps));
  };
  // 07/11 : tâche automatique → gros Gemini en DERNIER (son quota de 20/jour/modèle est gardé pour les messages de Kouider)
  const bgJob = backgroundJob();
  if (!bgJob) gemini(false);
  for (const p of FREE_PROVIDERS) {
    if (!p.apiKey) continue;
    for (const model of freeModels.get(p.key) ?? [p.fallback]) if (usable(`${p.key}:${model}`)) {
      list.push({ key: p.key, name: `${p.name} ${model}`, url: `${p.base}/chat/completions`, model, qid: `${p.key}:${model}`, apiKey: p.apiKey, toolMax: p.toolMax, descMax: p.descMax, vision: /-vl\b|vision|omni/.test(model) });
    }
  }
  gemini(true);
  if (bgJob) gemini(false);
  if (GROQ_KEY) for (const model of GROQ_MODELS) list.push({ key: 'groq', name: `Groq ${model}`, url: 'https://api.groq.com/openai/v1/chat/completions', model, apiKey: GROQ_KEY, compact: true });
  // OpenAI = payant → jamais en mode gratuit (Dzaryx à 0 €, 29/10)
  if (OPENAI_KEY && !freeModeOn()) list.push({ key: 'openai', name: 'OpenAI GPT-4o',     url: 'https://api.openai.com/v1/chat/completions',     model: 'gpt-4o',              apiKey: OPENAI_KEY, vision: true });
  return list;
}

/** Photo jointe : les cerveaux qui voient passent devant (Gemini à quota épuisé → super-vl plutôt qu'un modèle aveugle). */
/**
 * Gemini 3 refuse (400 « Function call is missing a thought_signature ») un historique où un appel d'outil n'a pas sa
 * signature — c'est le cas quand le tour précédent a été servi par un AUTRE cerveau (Nemotron, Groq…). Google prévoit
 * la valeur « skip_thought_signature_validator » pour ces appels venus d'ailleurs (31/10 : mentor business planté).
 */
export const GEMINI_SKIP_SIGNATURE = { google: { thought_signature: 'skip_thought_signature_validator' } };
export function withGeminiSignatures<M extends { tool_calls?: Array<Record<string, unknown>> }>(msgs: M[]): M[] {
  return msgs.map(m => (m.tool_calls?.length
    ? { ...m, tool_calls: m.tool_calls.map(c => (c['extra_content'] ? c : { ...c, extra_content: GEMINI_SKIP_SIGNATURE })) }
    : m));
}

export function visionFirst<E extends { vision?: boolean }>(eps: E[], hasImage: boolean): E[] {
  return hasImage ? [...eps.filter(e => e.vision), ...eps.filter(e => !e.vision)] : eps;
}

/**
 * Course relais (29/10) : le 1er cerveau part ; s'il n'a pas répondu après `delay` ms (ou plante), le suivant part
 * en parallèle (2 à la fois max). Le 1er qui répond gagne, les autres sont annulés. `next` = nb de cerveaux lancés.
 */
export function hedgedRace<E, T>(eps: E[], run: (ep: E, signal: AbortSignal) => Promise<T>, delay: (ep: E) => number, max = 2):
  Promise<{ value: T; ep: E; next: number } | { error: unknown; next: number }> {
  const ctrl = new AbortController();
  return new Promise(resolve => {
    let i = 0, pending = 0, done = false, lastErr: unknown = null;
    const finish = (r: { value: T; ep: E; next: number } | { error: unknown; next: number }) => { if (!done) { done = true; ctrl.abort(); resolve(r); } };
    const launch = (): void => {
      if (done) return;
      if (i >= eps.length) { if (pending === 0) finish({ error: lastErr ?? new Error('aucun cerveau gratuit disponible'), next: i }); return; }
      const ep = eps[i++];
      pending++;
      let moved = false;
      const next = () => { if (!moved) { moved = true; launch(); } };
      const timer = setTimeout(() => { if (pending < max) next(); }, delay(ep));
      run(ep, ctrl.signal).then(
        value => { pending--; clearTimeout(timer); finish({ value, ep, next: i }); },
        err   => { pending--; clearTimeout(timer); lastErr = err; if (!moved) next(); else if (pending === 0 || max > 2) launch(); },   // max > 2 (client qui attend) : un cerveau tombé est remplacé tout de suite
      );
    };
    launch();
  });
}

/**
 * 29/12 : ordre pour un CLIENT qui attend. Google saturé = plusieurs clés du même modèle échouaient l'une après l'autre (57 s).
 * → celui qui vient de répondre d'abord, puis un modèle différent à chaque fois ; un petit modèle (1 s) en 3e, pris seulement si les gros tardent.
 */
let lastGood = { model: '', at: 0 };
export const noteClientBrain = (model: string, now = Date.now()): void => { lastGood = { model, at: now }; };
export function clientOrder<E extends { key: string; model: string }>(eps: E[], now = Date.now()): E[] {
  const seen = new Set<string>(), first: E[] = [], again: E[] = [];
  for (const e of eps) (seen.has(e.model) ? again : first).push(e), seen.add(e.model);
  const big = first.filter(e => e.key === 'gemini' && !/lite|latest/.test(e.model)), lite = first.filter(e => /lite/.test(e.model)), other = first.filter(e => !big.includes(e) && !lite.includes(e));
  const k = now - lastGood.at < 15 * 60_000 ? big.findIndex(e => e.model === lastGood.model) : -1;
  if (k > 0) big.unshift(...big.splice(k, 1));
  return [...big.slice(0, 2), ...lite.slice(0, 1), ...big.slice(2), ...lite.slice(1), ...other, ...again];
}

/**
 * Nemotron écrit parfois ses appels d'outils en TEXTE (`[{"name": "x", "parameters": {...}}]`) au lieu de tool_calls
 * (29/10) : Kouider recevait ce JSON brut. On les convertit en vrais appels, seulement vers des outils proposés.
 */
export function textToolCalls(content: unknown, allowed: Set<string>): OAIToolCall[] {
  const raw = String(content ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!/^\[+\s*\{[\s\S]*"name"/.test(raw)) return [];
  try {
    let arr: unknown = JSON.parse(raw.replace(/^\[+/, '[').replace(/\]+$/, ']'));
    if (!Array.isArray(arr)) arr = [arr];
    return (arr as Array<{ name?: string; parameters?: unknown; arguments?: unknown }>)
      .filter(c => c && typeof c.name === 'string' && allowed.has(c.name))
      .map((c, i) => ({ id: `txt_${Date.now()}_${i}`, type: 'function' as const,
        function: { name: c.name!, arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.parameters ?? c.arguments ?? {}) } }));
  } catch { return []; }
}

/** 07/11 (Kouider « oui ») : question IMPORTANTE = mérite une des 6 places Claude/jour quand les gros Gemini sont épuisés.
 *  Les blocs de contexte « [Contexte : …] » ajoutés par le code sont retirés d'abord (ils faisaient passer « je pars bientôt »
 *  pour une longue question → 3 places Claude brûlées en 1 min à 19h52). Banal (« ok », « je pars », « merci ») = petits cerveaux. */
export function importantAsk(text: string, hasImage = false): boolean {
  if (hasImage) return true;
  const t = text.replace(/\[[^\]]{40,}\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  return needsDeepThought(t) || /\d+\s*(€|e\b|eur|euro|da\b|dinar|k\b|j\b|jours?)|\b(argent|cash|caisse|vente|gagn|b[ée]n[ée]f|chiffre|combien|prix|tarif|co[uû]t|pay|factur|devis|r[ée]sa|r[ée]serv|location|loue|client|voiture|v[ée]hicule|clio|fiat|peugeot|houari|propri[ée]taire|contrat|caution|mail|envoie|envoy|whatsapp|agenda|rdv|rendez|rappel|vol|billet|banque|salaire|[ée]pargne|imp[oô]t|loi|m[ée]decin|sant[ée]|douleur|sympt|m[ée]dic|programme|s[ée]ance|r[ée]gime|calorie|kcal|poids)/i.test(t)
    || (t.length > 60 && /\?/.test(t));
}

/** Les mots de Kouider sans les blocs [ … ] ajoutés par le système (notification citée, visage, photo, contexte). */
export function ownWords(text: string): string {
  let t = text, prev = '';
  while (t !== prev) { prev = t; t = t.replace(/\[[^\[\]]*\]/g, ' '); }
  t = t.replace(/\s+/g, ' ').trim();
  // Message qui n'est QU'un bloc système (ex. photo seule) : on garde le bloc mais sans la règle de longueur
  return t || text.replace(/\s+/g, ' ').slice(0, 200);
}

/** Demande qui mérite de la réflexion (analyse, plan, calcul, texte à rédiger…) plutôt qu'une réponse éclair. */
export function needsDeepThought(text: string): boolean {
  return text.length > 220 || /analys|strat[eé]g|business ?plan|calcul|compar|r[eé]dig|pourquoi|expliqu|conseil|optimis|pr[eé]vision|bilan|devis|contrat/i.test(text);
}

/** Fournisseurs gratuits branchés (page À PAYER / diagnostic). */
export function freeBrainStatus(): Array<{ provider: string; on: boolean; models: string[] }> {
  return [
    { provider: GEMINI_KEYS.length > 1 ? `gemini ×${GEMINI_KEYS.length} clés` : 'gemini', on: GEMINI_KEYS.length > 0, models: GEMINI_MODELS.filter(usable) },
    ...FREE_PROVIDERS.map(p => ({ provider: p.key, on: !!p.apiKey, models: p.apiKey ? (freeModels.get(p.key) ?? [p.fallback]).filter(m => usable(`${p.key}:${m}`)) : [] })),
    { provider: 'groq', on: !!GROQ_KEY, models: GROQ_KEY ? GROQ_MODELS : [] },
  ];
}

// ── Choix des outils : Groq refuse > 128 outils, et 237 outils = ~50 000 tokens ──
const MUST_TOOLS = [
  'list_bookings', 'check_car_availability', 'get_fleet_status', 'get_financial_report', 'get_revenue_report',
  'create_booking', 'send_whatsapp_to_client', 'draft_email', 'send_email', 'call_me', 'schedule_reminder',
  'list_agenda_events', 'web_search', 'remember_info', 'recall_memory',
];
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function pickFallbackTools(tools: Anthropic.Tool[], userText: string, max: number): Anthropic.Tool[] {
  if (tools.length <= max) return tools;
  // 27/12 : ses mots à lui (les blocs [notifications…] ajoutés devant faisaient choisir les outils des notifications), puis le sens (tool-intents.ts)
  const mine = ownWords(userText); if (mine.length >= 12) userText = mine;
  const meant = intentTools(userText);
  // 30/12 : les outils choisis par Decision 2 (s'il a répondu à temps, voir decide.ts) passent devant ; la table reste derrière
  chosenTools(userText).forEach((n, i) => meant.set(n, (meant.get(n) ?? 0) + 60 - i * 5));
  const words = [...new Set(norm(userText).split(/[^a-z0-9]+/).filter(w => w.length >= 4))].map(w => w.slice(0, 6));
  const hays  = new Map(tools.map(t => [t.name, norm(`${t.name.replace(/_/g, ' ')} ${t.description ?? ''}`)]));
  // Mot rare = signal fort (« sport »), mot présent partout = bruit (« pour », « être », « comme »)
  const weight = new Map(words.map(w => [w, Math.log(tools.length / (1 + [...hays.values()].filter(h => h.includes(w)).length))]));
  const score = (t: Anthropic.Tool) => {
    const hay = hays.get(t.name) ?? '';
    const must = MUST_TOOLS.indexOf(t.name);
    return words.filter(w => hay.includes(w)).reduce((a, w) => a + Math.max(0, weight.get(w) ?? 0), 0) * 2 + (must >= 0 ? 3 - must / MUST_TOOLS.length : 0) + (meant.has(t.name) ? 100 + meant.get(t.name)! : 0);
  };
  return tools
    .map((t, i) => ({ t, s: score(t), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, max)
    .map(x => x.t);
}

/** À attendre avant pickFallbackTools (même texte) : Decision 2 choisit les outils, 1,5 s au plus. */
export async function warmPick(userText: string, tools: Anthropic.Tool[]): Promise<void> {
  const mine = ownWords(userText);
  await warmTools(mine.length >= 12 ? mine : userText, tools).catch(() => {});
}

export function isAgenticFallbackAvailable(): boolean {
  return fallbackEndpoints().length > 0;
}

// ── Conversion outils Anthropic → format OpenAI functions ─────────────────────
function toOpenAITools(tools: Anthropic.Tool[], descMax = 1024): Array<Record<string, unknown>> {
  return tools.map(t => ({
    type:     'function',
    function: {
      name:        t.name,
      description: (t.description ?? '').slice(0, descMax),
      parameters:  t.input_schema,
    },
  }));
}

// ── Aplatit l'historique Anthropic (blocks) en texte simple ───────────────────
function flattenContent(content: Message['content']): string {
  if (typeof content === 'string') return content;
  return content
    .map(b => {
      if (b.type === 'text') return b.text;
      if (b.type === 'tool_result') {
        const c = (b as { content?: unknown }).content;
        return typeof c === 'string' ? c : '';
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export interface AgenticFallbackResult {
  text:          string;
  toolsExecuted: ToolExecution[];
  provider:      string;
  /** Modèle qui a répondu (pour relancer AILLEURS si sa réponse est refusée par les gardes) */
  model?:        string;
  /** 01/01 : une photo était jointe et aucun cerveau n'a pu la voir ni la lire → pas de réponse à l'aveugle */
  blind?:        boolean;
}

/**
 * Boucle agentique complète : le modèle gratuit appelle les MÊMES outils
 * (executeTool → Supabase/Cloudinary/etc.) jusqu'à la réponse finale.
 */
export async function runAgenticFallback(
  messages:     Message[],
  systemExtra?: string,
  sessionId?:   string,
  toolOverride?: Anthropic.Tool[],
  onToolStart?: ToolStartCallback,
  onToolDone?:  ToolDoneCallback,
  image?:       { base64: string; mime: string },
  skipModels?:  string[],
): Promise<AgenticFallbackResult> {
  const eps = fallbackEndpoints().filter(e => !skipModels?.includes(e.model));
  if (eps.length === 0) throw new Error('No agentic fallback provider configured');

  const flat         = messages.map(m => ({ role: m.role, content: flattenContent(m.content) }) as OAIMessage);
  const lastUserText = String([...flat].reverse().find(m => m.role === 'user')?.content ?? '');
  // Réponse courte (« Oui », « vas-y ») = suite de la question d'avant : les outils se choisissent sur les derniers
  // échanges et parmi TOUS les outils (23/10 : « Oui » pour avancer le sport → morning_routine absent, rien fait)
  const shortReply   = lastUserText.trim().length < 25;
  const tools        = toolOverride && toolOverride.length > 0 && !shortReply ? toolOverride : Dzaryx_TOOLS;
  const pickText     = shortReply ? flat.slice(-4).map(m => String(m.content ?? '').slice(0, 600)).join('\n') : lastUserText;
  // Photo : Gemini/OpenAI la voient (image_url). 01/01 16h17 : Gemini figé → un cerveau sans yeux a répondu « c'est quoi sur la
  // photo ? » alors que la mémoire photo la lisait. Un cerveau sans yeux attend maintenant cette lecture ; sans elle, il ne répond pas.
  let seen: string | null = null, blind = false;
  const look = async (ep: FallbackEndpoint): Promise<void> => {
    if (!image || ep.vision || seen) return;
    seen = blind ? null : await import('./photo-memory.js').then(m => m.photoNote(image.base64, image.mime)).catch(() => null);
    if (!seen) { blind = true; throw new Error(`${ep.name} : photo pas lue`); }
  };
  const withImage = (msgs: OAIMessage[], vision: boolean): OAIMessage[] => {
    const last = msgs.map(m => m.role).lastIndexOf('user');
    if (!image || last < 0) return msgs;
    return msgs.map((m, i) => {
    if (i !== last) return m;
    const text = String(m.content ?? '');
    return vision
      ? { ...m, content: [{ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }, { type: 'text', text }] }
      : { ...m, content: `${text}\n\n${seen ?? '(Photo jointe, mais ce modèle de secours ne voit pas les images : dis-le, ne la décris pas.)'}` };
    });
  };
  await warmPick(pickText, tools);
  const fullTools    = toOpenAITools(pickFallbackTools(tools, pickText, 120));
  // Note de passation : le secours sait où on en est (objectif, déjà fait, ce qui attend un oui)
  // 20/12 : date du jour + ses dates calculées, collées à sa question (dates passées cherchées 6 fois sur 8, voir date-note.ts)
  const { dateNote } = await import('./date-note.js');
  const lastUser = flat.map(m => m.role).lastIndexOf('user');
  if (lastUser >= 0) flat[lastUser] = { ...flat[lastUser]!, content: `${lastUserText}\n\n${dateNote(ownWords(lastUserText))}` };
  const { buildHandoffNote } = await import('./brain-handoff.js');
  const handoff = await buildHandoffNote(messages).catch(() => '');
  const handoffMsg: OAIMessage[] = handoff ? [{ role: 'system', content: handoff }] : [];
  const fullHistory: OAIMessage[] = [
    { role: 'system', content: [ruleText(Dzaryx.SYSTEM_PROMPT as string), systemExtra ?? ''].filter(Boolean).join('\n\n') },
    ...handoffMsg,
    ...flat,
  ];
  // Groq : ~4 500 tokens par requête pour tenir 2 tours dans les 8 000 tokens/min
  const compactTools   = toOpenAITools(pickFallbackTools(tools, pickText, 8), 300);
  const compactHistory: OAIMessage[] = [
    { role: 'system', content: groqSystemPrompt('', systemExtra ?? '', 1_200) },
    ...(handoff ? [{ role: 'system' as const, content: handoff.slice(0, 900) }] : []),
    ...flat.slice(-6).map(m => ({ ...m, content: String(m.content ?? '').slice(0, 800) })),
  ];

  // Gemini : réflexion « minimal » pour le quotidien (2 s), « medium » quand la demande le mérite (29/10 : aussi fort que Claude)
  // 16/11 : la réflexion « medium » coûtait 8-20 s par étape même pour « c'était quoi les compléments ? » ou une
  // notification de RDV : le texte envoyé au cerveau est gonflé par des blocs [ … ] ajoutés par le système (notification
  // citée, visage, photo…) → plus de 220 caractères = « grosse question ». On juge sur les mots de Kouider seulement.
  const deep = needsDeepThought(ownWords(lastUserText));
  if (deep) console.log(`[agentic-fallback] réflexion demandée pour : "${ownWords(lastUserText).slice(0, 90).replace(/\s+/g, ' ')}"`);

  const call = async (ep: FallbackEndpoint, history: OAIMessage[], oaiTools: Array<Record<string, unknown>>, signal?: AbortSignal) => {
    const body = {
      model:       ep.model,
      messages:    ep.key === 'gemini' ? withGeminiSignatures(history as unknown as Array<{ tool_calls?: Array<Record<string, unknown>> }>) as unknown as OAIMessage[] : history,
      tools:       oaiTools,
      tool_choice: 'auto',   // 29/10 : 'required' testé → Nemotron appelait update_car pour une question de dispo : jamais
      max_tokens:  ep.compact ? 1024 : deep ? 8192 : 4096,
      // Gemini 3 : réflexion « minimal » → 2 s au lieu de 10 s, et la réflexion ne mange plus la réponse (29/10)
      ...(ep.key === 'gemini' ? { reasoning_effort: geminiEffort(ep.model, deep) } : {}),
      temperature: 0.5,
    };
    // 23/10 : un Gemini figé faisait attendre 45 s en plein appel ; Nemotron réfléchit avant de répondre → 45 s
    const timeout = ep.key === 'gemini' ? (deep ? 40_000 : 15_000) : 45_000;
    const post = () => axios.post(ep.url, body, { headers: { Authorization: `Bearer ${ep.apiKey}` }, timeout, signal });
    try {
      return (await post()).data;
    } catch (e) {
      const r = (e as { response?: { status?: number; headers?: Record<string, string>; data?: { error?: { code?: string } } } }).response;
      const wait = Number(r?.headers?.['retry-after'] ?? NaN);
      if (r?.status === 400 && r.data?.error?.code === 'tool_use_failed') {
        // gpt-oss appelle parfois un outil absent de la liste (ex. web_search) → on lui rappelle la liste, un essai
        const names = oaiTools.map(t => (t['function'] as { name: string }).name).join(', ');
        body.messages = [...history, { role: 'system', content: `Outils disponibles UNIQUEMENT : ${names}. N'en appelle aucun autre ; sinon réponds sans outil.` }];
      } else if (r?.status !== 429 || !(wait <= 20) || ep.key !== 'groq') {
        throw e;
      } else {
        // Groq : quota/minute dépassé → mieux vaut attendre quelques secondes que répondre « indisponible »
        await new Promise(res => setTimeout(res, (wait + 1) * 1000));
      }
      return (await post()).data;
    }
  };

  // 23/11 17h50 : « high demand » (503) chez Google = le MODÈLE entier est saturé, pas une clé → le secours essayait
  // 5 clés × 4 modèles Gemini (1-3 min) avant NVIDIA, et Telegram abandonnait. Un modèle en 503 = toutes ses clés sautées
  // ce tour (+5 min) ; 2 modèles Gemini en 503 = tout Gemini sauté ce tour → on passe direct aux autres cerveaux.
  const overloaded = new Set<string>();
  // 20/12 : helium, tout neuf, répond souvent « saturé » en 0,5 s → il ne compte pas dans les 2 (sinon 3.8 et 3-preview jamais essayés)
  const geminiSkipped = (ep: FallbackEndpoint) => ep.key === 'gemini' && (overloaded.has(ep.model) || [...overloaded].filter(m => m !== 'gemini-helium').length >= 2);
  const noteFailure = (ep: FallbackEndpoint, err: unknown) => {
    // quota (429), surcharge (503) ou figé (timeout) → ce modèle est sauté 15 min au lieu de refaire attendre
    const st = (err as { response?: { status?: number }; code?: string });
    const code = st.response?.status;
    if (ep.key === 'gemini' && code === 503 && !overloaded.has(ep.model)) {
      overloaded.add(ep.model);
      GEMINI_KEYS.forEach((_, k) => { const q = k ? `${ep.model}#${k}` : ep.model; if (usable(q)) markQuotaExhausted(q, 5 * 60_000); });
      if (overloaded.size === 2) console.warn('[agentic-fallback] Gemini saturé (2 modèles en 503) → autres cerveaux directement');
    }
    // 17/12 (repas du 16/12 : 2 min 13) : un modèle Gemini figé (20 s sans réponse) était réessayé avec la clé suivante, encore 20 s…
    // → figé = saturé pour ce tour, comme un 503 : on passe au modèle suivant, puis aux autres cerveaux.
    if (ep.key === 'gemini' && st.code === 'ECONNABORTED' && !overloaded.has(ep.model)) {
      overloaded.add(ep.model);
      GEMINI_KEYS.forEach((_, k) => { const q = k ? `${ep.model}#${k}` : ep.model; if (usable(q)) markQuotaExhausted(q, 3 * 60_000); });
      if (overloaded.size === 2) console.warn('[agentic-fallback] Gemini figé (2 modèles) → autres cerveaux directement');
    }
    const res = (err as { response?: { status?: number; data?: unknown } }).response;
    if (ep.key !== 'groq' && ep.key !== 'openai' && (isOutage(code ?? 0, JSON.stringify(res?.data ?? '')) || st.code === 'ECONNABORTED')) markFailure(ep.qid ?? ep.model, code, JSON.stringify(res?.data ?? ''));
    console.warn(`[agentic-fallback] ${ep.key}/${ep.model} FAILED status=${res?.status ?? 'network'} body=${JSON.stringify(res?.data ?? {}).slice(0, 200)} msg="${err instanceof Error ? err.message.slice(0, 120) : String(err)}" → provider suivant`);
  };

  // 1er tour en course relais : un cerveau lent (> 8-14 s) ou en panne est doublé par le suivant, le 1er qui répond
  // garde la main pour la suite (les outils ne tournent qu'une fois). Échec plus tard → nouvelle course sur les restants.
  const toolsFor = (ep: FallbackEndpoint) => ep.compact ? compactTools : ep.toolMax ? toOpenAITools(pickFallbackTools(tools, pickText, ep.toolMax), ep.descMax) : fullTools;
  let lastErr: unknown = null;
  let rest = visionFirst(eps, !!image);
  while (rest.length) {
    rest = rest.filter(e => !geminiSkipped(e));
    if (!rest.length) break;
    const race = await hedgedRace(rest, async (ep, signal) => {
      if (geminiSkipped(ep)) throw new Error(`${ep.name} sauté (Gemini saturé)`);
      await look(ep);
      const history  = withImage([...(ep.compact ? compactHistory : fullHistory)], !!ep.vision);
      const oaiTools = toolsFor(ep);
      try {
        const data = await call(ep, history, oaiTools, signal);
        if (!data?.choices?.[0]?.message) throw new Error(`${ep.name} empty choice`);
        markSuccess(ep.qid ?? ep.model);
        return { history, oaiTools, data };
      } catch (err) {
        if (!signal.aborted) noteFailure(ep, err);
        throw err;
      }
    }, ep => ep.key === 'gemini' ? 8_000 : 14_000);
    rest = rest.slice(race.next);
    if ('error' in race) { lastErr = race.error; break; }

    let { ep, value: { history, oaiTools } } = race;
    let data = race.value.data;
    const toolsExecuted: ToolExecution[] = [];
    // 29/10 11h42 : Gemini lance un outil puis prend un 429 au tour suivant → tout le secours abandonnait et Groq
    // répondait sans données (« ⚠️ Réponse de secours NON vérifiée »). Désormais le cerveau suivant REPREND le tour
    // avec les résultats d'outils déjà obtenus (rien n'est relancé, donc pas de doublon).
    // 01/01 : après un outil, un Gemini figé faisait attendre 15 s, puis le suivant encore 15 s (78 s pour « je travaille de 10h à 15h »).
    // → course relais ici aussi : le suivant démarre après quelques secondes, le premier qui répond garde la main. Aucun outil n'est relancé.
    const takeOver = async (skipCurrent = false): Promise<void> => {
      const cur = ep;
      if (skipCurrent) console.warn(`[agentic-fallback] ${cur.name} réponse vide → cerveau suivant`);
      // au plus 2 Gemini d'affilée, puis un AUTRE fournisseur : quand Google est figé, tous ses modèles le sont ensemble
      const ok = rest.filter(e => !geminiSkipped(e)), other = ok.find(e => e.key !== 'gemini' && !e.compact), g = ok.find(e => e.key === 'gemini');
      const head = [g, other].filter((e): e is FallbackEndpoint => !!e), dead = new Set<FallbackEndpoint>();
      const line = [...(skipCurrent ? [] : [cur]), ...head, ...ok.filter(e => !head.includes(e))];
      const next = await hedgedRace(line, async (to, signal) => {
        if (to !== cur && geminiSkipped(to)) throw new Error(`${to.name} sauté (Gemini saturé)`);
        let h = history, t = oaiTools;
        if (to !== cur) {
          await look(to).catch(() => {});   // des outils ont déjà tourné : on finit le tour, même sans la photo
          t = toolsFor(to);
          const done = toolsExecuted.map(x => `• ${x.name} → ${x.result.slice(0, to.compact ? 600 : 4_000)}`).join('\n');
          h = [...withImage([...(to.compact ? compactHistory : fullHistory)], !!to.vision),
            { role: 'system', content: `[REPRISE : un autre cerveau a déjà exécuté ces outils à ce tour. NE LES RELANCE PAS, réponds avec leurs résultats (ou appelle un AUTRE outil si vraiment nécessaire) :]\n${done}` }];
        }
        try {
          const d = await call(to, h, t, signal);
          if (!d?.choices?.[0]?.message) throw new Error(`${to.name} empty choice`);
          return { d, h, t };
        } catch (err) { if (!signal.aborted) { dead.add(to); noteFailure(to, err); } throw err; }
      }, e => e.key !== 'gemini' ? 14_000 : deep ? 12_000 : 6_000, 3);
      rest = line.filter(e => e !== cur && !dead.has(e));   // interrompu car un autre a répondu avant ≠ en panne : il reste disponible
      if ('error' in next) throw next.error;
      if (next.ep !== cur) console.warn(`[agentic-fallback] reprise du tour par ${next.ep.key}/${next.ep.model} (${toolsExecuted.length} outils déjà faits)`);
      rest = rest.filter(e => e !== next.ep); ep = next.ep; data = next.value.d; history = next.value.h; oaiTools = next.value.t;
    };
    const seenCalls = new Map<string, string>();
    try {
      let fresh = false;   // réponse déjà obtenue par la reprise (réponse vide) → ne pas rappeler le cerveau
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (round > 0 && !fresh) await takeOver();
        fresh = false;
        const msg = data.choices?.[0]?.message as OAIMessage | undefined;
        if (!msg) throw new Error(`${ep.name} empty choice`);

        let toolCalls = msg.tool_calls ?? [];
        if (!toolCalls.length) {
          toolCalls = textToolCalls(msg.content, new Set(oaiTools.map(t => (t['function'] as { name: string }).name)));
          if (toolCalls.length) msg.content = null;
        }
        if (toolCalls.length === 0 || round === MAX_TOOL_ROUNDS) {
          const text = cleanModelText(String(msg.content ?? ''));
          // 13/11 : 12/11 22h31 Gemini a fait 6 outils puis une réponse VIDE → tout le secours abandonnait et Groq répondait
          // SANS outils (« réponse de secours NON vérifiée »). Le cerveau suivant reprend avec les résultats déjà obtenus.
          if (!text && rest.length && round < MAX_TOOL_ROUNDS) { await takeOver(true); fresh = true; round--; continue; }
          if (!text) throw new Error(`${ep.name} empty final response`);
          console.log(`[agentic-fallback] ✅ ${ep.key}/${ep.model} — ${toolsExecuted.length} outils, ${text.length} chars${deep ? ' (réflexion)' : ''}`);
          return { text, toolsExecuted, provider: ep.key, model: ep.model };
        }

        // Le modèle veut des outils → on les exécute (les VRAIS outils Dzaryx)
        history.push({ role: 'assistant', content: msg.content ?? null, tool_calls: toolCalls });
        for (const tc of toolCalls) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(tc.function.arguments || '{}'); } catch { /* args invalides → {} */ }
          // 05/11 banc : le cerveau gratuit relançait 10 fois le même outil refusé (« ID manquant ») puis inventait une
          // raison (« Clio INDISPONIBLE ») ou finissait en « Service indisponible » → même appel = pas réexécuté
          const sig = `${tc.function.name}:${JSON.stringify(args, Object.keys(args).sort())}`;
          const fails = toolsExecuted.filter(t => t.name === tc.function.name && !t.success).length;
          const prev = seenCalls.get(sig);
          if (prev !== undefined || fails >= 3) {
            const why = prev !== undefined ? `Appel IDENTIQUE déjà fait à ce tour, résultat : ${prev.slice(0, 600)}` : `${tc.function.name} a déjà échoué ${fails} fois à ce tour.`;
            history.push({ role: 'tool', content: `⛔ ${why}\nNE RELANCE PAS cet outil. Réponds maintenant à Kouider : dis-lui exactement ce qui a bloqué (le message d'erreur réel, sans inventer d'autre raison) et ce qu'il te faut pour finir.`, tool_call_id: tc.id });
            continue;
          }
          onToolStart?.(tc.function.name, args);
          let result: string;
          try {
            result = await executeTool(tc.function.name, args, sessionId);
          } catch (toolErr) {
            result = `❌ Erreur outil: ${toolErr instanceof Error ? toolErr.message : String(toolErr)}`;
          }
          seenCalls.set(sig, result);
          onToolDone?.(tc.function.name, result);
          toolsExecuted.push({ name: tc.function.name, success: !result.startsWith('❌'), result });
          history.push({ role: 'tool', content: result.slice(0, ep.compact ? 2_500 : 12_000), tool_call_id: tc.id });
        }
      }
      throw new Error(`${ep.name} loop exhausted`);
    } catch (err) {
      lastErr = err;
      noteFailure(ep, err);
      // Des outils ont déjà tourné (ex. mail envoyé) : rejouer ailleurs risquerait un doublon
      if (toolsExecuted.some(t => t.success && !/^(list|get|check|read|recall|search)_/.test(t.name))) break;
    }
  }

  if (blind) return { text: '', toolsExecuted: [], provider: 'aucun', blind: true };
  throw lastErr instanceof Error ? lastErr : new Error('All agentic fallback providers failed');
}
