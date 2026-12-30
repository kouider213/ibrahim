// MON MONDE — une petite scène : son décor, son guide (Fennou), ses jouets, ses questions et ses félicitations.
import * as THREE from 'three';
import { blobs, birds, butterfly, flowers, Garden, grass, groundMat, motes, pebbles, sunGlow, waterMat, type Spot } from './world.ts';
import { flat, onAny, resetShot, scene, frame, G, span, V, sky, toys, ticks, addTap, clearTaps, popIn, popOut, burst, confetti, wait, talker, dispose, dolly, newScope, lastTouch, time, touched, camera, type Tap } from './engine.ts';
import { Clay, make, fennou, type Toy } from './toys.ts';
import { say, sayName, sfx, talking, hush, micOff } from './audio.ts';
import { S, baby, one, rnd } from './store.ts';

export interface Theme { sky: [string, string, string]; ground: number; patch: number; decor: Array<'tree' | 'pine' | 'barn' | 'palm' | 'cactus' | 'hill' | 'dune' | 'flower' | 'rock' | 'mush' | 'fence'>; hill: number; light?: number; stars?: boolean; clouds?: number; sea?: boolean; wood?: string; grass?: number; stones?: number; bloom?: boolean; bush?: boolean }
export const THEMES: Record<string, Theme> = {
  mots: { sky: ['#ff9aa8', '#ffd0c9', '#fff4e4'], ground: 0xffe3c2, patch: 0xffd8ae, hill: 0xffb9a3, decor: ['hill', 'flower', 'tree', 'flower'], clouds: 3, grass: 80, bloom: false, bush: false },
  animaux: { sky: ['#4db4ff', '#a5dcff', '#e9f8ff'], ground: 0x8fd660, patch: 0x7cc84f, hill: 0x6fbf52, decor: ['hill', 'barn', 'tree', 'tree', 'fence', 'flower'], clouds: 4, wood: 'tree' },
  boum: { sky: ['#ffb347', '#ffd98f', '#fff6dc'], ground: 0xa8da6a, patch: 0x97cd59, hill: 0x86c25a, decor: ['hill', 'flower', 'tree', 'flower'], clouds: 3, wood: 'tree', grass: 200 },
  gestes: { sky: ['#8f7bff', '#c7b3ff', '#ffe3f3'], ground: 0xc5b2ff, patch: 0xb9a3fb, hill: 0xa78cf0, decor: ['hill', 'mush', 'flower', 'mush'], clouds: 4, wood: 'mush' },
  ferme: { sky: ['#4db4ff', '#a5dcff', '#e9f8ff'], ground: 0x8fd660, patch: 0x7cc84f, hill: 0x6fbf52, decor: ['hill', 'barn', 'tree', 'tree', 'fence', 'flower'], clouds: 4, wood: 'tree' },
  miam: { sky: ['#ff9d7a', '#ffd0a6', '#fff0d2'], ground: 0xa8da6a, patch: 0x97cd59, hill: 0x86c25a, decor: ['hill', 'tree', 'flower', 'flower', 'tree'], clouds: 3, wood: 'tree' },
  bulles: { sky: ['#2fc3dc', '#8be5e6', '#e4fbf1'], ground: 0xf6dfa4, patch: 0xefd290, hill: 0x3fb6d8, decor: ['hill', 'palm', 'rock', 'palm'], clouds: 3, sea: true, grass: 60, stones: 0xffc7b0, bloom: false, bush: false },
  miroir: { sky: ['#8f7bff', '#c7b3ff', '#ffe3f3'], ground: 0xffc4dd, patch: 0xffb3d2, hill: 0xf49cc4, decor: ['hill', 'mush', 'flower', 'mush'], clouds: 4, wood: 'mush' },
  cachette: { sky: ['#3aa77f', '#93dba8', '#eafbd0'], ground: 0x77c763, patch: 0x68b956, hill: 0x4fa560, decor: ['hill', 'pine', 'pine', 'mush', 'tree', 'pine'], clouds: 2, wood: 'pine' },
  train: { sky: ['#49a9ff', '#a7dbff', '#fff2cf'], ground: 0xf0cf8c, patch: 0xe7c179, hill: 0xe3a865, decor: ['dune', 'cactus', 'palm', 'rock', 'dune'], clouds: 3, grass: 90, stones: 0xd9a066, bloom: false, bush: false },
  musique: { sky: ['#5b48d6', '#a96be8', '#ffb8da'], ground: 0x8f7bf0, patch: 0x826de6, hill: 0x6f5ad4, decor: ['hill', 'mush', 'mush', 'flower'], stars: true, clouds: 2, wood: 'mush' },
  formes: { sky: ['#ffb347', '#ffd98f', '#fff6dc'], ground: 0xffe0a8, patch: 0xffd591, hill: 0xffbf6b, decor: ['hill', 'flower', 'tree', 'flower'], clouds: 3, grass: 160, stones: 0xffd9a0 },
  oeufs: { sky: ['#63c5ff', '#bfe9ff', '#fffbe0'], ground: 0xc7e36c, patch: 0xb8d75c, hill: 0x93c955, decor: ['hill', 'fence', 'tree', 'flower', 'barn'], clouds: 4, wood: 'tree' },
  dessin: { sky: ['#ff8fb4', '#ffc3cf', '#fff1de'], ground: 0xa9e0c4, patch: 0x99d5b6, hill: 0x7cc7a4, decor: ['hill', 'flower', 'flower'], clouds: 3, wood: 'tree' },
  dodo: { sky: ['#0f1440', '#2b2f74', '#6a5aa8'], ground: 0x4f5fa6, patch: 0x485799, hill: 0x3d4a8a, decor: ['hill', 'pine', 'pine', 'mush'], light: 0.5, stars: true, clouds: 2, wood: 'pine' },
};

export function decorBit(c: Clay, k: string, x: number, z: number, s: number, y = 0, hill = 0x6fbf52): void {
  const at = (dx: number, dy: number, dz: number): [number, number, number] => [x + dx * s, y + dy * s, z + dz * s];
  if (k === 'tree') c.cyl(0x8a5a3c, at(0, 0.4, 0), 0.1 * s, 0.14 * s, 0.8 * s).ball(0x4fb457, at(0, 1.25, 0), [0.58 * s, 0.6 * s, 0.55 * s]).ball(0x68c868, at(-0.32, 1.02, 0.18), 0.36 * s).ball(0x45a550, at(0.35, 1.05, 0.05), 0.36 * s);
  if (k === 'pine') { c.cyl(0x7a4e33, at(0, 0.2, 0), 0.1 * s, 0.12 * s, 0.4 * s); for (let i = 0; i < 3; i++) c.cone([0x2f8f5b, 0x3aa066, 0x49b274][i]!, at(0, 0.72 + i * 0.42, 0), (0.62 - i * 0.14) * s, 0.72 * s); }
  if (k === 'barn') { c.box(0xe2493f, at(0, 0.65, 0), [1.7 * s, 1.3 * s, 1.2 * s], 0.05 * s).box(0xffffff, at(0, 0.45, 0.6), [0.7 * s, 0.86 * s, 0.05 * s], 0.02 * s).box(0xb93530, at(0, 0.42, 0.62), [0.58 * s, 0.76 * s, 0.05 * s], 0.02 * s).box(0xffffff, at(0, 1.12, 0.6), [0.34 * s, 0.28 * s, 0.05 * s], 0.02 * s); for (const d of [-1, 1]) c.box(0x6d4a42, at(d * 0.47, 1.52, 0), [1.18 * s, 0.13 * s, 1.36 * s], 0.05 * s, [0, 0, -d * 0.6]); const gb = new THREE.Shape(); gb.moveTo(-0.85, 0); gb.lineTo(0.85, 0); gb.lineTo(0, 0.58); gb.closePath(); const gg = new THREE.ExtrudeGeometry(gb, { depth: 1.16, bevelEnabled: false }); gg.translate(0, 0, -0.58); c.add(gg, 0xe2493f, at(0, 1.26, 0), s).cyl(0xdfe6ee, at(1.25, 0.8, -0.1), 0.34 * s, 0.34 * s, 1.6 * s).ball(0xc7d2de, at(1.25, 1.6, -0.1), [0.35 * s, 0.26 * s, 0.35 * s]); }
  if (k === 'palm') { for (let i = 0; i < 7; i++) c.cyl(i % 2 ? 0xa9764a : 0x9a693f, at(Math.sin(i * 0.22) * 0.22, 0.12 + i * 0.22, 0), 0.085 * s, 0.11 * s, 0.24 * s); for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28; c.ball(i % 2 ? 0x4fb457 : 0x3da24d, at(0.22 + Math.cos(a) * 0.42, 1.62, Math.sin(a) * 0.42), [0.48 * s, 0.055 * s, 0.14 * s], [0, -a, -0.38]); } c.bit(0x8a5a30, at(0.14, 1.5, 0.12), 0.09 * s).bit(0x8a5a30, at(0.32, 1.5, 0.1), 0.09 * s); }
  if (k === 'cactus') { c.cap(0x4fae68, at(0, 0.55, 0), 0.17 * s, 0.8 * s); for (const d of [-1, 1]) c.cap(0x4fae68, at(d * 0.26, 0.55 + d * 0.1, 0), 0.085 * s, 0.2 * s, [0, 0, Math.PI / 2]).cap(0x4fae68, at(d * 0.38, 0.75 + d * 0.1, 0), 0.085 * s, 0.26 * s); c.bit(0xff7fb0, at(0, 1.15, 0.05), 0.09 * s); }
  if (k === 'hill') c.ball(hill, at(0, -0.2, 0), [2.4 * s, 1.5 * s, 1.2 * s]);
  if (k === 'dune') c.ball(hill, at(0, -0.3, 0), [2.8 * s, 1.2 * s, 1.2 * s]);
  if (k === 'flower') for (let j = 0; j < 3; j++) { const h = [0xff6f9f, 0xffd23d, 0xffffff][(j + Math.floor(Math.abs(x) * 7)) % 3]!, dx = j * 0.34 - 0.34, dz = (j % 2) * 0.24; c.cyl(0x4a9f48, at(dx, 0.14, dz), 0.018 * s, 0.018 * s, 0.28 * s); for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; c.bit(h, at(dx + Math.cos(a) * 0.075, 0.31 + Math.sin(a) * 0.045, dz + Math.sin(a) * 0.06), [0.055 * s, 0.045 * s, 0.05 * s]); } c.bit(0xffa62e, at(dx, 0.33, dz + 0.03), 0.045 * s); }
  if (k === 'rock') c.ball(0xb9bccb, at(0, 0.12, 0), [0.42 * s, 0.3 * s, 0.32 * s]).ball(0xa8abbc, at(0.34, 0.06, 0.1), [0.22 * s, 0.17 * s, 0.2 * s]);
  if (k === 'mush') { c.cyl(0xfff1dc, at(0, 0.22, 0), 0.12 * s, 0.17 * s, 0.46 * s).ball(0xff5f6d, at(0, 0.5, 0), [0.42 * s, 0.3 * s, 0.42 * s]).ball(0xffe9d0, at(0, 0.41, 0), [0.38 * s, 0.1 * s, 0.38 * s]); for (const [dx, dy, dz] of [[0, 0.77, 0.1], [0.24, 0.63, 0.22], [-0.23, 0.65, 0.2]] as const) c.bit(0xffffff, at(dx, dy, dz), 0.075 * s); }
  if (k === 'fence') for (let i = -2; i <= 2; i++) { c.box(0xfffaf0, at(i * 0.34, 0.26, 0), [0.11 * s, 0.52 * s, 0.06 * s], 0.03 * s); if (i < 2) c.box(0xfffaf0, at(i * 0.34 + 0.17, 0.3, -0.02), [0.36 * s, 0.07 * s, 0.04 * s], 0.015 * s); }
}
export function cloud(s = 1, c = 0xffffff): THREE.Mesh { const k = new Clay(); k.ball(c, [0, 0, 0], [0.62 * s, 0.42 * s, 0.4 * s]).ball(c, [-0.55 * s, -0.1 * s, 0], [0.42 * s, 0.3 * s, 0.3 * s]).ball(c, [0.55 * s, -0.08 * s, 0], [0.46 * s, 0.32 * s, 0.32 * s]).ball(c, [0.15 * s, 0.18 * s, -0.05], [0.42 * s, 0.34 * s, 0.3 * s]); const m = k.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: c, emissiveIntensity: 0.34, fog: false })); m.castShadow = false; m.receiveShadow = false; return m; }
/** Un point dans le ciel, à la distance d de la caméra. */
export function air(nx: number, ny: number, d: number): THREE.Vector3 { const p = new THREE.Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize(); return camera.position.clone().addScaledVector(p, d / Math.max(0.3, p.dot(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)))); }

export interface Slot { x: number; y: number; s: number }
export class Stage {
  root = new THREE.Group(); play = new THREE.Group(); guide!: Toy; q: string[] = []; target: Toy | null = null; helpAt = 0; tick: (t: number, dt: number) => void; mine: Toy[] = []; stars: THREE.Mesh[] = []; fns: Array<(t: number, dt: number) => void> = [];
  constructor(public id: string, guide = true) {
    newScope(); clearTaps(); frame(); const th = THEMES[id]!; sky(...th.sky, th.light ?? 1); scene.add(this.root); this.root.add(this.play);
    resetShot(); flat.on = true; blobs.visible = true;
    const back = G(0, V.tall ? 0.44 : 0.5).z, R = V.tall ? 7.5 : 15, pts = [[0, 0], [R - 0.5, 0], [R - 0.2, -0.06], [R - 0.03, -0.25], [R, -0.6], [R - 0.3, -3]].map(([x, y]) => new THREE.Vector2(x, y));
    const gg = new THREE.LatheGeometry(pts.reverse(), 90); gg.translate(0, 0, back + R); const land = new THREE.Mesh(gg, groundMat(th.ground, th.patch)); land.receiveShadow = true; this.root.add(land);
    const c = new Clay(), W = span(new THREE.Vector3(0, 0, back), 1), u = V.tall ? 0.72 : 0.92, edge = (x: number) => back + R - Math.sqrt(Math.max(0, R * R - x * x)), H = new THREE.Color(th.hill), far = (k: number) => H.clone().lerp(new THREE.Color(th.sky[1]), k).getHex();
    // lointain : montagnes bleutées, collines boisées, puis arbres et buissons au bord
    if (th.sea) { const w = new THREE.PlaneGeometry(90, 60); w.rotateX(-Math.PI / 2); const m = new THREE.Mesh(w, waterMat(0x1fa9d6, 0x64dcec, 0.55)); m.position.set(0, -0.62, back - 24); this.root.add(m); }
    for (const [d, s, k] of [[-1.5, 1.5, 0.62], [-0.35, 1.15, 0.72], [0.55, 1.6, 0.66], [1.5, 1.25, 0.6]] as const) c.ball(far(th.sea ? 0.45 : k), [d * W, th.sea ? -1.5 : -1.1, back - 7.5], [(V.tall ? 3.1 : 5) * s, (th.sea ? 1.5 : V.tall ? 3.1 : 1.75) * s, 1.4]);
    if (!th.sea) for (const [d, s] of [[-0.95, 1], [0.86, 1.2], [0.08, 0.8], [-0.42, 0.62]] as const) { c.ball(far(0.12), [d * W, edge(d * W) < back + 3 ? -0.55 : -0.8, back - 2.1 - s * 0.4], [2.3 * s * u, 1.55 * s * u, 1]); if (th.wood) for (let i = 0; i < 4; i++) decorBit(c, th.wood, d * W + (i - 1.5) * 0.62 * s * u, back - 2 - s * 0.4, 0.42 * u, 1.42 * s * u - 0.62 - Math.abs(i - 1.5) * 0.2, th.hill); }
    const list = th.decor.filter(k => k !== 'hill' && k !== 'dune'); list.forEach((k, n) => { const x = (-0.88 + ((n + 0.5) / list.length) * 1.76 + (Math.random() - 0.5) * 0.1) * W; decorBit(c, k, x, edge(x) + 0.55, (k === 'barn' ? 1.12 : 0.92 + Math.random() * 0.24) * u); });
    const bush = new THREE.Color(th.patch).lerp(H, 0.55); if (th.bush !== false) for (let i = 0; i < 15; i++) { const x = (-1.05 + (i / 14) * 2.1) * W, r = 0.2 + ((i * 37) % 10) / 34, z = edge(x) + 0.12; c.ball(bush.clone().offsetHSL(0, 0, ((i * 7) % 5) / 90).getHex(), [x, r * 0.3, z], [r * 1.5, r, r]); }
    const g = c.mesh(); g.castShadow = false; this.root.add(g);
    // herbe courte partout, haute sur les bords ; fleurs hors de la zone de jeu
    const tall = V.tall, blades: Spot[] = [], petals: Spot[] = [], stones: Spot[] = [], N = th.grass ?? 520;
    for (let i = 0; i < N; i++) { const nx = -1.15 + Math.random() * 2.3, ny = -1.02 + Math.random() * (tall ? 1.5 : 1.55), p = G(nx, ny); if (p.z < edge(p.x) + 0.25) continue; const rim = Math.max(Math.abs(nx), ny > 0 ? ny * 1.7 : -ny * 1.02); blades.push({ p, s: (0.2 + Math.random() * 0.14) * (1 + Math.max(0, rim - 0.72) * 2.4) }); }
    for (let i = 0; i < 9; i++) { const side = i % 2 ? 1 : -1, p = G(side * (0.8 + Math.random() * 0.18), -0.85 + Math.random() * 1.2); if (p.z > edge(p.x) + 0.3) petals.push({ p, s: 0.62 + Math.random() * 0.3 }); }
    for (let i = 0; i < 26; i++) { const x = (-1 + Math.random() * 2) * W; petals.push({ p: new THREE.Vector3(x, 0, edge(x) + 0.35 + Math.random() * 0.7), s: 0.42 + Math.random() * 0.25 }); }
    if (th.stones) for (let i = 0; i < 22; i++) { const p = G(-1 + Math.random() * 2, -1 + Math.random() * 1.4); if (p.z > edge(p.x) + 0.3) stones.push({ p, s: 0.3 + Math.random() * 0.5 }); }
    this.root.add(this.lawn = grass(blades, new THREE.Color(th.ground).multiplyScalar(0.97).getHex(), new THREE.Color(th.patch).lerp(H, 0.25).getHex())); if (th.bloom !== false) this.root.add(flowers(petals)); if (stones.length) this.root.add(pebbles(stones, th.stones!));
    if (!th.stars) { const s = sunGlow(9); s.position.copy(air(0.62, 0.86, 24)); this.root.add(s); }
    const mt = motes(th.stars ? 34 : 22, [W * 2.4, 3.6, 11], th.stars ? 0xffe98a : 0xffffff, th.stars ? 0.24 : 0.11, !!th.stars); mt.o.position.z = 1; this.root.add(mt.o); const life: Array<(t: number, dt: number) => void> = [mt.tick];
    if (!th.stars) { [0xff8fc0, 0xffc93d, 0x8fc7ff].slice(0, tall ? 2 : 3).forEach((h, i) => { const b = butterfly(h, G(i % 2 ? 0.55 : -0.5, 0.34 - i * 0.1, 0.9).setY(1 + i * 0.25)); this.root.add(b.o); life.push(b.tick); }); const bi = birds(air(0, 0.8, 26), span(air(0, 0.8, 26), 1)); this.root.add(bi.o); life.push(t => bi.tick(t)); }
    const gd = new Garden(this.root); life.push((t, dt) => gd.tick(t, dt)); onAny.ground = p => { if (p.z > edge(p.x) + 0.2) { gd.plant(p); sfx.flower(); } else sfx.tap(); };
    const cl: Array<[THREE.Mesh, number, number]> = []; for (let i = 0; i < (th.clouds ?? 0); i++) { const s = 0.75 + Math.random() * 0.6, m = cloud(s, th.stars ? 0xcfc4ff : 0xffffff); m.position.copy(air(-0.9 + (i / (th.clouds! - 1 || 1)) * 1.8, 0.6 + (i % 3) * 0.1, 21)); this.root.add(m); cl.push([m, m.position.x, i]); }
    if (th.stars) for (let i = 0; i < 16; i++) { const s = new Clay(); s.bit(0xfff3b0, [0, 0, 0], 0.05 + Math.random() * 0.05); const m = s.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })); m.castShadow = false; m.position.copy(air(-0.95 + Math.random() * 1.9, 0.58 + Math.random() * 0.4, 18)); this.root.add(m); this.stars.push(m); }
    this.tick = (t, dt) => {
      cl.forEach(([m, x, i]) => { m.position.x = x + Math.sin(t * 0.12 + i * 2) * 0.7; m.position.y += Math.sin(t * 0.8 + i) * 0.0009; }); this.stars.forEach((m, i) => m.scale.setScalar((m.userData['off'] ? 0.15 : 1) * (0.75 + Math.sin(t * 2 + i) * 0.25)));
      this.fns.forEach(f => f(t, dt)); life.forEach(f => f(t, dt));
      if (lastTouch > this.seenTouch) { this.seenTouch = lastTouch; this.nags = 0; } const idle = time() - Math.max(lastTouch, this.helpAt); if (idle > (baby() ? 5.5 : 7) && this.q.length && this.nags < 5 && !talking()) { this.nags++; this.helpAt = time();   // personne ne touche : on rappelle, puis on se tait
        void say(this.q); if (this.target) this.target.energy = 1; }
    };
    ticks.add(this.tick);
    if (guide) { this.guide = fennou(); const p = G(0, V.tall ? -0.86 : -0.78); p.x = -span(p, 1) + 0.8; this.guide.root.position.copy(p); this.guide.root.rotation.y = 0.35; this.root.add(this.guide.root); toys.add(this.guide); this.mine.push(this.guide); talker.t = this.guide; void popIn(this.guide.root, V.tall ? 0.8 : 0.95); this.guideTap(); }
  }
  lawn!: THREE.InstancedMesh; nags = 0; seenTouch = 0;
  /** Tond l'herbe sous un objet posé à plat (nappe) : rien ne le traverse. */
  mow(x: number, z: number, w: number, d: number): void { const m = new THREE.Matrix4(), e = m.elements, o = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < this.lawn.count; i++) { this.lawn.getMatrixAt(i, m); if (Math.abs(e[12]! - x) < w / 2 + 0.12 && Math.abs(e[14]! - z) < d / 2 + 0.12) this.lawn.setMatrixAt(i, o); } this.lawn.instanceMatrix.needsUpdate = true; }
  guideTap(): void { if (this.guide) addTap({ o: this.guide.root, r: 0.5, y: 0.7, pr: -0.35, on: () => { this.guide.energy = 1; sfx.hop(); if (this.q.length) void say(this.q); } }); }
  /** Pose un jouet : nx, ny = où sur l'écran ; size = taille en unités 3D. */
  put(t: Toy | string, nx: number, ny: number, size: number, y = 0, delay = 0): Toy { const k = typeof t === 'string' ? make(t) : t; k.root.position.copy(G(nx, ny)).setY(y); k.root.rotation.y = -k.root.position.x * 0.07; this.add(k); k.root.scale.setScalar(0.001); void (async () => { if (delay) await wait(delay); sfx.pop(); await popIn(k.root, size); })().catch(() => {}); return k; }
  add(k: Toy): Toy { this.play.add(k.root); toys.add(k); this.mine.push(k); return k; }
  drop(k: Toy): void { toys.delete(k); this.mine = this.mine.filter(m => m !== k); dispose(k.root); }
  /** n emplacements bien répartis, selon téléphone (haut) ou tablette (large). */
  grid(n: number, top = 0.3, bottom = -0.44): Slot[] {
    const cols = V.tall ? (n <= 2 ? n : n <= 4 ? 2 : 3) : n <= 5 ? n : Math.ceil(n / 2), rows = Math.ceil(n / cols), out: Slot[] = [], w = Math.min(1.84 / cols, V.tall ? 0.94 : 0.56), h = (top - bottom) / rows;
    for (let i = 0; i < n; i++) { const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols, y = rows === 1 ? (top + bottom) / 2 - 0.13 : top - (r + 0.86) * h, p = G(0, y); out.push({ x: ((i % cols) - (inRow - 1) / 2) * w + (!V.tall && rows === 2 && inRow === cols ? (r ? -0.2 : 0.2) * w : 0), y, s: Math.min(span(p, w) * 0.8, V.tall ? [0, 2.1, 1.75, 1.35, 1.1][rows]! : [0, 2.3, 1.22, 0.95][rows]!) }); }
    return out;
  }
  ask(keys: string | string[]): void { this.q = Array.isArray(keys) ? keys : [keys]; this.helpAt = time(); void say(this.q); }
  tap(t: Toy, on: (t: Toy) => void, r = 0.55, x: Partial<Tap> = {}): Tap { return addTap({ o: t.root, r: r * t.root.scale.x > 0.1 ? r * t.root.scale.x : r * 1.4, on: () => on(t), ...x }); }
  /** Bonne réponse : tout le monde fête. Une langue à la fois, le prénom de temps en temps. */
  async win(p?: THREE.Vector3, big = false): Promise<void> {
    this.q = []; this.target = null; sfx.good(); this.mine.forEach(k => { k.energy = Math.max(k.energy, 1); }); void dolly({ z: -0.9 }, 900); if (p) burst(p.clone().setY(p.y + 0.9), 26, 1.1); if (big) confetti(50);
    const named = Math.random() < 0.3 && S.name ? sayName('bravo') : Promise.resolve(false);
    await Promise.race([named.then(ok => (ok ? undefined : say(one(['bravo1', 'bravo2', 'bravo3', 'bravo4', 'bravo5']), { short: true }))), wait(2600)]); await wait(200);
  }
  /** Réussite douce, pour le soir. */
  async win2(): Promise<void> { sfx.star(); this.guide.energy = 0.6; await wait(700); }
  /** Fait place nette pour la manche suivante. */
  async clear(): Promise<void> {
    clearTaps(); this.guideTap(); this.fns = []; this.q = []; this.target = null; const old = [...this.play.children]; old.forEach(o => { void popOut(o); }); await wait(260);
    for (const k of [...this.mine]) if (k !== this.guide) { toys.delete(k); } this.mine = this.guide ? [this.guide] : []; old.forEach(dispose);
  }
  leave(): void { newScope(); hush(); micOff(); clearTaps(); onAny.ground = null; flat.on = false; resetShot(); ticks.delete(this.tick); this.mine.forEach(k => toys.delete(k)); talker.t = null; dispose(this.root); touched(); }
}
