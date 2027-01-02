// programme-lot.ts <lot.json> : comme programme-pub.ts mais pour plusieurs pubs ([{vid,leg,at,title}]) : envois en parallèle, calendrier écrit une seule fois. Accord de Kouider obligatoire.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { kvSet } from '../src/integrations/app-store.js';
import { supabase } from '../src/integrations/supabase.js';
import { registerJob } from '../src/marketing/video-studio.js';
import { editSlots, pubSlots, sameVideoAs, syncPubAgenda } from '../src/marketing/tiktok-pub.js';
const day = (x: string) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
async function main() {
  const lot = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Array<{ vid: string; leg: string; at: string; title: string; said?: string }>).map(x => ({ ...x, id: randomUUID().slice(0, 8), url: '' }));
  const avant = await pubSlots(); if (!avant.length) throw new Error('calendrier illisible');
  writeFileSync(`/root/dzaryx/pubmg/film/avant/calendrier-${Date.now()}.json`, JSON.stringify(avant));
  const pris = new Set(avant.filter(s => s.mode === 'publish').map(s => day(s.at)));
  for (const x of lot) { if (pris.has(day(x.at))) throw new Error(`jour déjà pris : ${x.at}`); pris.add(day(x.at)); }
  const now = new Date().toISOString();
  await Promise.all(lot.map(async x => {
    const buf = readFileSync(x.vid), path = `rushes/${now.slice(0, 10)}/${x.id}-film.mp4`;
    const up = await supabase.storage.from('videos').upload(path, buf, { contentType: 'video/mp4' }); if (up.error) throw up.error;
    x.url = supabase.storage.from('videos').getPublicUrl(path).data.publicUrl;
    const h = await fetch(x.url, { method: 'HEAD' }); if (!h.ok || Number(h.headers.get('content-length')) !== buf.length) throw new Error(`vidéo en ligne incorrecte ${x.title}`);
  }));
  const ok: typeof lot = [];
  for (const x of lot) {
    const dup = await sameVideoAs({ id: x.id, url: x.url }, 'both'); if (dup) { console.log('DOUBLON', x.title, '=', dup.kind, dup.title, dup.at); continue; }
    await registerJob({ id: x.id, planId: 'pub', title: x.title, model: 'gratuit', status: 'done', step: 'Ta pub ✅', progress: 100, estimateUsd: 0, costUsd: 0, shotsDone: 0, shotsTotal: 0, createdAt: now, updatedAt: now, actor: 'kouider', url: x.url, caption: readFileSync(x.leg, 'utf8').trim() } as never);
    if (x.said) await kvSet(`pub:said:${x.id}`, x.said, 200 * 86_400);   // texte de la vidéo : relu si les conditions changent
    ok.push(x);
  }
  await editSlots(l => { const p = new Set(l.filter(s => s.mode === 'publish').map(s => day(s.at))); return [...l, ...ok.filter(x => !p.has(day(x.at))).map(x => ({ jobId: x.id, at: new Date(x.at).toISOString(), mode: 'publish' as const, title: x.title }))]; });
  console.log('agenda :', await syncPubAgenda()); console.log('programmées', ok.length, '/', lot.length); process.exit(0);
}
main().catch(e => { console.error('ÉCHEC', e.message ?? e); process.exit(1); });
