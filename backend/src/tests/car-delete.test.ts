/** 20/12 : suppression de voiture partout — voiture inconnue = rien n'est touché. */
import assert from 'node:assert';
(async () => {
  const { deleteCarEverywhere } = await import('../integrations/car-delete.js');
  assert.deepEqual(await deleteCarEverywhere('00000000-0000-0000-0000-000000000000'), { ok: false, missing: true });
  console.log('✅ suppression voiture');
  process.exit(0);
})().catch(e => { console.log('❌', e); process.exit(1); });
