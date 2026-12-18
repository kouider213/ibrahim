// 17/12 : le widget montre UNE chose à faire. Ordre et moments (travail, congé, nuit). Lancer : npx tsx --env-file=.env src/tests/home-next.test.ts
import assert from 'node:assert/strict';
import { calmWhy, decideNext, startOf, quoteOf, streakOf, weekOf, withFlag, type NextInput } from '../integrations/home-next.js';

const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const inbox = [
  { id: 'wa:a', kind: 'wa', channel: 'whatsapp', name: 'Client A', text: '', at: ago(5) },
  { id: 'rel:b', kind: 'rel', channel: 'whatsapp', name: 'Client B — 3 j', text: '', why: 'a demandé un prix', at: ago(0) },
] as unknown as NextInput['inbox'];
const t = (id: string, text: string, due: string, time: string | null = null) => ({ id, text, due, time, cat: 'perso' });
const base = {
  inbox, late: [t('1', 'Acheter une lampe', '2026-12-01'), t('2', 'Réserver le billet', '2026-12-08'), t('3', 'Renouveler le passeport', '2026-12-10')],
  today: [t('4', 'Appeler le garage', '2026-12-17', '18:00')], actions: [{ text: 'Action faite', done: true }, { text: 'Action restante' }],
  skipped: [], mode: 'libre', date: '2026-12-17', hhmm: '10:00',
} as unknown as NextInput;
const ks = (o: Partial<NextInput>) => decideNext({ ...base, ...o }).map(x => x.k);

assert.deepEqual(ks({}), ['wa:a', 'tache:3', 'tache:2', 'tache:1', 'rel:b', 'action:2']);          // tâche de 18h pas encore montrée
assert.ok(ks({ hhmm: '17:30' }).includes('tache:4'));
assert.deepEqual(ks({ mode: 'travail' }), ['wa:a']);                                               // aucune pause au travail
assert.deepEqual(ks({ mode: 'conge' }), ['wa:a', 'tache:3', 'tache:2', 'tache:1']);                // congé : pas de business à chercher
assert.deepEqual(ks({ mode: 'nuit' }), []);
assert.ok(!ks({ skipped: ['action:2'] }).includes('action:2'));
assert.equal(streakOf({ '2026-12-15': 1, '2026-12-16': 2 }, '2026-12-17'), 2);                      // aujourd'hui vide ne casse pas la série
assert.equal(streakOf({ '2026-12-15': 1 }, '2026-12-17'), 0);
assert.equal(startOf('Appeler le garage 0470 12 34 56').go?.url, 'tel:0470123456');
assert.match(startOf('Cherche un lit pour enfant').go!.url, /q=lit%20pour%20enfant$/);
assert.match(startOf('Cherche billet d’avion').go!.url, /travel\/flights/);
assert.equal(startOf('Passeport : vérifier la date pour le vol du 06/03').go, undefined);
assert.deepEqual(startOf('Ranger le garage'), {});
assert.deepEqual(weekOf({ '2026-12-17': 2, '2026-12-11': 1, '2026-12-10': 4 }, '2026-12-17'), { week: 3, prev: null });
assert.deepEqual(weekOf({ '2026-12-17': 2, '2026-12-10': 4, '2026-12-01': 1 }, '2026-12-17'), { week: 2, prev: 4 });
const road = { go: 'Partez maintenant · la salle', road: 'Route fluide vers la salle', late: '' };
assert.equal(decideNext({ ...base, road })[0]!.title, 'Pars maintenant · la salle');
assert.ok(!ks({ road: { ...road, go: "Départ dans l'heure · la salle" } }).some(k => k.startsWith('route:')));      // trop tôt : on ne le presse pas
const moves = [{ id: 'm1', kind: 'arrivee' as const, client: 'Client C', car: 'Voiture', date: '2026-12-17', time: '18:05', missing: ['contrat'] }, { id: 'm2', kind: 'retour' as const, client: 'Client D', car: 'Voiture', date: '2026-12-18', time: null, missing: [] }];
assert.deepEqual(ks({ moves, mode: 'travail' }), ['wa:a', 'arrivee:m1']);                           // seulement aujourd'hui
assert.ok(!ks({ cash: 100, hhmm: '19:59' }).includes('caisse'));
assert.ok(ks({ cash: 100, hhmm: '20:00' }).includes('caisse'));
assert.ok(!ks({ cash: 100, hhmm: '21:00', cashChecked: true }).includes('caisse'));
// 18/12 : séance, repas, coucher
const salle = { label: 'Haut A', start: '06:00', end: '07:00' }, maison = { label: 'Haut B', start: null, end: null };
assert.equal(ks({ sport: salle, hhmm: '06:10' })[0], 'seance');
for (const h of ['05:30', '07:00', '18:00']) assert.ok(!ks({ sport: salle, hhmm: h }).includes('seance'), h);   // créneau passé : pas de reproche
assert.ok(!ks({ sport: salle, hhmm: '06:10', mode: 'travail' }).includes('seance'));
assert.ok(ks({ sport: maison, hhmm: '17:00' }).includes('seance') && !ks({ sport: maison, hhmm: '10:00' }).includes('seance'));
assert.ok(ks({ food: { kcal: 300, meals: 1 }, hhmm: '20:30' }).includes('repas'));
assert.ok(!ks({ food: { kcal: 300, meals: 1 }, hhmm: '20:29' }).includes('repas') && !ks({ food: { kcal: 1500, meals: 3 }, hhmm: '21:00' }).includes('repas'));
const bed = { said: false, wake: '05:00' };
assert.deepEqual(ks({ mode: 'nuit', hhmm: '22:45', bed }), []);                                     // jamais avant 23 h
assert.deepEqual(ks({ mode: 'nuit', hhmm: '23:00', bed }), ['dodo']);
assert.deepEqual(ks({ mode: 'nuit', hhmm: '00:30', bed }), ['dodo']);
assert.deepEqual(ks({ mode: 'nuit', hhmm: '23:30', bed: { ...bed, said: true } }), []);
// 18/12 : ce que veut le client, et le pays de son numéro
assert.equal(withFlag('+212 612-000000'), '🇲🇦 +212 612-000000');
assert.equal(withFlag('0033 6 00 00 00 00'), '🇫🇷 0033 6 00 00 00 00');
for (const n of ['Client A', '0600000000', 'Client +33']) assert.equal(withFlag(n), n);
assert.equal(quoteOf('  Salam\n une voiture ? '), '« Salam une voiture ? »');
assert.equal(quoteOf(''), undefined);
assert.ok(quoteOf('mot '.repeat(80))!.length < 116);
assert.equal(decideNext({ ...base, inbox: [{ ...inbox[0]!, text: 'Une voiture du 20 au 27 ?' }] })[0]!.quote, '« Une voiture du 20 au 27 ? »');
// « merci » ou date passée : après les vrais clients. Une vraie question n'est JAMAIS mise de côté.
for (const m of ['D’accord merci', 'Merci beaucoup !', 'ok merci khoya', 'شكرا خويا']) assert.ok(calmWhy(m, false, '2026-12-18'), m);
for (const m of ['Ok', 'Oui', 'Merci, et pour le prix ?', 'merci de me répondre', 'D’accord merci je prends la Clio', '']) assert.equal(calmWhy(m, false, '2026-12-18'), '', m);
assert.ok(calmWhy('Clio · 2026-12-17 → 2026-12-21', true, '2026-12-18'));
assert.equal(calmWhy('Clio · 2026-12-18 → 2026-12-21', true, '2026-12-18'), '');
assert.equal(quoteOf('Clio · 2026-12-17 → 2026-12-21', false), 'Clio · 17/12 → 21/12');
assert.deepEqual(ks({ mode: 'travail', inbox: [{ ...inbox[0]!, id: 'wa:m', text: 'ok merci' }, { ...inbox[0]!, text: 'Une voiture ?' }] }), ['wa:a', 'wa:m']);
console.log('✅ home-next');
process.exit(0);
