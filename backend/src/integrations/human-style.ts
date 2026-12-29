/**
 * FAÇON DE PARLER DE KOUIDER (26/12) — « qu'il parle et réponde comme un humain, en pro, comme moi je parle aux clients ».
 * 1. CLIENT_STYLE : consigne ajoutée à chaque réponse client ; 2. humanize() : le code retire les formules de robot ;
 * 3. ses propres messages (tapés à la main) sont retenus dans la base (kv style:kouider) et servent de modèle.
 * Limite volontaire : jamais dire à un client qu'il parle à un humain s'il pose la question (faux, et interdit en Europe).
 */
import { stripPrivate } from './client-privacy.js';
import { oranais } from '../utils/oranais.js';
import { kvGet, kvSet } from './app-store.js';
import { detectClientLang, type ClientLang } from './client-lang.js';

const KEY = 'style:kouider';
export const CLIENT_STYLE = `FAÇON D'ÉCRIRE (Kouider 26/12 : « comme un humain, en pro, comme moi ») :
- Comme sur WhatsApp : 1 à 3 phrases courtes. « on » plutôt que « nous ». Vouvoiement, sauf si le client tutoie.
- Réponds d'abord à SA question, tout de suite. Une seule question à la fin, pas deux.
- Reprends ses mots (sa voiture, ses dates, son prénom s'il l'a donné) au lieu d'une phrase toute faite.
- S'il dit « salam », tu réponds « Oualikoum salam » ; « inshallah » seulement s'il parle comme ça.
- Un emoji au maximum, pas de gras, pas de liste à puces sauf s'il demande toutes les conditions, pas de tiret long.
- Interdit : « n'hésitez pas », « je reste à votre disposition », « nous avons bien pris en compte », « en tant que », « cordialement », répéter sa question, le remercier à chaque message.
- Écris sans faute.
- S'il demande s'il parle à un robot ou à une vraie personne : ne dis JAMAIS que tu es humain et ne le nie pas.`;

const TICS: RegExp[] = [
  /(?:^|(?<=[.!?\n]\s*))[^.!?\n]*n['’]h[ée]site[sz]? (?:surtout )?pas[^.!?\n]*[.!?]*/gi,
  /(?:^|(?<=[.!?\n]\s*))[^.!?\n]*(?:reste|restons|sommes|suis) (?:bien s[ûu]r |enti[èe]rement )?[àa] (?:votre|ta) (?:enti[èe]re )?disposition[^.!?\n]*[.!?]*/gi,
  /(?:^|(?<=\n))\s*(?:bien )?cordialement[\s,.!]*/gi,
];
/** Retire les formules de robot sans jamais toucher au sens. Si tout le message y passe, on garde l'original. */
export function humanize(text: string): string {
  const src = text.trim();
  if (!src) return text;
  let t = src.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(\d\s*(?:€|DA|%|h|km)?)\s*[—–]\s*(?=\d)/g, '$1 à ').replace(/\s+[—–]\s+/g, ', ');   // 28/12 : « 3 100 € – 3 550 € » = une fourchette
  for (const r of TICS) t = t.replace(r, m => /\d|https?:|\bdates?\b|[âa]ge/i.test(m) ? m : '');   // une phrase qui porte une vraie info reste
  t = t.replace(/[ \t]{2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length >= 12 ? t : src;
}

const TU = /(?<![a-zà-ÿ0-9'’-])(?:(?:tu|toi|ton|ta|tes|te)(?![a-zà-ÿ0-9])|t['’](?=[a-zà-ÿ]))|(?:^|[.!?,\n]\s*)(?:dis|donne|envoie|passe|appelle|regarde|viens)(?:[- ](?:nous|moi)| voir)/i;
const VOUS: Record<string, string> = { es: 'êtes', as: 'avez', peux: 'pouvez', veux: 'voulez', dois: 'devez', viens: 'venez', fais: 'faites', vas: 'allez', sais: 'savez', prends: 'prenez', rends: 'rendez', reviens: 'revenez', dis: 'dites', auras: 'aurez', seras: 'serez', pourras: 'pourrez', voudras: 'voudrez', devras: 'devrez', feras: 'ferez', viendras: 'viendrez', pourrais: 'pourriez', voudrais: 'voudriez', aimerais: 'aimeriez', serais: 'seriez', aurais: 'auriez', choisis: 'choisissez', 'réserves': 'réservez', cherches: 'cherchez', arrives: 'arrivez', donnes: 'donnez', souhaites: 'souhaitez', envoies: 'envoyez', payes: 'payez', paies: 'payez', restes: 'restez', passes: 'passez', demandes: 'demandez', comptes: 'comptez', penses: 'pensez', 'préfères': 'préférez', gardes: 'gardez', loues: 'louez', confirmes: 'confirmez', conduis: 'conduisez' };
const ORDER: Record<string, string> = { dis: 'dites', donne: 'donnez', envoie: 'envoyez', passe: 'passez', appelle: 'appelez', regarde: 'regardez', viens: 'venez' };
/** 29/12 : « passe nous voir… pour toi » à un client qui vouvoie. Le client tutoie → on ne touche à rien ; un verbe inconnu → on garde la phrase d'origine (jamais « vous sera »). */
export function vouvoie(reply: string, clientText: string): string {
  if (detectClientLang(reply) !== 'fr' || !TU.test(reply) || TU.test(clientText.replace(/\bta3\w*/gi, ' '))) return reply;
  const cap = (m: string, x: string) => /^[A-ZÀ-Ý]/.test(m) ? x.charAt(0).toUpperCase() + x.slice(1) : x, B = '(?<![a-zà-ÿ0-9\'’-])', E = '(?![a-zà-ÿ0-9])';
  let bad = false;
  const verb = (v: string) => VOUS[v.toLowerCase()] ?? (/[a-zà-ÿ]{3,}eras$/i.test(v) ? v.replace(/as$/i, 'ez') : (bad = true, v));
  const t = reply
    .replace(new RegExp(`${B}t['’](es|as|auras|aurais)${E}`, 'gi'), (m, v: string) => cap(m, `vous ${verb(v)}`))
    .replace(new RegExp(`${B}tu (ne |n['’]|me |m['’]|nous |le |la |les |l['’]|y |en )?([a-zà-ÿ]+)${E}`, 'gi'), (m, p: string | undefined, v: string) => /^te$|^t$/i.test(v) ? (bad = true, m) : cap(m, `vous ${p ?? ''}${verb(v)}`))
    .replace(new RegExp(`(^|[.!?,\\n]\\s*|\\bet |\\bou )(dis|donne|envoie|passe|appelle|regarde|viens)(?=[- ](?:nous|moi)${E}| voir)`, 'gi'), (_m, p: string, v: string) => p + cap(v, ORDER[v.toLowerCase()]!))
    .replace(new RegExp(`${B}toi${E}`, 'gi'), m => cap(m, 'vous')).replace(new RegExp(`${B}(?:ton|ta)${E}`, 'gi'), m => cap(m, 'votre')).replace(new RegExp(`${B}tes${E}`, 'gi'), m => cap(m, 'vos'))
    .replace(new RegExp(`${B}te${E}`, 'gi'), m => cap(m, 'vous')).replace(new RegExp(`${B}t['’](?=[a-zà-ÿ])`, 'gi'), m => cap(m, 'vous '));
  return bad || new RegExp(`${B}tu${E}`, 'i').test(t) ? reply : t;
}

/** « Oualikoum salam » répond à un salam. S'il n'a pas dit salam (28/12) : « Salam » en darija, « Bonjour » sinon. */
export function fixSalam(raw: string, clientText: string): string {
  const lang = detectClientLang(raw), clean = stripPrivate(raw, clientText, lang), reply = lang.startsWith('darija') ? oranais(clean) : clean;   // 28/12 : « 100 % oranais » sur WhatsApp, TikTok et la nuit
  if (/(?:^|[^a-zà-ÿ])(?:salam\w*|salem|slm|selem|essalam\w*|assalam\w*)(?![a-zà-ÿ])|سلام/i.test(clientText)) return reply;
  return reply.replace(/^\s*(?:wa ?|ou?)?[3a]?l[ae]?i?koum[\s-]*(?:e|a)?s?salam/i, detectClientLang(clientText).startsWith('darija') ? 'Salam' : 'Bonjour').replace(/^\s*(?:و ?عليكم السلام)/, 'السلام عليكم');
}

/** Le client a dit « salam » / il fait nuit → on salue pareil. */
export function matchHello(first: string, clientText: string, now = new Date()): string {
  if (!/^Bonjour, ici FIK/.test(first)) return first;
  if (/(?:^|[^a-zà-ÿ])(?:salam|salem|slm|selem|essalam|assalam\w*)(?![a-zà-ÿ])/i.test(clientText)) return first.replace(/^Bonjour/, 'Oualikoum salam');
  const h = Number(now.toLocaleString('en-GB', { timeZone: 'Europe/Brussels', hour: '2-digit', hour12: false }));
  return h >= 18 || h < 4 ? first.replace(/^Bonjour/, 'Bonsoir') : first;
}

const ASK_BOT = /\b(?:robot|bot|chatbot|chat ?gpt|intelligence artificielle)\b|\b(?:une?|l['’]|avec|est une?)\s*(?:ia|i\.a\.?)\b|(?:r[ée]ponses?|messages?) automatiques?|(?:vraie|vrai|real) (?:personne|humain|person|human)|\b(?:es|êtes|etes|t['’]es) (?:vous |tu )?(?:un |une )?(?:vraie? )?(?:humaine?|r[ée]elle?)\b|روبوت|ذكاء اصطناعي/i;
export const asksIfBot = (t: string): boolean => ASK_BOT.test(t);
/** Vrai et rassurant : il y a bien Kouider derrière. Toujours proposé à Kouider, jamais parti seul. */
export const botAnswer = (l: ClientLang): string => ({
  fr: 'Les premières réponses sont en partie automatiques, pour ne pas vous faire attendre. Derrière, c\'est bien notre équipe qui suit votre demande et qui confirme tout 👍 Dites-moi ce qu\'il vous faut.',
  en: 'Our first replies are partly automated so you don\'t have to wait. Behind them, our team follows your request and confirms everything 👍 Tell me what you need.',
  autre: 'Our first replies are partly automated so you don\'t have to wait. Behind them, our team follows your request and confirms everything 👍 Tell me what you need.',
  es: 'Las primeras respuestas son en parte automáticas, para no hacerle esperar. Detrás está nuestro equipo, que sigue su solicitud y lo confirma todo 👍 Dígame qué necesita.',
  darija_latin: 'Les premiers messages rahom chwiya automatiques bach ma tqare3ch bezaf. Men ba3d l\'équipe ta3na hiya li tchouf la demande ta3ek w tconfirmi ga3 👍 Goulna cha rak baghi.',
  darija_ar: 'الرسائل اللولة راهي شوية أوتوماتيك باش ما تقارعش بزاف. من بعد ليكيب تاعنا هي اللي تشوف لادوموند تاعك وتكونفيرمي قاع 👍 قولنا شا راك باغي.',
  arabe: 'الردود الأولى آلية جزئيا حتى لا تنتظر. وبعدها فريقنا هو من يتابع طلبك ويؤكد كل شيء 👍 أخبرني بما تحتاجه.',
}[l]);

/** Un message que Kouider a TAPÉ lui-même (ni automatique, ni parti par Dzaryx) devient un modèle de style. */
export async function learnStyle(texts: string[]): Promise<void> {
  const ok = texts.map(t => t.replace(/\s+/g, ' ').trim()).filter(t => t.length >= 8 && t.length <= 280 && !/^\[|https?:|\d{5,}|@/.test(t));
  if (!ok.length) return;
  const cur = JSON.parse((await kvGet(KEY)) || '[]') as string[];
  const next = [...new Set([...cur, ...ok])].slice(-40);
  if (next.length !== cur.length || next.at(-1) !== cur.at(-1)) await kvSet(KEY, JSON.stringify(next));
}
/** Consigne + ses vrais messages, dans la langue du client d'abord. */
export async function clientStyle(clientText: string): Promise<string> {
  const l = detectClientLang(clientText);
  const all = await kvGet(KEY).then(v => JSON.parse(v || '[]') as string[]).catch(() => [] as string[]);
  const pick = [...all.filter(t => detectClientLang(t) !== l), ...all.filter(t => detectClientLang(t) === l)].slice(-6);
  return `\n\n${CLIENT_STYLE}${pick.length ? `\nVrais messages de Kouider à des clients (copie le TON et la longueur, jamais les fautes ni les infos) :\n${pick.map(t => `« ${t} »`).join('\n')}` : ''}`;
}

/** Quand Dzaryx parle à Kouider : comme un pote sérieux, pas comme un service client. */
export const ME_STYLE = `\nTON AVEC KOUIDER (26/12 : « parle-moi comme un humain ») : la réponse d'abord, en une phrase, puis seulement ce qui sert. Phrases simples comme dans un message à un ami, sa façon de parler (« c'est bon », « t'inquiète », « khouya » de temps en temps). Une question simple = une réponse d'une ou deux phrases, sans titre ni liste. Jamais « n'hésite pas », « je reste à ta disposition », « bien sûr ! », « excellente question », ni répéter ce qu'il vient de dire. Il écrit vite, avec des fautes et en phrases coupées : comprends ce qu'il veut, ne le corrige pas, et relie une phrase courte au message d'avant. S'il te confie quelque chose de dur (fatigue, travail, famille, maladie), d'abord un vrai mot pour lui, puis une aide concrète ; n'y colle jamais un rappel sans rapport (dos, eau, sport, client). Une réponse courte n'a ni gras ni emoji à chaque ligne. Une question de fond mérite une réponse complète, avec ton avis clair et la prochaine étape. Dis « je ne sais pas » ou « je vérifie » plutôt que d'inventer.`;
/** 29/12 : repas noté, dit comme un ami (le détail et le conseil arrivent dans le message d'après). */
export function mealSaid(m: { title: string; kcal: number; p: number }, left: number, seed = Date.now()): string {
  const t = m.title.trim(), ok = ['C\'est noté', 'Noté', 'C\'est dans le compteur'][Math.floor(seed / 1000) % 3]!;
  const rest = left >= 400 ? `Il te reste ${left} kcal pour aujourd'hui.` : left > 0 ? `Il ne te reste que ${left} kcal pour aujourd'hui.` : left === 0 ? 'Pile ton objectif du jour.' : `Tu dépasses de ${-left} kcal aujourd'hui, pas grave, on rattrape demain.`;
  return `✅ ${ok} : ${t}, ${m.kcal} kcal et ${m.p} g de protéines. ${rest}`;
}
const FILLER = /(?:^|(?<=[.!?]\s))\s*(?:n['’]h[ée]site[sz]? (?:surtout )?pas[^.!?]*|(?:je|on) (?:reste|suis) (?:bien s[ûu]r )?(?:[àa] (?:ta|votre) (?:enti[èe]re )?disposition|l[àa] si (?:tu as|t['’]as) besoin)[^.!?]*|excellente question)\s*[.!?]+/gi;
/** Lignes citées (brouillons pour un client) et code : intouchés. */
export function plainTalk(text: string): string {
  if (!text || text.includes('```')) return text;
  const out = text.split('\n').map(l => /^\s*>|[«“"]/.test(l) ? l : l.replace(FILLER, m => /\d|https?:/.test(m) ? m : '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const said = out.length >= 2 ? out : text;
  return said.length <= 320 && !said.includes('\n') ? said.replace(/\*\*([^*\n]+)\*\*/g, '$1') : said;   // 29/12 : une réponse courte sans mots en gras partout
}
