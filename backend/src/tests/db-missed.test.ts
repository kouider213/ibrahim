// 21/12 : tâche du jour tombée pendant une coupure de la base → refaite une fois au retour, jamais de doublon ni de message à un client
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';
import assert from 'node:assert/strict';
async function main(): Promise<void> {
  const { keepMissed, replayMissed } = await import('../queue/db-missed.js');
  const { runInBackground, noteBackgroundMessage } = await import('../integrations/bg-context.js');
  const { dbAnswers } = await import('../integrations/app-store.js');
  const t0 = Date.now(), ran: string[] = [];
  const run = async (n: string, s: string) => { ran.push(`${n}@${s}`); };
  for (const n of ['prospect-outreach', 'client-birthdays', 'relance-clients', 'review-whatsapp', 'commercial', 'tt-daily-plan', 'daily-recap-call']) assert.equal(keepMissed(n, 'x', t0), false, n);
  await runInBackground('digest', async () => { noteBackgroundMessage(); });
  assert.equal(keepMissed('digest', 'x', t0), false, 'a déjà écrit → pas refaite');
  assert.equal(keepMissed('gold-watch', '2026-12-21T09:15', t0), true);
  assert.equal(keepMissed('gold-watch', '2026-12-21T09:15', t0), true);
  assert.deepEqual(await replayMissed(async () => false, run), [], 'base encore coupée');
  assert.deepEqual(await replayMissed(async () => true, run), ['gold-watch']);
  assert.deepEqual(await replayMissed(async () => true, run), [], 'une seule fois');
  assert.deepEqual(ran, ['gold-watch@2026-12-21T09:15:base']);
  assert.equal(keepMissed('gold-watch', '2026-12-21T09:15:base', t0), false, 'déjà refaite → signalée');
  keepMissed('radars', 'y', t0);
  assert.deepEqual(await replayMissed(async () => true, run, Date.now() + 3 * 3600_000), [], 'trop vieille');
  const a = Date.now(); assert.equal(await dbAnswers(), false); assert.ok(Date.now() - a < 7000, 'base coupée vue en moins de 7 s');
  console.log('✅ db-missed'); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
