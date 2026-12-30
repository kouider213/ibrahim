/**
 * NUMÉRO DE TEST (29/12) — le WhatsApp privé de Kouider (contact « Dak ») est TOUJOURS traité comme un client, et Dzaryx lui répond seul, tout de suite.
 *  - il garde la mémoire de la discussion jusqu'au code « #0 » : tout est oublié, il redevient un inconnu ;
 *  - commandes « #… » (voir HELP) et 100 situations prêtes (client-scenarios.ts) ;
 *  - rien ne touche les vrais clients : pas de DEMANDE, pas de fiche, pas de statistique, pas d'appel, pas de « oui » en attente ;
 *  - « #note … » = une consigne qui vaut ensuite pour TOUTES les réponses aux clients (WhatsApp, TikTok, nuit).
 * Seul le contact enregistré sous ce nom exact est concerné.
 */
import { kvGet, kvSet, kvDel } from './app-store.js';
import { kvJson, kvPut } from './ai-util.js';
import { briefText, type Brief, type Phase } from './client-brief.js';
import { clientAge } from './client-signals.js';
import { SCENARIOS, THEMES } from './client-scenarios.js';

const OFF = 'wa:test_off', NAME = 'wa:test_chat', MEM = 'wa:test:mem', RULES = 'client:corrections';
export interface TMsg { me: boolean; text: string }
export interface Persona { phase?: Phase; age?: number; name?: string; car?: string; full?: boolean }
interface Mem { msgs: TMsg[]; last: string; persona: Persona; scen: number; undo?: TMsg[] }
const EMPTY = (): Mem => ({ msgs: [], last: '', persona: {}, scen: 0 });

let cache: { at: number; chat: string } = { at: 0, chat: '' };
async function testChat(): Promise<string> {
  if (Date.now() - cache.at > 15_000) {
    const [off, name] = await Promise.all([kvGet(OFF).catch(() => null), kvGet(NAME).catch(() => null)]);
    cache = { at: Date.now(), chat: off ? '' : (name || 'Dak') };
  }
  return cache.chat;
}
export async function isTestChat(chat: string): Promise<boolean> { const c = await testChat(); return !!c && c.toLowerCase() === chat.trim().toLowerCase(); }

/** 29/12 : les codes « #… » ne valent que pour SON numéro (app_kv wa:test_number), jamais pour un autre contact du même nom. Numéro illisible → le nom enregistré suffit. */
export async function rightNumber(number?: string | null): Promise<boolean> {
  const want = String(await kvGet('wa:test_number').catch(() => null) ?? '').replace(/\D/g, ''), got = String(number ?? '').replace(/\D/g, '');
  return !want || !got || want.slice(-9) === got.slice(-9);
}

/**
 * 30/12 : ce contact, c'est Kouider lui-même (test en marche ou arrêté). Jamais une relance, un client en attente ni une fiche.
 * Vu le 30/12 : relance proposée à 9 h 45, puis « Dak t'a écrit, tu es dispo pour y répondre ? ».
 */
export async function isMyTestChat(chat: string): Promise<boolean> {
  const c = String(chat ?? '').trim().toLowerCase(); if (!c) return false;
  if (c === ((await kvGet(NAME).catch(() => null)) || 'Dak').trim().toLowerCase()) return true;
  const d = c.replace(/\D/g, ''), want = String(await kvGet('wa:test_number').catch(() => null) ?? '').replace(/\D/g, '');
  return d.length >= 9 && want.length >= 9 && /^[+\d\s().-]+$/.test(c) && d.slice(-9) === want.slice(-9);
}
/** Dit au cerveau qui est derrière cette discussion. */
export const myTestNote = (chat: string): string => `⚠️ « ${chat} » = LE NUMÉRO DE TEST DE KOUIDER : c'est LUI qui écrit, pour essayer tes réponses aux clients. Ce n'est PAS un client : aucune réponse à proposer, aucune relance. Dis-lui « c'est ton numéro de test » et parle de ce contact en disant « tu », jamais « il ».`;

/** Numéro de test arrêté : ses messages ne sont ni un client, ni son style d'écriture. */
export async function isTestOff(chat: string): Promise<boolean> { return !(await testChat()) && ((await kvGet(NAME).catch(() => null)) || 'Dak').toLowerCase() === chat.trim().toLowerCase(); }

export const loadMem = async (): Promise<Mem> => ({ ...EMPTY(), ...await kvJson<Partial<Mem>>(MEM, {}) });
const saveMem = (m: Mem) => kvPut(MEM, { ...m, msgs: m.msgs.slice(-200) });

/** Ce que Dzaryx vient d'écrire sur le numéro de test. */
export async function noteTestSent(text: string): Promise<void> { const m = await loadMem(); m.msgs.push({ me: true, text }); await saveMem(m); }

/** Messages du client pas encore traités, d'après ce qui est affiché. */
export function newOnes(shown: TMsg[], last: string, unread: number): string[] {
  const i = last ? shown.map(m => !m.me && m.text === last).lastIndexOf(true) : -1;
  const after = shown.slice(i + 1).filter(m => !m.me).map(m => m.text);
  if (i >= 0) return after.length ? after : unread > 0 ? shown.filter(m => !m.me).slice(-unread).map(m => m.text) : [];
  return after.slice(-Math.max(1, unread));
}

/** Tout oublier : discussion, âge, refus, situation simulée. Les consignes (#note) restent. */
export async function forgetTest(chat: string): Promise<void> {
  const c = chat.toLowerCase(), m = await loadMem();
  await Promise.all([`wa:first:${chat}`, `wa:handled:${c}`, `wa:botsent:${c}`, `wa:refused:${c}`, `wa:hold:${c}`, ...['refus', 'verif', 'manque', 'louer', 'quoi_rent', 'quoi_car', 'quoi_price', 'services'].map(s => `wa:auto:${s}:${chat}`)].map(k => kvDel(k).catch(() => {})));
  await saveMem({ ...EMPTY(), last: m.last });
}

// ── Consignes de Kouider pour toutes les réponses aux clients ───────────────
export interface Correction { text: string; at: string }
export const corrections = () => kvJson<Correction[]>(RULES, []);
export async function addCorrection(text: string): Promise<number> {
  const all = (await corrections()).filter(x => x.text !== text); all.push({ text: text.trim().slice(0, 400), at: new Date().toISOString() });
  await kvPut(RULES, all.slice(-60)); return Math.min(all.length, 60);
}
export async function dropCorrection(n: number): Promise<string | null> {
  const all = await corrections(), x = all[n - 1]; if (!x) return null;
  await kvPut(RULES, all.filter((_, i) => i !== n - 1)); return x.text;
}
export async function correctionsHint(): Promise<string> {
  const all = await corrections().catch(() => [] as Correction[]);
  return all.length ? `\n\nCONSIGNES DE KOUIDER POUR RÉPONDRE AUX CLIENTS (elles passent avant les autres consignes de style ; ne les cite jamais ; elles ne permettent jamais de promettre une disponibilité) :\n${all.map(x => `- ${x.text}`).join('\n')}` : '';
}
const listRules = async () => { const a = await corrections(); return a.length ? `📌 Tes consignes pour les clients :\n${a.map((x, i) => `${i + 1}. ${x.text}`).join('\n')}\n\n« #efface 2 » en retire une.` : '📌 Aucune consigne. Écris « #note » suivi de ce que tu veux changer.'; };

// ── Situation simulée ───────────────────────────────────────────────────────
const PH: Record<string, Phase> = { nouveau: 'nouveau', connu: 'connu', avant: 'avant', arrive: 'avant', pendant: 'pendant', loue: 'pendant', retour: 'apres', rendu: 'apres', apres: 'apres', ancien: 'ancien' };
const PH_FR: Record<Phase, string> = { nouveau: 'un inconnu', connu: 'quelqu\'un qui a déjà demandé une voiture', avant: 'un client qui arrive dans 3 jours', pendant: 'un client qui a la voiture en ce moment', apres: 'un client qui vient de rendre la voiture', ancien: 'un ancien client' };
export function testBrief(p: Persona, msgs: TMsg[], now = Date.now()): Brief {
  const phase = p.phase ?? (msgs.some(m => m.me) ? 'connu' : 'nouveau'), rented = !['nouveau', 'connu'].includes(phase);
  const span = { avant: [3, 13], pendant: [-4, 3], apres: [-14, -2], ancien: [-330, -320] }[phase as 'avant'], day = (n: number) => new Date(now + n * 86_400_000).toISOString().slice(0, 10);
  const told = msgs.filter(m => !m.me).map(m => clientAge(m.text)).filter((a): a is number => a !== null).pop();
  return { phase, age: p.age ?? told ?? (rented ? 42 : null), papers: rented, rentals: rented ? 1 : 0, ...(span ? { days: Math.abs(phase === 'pendant' ? span[1]! : phase === 'avant' ? span[0]! : span[1]!), current: { client_name: p.name ?? null, client_phone: null, start_date: day(span[0]!), end_date: day(span[1]!), status: 'ACCEPTED', final_price: null, total_price: null, cars: { name: p.car ?? 'la Clio' } } as unknown as Brief['current'] } : {}) };
}
/** Même forme que la mémoire d'un vrai client : où il en est, son prénom, les échanges plus anciens. */
export function testMemory(m: Pick<Mem, 'msgs' | 'persona'>, shown = 30): string {
  const b = testBrief(m.persona, m.msgs), older = m.msgs.slice(0, -shown).slice(-60);
  const own = m.persona.phase ? briefText(b, true) : '';
  return [m.persona.name || own || older.length ? '🧠 MÉMOIRE CLIENT — ne redemande pas ce qu\'il a déjà donné, ne te re-présente pas.' : '', m.persona.name ? `Il s'appelle ${m.persona.name}.` : '', own,
    older.length ? `💬 Nos échanges d'avant :\n${older.map(x => `${x.me ? 'FIK' : 'Client'} : ${x.text.slice(0, 260)}`).join('\n')}` : ''].filter(Boolean).join('\n');
}

export const HELP = `🧪 NUMÉRO DE TEST
Parle-moi normalement, sans #. Je te réponds comme à un client.

🔄 #0 : j'oublie tout, on repart de zéro
Le reste est en option :

↩️ #refais : autre réponse · #refais plus court
✏️ #note … : consigne gardée pour TOUS les clients
📌 #notes · #efface 2

🎭 Qui tu es
#nouveau #connu #avant #pendant #retour #ancien
#age 41 · #prenom Samir · #voiture Duster
#complet : on n'a plus rien · #libre

🎬 100 situations prêtes
#1 à #100 · #suite · #hasard
#liste · #liste prix
Thèmes : ${THEMES.join(', ')}

🗣️ La dernière réponse
#court #long #pro #cool
#fr #oran #arabe #en #es

🔎 #memoire · #pourquoi · #bilan
⏸️ #stop (reprise : « active le numéro de test » sur Telegram)`;

export interface Turn { say?: string; run?: { text: string[]; how?: string }; resend?: string; plain?: true }
const RE = /^\s*[#/]\s*([\p{L}\d]+)\s*:?\s*([\s\S]*)$/u;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const STYLE: Record<string, string> = { court: 'beaucoup plus court, une ou deux phrases', long: 'un peu plus détaillée, sans rien inventer', pro: 'plus professionnelle', cool: 'plus simple et chaleureuse, comme on parle', fr: 'en français', oran: 'en darija d\'Oran, lettres latines', darija: 'en darija d\'Oran, lettres latines', arabe: 'en darija d\'Oran, lettres arabes', en: 'en anglais', es: 'en espagnol' };

/** Une commande « #… » → ce qu'il faut écrire, ou les messages à traiter comme ceux d'un client. null = message normal. */
export async function testCommand(message: string, chat: string): Promise<Turn | null> {
  const x = RE.exec(message); if (!x) return null;
  const cmd = norm(x[1]!), arg = x[2]!.trim(), m = await loadMem();
  const play = async (n: number): Promise<Turn> => {
    const s = SCENARIOS[n - 1]; if (!s) return { say: `Il y a 100 situations : #1 à #100.` };
    await forgetTest(chat); const f = await loadMem(); f.scen = n; f.persona = { ...(s.phase === 'nouveau' ? {} : { phase: s.phase }) }; await saveMem(f);
    return { say: `🎬 ${n}/100 · ${s.theme} (${PH_FR[s.phase]})\n« ${s.text} »`, run: { text: [s.text] } };
  };
  const redo = (how: string): Turn => {   // on enlève la dernière réponse et on la refait
    const i = m.msgs.map(q => q.me).lastIndexOf(false); if (i < 0) return { say: 'Écris-moi d\'abord un message de client.' };
    const j = m.msgs.slice(0, i + 1).map(q => q.me).lastIndexOf(true), asked = m.msgs.slice(j + 1, i + 1).map(q => q.text);
    const old = m.msgs.slice(i + 1).map(q => q.text).join('\n');
    m.msgs = m.msgs.slice(0, j + 1);
    return { run: { text: asked, how: `${how}${old ? `\nTa réponse d'avant, à améliorer : « ${old.slice(0, 700)} »` : ''}` } };
  };
  if (/^(?:0|zero|reset|recommence|oublie)$/.test(cmd)) { await forgetTest(chat);
    // 29/12 Kouider : « #0 Je cherche un golf en Europe » → le code ET sa question (la question était perdue)
    return arg.length > 1 ? { run: { text: [arg] } } : { say: '🔄 J\'ai tout oublié. Écris-moi comme un nouveau client.' }; }
  if (/^\d+$/.test(cmd)) return play(Number(cmd));
  if (cmd === 'suite') return play((m.scen % 100) + 1);
  if (cmd === 'hasard') return play(1 + Math.floor(Math.random() * 100));
  if (/^(?:aide|help|menu|options?)$/.test(cmd)) return { say: HELP };
  if (cmd === 'liste') {
    const th = THEMES.find(t => norm(t).startsWith(norm(arg).slice(0, 4)) && arg);
    return { say: th ? `🎬 ${th}\n${SCENARIOS.filter(s => s.theme === th).map(s => `#${s.n} ${s.text}`).join('\n')}` : `🎬 100 situations\n${THEMES.map((t, i) => `#${i * 10 + 1} à #${i * 10 + 10} : ${t}`).join('\n')}\n\n« #liste prix » montre les 10 d'un thème.` };
  }
  if (cmd === 'refais') { const r = redo(arg ? `Refais ta réponse : ${arg}` : 'Refais ta réponse autrement, plus naturelle.'); await saveMem(m); return r; }
  if (STYLE[cmd]) { const r = redo(`Refais ta réponse ${STYLE[cmd]}.`); await saveMem(m); return r; }
  if (/^(?:note|consigne|corrige)$/.test(cmd)) {
    if (arg.length < 5) return { say: 'Écris la consigne après « #note ». Exemple : #note ne dis jamais « cordialement »' };
    await addCorrection(arg); const r = redo('Refais ta réponse en suivant les CONSIGNES DE KOUIDER.'); await saveMem(m);
    return { say: `📌 Noté, pour tous les clients : « ${arg.slice(0, 200)} »${r.run ? '\nJe refais ma réponse :' : ''}`, ...(r.run ? { run: r.run } : {}) };
  }
  if (cmd === 'notes' || cmd === 'consignes') return { say: await listRules() };
  if (cmd === 'efface') { const t = await dropCorrection(Number(arg)); return { say: t ? `🗑️ Consigne retirée : « ${t} »` : 'Donne le numéro de la consigne : « #efface 2 ». « #notes » les montre.' }; }
  if (PH[cmd]) { m.persona.phase = PH[cmd]!; await saveMem(m); if (arg.length > 1) return { run: { text: [arg] } }; return { say: `🎭 Tu es ${PH_FR[PH[cmd]!]}${m.persona.phase === 'nouveau' ? '. « #0 » efface aussi la discussion' : ''}. Écris-moi.` }; }
  if (cmd === 'age') { const n = Number(/\d{2}/.exec(arg)?.[0]); if (!n) return { say: 'Exemple : #age 41' }; m.persona.age = n; await saveMem(m); return { say: `🎭 Je sais que tu as ${n} ans.` }; }
  if (cmd === 'prenom' || cmd === 'nom') { m.persona.name = arg.slice(0, 40); await saveMem(m); return { say: `🎭 Tu t'appelles ${m.persona.name || '…'}.` }; }
  if (cmd === 'voiture') { m.persona.car = arg.slice(0, 40); await saveMem(m); return { say: `🎭 Ta voiture : ${m.persona.car || '…'}.` }; }
  if (cmd === 'complet' || cmd === 'libre') { m.persona.full = cmd === 'complet'; await saveMem(m); return { say: cmd === 'complet' ? '🎭 On fait comme si tout était complet. « #libre » pour revenir.' : '🎭 Retour à la normale.' }; }
  if (cmd === 'memoire') {
    const b = testBrief(m.persona, m.msgs);
    return { say: `🧠 Ce que je sais de toi\n• Tu es ${PH_FR[b.phase]}\n• Âge : ${b.age ? `${b.age} ans` : 'pas encore dit'}\n${m.persona.name ? `• Prénom : ${m.persona.name}\n` : ''}• ${m.msgs.length} message${m.msgs.length > 1 ? 's' : ''} en mémoire${m.msgs.length ? ` :\n${m.msgs.slice(-12).map(q => `${q.me ? '↩️' : '👤'} ${q.text.replace(/\s+/g, ' ').slice(0, 90)}`).join('\n')}` : ''}` };
  }
  if (cmd === 'pourquoi') return { say: (await kvGet('wa:test:why').catch(() => null)) || 'Pas encore de réponse à expliquer.' };
  if (cmd === 'bilan') return { say: `📊 Test en cours : ${m.msgs.filter(q => !q.me).length} messages de client, ${m.msgs.filter(q => q.me).length} réponses, situation ${m.scen || 'libre'}.\n\n${await listRules()}` };
  if (cmd === 'stop') { await kvSet(OFF, '1', 5 * 365 * 86_400); cache = { at: 0, chat: '' }; return { say: '⏸️ Numéro de test arrêté. Dis « active le numéro de test » à Dzaryx sur Telegram pour le remettre.' }; }
  // 29/12 : « #je cherche une voiture » → « Je ne connais pas #je ». Le # est de trop, c'est un message normal
  return { run: { text: [message.replace(/^\s*[#/]\s*/, '').trim()] }, plain: true };
}

/** Nouveau message reçu sur le numéro de test. null = rien à faire (commande déjà répondue, ou rien de neuf). */
export async function testIncoming(chat: string, shown: TMsg[], unread: number, send: (t: string) => Promise<boolean>): Promise<{ msgs: TMsg[]; how: string; persona: Persona } | null> {
  let m = await loadMem();
  const fresh = newOnes(shown, m.last, unread); if (!fresh.length) return null;
  m.last = fresh[fresh.length - 1]!; await saveMem(m);
  let texts: string[] = [], how = '';
  const zero = /^\s*[#/]\s*(?:0|z[ée]ro|reset|recommence|oublie)\b/i, from = fresh.map(f => zero.test(f)).lastIndexOf(true);   // plusieurs « #0 » d'affilée = un seul compte
  for (const f of fresh.slice(Math.max(0, from))) {
    const t = await testCommand(f, chat);
    if (!t) { texts.push(f); continue; }
    if (t.plain) { texts.push(...t.run!.text); continue; }
    if (t.say) await send(t.say);
    if (t.run) texts = [];   // 29/12 : seule une commande qui relance une question remplace ce qui précède ; « #aide » n'efface plus un vrai message
    if (t.run) { texts = [...t.run.text]; how = t.run.how ?? ''; }
  }
  if (!texts.length) return null;
  m = await loadMem(); m.msgs.push(...texts.map(text => ({ me: false, text }))); await saveMem(m);
  return { msgs: m.msgs, how, persona: m.persona };
}

// ── Depuis Telegram ─────────────────────────────────────────────────────────
const SUBJECT = /\b(?:num[ée]ro|mode|tests?|teste[rz]?|simul\w*)\b.{0,25}\b(?:client|r[ée]servation|tests?)\b|\bclient test\b|passer? pour un client/i;
const STOP = /\b(?:stop|arr[êe]te[rz]?|fini[rs]?|termine[rz]?|coupe[rz]?|quitte[rz]?|d[ée]sactive[rz]?)\b/i;
export function testOrder(message: string): 'start' | 'stop' | null {
  const m = message.trim();
  if (m.length > 90 || m.includes('?')) return null;
  if (STOP.test(m) && /\b(?:test|simulation)\b/i.test(m)) return 'stop';
  return SUBJECT.test(m) && !/\b(?:pas|combien|comment)\b/i.test(m) ? 'start' : null;
}
/** « consigne clients : ne dis jamais … » / « mes consignes clients » / « efface la consigne client 2 » */
export function ruleOrder(message: string): { add?: string; list?: true; drop?: number } | null {
  const m = message.trim();
  const d = /^(?:efface|supprime|retire|enl[èe]ve)\s+(?:la\s+)?consignes?\s+clients?\s*(?:n[°o]?\s*)?(\d{1,2})$/i.exec(m); if (d) return { drop: Number(d[1]) };
  if (/^(?:montre(?:-moi)?\s+|liste\s+|quelles? sont\s+)?(?:mes|les)\s+consignes\s+(?:pour\s+(?:les\s+)?)?clients?\s*\??$/i.test(m)) return { list: true };
  const a = /^(?:nouvelle\s+)?consignes?\s+(?:pour\s+(?:les\s+)?)?clients?\s*[:,]\s*([\s\S]{5,400})$/i.exec(m); return a ? { add: a[1]!.trim() } : null;
}
export async function testTurn(message: string): Promise<string | null> {
  const r = ruleOrder(message);
  if (r?.list) return listRules();
  if (r?.drop) { const t = await dropCorrection(r.drop); return t ? `🗑️ Consigne retirée : « ${t} »` : 'Je ne trouve pas cette consigne. Dis « mes consignes clients » pour voir les numéros.'; }
  if (r?.add) { await addCorrection(r.add); return `📌 Noté. Je le ferai dans toutes mes réponses aux clients, sur WhatsApp et TikTok : « ${r.add} »`; }
  const o = testOrder(message); if (!o) return null;
  const name = (await kvGet(NAME).catch(() => null)) || 'Dak';
  if (o === 'stop') { await kvSet(OFF, '1', 5 * 365 * 86_400); cache = { at: 0, chat: '' }; await forgetTest(name); return '⏸️ Numéro de test arrêté. « Active le numéro de test » le remet.'; }
  await kvDel(OFF).catch(() => {}); cache = { at: 0, chat: '' }; await forgetTest(name);
  return `🧪 Le numéro de test est actif sur ton WhatsApp privé (« ${name} »). Écris à FIK depuis ce numéro : je te réponds comme à un client, à tout moment.\n\n« #0 » : j'oublie tout. « #aide » : toutes les options, dont 100 situations prêtes (#1 à #100).\nPour changer ma façon de répondre à tous les clients : « #note … » là-bas, ou « consigne clients : … » ici.`;
}
