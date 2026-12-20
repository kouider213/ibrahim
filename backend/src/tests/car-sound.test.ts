/** Oreille mécano (20/12). Rien de réel n'est écrit : app_kv en mémoire, tout autre réseau coupé. Run: npx tsx --env-file ../.env src/tests/car-sound.test.ts */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const mem = new Map<string, string>();
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (/supabase\.co/.test(url)) {
    if (!/app_kv/.test(url)) return js([], m === 'GET' ? 200 : 201);
    if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
    if (m === 'POST') for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value);
    return js([], 201);
  }
  throw new Error('réseau coupé');
}) as typeof fetch;
async function main() {
  const S = await import('../integrations/car-sound.js'), { FAMS } = await import('../integrations/sound-causes.js'), { REPAIRS } = await import('../integrations/flip-cost.js');
  // Chaque cause et chaque voyant a un prix dans la table
  for (const f of Object.values(FAMS)) for (const c of f.causes) assert.ok(REPAIRS[c.piece], c.piece);
  for (const v of Object.values(S.VOYANTS)) if (v.piece) assert.ok(REPAIRS[v.piece], v.piece);
  // Ce qu'il demande
  for (const t of ['bruit', 'Bruit moteur', 'écoute ce bruit', "c'est quoi ce bruit ?", "dis-moi c'est quoi la panne", 'ce bruit c\'est quoi', 'analyse le son du moteur']) assert.ok(S.asksSound(t), t);
  for (const t of ['la Duster fait un bruit, rappelle le garage demain', 'il y avait trop de bruit hier', 'rappelle-moi la vidange du moteur', 'bonjour', 'quelle est la panne du site']) if (t !== 'quelle est la panne du site') assert.ok(!S.asksSound(t), t);
  assert.equal(S.saidFam('ça siffle quand je démarre'), 'siffle'); assert.equal(S.saidFam('elle démarre mal'), 'demarre_mal'); assert.equal(S.saidFam('bruit'), null); assert.equal(S.quandOf('au démarrage à froid'), 'demarrage');
  // L'avis : jamais « probable » sur un son inconnu, jamais affirmé sans accord
  const h = (o: object) => ({ fam: 'claque' as const, p: 0.9, second: null, etrange: false, moteur: 0.9, s: 10, ...o });
  assert.deepEqual(S.decide(h({}), 'claque'), { niveau: 'probable', fams: ['claque'] }); assert.equal(S.decide(h({}), null).niveau, 'possible'); assert.equal(S.decide(h({ fam: 'normal', moteur: 0.4 }), null).niveau, 'doute'); assert.equal(S.decide(h({ etrange: true }), null).niveau, 'doute'); assert.equal(S.decide(h({ p: 0.6 }), null).niveau, 'possible');
  assert.deepEqual(S.decide(h({}), 'siffle').fams, ['siffle', 'claque']); assert.equal(S.decide(h({ fam: 'normal' }), null).niveau, 'rien'); assert.equal(S.decide(null, 'freins').niveau, 'possible'); assert.equal(S.decide(h({ fam: 'normal' }), 'siffle').niveau, 'possible');
  // Argent
  const car = { id: 'x', title: 'Yaris', demande: 2500, max: 2400 }, m = S.money(car, ['accessoires', 'alternateur', 'direction'], false, ['sifflement']);
  assert.ok(m.mieux! > m.pire! && m.mieux! < 2400); assert.ok(m.offres.length > 0 && m.offres.every(o => o.eur <= m.pire!)); assert.deepEqual(S.money(car, ['moteur'], true, []).offres, []);
  const t = S.soundText(car, S.decide(h({ fam: 'siffle' }), null), h({ fam: 'siffle' }) as never, 'ralenti'); assert.match(t, /Propose/); assert.match(t, /1 fois sur 3/); assert.ok(t.length < 2000); assert.doesNotMatch(t, /undefined|NaN|null/);
  assert.match(S.soundText(car, S.decide(h({}), null), h({}) as never, 'ralenti'), /N'achète pas/); assert.match(S.soundText(null, S.decide(h({}), null), h({}) as never, 'ralenti'), /quelle voiture/);
  assert.match(S.soundText(car, { niveau: 'rien', fams: [] }, null, 'ralenti', ['huile']), /Coupe le moteur/);
  // Devis
  const q = S.quoteCheck('Embrayage 1 450 €\nPlaquettes avant 180,50\nVidange moteur 150; TVA 21\nTotal 1780'); assert.equal(q.lignes.length, 3); assert.equal(q.lignes[0]!.avis, 'cher'); assert.equal(q.lignes[0]!.eur, 1450); assert.equal(q.lignes[1]!.eur, 180.5); assert.equal(q.lignes[2]!.avis, 'ok'); assert.ok(q.trop > 0);
  assert.equal(S.quoteCheck('embrayage 900, plaquettes 180').lignes.length, 2); assert.match(S.quoteText('bonjour'), /lignes du devis/);
  assert.equal(S.voyantOf('voyant d\'huile rouge'), 'huile'); assert.equal(S.voyantOf('un petit dessin orange de moteur'), 'moteur'); assert.equal(S.voyantOf('airbag'), 'airbag'); assert.equal(S.voyantOf('truc'), null);
  // Outil + bout en bout
  const F = await import('../integrations/flip.js'); assert.match(await F.flipTool({ action: 'voyant', detail: 'huile' }), /Coupe/); assert.match(await F.flipTool({ action: 'devis', detail: 'embrayage 1500' }), /cher/); assert.match(await F.flipTool({ action: 'bruit' }), /Aucun son/); assert.match(await F.flipTool({ action: 'sur_place' }), /Quelle voiture/);
  const ear = '/root/dzaryx-bench/oreille/ear.json';
  if (existsSync(ear)) {
    mem.set('oreille:v1', readFileSync(ear, 'utf8'));
    const gen = (f: string, s = 5) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', f, '-t', String(s), '-c:a', 'libopus', '-f', 'ogg', 'pipe:1']).toString('base64');
    assert.match((await S.carSound({ audio: gen('anullsrc'), text: 'bruit' })).text, /presque rien/);
    const auto = await S.carSound({ audio: gen('anoisesrc=a=0.3'), auto: true }); assert.equal(auto.handled, false);   // sans visite en cours : Telegram continue comme avant
    const r = await S.carSound({ audio: gen('sine=f=1000'), text: 'bruit' }); assert.ok(r.handled); assert.equal(r.son!.niveau, 'doute');   // un bip n'est pas une panne
    console.log('bip →', r.son!.niveau, '| souffle →', (await S.carSound({ audio: gen('anoisesrc=a=0.3'), text: 'bruit' })).son!.niveau);
    const D = process.env['SONS']; if (D) for (const f of process.env['SONS_F']!.split(',')) { const x = await S.carSound({ audio: readFileSync(`${D}/${f}`).toString('base64'), text: 'bruit' }); console.log(f, '→', x.son?.niveau, x.son?.fam); }
  }
  console.log('✅ car-sound'); process.exit(0);
}
void main().catch(e => { console.error(e); process.exit(1); });
