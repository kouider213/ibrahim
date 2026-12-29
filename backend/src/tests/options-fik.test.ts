/** Options FIK (18/12) : chaque option tourne sur la vraie base, en LECTURE SEULE (toute écriture est bloquée). Run: npx tsx --env-file ../.env src/tests/options-fik.test.ts [--texte] */
import assert from 'assert';
const real = globalThis.fetch; const writes: string[] = [];
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const m = (i?.method ?? 'GET').toUpperCase(), url = String(u instanceof Request ? u.url : u);
  if (/supabase\.co\/rest/.test(url) && !['GET', 'HEAD'].includes(m)) { if (!/"key":"(?:wa|tt):demandes"/.test(String(i?.body ?? ''))) writes.push(`${m} ${url.split('?')[0]}`); /* 29/12 : sauf le rangement normal des demandes de plus de 30 jours */ return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }); }
  return real(u, i);
}) as typeof fetch;
async function main() {
const { OPTIONS, runOption, optionChoices, docDate, searchOptions, optionsFik, CATS } = await import('../integrations/options-fik.js');
const { runAsAssociate, _setAssocCfg, assocCfg, associateRouteAllowed, ASSOCIATE_TOOLS } = await import('../auth/associate.js');
const { assocConfigReady } = await import('../auth/associate-config.js');
const { associateFilterReady, supabase } = await import('../integrations/supabase.js');
const { claimsAvailability } = await import('../integrations/no-dispo.js');
const { Dzaryx_TOOLS } = await import('../integrations/tools.js');
await assocConfigReady; await associateFilterReady();
const show = process.argv.includes('--texte'); let ok = 0, ko = 0;
const t = async (n: string, f: () => unknown) => { try { await f(); ok++; } catch (e) { ko++; console.log('❌', n, '→', (e as Error).message); } };
const ch = await optionChoices(), args = { voiture: ch.cars[0], voiture2: ch.cars[1], client: ch.clients[0]?.id, objectif: 1000, achat: 6000, personnes: 7, cout: 8000, taux: 280, frais: 100, prix: 30, prix2: 25, jours2: 14, surface: 80, part: 20, nom: 'Appartement F3', lieu: 'Canastel' };
const own = (id: string): object => ({ simuler_partage: { client: 10000, part: 50 }, remise_pourcent: { taux: 10 }, mensualites: { taux: 5 }, assoc_achat_deux: { cout: 3000, prix: 7000 }, immo_gestion: { prix: 500 } } as Record<string, object>)[id] ?? {};
const BAD = /undefined|NaN|null|\[object|Infinity|-0 €/;
await t('au moins 198 options', () => assert.ok(OPTIONS.length >= 198, String(OPTIONS.length)));
await t('ids uniques', () => assert.equal(new Set(OPTIONS.map(o => o.id)).size, OPTIONS.length));
await t('catégories toutes remplies', () => assert.ok(CATS.every(c => OPTIONS.some(o => o.cat === c))));
await Promise.all(OPTIONS.map(o => t(o.id, async () => {
  const r = await runOption(o.id, { ...args, ...own(o.id) }), all = `${r.text}\n${r.message ?? ''}`;
  if (show) console.log(`\n### ${o.id} — ${o.title}\n${r.text}${r.message ? `\n--- message\n${r.message}` : ''}`);
  assert.ok(r.text.length > 5, 'vide'); assert.ok(!BAD.test(all), `valeur cassée : ${all.match(BAD)?.[0]}`);
  if (r.message && !o.id.startsWith('check_') && o.id !== 'passation') assert.ok(!claimsAvailability(r.message), 'promet une disponibilité');
})));
// messages : 3 langues, tous sans champ vide
for (const o of OPTIONS.filter(x => x.id.startsWith('msg_'))) for (const langue of ['fr', 'en', 'ar']) await t(`${o.id} ${langue}`, async () => { const r = await runOption(o.id, { ...args, langue }); if (r.message) { assert.ok(!BAD.test(r.message)); assert.ok(!/  |\(\)| ,/.test(r.message), 'champ vide'); if (langue === 'ar') assert.ok(/[\u0600-\u06FF]/.test(r.message)); } });
// options automatiques : tournent sans aucun choix
for (const o of OPTIONS.filter(x => x.auto)) await t(`${o.id} sans choix`, async () => { assert.ok((await runOption(o.id)).text.length > 5); });
// mauvaises saisies → phrase claire, jamais une erreur technique
for (const [id, a] of [['remise_max', {}], ['remise_max', { voiture: 'zzz' }], ['simuler_location', { voiture: ch.cars[0], jours: 'abc' }], ['calcul_dates', { depart: '2026-02-31' }], ['comparer_mois', { mois1: '2026-13' }], ['habitudes_client', { client: 'personne inconnue' }], ['inconnue', {}]] as const) await t(`refus ${id}`, async () => { const s = await optionsFik({ action: 'lancer', id, ...a }); assert.ok(s.length > 5 && !/Error|undefined/.test(s), s); });
await t('1 jour = 24 h', async () => assert.match((await runOption('calcul_dates', { depart: '2026-10-29', jours: 11 })).text, /lundi 9 novembre/));
await t('dates de papiers', () => { assert.equal(docDate('07.12.1987'), '1987-12-07'); assert.equal(docDate('2029-03-09'), '2029-03-09'); assert.equal(docDate('25 06 1982'), '1982-06-25'); assert.equal(docDate('06/24/52'), null); assert.equal(docDate('19.01.13'), null); });
await t('définition de l\'outil = vraies options', () => { const d = Dzaryx_TOOLS.find(x => x.name === 'options_fik')!.description!; assert.ok(d.includes(`${OPTIONS.length} calculs`)); const ids = d.slice(d.indexOf('ids : ')).replace(/\[[^\]]*\]/g, ',').replace('ids : ', '').split(',').map(x => x.trim()).filter(Boolean); assert.deepEqual([...ids].sort(), OPTIONS.map(o => o.id).sort()); });
await t('recherche', () => assert.equal(searchOptions('quelle remise accepter')[0]?.id, 'remise_max'));
await t('outils équipe + options visibles', () => assert.ok(['options_fik', 'equipe_fik', 'partage_fik'].every(n => Dzaryx_TOOLS.some(x => x.name === n) && ASSOCIATE_TOOLS.has(n))));
// associé : actif depuis aujourd'hui (en mémoire seulement)
const today = new Date().toISOString().slice(0, 10), before = assocCfg();
_setAssocCfg({ ...before, active: true, fik_off: false, since: today, periods: [{ name: 'Karim', from: today, to: null }] });
await t('associé activable', () => assert.equal(assocCfg().active, true));
await t('associé : demandes privées masquées', async () => { const { refreshAssociateHiddenCars } = await import('../integrations/supabase.js'); await refreshAssociateHiddenCars(); const SC = await import('../auth/assoc-scope.js'); SC.setScope({ open: [], items: {} }); const { isSnus } = await import('../integrations/team-fik.js'); const { listWaDemandes } = await import('../integrations/wa-demandes.js'); assert.ok(isSnus('salut tu as du velo ?') && !isSnus('bonjour, une Clio 7 jours')); for (const ch of ['whatsapp', 'tiktok'] as const) { const tout = await listWaDemandes(ch), lui = await runAsAssociate(() => listWaDemandes(ch)); assert.equal(lui.length, 0, 'fermé par défaut'); SC.setScope({ open: ['demandes'], items: {} }); _setAssocCfg({ ...assocCfg(), since: '2020-01-01' }); const ouvert = await runAsAssociate(() => listWaDemandes(ch)); assert.equal(ouvert.length, tout.filter(d => !isSnus(`${d.chat} ${d.text}`)).length); SC.setScope({ open: [], items: {} }); _setAssocCfg({ ...assocCfg(), since: today }); } });
await t('associé : page options ouverte, privé fermé', () => { assert.ok(associateRouteAllowed('/api/options/run')); for (const p of ['/api/mon-argent', '/api/liberte', '/api/forme', '/api/inbox', '/api/stock', '/api/societe', '/api/auth/access', '/api/optionsX']) assert.ok(!associateRouteAllowed(p), p); });
const priv = (await supabase.from('bookings').select('client_name,end_date')).data as Array<{ client_name: string; end_date: string }>;
const old = [...new Set(priv.filter(b => b.end_date < today).map(b => b.client_name))];
await Promise.all(OPTIONS.map(o => t(`associé ${o.id}`, () => runAsAssociate(async () => {
  const r = await runOption(o.id, { ...args, ...own(o.id) }).catch(e => ({ text: (e as Error).message, message: '' })), all = `${r.text}\n${r.message ?? ''}`;
  assert.ok(!BAD.test(all), `valeur cassée : ${all.slice(0, 80)}`); for (const n of old) assert.ok(!all.includes(n), `montre un ancien client (${o.id})`);
  assert.ok(!/snus|velo\b|liberté/i.test(all), 'mot privé');
}))));
_setAssocCfg(before);
await t('aucune écriture', () => assert.deepEqual(writes, []));
console.log(`\n${OPTIONS.length} options — ${ok} ok, ${ko} ko`); process.exit(ko ? 1 : 0);
}
void main();
