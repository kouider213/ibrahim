// MON MONDE — tous les personnages et objets en 3D, sculptés par le code comme des jouets en vinyle doux.
// Chaque jouet : pieds à y=0, regarde vers +z, tient dans ~1 unité.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { word } from './words.ts';
import { photos } from './store.ts';

type V3 = [number, number, number];
const mat = (o: THREE.MeshStandardMaterialParameters = {}) => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.5, ...o });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float fz = pow(1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 2.6); outgoingLight += diffuseColor.rgb * fz * 0.24;\n#include <opaque_fragment>'); };
  return m;
};
export const TOY = mat(), GLOSS = mat({ roughness: 0.16, envMapIntensity: 1.1 });
const SPH = new THREE.SphereGeometry(1, 28, 20), SPL = new THREE.SphereGeometry(1, 14, 10);
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

/** Pâte à modeler : on ajoute des morceaux colorés, on obtient UN seul objet (léger pour le téléphone). */
export class Clay {
  g: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, c: number, p: V3 = [0, 0, 0], s: V3 | number = 1, r: V3 = [0, 0, 0]): this {
    const g = geo.index ? geo.clone() : geo.clone(); if (!g.index) g.setIndex([...Array(g.attributes['position']!.count).keys()]);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    const sc: V3 = typeof s === 'number' ? [s, s, s] : s;
    g.applyMatrix4(_m.compose(new THREE.Vector3(...p), _q.setFromEuler(_e.set(...r)), new THREE.Vector3(...sc)));
    _c.setHex(c); const n = g.attributes['position']!.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.clearGroups(); this.g.push(g); return this;
  }
  ball(c: number, p: V3, s: V3 | number, r?: V3) { return this.add(SPH, c, p, s, r); }
  bit(c: number, p: V3, s: V3 | number, r?: V3) { return this.add(SPL, c, p, s, r); }
  cyl(c: number, p: V3, r1: number, r2: number, h: number, r?: V3) { return this.add(new THREE.CylinderGeometry(r1, r2, h, 22), c, p, 1, r); }
  cap(c: number, p: V3, rad: number, len: number, r?: V3) { return this.add(new THREE.CapsuleGeometry(rad, len, 6, 14), c, p, 1, r); }
  cone(c: number, p: V3, rad: number, h: number, r?: V3) { return this.add(new THREE.ConeGeometry(rad, h, 20), c, p, 1, r); }
  box(c: number, p: V3, s: V3, round = 0.06, r?: V3) { return this.add(new RoundedBoxGeometry(s[0], s[1], s[2], 4, Math.min(round, Math.min(...s) / 2 - 0.001)), c, p, 1, r); }
  ring(c: number, p: V3, rad: number, tube: number, r?: V3, arc = Math.PI * 2) { return this.add(new THREE.TorusGeometry(rad, tube, 10, 26, arc), c, p, 1, r); }
  mesh(m: THREE.Material = TOY): THREE.Mesh { const x = new THREE.Mesh(mergeGeometries(this.g), m); x.castShadow = true; x.receiveShadow = true; return x; }
}
export interface Toy { id: string; root: THREE.Group; body: THREE.Group; head?: THREE.Object3D; eyes?: THREE.Object3D; ears?: THREE.Object3D[]; arms?: THREE.Object3D[]; tail?: THREE.Object3D; mouthO?: THREE.Object3D; spin?: THREE.Object3D[]; h: number; seed: number; energy: number; pose?: (t: Toy, time: number) => void }
const toy = (id: string, h = 1): Toy => { const root = new THREE.Group(), body = new THREE.Group(); body.rotation.set(-0.27, 0, 0, 'XYZ');   // légèrement renversé : le visage regarde la caméra, placée plus haut
  root.add(body); return { id, root, body, h, seed: Math.random() * 100, energy: 0 }; };

const BLK = 0x23202b, WHT = 0xffffff, PNK = 0xff9fb2;
function eyes(x: number, y: number, z: number, r = 0.068): THREE.Group {
  const g = new THREE.Group(); g.position.set(0, y, z);
  const c = new Clay(); for (const s of [-1, 1]) { c.bit(BLK, [s * x, 0, 0], [r, r * 1.14, r * 0.62]); c.bit(WHT, [s * x + r * 0.32, r * 0.42, r * 0.5], r * 0.32); c.bit(WHT, [s * x - r * 0.3, -r * 0.35, r * 0.52], r * 0.15); }
  g.add(c.mesh(GLOSS)); return g;
}

interface Beast { c: number; b?: number; head?: number; muz?: number; nose?: number; ear: 'round' | 'long' | 'point' | 'flop' | 'side' | 'big' | 'disc' | 'none'; earIn?: number; tail?: 'puff' | 'long' | 'curl' | 'tuft' | 'bush' | 'none'; tailC?: number; leg?: number; foot?: number; hr?: number; muzS?: V3; extra?: (h: Clay, b: Clay) => void; neck?: number; fat?: number }
/** Quatre pattes : gros visage, petit corps, pattes courtes — les proportions qui font craquer. */
function beast(id: string, o: Beast): Toy {
  const t = toy(id, 1.22 + (o.neck ?? 0)), b = new Clay(), h = new Clay(), f = o.fat ?? 1, nk = o.neck ?? 0, hr = o.hr ?? 0.37, leg = o.leg ?? o.c;
  b.ball(o.c, [0, 0.42, -0.1], [0.3 * f, 0.29 * f, 0.38]); if (o.b) b.ball(o.b, [0, 0.36, 0.03], [0.225 * f, 0.215 * f, 0.29]);
  for (const x of [-1, 1]) for (const z of [0.12, -0.32]) { b.cap(leg, [x * 0.17 * f, 0.17, z], 0.088, 0.14); b.ball(o.foot ?? leg, [x * 0.17 * f, 0.06, z + 0.025], [0.1, 0.06, 0.12]); }
  if (nk) b.cap(o.c, [0, 0.62 + nk / 2, 0.1], 0.13, nk + 0.12, [0.12, 0, 0]);
  const hc = o.head ?? o.c; h.ball(hc, [0, 0, 0], [hr, hr * 0.93, hr * 0.9]);
  const ms = o.muzS ?? [0.19, 0.135, 0.12]; if (o.muz !== undefined) h.ball(o.muz, [0, -0.1, hr * 0.78], ms);
  const nz = hr * 0.78 + ms[2]; if (o.nose !== undefined) h.bit(o.nose, [0, -0.045, nz - 0.015], [0.052, 0.038, 0.034]);
  h.ring(BLK, [0, -0.115, nz - 0.02], 0.042, 0.0095, [Math.PI + 0.15, 0, 0], Math.PI);
  for (const s of [-1, 1]) h.bit(PNK, [s * hr * 0.68, -0.085, hr * 0.62], [0.062, 0.042, 0.03], [0, s * 0.8, 0]);
  const head = new THREE.Group(); head.position.set(0, 0.83 + nk, 0.16); t.ears = [];
  o.extra?.(h, b);
  const E = o.earIn ?? PNK, mk = (s: number, fn: (c: Clay) => void, p: V3, r: V3 = [0, 0, 0]) => { const c = new Clay(); fn(c); const m = c.mesh(); m.position.set(p[0] * s, p[1], p[2]); m.rotation.set(r[0], r[1] * s, r[2] * s); head.add(m); t.ears!.push(m); };
  for (const s of [-1, 1]) {
    if (o.ear === 'round') mk(s, c => c.ball(hc, [0, 0.05, 0], [0.125, 0.125, 0.065]).ball(E, [0, 0.05, 0.035], [0.078, 0.078, 0.045]), [hr * 0.68, hr * 0.68, 0]);
    if (o.ear === 'point') mk(s, c => c.cone(hc, [0, 0.1, 0], 0.125, 0.25).cone(E, [0, 0.085, 0.045], 0.075, 0.17), [hr * 0.6, hr * 0.68, 0], [0, 0, -0.28]);
    if (o.ear === 'long') mk(s, c => c.ball(hc, [0, 0.24, 0], [0.085, 0.27, 0.055]).ball(E, [0, 0.25, 0.03], [0.048, 0.2, 0.035]), [hr * 0.36, hr * 0.72, 0], [0, 0, -0.16]);
    if (o.ear === 'flop') mk(s, c => c.ball(o.earIn ?? hc, [0, -0.13, 0], [0.09, 0.19, 0.06]), [hr * 0.88, hr * 0.42, 0.02], [0, 0, 0.3]);
    if (o.ear === 'side') mk(s, c => c.ball(hc, [s * 0.1, 0, 0], [0.13, 0.065, 0.05]).ball(E, [s * 0.1, 0, 0.03], [0.08, 0.036, 0.03]), [hr * 0.82, hr * 0.34, 0], [0, 0, -0.16]);
    if (o.ear === 'disc') mk(s, c => c.ball(hc, [s * 0.09, 0, 0], [0.16, 0.16, 0.06]).ball(E, [s * 0.09, 0, 0.035], [0.1, 0.1, 0.04]), [hr * 0.86, 0.03, 0]);
    if (o.ear === 'big') mk(s, c => c.ball(hc, [s * 0.17, 0, 0], [0.23, 0.26, 0.05]).ball(E, [s * 0.17, -0.01, 0.03], [0.165, 0.19, 0.04]), [hr * 0.74, 0.04, -0.03], [0, 0.35, 0]);
  }
  head.add(h.mesh()); const ey = eyes(hr * 0.42, 0.045, hr * 0.83); head.add(ey); t.head = head; t.eyes = ey; t.body.add(b.mesh(), head);
  if (o.tail && o.tail !== 'none') {
    const c = new Clay(), k = o.tailC ?? o.c;
    if (o.tail === 'puff') c.ball(k, [0, 0, -0.06], 0.115);
    if (o.tail === 'long') c.cap(k, [0, 0.13, -0.08], 0.045, 0.26, [-0.5, 0, 0]).ball(k, [0, 0.29, -0.155], 0.05);
    if (o.tail === 'curl') c.ring(k, [0, 0.12, -0.06], 0.13, 0.036, [0, Math.PI / 2, 0], 4.4);
    if (o.tail === 'tuft') c.cap(o.c, [0, -0.02, -0.09], 0.028, 0.24, [0.5, 0, 0]).ball(k, [0, -0.17, -0.17], [0.07, 0.095, 0.07]);
    if (o.tail === 'bush') c.ball(k, [0, 0.16, -0.14], [0.13, 0.28, 0.13], [-0.5, 0, 0]).ball(WHT, [0, 0.36, -0.26], [0.085, 0.12, 0.085], [-0.5, 0, 0]);
    const m = c.mesh(); m.position.set(0, 0.5, -0.44); t.tail = m; t.body.add(m);
  }
  return t;
}
/** Oiseaux : un œuf, un bec, deux ailes. */
function bird(id: string, c: number, belly: number, beak: number, extra?: (h: Clay) => void, flat = false): Toy {
  const t = toy(id, 1.02), b = new Clay(); b.ball(c, [0, 0.4, -0.04], [0.31, 0.3, 0.38]).ball(belly, [0, 0.35, 0.08], [0.24, 0.23, 0.29]).cone(c, [0, 0.55, -0.42], 0.13, 0.28, [-1.05, 0, 0]);
  for (const s of [-1, 1]) b.cyl(beak, [s * 0.12, 0.08, 0.02], 0.024, 0.024, 0.14).ball(beak, [s * 0.12, 0.02, 0.07], [0.085, 0.024, 0.11]);
  const h = new Clay(); h.ball(c, [0, 0, 0], [0.27, 0.265, 0.26]);
  if (flat) h.ball(beak, [0, -0.04, 0.29], [0.165, 0.045, 0.17], [0.12, 0, 0]).ball(beak, [0, -0.095, 0.25], [0.125, 0.03, 0.125]); else h.cone(beak, [0, -0.04, 0.31], 0.07, 0.17, [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) h.bit(PNK, [s * 0.19, -0.075, 0.165], [0.05, 0.034, 0.025], [0, s * 0.85, 0]);
  extra?.(h); const head = new THREE.Group(); head.position.set(0, 0.77, 0.14); head.add(h.mesh()); const ey = eyes(0.118, 0.04, 0.215, 0.054); head.add(ey);
  t.arms = []; for (const s of [-1, 1]) { const w = new Clay(); w.ball(c, [s * 0.03, -0.12, 0], [0.06, 0.18, 0.2]); const m = w.mesh(); m.position.set(s * 0.29, 0.5, -0.04); m.rotation.z = s * 0.18; t.arms.push(m); t.body.add(m); }
  t.body.add(b.mesh(), head); t.head = head; t.eyes = ey; return t;
}
const spots = (b: Clay, c: number, l: Array<[number, number, number, number]>) => l.forEach(([x, y, z, r]) => b.bit(c, [x, y, z], r));

/** Fennou, le petit fennec : guide, clown et copain. Debout, avec des mains et une bouche qui parle. */
export function fennou(): Toy {
  const S = 0xf6c98c, CR = 0xfff3e0, IN = 0xffb3a6, t = toy('fennou', 1.5), b = new Clay();
  b.ball(S, [0, 0.4, 0], [0.25, 0.3, 0.22]).ball(CR, [0, 0.37, 0.07], [0.185, 0.235, 0.17]);
  for (const s of [-1, 1]) b.cap(S, [s * 0.12, 0.13, 0.01], 0.085, 0.09).ball(CR, [s * 0.125, 0.055, 0.07], [0.105, 0.06, 0.15]);
  b.ring(0x35b6a6, [0, 0.62, 0.02], 0.17, 0.05, [Math.PI / 2 - 0.12, 0, 0]).ball(0x35b6a6, [0.12, 0.52, 0.2], [0.055, 0.11, 0.035], [0, 0, 0.35]);
  const h = new Clay(); h.ball(S, [0, 0, 0], [0.42, 0.36, 0.35]).ball(CR, [0, -0.11, 0.13], [0.33, 0.2, 0.25]).ball(CR, [0, -0.1, 0.33], [0.13, 0.095, 0.11]).bit(BLK, [0, -0.05, 0.435], [0.056, 0.042, 0.036]);
  for (const s of [-1, 1]) h.bit(PNK, [s * 0.27, -0.09, 0.235], [0.066, 0.044, 0.03], [0, s * 0.8, 0]).bit(CR, [s * 0.15, 0.2, 0.25], [0.05, 0.026, 0.02]);
  h.ball(S, [0, 0.35, 0.05], [0.05, 0.09, 0.05], [0.4, 0, 0.3]);
  const head = new THREE.Group(); head.position.set(0, 0.93, 0.02); head.add(h.mesh()); t.ears = [];
  for (const s of [-1, 1]) { const c = new Clay(); c.ball(S, [0, 0.27, 0], [0.165, 0.34, 0.065], [0, 0, 0]).ball(IN, [0, 0.255, 0.035], [0.11, 0.255, 0.045]).bit(CR, [-s * 0.06, 0.06, 0.05], [0.07, 0.09, 0.035]); const m = c.mesh(); m.position.set(s * 0.26, 0.2, -0.02); m.rotation.set(-0.06, s * 0.18, -s * 0.42); head.add(m); t.ears.push(m); }
  const ey = eyes(0.165, 0.045, 0.3, 0.078); head.add(ey); t.eyes = ey;
  const mo = new Clay(); mo.bit(0x8c2f3c, [0, 0, 0], [0.056, 0.05, 0.03]).bit(0xff8c94, [0, -0.02, 0.012], [0.036, 0.022, 0.022]); const mm = mo.mesh(); mm.position.set(0, -0.165, 0.405); head.add(mm); t.mouthO = mm;
  t.arms = []; for (const s of [-1, 1]) { const c = new Clay(); c.cap(S, [0, -0.1, 0], 0.062, 0.14).ball(CR, [0, -0.21, 0.01], 0.075); const m = c.mesh(); m.position.set(s * 0.23, 0.56, 0.02); m.rotation.z = s * 0.45; t.arms.push(m); t.body.add(m); }
  const q = new Clay(); q.ball(S, [0, 0.12, -0.12], [0.12, 0.27, 0.12], [-0.75, 0, 0]).ball(0x8a5a3c, [0, 0.27, -0.27], [0.08, 0.12, 0.08], [-0.75, 0, 0]); const qm = q.mesh(); qm.position.set(0, 0.22, -0.14); t.tail = qm;
  t.body.add(b.mesh(), head, qm); t.head = head; return t;
}

const leaf = (c: Clay, y: number, x = 0) => c.cap(0x7a4e2e, [x, y, 0], 0.022, 0.1, [0, 0, -0.2]).ball(0x55b84f, [x + 0.1, y + 0.03, 0], [0.11, 0.028, 0.055], [0, 0, 0.35]);
function shapeGeo(id: string, d = 0.3): THREE.BufferGeometry {
  const s = new THREE.Shape(); const R = 0.46;
  if (id === 'rond') s.absarc(0, 0, R, 0, Math.PI * 2);
  if (id === 'carre') { const a = 0.4, r = 0.08; s.moveTo(-a + r, -a); s.lineTo(a - r, -a); s.quadraticCurveTo(a, -a, a, -a + r); s.lineTo(a, a - r); s.quadraticCurveTo(a, a, a - r, a); s.lineTo(-a + r, a); s.quadraticCurveTo(-a, a, -a, a - r); s.lineTo(-a, -a + r); s.quadraticCurveTo(-a, -a, -a + r, -a); }
  if (id === 'triangle') { s.moveTo(-0.47, -0.36); s.lineTo(0.47, -0.36); s.lineTo(0, 0.46); s.closePath(); }
  if (id === 'etoile') for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.255 : 0.52; if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(0, r); }
  if (id === 'coeur') { s.moveTo(0, -0.44); s.bezierCurveTo(-0.62, -0.02, -0.5, 0.46, -0.23, 0.42); s.bezierCurveTo(-0.08, 0.4, 0, 0.28, 0, 0.2); s.bezierCurveTo(0, 0.28, 0.08, 0.4, 0.23, 0.42); s.bezierCurveTo(0.5, 0.46, 0.62, -0.02, 0, -0.44); }
  if (id === 'losange') { s.moveTo(0, -0.52); s.lineTo(0.4, 0); s.lineTo(0, 0.52); s.lineTo(-0.4, 0); s.closePath(); }
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 5, curveSegments: 28 }); g.translate(0, 0, -(d - 0.12) / 2); return g;
}
export const SHAPE_HEX: Record<string, number> = { rond: 0xff5a5a, carre: 0x3d8bff, triangle: 0xffc62e, etoile: 0xff9d2e, coeur: 0xff6fa8, losange: 0x46c26a };
export function shapeToy(id: string, hex = SHAPE_HEX[id]!, face = true): Toy {
  const t = toy(id, 1.02), c = new Clay(); c.add(shapeGeo(id), hex, [0, 0.5, 0]); t.body.add(c.mesh(GLOSS));
  if (face) { const e = eyes(0.13, id === 'triangle' ? 0.42 : 0.55, 0.16, 0.055); t.body.add(e); t.eyes = e; const m = new Clay(); m.ring(BLK, [0, id === 'triangle' ? 0.35 : 0.46, 0.165], 0.05, 0.012, [Math.PI, 0, 0], Math.PI); t.body.add(m.mesh()); }
  return t;
}
export function shapeHole(id: string): THREE.Mesh { const c = new Clay(); c.add(shapeGeo(id, 0.16), 0x5a3b28, [0, 0, 0], [1.1, 1.1, 1]); const m = c.mesh(); m.castShadow = false; return m; }

/** Cube de bois avec un chiffre ou une lettre. */
const cubeTex = new Map<string, THREE.CanvasTexture>();
export const PASTEL = [0xff7a7a, 0x4a9bff, 0xffc93d, 0x55c979, 0xb07cf5, 0xff8fc0, 0xff9d4a, 0x3fc6c0];
export function block(txt: string, hex: number): Toy {
  const t = toy(txt, 0.92), c = new Clay(); c.box(hex, [0, 0.43, 0], [0.86, 0.86, 0.86], 0.13); t.body.add(c.mesh());
  let tx = cubeTex.get(txt); if (!tx) { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d')!; g.fillStyle = '#fffaf0'; g.beginPath(); g.roundRect(14, 14, 228, 228, 50); g.fill(); g.fillStyle = '#2b2838'; g.font = `800 ${txt.length > 1 ? 140 : 180}px "Baloo 2", "Trebuchet MS", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const m = g.measureText(txt); g.fillText(txt, 128, 128 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; cubeTex.set(txt, tx); }
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72), new THREE.MeshStandardMaterial({ map: tx, transparent: true, roughness: 0.7 })); p.position.set(0, 0.43, 0.4325); t.body.add(p); return t;
}
/** Photo de famille dans un cadre. */
function photoToy(id: string): Toy {
  const t = toy(id, 1.2), c = new Clay(); c.box(0xffc93d, [0, 0.58, 0], [1.02, 1.14, 0.12], 0.06).box(WHT, [0, 0.58, 0.03], [0.88, 1, 0.1], 0.04).cap(0xe0a92a, [0, 0.28, -0.2], 0.03, 0.5, [0.5, 0, 0]); t.body.add(c.mesh());
  const tx = new THREE.TextureLoader().load(photos.get(id)!); tx.colorSpace = THREE.SRGBColorSpace; const p = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.94), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); p.position.set(0, 0.58, 0.086); t.body.add(p); return t;
}

const wheel = (c: Clay, x: number, y: number, z: number, r = 0.13) => c.cyl(0x34323f, [x, y, z], r, r, 0.09, [0, 0, Math.PI / 2]).cyl(0xf2f2f2, [x * 1.02, y, z], r * 0.5, r * 0.5, 0.1, [0, 0, Math.PI / 2]);
const simple = (id: string, h: number, fn: (c: Clay) => void, m: THREE.Material = TOY): Toy => { const t = toy(id, h), c = new Clay(); fn(c); t.body.add(c.mesh(m)); return t; };
export function smile(t: Toy, y: number, z: number, x = 0.12, r = 0.055): Toy { const e = eyes(x, y, z, r); t.body.add(e); t.eyes = e; const m = new Clay(); m.ring(BLK, [0, y - 0.075, z + 0.005], 0.045, 0.011, [Math.PI, 0, 0], Math.PI); for (const s of [-1, 1]) m.bit(PNK, [s * (x + 0.075), y - 0.06, z - 0.015], [0.04, 0.028, 0.018]); t.body.add(m.mesh()); return t; }

/** Tourné de profil (la bosse du chameau) mais la tête nous regarde. */
function turned(a: number, t: Toy): Toy { t.body.rotation.y = a; if (t.head) t.head.rotation.y = -a * 0.75; return t; }
const MAKE: Record<string, () => Toy> = {
  chat: () => beast('chat', { c: 0xffa94d, b: 0xfff0dc, muz: 0xfff0dc, nose: 0xff7d92, ear: 'point', tail: 'long', extra: (h, b) => { for (const x of [-0.1, 0, 0.1]) h.bit(0xe07f22, [x, 0.3 - Math.abs(x) * 0.3, 0.13], [0.022, 0.09, 0.05], [0.5, 0, 0]); for (const s of [-1, 1]) for (const y of [-0.06, -0.12]) h.cap(WHT, [s * 0.27, y, 0.32], 0.006, 0.17, [0, s * 0.5, Math.PI / 2 + s * (y + 0.09) * 3]); spots(b, 0xe07f22, [[0.2, 0.62, -0.15, 0.07], [-0.2, 0.62, -0.2, 0.07]]); } }),
  chien: () => beast('chien', { c: 0xc98a55, b: 0xfff1df, muz: 0xfff1df, nose: BLK, ear: 'flop', earIn: 0x7d4d2c, tail: 'long', extra: h => { h.ball(0xfff1df, [0, 0.12, 0.17], [0.09, 0.23, 0.17]); h.bit(0xff7088, [0, -0.19, 0.4], [0.045, 0.06, 0.02]); } }),
  vache: () => beast('vache', { c: 0xffffff, b: 0xffffff, muz: 0xffb7bd, muzS: [0.25, 0.15, 0.13], ear: 'side', tail: 'tuft', tailC: 0x3a3644, foot: 0x3a3644, fat: 1.12, extra: (h, b) => { h.ball(0x3a3644, [0.2, 0.09, 0.12], [0.18, 0.2, 0.2]); for (const s of [-1, 1]) h.cone(0xf0dcae, [s * 0.17, 0.4, 0], 0.052, 0.17, [0, 0, -s * 0.35]).bit(0xc96f7c, [s * 0.08, -0.07, 0.405], [0.025, 0.032, 0.02]); spots(b, 0x3a3644, [[0.24, 0.52, -0.12, 0.14], [-0.24, 0.46, -0.24, 0.16], [0.05, 0.66, -0.28, 0.12]]); } }),
  mouton: () => beast('mouton', { c: 0xfffaf0, head: 0xf3d3b5, muz: 0xf8e0ca, nose: 0xc77c74, ear: 'side', earIn: 0xffb9ae, tail: 'puff', leg: 0x5c4a45, hr: 0.31, fat: 1.12, extra: (h, b) => { for (let i = 0; i < 26; i++) { const a = i * 2.4, y = 1 - (i / 25) * 1.7, r = Math.sqrt(Math.max(0, 1 - y * y)); b.bit(0xfffaf0, [Math.cos(a) * r * 0.31, 0.45 + y * 0.27, -0.1 + Math.sin(a) * r * 0.36], 0.125); } for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI; h.bit(0xfffaf0, [Math.cos(a) * 0.21, 0.2 + Math.sin(a) * 0.09, 0.05], 0.12); } } }),
  cheval: () => beast('cheval', { c: 0xb8703f, b: 0xc98450, muz: 0xf0cfa8, muzS: [0.2, 0.17, 0.17], ear: 'point', tail: 'bush', tailC: 0x5e3420, foot: 0x5e3420, neck: 0.12, extra: h => { for (let i = 0; i < 7; i++) h.ball(0x5e3420, [0, 0.36 - i * 0.085, -0.13 - Math.sin(i * 0.45) * 0.24], [0.085, 0.1, 0.12]); h.ball(0x5e3420, [0, 0.31, 0.17], [0.09, 0.09, 0.12]); for (const s of [-1, 1]) h.bit(0x9a6b46, [s * 0.075, -0.06, 0.45], [0.02, 0.027, 0.015]); } }),
  lion: () => beast('lion', { c: 0xffc65c, b: 0xffe7ad, muz: 0xfff3d6, nose: 0x8a4b36, ear: 'round', tail: 'tuft', tailC: 0xb9622b, extra: h => { for (let i = 0; i < 15; i++) { const a = (i / 15) * Math.PI * 2; h.ball(i % 2 ? 0xcf7431 : 0xe08a3a, [Math.cos(a) * 0.37, Math.sin(a) * 0.35 - 0.01, -0.09], [0.145, 0.145, 0.13]); } } }),
  elephant: () => beast('elephant', { c: 0x9db4d6, b: 0xb6c9e4, ear: 'big', earIn: 0xffc3cd, tail: 'tuft', tailC: 0x6f86aa, foot: 0xe9eef7, fat: 1.18, extra: h => { const p: V3[] = [[0, -0.06, 0.34], [0, -0.13, 0.42], [0, -0.21, 0.47], [0, -0.29, 0.51], [0, -0.35, 0.57], [0, -0.36, 0.64], [0, -0.32, 0.69]]; p.forEach((q, i) => h.ball(0x9db4d6, q, 0.1 - i * 0.007)); for (const s of [-1, 1]) h.cone(WHT, [s * 0.14, -0.21, 0.36], 0.034, 0.15, [2.2, 0, 0]); } }),
  singe: () => beast('singe', { c: 0xa9643a, b: 0xf3cda5, muz: 0xf3cda5, muzS: [0.24, 0.16, 0.13], nose: 0x5a3524, ear: 'disc', earIn: 0xf3cda5, tail: 'curl', foot: 0xf3cda5, extra: h => { for (const s of [-1, 1]) h.ball(0xf3cda5, [s * 0.12, 0.05, 0.2], [0.15, 0.17, 0.15]); } }),
  lapin: () => beast('lapin', { c: 0xf4eee9, b: 0xffffff, muz: 0xffffff, nose: 0xff8ea2, ear: 'long', tail: 'puff', tailC: WHT, extra: h => { h.box(WHT, [0, -0.17, 0.39], [0.07, 0.07, 0.03], 0.012); } }),
  ours: () => beast('ours', { c: 0x7d5237, b: 0xe2bd93, muz: 0xe9c9a4, nose: BLK, ear: 'round', earIn: 0xe2bd93, tail: 'puff', fat: 1.18 }),
  chameau: () => turned(0.75, beast('chameau', { c: 0xddaa66, b: 0xe8bf85, muz: 0xf2d6aa, muzS: [0.17, 0.115, 0.15], ear: 'round', tail: 'tuft', tailC: 0x8a5a30, neck: 0.16, hr: 0.31, extra: (h, b) => { b.ball(0xddaa66, [0, 0.78, -0.24], [0.2, 0.28, 0.2]).ball(0x8a5a30, [0, 1.02, -0.24], [0.11, 0.07, 0.11]).box(0xe0484f, [0, 0.6, -0.22], [0.62, 0.08, 0.34], 0.03); h.ball(0x8a5a30, [0, 0.29, 0.03], [0.12, 0.08, 0.12]); } })),
  girafe: () => beast('girafe', { c: 0xffd166, b: 0xfff0c4, muz: 0xfff0c4, muzS: [0.18, 0.14, 0.16], ear: 'side', tail: 'tuft', tailC: 0x9a5d2c, foot: 0x9a5d2c, neck: 0.42, hr: 0.29, extra: (h, b) => { for (const s of [-1, 1]) h.cap(0xffd166, [s * 0.1, 0.32, 0], 0.024, 0.12).ball(0x9a5d2c, [s * 0.1, 0.41, 0], 0.05); spots(b, 0xc77f35, [[0.24, 0.5, -0.05, 0.09], [-0.24, 0.52, -0.18, 0.1], [0.2, 0.55, -0.32, 0.09], [0.1, 0.84, 0.14, 0.06], [-0.1, 0.98, 0.15, 0.06], [0.09, 1.1, 0.17, 0.05], [0, 0.72, 0.21, 0.055]]); } }),
  canard: () => bird('canard', 0xffcb1f, 0xffe27a, 0xff7f1e, h => h.ball(0xffd53d, [0, 0.29, -0.02], [0.035, 0.08, 0.05], [-0.4, 0, 0]), true),
  poule: () => bird('poule', 0xffffff, 0xfff4e2, 0xffa62e, h => { for (const [y, z, r] of [[0.27, 0.1, 0.065], [0.31, 0.01, 0.075], [0.27, -0.09, 0.06]] as V3[]) h.ball(0xff4a4a, [0, y, z], [0.035, r, r]); for (const s of [-1, 1]) h.ball(0xff4a4a, [s * 0.035, -0.17, 0.26], [0.035, 0.06, 0.03]); }),
  oiseau: () => bird('oiseau', 0x4aa8ff, 0xeaf6ff, 0xffb02e, h => h.ball(0x2f8ae6, [0, 0.28, -0.03], [0.04, 0.1, 0.06], [-0.5, 0, 0])),
  poussin: () => bird('poussin', 0xffe04d, 0xfff0a0, 0xff9a2e, h => h.ball(0xffe04d, [0, 0.27, 0], [0.028, 0.07, 0.03], [-0.3, 0, 0.2])),
  poisson: () => { const t = toy('poisson', 1), c = new Clay(); c.ball(0xff8a3d, [0, 0.5, 0], [0.37, 0.34, 0.3]).ball(0xffd9a8, [0, 0.42, 0.08], [0.28, 0.23, 0.24]); for (const x of [-0.16, 0.16]) c.ring(WHT, [x * 1.2, 0.5, -0.02], 0.3, 0.03, [0, Math.PI / 2, 0]); c.ball(0xff6a2a, [0, 0.86, -0.04], [0.05, 0.13, 0.17], [-0.3, 0, 0]); t.body.add(c.mesh(GLOSS)); t.arms = []; for (const s of [-1, 1]) { const w = new Clay(); w.ball(0xff6a2a, [s * 0.12, 0, 0], [0.16, 0.1, 0.035]); const m = w.mesh(); m.position.set(s * 0.33, 0.44, 0.05); t.arms.push(m); t.body.add(m); } const q = new Clay(); q.ball(0xff6a2a, [0, 0.14, -0.1], [0.04, 0.2, 0.12], [-0.5, 0, 0]).ball(0xff6a2a, [0, -0.1, -0.1], [0.04, 0.17, 0.12], [0.5, 0, 0]); const m = q.mesh(); m.position.set(0, 0.5, -0.3); t.tail = m; t.body.add(m); return smile(t, 0.57, 0.285, 0.14, 0.065); },
  grenouille: () => { const t = toy('grenouille', 0.95), b = new Clay(), G = 0x5cc85a; b.ball(G, [0, 0.27, -0.03], [0.33, 0.25, 0.3]).ball(0xe4f7b8, [0, 0.24, 0.08], [0.24, 0.19, 0.22]); for (const s of [-1, 1]) b.ball(G, [s * 0.32, 0.17, -0.08], [0.13, 0.17, 0.2]).ball(0x46ad4b, [s * 0.33, 0.035, 0.12], [0.14, 0.035, 0.16]).cap(G, [s * 0.17, 0.13, 0.2], 0.05, 0.12).ball(0x46ad4b, [s * 0.17, 0.03, 0.26], [0.085, 0.03, 0.1]); const h = new Clay(); h.ball(G, [0, 0, 0], [0.39, 0.25, 0.31]); for (const s of [-1, 1]) h.ball(G, [s * 0.2, 0.21, 0.08], 0.135).ball(WHT, [s * 0.2, 0.225, 0.15], 0.1).bit(PNK, [s * 0.28, -0.05, 0.21], [0.055, 0.035, 0.025], [0, s * 0.8, 0]); h.ring(BLK, [0, -0.03, 0.29], 0.13, 0.012, [Math.PI + 0.25, 0, 0], Math.PI); const head = new THREE.Group(); head.position.set(0, 0.55, 0.06); head.add(h.mesh()); const e = eyes(0.2, 0.23, 0.225, 0.058); head.add(e); t.head = head; t.eyes = e; t.body.add(b.mesh(), head); return t; },
  tortue: () => { const t = toy('tortue', 0.85), b = new Clay(), G = 0x8fd06a; b.ball(0x4f9b57, [0, 0.32, -0.12], [0.4, 0.32, 0.42]).ball(0xf2dca0, [0, 0.2, -0.12], [0.41, 0.12, 0.43]); for (const [x, y, z] of [[0, 0.62, -0.1], [0.24, 0.5, -0.02], [-0.24, 0.5, -0.02], [0.18, 0.53, -0.32], [-0.18, 0.53, -0.32]] as V3[]) b.ball(0x77c070, [x, y, z], [0.1, 0.045, 0.1], [0, 0, -x]); for (const x of [-1, 1]) for (const z of [0.12, -0.36]) b.ball(G, [x * 0.29, 0.1, z], [0.12, 0.1, 0.13]); const h = new Clay(); h.ball(G, [0, 0, 0], [0.24, 0.23, 0.23]); for (const s of [-1, 1]) h.bit(PNK, [s * 0.17, -0.06, 0.145], [0.045, 0.03, 0.02], [0, s * 0.8, 0]); h.ring(BLK, [0, -0.07, 0.215], 0.045, 0.01, [Math.PI + 0.2, 0, 0], Math.PI); const head = new THREE.Group(); head.position.set(0, 0.47, 0.36); head.add(h.mesh()); const e = eyes(0.1, 0.04, 0.195, 0.052); head.add(e); t.head = head; t.eyes = e; t.body.add(b.mesh(), head); return t; },
  papillon: () => { const t = toy('papillon', 1), c = new Clay(); c.cap(0x6a4a8c, [0, 0.45, 0], 0.085, 0.3).ball(0x7d5aa3, [0, 0.76, 0.02], 0.18); for (const s of [-1, 1]) c.cap(0x6a4a8c, [s * 0.09, 0.97, 0], 0.012, 0.13, [0, 0, -s * 0.4]).ball(0xffc93d, [s * 0.13, 1.05, 0], 0.035); t.body.add(c.mesh()); t.arms = []; for (const s of [-1, 1]) { const w = new Clay(); w.ball(0xff86b8, [s * 0.25, 0.14, 0], [0.25, 0.25, 0.03]).ball(0xffc93d, [s * 0.27, 0.15, 0.02], [0.13, 0.13, 0.025]).ball(0xb07cf5, [s * 0.18, -0.17, 0], [0.18, 0.17, 0.03]).ball(WHT, [s * 0.18, -0.17, 0.02], [0.08, 0.08, 0.022]); const m = w.mesh(); m.position.set(s * 0.06, 0.5, -0.03); t.arms.push(m); t.body.add(m); } return smile(t, 0.79, 0.175, 0.075, 0.045); },
  abeille: () => { const t = toy('abeille', 0.95), c = new Clay(); c.ball(0xffcf2e, [0, 0.42, -0.06], [0.28, 0.27, 0.36]); for (const z of [-0.2, -0.02]) c.ring(0x33303c, [0, 0.42, z], 0.255, 0.045); c.cone(0x33303c, [0, 0.42, -0.44], 0.05, 0.12, [-Math.PI / 2, 0, 0]).ball(0xffd84d, [0, 0.52, 0.22], [0.27, 0.26, 0.24]); for (const s of [-1, 1]) c.cap(0x33303c, [s * 0.1, 0.82, 0.24], 0.012, 0.12, [0, 0, -s * 0.35]).ball(0x33303c, [s * 0.13, 0.9, 0.24], 0.035); t.body.add(c.mesh()); t.arms = []; for (const s of [-1, 1]) { const w = new Clay(); w.ball(0xe9f7ff, [s * 0.17, 0.12, 0], [0.2, 0.13, 0.03], [0, 0, s * 0.5]); const m = w.mesh(GLOSS); m.position.set(s * 0.12, 0.62, -0.1); t.arms.push(m); t.body.add(m); } return smile(t, 0.55, 0.44, 0.1, 0.052); },

  pomme: () => smile(simple('pomme', 0.98, c => { c.ball(0xff4a4a, [0, 0.4, 0], [0.42, 0.39, 0.4]); for (const s of [-1, 1]) c.ball(0xff4a4a, [s * 0.15, 0.6, 0], [0.24, 0.19, 0.27]); leaf(c, 0.84); }, GLOSS), 0.45, 0.385),
  banane: () => smile(simple('banane', 0.95, c => { for (let i = 0; i <= 30; i++) { const a = -0.95 + (i / 30) * 1.9, r = 0.165 - Math.abs(i / 2.5 - 6) ** 2.2 * 0.0018; c.ball(0xffd93d, [Math.cos(a) * 0.62 - 0.52, 0.47 + Math.sin(a) * 0.56, 0], [r, r, r]); } c.cap(0x8a6a2c, [-0.18, 0.97, 0], 0.035, 0.06, [0, 0, 0.6]).bit(0x6b5020, [-0.17, 0, 0], 0.045); }, GLOSS), 0.52, 0.15, 0.065, 0.045),
  orange: () => smile(simple('orange', 0.9, c => { c.ball(0xff9a2e, [0, 0.41, 0], 0.41); leaf(c, 0.84); }, GLOSS), 0.45, 0.395),
  fraise: () => smile(simple('fraise', 0.95, c => { for (let i = 0; i <= 14; i++) { const k = i / 14; c.ball(0xf5304c, [0, 0.13 + k * 0.42, 0], [0.13 + 0.25 * k ** 0.7, 0.13 + 0.12 * k, 0.13 + 0.23 * k ** 0.7]); } for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28; c.ball(0x4fb34d, [Math.cos(a) * 0.15, 0.79, Math.sin(a) * 0.15], [0.16, 0.035, 0.07], [0, -a, -0.2]); } c.cap(0x4fb34d, [0, 0.87, 0], 0.025, 0.07); for (let i = 0; i < 16; i++) { const a = i * 2.4, y = 0.2 + (i / 16) * 0.42, r = 0.2 + y * 0.33; if (Math.abs(Math.cos(a) * r) > 0.22 || Math.sin(a) < 0) c.bit(0xffe08a, [Math.cos(a) * r * 1.01, y, Math.sin(a) * r * 0.96], 0.02); } }, GLOSS), 0.52, 0.345),
  carotte: () => smile(simple('carotte', 1.05, c => { c.cone(0xff8a2e, [0, 0.34, 0], 0.25, 0.7, [Math.PI, 0, 0]).ball(0xff8a2e, [0, 0.67, 0], [0.25, 0.13, 0.25]); for (const [x, z, r] of [[0, 0, 0], [0.09, 0, -0.4], [-0.09, 0, 0.4], [0, 0.07, 0.1]] as V3[]) c.ball(0x55b84f, [x * 1.4, 0.93, z], [0.05, 0.2, 0.05], [0, 0, r]); }), 0.62, 0.245, 0.09, 0.047),
  pasteque: () => smile(simple('pasteque', 0.75, c => { const w = (r: number, d: number) => { const s = new THREE.Shape(); s.absarc(0, 0, r, Math.PI, Math.PI * 2); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 30 }); g.translate(0, 0, -d / 2); return g; }; c.add(w(0.56, 0.2), 0x3fa653, [0, 0.62, 0]).add(w(0.5, 0.215), 0xeafbd2, [0, 0.625, 0]).add(w(0.455, 0.235), 0xff5a6a, [0, 0.63, 0]); for (const [x, y] of [[-0.3, 0.5], [0.3, 0.5], [-0.2, 0.32], [0.2, 0.32], [0, 0.26]] as Array<[number, number]>) c.bit(0x33262c, [x, y, 0.15], [0.02, 0.034, 0.015]); }, GLOSS), 0.52, 0.15, 0.1, 0.045),
  raisin: () => smile(simple('raisin', 1, c => { const rows = [3, 4, 3, 2, 1]; rows.forEach((n, y) => { for (let i = 0; i < n; i++) for (const z of [-0.07, 0.07]) c.ball(z > 0 ? 0x9a5ce0 : 0x7e45c4, [(i - (n - 1) / 2) * 0.21, 0.76 - y * 0.16, z], 0.128); }); leaf(c, 0.93); }, GLOSS), 0.63, 0.2, 0.09, 0.047),
  pain: () => smile(simple('pain', 0.62, c => { c.ball(0xd99448, [0, 0.27, 0], [0.55, 0.27, 0.28]); for (const x of [-0.26, 0, 0.26]) c.ball(0xf6d49c, [x, 0.46, 0], [0.045, 0.085, 0.2], [0, 0, -0.4]); }), 0.28, 0.275, 0.11, 0.048),
  lait: () => smile(simple('lait', 1.02, c => { c.box(0xf7fbff, [0, 0.36, 0], [0.54, 0.72, 0.44], 0.07).box(0x4a9bff, [0, 0.16, 0], [0.55, 0.22, 0.45], 0.05); c.add(new THREE.CylinderGeometry(0.08, 0.34, 0.24, 4), 0xf7fbff, [0, 0.82, 0], [1.1, 1, 0.9], [0, Math.PI / 4, 0]).box(0x4a9bff, [0, 0.95, 0], [0.42, 0.11, 0.06], 0.025); }), 0.48, 0.225, 0.11, 0.05),
  gateau: () => smile(simple('gateau', 1.02, c => { c.cyl(0xf6c88a, [0, 0.24, 0], 0.4, 0.42, 0.46).cyl(0xff9cc4, [0, 0.47, 0], 0.425, 0.425, 0.12); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; c.ball(0xff9cc4, [Math.cos(a) * 0.4, 0.42 - (i % 3) * 0.045, Math.sin(a) * 0.4], [0.075, 0.12, 0.06], [0, -a + 1.57, 0]).bit(PASTEL[i % 8]!, [Math.cos(a) * 0.27, 0.54, Math.sin(a) * 0.27], 0.028); } c.cyl(0xfff4d6, [0, 0.68, 0], 0.035, 0.035, 0.28).ball(0xffb02e, [0, 0.89, 0], [0.045, 0.08, 0.045]); }), 0.25, 0.425, 0.12, 0.05),

  voiture: () => { const t = toy('voiture', 0.82), c = new Clay(); c.box(0xff4f5e, [0, 0.33, 0], [0.72, 0.32, 1.02], 0.13).box(0xff7480, [0, 0.58, -0.07], [0.6, 0.32, 0.56], 0.13).box(0xc9efff, [0, 0.58, 0.2], [0.48, 0.2, 0.04], 0.018).box(0xc9efff, [0.29, 0.58, -0.07], [0.04, 0.19, 0.38], 0.018).box(0xc9efff, [-0.29, 0.58, -0.07], [0.04, 0.19, 0.38], 0.018).box(0xf2f2f2, [0, 0.22, 0.51], [0.6, 0.07, 0.06], 0.03); for (const s of [-1, 1]) { c.ball(0xfff2a8, [s * 0.24, 0.36, 0.5], [0.09, 0.09, 0.04]); for (const z of [0.3, -0.3]) wheel(c, s * 0.34, 0.14, z, 0.145); } t.body.add(c.mesh(GLOSS)); return turned(-0.55, t); },
  bus: () => { const t = toy('bus', 1), c = new Clay(); c.box(0xffc02e, [0, 0.54, 0], [0.68, 0.76, 1.12], 0.12).box(0xc9efff, [0, 0.68, 0.55], [0.54, 0.28, 0.04], 0.018).box(0xffffff, [0, 0.4, 0], [0.69, 0.06, 1.13], 0.02).box(0xf2f2f2, [0, 0.2, 0.56], [0.58, 0.07, 0.06], 0.03); for (const s of [-1, 1]) { for (const z of [-0.36, 0, 0.36]) c.box(0xc9efff, [s * 0.335, 0.68, z], [0.04, 0.24, 0.27], 0.018); c.ball(0xfff6c8, [s * 0.23, 0.32, 0.55], [0.075, 0.075, 0.04]); for (const z of [0.34, -0.34]) wheel(c, s * 0.32, 0.14, z, 0.145); } t.body.add(c.mesh(GLOSS)); return turned(-0.5, t); },
  train: () => { const t = toy('train', 1.05), c = new Clay(); c.box(0x3d8bff, [0, 0.27, 0], [0.62, 0.2, 1.05], 0.08).cyl(0xff5a5a, [0, 0.5, 0.2], 0.24, 0.24, 0.6, [Math.PI / 2, 0, 0]).cyl(0xffc93d, [0, 0.5, 0.51], 0.255, 0.255, 0.07, [Math.PI / 2, 0, 0]).box(0x3d8bff, [0, 0.6, -0.3], [0.6, 0.6, 0.42], 0.08).box(0xffc93d, [0, 0.93, -0.3], [0.72, 0.09, 0.54], 0.04).cyl(0x34323f, [0, 0.82, 0.34], 0.1, 0.07, 0.26).cyl(0xffc93d, [0, 0.94, 0.34], 0.12, 0.1, 0.05).ball(0xffc93d, [0, 0.76, 0.06], 0.075); for (const s of [-1, 1]) { c.box(0xc9efff, [s * 0.295, 0.68, -0.3], [0.03, 0.22, 0.24], 0.013); for (const z of [0.36, 0.02, -0.34]) wheel(c, s * 0.29, 0.13, z, 0.13); } t.body.add(c.mesh(GLOSS)); return smile(t, 0.54, 0.545, 0.095, 0.05); },
  avion: () => { const t = toy('avion', 0.95), c = new Clay(); c.ball(0xf4f8ff, [0, 0.45, 0], [0.24, 0.24, 0.58]).ball(0x3d8bff, [0, 0.43, 0.42], [0.17, 0.17, 0.19]).box(0xff5a5a, [0, 0.42, 0.03], [1.3, 0.06, 0.3], 0.028).box(0xff5a5a, [0, 0.47, -0.5], [0.5, 0.05, 0.17], 0.023).box(0xff5a5a, [0, 0.67, -0.5], [0.05, 0.32, 0.19], 0.023).ball(0xc9efff, [0, 0.58, 0.24], [0.15, 0.11, 0.19]); for (const s of [-1, 1]) c.cyl(0xffc93d, [s * 0.36, 0.34, 0.1], 0.075, 0.065, 0.24, [Math.PI / 2, 0, 0]); c.cyl(0x34323f, [0, 0.1, 0.2], 0.07, 0.07, 0.08, [0, 0, Math.PI / 2]); t.body.add(c.mesh(GLOSS)); return turned(-0.5, t); },
  bateau: () => { const t = toy('bateau', 1.12), c = new Clay(); c.ball(0xff5a5a, [0, 0.24, 0], [0.34, 0.24, 0.58]).box(0xfff4dc, [0, 0.31, 0], [0.56, 0.1, 0.92], 0.05).box(0xffffff, [0, 0.47, -0.12], [0.36, 0.26, 0.4], 0.06).cyl(0x3d8bff, [0, 0.72, -0.12], 0.1, 0.1, 0.28).cyl(0xffffff, [0, 0.78, -0.12], 0.105, 0.105, 0.07).cap(0x8a5a3c, [0, 0.68, 0.24], 0.02, 0.6); c.box(0xffc93d, [0.13, 0.89, 0.24], [0.26, 0.17, 0.025], 0.011); for (const s of [-1, 1]) c.cyl(0x9fd8f5, [s * 0.09, 0.48, 0.09], 0.05, 0.05, 0.03, [Math.PI / 2, 0, 0]); t.body.add(c.mesh(GLOSS)); return turned(-0.75, t); },
  fusee: () => { const t = toy('fusee', 1.2), c = new Clay(); c.ball(0xf6f8ff, [0, 0.62, 0], [0.26, 0.46, 0.26]).cone(0xff5a5a, [0, 1.02, 0], 0.175, 0.3).cyl(0xff5a5a, [0, 0.22, 0], 0.2, 0.15, 0.1).cyl(0x3d8bff, [0, 0.72, 0.235], 0.115, 0.115, 0.06, [Math.PI / 2, 0, 0]).cyl(0xc9efff, [0, 0.72, 0.25], 0.08, 0.08, 0.06, [Math.PI / 2, 0, 0]).cone(0xffb02e, [0, 0.09, 0], 0.11, 0.2, [Math.PI, 0, 0]); for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.28 + 0.52; c.ball(0xff5a5a, [Math.cos(a) * 0.27, 0.27, Math.sin(a) * 0.27], [0.13, 0.19, 0.04], [0, -a, 0]); } t.body.add(c.mesh(GLOSS)); return t; },

  ballon: () => simple('ballon', 0.86, c => { c.ball(0xfafafa, [0, 0.42, 0], 0.42); for (const [i, h] of [0xff5a5a, 0x3d8bff, 0xffc93d].entries()) c.ring(h, [0, 0.42, 0], 0.395, 0.052, [0.3, (i * Math.PI) / 3, 0]); }, GLOSS),
  soleil: () => smile(simple('soleil', 1.06, c => { c.ball(0xffd23d, [0, 0.52, 0], [0.33, 0.33, 0.2]); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28; c.cone(0xffa62e, [Math.cos(a) * 0.43, 0.52 + Math.sin(a) * 0.43, 0], 0.075, 0.18, [0, 0, a - 1.57]); } }), 0.56, 0.19, 0.11, 0.05),
  lune: () => smile(simple('lune', 1.05, c => { for (let i = 0; i <= 44; i++) { const a = 1 + (i / 44) * 4.28, r = 0.17 * Math.sin((i / 44) * Math.PI) ** 0.8 + 0.02; c.ball(0xffe27a, [Math.cos(a) * 0.36 + 0.08, 0.52 + Math.sin(a) * 0.38, 0], [r, r, r]); } }), 0.55, 0.15, 0.06, 0.04),
  fleur: () => smile(simple('fleur', 1.1, c => { c.cap(0x4fb34d, [0, 0.3, 0], 0.035, 0.5).ball(0x55b84f, [0.14, 0.24, 0], [0.15, 0.04, 0.07], [0, 0, 0.5]).ball(0x55b84f, [-0.14, 0.18, 0], [0.15, 0.04, 0.07], [0, 0, -0.5]); for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28; c.ball(0xff86b8, [Math.cos(a) * 0.25, 0.76 + Math.sin(a) * 0.25, 0], [0.155, 0.12, 0.07], [0, 0, a]); } c.ball(0xffd23d, [0, 0.76, 0.03], [0.18, 0.18, 0.1]); }), 0.79, 0.12, 0.065, 0.038),
  maison: () => simple('maison', 1.08, c => { c.box(0xfff1d8, [0, 0.33, 0], [0.8, 0.66, 0.62], 0.05); c.add(new THREE.CylinderGeometry(0.02, 0.66, 0.42, 4), 0xff6a5a, [0, 0.86, 0], [1.05, 1, 0.9], [0, Math.PI / 4, 0]).box(0x8a5a3c, [0, 0.2, 0.31], [0.22, 0.4, 0.05], 0.022).bit(0xffc93d, [0.065, 0.2, 0.345], 0.02).box(0xc98a55, [0.24, 0.93, 0], [0.13, 0.28, 0.13], 0.03); for (const s of [-1, 1]) c.box(0x9fdcff, [s * 0.26, 0.42, 0.31], [0.17, 0.17, 0.05], 0.022); }),
  arbre: () => simple('arbre', 1.2, c => { c.cyl(0x8a5a3c, [0, 0.25, 0], 0.075, 0.11, 0.5).ball(0x55bd5c, [0, 0.78, 0], [0.36, 0.34, 0.34]).ball(0x6ccf6c, [-0.2, 0.66, 0.1], 0.23).ball(0x47ac52, [0.22, 0.68, 0], 0.23); for (const [x, y, z] of [[0.12, 0.82, 0.31], [-0.18, 0.7, 0.3], [0.26, 0.62, 0.19]] as V3[]) c.ball(0xff5a5a, [x, y, z], 0.052); }),
  eau: () => simple('eau', 1, c => { c.cyl(0xe6f7ff, [0, 0.4, 0], 0.33, 0.27, 0.8).cyl(0x49b8f5, [0, 0.62, 0], 0.285, 0.285, 0.38).cyl(0x7fd0fb, [0, 0.815, 0], 0.285, 0.285, 0.02).ring(0xffffff, [0, 0.8, 0], 0.31, 0.035, [Math.PI / 2, 0, 0]).cap(0xff6a6a, [0.13, 0.95, 0], 0.035, 0.5, [0, 0, -0.28]); for (const [x, y] of [[-0.13, 0.36], [0.1, 0.24], [0.02, 0.48]] as const) c.bit(0x8fd6ff, [x, y, 0.285], [0.05, 0.065, 0.02]); }, GLOSS),
  biberon: () => simple('biberon', 1.15, c => { c.cap(0xf3fbff, [0, 0.38, 0], 0.27, 0.24).cyl(0xfffdf4, [0, 0.34, 0], 0.276, 0.276, 0.36).cyl(0x4fb4f2, [0, 0.72, 0], 0.22, 0.25, 0.16).ball(0xffd9b0, [0, 0.82, 0], [0.15, 0.09, 0.15]).ball(0xffc792, [0, 0.93, 0], [0.065, 0.1, 0.065]); for (let i = 0; i < 4; i++) c.box(0x4fb4f2, [0.12, 0.2 + i * 0.1, 0.27], [i % 2 ? 0.09 : 0.14, 0.022, 0.03], 0.01); }, GLOSS),
  doudou: () => { const t = toy('doudou', 1.1), c = new Clay(), h = new Clay(), P = 0xb8a4f2, W = 0xefe8ff; c.ball(P, [0, 0.26, 0], [0.28, 0.26, 0.22]).ball(W, [0, 0.25, 0.1], [0.17, 0.17, 0.14]); for (const s of [-1, 1]) c.cap(P, [s * 0.32, 0.36, 0.04], 0.075, 0.18, [0, 0, s * 1.1]).ball(W, [s * 0.43, 0.31, 0.06], 0.085).cap(P, [s * 0.17, 0.08, 0.16], 0.09, 0.12, [1.4, 0, 0]).ball(W, [s * 0.18, 0.09, 0.3], [0.095, 0.095, 0.05]); h.ball(P, [0, 0, 0], [0.3, 0.27, 0.26]).ball(W, [0, -0.07, 0.17], [0.15, 0.11, 0.11]).bit(0xff8ea2, [0, -0.03, 0.275], [0.04, 0.03, 0.025]); const head = new THREE.Group(); head.position.set(0, 0.68, 0.02); t.ears = []; for (const s of [-1, 1]) { const e = new Clay(); e.ball(P, [0, -0.19, 0], [0.085, 0.25, 0.05]).ball(0xffb9d2, [0, -0.2, 0.025], [0.05, 0.18, 0.035]); const m = e.mesh(); m.position.set(s * 0.22, 0.2, 0); m.rotation.z = s * 0.42; head.add(m); t.ears.push(m); } const ey = eyes(0.115, 0.045, 0.235, 0.048); head.add(h.mesh(), ey); t.head = head; t.eyes = ey; t.body.add(c.mesh(), head); return t; },
  chaussure: () => turned(0.85, simple('chaussure', 0.75, c => { c.box(0xffffff, [0, 0.075, 0.02], [0.4, 0.15, 0.98], 0.07).ball(0xff5a5a, [0, 0.22, 0.24], [0.2, 0.18, 0.28]).box(0xff5a5a, [0, 0.33, -0.2], [0.38, 0.44, 0.5], 0.14).cyl(0x8c2f3c, [0, 0.545, -0.2], 0.13, 0.13, 0.03).ball(0xffffff, [0, 0.17, 0.46], [0.17, 0.1, 0.07]); for (let i = 0; i < 3; i++) c.cap(0xffffff, [0, 0.42 - i * 0.045, 0.08 + i * 0.09], 0.024, 0.2, [0, 0, Math.PI / 2]); c.add(shapeGeo('etoile', 0.14), 0xffd23d, [0.2, 0.34, -0.2], 0.24, [0, Math.PI / 2, 0]); }, GLOSS)),
  livre: () => simple('livre', 0.95, c => { for (const s of [-1, 1]) { c.box(0x3d8bff, [s * 0.3, 0.42, -0.05], [0.62, 0.8, 0.06], 0.03, [0, -s * 0.38, 0]).box(0xfffdf4, [s * 0.29, 0.42, 0], [0.56, 0.72, 0.08], 0.03, [0, -s * 0.38, 0]); } c.ball(0xffd23d, [-0.3, 0.5, 0.1], [0.13, 0.13, 0.03], [0, 0.38, 0]).box(0xff7a7a, [0.3, 0.4, 0.09], [0.24, 0.2, 0.03], 0.02, [0, -0.38, 0]).cone(0x55c979, [0.3, 0.6, 0.09], 0.16, 0.18, [0, -0.38, 0]); for (const y of [0.2, 0.28]) c.box(0xc9d3e6, [-0.3, y, 0.1], [0.32, 0.03, 0.02], 0.009, [0, 0.38, 0]); }),
  cle: () => simple('cle', 1.05, c => { c.ring(0xffc93d, [0, 0.76, 0], 0.2, 0.075).cap(0xffc93d, [0, 0.33, 0], 0.06, 0.48).box(0xffc93d, [0.13, 0.14, 0], [0.2, 0.09, 0.1], 0.03).box(0xffc93d, [0.11, 0.29, 0], [0.16, 0.08, 0.1], 0.03).ball(0xff6a6a, [0, 0.52, 0], [0.09, 0.05, 0.09]); }, GLOSS),
  cuillere: () => simple('cuillere', 1.12, c => { c.cap(0x3fc6c0, [0, 0.34, 0], 0.065, 0.55).ball(0x3fc6c0, [0, 0.84, 0], [0.21, 0.27, 0.09]).ball(0x7be3dd, [0, 0.85, 0.055], [0.15, 0.2, 0.055]).ball(0xffb14d, [0, 0.84, 0.095], [0.115, 0.13, 0.05]); }, GLOSS),
  bebe: () => { const t = toy('bebe', 1.1), c = new Clay(), h = new Clay(), K = 0xffd3b0, B = 0x8fd0ff; c.ball(B, [0, 0.26, 0], [0.26, 0.25, 0.22]); for (const s of [-1, 1]) c.cap(B, [s * 0.27, 0.34, 0.05], 0.075, 0.14, [0, 0, s * 1]).ball(K, [s * 0.36, 0.28, 0.08], 0.07).cap(B, [s * 0.15, 0.09, 0.13], 0.095, 0.12, [1.3, 0, 0]).ball(K, [s * 0.16, 0.1, 0.28], [0.08, 0.08, 0.055]); c.bit(0xffffff, [0, 0.34, 0.2], 0.022).bit(0xffffff, [0, 0.24, 0.215], 0.022); h.ball(K, [0, 0, 0], [0.33, 0.3, 0.29]); for (const s of [-1, 1]) h.ball(K, [s * 0.32, -0.02, 0], [0.06, 0.075, 0.05]).bit(PNK, [s * 0.2, -0.085, 0.21], [0.055, 0.04, 0.025], [0, s * 0.7, 0]); h.ring(0x7a4e2e, [0.02, 0.3, 0.06], 0.055, 0.02, [0.3, 0, 0], 4.6).ring(BLK, [0, -0.09, 0.262], 0.05, 0.011, [Math.PI + 0.1, 0, 0], Math.PI).bit(0xf5b48c, [0, -0.02, 0.288], [0.032, 0.026, 0.025]); const head = new THREE.Group(); head.position.set(0, 0.72, 0.02); const ey = eyes(0.125, 0.04, 0.255, 0.052); head.add(h.mesh(), ey); t.head = head; t.eyes = ey; t.body.add(c.mesh(), head); return t; },
  cadeau: () => simple('cadeau', 0.98, c => { c.box(0xff6fa8, [0, 0.35, 0], [0.76, 0.66, 0.76], 0.07).box(0xff8fc0, [0, 0.68, 0], [0.84, 0.17, 0.84], 0.06).box(0xffe04d, [0, 0.36, 0], [0.15, 0.68, 0.78], 0.02).box(0xffe04d, [0, 0.36, 0], [0.78, 0.68, 0.15], 0.02).box(0xffe04d, [0, 0.69, 0], [0.16, 0.18, 0.86], 0.02).box(0xffe04d, [0, 0.69, 0], [0.86, 0.18, 0.16], 0.02); for (const s of [-1, 1]) c.ring(0xffe04d, [s * 0.14, 0.86, 0], 0.1, 0.04, [0, 0, 0]); c.bit(0xffe04d, [0, 0.82, 0], 0.07); }),
};
/** Pot de peinture rigolo pour les couleurs. */
export const splat = (id: string, hex: number): Toy => smile(simple(id, 0.98, c => { c.ball(hex, [0, 0.45, 0], [0.4, 0.42, 0.37]); c.cone(hex, [0, 0.86, 0], 0.13, 0.26, [0, 0, 0.12]); }, GLOSS), 0.5, 0.355, 0.12, id === 'noir' ? 0.001 : 0.058);
export function make(id: string): Toy {
  if (id === 'fennou') return fennou();
  if (photos.has(id)) return photoToy(id);
  const w = word(id); if (w?.cat === 'color') { const t = splat(id, w.hex!); if (id === 'noir') { const e = new Clay(); for (const s of [-1, 1]) e.bit(WHT, [s * 0.12, 0.5, 0.345], [0.075, 0.08, 0.04]).bit(BLK, [s * 0.12, 0.5, 0.385], 0.035); t.body.add(e.mesh(GLOSS)); } return t; }
  if (w?.cat === 'shape') return shapeToy(id);
  return (MAKE[id] ?? MAKE['cadeau']!)();
}

/** Respiration, clignement, oreilles, queue ; `energy` (0-1) = joie. */
export function animate(t: Toy, time: number, dt: number, talk = 0): void {
  const s = time + t.seed, e = (t.energy = Math.max(0, t.energy - dt * 0.7));
  const br = Math.sin(s * 2.2) * 0.012, hop = e > 0 ? Math.abs(Math.sin(time * 9)) * 0.3 * Math.min(1, e * 1.6) : 0, sq = e > 0 ? Math.cos(time * 18) * 0.06 * Math.min(1, e * 1.6) : 0;
  t.body.position.y = hop; t.body.scale.set(1 - br - sq * 0.5, 1 + br + sq, 1 - br - sq * 0.5);
  if (t.head) { t.head.rotation.z = Math.sin(s * 1.1) * 0.05 + Math.sin(time * 9) * 0.16 * Math.min(1, e); t.head.rotation.x = Math.sin(s * 0.7) * 0.03 + talk * 0.07; }
  if (t.eyes) { const k = (s % 3.7) / 3.7; t.eyes.scale.y = k > 0.962 ? Math.max(0.08, Math.abs((k - 0.981) / 0.019)) : 1; }
  if (t.ears) t.ears.forEach((m, i) => { m.rotation.x = Math.sin(s * 1.6 + i) * 0.05 + Math.sin(time * 14 + i) * 0.22 * Math.min(1, e); });
  if (t.tail) t.tail.rotation.y = Math.sin(s * (e > 0 ? 14 : 3)) * (e > 0 ? 0.5 : 0.22);
  if (t.arms) t.arms.forEach((m, i) => { const sd = i ? 1 : -1; if (t.id === 'fennou') m.rotation.z = sd * (0.45 + Math.sin(s * 1.7) * 0.05 + Math.min(1, e * 1.5) * (1.9 + Math.sin(time * 16) * 0.35)); else m.rotation.z = sd * (0.18 + Math.abs(Math.sin(s * (t.id === 'papillon' || t.id === 'abeille' ? 9 : 1.4))) * (t.id === 'papillon' || t.id === 'abeille' ? 0.5 : 0.06) + Math.min(1, e) * (0.6 + Math.sin(time * 26) * 0.5)); });
  t.pose?.(t, time);   // un geste imposé (applaudir, dire au revoir…)
  if (t.mouthO) t.mouthO.scale.set(1, 0.28 + talk * 1.5 + Math.min(1, e) * 0.9, 1);
}
