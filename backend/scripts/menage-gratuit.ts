/**
 * Ménage pour rester dans la limite GRATUITE de Supabase (17/12, « oui » de Kouider) : 500 Mo de base, 1 Go de fichiers.
 * 1. Pubs (videos/studio/*.mp4, videos/mktg_*.mp4) de plus de 14 jours : retirées de Supabase SEULEMENT si la copie du VPS
 *    (/root/backups/storage) existe avec la même taille, et si rien d'actif ne les utilise.
 * 2. job_runs : tâches qui tournent sans arrêt → 8 jours gardés (hebdo / mensuelles : jamais touchées).
 * Sans option = montre seulement. --apply = fait. --simulate = calcul sur la dernière sauvegarde, sans la base.
 *   cd backend && npx tsx --env-file ../.env scripts/menage-gratuit.ts [--apply|--simulate]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { supabase } from '../src/integrations/supabase';

const COPY = join(process.env['BACKUP_DIR'] ?? '/root/backups', 'storage', 'videos');
const DAY = 86_400_000, KEEP_VIDEO = 14 * DAY, KEEP_RUNS = 8 * DAY;
const PUB = /^(studio\/[^/]+\.mp4|mktg_[^/]+\.mp4)$/;
// simples historiques : y être cité n'empêche pas de retirer la vidéo
const HISTORY = /^(studio:job:|pub:mg:meta:|tg:sentlog|voice:|cmem:)/;
interface F { path: string; size: number; at: number }

export function pickVideos(files: F[], kv: Array<{ key: string; value: string }>, now = Date.now()): F[] {
  const active = kv.filter(r => !HISTORY.test(r.key)).map(r => r.value).join('\n');
  return files.filter(f => {
    const copy = join(COPY, f.path);
    return PUB.test(f.path) && now - f.at > KEEP_VIDEO && !active.includes(f.path.split('/').pop()!)
      && existsSync(copy) && statSync(copy).size === f.size;
  });
}

async function list(prefix: string): Promise<F[]> {
  const out: F[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from('videos').list(prefix, { limit: 1000, offset });
    if (error) throw new Error(error.message);
    for (const o of data) if (o.id) out.push({ path: prefix ? `${prefix}/${o.name}` : o.name, size: Number(o.metadata?.['size'] ?? -1), at: Date.parse(o.created_at ?? '') || Date.now() });
    if (data.length < 1000) return out;
  }
}
async function allKv(): Promise<Array<{ key: string; value: string }>> {
  const out: Array<{ key: string; value: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('app_kv').select('key, value').order('key').range(from, from + 999);
    if (error) throw new Error(error.message);       // liste incomplète = on ne supprime rien
    out.push(...(data as Array<{ key: string; value: string }>));
    if (data.length < 1000) return out;
  }
}
const mo = (l: F[]) => `${Math.round(l.reduce((s, f) => s + f.size, 0) / 1e6)} Mo`;

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  if (process.argv.includes('--simulate')) {
    const dir = join(COPY, '..', '..', 'db'), last = readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort().pop()!;
    const t = (JSON.parse(gunzipSync(readFileSync(join(dir, last))).toString()) as { tables: Record<string, Array<Record<string, string>>> }).tables;
    const files = ['', 'studio'].flatMap(p => readdirSync(join(COPY, p), { withFileTypes: true }).filter(e => e.isFile())
      .map(e => { const s = statSync(join(COPY, p, e.name)); return { path: p ? `${p}/${e.name}` : e.name, size: s.size, at: s.mtimeMs }; }));
    const out = pickVideos(files, t['app_kv'] as unknown as Array<{ key: string; value: string }>);
    const lim = Date.now() - KEEP_RUNS, by: Record<string, number> = {};
    for (const r of t['job_runs']!) if (Date.parse(r['started_at']!) >= lim) by[r['job']!] = (by[r['job']!] ?? 0) + 1;
    const gone = t['job_runs']!.filter(r => (by[r['job']!] ?? 0) > 50 && Date.parse(r['started_at']!) < lim).length;
    console.log(`[simulation ${last}] vidéos à retirer : ${out.length} (${mo(out)}) sur ${files.length} (${mo(files)}) ; job_runs à vider : ${gone} / ${t['job_runs']!.length}`);
    return;
  }
  const files = [...await list(''), ...await list('studio')];
  const out = pickVideos(files, await allKv());
  console.log(`vidéos : ${out.length} à retirer (${mo(out)}), copies VPS vérifiées`);
  const lim = new Date(Date.now() - KEEP_RUNS).toISOString();
  const busy: Array<[string, number]> = [];
  const { data: jobs, error } = await supabase.from('job_runs').select('job').gte('started_at', new Date(Date.now() - DAY).toISOString()).limit(10_000);
  if (error) throw new Error(error.message);
  for (const job of new Set((jobs as Array<{ job: string }>).map(j => j.job))) {
    const recent = await supabase.from('job_runs').select('*', { count: 'exact', head: true }).eq('job', job).gte('started_at', lim);
    const old = await supabase.from('job_runs').select('*', { count: 'exact', head: true }).eq('job', job).lt('started_at', lim);
    if ((recent.count ?? 0) > 50 && (old.count ?? 0) > 0) busy.push([job, old.count!]);
  }
  console.log(`job_runs : ${busy.reduce((s, b) => s + b[1], 0)} vieilles lignes (${busy.length} tâches)`);
  if (!apply) { console.log('rien supprimé (ajoute --apply)'); return; }
  for (let i = 0; i < out.length; i += 50) {
    const { error: e } = await supabase.storage.from('videos').remove(out.slice(i, i + 50).map(f => f.path));
    if (e) throw new Error(e.message);
  }
  for (const [job] of busy) {
    const { error: e } = await supabase.from('job_runs').delete().eq('job', job).lt('started_at', lim);
    if (e) console.warn(job, e.message);
  }
  console.log('✅ ménage fait');
}
main().then(() => process.exit(0), e => { console.error('ÉCHEC :', e instanceof Error ? e.message : e); process.exit(1); });
