// MON MONDE — l'accueil : une petite planète qu'on fait tourner du doigt. Chaque maison est un jeu.
// Elle grandit avec lui : chaque partie finie y fait pousser quelque chose de nouveau.
import * as THREE from 'three';
import { scene, sky, camera, V, toys, ticks, addTap, clearTaps, newScope, onAny, popIn, tw, wait, ease, burst, confetti, dispose, talker, lastTouch, time, touched } from './engine.ts';
import { Clay, make, fennou, GLOSS, PASTEL, animate, type Toy } from './toys.ts';
import { decorBit, cloud } from './stage.ts';
import { PLACES } from './words.ts';
import { S, save, tired } from './store.ts';
import { say, sayName, sfx, talking, setMood } from './audio.ts';
void animate;

const R = 4.6, N = PLACES.length, STEP = (Math.PI * 2) / N;
type V3 = [number, number, number];
const BUILD: Record<string, (c: Clay) => void> = {
  ferme: c => decorBit(c, 'barn', -0.2, 0, 0.78),
  miam: c => { c.cyl(0xffffff, [0, 0.42, 0], 0.62, 0.62, 0.08).cyl(0xc98a55, [0, 0.2, 0], 0.08, 0.12, 0.44).cyl(0xffffff, [0, 0.95, 0], 0.03, 0.03, 1.1); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28; c.ball(i % 2 ? 0xffffff : 0xff6a6a, [Math.cos(a) * 0.42, 1.42, Math.sin(a) * 0.42], [0.36, 0.13, 0.24], [0, -a, -0.32]); } c.ball(0xff6a6a, [0, 1.55, 0], [0.4, 0.12, 0.4]).ball(0xff4a4a, [0.25, 0.55, 0.3], 0.13).ball(0xff9a2e, [-0.22, 0.55, 0.34], 0.12).ball(0xffd93d, [0.02, 0.53, 0.42], [0.17, 0.07, 0.07]); },
  bulles: c => { c.cyl(0x6fd3ea, [0, 0.3, 0], 0.42, 0.36, 0.6).cyl(0xff86b8, [0, 0.64, 0], 0.32, 0.4, 0.14).cyl(0xffffff, [0, 0.33, 0], 0.425, 0.4, 0.14); c.cap(0xffc93d, [0.1, 0.98, 0], 0.045, 0.5).ring(0xffc93d, [0.1, 1.44, 0], 0.2, 0.045); for (const [x, y, z, r, h] of [[-0.5, 1.1, 0, 0.2, 0xbdefff], [0.56, 1.2, 0.1, 0.25, 0xffd3ee], [-0.3, 1.6, 0.1, 0.15, 0xfff0b8], [0.36, 1.74, 0, 0.12, 0xd5ccff], [-0.62, 0.55, 0.2, 0.14, 0xffd3ee]] as const) c.ball(h, [x, y, z], r).bit(0xffffff, [x - r * 0.35, y + r * 0.4, z + r * 0.75], r * 0.2); },
  miroir: c => { c.box(0xffc93d, [0, 0.12, 0], [0.8, 0.2, 0.5], 0.08).cyl(0xffc93d, [0, 0.35, 0], 0.07, 0.07, 0.3).add(new THREE.TorusGeometry(0.52, 0.1, 14, 40), 0xff86b8, [0, 1.02, 0], [1, 1.16, 1]).ball(0xd8f3ff, [0, 1.02, -0.02], [0.5, 0.58, 0.05]).ball(0xffffff, [-0.17, 1.2, 0.03], [0.07, 0.19, 0.01], [0, 0, -0.5]); for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + 0.5; c.bit(0xffffff, [Math.cos(a) * 0.52, 1.02 + Math.sin(a) * 0.6, 0.09], 0.05); } },
  cachette: c => { c.add(new THREE.ConeGeometry(0.78, 1.45, 7), 0xffd9a0, [0, 0.72, 0]); for (let i = 0; i < 3; i++) c.add(new THREE.ConeGeometry(0.79 - i * 0.22, 0.12, 7, 1), [0xff6a6a, 0x35b6a6, 0xffc93d][i]!, [0, 0.12 + i * 0.42, 0], [1.02, 1, 1.02]); c.ball(0x6d4a3a, [0, 0.38, 0.5], [0.24, 0.44, 0.16], [-0.42, 0, 0]); for (const s of [-1, 1]) c.cap(0x9a6a44, [s * 0.06, 1.5, 0], 0.025, 0.24, [0, 0, s * 0.4]); decorBit(c, 'flower', 0.72, 0.4, 0.8); },
  train: c => { c.box(0xffe6c2, [-0.05, 0.5, -0.3], [1.2, 0.8, 0.6], 0.06).box(0x3d8bff, [-0.05, 1, -0.2], [1.5, 0.14, 1], 0.06).box(0x8a5a3c, [-0.05, 0.36, 0.02], [0.28, 0.54, 0.05], 0.02).cyl(0xffffff, [-0.05, 1.28, 0], 0.22, 0.22, 0.08, [Math.PI / 2, 0, 0]).box(0x34323f, [-0.05, 1.33, 0.05], [0.03, 0.12, 0.02], 0.009).box(0x34323f, [0, 1.28, 0.05], [0.11, 0.03, 0.02], 0.009); for (const s of [-1, 1]) c.box(0x9fdcff, [-0.05 + s * 0.4, 0.55, 0.01], [0.24, 0.26, 0.04], 0.018); c.box(0xff5a5a, [0.2, 0.2, 0.5], [0.7, 0.24, 0.34], 0.06).cyl(0xffc93d, [0.4, 0.4, 0.5], 0.13, 0.13, 0.4, [0, 0, Math.PI / 2]).box(0xff5a5a, [0, 0.44, 0.5], [0.28, 0.34, 0.34], 0.05).cyl(0x34323f, [0.48, 0.6, 0.5], 0.06, 0.045, 0.16); for (const x of [-0.02, 0.22, 0.44]) c.cyl(0x34323f, [x, 0.09, 0.68], 0.09, 0.09, 0.06, [Math.PI / 2, 0, 0]); },
  musique: c => { c.box(0xffffff, [0, 0.42, 0], [1.25, 0.28, 0.72], 0.08).box(0x7a5cf0, [0, 0.62, -0.22], [1.3, 0.62, 0.3], 0.08); for (let i = 0; i < 7; i++) c.box(PASTEL[i % 8]!, [-0.48 + i * 0.16, 0.585, 0.17], [0.135, 0.06, 0.4], 0.02); for (const s of [-1, 1]) c.cyl(0x7a5cf0, [s * 0.5, 0.15, 0.2], 0.06, 0.05, 0.32); c.ball(0xffc93d, [-0.28, 1.22, 0], [0.13, 0.1, 0.09]).cap(0xffc93d, [-0.17, 1.44, 0], 0.028, 0.38).box(0xffc93d, [-0.07, 1.6, 0], [0.22, 0.09, 0.06], 0.025, [0, 0, -0.4]).ball(0xff6fa8, [0.33, 1.42, 0], [0.12, 0.095, 0.09]).cap(0xff6fa8, [0.43, 1.63, 0], 0.026, 0.36); },
  formes: c => { c.box(0x3d8bff, [-0.36, 0.3, 0], [0.6, 0.6, 0.6], 0.09).box(0xffc93d, [0.34, 0.3, 0.05], [0.6, 0.6, 0.6], 0.09).box(0xff5a5a, [-0.02, 0.88, 0], [0.56, 0.56, 0.56], 0.09).ball(0xffffff, [-0.36, 0.3, 0.29], [0.18, 0.18, 0.04]).cone(0x46c26a, [-0.02, 1.38, 0], 0.32, 0.46); c.add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 3), 0xffffff, [0.34, 0.28, 0.345], 1, [Math.PI / 2, 0, 0]).box(0xffffff, [-0.02, 0.88, 0.275], [0.26, 0.26, 0.04], 0.018); },
  oeufs: c => { c.ring(0xb98149, [0, 0.16, 0], 0.55, 0.19, [Math.PI / 2, 0, 0]).ring(0xd6a065, [0, 0.3, 0], 0.56, 0.12, [Math.PI / 2, 0, 0]).cyl(0x9c6a3a, [0, 0.12, 0], 0.5, 0.5, 0.18); for (const [x, z, h, y] of [[-0.24, 0.14, 0xff7a7a, 0.48], [0.25, 0.12, 0x4a9bff, 0.48], [0, -0.2, 0xffc93d, 0.62]] as const) { c.ball(h, [x, y, z], [0.24, 0.32, 0.24], [0, 0, -x * 0.5]); for (let i = 0; i < 5; i++) c.bit(0xffffff, [x + Math.cos(i * 1.4) * 0.16, y + Math.sin(i * 1.4) * 0.2, z + 0.17], 0.035); } },
  dessin: c => { for (const s of [-1, 1]) c.cap(0xc98a55, [s * 0.36, 0.55, -0.1], 0.045, 1.2, [0.08, 0, s * 0.14]); c.box(0xffffff, [0, 0.86, 0.04], [1, 0.86, 0.07], 0.03, [-0.12, 0, 0]); const p: V3[] = [[-0.25, 0.75, 0.1], [0.02, 0.98, 0.075], [0.26, 0.76, 0.1]]; p.forEach((q, i) => c.ball([0xff5a7a, 0x3d8bff, 0x46c26a][i]!, q, [0.13, 0.13, 0.025])); c.box(0xc98a55, [0, 0.4, 0.13], [1.06, 0.07, 0.16], 0.03); c.cap(0xffc93d, [0.62, 0.62, 0.18], 0.085, 0.72, [0, 0, -0.35]).cone(0xffe0bd, [0.8, 1.09, 0.18], 0.085, 0.2, [0, 0, -0.35]); },
  dodo: c => { c.ball(0x7f8ce8, [0, 0.42, 0], [0.72, 0.62, 0.62]).ball(0x6472d8, [0, 0.98, 0], [0.42, 0.28, 0.42]).cone(0x6472d8, [0.12, 1.3, 0], 0.26, 0.6, [0, 0, -0.35]).ball(0xfff3b0, [0.26, 1.58, 0], 0.12).ball(0x4a4a90, [0, 0.3, 0.52], [0.2, 0.32, 0.14]); for (const s of [-1, 1]) c.ball(0xffe78a, [s * 0.4, 0.5, 0.46], [0.12, 0.12, 0.06]); for (let i = 0; i <= 10; i++) { const a = 1 + (i / 10) * 4.2; c.bit(0xffe27a, [Math.cos(a) * 0.17 - 0.68, 1.35 + Math.sin(a) * 0.18, 0], 0.03 + 0.05 * Math.sin((i / 10) * 3.14)); } },
};
/** Ce qui pousse sur la planète, dans l'ordre. Après la liste, on recommence avec d'autres couleurs. */
const GIFTS = ['fleur', 'papillon', 'arbre', 'lapin', 'ballon', 'oiseau', 'maison', 'chat', 'fleur', 'grenouille', 'voiture', 'mouton', 'arbre', 'canard', 'fusee', 'chien', 'abeille', 'tortue', 'bus', 'girafe', 'arbre', 'elephant', 'bateau', 'lion', 'cadeau', 'singe', 'avion', 'chameau', 'soleil', 'ours', 'cheval', 'etoile', 'poule', 'lune', 'vache', 'coeur'];
const onBall = (a: number, lat: number, r = R): THREE.Vector3 => new THREE.Vector3(Math.sin(a) * Math.cos(lat) * r, Math.cos(a) * Math.cos(lat) * r, Math.sin(lat) * r);
/** Les lacs : rien n'y pousse. */
const PONDS = [[0.28, 0.75, 1.1], [2.2, 0.8, 1.3], [4.1, 0.7, 1], [5.4, 0.95, 0.9]] as const;
const wet = (a: number, lat: number, m = 0.4) => PONDS.some(([x, l, s]) => onBall(a, lat).distanceTo(onBall(x, l)) < s + m);
const UP = new THREE.Vector3(0, 1, 0);
const stand = (o: THREE.Object3D, p: THREE.Vector3) => { o.position.copy(p); o.quaternion.setFromUnitVectors(UP, p.clone().normalize()); };
let turnAt = 0;   // la planète garde sa position d'une visite à l'autre

export class Planet {
  root = new THREE.Group(); ball = new THREE.Group(); guide: Toy; a = turnAt; va = 0; mine: Toy[] = []; tick: (t: number, dt: number) => void; dragging = false; aim: number | null = null; busy = false; helpAt = time(); label = document.getElementById('label')!; cur = -1; places: THREE.Group[] = [];
  constructor(public go: (id: string) => void) {
    newScope(); clearTaps(); const h = new Date().getHours(), night = tired(), ev = h >= 18 || h < 6; setMood(night ? 'night' : 'day');
    if (night) sky('#0c1038', '#25296a', '#5a4d9c', 0.55); else if (ev) sky('#3b2f86', '#d06ca0', '#ffc48f', 0.88); else if (h < 10) sky('#5cb8ff', '#ffd9c2', '#fff0c9'); else sky('#2f9bff', '#8fd3ff', '#e8f8ff');
    scene.add(this.root); this.root.add(this.ball); const top = V.tall ? 0.1 : 0.15; this.root.position.y = top - R;
    const c = new Clay(); c.add(new THREE.SphereGeometry(R, 72, 54), 0x86d463); let seed = 7; const rn = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const patch = (hex: number, a: number, lat: number, s: number, up = 0.012) => { const p = onBall(a, lat, R), g = new THREE.SphereGeometry(R + up, 24, 10, 0, 6.2832, 0, s / R); const q = new THREE.Quaternion().setFromUnitVectors(UP, p.normalize()); g.applyQuaternion(q); c.add(g, hex); };
    for (let i = 0; i < 26; i++) patch([0x79c957, 0x94df70, 0x6fbf50][i % 3]!, rn() * 6.28, (rn() - 0.5) * 2.4, 0.4 + rn() * 0.8, 0.01 + i * 0.0006);
    for (const [a, l, s] of PONDS) { patch(0xf6dfa4, a, l, s + 0.16, 0.028); patch(0x4fc3ee, a, l, s, 0.034); patch(0x7fd8f7, a + 0.02, l + 0.02, s * 0.6, 0.038); }
    for (let i = 0; i < 90; i++) patch(0xf3dba2, (i / 90) * 6.2832, 0.235 + Math.sin(i * 0.42) * 0.035, 0.17, 0.045);   // le chemin de maison en maison
    this.ball.add(c.mesh()); const d = new Clay();
    for (let i = 0; i < 46; i++) { const a = rn() * 6.2832, lat = i % 3 ? 0.55 + rn() * 0.75 : -0.35 - rn() * 0.5, k = ['tree', 'flower', 'pine', 'flower', 'rock', 'mush', 'palm'][i % 7]!, near = Math.abs(((a / STEP) % 1) - 0.5) < 0.24; if ((lat < 0 && !near) || wet(a, lat)) continue; const e = new Clay(); decorBit(e, k, 0, 0, k === 'flower' ? 0.95 : 0.34 + rn() * 0.2); const p = onBall(a, lat, R), q = new THREE.Quaternion().setFromUnitVectors(UP, p.clone().normalize()); e.g.forEach(g => { g.applyQuaternion(q); g.translate(p.x, p.y, p.z); d.g.push(g); }); }
    this.ball.add(d.mesh());
    PLACES.forEach((pl, i) => { const g = new THREE.Group(), k = new Clay(), b = new THREE.Group(); BUILD[pl.id]!(k); b.add(k.mesh(GLOSS)); g.add(b); stand(g, onBall(i * STEP, 0.02, R - 0.02)); g.scale.setScalar(V.tall ? 1.12 : 1.2); this.ball.add(g); this.places.push(g); addTap({ o: g, r: 1, y: 0.75, on: () => this.tapPlace(i) }); });
    for (let i = 0; i < Math.min(S.giftsSeen, 72); i++) this.gift(i);
    const clouds = Array.from({ length: 6 }, (_, i) => { const m = cloud(0.42 + (i % 3) * 0.12, night ? 0x8b8fd0 : 0xffffff), g = new THREE.Group(); m.position.set(0, R + 2.5 + (i % 2) * 0.75, -0.9); g.rotation.z = i * 1.05; g.add(m); this.root.add(g); return g; });
    if (night || ev) { const s = new Clay(); for (let i = 0; i < 60; i++) s.bit(0xfff6c8, [(rn() - 0.5) * 22, (rn() - 0.2) * 16, -9 - rn() * 3], 0.025 + rn() * 0.04); const m = s.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })); m.castShadow = false; m.position.y = R; this.root.add(m); }
    this.guide = fennou(); this.guide.root.position.set(0, R * Math.cos(0.3) - 0.0, R * Math.sin(0.3) + 0.12); this.guide.root.position.setLength(R + 0.02); this.guide.root.rotation.x = 0.16; this.root.add(this.guide.root); this.guide.root.scale.setScalar(V.tall ? 0.88 : 0.92); toys.add(this.guide); this.mine.push(this.guide); talker.t = this.guide; addTap({ o: this.guide.root, r: 0.42, y: 0.55, pr: 0.12, on: () => { this.guide.energy = 1.2; sfx.hop(); void this.hello(); } });
    this.view(1.6); void tw(1500, k => this.view(1.6 - 0.6 * k), ease.out);
    let last = 0; onAny.swipe = (dx, end) => { if (this.busy) return; if (end) { if (this.dragging) { this.dragging = false; this.aim = Math.round((this.a + this.va * 0.22) / STEP) * STEP; } return; } this.dragging = true; this.aim = null; const k = dx * (V.tall ? 0.95 : 1.5); this.a -= k; const n = performance.now(); this.va = -k / Math.max(0.012, (n - last) / 1000); last = n; };
    this.tick = (t, dt) => {
      if (!this.dragging && this.aim !== null) { const e = this.aim - this.a; this.a += e * Math.min(1, dt * 6); if (Math.abs(e) < 0.002) this.aim = null; }
      this.ball.rotation.z = this.a; turnAt = this.a; const sp = Math.abs(this.a - (this.tick as unknown as { p?: number }).p!) / Math.max(dt, 0.001); (this.tick as unknown as { p: number }).p = this.a; const walk = Math.min(1, sp * 1.4) || 0;
      this.guide.root.rotation.y += ((this.aim !== null || this.dragging ? Math.sign((this.aim ?? this.a + this.va) - this.a) * 0.8 : 0) - this.guide.root.rotation.y) * Math.min(1, dt * 6); this.guide.body.position.y += Math.abs(Math.sin(t * 13)) * 0.09 * walk;
      this.places.forEach((g, i) => { const near = 1 - Math.min(1, Math.abs(wrap(this.a - i * STEP)) / STEP); g.children[0]!.scale.setScalar(1 + near * 0.12 + Math.sin(t * 2.4 + i) * 0.012); g.children[0]!.rotation.y = Math.sin(t * 0.8 + i) * 0.12; });
      clouds.forEach((g, i) => { g.rotation.z += dt * 0.022 * (1 + (i % 3) * 0.4); });
      const c2 = ((Math.round(this.a / STEP) % N) + N) % N; if (c2 !== this.cur) { this.cur = c2; const p = PLACES[c2]!; this.label.innerHTML = S.lang === 'dz' ? `<b dir="rtl">${p.dz}</b>` : S.lang === 'fr' ? `<b>${p.fr}</b>` : `<b>${p.fr}</b><i dir="rtl">${p.dz}</i>`; if (this.dragging || this.aim !== null) sfx.tap(); }
      if (!this.busy && time() - Math.max(lastTouch, this.helpAt) > 9 && !talking()) { this.helpAt = time(); this.guide.energy = 1; this.aim = (Math.round(this.a / STEP) + 1) * STEP; void say(`p-${PLACES[((Math.round(this.a / STEP) + 1) % N + N) % N]!.id}`); }
    }; ticks.add(this.tick); this.label.hidden = false;
  }
  view(z: number): void { const d = (V.tall ? 13.6 : 12.4) * z, y = V.tall ? 0.9 : 1.05; camera.position.set(0, y + d * 0.2, d); camera.lookAt(0, V.tall ? -0.75 : 0.6, 0); camera.updateMatrixWorld(); }
  async hello(): Promise<void> { if (!(await sayName('hi'))) await say(tired() ? 'shh' : 'hello'); }
  gift(i: number): Toy {
    const id = GIFTS[i % GIFTS.length]!, t = make(id), ring = Math.floor(i / 12), a = (i % 12) * (Math.PI * 2 / 12) * 5 + 0.26 + ring * 0.17; let lat = 0.4 + (ring % 3) * 0.24; while (lat < 1.3 && wet(a, lat, 0.25)) lat += 0.08; const g = new THREE.Group(), fly = ['fusee', 'avion', 'soleil', 'lune', 'etoile', 'coeur', 'oiseau', 'papillon', 'abeille', 'ballon'].includes(id) && id !== 'ballon';
    stand(g, onBall(a, lat, R + (fly ? 0.55 : 0))); t.root.scale.setScalar(id === 'arbre' || id === 'maison' ? 0.72 : 0.56); t.root.rotation.x = -0.25; g.add(t.root); this.ball.add(g); toys.add(t); this.mine.push(t); addTap({ o: t.root, r: 0.3, pr: -0.25, on: () => { t.energy = 1; sfx.hop(); const w = id; void say(`n-${w}`); } }); return t;
  }
  tapPlace(i: number): void {
    if (this.busy) return; const off = wrap(i * STEP - this.a);
    if (tired() && PLACES[i]!.id !== 'dodo') { void say('shh', { short: true }); this.aim = this.a + wrap((N - 1) * STEP - this.a); return; }
    this.busy = true; this.aim = null; sfx.good(); this.guide.energy = 1; void say(`p-${PLACES[i]!.id}`); const a0 = this.a;
    void (async () => { if (Math.abs(off) > 0.02) await tw(280 + Math.abs(off) * 500, k => { this.a = a0 + off * k; }, ease.io); const g = this.places[i]!, s = g.scale.x; void tw(380, k => g.scale.setScalar(s * (1 + Math.sin(k * 3.14) * 0.22)), ease.lin); burst(new THREE.Vector3(0, 1.4, 0.4), 26, 1); await wait(330); await tw(480, k => this.view(1 - 0.62 * k), (k: number) => k * k); this.go(PLACES[i]!.id); })().catch(() => {});
  }
  /** Retour d'une partie : le cadeau pousse sous ses yeux. */
  async grow(): Promise<void> {
    if (S.giftsSeen >= S.gifts) return; this.busy = true; const i = S.giftsSeen; S.giftsSeen = S.gifts; save(); const t = this.gift(i), g = t.root.parent!, ang = Math.atan2(g.position.x, g.position.y), s = t.root.scale.x; t.root.scale.setScalar(0.001);
    await wait(900); void say('grew'); const a0 = this.a, off = wrap(ang - a0); await tw(700, k => { this.a = a0 + off * k; }, ease.io); const w = g.getWorldPosition(new THREE.Vector3()); burst(w, 40, 1.2); confetti(70); sfx.party(); await popIn(t.root, s * 2, 900); t.energy = 1.8; await wait(1700); await tw(500, k => t.root.scale.setScalar(s * (2 - k))); this.aim = Math.round(this.a / STEP) * STEP; this.busy = false; this.helpAt = time();
  }
  leave(): void { newScope(); clearTaps(); onAny.swipe = null; ticks.delete(this.tick); this.mine.forEach(k => toys.delete(k)); talker.t = null; this.label.hidden = true; dispose(this.root); touched(); }
}
const wrap = (x: number) => { x %= Math.PI * 2; return x > Math.PI ? x - Math.PI * 2 : x < -Math.PI ? x + Math.PI * 2 : x; };
