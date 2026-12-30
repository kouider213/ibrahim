// attend-pub.ts <id> <légende.txt> <date ISO> : Kouider renvoie la pub <id> avec SA musique → Dzaryx la met à la place ; on vérifie, et on garde notre légende et la date prévue.
import { readFileSync } from 'node:fs';
import { supabase } from '../src/integrations/supabase.js';
const get = async (k: string) => { const { data, error } = await supabase.from('app_kv').select('value').eq('key', k).maybeSingle(); if (error) throw error; return data?.value ? JSON.parse(data.value) : null; };
async function main() {
  const [id, leg, at] = process.argv.slice(2) as [string, string, string], end = Date.parse(at) + 5 * 60_000, t0 = Date.now();
  while (Date.now() < end) {
    const l = await get('pub:tiktok:slots').catch(() => null) as any[] | null;
    if (l && !l.some(s => s.jobId === id)) {
      const mine = ((await get('pub:mine').catch(() => null)) ?? []) as any[]; const m = mine.find(x => Date.parse(x.at) > t0 - 60_000);
      const s = m && l.find(x => x.jobId === m.id);
      if (s) {
        const k = `studio:job:${m.id}`, j = await get(k);
        const r = await supabase.from('app_kv').update({ value: JSON.stringify({ ...j, caption: readFileSync(leg, 'utf8').trim() }) }).eq('key', k); if (r.error) throw r.error;
        console.log('REÇUE', m.id, j.title, j.url, 'créneau', s.at, s.at.slice(0, 16) === at.slice(0, 16) ? 'OK' : 'DATE DIFFÉRENTE'); process.exit(0);
      }
    }
    await new Promise(r => setTimeout(r, 20_000));
  }
  console.log('PAS REÇUE'); process.exit(0);
}
main().catch(e => { console.error('ÉCHEC', e.message); process.exit(1); });
