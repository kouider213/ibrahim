/** Documents privés : liens signés, clés Google chiffrées. Aucune écriture. Run: npx tsx --env-file ../.env src/tests/private-files.test.ts */
import assert from 'assert';
async function main() {
  process.env['GOOGLE_CLIENT_SECRET'] ??= 'test';
  const P = await import('../integrations/private-files.js'), { supabase } = await import('../integrations/supabase.js');
  assert.equal(P.unseal(P.seal('abc')), 'abc'); assert.equal(P.seal(P.seal('abc')).startsWith('enc1:'), true); assert.equal(P.unseal('en clair'), 'en clair'); assert.notEqual(P.seal('abc'), P.seal('abc'));
  assert.equal(P.linkDays('ids/1.jpg'), 3600); assert.equal(P.linkDays('contracts/x-passport.jpg'), 3600); assert.equal(P.linkDays('quotes/a.pdf'), 5184000);
  const { data } = await supabase.from('client_documents').select('file_url').like('file_url', '%/public/client-documents/%').limit(2); const l = (data ?? []).map(d => d.file_url as string); assert.ok(l.length);
  const out = await P.relink({ a: l, b: `vois ${l[0]}, merci`, n: 1 }); assert.ok(out.a.every(u => /\/object\/sign\/.*token=/.test(u))); assert.ok(out.b.endsWith(', merci') && !out.b.includes('/public/'));
  assert.equal((await fetch(out.a[0]!)).status, 200, 'le lien signé ouvre la photo'); assert.equal(out.n, 1);
  assert.equal(await P.relinkText('rien ici'), 'rien ici');
  console.log('contrôle :', await (await import('../integrations/privacy-check.js')).privacyCheck()); console.log('✅ private-files'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
