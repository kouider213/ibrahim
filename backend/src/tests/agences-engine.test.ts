import assert from 'node:assert/strict';
import { engine, emptyState } from '../agences/engine.js';
// npx tsx src/tests/agences-engine.test.ts — règles d'une agence : prix, dates prises, accord du patron
const C = { name: 'Test', address: 'Oran', hours: '24 h/24', cars: [{ id: 'rolls', name: 'Rolls-Royce Ghost', tag: 'Mariage', k: ['rolls'] }, { id: 'p308', name: 'Peugeot 308', tag: '' }, { id: 'dus', name: 'Dacia Duster', tag: '' }] };
const DB: any = emptyState(), E: any = engine(C, DB), c = E.newConv('Client 1', '+213');
const dm = (n: number) => E.day(n).split('-').reverse().slice(0, 2).join('/');
const cl = (t: string) => { const ai = E.incoming(c, t), r = c.m.at(-1).t; console.log('client >', t, '\n   ', ai ? '[IA]' : r.replace(/\n/g, ' | ')); return ai ? '[IA]' : r; };
const pa = (t: string) => { const r = E.boss(t); console.log('patron >', t, '\n   ', String(r).replace(/\n/g, ' | ')); return String(r); };
cl('Salam'); assert.match(cl('Je me marie'), /Rolls/);
assert.match(cl('la rolls demain pour 3 jours'), /libre/); assert.match(cl('Houari Boumediene'), /C’est fait/);
assert.ok(!/\d{3,}/.test(cl('combien la 308 ?').replace(/308/g, '')), 'prix inventé');
assert.equal(cl('vous acceptez les chiens ?'), '[IA]');
assert.match(pa('les demandes'), /1 demande/); assert.match(pa('accepte la rolls'), /accepté/);
assert.match(pa('mets le duster à 9 000 DA'), /9.000 DA/); assert.match(cl('combien le duster ?'), /9.000/);
assert.match(pa(`ajoute le duster du ${dm(5)} au ${dm(9)} pour Houari Boumediene`), /C’est noté/);
assert.match(pa(`ajoute le duster du ${dm(6)} au ${dm(8)} pour Houari Boumediene`), /Impossible/);
pa('chiffre du mois'); assert.equal(pa('blabla'), 'null'); assert.match(pa('la 308 est libre demain ?'), /^Oui/);
assert.match(E.fromAi({ action: 'entretien', car: 'p308', from: E.day(1), to: E.day(3) }), /bien ça/); assert.match(pa('oui'), /entretien/);
assert.equal(E.fromSite({ car: 'p308', a: E.day(2), b: E.day(4), who: 'Houari Boumediene', tel: '0600000000' }), ''); assert.equal(DB.conv[0].need, 'Voiture déjà prise');
assert.match(E.fromSite({ car: 'p308', a: E.day(4), b: E.day(4), who: 'Houari Boumediene', tel: '0600000000' }), /après/);
E.flush(); assert.equal(DB.ev.length, 3); JSON.stringify(DB); console.log('TOUT EST BON');

const dates = (q: string) => { const X = engine(C as never, emptyState() as never, new Date('2026-12-15T12:00Z')) as any, c = X.newConv('x', ''); X.incoming(c, q); return `${c.g.a} ${c.g.b}`; };
assert.equal(dates('la 308 libre ghodwa l 3 ayam ?'), '2026-12-16 2026-12-19'); assert.equal(dates('la 308 de vendredi à dimanche'), '2026-12-18 2026-12-20');
assert.equal(dates('la 308 men 20 l 23'), '2026-12-20 2026-12-23'); assert.equal(dates('la 308 de dimanche à mardi'), '2026-12-20 2026-12-22'); console.log('DATES OK');
assert.match(cl('vous êtes ouverts le dimanche soir ?'), /Ouvert 24/); console.log('HORAIRES OK');
