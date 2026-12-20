/** Réponses sans IA chez le vendeur, lien YouTube, garantie jamais inventée, bilan de l'année (20/12). Run: npx tsx --env-file ../.env src/tests/direct-visite.test.ts */
import assert from 'node:assert/strict';
const mem = new Map<string, string>();
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
  const url = String(u instanceof Request ? u.url : u), m = (i?.method ?? 'GET').toUpperCase(), js = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json' } });
  if (!/supabase\.co/.test(url)) throw new Error('réseau coupé'); if (!/app_kv/.test(url)) return js([], m === 'GET' ? 200 : 201);
  if (m === 'GET') { const k = decodeURIComponent(url.match(/key=eq\.([^&]+)/)?.[1] ?? ''); return js(mem.has(k) ? [{ value: mem.get(k), expires_at: null }] : []); }
  if (m === 'POST') for (const r of [JSON.parse(String(i!.body))].flat() as Array<{ key: string; value: string }>) mem.set(r.key, r.value); return js([], 201);
}) as typeof fetch;
async function main() {
  const D = await import('../integrations/direct-visite.js'), Y = await import('../integrations/youtube-read.js'), A = await import('../integrations/achats.js'), N = await import('../integrations/annee.js');
  assert.deepEqual(D.parseVisite('Je suis chez le vendeur de la Yaris, il dit 2300, moi j\'ai proposé 2000'), { action: 'il_dit', montant: 2300, mon_offre: 2000 });
  assert.deepEqual(D.parseVisite('il descend à 2.300 €'), { action: 'il_dit', montant: 2300 }); assert.deepEqual(D.parseVisite('Le vendeur demande 2 450€ !'), { action: 'il_dit', montant: 2450 });
  for (const t of ['Je suis devant la voiture', 'je suis chez le vendeur.']) assert.equal(D.parseVisite(t)?.action, 'sur_place', t);
  for (const t of ['Laquelle je prends entre les voitures que je dois aller voir ?', 'laquelle je prends ?', 'Quelle voiture tu me conseilles ?']) assert.equal(D.parseVisite(t)?.action, 'comparer', t);
  for (const t of ['le client il dit 2300', 'il dit 300 km', 'il demande 45000 da', 'il veut 250 jours', 'Houari il dit 900', 'je suis devant la maison', 'il a dit oui', 'laquelle je prends comme location ?', 'il propose 12 séances', 'je suis devant la voiture du client, il manque quoi ?', '']) assert.equal(D.parseVisite(t), null, t);
  assert.equal(await D.visiteDirect('il dit 2300'), null);   // aucune voiture à voir → le cerveau
  const plan = { resale: 3500, frais: 200, rep: 100, profit: 700, jours: 20, max: 2400 }, car = (id: string, title: string) => ({ id, at: 'x', by: 'kouider', title, etat: 'a_voir', solo: true, frais: [], demande: 2600, km: 98_000, plan });
  mem.set('flip:deals', JSON.stringify([car('y', 'Toyota Yaris 2012')]));
  let r = await D.visiteDirect('Je suis chez le vendeur de la Yaris, il dit 2300, moi j\'ai proposé 2000'); assert.match(r!, /€/); assert.doesNotMatch(r!, /Pour quelle voiture|undefined|NaN/); console.log(r);
  assert.equal(await D.visiteDirect('il demande 2300'), null);   // rien ne dit que c'est une voiture
  assert.match((await D.visiteDirect('je suis devant la voiture'))!, /Yaris/); assert.match((await D.visiteDirect('laquelle je prends ?'))!, /au moins deux/);
  mem.set('flip:deals', JSON.stringify([car('y', 'Toyota Yaris 2012'), car('c', 'Renault Clio 2013')])); r = await D.visiteDirect('le vendeur de la Clio descend à 2500'); assert.match(r!, /€/); assert.doesNotMatch(r!, /Pour quelle voiture/); assert.match((await D.visiteDirect('le vendeur dit 2500'))!, /Pour quelle voiture/); assert.match((await D.visiteDirect('laquelle je prends ?'))!, /Yaris[\s\S]*Clio|Clio[\s\S]*Yaris/);
  const u = 'https://youtu.be/jNQXAC9IVRw?si=abc'; assert.equal(Y.asksVideo(u)?.id, 'jNQXAC9IVRw'); assert.equal(Y.asksVideo(`c'est quoi cette vidéo ${u}`)?.q, 'c\'est quoi cette vidéo'); assert.equal(Y.youtubeId('https://m.youtube.com/watch?app=desktop&v=jNQXAC9IVRw'), 'jNQXAC9IVRw'); assert.equal(Y.youtubeId('https://www.youtube.com/shorts/8xqUwVT_OYg'), '8xqUwVT_OYg');
  for (const t of [`envoie ${u} à Karim`, 'https://www.youtube.com/results?search_query=curl', 'résume cette vidéo']) assert.equal(Y.asksVideo(t), null, t);
  const q = 'Ma machine à laver est en panne, elle est encore sous garantie ?'; assert.match(await A.garantieHint(q), /INTERDIT/);
  await A.achatsTool({ action: 'ajouter', quoi: 'machine à laver Bosch', magasin: 'Krëfel', prix: 499 }); assert.match(await A.garantieHint(q), /Bosch[\s\S]*dates exactes/); assert.match(await A.garantieHint('mon frigo est encore sous garantie ?'), /INTERDIT/);
  for (const t of ['garde ce ticket avec la garantie', 'le client demande une garantie', 'bonjour']) assert.equal(await A.garantieHint(t), '', t);
  const f = { an: 2026, seances: 40, tonnes: 12.4, sportDepuis: '2026-10-22', progres: [{ name: 'Curl', de: 10, a: 14, unit: 'kg' }], sommeil: 6.4, nuits: 50, pas: 9120, poids: { de: 85, a: 80.5, d1: '2026-11-01', d2: '2026-12-20' }, famille: 12, meilleur: null, journalDepuis: null, fik: { locations: 3, profit: 120.4, sansPrix: 1 }, gagne: null, argentDepuis: null }, t = N.anneeText(f);
  assert.match(t, /40 séances, 12 tonnes soulevées \(noté depuis le 22 octobre\)/); assert.match(t, /85 → 80,5 kg/); assert.doesNotMatch(t, /null|NaN|undefined|Ventes/); assert.match(N.anneeText({ ...f, seances: 0, tonnes: 0, progres: [], poids: null, sommeil: null, pas: null, famille: 0, fik: null }), /pas encore assez/);
  assert.equal(await N.jobAnnee(new Date('2026-12-30T17:30:00Z')), false); assert.equal(await N.jobAnnee(new Date('2026-12-31T16:30:00Z')), false); assert.equal(mem.has('annee:dit:2026'), false);
  assert.equal(await N.jobAnnee(new Date('2026-12-31T17:30:00Z')), true); assert.equal(await N.jobAnnee(new Date('2026-12-31T17:45:00Z')), false);
  console.log('✅ direct-visite'); process.exit(0);
}
void main().catch(e => { console.error(e); process.exit(1); });
