// MON MONDE — tout le son : voix enregistrées, vrais cris, petits bruits et musique douce fabriqués par l'appareil.
import { S, idb, nameClip } from './store.ts';
import { allLines } from './words.ts';

const BASE = `${(import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL}monde/`;
let ac: AudioContext | null = null, out: GainNode, voiceBus: GainNode, musicBus: GainNode, ana: AnalyserNode, verb: ConvolverNode;
const LINES = allLines();
const buffers = new Map<string, Promise<AudioBuffer | null>>();

export function unlock(): void {
  if (!ac) {
    try { const n = navigator as unknown as { audioSession?: { type: string } }; if (n.audioSession) n.audioSession.type = 'playback'; } catch { /* le son passe même bouton silencieux */ }
    ac = new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 12; lim.connect(ac.destination);   // jamais trop fort pour ses oreilles
    out = ac.createGain(); out.gain.value = 0.85; out.connect(lim);
    voiceBus = ac.createGain(); ana = ac.createAnalyser(); ana.fftSize = 256; voiceBus.connect(ana); voiceBus.connect(out);
    musicBus = ac.createGain(); musicBus.gain.value = 0.16; musicBus.connect(out);
    verb = ac.createConvolver(); const n = ac.sampleRate * 1.4, ir = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; }
    verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.22; verb.connect(vg); vg.connect(out);
    void music(); void preload();
  }
  if (ac.state !== 'running') void ac.resume();
}
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) void ac.suspend(); else void ac.resume(); });

async function decode(b: ArrayBuffer): Promise<AudioBuffer | null> { try { return await ac!.decodeAudioData(b); } catch { return null; } }
function load(url: string): Promise<AudioBuffer | null> {
  let p = buffers.get(url);
  if (!p) { p = fetch(url).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => (b ? decode(b) : null)).catch(() => null); buffers.set(url, p); void p.then(b => { if (!b) buffers.delete(url); }); }
  return p;
}
/** Une fois le jeu lancé : on rapatrie toutes les voix en arrière-plan pour qu'il marche sans internet. */
async function preload(): Promise<void> {
  await new Promise(r => setTimeout(r, 6000));
  const urls = Object.entries(LINES).flatMap(([k, [f, d]]) => [f ? `${BASE}v/fr/${k}.mp3` : '', d ? `${BASE}v/dz/${k}.mp3` : '']).filter(Boolean);
  for (let i = 0; i < urls.length; i += 4) { await Promise.all(urls.slice(i, i + 4).map(u => fetch(u).then(r => r.arrayBuffer()).catch(() => null))); await new Promise(r => setTimeout(r, 120)); }
}

let turn = 0; const live = new Set<AudioBufferSourceNode>();
let talkingUntil = 0;
/** Ouverture de la bouche du personnage (0-1), suivie sur la vraie voix. */
const bins = new Uint8Array(128);
export function mouth(): number { if (!ac || !ana || performance.now() > talkingUntil) return 0; ana.getByteFrequencyData(bins); let s = 0; for (let i = 2; i < 40; i++) s += bins[i]!; return Math.min(1, s / 38 / 120); }
export const talking = () => performance.now() < talkingUntil;
export function hush(): void { turn++; live.forEach(s => { try { s.stop(); } catch { /* */ } }); live.clear(); talkingUntil = 0; duck(false); }
function duck(on: boolean) { if (ac) musicBus.gain.setTargetAtTime(on ? 0.05 : 0.16, ac.currentTime, on ? 0.05 : 0.5); }

function playBuf(b: AudioBuffer, bus: AudioNode, vol = 1, rate = 1): Promise<void> {
  return new Promise(res => {
    const s = ac!.createBufferSource(), g = ac!.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(bus);
    const done = () => { live.delete(s); res(); }; s.onended = done; if (bus === voiceBus) { live.add(s); talkingUntil = performance.now() + (b.duration / rate) * 1000 + 80; } s.start(); setTimeout(done, (b.duration / rate) * 1000 + 400);
  });
}
const langs = () => (S.lang === 'both' ? ['fr', 'dz'] as const : [S.lang] as const);
/** Parle : les clés à la suite. Une nouvelle phrase coupe la précédente (l'enfant n'attend jamais).
 *  `short` : une seule langue à la fois (alternée), pour les félicitations. */
let alt = 0;
export async function say(keys: string | string[], o: { short?: boolean } = {}): Promise<void> {
  if (!ac) return;
  hush(); const me = turn, list = Array.isArray(keys) ? keys : [keys];
  let ls: readonly ('fr' | 'dz')[] = langs(); if (o.short && ls.length > 1) ls = [ls[alt++ % 2]!];
  // une lettre latine n'existe qu'en français, une lettre arabe qu'en arabe : on prend la langue qui existe
  const runs = ls.map(l => list.map(k => { const t = LINES[k]; const lang = t && !t[l === 'fr' ? 0 : 1] ? (l === 'fr' ? 'dz' : 'fr') : l; return { k, lang }; }));
  if (runs.length > 1 && JSON.stringify(runs[0]) === JSON.stringify(runs[1])) runs.pop();
  duck(true);
  for (const run of runs) {
    const bufs = await Promise.all(run.map(async ({ k, lang }) => {
      const own = await idb.get(`voice:${lang}:${k}`);   // voix de papa ou maman, si elle existe
      return own ? decode(await own.arrayBuffer()) : load(`${BASE}v/${lang}/${k}.mp3`);
    }));
    if (me !== turn) return;
    for (const b of bufs) { if (b) await playBuf(b, voiceBus); if (me !== turn) return; }
    await new Promise(r => setTimeout(r, 160)); if (me !== turn) return;
  }
  duck(false);
}
/** Son prénom dit en vrai. Renvoie false s'il n'est pas disponible. */
export async function sayName(k: 'hi' | 'bravo' | 'night'): Promise<boolean> {
  if (!ac || S.lang === 'dz') return false;
  const c = await nameClip(k); if (!c) return false;
  const b = await decode(await c.arrayBuffer()); if (!b) return false;
  hush(); const me = turn; duck(true); await playBuf(b, voiceBus); if (me === turn) duck(false); return true;
}
export function warm(keys: string[]): void { if (ac) for (const k of keys) for (const l of langs()) if (LINES[k]?.[l === 'fr' ? 0 : 1]) void load(`${BASE}v/${l}/${k}.mp3`); }
export async function cry(id?: string, vol = 0.8): Promise<void> { if (!ac || !id) return; const b = await load(`${BASE}s/${id}.mp3`); if (b) await playBuf(b, out, vol); }

// ── Petits bruits ──
export function tone(f: number, o: { t?: number; d?: number; v?: number; type?: OscillatorType; to?: number; bus?: AudioNode } = {}): void {
  if (!ac) return;
  const t = ac.currentTime + (o.t ?? 0), d = o.d ?? 0.25, os = ac.createOscillator(), g = ac.createGain(); os.type = o.type ?? 'sine'; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v ?? 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d); os.connect(g); g.connect(o.bus ?? out); g.connect(verb); os.start(t); os.stop(t + d + 0.05);
}
/** Lame de xylophone : note chaude avec ses harmoniques. */
export function bar(f: number, v = 0.32, t = 0, bus?: AudioNode): void { tone(f, { d: 0.9, v, t, bus }); tone(f * 4, { d: 0.16, v: v * 0.3, t, bus }); tone(f * 9.2, { d: 0.05, v: v * 0.12, t, bus }); }
function noise(d: number, freq: number, v: number, q = 1): void { if (!ac) return; const n = Math.floor(ac.sampleRate * d), b = ac.createBuffer(1, n, ac.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = v; s.connect(f); f.connect(g); g.connect(out); s.start(); }
export const sfx = {
  tap: () => tone(520 + Math.random() * 120, { d: 0.09, v: 0.13, to: 760 }),
  pop: () => { tone(300, { d: 0.1, v: 0.26, to: 1300 }); noise(0.05, 2400, 0.25); },
  hop: () => tone(300, { d: 0.2, v: 0.14, to: 620, type: 'triangle' }),
  land: () => noise(0.12, 260, 0.5, 0.8),
  whoosh: () => noise(0.4, 900, 0.32, 0.6),
  no: () => { tone(330, { d: 0.16, v: 0.1, to: 280, type: 'triangle' }); },
  good: () => [523, 659, 784, 1047].forEach((f, i) => bar(f, 0.2, i * 0.075)),
  star: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, { t: i * 0.06, d: 0.35, v: 0.1 })),
  party: () => { [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => bar(f, 0.24, i * 0.11)); noise(0.5, 3000, 0.12); },
  munch: () => [0, 170, 340].forEach(m => setTimeout(() => noise(0.09, 1300, 0.5, 0.9), m)),
  crack: () => { noise(0.05, 3600, 0.5); setTimeout(() => noise(0.08, 2200, 0.5), 70); },
  chime: (i = 0) => tone(880 * 2 ** ((i % 8) / 12), { d: 0.7, v: 0.1 }),
  chuff: () => noise(0.14, 420, 0.4, 0.7),
};

// ── Musique : une petite boîte à musique qui improvise, jamais deux fois pareille ──
let mood: 'day' | 'night' | 'off' = 'day';
export const setMood = (m: typeof mood) => { mood = m; };
async function music(): Promise<void> {
  const roots = [[0, 4, 7], [9, 0, 4], [5, 9, 0], [7, 11, 2]], scale = [0, 2, 4, 7, 9]; let next = ac!.currentTime + 0.4, step = 0;
  const hz = (n: number) => 261.63 * 2 ** (n / 12);
  setInterval(() => {
    if (!ac || ac.state !== 'running') return;
    if (next < ac.currentTime) next = ac.currentTime + 0.1;
    while (next < ac.currentTime + 0.5) {
      const beat = mood === 'night' ? 0.62 : 0.3, ch = roots[Math.floor(step / 8) % 4]!, t = next - ac.currentTime;
      if (S.music && mood !== 'off') {
        if (step % 8 === 0) { tone(hz(ch[0]! - 12), { t, d: beat * 6, v: 0.5, bus: musicBus }); }
        if (step % 4 === 2 && mood === 'day') ch.forEach(n => tone(hz(n), { t, d: 0.25, v: 0.16, type: 'triangle', bus: musicBus }));
        if (Math.random() < (step % 2 ? 0.28 : 0.62)) bar(hz(step % 8 === 0 ? ch[1]! + 12 : scale[Math.floor(Math.random() * 5)]! + 12), mood === 'night' ? 0.32 : 0.42, t, musicBus);
      }
      next += beat; step++;
    }
  }, 180);
}
