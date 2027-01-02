/**
 * ÉTUDE DE CHAQUE JOUR (02/01/2027, Kouider : « une pub tous les jours, et Dzaryx étudie chaque jour : quels jours marchent le mieux,
 * quel public, quel jour on a le plus de demandes sur le site, TikTok ou WhatsApp, et il s'améliore »).
 * Tout est COMPTÉ par le code, aucune IA. Un jour n'est « le meilleur » que si l'écart dépasse le hasard : le 10/12, le jeudi avait été
 * déclaré « jour mort » sur UNE seule pub (621 vues contre 600 le lundi).
 */
import { supabase } from '../integrations/supabase.js';
import { kvJson, kvPut } from '../integrations/ai-util.js';

export interface DayRow { d: string; visitors: number; car: number; site: number; wa: number; tt: number; social: number; countries: Array<[string, number]>; hours: number[] }
export interface PubRow { at: string; title: string; plays: number; likes: number; comments: number; shares: number; saves: number }
const KEY = 'etude:jours', N = 56;
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const oranDay = (x: string | number) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const minus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const avg = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const round1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('fr-FR');
export const demand = (r: DayRow) => r.site + r.wa + r.tt;
/** Réactions pour 1000 vues : un enregistrement ou un partage vaut plus qu'un « j'aime ». C'est ce qui distingue nos pubs, les vues sont presque toutes pareilles. */
export const reaction = (p: PubRow) => p.plays ? Math.round((p.likes + 3 * (p.saves + p.comments) + 4 * p.shares) / p.plays * 1000 * 10) / 10 : 0;

export interface Verdict { rank: Array<{ day: number; mean: number; n: number }>; best: number | null; sure: boolean }
/** Classe les 7 jours. sure = au moins 4 mesures par jour ET écart du 1er avec les autres > 2,7 erreurs types (7 jours comparés à la fois). */
export function verdict(points: Array<{ day: number; v: number }>): Verdict {
  const by = new Map<number, number[]>(); for (const p of points) (by.get(p.day) ?? by.set(p.day, []).get(p.day)!).push(p.v);
  const rank = [...by].map(([day, l]) => ({ day, mean: avg(l), n: l.length })).sort((a, b) => b.mean - a.mean);
  if (rank.length < 2 || !rank[0]!.mean || rank[0]!.mean === rank[1]!.mean) return { rank, best: null, sure: false };
  const top = by.get(rank[0]!.day)!, rest = points.filter(p => p.day !== rank[0]!.day).map(p => p.v);
  const va = (l: number[]) => { const m = avg(l); return l.length > 1 ? l.reduce((s, x) => s + (x - m) ** 2, 0) / (l.length - 1) : 0; };
  const all = va(points.map(p => p.v)), se = Math.sqrt(Math.max(va(top), all) / top.length + va(rest) / rest.length);   // un jour très régulier par hasard ne devient pas « sûr »
  return { rank, best: rank[0]!.day, sure: rank.length === 7 && rank.every(r => r.n >= 4) && se > 0 && (avg(top) - avg(rest)) / se > 2.7 };
}

/** Créneau de 3 h où les clients écrivent le plus (null sous 12 demandes). */
export function busyHours(rows: DayRow[]): { from: number; pct: number } | null {
  const h = Array(24).fill(0) as number[]; for (const r of rows) for (const x of r.hours) h[x]!++;
  const total = h.reduce((a, b) => a + b, 0); if (total < 12) return null;
  const w = h.map((_, i) => ({ from: i, n: h[i]! + h[(i + 1) % 24]! + h[(i + 2) % 24]! })).sort((a, b) => b.n - a.n)[0]!;
  return { from: w.from, pct: Math.round(w.n / total * 100) };
}

async function demandsSince(from: string): Promise<Array<{ ch: 'site' | 'wa' | 'tt'; at: string }>> {
  const { isDemoName } = await import('../integrations/relance-clients.js'), { listWaDemandes } = await import('../integrations/wa-demandes.js');
  const out: Array<{ ch: 'site' | 'wa' | 'tt'; at: string }> = [];
  for (const t of ['client_leads', 'dossiers', 'import_orders', 'bookings'] as const) {
    const q = supabase.from(t).select(t === 'bookings' ? 'created_at, client_name' : 'created_at').gte('created_at', `${from}T00:00:00Z`).limit(1000);
    const { data, error } = await (t === 'bookings' ? q.or('status.eq.PENDING,rented_by.is.null') : q);
    if (error) throw new Error(`${t} : ${error.message}`);   // jamais « 0 demande » quand la base ne répond pas
    for (const r of (data ?? []) as unknown as Array<{ created_at: string; client_name?: string }>) if (!isDemoName(r.client_name ?? null)) out.push({ ch: 'site', at: r.created_at });
  }
  for (const [ch, c] of [['wa', 'whatsapp'], ['tt', 'tiktok']] as const) for (const d of await listWaDemandes(c)) if (oranDay(d.created_at) >= from) out.push({ ch, at: d.created_at });
  return out;
}

/** Complète les jours finis qui manquent (le jour en cours n'est jamais gardé : il n'est pas fini). */
export async function refreshDays(now = Date.now()): Promise<DayRow[]> {
  const today = oranDay(now), from = minus(today, N), old = new Map((await kvJson<DayRow[]>(KEY, [])).map(r => [r.d, r]));
  const dem = await demandsSince(from), { dayTraffic } = await import('../integrations/site-traffic.js');
  const want = Array.from({ length: N }, (_, i) => i + 1);
  for (let i = 0; i < want.length; i += 4) await Promise.all(want.slice(i, i + 4).map(async k => {
    const d = minus(today, k), had = old.get(d), mine = dem.filter(x => oranDay(x.at) === d), count = (c: string) => mine.filter(x => x.ch === c).length;
    const t = had ?? await dayTraffic(-k).then(t => ({ d, visitors: t.visitors, car: t.funnel.car, social: t.sources.find(([s]) => s === 'réseaux sociaux')?.[1] ?? 0, countries: t.countries }));
    // Les demandes sont recomptées : une demande peut être notée en retard
    old.set(d, { ...t, d, site: count('site'), wa: count('wa'), tt: count('tt'), hours: mine.map(x => (new Date(x.at).getUTCHours() + 1) % 24) } as DayRow);
  }));
  const rows = [...old.values()].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 120);
  await kvPut(KEY, rows);
  return rows.slice(0, N);
}

export function pubVerdicts(pubs: PubRow[]): { views: Verdict; react: Verdict } {
  const p = pubs.filter(x => x.plays > 0);
  return { views: verdict(p.map(x => ({ day: wd(oranDay(x.at)), v: x.plays }))), react: verdict(p.map(x => ({ day: wd(oranDay(x.at)), v: reaction(x) }))) };
}
const topic = (t: string) => t.replace(/[#*].*$/, '').trim().slice(0, 60);
const line = (v: Verdict, unit: string) => v.best === null ? 'pas encore de différence entre les jours' : `${v.rank.slice(0, 3).map(r => `${DAYS[r.day]} ${unit === 'vues' ? Math.round(r.mean).toLocaleString('fr-FR') : round1(r.mean)}`).join(', ')}${unit ? ` ${unit}` : ''}${v.sure ? '' : ' (pas encore sûr)'}`;
const C: Record<string, string> = { FR: 'France', DZ: 'Algérie', BE: 'Belgique', ES: 'Espagne', CH: 'Suisse', GB: 'Royaume-Uni', DE: 'Allemagne', CA: 'Canada', IT: 'Italie', US: 'États-Unis' };

/** L'étude écrite. full = tout (à la demande) ; sinon le court passage ajouté au bilan de 21 h. */
export function studyText(rows: DayRow[], pubs: PubRow[], audience: string | undefined, full: boolean): string {
  const last = rows[0]; if (!last) return '';
  const sum = (k: 'site' | 'wa' | 'tt' | 'visitors' | 'social') => rows.reduce((s, r) => s + r[k], 0), nDem = sum('site') + sum('wa') + sum('tt');
  const dv = verdict(rows.map(r => ({ day: wd(r.d), v: demand(r) }))), vv = verdict(rows.filter(r => r.visitors > 0).map(r => ({ day: wd(r.d), v: r.visitors }))), { views, react } = pubVerdicts(pubs), bh = busyHours(rows);
  const pub = pubs.find(p => oranDay(p.at) === last.d), med = [...pubs.map(p => p.plays)].sort((a, b) => a - b)[Math.floor(pubs.length / 2)] ?? 0;
  const best = [...pubs].filter(p => p.plays > 0).sort((a, b) => reaction(b) - reaction(a)).slice(0, 3);
  const label = new Date(`${last.d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/ 1 (?=\p{L})/u, ' 1er ');
  const dDem = `${demand(last)} demande${demand(last) > 1 ? 's' : ''} (site ${last.site}, WhatsApp ${last.wa}, TikTok ${last.tt})`;
  const todo = react.sure ? `Je garde la pub la plus forte pour le ${DAYS[react.best!]}.` : best[0] && reaction(best[0]) > 0 ? `Le jour ne change presque rien pour l'instant, c'est le sujet qui compte : celles qui font réagir parlent de « ${topic(best[0].title)} »${best[1] && reaction(best[1]) > 0 ? ` et « ${topic(best[1].title)} »` : ''}. On en refait dans cet esprit.` : 'Pas encore assez de réactions pour décider : on continue une pub par jour.';
  if (!full) return [`📈 Étude d'hier, ${label}`, pub ? `• Pub « ${topic(pub.title)} » : ${pub.plays.toLocaleString('fr-FR')} vues (d'habitude ${med.toLocaleString('fr-FR')}), ${pub.likes} j'aime` : '', `• ${last.visitors} visiteurs sur le site, ${dDem}`, nDem >= 8 && dv.best !== null ? `• Jour le plus demandé : ${DAYS[dv.best]}${dv.sure ? '' : ' (pas encore sûr)'}` : '', `• ${todo}`].filter(Boolean).join('\n');
  const ctry = new Map<string, number>(); for (const r of rows) for (const [k, n] of r.countries) ctry.set(k, (ctry.get(k) ?? 0) + n);
  const ct = [...ctry].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = [...ctry.values()].reduce((a, b) => a + b, 0);
  return [`📈 Étude de tes jours (${rows.length} derniers jours)`, '',
    '**Tes pubs TikTok**', `• ${pubs.length} pubs mesurées, ${med.toLocaleString('fr-FR')} vues d'habitude`, `• Vues par jour : ${line(views, 'vues')}`, `• Réactions pour 1 000 vues : ${line(react, '')}`.trim(),
    ...(best.some(b => reaction(b) > 0) ? [`• Celles qui font le plus réagir : ${best.filter(b => reaction(b) > 0).map(b => `« ${topic(b.title)} »`).join(', ')}`] : []), '',
    '**Tes demandes**', `• ${nDem} demandes : WhatsApp ${sum('wa')}, site ${sum('site')}, TikTok ${sum('tt')}`, `• Par jour : ${nDem >= 8 ? line(dv, 'par jour') : 'trop peu de demandes pour comparer les jours'}`, ...(bh ? [`• Ils écrivent surtout entre ${bh.from} h et ${(bh.from + 3) % 24} h (${bh.pct} %)`] : []), '',
    '**Ton site**', `• ${round1(avg(rows.map(r => r.visitors)))} visiteurs par jour, dont ${sum('social')} venus des réseaux en tout`, `• Jours les plus visités : ${line(vv, 'visiteurs')}`, ...(tot ? [`• Ils viennent de : ${ct.map(([k, n]) => `${C[k] ?? k} ${Math.round(n / tot * 100)} %`).join(', ')}`] : []), '',
    ...(audience ? ['**Ton public TikTok**', `• ${audience.split(' · ').join('\n• ')}`, ''] : []), '**Ce que j\'en fais**', `• ${todo}`].join('\n');
}

async function inputs(): Promise<[DayRow[], PubRow[], string | undefined]> {
  const { pubResults, getGrowth } = await import('./tiktok-growth.js');
  const [rows, pubs, g] = await Promise.all([refreshDays(), pubResults(), getGrowth().catch(() => null)]);
  return [rows, pubs, g?.audience];
}
export const etudeText = async (full = true): Promise<string> => studyText(...await inputs(), full);

/** Pour l'équipe qui écrit les pubs (growthContext) : lit seulement ce qui est déjà compté. */
export async function etudeFacts(pubs: PubRow[]): Promise<string> {
  const rows = (await kvJson<DayRow[]>(KEY, [])).slice(0, N); if (!rows.length && !pubs.length) return '';
  const { react } = pubVerdicts(pubs), dv = verdict(rows.map(r => ({ day: wd(r.d), v: demand(r) }))), best = [...pubs].filter(p => reaction(p) > 0).sort((a, b) => reaction(b) - reaction(a)).slice(0, 3), low = [...pubs].filter(p => p.plays > 0).sort((a, b) => reaction(a) - reaction(b)).slice(0, 2);
  return `• ÉTUDE DES JOURS (comptée par le code) : ${react.sure ? `le ${DAYS[react.best!]} fait le plus réagir` : 'aucun jour ne se détache vraiment, ne dis jamais qu\'un jour est mort'} ; ${dv.sure ? `le ${DAYS[dv.best!]} apporte le plus de demandes` : 'demandes trop peu nombreuses pour désigner un jour'}.`
    + (best.length ? ` Sujets qui font réagir : ${best.map(b => `« ${topic(b.title)} »`).join(', ')} ; qui laissent froid : ${low.map(b => `« ${topic(b.title)} »`).join(', ')}.` : '');
}
