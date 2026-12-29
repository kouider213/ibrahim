/** 29/12 : actualités vraiment récentes et datées ; page Air Algérie vide ≠ panne. Sans réseau. */
import assert from 'node:assert';
import { parseActus, getActus, whenOf } from '../integrations/actus.js';
import { isEmptyPage } from '../integrations/ah-promos.js';
import { webToolDown } from '../integrations/self-test.js';
const now = Date.parse('2026-12-29T16:00:00Z');
const it = (t: string, d: string, s = 'RFI') => `<item><title>${t} - ${s}</title><pubDate>${d}</pubDate><source url="x">${s}</source></item>`;
const xml = '<rss>' + [
  it('Incendies en Algérie : Tebboune réunit les responsables', 'Sun, 30 Aug 2026 10:00:00 GMT'),          // le vrai cas : vieil article
  it('Leonardo Jardim devrait être sélectionneur des Fennecs', 'Tue, 29 Dec 2026 08:00:00 GMT'),
  it('Algérie : Leonardo Jardim proche d&#39;être nommé sélectionneur', 'Tue, 29 Dec 2026 09:00:00 GMT', 'DZfoot'),   // même histoire
  it('L&#39;Algérie se repositionne au Sahel', 'Mon, 28 Dec 2026 20:00:00 GMT', 'France 24'),
  it('Sans date', 'n/a'),
].join('') + '</rss>';
const l = parseActus(xml, now);
assert.deepEqual(l.map(x => x.title), ['Leonardo Jardim devrait être sélectionneur des Fennecs', "L'Algérie se repositionne au Sahel"]);
assert.equal(l[1]!.source, 'France 24');
assert.match(whenOf(l[0]!.at, now), /^aujourd'hui 09:00$/); assert.match(whenOf(l[1]!.at, now), /^hier 21:00$/);
// Google coupe une fois : on réessaie ; tout coupé : on le dit ; lu mais rien de récent : on le dit aussi
void (async () => {
let n = 0; const fresh = `<rss>${it('Du neuf à Oran', new Date().toUTCString())}</rss>`;
assert.match(await getActus('oran', async () => { if (n++ === 0) throw new Error('coupé'); return fresh; }), /Oran.*\n1\. Du neuf à Oran \(RFI, aujourd'hui/);
assert.match(await getActus('monde', async () => { throw new Error('coupé'); }), /^Impossible/);
assert.match(await getActus('monde', async () => '<rss></rss>'), /^Aucune actualité récente/);
assert.ok(webToolDown('get_news', 'Impossible de récupérer les actualités.')); assert.ok(webToolDown('convert_currency', '💱 100 EUR =\n• Taux officiel : 1\n• Marché parallèle : pas de taux disponible (x)'));
assert.ok(!webToolDown('get_news', '📰 Actualités Algérie\n1. x')); assert.ok(!webToolDown('list_bookings', 'Impossible de récupérer'));
assert.ok(isEmptyPage('<div class="offer-items flex"> <div class="aa-empty-state "><img src="x"><p class="empty_state_title"> Aucun élément disponible </p>'));
assert.ok(!isEmptyPage('<div class="offer-items flex"><a href="/offre/lille-oran" class="col-4 offer-item">'));
console.log('✅ actus'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
