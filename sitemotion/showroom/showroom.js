// Showroom 3D d'un site motion : la voiture tourne (scroll + doigt), la portière s'ouvre, on s'assoit dedans.
// Le modèle est rendu en direct par le téléphone : net à toutes les tailles, et moins lourd qu'une vidéo.
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ss = (a, b, v) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t, V = (x, y, z) => new T.Vector3(x, y, z);
const cnv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; };
const tex = (c, o = {}) => Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace, anisotropy: 8 }, o);

/** Lumière : une boîte noire avec de grands panneaux blancs et les néons de l'agence, reflétée par la carrosserie. */
function studio(r, accent) {
  const s = new T.Scene(), add = (w, h, x, y, z, c, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, .6, 0); s.add(m); };
  s.add(new T.Mesh(new T.SphereGeometry(30, 24, 16), new T.MeshBasicMaterial({ color: '#0b0c0f', side: 1 })));
  const fl = new T.Mesh(new T.CircleGeometry(24, 32), new T.MeshBasicMaterial({ color: '#150b06' })); fl.rotation.x = -Math.PI / 2; fl.position.y = -.4; s.add(fl);
  add(3.2, 11, 0, 8, 0, '#fffaf2', 11); add(1.1, 13, -5, 6.5, 0, '#f4f6ff', 8); add(1.1, 13, 5, 6.5, 0, '#f4f6ff', 8);
  add(5, 2.6, -9, 2.6, 7, '#eef3ff', 4.5); add(5, 2.6, 9, 2.6, 7, '#fff6ea', 4.5); add(5, 2.6, -10, 2.8, -3, '#eef3ff', 2.4); add(5, 2.6, 10, 2.8, -3, '#fff6ea', 2.4); add(8, 2, 0, 3, 11, '#ffffff', 2.4);
  for (const y of [.9, 1.7, 2.5]) { add(7, .12, -4, y, -8, accent, 16); add(7, .12, 4, y, -8, accent, 16); } add(9, .1, -10, 1.2, -2, accent, 10); add(9, .1, 10, 1.2, -2, accent, 10);
  const g = new T.PMREMGenerator(r), t = g.fromScene(s, .012, .1, 60).texture; g.dispose(); return t;
}
function cabin(r) { const s = new T.Scene(); s.add(new T.Mesh(new T.SphereGeometry(20, 16, 12), new T.MeshBasicMaterial({ color: '#15130f', side: 1 }))); for (const [w, h, x, y, z, k] of [[6, 10, 0, 9, 0, 3.4], [8, 2.4, -8, 2.4, 0, 2.2], [8, 2.4, 8, 2.4, 0, 2.2], [9, 2.2, 0, 2.6, 9, 1.6]]) { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color('#fff1dd').multiplyScalar(k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 1, 0); s.add(m); } const g = new T.PMREMGenerator(r), t = g.fromScene(s, .038, .1, 40).texture; g.dispose(); return t; }
const glow = c => tex(cnv(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, c); g.addColorStop(.25, c.replace(',1)', ',.35)')); g.addColorStop(1, c.replace(',1)', ',0)')); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }));

function place(scene, cfg, small) {
  const a = new T.Color(cfg.accent), orange = '#' + a.clone().multiplyScalar(.3).getHexString();
  // sol : damier de dalles nervurées
  const n = 1024, t = tex(cnv(n, n, x => { const k = n / 4; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const o = (i + j) % 2; x.fillStyle = o ? orange : '#060607'; x.fillRect(i * k, j * k, k, k); for (let q = 0; q < 16; q++) { x.fillStyle = q % 2 ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.035)'; o ? x.fillRect(i * k, j * k + q * k / 16, k, k / 32) : x.fillRect(i * k + q * k / 16, j * k, k / 32, k); } x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = 4; x.strokeRect(i * k, j * k, k, k); } }));
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(13, 13);
  const floor = new T.Mesh(new T.PlaneGeometry(26, 26), new T.MeshStandardMaterial({ map: t, roughness: .62, metalness: 0, envMapIntensity: .3 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  // le sol s'efface dans le noir
  const fade = new T.Mesh(new T.PlaneGeometry(60, 60), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: tex(cnv(512, 512, x => { const g = x.createRadialGradient(256, 256, 22, 256, 256, 108); g.addColorStop(0, 'rgba(11,11,12,0)'); g.addColorStop(.55, 'rgba(11,11,12,.72)'); g.addColorStop(1, 'rgba(11,11,12,1)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512); })) })); fade.rotation.x = -Math.PI / 2; fade.position.y = .004; fade.renderOrder = 1; scene.add(fade);
  // ombre sous la voiture
  const sh = new T.Mesh(new T.PlaneGeometry(4.2, 7.6), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: tex(cnv(256, 512, x => { for (const [mx, my, b, o] of [[62, 82, 70, .95], [74, 92, 24, .95], [74, 92, 10, .7]]) { x.save(); x.shadowColor = `rgba(0,0,0,${o})`; x.shadowBlur = b; x.shadowOffsetX = 600; x.fillStyle = '#000'; x.fillRect(mx - 600, my, 256 - 2 * mx, 512 - 2 * my); x.restore(); } })) })); sh.rotation.x = -Math.PI / 2; sh.position.y = .008; sh.renderOrder = 2; scene.add(sh);
  // façade de l'agence : panneaux noirs, néons, enseigne
  const F = new T.Group; scene.add(F); const wall = new T.Mesh(new T.PlaneGeometry(15, 4.6), new T.MeshStandardMaterial({ color: '#0c0c0e', roughness: .3, envMapIntensity: .3, transparent: true, depthWrite: false, alphaMap: new T.CanvasTexture(cnv(256, 4, x => { const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, '#000'); g.addColorStop(.14, '#fff'); g.addColorStop(.86, '#fff'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 256, 4); })) })); wall.renderOrder = -1; wall.position.set(0, 2.3, -6.2); F.add(wall);
  const neon = new T.MeshBasicMaterial({ color: a.clone().multiplyScalar(1.6), toneMapped: false }), core = new T.MeshBasicMaterial({ color: '#ffd9b8', toneMapped: false }), gl = new T.MeshBasicMaterial({ map: glow(`rgba(${[a.r, a.g, a.b].map(v => Math.round(Math.pow(v, 1 / 2.2) * 255)).join(',')},1)`), transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .55 });
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) { const w = 3.1, x = sx * 5, y = .45 + i * .62, m = new T.Mesh(new T.BoxGeometry(w, .05, .05), neon), c = new T.Mesh(new T.BoxGeometry(w, .018, .06), core), g = new T.Mesh(new T.PlaneGeometry(w * 1.5, .95), gl); m.position.set(x, y, -6.12); c.position.copy(m.position); g.position.set(x, y, -6.08); F.add(m, c, g); }
  if (cfg.logo) new T.TextureLoader().load(cfg.logo, l => { l.colorSpace = T.SRGBColorSpace; l.anisotropy = 8; const w = 4.6, h = w * l.image.height / l.image.width, m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: l, transparent: true, toneMapped: false })); m.position.set(0, 2.62, -6.05); F.add(m); });
  // lumières de la ville, floues, devant la voiture
  const P = [], C = [], col = ['#ffb469', '#ff7a2a', '#ffe1b8', '#9fc0ff', '#ff5a3c'].map(c => new T.Color(c)); let sd = 7; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < (small ? 260 : 420); i++) { const an = -.35 + rnd() * (Math.PI + .7), d = 17 + rnd() * 16, c = col[rnd() * 5 | 0]; P.push(Math.cos(an) * d, .35 + Math.pow(rnd(), 3.2) * 7, Math.sin(an) * d); C.push(c.r, c.g, c.b); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  scene.add(new T.Points(g, new T.PointsMaterial({ size: 1.5, map: glow('rgba(255,255,255,1)'), vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .85 })));
  return F;
}

function materials(cfg, env) {
  const P = o => new T.MeshPhysicalMaterial(o), S = o => new T.MeshStandardMaterial(o), leather = cfg.leather || '#bfae94', dark = '#17130f';
  const paint = P({ color: cfg.paint || '#eef0ee', roughness: .34, metalness: 0, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: .74 }), chrome = S({ color: '#e9ebee', metalness: 1, roughness: .12, envMapIntensity: 1.15 }), black = S({ color: '#0b0b0c', roughness: .6 }), gloss = S({ color: '#050506', roughness: .12 });
  const glass = P({ color: '#0a0d10', roughness: .02, metalness: 0, transparent: true, opacity: .38, envMapIntensity: 1.3, side: 2, depthWrite: false }), inn = o => S({ envMap: env, envMapIntensity: .62, side: 2, ...o });
  const lamp = S({ color: '#fff', emissive: '#e8f1ff', emissiveIntensity: 0 }), tail = S({ color: '#4a0503', emissive: '#ff1a08', emissiveIntensity: .5, roughness: .3 });
  return { paint, lamp, tail, glass, map: {
    primary_paint: paint, secondary_paint: paint, grille: P({ color: '#e2e4e1', roughness: .3, clearcoat: 1, clearcoatRoughness: .05 }), ext_chrome: chrome, ext_matte: black, ext_gloss: gloss, windshield: glass,
    tailight_int_chrome: chrome, hdlight_inner_chrome: chrome, tailight_red_strip: tail, ext_light: S({ color: '#7a0d08', emissive: '#ff2410', emissiveIntensity: .25, roughness: .35 }), headlight_beam: lamp, small_light: lamp,
    tailinght_inner_glass: glass, brake_light_glass: P({ color: '#8f0c06', transparent: true, opacity: .55, roughness: .08, envMapIntensity: 1.2 }), light_glass: P({ color: '#fff', transparent: true, opacity: .12, roughness: .02, depthWrite: false }), hdlight_inner_glass: P({ color: '#fff', transparent: true, opacity: .16, roughness: .05, depthWrite: false }), extra_light_glass: P({ color: '#fff', transparent: true, opacity: .2, roughness: .05, depthWrite: false }),
    mirror_glass: S({ color: '#cfd5dc', metalness: 1, roughness: .04 }), brake: S({ color: '#5c5f63', metalness: .9, roughness: .4 }), rim: S({ color: '#d3d6da', metalness: .95, roughness: .22 }), wheel_rubber: S({ color: '#1a1a1b', roughness: .85, metalness: 0 }),
    seat: inn({ color: leather, roughness: .5 }), doorcard: inn({ color: leather, roughness: .52 }), doortrim: inn({ color: '#4a2415', roughness: .2, envMapIntensity: .6 }), doormetal: inn({ color: '#dfe2e5', metalness: 1, roughness: .2, envMapIntensity: .8 }), tub: inn({ vertexColors: true, roughness: .85 }), dash: inn({ vertexColors: true, roughness: .45 }), console: inn({ color: dark, roughness: .4 }), steer: inn({ color: '#14110f', roughness: .45 }), wheelhub: inn({ color: '#14110f', roughness: .4 }), int_blocking: inn({ color: dark, roughness: .5 }) } };
}
const bands = (geo, f) => { const p = geo.attributes.position, n = geo.attributes.normal, c = new Float32Array(p.count * 3), k = new T.Color; for (let i = 0; i < p.count; i++) { k.set(f(p.getX(i), p.getY(i), p.getZ(i), n ? n.getY(i) : 0)); c.set([k.r, k.g, k.b], i * 3); } geo.setAttribute('color', new T.BufferAttribute(c, 3)); };

export async function mount(el, cfg) {
  const small = Math.min(innerWidth, innerHeight) < 700, r = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  let dpr = Math.min(devicePixelRatio || 1, small ? 2 : 1.75); r.setPixelRatio(dpr); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = .95; r.setClearColor('#0b0b0c'); el.prepend(r.domElement);
  const scene = new T.Scene(); scene.environment = studio(r, cfg.accent); const cam = new T.PerspectiveCamera(30, 1, .03, 80);
  const FRONT = place(scene, cfg, small), M = materials(cfg, cabin(r)), L = new T.PointLight('#ffe9d2', 0, 4, 1.6), L2 = new T.PointLight('#ffe9d2', 0, 4, 1.6); L.position.set(0, 1.18, -.75); L2.position.set(0, 1.18, .35); scene.add(L, L2);
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(cfg.model, e => cfg.progress?.(cl(e.loaded / (cfg.bytes || e.total || 1))));
  const G = { body: new T.Group }, hinge = { dfl: V(.83, 0, .93), dfr: V(-.83, 0, .93), drl: V(.83, 0, -.97), drr: V(-.83, 0, -.97) }; scene.add(G.body);
  for (const k in hinge) { G[k] = new T.Group; G[k].position.copy(hinge[k]); scene.add(G[k]); }
  const list = []; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse(o => o.isMesh && list.push(o));
  for (const o of list) {
    let q = o; while (q && !/__/.test(q.name)) q = q.parent; const [grp, mat] = q.name.split('__'); const m = new T.Mesh(o.geometry, M.map[mat] || M.map.int_blocking); o.geometry = m.geometry;
    const h = hinge[grp]; m.applyMatrix4(o.matrixWorld); if (h) m.position.sub(h); m.updateMatrix();
    if (['tub', 'dash'].includes(mat)) { const geo = m.geometry = o.geometry.clone(); for (const a of ['position', 'normal']) { const s = geo.attributes[a], f = new Float32Array(s.count * 3); for (let i = 0; i < s.count; i++) f.set([s.getX(i), s.getY(i), s.getZ(i)], i * 3); geo.setAttribute(a, new T.BufferAttribute(f, 3)); } geo.applyMatrix4(o.matrixWorld);
      m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
      bands(geo, mat === 'tub' ? (x, y, z) => y > .92 ? '#d6c9b2' : y < .34 ? '#1b1613' : (cfg.leather || '#bfae94') : (x, y) => y > .9 ? '#17130f' : y > .72 ? '#4a2415' : (cfg.leather || '#bfae94')); }
    if (mat === 'wheel_rubber' || mat === 'rim') { const s = o.material; m.material = m.material.clone(); m.material.normalMap = s.normalMap; }
    if (m.material.transparent) m.renderOrder = 5; G[grp].add(m);
  }
  const box = (w, h, d, m, x, y, z, rx = 0) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.x = rx; G.body.add(b); return b; };
  if (cfg.logo) new T.TextureLoader().load(cfg.logo, l => { const c = tex(cnv(512, 128, x => { x.fillStyle = '#09090a'; x.fillRect(0, 0, 512, 128); x.strokeStyle = '#c9ccd0'; x.lineWidth = 6; x.strokeRect(3, 3, 506, 122); const k = Math.min(440 / l.image.width, 100 / l.image.height), w = l.image.width * k, h = l.image.height * k; x.drawImage(l.image, 256 - w / 2, 64 - h / 2, w, h); })), m = new T.MeshStandardMaterial({ map: c, roughness: .4 }); for (const [z, ry, y] of [[cfg.plate?.[0] ?? 2.475, 0, .395], [cfg.plate?.[1] ?? -2.475, Math.PI, .7]]) { const p = new T.Mesh(new T.PlaneGeometry(.46, .115), m); p.position.set(0, y, z); p.rotation.y = ry; G.body.add(p); }
    const sc = tex(cnv(512, 220, x => { x.fillStyle = '#060607'; x.fillRect(0, 0, 512, 220); const k = 380 / l.image.width, h = l.image.height * k; x.drawImage(l.image, 66, 110 - h / 2, 380, h); })); const e = new T.Mesh(new T.PlaneGeometry(.27, .116), new T.MeshBasicMaterial({ map: sc, toneMapped: false })); e.position.set(0, .905, (cfg.dashZ ?? .56) - .006); e.rotation.y = Math.PI; G.body.add(e); dirty = 3; });
  const halo = [-1, 1].map(s => { const m = new T.Sprite(new T.SpriteMaterial({ map: glow('rgba(225,238,255,1)'), blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 })); m.position.set(s * .6, .7, 2.36); m.scale.setScalar(1.5); scene.add(m); return m; });
  const beam = [-1, 1].map(s => { const m = new T.Mesh(new T.PlaneGeometry(2.2, 5), new T.MeshBasicMaterial({ map: tex(cnv(128, 256, x => { const g = x.createRadialGradient(64, 40, 4, 64, 90, 150); g.addColorStop(0, 'rgba(225,238,255,.75)'); g.addColorStop(.5, 'rgba(225,238,255,.16)'); g.addColorStop(1, 'rgba(225,238,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 256); const e = x.createLinearGradient(0, 0, 128, 0); x.globalCompositeOperation = 'destination-in'; e.addColorStop(0, 'transparent'); e.addColorStop(.35, '#000'); e.addColorStop(.65, '#000'); e.addColorStop(1, 'transparent'); x.fillStyle = e; x.fillRect(0, 0, 128, 256); })), transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0 })); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI; m.position.set(s * .62, .02, 4.9); m.renderOrder = 3; scene.add(m); return m; });

  const S = { p: 0, tp: 0, yaw: 0, tyaw: 0, pitch: 0, tpitch: 0, door: 0, all: false, lights: false, li: 0, v: 0 }; let W = 0, H = 0, dirty = 2, last = 0, slow = 0;
  const seat = cfg.seat || { eye: [.07, .97, -.82], look: [.0, .8, 1.2] }, EYE = V(...seat.eye), LOOK = V(...seat.look), DOOR = cfg.door || 'drl', side = DOOR === 'drl' ? 1 : -1, a0 = cfg.start ?? .62, e = new T.Euler(0, 0, 0, 'YXZ'), q1 = new T.Quaternion, q2 = new T.Quaternion, o3 = new T.PerspectiveCamera;
  const size = () => { W = el.clientWidth; H = el.clientHeight; r.setSize(W, H, false); cam.aspect = W / H; dirty = 2; };
  const orbit = (az, h, out) => { const wide = Math.abs(5.1 * Math.sin(az)) + Math.abs(2.1 * Math.cos(az)), f = Math.tan(cam.fov * Math.PI / 360) * cam.aspect, d = Math.max(wide / 2 / f * (W < 700 ? 1.02 : 1.28) + 1.1, 6.4); out.position.set(Math.sin(az) * d, h + d * .06, Math.cos(az) * d); out.lookAt(0, W < 700 ? .55 : .5, 0); return out; };
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; const k = 1 - Math.pow(.0008, dt);
    S.p += (S.tp - S.p) * k; S.yaw += (S.tyaw - S.yaw) * k; S.pitch += (S.tpitch - S.pitch) * k; S.li += ((S.lights ? 1 : 0) - S.li) * k;
    const p = S.p, turn = cl(p / .56), go = ss(.56, .70, p), ins = ss(.70, .82, p), tour = cl((p - .82) / .18), open = Math.max(ss(.56, .69, p) * (1 - ss(.8, .87, p)), 0);
    S.door += ((S.all && p < .6 ? 1 : 0) - S.door) * k;
    const A = { dfl: S.door * 1.02, dfr: -S.door * 1.02, drl: -S.door * 1.15, drr: S.door * 1.15 }; A[DOOR] = -side * Math.max(open * 1.42, S.door * 1.15); for (const d in A) G[d].rotation.y = d[1] === 'f' ? -A[d] : -A[d];
    // 1. tour complet  2. vers la portière  3. assis, on regarde autour
    const aEnd = a0 + Math.PI * 2 + (side * 1.75 - a0); let az = mix(a0, aEnd, turn) + S.yaw * (1 - go); cam.fov = mix(30, W < 700 ? 74 : 58, Math.max(go * .35, ins)); cam.near = mix(1, .03, cl(go * 4)); if (W >= 900) cam.setViewOffset(W, H, -W * .13 * (1 - go), -H * .03 * (1 - go), W, H); else cam.clearViewOffset(); cam.updateProjectionMatrix();
    orbit(az, mix(1.15, .95, turn), o3); cam.position.copy(o3.position); q1.copy(o3.quaternion);
    if (go > 0) {
      const near = V(side * 2.15, 1.1, .12), mid = V(side * .86, 1.0, -.5); cam.position.lerp(near, go); o3.position.copy(cam.position); o3.lookAt(side * .1, .74, -.8); q1.slerp(o3.quaternion, go);
      if (ins > 0) { const a = ss(0, .55, ins), b = ss(.45, 1, ins); cam.position.lerp(mid, a).lerp(EYE, b); o3.position.copy(cam.position); const t = V(-side * .5, .78, -.5).lerp(LOOK, b); o3.lookAt(t); q1.slerp(o3.quaternion, 1); }
    }
    if (ins > .98 || tour > 0) { o3.position.copy(EYE); const w = Math.sin(tour * Math.PI * 2) * .55 * (1 - ss(.9, 1, tour)); o3.lookAt(LOOK); e.setFromQuaternion(o3.quaternion); e.y += w * side + S.yaw * ins; e.x += S.pitch * ins - Math.sin(tour * Math.PI) * .04; q2.setFromEuler(e); q1.copy(q2); }
    cam.quaternion.copy(q1); FRONT.visible = cam.position.z > -5.8;
    L.intensity = mix(.25, 1.15, go); L2.intensity = mix(.18, .8, go); M.lamp.emissiveIntensity = S.li * 6; M.tail.emissiveIntensity = .5 + S.li * 2.2; halo.forEach(h => { h.material.opacity = S.li * cl(Math.cos(az) * 1.6); }); beam.forEach(b => b.material.opacity = S.li * .8);
    M.glass.opacity = mix(.38, .16, ins);
    const mv = Math.abs(S.tp - S.p) + Math.abs(S.tyaw - S.yaw) * .1 + Math.abs(S.tpitch - S.pitch) * .1 + Math.abs((S.lights ? 1 : 0) - S.li) * .1 + Math.abs((S.all && p < .6 ? 1 : 0) - S.door) * .1; if (mv > 2e-5) dirty = 3;
    if (dirty > 0) { dirty--; const t = performance.now(); r.render(scene, cam); if (dt > .034 && mv > 1e-3) { if (++slow > 25 && dpr > 1) { dpr = Math.max(1, dpr - .35); r.setPixelRatio(dpr); size(); slow = 0; } } else slow = Math.max(0, slow - 1); }
    cfg.tick?.(S, { turn, go, ins, tour });
  }
  let on = false, id = 0; const loop = t => { frame(t); id = on ? requestAnimationFrame(loop) : 0; };
  size(); new ResizeObserver(size).observe(el); r.domElement.addEventListener('webglcontextlost', ev => { ev.preventDefault(); cfg.lost?.(); }); if (r.compileAsync) await r.compileAsync(scene, cam);
  // doigt ou souris : horizontal = tourner, vertical = la page défile
  let d = null; el.addEventListener('pointerdown', ev => { if (ev.target.closest('button,a')) return; d = [ev.clientX, ev.clientY, S.tyaw, S.tpitch]; el.setPointerCapture?.(ev.pointerId); }); el.addEventListener('pointermove', ev => { if (!d) return; const i = S.p > .74; S.tyaw = d[2] + (ev.clientX - d[0]) / W * (i ? 1.9 : -5.2) * (i ? 1 : 1); if (i) { S.tyaw = cl(S.tyaw, -2.6, 2.6); if (ev.pointerType === 'mouse') S.tpitch = cl(d[3] + (ev.clientY - d[1]) / H * 1.1, -.6, .6); } cfg.dragged?.(); }); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { d = null; });
  let was = false;
  return { S, set(p) { S.tp = cl(p); const i = p > .7; if (i !== was) { was = i; S.tyaw = i ? 0 : S.tyaw % (Math.PI * 2); S.tpitch = 0; if (i) S.yaw = S.yaw % (Math.PI * 2); } }, jump(p) { S.p = S.tp = p; S.yaw = S.tyaw = 0; dirty = 3; }, spin(a) { S.tyaw += a; }, lights(v) { S.lights = v; }, doors(v) { S.all = v; }, play(v) { if (v && !on) { on = true; last = 0; id = requestAnimationFrame(loop); } else if (!v) on = false; }, frame, size, r, scene, cam, G, M, T };
}
