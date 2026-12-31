// 31/12 : panne dite sans le mot « panne », objet oublié, prolongation → jamais « c'est pour louer, acheter ou importer ? ».
import strict from 'node:assert/strict';
const bad: string[] = [], soft = (f: () => void): void => { try { f(); } catch (e) { bad.push((e as Error).message.slice(0, 200)); } };
const assert = { ok: (v: unknown, m?: string) => soft(() => strict.ok(v, m)), equal: (a: unknown, b: unknown, m?: string) => soft(() => strict.equal(a, b, m)), match: (a: string, r: RegExp, m?: string) => soft(() => strict.match(a, r, m)), doesNotMatch: (a: string, r: RegExp, m?: string) => soft(() => strict.doesNotMatch(a, r, m)) };   // tout montrer d'un coup
void (async () => {
const { isDelicate, isForgotten, wantsExtend, hasBooking, wantsCancel } = await import('../integrations/client-signals.js');
const W = await import('../integrations/whatsapp-web.js');
const auto = (text: string, last = text, msgs: Array<{ me: boolean; text: string }> = []) => ({ text, last, age: null, msgs, hasMsg: true, full: false, refused: false });
for (const t of ['Je suis perdu, la voiture démarre plus, je suis à Mostaganem', 'la voiture ne démarre pas', 'la batterie est à plat', 'le voyant moteur est allumé', "la voiture s'est arrêtée sur l'autoroute", 'the car won\'t start', 'el coche no arranca', 'loto ma demaritch', 'السيارة ما تخدمش', "j'ai un pneu à plat", 'la voiture fume', 'les freins répondent plus']) {
  assert.ok(isDelicate(t), t); assert.equal(W.firstAuto(auto(t)), null, t);
}
for (const t of ['si la voiture démarre pas on fait quoi ?', 'je vends ma voiture, elle démarre plus', 'vos prix démarrent à combien ?', 'le site marche pas', 'votre numéro ne marche pas', 'je veux louer une voiture du 5 au 12 janvier', 'je ne marche pas beaucoup, il me faut une voiture', 'une voiture à 25 € ça marche pas pour moi']) assert.ok(!isDelicate(t), t);
for (const t of ["J'ai oublié mes lunettes dans la voiture que j'ai rendue hier", 'on a laissé un sac dans le coffre', 'I left my phone in the car', 'olvidé mis gafas en el coche', 'nsit telephone fi loto', 'نسيت التليفون في السيارة', 'vous avez trouvé mes clés dans la voiture ?']) {
  if (isDelicate(t)) continue; assert.ok(isForgotten(t), t); const m = (await W.firstAuto(auto(t))?.make()) ?? ''; assert.doesNotMatch(m, /importer|Avec plaisir|25 €|rent, buy|âge/i, m); assert.match(W.todoNote(t), /🧳/);
}
for (const t of ["j'ai oublié de demander, il y a un siège bébé dans la voiture ?", 'on peut laisser la voiture à l\'aéroport ?', "j'ai laissé un message pour la voiture", 'je voudrais une voiture avec grand coffre']) assert.ok(!isForgotten(t), t);
for (const t of ['Je voudrais prolonger ma location de 3 jours', 'je peux prolonger de 2 jours ?', 'je la garde 2 jours de plus', 'can I extend my rental until Monday?', 'can I keep the car longer?']) {
  assert.ok(wantsExtend(t) && hasBooking(t) && !wantsCancel(t), t); const m = (await W.firstAuto(auto(t))?.make()) ?? ''; assert.match(m, /prolongation|extension/, m); assert.match(W.todoNote(t), /PROLONGER/);
}
for (const t of ["c'est possible de prolonger sur place ?", 'on peut prolonger si besoin ?', 'je veux louer 10 jours']) assert.ok(!wantsExtend(t), t);
assert.ok(wantsCancel('Je veux annuler ma réservation'));
// la suite : il donne son nom → « on regarde », une seule fois
const q = 'Je voudrais prolonger ma location de 3 jours', a1 = await W.firstAuto(auto(q))!.make(), n = W.nextAuto(auto(`${q}\nau nom de Test, jusqu'au 12 janvier`, "au nom de Test, jusqu'au 12 janvier", [{ me: false, text: q }, { me: true, text: a1 }]));
assert.equal(n?.step, 'dossier_ok'); assert.match(await n!.make(), /dossier/);
if (bad.length) { console.error('❌\n' + bad.join('\n')); process.exit(1); }
console.log('✅ panne, oubli, prolongation'); process.exit(0);
})();
