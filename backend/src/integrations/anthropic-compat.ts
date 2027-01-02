/**
 * Client Anthropic unique pour tout le backend — passage à Claude Sonnet 5.5 / Haiku 5.5 (2026-10-14).
 *
 * Les nouveaux modèles refusent (erreur 400) plusieurs réglages que l'ancien code envoie partout :
 *   - temperature / top_p / top_k différents de la valeur par défaut ;
 *   - thinking { type: 'enabled', budget_tokens } (remplacé par thinking adaptatif + output_config.effort) ;
 *   - thinking { type: 'disabled' } sur Sonnet 5.5 (remplacé par { type: 'between_tools' }).
 * Plutôt que de retoucher les ~30 appels un par un, chaque requête passe par `compatFetch`, qui
 * réécrit le corps JSON juste avant l'envoi. Les appels gardent leur code, le modèle reçoit un corps valide.
 */
import { wholeJson } from './json-safe.js';
import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env.js';
import { CLIENT_BASE } from './client-privacy.js';

export const CLAUDE_MAIN  = 'claude-sonnet-5-5';
export const CLAUDE_FAST  = 'claude-haiku-5-5';

const MODEL_MAP: Record<string, string> = {
  'claude-sonnet-4-6':          CLAUDE_MAIN,
  'claude-sonnet-4-5':          CLAUDE_MAIN,
  'claude-sonnet-4-20250514':   CLAUDE_MAIN,
  'claude-haiku-4-5':          CLAUDE_FAST,
  'claude-haiku-4-5-20251001': CLAUDE_FAST,
  'claude-3-5-haiku-20241022':  CLAUDE_FAST,
  'claude-3-5-haiku-latest':    CLAUDE_FAST,
  'claude-3-haiku-20240307':    CLAUDE_FAST,
};

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

type Body = Record<string, any>;

/** Réécrit un corps /v1/messages pour les modèles 5.5. Retourne les betas à ajouter. */
export function adaptMessagesBody(body: Body): string[] {
  const betas: string[] = [];
  if (typeof body.model !== 'string') return betas;
  body.model = MODEL_MAP[body.model] ?? body.model;
  const isSonnet = body.model === CLAUDE_MAIN;
  const isHaiku  = body.model === CLAUDE_FAST;
  if (!isSonnet && !isHaiku) return betas;

  // Échantillonnage : refusé s'il n'est pas à la valeur par défaut
  delete body.temperature;
  delete body.top_p;
  delete body.top_k;

  // Réflexion : budget fixe → adaptatif + niveau d'effort
  const th = body.thinking;
  const oc = (body.output_config ??= {});
  if (th?.type === 'enabled') {
    const budget = Number(th.budget_tokens) || 0;
    body.thinking = { type: 'adaptive' };
    oc.effort ??= budget >= 4000 ? 'high' : 'medium';
  } else if (!th || th.type === 'disabled') {
    // L'ancien code ne réfléchissait pas ici → on garde ce comportement (rapide, réponse en premier bloc)
    body.thinking = isSonnet ? { type: 'between_tools' } : { type: 'disabled' };
    oc.effort ??= isSonnet ? 'medium' : 'low';
    if (['xhigh', 'max'].includes(oc.effort)) oc.effort = 'high';
  }

  // La réflexion compte dans max_tokens : un plafond trop court couperait la réponse
  if (body.thinking?.type === 'adaptive' && typeof body.max_tokens === 'number' && body.max_tokens < 4096) {
    body.max_tokens = 4096;
  }

  // Sonnet 5.5 peut refuser une demande (stop_reason 'refusal') : repli automatique côté serveur
  if (isSonnet && body.fallbacks === undefined) {
    body.fallbacks = 'default';
    betas.push(FALLBACK_BETA);
  }
  return betas;
}

function mergeBetas(headers: Headers, betas: string[]): void {
  if (!betas.length) return;
  const cur = (headers.get('anthropic-beta') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  for (const b of betas) if (!cur.includes(b)) cur.push(b);
  headers.set('anthropic-beta', cur.join(','));
}

// ── Survie sans crédit Claude (15/10/2026) ──
// Crédit épuisé / clé coupée → les appels NON streamés (démarchage, conseiller, résumés, agents en lecture…) sont
// rejoués sur les cerveaux gratuits (Groq, Gemini, puis OpenAI) au format OpenAI, et la réponse est rendue au format
// Anthropic : le code appelant ne voit pas la différence. Le chat (streamé) a déjà son propre repli (orchestrator).
const DEAD_RE = /credit balance|billing|purchase credits|insufficient|quota/i;
let claudeDeadUntil = 0;
// ── Dzaryx à 0 € (Kouider 2026-10-29 : « Dzaryx gratuit sauf Railway, aussi puissant qu'avec Claude ») ──
// Mode gratuit (défaut) : Claude n'est PLUS JAMAIS appelé. Chaque requête /v1/messages part sur la chaîne de
// cerveaux gratuits (agentic-fallback.ts : Gemini, NVIDIA, Mistral, Cerebras, OpenRouter, Groq), même les requêtes
// streamées (réponse rejouée en SSE). Interrupteur : app_kv « brain:free » ('0' = Claude payant), outil billing.
let freeCache = { on: process.env['FREE_BRAIN'] !== '0', at: 0 };
function refreshFree(): void {
  if (Date.now() - freeCache.at < 60_000) return;
  freeCache.at = Date.now();
  void import('./app-store.js').then(m => m.kvGet('brain:free'))
    .then(v => { if (v === '0' || v === '1') freeCache.on = v === '1'; }).catch(() => {});
}
// SECOURS CLAUDE (Kouider 04/11 : « on a du crédit Claude, en cas d'urgence il peut l'utiliser, mais vraiment en cas d'urgence »)
// Seulement quand TOUS les cerveaux gratuits ont échoué sur un message de Kouider, 5 fois par jour max, Haiku (le moins cher).
import { AsyncLocalStorage as _ALS } from 'async_hooks';
const emergencyALS = new _ALS<{ on: true; model?: 'auto' }>();
/** Claude demandé par Kouider pour CE message (« utilise Claude ») : choix normal du modèle (Sonnet si important), pas forcé sur Haiku. */
export const claudeOnDemand = (): boolean => emergencyALS.getStore()?.model === 'auto';
export const inClaudeEmergency = (): boolean => !!emergencyALS.getStore();
// 04/11 soir (Kouider : « s'il a pas, il pourra utiliser le crédit Claude jusqu'à ce que le gratuit revienne ») :
// 'chat' = ses messages (30/jour), 'voix' = voiture + réveil + messages programmés (20/jour). Haiku ≈ 0,2 centime le message.
// 'tout' = n'importe quel autre appel du cerveau (mentor, appels, jobs…) quand le gratuit est mort (« Claude prend le secours sur tout »).
// faible = chat de Kouider quand il ne reste que les petits cerveaux gratuits (05/11 : ~3 c/tour Haiku → 6/jour ≈ 20 c)
// demande = « utilise Claude pour cette question » (05/11), 10/jour max (~1 € au pire avec Sonnet)
export const EMERGENCY_PER_DAY = { chat: 30, voix: 20, tout: 100, faible: 6, demande: 10 } as const;
/** Prend 1 place de secours Claude dans le quota du jour. false = pas de secours possible (quota atteint, crédit à 0, banc). */
export async function takeClaudeEmergency(bucket: keyof typeof EMERGENCY_PER_DAY): Promise<boolean> {
  if (Date.now() < claudeDeadUntil || process.env['BENCH'] === '1' || !env.ANTHROPIC_API_KEY) return false;
  // 30/12 : un essai lancé à la main (réglages sans les clés gratuites) lui a envoyé « cerveaux gratuits saturés » alors que tout marchait
  if (/[\\/](tests|scripts)[\\/]/.test(process.argv[1] ?? '')) return false;
  const { kvGet, kvSet } = await import('./app-store.js');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
  const k = `claude:emergency:${bucket}:${day}`;
  const n = Number((await kvGet(k).catch(() => null)) ?? 0);
  const cap = EMERGENCY_PER_DAY[bucket];
  if (n >= cap) return false;
  await kvSet(k, String(n + 1), 3 * 86_400).catch(() => {});
  console.warn(`[claude-emergency] 🚑 ${bucket} : cerveaux gratuits en échec → Claude Haiku (${n + 1}/${cap} aujourd'hui)`);
  const told = `claude:emergency:told:${day}`;
  if (bucket !== 'tout' && !(await kvGet(told).catch(() => null))) {   // seulement si ça touche SA conversation (tâches de fond : rien à lui dire)
    await kvSet(told, '1', 2 * 86_400).catch(() => {});
    void import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(`🚑 Info : mes cerveaux gratuits sont saturés, je continue sur le crédit Claude (Haiku, le moins cher) jusqu'à ce qu'ils reviennent.`, undefined, 'kouider', undefined, true)).catch(() => {});
  }
  return true;
}
/** Lance fn avec Claude autorisé (mode gratuit levé pour CE tour seulement). null = pas d'urgence possible. */
export async function runClaudeEmergency<T>(fn: () => Promise<T>, bucket: keyof typeof EMERGENCY_PER_DAY = 'chat'): Promise<T | null> {
  if (!(await takeClaudeEmergency(bucket))) return null;
  return emergencyALS.run({ on: true }, fn);
}
/** « Utilise Claude pour cette question » : Claude pour CE tour seulement, modèle choisi normalement. null = quota du jour atteint / pas de clé. */
export async function runClaudeOnDemand<T>(fn: () => Promise<T>): Promise<T | null> {
  if (process.env['BENCH'] === '1' || !env.ANTHROPIC_API_KEY) return null;
  const { kvGet, kvSet } = await import('./app-store.js');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
  const k = `claude:emergency:demande:${day}`;
  const n = Number((await kvGet(k).catch(() => null)) ?? 0);
  if (n >= EMERGENCY_PER_DAY.demande) return null;
  await kvSet(k, String(n + 1), 3 * 86_400).catch(() => {});
  console.warn(`[claude-demande] Kouider a demandé Claude pour ce message (${n + 1}/${EMERGENCY_PER_DAY.demande} aujourd'hui)`);
  return emergencyALS.run({ on: true, model: 'auto' }, fn);
}
export function freeModeOn(): boolean { refreshFree(); return freeCache.on && !emergencyALS.getStore(); }
export function setFreeCache(on: boolean): void { freeCache = { on, at: Date.now() }; }

/** Claude à ne pas appeler (mode gratuit, ou crédit épuisé revérifié toutes les 10 min) : on part direct sur le gratuit. */
export const claudeKnownDead = (): boolean => freeModeOn() || Date.now() < claudeDeadUntil;

/** Message Anthropic (JSON) → flux SSE identique à celui de l'API, pour les appels .stream() en mode gratuit. */
function toSSE(msg: Body): Response {
  const ev = (type: string, data: Body) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const blocks = (msg.content ?? []) as Body[];
  let out = ev('message_start', { message: { ...msg, content: [], stop_reason: null, usage: { input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: 0 } } });
  blocks.forEach((b, index) => {
    if (b.type === 'tool_use') {
      out += ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } });
      out += ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input ?? {}) } });
    } else {
      out += ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      out += ev('content_block_delta', { index, delta: { type: 'text_delta', text: String(b.text ?? '') } });
    }
    out += ev('content_block_stop', { index });
  });
  out += ev('message_delta', { delta: { stop_reason: msg.stop_reason ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: msg.usage?.output_tokens ?? 0 } });
  out += ev('message_stop', {});
  return new Response(out, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function isClaudeDead(status: number, text: string): boolean {
  if (status === 401 || status === 402) return true;
  return (status === 400 || status === 403) && DEAD_RE.test(text);
}

type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown };
function blockText(c: unknown): string {
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return (c as Block[]).map(b => b.type === 'text' ? b.text ?? '' : b.type === 'image' || b.type === 'document'
    ? '[pièce jointe non lisible par ce modèle de secours : dis-le, ne la décris pas, n\'invente rien]' : '').filter(Boolean).join('\n');
}

/** Message user avec images → parts OpenAI (image_url) pour les modèles qui voient (Gemini, OpenAI). */
function userParts(blocks: Block[]): Body[] | null {
  const imgs = blocks.filter(b => b.type === 'image') as Array<Block & { source?: { type?: string; media_type?: string; data?: string; url?: string } }>;
  if (!imgs.length) return null;
  const parts: Body[] = imgs.map(b => ({ type: 'image_url', image_url: { url: b.source?.type === 'url' ? b.source.url : `data:${b.source?.media_type ?? 'image/jpeg'};base64,${b.source?.data ?? ''}` } }));
  const text = blocks.filter(b => b.type === 'text').map(b => b.text ?? '').join('\n');
  if (text) parts.push({ type: 'text', text });
  return parts;
}

// Gemini 3 exige qu'on lui renvoie la « thought_signature » de chaque appel d'outil (sinon 400 au tour suivant :
// 24/10, conseiller et veille plantés). Le format Anthropic n'a pas de place pour elle → gardée ici par id d'appel.
const toolSignatures = new Map<string, unknown>();
function keepSignature(id: string, extra: unknown): void {
  if (!id || !extra) return;
  toolSignatures.set(id, extra);
  if (toolSignatures.size > 500) toolSignatures.delete(toolSignatures.keys().next().value as string);
}

/** Texte qui sert à choisir les outils : son dernier message, ou les derniers échanges s'il répond juste « oui ». */
function toolPickText(msgs: Body[]): string {
  const lastUser = [...msgs].reverse().find(m => m.role === 'user');
  const userText = typeof lastUser?.content === 'string' ? lastUser.content : '';
  return userText.trim().length < 25 ? msgs.slice(-4).map(m => typeof m.content === 'string' ? m.content.slice(0, 600) : '').join('\n') : userText;
}

/** Corps Anthropic → corps OpenAI chat/completions. */
function toOpenAI(body: Body, model: string, vision = false, maxTools = 120, deep = false): Body {
  const msgs: Body[] = [];
  const sys = blockText(body.system);
  if (sys) msgs.push({ role: 'system', content: sys });
  for (const m of (body.messages ?? []) as Array<{ role: string; content: unknown }>) {
    if (typeof m.content === 'string') { msgs.push({ role: m.role, content: m.content }); continue; }
    const blocks = (m.content ?? []) as Block[];
    if (m.role === 'assistant') {
      const calls = blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
        // Signature Gemini gardée ; appel venu d'un autre cerveau → valeur prévue par Google pour sauter la vérification
        ...(toolSignatures.has(b.id ?? '') ? { extra_content: toolSignatures.get(b.id ?? '') } : /^gemini/i.test(model) ? { extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } } : {}) }));
      msgs.push({ role: 'assistant', content: blockText(blocks) || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      for (const b of blocks.filter(x => x.type === 'tool_result')) msgs.push({ role: 'tool', tool_call_id: b.tool_use_id, content: blockText(b.content) || 'ok' });
      const parts = vision ? userParts(blocks) : null;
      const t = blockText(blocks);
      if (parts) msgs.push({ role: 'user', content: parts });
      else if (t) msgs.push({ role: 'user', content: t });
    }
  }
  // Groq refuse > 128 outils : on garde les 120 plus utiles pour la demande
  const pickText = toolPickText(msgs);
  const allTools = ((body.tools ?? []) as Array<{ name: string; description?: string; input_schema?: unknown }>).filter(t => t.input_schema);
  const tools = (allTools.length > maxTools ? pickFallbackTools(allTools as Anthropic.Tool[], pickText, maxTools) : allTools)
    .map(t => ({ type: 'function', function: { name: t.name, description: (t.description ?? '').slice(0, 1024), parameters: t.input_schema } }));
  // Gemini 3 : réflexion « minimal » (2 s au lieu de 10 s ; avec « low » la réflexion mangeait max_tokens → réponse coupée, 29/10).
  // Tâche importante (QUALITY) ou demande de fond : « medium » avec 8 000 tokens de marge, pour la qualité Claude.
  // Modèles qui refusent « minimal » (400 à chaque appel, 29/10) → « low » avec plus de marge
  const gemini = /^gemini/.test(model);
  const noMinimal = /^gemini-(flash-latest|3\.8-flash)$/.test(model);   // = NO_MINIMAL (agentic-fallback, importé en différé)
  return { model, messages: msgs, max_tokens: deep ? 8192 : Math.min(Math.max(Number(body.max_tokens) || 1024, gemini ? (noMinimal ? 4096 : 1024) : 0), 8000),
    ...(gemini ? { reasoning_effort: deep ? 'medium' : noMinimal ? 'low' : 'minimal' } : {}), ...(tools.length ? { tools } : {}) };
}

/** Réponse OpenAI → message Anthropic. */
function toAnthropic(data: Body, model: string, allowed: Set<string> = new Set()): Body {
  const msg = data?.choices?.[0]?.message ?? {};
  // Nemotron : appels d'outils écrits en texte → vrais appels (29/10)
  if (!(msg.tool_calls ?? []).length && allowed.size) {
    const calls = textToolCalls(msg.content, allowed);
    if (calls.length) { msg.tool_calls = calls; msg.content = null; }
  }
  const content: Body[] = [];
  if (msg.content) content.push({ type: 'text', text: String(msg.content) });
  for (const c of (msg.tool_calls ?? []) as Array<{ id: string; function: { name: string; arguments: string }; extra_content?: unknown }>) {
    keepSignature(c.id, c.extra_content);
    let input: unknown = {};
    try { input = JSON.parse(c.function.arguments || '{}'); } catch { /* arguments illisibles */ }
    content.push({ type: 'tool_use', id: c.id, name: c.function.name, input });
  }
  if (!content.length) content.push({ type: 'text', text: '' });
  return {
    id: `fallback_${Date.now()}`, type: 'message', role: 'assistant', model: `fallback:${model}`, content,
    stop_reason: (msg.tool_calls ?? []).length ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: data?.usage?.prompt_tokens ?? 0, output_tokens: data?.usage?.completion_tokens ?? 0 },
  };
}

let pickFallbackTools: typeof import('./agentic-fallback.js').pickFallbackTools = t => t;
let textToolCalls: typeof import('./agentic-fallback.js').textToolCalls = () => [];

/** 04/11 (Kouider : « il doit jamais mentir, jamais se tromper », option A) : question de culture générale / histoire / religion /
 * droit / santé / langue → seulement le gros Gemini ; s'il est saturé, Claude Haiku plutôt qu'un petit cerveau gratuit
 * (4 dates fausses sur la guerre d'Algérie au banc). Messages courts seulement (les consignes des tâches de fond sont longues). */
export function factualQuestion(text: string): boolean {
  if (!text || text.length > 400) return false;
  return /\b(histoire|historique|guerre|si[eè]cle|r[ée]volution|ind[ée]pendance|colonis|empire|roi|pr[ée]sident|religion|islam|coran|hadith|proph[eè]te|sourate|imam|ramadan|loi|droit|juridique|l[ée]gal|tribunal|code (civil|p[ée]nal|de la route)|amende|imp[oô]ts?|sant[ée]|maladie|sympt[oô]me|vaccin|grossesse|b[ée]b[ée]|traduis|tradui[st]|traduction|diff[ée]rence entre|c'?est quoi|qu'?est-ce que|qui (a|est|était|etait)|quand (a|est|était|etait)|en quelle ann[ée]e|capitale|g[ée]ograph|science|physique|chimie|biologie|grammaire|conjug|orthograph|synonyme|d[ée]finition|signifie|veut dire)\b/i.test(text);
}

async function freeBrain(body: Body, quality = false, strongOnly = false, fast = false): Promise<Response | null> {
  const { fallbackEndpoints, pickFallbackTools: pick, markFailure, markSuccess, isOutage, hedgedRace, visionFirst, needsDeepThought, warmPick, textToolCalls: ttc, clientOrder, noteClientBrain } = await import('./agentic-fallback.js');
  pickFallbackTools = pick;
  textToolCalls = ttc;
  const msgs = (body.messages ?? []) as Array<{ role: string; content: unknown }>;
  const hasImage = msgs.some(m => Array.isArray(m.content) && (m.content as Block[]).some(b => b.type === 'image'));
  const lastUser = blockText([...msgs].reverse().find(m => m.role === 'user')?.content);
  // 10/11 : FAST (scan de machine FORME) — une consigne longue n'est pas une demande de réflexion : 50 s d'attente à la salle
  const deep = !fast && (quality || needsDeepThought(lastUser));
  // 29/12 : un client attend sur WhatsApp / TikTok → on double un cerveau lent au bout de 6 s (57 s mesurées quand Google était saturé)
  const forClient = blockText(body.system).startsWith(CLIENT_BASE.slice(0, 60));
  // Course relais (29/10) : un cerveau lent ou en panne est doublé par le suivant, le 1er qui répond gagne
  // Tâche de fond simple sans outils (résumé, tri, classement) : Gemini « lite » d'abord → les gros Gemini gardent
  // leur quota du jour pour les conversations avec Kouider (29/10 : quota vide dès 8 h)
  const all = fallbackEndpoints();
  const light = !deep && !fast && !hasImage && !((body.tools ?? []) as unknown[]).length;
  // 02/11 : photo envoyée MAINTENANT (repas FORME, inspection…) → seulement des cerveaux qui voient ; un cerveau aveugle
  // inventait le contenu (calories/protéines fausses). Images plus anciennes de l'historique : ordre vision d'abord seulement.
  const lastU = [...msgs].reverse().find(m => m.role === 'user');
  const imageNow = Array.isArray(lastU?.content) && (lastU!.content as Block[]).some(b => b.type === 'image');
  const seeing = all.filter(e => e.vision);
  let eps = light ? [...all.filter(e => /lite/.test(e.model)), ...all.filter(e => !/lite/.test(e.model))]
    : imageNow && seeing.length ? seeing : visionFirst(all, hasImage);
  if (strongOnly) { eps = all.filter(e => e.key === 'gemini' && !/lite/.test(e.model)); if (!eps.length) return null; }
  if (forClient && !hasImage && !strongOnly) eps = clientOrder(eps);
  // 17/12 : modèle Gemini saturé (503) ou figé = ses autres clés sont sautées ce tour (avant : 5 clés × 30-60 s d'attente)
  const stuck = new Set<string>();
  // 30/12 : Decision 2 choisit les outils avant la course (même texte que toOpenAI, gardé en mémoire pour les tours suivants)
  if (((body.tools ?? []) as unknown[]).length > 60) await warmPick(toolPickText(toOpenAI({ ...body, tools: [] }, '').messages as Body[]), (body.tools as Anthropic.Tool[]).filter(t => t.input_schema));
  const race = await hedgedRace(eps, async (ep, signal) => {
    if (ep.key === 'gemini' && stuck.has(ep.model)) throw new Error(`${ep.model} sauté (saturé ou figé)`);
    try {
      const oai = toOpenAI(body, ep.model, !!ep.vision, ep.toolMax ?? 120, deep);
      // Groq : 8 000 tokens/min → descriptions d'outils raccourcies (61 outils = 8 500 tokens : 2e tour toujours refusé)
      if (ep.key === 'groq') for (const t of (oai.tools ?? []) as Body[]) t.function.description = String(t.function.description ?? '').slice(0, 200);
      // NVIDIA / OpenRouter : descriptions plafonnées (descMax)
      if (ep.descMax) for (const t of (oai.tools ?? []) as Body[]) t.function.description = String(t.function.description ?? '').slice(0, ep.descMax);
      const timeout = ep.key === 'groq' || ep.key === 'openai' ? 60_000 : ep.key === 'gemini' && !deep ? (fast ? 15_000 : 30_000) : 60_000;
      const post = () => fetch(ep.url, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${ep.apiKey}` },
        body: wellFormedJson(oai), signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
      let r = await post();
      const wait = Number(r.headers.get('retry-after') ?? NaN);
      if (ep.key === 'groq' && r.status === 429 && wait <= 30) {   // quota/minute : attendre vaut mieux que planter la tâche
        await new Promise(res => setTimeout(res, (wait + 1) * 1000));
        r = await post();
      }
      // 23/10 : quota du jour (429), surcharge (503) → modèle sauté 15 min au lieu d'être réessayé à chaque tour
      if (!r.ok) {
        const detail = await r.text().catch(() => '');
        if (r.status === 503) stuck.add(ep.model);
        if (ep.key !== 'groq' && ep.key !== 'openai' && isOutage(r.status, detail)) markFailure(ep.qid ?? ep.model, r.status, detail);
        throw new Error(`${r.status} ${detail.replace(/\s+/g, ' ').slice(0, 200)}`);
      }
      const out = toAnthropic(await r.json() as Body, ep.model, new Set(((oai.tools ?? []) as Body[]).map(t => String(t.function.name))));
      markSuccess(ep.qid ?? ep.model); if (forClient && ep.key === 'gemini') noteClientBrain(ep.model);
      console.warn(`[claude-secours] réponse servie par ${ep.key} (${ep.model})${deep ? ' — réflexion' : ''}`);
      return out;
    } catch (err) {
      if (!signal.aborted) {
        if (err instanceof Error && err.name === 'TimeoutError') stuck.add(ep.model);
        if (ep.key !== 'groq' && ep.key !== 'openai' && !(err instanceof Error && /^\d{3} /.test(err.message))) markFailure(ep.qid ?? ep.model);   // figé (gemini-flash-latest ne répondait plus du tout le 23/10)
        console.warn(`[claude-secours] ${ep.key}/${ep.model}:`, err instanceof Error ? err.message : err);
      }
      throw err;
    }
  }, ep => forClient ? 6_000 : ep.key === 'gemini' ? (deep ? 15_000 : 8_000) : 14_000, forClient ? 3 : 2);
  if ('error' in race) return null;
  return new Response(JSON.stringify(race.value), { status: 200, headers: { 'content-type': 'application/json' } });
}

// ── Mode économie (15/10/2026, Kouider : « le moins de frais possible ») ──
// Les appels NON streamés (tâches de fond) passent de Sonnet à Haiku (~20× moins cher), sauf ceux marqués QUALITY
// (mails aux prospects, conseiller business, inspections photo). Le chat (streamé) garde Sonnet.
// Interrupteur : app_kv « billing:eco » ('0' = coupé), page À PAYER. Activé par défaut.
export const QUALITY = { headers: { 'x-dz-quality': 'high' } } as const;
/** Reconnaissance simple où Kouider attend devant l'écran (photo de machine) : pas de réflexion longue, réponse en quelques secondes. */
export const FAST = { headers: { 'x-dz-fast': '1' } } as const;
let ecoCache: { on: boolean; at: number } = { on: true, at: 0 };
export let ecoDowngrades = 0;
async function ecoOn(): Promise<boolean> {
  if (Date.now() - ecoCache.at > 60_000) {
    try {
      const { kvGet } = await import('./app-store.js');
      ecoCache = { on: (await kvGet('billing:eco')) !== '0', at: Date.now() };
    } catch { ecoCache.at = Date.now(); }
  }
  return ecoCache.on;
}
export function setEcoCache(on: boolean): void { ecoCache = { on, at: Date.now() }; }
/** Haiku accepte ce corps ? (pas de réflexion forcée, seulement des outils « maison ») */
function ecoSafe(body: Body): boolean {
  if (body.thinking && body.thinking.type !== 'disabled') return false;
  return ((body.tools ?? []) as Body[]).every(t => !t.type || t.type === 'custom');
}

/** Origine d'un appel (fichier appelant, sinon début du prompt système) — pour savoir QUI consomme le crédit. */
function callerSource(body: Body): string {
  const frames = (new Error().stack ?? '').split('\n');
  // 29/11 : « ai-util » = 85 appels/jour sans savoir qui → on saute les fichiers-outils (ai-util, claude-api, media-util)
  // pour nommer le vrai job appelant ; s'il n'apparaît pas dans la pile, on garde le nom de l'outil.
  let wrapper = '';
  for (const f of frames) {
    const m = f.match(/src\/(?:integrations|queue|agents|conversation|api|notifications|bi|orchestrator|actions)\/(?:[\w-]+\/)*([\w-]+)\.(?:ts|js)/);
    if (!m || /anthropic-compat|cost-tracker/.test(m[1]!)) continue;
    if (/^(?:ai-util|claude-api|media-util)$/.test(m[1]!)) { wrapper ||= m[1]!; continue; }
    return wrapper ? `${m[1]}(${wrapper})` : m[1]!;
  }
  if (wrapper) return wrapper;
  const sys = Array.isArray(body.system) ? String((body.system as Body[])[0]?.text ?? '') : String(body.system ?? '');
  return `sys-${sys.replace(/\s+/g, ' ').trim().slice(0, 24)}` || 'inconnu';
}

export const compatFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  let parsed: Body | null = null;
  let quality = false;
  let fast = false;
  if (init?.body && typeof init.body === 'string' && /\/v1\/messages(\/count_tokens)?(\?|$)/.test(url)) {
    try {
      const body = JSON.parse(init.body) as Body;
      const headers = new Headers(init.headers);
      quality = headers.get('x-dz-quality') === 'high';
      headers.delete('x-dz-quality');
      fast = headers.get('x-dz-fast') === '1';
      headers.delete('x-dz-fast');
      if (!url.includes('count_tokens') && !body.stream && !quality && typeof body.model === 'string'
          && (MODEL_MAP[body.model] ?? body.model) === CLAUDE_MAIN && ecoSafe(body) && await ecoOn()) {
        body.model = CLAUDE_FAST;
        ecoDowngrades++;
      }
      const betas = adaptMessagesBody(body);
      if (url.includes('count_tokens')) { delete body.fallbacks; betas.length = 0; }
      else parsed = body;
      mergeBetas(headers, betas);
      init = { ...init, body: JSON.stringify(body, wholeJson), headers };
    } catch { /* corps non JSON : envoyé tel quel */ }
  }
  // Mode gratuit : jamais Claude. count_tokens estimé, le reste sur la chaîne gratuite.
  if (freeModeOn() && /\/v1\/messages/.test(url)) {
    const json = (status: number, data: Body) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('count_tokens')) return json(200, { input_tokens: Math.ceil(String(init?.body ?? '').length / 3.5) });
    const lastU = parsed ? blockText([...((parsed.messages ?? []) as Array<{ role: string; content: unknown }>)].reverse().find(m => m.role === 'user')?.content) : '';
    const factual = !!parsed && factualQuestion(lastU);
    // 27/11 : qui consomme le quota gratuit ? compteur par fichier appelant et par jour (billing claude_usage / free:calls:<jour>:<source>)
    if (parsed) { const src = callerSource(parsed); const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
      void import('../queue/queue.js').then(m => m.redis.incr(`free:calls:${day}:${src}`)).catch(() => {}); }
    let r = parsed ? await freeBrain(parsed, quality, factual && !fast, fast) : null;
    if (r) return parsed!.stream ? toSSE(await r.json() as Body) : r;
    // 🚑 04/11 soir : tout le gratuit est mort → Claude Haiku prend le relais sur TOUT (quota 'tout'), sinon 503 comme avant
    // (question de culture générale : gros Gemini saturé → Haiku ; sans secours possible, petits cerveaux en dernier recours)
    const rescue = !!parsed && await takeClaudeEmergency('tout');
    if (!rescue && factual) {
      r = await freeBrain(parsed!, quality, false, fast);
      if (r) return parsed!.stream ? toSSE(await r.json() as Body) : r;
    }
    if (!rescue || !parsed) {
      return json(503, { type: 'error', error: { type: 'overloaded_error', message: 'mode gratuit : aucun cerveau gratuit disponible pour le moment' } });
    }
    parsed.model = CLAUDE_FAST;
    delete parsed.fallbacks;
    parsed.thinking = { type: 'disabled' };                       // réglages Sonnet (réflexion, repli serveur) retirés pour Haiku
    parsed.output_config = { ...(parsed.output_config ?? {}), effort: 'low' };
    const h = new Headers(init?.headers);
    const b = (h.get('anthropic-beta') ?? '').split(',').map(x => x.trim()).filter(x => x && x !== FALLBACK_BETA);
    if (b.length) h.set('anthropic-beta', b.join(',')); else h.delete('anthropic-beta');
    init = { ...init, body: JSON.stringify(parsed, wholeJson), headers: h };
  }
  const canRescue = !!parsed && !parsed.stream;
  // Claude déjà connu comme coupé : on ne perd pas de temps, on revérifie toutes les 10 min
  if (canRescue && Date.now() < claudeDeadUntil) {
    const r = await freeBrain(parsed!);
    if (r) return r;
  }
  const src = parsed && !parsed.stream ? callerSource(parsed) : '';
  const res = await fetch(input, init);
  if (parsed && !parsed.stream && res.ok) {
    void res.clone().json().then((x: unknown) => {
      const j = x as Body;
      const u = j?.usage ?? {};
      return import('../monitoring/cost-tracker.js').then(c => c.trackTokenUsage(String(j?.model ?? parsed!.model), u.input_tokens ?? 0,
        u.output_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0, src));
    }).catch(() => {});
  }
  if (parsed && res.ok && claudeDeadUntil) {       // Claude remarche (recharge faite) → fin du mode secours
    claudeDeadUntil = 0;
    void import('./billing.js').then(b => b.clearClaudeOut()).catch(() => {});
  }
  if (!parsed || res.ok || res.status < 400 || res.status >= 500) return res;
  const text = await res.clone().text().catch(() => '');
  if (!isClaudeDead(res.status, text)) return res;
  claudeDeadUntil = Date.now() + 10 * 60_000;
  void import('./billing.js').then(b => b.markClaudeCreditOut(`${res.status} ${text.replace(/\s+/g, ' ').slice(0, 120)}`)).catch(() => {});
  if (!canRescue) return res;
  return (await freeBrain(parsed)) ?? res;
};

/** À utiliser à la place de `new Anthropic({ apiKey })` partout dans le backend. */
export function createAnthropic(apiKey: string = env.ANTHROPIC_API_KEY ?? ''): Anthropic {
  return new Anthropic({ apiKey, fetch: compatFetch });
}

/** Même réécriture pour les appels HTTP directs (axios) : renvoie corps + en-tête beta éventuel. */
export function adaptRawRequest(body: Body, headers: Record<string, string>): { body: Body; headers: Record<string, string> } {
  const b = JSON.parse(JSON.stringify(body)) as Body;
  const betas = adaptMessagesBody(b);
  const h = { ...headers };
  if (betas.length) {
    const cur = (h['anthropic-beta'] ?? '').split(',').map(s => s.trim()).filter(Boolean);
    h['anthropic-beta'] = [...new Set([...cur, ...betas])].join(',');
  }
  return { body: b, headers: h };
}

/** 26/11 : un pseudo comme « 𝒁𝒂𝒌𝒊 » coupé par un .slice() laisse une moitié d'emoji (surrogate seul) ; NVIDIA/OpenRouter (Rust)
 *  refusent alors TOUTE la requête (« unexpected end of hex escape »). JSON.stringify écrit ces moitiés en \udXXX : on les retire. */
export function wellFormedJson(v: unknown): string {
  return JSON.stringify(v).replace(/(?<!\\)\\ud[89a-f][0-9a-f]{2}/gi, '');
}
