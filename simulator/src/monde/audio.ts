// MON MONDE — tout le son : voix enregistrées, vrais cris, petits bruits et musique douce fabriqués par l'appareil.
import { S, baby, idb, nameClip } from './store.ts';
import { allLines } from './words.ts';

const BASE = `${(import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL}monde/`;
let ac: AudioContext | null = null, out: GainNode, voiceBus: GainNode, musicBus: GainNode, ana: AnalyserNode, verb: ConvolverNode;
const LINES = allLines(), LOUD = 0.3;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

export function unlock(): void {
  if (!ac) {
    try { const n = navigator as unknown as { audioSession?: { type: string } }; if (n.audioSession) n.audioSession.type = 'playback'; } catch { /* le son passe même bouton silencieux */ }
    ac = new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 12; lim.connect(ac.destination);   // jamais trop fort pour ses oreilles
    out = ac.createGain(); out.gain.value = 0.85; out.connect(lim);
    voiceBus = ac.createGain(); ana = ac.createAnalyser(); ana.fftSize = 256; voiceBus.connect(ana); voiceBus.connect(out);
    musicBus = ac.createGain(); musicBus.gain.value = LOUD; musicBus.connect(out);
    verb = ac.createConvolver(); const n = ac.sampleRate * 1.4, ir = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; }
    verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.22; verb.connect(vg); vg.connect(out);
    loadFx(); void music(); void preload();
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
  const urls = Object.values(SONGS).map(([k]) => `${BASE}s/${k}.mp3`).concat( Object.entries(LINES).flatMap(([k, [f, d]]) => [f ? `${BASE}v/fr/${k}.mp3` : '', d ? `${BASE}v/dz/${k}.mp3` : '']).filter(Boolean));
  for (let i = 0; i < urls.length; i += 4) { await Promise.all(urls.slice(i, i + 4).map(u => fetch(u).then(r => r.arrayBuffer()).catch(() => null))); await new Promise(r => setTimeout(r, 120)); }
}

let turn = 0; const live = new Set<AudioBufferSourceNode>();
let talkingUntil = 0;
/** Ouverture de la bouche du personnage (0-1), suivie sur la vraie voix. */
const bins = new Uint8Array(128);
export function mouth(): number { if (!ac || !ana || performance.now() > talkingUntil) return 0; ana.getByteFrequencyData(bins); let s = 0; for (let i = 2; i < 40; i++) s += bins[i]!; return Math.min(1, s / 38 / 120); }
export const talking = () => performance.now() < talkingUntil;
export function hush(): void { turn++; live.forEach(s => { try { s.stop(); } catch { /* */ } }); live.clear(); talkingUntil = 0; duck(false); }
function duck(on: boolean) { if (ac) musicBus.gain.setTargetAtTime(on ? LOUD * 0.32 : LOUD, ac.currentTime, on ? 0.05 : 0.5); }

function playBuf(b: AudioBuffer, bus: AudioNode, vol = 1, rate = 1): Promise<void> {
  return new Promise(res => {
    const s = ac!.createBufferSource(), g = ac!.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(bus);
    const done = () => { live.delete(s); res(); }; s.onended = done; if (bus === voiceBus) { live.add(s); talkingUntil = performance.now() + (b.duration / rate) * 1000 + 80; } s.start(); setTimeout(done, (b.duration / rate) * 1000 + 400);
  });
}
const langs = () => (S.lang === 'both' ? ['fr', 'dz'] as const : [S.lang] as const);
/** Parle : les clés à la suite. Une nouvelle phrase coupe la précédente (l'enfant n'attend jamais).
 *  `short` : une seule langue à la fois (alternée), pour les félicitations. */
let alt = 0, saying = '', saidAt = 0;
/** Pour un mot touché : un tout-petit tape dix fois de suite, on laisse le mot se finir au lieu de le couper à chaque doigt. */
export const sayTap = (k: string | string[]): void => { if (baby() && talking() && (saying === JSON.stringify(k) || performance.now() - saidAt < 1100)) return; saying = JSON.stringify(k); saidAt = performance.now(); void say(k); };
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

// ── « Il m'écoute » : le jeu entend qu'il a dit quelque chose. Rien n'est enregistré ni envoyé, on mesure seulement le volume. ──
let mic: { s: MediaStream; n: MediaStreamAudioSourceNode; a: AnalyserNode } | null = null;
export async function micOn(): Promise<boolean> {
  if (!ac || !S.mic) return false; if (mic) return true;
  try { const n = navigator as unknown as { audioSession?: { type: string } }; if (n.audioSession) n.audioSession.type = 'play-and-record'; const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }), a = ac.createAnalyser(), src = ac.createMediaStreamSource(s); a.fftSize = 1024; src.connect(a); mic = { s, n: src, a }; return true; } catch { return false; }
}
export function micOff(): void { if (!mic) return; mic.s.getTracks().forEach(t => t.stop()); mic.n.disconnect(); mic = null; try { const n = navigator as unknown as { audioSession?: { type: string } }; if (n.audioSession) n.audioSession.type = 'playback'; } catch { /* */ } }
/** Écoute jusqu'à `ms` : true dès qu'une voix dépasse nettement le bruit de la pièce. */
export async function listen(ms: number): Promise<boolean> {
  if (!mic) return false; const b = new Float32Array(1024), t0 = performance.now(); let floor = 1, loud = 0;
  while (performance.now() - t0 < ms) { if (!mic) return false; mic.a.getFloatTimeDomainData(b); let e = 0; for (const x of b) e += x * x; e = Math.sqrt(e / b.length); const t = performance.now() - t0; if (t < 260) floor = Math.min(floor, e); else if (e > Math.max(0.02, floor * 3.2)) { if (++loud >= 3) return true; } else loud = Math.max(0, loud - 1); await new Promise(r => setTimeout(r, 45)); }
  return false;
}

// ── Petits bruits ──
export function tone(f: number, o: { t?: number; d?: number; v?: number; type?: OscillatorType; to?: number; bus?: AudioNode } = {}): void {
  if (!ac) return;
  const t = ac.currentTime + (o.t ?? 0), d = o.d ?? 0.25, os = ac.createOscillator(), g = ac.createGain(); os.type = o.type ?? 'sine'; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v ?? 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d); os.connect(g); g.connect(o.bus ?? out); g.connect(verb); os.start(t); os.stop(t + d + 0.05);
}
/** Lame de xylophone : note chaude avec ses harmoniques. */
export function bar(f: number, v = 0.32, t = 0, bus?: AudioNode): void { if (shotFx('x-bar', v * 1.5, f / 523.25, t)) return; tone(f, { d: 0.9, v, t, bus }); tone(f * 4, { d: 0.16, v: v * 0.3, t, bus }); tone(f * 9.2, { d: 0.05, v: v * 0.12, t, bus }); }
/** Effets joués par de vrais instruments (prêts en mémoire) ; false tant qu'ils ne sont pas chargés. */
const FX = ['x-good', 'x-star', 'x-party', 'x-open', 'x-flower', 'x-bar', 'x-boing', 'x-drum'], fxBuf = new Map<string, AudioBuffer>(), PENTA = [0, 2, 4, 7, 9, 12, 9, 7, 4, 2]; let flowerN = 0;
const loadFx = () => { for (const k of FX) void load(`${BASE}s/${k}.mp3`).then(b => { if (b) fxBuf.set(k, b); }); };
function shotFx(k: string, v: number, rate = 1, t = 0): boolean { const b = fxBuf.get(k); if (!ac || !b) return false; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = v; s.connect(g); g.connect(out); s.start(ac.currentTime + t); return true; }
function noise(d: number, freq: number, v: number, q = 1): void { if (!ac) return; const n = Math.floor(ac.sampleRate * d), b = ac.createBuffer(1, n, ac.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = v; s.connect(f); f.connect(g); g.connect(out); s.start(); }
export const sfx = {
  tap: () => tone(520 + Math.random() * 120, { d: 0.09, v: 0.13, to: 760 }),
  pop: () => { tone(300, { d: 0.1, v: 0.26, to: 1300 }); noise(0.05, 2400, 0.25); },
  hop: () => tone(300, { d: 0.2, v: 0.14, to: 620, type: 'triangle' }),
  land: () => noise(0.12, 260, 0.5, 0.8),
  whoosh: () => noise(0.4, 900, 0.32, 0.6),
  no: () => { if (baby()) { sfx.hop(); return; } tone(330, { d: 0.16, v: 0.1, to: 280, type: 'triangle' }); },
  good: () => shotFx('x-good', 0.5) || [523, 659, 784, 1047].forEach((f, i) => bar(f, 0.2, i * 0.075)),
  star: () => shotFx('x-star', 0.4) || [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, { t: i * 0.06, d: 0.35, v: 0.1 })),
  open: () => shotFx('x-open', 0.6) || sfx.star(), boing: () => shotFx('x-boing', 0.45) || sfx.hop(), drum: () => shotFx('x-drum', 0.5),
  flower: () => { const n = PENTA[flowerN++ % PENTA.length]!; if (!shotFx('x-flower', 0.34, 2 ** (n / 12))) tone(1047 * 2 ** (n / 12), { d: 0.4, v: 0.12 }); },
  party: () => { if (shotFx('x-party', 0.6)) return; [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => bar(f, 0.24, i * 0.11)); noise(0.5, 3000, 0.12); },
  munch: () => [0, 170, 340].forEach(m => setTimeout(() => noise(0.09, 1300, 0.5, 0.9), m)),
  crack: () => { noise(0.05, 3600, 0.5); setTimeout(() => noise(0.08, 2200, 0.5), 70); },
  chime: (i = 0) => tone(880 * 2 ** ((i % 8) / 12), { d: 0.7, v: 0.1 }),
  clap: () => { noise(0.05, 1700, 0.7, 0.8); noise(0.09, 900, 0.35, 0.7); },
  chuff: () => noise(0.14, 420, 0.4, 0.7),
};

// ── Musique : 4 morceaux composés pour le jeu, en boucle parfaite, avec fondu de l'un à l'autre ──
export type Mood = 'day' | 'quick' | 'soft' | 'night' | 'off';
const SONGS: Record<Exclude<Mood, 'off'>, [string, number]> = { day: ['m-planete', 35.55556], quick: ['m-vif', 33.10345], soft: ['m-doux', 38.57143], night: ['m-nuit', 58.18182] };   // durée exacte de la boucle (s)
let mood: Mood = 'day', on: { m: Mood; s: AudioBufferSourceNode; g: GainNode } | null = null, asked = 0;
export const setMood = (m: Mood) => { mood = m; void music(); };
/** À rappeler quand le réglage « musique » change. */
export async function music(): Promise<void> {
  if (!ac) return; const me = ++asked, want: Mood = S.music ? mood : 'off'; if (on?.m === want) return;
  const b = want === 'off' ? null : await load(`${BASE}s/${SONGS[want][0]}.mp3`); if (me !== asked || !ac) return;
  const t = ac.currentTime; if (on) { on.g.gain.setTargetAtTime(0, t, 0.35); on.s.stop(t + 2.2); on = null; }
  if (!b || want === 'off') return;
  const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; s.loop = true; s.loopStart = 1; s.loopEnd = Math.min(b.duration, 1 + SONGS[want][1]); g.gain.setValueAtTime(0, t); g.gain.setTargetAtTime(1, t, 0.5); s.connect(g); g.connect(musicBus); s.start(t); on = { m: want, s, g };
}
