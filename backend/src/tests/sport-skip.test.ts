/** Annulation d'une séance (16/12). Agenda simulé, aucune donnée réelle. Run: npx tsx src/tests/sport-skip.test.ts */
import assert from 'assert';
import { isNightTomorrow, clearSportDay, checkSportDay, skipAgendaLine, type SkipAgendaApi, type SkipAgendaEvent, type SkipResult } from '../integrations/sport-skip.js';
let ok = 0, ko = 0;
const t = async (n: string, f: () => unknown) => { try { await f(); ok++; console.log('✅', n); } catch (e) { ko++; console.log('❌', n, (e as Error).message); } };
const ev = (id: string, summary: string): SkipAgendaEvent => ({ id, summary, start: { dateTime: '2026-12-16T06:00:00+01:00' } });
function fake(evs: SkipAgendaEvent[], o: { down?: number; stuck?: string } = {}) {
  let fails = o.down ?? 0;
  const api: SkipAgendaApi<SkipAgendaEvent> = {
    list: async () => { if (fails > 0) { fails--; return null; } return [...evs]; },
    remove: async id => { if (id === o.stuck) return false; evs.splice(evs.findIndex(e => e.id === id), 1); return true; },
    match: e => /^(🏋️|🚗 Trajet)/u.test(e.summary ?? ''), label: e => e.summary ?? '', wait: async () => {},
  };
  return { api, evs };
}
const run = async (api: SkipAgendaApi<SkipAgendaEvent>, planned: string | null = '🏋️ DOS'): Promise<SkipResult> => {
  const c = await clearSportDay(api); return { ...(await checkSportDay(api, c.removed)), removed: c.removed, planned };
};
async function main() {
  const wed = { hhmm: '00:10', weekday: 3 };
  const said = 'Annule ma séance de demain car je pas encore dormis je serais fatigué';
  await t('00h10 « demain » = séance du réveil', () => assert.equal(isNightTomorrow(said, wed, true), true));
  await t('00h10 sans séance aujourd\'hui = vrai lendemain', () => assert.equal(isNightTomorrow(said, wed, false), false));
  await t('« demain jeudi » et « après-demain » respectés', () => { assert.equal(isNightTomorrow('annule ma séance de demain jeudi', wed, true), false); assert.equal(isNightTomorrow('pas de sport après-demain', wed, true), false); });
  await t('22h et 5h30 = vrai lendemain', () => { for (const hhmm of ['22:00', '05:30', '04:00']) assert.equal(isNightTomorrow(said, { ...wed, hhmm }, true), false); });
  await t('enlevé puis relu, le reste de l\'agenda intact', async () => {
    const f = fake([ev('a', '🚗 Trajet → salle'), ev('b', '🏋️ DOS'), ev('c', '🥐 Petit-déj')]); const r = await run(f.api);
    assert.equal(r.state, 'removed'); assert.deepEqual(f.evs.map(e => e.id), ['c']); assert.match(skipAgendaLine(r), /relu : enlevé/);
  });
  await t('une panne passagère est rattrapée', async () => assert.equal((await run(fake([ev('b', '🏋️ DOS')], { down: 1 }).api)).state, 'removed'));
  await t('agenda injoignable = dit clairement', async () => { const r = await run(fake([ev('b', '🏋️ DOS')], { down: 9 }).api); assert.equal(r.state, 'unreachable'); assert.match(skipAgendaLine(r), /ne répond pas/); });
  await t('suppression refusée = créneau signalé', async () => { const r = await run(fake([ev('b', '🏋️ DOS')], { stuck: 'b' }).api); assert.equal(r.state, 'left'); assert.match(skipAgendaLine(r), /reste encore 🏋️ DOS/); });
  await t('jour sans séance', async () => assert.match(skipAgendaLine(await run(fake([]).api, null)), /pas de séance ce jour-là/));
  console.log(`\n${ok} OK · ${ko} KO`); process.exit(ko ? 1 : 0);
}
void main();
