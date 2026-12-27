/** 27/12 : plusieurs demandes dans un message. Aucune base, aucun envoi. npx tsx src/tests/multi-ask.test.ts */
import assert from 'node:assert/strict';
import { billPaidAsk as P, connectAsk as C } from '../integrations/fr-commands.js';
import { doneText } from '../integrations/brain-retry.js';
import { runAsks, splitAsks as S } from '../integrations/multi-ask.js';
const eq = (m: string, l: string[]) => assert.deepEqual(S(m), l, m);
eq("rappelle moi a 17h d'appeler le garage et a 19h de prendre la créatine", ["rappelle moi a 17h d'appeler le garage", 'rappelle-moi a 19h de prendre la créatine']);
eq("rappelle moi demain 9h pour l'assurance et à 18h de sortir les poubelles", ["rappelle moi demain 9h pour l'assurance", 'rappelle-moi demain à 18h de sortir les poubelles']);
eq("rappelle moi demain 9h pour l'assurance et aussi vendredi 10h la banque", ["rappelle moi demain 9h pour l'assurance", 'rappelle-moi vendredi 10h la banque']);
eq("Annule ma séance de demain et rappelle moi à 18h d'appeler un ami", ['Annule ma séance de demain', "rappelle moi à 18h d'appeler un ami"]);
eq('je travaille demain de 10h à 15h et annule la salle', ['je travaille demain de 10h à 15h', 'annule la salle demain']);
eq("j'ai bu 1 litre d'eau et j'ai mangé 2 œufs", ["j'ai bu 1 litre d'eau", "j'ai mangé 2 œufs"]);
eq("Quel temps demain à Lille ? C'est quoi mon agenda ?", ['Quel temps demain à Lille ?', "C'est quoi mon agenda ?"]);
// une seule demande = jamais coupée
for (const m of ["rappelle moi à 17h d'appeler le garage et de prendre le pain", "j'ai mangé 2 œufs et du pain", 'dis à Ali que la voiture est prête et rappelle moi', 'écris au client « on arrive et note le numéro »',
  'annule la salle et tout de demain car je travaille de 10h à 15h', 'la Clio et le Duster sont rentrés', 'combien il reste ?', 'si je vends la voiture et note le prix, combien je gagne', "rappelle moi à 17h d'aller chez le médecin à 18h",
  'annule ma séance de demain, je suis malade', 'mets un rdv mardi à 15h chez le dentiste et le garagiste']) eq(m, [m]);
assert.deepEqual(S("[Contexte : au travail] note le lait et quel temps demain ?"), ['note le lait', 'quel temps demain ?']);
for (const [m, id] of [['Hostinger a été payé', 'vps'], ["j'ai payé railway", 'railway'], ['domaine renouvelé', null], ["c'est bon railway est payé", 'railway'], ['combien je paye railway ?', null], ['rappelle moi de payer railway', null], ['le client a payé', null], ["railway n'est pas payé", null]] as const) assert.equal(P(m), id, m);
for (const m of ['Connect TikTok', 'connecte moi whatsapp', 'Gmail est connecté ?']) assert.ok(C(m), m);
for (const m of ['connecte le client à Ali', 'regarde TikTok', 'je me connecte sur WhatsApp ce soir pour les clients']) assert.ok(!C(m), m);
assert.match(doneText([{ toolName: 'morning_routine', result: '✅ Demain : travail 10:00 → 15:00\nautre' }]), /^✅ Demain : travail 10:00 → 15:00/); assert.doesNotMatch(doneText([{ toolName: 'morning_routine' }]), /morning_routine/);
(async () => {
const seen: string[] = [];
const r = await runAsks("annule ma séance de demain et combien j'ai gagné hier", async p => { seen.push(p); return p.startsWith('annule') ? { text: 'ok', direct: true } : null; });
assert.deepEqual(r, { done: [{ ask: 'annule ma séance de demain', text: 'ok' }], rest: "combien j'ai gagné hier" }); assert.equal(seen.length, 2);
assert.equal(await runAsks("combien j'ai gagné hier et quel temps demain", async () => null), null, 'rien fait par le code = chemin normal');
console.log('✅ multi-ask'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
