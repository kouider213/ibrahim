/**
 * 05/12 (veille hebdo, idée « l'agent qui apprend de toi » de Hermes Agent) — retouches de brouillon par le code + leçons de style.
 *
 * Cas réels : 03/12 « Non enlève tout le reste apartir de dites moi », 05/12 « Non enlève tout après su vous souhaitez »
 * (fautes de frappe comprises). Le gros cerveau mettait 15-20 s pour réécrire et pouvait toucher au reste du texte.
 * Ici : coupe / suppression EXACTE, instantanée, le reste du message ne bouge pas d'une lettre.
 * Chaque coupe est retenue (kv wa:edit_lessons) et les brouillons suivants (WhatsApp, TikTok) reçoivent la consigne
 * « ne plus écrire ce genre de fin » : il n'a plus à raccourcir à la main.
 * Données privées : uniquement en base (app_kv), rien dans le code.
 */
import { kvGet, kvSet } from './app-store.js';

export interface DraftEdit { draft: string; removed: string; kind: 'cut_end' | 'remove' }
interface Lesson { at: string; kind: DraftEdit['kind']; removed: string; chat?: string }

const LESSONS_KEY = 'wa:edit_lessons';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");

/** Mots du texte avec leur position (tiret et apostrophe = séparateurs : « Dites-moi » = dites + moi). */
function words(text: string): Array<{ w: string; start: number; end: number }> {
  const out: Array<{ w: string; start: number; end: number }> = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ w: norm(m[0]), start: m.index, end: m.index + m[0].length });
  return out;
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length]!;
}
/** Ressemblance de deux mots (0-1) : « su » ≈ « si », « apartir » ≈ « a partir ». */
function wsim(a: string, b: string): number {
  if (a === b) return 1;
  const l = Math.max(a.length, b.length);
  if (l <= 2) return lev(a, b) <= 1 ? 0.8 : 0;
  return 1 - lev(a, b) / l;
}

/** Trouve le passage dicté dans le brouillon, fautes tolérées. Retourne [début, fin] en caractères, ou null. */
export function findPhrase(draft: string, phrase: string): [number, number] | null {
  const D = words(draft), P = words(phrase).map(x => x.w);
  if (!P.length || P.length > D.length) return null;
  let best = 0, at = -1;
  for (let i = 0; i + P.length <= D.length; i++) {
    let s = 0;
    for (let k = 0; k < P.length; k++) s += wsim(D[i + k]!.w, P[k]!);
    s /= P.length;
    if (s > best + 1e-9) { best = s; at = i; }
  }
  // 1 seul mot dicté : il doit être exact (sinon on couperait au hasard) ; plusieurs mots : 75 % de ressemblance
  if (at < 0 || best < (P.length === 1 ? 0.99 : 0.75)) return null;
  return [D[at]!.start, D[at + P.length - 1]!.end];
}

/** Début de la phrase qui contient la position i (après . ! ? … ou un retour à la ligne). */
function sentenceStart(t: string, i: number): number {
  for (let k = i - 1; k >= 0; k--) if (/[.!?…\n]/.test(t[k]!)) return k + 1;
  return 0;
}
function sentenceEnd(t: string, i: number): number {
  const m = /[.!?…](?=\s|$)|\n/.exec(t.slice(i));
  return m ? i + m.index + 1 : t.length;
}

/** Fin propre après une coupe : pas de virgule / deux-points pendants, un point final si besoin. */
function tidyEnd(s: string): string {
  let t = s.replace(/[\s,;:\-–—>*]+$/u, '').trimEnd();
  if (t && !/[.!?…)»"']$/.test(t)) t += '.';
  return t;
}
function tidy(s: string): string {
  return s.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?])/g, '$1').replace(/\n{3,}/g, '\n\n').replace(/^\s*[,.;]\s*/, '').trim();
}

const VERB = String.raw`(?:enl[eè]ve[sz]?|supprime[sz]?|retire[sz]?|coupe[sz]?|vire[sz]?|efface[sz]?|ote[sz]?|ôte[sz]?|en[lr]eve)`;
/** « enlève tout (le reste) après / à partir de / depuis X », « coupe à partir de X », « arrête-toi à X » */
const CUT_RE = new RegExp(String.raw`^\s*(?:non[\s,.!]*)?(?:${VERB}\s+(?:tout\s+)?(?:le\s+reste\s+|la\s+suite\s+|ce\s+qu[ie]\s+(?:il\s+)?y\s+a\s+|ce\s+qui\s+(?:est|vient)\s+)?|arr[eê]te[sz]?[- ]?(?:toi|le)?\s+)(apr[eè]s|[aà]\s*partir\s+d[eu']?|apartir\s+d[eu']?|depuis|[aà])\s*[:«"“]?\s*(.{2,120}?)\s*[»"”]?\s*[.!]?\s*$`, 'i');
/** « enlève la dernière phrase », « enlève la fin » */
const LAST_RE = new RegExp(String.raw`^\s*(?:non[\s,.!]*)?${VERB}\s+(?:juste\s+)?(?:la\s+derni[eè]re\s+phrase|la\s+fin)\s*[.!]?\s*$`, 'i');
/** « enlève (la phrase / le passage) X » — suppression seule. « remplace … par … » = réécriture, laissée au cerveau. */
const DEL_RE = new RegExp(String.raw`^\s*(?:non[\s,.!]*)?${VERB}\s+(?:juste\s+|seulement\s+)?(?:la\s+phrase\s+|le\s+passage\s+|le\s+bout\s+|la\s+partie\s+)?[:«"“]?\s*(.{4,160}?)\s*[»"”]?\s*[.!]?\s*$`, 'i');

/**
 * Retouche dictée par Kouider sur un brouillon → nouveau brouillon, par le code. null = pas une retouche simple
 * (ou passage introuvable) : le cerveau réécrit comme avant.
 */
export function applyDraftEdit(message: string, draft: string): DraftEdit | null {
  const msg = message.trim();
  if (!draft || msg.length > 200 || /\b(remplace|par\s+[«"]|ajoute|rajoute|mets?\s+plut[oô]t|traduis|en\s+darija|en\s+arabe|en\s+anglais)\b/i.test(msg)) return null;

  if (LAST_RE.test(msg)) {
    const body = draft.trimEnd().replace(/[.!?…]+$/, '');
    const s = sentenceStart(body, body.length);
    if (s <= 0) return null;
    const removed = draft.slice(s).trim();
    return { draft: tidyEnd(draft.slice(0, s)), removed, kind: 'cut_end' };
  }

  const c = CUT_RE.exec(msg);
  if (c) {
    const how = norm(c[1]!);
    const phrase = c[2]!.replace(/^(?:la\s+phrase|le\s+passage|le\s+mot)\s+/i, '');
    const pos = findPhrase(draft, phrase);
    if (!pos) return null;
    const ss = sentenceStart(draft, pos[0]);
    const atSentenceStart = !/[\p{L}\p{N}]/u.test(draft.slice(ss, pos[0]));
    // « après X » : X ouvre une phrase (« après si vous souhaitez ») → on coupe À PARTIR de X ; sinon après la phrase de X.
    // « à partir de / depuis X » : on coupe à partir de X (de sa phrase entière si X est dans les 3 premiers mots).
    let cut: number;
    if (/^apr/.test(how)) cut = atSentenceStart ? pos[0] : sentenceEnd(draft, pos[1]);
    else cut = atSentenceStart || words(draft.slice(ss, pos[0])).length <= 3 ? ss : pos[0];
    const kept = tidyEnd(draft.slice(0, cut));
    const removed = draft.slice(cut).trim();
    if (!removed || kept.length < 10) return null;
    return { draft: kept, removed, kind: 'cut_end' };
  }

  const d = DEL_RE.exec(msg);
  if (d && !/^(tout|le\s+reste|la\s+suite)\b/i.test(d[1]!)) {
    const pos = findPhrase(draft, d[1]!);
    if (!pos) return null;
    const ss = sentenceStart(draft, pos[0]), se = sentenceEnd(draft, pos[1]);
    const sentLen = words(draft.slice(ss, se)).length, phLen = words(draft.slice(pos[0], pos[1])).length;
    // Passage = presque toute la phrase → la phrase entière part ; sinon seulement les mots dictés
    const [a, b] = phLen >= sentLen * 0.6 ? [ss, se] : [pos[0], pos[1]];
    const removed = draft.slice(a, b).trim();
    let out = tidy(draft.slice(0, a) + ' ' + draft.slice(b));
    if (b >= draft.trimEnd().length - 1) out = tidyEnd(out);
    if (out.length < 10 || out === draft.trim()) return null;
    return { draft: out, removed, kind: b >= draft.trimEnd().length - 1 ? 'cut_end' : 'remove' };
  }
  return null;
}

async function lessons(): Promise<Lesson[]> {
  try { return JSON.parse((await kvGet(LESSONS_KEY)) || '[]') as Lesson[]; } catch { return []; }
}

/** Retient la retouche (30 dernières, 60 jours). */
export async function noteDraftEdit(e: DraftEdit, chat?: string): Promise<void> {
  const all = (await lessons()).filter(l => Date.now() - Date.parse(l.at) < 60 * 86_400_000);
  all.push({ at: new Date().toISOString(), kind: e.kind, removed: e.removed.slice(0, 220), ...(chat ? { chat } : {}) });
  await kvSet(LESSONS_KEY, JSON.stringify(all.slice(-30)), 90 * 86_400);
}

/** Consigne ajoutée aux prompts de brouillon (WhatsApp, TikTok) : ce que Kouider a déjà coupé, à ne plus écrire. */
export async function draftStyleHint(): Promise<string> {
  const recent = (await lessons()).filter(l => Date.now() - Date.parse(l.at) < 45 * 86_400_000);
  if (!recent.length) return '';
  const ends = recent.filter(l => l.kind === 'cut_end');
  const ex = recent.slice(-5).reverse().map(l => `« ${l.removed.replace(/\s+/g, ' ').slice(0, 140)} »`).join(' ; ');
  return `\n\nCE QUE KOUIDER A DÉJÀ COUPÉ DANS TES BROUILLONS (${recent.length} fois ces dernières semaines${ends.length ? `, dont ${ends.length} fois la FIN du message` : ''}) — ne réécris plus ce genre de passage : ${ex}.`
    + (ends.length >= 2 ? ' Il veut des messages qui S\'ARRÊTENT dès que l\'info utile est dite : pas de phrase finale de politesse ou de relance (« Si vous souhaitez… », « n\'hésitez pas… », « Dites-moi… », « À tout de suite ! », proposition d\'appel ou de visite) sauf s\'il l\'a demandée.' : '')
    + ' (Ses règles écrites restent prioritaires : au 1er échange d\'une demande de location, la question dates + âge du conducteur reste.)';
}

/** Pour le rapport / l'app : nombre de retouches retenues. */
export async function draftEditCount(): Promise<number> { return (await lessons()).length; }
