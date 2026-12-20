/** 20/12 : « FIK à moi seul » — Karim garde son compte mais plus rien de FIK, aucun 50/50 (sans base). */
import assert from 'node:assert';
import { _setAssocCfg, associateRouteAllowed, assocPeriodAt, assocInFik, FIK_OFF_TOOLS, ASSOCIATE_TOOLS } from '../auth/associate.js';
const base = { active: true, name: 'Karim', login: 'karim', lien: '', since: '2026-12-18', periods: [{ name: 'Karim', from: '2026-12-18', to: null }] };
_setAssocCfg(base);
assert.ok(assocPeriodAt('2026-12-20') && assocInFik());
_setAssocCfg({ ...base, fik_off: true });
assert.equal(assocPeriodAt('2026-12-20'), null, 'aucun 50/50');
assert.equal(assocInFik(), false);
for (const r of ['/api/cars', '/api/bookings', '/api/partners/x', '/api/demandes', '/api/whatsapp/send', '/api/immo', '/api/taches', '/api/planning', '/health', '/api/assoc-notifs', '/api/finance/report']) assert.equal(associateRouteAllowed(r), false, r);
for (const r of ['/api/chat', '/api/auth/me', '/api/tts', '/api/weather']) assert.equal(associateRouteAllowed(r), true, r);
assert.equal(associateRouteAllowed('/api/auth/access'), false);
for (const t of FIK_OFF_TOOLS) assert.ok(ASSOCIATE_TOOLS.has(t), t);
for (const t of ['create_booking', 'add_car', 'delete_car', 'send_whatsapp_to_client', 'partners', 'partage_fik', 'equipe_fik', 'send_email']) assert.ok(!FIK_OFF_TOOLS.has(t), t);
console.log('✅ FIK sans Karim');
process.exit(0);
