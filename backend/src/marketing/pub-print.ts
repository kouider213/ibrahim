// 01/12 Kouider : « il doit voir quelles pubs ont été partagées pour pas repartager les mêmes vidéos ».
// Empreinte visuelle d'une vidéo : 1 image par seconde réduite à 9×8 en gris → dHash 64 bits. Résiste à la recompression
// Telegram (464×848), au changement de musique et de légende : on compare ce qu'on VOIT, pas le fichier.
import { spawn } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
import { kvGet, kvSet } from '../integrations/app-store.js';

export interface PubPrint { n: number; h: string[] }    // n = secondes lues, h = dHash hex par seconde (images unies retirées)
const KEY = 'pub:prints';

async function ffmpegBin(): Promise<string> {
  const sys = await new Promise<boolean>(res => { const p = spawn('ffmpeg', ['-version']); p.on('error', () => res(false)); p.on('close', c => res(c === 0)); });
  return sys ? 'ffmpeg' : String(ffmpegStatic ?? 'ffmpeg');
}

export async function videoPrint(url: string): Promise<PubPrint | null> {
  const bin = await ffmpegBin();
  const buf = await new Promise<Buffer | null>(res => {
    const p = spawn(bin, ['-v', 'error', '-t', '90', '-i', url, '-vf', 'fps=1,scale=9:8:flags=area,format=gray', '-f', 'rawvideo', 'pipe:1']);
    const chunks: Buffer[] = [];
    const kill = setTimeout(() => p.kill('SIGKILL'), 90_000);
    p.stdout.on('data', (c: Buffer) => chunks.push(c));
    p.on('error', () => { clearTimeout(kill); res(null); });
    p.on('close', () => { clearTimeout(kill); res(chunks.length ? Buffer.concat(chunks) : null); });
  });
  if (!buf || buf.length < 72) return null;
  const n = Math.floor(buf.length / 72), h: string[] = [];
  for (let f = 0; f < n; f++) {
    const px = buf.subarray(f * 72, f * 72 + 72);
    const mn = Math.min(...px), mx = Math.max(...px);
    if (mx - mn < 12) continue;                       // image noire / unie : ne dit rien
    let bits = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1n : 0n);
    h.push(bits.toString(16).padStart(16, '0'));
  }
  return h.length >= 3 ? { n, h } : null;
}

const ham = (a: string, b: string) => { let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`), c = 0; while (x) { c += Number(x & 1n); x >>= 1n; } return c; };

/** 0-1 : part des images de la plus courte qu'on retrouve dans l'autre AU MÊME MOMENT (décalage de 2 s toléré).
 *  27/12 : sans l'ordre, deux pubs qui partagent des plans passaient pour la même (73 %) et la 2e n'aurait jamais été publiée.
 *  Mesuré sur 16 vidéos reçues : même vidéo ≥ 0,72 ; vidéos différentes ≤ 0,56. */
export const SAME_VIDEO = 0.64;
export function printSimilarity(a: PubPrint, b: PubPrint): number {
  if (Math.min(a.n, b.n) / Math.max(a.n, b.n) < 0.6) return 0;     // durées trop différentes
  const [s, l] = a.h.length <= b.h.length ? [a.h, b.h] : [b.h, a.h];
  let best = 0;
  for (let o = -2; o <= 2; o++) best = Math.max(best, s.filter((x, i) => l[i + o] && ham(x, l[i + o]!) <= 10).length);
  return best / s.length;
}

export async function storedPrints(): Promise<Record<string, PubPrint>> {
  try { return JSON.parse((await kvGet(KEY)) ?? '{}') as Record<string, PubPrint>; } catch { return {}; }
}
export async function savePrint(jobId: string, p: PubPrint): Promise<void> {
  const all = await storedPrints();
  all[jobId] = p;
  const keep = Object.entries(all).slice(-80);
  await kvSet(KEY, JSON.stringify(Object.fromEntries(keep)), 365 * 86_400);
}

/** Empreinte d'une pub connue (calculée une fois, puis gardée). */
export async function printOfJob(jobId: string, url?: string): Promise<PubPrint | null> {
  const have = (await storedPrints())[jobId];
  if (have) return have;
  if (!url) return null;
  const p = await videoPrint(url).catch(() => null);
  if (p) await savePrint(jobId, p);
  return p;
}

/** Hauteur de la vidéo (px) — 01/12 : ses 2 pubs Telegram arrivées en 464×848 (Telegram compresse les « vidéos », pas les « fichiers »). */
export async function videoHeight(url: string): Promise<number> {
  const bin = (await ffmpegBin()) === 'ffmpeg' ? 'ffprobe' : String(ffmpegStatic ?? 'ffmpeg').replace(/ffmpeg$/, 'ffprobe');
  return new Promise<number>(res => {
    const p = spawn(bin, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', url]);
    let out = '';
    const kill = setTimeout(() => p.kill('SIGKILL'), 30_000);
    p.stdout.on('data', (c: Buffer) => { out += c.toString(); });
    p.on('error', () => { clearTimeout(kill); res(0); });
    p.on('close', () => { clearTimeout(kill); const [w, h] = out.trim().split(',').map(Number); res(Math.max(w || 0, h || 0)); });
  });
}
