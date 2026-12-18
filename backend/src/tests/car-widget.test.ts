// 18/12 : capture de 15h27 — « Rentrez en héros » en plein travail + « Ensuite · ce midi : Belgique ». Aucun réseau.
// Lancer : npx tsx --env-file=../.env src/tests/car-widget.test.ts
import assert from 'node:assert/strict';
async function main(): Promise<void> {
  const { pickAgenda } = await import('../integrations/car-widget-plus.js');
  const { workNotDone } = await import('../integrations/home-day.js');
  const ev = (summary: string, h: string, d = '18') => ({ summary, start: { dateTime: `2026-12-${d}T${h}:00+01:00` } });
  const now = Date.parse('2026-12-18T15:27:00+01:00');
  const t = (l: Array<ReturnType<typeof ev>>) => pickAgenda(l, now)?.title ?? null;
  assert.equal(t([ev('🇧🇪 Belgique', '12:00')]), null, 'travail déjà commencé');
  assert.equal(t([ev('Belgique', '12:00'), ev('📱 Pub TikTok', '20:40')]), 'Pub TikTok');
  assert.equal(t([ev('📱 Pub TikTok', '15:00')]), null, 'commencé = plus « ensuite »');
  assert.equal(t([ev('🇧🇪 Belgique', '12:00', '19'), ev('🏋️ HAUT C · PECS', '06:00', '19')]), 'Séance');
  assert.equal(t([ev('🕊️ Liberté — étape', '18:00'), ev('Médecin', '19:00')]), 'Rendez-vous');
  const w = { s: '12:00', e: '20:00' };
  for (const [h, x] of [['11:30', true], ['15:27', true], ['19:29', true], ['19:30', false], ['20:10', false]] as const) assert.equal(workNotDone(w, h), x, h);
  assert.equal(workNotDone(null, '15:00'), false, 'congé');
  console.log('✅ car-widget'); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
