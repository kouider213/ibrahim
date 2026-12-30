// MON MONDE — le chef d'orchestre : accueil → jeu → cadeau → planète, et le dodo quand le temps est fini.
import { hands, renderer, dbg, start, wait, speed, Gone, dispose, confetti, toys, onAny } from './engine.ts';
import { Stage } from './stage.ts';
import { chest, enter, goodnight, intro } from './cine.ts';
import { Planet, GIFTS } from './planet.ts';
import { GAMES } from './games.ts';
import { S, save, pull, loadPhotos, game, round, bump, addGift, baby, places, tired, TEST, logSession, day } from './store.ts';
import { unlock, say, sfx, setMood, hush, type Mood } from './audio.ts';
import { openParents } from './parents.ts';
import { PLACES } from './words.ts';
void dispose; void toys;

const $ = (id: string) => document.getElementById(id)!, q = new URLSearchParams(location.search);
const home = $('home'), lock = $('lock'), dots = $('dots'), veil = $('veil'), startEl = $('start');
let planet: Planet | null = null, st: Stage | null = null, playing = false, began = 0, wins = 0, cur = '';
/** Rideau en iris : un rond se ferme sur l'action, le titre du jeu saute, le rond s'ouvre sur la scène suivante. */
const veilOn = (on: boolean, c?: string, title?: string) => { if (on) { veil.style.setProperty('--vc', c ?? '#3aa0ff'); veil.innerHTML = title ? `<b>${title}</b>` : ''; } veil.classList.toggle('on', on); return new Promise(r => setTimeout(r, on ? (title ? 900 : 420) : 60)); };
const MOODS: Record<string, Mood> = { ferme: 'quick', animaux: 'quick', boum: 'quick', gestes: 'quick', mots: 'soft', miam: 'quick', train: 'quick', oeufs: 'quick', bulles: 'soft', miroir: 'soft', cachette: 'soft', formes: 'soft', dessin: 'soft', dodo: 'night' };
/** L'étoile gagnée s'envole du milieu de l'écran jusqu'à sa place. */
async function flyStar(n: number, of: number): Promise<void> {
  const to = dots.children[n - 1]?.getBoundingClientRect(); if (!to || TEST && q.has('nodraw')) { setDots(n, of); return; }
  const e = document.createElement('div'); e.className = 'fly'; e.innerHTML = STAR; document.body.append(e); const x = to.left + to.width / 2 - innerWidth / 2, y = to.top + to.height / 2 - innerHeight * 0.45;
  const a = e.animate([{ transform: 'translate(-50%,-50%) scale(0) rotate(-120deg)' }, { transform: 'translate(-50%,-50%) scale(1.25) rotate(10deg)', offset: 0.32, easing: 'ease-out' }, { transform: 'translate(-50%,-50%) scale(1.1) rotate(0)', offset: 0.5, easing: 'cubic-bezier(.6,0,.8,.4)' }, { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(.3) rotate(360deg)` }], { duration: 820 });
  await a.finished.catch(() => {}); e.remove(); setDots(n, of); dots.classList.remove('hit'); void dots.offsetWidth; dots.classList.add('hit');
}
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.6l2.8 5.9 6.4.9-4.6 4.5 1.1 6.4L12 17.2l-5.7 3.1 1.1-6.4L2.8 9.4l6.4-.9z" stroke-linejoin="round"/></svg>';
const setDots = (n: number, of: number) => { dots.innerHTML = Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}">${STAR}</i>`).join(''); };

async function toPlanet(): Promise<void> {
  hands.palm = false; hands.reach = baby() ? 2.6 : 1.5; await veilOn(true); st?.leave(); st = null; planet?.leave(); onAny.raw = null; planet = new Planet(id => { void play(id); }); home.hidden = true; dots.hidden = true; lock.hidden = false; void veilOn(false); const p = planet; await p.grow().catch(() => {});
}
async function play(id: string): Promise<void> {
  const pl = places().find(p => p.id === id) ?? PLACES.find(p => p.id === id)!; await veilOn(true, pl.c, S.lang === 'dz' ? pl.dz : pl.fr); st?.leave(); planet?.leave(); planet = null; hands.palm = baby(); hands.reach = baby() ? 2.6 : 1.5; const g = GAMES[id]!, rounds = baby() ? g.baby ?? g.rounds : g.rounds; setMood(MOODS[id] ?? 'day'); cur = id; wins = 0; began = performance.now(); st = new Stage(id, true); const me = st; home.hidden = false; lock.hidden = true; dots.hidden = rounds < 2; setDots(0, rounds); void veilOn(false); enter(me, id === 'dodo');
  try {
    await wait(300);
    for (let r = 0; r < rounds; r++) { const first = await g.play(me, baby() ? Math.min(2, game(id).lvl) : game(id).lvl, r); if (id !== 'dodo') { round(id, first); wins++; } const fl = flyStar(r + 1, rounds); if (r < rounds - 1) { sfx.star(); if (tired()) break; await me.clear(); } else await fl; }
    logSession(pl.fr, (performance.now() - began) / 60000, wins);
    if (id === 'dodo') { await goodnight(); await toPlanet(); return; }
    addGift(); if (me.guide) me.guide.root.visible = true; if (tired()) { confetti(80); sfx.party(); await Promise.race([say('party', { short: true }), wait(3200)]); } else { dots.hidden = true; await chest(me, GIFTS[(S.gifts - 1) % GIFTS.length]!); }
    if (tired()) { S.giftsSeen = S.gifts; save(); await play('dodo'); return; }
    await toPlanet();
  } catch (e) { if (!(e instanceof Gone)) { console.error(e); if (st === me) await toPlanet(); } }
}
// un tout-petit touche ce bouton sans le vouloir : chez lui, il faut garder le doigt une seconde
let hh = 0; home.addEventListener('pointerdown', () => { if (baby()) { home.classList.add('hold'); hh = window.setTimeout(() => { home.classList.remove('hold'); goHome(); }, 1000); } }); for (const e of ['pointerup', 'pointerleave', 'pointercancel']) home.addEventListener(e, () => { clearTimeout(hh); home.classList.remove('hold'); });
home.addEventListener('click', () => { if (!baby()) goHome(); });
const goHome = () => { hush(); sfx.whoosh(); logSession(places().find(p => p.id === cur)?.fr ?? cur, (performance.now() - began) / 60000, wins); void toPlanet(); };

// cadenas : 2 secondes d'appui, qu'un petit ne tient pas par hasard
let hold = 0; lock.addEventListener('pointerdown', () => { lock.classList.add('hold'); hold = window.setTimeout(() => { lock.classList.remove('hold'); openParents(() => { void toPlanet(); }); }, 2000); });
for (const e of ['pointerup', 'pointerleave', 'pointercancel']) lock.addEventListener(e, () => { clearTimeout(hold); lock.classList.remove('hold'); });

// temps de jeu réel : écran allumé et partie commencée
let sv = 0; setInterval(() => { if (!playing || document.hidden || !$('parents').hidden) return; bump('s'); if (++sv % 15 === 0) save(); }, 1000);
let wl: { release: () => Promise<void> } | null = null; const awake = async () => { try { wl = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* */ } }; document.addEventListener('visibilitychange', () => { if (!document.hidden && playing) void awake(); }); void wl;

if (TEST) { (window as unknown as { dbg: unknown }).dbg = Object.assign(dbg, { speed, info: () => ({ tri: renderer.info.render.triangles, calls: renderer.info.render.calls, ...renderer.info.memory }), play: (id: string) => { void play(id); }, back: () => { void toPlanet(); }, S, state: () => ({ planet: !!planet, dots: dots.querySelectorAll('.on').length, cur }) }); if (q.has('nodraw')) dbg.draw = false; const sp = +(q.get('ts') ?? 1); speed.k = sp; S.name = ''; S.lang = (q.get('lang') as typeof S.lang) ?? 'both'; if (q.has('born')) S.born = q.get('born')!; if (q.has('gifts')) S.gifts = S.giftsSeen = +q.get('gifts')!; if (q.has('tired')) S.days[day()] = { s: 99999, r: 1 }; }
/** Première ouverture du jour : la vraie cinématique. Ensuite, on entre tout de suite dans le jeu. */
async function opening(): Promise<void> {
  const p = planet!, k = `monde-intro-${day()}`; let seen = false; try { seen = !!localStorage.getItem(k); localStorage.setItem(k, '1'); } catch { /* */ }
  p.label.hidden = false; if (seen && !(TEST && q.has('intro'))) { sfx.party(); lock.hidden = false; setTimeout(() => { void planet?.hello(); }, 700); return; }
  try { await intro(p, p.day); } catch (e) { if (!(e instanceof Gone)) console.error(e); } if (planet === p) { lock.hidden = false; void p.hello(); }
}
async function boot(): Promise<void> {
  if (q.has('icon') && TEST) { startEl.hidden = true; veil.classList.remove('on'); (await import('./gallery.ts')).icon(); return; }
  if (q.has('gallery') && TEST) { startEl.hidden = true; const { gallery } = await import('./gallery.ts'); gallery(+(q.get('from') ?? 0), +(q.get('n') ?? 28)); return; }
  start(); void document.fonts?.load('800 40px "Baloo 2"'); await Promise.all([loadPhotos(), Promise.race([pull(), new Promise(r => setTimeout(r, 2500))])]);
  if (q.has('chest') && TEST) { startEl.hidden = true; playing = true; unlock(); st = new Stage('ferme'); void veilOn(false); await chest(st, 'girafe'); return; }
  if (q.has('g') && TEST) { startEl.hidden = true; playing = true; unlock(); await play(q.get('g')!); return; }
  hands.reach = baby() ? 2.6 : 1.5; planet = new Planet(id => { void play(id); }); if (!TEST || q.has('title')) planet.label.hidden = true; if (S.name) $('who').textContent = `de ${S.name}`; startEl.classList.add('ready'); veil.classList.remove('on');
  const go = () => { startEl.removeEventListener('click', go); unlock(); startEl.classList.add('bye'); setTimeout(() => { startEl.hidden = true; }, 500); playing = true; void awake(); void opening(); };
  if (TEST && q.has('intro')) { startEl.hidden = true; playing = true; unlock(); void opening(); } else if (TEST && !q.has('title')) { startEl.hidden = true; playing = true; lock.hidden = false; unlock(); } else startEl.addEventListener('click', go);
}
if ('serviceWorker' in navigator && !TEST) void navigator.serviceWorker.register('/ibrahim/sw.js').catch(() => {});
void boot();
