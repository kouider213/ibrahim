/** 18/12 : l'associé ne voit jamais la vie privée ni les tâches perso de Kouider. Aucune écriture réelle, aucun envoi. Run: npx tsx --env-file ../.env src/tests/associe-prive.test.ts */
import assert from 'assert';
import { createHmac } from 'crypto';
void createHmac;
const real = globalThis.fetch; const kv: Record<string, string> = {}; const writes: string[] = [];
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const T = (id: string, text: string, cat: string, x = {}) => ({ id, text, cat, due: today, created: today, source: 'app', ...x });
kv['perso:taches'] = JSON.stringify([
  T('p1', 'Appeler le médecin pour ma femme', 'sante'), T('p2', 'Chercher un lit pour le petit', 'famille'), T('p3', 'Laver ma voiture', 'fik'),
  T('p4', 'Acheter un cadeau', 'perso'), T('p5', 'Prendre la voiture pour aller au dentiste', 'fik'), T('p6', 'Contrat de travail à renvoyer à la banque', 'fik'),
  T('f1', 'Préparer le contrat du client Test', 'fik'), T('f2', 'Répondre à la demande de devis', 'fik'), T('f3', 'Appeler le client qui veut louer pour sa femme', 'fik')]);
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = decodeURIComponent(String(u instanceof Request ? u.url : u)), m = (i?.method ?? 'GET').toUpperCase();
  const J = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
  if (!/supabase\.co/.test(url)) throw new Error('réseau coupé dans ce test');
  if (m !== 'GET' && m !== 'HEAD') { writes.push(url); if (/app_kv/.test(url) && i?.body) for (const r of [JSON.parse(String(i.body))].flat() as Array<{ key: string; value: string }>) kv[r.key] = r.value; return J([]); }
  const k = url.match(/app_kv.*key=eq\.([^&]+)/)?.[1];
  if (k && /^(perso:|fik:team|assoc:notifs|assoc:own|assoc:scope|mobile:)/.test(k)) { const v = kv[k]; const one = /vnd\.pgrst\.object/.test(String(new Headers(i?.headers).get('accept'))); return J(one ? (v ? { key: k, value: v } : null) : v ? [{ key: k, value: v }] : []); }
  return real(u, i);
}) as typeof fetch;
async function main() {
  const { runAsAssociate, associateRouteAllowed, _setAssocCfg, assocCfg } = await import('../auth/associate.js');
  const { assocConfigReady } = await import('../auth/associate-config.js'); await assocConfigReady;
  const F = await import('../integrations/team-fik.js'), C = await import('../integrations/taches.js');
  const { associateFilterReady } = await import('../integrations/supabase.js'); await associateFilterReady();
  _setAssocCfg({ ...assocCfg(), active: true, fik_off: false, name: 'Associé', since: today });
  // Les filtres « vie privée » sont testés avec TOUTES les rubriques ouvertes (tout fermé par défaut : associe-rien.test.ts)
  const SC = await import('../auth/assoc-scope.js'); SC.setScope({ open: SC.SECTIONS.map(x => x.id), items: {} });
  kv['assoc:scope'] = JSON.stringify(SC.getScope());
  // Agenda : privé caché, FIK visible
  for (const s of ['Dentiste', 'Visite chez tonton', 'Achat cadeau pour hayati', 'Vol Lille Oran', 'Vente de la voiture de ma femme', '🍽️ Manger avant le travail', 'Objectif perso — étape 3', 'Rendez-vous banque', 'Vacances en famille', 'Paiement du loyer', 'RDV visa'])
    assert.equal(F.isFikEvent({ summary: s }), false, `visible à tort : ${s}`);
  for (const s of ['RDV client pour la Clio', 'Remise véhicule aéroport', 'Visite appartement à vendre', 'Devis à envoyer', 'Retour voiture aéroport', 'Arrivée client, sa femme conduit', 'Réservation FIK — Duster'])
    assert.equal(F.isFikEvent({ summary: s }), true, `caché à tort : ${s}`);
  // Tâches
  const r = await runAsAssociate(() => C.tachesFik());
  assert.deepEqual(r.today.map(t => t.id).sort(), ['f1', 'f2', 'f3']);
  assert.ok(!/médecin|femme pour|cadeau|banque|dentiste|reminders|promises|trips|stats|ailleurs/.test(JSON.stringify(r)));
  assert.equal((await runAsAssociate(() => C.tacheFikAct('p1', 'done'))).ok, false);
  assert.equal((await runAsAssociate(() => C.tacheFikAct('médecin', 'done'))).ok, false);
  assert.ok(!JSON.parse(kv['perso:taches']!).find((t: { id: string }) => t.id === 'p1').done);
  assert.equal((await runAsAssociate(() => C.tacheFikAct('f1', 'done'))).ok, true);
  const full = JSON.parse(kv['perso:taches']!) as Array<{ id: string; done?: string }>;
  assert.equal(full.length, 9); assert.ok(full.find(t => t.id === 'f1')!.done);
  // Journal commun
  kv['fik:team_log'] = '[]';
  await F.logTeamAction('kouider', 'create_agenda_event', { title: 'Dentiste', start_datetime: today }, '✅ RDV ajouté');
  await F.logTeamAction('kouider', 'update_agenda_event', { google_event_id: 'abc' }, '✅ RDV modifié');
  await F.logTeamAction('kouider', 'send_email', { subject: 'Congés', body: 'Bonjour' }, 'envoyé');
  assert.equal(JSON.parse(kv['fik:team_log']!).length, 0);
  await F.logTeamAction('kouider', 'create_agenda_event', { title: 'RDV client Clio' }, '✅ RDV ajouté');
  assert.equal(JSON.parse(kv['fik:team_log']!).length, 1);
  kv['fik:team_log'] = JSON.stringify([{ who: 'kouider', at: new Date().toISOString(), tool: 'x', what: 'Dentiste ma femme' }, { who: 'kouider', at: new Date().toISOString(), tool: 'x', what: 'Client Test → réservation' }]);
  const ctx = await F.teamContextFor('karim');
  assert.ok(/Client Test/.test(ctx) && /demande de devis/.test(ctx) && !/Dentiste|médecin|cadeau/.test(ctx), ctx);
  // Mails
  const mails = 'Mails :\n- [1] Google | Votre code de vérification | 123456\n- [2] Banque | Relevé bancaire\n- [3] Client | Demande pour une Clio';
  const seen = F.filterForAssociate('list_emails', {}, mails); assert.ok(/Clio/.test(seen) && !/123456|bancaire/.test(seen));
  assert.match(F.filterForAssociate('read_email', {}, 'Your password reset link'), /Je ne trouve pas/);
  assert.ok(F.associateSendBlocked('manage_emails', { action: 'trash', query: 'x' }));
  // Outils et pages
  const { executeTool } = await import('../integrations/tool-executor.js');
  for (const n of ['mes_achats', 'mes_taches', 'taches', 'kouider_dossier', 'life_coach', 'travel', 'get_my_location', 'morning_routine', 'mon_argent', 'supabase_execute', 'list_calendar_events', 'iphone', 'gps_assistant', 'forme', 'liberte', 'vie'])
    assert.match(await executeTool(n, {}, 'voice_karim'), /Je ne peux pas faire ça ici/, n);
  for (const n of ['update_agenda_event', 'delete_agenda_event']) assert.doesNotMatch(await executeTool(n, { google_event_id: 'abcdef123' }, 'voice_karim'), /✅/, n);
  for (const p of ['mon-argent', 'inbox', 'coach', 'liberte', 'forme', 'sport', 'kid', 'biens', 'company', 'notifications', 'location', 'insights/me', 'insights/relances', 'calendar/me', 'calendar/events', 'calendar/agenda/x', 'jarvis/home-widget', 'nexus/data', 'scheduler', 'cash', 'finance/ledger', 'finance/dashboard', 'billing', 'call', 'documents', 'auth/access'])
    assert.equal(associateRouteAllowed(`/api/${p}`), false, p);
  // Ses notifications (18/12) : calculées sur ses pages, filtrées, jamais deux fois, éteint = rien
  const N = await import('../integrations/assoc-notifs.js'); const now = Date.now(), st = { at: now, ready: [] as string[], seen: {}, said: {} }, iso = (h: number) => new Date(now + h * 3600_000).toISOString();
  const B = { id: 'b1', client_name: 'Client Test', status: 'PENDING', start_date: today, end_date: iso(72).slice(0, 10), paid: 0, due: 300, payment: '', created_at: iso(-1), car: 'Clio 5' };
  const D = { id: 'd1', source: 'whatsapp', title: 'x', client_name: 'Client Test', status: 'nouveau', created_at: iso(-0.1), fields: { text: 'Bonjour\nune Clio en janvier ?' } };
  const E = { id: 'e1', summary: 'RDV client', start: iso(48), allDay: false }, F0 = { demandes: [D], bookings: [B], events: [E], tasks: [], deals: [], prospects: [], reviews: [], siteMsgs: [], planned: [], posted: [] };
  assert.equal(N.diff(F0, st, now, today, '10:00').length, 0, 'premier passage : silence');
  assert.equal(N.diff(F0, st, now, today, '10:00').length, 0, 'rien de neuf : silence');
  const out = N.diff({ ...F0, demandes: [{ ...D, created_at: iso(-0.01) }, { ...D, id: 'd2', source: 'tiktok' }], bookings: [{ ...B, status: 'CONFIRMED' }], events: [{ ...E, start: iso(0.9) }],
    deals: [{ id: 'f1', title: 'Fiesta', etat: 'achetee', at: iso(0) }], planned: [{ id: 'p', title: 'Pub', at: iso(5) }], tasks: [{ id: 't', text: 'Appeler le client', due: today, time: '10:00', created: today }] }, st, now, today, '10:05');
  assert.deepEqual(out.map(n => n.page).sort(), ['aujourdhui', 'bookings', 'calendar', 'flip', 'leads', 'leads', 'tiktok']);
  assert.match(out.find(n => n.page === 'bookings')!.title, /confirmée/); assert.match(out.find(n => n.page === 'leads')!.body, /Clio en janvier/);
  const paid = N.diff({ bookings: [{ ...B, status: 'CONFIRMED', paid: 100, due: 200 }] }, st, now, today, '10:10'); assert.match(paid[0]!.body, /100.€ reçus, reste 200/);
  const dg = N.digest({ bookings: [{ ...B, status: 'CONFIRMED' }] }, today, 'matin')!; assert.match(dg.body, /1 départ : Client Test/); assert.equal(N.digest({}, today, 'soir'), null);
  kv['assoc:notifs'] = '[]';
  assert.equal(await N.notifyAssociate({ kind: 'agenda', title: 'Dentiste', body: 'à 15h', page: 'calendar' }), false);
  assert.equal(await N.notifyAssociate({ kind: 'demandes', title: 'Stock snus', body: 'x', page: 'leads' }), false);
  assert.equal(await N.notifyAssociate({ kind: 'equipe', title: 'Message de Kouider', body: 'Appelle le client de la Clio', page: 'text' }), true);
  assert.equal(JSON.parse(kv['assoc:notifs']!).length, 1);
  for (const p of ['assoc-notifs', 'assoc-notifs/read', 'push-token/web', 'push-token/vapid-public-key']) assert.equal(associateRouteAllowed(`/api/${p}`), true, p);
  for (const p of ['planning', 'gestion', 'studio/jobs', 'immo', 'partners']) assert.equal(associateRouteAllowed(`/api/${p}`), true, p);
  const { jobForAssociate } = await import('../marketing/video-studio.js');
  assert.ok(jobForAssociate({ planId: 'pub', actor: 'kouider', title: 'Tout Oran' }) && jobForAssociate({ planId: 'montage', actor: 'karim', title: 'x' }) && !jobForAssociate({ planId: 'montage', actor: 'kouider', title: 'x' }) && !jobForAssociate({ planId: 'ai-edit', actor: 'kouider', title: 'x' }));
  for (const p of ['planning/telegram', 'push-token', 'push-token/test', 'push-token/prefs', 'notifications/proactive/recent']) assert.equal(associateRouteAllowed(`/api/${p}`), false, p);
  // Mémoire client commune, sauf fiches privées ; Kouider prévenu des actions FIK, pas des affaires de l'associé
  assert.match(F.filterForAssociate('memoire_client', { action: 'fiche' }, 'Client Test : veut une Clio'), /Clio/);
  assert.match(F.filterForAssociate('memoire_client', { action: 'fiche' }, 'Untel : 2 boîtes de snus'), /Je ne trouve pas/);
  assert.ok(!/snus/.test(F.filterForAssociate('memoire_client', { action: 'liste' }, '2 clients\n• A — Clio\n• B — snus')));
  const { describeRoute: R } = await import('../integrations/assoc-audit.js');
  assert.match(R('POST', '/api/demandes/wa-reply', { chat: 'Client Test', text: 'Bonjour' }, {}), /répondu sur WhatsApp à Client Test : « Bonjour »/);
  assert.equal(R('POST', '/api/partners', { name: 'Garage' }, {}), 'a ajouté un partenaire : Garage');
  assert.equal(R('PATCH', '/api/bookings/x/status', { status: 'CONFIRMED' }, { booking: { client_name: 'Client Test' } }), 'a mis une location en « CONFIRMED » (Client Test)');
  for (const u of ['chat', 'assoc-notifs/read', 'push-token/web', 'demandes/wa-draft', 'options/run', 'tts']) assert.equal(R('POST', `/api/${u}`, { name: 'x' }, {}), '', u);
  assert.equal(R('GET', '/api/partners', {}, {}), '');
  // Ses affaires à lui : à part, l'un ne voit pas l'autre
  const K = 'voice_karim'; kv['assoc:own'] = '{}';
  assert.match(await executeTool('remember_info', { content: 'Le garage ferme à 17h' }, K), /Retenu/);
  assert.match(await executeTool('recall_memory', { query: 'garage' }, K), /17h/);
  assert.match(await executeTool('schedule_reminder', { message: 'Appeler le garage', delay_minutes: 1 }, K), /✅ Rappel noté/);
  assert.match(await executeTool('list_intentions', {}, K), /Appeler le garage/);
  assert.ok(!writes.some(w => /dzaryx_memory|reminders|memory_facts/i.test(w)), 'rien dans la mémoire ni les rappels de Kouider');
  const O = await import('../integrations/assoc-own.js');
  assert.deepEqual(await O.dueReminders(), []); assert.deepEqual(await O.dueReminders(Date.now() + 120_000), ['Appeler le garage']); assert.deepEqual(await O.dueReminders(Date.now() + 120_000), []);
  // Éteint → plus aucune tâche partagée
  _setAssocCfg({ ...assocCfg(), active: false }); assert.equal(await N.notifyAssociate({ kind: 'equipe', title: 'a', body: 'b', page: 'text' }), false); assert.equal(await N.jobAssocNotifs(), 'associé éteint'); assert.equal((await C.tachesFik()).today.length, 0);
  console.log('✅ associé : vie privée fermée, tâches FIK seulement'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
