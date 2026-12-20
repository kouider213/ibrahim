// Mode Algérie (20/12) : allumage, extinction à la main, ce qui s'arrête côté Belgique, note des partenaires, idées. Aucune vraie base.
import assert from 'node:assert/strict';
import { gpsStep, BELGIAN_EVENT } from '../integrations/algeria-mode.js';
import { buildIdeas, byPlace, ideaOpen, ideasHere, km, mixCats, needScan, potential, type Pot } from '../integrations/algeria-partners.js';
import * as MR from '../integrations/morning-routine.js';
import { decideNext } from '../integrations/home-next.js';

const c = { auto: true, partners: true, ideas: true }, H = 3600_000, t = Date.parse('2027-03-06T12:00:00Z');
assert.equal(gpsStep(true, null, c, t), 'on', 'il arrive');
assert.equal(gpsStep(true, { since: t, by: 'gps', seen: true }, c, t + H), null, 'déjà allumé');
assert.equal(gpsStep(false, { since: t, by: 'gps', seen: true }, c, t + 2 * H), 'off', 'il rentre');
assert.equal(gpsStep(false, { since: t }, c, t + 2 * H), 'off', 'ancien état sans détail');
assert.equal(gpsStep(false, { since: t, by: 'gps', seen: true }, c, t + H / 2), null, 'point GPS faux juste après');
assert.equal(gpsStep(true, null, { ...c, auto: false }, t), null, 'automatique coupé');
assert.equal(gpsStep(true, null, { ...c, offStay: true }, t), null, 'éteint à la main : reste éteint pendant le séjour');
assert.equal(gpsStep(false, null, { ...c, offStay: true }, t), 'reset', 'rentré : prêt pour le prochain voyage');
assert.equal(gpsStep(false, { since: t, by: 'main', seen: false }, c, t + 99 * H), null, 'allumé depuis la Belgique pour préparer');
assert.equal(gpsStep(true, { since: t, by: 'main', seen: false }, c, t + 99 * H), 'seen');

// L'heure suit l'endroit : l'été, Oran a 1 h de moins
const ete = Date.parse('2027-07-10T12:00:00Z');
assert.equal(MR.localNow(ete).hhmm, '14:00'); MR.setLocalTz('Africa/Algiers'); assert.equal(MR.localNow(ete).hhmm, '13:00'); assert.equal(MR.localTs('2027-07-10', '13:00'), ete); MR.setLocalTz('Europe/Brussels'); assert.equal(MR.localNow(ete).hhmm, '14:00');

for (const e of ['Travail', '💼 Librairie', 'Séance dos', 'Réveil', 'Basic-Fit', 'Repas avant le travail']) assert.ok(BELGIAN_EVENT.test(e), e);
for (const e of ['RDV notaire', 'Client Test — Creta', 'Dîner en famille', 'Visite appartement']) assert.ok(!BELGIAN_EVENT.test(e), e);

const P = (o: Partial<Parameters<typeof potential>[0]>) => potential({ rating: 4.5, n: 120, phone: '+213', site: '', dist: 5, need: 25, ...o });
assert.equal(P({})!.verdict, 'fort'); assert.equal(P({ rating: 3.1, n: 200 }), null, 'mal noté : jamais proposé'); assert.equal(P({ n: 2 }), null, 'deux avis ne prouvent rien');
assert.equal(P({ phone: '' })!.verdict, 'a_voir', 'sans téléphone : pas « vrai potentiel »'); assert.ok(P({ n: 5000 })!.risk.some(r => /grande maison/.test(r))); assert.ok(P({ n: 5000 })!.score < P({})!.score);
assert.ok(P({ n: 12, need: 16 }) === null || P({ n: 12, need: 16 })!.verdict === 'a_voir'); for (const n of [0, 5, 20, 50, 150, 9000]) { const s = P({ n })?.score ?? 0; assert.ok(s >= 0 && s <= 100); }
assert.ok(Math.abs(km({ lat: 35.6971, lng: -0.6308 }, { lat: 35.6239, lng: -0.6212 }) - 8.2) < 0.4, 'centre d\'Oran → aéroport');

assert.deepEqual(mixCats([['a', 'loueur', 95], ['b', 'loueur', 94], ['c', 'salle', 80]].map(([id, cat, score]) => ({ id, cat, score }) as unknown as Pot)).map(p => p.id), ['a', 'c', 'b']);
const f = { recup: 0, talk: [], moves: [], tasks: [], societe: false };
assert.equal(buildIdeas(f)[0]!.id, 'film'); assert.equal(buildIdeas({ ...f, recup: 127, moves: ['Test'] })[0]!.id, 'avis'); assert.ok(!buildIdeas(f).some(i => i.id === 'recup')); assert.ok(!buildIdeas({ ...f, societe: true }).some(i => i.id === 'societe'));
const i = { id: 'film', again: 7 }; assert.ok(ideaOpen(i, {}, '2027-03-07')); assert.ok(!ideaOpen(i, { film: { s: 'fait', at: '2027-03-05' } }, '2027-03-07')); assert.ok(ideaOpen(i, { film: { s: 'fait', at: '2027-02-27' } }, '2027-03-07')); assert.ok(!ideaOpen(i, { film: { s: 'non', at: '2027-02-27' } }, '2027-03-07'));

// Autour de lui
const O = { lat: 35.6971, lng: -0.6308 }, MOSTA = { lat: 35.9312, lng: 0.0892 }, AERO = { lat: 35.6245, lng: -0.62 };
const pt = (id: string, cat: string, score: number, at: { lat: number; lng: number }) => ({ id, cat, score, ...at }) as unknown as Pot;
const L = [pt('loin', 'hotel', 99, O), pt('pres', 'hotel', 80, MOSTA), pt('pres2', 'salle', 78, MOSTA)];
assert.deepEqual(byPlace(L, MOSTA).map(p => p.id), ['pres', 'pres2', 'loin'], 'à Mostaganem, Mostaganem d\'abord'); assert.equal(byPlace(L, MOSTA)[0]!.score, 80, 'la note affichée ne change pas'); assert.equal(byPlace(L, null)[0]!.km, null);
const now = Date.parse('2027-03-07'); assert.ok(needScan({ at: now, c: O }, MOSTA, [O], now), 'nouvelle ville'); assert.ok(!needScan({ at: now, c: O }, AERO, [O], now)); assert.ok(!needScan({ at: now, c: O }, null, [O], now)); assert.ok(needScan({ at: 0 }, null, [], now)); assert.ok(!needScan({ at: now, c: O }, MOSTA, Array(6).fill(MOSTA), now), 'déjà cherché là-bas');
assert.equal(ideasHere(buildIdeas({ ...f, recup: 127 }), AERO)[0]!.id, 'aeroport'); assert.equal(ideasHere(buildIdeas({ ...f, recup: 127 }), O)[0]!.id, 'recup');

const dz = [{ k: 'dz:p:x', tag: 'PARTENAIRE', title: 'Va voir Test', why: 'Hôtel' }], base = { inbox: [], late: [], today: [], actions: [], skipped: [], date: '2027-03-07', hhmm: '10:00', dz };
assert.equal(decideNext({ ...base, mode: 'libre' })[0]!.k, 'dz:p:x'); assert.equal(decideNext({ ...base, mode: 'conge' }).length, 0, 'journée dure : pas de business'); assert.equal(decideNext({ ...base, mode: 'libre', skipped: ['dz:p:x'] }).length, 0);
console.log('✅ mode Algérie'); process.exit(0);
