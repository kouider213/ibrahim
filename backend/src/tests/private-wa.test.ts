/** 30/12 : le WhatsApp privé de Kouider n'est jamais écrit dans ce dépôt public, et son numéro de test n'est jamais un client. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPrivateWa } from '../integrations/relance-clients.js';
import { isMyTestChat, myTestNote } from '../integrations/client-test.js';
import { findClient } from '../integrations/client-memory.js';

test('un autre numéro n\'est jamais pris pour celui de Kouider', async () => {
  for (const n of ['', '000000000', '400000000', '600000000', '466311469']) assert.equal(isPrivateWa(n), false, n);
  for (const n of ['', 'Dakar', 'Karim', '+33 6 00 00 00 00', 'Dak 2']) assert.equal(await isMyTestChat(n), false, n);
});
test('le fichier ne contient que l\'empreinte', () => {
  const line = readFileSync('src/integrations/relance-clients.ts', 'utf8').split('\n').find(l => l.includes('isPrivateWa ='))!;
  assert.match(line, /=== '[0-9a-f]{16}'/);
  assert.doesNotMatch(line, /[^0-9a-f]\d{9}[^0-9a-f]/);
});
test('« Dak » = Kouider : reconnu, expliqué au cerveau, sans fiche client', async () => {
  assert.equal(await isMyTestChat(' dak '), true);
  assert.match(myTestNote('Dak'), /PAS un client/);
  assert.ok(!(await findClient('Dak'))?.chats.includes('Dak'));
});
test.after(() => setTimeout(() => process.exit(), 50));
