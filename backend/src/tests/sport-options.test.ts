// 31/12 : options d'une séance. Lancer : npx tsx --env-file=.env src/tests/sport-options.test.ts (aucune écriture)
import assert from 'node:assert/strict';
import { altsOf, applyOpts, cleanOpts, optsText, timesFor } from '../integrations/sport-options.js';
const e = (name: string, x: { link?: boolean; rest?: number; step?: number } = {}): { id: string; name: string; tip: string; alt: string[]; rest: number; link?: boolean; step?: number } => ({ id: `p_${name}`, name, tip: 't', alt: [] as string[], rest: 60, ...x });
const list = [e('Tractions', { step: 1 }), e('Face pull', { link: true, rest: 0 }), e('Élévations latérales'), e('Tractions assistées machine')], id = (n: string) => `n_${n}`;
assert.equal(applyOpts(list, null, id), list);
const b = applyOpts(list, { styleB: true }, id);
assert.equal(b[0]!.name, 'Tirage vertical prise large');                            // la version assistée est déjà dans la séance → choix suivant
assert.equal(new Set(b.map(x => x.name)).size, 4); assert.equal(b[0]!.id, 'n_Tirage vertical prise large'); assert.ok(!('step' in b[0]!)); assert.equal(b[1]!.link, true);
assert.equal(applyOpts(list, { swap: { 'face pull': 'Oiseau assis haltères' } }, id)[1]!.name, 'Oiseau assis haltères');
assert.equal(applyOpts(list, { swap: { 'Face pull': 'Tractions' } }, id)[1]!.name, 'Face pull');   // jamais deux fois le même
const n = applyOpts(list, { noLink: true }, id)[1]!; assert.equal(n.link, false); assert.equal(n.rest, 60);
assert.equal(list[0]!.name, 'Tractions'); assert.equal(list[1]!.link, true);        // l'original n'est pas touché
assert.equal(cleanOpts({ minutes: 55 }), null); assert.equal(cleanOpts({ minutes: 47 }), null); assert.deepEqual(cleanOpts({ minutes: 60, noLink: false }), { minutes: 60 });
assert.deepEqual(timesFor('06:00', 55), { end: '06:55', home: '07:15' }); assert.match(optsText({ minutes: 60 }), /maison vers 07:20/);
assert.ok(altsOf('curl barre').length); for (const x of ['Tractions', 'Dips buste penché', 'Machine à abdos crunch']) assert.ok(!altsOf(x).some(a => /pompe|sol|planche|gainage/i.test(a)));
console.log('✅ options de séance'); process.exit(0);
