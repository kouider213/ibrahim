import assert from 'node:assert/strict';
import { ecarts, essai, stylesText, sujet, ouverture, type Pub } from '../marketing/pub-styles.js';
const P = (title: string, plays: number, duration = 14000): Pub => ({ title, plays, duration, at: '2026-12-08T19:30:00Z' });
const l = [P('Tu atterris à Oran ?', 900), P('Tu cherches une voiture ?', 1000), P('Ton bien est vide ?', 1100), P('Clio à Oran', 500), P('Le convoi', 600), P('Oran sans caution', 700)];
const e = ecarts(l); assert.equal(e[0]!.mieux, 'une question'); assert.equal(e[0]!.pct, 67); assert.equal(ecarts(l.slice(0, 5)).length, 0, '2 pubs ne prouvent rien'); assert.match(stylesText(l), /un chiffre/); assert.match(essai(l)!, /un chiffre/);
assert.match(stylesText(l.map(p => ({ ...p, plays: 700 }))), /aucun style/); assert.equal(stylesText(l.slice(0, 3)), ''); assert.equal(sujet(P('Ton appartement est vide', 1)), 'gestion de biens'); assert.equal(ouverture({ ...P('x', 1), hook: '3 raisons' }), 'un chiffre');
console.log('✅ styles des pubs'); process.exit(0);
