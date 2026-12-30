// MON MONDE — moteur : lumière, caméra, doigts (tolérants pour de petites mains), animations, confettis.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { sfx } from './audio.ts';
import { animate, type Toy } from './toys.ts';
import { mouth } from './audio.ts';
import { wind, blobs, placeBlobs, poke } from './world.ts';

export const canvas = document.getElementById('stage') as HTMLCanvasElement;
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
export const scene = new THREE.Scene();
{ const p = new THREE.PMREMGenerator(renderer); scene.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.42; p.dispose(); }
export const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 80);
/** Caméra de cinéma : elle filme autour de la caméra logique (celle qui place les jouets et lit les doigts), qui ne bouge jamais. */
export const eye = new THREE.PerspectiveCamera(38, 1, 0.1, 160);
export const shot = { x: 0, y: 0, z: 0, tilt: 0, roll: 0, shake: 0, drift: 1, free: null as null | ((e: THREE.PerspectiveCamera, t: number) => void) };
export const flat = { on: false };   // sol plat (jeux) : ombres de contact
const hemi = new THREE.HemisphereLight(0xeaf6ff, 0xffd9b0, 1.35); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.5); sun.position.set(-5, 11, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
{ const c = sun.shadow.camera; c.left = -8; c.right = 8; c.top = 9; c.bottom = -9; c.near = 1; c.far = 34; } scene.add(sun, sun.target, blobs);

// ── Ciel ──
const skyCv = document.createElement('canvas'); skyCv.width = 8; skyCv.height = 256; const skyTx = new THREE.CanvasTexture(skyCv); skyTx.colorSpace = THREE.SRGBColorSpace; scene.background = skyTx;
export function sky(top: string, mid: string, low: string, light = 1): void {
  const g = skyCv.getContext('2d')!, l = g.createLinearGradient(0, 0, 0, 256); l.addColorStop(0, top); l.addColorStop(0.55, mid); l.addColorStop(1, low); g.fillStyle = l; g.fillRect(0, 0, 8, 256); skyTx.needsUpdate = true;
  scene.fog = new THREE.Fog(new THREE.Color(mid).lerp(new THREE.Color(low), 0.35), 15, 46); hemi.intensity = 1.35 * light; sun.intensity = 2.5 * light; sun.color.set(light < 0.7 ? 0xaebcff : 0xfff0d8); scene.environmentIntensity = 0.42 * light;
}

// ── Taille ──
export const V = { w: 1, h: 1, a: 1, tall: true };
const onSize: Array<() => void> = []; let ratio = Math.min(devicePixelRatio || 1, 2);
function size() { V.w = innerWidth; V.h = innerHeight; V.a = V.w / V.h; V.tall = V.a < 0.9; renderer.setPixelRatio(ratio); renderer.setSize(V.w, V.h, false); camera.aspect = V.a; camera.fov = V.a < 0.62 ? 42 : V.a < 1 ? 37 : 30; camera.updateProjectionMatrix(); onSize.forEach(f => f()); }
addEventListener('resize', size);
export const PITCH = 0.62, DIST = 13;
/** Cadre la petite scène vue de haut ; `look` : où regarder. */
export function frame(x = 0, z = 0): void { camera.position.set(x, Math.sin(PITCH) * DIST, z + Math.cos(PITCH) * DIST); camera.lookAt(x, 0, z); camera.updateMatrixWorld(); }
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), v3 = new THREE.Vector3();
/** Point du sol (hauteur y) sous un endroit de l'écran (-1…1). Toutes les scènes se placent ainsi : rien ne sort de l'écran, téléphone ou tablette. */
export function G(nx: number, ny: number, y = 0): THREE.Vector3 { ray.setFromCamera(v2.set(nx, ny), camera); const o = ray.ray.origin, d = ray.ray.direction, k = (y - o.y) / d.y; return new THREE.Vector3(o.x + d.x * k, y, o.z + d.z * k); }
/** Largeur en unités 3D d'une part `n` de l'écran (0-2) à cet endroit. */
export function span(p: THREE.Vector3, n: number): number { v3.copy(p).applyMatrix4(camera.matrixWorldInverse); return -v3.z * Math.tan((camera.fov * Math.PI) / 360) * V.a * n; }
export function toScreen(p: THREE.Vector3): { x: number; y: number } { v3.copy(p).project(camera); return { x: (v3.x * 0.5 + 0.5) * V.w, y: (-v3.y * 0.5 + 0.5) * V.h }; }

// ── Animations ──
export class Gone extends Error { }   // la scène a été quittée : tout ce qui attendait s'arrête
let scope = 0;
let waits: Array<{ s: number; no: (e: Error) => void }> = [];
export const newScope = () => { scope++; for (const w of waits) if (w.s !== scope) w.no(new Gone()); waits = []; return scope; };
/** Attend une action de l'enfant ; abandonné tout seul si on quitte la scène. */
export function defer<T>(): { p: Promise<T>; ok: (v: T) => void } { let ok!: (v: T) => void; const p = new Promise<T>((r, no) => { ok = r; waits.push({ s: scope, no }); }); p.catch(() => {}); return { p, ok }; }
interface Tw { t: number; d: number; f: (k: number) => void; ok: () => void; no: (e: Error) => void; s: number }
let tws: Tw[] = [];
export const ease = { out: (k: number) => 1 - (1 - k) ** 3, io: (k: number) => k * k * (3 - 2 * k), back: (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2, bounce: (k: number) => { const n = 7.5625, d = 2.75; if (k < 1 / d) return n * k * k; if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75; if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375; return n * (k -= 2.625 / d) * k + 0.984375; }, el: (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : 2 ** (-9 * k) * Math.sin((k * 10 - 0.75) * 2.0944) + 1), lin: (k: number) => k };
export function tw(ms: number, f: (k: number) => void, e: (k: number) => number = ease.out): Promise<void> { const p = new Promise<void>((ok, no) => tws.push({ t: 0, d: ms / 1000, f: k => f(e(k)), ok, no, s: scope })); p.catch(() => {}); return p; }
export const wait = (ms: number) => tw(ms, () => {}, ease.lin);
export const popIn = (o: THREE.Object3D, s = 1, ms = 620) => { o.scale.setScalar(0.001); return tw(ms, k => o.scale.setScalar(Math.max(0.001, s * k)), ease.el); };
export const popOut = (o: THREE.Object3D, ms = 240) => { const s = o.scale.x; return tw(ms, k => o.scale.setScalar(Math.max(0.001, s * (1 - k))), ease.io); };
export function jump(o: THREE.Object3D, to: THREE.Vector3, h = 1.4, ms = 620, spin = 0): Promise<void> { const a = o.position.clone(), r = o.rotation.y; return tw(ms, k => { o.position.lerpVectors(a, to, k); o.position.y += Math.sin(k * Math.PI) * h; if (spin) o.rotation.y = r + spin * k; }, ease.io); }
export function wobble(o: THREE.Object3D, amp = 0.16, ms = 460): Promise<void> { return tw(ms, k => { o.rotation.z = Math.sin(k * Math.PI * 5) * amp * (1 - k); }, ease.lin); }

// ── Doigts : on choisit toujours l'objet le plus proche du doigt, avec une large marge ──
export interface Tap { o: THREE.Object3D; r: number; y?: number; on?: (p: THREE.Vector3) => void; down?: () => void; move?: (p: THREE.Vector3, px: number, py: number) => void; up?: (p: THREE.Vector3, moved: boolean) => void; lift?: number; pr?: number }
const wp = new THREE.Vector3();
let taps: Tap[] = []; export const clearTaps = () => { taps = []; held.clear(); };
export const addTap = (t: Tap): Tap => { taps.push(t); return t; }; export const delTap = (t?: Tap) => { taps = taps.filter(x => x !== t); };
/** Pour le robot de test : cibles du moment, geste gagnant, dessin coupé. */
export const dbg: { taps: () => Array<{ x: number; y: number; click: () => void }>; auto: (() => void) | null; draw: boolean } = { auto: null, draw: true, taps: () => taps.map(t => { t.o.getWorldPosition(wp); wp.y += t.y ?? 0.45 * t.o.scale.x; const s = toScreen(wp); return { ...s, click: () => { t.down?.(); t.on?.(wp.clone()); t.up?.(wp.clone(), false); } }; }) };
const held = new Map<number, { t: Tap; x: number; y: number; moved: boolean }>();
export let onAny: { f: ((x: number, y: number) => void) | null; swipe: ((dx: number, end: boolean) => void) | null; raw: ((x: number, y: number, phase: 0 | 1 | 2) => boolean) | null; ground: ((p: THREE.Vector3) => void) | null } = { f: null, swipe: null, raw: null, ground: null };
export let lastTouch = 0; export const touched = () => { lastTouch = now; };
let now = 0;

/** Petites mains : marge autour des cibles, et une paume posée ne compte que pour un doigt. */
export const hands = { reach: 1.5, palm: false }; let downAt = -9;
function hit(x: number, y: number): Tap | null { let best: Tap | null = null, bd = hands.reach; for (const t of taps) { t.o.getWorldPosition(wp); wp.y += t.y ?? 0.45 * t.o.scale.x; const s = toScreen(wp), R = Math.max(38, (t.r / span(wp, 1)) * V.w / 2), d = Math.hypot(s.x - x, s.y - y) / R - (t.pr ?? 0); if (d < bd) { bd = d; best = t; } } return best; }
const at = (x: number, y: number, h = 0) => G((x / V.w) * 2 - 1, 1 - (y / V.h) * 2, h);
const swipes = new Map<number, { x: number; far: number }>();
canvas.addEventListener('pointerdown', e => {
  e.preventDefault(); touched(); poke.p.copy(at(e.clientX, e.clientY, 0.6)); poke.at = now; try { canvas.setPointerCapture(e.pointerId); } catch { /* */ }
  if (onAny.raw?.(e.clientX, e.clientY, 0)) return;
  swipes.set(e.pointerId, { x: e.clientX, far: 0 }); if (hands.palm && now - downAt < 0.13) return; downAt = now;
  const t = hit(e.clientX, e.clientY);
  if (!t) { if (!onAny.swipe) { const g = at(e.clientX, e.clientY); if (onAny.ground) onAny.ground(g); else sfx.tap(); burst(g.setY(0.15), 6, 0.6); } onAny.f?.(e.clientX, e.clientY); return; }
  held.set(e.pointerId, { t, x: e.clientX, y: e.clientY, moved: false }); t.down?.(); if (t.on && !onAny.swipe) t.on(at(e.clientX, e.clientY));
});
canvas.addEventListener('pointermove', e => {
  if (onAny.raw?.(e.clientX, e.clientY, 1)) { touched(); return; }
  const s = swipes.get(e.pointerId); if (s && onAny.swipe) { const dx = e.clientX - s.x; s.x = e.clientX; s.far += Math.abs(dx); if (s.far > 8) onAny.swipe(dx / V.w, false); }
  const h = held.get(e.pointerId); if (!h) return; touched(); if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > 9) h.moved = true; if (h.moved) h.t.move?.(at(e.clientX, e.clientY, h.t.lift ?? 0), e.clientX, e.clientY);
});
const end = (e: PointerEvent) => { if (onAny.raw?.(e.clientX, e.clientY, 2)) return; const s = swipes.get(e.pointerId); swipes.delete(e.pointerId); if (s && onAny.swipe) onAny.swipe(0, true); const h = held.get(e.pointerId); held.delete(e.pointerId); if (!h) return; h.t.up?.(at(e.clientX, e.clientY, h.t.lift ?? 0), h.moved); if (onAny.swipe && s && s.far < 12) h.t.on?.(at(e.clientX, e.clientY)); };
canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
for (const ev of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(ev, e => { if (!(e.target as HTMLElement)?.closest?.('.dom')) e.preventDefault(); }, { passive: false });

// ── Particules (un seul objet pour toutes) ──
const MAXP = 260, pg = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.4 }), MAXP); pg.frustumCulled = false; pg.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
interface P { p: THREE.Vector3; v: THREE.Vector3; l: number; m: number; s: number; g: number } const ps: (P | null)[] = Array.from({ length: MAXP }, () => null); let pi = 0;
const COL = [0xff5a7a, 0xffc93d, 0x4a9bff, 0x55c979, 0xb07cf5, 0xff9d4a, 0xffffff].map(c => new THREE.Color(c)); const M0 = new THREE.Matrix4().makeScale(0, 0, 0), Mx = new THREE.Matrix4(); for (let i = 0; i < MAXP; i++) { pg.setMatrixAt(i, M0); pg.setColorAt(i, COL[i % 7]!); } scene.add(pg);
function emit(p: THREE.Vector3, v: THREE.Vector3, l: number, s: number, g: number, c?: number) { ps[pi] = { p: p.clone(), v, l, m: l, s, g }; pg.setColorAt(pi, c === undefined ? COL[Math.floor(Math.random() * 7)]! : new THREE.Color(c)); pg.instanceColor!.needsUpdate = true; pi = (pi + 1) % MAXP; }
export function burst(p: THREE.Vector3, n = 16, pow = 1, c?: number): void { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, u = Math.random(); emit(p, new THREE.Vector3(Math.cos(a) * (1.2 + u * 2) * pow, (2 + Math.random() * 3) * pow, Math.sin(a) * (1 + u * 1.5) * pow), 0.5 + Math.random() * 0.5, 0.045 + Math.random() * 0.055, 8, c); } }
export function confetti(n = 90): void { for (let i = 0; i < n; i++) { const p = G(-1 + Math.random() * 2, 1.15 + Math.random() * 0.5, 2.5); emit(p.setY(4.5 + Math.random() * 4), new THREE.Vector3((Math.random() - 0.5) * 2, -0.6 - Math.random(), (Math.random() - 0.5)), 2.6 + Math.random(), 0.07 + Math.random() * 0.06, 2.2); } }
export function puff(p: THREE.Vector3, c = 0xffffff, n = 8): void { for (let i = 0; i < n; i++) { const a = (i / n) * 6.28; emit(p, new THREE.Vector3(Math.cos(a) * 1.3, 0.5 + Math.random(), Math.sin(a) * 1.3), 0.45, 0.11, 0.5, c); } }

// ── Boucle ──
export const toys = new Set<Toy>(); export const ticks = new Set<(t: number, dt: number) => void>();
export let talker: { t: Toy | null } = { t: null };
let slow = 0, n = 0, prev = performance.now();
export const speed = { k: 1 };
function loop(t: number) {
  requestAnimationFrame(loop); const real = Math.min(dbg.draw ? 0.1 : 0.04, (t - prev) / 1000), dt = Math.min(0.05, real) * speed.k; prev = t; now += real * speed.k;
  // téléphone qui peine → on baisse la finesse, jamais la fluidité
  n++; if (n > 60 && speed.k === 1 && !document.hidden) { slow = slow * 0.97 + real * 0.03; if (slow > 0.027 && ratio > 1 && n > 150) { ratio = Math.max(1, ratio - 0.35); n = 0; slow = 0; size(); if (ratio < 1.4) sun.shadow.mapSize.set(1024, 1024), sun.shadow.map?.dispose(), (sun.shadow.map = null as never); } }
  const cur = tws; tws = []; for (const w of cur) { if (w.s !== scope) { w.no(new Gone()); continue; } w.t += dt; const k = Math.min(1, w.t / w.d); w.f(k); if (k < 1) tws.push(w); else w.ok(); }
  ticks.forEach(f => f(now, dt)); const m = mouth(); wind.value = now; toys.forEach(y => { animate(y, now, dt, y === talker.t ? m : 0); look(y, dt); }); placeBlobs(toys, flat.on);
  for (let i = 0; i < MAXP; i++) { const p = ps[i]; if (!p) continue; p.l -= dt; if (p.l <= 0) { ps[i] = null; pg.setMatrixAt(i, M0); continue; } p.v.y -= p.g * dt; p.p.addScaledVector(p.v, dt); const s = p.s * Math.min(1, (p.l / p.m) * 2.2); Mx.makeScale(s, s, s).setPosition(p.p); pg.setMatrixAt(i, Mx); } pg.instanceMatrix.needsUpdate = true;
  if (dbg.draw) { film(); renderer.render(scene, eye); }
}
/** Les personnages suivent le doigt des yeux. */
function look(y: Toy, dt: number): void { if (!y.head) return; const b = (y.head.userData['yaw'] ??= y.head.rotation.y) as number; let g = 0; if (now - poke.at < 2.2 && flat.on) { y.root.getWorldPosition(wp); g = Math.max(-0.6, Math.min(0.6, (poke.p.x - wp.x) * 0.22)); } y.head.rotation.y += (b + g - y.head.rotation.y) * Math.min(1, dt * 7); }
function film(): void {
  eye.fov = camera.fov; eye.aspect = camera.aspect; eye.updateProjectionMatrix();
  if (shot.free) { shot.free(eye, now); eye.updateMatrixWorld(); return; }
  eye.position.copy(camera.position); eye.quaternion.copy(camera.quaternion); const d = shot.drift, s = shot.shake; shot.shake *= 0.9;
  eye.translateX(shot.x + Math.sin(now * 0.31) * 0.1 * d + (Math.random() - 0.5) * s); eye.translateY(shot.y + Math.sin(now * 0.23 + 1) * 0.06 * d + (Math.random() - 0.5) * s); eye.translateZ(shot.z); eye.rotateX(shot.tilt); eye.rotateZ(shot.roll); eye.updateMatrixWorld();
}
/** Mouvement de caméra : part de `from`, revient au cadre du jeu. */
export function dolly(from: Partial<Record<'x' | 'y' | 'z' | 'tilt' | 'roll', number>>, ms: number, e: (k: number) => number = ease.io): Promise<void> { const k0 = Object.entries(from) as Array<['x', number]>; k0.forEach(([k, v]) => { shot[k] = v; }); return tw(ms, q => k0.forEach(([k, v]) => { shot[k] = v * (1 - q); }), e); }
export const resetShot = () => { Object.assign(shot, { x: 0, y: 0, z: 0, tilt: 0, roll: 0, shake: 0, drift: 1, free: null }); };
export function start(): void { size(); frame(); requestAnimationFrame(loop); }
export const time = () => now;
export const resized = (f: () => void) => { onSize.push(f); };
/** Libère la mémoire d'une scène quittée (les formes de base partagées sont copiées, on peut tout jeter). */
export function dispose(o: THREE.Object3D): void { o.traverse(x => { const m = x as THREE.InstancedMesh; m.geometry?.dispose(); if (m.isInstancedMesh) m.dispose(); for (const k of [m.material].flat()) (k as THREE.MeshBasicMaterial | undefined)?.map?.dispose(); }); o.removeFromParent(); }
