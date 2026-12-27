/**
 * 27/12 : LE message du dimanche. Entre 17 h et 21 h 15 il recevait plus de 15 bilans à la suite,
 * certains disant la même chose, d'autres le contraire. Ils sont gardés, puis racontés en UN message, comme un ami qui a suivi sa semaine.
 * Rien n'est perdu : « détaille ma semaine » redonne tout. Jamais gardés ici : clients, alertes, questions à boutons, fichiers.
 */
import { kvGetStrict, kvSet } from '../integrations/app-store.js';

export interface SunItem { at: number; text: string }
const KEY = 'sunday:bundle', FULL = 'sunday:full';

const WEEKLY: RegExp[] = [
  /^🧭 (REVUE DE VIE|GPS de vie)/, /^📊 (TA SEMAINE SNUS|Bilan sport|Ta semaine|Bilan objectif)/, /^🧠 TA SEMAINE/, /^🦊 La semaine de/, /^📈 Ce que j'ai appris/, /^🗓️? ?(Semaine du|Arrivées et retours|MA SEMAINE|Ta semaine)/,
  /^🕊️ Bilan LIBERTÉ de la semaine/, /^🤵 Ce que j'ai fait/, /^(⚠️ En retard|🚀 En avance) sur ton objectif/, /^(✅ Dans les temps|🤒 Objectif en pause|🏋️ Objectif)/, /^😴 Bilan sommeil/, /^⏳ Banque du temps/, /^🎬 RÉUNION DE TON ÉQUIPE/, /^💰 .{0,30}semaine/i,
];
const bxl = (now: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now).map(x => [x.type, x.value])); return { sun: p['weekday'] === 'Sun', hm: `${p['hour']}:${p['minute']}` }; };
export const isWeekly = (text: string): boolean => WEEKLY.some(r => r.test(text.trim()));
export function holdForSunday(text: string, now = Date.now()): boolean { const { sun, hm } = bxl(now); return sun && hm >= '17:00' && hm < '21:14' && isWeekly(text); }

let chain: Promise<unknown> = Promise.resolve();   // plusieurs bilans partent à la même seconde (19 h) : un par un, sinon l'un efface l'autre
export function addToSunday(text: string): Promise<void> {
  const run = chain.then(async () => {
    const l = JSON.parse((await kvGetStrict(KEY)) || '[]') as SunItem[], head = text.trim().split('\n')[0]!;
    if (l.some(i => i.text.split('\n')[0] === head)) return;
    await kvSet(KEY, JSON.stringify([...l, { at: Date.now(), text: text.trim().slice(0, 3000) }].slice(-25)), 26 * 3600);
  });
  chain = run.catch(() => {});
  return run;
}

const isPrivate = (t: string) => /^🕊️/.test(t);
const noPrivate = (t: string) => t.replace(/[^.\n]*Libert[ée][^.\n]*\.?/gi, '').replace(/\n{3,}/g, '\n\n');
/** Les nombres d'un texte (« 12 345 » = 12345, « 1.5 » = « 1,5 »). */
export const numbersOf = (t: string): string[] => (t.replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, '$1').match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => n.replace(',', '.').replace(/^0+(?=\d)/, '').replace(/\.0+$/, ''));
/** L'IA raconte, le code vérifie : aucun nombre qui n'est pas dans les bilans, ni phrase de robot, ni trop long. */
export function sundayOk(out: string, src: string): boolean {
  const have = new Set(numbersOf(src).flatMap(n => [n, String(Math.round(Number(n)))]));   // « 10.6 h » peut se dire « 11 heures »
  return out.length >= 200 && out.length <= 1700 && numbersOf(out).every(n => have.has(n)) && !/[#*|`]|liberté|m[ée]dicament|\bdemis?\b|n'h[ée]site|disposition|en tant que/i.test(out);
}
/** Secours sans IA : le titre et l'essentiel de chaque bilan, jamais coupé au milieu d'une ligne. */
export function plainSunday(items: SunItem[], max = 3300): string {
  const out: string[] = [];
  let len = 0;
  for (const i of items) {
    const [head, ...rest] = i.text.split('\n').map(l => l.trim()).filter(Boolean);
    const keep = rest.filter(l => l.length <= 220 && !/^\(|^👉|^Je t'appelle/.test(l)).slice(0, 2), b = [head!.slice(0, 120), ...keep].join('\n');
    if (len + b.length > max) continue;
    out.push(b); len += b.length;
  }
  return out.join('\n\n');
}
const ORDER = [/^🧭 REVUE/, /MA SEMAINE/, /objectif/i, /^📊 Bilan sport/, /^😴/, /^🧠/, /^🎬/, /^📈/];
const rank = (t: string) => { const i = ORDER.findIndex(r => r.test(t.split('\n')[0]!)); return i < 0 ? 99 : i; };

export async function composeSunday(items: SunItem[], ai: (src: string) => Promise<string>): Promise<string> {
  const l = [...items].sort((a, b) => rank(a.text) - rank(b.text) || a.at - b.at), open = l.filter(i => !isPrivate(i.text)), src = open.map(i => noPrivate(i.text)).join('\n\n');   // le programme privé ne va jamais à l'IA (elle le prenait pour un autre projet)
  const told = open.length ? (await ai(src.slice(0, 14_000)).catch(e => { console.warn('[dimanche] IA :', e instanceof Error ? e.message : e); return ''; })).replace(/\*\*/g, '').replace(/\s+[—–]\s+/g, ', ').trim() : '';
  const body = sundayOk(told, src) ? told : plainSunday(open.map(i => ({ ...i, text: noPrivate(i.text) })));
  const lib = l.find(i => isPrivate(i.text)), days = lib ? (lib.text.match(/✅/g) ?? []).length : 0;
  return [`🧭 Ta semaine`, body, days ? `🕊️ Et ${days} jour${days > 1 ? 's' : ''} dans ton plan. Je suis fier de toi.` : '', l.some(i => /^🧭 REVUE/.test(i.text)) ? `Qu'est-ce que tu veux réussir la semaine prochaine ? Dis-moi 1 à 3 choses, je les mets dans ton agenda.` : '', `(« détaille ma semaine » pour tous les chiffres)`].filter(Boolean).join('\n\n');
}

const SYSTEM = `Tu écris à Kouider son message du dimanche soir, à partir de tous les bilans ci-dessous. Tu es son assistant et tu le connais bien : tu lui parles comme un ami sérieux, tu le tutoies.
Forme : 90 à 170 mots, 3 petits paragraphes, français simple et parlé, phrases courtes. Aucun titre, aucune liste, aucun gras, 2 emojis au maximum.
1er paragraphe : comment s'est passée sa semaine, le bon d'abord. 2e : ce qui compte vraiment (2 ou 3 choses, avec leurs chiffres exacts). 3e : LA chose à faire la semaine prochaine, et pourquoi.
Règles : n'écris que des chiffres présents dans les bilans, tels quels, sans calculer (tu peux seulement arrondir « 10.6 » en « 11 »). Un poids visé au-dessus du poids actuel, c'est du muscle à prendre. Son départ, c'est s'installer à Oran, c'est décidé : aucune destination à choisir. Son épargne ne se dépense pas. S'il est malade, c'est normal qu'il n'ait pas fait de sport : ne lui reproche rien, et le 3e paragraphe est seulement de se reposer et de reprendre le sport une fois guéri (aucune séance, même légère, avant). Pas de mesures médicales (cœur, VFC, tension) ni de conclusion sur sa santé à partir de son poids ou de ses repas. « 0 noté » veut dire « pas noté », jamais « pas fait », surtout pour son fils et sa famille. Ne parle pas des locations absentes, c'est son choix. Ne parle pas de toi ni de ton travail technique (messages envoyés, coût, appels, rappels) : c'est sa semaine à lui. Une visite du site ou un mail n'est pas une victoire : ne gonfle rien. Ne le relance pas sur un point que le bilan dit déjà fait. Si deux bilans se contredisent, n'en parle pas. Ne parle jamais de médicaments ni du programme Liberté. N'annonce aucune action que tu n'as pas faite.
Réponds UNIQUEMENT avec le message.`;
async function askAi(src: string): Promise<string> {
  const { runReadOnlyAgent } = await import('../integrations/readonly-agent.js');
  const ill = await import('../integrations/sport-coach.js').then(m => m.sickOn()).catch(() => false);
  return (await runReadOnlyAgent(`${ill ? 'IL EST MALADE en ce moment.\n\n' : ''}BILANS DE LA SEMAINE :\n${src}`, { sessionId: 'sunday_message', maxRounds: 1, maxTokens: 900, system: SYSTEM })).text;
}
/** 21 h 15 (ou au point suivant si le serveur redémarrait) : envoie le message. false = rien à dire. */
export async function sendSunday(extra: string[] = []): Promise<boolean> {
  await chain;
  const l = JSON.parse((await kvGetStrict(KEY)) || '[]') as SunItem[];
  if (!l.length) return false;
  const text = await composeSunday(l, askAi);
  await kvSet(FULL, JSON.stringify(l), 6 * 86_400);
  const { queueTelegramMessage } = await import('./tg-outbox.js');
  let chunk = text;   // Telegram coupe à 4000 : jamais une info au milieu
  for (const x of extra) { if (chunk.length + x.length > 3800) { await queueTelegramMessage(chunk, undefined, 'kouider', undefined, true, true); chunk = x; } else chunk += `\n\n— — —\n\n${x}`; }
  await queueTelegramMessage(chunk, undefined, 'kouider', undefined, true, true);   // 27/12 : retenu jusqu'à 22 h 30 par le bouclier famille ; « ne me dérange pas » le garde toujours
  await kvSet(KEY, '[]', 60);
  return true;
}
/** « détaille ma semaine » → tous les bilans, en entier. */
export const weekDetailAsk = (t: string): boolean => /^(?:d[ée]taille?[rsz]?|montre|donne|envoie)(?:[ -]moi)? (?:tout )?(?:le d[ée]tail de |les chiffres de )?(?:ma|la) semaine(?: en d[ée]tails?| compl[èe]te)?[ .!]*$/i.test(t.trim());
export async function weekDetail(): Promise<string | null> {
  const l = JSON.parse((await kvGetStrict(FULL)) || '[]') as SunItem[];
  return l.length ? l.map(i => i.text).join('\n\n— — —\n\n') : null;
}

/** « résume ma semaine », « tu trouves que ma semaine était comment ? » → 27/12 : un pavé de robot avec des chiffres faux. Même récit vérifié que le dimanche. */
export const weekSayAsk = (t: string): boolean => {
  const n = t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/^(?:(?:dis|hey|salut|dzaryx|stp|bon|et)[ ,]+)+/, '').replace(/[ ,]*(?:stp|s'il te plait|dzaryx)?[ ?!.…]*$/, '');
  return n.length < 70 && (/^(?:resume[sz]?|raconte|fais)(?:[ -]moi)?(?: (?:le|un) (?:bilan|resume|point) (?:de|sur))? (?:ma|la) semaine$/.test(n)
    || /^(?:le |mon |un )?(?:bilan|resume) de (?:ma|la) semaine$/.test(n)
    || /^(?:tu (?:trouves?|penses?) (?:que |quoi de )?)?(?:c'etait comment |comment (?:etait|s'est passee) )?(?:ma|cette) semaine(?: (?:etait|a ete|s'est passee))?(?: comment)?$/.test(n) && /comment|trouve|pense/.test(n));
};
export async function weekSay(): Promise<string | null> {
  const read = async (k: string) => JSON.parse((await kvGetStrict(k)) || '[]') as SunItem[];
  const now = Date.now(), held = await read(KEY), full = held.length ? held : (await read(FULL)).filter(i => now - i.at < 2 * 86_400_000);
  const have = (r: RegExp) => full.some(i => r.test(i.text)), add: SunItem[] = [];
  const get = async (head: string, f: () => Promise<string>) => { const t = await f().catch(() => ''); if (t) add.push({ at: now, text: `${head}\n${t}` }); };
  await Promise.all([
    have(/^🧭 REVUE/) ? null : get('🧭 REVUE DE VIE (7 derniers jours)', () => import('../integrations/life-plus.js').then(m => m.weekFacts())),
    have(/^📊 Bilan sport/) ? null : get('📊 Bilan sport', () => import('../integrations/sport-coach.js').then(m => m.sportWeeklyReport(false))),
  ]);
  const l = [...full, ...add];
  return l.length ? (await composeSunday(l, askAi)).replace(/\n\n\(« détaille ma semaine »[^)]*\)$/, full.length ? '$&' : '') : null;
}
