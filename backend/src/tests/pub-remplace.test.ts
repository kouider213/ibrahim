/** 02/01/2027 — une pub du calendrier devenue fausse est refaite et garde SA date. Tout en mémoire : aucune vraie donnée, aucun envoi. */
import assert from 'node:assert';
for (const k of Object.keys(process.env)) if (/KEY|TOKEN|SECRET|GOOGLE|TELEGRAM|GMAIL|ZOHO|TIKTOK|RAILWAY|SESSION|PASS|_URL$/i.test(k)) process.env[k] = /_URL$/i.test(k) ? 'http://127.0.0.1:9' : 'x'.repeat(40);
process.env['SUPABASE_URL'] = 'http://127.0.0.1:9'; process.env['REDIS_URL'] = '';
globalThis.fetch = (() => Promise.reject(new Error('réseau coupé pour le test'))) as typeof fetch;
const kv = new Map<string, string>();
let content: Record<string, unknown> = { rules: { min_age: 35, passport: true, cars: {}, cond: { deposit: 200 } } };
const from = (table: string) => {
  let key = '', keys: string[] | null = null;
  const row = (k: string) => kv.has(k) ? { key: k, value: kv.get(k)!, expires_at: null } : null;
  const one = () => table === 'site_settings' ? { content } : table === 'app_kv' ? row(key) : null;
  const q: Record<string, unknown> = new Proxy({}, { get: (_t, p) => {
    if (p === 'then') return (ok: (v: unknown) => void) => ok({ data: table === 'app_kv' && keys ? keys.map(row).filter(Boolean) : [], error: null });
    if (p === 'maybeSingle' || p === 'single') return () => Promise.resolve({ data: one(), error: null });
    if (p === 'eq') return (c: string, v: string) => { if (c === 'key') key = v; return q; };
    if (p === 'in') return (_c: string, v: string[]) => { keys = v; return q; };
    if (p === 'upsert') return (r: { key: string; value: string } | Array<{ key: string; value: string }>) => { for (const x of [r].flat()) if (table === 'app_kv') kv.set(x.key, x.value); return q; };
    return () => q;
  } });
  return q;
};
void (async () => {
  const { supabase } = await import('../integrations/supabase.js'); (supabase as unknown as { from: unknown }).from = from;
  const S = await import('../integrations/app-store.js'), T = await import('../marketing/tiktok-pub.js'), F = await import('../marketing/pub-film.js'), V = await import('../marketing/video-studio.js'), M = await import('../marketing/pub-mg.js');
  const day = (n: number) => new Date(Math.floor(Date.now() / 1000) * 1000 + n * 86_400_000).toISOString(), now = new Date().toISOString();
  const job = (id: string, title: string, caption: string) => V.registerJob({ id, planId: 'pub', title, caption, model: 'gratuit', status: 'done', step: '', progress: 100, estimateUsd: 0, costUsd: 0, shotsDone: 0, shotsTotal: 0, createdAt: now, updatedAt: now, actor: 'kouider', url: `https://x.test/studio/pub-${id}.mp4` } as Parameters<typeof V.registerJob>[0]);
  await job('vieille1', 'Zéro caution', 'Location à Oran'); await job('bonne001', 'La corniche', 'La mer'); await job('neuve001', 'Tu rentres quand ?', 'Oran');
  await S.kvSet('pub:said:vieille1', 'Range ta carte. Zéro caution.'); await S.kvSet('pub:said:bonne001', 'La mer juste en dessous.');
  const at = day(5), at2 = day(6);
  await T.editSlots(() => [{ jobId: 'vieille1', at, mode: 'publish', title: 'Zéro caution' }, { jobId: 'bonne001', at: at2, mode: 'publish', title: 'La corniche' }]);
  // 1. Le bouton trouve la bonne pub, et elle reste en file si le serveur vidéo ne répond pas
  const r = await F.remakeBad(); assert.match(r, /« Zéro caution »/); assert.doesNotMatch(r, /corniche/);
  const q = JSON.parse(kv.get('pub:refaire')!) as Array<{ id: string; why: string[] }>; assert.equal(q.length, 1); assert.equal(q[0]!.id, 'vieille1'); assert.match(q[0]!.why.join(), /caution/);
  // 2. La nouvelle arrive : elle est proposée à la date de l'ancienne, rien ne bouge avant son oui
  await F.setReplace('neuve001', { id: 'vieille1', title: 'Zéro caution', at }); await S.kvSet('pub:mg:meta:neuve001', JSON.stringify({ format: 'film', script: { scenes: [{ say: 'Tu rentres quand ?' }] } }));
  await M.pubMgDone({ id: 'neuve001', ok: true, url: 'https://x.test/studio/pub-neuve001.mp4' });
  assert.match([...kv.values()].join('\n'), /refaite pour remplacer « Zéro caution »/);
  assert.deepEqual((await T.pubSlots()).map(s => s.jobId).sort(), ['bonne001', 'vieille1']);
  assert.equal((await V.getStudioJob('neuve001'))!.caption, 'Oran', 'la légende du film n\'est pas réécrite');
  // 3. Il dit oui : même date, l'ancienne part, l'autre pub ne bouge pas
  assert.match(await V.videoStudioTool({ action: 'publish_tiktok', job_id: 'neuve001', at }), /C'est validé/);
  assert.deepEqual((await T.pubSlots()).map(s => `${s.jobId} ${s.at}`).sort(), [`bonne001 ${at2}`, `neuve001 ${at}`]);
  assert.equal(await F.replaceOf('neuve001'), null);
  // 4. Sa version avec SA musique garde aussi la date
  await T.editSlots(() => [{ jobId: 'vieille1', at, mode: 'publish', title: 'Zéro caution' }, { jobId: 'bonne001', at: at2, mode: 'publish', title: 'La corniche' }]);
  await S.kvSet('pub:await_mine', 'job:neuve001');
  await M.importMyPub('https://x.test/studio/ma-pub.mp4', '', '', '', { id: 'j99', title: 'Tu rentres quand ?', caption: 'Oran', at: day(-1), said: 'Tu rentres quand ?' });
  const l = await T.pubSlots(); assert.equal(l.length, 2); assert.ok(l.some(s => s.at === at && !['vieille1', 'neuve001', 'bonne001'].includes(s.jobId)), JSON.stringify(l));
  // 5. Une pub à nous revenue avec sa musique : son jour prévu, sa légende, son texte ; jour déjà pris = un autre jour
  const at3 = day(20); await S.kvSet('pub:await_mine', '');
  await M.importMyPub('https://x.test/studio/b.mp4', '', '', '', { id: 'j20', title: 'Ferme les yeux', caption: 'Tu es déjà à Oran 🌅', at: at3, said: 'Zéro caution · Dès 35 ans' });
  const s5 = (await T.pubSlots()).find(s => s.title === 'Ferme les yeux')!; assert.equal(s5.at, at3);
  assert.equal(kv.get(`pub:said:${s5.jobId}`), 'Zéro caution · Dès 35 ans'); assert.equal((await V.getStudioJob(s5.jobId))!.caption, 'Tu es déjà à Oran 🌅');
  await M.importMyPub('https://x.test/studio/c.mp4', '', '', '', { id: 'j21', title: 'Surprendre ta mère', caption: 'Chut', at: at3 });
  const s6 = (await T.pubSlots()); assert.equal(s6.find(s => s.title === 'Ferme les yeux')!.at, at3, 'celle déjà placée ne bouge pas'); assert.notEqual(s6.find(s => s.title === 'Surprendre ta mère')!.at.slice(0, 10), at3.slice(0, 10));
  // 6. Site modifié sans passer par Dzaryx : les pages gardées sont relues
  const N = await import('../marketing/nouveautes.js'); await N.followSite(); await S.kvSet('services:page:packs', 'vieux texte'); await S.kvSet('nightguard:site', 'vieux');
  assert.equal(await N.followSite(), false); assert.equal(kv.get('services:page:packs'), 'vieux texte');
  content = { ...content, x: 1 }; assert.equal(await N.followSite(), true); assert.equal(kv.get('services:page:packs'), ''); assert.equal(kv.get('nightguard:site'), '');
  await S.kvSet('services:page:packs', 'page encore ancienne'); assert.equal(await N.followSite(), false); assert.equal(kv.get('services:page:packs'), '', 'relu une 2e fois');
  await S.kvSet('services:page:packs', 'page à jour'); await N.followSite(); assert.equal(kv.get('services:page:packs'), 'page à jour');
  console.log('✅ pub-remplace OK'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
