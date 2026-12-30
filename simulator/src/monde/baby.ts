// MON MONDE — les jeux des tout-petits (avant 2 ans), quand on ne parle pas encore mais qu'on dit déjà quelques mots.
// Règles : tout ce qu'il touche répond tout de suite, où qu'il pose la main ; jamais de « non » ; un mot à la fois, répété,
// suivi d'une vraie pause pour qu'il essaie ; et si personne ne touche, le jeu montre l'exemple puis se tait.
import * as THREE from 'three';
import { G, span, V, defer, wait, tw, ease, jump, popIn, popOut, burst, puff, confetti, onAny, time, dbg, shot } from './engine.ts';
import { Stage } from './stage.ts';
import { Clay, GLOSS, PASTEL, make, fennou, shapeToy, type Toy } from './toys.ts';
import { say, sayTap, cry, sfx, bar, warm, listen, micOn, talking } from './audio.ts';
import { choose, shuffle, one, rnd, learn, heard, photos, says, S, TEST, word } from './store.ts';
import { FIRST, NOISES } from './words.ts';
import { bush, type Game } from './games.ts';
import { toys as toysSet, talker } from './engine.ts';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Toute la surface de l'écran répond : une paume, trois doigts, un coin, c'est bon. */
function anywhere(on: () => void): () => void {
  let last = -9; const f = () => { if (time() - last < 0.16) return; last = time(); on(); };
  onAny.raw = (_x, _y, ph) => { if (ph === 0) f(); return true; }; dbg.auto = f; return () => { onAny.raw = null; dbg.auto = null; };
}
/** Bruit de la chose : le vrai cri, ou la voix qui l'imite. */
const noise = (id: string, vol = 0.6): void => { void cry(word(id)?.cry, vol); };

// ── 1. Mes premiers mots ── une chose à la fois, en très grand
let recent: string[] = [];
const FAMILIAR = 10;
/** 5 mots en apprentissage à la fois (les répétitions font apprendre), et de temps en temps un mot qu'il dit déjà : il réussit. */
export function nextWord(r: number): string {
  const ok = FIRST.filter(id => word(id) && (word(id).cat !== 'family' || photos.has(id))), n = (id: string) => S.words[id]?.n ?? 0, sure = ok.filter(says), rest = ok.filter(id => !says(id)), learning = [...rest.filter(id => n(id) < FAMILIAR), ...rest.filter(id => n(id) >= FAMILIAR)].slice(0, 5);
  const free = (l: string[]) => l.filter(id => !recent.includes(id)), pool = r === 0 && free(sure).length ? free(sure) : free(learning).length ? free(learning) : learning;
  const id = [...pool].sort((a, b) => n(a) - n(b) + (Math.random() - 0.5) * 3)[0]!; recent = [id, ...recent].slice(0, 4); return id;
}
export const mots: Game = async (st, _lvl, r) => {
  const id = nextWord(r), key = `n-${id}`, imit = NOISES[id] ? `e-${id}` : key, p = G(0, V.tall ? -0.2 : -0.42), size = V.tall ? 3.1 : 2.9; warm([key, imit, 'toi', 'touch', 'heard']);
  // un rond de lumière au sol : son œil va droit dessus
  const spot = new THREE.Mesh(new THREE.CircleGeometry(size * 0.72, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false })); spot.rotation.x = -Math.PI / 2; spot.position.copy(p).setY(0.03); st.play.add(spot); void popIn(spot);
  const t = make(id); st.add(t); t.root.position.copy(p); t.root.scale.setScalar(0.001); const mic = micOn(); sfx.pop(); await popIn(t.root, size, 760); t.energy = 0.6; noise(id, 0.4); await Promise.race([say(key), wait(3000)]);
  let n = 0, last = time(), mode: 'touch' | 'turn' = 'touch'; const start = time(), d = defer<void>();
  const off = anywhere(() => { last = time(); t.energy = Math.max(t.energy, 0.9); sfx.boing(); burst(p.clone().add(v(0, size * 0.6, 0.8)), 14, 0.9); void tw(360, k => { const q = Math.sin(k * Math.PI) * 0.13; t.root.scale.set(size * (1 + q), size * (1 - q), size * (1 + q)); }, ease.lin); if (mode === 'turn') return; n++; if (n % 2) sayTap(key); else { noise(id); sayTap(imit); } if (n >= 3) void wait(1500).then(() => d.ok(), () => {}); });
  let nudged = 0; st.fns.push(() => { if (mode !== 'touch') return; if (time() - last > 4.5 && !talking() && nudged < 3) { nudged++; last = time(); t.energy = 1; void say(nudged === 1 ? 'touch' : key, { short: nudged === 1 }); } if (time() - start > 20) d.ok(); });
  await d.p; mode = 'turn';
  // à lui : Fennou se tait, l'image attend, un cercle respire. C'est dans ce silence qu'il essaie.
  await Promise.race([say(key), wait(3200)]); await Promise.race([say('toi', { short: true }), wait(1500)]); const ring = new THREE.Mesh(new THREE.TorusGeometry(size * 0.72, 0.09, 12, 60), new THREE.MeshBasicMaterial({ color: 0xffd23d })); ring.rotation.x = Math.PI / 2; ring.position.copy(p).setY(0.08); st.play.add(ring); st.fns.push(q => { ring.scale.setScalar(1 + Math.sin(q * 4) * 0.07); });
  const has = await mic, voice = has ? await Promise.race([listen(4200), wait(4300).then(() => false)]) : (await wait(3200), false);
  off(); heard(id); t.energy = 1.6; if (voice) { sfx.party(); confetti(60); await Promise.race([say('heard', { short: true }), wait(2600)]); } else sfx.star(); burst(p.clone().add(v(0, size * 0.7, 0.8)), 26, 1.1); await Promise.race([say(key), wait(3000)]); void popOut(ring); await popOut(t.root, 320); return true;
};

// ── 2. Les animaux ── on touche, ça crie ; à la fin seulement, une question facile
export const animaux: Game = async (st, _lvl, r) => {
  const quiz = r >= 2, n = quiz ? 2 : V.tall ? 3 : 3, set = choose(['animal'], n), slots = quiz || !V.tall ? st.grid(n) : [{ x: 0, y: 0.16, s: 1.95 }, { x: -0.46, y: -0.42, s: 1.75 }, { x: 0.46, y: -0.42, s: 1.75 }]; warm(set.all.flatMap(w => [`n-${w.id}`, `e-${w.id}`]));
  const it = set.all.map((w, i) => ({ id: w.id, t: st.put(w.id, slots[i]!.x, slots[i]!.y, slots[i]!.s, 0, i * 160), hits: 0 })), d = defer<void>(); await wait(700 + n * 130);
  if (!quiz) {
    let total = 0, end = false; st.ask('beasts'); st.fns.push(() => { st.target = it.find(o => !o.hits)?.t ?? null; });
    it.forEach(o => st.tap(o.t, () => { if (end) return; o.hits++; total++; o.t.energy = 1.1; burst(o.t.root.position.clone().setY(1.2), 12, 0.8); sfx.hop(); if (o.hits % 2 || !NOISES[o.id]) { noise(o.id, 0.55); sayTap(`n-${o.id}`); } else { sayTap(`e-${o.id}`); } if (o.hits === 1) heard(o.id); if (it.every(x => x.hits) && total >= 5) { end = true; st.q = []; void wait(1700).then(() => d.ok(), () => {}); } }, 0.62));
    await d.p; noise(it[0]!.id, 0.3); it.forEach(o => { o.t.energy = 1.4; }); await st.win(); return true;
  }
  const good = it.find(o => o.id === set.target.id)!; let miss = 0; st.ask(`q-${good.id}`); void wait(5200).then(() => { st.target = good.t; good.t.energy = 1; }, () => {});
  it.forEach(o => st.tap(o.t, () => { o.t.energy = 1; if (o === good) { d.ok(); return; } miss++; noise(o.id, 0.5); st.target = good.t; void say(`n-${o.id}`).then(() => wait(250)).then(() => { if (st.q.length) { st.ask(st.q); good.t.energy = 1; } }).catch(() => {}); }, 0.62));
  await d.p; learn(good.id, miss === 0); st.q = []; it.forEach(o => { if (o !== good) void popOut(o.t.root, 300); }); noise(good.id); burst(good.t.root.position.clone().setY(1.2), 26, 1); await jump(good.t.root, G(0, V.tall ? -0.24 : -0.42), 1.2, 520); await Promise.race([say(`n-${good.id}`), wait(2600)]); await st.win(good.t.root.position); return true;
};

// ── 3. Coucou ! ── le jeu que tous les bébés du monde connaissent
export const coucou: Game = async (st, _lvl, r) => {
  const fam = [...photos.keys()].filter(k => word(k)), id = fam.length && r % 2 === 0 ? one(fam) : choose(['animal'], 2).target.id, n = r === 0 ? 1 : 2, at = rnd(n), slots = n === 1 ? [{ x: 0, y: V.tall ? -0.18 : -0.4, s: V.tall ? 3 : 2.7 }] : st.grid(2, 0.24, -0.46), d = defer<void>(); let open = false; warm(['coucou', `n-${id}`, 'hidden']);
  const hats = slots.map(s => { const g = new THREE.Group(); g.add(bush()); g.position.copy(G(s.x, s.y)); st.play.add(g); void popIn(g, s.s * 0.9); return g; }), H = hats[at]!, t = make(id), sz = slots[at]!.s * 0.95; st.add(t); t.root.scale.setScalar(sz); t.root.visible = false; await wait(650); t.root.position.copy(H.position).add(v(0, -sz * 0.4, -sz * 0.55)); t.root.visible = true;
  let ph = 0; st.fns.push((_t, dt) => { if (open) return; ph += dt; const up = Math.max(0, Math.sin(ph * 1.5)); t.root.position.y = -sz * 0.42 + up * sz * 0.42; H.children[0]!.rotation.z = Math.sin(ph * 12) * 0.04 * up; }); noise(id, 0.4); st.ask('hidden');
  const found = () => { if (!open) { open = true; d.ok(); } }; let off = () => {};
  if (n === 1) off = anywhere(found); else hats.forEach((h, i) => st.tap({ root: h } as unknown as Toy, () => { if (i === at) { found(); return; } sfx.hop(); puff(h.position.clone().setY(0.4), 0xffffff, 8); void tw(500, k => { h.rotation.z = Math.sin(k * 15) * 0.1 * (1 - k); }, ease.lin); ph = 0.3; }, 0.66));
  void wait(14000).then(found, () => {}); await d.p; off(); st.q = []; sfx.whoosh(); sfx.boing(); void say('coucou', { short: true }); await jump(t.root, H.position.clone().add(v(0, 0, sz * 0.72)), 1.7, 560); t.energy = 1.8; burst(t.root.position.clone().setY(sz * 0.6), 34, 1.2); void cry('rire', 0.5); await wait(1150); await Promise.race([say(`n-${id}`), wait(2800)]); heard(id); await st.win(t.root.position); return true;
};

// ── 4. Boum ! ── chaque doigt pose un cube ; le dernier fait tout tomber
export const boum: Game = async (st, _lvl, r) => {
  const N = 3 + Math.min(1, r), u = (V.tall ? 1.12 : 0.84) * (N > 3 ? 0.84 : 1), p = G(0, V.tall ? -0.5 : -0.72), pal = shuffle(PASTEL), pcs: Array<{ o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; r: number }> = [], d = defer<void>(); let k = 0, state: 'build' | 'ready' | 'fall' = 'build', busy = false, last = time(); const pet = make(one(['ours', 'chat', 'lapin', 'chien', 'canard', 'singe']));
  if (st.guide) st.guide.energy = 0.6; await wait(300); st.ask('tower');
  const cube = (i: number) => { const g = new THREE.Group(), c = new Clay(); c.box(pal[i % 8]!, [0, 0.5, 0], [1, 1, 1], 0.13); const f = shapeToy(['coeur', 'etoile', 'rond', 'losange'][i % 4]!, 0xffffff, false); f.root.scale.setScalar(0.58); f.root.position.set(0, 0.24, 0.42); f.body.rotation.x = 0; g.add(c.mesh(GLOSS), f.root); return g; };
  const drop = async () => {
    busy = true; const i = k++, top = i === N, o = top ? pet.root : cube(i); if (top) { st.add(pet); } else st.play.add(o); const y1 = i * u, x = top ? 0 : (i % 2 ? 0.06 : -0.06) * u; o.scale.setScalar(top ? u * 1.12 : u); o.position.set(p.x + x, y1 + 7, p.z); o.rotation.y = (Math.random() - 0.5) * 0.25; sfx.whoosh();
    await tw(430, q => { o.position.y = y1 + 7 * (1 - q); }, ease.bounce); sfx.land(); bar([262, 330, 392, 523, 659][i]!, 0.3); shot.shake = 0.05; puff(v(p.x, y1 + 0.1, p.z + u * 0.5), 0xffffff, 8); pcs.push({ o, v: v(0, 0, 0), w: v(0, 0, 0), r: u * 0.5 }); if (top) { pet.energy = 1; state = 'ready'; st.q = []; void say('attention', { short: true }); await wait(650); } last = time(); busy = false;
  };
  const fall = async () => {
    state = 'fall'; st.q = []; sfx.drum(); shot.shake = 0.3; void say('boum', { short: true }); confetti(50); const petP = pcs.pop()!; pcs.forEach((c, i) => { const a = Math.random() * 6.28; c.v.set(Math.cos(a) * (1.4 + i * 0.5), 3 + i * 0.9, 1 + Math.abs(Math.sin(a)) * 2); c.w.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9); burst(c.o.position.clone().add(v(0, u * 0.5, u * 0.5)), 10, 1); });
    const lim = span(p, 1) - u * 0.5; st.fns.push((_t, dt) => { for (const c of pcs) { c.v.y -= 15 * dt; c.o.position.addScaledVector(c.v, dt); if (c.o.position.y < 0) { c.o.position.y = 0; if (Math.abs(c.v.y) > 1.6) { sfx.land(); } c.v.y = Math.abs(c.v.y) > 0.9 ? -c.v.y * 0.42 : 0; c.v.x *= 0.7; c.v.z *= 0.6; c.w.multiplyScalar(0.45); } if (Math.abs(c.o.position.x) > lim) { c.o.position.x = Math.sign(c.o.position.x) * lim; c.v.x *= -0.5; } if (c.o.position.z > p.z + u * 1.2) { c.o.position.z = p.z + u * 1.2; c.v.z = 0; } c.o.rotation.x += c.w.x * dt; c.o.rotation.y += c.w.y * dt; c.o.rotation.z += c.w.z * dt; if (c.o.position.y <= 0 && c.v.y === 0) { c.o.rotation.x *= 1 - Math.min(1, dt * 8); c.o.rotation.z *= 1 - Math.min(1, dt * 8); } } });
    await jump(petP.o, p.clone().add(v(0, 0, u * 1.4)), 1.6, 900, 6.283); sfx.boing(); pet.energy = 1.8; void cry('rire', 0.6); await wait(1700); if (r < 2) await Promise.race([say('again', { short: true }), wait(1500)]); d.ok();
  };
  const go = () => { if (busy || state === 'fall') return; last = time(); if (state === 'ready') void fall().catch(() => {}); else void drop().catch(() => {}); };
  const off = anywhere(go); let help = 0; st.fns.push(() => { if (!busy && state !== 'fall' && time() - last > (k ? 6 : 8) && help < 8) { help++; go(); } });   // il regarde sans toucher : le jeu continue doucement
  await d.p; off(); await st.win(pet.root.position); return true;
};

// ── 5. Fais comme moi ── le seul jeu où il ne touche presque pas : on bouge pour de vrai
const GESTES = ['bravo', 'ciao', 'bisou', 'haut', 'danse', 'nez']; let nextG = TEST ? +(new URLSearchParams(location.search).get('ges') ?? 0) : rnd(6);
export const gestes: Game = async (st) => {
  const g = GESTES[nextG++ % GESTES.length]!, f = fennou(); st.add(f); const p = G(0, V.tall ? -0.5 : -0.78), sc = V.tall ? 2.45 : 2.3; f.root.position.copy(p); if (st.guide) st.guide.root.visible = false; talker.t = f; toysSet.add(f); await popIn(f.root, sc); let on = 0, taps = 0, beat = 0, hearts = 0; const t0 = time();
  f.pose = (t: Toy, now: number) => {
    const k = Math.min(1, Math.max(0, on)), [l, m] = t.arms ?? []; if (!l || !m || k <= 0) { if (l) l.rotation.x = 0; if (m) m.rotation.x = 0; f.root.rotation.y *= 0.9; return; } const w = Math.sin(now * 9);
    const set = (o: THREE.Object3D, sd: number, x: number, z: number) => { o.rotation.x = x * k; o.rotation.z = sd * (0.45 * (1 - k) + z * k); };
    if (g === 'bravo') { const q = 0.2 + (1 - Math.abs(w)) * 0.95; set(l, -1, -1.3, -q); set(m, 1, -1.3, -q); }
    if (g === 'ciao') { set(l, -1, 0, 0.45); set(m, 1, -0.15, 2.45 + w * 0.42); t.head!.rotation.z = -0.14; }
    if (g === 'bisou') { const q = (now * 0.7) % 1, out = Math.min(1, Math.max(0, (q - 0.4) * 3)); set(l, -1, 0, 0.45); set(m, 1, -2.25 + out * 0.8, -0.5 + out * 0.95); }
    if (g === 'haut') { set(l, -1, 0, 2.55 + w * 0.2); set(m, 1, 0, 2.55 + w * 0.2); t.body.position.y = Math.abs(Math.sin(now * 4.5)) * 0.16; }
    if (g === 'danse') { set(l, -1, 0, 1.5 + w * 0.9); set(m, 1, 0, 1.5 - w * 0.9); t.body.rotation.z = Math.sin(now * 4.5) * 0.17; f.root.rotation.y = Math.sin(now * 2.2) * 0.6; t.body.position.y = Math.abs(w) * 0.1; }
    if (g === 'nez') { set(l, -1, 0, 0.45); set(m, 1, -2.2 + w * 0.05, -0.62); }
  };
  st.fns.push((_t, dt) => {
    on = Math.max(talking() ? 0.9 : 0, on - dt); beat += dt; if (on > 0 && g === 'bravo' && beat > 0.349) { beat = 0; sfx.clap(); } if (on > 0 && g === 'danse' && beat > 0.45) { beat = 0; sfx.drum(); }
    if (on > 0 && g === 'bisou') { hearts += dt; if (hearts > 0.7) { hearts = 0; const h = shapeToy('coeur', 0xff5a7a, false); st.play.add(h.root); const a = p.clone().add(v((Math.random() - 0.5) * 0.8, sc * 0.8, sc * 0.5)); h.root.position.copy(a); void tw(1500, k => { h.root.position.set(a.x + Math.sin(k * 5) * 0.5, a.y + k * 2.4, a.z + k * 1.4); h.root.scale.setScalar(Math.max(0.001, Math.sin(k * 3.1) * 0.75)); }, ease.lin).then(() => h.root.removeFromParent(), () => {}); sfx.pop(); } }
  });
  const show = () => { on = 5; void say(`ges-${g}`); }; show(); st.fns.push(() => { if (on <= 0 && !talking() && time() - t0 < 12) show(); });
  const d = defer<void>(), off = anywhere(() => { taps++; f.energy = 0.25; sfx.boing(); burst(p.clone().add(v(0, sc * 0.9, 0.8)), 14, 1); if (on < 1.5) show(); if (taps >= 4 && time() - t0 > 6) d.ok(); }); void wait(13500).then(() => d.ok(), () => {});
  await d.p; off(); while (talking()) await wait(80); on = 0; f.pose = undefined; f.energy = 1.4; await st.win(p.clone().add(v(0, sc * 0.9, 0.5))); if (st.guide) { st.guide.root.visible = true; talker.t = st.guide; } return true;
};
