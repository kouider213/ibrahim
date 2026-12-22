/** 20/12 : phrases du livre « Partis de rien » reconnues par le code (sans base). */
import assert from 'node:assert';
import { parseLivre, findChapter } from '../integrations/livre.js';
const k = (m: string) => parseLivre(m)?.kind ?? null;
assert.deepEqual(parseLivre('Je me suis arrêté à la page 50 envoie moi le vocal du prochain chapitre'), { kind: 'page', page: 50, next: true });
assert.deepEqual(parseLivre('je suis page 12 du livre'), { kind: 'page', page: 12, next: false });
assert.deepEqual(parseLivre('envoie moi le chapitre 7'), { kind: 'chap', n: 7 });
// 22/12 : vraie phrase de Kouider, avec sa faute
assert.deepEqual(parseLivre('Je me suis arette au chapitre 5'), { kind: 'mark', n: 5, next: false });
assert.deepEqual(parseLivre("j'en suis au chapitre 3, mets le suivant"), { kind: 'mark', n: 3, next: true });
assert.deepEqual(parseLivre('je me suis arrêté au chapitre 8, le suivant stp'), { kind: 'mark', n: 8, next: true });
assert.deepEqual(parseLivre('je me suis aretter page 40'), { kind: 'page', page: 40, next: false });
assert.equal(k('le chapitre suivant stp'), 'next'); assert.equal(k('continue le livre'), 'next');
assert.deepEqual(parseLivre('envoie le chapitre sur Rockefeller'), { kind: 'name', n: 11 });
assert.equal(k("où j'en suis dans le livre ?"), 'where'); assert.equal(k('envoie moi le livre en pdf'), 'pdf');
assert.deepEqual(parseLivre('une leçon du livre'), { kind: 'lesson', n: null });
assert.deepEqual(parseLivre('donne moi une leçon de Sam Walton du livre'), { kind: 'lesson', n: 14 });
assert.equal(k('mon défi du livre'), 'defi');
for (const m of ["c'est quoi la leçon de Sam Walton", "j'ai réservé la page 3 du contrat", 'Ford Fiesta dispo ?', 'je suis à la page 2 sur Google', 'leçon de conduite demain']) assert.equal(parseLivre(m), null, m);
assert.equal(findChapter('une Kia chez Hertz'), 2);
console.log('✅ livre');
process.exit(0);
