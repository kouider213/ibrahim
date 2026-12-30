// MON MONDE — réunit la progression de plusieurs téléphones sans rien perdre ni compter deux fois.
// Le MÊME fichier existe côté serveur (backend/src/integrations/monde-merge.ts) : un test vérifie qu'ils sont identiques.
export interface MDay { s: number; r: number; extra?: number }
export interface MPart { t: number; g: number; d: Record<string, MDay> }
export interface MKnown { n: number; ok: number; box: number; at: number }
export interface MGame { lvl: number; up: number; down: number; plays: number }
export interface MState {
  v: 1; name: string; born: string; lang: string; minutes: number; music: boolean; gifts: number; giftsSeen: number; stars: number; at: number;
  words: Record<string, MKnown>; games: Record<string, MGame>; days: Record<string, MDay>;
  /** ce que chaque téléphone a gagné de son côté : les totaux sont la somme */
  parts?: Record<string, MPart>;
  /** quand les réglages / la date de naissance ont changé */
  setAt?: number; gAt?: number;
  /** mots qu'il dit déjà, cochés par les parents */
  says?: Record<string, { on: boolean; at: number }>;
  mode?: string; mic?: boolean;
}
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
const max = (a: unknown, b: unknown): number => Math.max(num(a), num(b));
const keys = (a: object | undefined, b: object | undefined): string[] => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];
function dayMax(a: MDay | undefined, b: MDay | undefined): MDay { const e = max(a?.extra, b?.extra); return { s: max(a?.s, b?.s), r: max(a?.r, b?.r), ...(e ? { extra: e } : {}) }; }
/** Une ancienne progression (avant les deux téléphones) devient la part « base ». */
export const partsOf = (s: MState): Record<string, MPart> => s.parts ?? { base: { t: num(s.stars), g: num(s.gifts), d: s.days ?? {} } };
/** Recalcule les totaux à partir des parts. */
export function total(s: MState): MState {
  const parts = partsOf(s), days: Record<string, MDay> = {}; let t = 0, g = 0;
  for (const p of Object.values(parts)) { t += num(p.t); g += num(p.g); for (const [k, d] of Object.entries(p.d ?? {})) { const o = (days[k] ??= { s: 0, r: 0 }); o.s += num(d.s); o.r += num(d.r); const e = max(o.extra, d.extra); if (e) o.extra = e; } }
  return { ...s, parts, days, stars: t, gifts: g, giftsSeen: Math.min(num(s.giftsSeen), g) };
}
export function mergeMonde(a: MState | null | undefined, b: MState | null | undefined): MState {
  if (!a || !b) return total((a ?? b)!);
  const pa = partsOf(a), pb = partsOf(b), parts: Record<string, MPart> = {};
  for (const k of keys(pa, pb)) { const x = pa[k], y = pb[k], d: Record<string, MDay> = {}; for (const j of keys(x?.d, y?.d).sort().slice(-60)) d[j] = dayMax(x?.d[j], y?.d[j]); parts[k] = { t: max(x?.t, y?.t), g: max(x?.g, y?.g), d }; }
  const words: Record<string, MKnown> = {};
  for (const k of keys(a.words, b.words)) { const x = a.words[k], y = b.words[k], n = !x ? y! : !y ? x : y.at > x.at ? y : x; words[k] = { n: max(x?.n, y?.n), ok: max(x?.ok, y?.ok), box: num(n.box), at: num(n.at) }; }
  const says: Record<string, { on: boolean; at: number }> = {};
  for (const k of keys(a.says, b.says)) { const x = a.says?.[k], y = b.says?.[k]; says[k] = !x ? y! : !y ? x : y.at > x.at ? y : x; }
  // date de naissance changée : les niveaux repartent de l'âge, l'ancien niveau de l'autre téléphone ne revient pas
  const ga = num(a.gAt), gb = num(b.gAt); let games: Record<string, MGame> = {};
  if (ga !== gb) games = { ...(ga > gb ? a : b).games };
  else for (const k of keys(a.games, b.games)) { const x = a.games[k], y = b.games[k]; games[k] = !x ? y! : !y ? x : y.plays > x.plays ? y : x; }
  const s = num(b.setAt) > num(a.setAt) ? b : a, o = s === a ? b : a;   // réglages : le dernier changé gagne
  return total({
    v: 1, name: s.name || o.name || '', born: s.born || o.born || '', lang: s.lang, minutes: s.minutes, music: s.music, mode: s.mode ?? o.mode ?? 'auto', mic: !!s.mic,
    gifts: 0, giftsSeen: max(a.giftsSeen, b.giftsSeen), stars: 0, at: max(a.at, b.at), words, games, days: {}, parts, setAt: num(s.setAt), gAt: Math.max(ga, gb), says,
  });
}
