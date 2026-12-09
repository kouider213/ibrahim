import { randomBytes, randomInt } from 'crypto';
import { kvGet, kvSet, kvDel } from './app-store.js';
import Anthropic from '@anthropic-ai/sdk';
import { createAnthropic } from './anthropic-compat.js';
import { hashPassword, checkPassword, sha256 } from '../auth/device-auth.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';

// DZARYX LOUEUR (09/12) — chaque agence de location a SON Dzaryx. Elle a déjà son site : on ne lui fait pas de site.
//  1) Une ligne de code sur son site → un assistant qui répond aux visiteurs dans leur langue (darija, français, arabe,
//     anglais), connaît SES voitures, prix et conditions, ne promet JAMAIS une dispo, et récupère la demande.
//  2) Son Dzaryx sur Telegram : chaque demande en direct avec la réponse WhatsApp déjà écrite (1 clic), son planning
//     par message (« résa Clio du 12 au 18 Ahmed 0550… »), le point du matin, les rappels et les relances.
//  3) Son appli (PWA servie par Railway) : demandes, planning, flotte et prix, conditions, installation.
// Données app_kv : dzl:agent:<id>, dzl:index, dzl:dem:<id>, dzl:resa:<id>, dzl:sess:<sha>, dzl:tg:<chatId>, dzl:code:<code>.
// Règles : rien d'inventé (seulement ce que l'agence a écrit), jamais « c'est disponible » au visiteur,
// le loueur envoie lui-même ses réponses WhatsApp (pas d'API Meta en V1).

export type Country = 'DZ' | 'FR';
export interface Car { id: string; name: string; category?: string; seats?: number; gearbox?: string; fuel?: string; price: number; active: boolean }
export interface Agent {
  id: string; name: string; city: string; country: Country; currency: string;
  whatsapp: string;               // numéro international, chiffres seulement (ex. 213550123456)
  email: string; site?: string; address?: string; hours?: string;
  places: string;                 // lieux de remise (« agence, aéroport d'Oran gratuit, livraison en ville 1000 DA »)
  conditions: string;             // texte libre de l'agence (âge, permis, caution, acompte, km, documents…)
  faq: string;                    // autres réponses de l'agence
  color: string; welcome?: string;
  cars: Car[];
  account: { email: string; pw: string };
  tg: { chats: number[]; code: string };
  status: 'demo' | 'live' | 'paused';
  billing?: { monthly: number; currency: string; paidUntil: string; setupPaid?: boolean };
  seq: number;                    // numéros D1, R1… pour parler au bot
  createdAt: string; demoUntil?: string; prospectEmail?: string;
}
export interface Demande {
  n: number; id: string; at: string; name?: string; phone?: string; car?: string; from?: string; to?: string; place?: string;
  lang: string; summary: string; draft: string; status: 'nouvelle' | 'repondue' | 'reservee' | 'perdue'; source: 'site' | 'telegram';
  remindedAt?: string; relancedAt?: string; answeredAt?: string; sid?: string;
}
export interface Resa {
  n: number; id: string; car: string; client: string; phone?: string; from: string; to: string; place?: string;
  price?: number; paid?: number; note?: string; status: 'prevue' | 'en_cours' | 'rendue' | 'annulee'; createdAt: string;
}

const A = (id: string) => `dzl:agent:${id}`;
const INDEX = 'dzl:index';
const DEM = (id: string) => `dzl:dem:${id}`;
const RESA = (id: string) => `dzl:resa:${id}`;
const SESSION_DAYS = 60;
const HAIKU = 'claude-haiku-5-5';
const anthropic = createAnthropic();
// Cerveau des loueurs : gratuit par défaut (règle « Dzaryx à 0 € ») ; « claude » seulement sur décision de Kouider
// (app_kv dzl:brain = claude) : Haiku direct, ≈ 0,2 centime par message, payé par l'abonnement du loueur.
let directClaude: Anthropic | null = null;
async function brainClient(): Promise<Anthropic> {
  if ((await kvGet('dzl:brain').catch(() => null)) !== 'claude' || !process.env['ANTHROPIC_API_KEY']) return anthropic;
  return (directClaude ??= new Anthropic({ apiKey: process.env['ANTHROPIC_API_KEY'] }));
}

export const API_BASE = () => process.env['PUBLIC_API_URL'] ?? 'https://ibrahim-backend-production.up.railway.app';
export const appUrl = (a: Agent) => `${API_BASE()}/api/dzaryx-loueur/app/${a.id}`;
export const widgetTag = (a: Agent) => `<script src="${API_BASE()}/api/dzaryx-loueur/w/${a.id}.js" async></script>`;
export const demoUrl = (a: Agent) => `${API_BASE()}/api/dzaryx-loueur/demo/${a.id}`;
export const botName = () => process.env['LOUEUR_BOT_USERNAME'] ?? '';
export const tgLink = (a: Agent) => (botName() ? `https://t.me/${botName()}?start=${a.tg.code}` : '');

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const todayIso = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);   // Alger/Paris en hiver = UTC+1
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/** 24 h = 1 jour : le jour du retour ne compte jamais (29/10 → 09/11 = 11 jours). */
export const rentalDays = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
const fmtDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : d ?? '?');
const money = (a: Agent, n?: number) => (n == null ? '' : `${n.toLocaleString('fr-FR')} ${a.currency}`);
export const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agence';

// ── Stockage ────────────────────────────────────────────────────────────────────────────────────
export async function getAgent(id: string): Promise<Agent | null> {
  if (!/^[a-z0-9-]{2,60}$/.test(id)) return null;
  const raw = await kvGet(A(id)).catch(() => null);
  return raw ? (JSON.parse(raw) as Agent) : null;
}
export async function saveAgent(a: Agent): Promise<void> {
  await kvSet(A(a.id), JSON.stringify(a));
  const idx = await listIds();
  if (!idx.includes(a.id)) await kvSet(INDEX, JSON.stringify([...idx, a.id]));
}
const listIds = async () => JSON.parse((await kvGet(INDEX).catch(() => null)) ?? '[]') as string[];
export async function listAgents(): Promise<Agent[]> {
  return (await Promise.all((await listIds()).map(getAgent))).filter((a): a is Agent => !!a);
}
export async function findAgent(name: string): Promise<Agent | null> {
  const q = slugify(name);
  const all = await listAgents();
  return all.find(a => a.id === q) ?? all.find(a => slugify(a.name).includes(q) || q.includes(slugify(a.name))) ?? null;
}
export async function listDemandes(id: string): Promise<Demande[]> { return JSON.parse((await kvGet(DEM(id)).catch(() => null)) ?? '[]') as Demande[]; }
async function saveDemandes(id: string, l: Demande[]) { await kvSet(DEM(id), JSON.stringify(l.slice(0, 400))); }
export async function listResas(id: string): Promise<Resa[]> { return JSON.parse((await kvGet(RESA(id)).catch(() => null)) ?? '[]') as Resa[]; }
async function saveResas(id: string, l: Resa[]) { await kvSet(RESA(id), JSON.stringify(l.slice(-1500))); }
function nextN(a: Agent): Promise<number> { return withLock(`seq:${a.id}`, () => nextNNow(a)); }
async function nextNNow(a: Agent): Promise<number> {
  // compteur à part : jamais réécrire toute la fiche de l'agence (un prix changé au même moment serait perdu)
  const cur = Number((await kvGet(`dzl:seq:${a.id}`).catch(() => null)) ?? a.seq ?? 0) || 0;
  a.seq = cur + 1;
  await kvSet(`dzl:seq:${a.id}`, String(a.seq));
  return a.seq;
}

// ── Profil de l'agence pour l'IA (seulement ce qu'elle a écrit) ──────────────────────────────────
export function profileText(a: Agent): string {
  const cars = a.cars.filter(c => c.active).map(c =>
    `• ${c.name}${c.category ? ` (${c.category})` : ''}${c.seats ? `, ${c.seats} places` : ''}${c.gearbox ? `, ${c.gearbox}` : ''}${c.fuel ? `, ${c.fuel}` : ''} — ${money(a, c.price)} / jour`).join('\n');
  return [
    `AGENCE : ${a.name} — location de voitures à ${a.city} (${a.country === 'DZ' ? 'Algérie' : 'France'})`,
    a.address ? `Adresse : ${a.address}` : '', a.hours ? `Horaires : ${a.hours}` : '',
    `WhatsApp de l'agence : +${a.whatsapp}`, a.site ? `Site : ${a.site}` : '',
    `VOITURES ET PRIX PAR JOUR :\n${cars || '(liste pas encore remplie)'}`,
    `LIEUX DE REMISE / LIVRAISON :\n${a.places || '(non précisé)'}`,
    `CONDITIONS DE LOCATION :\n${a.conditions || '(non précisées)'}`,
    a.faq ? `AUTRES INFOS DE L'AGENCE :\n${a.faq}` : '',
  ].filter(Boolean).join('\n');
}

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema; enum?: string[]; description?: string };
/** Exemple de forme JSON lisible par n'importe quel modèle (le cerveau gratuit de secours ignore output_config). */
const shapeOf = (sc: Schema): unknown => sc.type === 'object' ? Object.fromEntries(Object.entries(sc.properties ?? {}).map(([k, v]) => [k, shapeOf(v)]))
  : sc.type === 'array' ? [shapeOf(sc.items ?? {})] : sc.enum ? sc.enum.join('|') : `${sc.type}${sc.description ? ` (${sc.description})` : ''}`;
/** Complète ce qui manque (texte vide, false, liste vide) pour que le code ne casse jamais sur une réponse partielle. */
function fill(sc: Schema, v: unknown): unknown {
  if (sc.type === 'object') {
    const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(sc.properties ?? {}).map(([k, p]) => [k, o[k] === undefined || o[k] === null ? fill(p, undefined) : fill(p, o[k])]));
  }
  if (sc.type === 'array') return Array.isArray(v) ? v.map(x => fill(sc.items ?? {}, x)) : [];
  if (sc.type === 'string') return v == null ? '' : String(v);
  if (sc.type === 'number') return typeof v === 'number' ? v : Number(v) || (v === undefined ? undefined : 0);
  if (sc.type === 'boolean') return v === true || v === 'true';
  return v;
}
function parseLoose(text: string): unknown {
  const t = text.replace(/```(?:json)?/g, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

async function haikuJson<T>(system: string, messages: { role: 'user' | 'assistant'; content: string }[], schema: object, max = 700, tag = 'dzaryx-loueur'): Promise<T> {
  const sys = `${system}\n\nFORMAT : réponds UNIQUEMENT avec un objet JSON valide (aucun texte autour), de cette forme :\n${JSON.stringify(shapeOf(schema as Schema))}`;
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const msgs = attempt ? [...messages.slice(0, -1), { role: 'user' as const, content: `${messages.at(-1)!.content}\n\n(Réponds seulement avec le JSON demandé.)` }] : messages;
    const res = await (await brainClient()).messages.create({ model: HAIKU, max_tokens: max, system: sys, messages: msgs,
      output_config: { format: { type: 'json_schema', schema } } } as never) as unknown as
      { content: { type: string; text?: string }[]; usage?: { input_tokens: number; output_tokens: number }; model: string };
    if (res.usage) void import('../monitoring/cost-tracker.js').then(c => c.trackTokenUsage(res.model, res.usage!.input_tokens, res.usage!.output_tokens, 0, 0, tag)).catch(() => {});
    last = res.content.filter(c => c.type === 'text').map(c => c.text ?? '').join('');
    const v = parseLoose(last);
    if (v) return fill(schema as Schema, v) as T;
  }
  throw new Error(`réponse non JSON : ${last.slice(0, 120)}`);
}

// ── 1) L'assistant du site ────────────────────────────────────────────────────────────────────────
const CHAT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['reply', 'name', 'phone', 'car', 'from', 'to', 'place', 'lang', 'ready', 'summary'],
  properties: {
    reply: { type: 'string' }, name: { type: 'string' }, phone: { type: 'string' }, car: { type: 'string' },
    from: { type: 'string', description: 'AAAA-MM-JJ ou vide' }, to: { type: 'string', description: 'AAAA-MM-JJ ou vide' },
    place: { type: 'string' }, lang: { type: 'string', enum: ['fr', 'darija_latin', 'darija_ar', 'arabe', 'en'] },
    ready: { type: 'boolean' }, summary: { type: 'string' },
  },
};
interface ChatOut { reply: string; name: string; phone: string; car: string; from: string; to: string; place: string; lang: string; ready: boolean; summary: string }

function chatSystem(a: Agent): string {
  return `Tu es l'assistant du site de l'agence « ${a.name} ». Tu réponds aux VISITEURS du site (futurs clients). Nous sommes le ${todayIso()}.

${profileText(a)}

RÈGLES ABSOLUES :
- Réponds dans la langue ET l'alphabet du visiteur : darija algérienne en lettres latines si il écrit « salam khouya ch7al… », en arabe si il écrit en arabe, sinon français ou anglais. Darija d'ORAN, jamais marocaine.
- 1 à 3 phrases, chaleureux, simple, pas de liste à rallonge, pas de markdown.
- N'INVENTE RIEN : seulement les infos ci-dessus. Si la réponse n'y est pas → « je transmets votre question à l'agence, elle vous répond sur WhatsApp ».
- JAMAIS dire qu'une voiture est disponible ou réservée : « l'agence vérifie la disponibilité et vous confirme sur WhatsApp ».
- Prix : seulement ceux de la liste ; total = prix par jour × nombre de jours (le jour du retour ne compte pas : du 12 au 18 = 6 jours). Pas de remise inventée.
- Ton but : récupérer la DEMANDE. Demande naturellement, une chose à la fois : la voiture (ou le type), les dates de départ et de retour, le lieu de remise, le prénom et le numéro WhatsApp.
- Ne demande jamais de paiement, de photo de passeport ou de document dans le chat.
- Si on te demande qui tu es : l'assistant de ${a.name}.

Remplis aussi les champs de la demande avec ce que le visiteur a donné dans TOUTE la conversation (vide si inconnu, dates au format AAAA-MM-JJ, année la plus proche dans le futur). ready = true seulement quand tu as au moins le numéro de téléphone ET (les dates ou la voiture). summary = une phrase en français pour l'agence (ce qu'il veut, ses questions).`;
}

const chatRate = new Map<string, number[]>();
const DAY_CAP = { demo: 60, live: 600, paused: 0 } as const;

export async function widgetChat(id: string, raw: { sid?: unknown; message?: unknown; history?: unknown }, ip: string): Promise<{ reply: string; wa?: string; error?: string }> {
  const a = await getAgent(id);
  if (!a) return { reply: '', error: 'Assistant introuvable' };
  const wa = `https://wa.me/${a.whatsapp}`;
  if (a.status === 'paused' || (a.status === 'demo' && a.demoUntil && a.demoUntil < todayIso())) {
    return { reply: 'Écrivez-nous directement sur WhatsApp, nous vous répondons vite.', wa };
  }
  const message = str(raw.message, 600), sid = str(raw.sid, 40).replace(/[^a-zA-Z0-9-]/g, '');
  if (!message || sid.length < 8) return { reply: '', error: 'Message vide' };
  const now = Date.now();
  const recent = (chatRate.get(ip) ?? []).filter(t => now - t < 10 * 60_000);
  if (recent.length >= 25) return { reply: 'Vous écrivez très vite 🙂 Continuons sur WhatsApp.', wa };
  chatRate.set(ip, [...recent, now]);
  const dayKey = `dzl:cap:${id}:${todayIso()}`;
  const used = Number(await kvGet(dayKey).catch(() => '0')) || 0;
  if (used >= DAY_CAP[a.status]) return { reply: 'Écrivez-nous sur WhatsApp, nous vous répondons vite.', wa };
  await kvSet(dayKey, String(used + 1), 2 * 86_400);

  const history = (Array.isArray(raw.history) ? raw.history : []).slice(-10)
    .map(h => h as { role?: unknown; content?: unknown })
    .filter(h => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .map(h => ({ role: h.role as 'user' | 'assistant', content: String(h.content).slice(0, 600) }));
  while (history[0]?.role === 'assistant') history.shift();
  let out: ChatOut;
  try {
    const { langRule } = await import('./client-lang.js');
    out = await haikuJson<ChatOut>(`${chatSystem(a)}\n\n${langRule(message)}`, [...history, { role: 'user', content: message }], CHAT_SCHEMA, 600, 'dzaryx-loueur-site');
    out.reply = await inClientLang(out.reply, message);
  } catch (e) {
    console.error('[dzaryx-loueur] chat', e instanceof Error ? e.message : e);
    return { reply: 'Petit souci technique : écrivez-nous sur WhatsApp, on vous répond vite.', wa };
  }
  if (out.ready && out.phone.replace(/\D/g, '').length >= 8) {
    void recordDemande(a, sid, out, [...history, { role: 'user', content: message }]).catch(e => console.error('[dzaryx-loueur] demande', e instanceof Error ? e.message : e));
  }
  return { reply: out.reply.trim() || '…', wa };
}

// Un seul écrivain à la fois par agence (deux messages rapprochés du même client créaient deux demandes, l'une écrasée)
const locks = new Map<string, Promise<unknown>>();
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  locks.set(key, run);
  void run.finally(() => { if (locks.get(key) === run) locks.delete(key); }).catch(() => {});
  return run;
}

/** Le code vérifie la langue (le cerveau gratuit répond parfois en français à un message en arabe) et fait réécrire si besoin. */
async function inClientLang(reply: string, clientText: string): Promise<string> {
  const { replyMatches, detectClientLang, langLabel } = await import('./client-lang.js');
  if (!reply.trim() || clientText.replace(/[^\p{L}]/gu, '').length < 4 || replyMatches(clientText, reply)) return reply;
  const l = detectClientLang(clientText);
  try {
    const r = await haikuJson<{ text: string }>(
      `Réécris ce message en ${langLabel(l)} (même langue et même alphabet que le client). Même sens exact, mêmes chiffres, rien d'ajouté. Darija d'Oran, jamais marocaine.`,
      [{ role: 'user', content: `Client : « ${clientText} »\nMessage à réécrire : « ${reply} »` }],
      { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } }, 500, 'dzaryx-loueur-langue');
    return r.text.trim() && replyMatches(clientText, r.text) ? r.text.trim() : reply;
  } catch { return reply; }
}

/** Une demande du site : créée une fois par conversation, complétée ensuite ; le loueur est prévenu sur Telegram. */
function recordDemande(a: Agent, sid: string, o: ChatOut, convo: { role: string; content: string }[]): Promise<void> {
  return withLock(`dem:${a.id}`, () => recordDemandeNow(a, sid, o, convo));
}
async function recordDemandeNow(a: Agent, sid: string, o: ChatOut, convo: { role: string; content: string }[]): Promise<void> {
  const list = await listDemandes(a.id);
  const d0 = list.find(d => d.sid === sid);
  const iso = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const fields = { name: o.name || undefined, phone: o.phone.replace(/[^\d+]/g, ''), car: o.car || undefined,
    from: iso(o.from), to: iso(o.to), place: o.place || undefined, lang: o.lang, summary: o.summary };
  if (d0) {
    const changed = (['car', 'from', 'to', 'place', 'name'] as const).some(k => fields[k] && fields[k] !== d0[k]);
    Object.assign(d0, Object.fromEntries(Object.entries(fields).filter(([, v]) => v)));
    if (!changed) { await saveDemandes(a.id, list); return; }
    d0.draft = await draftReply(a, d0, convo).catch(() => d0.draft);
    await saveDemandes(a.id, list);
    await notifyDemande(a, d0, true);
    return;
  }
  const d: Demande = { n: await nextN(a), id: randomBytes(5).toString('hex'), at: new Date().toISOString(), sid, status: 'nouvelle', source: 'site', draft: '', ...fields };
  d.draft = await draftReply(a, d, convo).catch(() => '');
  list.unshift(d);
  await saveDemandes(a.id, list);
  await notifyDemande(a, d, false);
}

/** Voitures déjà prises sur ces dates d'après le planning du loueur (jamais dit au visiteur, seulement au loueur). */
export async function conflicts(a: Agent, car: string | undefined, from?: string, to?: string, skip?: string): Promise<Resa[]> {
  if (!car || !from || !to) return [];
  const key = slugify(car);
  return (await listResas(a.id)).filter(r => r.status !== 'annulee' && r.status !== 'rendue' && r.id !== skip &&
    (slugify(r.car).includes(key) || key.includes(slugify(r.car))) && r.from < to && from < r.to);
}

function availabilityLine(d: Demande, taken: Resa[]): string {
  if (!d.car || !d.from || !d.to) return '';
  if (!taken.length) return `🟢 D'après ton planning, ${d.car} est libre du ${fmtDay(d.from)} au ${fmtDay(d.to)}.`;
  return `🔴 ${d.car} est déjà prise : ${taken.map(r => `R${r.n} ${r.client} du ${fmtDay(r.from)} au ${fmtDay(r.to)}`).join(' ; ')}.`;
}

async function draftReply(a: Agent, d: Demande, convo: { role: string; content: string }[]): Promise<string> {
  const taken = await conflicts(a, d.car, d.from, d.to);
  const car = a.cars.find(c => d.car && slugify(d.car).includes(slugify(c.name)));
  const days = d.from && d.to ? rentalDays(d.from, d.to) : 0;
  const total = car && days ? `${days} jours × ${money(a, car.price)} = ${money(a, car.price * days)}` : '';
  const r = await haikuJson<{ draft: string }>(
    `Tu écris le message WhatsApp que l'agence « ${a.name} » va envoyer elle-même à un client qui a fait une demande sur son site. ` +
    `Écris dans la langue et l'alphabet du client (${d.lang}). Court (3-5 lignes), poli, chaleureux, signé « ${a.name} ». ` +
    `Rappelle sa demande (voiture, dates, lieu). ${taken.length ? 'La voiture est DÉJÀ PRISE sur ces dates : propose une autre voiture de la liste au même genre de prix, sans inventer de disponibilité.' : 'La voiture est libre d\'après le planning : écris qu\'elle est disponible et ce qu\'il faut pour confirmer, selon les conditions de l\'agence.'} ` +
    `${total ? `Prix : ${total}.` : ''} N'invente rien qui n'est pas dans les infos de l'agence.\n\n${profileText(a)}`,
    [{ role: 'user', content: `Conversation sur le site :\n${convo.map(m => `${m.role === 'user' ? 'Client' : 'Assistant'} : ${m.content}`).join('\n').slice(-3000)}\n\nDemande : ${JSON.stringify({ ...d, draft: undefined })}` }],
    { type: 'object', additionalProperties: false, required: ['draft'], properties: { draft: { type: 'string' } } }, 500, 'dzaryx-loueur-draft');
  return r.draft.trim();
}

const waLink = (phone: string | undefined, text: string) => {
  const p = (phone ?? '').replace(/\D/g, '').replace(/^0(?=[5-7]\d{8}$)/, '213');
  return p.length >= 8 ? `https://wa.me/${p}?text=${encodeURIComponent(text.slice(0, 1500))}` : '';
};

export function describeDemande(d: Demande): string {
  const days = d.from && d.to ? ` (${rentalDays(d.from, d.to)} j)` : '';
  return [`D${d.n} — ${d.name ?? 'Client'}${d.phone ? ` · ${d.phone}` : ''}`,
    d.car ? `🚗 ${d.car}` : '', d.from || d.to ? `📅 ${fmtDay(d.from)} → ${fmtDay(d.to)}${days}` : '', d.place ? `📍 ${d.place}` : '',
    d.summary ? `💬 ${d.summary}` : ''].filter(Boolean).join('\n');
}

async function notifyDemande(a: Agent, d: Demande, updated: boolean): Promise<void> {
  const taken = await conflicts(a, d.car, d.from, d.to);
  const text = `${updated ? '✏️ Demande complétée' : '🔔 Nouvelle demande sur ton site'}\n\n${describeDemande(d)}\n${availabilityLine(d, taken)}\n\n` +
    `✍️ Réponse prête :\n${d.draft || '(écris-lui sur WhatsApp)'}`;
  const link = waLink(d.phone, d.draft);
  await tellAgent(a, text, demandeButtons(d, link));
}

function demandeButtons(d: Demande, link: string): Btn[][] {
  return [
    ...(link ? [[{ text: '💬 Envoyer sur WhatsApp', url: link }]] : []),
    [{ text: '✅ Répondu', data: `d:${d.n}:repondue` }, { text: '📅 Réservé', data: `d:${d.n}:reservee` }, { text: '❌ Perdu', data: `d:${d.n}:perdue` }],
  ];
}

// ── 2) Telegram : le Dzaryx du loueur ──────────────────────────────────────────────────────────────
type Btn = { text: string; url?: string; data?: string };
const TG = () => process.env['LOUEUR_BOT_TOKEN'] ?? '';
export const tgReady = () => !!TG();
export const webhookSecret = () => sha256(`dzl:${TG()}`).slice(0, 32);

async function tgCall(method: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  if (!TG()) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json() as { ok: boolean; result?: Record<string, unknown>; description?: string };
    if (!j.ok) console.warn('[dzaryx-loueur] telegram', method, j.description);
    return j.result ?? null;
  } catch (e) { console.warn('[dzaryx-loueur] telegram', method, e instanceof Error ? e.message : e); return null; }
}
const keyboard = (rows?: Btn[][]) => rows?.length
  ? { reply_markup: { inline_keyboard: rows.map(r => r.map(b => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data }))) } } : {};
async function tgSend(chat: number, text: string, rows?: Btn[][]): Promise<void> {
  for (let i = 0; i < text.length; i += 3900) {
    const last = i + 3900 >= text.length;
    await tgCall('sendMessage', { chat_id: chat, text: text.slice(i, i + 3900), disable_web_page_preview: true, ...(last ? keyboard(rows) : {}) });
  }
}

/** Prévient le loueur : Telegram s'il est relié, sinon e-mail (jamais perdu). */
export async function tellAgent(a: Agent, text: string, rows?: Btn[][]): Promise<void> {
  if (tgReady() && a.tg.chats.length) { for (const c of a.tg.chats) await tgSend(c, text, rows); return; }
  if (a.status === 'demo') return;   // démo pas encore reliée : rien à envoyer au loueur
  try {
    const { sendEmail } = await import('./gmail.js');
    const links = (rows ?? []).flat().filter(b => b.url).map(b => `${b.text} : ${b.url}`).join('\n');
    await sendEmail('pro', { to: a.email, subject: `Dzaryx — ${text.split('\n')[0]!.replace(/^\W+/, '')}`,
      body: `${text}\n\n${links}\n\nVotre appli : ${appUrl(a)}\nPour recevoir tout ça sur Telegram : ${tgLink(a) || 'ouvrez votre appli → Installer'}\n\n— Dzaryx` });
  } catch (e) { console.warn('[dzaryx-loueur] e-mail', e instanceof Error ? e.message : e); }
}

export async function setWebhook(): Promise<string> {
  if (!tgReady()) return 'LOUEUR_BOT_TOKEN manquant';
  const r = await tgCall('setWebhook', { url: `${API_BASE()}/api/dzaryx-loueur/tg/${webhookSecret()}`, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
  if (!botName()) { const me = await tgCall('getMe', {}); if (me?.['username']) process.env['LOUEUR_BOT_USERNAME'] = String(me['username']); }
  return r ? 'ok' : 'échec';
}

interface TgUpdate {
  message?: { chat: { id: number }; from?: { first_name?: string }; text?: string; voice?: { file_id: string; mime_type?: string }; audio?: { file_id: string; mime_type?: string } };
  callback_query?: { id: string; data?: string; message?: { chat: { id: number }; message_id: number } };
}

export async function handleTgUpdate(u: TgUpdate): Promise<void> {
  if (u.callback_query) {
    const q = u.callback_query, chat = q.message?.chat.id;
    const a = chat ? await agentOfChat(chat) : null;
    const m = (q.data ?? '').match(/^d:(\d+):(repondue|reservee|perdue)$/);
    let answer = 'Pas compris';
    if (a && m) answer = await setDemandeStatus(a, Number(m[1]), m[2] as Demande['status']);
    await tgCall('answerCallbackQuery', { callback_query_id: q.id, text: answer.slice(0, 190) });
    if (a && m && chat) await tgSend(chat, answer);
    return;
  }
  const msg = u.message;
  if (!msg) return;
  const chat = msg.chat.id;
  let text = msg.text?.trim() ?? '';
  const start = text.match(/^\/start\s+([a-z0-9]{6,16})$/i);
  if (start) { await tgSend(chat, await linkChat(chat, start[1]!.toLowerCase())); return; }
  const a = await agentOfChat(chat);
  if (!a) {
    await tgSend(chat, 'Bonjour 👋 Je suis Dzaryx, l\'assistant des agences de location.\nPour me relier à votre agence, ouvrez le lien « Relier Telegram » de votre appli Dzaryx.');
    return;
  }
  const voice = msg.voice ?? msg.audio;
  if (voice) {
    text = await transcribeTg(voice.file_id, voice.mime_type ?? 'audio/ogg').catch(() => '');
    if (!text) { await tgSend(chat, 'Je n\'ai pas réussi à écouter le vocal, tu peux l\'écrire ?'); return; }
  }
  if (!text) { await tgSend(chat, 'Écris-moi ou envoie un vocal 🙂'); return; }
  if (/^\/(start|aide|help)$/i.test(text)) { await tgSend(chat, helpText(a)); return; }
  await tgCall('sendChatAction', { chat_id: chat, action: 'typing' });
  const reply = await ownerBrain(a, text).catch(e => { console.error('[dzaryx-loueur] cerveau', e instanceof Error ? e.message : e); return 'Petit souci, réessaie dans un instant.'; });
  await tgSend(chat, voice ? `🎙️ « ${text} »\n\n${reply}` : reply);
}

async function transcribeTg(fileId: string, mime: string): Promise<string> {
  const f = await tgCall('getFile', { file_id: fileId });
  if (!f?.['file_path']) return '';
  const buf = Buffer.from(await (await fetch(`https://api.telegram.org/file/bot${TG()}/${String(f['file_path'])}`)).arrayBuffer());
  if (buf.length > 15 * 1024 * 1024) return '';
  const { transcribeAudio } = await import('../api/routes/transcribe.js');
  return (await transcribeAudio(buf.toString('base64'), mime, undefined, true)).text.trim();
}

async function agentOfChat(chat: number): Promise<Agent | null> {
  const id = await kvGet(`dzl:tg:${chat}`).catch(() => null);
  const a = id ? await getAgent(id) : null;
  return a && a.tg.chats.includes(chat) ? a : null;
}

async function linkChat(chat: number, code: string): Promise<string> {
  const id = await kvGet(`dzl:code:${code}`).catch(() => null);
  const a = id ? await getAgent(id) : null;
  if (!a || a.tg.code !== code) return 'Ce lien n\'est plus valable. Ouvrez votre appli Dzaryx → « Relier Telegram ».';
  if (!a.tg.chats.includes(chat)) a.tg.chats = [...a.tg.chats, chat].slice(-5);   // patron + 4 employés max
  await saveAgent(a);
  await kvSet(`dzl:tg:${chat}`, a.id);
  if (a.status === 'demo') {
    void queueTelegramMessage(`🚗 Dzaryx Loueur : « ${a.name} » (${a.city}) vient de relier son Telegram à sa démo. Bon moment pour l'appeler.`).catch(() => {});
  }
  return `✅ C'est fait : je suis le Dzaryx de ${a.name}.\n\n${helpText(a)}`;
}

function helpText(a: Agent): string {
  return `Ce que je fais pour ${a.name} :\n` +
    `🔔 Chaque demande de ton site arrive ici, avec la réponse WhatsApp déjà écrite (1 clic).\n` +
    `📅 Ton planning par message ou par vocal :\n  « résa Clio 5 du 12 au 18 Ahmed 0550123456, aéroport, 6000 par jour »\n  « Ahmed a rendu la Clio » · « annule R4 » · « qui part demain ? »\n` +
    `📋 « mes demandes » · « D3 réservée » · « planning de la semaine » · « la Polo est libre du 20 au 25 ? »\n` +
    `💰 « passe la Clio à 5500 » · « combien j'ai fait ce mois ? »\n` +
    `☀️ Chaque matin à 8 h : départs, retours et demandes en attente. Je te rappelle les demandes sans réponse et les relances.`;
}

export async function setDemandeStatus(a: Agent, n: number, status: Demande['status']): Promise<string> {
  const list = await listDemandes(a.id);
  const d = list.find(x => x.n === n);
  if (!d) return `Je ne trouve pas la demande D${n}.`;
  d.status = status;
  if (status !== 'nouvelle' && !d.answeredAt) d.answeredAt = new Date().toISOString();
  await saveDemandes(a.id, list);
  const label = { nouvelle: 'remise en attente', repondue: 'répondue ✅', reservee: 'réservée 📅', perdue: 'perdue ❌' }[status];
  const tip = status === 'reservee' && d.car && d.from && d.to && !(await listResas(a.id)).some(r => r.note === `D${d.n}`)
    ? `\nJe l'ajoute au planning ? Dis « ajoute D${d.n} au planning »${d.from ? '' : ' avec les dates'}.` : '';
  return `D${n} (${d.name ?? 'client'}) : ${label}.${tip}`;
}

// Le cerveau du loueur : comprend le message, renvoie des opérations que le CODE exécute et vérifie.
const OPS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['ops', 'answer'],
  properties: {
    answer: { type: 'string', description: 'Réponse au loueur si ce n\'est pas une opération (question sur le planning, les chiffres…), sinon vide' },
    ops: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['op'],
      properties: {
        op: { type: 'string', enum: ['add_resa', 'update_resa', 'demande_status', 'demande_to_resa', 'car_price', 'car_add', 'car_active'] },
        n: { type: 'number', description: 'numéro R… ou D… concerné' },
        car: { type: 'string' }, client: { type: 'string' }, phone: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
        place: { type: 'string' }, price: { type: 'number', description: 'prix PAR JOUR' }, paid: { type: 'number' }, note: { type: 'string' },
        status: { type: 'string', enum: ['prevue', 'en_cours', 'rendue', 'annulee', 'nouvelle', 'repondue', 'reservee', 'perdue'] },
        active: { type: 'boolean' }, force: { type: 'boolean', description: 'true seulement si le loueur confirme malgré un conflit' },
      },
    } },
  },
};
interface Op { op: string; n?: number; car?: string; client?: string; phone?: string; from?: string; to?: string; place?: string; price?: number; paid?: number; note?: string; status?: string; active?: boolean; force?: boolean }

export async function ownerBrain(a: Agent, text: string): Promise<string> {
  const [resas, dems] = await Promise.all([listResas(a.id), listDemandes(a.id)]);
  const today = todayIso();
  const live = resas.filter(r => r.status !== 'annulee' && r.to >= addDays(today, -7)).slice(-120);
  const open = dems.filter(d => d.status === 'nouvelle' || d.status === 'repondue').slice(0, 40);
  const histKey = `dzl:hist:${a.id}`;
  const hist = JSON.parse((await kvGet(histKey).catch(() => null)) ?? '[]') as { role: 'user' | 'assistant'; content: string }[];
  const system = `Tu es Dzaryx, l'assistant personnel du patron de l'agence de location « ${a.name} ». Tu lui parles comme un bras droit : tutoiement, court, concret, en français (ou en darija s'il écrit en darija). Aujourd'hui : ${today}.

${profileText(a)}

PLANNING (R = réservation ; dates AAAA-MM-JJ ; du 12 au 18 = 6 jours, le jour du retour ne compte pas) :
${live.map(r => `R${r.n} ${r.car} — ${r.client}${r.phone ? ` ${r.phone}` : ''} du ${r.from} au ${r.to}${r.place ? ` (${r.place})` : ''}${r.price ? ` ${r.price}/j` : ''}${r.paid ? ` payé ${r.paid}` : ''} [${r.status}]`).join('\n') || '(vide)'}

DEMANDES EN COURS (D) :
${open.map(d => `D${d.n} [${d.status}] ${d.name ?? '?'} ${d.phone ?? ''} ${d.car ?? ''} ${d.from ?? ''}→${d.to ?? ''} ${d.summary}`).join('\n') || '(aucune)'}

Transforme son message en opérations (ops) si il veut CHANGER quelque chose : ajouter une réservation (add_resa : car = nom de la voiture de la liste, client, phone, from, to, place, price par jour, paid), la modifier ou dire qu'elle est partie/rendue/annulée (update_resa n + champs ou status en_cours/rendue/annulee), changer le statut d'une demande (demande_status n status), transformer une demande en réservation (demande_to_resa n + champs manquants), changer un prix (car_price car price), ajouter une voiture (car_add car price), retirer/remettre une voiture (car_active car active).
Ne remplis JAMAIS un champ que le patron n'a pas dit (lieu, téléphone, prix, payé) : laisse-le vide. Dates relatives (« demain », « samedi », « le 12 ») → AAAA-MM-JJ à partir d'aujourd'hui. Si une info OBLIGATOIRE manque (voiture, client, dates pour une résa) : pas d'op, demande-la dans answer.
Si c'est une QUESTION (qui part demain, voiture libre, chiffre du mois, demandes en attente…) : ops vide et réponds dans answer en lisant le planning ci-dessus, sans rien inventer ni ajouter (pas de lieu, d'heure ou de détail absent du planning). Une voiture est libre si aucune réservation non annulée/rendue ne chevauche les dates. Chiffre d'affaires = prix/jour × jours des réservations du mois (non annulées).
Pas de markdown (#, **). Emojis sobres.`;
  const out = await haikuJson<{ ops: Op[]; answer: string }>(system, [...hist.slice(-6), { role: 'user', content: text }], OPS_SCHEMA, 900, 'dzaryx-loueur-patron');
  const done: string[] = [];
  for (const op of out.ops ?? []) done.push(await runOp(a, op));
  const reply = [out.answer?.trim(), ...done].filter(Boolean).join('\n') || 'Compris.';
  await kvSet(histKey, JSON.stringify([...hist, { role: 'user', content: text }, { role: 'assistant', content: reply }].slice(-10)), 3 * 86_400);
  return reply;
}

const findCar = (a: Agent, name?: string) => {
  if (!name) return undefined;
  const k = slugify(name);
  return a.cars.find(c => slugify(c.name) === k) ?? a.cars.find(c => slugify(c.name).includes(k) || k.includes(slugify(c.name)));
};
const isDay = (s?: string): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function addResa(a: Agent, o: Op, force = false): Promise<string> {
  return withLock(`resa:${a.id}`, () => addResaNow(a, o, force));
}
async function addResaNow(a: Agent, o: Op, force: boolean): Promise<string> {
  const car = findCar(a, o.car);
  const carName = car?.name ?? str(o.car, 80);
  if (!carName || !str(o.client, 80) || !isDay(o.from) || !isDay(o.to)) return '⚠️ Il me faut la voiture, le nom du client et les dates.';
  if (o.to <= o.from) return '⚠️ La date de retour doit être après la date de départ.';
  const clash = await conflicts(a, carName, o.from, o.to);
  if (clash.length && !force) return `⚠️ Pas ajouté : ${carName} est déjà prise (${clash.map(r => `R${r.n} ${r.client} ${fmtDay(r.from)}→${fmtDay(r.to)}`).join(', ')}). Dis « ajoute quand même » si c'est voulu.`;
  const price = o.price ?? car?.price;
  const r: Resa = { n: await nextN(a), id: randomBytes(5).toString('hex'), car: carName, client: str(o.client, 80), ...(o.phone ? { phone: str(o.phone, 30) } : {}),
    from: o.from, to: o.to, ...(o.place ? { place: str(o.place, 100) } : {}), ...(price ? { price } : {}), ...(o.paid ? { paid: o.paid } : {}),
    ...(o.note ? { note: str(o.note, 200) } : {}), status: o.from <= todayIso() ? 'en_cours' : 'prevue', createdAt: new Date().toISOString() };
  const list = await listResas(a.id);
  list.push(r);
  await saveResas(a.id, list);
  const days = rentalDays(r.from, r.to);
  return `✅ R${r.n} ajoutée : ${r.car} — ${r.client}, du ${fmtDay(r.from)} au ${fmtDay(r.to)} (${days} j)${price ? ` = ${money(a, price * days)}` : ''}${r.paid ? `, payé ${money(a, r.paid)}` : ''}.`;
}

async function runOp(a: Agent, o: Op): Promise<string> {
  switch (o.op) {
    case 'add_resa': return addResa(a, o, !!o.force);
    case 'demande_to_resa': {
      const d = (await listDemandes(a.id)).find(x => x.n === o.n);
      if (!d) return `⚠️ Demande D${o.n} introuvable.`;
      const res = await addResa(a, { op: 'add_resa', car: o.car ?? d.car, client: o.client ?? d.name ?? 'Client', phone: o.phone ?? d.phone,
        from: o.from ?? d.from, to: o.to ?? d.to, place: o.place ?? d.place, price: o.price, paid: o.paid, note: `D${d.n}` }, !!o.force);
      if (res.startsWith('✅')) await setDemandeStatus(a, d.n, 'reservee');
      return res;
    }
    case 'update_resa': {
      const list = await listResas(a.id);
      const r = list.find(x => x.n === o.n);
      if (!r) return `⚠️ Réservation R${o.n} introuvable.`;
      const next = { ...r, ...(o.car ? { car: findCar(a, o.car)?.name ?? o.car } : {}), ...(isDay(o.from) ? { from: o.from } : {}), ...(isDay(o.to) ? { to: o.to } : {}),
        ...(o.client ? { client: o.client } : {}), ...(o.phone ? { phone: o.phone } : {}), ...(o.place ? { place: o.place } : {}),
        ...(o.price ? { price: o.price } : {}), ...(o.paid != null ? { paid: o.paid } : {}), ...(o.note ? { note: o.note } : {}),
        ...(o.status && ['prevue', 'en_cours', 'rendue', 'annulee'].includes(o.status) ? { status: o.status as Resa['status'] } : {}) };
      if (next.to <= next.from) return '⚠️ La date de retour doit être après la date de départ.';
      if ((next.car !== r.car || next.from !== r.from || next.to !== r.to) && !o.force) {
        const clash = await conflicts(a, next.car, next.from, next.to, r.id);
        if (clash.length) return `⚠️ Pas changé : ${next.car} est déjà prise (${clash.map(x => `R${x.n} ${x.client} ${fmtDay(x.from)}→${fmtDay(x.to)}`).join(', ')}).`;
      }
      Object.assign(r, next);
      await saveResas(a.id, list);
      return `✅ R${r.n} : ${r.car} — ${r.client}, ${fmtDay(r.from)} → ${fmtDay(r.to)} [${{ prevue: 'prévue', en_cours: 'en cours', rendue: 'rendue', annulee: 'annulée' }[r.status]}].`;
    }
    case 'demande_status':
      return o.n && o.status && ['nouvelle', 'repondue', 'reservee', 'perdue'].includes(o.status) ? setDemandeStatus(a, o.n, o.status as Demande['status']) : '⚠️ Quelle demande ?';
    case 'car_price': {
      const fresh = (await getAgent(a.id))!; const c = findCar(fresh, o.car);
      if (!c || !o.price || o.price <= 0) return `⚠️ Je ne trouve pas « ${o.car ?? '?'} » dans ta flotte.`;
      c.price = Math.round(o.price); await saveAgent(fresh); Object.assign(a, fresh);
      return `✅ ${c.name} passe à ${money(a, c.price)} / jour (l'assistant du site le dit tout de suite).`;
    }
    case 'car_add': {
      const fresh = (await getAgent(a.id))!;
      if (!o.car || !o.price) return '⚠️ Donne-moi le nom de la voiture et son prix par jour.';
      if (findCar(fresh, o.car) && slugify(findCar(fresh, o.car)!.name) === slugify(o.car)) return `${o.car} est déjà dans ta flotte.`;
      fresh.cars.push({ id: randomBytes(4).toString('hex'), name: str(o.car, 60), price: Math.round(o.price), active: true });
      await saveAgent(fresh); Object.assign(a, fresh);
      return `✅ ${o.car} ajoutée à ${money(a, o.price)} / jour.`;
    }
    case 'car_active': {
      const fresh = (await getAgent(a.id))!; const c = findCar(fresh, o.car);
      if (!c) return `⚠️ Je ne trouve pas « ${o.car ?? '?'} ».`;
      c.active = o.active !== false; await saveAgent(fresh); Object.assign(a, fresh);
      return c.active ? `✅ ${c.name} est de nouveau proposée sur le site.` : `✅ ${c.name} n'est plus proposée sur le site.`;
    }
  }
  return '';
}

// ── Point du matin, rappels, relances ─────────────────────────────────────────────────────────────
export async function morningBrief(a: Agent): Promise<string> {
  const today = todayIso(), tomorrow = addDays(today, 1);
  const resas = (await listResas(a.id)).filter(r => r.status !== 'annulee');
  const dems = await listDemandes(a.id);
  const line = (r: Resa) => `  R${r.n} ${r.car} — ${r.client}${r.phone ? ` ${r.phone}` : ''}${r.place ? ` · ${r.place}` : ''}`;
  const dep = resas.filter(r => r.from === today && r.status === 'prevue'), ret = resas.filter(r => r.to === today && r.status !== 'rendue');
  const late = resas.filter(r => r.to < today && r.status === 'en_cours');
  const depT = resas.filter(r => r.from === tomorrow), waiting = dems.filter(d => d.status === 'nouvelle');
  const unpaid = resas.filter(r => r.from <= today && r.status !== 'rendue' && r.price && (r.paid ?? 0) < r.price * rentalDays(r.from, r.to));
  const parts = [`☀️ Bonjour ! Le point de ${a.name} — ${fmtDay(today)}`,
    dep.length ? `🚗 Départs aujourd'hui :\n${dep.map(line).join('\n')}` : '🚗 Aucun départ aujourd\'hui.',
    ret.length ? `🔁 Retours aujourd'hui :\n${ret.map(line).join('\n')}` : '',
    late.length ? `⏰ En retard (retour dépassé) :\n${late.map(r => `${line(r)} — prévu le ${fmtDay(r.to)}`).join('\n')}` : '',
    depT.length ? `📅 Demain :\n${depT.map(line).join('\n')}` : '',
    unpaid.length ? `💰 Reste à encaisser : ${unpaid.map(r => `R${r.n} ${r.client} ${money(a, r.price! * rentalDays(r.from, r.to) - (r.paid ?? 0))}`).join(', ')}` : '',
    waiting.length ? `🔔 ${waiting.length} demande${waiting.length > 1 ? 's' : ''} sans réponse : ${waiting.slice(0, 6).map(d => `D${d.n} ${d.name ?? ''} ${d.car ?? ''}`.trim()).join(', ')}` : '',
  ];
  return parts.filter(Boolean).join('\n\n');
}

const hourDz = () => Number(new Date(Date.now() + 3600_000).toISOString().slice(11, 13));

/** Toutes les 15 min (7h-23h) : demandes sans réponse depuis 1 h → rappel ; répondues sans suite depuis 2 j (≤ 7 j) → relance
 *  prête ; 8h → point du matin ; démos expirées. */
export async function jobDzaryxLoueur(): Promise<string> {
  const h = hourDz(), now = Date.now(), today = todayIso();
  let n = 0;
  for (const a of await listAgents()) {
    if (a.status === 'paused') continue;
    if (a.status === 'demo' && a.demoUntil && a.demoUntil < today) continue;
    if (h === 8 && (await kvGet(`dzl:brief:${a.id}:${today}`).catch(() => null)) == null && a.tg.chats.length) {
      await kvSet(`dzl:brief:${a.id}:${today}`, '1', 2 * 86_400);
      await tellAgent(a, await morningBrief(a)); n++;
    }
    if (h < 8 || h >= 23) continue;
    const list = await listDemandes(a.id);
    let changed = false;
    for (const d of list) {
      const age = now - Date.parse(d.at);
      if (d.status === 'nouvelle' && !d.remindedAt && age > 3600_000 && age < 2 * 86_400_000) {
        d.remindedAt = new Date().toISOString(); changed = true; n++;
        await tellAgent(a, `⏳ ${d.name ?? 'Un client'} attend ta réponse depuis ${Math.round(age / 3600_000)} h.\n\n${describeDemande(d)}\n\n✍️ ${d.draft}`, demandeButtons(d, waLink(d.phone, d.draft)));
      }
      const since = d.answeredAt ? now - Date.parse(d.answeredAt) : 0;
      if (d.status === 'repondue' && !d.relancedAt && since > 2 * 86_400_000 && now - Date.parse(d.at) < 7 * 86_400_000) {
        d.relancedAt = new Date().toISOString(); changed = true; n++;
        const text = await relanceText(a, d).catch(() => '');
        if (text) await tellAgent(a, `🔁 Relance possible : ${d.name ?? 'client'} (D${d.n}) n'a pas réservé.\n\n✍️ ${text}`, demandeButtons(d, waLink(d.phone, text)));
      }
    }
    if (changed) await saveDemandes(a.id, list);
  }
  return `${n} message(s)`;
}

async function relanceText(a: Agent, d: Demande): Promise<string> {
  const r = await haikuJson<{ text: string }>(
    `Écris une relance WhatsApp courte (2-3 lignes), polie, jamais insistante, que l'agence « ${a.name} » envoie à un client qui avait demandé une voiture et n'a pas encore réservé. Langue et alphabet du client : ${d.lang}. N'invente aucune remise ni disponibilité. Signe « ${a.name} ».`,
    [{ role: 'user', content: describeDemande(d) }],
    { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } }, 300, 'dzaryx-loueur-relance');
  return r.text.trim();
}

// ── Espace (appli) du loueur ──────────────────────────────────────────────────────────────────────
const PW = 'abcdefghjkmnpqrstuvwxyz23456789';
const newPassword = () => Array.from({ length: 10 }, () => PW[randomInt(PW.length)]).join('');
const newCode = () => randomBytes(5).toString('hex');
const loginFail = new Map<string, { n: number; until: number }>();

export async function login(id: string, email: string, pw: string, ip: string): Promise<string | null> {
  const k = `${id}|${ip}`, f = loginFail.get(k);
  if (f && f.n >= 8 && f.until > Date.now()) throw new Error('Trop d\'essais. Réessayez dans 15 minutes.');
  const a = await getAgent(id);
  if (!a || a.account.email !== email.trim().toLowerCase() || !checkPassword(pw, a.account.pw)) {
    loginFail.set(k, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 15 * 60_000 });
    return null;
  }
  loginFail.delete(k);
  return newSession(a.id);
}
async function newSession(id: string, hours = SESSION_DAYS * 24): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const epoch = Number((await kvGet(`dzl:epoch:${id}`).catch(() => '0')) ?? '0');
  await kvSet(`dzl:sess:${sha256(token)}`, JSON.stringify({ id, epoch }), hours * 3600);
  return token;
}
export async function sessionAgent(token: string): Promise<Agent | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const s = JSON.parse((await kvGet(`dzl:sess:${sha256(token)}`).catch(() => null)) ?? 'null') as { id: string; epoch: number } | null;
  if (!s || s.epoch !== Number((await kvGet(`dzl:epoch:${s.id}`).catch(() => '0')) ?? '0')) return null;
  return getAgent(s.id);
}
export async function logout(token: string): Promise<void> { await kvDel(`dzl:sess:${sha256(token)}`); }
export async function changePassword(a: Agent, oldPw: string, newPw: string): Promise<string | null> {
  if (!checkPassword(oldPw, a.account.pw)) return 'Ancien mot de passe incorrect.';
  if (newPw.length < 8) return 'Au moins 8 caractères.';
  a.account.pw = hashPassword(newPw); await saveAgent(a); return null;
}
/** Kouider ouvre l'appli d'un loueur sans son mot de passe (2 h). */
export async function staffLink(a: Agent): Promise<string> { return `${appUrl(a)}#k=${await newSession(a.id, 2)}`; }

/** Ce que l'appli montre et modifie (jamais le mot de passe). */
export const publicProfile = (a: Agent) => ({
  id: a.id, name: a.name, city: a.city, country: a.country, currency: a.currency, whatsapp: a.whatsapp, email: a.email, site: a.site ?? '',
  address: a.address ?? '', hours: a.hours ?? '', places: a.places, conditions: a.conditions, faq: a.faq, color: a.color, welcome: a.welcome ?? '',
  cars: a.cars, status: a.status, demoUntil: a.demoUntil ?? null, tgLinked: a.tg.chats.length > 0, tgLink: tgLink(a), widget: widgetTag(a), demo: demoUrl(a),
});

export function applyEdit(a: Agent, raw: Record<string, unknown>): string | null {
  const s = (k: string, max: number) => (typeof raw[k] === 'string' ? (raw[k] as string).trim().slice(0, max) : undefined);
  const name = s('name', 80); if (name !== undefined) { if (name.length < 2) return 'Le nom de l\'agence est obligatoire.'; a.name = name; }
  const wa = s('whatsapp', 30); if (wa !== undefined) { const d = normPhone(wa, a.country); if (d.length < 9) return 'Numéro WhatsApp invalide.'; a.whatsapp = d; }
  for (const k of ['city', 'site', 'address', 'hours', 'welcome'] as const) { const v = s(k, 200); if (v !== undefined) (a as unknown as Record<string, unknown>)[k] = v; }
  for (const k of ['places', 'conditions', 'faq'] as const) { const v = s(k, 4000); if (v !== undefined) a[k] = v; }
  const color = s('color', 7); if (color && /^#[0-9a-fA-F]{6}$/.test(color)) a.color = color;
  if (Array.isArray(raw['cars'])) {
    const cars: Car[] = [];
    for (const c of (raw['cars'] as unknown[]).slice(0, 80)) {
      const o = c as Record<string, unknown>;
      const nm = str(o['name'], 60), price = Math.round(Number(o['price']));
      if (!nm) continue;
      if (!(price > 0)) return `Prix manquant pour ${nm}.`;
      cars.push({ id: str(o['id'], 12) || randomBytes(4).toString('hex'), name: nm, price, active: o['active'] !== false,
        ...(str(o['category'], 40) ? { category: str(o['category'], 40) } : {}), ...(Number(o['seats']) > 0 ? { seats: Math.min(20, Math.round(Number(o['seats']))) } : {}),
        ...(str(o['gearbox'], 20) ? { gearbox: str(o['gearbox'], 20) } : {}), ...(str(o['fuel'], 20) ? { fuel: str(o['fuel'], 20) } : {}) });
    }
    a.cars = cars;
  }
  return null;
}

export function normPhone(raw: string, country: Country): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = (country === 'DZ' ? '213' : '33') + d.slice(1);
  return d;
}

// ── Création (par Kouider, ou démo automatique depuis la page) ──────────────────────────────────────
export async function createAgent(input: { name: string; city: string; country?: Country; email: string; whatsapp?: string; site?: string; status?: Agent['status'] }): Promise<{ agent: Agent; password: string }> {
  const country: Country = input.country === 'FR' ? 'FR' : 'DZ';
  let id = slugify(`${input.name}-${input.city}`);
  for (let i = 2; await getAgent(id); i++) id = `${slugify(`${input.name}-${input.city}`)}-${i}`;
  const password = newPassword(), code = newCode();
  const a: Agent = {
    id, name: input.name.trim(), city: input.city.trim(), country, currency: country === 'DZ' ? 'DA' : '€',
    whatsapp: normPhone(input.whatsapp ?? '', country), email: input.email.trim().toLowerCase(), ...(input.site ? { site: input.site } : {}),
    places: '', conditions: '', faq: '', color: '#0f766e', cars: [],
    account: { email: input.email.trim().toLowerCase(), pw: hashPassword(password) }, tg: { chats: [], code },
    status: input.status ?? 'live', seq: 0, createdAt: new Date().toISOString(),
    ...(input.status === 'demo' ? { demoUntil: addDays(todayIso(), 14) } : {}),
  };
  await saveAgent(a);
  await kvSet(`dzl:code:${code}`, id);
  return { agent: a, password };
}

/** Lit le site existant de l'agence (texte) et remplit voitures / prix / conditions / lieux. Rien d'inventé : vide si absent. */
export async function fillFromSite(a: Agent, url: string): Promise<string> {
  const u = /^https?:\/\//.test(url) ? url : `https://${url}`;
  let html = '';
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; DzaryxBot/1.0)' }, signal: AbortSignal.timeout(15_000) });
    html = await r.text();
  } catch { return 'site illisible'; }
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').slice(0, 24_000);
  if (text.length < 200) return 'site trop vide (fait en JavaScript ?)';
  const r = await haikuJson<{ cars: { name: string; price: number; category: string }[]; places: string; conditions: string; faq: string; whatsapp: string; address: string; hours: string; currency: string }>(
    'Tu lis le texte du site d\'une agence de location de voitures et tu recopies UNIQUEMENT ce qui y est écrit : voitures avec prix PAR JOUR (nombre), lieux de remise/livraison, conditions (âge, permis, caution, acompte, kilométrage, documents, paiement), autres infos utiles, numéro WhatsApp/téléphone, adresse, horaires, monnaie (DA, €…). Ce qui n\'est pas écrit = vide (ou liste vide). Jamais inventer.',
    [{ role: 'user', content: text }],
    { type: 'object', additionalProperties: false, required: ['cars', 'places', 'conditions', 'faq', 'whatsapp', 'address', 'hours', 'currency'],
      properties: { cars: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'price', 'category'], properties: { name: { type: 'string' }, price: { type: 'number' }, category: { type: 'string' } } } },
        places: { type: 'string' }, conditions: { type: 'string' }, faq: { type: 'string' }, whatsapp: { type: 'string' }, address: { type: 'string' }, hours: { type: 'string' }, currency: { type: 'string' } } },
    3000, 'dzaryx-loueur-lecture');
  a.cars = r.cars.filter(c => c.name && c.price > 0).slice(0, 60).map(c => ({ id: randomBytes(4).toString('hex'), name: c.name.slice(0, 60), price: Math.round(c.price), active: true, ...(c.category ? { category: c.category.slice(0, 40) } : {}) }));
  if (r.places) a.places = r.places; if (r.conditions) a.conditions = r.conditions; if (r.faq) a.faq = r.faq;
  if (r.address) a.address = r.address; if (r.hours) a.hours = r.hours;
  if (r.whatsapp && !a.whatsapp) a.whatsapp = normPhone(r.whatsapp, a.country);
  if (/€|eur/i.test(r.currency)) a.currency = '€'; else if (/da|dzd|dinar/i.test(r.currency)) a.currency = 'DA';
  a.site = u;
  await saveAgent(a);
  return `${a.cars.length} voiture(s) lue(s) sur le site`;
}

// ── Demande de démo depuis la page Pack (le loueur donne son site) ──────────────────────────────────
const demoRate = new Map<string, number[]>();
export async function requestDemo(raw: Record<string, unknown>, ip: string): Promise<{ ok: boolean; msg: string }> {
  if (str(raw['website'])) return { ok: true, msg: 'Merci !' };
  if (Number(raw['elapsed']) < 3000) return { ok: true, msg: 'Merci !' };
  const agence = str(raw['agence'], 80), ville = str(raw['ville'], 60), email = str(raw['email'], 120).toLowerCase();
  const site = str(raw['site'], 200), phone = str(raw['phone'], 30), country: Country = str(raw['pays'], 2).toUpperCase() === 'FR' ? 'FR' : 'DZ';
  if (agence.length < 2 || ville.length < 2) return { ok: false, msg: 'Indiquez le nom de votre agence et votre ville.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, msg: 'Indiquez une adresse e-mail valide : votre Dzaryx arrive par e-mail.' };
  if (!/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(site)) return { ok: false, msg: 'Indiquez l\'adresse de votre site (ou votre page Facebook / Instagram).' };
  const now = Date.now(), recent = (demoRate.get(ip) ?? []).filter(t => now - t < 86_400_000);
  if (recent.length >= 3) return { ok: false, msg: 'Vous avez déjà fait une demande aujourd\'hui : regardez vos e-mails.' };
  demoRate.set(ip, [...recent, now]);
  const dayKey = `dzl:demos:${todayIso()}`, today = Number(await kvGet(dayKey).catch(() => '0')) || 0;
  if (today >= 15) {
    void queueTelegramMessage(`🚗 Dzaryx Loueur : démo demandée par « ${agence} » (${ville}, ${email}, ${site}) NON faite — déjà 15 aujourd'hui.`).catch(() => {});
    return { ok: true, msg: 'Merci ! Nous préparons votre Dzaryx et vous l\'envoyons par e-mail très vite.' };
  }
  await kvSet(dayKey, String(today + 1), 2 * 86_400);
  void (async () => {
    const { agent: a, password } = await createAgent({ name: agence, city: ville, country, email, whatsapp: phone, site, status: 'demo' });
    const read = await fillFromSite(a, site).catch(e => `lecture impossible (${e instanceof Error ? e.message : e})`);
    const { sendEmail } = await import('./gmail.js');
    await sendEmail('pro', { to: email, subject: `Votre Dzaryx — ${agence}`, fromName: 'Dzaryx',
      body: `Bonjour,\n\nVotre assistant Dzaryx est prêt, avec les voitures et les conditions lues sur votre site (${site}).\n\n` +
        `1) Essayez-le comme un client : ${demoUrl(a)}\n   (écrivez-lui en darija, en français ou en arabe)\n\n` +
        `2) Votre appli pour corriger vos voitures, prix et conditions : ${appUrl(a)}\n   E-mail : ${email}\n   Mot de passe : ${password}\n\n` +
        `3) Recevez vos demandes sur Telegram : ${tgLink(a) || 'dans votre appli, bouton « Relier Telegram »'}\n\n` +
        `Démo gratuite 14 jours. Pour le mettre sur votre site, il suffit d'une ligne de code : nous l'installons pour vous.\n\n— Dzaryx, pour ${agence}` });
    void queueTelegramMessage(`🚗 Dzaryx Loueur — nouvelle démo : ${agence} (${ville}, ${country})\n✉️ ${email}${phone ? `\n📞 ${phone}` : ''}\n🌐 ${site}\n📖 ${read}\nDémo : ${demoUrl(a)}\nEnvoyée par mail. Dis « ouvre le Dzaryx de ${agence} » pour voir son appli.`).catch(() => {});
    emitProactive(`Dzaryx Loueur : démo pour ${agence}.`, 'info', `Nouvelle démo Dzaryx Loueur : ${agence}`, 'kouider', 'demarchage');
    const { addProspect } = await import('./prospects.js');
    await addProspect({ company: agence, segment: 'site_web', email, ...(phone ? { phone } : {}), city: ville, source: 'page Dzaryx Loueur',
      notes: `loueur avec site (${site}) — a demandé son Dzaryx lui-même (démo ${a.id}).` }).catch(() => {});
  })().catch(e => void queueTelegramMessage(`⚠️ Démo Dzaryx Loueur pour « ${agence} » ratée : ${e instanceof Error ? e.message : e}`).catch(() => {}));
  return { ok: true, msg: 'C\'est parti ! Dzaryx lit votre site et prépare votre assistant : vous le recevez par e-mail d\'ici quelques minutes.' };
}

// ── Outil de Kouider (manage_client_site action=loueur_*) ──────────────────────────────────────────
export async function manageDzaryxLoueur(action: string, input: Record<string, unknown>): Promise<string> {
  const name = str(input['site'], 80) || str(input['agence'], 80);
  if (action === 'loueur_list') {
    const all = await listAgents();
    if (!all.length) return 'Aucun Dzaryx Loueur pour l\'instant.';
    const rows = await Promise.all(all.map(async a => {
      const d = await listDemandes(a.id);
      const m = d.filter(x => x.at.slice(0, 7) === todayIso().slice(0, 7)).length;
      return `• ${a.name} (${a.city}) — ${a.status === 'demo' ? `démo jusqu'au ${fmtDay(a.demoUntil)}` : a.status === 'paused' ? 'en pause' : 'actif'}` +
        `${a.billing ? `, payé jusqu'au ${fmtDay(a.billing.paidUntil)}` : ''} · ${a.cars.length} voitures · ${m} demande(s) ce mois · Telegram ${a.tg.chats.length ? '✅' : '—'}`;
    }));
    return `🤖 DZARYX LOUEUR — ${all.length} agence(s)\n${rows.join('\n')}`;
  }
  if (action === 'loueur_brain') {
    const b = str(input['brain'], 10);
    if (b === 'claude' || b === 'free') { await kvSet('dzl:brain', b); }
    const cur = (await kvGet('dzl:brain').catch(() => null)) === 'claude' ? 'claude' : 'free';
    return cur === 'claude' ? '🧠 Les Dzaryx des loueurs utilisent Claude Haiku (≈ 0,2 centime par message, rapide et fiable).'
      : '🧠 Les Dzaryx des loueurs utilisent le cerveau gratuit (0 €, mais plus lent et limité par jour). Dis « mets Claude pour les loueurs » pour changer.';
  }
  if (action === 'loueur_create') {
    const email = str(input['client_email'], 120);
    if (!name || !str(input['city'], 60) || !email) return 'Il me faut le nom de l\'agence (site), la ville (city) et l\'e-mail du patron (client_email).';
    const { agent: a, password } = await createAgent({ name, city: str(input['city'], 60), country: input['country'] === 'FR' ? 'FR' : 'DZ', email,
      whatsapp: str(input['whatsapp'], 30), site: str(input['url'], 200) || undefined, status: input['demo'] ? 'demo' : 'live' });
    const read = a.site ? await fillFromSite(a, a.site).catch(() => 'site illisible') : 'pas de site donné';
    return `✅ Dzaryx de ${a.name} créé (${read}).\nAppli : ${appUrl(a)}\nE-mail : ${a.account.email}\nMot de passe : ${password}\n` +
      `Ligne à mettre sur son site :\n${widgetTag(a)}\nDémo à lui montrer : ${demoUrl(a)}\nTelegram : ${tgLink(a) || '(bot pas encore branché : LOUEUR_BOT_TOKEN)'}`;
  }
  const a = name ? await findAgent(name) : null;
  if (!a) return `Je ne trouve pas le Dzaryx de « ${name} ». Dis « liste des Dzaryx loueurs ».`;
  switch (action) {
    case 'loueur_info': {
      const [d, r] = await Promise.all([listDemandes(a.id), listResas(a.id)]);
      return `🤖 ${a.name} (${a.city}) — ${a.status}${a.demoUntil && a.status === 'demo' ? ` jusqu'au ${fmtDay(a.demoUntil)}` : ''}\n` +
        `Patron : ${a.email} · WhatsApp +${a.whatsapp}\nSite : ${a.site ?? '—'}\n${a.cars.length} voitures · ${d.length} demandes · ${r.length} réservations · Telegram ${a.tg.chats.length ? 'relié' : 'pas relié'}\n` +
        `${a.billing ? `Abonnement ${money(a, a.billing.monthly)}/mois, payé jusqu'au ${fmtDay(a.billing.paidUntil)}\n` : ''}` +
        `Ouvrir son appli (2 h) : ${await staffLink(a)}\nDémo : ${demoUrl(a)}\nLigne de code : ${widgetTag(a)}`;
    }
    case 'loueur_open': return `Appli de ${a.name} (2 h, sans son mot de passe) : ${await staffLink(a)}`;
    case 'loueur_pause': a.status = 'paused'; await saveAgent(a); return `⏸️ Dzaryx de ${a.name} en pause : sur son site il ne reste que le bouton WhatsApp.`;
    case 'loueur_resume': a.status = 'live'; delete a.demoUntil; await saveAgent(a); return `▶️ Dzaryx de ${a.name} actif.`;
    case 'loueur_paid': {
      const months = Math.max(1, Math.round(Number(input['months']) || 1));
      const monthly = Number(input['monthly']) || a.billing?.monthly || 0;
      const base = a.billing?.paidUntil && a.billing.paidUntil > todayIso() ? a.billing.paidUntil : todayIso();
      const d = new Date(base + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months);
      a.billing = { monthly, currency: a.currency, paidUntil: d.toISOString().slice(0, 10), setupPaid: a.billing?.setupPaid || !!input['setup'] };
      a.status = 'live'; delete a.demoUntil;
      await saveAgent(a);
      return `💰 ${a.name} : payé jusqu'au ${fmtDay(a.billing.paidUntil)}${monthly ? ` (${money(a, monthly)}/mois)` : ''}. Dzaryx actif.`;
    }
    case 'loueur_access': {
      const pw = newPassword(); a.account.pw = hashPassword(pw);
      await kvSet(`dzl:epoch:${a.id}`, String(Number((await kvGet(`dzl:epoch:${a.id}`).catch(() => '0')) ?? '0') + 1));
      await saveAgent(a);
      return `🔑 Nouveau mot de passe pour ${a.name} : ${pw}\nAppli : ${appUrl(a)} (e-mail ${a.account.email})`;
    }
    case 'loueur_read_site': {
      const url = str(input['url'], 200) || a.site;
      return url ? `📖 ${await fillFromSite(a, url)} pour ${a.name}.` : 'Donne-moi l\'adresse de son site (url).';
    }
  }
  return 'Action inconnue.';
}

export async function dzaryxLoueurText(): Promise<string> {
  const { getTarifs, packPrice } = await import('./site-tarifs.js');
  const { loueurPage } = await import('./site-prospecting.js');
  const t = await getTarifs();
  const dz = t.packs.find(p => p.id === 'loueur-dz'), fr = t.packs.find(p => p.id === 'loueur-fr');
  return `🤖 DZARYX LOUEUR — le lien à envoyer aux agences (WhatsApp, mail, TikTok) :\n${await loueurPage()}\n\n` +
    `Ils ont DÉJÀ leur site : on leur donne LEUR Dzaryx.\n• Sur leur site (1 ligne de code) : un assistant qui répond aux clients en darija/français/arabe, connaît leurs voitures et prix, ne promet jamais une dispo et récupère la demande.\n` +
    `• Sur leur Telegram : chaque demande avec la réponse WhatsApp prête (1 clic), planning par message ou vocal, point du matin, rappels, relances, alerte double réservation.\n• Leur appli : demandes, planning, voitures et prix, conditions.\n\n` +
    `Sur la page, le loueur donne son site → je lis ses voitures et conditions, je fabrique SON Dzaryx et je lui envoie tout seul (démo 14 jours), puis je te préviens.\n\n` +
    `Prix : 🇩🇿 ${dz ? packPrice(dz) : '—'} · 🇫🇷 ${fr ? packPrice(fr) : '—'}`;
}
