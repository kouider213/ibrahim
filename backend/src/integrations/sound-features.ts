// 20/12/2026 — L'OREILLE MÉCANO : mesures d'un son de voiture (16 kHz mono), sans IA. Les mêmes mesures servent à l'entraînement et à l'usage.
export const SR = 16_000, SLICE = 1.5 * SR;
const N = 512, HOP = 160, B = 32;
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
const mel = (f: number) => 2595 * Math.log10(1 + f / 700), hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
const BANK = (() => { const p = Array.from({ length: B + 2 }, (_, i) => hz(mel(80) + (mel(7600) - mel(80)) * i / (B + 1)) * N / SR); return Array.from({ length: B }, (_, b) => Array.from({ length: N / 2 + 1 }, (_, k) => Math.max(0, Math.min((k - p[b]!) / (p[b + 1]! - p[b]!), (p[b + 2]! - k) / (p[b + 2]! - p[b + 1]!))))).map(w => w.flatMap((v, k) => (v > 0 ? [[k, v] as const] : []))); })();
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / N)), SIN = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / N));
function fft(re: Float64Array, im: Float64Array): void {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; } }
  for (let l = 2; l <= N; l <<= 1) for (let i = 0, a = N / l; i < N; i += l) for (let k = 0; k < l / 2; k++) {
    const c = COS[a * k]!, s = SIN[a * k]!, p = i + k, q = p + l / 2, x = re[q]! * c - im[q]! * s, y = re[q]! * s + im[q]! * c;
    re[q] = re[p]! - x; im[q] = im[p]! - y; re[p] = re[p]! + x; im[p] = im[p]! + y;
  }
}
const mean = (l: number[]) => l.reduce((s, x) => s + x, 0) / (l.length || 1), sd = (l: number[], m = mean(l)) => Math.sqrt(mean(l.map(x => (x - m) ** 2)));
export const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / (x.length || 1));
/** Répétition la plus nette d'une enveloppe (2 à 40 coups par seconde) : [force 0-1, coups par seconde]. */
export function beat(env: number[]): [number, number] {
  const m = mean(env), x = env.map(v => v - m), z = x.reduce((s, v) => s + v * v, 0) || 1; let best = 0, at = 0;
  for (let l = 3; l <= Math.min(50, x.length >> 1); l++) { let s = 0; for (let i = l; i < x.length; i++) s += x[i]! * x[i - l]!; s /= z * (x.length - l) / x.length; if (s > best) { best = s; at = l; } }
  return [best, at ? 100 / at : 0];
}
/** 32 bandes × (niveau, variation, pointes, changement) + rythme dans 4 zones + sifflement. Le volume ne compte pas. */
export function features(x: Float32Array): number[] {
  const F: number[][] = [], flat: number[] = [], tone: number[] = [], re = new Float64Array(N), im = new Float64Array(N);
  for (let o = 0; o + N <= x.length; o += HOP) {
    for (let i = 0; i < N; i++) { re[i] = x[o + i]! * hann[i]!; im[i] = 0; } fft(re, im);
    const P = Array.from({ length: N / 2 + 1 }, (_, k) => re[k]! ** 2 + im[k]! ** 2 + 1e-10);
    F.push(BANK.map(w => Math.log(w.reduce((s, [k, v]) => s + v * P[k]!, 1e-10))));
    const hi = P.slice(16, 224), a = mean(hi); flat.push(Math.exp(mean(hi.map(Math.log))) / a); tone.push(Math.log(Math.max(...hi) / a));
  }
  const all = mean(F.map(mean)), col = (b: number) => F.map(f => f[b]! - all), out: number[] = [];
  for (let b = 0; b < B; b++) { const c = col(b), m = mean(c), s = [...c].sort((p, q) => p - q); out.push(m, sd(c, m), s[Math.floor(s.length * 0.95)]! - s[s.length >> 1]!, mean(c.slice(1).map((v, i) => Math.abs(v - c[i]!)))); }
  for (const [a, z] of [[0, 8], [8, 16], [16, 24], [24, 32]] as const) out.push(...beat(F.map(f => mean(f.slice(a, z)))));
  return [...out, mean(flat), sd(flat), mean(tone), sd(tone)];
}
/** Tranches de 1,5 s qui contiennent vraiment du son. */
export function slices(x: Float32Array, hop = SLICE): Float32Array[] {
  const l: Float32Array[] = []; for (let o = 0; o + SLICE * 0.6 <= x.length; o += hop) l.push(x.subarray(o, Math.min(x.length, o + SLICE)));
  const r = l.map(rms), top = Math.max(...r, 1e-9); return l.filter((_, i) => r[i]! > top * 0.12 && r[i]! > 0.0015);
}
