// 31/12 : « je vais lui donner ma date quand je la connais, il doit bien comprendre ». Logique pure, dates inventées.
import assert from 'node:assert/strict';
import { readDepart, departAsk, todosFor, goneOn, datesIn, aboutTrip, type Depart } from '../integrations/depart.js';
const T = '2030-01-10', CUR = '2030-06-20';
const y = (s: string, date: string | null, back: string | null, o: Partial<{ sure: boolean; clear: boolean; oneWay: boolean; days: number; cancel: boolean; cur: string | null; curBack: string | null }> = {}) => {
  const r = readDepart(s, T, o.cur === undefined ? CUR : o.cur, o.curBack ?? null); assert.ok(r, `pas compris : ${s}`);
  assert.equal(r.date, date, `départ : ${s}`); assert.equal(r.back, back, `retour : ${s}`);
  for (const k of ['sure', 'clear', 'oneWay', 'days', 'cancel'] as const) if (o[k] !== undefined) assert.equal(r[k] ?? false, o[k], `${k} : ${s}`);
};
y('Je pars le 24 juin', '2030-06-24', null, { sure: true, clear: true });
y('je pars le 24 juin et je rentre le 20 août', '2030-06-24', '2030-08-20', { sure: true });
y('On part à Oran du 24 juin au 20 aout', '2030-06-24', '2030-08-20', { clear: true });
y('mon départ c’est le 1er juillet', '2030-07-01', null, { sure: true });
y('Finalement je pars le 28/06', '2030-06-28', null, { sure: true });
y('je pars le 28/06/2030 retour le 30/08/2030', '2030-06-28', '2030-08-30');
y('je pars vers fin juin', '2030-06-26', null, { sure: false });
y('je pense partir, enfin on part peut-être le 3 juillet', '2030-07-03', null, { sure: false });
y('je pars en Algérie le 24 juin pour 2 mois', '2030-06-24', null, { days: 60 });
y('mon vol est le 25 juin pour Oran', '2030-06-25', null, { sure: true, clear: true });
y('j’ai pris les billets, départ le 25 juin retour le 25 août', '2030-06-25', '2030-08-25');
y('je rentre le 20 août', null, '2030-08-20');
y('mon retour c’est le 20 août', null, '2030-08-20');
y('je pars plus le 25 juin, c’est le 3 juillet', '2030-07-03', null);
y('je pars pas le 25 mais le 28 juin', '2030-06-28', null);
y('mon départ est décalé au 2 juillet', '2030-07-02', null, { sure: true });
y('je pars le 28 finalement', '2030-06-28', null);
y('mon départ est annulé', null, null, { cancel: true });
y('je pars le 24 juin aller simple', '2030-06-24', null, { oneWay: true });
y('je pars du 25 au 30 juin a oran', '2030-06-25', '2030-06-30');
y('je pars le 20 décembre au bled et je rentre le 5 janvier', '2030-12-20', '2031-01-05');
y('je pars le 24 juin, je sais pas encore quand je rentre', '2030-06-24', null, { sure: true });
y('je pars le 2 février', '2030-02-02', null, { clear: false });          // loin de la date prévue : il demande
y('je pars le 24 juin', '2030-06-24', null, { cur: null, clear: false });
assert.match(readDepart('je pars le jeudi 25 juin', T, CUR)!.wrongDay ?? '', /mardi, pas un jeudi/);
assert.equal(readDepart('je pars le mardi 25 juin', T, CUR)!.wrongDay, undefined);
// Tout ce qui parle d'autre chose
for (const s of ['je pars au travail', 'je pars à la salle à 5h30', 'Le client part le 24 juin', 'Houari part le 24 juin', 'si je pars le 24 juin ça coûte combien', 'je pars en Espagne le 24 juin', 'je pars le 24 juin ?', 'je rentre à 18h', 'je rentre du travail', 'je pars à 5h', 'la voiture part le 25 juin', 'je pars dormir', 'départ du client le 24 juin', 'mon vol de voiture', 'je suis parti le 3 janvier', 'je mange', 'retour de la Clio le 20 août', 'on part demain chez ma mère', 'je pars à Paris le 3 mars', 'je pars', 'rappelle-moi le 24 juin de payer', 'avec le retour de la voiture le 20 août on fait quoi'])
  assert.equal(readDepart(s, T, CUR), null, `ne devait rien changer : ${s}`);
for (const s of ['c’est quand mon départ ?', 'je pars quand ?', 'Dans combien de jours je pars ?', 'mes dates de départ']) assert.ok(departAsk(s), s);
for (const s of ['je pars quand au travail', 'c’est quand le départ du client', 'je pars le 24 juin']) assert.ok(!departAsk(s), s);
assert.equal(datesIn('je pars le 5 janvier', T)[0]!.iso, '2031-01-05', 'jour passé = année suivante');
assert.ok(aboutTrip('je rentre le 20 août') && !aboutTrip('rappelle-moi de payer'));
// Tâches : jamais dans le passé, jamais le jour du départ, billets retirés quand il a le billet
for (const today of ['2030-01-10', '2030-06-01', '2030-06-18', '2030-06-19']) for (const x of todosFor({ date: CUR, back: null }, today)) assert.ok(x.due >= today && x.due < CUR, `${today} ${x.id} ${x.due}`);
assert.ok(!todosFor({ date: CUR, back: null, ticket: true }, T).some(x => x.id === 'billets'));
const d = (o: Partial<Depart>): Depart => ({ date: CUR, sure: true, back: '2030-08-20', at: '', ...o });
assert.ok(goneOn(d({}), CUR) && goneOn(d({}), '2030-08-20') && !goneOn(d({}), '2030-06-19') && !goneOn(d({}), '2030-08-21') && !goneOn(d({ sure: false }), '2030-07-01') && !goneOn(null, CUR));
assert.ok(goneOn(d({ back: null }), '2030-07-10') && !goneOn(d({ back: null }), '2030-08-20'));
console.log('✅ grand départ : dates comprises'); process.exit(0);
