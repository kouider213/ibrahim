// Mémoire : citations vérifiées, bon souvenir d'abord, aucun remplissage. Données inventées, aucune lecture réseau.
import assert from 'node:assert/strict';
import { verified, notHim, setPrive, subjectKey, chunks, type Msg } from '../integrations/memoire-vive.js';
import { parseAtelier } from '../integrations/self-dev.js';
import { rankMemory, clean } from '../conversation/memory-selector.js';
const m: Msg[] = [{ at: '2026-12-01T10:00:00Z', text: 'Finalement on travaille plus avec Garage Zed, ils mentent' }];
const S = (citation: string, fait = 'Il ne travaille plus avec Garage Zed.') => ({ sujet: 'Garage Zed', fait, domaine: 'business', citation });
assert.equal(verified([S('on travaille plus avec garage zed')], m, f => f.fait).length, 1); assert.equal(verified([S('il adore le garage zed')], m, f => f.fait).length, 0, 'inventé'); assert.equal(verified([S('ils')], m, f => f.fait).length, 0, 'trop court');
assert.equal(verified([S('on travaille plus avec garage zed', 'Son mot de passe est abc')], m, f => f.fait).length, 0, 'secret');
assert.ok(notHim('calculer la position de Kouider')); assert.ok(!notHim('je suis Kouider moi')); assert.equal(verified([S('on travaille plus avec garage zed', 'Il a changé sa dose')], m, f => f.fait).length, 0, 'intime');
setPrive(['Truczol']); assert.equal(verified([S('on travaille plus avec garage zed', 'Il prend du truczol.')], m, f => f.fait).length, 0, 'nom privé'); setPrive([]);
assert.equal(subjectKey('Garage Zed'), subjectKey('zed  GARAGE')); assert.equal(chunks(Array.from({ length: 30 }, () => ({ at: '', text: 'x'.repeat(1000) }))).length, 6);
const at = new Date().toISOString(), F = (id: string, key: string, value: string) => ({ id, key, value, updated_at: at, confidence: 0.9 });
const facts = [F('1', 'full_name', 'Paul'), F('2', 'vif:x', 'Garage Zed : plus jamais avec eux'), F('3', 'migrated:9', 'Il habite à Lyon'), F('4', 'city', 'Lyon')];
assert.equal(rankMemory(facts, 'c\'est quoi le plan avec garage zed ?', new Map())[0]!.fact.id, '2'); assert.equal(rankMemory(facts, 'c\'est quoi le plan avec garage zed ?', new Map()).length, 1, 'pas de remplissage');
assert.deepEqual(rankMemory(facts, 'merci', new Map()), []); assert.equal(rankMemory(facts, 'ils mentent encore', new Map([['1', 0.6], ['2', 0.72], ['3', 0.6], ['4', 0.61]]))[0]!.fact.id, '2', 'par le sens');
assert.equal(clean('a'.repeat(64)), ''); assert.equal(clean('deposit_policy'), 'deposit policy');
assert.deepEqual(parseAtelier('Oui atelier ab12c'), { ok: true, id: 'ab12c' }); assert.equal(parseAtelier('non l\'atelier ab12c')?.ok, false); assert.equal(parseAtelier('oui'), null); assert.equal(parseAtelier('oui j\'ai fini à l\'atelier'), null);
console.log('✅ memoire-vive'); process.exit(0);
