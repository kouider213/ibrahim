// CE QUE NOS STYLES DE VIDÉO DONNENT (31/12/2026) : chaque pub mesurée est rangée par ouverture, sujet, durée et jour, puis comparée AU MÊME ÂGE
// (vues du lendemain). Un style n'est « meilleur » qu'avec 3 pubs de chaque côté et 25 % d'écart ; sinon on le dit et la prochaine pub sert d'essai.
export interface Pub { title: string; caption?: string; hook?: string; duration?: number; at: string; plays: number; saves?: number; comments?: number }
export interface Ecart { quoi: string; mieux: string; moins: string; n: [number, number]; pct: number }
const med = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const ouverture = (p: Pub): string => { const h = (p.hook || p.title).trim(); return /\?/.test(h) ? 'une question' : /\d/.test(h) ? 'un chiffre' : 'une affirmation'; };
export const sujet = (p: Pub): string => { const t = flat(`${p.title} ${p.caption ?? ''}`); return /import|douane/.test(t) ? 'importation' : /appart|ton bien|gestion|proprietaire/.test(t) ? 'gestion de biens' : 'location'; };
const AXES: Array<[string, (p: Pub) => string]> = [['l’ouverture', ouverture], ['le sujet', sujet], ['la durée', p => { const s = (p.duration ?? 0) / 1000; return !s ? '' : s <= 15 ? '15 s ou moins' : s <= 25 ? '16 à 25 s' : 'plus de 25 s'; }],
  ['le moment', p => ([0, 5, 6].includes(new Date(p.at).getUTCDay()) ? 'du vendredi au dimanche' : 'du lundi au jeudi')]];
export function ecarts(l: Pub[]): Ecart[] {
  return AXES.flatMap(([quoi, of]) => {
    const m = new Map<string, number[]>(); for (const p of l) { const k = of(p); if (k && p.plays > 0) m.set(k, [...(m.get(k) ?? []), p.plays]); }
    const g = [...m].filter(([, v]) => v.length >= 3).map(([k, v]) => ({ k, n: v.length, v: med(v) })).sort((a, b) => b.v - a.v), a = g[0], b = g.at(-1); if (!a || !b || a === b) return [];
    const pct = Math.round((a.v / b.v - 1) * 100); return pct >= 25 ? [{ quoi, mieux: a.k, moins: b.k, n: [a.n, b.n] as [number, number], pct }] : [];
  }).sort((a, b) => b.pct - a.pct);
}
/** Le style le moins essayé : la prochaine pub ne change que ça, pour savoir ce qui a fait la différence. */
export function essai(l: Pub[]): string | null {
  if (l.length < 5) return null; const n = (k: string) => l.slice(0, 12).filter(p => ouverture(p) === k).length;
  const k = ['une question', 'un chiffre', 'une affirmation'].sort((a, b) => n(a) - n(b))[0]!; return n(k) < 3 ? `ouvre avec ${k} (seulement ${n(k)} sur les ${Math.min(12, l.length)} dernières) et garde le reste pareil` : null;
}
export function stylesText(l: Pub[]): string {
  if (l.length < 6) return ''; const e = ecarts(l), t = essai(l);
  return `${e.length ? `Comparé au même âge, ${e.map(x => `${x.quoi} : ${x.mieux} fait ${x.pct} % de vues en plus que ${x.moins} (${x.n[0]} pubs contre ${x.n[1]})`).join(' ; ')}. Tendance, pas une certitude.` : `Sur ${l.length} pubs mesurées, aucun style ne sort du lot : ce n'est ni la durée, ni le sujet, ni le jour.`}${t ? ` Prochain essai : ${t}.` : ''}`;
}
