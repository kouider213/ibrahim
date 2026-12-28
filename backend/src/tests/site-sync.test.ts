// 28/12 : toute écriture publique prévient le site, une écriture privée ou une lecture jamais. npx tsx src/tests/site-sync.test.ts
import { kindOfWrite, makeSiteSyncFetch } from '../integrations/site-sync.js';
let ko = 0; const eq = (n: string, a: unknown, b: unknown) => { if (a !== b) { ko++; console.log(`KO ${n} : ${String(a)} au lieu de ${String(b)}`); } };
const u = (t: string) => `https://x.supabase.co/rest/v1/${t}?id=eq.1`;
eq('ajout', kindOfWrite(u('cars'), 'POST', '{"name":"x"}'), 'car'); eq('prix', kindOfWrite(u('cars'), 'PATCH', '{"resale_price":30}'), 'car'); eq('en avant', kindOfWrite(u('cars'), 'PATCH', '{"featured":true}'), 'car');
eq('kilomètres', kindOfWrite(u('cars'), 'PATCH', '{"current_km":3}'), null); eq('prix propriétaire', kindOfWrite(u('cars'), 'PATCH', '{"base_price":3}'), null); eq('suppression', kindOfWrite(u('cars'), 'DELETE'), 'car');
eq('photo', kindOfWrite(u('car_photos'), 'POST', '[]'), 'car'); eq('lecture', kindOfWrite(u('cars'), 'GET'), null); eq('sans méthode', kindOfWrite(u('cars')), null); eq('vue', kindOfWrite(u('car_views'), 'POST', '{}'), null); eq('mémoire', kindOfWrite(u('app_kv'), 'POST', '{}'), null);
eq('réglages', kindOfWrite(u('site_settings'), 'PATCH', '{}'), 'settings'); eq('avis', kindOfWrite(u('reviews'), 'PATCH', '{}'), 'review'); eq('constructor', kindOfWrite(u('constructor'), 'POST', '{}'), null); eq('sans ?', kindOfWrite('https://x/rest/v1/packs', 'POST', '{}'), 'pack');
const seen: string[] = []; const f = (status: number) => makeSiteSyncFetch((async () => new Response('[]', { status })) as typeof fetch, k => { seen.push(k); });
void (async () => {
await f(201)(u('cars'), { method: 'POST', body: '{}' }); await f(400)(u('cars'), { method: 'POST', body: '{}' }); await f(200)(u('cars'));
eq('une seule alerte', seen.join(), 'car');
console.log(ko ? `${ko} erreur(s)` : 'OK site-sync'); process.exit(ko ? 1 : 0);
})();
