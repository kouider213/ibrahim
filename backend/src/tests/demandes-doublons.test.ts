/** 20/12 : un client refusé qui réécrit reste UNE seule fiche. Base simulée en mémoire : aucune lecture ni écriture réelle. */
import assert from 'node:assert/strict';
import { supabase } from '../integrations/supabase.js';
const mem = new Map<string, string>();
(supabase as unknown as { from: (t: string) => unknown }).from = () => {
  let key = ''; const q: Record<string, unknown> = {};
  const res = () => ({ data: mem.has(key) ? { key, value: mem.get(key) } : null, error: null });
  for (const m of ['select', 'limit', 'order', 'like', 'in', 'gte', 'neq', 'delete', 'insert', 'update']) q[m] = () => q;
  q['eq'] = (_c: string, v: string) => { key = v; return q; };
  q['maybeSingle'] = q['single'] = async () => res();
  q['upsert'] = async (r: { key: string; value: string }) => { if (r.key) mem.set(r.key, r.value); return { error: null }; };
  q['then'] = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
  return q;
};
async function main() {
  const D = await import('../integrations/wa-demandes.js');
  const f = (id: string, chat: string, status: string, text: string, at: string, via?: 'comment') => ({ id, chat, status, text, lang: 'fr' as const, created_at: at, updated_at: at, count: 1, ...(via ? { via } : {}) });
  // 1. anciens doublons regroupés, le reste intact
  const m = D.mergeRefused([f('a', '+33 6 00 00 00 01', 'refusé', 'Location\n22 ans', '2026-12-19T10:00:00Z'), f('b', '+33600000001', 'refusé', '22 ans', '2026-12-19T10:02:00Z'), f('c', '+33600000001', 'refusé', 'Dommage', '2026-12-19T10:05:00Z'),
    f('d', 'Autre', 'refusé', '24 ans', '2026-12-01T10:00:00Z'), f('e', 'Autre', 'contacté', 'clio ?', '2026-12-02T10:00:00Z'), f('g', 'Ancien', 'refusé', '20 ans', '2026-05-01T10:00:00Z'), f('h', 'Ancien', 'refusé', '20 ans bientôt 21', '2026-12-01T10:00:00Z')]);
  assert.deepEqual(m.map(x => x.id).sort(), ['a', 'd', 'e', 'g', 'h']); const a = m.find(x => x.id === 'a')!;
  assert.equal(a.text, 'Location\n22 ans\nDommage'); assert.equal(a.count, 2); assert.equal(a.updated_at, '2026-12-19T10:05:00Z'); assert.equal(m[0]!.id, 'a');
  assert.deepEqual(D.mergeRefused(m), m);   // relire ne change plus rien
  // 2. en direct : refus, puis deuxième refus, puis « 35 ans » = une fiche ; un vrai nouvel âge = nouvelle demande pour Kouider
  const c = '+33600000002', list = () => D.listWaDemandes();
  await D.recordWaDemande(c, 'Location du 1 au 8, 22 ans', 'refusé'); await D.recordWaDemande(c, '22 ans bientôt 2 ans de permis', 'refusé'); await D.recordWaDemande(c, 'Mais pourquoi ?', 'nouveau');
  assert.deepEqual((await list()).map(x => [x.status, x.count]), [['refusé', 3]]);
  await D.recordWaDemande(c, 'Le conducteur sera mon père, 60 ans', 'nouveau'); assert.deepEqual((await list()).map(x => x.status).sort(), ['nouveau', 'refusé']);
  await D.recordWaDemande('+33600000003', 'Bonjour, une clio ?', 'nouveau'); assert.equal((await list()).length, 3);
  console.log('✅ demandes-doublons'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
