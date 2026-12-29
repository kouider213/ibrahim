/**
 * FOOTBALL (outil get_football) — TheSportsDB, clé gratuite publique « 123 » (≈ 30 lectures par minute).
 * 29/12/2026 : l'ancienne clé « 3 » a été fermée → tout répondait « erreur 403 ». Deux pièges de la version gratuite, réglés ici :
 *  - « dernier match » ne donne que les matchs À DOMICILE (MC Oran : 20/11 au lieu du 18/12) → on lit aussi la journée d'avant ;
 *  - « Paris SG » trouve le club de Torcy → équipes courantes par leur numéro exact.
 * Heures données en heure belge. Réponses gardées 10 min pour ne pas dépasser la limite.
 */
import axios from 'axios';
const API = 'https://www.thesportsdb.com/api/v1/json/123';
export interface Ev { idEvent?: string; idLeague?: string; strSeason?: string; intRound?: string | null; strTimestamp?: string | null; dateEvent: string; strTime?: string | null; strHomeTeam: string; strAwayTeam: string; idHomeTeam?: string; idAwayTeam?: string; intHomeScore: string | null; intAwayScore: string | null; strLeague?: string }
type Get = (path: string, params: Record<string, string>) => Promise<Record<string, unknown>>;

const TEAMS: Array<[RegExp, string, string]> = [
  [/^(?:mco|mc oran|mouloudia(?: d')?\s*(?:oran)?|el hamri)$/, '139279', 'MC Oran'],
  [/^(?:(?:l'|equipe d'|equipe nationale d')?algerie|algeria|les verts|les fennecs|fennecs|equipe nationale)$/, '134516', 'Algérie'],
  [/^(?:psg|paris|paris sg|paris saint[- ]germain)$/, '133714', 'Paris Saint-Germain'],
  [/^(?:barca|fc barcelone|barcelone|barcelona|fc barcelona)$/, '133739', 'Barcelone'],
];
const SEARCH: Record<string, string> = { om: 'Marseille', real: 'Real Madrid', city: 'Manchester City', united: 'Manchester United' };
const norm = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase().trim();
export const teamId = (raw: string): { id: string; name: string } | null => { const t = TEAMS.find(([rx]) => rx.test(norm(raw))); return t ? { id: t[1], name: t[2] } : null; };

const LEAGUES: Array<[RegExp, string, string]> = [
  [/alg[ea]ri/, '4753', 'Ligue 1 algérienne'], [/^(?:ligue 1|france)/, '4334', 'Ligue 1'], [/premier league|angleterre/, '4328', 'Premier League'],
  [/liga|espagne/, '4335', 'Liga'], [/bundesliga|allemagne/, '4331', 'Bundesliga'], [/serie a|italie/, '4332', 'Serie A'],
];

const cache = new Map<string, { at: number; v: Record<string, unknown> }>();
const live: Get = async (path, params) => {
  const k = `${path}?${JSON.stringify(params)}`, c = cache.get(k);
  if (c && Date.now() - c.at < 10 * 60_000) return c.v;
  const { data } = await axios.get(`${API}/${path}`, { params, timeout: 8_000 });
  if (!data || typeof data !== 'object') throw new Error('réponse illisible');
  if (cache.size > 200) cache.clear();
  cache.set(k, { at: Date.now(), v: data as Record<string, unknown> });
  return data as Record<string, unknown>;
};
const BUSY = 'La base de football gratuite ne répond pas pour le moment — utilise web_search pour cette question.';

const at = (e: Ev) => Date.parse(`${e.strTimestamp || `${e.dateEvent}T${e.strTime || '12:00:00'}`}`.replace(/(?:Z|\+00:00)?$/, 'Z'));
const day = (e: Ev) => new Date(at(e)).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
const hour = (e: Ev) => (e.strTimestamp || e.strTime) && !/00:00:00$/.test(e.strTimestamp || e.strTime || '') ? ` à ${new Date(at(e)).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })} (heure belge)` : '';
const played = (e: Ev) => e.intHomeScore != null && e.intAwayScore != null && e.intHomeScore !== '' && e.intAwayScore !== '';

export async function footballScores(input: Record<string, unknown>, get: Get = live): Promise<string> {
  const league = String(input['league'] ?? '').trim(), raw = String(input['team'] ?? '').trim();
  try {
    if (league && !raw) return await standings(league, get);
    if (!raw) return '❌ Nom de l\'équipe ou du championnat requis.';
    let t = teamId(raw);
    if (!t) {
      const x = ((await get('searchteams.php', { t: SEARCH[norm(raw)] ?? raw }))['teams'] as Array<{ idTeam: string; strTeam: string; strSport?: string }> | null)?.find(y => !y.strSport || y.strSport === 'Soccer');
      if (!x) return `❌ Équipe introuvable : ${raw}. Utilise web_search.`;
      t = { id: x.idTeam, name: x.strTeam };
    }
    const [l, n] = await Promise.all([get('eventslast.php', { id: t.id }).catch(() => null), get('eventsnext.php', { id: t.id }).catch(() => null)]);
    if (!l && !n) return BUSY;
    const next = ((n?.['events'] as Ev[] | null) ?? []).filter(e => at(e) > Date.now() - 3 * 3_600_000).sort((a, b) => at(a) - at(b))[0];
    const done = ((l?.['results'] as Ev[] | null) ?? []).filter(played);
    // journée d'avant le prochain match = matchs à l'extérieur compris (les tours de coupe ont des numéros à part : 125, 200…)
    const r = Number(next?.intRound); let sure = false;
    if (next?.idLeague && next.strSeason && r > 1 && r < 60) {
      const mine = (((await get('eventsround.php', { id: next.idLeague, r: String(r - 1), s: next.strSeason }).catch(() => null))?.['events'] as Ev[] | null) ?? [])
        .filter(e => played(e) && (e.idHomeTeam === t!.id || e.idAwayTeam === t!.id));
      if (mine.length) { sure = true; done.push(...mine); }
    }
    const last = done.sort((a, b) => at(b) - at(a))[0];
    const lines = [`⚽ ${t.name}`];
    if (last) lines.push(`• ${sure ? 'Dernier match connu' : 'Dernier match à domicile connu (un match à l\'extérieur a pu avoir lieu depuis)'}, ${day(last)} : ${last.strHomeTeam} ${last.intHomeScore} - ${last.intAwayScore} ${last.strAwayTeam}${last.strLeague ? ` · ${last.strLeague}` : ''}`);
    if (next) lines.push(`• Prochain match, ${day(next)}${hour(next)} : ${next.strHomeTeam} - ${next.strAwayTeam}${next.strLeague ? ` · ${next.strLeague}` : ''}`);
    if (!last && !next) lines.push('Pas de match récent ou à venir dans la base gratuite — utilise web_search pour plus de détails.');
    return lines.join('\n');
  } catch { return BUSY; }
}

async function standings(raw: string, get: Get): Promise<string> {
  const q = norm(raw), lg = LEAGUES.find(([rx]) => rx.test(q));
  if (!lg) return `❌ Championnat non géré : ${raw}. Gérés : Ligue 1, Ligue 1 algérienne, Premier League, Liga, Bundesliga, Serie A.`;
  const [, id, name] = lg;
  const season = ((await get('lookupleague.php', { id }))['leagues'] as Array<{ strCurrentSeason?: string }> | null)?.[0]?.strCurrentSeason;
  if (!season) return `❌ Saison en cours introuvable pour ${name}. Utilise web_search.`;
  const table = ((await get('lookuptable.php', { l: id, s: season }))['table'] as Array<{ intRank: string; strTeam: string; intPoints: string; intPlayed: string; intGoalDifference: string }> | null) ?? [];
  if (!table.length) return `Classement ${name} ${season} pas encore disponible — utilise web_search.`;
  return [`🏆 Classement ${name} ${season}${table.length <= 5 ? ' (les 5 premiers ; web_search pour la suite)' : ''}`,
    ...table.slice(0, 10).map(r => `${r.intRank}. ${r.strTeam} — ${r.intPoints} pts (${r.intPlayed} matchs, différence ${Number(r.intGoalDifference) > 0 ? '+' : ''}${r.intGoalDifference})`)].join('\n');
}
