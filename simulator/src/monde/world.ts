// MON MONDE — le décor vivant : herbe qui bouge, eau, ciel, papillons, lucioles, ombres douces, fleurs qui poussent sous le doigt.
// Tout est en « instances » (un seul dessin pour des centaines d'objets) : riche à l'œil, léger pour le téléphone.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Clay, make, type Toy } from './toys.ts';

export const wind = { value: 0 };
const NOISE = `
float hh(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
 return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x),mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x),mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
const patch = (m: THREE.Material, vs: [string, string], fs: [string, string], u: Record<string, THREE.IUniform>) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = vs[0] + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vs[1]); s.fragmentShader = fs[0] + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + fs[1]); }; m.customProgramCacheKey = () => vs[1] + fs[1]; return m; };

/** Sol peint : grandes nappes douces de deux teintes, grain fin. */
export function groundMat(base: number, other: number, scale = 1): THREE.Material {
  return patch(new THREE.MeshStandardMaterial({ color: base, roughness: 0.95, envMapIntensity: 0.4 }), ['varying vec3 vG;\n', 'vG = position;'],
    [`varying vec3 vG; uniform vec3 oc; uniform float gs;\n${NOISE}\n`, 'float gn = vn(vG*.55*gs+3.)*.62+vn(vG*1.5*gs)*.38; diffuseColor.rgb = mix(diffuseColor.rgb, oc, smoothstep(.44,.6,gn)*.85); diffuseColor.rgb *= .955+.09*vn(vG*9.*gs); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.13+.02, smoothstep(.62,.8,vn(vG*.8*gs+9.)));'], { oc: { value: new THREE.Color(other) }, gs: { value: scale } });
}
/** Eau de dessin animé : reflets qui dansent. */
export function waterMat(deep: number, shallow: number, scale = 1): THREE.Material {
  return patch(new THREE.MeshStandardMaterial({ color: deep, roughness: 0.12, envMapIntensity: 1.1 }), ['varying vec3 vG;\n', 'vG = position;'],
    [`varying vec3 vG; uniform vec3 oc; uniform float gs; uniform float wt;\n${NOISE}\n`, 'vec3 q = vG*1.7*gs; float a = vn(q+vec3(wt*.22,wt*.12,-wt*.16)), b = vn(q*1.4-vec3(wt*.16,-wt*.1,wt*.2)); float li = 1.-smoothstep(.0,.07,abs(a-b)); diffuseColor.rgb = mix(diffuseColor.rgb, oc, .25+.5*vn(vG*.7*gs+wt*.08)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), li*.42);'], { oc: { value: new THREE.Color(shallow) }, gs: { value: scale }, wt: wind });
}

// ── Herbe et fleurs ──
const SWAY = (k: string) => 'vec4 ip = instanceMatrix*vec4(0.,0.,0.,1.); float sw = position.y*position.y*' + k + '; transformed.x += sw*(sin(wt*1.7+ip.x*.9+ip.z*.7)*.5+sin(wt*3.1+ip.x*2.)*.16); transformed.z += sw*cos(wt*1.3+ip.x*.6)*.28;';
/** Lumière égale des deux côtés d'un brin : sinon l'envers est noir. */
const soft = (m: THREE.Material) => { const f = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { f.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); }; return m; };
const swayMat = (rough = 0.9, k = '1.1') => soft(patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, side: THREE.DoubleSide, envMapIntensity: 0.4 }), ['uniform float wt;\n', SWAY(k)], ['', ''], { wt: wind }));
function tuftGeo(): THREE.BufferGeometry {
  const P: number[] = [], C: number[] = [], Nn: number[] = [];
  for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.3, r = 0.05 + (i % 3) * 0.035, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.5 + ((i * 37) % 10) / 26, w = 0.085, lx = Math.cos(a) * 0.17, lz = Math.sin(a) * 0.17, px = Math.cos(i * 2.1), pz = Math.sin(i * 2.1) * 0.3, y = [0, h * 0.5, h];
    const q: Array<[number, number, number, number]> = [[x - px * w, y[0]!, z - pz * w, 0.95], [x + px * w, y[0]!, z + pz * w, 0.95], [x + lx * 0.35 - px * w * 0.75, y[1]!, z + lz * 0.35 - pz * w, 1.06], [x + lx * 0.35 + px * w * 0.75, y[1]!, z + lz * 0.35 + pz * w, 1.06], [x + lx, y[2]!, z + lz, 1.28]];
    for (const k of [0, 1, 2, 1, 3, 2, 2, 3, 4]) { const v = q[k]!; P.push(v[0], v[1], v[2]); C.push(v[3], v[3], v[3] * 0.96); Nn.push(0, 1, 0.25); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g;
}
function flowerGeo(kind: number): THREE.BufferGeometry {
  const c = new Clay(), W = 0xffffff; c.add(new THREE.CylinderGeometry(0.022, 0.028, 0.6, 5), 0x59b04e, [0, 0.3, 0]); const s = new THREE.SphereGeometry(1, 7, 4);
  if (kind === 0) { for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28; c.add(s, W, [Math.cos(a) * 0.13, 0.63 + Math.sin(a) * 0.07, 0.02 + Math.sin(a) * 0.11], [0.1, 0.07, 0.085]); } c.add(s, 0xffb72e, [0, 0.66, 0.05], [0.085, 0.075, 0.08]); }
  if (kind === 1) { for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.28 + 0.5; c.add(s, W, [Math.cos(a) * 0.055, 0.68, Math.sin(a) * 0.055], [0.085, 0.15, 0.085]); } }
  if (kind === 2) for (let i = 0; i < 6; i++) c.add(s, W, [Math.sin(i * 2.4) * 0.05, 0.42 + i * 0.075, Math.cos(i * 2.4) * 0.05], 0.068 - i * 0.006);
  c.add(s, 0x59b04e, [0.09, 0.2, 0], [0.1, 0.02, 0.045], [0, 0, 0.5]); return mergeGeometries(c.g);
}
const FL = [0xff6f9f, 0xffd23d, 0xffffff, 0xb48bff, 0xff8a5c, 0x7cc4ff], _o = new THREE.Object3D(), _c = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
export type Spot = { p: THREE.Vector3; s: number; n?: THREE.Vector3; c?: number };
function many(geo: THREE.BufferGeometry, mat: THREE.Material, at: Spot[], tint: (i: number) => number, shadow = false): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, at.length)); m.count = at.length;
  at.forEach((a, i) => { _o.position.copy(a.p); _o.quaternion.setFromUnitVectors(UP, a.n ?? UP); _o.quaternion.multiply(_q.setFromAxisAngle(UP, i * 2.39)); _o.scale.set(a.s, a.s * (0.8 + ((i * 53) % 10) / 22), a.s); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); m.setColorAt(i, _c.setHex(a.c ?? tint(i))); });
  m.receiveShadow = true; m.castShadow = shadow; m.frustumCulled = false; return m;
}
export const grass = (at: Spot[], a: number, b: number): THREE.InstancedMesh => { const A = new THREE.Color(a), B = new THREE.Color(b), k = new THREE.Color(); return many(tuftGeo(), swayMat(), at, i => k.copy(A).lerp(B, ((i * 29) % 10) / 10).getHex()); };
export const flowers = (at: Spot[]): THREE.Group => { const g = new THREE.Group(); for (let k = 0; k < 3; k++) g.add(many(flowerGeo(k), swayMat(0.7, '.32'), at.filter((_, i) => i % 3 === k), i => FL[(i * 5 + k * 2) % FL.length]!)); return g; };
export const pebbles = (at: Spot[], c: number): THREE.InstancedMesh => { const g = new THREE.SphereGeometry(1, 10, 7); g.scale(0.3, 0.17, 0.24); return many(g, new THREE.MeshStandardMaterial({ roughness: 0.8 }), at, i => new THREE.Color(c).multiplyScalar(0.86 + (i % 4) * 0.07).getHex(), true); };

// ── Lumière : halo de soleil, points brillants ──
function dotTex(stops: Array<[number, string]>): THREE.Texture { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([k, s]) => g.addColorStop(k, s)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }
let tGlow: THREE.Texture, tSun: THREE.Texture, tBlob: THREE.Texture;
export const glowTex = () => (tGlow ??= dotTex([[0, 'rgba(255,255,255,1)'], [0.18, 'rgba(255,255,255,.75)'], [0.5, 'rgba(255,255,255,.18)'], [1, 'rgba(255,255,255,0)']]));
export function sunGlow(size: number, hex = 0xfff0b8): THREE.Sprite { tSun ??= dotTex([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,1)'], [0.235, 'rgba(255,255,255,.5)'], [0.5, 'rgba(255,255,255,.16)'], [1, 'rgba(255,255,255,0)']]); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tSun, color: hex, transparent: true, depthWrite: false, fog: false })); s.scale.setScalar(size); s.renderOrder = -5; return s; }
/** Grains de lumière qui flottent (pollen le jour, lucioles la nuit). */
export function motes(n: number, box: [number, number, number], hex: number, size: number, blink = false): { o: THREE.Points; tick: (t: number) => void } {
  const p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * box[0]; p[i * 3 + 1] = Math.random() * box[1]; p[i * 3 + 2] = (Math.random() - 0.5) * box[2]; }
  const b = p.slice(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const m = new THREE.PointsMaterial({ map: glowTex(), color: hex, size, transparent: true, opacity: 0.8, depthWrite: false, blending: blink ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false }), o = new THREE.Points(g, m); o.frustumCulled = false;
  return { o, tick: t => { for (let i = 0; i < n; i++) { p[i * 3] = b[i * 3]! + Math.sin(t * 0.3 + i * 1.7) * 0.7; p[i * 3 + 1] = b[i * 3 + 1]! + Math.sin(t * 0.45 + i * 2.3) * 0.4; p[i * 3 + 2] = b[i * 3 + 2]! + Math.cos(t * 0.26 + i) * 0.5; } g.attributes['position']!.needsUpdate = true; if (blink) m.opacity = 0.7 + Math.sin(t * 2.2) * 0.25; } };
}
/** Rayons qui tournent derrière un trésor. */
export function rays(size: number, hex: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(size, size), m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(hex) }, wt: wind, o: { value: 1 } }, vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 u; uniform vec3 c; uniform float wt; uniform float o; void main(){ float r=length(u), a=atan(u.y,u.x); float s=smoothstep(-.25,.25,sin(a*9.+wt*.7)); float k=(1.-smoothstep(.15,1.,r))*(.28+.62*s)+.5*(1.-smoothstep(0.,.42,r)); gl_FragColor=vec4(c,clamp(k,0.,1.)*o); }' });
  return new THREE.Mesh(g, m);
}
/** Air bleuté autour de la planète. */
export function atmosphere(r: number, hex: number, k = 1): THREE.Mesh { return new THREE.Mesh(new THREE.SphereGeometry(r, 64, 48), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, uniforms: { c: { value: new THREE.Color(hex) }, k: { value: k } }, vertexShader: 'varying vec3 n; varying vec3 w; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); w=normalize(-p.xyz); gl_Position=projectionMatrix*p; }', fragmentShader: 'uniform vec3 c; uniform float k; varying vec3 n; varying vec3 w; void main(){ float f=pow(clamp(-dot(n,w),0.,1.),1.6); gl_FragColor=vec4(c,clamp(f*2.1,0.,.75)*k); }' })); }

// ── Ombres de contact : chaque jouet est vraiment posé par terre ──
const BL = 48; export const blobs = (() => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x1c2450, transparent: true, opacity: 0.42, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 }), BL); m.frustumCulled = false; m.renderOrder = 1; m.count = 0; return m; })();
const _p = new THREE.Vector3();
export function placeBlobs(toys: Set<Toy>, on: boolean): void {
  const mat = blobs.material as THREE.MeshBasicMaterial; if (!mat.map) { tBlob = dotTex([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,.72)'], [0.7, 'rgba(255,255,255,.2)'], [1, 'rgba(255,255,255,0)']]); mat.map = tBlob; mat.needsUpdate = true; }
  let i = 0; if (on) for (const t of toys) { if (i >= BL) break; if (!t.root.visible) continue; t.root.getWorldPosition(_p); const s = t.root.scale.x, h = _p.y + t.body.position.y * s; if (h > 1.8 || h < -0.2 || s < 0.05 || !t.root.parent) continue; const k = s * 1.12 * (1 - h / 1.8); _o.position.set(_p.x, 0.02 + i * 0.0004, _p.z + 0.03 * s); _o.quaternion.identity(); _o.scale.set(k, 1, k * 0.72); _o.updateMatrix(); blobs.setMatrixAt(i++, _o.matrix); }
  blobs.count = i; blobs.instanceMatrix.needsUpdate = true;
}

// ── Petites bêtes : papillons qui fuient le doigt, oiseaux au loin ──
export const poke = { p: new THREE.Vector3(0, -99, 0), at: -9 };
const wingGeo = (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(0.05, 0.28, 0.42, 0.38, 0.4, 0.12); s.bezierCurveTo(0.38, 0, 0.16, 0, 0, 0); s.bezierCurveTo(0.14, -0.02, 0.32, -0.14, 0.24, -0.26); s.bezierCurveTo(0.14, -0.34, 0.03, -0.16, 0, 0); const g = new THREE.ShapeGeometry(s, 8); g.rotateX(-Math.PI / 2); return g; });
export function butterfly(hex: number, home: THREE.Vector3): { o: THREE.Group; tick: (t: number, dt: number) => void } {
  const o = new THREE.Group(), w = wingGeo(), m = new THREE.MeshStandardMaterial({ color: hex, side: THREE.DoubleSide, roughness: 0.6, emissive: hex, emissiveIntensity: 0.18 }), L = new THREE.Mesh(w, m), R = new THREE.Mesh(w, m); L.scale.x = -1; const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.26, 4, 8), new THREE.MeshStandardMaterial({ color: 0x4a3550 })); b.rotation.x = Math.PI / 2; o.add(L, R, b); const sd = Math.random() * 50, v = new THREE.Vector3(), a = home.clone(); o.position.copy(home); o.scale.setScalar(0.62); L.castShadow = R.castShadow = true;
  return { o, tick: (t, dt) => { const s = t * 0.42 + sd; a.set(home.x + Math.sin(s) * 1.5 + Math.sin(s * 2.3) * 0.5, home.y + Math.sin(s * 3.1) * 0.35 + Math.sin(t * 7 + sd) * 0.05, home.z + Math.cos(s * 0.8) * 1.1); const d = o.position.distanceTo(poke.p); if (t - poke.at < 1.4 && d < 2.6) { a.add(o.position.clone().sub(poke.p).setY(1.2).multiplyScalar(1.4)); } v.lerp(a.sub(o.position), Math.min(1, dt * 1.6)); o.position.addScaledVector(v, dt * 1.7); o.rotation.y = Math.atan2(v.x, v.z); const f = 0.25 + Math.abs(Math.sin(t * 11 + sd)) * 1.05; R.rotation.z = f; L.rotation.z = -f; } };
}
export function birds(p: THREE.Vector3, W: number, hex = 0xffffff): { o: THREE.Group; tick: (t: number) => void } {
  const o = new THREE.Group(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.1, 0.62, 0.02, -0.12], 3)); const m = new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, fog: false }); const list = [0, 1, 2].map(i => { const q = new THREE.Group(), a = new THREE.Mesh(g, m), b = new THREE.Mesh(g, m); b.scale.x = -1; q.add(a, b); q.position.set(-i * 0.9, (i % 2) * 0.55, 0); q.scale.setScalar(0.55); o.add(q); return { a, b, i }; });
  return { o, tick: t => { const k = ((t * 0.045) % 1) * 2 - 1; o.position.set(p.x + k * W * 1.6, p.y + Math.sin(t * 0.5) * 0.3, p.z); list.forEach(({ a, b, i }) => { const f = Math.sin(t * 6 + i) * 0.55; a.rotation.z = f; b.rotation.z = -f; }); } };
}

/** Une fleur (ou un coquillage, une étoile…) pousse là où l'enfant touche le sol : aucun geste ne reste sans réponse. */
export class Garden {
  list: Array<{ o: THREE.Object3D; t: number; s: number }> = []; geo = [0, 1, 2].map(flowerGeo); mat = [0, 1, 2].map(() => 0); n = 0;
  constructor(public root: THREE.Group) { }
  plant(p: THREE.Vector3): void { const h = FL[this.n % FL.length]!, m = new THREE.MeshStandardMaterial({ vertexColors: true, color: h, roughness: 0.7 }), o = new THREE.Mesh(this.geo[this.n++ % 3]!, m); o.castShadow = true; o.position.copy(p).setY(0); o.rotation.y = Math.random() * 6; o.scale.setScalar(0.001); this.root.add(o); this.list.push({ o, t: 0, s: 0.85 + Math.random() * 0.4 }); if (this.list.length > 14) { const x = this.list.shift()!; x.o.removeFromParent(); } }
  tick(t: number, dt: number): void { for (const f of this.list) { f.t += dt; const k = Math.min(1, f.t / 0.7), e = k >= 1 ? 1 : 2 ** (-9 * k) * Math.sin((k * 10 - 0.75) * 2.0944) + 1; f.o.scale.setScalar(Math.max(0.001, f.s * e)); f.o.rotation.z = Math.sin(t * 1.7 + f.o.position.x) * 0.07; } }
}
void make;
