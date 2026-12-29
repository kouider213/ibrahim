// 29/12 : jamais une image ou un lien inventé. npx tsx src/tests/link-guard.test.ts
import assert from 'node:assert/strict';
import { onlyRealLinks, type Probe } from '../integrations/link-guard.js';
const t: Probe = async u => /fake|mort/.test(u) ? 'absent' : /lent/.test(u) ? 'inconnu' : 'ok';
void (async () => {
  const qr = await onlyRealLinks('Voici le QR code :\n![QR TikTok](https://api.fakeqrcode.com/generate?data=x)\nScanne-le.', '', t);
  assert.doesNotMatch(qr, /https?:|!\[/); assert.match(qr, /n'existe pas/); assert.match(qr, /Scanne-le/);
  for (const s of ['Pas de lien ici.', 'Regarde [l\'annonce](https://www.autoscout24.be/a/1) à 3 950 €.', 'Le site est lent : https://lent.example/x.', 'Le tien : https://fikconciergerie.com/fake-page', '```\ncurl https://mort.example\n```'])
    assert.equal(await onlyRealLinks(s, '', t), s, s);
  assert.equal(await onlyRealLinks('Ton lien https://mort.example/a est noté.', 'garde https://mort.example/a', t), 'Ton lien https://mort.example/a est noté.');
  const l = await onlyRealLinks('Deux choix : [Amazon](https://mort.example/a) et https://ok.example/b.', '', t);
  assert.match(l, /Deux choix : Amazon et https:\/\/ok\.example\/b\./); assert.match(l, /Un lien ne marchait pas/);
  console.log('OK link-guard'); process.exit(0);
})();
