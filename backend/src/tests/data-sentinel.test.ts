/** 22/12 : sentinelle des chiffres — figé, cassé, normal (sans base). */
import assert from 'node:assert';
import { sourceProblem } from '../integrations/data-sentinel.js';
const now = Date.parse('2026-12-22T09:00:00Z'), d = (days: number) => new Date(now - days * 86_400_000).toISOString();
// le vrai cas : euro à 274,5 depuis le 28/10, lu « avec succès » tous les jours
assert.match(sourceProblem('square-eur', { v: 274.5, same: '2026-10-28T09:00:00Z', ok: d(0) }, now)!, /figé/);
// valeur qui bouge : rien
assert.equal(sourceProblem('square-eur', { v: 276, same: d(1), ok: d(0) }, now), null);
// week-end + Noël : l'or garde le même cours 4 jours sans être cassé
assert.equal(sourceProblem('or', { v: 22040, same: d(4), ok: d(0) }, now), null);
// lecture cassée depuis 2 jours
assert.match(sourceProblem('or', { bad: d(2), why: 'ExchangeDZ : historique illisible', ok: d(2) }, now)!, /n'arrive plus/);
// cassée depuis 1 h seulement : on attend
assert.equal(sourceProblem('or', { bad: new Date(now - 3_600_000).toISOString() }, now), null);
// source sans chiffre (annonces) jamais « figée »
assert.equal(sourceProblem('voitures', { ok: d(0), same: d(30) }, now), null);
console.log('✅ data-sentinel');
process.exit(0);
