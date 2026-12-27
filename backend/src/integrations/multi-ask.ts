/**
 * PLUSIEURS DEMANDES DANS UN SEUL MESSAGE (27/12). « Rappelle-moi à 17h d'appeler le garage et à 19h de prendre la créatine » :
 * le code faisait la première, mettait la seconde dans le texte du rappel (ou l'oubliait) et répondait « c'est fait ».
 * Ici le message est coupé en demandes complètes ; celles que le code sait faire sont faites, le reste part au cerveau EN UNE FOIS.
 */
import { stripCtx } from './strip-ctx.js';

const flat = (s: string) => s.replace(/[’`]/g, "'").replace(/[\u00c0-\u024f]/g, c => c.normalize('NFD')[0]!).toLowerCase();   // même longueur que l'original
const DAY = "(?:demain|apres[- ]demain|aujourd'hui|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)";
/** Début d'une vraie nouvelle demande (ordre ou question), jamais un simple détail. */
const START = "(?:r+app?ell?e?s?[- ]?moi|mets?[- ]|note[- ]|ajoute[- ]|enleve[- ]|supprime[- ]|annule[- ]|decale[- ]|deplace[- ]|change[- ]|programme[- ]|donne[- ]?moi|dis[- ]?moi|montre[- ]?moi|envoie?[- ]?moi|fais[- ]?moi|reveille[- ]?moi|appelle[- ]?moi|cherche[- ]|c'est quoi |c'est quand |quel(?:le)?s? |combien |est[- ]ce que |qu'est[- ]ce |j'ai (?:bu|mange|dormi) |je travaille )";
const TIME = `(?:(?:${DAY}\\s+)?(?:a\\s+)?\\d{1,2}\\s?(?:h|:)\\s?\\d{0,2}\\s+(?:de |d'|pour |que |qu'|la |le |les |l'|mon |ma |mes ))`;
const LINK = "(?:\\s*[,;]?\\s+(?:et puis|et aussi|et apres|et|puis|ensuite|aussi)\\s+|\\s*[.;!?\\n]+\\s*(?:et |puis |ensuite |aussi )?|\\s*,\\s*)";
const REMIND = /^(?:stp\s+|s'il te plait\s+)?r+app?ell?e?s?[- ]?moi\b/;
// texte destiné à quelqu'un d'autre, citation, longue explication, condition : on ne coupe rien
const NO_CUT = /[«»"“”]|\b(?:dis|dit|ecris|envoie|envoi|reponds?|demande)[- ](?:a|au|aux|lui|leur|le|la)\b|\b(?:traduis|corrige|resume|message pour)\b|\bsi (?:je|tu|il|elle|on|jamais)\b|https?:/;

export function splitAsks(raw: string): string[] {
  const msg = stripCtx(raw).replace(/\s+/g, ' ').trim(), t = flat(msg);
  if (msg.length < 18 || msg.length > 320 || t.length !== msg.length || NO_CUT.test(t)) return [msg];
  const remind = REMIND.test(t);
  const re = new RegExp(`${LINK}(?=${START}${remind ? `|${TIME}` : ''})`, 'g');
  const cuts: Array<[number, number]> = [];
  for (const m of t.matchAll(re)) if (m[0].length) cuts.push([m.index, m.index + m[0].length]);
  const parts: string[] = []; let from = 0;
  for (const [a, b] of cuts) { parts.push(msg.slice(from, a) + (/\?/.test(msg.slice(a, b)) ? ' ?' : '')); from = b; }
  parts.push(msg.slice(from));
  const clean = parts.map(p => p.trim()).filter(Boolean);
  if (clean.length < 2 || clean.length > 4 || clean.some(p => p.split(/\s+/).length < 2)) return [msg];
  // le jour dit une fois vaut pour la suite ; « et à 19h de… » reste un rappel
  let day = '';
  return clean.map((p, i) => {
    const f = flat(p), own = new RegExp(`\\b${DAY}\\b`).exec(f);
    let out = p;
    if (i && remind && !new RegExp(`^${START}`).test(f)) out = `rappelle-moi ${!own && day ? `${day} ` : ''}${p}`;
    else if (i && !own && day && /^(?:annule|decale|deplace|supprime)\b/.test(f)) out = `${p} ${day}`;
    if (own) day = p.slice(own.index, own.index + own[0].length);
    return out;
  });
}

type Run = (part: string) => Promise<{ text: string; direct: boolean } | null>;
/** Fait ce que le code sait faire. null = rien coupé ou rien fait par le code → le message suit son chemin normal. */
export async function runAsks(raw: string, run: Run): Promise<{ done: Array<{ ask: string; text: string }>; rest: string } | null> {
  const parts = splitAsks(raw);
  if (parts.length < 2) return null;
  const done: Array<{ ask: string; text: string }> = [], rest: string[] = [];
  for (const p of parts) {
    const r = await run(p).catch(() => null);
    if (r?.direct && r.text) done.push({ ask: p, text: r.text }); else rest.push(p);
  }
  return done.length ? { done, rest: rest.join(' ; ') } : null;
}
