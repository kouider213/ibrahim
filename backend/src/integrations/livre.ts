// 20/12/2026 — LIVRE « Partis de rien » (privé, écrit pour Kouider) : 20 parcours + 2 bonus, PDF + un vocal par chapitre.
// Le contenu n'est PAS dans le dépôt (public) : il vit dans le bucket privé Supabase « livre » (index.json, livre.pdf, audio/NN.mp3).
// « je me suis arrêté page 50 », « le chapitre suivant », « chapitre 7 », « le chapitre sur Rockefeller », « où j'en suis dans le livre »,
// « envoie-moi le livre » → réponse du code + vocal ; une question sur un parcours du livre → le cerveau reçoit le chapitre.
import { stripCtx } from './strip-ctx.js';

export interface Chap { n: number; titre: string; sous_titre: string; page: number | null; verite: string; lecons: string[]; action: string; texte: string }
interface Index { titre: string; pages: number; chapitres: Chap[] }
const BUCKET = 'livre';
let cache: { at: number; idx: Index } | null = null;

async function sb() { return (await import('./supabase.js')).supabase; }
export async function loadIndex(): Promise<Index | null> {
  if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.idx;
  const { data } = await (await sb()).storage.from(BUCKET).download('index.json');
  if (!data) return null;
  const idx = JSON.parse(await data.text()) as Index; cache = { at: Date.now(), idx }; return idx;
}
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Noms qu'on peut dire pour un chapitre (« Rockefeller », « Ford », « IKEA », « Airbnb »…). */
const ALIAS: Record<number, string[]> = {
  1: ['marvin', 'ndiaye', 'fresheo'], 2: ['walter jacobs', 'jacobs', 'hertz'], 3: ['jack taylor', 'enterprise'], 4: ['chung', 'hyundai', 'ju-yung', 'ju yung'],
  5: ['henry ford', 'ford'], 6: ['honda', 'soichiro'], 7: ['rebrab', 'cevital'], 8: ['yassir'], 9: ['altrad'], 10: ['abd al-rahman', 'abderrahmane', 'abdel rahman', 'abderahmane', 'ibn awf', 'ibn auf', 'ibn aouf'],
  11: ['rockefeller', 'rockfeller'], 12: ['carnegie'], 13: ['rothschild', 'rotchild', 'rotschild'], 14: ['walton', 'walmart'], 15: ['kroc', 'mcdonald', 'mc do', 'macdo'],
  16: ['kamprad', 'ikea'], 17: ['chesky', 'airbnb'], 18: ['koum', 'whatsapp'], 19: ['dangote'], 20: ['bezos', 'amazon'], 21: ['choses utiles', '50 trucs utiles'], 22: ['choses etonnantes', 'choses interessantes', '50 trucs interessants'],
};
export function findChapter(t: string): number | null {
  const s = norm(t);
  for (const [n, a] of Object.entries(ALIAS)) if (a.some(x => new RegExp(`(?:^|[^a-z])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^a-z]|$)`).test(s))) return Number(n);
  return null;
}
export function chapterOfPage(idx: Index, page: number): Chap | null {
  const c = idx.chapitres.filter(x => x.page != null && x.page <= page).sort((a, b) => b.page! - a.page!)[0];
  return c ?? idx.chapitres[0] ?? null;
}

export type Cmd = { kind: 'page'; page: number; next: boolean } | { kind: 'mark'; n: number; next: boolean } | { kind: 'chap'; n: number } | { kind: 'name'; n: number } | { kind: 'next' } | { kind: 'where' } | { kind: 'pdf' } | { kind: 'lesson'; n: number | null } | { kind: 'defi' };
const BOOK = /\b(?:livre|bouquin|chapitres?|partis de rien)\b/i;
const NUM = ['zero', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf', 'vingt', 'vingt-et-un', 'vingt-deux'];
const STOP = "(?:ar+et+e*[rz]?|j'en (?:suis|etais)|rendu|arrive)";
/** 28/12 : « Je m'étais arette a quel chapitre » n'était pas reconnu → le cerveau a répondu « pas de marque-page » alors qu'il y en avait un. */
const WHERE = [
  new RegExp(`\\b${STOP}\\b.{0,25}\\bquel+e?s? (?:chapitre|page)\\b`), new RegExp(`\\bquel+e?s? (?:chapitre|page)\\b.{0,30}\\b(?:${STOP}|je suis|j'etais)\\b`),
  // sans le mot « livre » : seulement si toute la phrase est cette question (pas une série, pas la séance)
  /^(?:(?:non|dis|et|stp|dzaryx)[ ,]+)*(?:(?:rap+el+e|dis|redis)[- ](?:moi|toi) )?(?:juste )?(?:ou|quand) (?:est[- ]ce que )?je (?:me suis|m'etais|m'suis) ar+et+e*[rz]?[ ?.!]*$/,
  /^je (?:me suis|m'etais|m'suis) ar+et+e*[rz]? (?:a )?ou(?: deja)?[ ?.!]*$/,
];
export function parseLivre(raw: string): Cmd | null {
  const t = stripCtx(raw).replace(/\s+/g, ' ').trim(); if (!t || t.length > 300) return null;
  const s = norm(t).replace(/[’‘]/g, "'").replace(/\bchapitre ([a-z]+(?:-[a-z]+)*)/g, (m, w: string) => NUM.includes(w) ? `chapitre ${NUM.indexOf(w)}` : m), next = /\b(?:suivant|prochain|d'apres|la suite|continue)\b/.test(s);
  if (WHERE.some(r => r.test(s))) return { kind: 'where' };
  const pg = /\b(?:ar+et+e*[rz]?|lu jusqu'?)\b[^.?!]{0,25}\bpage\s*(\d{1,3})\b/.exec(s) ?? (BOOK.test(s) ? /\bpage\s*(\d{1,3})\b/.exec(s) : null);
  if (pg) return { kind: 'page', page: Number(pg[1]), next };
  // 22/12 : « je me suis arette au chapitre 5 » (fautes comprises) n'était pas compris → le cerveau posait une question
  const mk = /\b(?:ar+et+e*[rz]?|j'en suis|je suis|suis rendu|lu jusqu'?|fini|termine|j'ai (?:lu|ecoute))\b[^.?!]{0,20}\bchapitre\s*(\d{1,2})\b/.exec(s);
  if (mk && (next || !/\b(?:envoie|mets|joue|renvoie|vocal|audio)\b/.test(s))) return { kind: 'mark', n: Number(mk[1]), next };
  // 20/12 : « une leçon du livre », « une leçon de Rockefeller », « mon défi du livre »
  if (/\b(?:defi|action)\b/.test(s) && BOOK.test(s) && s.length < 90) return { kind: 'defi' };
  if (/\blecon\b/.test(s) && (BOOK.test(s) || /\b(?:du jour|au hasard)\b/.test(s)) && s.length < 90) return { kind: 'lesson', n: findChapter(s) };
  if (/\bou (?:j'en suis|j'en etais|je suis|j'etais|on en est|on en etait|je (?:me suis|m'etais) ar+et+e*[rz]?)\b|\b(?:j'en suis|j'en etais|ar+et+e*[rz]?) (?:a )?ou\b/.test(s) && BOOK.test(s)) return { kind: 'where' };
  if (BOOK.test(s) && /\b(?:pdf|envoie|renvoie|donne)\b/.test(s) && /\b(?:le livre|mon livre|ce livre|du livre en pdf|livre en pdf)\b/.test(s) && !/chapitre/.test(s)) return { kind: 'pdf' };
  const ch = /\bchapitre\s*(\d{1,2})\b/.exec(s);
  if (ch && /\b(?:envoie|mets|lis|joue|ecoute|vocal|audio|veux|donne|renvoie|passe)\b/.test(s)) return { kind: 'chap', n: Number(ch[1]) };
  if (/\bchapitre\b/.test(s) && next && s.length < 70) return { kind: 'next' };
  if (/\bchapitre\b/.test(s) && next && /\b(?:envoie|mets|lis|joue|ecoute|vocal|audio|veux|donne|passe)\b/.test(s)) return { kind: 'next' };
  if (/\b(?:continue|reprends?)\b.{0,12}\blivre\b/.test(s)) return { kind: 'next' };
  const n = findChapter(s);
  if (n && /\bchapitre\b/.test(s) && /\b(?:envoie|mets|lis|joue|ecoute|vocal|audio|veux|donne|renvoie|passe)\b/.test(s)) return { kind: 'name', n };
  return null;
}

async function pos(): Promise<{ n: number; page?: number; at?: string } | null> {
  const { kvGet } = await import('./app-store.js'); try { return JSON.parse((await kvGet('livre:pos')) ?? 'null'); } catch { return null; }
}
async function setPos(n: number, page?: number) { const { kvSet } = await import('./app-store.js'); await kvSet('livre:pos', JSON.stringify({ n, ...(page ? { page } : {}), at: new Date().toISOString() })); }
const label = (c: Chap) => c.n === 0 ? 'Introduction' : c.n <= 20 ? `Chapitre ${c.n} · ${c.titre}` : `Bonus · ${c.titre}`;

async function sendFile(path: string, name: string, caption: string, voice: boolean): Promise<boolean> {
  const { data } = await (await sb()).storage.from(BUCKET).createSignedUrl(path, 6 * 3600);
  if (!data?.signedUrl) return false;
  const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
  await queueTelegramMessage(caption, undefined, 'kouider', { url: data.signedUrl, name, ...(voice ? { voice: true } : {}) }, true);
  return true;
}
export async function sendChapter(c: Chap): Promise<boolean> {
  const nn = String(c.n).padStart(2, '0');
  return sendFile(`audio/${nn}.mp3`, `partis-de-rien-${nn}.mp3`, `🎧 ${label(c)}${c.sous_titre ? ` — ${c.sous_titre}` : ''}${c.page ? ` (page ${c.page})` : ''}`, true);
}

/** Réponse du code, ou null si ce n'est pas une demande sur le livre. */
export async function livreTurn(raw: string): Promise<string | null> {
  const cmd = parseLivre(raw); if (!cmd) return null;
  const idx = await loadIndex().catch(() => null);
  if (!idx) return '📖 Je ne trouve pas le livre sur le serveur pour le moment. Réessaie dans quelques minutes.';
  const C = idx.chapitres, byN = (n: number) => C.find(x => x.n === n) ?? null, last = C[C.length - 1]!.n;
  if (cmd.kind === 'pdf') return (await sendFile('livre.pdf', 'Partis de rien.pdf', `📖 Partis de rien — ${idx.pages} pages`, false)) ? '📖 Je t\'envoie le livre en PDF.' : '📖 Le PDF n\'a pas pu partir, réessaie dans un instant.';
  if (cmd.kind === 'where') {
    const p = await pos(); if (!p) return '📖 Tu n\'as pas encore commencé le livre avec moi. Dis « envoie-moi le chapitre 1 » ou « je suis à la page 12 ».';
    const c = byN(p.n); const nx = byN(p.n + 1), pg = p.page ?? c?.page, le = p.at ? new Date(p.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Africa/Algiers' }) : '';
    return c ? `📖 Tu t'es arrêté au ${label(c)}${pg ? `, page ${pg}` : ''}${le ? ` (noté le ${le})` : ''}.\nPour le réécouter : « envoie-moi le chapitre ${c.n} ».${nx ? ` Pour la suite, ${label(nx)}${nx.page ? ` (page ${nx.page})` : ''} : « le chapitre suivant ».` : ' C\'est le dernier du livre 👏'}` : null;
  }
  if (cmd.kind === 'lesson' || cmd.kind === 'defi') {
    const p = await pos(), parcours = C.filter(x => x.n >= 1 && x.n <= 20);
    const c = cmd.kind === 'lesson' && cmd.n != null ? byN(cmd.n) : cmd.kind === 'defi' ? byN(p?.n && p.n <= 20 ? p.n : 1) : parcours[Math.floor(Math.random() * parcours.length)];
    if (!c) return null;
    if (cmd.kind === 'defi') return `🎯 Ton défi du livre (${label(c)}) :\n${c.action}\n\nQuand c'est fait, dis « le chapitre suivant ».`;
    return `📖 Leçon de ${c.titre} (${c.sous_titre}) :\n${c.lecons[0] ?? c.verite}\n\n🎯 Cette semaine : ${c.action}`;
  }
  if (cmd.kind === 'mark' && !cmd.next) {
    const c = byN(cmd.n); if (!c) return `📖 Il n'y a pas de chapitre ${cmd.n}. Le livre va de l'introduction au chapitre 20, puis deux bonus (21 et 22).`;
    await setPos(c.n); const nx = byN(c.n + 1);
    return `📖 C'est noté : tu t'es arrêté au ${label(c)}${c.page ? ` (page ${c.page})` : ''}.` +
      (nx ? ` La suite, c'est le ${label(nx)}${nx.page ? `, page ${nx.page}` : ''} : dis « le chapitre suivant » et je t'envoie le vocal.` : ' C\'était le dernier 👏');
  }
  let target: Chap | null = null, intro = '';
  if (cmd.kind === 'page') {
    if (cmd.page < 1 || cmd.page > idx.pages) return `📖 Le livre a ${idx.pages} pages. Tu es à quelle page ?`;
    const cur = chapterOfPage(idx, cmd.page)!; await setPos(cur.n, cmd.page);
    if (cmd.next) { target = byN(cur.n + 1); intro = `Page ${cmd.page}, c'est dans le ${label(cur)}. `; if (!target) return `📖 Page ${cmd.page}, c'est la fin du livre (${label(cur)}). Bravo, tu l'as fini 👏`; }
    else if (!/\b(?:envoie|mets|lis|joue|vocal|audio|donne|passe|veux)\b/i.test(raw))   // 28/12 : il dit juste où il s'arrête → noté, pas de vocal
      return `📖 C'est noté : tu t'es arrêté page ${cmd.page}, dans le ${label(cur)}. Quand tu reprends, demande-moi « je m'étais arrêté où dans le livre ? ».`;
    else { target = cur; intro = `Page ${cmd.page}, tu es dans le ${label(cur)}. `; }
  } else if (cmd.kind === 'mark') {
    const c = byN(cmd.n); if (c) await setPos(c.n); target = byN(cmd.n + 1);
    if (!target) return c ? `📖 Le ${label(c)} était le dernier 👏` : `📖 Il n'y a pas de chapitre ${cmd.n}.`;
  } else if (cmd.kind === 'next') {
    const p = await pos(); target = byN(p ? p.n + 1 : 1); if (!target) return '📖 Tu as fini le livre 👏 Tu veux réécouter un chapitre ? Dis par exemple « le chapitre sur Rockefeller ».';
  } else target = byN((cmd as { n: number }).n);
  if (!target) return `📖 Il n'y a pas de chapitre ${cmd.kind === 'chap' ? cmd.n : ''}. Le livre va de l'introduction au chapitre 20, puis deux bonus (21 et 22).`;
  const ok = await sendChapter(target).catch(() => false); if (!ok) return '📖 Le vocal n\'a pas pu partir. Réessaie dans un instant.';
  // 28/12 : réécouter ou piocher un autre chapitre n'efface plus sa place ; elle n'avance que s'il suit l'ordre
  const was = await pos();
  if ((cmd.kind !== 'chap' && cmd.kind !== 'name') || !was || target.n === was.n + 1) await setPos(target.n, cmd.kind === 'page' && !cmd.next ? cmd.page : undefined);
  const after = target.n < last ? ` Quand tu as fini, dis « le chapitre suivant ».` : '';
  return `🎧 ${intro}Je t'envoie le ${label(target)}${target.page ? `, qui commence page ${target.page}` : ''}.${after}`;
}

/** Une question sur un parcours du livre (« la leçon de Sam Walton ») → le chapitre est donné au cerveau, pour répondre à partir du livre. */
export async function livreNote(raw: string): Promise<string> {
  const t = stripCtx(raw); if (t.length > 600) return '';
  const n = findChapter(t), book = BOOK.test(t);
  if (n == null && !book) return '';
  if (n != null && !book && !/\b(?:le[cç]on|appris|histoire|parcours|retenir|conseil|apprendre|m'apprend|enseigne|appliquer|v[ée]cu|commenc[ée]|r[ée]ussi)\b/i.test(t)) return '';
  const idx = await loadIndex().catch(() => null); if (!idx) return '';
  const c = n != null ? idx.chapitres.find(x => x.n === n) : null;
  const toc = idx.chapitres.map(x => `${x.n}. ${x.titre} (${x.sous_titre}${x.page ? `, p. ${x.page}` : ''})`).join(' ; ');
  const p = await pos(), pc = p ? idx.chapitres.find(x => x.n === p.n) : null;
  return `[LIVRE PRIVÉ DE KOUIDER « ${idx.titre} » (${idx.pages} pages, écrit pour lui, PDF + un vocal par chapitre). Sommaire : ${toc}.${c ? `\nCHAPITRE ${c.n} — ${c.titre} :\n${c.verite}\n${c.texte.slice(0, 7000)}` : ''}\nMARQUE-PAGE : ${pc ? `il s'est arrêté au ${label(pc)}${p!.page ? `, page ${p!.page}` : ''}` : 'aucun noté'}.\nRéponds à partir du livre, sans inventer de fait absent. Pour le vocal d'un chapitre, il peut dire « envoie-moi le chapitre ${c?.n ?? 1} » ou « je me suis arrêté page X ».]\n`;
}
