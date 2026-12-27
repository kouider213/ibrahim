// 27/12 : malade → l'onglet Santé ne propose plus de séance (Repas le savait déjà). Données inventées, aucune base touchée.
import assert from 'node:assert';
async function main() {
  process.env['SUPABASE_URL'] = 'http://127.0.0.1:9';
  const { decide } = await import('../integrations/health-hub.js');
  const o = { score: 33, partial: true, session: true, done: false, sleep: null };
  assert.match(decide({ ...o, sick: true }).title, /malade/);
  assert.doesNotMatch(decide({ ...o, sick: true }).text, /Fais ta séance/);
  assert.match(decide({ ...o, score: null, sick: true }).title, /malade/);
  assert.match(decide({ ...o, sick: true, done: true }).title, /Séance faite/);
  assert.match(decide(o).text, /plus léger/);
  const { illOn } = await import('../integrations/sport-coach.js');
  assert.equal(illOn({ skips: { '2030-01-04': 'grippe', '2030-01-05': 'repos', '2030-01-06': 'repos' } }, '2030-01-06'), true);
  assert.equal(illOn({ skips: { '2030-01-04': 'grippe' }, wellAt: '2030-01-05' }, '2030-01-05'), false);
  console.log('✅ Santé : malade → repos'); process.exit(0);
}
void main();
