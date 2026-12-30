// remplace-pub.ts <id> <video.mp4> <legende.txt> : met une nouvelle vidéo à la place d'une pub programmée (même date). Ancienne fiche gardée dans pubmg/film/avant/.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { supabase } from '../src/integrations/supabase.js';
import { videoPrint, savePrint } from '../src/marketing/pub-print.js';
async function main() {
  const [id, vid, leg] = process.argv.slice(2) as [string, string, string];
  const key = `studio:job:${id}`, { data, error } = await supabase.from('app_kv').select('value').eq('key', key).single();
  if (error) throw error;
  const job = JSON.parse(data.value), dir = '/root/dzaryx/pubmg/film/avant'; mkdirSync(dir, { recursive: true });
  if (!existsSync(`${dir}/${id}.json`)) writeFileSync(`${dir}/${id}.json`, data.value);
  const path = `rushes/${new Date().toISOString().slice(0, 10)}/${id}-film.mp4`, buf = readFileSync(vid);
  const up = await supabase.storage.from('videos').upload(path, buf, { contentType: 'video/mp4', upsert: true }); if (up.error) throw up.error;
  const url = supabase.storage.from('videos').getPublicUrl(path).data.publicUrl;
  const h = await fetch(url, { method: 'HEAD' }); if (!h.ok || Number(h.headers.get('content-length')) !== buf.length) throw new Error(`vidéo en ligne incorrecte ${h.status}`);
  const p = await videoPrint(url); if (!p) throw new Error('empreinte illisible');
  const w = await supabase.from('app_kv').update({ value: JSON.stringify({ ...job, url, caption: readFileSync(leg, 'utf8').trim(), updatedAt: new Date().toISOString() }) }).eq('key', key); if (w.error) throw w.error;
  await savePrint(id, p);
  const { data: c } = await supabase.from('app_kv').select('value').eq('key', key).single(); const j = JSON.parse(c!.value);
  const { data: s } = await supabase.from('app_kv').select('value').eq('key', 'pub:tiktok:slots').single();
  console.log('EN PLACE', j.title, j.url, JSON.stringify(JSON.parse(s!.value).filter((x: any) => x.jobId === id)), '\n' + j.caption); process.exit(0);
}
main().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
