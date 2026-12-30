// MÉMOIRE VIVE (30/12/2026) : chaque nuit il relit les messages de la journée et retient ce qui compte pour longtemps (décision, goût, personne, projet,
// refus, lieu), comme on se souvient d'une conversation. Garde-fous : chaque souvenir doit citer SES mots exacts, sinon il est jeté ; un nouveau souvenir sur
// le même sujet remplace l'ancien ; ni code, ni chiffre du jour, ni message d'un client. Les souvenirs restent en base privée, lus seulement pour lui.
import { ai, jsonOf, kvJson, kvPut } from './ai-util.js';
import { stripCtx } from './strip-ctx.js';
import { supabase } from './supabase.js';
import { localNow } from './morning-routine.js';
import { writeMemory, type MemoryDomain } from '../orchestrator/memory-engine.js';

export interface Msg { at: string; text: string }
export interface Souvenir { sujet: string; fait: string; domaine: string; citation: string; le?: string }
export interface Suite { question: string; le: string; citation: string }
const DOMAINS = new Set(['identity', 'habit', 'preference', 'goal', 'family', 'business', 'vehicle', 'finance', 'learning', 'general']);
export const flat = (t: string): string => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
export const subjectKey = (s: string): string => `vif:${flat(s).split(' ').filter(w => w.length > 2).slice(0, 6).sort().join('-')}`.slice(0, 90);
/** Écrit par un de ses robots (« calculer la position de Kouider ») : il ne parle jamais de lui par son prénom. */
export const notHim = (t: string): boolean => /\bkouider\b/i.test(t) && !/\b(je|j['’]|moi|mon|ma|mes)\b/i.test(t) || /^(test technique|bug|tâche)\b/i.test(t);
/** Trop intime pour la mémoire de tous les jours : reste dans ses espaces privés. */
const INTIME = /m[ée]dicament|comprim|g[ée]lule|ordonnance|\bdemis?\b|\bmg\b|\bdoses?\b|suicid|sexuel|rapports? intimes?|d[ée]pressi|d[ée]prim|\bcaca\b|t[ée]l[ée]phone est|\+\d{9,}/i;
const SECRET = /mot de passe|password|\bcode\b.{0,20}\d{3,}|\b(sk|ghp|xox)[-_]\w{8,}|\bIBAN\b|\bBE\d{2}[\d ]{10,}|\b\d{13,19}\b|\bcvv\b/i;
/** Les noms de produits ne sont jamais écrits dans le code (dépôt public) : ils viennent de sa base privée. */
let prive: string[] = [];
export const setPrive = (l: string[]): void => { prive = l.map(flat).filter(w => w.length > 3); };
/** Ne garde que ce qu'il a VRAIMENT écrit : citation retrouvée mot pour mot, assez longue, sans secret. */
export function verified<T extends { citation: string }>(found: T[], msgs: Msg[], text: (f: T) => string): T[] {
  const all = msgs.map(m => flat(m.text));
  return found.filter(f => { const c = flat(String(f?.citation ?? '')); return c.length >= 10 && all.some(a => a.includes(c)) && !!text(f) && !prive.some(w => flat(`${text(f)} ${f.citation}`).includes(w)) && ![SECRET, INTIME].some(r => r.test(`${text(f)} ${f.citation}`)); });
}
const dayOf = (c: string, msgs: Msg[]): string => ([...msgs].reverse().find(m => flat(m.text).includes(flat(c))) ?? msgs.at(-1)!).at.slice(0, 10);
const SYSTEM = `Tu es la mémoire d'un assistant. Tu lis des messages écrits par une seule personne, Kouider (français parlé, fautes, arabe algérien). Tu retiens SEULEMENT ce qui sera encore utile dans un mois.
RETIENS : une décision (« on ne travaille plus avec X »), un goût ou un refus clair, une personne de sa vie et qui elle est, un projet et où il en est, une habitude qu'il dit lui-même, un lieu ou un magasin à lui, une façon dont il veut que les choses soient faites, un objectif, une peur ou un souci qui revient, une limite de sa vie (horaires, contraintes).
NE RETIENS PAS : repas, pesées, séances, ventes et chiffres du jour ; demandes ponctuelles (« envoie-moi », « rappelle-moi ») ; bugs et demandes de réparation de l'application ; ce que dit un client ou un texte copié ; doses et noms de médicaments ; codes et mots de passe ; une supposition ; une blague ; l'humeur du moment.
NE RETIENS PAS NON PLUS : ce qui n'est vrai que cette semaine-là (« aucun message avant lundi », « demain je reprends »), l'état d'un dossier client ou d'une réservation, un total d'argent à une date, un lien, une question qu'il pose, ce que n'importe quel assistant saurait déjà de lui (il a une société de location, il travaille en librairie).
Un souvenir = une phrase complète, compréhensible seule, à la 3e personne, sans rien ajouter à ce qu'il a dit. La citation est copiée EXACTEMENT de son message, fautes comprises (5 à 20 mots). Cherche message par message : sur 50 messages il y a souvent 5 à 12 choses à retenir (une correction qu'il fait, « je préfère », « plus jamais », « toujours », un nom, une adresse, un projet). Ne mets rien d'inventé ; aucune chose utile = listes vides.
SUITES : si une chose précise de sa vie doit arriver un jour connu (rendez-vous d'un proche, entretien, livraison importante, réponse attendue), écris la question qu'un ami poserait le lendemain ou le jour prévu, courte et chaleureuse. Jamais sur ses médicaments, jamais sur une location.
Réponds uniquement en JSON : {"souvenirs":[{"sujet":"2 à 5 mots","fait":"…","domaine":"identity|habit|preference|goal|family|business|vehicle|finance|general","citation":"…"}],"suites":[{"question":"…","le":"AAAA-MM-JJ","citation":"…"}]}`;

const JUDGE = `Tu contrôles la mémoire d'un assistant avec une extrême sévérité. Pour chaque souvenir proposé, réponds « garde » seulement si les QUATRE sont vrais : 1) la citation dit clairement la même chose, sans déduction ; 2) ce sera encore vrai dans trois mois ; 3) le savoir changera un jour une réponse ou un conseil ; 4) ce n'est ni un chiffre du moment, ni une question, ni une demande ponctuelle, ni une réparation de l'application, ni un détail de client. Dans le doute, non. Réponds uniquement en JSON : {"garde":[numéros]}`;
/** Deuxième lecture : sans réponse claire du juge, rien n'est gardé (mieux vaut oublier que retenir faux). */
export async function judge(l: Souvenir[]): Promise<Souvenir[] | null> {
  if (!l.length) return [];
  const o = jsonOf<{ garde?: number[] }>(await ai(l.map((s, i) => `${i + 1}. ${s.fait}\n   citation (${s.le ?? '?'}) : « ${s.citation} »`).join('\n'), { system: JUDGE, quality: true, max: 1500 }));
  return Array.isArray(o?.garde) ? l.filter((_, i) => o!.garde!.map(Number).includes(i + 1)) : null;
}
export async function extract(msgs: Msg[], known: string[]): Promise<{ souvenirs: Souvenir[]; suites: Suite[] } | null> {
  const raw = await ai(`SUJETS DÉJÀ EN MÉMOIRE (si un message change l'un d'eux, reprends EXACTEMENT le même sujet) :\n${known.slice(0, 160).join(' | ') || '(aucun)'}\n\nMESSAGES :\n${msgs.map(m => `[${m.at.slice(0, 10)}] ${m.text}`).join('\n')}`, { system: SYSTEM, quality: true, max: 3500 });
  const o = jsonOf<{ souvenirs?: Souvenir[]; suites?: Suite[] }>(raw); if (!o) return null;
  return { souvenirs: verified(o.souvenirs ?? [], msgs, f => (f.sujet && f.fait?.length > 12 ? f.fait : '')).slice(0, 14).map(f => ({ ...f, le: dayOf(f.citation, msgs) })), suites: verified(o.suites ?? [], msgs, s => (/^\d{4}-\d{2}-\d{2}$/.test(s.le ?? '') ? s.question : '')).slice(0, 3) };
}
/** Ses messages à lui (app, Telegram, appels), blocs de contexte retirés. */
export async function hisMessages(from: string, to: string): Promise<Msg[]> {
  const out: Msg[] = [];
  for (let p = 0; p < 6; p++) {
    const { data } = await supabase.from('conversations').select('content, created_at').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', from).lt('created_at', to).order('created_at').range(p * 1000, p * 1000 + 999);
    const l = (data ?? []) as Array<{ content: string; created_at: string }>;
    for (const r of l) { const t = stripCtx(String(r.content)).replace(/\s+/g, ' ').trim(); if (t.length >= 18 && !/^\[/.test(t) && !notHim(t)) out.push({ at: r.created_at, text: t.slice(0, 700) }); }
    if (l.length < 1000) break;
  }
  return out;
}
export async function knownSubjects(): Promise<string[]> { const { data } = await supabase.from('memory_facts').select('key').eq('user_id', 'kouider').eq('is_current', true).like('key', 'vif:%').limit(400); return ((data ?? []) as Array<{ key: string }>).map(k => k.key.slice(4).replace(/-/g, ' ')); }
export async function keep(o: { souvenirs: Souvenir[]; suites: Suite[] }, fallback: string): Promise<string[]> {
  const saved: string[] = [];
  for (const s of o.souvenirs) {
    const day = s.le ?? fallback, domain = (DOMAINS.has(s.domaine) ? s.domaine : 'general') as MemoryDomain, key = subjectKey(s.sujet);
    // le même sujet rangé ailleurs avant : une seule version reste vraie
    await supabase.from('memory_facts').update({ is_current: false }).eq('user_id', 'kouider').eq('key', key).eq('is_current', true).neq('domain', domain);
    const value = `${s.fait.trim().slice(0, 400)} (dit le ${day.slice(8)}/${day.slice(5, 7)}/${day.slice(0, 4)})`;
    // une seule ligne par sujet en base : s'il en reparle après l'avoir fait oublier, on réveille cette ligne ; ce qu'il a corrigé lui-même ne bouge pas
    const { data: old } = await supabase.from('memory_facts').select('id,source,is_current').eq('user_id', 'kouider').eq('domain', domain).eq('key', key).maybeSingle();
    const o0 = old as { id: string; source: string; is_current: boolean } | null; if (o0?.is_current && o0.source === 'kouider_app') continue;
    const ok = o0 && !o0.is_current ? !(await supabase.from('memory_facts').update({ value, is_current: true, source: 'relecture', updated_at: new Date().toISOString() }).eq('id', o0.id)).error
      : (await writeMemory({ key, value, domain, source: 'relecture', confidence: 0.85, userId: 'kouider' })).success;
    if (ok) saved.push(s.fait);
  }
  const t = localNow().date, l = (await kvJson<Array<Suite & { asked?: string }>>('perso:suites', [])).filter(x => x.le >= addDays(t, -10));
  for (const s of o.suites) if (s.le >= t && s.le <= addDays(t, 120) && !l.some(x => x.le === s.le && flat(x.question) === flat(s.question))) l.push(s);
  if (o.suites.length) await kvPut('perso:suites', l.slice(-40));
  return saved;
}
const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 3 h du matin : tout ce qu'il a écrit depuis la dernière relecture. Une panne garde le repère : rien n'est perdu. */
export async function jobMemoireVive(): Promise<string> {
  const now = new Date().toISOString(), last = (await kvJson<string | null>('perso:memoire:lu', null)) ?? new Date(Date.now() - 2 * 86_400_000).toISOString();
  const msgs = await hisMessages(last, now); if (!msgs.length) return 'rien à relire';
  const lib = await (await import('./liberte.js')).getLib(); setPrive(String(lib?.med ?? '').split(/[\s,/+]+/));
  let n = 0;
  for (const part of chunks(msgs)) { const o = await extract(part, await knownSubjects()); const good = o ? await judge(o.souvenirs) : null; if (!o || !good) return `relecture incomplète, ${n} gardés, je reprends demain`; n += (await keep({ ...o, souvenirs: good }, part.at(-1)!.at.slice(0, 10))).length; await kvPut('perso:memoire:lu', new Date(Date.parse(part.at(-1)!.at) + 1).toISOString()); }
  return `${msgs.length} messages relus, ${n} souvenirs`;
}
export function chunks(msgs: Msg[], max = 6_000): Msg[][] { const out: Msg[][] = [[]]; let n = 0; for (const m of msgs) { if (n + m.text.length > max && out.at(-1)!.length) { out.push([]); n = 0; } out.at(-1)!.push(m); n += m.text.length + 14; } return out.filter(c => c.length); }
/** Le soir, une seule question d'ami au plus : « alors, ta mère chez le médecin, ça a été ? » */
export async function jobSuites(): Promise<string> {
  const { date, hhmm } = localNow(); if (hhmm < '20:45' || hhmm >= '21:45') return '';
  const l = await kvJson<Array<Suite & { asked?: string }>>('perso:suites', []), s = l.find(x => !x.asked && x.le <= date && x.le >= addDays(date, -3)); if (!s || l.some(x => x.asked === date)) return '';
  const plus = await import('./grand-coach-plus.js'); if (!(await plus.canSpeak(false))) return '';
  s.asked = date; await kvPut('perso:suites', l); await (await import('./ai-util.js')).tg(`💬 ${s.question}`); await plus.spoke(); return s.question;
}
