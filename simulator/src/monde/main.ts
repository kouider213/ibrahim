// MON MONDE — le chef d'orchestre : accueil → jeu → cadeau → planète, et le dodo quand le temps est fini.
import { dbg, start, wait, speed, Gone, dispose, confetti, toys, onAny } from './engine.ts';
import { Stage } from './stage.ts';
import { Planet } from './planet.ts';
import { GAMES } from './games.ts';
import { S, save, pull, loadPhotos, game, round, today, tired, TEST, logSession, day } from './store.ts';
import { unlock, say, sfx, setMood, hush } from './audio.ts';
import { openParents } from './parents.ts';
import { PLACES } from './words.ts';
void dispose; void toys;

const $ = (id: string) => document.getElementById(id)!, q = new URLSearchParams(location.search);
const home = $('home'), lock = $('lock'), dots = $('dots'), veil = $('veil'), startEl = $('start');
let planet: Planet | null = null, st: Stage | null = null, playing = false, began = 0, wins = 0, cur = '';
const veilOn = (on: boolean) => { veil.classList.toggle('on', on); return new Promise(r => setTimeout(r, on ? 260 : 60)); };
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.6l2.8 5.9 6.4.9-4.6 4.5 1.1 6.4L12 17.2l-5.7 3.1 1.1-6.4L2.8 9.4l6.4-.9z" stroke-linejoin="round"/></svg>';
const setDots = (n: number, of: number) => { dots.innerHTML = Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}">${STAR}</i>`).join(''); };

async function toPlanet(): Promise<void> {
  await veilOn(true); st?.leave(); st = null; planet?.leave(); onAny.raw = null; planet = new Planet(id => { void play(id); }); setMood(tired() ? 'night' : 'day'); home.hidden = true; dots.hidden = true; lock.hidden = false; void veilOn(false); const p = planet; await p.grow().catch(() => {});
}
async function play(id: string): Promise<void> {
  await veilOn(true); planet?.leave(); planet = null; const g = GAMES[id]!; cur = id; wins = 0; began = performance.now(); st = new Stage(id, true); const me = st; home.hidden = false; lock.hidden = true; dots.hidden = g.rounds < 2; setDots(0, g.rounds); void veilOn(false);
  try {
    await wait(300);
    for (let r = 0; r < g.rounds; r++) { const first = await g.play(me, game(id).lvl, r); if (id !== 'dodo') { round(id, first); wins++; } setDots(r + 1, g.rounds); if (r < g.rounds - 1) { sfx.star(); if (tired()) break; await me.clear(); } }
    logSession(PLACES.find(p => p.id === id)!.fr, (performance.now() - began) / 60000, wins);
    if (id === 'dodo') { await toPlanet(); return; }
    S.gifts++; save(); confetti(110); sfx.party(); me.guide.energy = 2; await Promise.race([say('party', { short: true }), wait(3600)]); await wait(300);
    if (tired()) { S.giftsSeen = S.gifts; save(); await play('dodo'); return; }
    await toPlanet();
  } catch (e) { if (!(e instanceof Gone)) { console.error(e); if (st === me) await toPlanet(); } }
}
home.addEventListener('click', () => { hush(); sfx.whoosh(); logSession(PLACES.find(p => p.id === cur)?.fr ?? cur, (performance.now() - began) / 60000, wins); void toPlanet(); });

// cadenas : 2 secondes d'appui, qu'un petit ne tient pas par hasard
let hold = 0; lock.addEventListener('pointerdown', () => { lock.classList.add('hold'); hold = window.setTimeout(() => { lock.classList.remove('hold'); openParents(() => { void toPlanet(); }); }, 2000); });
for (const e of ['pointerup', 'pointerleave', 'pointercancel']) lock.addEventListener(e, () => { clearTimeout(hold); lock.classList.remove('hold'); });

// temps de jeu réel : écran allumé et partie commencée
let sv = 0; setInterval(() => { if (!playing || document.hidden || !$('parents').hidden) return; today().s++; if (++sv % 15 === 0) save(); }, 1000);
let wl: { release: () => Promise<void> } | null = null; const awake = async () => { try { wl = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* */ } }; document.addEventListener('visibilitychange', () => { if (!document.hidden && playing) void awake(); }); void wl;

if (TEST) { (window as unknown as { dbg: unknown }).dbg = Object.assign(dbg, { S, state: () => ({ planet: !!planet, dots: dots.querySelectorAll('.on').length, cur }) }); if (q.has('nodraw')) dbg.draw = false; const sp = +(q.get('ts') ?? 1); speed.k = sp; S.name = ''; S.lang = (q.get('lang') as typeof S.lang) ?? 'both'; if (q.has('born')) S.born = q.get('born')!; if (q.has('gifts')) S.gifts = S.giftsSeen = +q.get('gifts')!; if (q.has('tired')) S.days[day()] = { s: 99999, r: 1 }; }
async function boot(): Promise<void> {
  if (q.has('icon') && TEST) { startEl.hidden = true; veil.classList.remove('on'); (await import('./gallery.ts')).icon(); return; }
  if (q.has('gallery') && TEST) { startEl.hidden = true; const { gallery } = await import('./gallery.ts'); gallery(+(q.get('from') ?? 0), +(q.get('n') ?? 28)); return; }
  start(); void document.fonts?.load('800 40px "Baloo 2"'); await Promise.all([loadPhotos(), Promise.race([pull(), new Promise(r => setTimeout(r, 2500))])]);
  if (q.has('g') && TEST) { startEl.hidden = true; playing = true; unlock(); await play(q.get('g')!); return; }
  planet = new Planet(id => { void play(id); }); startEl.classList.add('ready'); veil.classList.remove('on');
  const go = () => { startEl.removeEventListener('click', go); unlock(); startEl.classList.add('bye'); setTimeout(() => { startEl.hidden = true; }, 500); playing = true; void awake(); sfx.party(); lock.hidden = false; setTimeout(() => { void planet?.hello(); }, 900); };
  if (TEST) { startEl.hidden = true; playing = true; lock.hidden = false; unlock(); } else startEl.addEventListener('click', go);
}
if ('serviceWorker' in navigator && !TEST) void navigator.serviceWorker.register('/ibrahim/sw.js').catch(() => {});
void boot();
