// programme-pub.ts <video.mp4> <légende.txt> <date ISO> "<titre>" : enregistre une pub finie et la programme sur TikTok (accord de Kouider obligatoire). Refuse un jour déjà pris ou un doublon.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { supabase } from '../src/integrations/supabase.js';
import { registerJob } from '../src/marketing/video-studio.js';
import { editSlots, pubSlots, sameVideoAs } from '../src/marketing/tiktok-pub.js';
async function main() {
  const [vid, leg, at, title] = process.argv.slice(2) as [string, string, string, string];
  const day = (x: string) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const busy = (await pubSlots()).find(s => s.mode === 'publish' && day(s.at) === day(at)); if (busy) throw new Error(`jour déjà pris : ${busy.title}`);
  const id = randomUUID().slice(0, 8), now = new Date().toISOString(), buf = readFileSync(vid), path = `rushes/${now.slice(0, 10)}/${id}-film.mp4`;
  const up = await supabase.storage.from('videos').upload(path, buf, { contentType: 'video/mp4' }); if (up.error) throw up.error;
  const url = supabase.storage.from('videos').getPublicUrl(path).data.publicUrl;
  const h = await fetch(url, { method: 'HEAD' }); if (!h.ok || Number(h.headers.get('content-length')) !== buf.length) throw new Error('vidéo en ligne incorrecte');
  const dup = await sameVideoAs({ id, url }, 'both'); if (dup) throw new Error(`même vidéo que « ${dup.title} »`);
  await registerJob({ id, planId: 'pub', title, model: 'gratuit', status: 'done', step: 'Ta pub ✅', progress: 100, estimateUsd: 0, costUsd: 0, shotsDone: 0, shotsTotal: 0, createdAt: now, updatedAt: now, actor: 'kouider', url, caption: readFileSync(leg, 'utf8').trim() } as never);
  await editSlots(l => [...l, { jobId: id, at: new Date(at).toISOString(), mode: 'publish', title }]);
  await new Promise(r => setTimeout(r, 6000));   // agenda
  console.log((await pubSlots()).filter(s => Date.parse(s.at) > Date.now()).sort((a, b) => a.at.localeCompare(b.at)).map(s => `${s.at.slice(0, 16)} ${s.jobId} ${s.title}`).join('\n')); process.exit(0);
}
main().catch(e => { console.error('ÉCHEC', e.message ?? e); process.exit(1); });
