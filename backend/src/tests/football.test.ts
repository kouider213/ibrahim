/** 29/12 : football — dernier match à l'extérieur compris, bonne équipe, panne dite simplement ; euro : choix du taux. Sans réseau. */
import assert from 'node:assert';
import { footballScores, teamId } from '../integrations/football.js';
import { pickParallel } from '../integrations/exchange-rates.js';
const E = (o: object) => ({ intHomeScore: null, intAwayScore: null, strLeague: 'Algerian Ligue 1', idLeague: '4753', strSeason: '2026-2027', ...o });
const next = E({ dateEvent: '2099-01-02', strTimestamp: '2099-01-02T13:00:00', strHomeTeam: 'MB Rouissat', strAwayTeam: 'MC Oran', intRound: '14' });
const home = E({ dateEvent: '2026-11-20', strTimestamp: '2026-11-20T19:00:00', strHomeTeam: 'MC Oran', strAwayTeam: 'JS Saoura', intHomeScore: '3', intAwayScore: '1', intRound: '10' });
const away = E({ dateEvent: '2026-12-18', strTimestamp: '2026-12-18T16:00:00', strHomeTeam: 'CS Constantine', strAwayTeam: 'MC Oran', idAwayTeam: '139279', intHomeScore: '1', intAwayScore: '0', intRound: '13' });
const other = E({ dateEvent: '2026-12-22', strTimestamp: '2026-12-22T19:00:00', strHomeTeam: 'CR Belouizdad', strAwayTeam: 'JS Kabylie', idHomeTeam: '1', idAwayTeam: '2', intHomeScore: '1', intAwayScore: '1' });
void (async () => {
  const asked: string[] = [];
  const get = async (p: string, q: Record<string, string>) => { asked.push(`${p} ${q['id'] ?? ''} ${q['r'] ?? ''}`); return p.includes('last') ? { results: [home] } : p.includes('next') ? { events: [next] } : { events: [other, away] }; };
  const r = await footballScores({ team: 'mouloudia' }, get);
  assert.match(r, /Dernier match connu, vendredi 18 décembre : CS Constantine 1 - 0 MC Oran/); assert.match(r, /Prochain match, .* à 14:00 \(heure belge\) : MB Rouissat/);
  assert.ok(asked.includes('eventsround.php 4753 13'), asked.join('|'));
  // journée illisible : on ne prétend pas que c'est le dernier match
  assert.match(await footballScores({ team: 'MCO' }, async p => { if (p.includes('round')) throw new Error('429'); return p.includes('last') ? { results: [home] } : { events: [next] }; }), /à domicile connu/);
  assert.match(await footballScores({ team: 'MCO' }, async () => { throw new Error('429'); }), /web_search/);
  assert.match(await footballScores({ league: 'algerie' }, async () => { throw new Error('403'); }), /web_search/);
  assert.equal(teamId('PSG')?.id, '133714'); assert.equal(teamId("l'Algérie")?.id, '134516'); assert.equal(teamId('barça')?.id, '133739'); assert.equal(teamId('Torcy'), null);
  const now = Date.parse('2026-12-29T16:00:00Z'), R = (eur: number, h: number) => ({ eur_to_dzd: eur, usd_to_dzd: null, source: 'x', updated_at: new Date(now - h * 3_600_000).toISOString() });
  assert.equal(pickParallel(R(275, 2), R(280, 3), now)?.eur_to_dzd, 280);    // il vient de donner son taux
  assert.equal(pickParallel(R(275, 2), R(280, 30), now)?.eur_to_dzd, 275);   // le lendemain : relevé automatique
  assert.equal(pickParallel(null, R(280, 100), now)?.eur_to_dzd, 280);       // rien d'autre : le sien
  assert.equal(pickParallel(null, null, now), null);
  console.log('✅ football'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
