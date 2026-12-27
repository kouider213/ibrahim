// 27/12 : répondre à UN message Telegram précis (reply-to.ts) + couper / ranger un type de message automatique (msg-tri.ts)
process.env['SUPABASE_URL'] = 'https://base-inexistante.invalid';   // aucun accès à la vraie base
import assert from 'node:assert/strict';
// petite base en mémoire (app_kv seulement), rien ne sort sur le réseau
const kv = new Map<string, { key: string; value: string; expires_at: string | null }>();
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(input instanceof Request ? input.url : String(input)), key = (u.searchParams.get('key') ?? '').replace(/^eq\./, '');
  let out: unknown = [];
  if (u.pathname.endsWith('/app_kv')) {
    if (init?.method === 'POST') { for (const r of [JSON.parse(String(init.body))].flat()) kv.set(r.key, { expires_at: null, ...r }); }
    else if (kv.has(key)) out = [kv.get(key)];
    if (new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object')) out = (out as unknown[])[0] ?? null;
  }
  return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

async function main(): Promise<void> {
  // imports APRÈS l'adresse inexistante : un import en haut du fichier lirait la vraie base (27/12)
  const { stripCtx } = await import('../integrations/strip-ctx.js');
  const { kindOf, isProtected, triTurn, choiceFor, noteKind, noteReaction, quietKinds } = await import('../integrations/msg-tri.js');
  const { names, parseReplyTo, replyNote } = await import('../integrations/reply-to.js');
  assert.equal(kindOf('🔥 Belle affaire : Opel Corsa 2014\n3 200 €'), kindOf('🔥 Belle affaire : Peugeot 208 2016'));
  assert.equal(kindOf('👨‍👩‍👦 Soirée famille — samedi'), kindOf('👨‍👩‍👦 Soirée famille — lundi'));
  assert.equal(kindOf('🍽️ 11h00 : c\'est l\'heure de manger avant le travail'), kindOf('🍽️ 11h35 : c\'est l\'heure de manger avant le travail'));
  assert.equal(kindOf('🧘 1 minute pour ton dos (debout depuis 2 h) :'), '🧘 minute pour ton dos');
  assert.equal(kindOf('Oui, la Clio est au parc.'), '');
  for (const t of ['📲 WhatsApp — Karim', '💳 À payer pour garder Dzaryx actif', '🚨 PROBLÈME', '🕊️ Bilan', '⚠️ TikTok s\'est déconnecté', '✅ Noté', '🎵 TikTok — Sam (message privé)']) assert.ok(isProtected(t), t);
  for (const t of ['🔥 Belle affaire : x', '🧘 1 minute pour ton dos', '⚠️ Risque — Grève', '📊 Business Intelligence']) assert.ok(!isProtected(t), t);

  // 27/12 : conseils écrits par l'IA = un seul type ; les 🚨 passent toujours ; la nuit n'est pas un silence
  assert.equal(kindOf('🧠 Kouider, 8 h sans message. Tu veux une note ?'), kindOf('🧠 Pense à relancer Sam avant midi.'));
  assert.notEqual(kindOf('🧠 Tu as validé mes 5 dernières réponses'), kindOf('🧠 Pense à relancer Sam avant midi.'));
  assert.ok(isProtected('🚨 Le client atterrit dans 20 min'));
  const { clumsy } = await import('../integrations/conscience.js');
  assert.ok(clumsy('famille', 'Kouider, 8 h sans message. Je garde une note ?', '07:07'));
  assert.ok(clumsy('autre', 'Tu passes en mode famille avec une énergie à 4/10.', '15:00'));
  assert.equal(clumsy('client', 'Le client arrive le 4/10 à 14h, réponds-lui.', '07:07'), null);
  const { tooIgnored } = await import('../integrations/conscience.js');
  const t0 = Date.now(), old = [{ kind: 'nouvelles', at: t0 - 2 * 86_400_000 }, { kind: 'client', at: t0 - 3600_000 }];
  assert.ok(tooIgnored('nouvelles', { nouvelles: -5 }, old, t0));
  assert.ok(!tooIgnored('nouvelles', { nouvelles: -4 }, old, t0), 'il a répondu une fois : normal');
  assert.ok(!tooIgnored('nouvelles', { nouvelles: -5 }, old, t0 + 6 * 86_400_000));
  assert.ok(!tooIgnored('client', { client: -5 }, old, t0), 'un client passe toujours');
  const { speaksOfEmptyRentals } = await import('../integrations/rentals-quiet.js');
  assert.ok(speaksOfEmptyRentals('Écris à 3 anciens clients') && !speaksOfEmptyRentals('Réponds à Sam, il attend une Clio'));
  const { illOn } = await import('../integrations/sport-coach.js');
  const ill = { skips: { '2026-12-25': 'malade / douleur', '2026-12-26': 'repos', '2026-12-28': 'repos', '2026-12-29': 'repos', '2026-12-30': 'repos' }, plan: { '2027-01-01': {} }, history: {}, arrived: {} };
  assert.deepEqual(['2026-12-24', '2026-12-27', '2026-12-30', '2026-12-31', '2027-01-01'].map(d => illOn(ill, d)), [true, true, true, true, false]);
  assert.equal(illOn({ ...ill, wellAt: '2026-12-28' }, '2026-12-28'), false, 'il s\'est dit guéri');
  assert.equal(illOn({ ...ill, history: { '2026-12-27': 'done' } }, '2026-12-29'), false, 'il s\'est entraîné');
  assert.equal(illOn({ skips: { '2026-12-22': 'malade' } }, '2026-12-25'), false, 'un seul jour malade');
  assert.equal(clumsy('nouvelles', 'Ça va depuis ce matin ?', '15:00'), null);

  const dos = '🧘 1 minute pour ton dos (debout depuis 2 h) :\n• Menton rentré';
  await noteKind(dos);
  assert.equal(await triTurn('stop'), null, '« stop » tout seul : pas pour nous');
  assert.equal(await triTurn('arrête la séance de demain', dos), null);
  assert.equal(await triTurn('c\'est fait', dos), null);
  assert.equal(await triTurn('Stop', 'La Clio est rendue le 4.'), null, 'réponse normale');
  assert.match((await triTurn('stop', '📲 WhatsApp — Karim\n« dispo ? »'))!, /je ne le coupe pas/);
  assert.equal(await triTurn('stop', '⏰ Appeler le garage'), null, 'son rappel → cerveau');
  assert.match((await triTurn('Arrête de m\'envoyer ça stp', dos))!, /coupé/);
  assert.equal(await choiceFor('🧘 1 minute pour ton dos (debout depuis 4 h) :'), 'off');
  assert.equal(await choiceFor('🔥 Belle affaire : x'), null);
  assert.match((await triTurn('quels messages tu as coupés ?'))!, /minute pour ton dos/);
  assert.equal(await triTurn('renvoie le message à Karim'), null);
  assert.match((await triTurn('remets le message minute pour ton dos'))!, /Remis/);
  assert.equal(await choiceFor(dos), null);
  assert.match((await triTurn('regroupe', dos))!, /Rangé/);
  assert.equal(await choiceFor(dos), 'digest');

  const point = '📋 Le point (2 infos rangées pour ne pas te déranger)\n\n🔥 Belle affaire : Clio\n2 000 €\n\n— — —\n\n🚗 Voiture à pousser : i10';
  await noteKind('🔥 Belle affaire : z'); await noteKind('🚗 Voiture à pousser : z');
  assert.match((await triTurn('stop', point))!, /en réunit 2/);
  assert.match((await triTurn('stop 2', point))!, /Voiture à pousser/);
  assert.equal(await choiceFor('🚗 Voiture à pousser : Clio'), 'off');
  for (const m of ['je veux plus recevoir ce message', 'ne m\'envoie plus ça', 'arrête ça', 'coupe ce type de message', 'plus jamais ça']) assert.match((await triTurn(m, '🔥 Belle affaire : z'))!, /coupé/, m);

  const now = Date.now(), days = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(i => [new Date(now - i * 86_400_000).toISOString().slice(0, 10), 1]));
  const st = { a: { label: 'A', days, reacted: 0, first: now - 12 * 86_400_000 }, b: { label: 'B', days, reacted: 1, first: 0 }, c: { label: 'C', days, reacted: 0, first: now - 2 * 86_400_000 }, d: { label: 'D', days, reacted: 0, first: 0 } };
  assert.deepEqual(quietKinds(st, new Set(['d']), now).map(x => x.label), ['A']);
  await noteReaction(dos);

  assert.ok(names('📲 WhatsApp — Dak (2 non lus)', 'Dak')); assert.ok(!names('billet pour Dakar', 'Dak'));
  assert.ok(names('📲 WhatsApp — +213 552 00 00 00 (3 non lus)', '+213 552 00 00 00'));
  assert.equal(parseReplyTo({ text: ' ' }), null); assert.equal(parseReplyTo('x'), null);
  const note = replyNote(parseReplyTo({ text: 'Avis [important] : la Clio', at: now })!);
  assert.equal(stripCtx(`${note}c'est fait`), 'c\'est fait', 'ses mots intacts');
  assert.ok(kv.has('msg:muted') && kv.has('msg:kinds'), 'écrit dans la base en mémoire');
  console.log('✅ reply-tri : tout est bon'); process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
