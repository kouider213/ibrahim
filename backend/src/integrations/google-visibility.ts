// 26/12 : page VISIBILITÉ de l'app. Notre place sur Google + ce que font les vrais visiteurs, et quoi faire ensuite.
// Que des mesures réelles (Search Console, page_views) : une donnée absente est dite absente, jamais estimée.
import { gscRows, type GscRow } from './search-console.js';
import { periodTraffic } from './site-traffic.js';

export interface QueryLine { q: string; clicks: number; seen: number; pos: number; before: number | null }
export interface Tip { level: 'ok' | 'warn' | 'info'; title: string; text: string }
export interface Totals { clicks: number; seen: number; pos: number }
export interface SiteSide { visitors: number; google: number; car: number; contact: number; sent: number }

/** Requêtes de la période, avec la place d'avant (null = nouvelle recherche). */
export function mergeQueries(now: GscRow[], prev: GscRow[]): QueryLine[] {
  const old = new Map(prev.map(r => [r.key, r.position]));
  return now.map(r => ({ q: r.key, clicks: r.clicks, seen: r.impressions, pos: r.position, before: old.get(r.key) ?? null }))
    .sort((a, b) => b.seen - a.seen || a.pos - b.pos);
}
const brand = (q: string) => /\bfik\b|\bfk\b|conciergerie/i.test(q);
const pl = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;

/** Conseils tirés des chiffres. Trop peu de visites = on le dit, au lieu d'en conclure quelque chose. */
export function visibilityTips(lines: QueryLine[], g: Totals | null, s: SiteSide): Tip[] {
  const out: Tip[] = [];
  const near = lines.filter(l => !brand(l.q) && l.pos > 3 && l.pos <= 15 && l.seen >= 5).slice(0, 3);
  for (const l of near) out.push({ level: 'info', title: `« ${l.q} » : ${place(l.pos)}`, text: `Vue ${l.seen} fois. On est proche du haut : c'est la recherche à pousser (article, avis Google qui en parlent).` });
  const lost = lines.filter(l => l.before !== null && l.seen >= 5 && l.pos - l.before >= 3)[0];
  if (lost) out.push({ level: 'warn', title: `« ${lost.q} » recule`, text: `De ${place(lost.before!)} à ${place(lost.pos)}. À surveiller.` });
  if (g && g.seen >= 100 && g.clicks / g.seen < 0.01) out.push({ level: 'warn', title: 'Vus mais peu cliqués', text: `${pl(g.clicks, 'clic')} pour ${g.seen} affichages : on est encore trop bas dans la page.` });
  if (s.visitors >= 30 && s.contact + s.sent < s.visitors * 0.05) out.push({ level: 'warn', title: 'Des visiteurs, peu de messages', text: `${s.visitors} visiteurs, ${s.contact + s.sent} ont écrit ou envoyé une demande.` });
  if (s.visitors < 30) out.push({ level: 'info', title: 'Encore peu de visiteurs', text: `${pl(s.visitors, 'visiteur')} en 28 jours : trop peu pour juger le site. Le travail est de faire venir du monde.` });
  if (!out.length) out.push({ level: 'ok', title: 'Rien à corriger', text: 'Aucun recul et aucun blocage dans les chiffres.' });
  return out;
}
export const place = (p: number): string => { const n = Math.max(1, Math.round(p)); return n === 1 ? '1re place' : `${n}e place`; };

const totals = (r: GscRow[]): Totals => ({ clicks: r[0]?.clicks ?? 0, seen: r[0]?.impressions ?? 0, pos: r[0]?.position ?? 0 });

let cache: { at: number; data: unknown } | null = null;
export async function visibility() {
  if (cache && Date.now() - cache.at < 30 * 60_000) return cache.data;
  const [site, now, prev, qNow, qPrev, pages] = await Promise.all([
    periodTraffic(28), gscRows([], 28, 0), gscRows([], 28, 28), gscRows(['query'], 28, 0, 200), gscRows(['query'], 28, 28, 500), gscRows(['page'], 28, 0, 8)]);
  const bad = [now, prev, qNow, qPrev, pages].find(x => typeof x === 'string') as string | undefined;
  const google = bad ? null : { now: totals(now as GscRow[]), before: totals(prev as GscRow[]) };
  const lines = bad ? [] : mergeQueries(qNow as GscRow[], qPrev as GscRow[]);
  const data = {
    google, problem: bad ?? null, site,
    top3: lines.filter(l => l.pos <= 3.4).length, page1: lines.filter(l => l.pos <= 10.4).length, total: lines.length,
    queries: lines.slice(0, 25),
    pages: bad ? [] : (pages as GscRow[]).map(p => ({ url: p.key, path: decodeURIComponent(p.key.replace(/^https?:\/\/[^/]+/, '')) || '/', clicks: p.clicks, seen: p.impressions, pos: p.position })),
    tips: visibilityTips(lines, google?.now ?? null, site),
  };
  if (!bad) cache = { at: Date.now(), data };
  return data;
}
