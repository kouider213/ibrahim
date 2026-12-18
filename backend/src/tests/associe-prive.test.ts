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
  if (k && /^(perso:|fik:team)/.test(k)) { const v = kv[k]; const one = /vnd\.pgrst\.object/.test(String(new Headers(i?.headers).get('accept'))); return J(one ? (v ? { key: k, value: v } : null) : v ? [{ key: k, value: v }] : []); }
  return real(u, i);
}) as typeof fetch;
async function main() {
  const { runAsAssociate, associateRouteAllowed, _setAssocCfg, assocCfg } = await import('../auth/associate.js');
  const { assocConfigReady } = await import('../auth/associate-config.js'); await assocConfigReady;
  const F = await import('../integrations/team-fik.js'), C = await import('../integrations/taches.js');
  const { associateFilterReady } = await import('../integrations/supabase.js'); await associateFilterReady();
  _setAssocCfg({ ...assocCfg(), active: true, name: 'Associé', since: today });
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
  assert.match(F.filterForAssociate('read_email', {}, 'Your password reset link'), /🔒/);
  assert.ok(F.associateSendBlocked('manage_emails', { action: 'trash', query: 'x' }));
  // Outils et pages
  const { executeTool } = await import('../integrations/tool-executor.js');
  for (const n of ['mes_taches', 'taches', 'schedule_reminder', 'recall_memory', 'kouider_dossier', 'life_coach', 'travel', 'get_my_location', 'morning_routine', 'mon_argent', 'supabase_execute', 'list_calendar_events', 'iphone', 'gps_assistant', 'forme', 'liberte', 'vie'])
    assert.match(await executeTool(n, {}, 'voice_karim'), /réservé à Kouider/, n);
  for (const n of ['update_agenda_event', 'delete_agenda_event']) assert.doesNotMatch(await executeTool(n, { google_event_id: 'abcdef123' }, 'voice_karim'), /✅/, n);
  for (const p of ['mon-argent', 'inbox', 'coach', 'liberte', 'forme', 'sport', 'kid', 'biens', 'company', 'planning', 'notifications', 'location', 'insights/me', 'insights/relances', 'calendar/me', 'calendar/events', 'calendar/agenda/x', 'jarvis/home-widget', 'nexus/data', 'scheduler', 'cash', 'finance/ledger', 'finance/dashboard', 'billing', 'call', 'documents', 'auth/access'])
    assert.equal(associateRouteAllowed(`/api/${p}`), false, p);
  // Éteint → plus aucune tâche partagée
  _setAssocCfg({ ...assocCfg(), active: false }); assert.equal((await C.tachesFik()).today.length, 0);
  console.log('✅ associé : vie privée fermée, tâches FIK seulement'); process.exit(0);
}
main().catch(e => { console.error('❌', e); process.exit(1); });
