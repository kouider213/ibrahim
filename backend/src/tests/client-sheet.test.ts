// Fiche client de l'app : la chose à faire est juste, et une correction ne touche que la bonne info. Aucune base.
import assert from 'node:assert/strict';

async function main() {
  const { sheetTodos, applyEdit, toSheet } = await import('../integrations/client-sheet.js');
  const now = Date.parse('2026-12-27T12:00:00Z'), H = 3_600_000;
  const m = (dir: 'in' | 'out', h: number, text: string, ch: 'wa' | 'note' = 'wa') => ({ at: now - h * H, ch, dir, text });
  const c = (msgs: ReturnType<typeof m>[], promises: Array<{ at: number; text: string; done?: boolean }> = [], facts = {}) => ({ msgs, promises, facts });

  assert.match(sheetTodos(c([m('out', 5, 'Bonjour'), m('in', 3, 'Vous avez une 7 places ?')]), '', now)[0]!.text, /attend ta réponse depuis 3 h/);
  assert.equal(sheetTodos(c([m('in', 3, 'Une 7 places ?'), m('out', 2, 'On vérifie')]), '', now).length, 0, 'déjà répondu');
  for (const t of ['ok merci', 'Merci beaucoup !', '👍', 'D\'accord, merci 🙏', 'شكرا', 'gracias']) assert.equal(sheetTodos(c([m('in', 3, t)]), '', now).length, 0, t);
  assert.equal(sheetTodos(c([m('in', 3, 'ok et le siège bébé ?')]), '', now).length, 1, 'ok + question = il attend');
  assert.equal(sheetTodos(c([m('in', 8 * 24, 'Vous avez une 7 places ?')]), '', now).length, 0, 'jamais de relance après 7 jours');
  assert.equal(sheetTodos(c([m('in', 3, 'Une 7 places ?'), m('in', 1, 'préfère le diesel', 'note')]), '', now).length, 1, 'une note ne compte pas comme un message');

  const pr = [{ at: now - 20 * H, text: 'on vous rappelle demain' }];
  assert.equal(sheetTodos(c([m('out', 20, 'on vous rappelle demain')], pr), '', now)[0]!.kind, 'promise');
  assert.equal(sheetTodos(c([m('out', 20, 'on vous rappelle demain'), m('out', 2, 'Voilà les photos')], pr), '', now).length, 0, 'promesse tenue');
  assert.deepEqual(sheetTodos(c([m('in', 3, 'Alors ?')], pr, { flags: ['paie en retard'] }), '🛂 Passeport PÉRIMÉ', now).map(x => x.kind), ['answer', 'promise', 'passport', 'flag']);
  assert.ok(!sheetTodos(c([]), '🛂 Passeport PÉRIMÉ', now)[0]!.text.includes('🛂'));

  const f: { facts: { notes?: string[]; refused?: string[] }; promises: Array<{ at: number; text: string; done?: boolean }> } = { facts: { notes: ['a', 'b'], refused: ['a'] }, promises: pr };
  applyEdit(f, { action: 'retire', kind: 'notes', text: 'a' }); assert.deepEqual(f.facts, { notes: ['b'], refused: ['a'] });
  applyEdit(f, { action: 'ajoute', kind: 'refused', text: ' Clio trop petite ' }); applyEdit(f, { action: 'ajoute', kind: 'refused', text: 'Clio trop petite' });
  assert.deepEqual(f.facts.refused, ['a', 'Clio trop petite']);
  applyEdit(f, { action: 'ajoute', text: '   ' }); assert.deepEqual(f.facts.notes, ['b']);
  applyEdit(f, { action: 'promesses' }); assert.ok(f.promises.every(p => p.done));

  const s = toSheet({ id: 'x', name: 'Client Test', names: [], phones: [], tt: [], chats: [], emails: [], first: now, last: now, msgs: Array.from({ length: 80 }, (_, i) => m('out', 80 - i, `m${i}`)), facts: { prefs: [] }, factsAt: 0, promises: [] }, [], now);
  assert.equal(s.msgs.length, 60); assert.equal(s.count, 80); assert.equal(s.msgs.at(-1)!.text, 'm79'); assert.deepEqual(s.facts, {});
  console.log('✅ client-sheet : tout est bon');
}
void main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
