// Aucun client oublié : qui attend, dates écrites, discussions ratées (données inventées)
import assert from 'node:assert/strict';
import { waitOf, askedDates, datesOver } from '../integrations/demande-wait.js';
import { toCatch, answeredByPhone, type SweepRow } from '../integrations/wa-sweep.js';
const now = Date.parse('2030-01-20T12:00:00Z'), iso = (h: number) => new Date(now - h * 3600_000).toISOString();
const auto = (t: string) => t.startsWith('ACCUEIL');
assert.equal(waitOf({ status: 'nouveau' }), 'nouveau');
assert.equal(waitOf({ status: 'contacté', text: 'Salam\nj\'ai 42 ans', replied_at: iso(5), updated_at: iso(3) }), 'reecrit');
assert.equal(waitOf({ status: 'contacté', text: 'merci à demain', replied_at: iso(5), updated_at: iso(3) }, { at: now - 5 * 3600_000, text: 'C\'est noté 👍 On regarde pour vos dates et on revient vers vous.' }, now), 'promis');
assert.equal(waitOf({ status: 'contacté', text: 'merci à demain', replied_at: iso(5), updated_at: iso(3) }, { at: now - 5 * 3600_000, text: 'Nous sommes complets.' }, now), null);
assert.equal(waitOf({ status: 'perdu', text: 'x', replied_at: iso(5), updated_at: iso(3) }), null);
for (const [t, want] of [['séjour du 12 au 19 janvier 2027 ?', '12 au 19 janvier 2027'], ['14/01 au 18/01', '14/01 au 18/01'], ['du 7 au 15', '7 au 15'], ['1 janvier au 29 janvier', '1 janvier au 29 janvier'], ['J\'ai 25-30 ans', ''], ['06 12 34 56 78', ''], ['de 25 à 55 € par jour', ''], ['', '']] as const) assert.equal(askedDates(t), want, t);
// dates passées : classée ; au moindre doute, elle reste
const over = (text: string, said: string, day: string, up = said) => datesOver({ text, created_at: `${said}T10:00:00Z`, updated_at: `${up}T10:00:00Z` }, Date.parse(`${day}T12:00:00Z`));
for (const [t, said, day, want] of [
  ['une clio du 21/12 au 28/12', '2030-12-18', '2030-12-31', true], ['une clio du 21/12 au 28/12', '2030-12-18', '2030-12-29', false], ['du 28 décembre au 4 janvier', '2030-12-18', '2031-01-03', false], ['du 28 décembre au 4 janvier', '2030-12-18', '2031-01-07', true],
  ['du 29 décembre au 2', '2030-12-18', '2031-01-01', false], ['du 29 décembre au 2', '2030-12-18', '2031-01-05', true], ['du 12 au 19 janvier 2031', '2030-12-30', '2030-12-31', false], ['du 7 au 15', '2030-12-05', '2030-12-31', false],
  ['du 21/12 au 28/12\nsinon du 3 au 9 février', '2030-12-18', '2030-12-31', false], ['du 5 au 12 mars', '2030-12-18', '2030-12-31', false], ['je veux une voiture', '2030-12-01', '2030-12-31', false], ['du 45/12 au 28/12', '2030-12-18', '2030-12-31', false], ['', '2030-12-18', '2030-12-31', false],
] as const) assert.equal(over(t, said, day), want, `${t} @${day}`);
assert.equal(over('du 21/12 au 28/12\nbonjour ?', '2030-12-18', '2030-12-31', '2030-12-30'), false, 'il a réécrit après');
const row = (o: Partial<SweepRow>): SweepRow => ({ name: '+33 6 00 00 00 01', number: '33600000001', t: (now - 26 * 3600_000) / 1000, arch: false, me: false, type: 'chat', body: 'Bonjour', unread: 0, ...o });
const c = (r: SweepRow, known: Parameters<typeof toCatch>[1] = []) => toCatch([r], known, auto, now).length;
assert.equal(c(row({})), 1, 'hier, jamais vu');
assert.equal(c(row({ arch: true })), 1, 'archivée');
assert.equal(c(row({ me: true, body: 'ACCUEIL bonjour' })), 1, 'seul l\'accueil automatique a répondu');
assert.equal(c(row({ me: true, body: 'Oui c\'est bon' })), 0, 'nous avons répondu');
assert.equal(c(row({ t: (now - 5 * 60_000) / 1000 })), 0, 'trop récent : chemin normal');
assert.equal(c(row({ t: (now - 40 * 86_400_000) / 1000 })), 0, 'trop vieux');
assert.equal(c(row({ type: 'notification_template' })), 0, 'message système');
assert.equal(c(row({ name: 'WhatsApp Business' })), 0, 'compte officiel');
assert.equal(c(row({}), [{ chat: '+33600000001', updated_at: iso(26) }]), 0, 'déjà dans DEMANDES');
assert.equal(c(row({}), [{ chat: '+33600000001', updated_at: iso(90) }]), 1, 'a réécrit depuis');
const d = { id: 'a', chat: '+33600000001', text: 'x', status: 'nouveau', lang: 'fr' as const, created_at: iso(30), updated_at: iso(30), count: 1 };
assert.equal(answeredByPhone([row({ me: true, body: 'Oui' })], [d], auto).length, 1);
assert.equal(answeredByPhone([row({ me: true, body: 'ACCUEIL' })], [d], auto).length, 0);
console.log('✅ aucun client oublié'); process.exit(0);
