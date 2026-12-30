// MON MONDE — les 11 jeux. Chacun suit le niveau de l'enfant (1 à 15) : de « je touche et ça répond » (1 an)
// jusqu'aux additions, aux lettres et à la mémoire (5-6 ans). Jamais de « perdu » : une erreur apprend un mot de plus.
import * as THREE from 'three';
import { G, span, V, addTap, delTap, defer, wait, tw, ease, jump, wobble, popIn, popOut, burst, puff, confetti, toScreen, onAny, time, type Tap } from './engine.ts';
import { Stage, air, type Slot } from './stage.ts';
import { Clay, TOY, GLOSS, PASTEL, block, make, fennou, shapeToy, shapeHole, smile, splat, SHAPE_HEX, type Toy } from './toys.ts';
import { say, sayTap, cry, sfx, bar, tone, warm, setMood, sayName } from './audio.ts';
import { choose, shuffle, one, rnd, learn, heard, baby, photos, S, word } from './store.ts';
import { mots, animaux, coucou, boum, gestes } from './baby.ts';
import { WORDS, ofCat, LATIN, ARABIC, type Cat } from './words.ts';
import { DRAW, ARAB_DRAW, sample } from './strokes.ts';

export type Game = (st: Stage, lvl: number, r: number) => Promise<boolean>;
const L = (lvl: number, a: number[]) => a[Math.min(a.length, lvl) - 1]!;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const digit = (n: number) => block(String(n), PASTEL[n % 8]!);

/** Question à choix : on touche la bonne réponse. Renvoie true si trouvé du premier coup. */
async function pickOne(st: Stage, items: Array<{ t: Toy; id: string; key: string }>, good: string, q: string[], teach = true): Promise<{ first: boolean; t: Toy }> {
  let miss = 0; const d = defer<Toy>(), tg = items.find(i => i.id === good)!; st.target = null; st.ask(q);
  for (const it of items) st.tap(it.t, async () => {
    if (it.id === good) { d.ok(it.t); return; }
    miss++; sfx.no(); void wobble(it.t.root); if (miss >= 2) st.target = tg.t;
    if (teach) learn(good, false);
    await say(it.key); if (st.q.length) { await wait(120); st.ask(st.q); if (miss >= 2) tg.t.energy = 1; }
  });
  const t = await d.p; return { first: miss === 0, t };
}

// ── 1. Où est-il ? ──
const ferme: Game = async (st, lvl, r) => {
  const fam: Cat[] = photos.size > 1 ? ['family'] : [], cats: Cat[] = lvl <= 2 ? [one<Cat>(['animal', 'animal', ...fam])] : lvl <= 4 ? [one<Cat>(['animal', 'food', 'move', ...fam])] : lvl <= 6 ? [one<Cat>(['animal', 'food', 'move', 'thing', 'color', ...fam])] : ['animal', 'food', 'move', 'thing', 'color', 'shape'];
  const n = L(lvl, [2, 2, 3, 3, 4, 4, 5, 6, 6, 6, 6, 6, 8, 8, 8]); let q: string[], set = choose(cats, n);
  if (lvl >= 13 && r % 2) {   // première lettre du mot
    const bare = (id: string) => word(id).fr.replace(/^(le |la |l'|les )/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')[0]!.toUpperCase(), all = shuffle(WORDS.filter(x => ['animal', 'food', 'move', 'thing'].includes(x.cat))), target = all[0]!, c = bare(target.id);
    set = { target, all: shuffle([target, ...all.filter(x => bare(x.id) !== c).slice(0, n - 1)]) }; q = ['startwith', `l-${c}`];
  } else if (lvl >= 10 && r % 2 === 0) { const a = shuffle(ofCat('animal').filter(x => x.cry && x.cry !== 'plouf')); set = { target: a[0]!, all: shuffle(a.slice(0, n)) }; q = ['who']; void wait(2600).then(() => cry(set.target.cry)).catch(() => {}); }
  else q = [`q-${set.target.id}`];
  warm([...set.all.map(w => `n-${w.id}`), ...q]);
  const slots = st.grid(set.all.length), items = set.all.map((w, i) => ({ t: st.put(w.id, slots[i]!.x, slots[i]!.y, slots[i]!.s, 0, i * 130), id: w.id, key: `n-${w.id}` }));
  await wait(450 + n * 130); const tg = items.find(i => i.id === set.target.id)!;
  if (lvl <= 2 && !(S.words[set.target.id]?.ok)) { tg.t.energy = 1; void cry(set.target.cry, 0.5); await Promise.race([say(tg.key), wait(3600)]); }   // mot nouveau : on le montre avant de le demander
  const { first, t } = await pickOne(st, items, set.target.id, q);
  learn(set.target.id, first); t.energy = 1.6; items.forEach(i => { if (i.t !== t) void popOut(i.t.root, 300); }); burst(t.root.position.clone().setY(1), 20);
  const front = G(0, V.tall ? -0.28 : -0.42); sfx.hop(); void tw(500, k => t.root.scale.setScalar(slots[0]!.s * (1 + k * 0.25))); await jump(t.root, front, 1.2, 520); sfx.land(); void cry(set.target.cry);
  await Promise.race([say(tg.key), wait(2600)]); await st.win(front); return first;
};

// ── 2. Le goûter ──
const miam: Game = async (st, lvl) => {
  const eater = make(one(['lapin', 'ours', 'singe', 'elephant', 'lion', 'mouton', 'vache', 'chien', 'girafe'])); st.add(eater); const ep = G(0, V.tall ? 0.16 : 0.12); eater.root.position.copy(ep); const es = V.tall ? 2.5 : 2.4; void popIn(eater.root, es);
  const mouthAt = () => ep.clone().add(v(0, eater.h * es * 0.56, es * 0.5)), foods = ofCat('food'), counting = lvl >= 7, freeEat = lvl <= 2;
  const cloth = new Clay(); { const p = G(0, V.tall ? -0.36 : -0.52), w = span(p, 1.9); st.mow(p.x, p.z, Math.min(w, 7), 1.9); cloth.box(0xffffff, [p.x, 0.02, p.z], [Math.min(w, 7), 0.05, 1.9], 0.02); for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) cloth.box(0xff7f8d, [p.x + (i - 3) * (Math.min(w, 7) / 7), 0.035, p.z + (j - 1) * 0.62], [Math.min(w, 7) / 7.2, 0.04, 0.6], 0.015); } const cm = cloth.mesh(); cm.castShadow = false; st.play.add(cm);
  let list: string[], want: string, need = 1;
  if (counting) { const pool = shuffle(foods.filter(f => f.frp)); want = pool[0]!.id; need = 2 + rnd(Math.min(5, lvl - 5)); const extra = lvl >= 9 ? 2 : 1; list = shuffle([...Array<string>(need + extra).fill(want), ...Array<string>(lvl >= 9 ? 2 : 1).fill(pool[1]!.id)]); }
  else { const c = choose(['food'], freeEat ? 3 : L(lvl, [3, 3, 2, 3, 4, 4])); list = c.all.map(x => x.id); want = c.target.id; }
  const slots = list.length <= 3 || !V.tall ? list.map((_, i): Slot => { const p = G(0, -0.5), w = Math.min(1.8 / list.length, 0.62); return { x: (i - (list.length - 1) / 2) * w, y: V.tall ? -0.42 : -0.62, s: Math.min(span(p, w) * 0.85, 1.35) }; }) : st.grid(list.length, -0.22, -0.72).map(s => ({ ...s, s: s.s * 0.78 }));
  const toys = list.map((id, i) => st.put(id, slots[i]!.x, slots[i]!.y, slots[i]!.s, 0.03, 200 + i * 100)); await wait(500 + list.length * 100);
  const done = defer<void>(); let eaten = 0, miss = 0, busy = 0; const q = freeEat ? ['hungry'] : counting ? [`g-${want}-${need}`] : [`g-${want}`]; st.ask(q); if (!freeEat && !counting) st.target = null;
  toys.forEach((t, i) => {
    const id = list[i]!, home = G(slots[i]!.x, slots[i]!.y).setY(0.03); let gone = false;
    const give = async () => {
      if (gone) return; const ok = freeEat || id === want;
      if (!ok) { miss++; sfx.no(); void wobble(eater.head ?? eater.root, 0.3); void jump(t.root, home, 0.6, 420); learn(want, false); await say(`n-${id}`); if (st.q.length) st.ask(q); if (miss >= 2) toys.forEach((x, j) => { if (list[j] === want) x.energy = 1; }); return; }
      gone = true; delTap(tap); busy++; const s = t.root.scale.x, m = mouthAt(); void tw(430, k => t.root.scale.setScalar(s * (1 - k * 0.55)), ease.io); await jump(t.root, m, 0.7, 430); sfx.munch(); burst(m, 9, 0.5); st.drop(t); eater.energy = 0.8; eaten++; busy--;
      if (freeEat) { heard(id); void say(`n-${id}`); if (eaten === list.length) { await wait(1500); done.ok(); } }
      else if (counting) { void say(`c-${eaten}`); if (eaten === need) { await wait(1100); done.ok(); } } else done.ok();
    };
    const tap: Tap = st.tap(t, () => {}, 0.6, { on: undefined, lift: 0.7, down: () => { sfx.tap(); void tw(140, k => t.root.position.setY(0.03 + k * 0.35)); }, move: p => { t.root.position.set(p.x, 0.7, p.z); }, up: (_p, moved) => { const a = toScreen(t.root.position), b = toScreen(mouthAt()); if (!moved || Math.hypot(a.x - b.x, a.y - b.y) < Math.min(V.w, V.h) * 0.36) void give().catch(() => {}); else void jump(t.root, home, 0.3, 300); } });
  });
  await done.p; while (busy) await wait(60); if (!freeEat) { learn(want, miss === 0); await Promise.race([say(counting ? `c-${need}` : `n-${want}`), wait(2200)]); }
  st.q = []; eater.energy = 1.4; await Promise.race([say(freeEat ? 'full' : 'yum', { short: true }), wait(2400)]); await st.win(ep.clone().setY(1.4)); return miss === 0;
};

// ── 3. Les bulles ──
const bubMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Color(0xffffff) } }, vertexShader: 'varying vec3 n; varying vec3 w; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); w = normalize(-p.xyz); gl_Position = projectionMatrix*p; }',
  fragmentShader: 'uniform float t; uniform vec3 c; varying vec3 n; varying vec3 w; void main(){ float f = pow(1.-abs(dot(n,w)),2.2); vec3 r = .55+.45*cos(6.28*(vec3(0.,.33,.67)+f*1.1+n.y*.35+t*.12)); float s = smoothstep(.965,.985,dot(n,normalize(vec3(-.42,.55,.72)))) + .5*smoothstep(.985,.995,dot(n,normalize(vec3(.4,-.35,.8)))); gl_FragColor = vec4(mix(r,c,.55)+s, clamp(f*.85+.16+s,0.,.97)); }' });
const bubGeo = () => new THREE.SphereGeometry(1, 32, 24);
interface Bub { g: THREE.Group; x: number; y: number; sp: number; r: number; tap: Tap; key: string; id: string; ph: number }
const bulles: Game = async (st, lvl) => {
  const mode = lvl <= 3 ? 'free' : lvl <= 6 ? 'color' : lvl <= 9 ? 'order' : 'letter', d = defer<void>(), bs = new Set<Bub>(); let popped = 0, miss = 0, next = 1;
  const goal = mode === 'free' ? 7 + lvl : mode === 'color' ? 4 : mode === 'order' ? L(lvl, [0, 0, 0, 0, 0, 0, 4, 6, 8]) : 4, cols = shuffle(ofCat('color').slice(0, 6)), col = cols[0]!, arab = lvl >= 13 && S.lang !== 'fr', letters = arab ? shuffle(ARABIC.map((a, i) => ({ t: a[0], k: `a-${i}` }))) : shuffle((lvl >= 12 ? LATIN : LATIN.filter(c => 'AEIOUBMPTLSN'.includes(c))).map(c => ({ t: c, k: `l-${c}` })));
  const cast = shuffle([...choose(['animal'], 5).all, ...choose(['food'], 3).all]).map(x => x.id), R = V.tall ? 0.62 : 0.68; let made = 0;
  const spawn = (x: number, y: number, what: { key: string; id: string; inner?: Toy; hex?: number }): void => {
    const g = new THREE.Group(), m = bubMat.clone(); if (what.hex !== undefined) { m.uniforms['c']!.value = new THREE.Color(what.hex); m.fragmentShader = m.fragmentShader.replace('mix(r,c,.55)+s, clamp(f*.85+.16+s', 'mix(r,c,.88)+s, clamp(f*.7+.5+s'); }
    const r = R * (0.9 + Math.random() * 0.25), ball = new THREE.Mesh(bubGeo(), m); ball.scale.setScalar(r); ball.renderOrder = 2; g.add(ball); if (what.inner) { what.inner.root.scale.setScalar(r * 1.12); what.inner.root.position.y = -r * 0.56; g.add(what.inner.root); st.mine.push(what.inner); toysAdd(what.inner); }
    st.play.add(g); const b: Bub = { g, x, y, sp: 0.028 + Math.random() * 0.02, r, key: what.key, id: what.id, ph: Math.random() * 6, tap: null as unknown as Tap }; b.tap = addTap({ o: g, r: r * 1.15, y: 0, on: () => pop(b) }); bs.add(b); void popIn(g, 1, 700);
  };
  const pop = (b: Bub): void => {
    const good = mode === 'free' || (mode === 'color' && b.id === col.id) || (mode === 'order' && b.id === String(next)) || (mode === 'letter' && b.id === letters[0]!.t);
    if (!good) { miss++; sfx.no(); void wobble(b.g, 0.25); void say(b.key).then(() => { if (st.q.length) st.ask(st.q); }); return; }
    delTap(b.tap); bs.delete(b); sfx.pop(); burst(b.g.position, 18, 0.8, mode === 'color' ? col.hex : undefined); popped++;
    if (mode === 'free') { sayTap(b.key); heard(b.id); } else if (mode === 'order') { void say(b.key); next++; } else if (mode === 'letter') void say(b.key); else sfx.chime(popped);
    const inner = b.g.children[1]; b.g.children[0]!.visible = false; if (inner) void tw(650, k => { inner.position.y -= k * 0.09; inner.rotation.z += 0.04; inner.scale.multiplyScalar(0.965); }, ease.lin).then(() => b.g.removeFromParent(), () => {}); else b.g.removeFromParent();
    if (popped >= goal) { st.q = []; void wait(900).then(() => d.ok(), () => {}); }
  };
  const spots = shuffle(Array.from({ length: 8 }, (_, i) => ({ x: V.tall ? [-0.56, 0.08, 0.62][i % 3]! : -0.72 + (i % 4) * 0.48, y: (V.tall ? [0.56, 0.1, -0.34][Math.floor(i / 3)]! : [0.36, -0.3][Math.floor(i / 4)]!) + (i % 2) * 0.1 })));
  if (mode === 'free') spots.slice(0, 6).forEach(p => { const id = cast[made++ % cast.length]!; spawn(p.x, p.y, { key: `n-${id}`, id, inner: make(id) }); });
  if (mode === 'color') spots.forEach((p, i) => { const c = i < goal ? col : cols[1 + (i % (lvl > 4 ? 3 : 1))]!; spawn(p.x, p.y, { key: `n-${c.id}`, id: c.id, hex: c.hex! }); });
  if (mode === 'order') spots.slice(0, goal).forEach((p, i) => spawn(p.x, p.y, { key: `c-${i + 1}`, id: String(i + 1), inner: digit(i + 1) }));
  if (mode === 'letter') spots.forEach((p, i) => { const l = i < goal ? letters[0]! : letters[1 + (i % 4)]!; spawn(p.x, p.y, { key: l.k, id: l.t, inner: block(l.t, PASTEL[i % 8]!) }); });
  st.fns.push((t, dt) => { bs.forEach(b => { b.y += b.sp * dt * (mode === 'free' ? 1.5 : 0.25); if (b.y > 1.25) { b.y = -1.2; b.x = -0.7 + Math.random() * 1.4; } b.g.position.copy(air(b.x + Math.sin(t * 0.7 + b.ph) * 0.05, b.y + Math.sin(t * 1.1 + b.ph) * 0.02, 11)); (b.g.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms['t']!.value = t + b.ph; const w = 1 + Math.sin(t * 3 + b.ph) * 0.025; b.g.children[0]!.scale.set(b.r * w, b.r / w, b.r); }); if (mode === 'free' && bs.size < 5 && popped + bs.size < goal) { const id = cast[made++ % cast.length]!; spawn(-0.6 + Math.random() * 1.2, -1.1, { key: `n-${id}`, id, inner: make(id) }); } });
  st.ask(mode === 'free' ? ['bubbles'] : mode === 'color' ? [`q-${col.id}`] : mode === 'order' ? ['order'] : [letters[0]!.k]);
  await d.p; if (mode === 'color') learn(col.id, miss === 0); await st.win(undefined, true); return miss <= 1;
};

// ── 4. Le corps de Fennou ──
const PARTS: Record<string, Array<[number, number, number, number]>> = { nez: [[0, 0.88, 0.5, 0.16]], yeux: [[-0.17, 1, 0.34, 0.15], [0.17, 1, 0.34, 0.15]], bouche: [[0, 0.73, 0.44, 0.13]], oreilles: [[-0.42, 1.45, 0, 0.27], [0.42, 1.45, 0, 0.27]], ventre: [[0, 0.4, 0.24, 0.2]], mains: [[-0.36, 0.36, 0.1, 0.15], [0.36, 0.36, 0.1, 0.15]], pieds: [[-0.13, 0.05, 0.15, 0.15], [0.13, 0.05, 0.15, 0.15]] };
const miroir: Game = async (st, lvl, r) => {
  const f = fennou(); st.add(f); const p = G(0, V.tall ? -0.52 : -0.8), sc = V.tall ? 3.0 : 2.9; f.root.position.copy(p); void popIn(f.root, sc); talk(f); if (st.guide) st.guide.root.visible = false;
  const pool = ['nez', 'ventre', 'oreilles', 'pieds', 'bouche', 'yeux', 'mains'].slice(0, L(lvl, [3, 4, 5, 6, 7, 7, 7])), free = lvl <= 2 && (r === 0 || baby()), seqN = lvl >= 10 ? 3 : lvl >= 7 ? 2 : 1, want = shuffle(pool).slice(0, seqN); let i = 0, miss = 0, n = 0; const d = defer<void>();
  if (seqN === 1) { const c = [...pool].sort((a, b) => (S.words[a]?.box ?? 0) - (S.words[b]?.box ?? 0) + Math.random() - 0.5); want[0] = c[0]!; }
  const react = (id: string) => { sfx.hop(); f.energy = 0.7; if (id === 'nez' && f.head) void tw(500, k => f.head!.scale.setScalar(1 + Math.sin(k * 9) * 0.06 * (1 - k)), ease.lin); if (id === 'ventre' || id === 'pieds') void cry('rire', 0.55); if (id === 'oreilles') f.energy = 1.3; };
  // après 2 erreurs : on garde ce qui est trouvé et la bonne partie scintille, personne ne reste bloqué
  const spots: Record<string, THREE.Object3D[]> = {}, hint = (id: string) => { for (const o of spots[id] ?? []) burst(o.getWorldPosition(v(0, 0, 0)), 12, 0.5); };
  await wait(500);
  for (const id of pool) for (const [x, y, z, rad] of PARTS[id]!) {
    const o = new THREE.Object3D(); o.position.set(x, y, z); f.body.add(o); (spots[id] ??= []).push(o);
    addTap({ o, r: rad * sc * 1.15, y: 0, on: () => {
      if (free) { n++; react(id); heard(id); sayTap(`n-${id}`); if (n >= 5) { st.q = []; void wait(1500).then(() => d.ok(), () => {}); } return; }
      if (id === want[i]) { i++; const wpv = o.getWorldPosition(v(0, 0, 0)); burst(wpv, 16, 0.7); react(id); if (i === want.length) { for (const w of want) learn(w, miss === 0); st.q = []; void say(`n-${id}`); void wait(1500).then(() => d.ok(), () => {}); } else sfx.chime(i); }
      else { miss++; if (miss < 2) i = 0; sfx.no(); learn(want[i]!, false); void wobble(f.root, 0.06); void say(`n-${id}`).then(() => { if (st.q.length) st.ask(miss < 2 ? st.q : [`q-${want[i]}`]); if (miss >= 2) hint(want[i]!); }); }
    } });
  }
  st.ask(free ? ['body'] : seqN === 1 ? [`q-${want[0]}`] : ['simon', ...want.map(w => `n-${w}`)]);
  await d.p; f.energy = 1.5; await st.win(p.clone().add(v(0, sc * 0.9, 0.5))); if (st.guide) { st.guide.root.visible = true; talk(st.guide); } return miss === 0;
};

// ── 5. Cache-cache ──
const pot = (hex: number): THREE.Mesh => { const c = new Clay(); c.cyl(hex, [0, 0.52, 0], 0.4, 0.56, 1.04).cyl(0xffffff, [0, 0.14, 0], 0.575, 0.585, 0.1).cyl(0xffffff, [0, 0.9, 0], 0.425, 0.435, 0.08).ball(hex, [0, 1.06, 0], [0.4, 0.12, 0.4]).ball(0xffc93d, [0, 1.2, 0], 0.13); return c.mesh(GLOSS); };
export const bush = (): THREE.Mesh => { const c = new Clay(); for (const [x, y, z, r, h] of [[0, 0.36, 0, 0.5, 0x4fb457], [-0.42, 0.28, 0.06, 0.36, 0x62c463], [0.42, 0.28, 0.06, 0.36, 0x47a850], [0.05, 0.22, 0.28, 0.34, 0x5abf5e]] as const) c.ball(h, [x, y, z], [r, r * 0.85, r * 0.8]); for (let i = 0; i < 6; i++) c.bit(0xff6f9f, [Math.cos(i * 1.9) * 0.42, 0.25 + (i % 3) * 0.17, 0.36 + Math.sin(i) * 0.09], 0.055); return c.mesh(); };
const cachette: Game = async (st, lvl) => {
  if (lvl >= 10) return pairs(st, lvl);
  const n = L(lvl, [2, 3, 3, 2, 3, 3, 3, 3, 4]), peek = lvl <= 3, slots = st.grid(n, 0.24, -0.42), id = choose(['animal'], 2).target.id, at = rnd(n), pr = `n-${id}`, d = defer<void>(); let miss = 0, open = false;
  const hats = slots.map((s, i) => { const m = peek ? bush() : pot(PASTEL[(i * 3 + 1) % 8]!), g = new THREE.Group(); g.add(m); g.position.copy(G(s.x, s.y)); st.play.add(g); void popIn(g, s.s * (peek ? 0.88 : 0.95)); return g; }), t = make(id); st.add(t); const sz = slots[at]!.s * (peek ? 0.95 : 0.72);
  t.root.scale.setScalar(sz); const under = () => hats[at]!.position.clone();
  if (peek) { t.root.position.copy(under()).add(v(0, -sz * 0.1, -sz * 0.55)); t.root.visible = false; await wait(500); t.root.visible = true; let ph = 0; st.fns.push((_t, dt) => { if (open) return; ph += dt; t.root.position.y = -sz * 0.42 + Math.max(0, Math.sin(ph * 1.6)) * sz * 0.42; hats[at]!.children[0]!.rotation.z = Math.sin(ph * 12) * 0.035 * Math.max(0, Math.sin(ph * 1.6 + 1)); }); void cry(word(id).cry, 0.5); }
  else {
    t.root.position.copy(G(0, V.tall ? -0.6 : -0.7)); void popIn(t.root, sz); void say('watch'); await wait(1300); const h = hats[at]!; void tw(420, k => h.position.setY(k * 1.9)); sfx.whoosh(); await wait(330); sfx.hop(); await jump(t.root, under(), 1, 620); await wait(350); await tw(360, k => h.position.setY(1.9 * (1 - k)), ease.bounce); sfx.land(); t.root.visible = false;
    if (lvl >= 7) for (let s = 0; s < lvl - 4; s++) { const a = rnd(n), b = (a + 1 + rnd(n - 1)) % n, A = hats[a]!, B = hats[b]!, pa = A.position.clone(), pb = B.position.clone(), ms = 700 - lvl * 25; sfx.whoosh(); await tw(ms, k => { A.position.lerpVectors(pa, pb, k); B.position.lerpVectors(pb, pa, k); A.position.z += Math.sin(k * 3.14) * 0.9; B.position.z -= Math.sin(k * 3.14) * 0.9; }, ease.io); }
  }
  st.ask(peek ? ['hidden'] : [`q-${id}`]);
  hats.forEach((h, i) => addTap({ o: h, r: slots[i]!.s * 0.62, on: () => { if (open) return; if (i === at) { open = true; d.ok(); return; } miss++; sfx.no(); const y = h.position.y; void tw(700, k => h.position.setY(y + Math.sin(k * 3.14) * (peek ? 0.25 : 1)), ease.lin); puff(h.position.clone().setY(0.3), 0xffffff, 6); void say('tryagain', { short: true }).then(() => { if (!open) hats[at]!.children[0]!.rotation.z = 0.12; }); } }));
  await d.p; st.q = []; const h = hats[at]!; t.root.visible = true; sfx.whoosh(); if (peek) { sfx.hop(); await jump(t.root, h.position.clone().add(v(0, 0, sz * 0.75)), 1.5, 600); } else { t.root.position.copy(under()); await tw(380, k => h.position.setY(k * 2.1)); } t.energy = 1.6; burst(t.root.position.clone().setY(1), 22);
  void cry(word(id).cry); await Promise.race([say(peek ? ['peek'] : [pr], { short: peek }), wait(2300)]); if (peek) await Promise.race([say(pr), wait(2300)]); learn(id, true); await st.win(t.root.position); return miss === 0;
};
/** Memory : cartes à retourner. */
async function pairs(st: Stage, lvl: number): Promise<boolean> {
  const np = L(lvl - 9, [2, 3, 4, 5, 6, 6]), ids = shuffle(ofCat('animal')).slice(0, np).map(x => x.id), deck = shuffle([...ids, ...ids]), slots = st.grid(deck.length, 0.36, -0.56), d = defer<void>(); let up: number[] = [], found = 0, miss = 0, lock = false; const seen = new Set<number>();
  const cards = deck.map((id, i) => { const g = new THREE.Group(), c = new Clay(), s = slots[i]!; c.box(0x7a5cf0, [0, 0, -0.03], [0.98, 1.16, 0.08], 0.035).box(0xfffaf0, [0, 0, 0.03], [0.98, 1.16, 0.06], 0.028).ball(0xffc93d, [0, 0, -0.07], [0.24, 0.24, 0.03]); g.add(c.mesh()); const t = make(id); t.root.scale.setScalar(0.74); t.root.position.set(0, -0.42, 0.13); g.add(t.root); st.mine.push(t); toysAdd(t); const h = new THREE.Group(); h.add(g); h.rotation.x = -0.5; h.position.copy(G(s.x, s.y)).setY(s.s * 0.45); g.rotation.y = Math.PI; t.root.visible = false; st.play.add(h); void popIn(h, s.s * 0.86); return { g, h, t }; });
  const flip = async (i: number, on: boolean) => { const c = cards[i]!; sfx.whoosh(); if (on) c.t.root.visible = true; await tw(300, k => { c.g.rotation.y = Math.PI * (on ? 1 - k : k); }, ease.io); if (!on) c.t.root.visible = false; };
  await wait(500); st.ask('pairs');
  cards.forEach((c, i) => addTap({ o: c.h, r: slots[i]!.s * 0.55, y: 0, on: () => { if (lock || up.includes(i) || c.g.userData['ok']) return; up.push(i); void say(`n-${deck[i]}`); const pair = up.length === 2 ? up : null; if (pair) lock = true; void (async () => { await flip(i, true); if (!pair) return; const [a, b] = pair as [number, number]; if (deck[a] === deck[b]) { found++; for (const k of [a, b]) { cards[k]!.g.userData['ok'] = 1; cards[k]!.t.energy = 1.2; burst(cards[k]!.h.position, 10, 0.6); } sfx.good(); if (found === np) { await wait(1100); d.ok(); } } else { if (seen.has(a) && seen.has(b)) miss++; await wait(950); await Promise.all([flip(a, false), flip(b, false)]); } seen.add(a); seen.add(b); up = []; lock = false; })().catch(() => {}); } }));
  await d.p; await st.win(undefined, true); return miss <= np;
}

// ── 6. Le petit train ──
const wagon = (hex: number): THREE.Mesh => { const c = new Clay(); c.box(hex, [0, 0.36, 0], [0.86, 0.36, 0.98], 0.08).box(0xfff4dc, [0, 0.53, 0], [0.7, 0.05, 0.82], 0.02).cyl(0x34323f, [0, 0.22, 0.56], 0.04, 0.04, 0.2, [Math.PI / 2, 0, 0]); for (const s of [-1, 1]) for (const z of [0.28, -0.28]) c.cyl(0x34323f, [s * 0.42, 0.15, z], 0.15, 0.15, 0.09, [0, 0, Math.PI / 2]).cyl(0xffffff, [s * 0.45, 0.15, z], 0.075, 0.075, 0.07, [0, 0, Math.PI / 2]); return c.mesh(GLOSS); };
const train: Game = async (st, lvl) => {
  const mode = lvl <= 3 ? 'ride' : lvl <= 6 ? 'pattern' : lvl <= 9 ? 'size' : 'order', nW = mode === 'ride' ? L(lvl, [2, 3, 3]) : 4, y = V.tall ? 0.14 : 0.06, p0 = G(0, y), W = span(p0, 1.9), u = Math.min(W / (nW + 1.35), 1.65), tr = new THREE.Group(); tr.position.copy(p0); st.play.add(tr);
  const rail = new Clay(); for (const z of [-0.3, 0.3]) rail.box(0xa9b0c0, [0, 0.03, p0.z + z * u], [30, 0.05, 0.07], 0.02); for (let i = -14; i <= 14; i++) rail.box(0x9a6a44, [i * 0.75, 0.012, p0.z], [0.2, 0.03, 1.05 * u], 0.012); const rm = rail.mesh(); rm.castShadow = false; st.play.add(rm);
  const loco = make('train'); loco.body.rotation.x = 0; loco.root.rotation.y = 0.98; loco.root.scale.setScalar(u * 1.02); loco.root.position.x = (nW / 2) * u + 0.06; tr.add(loco.root); st.mine.push(loco); toysAdd(loco);
  const wag = Array.from({ length: nW }, (_, i) => { const m = wagon(PASTEL[(i * 3 + 1) % 8]!); m.rotation.y = Math.PI / 2; m.scale.setScalar(u); m.position.x = (nW / 2 - 1.1 - i) * u; tr.add(m); return m; }), seat = (i: number) => v(wag[i]!.position.x + tr.position.x, 0.55 * u, p0.z);
  let run = 1; st.fns.push((t) => { wag.forEach((w, i) => { w.position.y = Math.abs(Math.sin(t * 14 + i)) * 0.03 * run; }); });
  void cry('train', 0.5); await tw(1500, k => { tr.position.x = -W * 1.5 * (1 - k); }, ease.out); run = 0; const riders: Toy[] = [], d = defer<void>(); let miss = 0;
  const board = async (t: Toy, i: number, s: number) => { sfx.hop(); const a = t.root.scale.x; void tw(520, k => t.root.scale.setScalar(a + (s - a) * k)); await jump(t.root, seat(i), 1.3, 560); sfx.land(); tr.attach(t.root); t.energy = 0.5; riders.push(t); };
  if (mode === 'ride') {
    const c = choose(['animal'], nW).all, sl = st.grid(nW, -0.12, -0.6); let n = 0, on = 0; const ts = c.map((w, i) => st.put(w.id, sl[i]!.x, V.tall ? sl[i]!.y : -0.6, Math.min(sl[i]!.s, 1.5), 0, i * 120)); await wait(500); st.ask('train');
    ts.forEach((t, i) => { let used = false; const tp = st.tap(t, () => { if (used) return; used = true; delTap(tp); const k = n++; heard(c[i]!.id); void say(`n-${c[i]!.id}`); void cry(c[i]!.cry, 0.45); void board(t, k, u * 0.78).then(() => { if (++on === nW) void wait(1300).then(() => d.ok(), () => {}); }).catch(() => {}); }); });
  } else {
    let seq: Array<{ t: Toy; id: string; key: string }> = [], opts: Array<{ t: Toy; id: string; key: string }> = []; const mk = (id: string) => ({ t: make(id), id, key: `n-${id}` });
    if (mode === 'pattern') { const col = shuffle(ofCat('color').slice(0, 6)).slice(0, 3).map(x => x.id), a = lvl <= 5 ? [0, 1, 0, 1] : one([[0, 0, 1, 1], [0, 1, 1, 0], [0, 1, 0, 1]]), ids = a.map(i => col[i]!); for (let i = 0; i < 3; i++) { const x = mk(ids[i]!); x.t.root.scale.setScalar(u * 0.72); x.t.root.position.copy(seat(i)); st.add(x.t); tr.attach(x.t.root); riders.push(x.t); sfx.chime(i); void popIn(x.t.root, u * 0.72); await wait(260); } opts = shuffle(col.slice(0, lvl <= 4 ? 2 : 3)).map(mk); seq = [opts.find(o => o.id === ids[3])!]; }
    if (mode === 'size') { const id = one(['elephant', 'lapin', 'ours', 'canard', 'chat', 'lion']); seq = [0, 1, 2, 3].map(i => ({ t: make(id), id: String(i), key: `n-${id}` })); opts = shuffle(seq); }
    if (mode === 'order') { if (lvl >= 13) { const s = rnd(22); seq = [0, 1, 2, 3].map(i => ({ t: block(LATIN[s + i]!, PASTEL[(s + i) % 8]!), id: LATIN[s + i]!, key: `l-${LATIN[s + i]}` })); } else { const s = lvl === 10 ? 1 : 1 + rnd(lvl === 11 ? 5 : 7); seq = [0, 1, 2, 3].map(i => ({ t: digit(s + i), id: String(s + i), key: `c-${s + i}` })); } opts = shuffle(seq); }
    const base = 4 - seq.length, w = 1.84 / opts.length, sz = Math.min(span(G(0, -0.5), Math.min(w, 0.6)) * 0.8, 1.6); let i = 0;
    opts.forEach((o, k) => { const s = mode === 'size' ? sz * (0.5 + 0.17 * +o.id) : sz; st.put(o.t, (k - (opts.length - 1) / 2) * Math.min(w, 0.6), V.tall ? -0.42 : -0.6, s, 0, k * 110); }); await wait(650); st.ask(mode === 'pattern' ? 'next' : mode === 'size' ? 'small' : 'order');
    opts.forEach(o => { let used = false; st.tap(o.t, () => { if (used) return; if (o !== seq[i]) { miss++; sfx.no(); void wobble(o.t.root); if (miss >= 2 && seq[i]) seq[i]!.t.energy = 1; if (mode !== 'size') void say(o.key); return; } used = true; const k = i++; if (mode !== 'size') void say(o.key); else sfx.chime(k * 2); void board(o.t, base + k, mode === 'size' ? u * (0.45 + 0.14 * k) : u * 0.7).then(() => { if (i === seq.length && k === i - 1) void wait(900).then(() => d.ok(), () => {}); }).catch(() => {}); }); });
  }
  await d.p; st.q = []; riders.forEach(t => { t.energy = 1.2; }); void say('go', { short: true }); await wait(500); void cry('train'); run = 1; const chim = v(0, 0, 0); let puffT = 0; st.fns.push((_t, dt) => { puffT += dt; if (puffT > 0.16 && run) { puffT = 0; loco.root.getWorldPosition(chim); puff(chim.setY(u * 1.1), 0xffffff, 3); sfx.chuff(); } });
  const x0 = tr.position.x; await tw(1900, k => { tr.position.x = x0 + W * 1.7 * k; }, k => k * k); run = 0; await st.win(undefined, true); return miss === 0;
};

// ── 7. La musique ──
const HZ = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25], DIA = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25];
const TUNES = [[0, 0, 4, 4, 5, 5, 4, 3, 3, 2, 2, 1, 1, 0], [0, 1, 2, 0, 0, 1, 2, 0, 2, 3, 4, 2, 3, 4], [0, 0, 0, 1, 2, 1, 0, 2, 1, 1, 0], [2, 2, 3, 4, 4, 3, 2, 1, 0, 0, 1, 2, 2, 1, 1]];
const musique: Game = async (st, lvl) => {
  if (!V.tall && st.guide) st.guide.root.visible = false;   // écran couché : il cacherait la première touche
  setMood('off'); const n = L(lvl, [4, 5, 5, 6, 8, 8, 5, 5, 5, 8, 8, 8]), tune = lvl >= 4 && lvl <= 6, simon = lvl >= 7, scale = tune || lvl >= 10 ? DIA : HZ, y = V.tall ? -0.2 : -0.36, p0 = G(0, y), W = span(p0, 1.86), bw = Math.min(W / n, 1.35), d = defer<void>(); let hits = 0, miss = 0;
  const pals = shuffle(['chat', 'canard', 'grenouille', 'ours', 'lapin', 'singe', 'mouton', 'elephant']).slice(0, V.tall ? Math.min(n, 4) : Math.min(n, 5));
  const singers = pals.map((id, i) => { const p = G(((i - (pals.length - 1) / 2) * 1.8) / pals.length, V.tall ? 0.2 : 0.16); return st.put(id, ((i - (pals.length - 1) / 2) * 1.8) / pals.length, V.tall ? 0.2 : 0.16, Math.min(span(p, 1.8 / pals.length) * 0.85, 1.6), 0, i * 80); });
  const bars = Array.from({ length: n }, (_, i) => { const c = new Clay(), len = (V.tall ? 3.3 : 2.7) * (1 - i * 0.05); c.box(PASTEL[[0, 6, 2, 3, 7, 1, 4, 5][i]!]!, [0, 0.2, 0], [bw * 0.84, 0.2, len], 0.09).ball(0xffffff, [0, 0.3, len * 0.4], [0.07, 0.04, 0.07]).ball(0xffffff, [0, 0.3, -len * 0.4], [0.07, 0.04, 0.07]); const m = c.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0 })), g = new THREE.Group(); g.add(m); g.position.set((i - (n - 1) / 2) * bw, 0, p0.z); st.play.add(g); void popIn(g); return { g, m: m as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }; });
  const ring = (i: number, own: boolean) => { const b = bars[i]!; bar(scale[i]!, 0.42); if (own) tone(scale[i]! / 2, { d: 0.4, v: 0.08, type: 'triangle' }); burst(b.g.position.clone().setY(0.5), own ? 9 : 5, 0.7); const s = singers[i % singers.length]!; s.energy = Math.max(s.energy, 0.45); void tw(260, k => { b.m.position.y = -0.13 * Math.sin(k * 3.14); b.m.material.emissiveIntensity = 0.75 * (1 - k); }, ease.lin); };
  let want = -1, glow = 0; st.fns.push((t, dt) => { glow += dt; bars.forEach((b, i) => { if (i === want) b.m.material.emissiveIntensity = 0.28 + Math.sin(t * 7) * 0.24; }); void glow; });
  await wait(600); let seq: number[] = [], pos = 0, turn = false;
  const showSeq = async () => { turn = false; await wait(500); for (const i of seq) { ring(i, false); await wait(620); } pos = 0; turn = true; };
  const hitBar = (i: number) => {
    if (simon && !turn) return; ring(i, true); hits++;
    if (tune) { if (i === want) { bars[i]!.m.material.emissiveIntensity = 0; pos++; if (pos >= seq.length) { want = -1; st.q = []; void wait(700).then(() => d.ok(), () => {}); } else want = seq[pos]!; } return; }
    if (simon) { if (i === seq[pos]) { pos++; if (pos === seq.length) { turn = false; if (seq.length >= Math.min(6, lvl - 4)) { st.q = []; void wait(700).then(() => d.ok(), () => {}); } else { sfx.star(); seq.push(rnd(n)); void wait(500).then(showSeq).catch(() => {}); } } } else { miss++; void say('tryagain', { short: true }); void showSeq().catch(() => {}); } return; }
    if (hits >= 22) { st.q = []; hits = -999; d.ok(); }
  };
  bars.forEach((b, i) => addTap({ o: b.g, r: bw * 0.5, y: 0.2, on: () => hitBar(i) }));
  // un doigt qui glisse joue toutes les lames
  let lastBar = -1; const slide = (x: number, y2: number) => { let k = -1, bd = 1e9; bars.forEach((b, i) => { const s = toScreen(b.g.position), dd = Math.abs(s.x - x); if (dd < bd && Math.abs(s.y - y2) < V.h * 0.2) { bd = dd; k = i; } }); return k; };
  onAny.raw = (x, y2, ph) => { if (ph === 2) { lastBar = -1; return false; } const k = slide(x, y2); if (ph === 0) { lastBar = k; return false; } if (k >= 0 && lastBar >= 0 && k !== lastBar && !simon) { lastBar = k; hitBar(k); } return false; };
  if (tune) { seq = one(TUNES).filter(i => i < n); want = seq[0]!; st.ask('follow'); } else if (simon) { seq = [rnd(n), rnd(n)]; st.ask('listen'); await wait(2400); void showSeq().catch(() => {}); } else st.ask('music');
  dbg.auto = () => { if (tune) { if (want >= 0) hitBar(want); } else if (simon) { if (turn) hitBar(seq[pos]!); } else hitBar(rnd(n)); };
  await d.p; dbg.auto = null; onAny.raw = null; if (tune) seq.forEach((i, k) => bar(scale[i]!, 0.16, 0.2 + k * 0.17)); singers.forEach(s => { s.energy = 1.6; }); await wait(tune ? 1800 : 300); await st.win(undefined, true); setMood('day'); return miss <= 1;
};

// ── 8. Les formes ──
const formes: Game = async (st, lvl) => {
  const n = L(lvl, [1, 2, 3, 3, 4, 4, 5, 6, 6, 4, 4, 5, 5, 6, 6]), letters = lvl >= 10, pool = shuffle(['rond', 'etoile', 'carre', 'coeur', 'triangle', 'losange'].slice(0, Math.max(3, n))), ids = letters ? shuffle(lvl >= 12 ? LATIN : ['1', '2', '3', '4', '5', '6', '7', '8', '9']).slice(0, n) : pool.slice(0, n), key = (id: string) => (letters ? (/\d/.test(id) ? `c-${id}` : `l-${id}`) : `n-${id}`);
  const cols = V.tall ? Math.min(3, n) : n, rows = Math.ceil(n / cols), p0 = G(0, V.tall ? 0.1 : 0.02), cw = Math.min(span(p0, 1.62) / cols, V.tall ? 1.75 : 1.5), bd = new THREE.Group(), c = new Clay(); c.box(0xd9995a, [0, 0, -0.14], [cols * cw + 0.5, rows * cw + 0.5, 0.22], 0.1).box(0xf0bd80, [0, 0, -0.05], [cols * cw + 0.2, rows * cw + 0.2, 0.12], 0.05); bd.add(c.mesh()); bd.position.copy(p0).setY((rows * cw + 0.5) * 0.44); bd.rotation.x = -0.5; st.play.add(bd); void popIn(bd);
  const hole = new Map<string, THREE.Object3D>(); ids.forEach((id, i) => { const g = new THREE.Group(); if (letters) { const b = new Clay(); b.box(0x5a3b28, [0, 0, 0], [0.94, 0.94, 0.06], 0.028); const m = b.mesh(); m.castShadow = false; g.add(m); const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d')!; x.fillStyle = 'rgba(255,240,215,.62)'; x.font = '800 92px "Baloo 2", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(id, 64, 70); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), new THREE.MeshBasicMaterial({ map: tx, transparent: true })); pl.position.z = 0.04; g.add(pl); } else { const m = shapeHole(id); m.position.z = -0.02; g.add(m); } g.scale.setScalar(cw * 0.8); g.position.set(((i % cols) - ((Math.floor(i / cols) === rows - 1 ? n - (rows - 1) * cols : cols) - 1) / 2) * cw, ((rows - 1) / 2 - Math.floor(i / cols)) * cw, 0.02); bd.add(g); hole.set(id, g); });
  const order = shuffle(ids), w = 1.84 / Math.max(n <= 4 || !V.tall ? n : 3, 1), d = defer<void>(); const autos: Array<() => void> = []; let ok = 0, miss = 0, asked = 0; const wv = v(0, 0, 0);
  const ts = order.map((id, i) => { const col = n <= 4 || !V.tall ? n : 3, r = Math.floor(i / col), k = r === Math.ceil(n / col) - 1 ? n - r * col : col, x = ((i % col) - (k - 1) / 2) * Math.min(w, 0.62), y = V.tall ? (n > 4 ? -0.32 - r * 0.21 : -0.42) : -0.7, sz = Math.min(span(G(0, y), Math.min(w, 0.62)) * 0.8, cw * 0.86, 1.5); const t = letters ? block(id, PASTEL[i % 8]!) : shapeToy(id, lvl >= 7 ? PASTEL[rnd(8)]! : SHAPE_HEX[id]!); st.put(t, x, y, sz, 0, 250 + i * 110); return { t, id, home: G(x, y), sz }; });
  await wait(500 + n * 110); const next = () => { const f = ts.find(q => !q.t.root.userData['ok']); if (f && lvl > 3) { st.ask(`q-${f.id}`); void asked; } }; st.ask('puzzle');
  ts.forEach(o => {
    const h = hole.get(o.id)!; let busy = false;
    const place = async () => { busy = true; o.t.root.userData['ok'] = 1; delTap(tp); h.getWorldPosition(wv); const to = wv.clone(); st.play.updateMatrixWorld(); const s = o.t.root.scale.x, hs = h.getWorldScale(v(1, 1, 1)).x; void tw(360, k => { o.t.root.scale.setScalar(s + (hs - s) * k); o.t.root.rotation.x = -0.23 * k; o.t.root.rotation.y *= 1 - k; }); to.y -= hs * (letters ? 0.42 : 0.47); to.z += 0.12; await jump(o.t.root, to, 0.4, 360); sfx.land(); sfx.chime(ok * 2); burst(wv.clone(), 14, 0.7); o.t.energy = 0; learn(o.id, true); ok++; if (ok === n) st.q = []; void say(key(o.id)); if (ok === n) { await wait(1500); d.ok(); } };
    const tp: Tap = st.tap(o.t, () => {}, 0.6, { on: undefined, lift: 0.8, pr: 0.05, down: () => { if (busy) return; sfx.tap(); void tw(140, k => o.t.root.position.setY(k * 0.4)); void say(key(o.id)); }, move: p => { if (!busy) o.t.root.position.set(p.x, 0.55, p.z + 0.3); }, up: (_p, moved) => {
      if (busy) return; const a = toScreen(o.t.root.position.clone().add(v(0, o.sz * 0.45, 0))); let near = '', bd2 = Math.max(70, Math.min(V.w, V.h) * (lvl <= 4 ? 0.26 : 0.17)); hole.forEach((g, id) => { if (ts.find(q => q.id === id)?.t.root.userData['ok']) return; const b = toScreen(g.getWorldPosition(wv)), dd = Math.hypot(a.x - b.x, a.y - b.y); if (dd < bd2) { bd2 = dd; near = id; } });
      if (near === o.id || (!moved && lvl <= 2)) { void place().catch(() => {}); return; } if (near) { miss++; sfx.no(); learn(o.id, false); void wobble(h, 0.2); } void jump(o.t.root, o.home, 0.4, 340); if (!moved) { o.t.energy = 0.5; void wobble(h, 0.25, 800); } } });
    autos.push(() => { if (!busy) void place().catch(() => {}); });
  }); void next; let au = 0; dbg.auto = () => { if (au < autos.length) autos[au++]!(); };
  await d.p; dbg.auto = null; confetti(40); await st.win(); return miss === 0;
};

// ── 9. Je compte ──
function eggHalf(hex: number, top: boolean): THREE.Mesh { const c = new Clay(), p: THREE.Vector2[] = []; for (let i = 0; i <= 14; i++) { const a = top ? (i / 14) * 1.57 : 1.57 + (i / 14) * 1.57; p.push(new THREE.Vector2(Math.max(0.001, Math.sin(a) * 0.4), Math.cos(a) * (Math.cos(a) > 0 ? 0.58 : 0.44) + 0.44)); } c.add(new THREE.LatheGeometry(p.reverse(), 26), hex); for (let i = 0; i < 7; i++) { const a = i * 2.3, y = top ? 0.62 + (i % 3) * 0.1 : 0.2 + (i % 3) * 0.09, r = 0.4 * Math.sqrt(Math.max(0, 1 - ((y - 0.44) / (top ? 0.58 : 0.44)) ** 2)); c.bit(0xffffff, [Math.cos(a) * r * 0.97, y, Math.sin(a) * r * 0.97], 0.05); } return c.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide })); }
const oeufs: Game = async (st, lvl) => {
  let miss = 0; const add = lvl >= 10, n = add ? 0 : L(lvl, [2, 3, 3, 3 + rnd(2), 4 + rnd(2), 5 + rnd(2), 5 + rnd(3), 6 + rnd(3), 8 + rnd(3)]), choice = lvl >= 4; let answer = n;
  if (!add) {
    const sl = st.grid(n, choice ? 0.36 : 0.28, choice ? -0.34 : -0.5), d = defer<void>(); let k = 0; const chicks: Toy[] = []; st.ask('eggs');
    sl.forEach((s, i) => { const g = new THREE.Group(), top = eggHalf(PASTEL[(i * 3) % 8]!, true), bot = eggHalf(PASTEL[(i * 3) % 8]!, false); g.add(top, bot); g.position.copy(G(s.x, s.y)); const sz = s.s * 0.82; st.play.add(g); void popIn(g, sz); let ph = Math.random() * 6, done = false; st.fns.push((t, dt) => { ph += dt; if (!done) g.rotation.z = Math.max(0, Math.sin(ph * 1.3)) * Math.sin(t * 16) * 0.06; });
      const tp = addTap({ o: g, r: sz * 0.55, on: () => { if (done) return; done = true; delTap(tp); const me = ++k; sfx.crack(); void say(`c-${me}`); g.rotation.z = 0; const c = make('poussin'); st.add(c); c.root.position.copy(g.position); c.root.scale.setScalar(0.01); chicks.push(c); burst(g.position.clone().setY(sz * 0.6), 12, 0.7, 0xfff2b0); void tw(480, q => { top.position.y = q * 0.75; top.rotation.x = -q * 1.7; top.position.z = -q * 0.35; bot.scale.y = 1 - q * 0.45; c.root.scale.setScalar(sz * 0.86 * Math.max(0.01, q)); c.root.position.y = Math.sin(q * 3.14) * 0.6 + q * 0.08; }, ease.out).then(() => { c.energy = 0.7; if (k === n && me === n) return wait(900).then(() => d.ok()); return undefined; }).catch(() => {}); } }); });
    await d.p; st.q = []; for (const c of chicks) { c.energy = 0.8; sfx.chime(chicks.indexOf(c)); await wait(150); }
  } else {
    const max = lvl <= 11 ? 5 : lvl <= 13 ? 8 : 10, a = 1 + rnd(Math.min(5, max - 1)), b = 1 + rnd(Math.min(5, max - a)); answer = a + b; const put = async (cnt: number, side: number, hex: string) => { for (let i = 0; i < cnt; i++) { const x = side * 0.47 + ((i % 3) - 1) * 0.25, y = 0.3 - Math.floor(i / 3) * 0.22; st.put(hex, x, y, Math.min(span(G(0, 0.2), 0.26), 0.95)); await wait(230); } };
    await put(a, -1, 'poussin'); await put(b, 1, 'canard'); const pl = new Clay(); pl.box(0xffffff, [0, 0, 0], [0.5, 0.15, 0.12], 0.05).box(0xffffff, [0, 0, 0], [0.15, 0.5, 0.12], 0.05); const m = pl.mesh(); m.position.copy(G(0, 0.12)).setY(0.7); st.play.add(m); void popIn(m); st.ask([`c-${a}`, 'plus', `c-${b}`, 'makes', 'howmany']); await wait(700);
  }
  if (choice || add) {
    const wr = shuffle([answer - 1, answer + 1, answer + 2, answer - 2].filter(x => x > 0 && x <= 12)).slice(0, lvl <= 5 ? 1 : 2), o = shuffle([answer, ...wr]), items = o.map((x, i) => ({ t: st.put(digit(x), (i - (o.length - 1) / 2) * 0.52, V.tall ? -0.5 : -0.72, V.tall ? 1.12 : 1.2, 0, i * 110), id: String(x), key: `c-${x}` })); await wait(500);
    const q = add ? st.q : ['howmany'], { first, t } = await pickOne(st, items, String(answer), q, false); if (!first) miss++; t.energy = 1.4; burst(t.root.position.clone().setY(1), 18); void say(`c-${answer}`); await wait(1300);
  } else { void say(`c-${answer}`); await wait(1300); }
  await st.win(undefined, answer >= 5); return miss === 0;
};

// ── 10. Je dessine ──
const RAIN = ['#ff4d6d', '#ff9f1c', '#ffd60a', '#38b000', '#3a86ff', '#8338ec'];
const dessin: Game = async (st, lvl, r) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const x = cv.getContext('2d')!, tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; x.fillStyle = '#fffdf6'; x.fillRect(0, 0, 1024, 1024); x.lineCap = x.lineJoin = 'round';
  const D = 10.2, c0 = air(0, V.tall ? 0.12 : 0.08, D), side = V.tall ? 2 * D * Math.tan((42 * Math.PI) / 360) * V.a * 0.94 : 2 * D * Math.tan((30 * Math.PI) / 360) * 0.86, g = new THREE.Group(), f = new Clay(); f.box(0xffb648, [0, 0, -0.1], [side + 0.3, side + 0.3, 0.16], 0.07); for (const s of [-1, 1]) f.cap(0xc98a55, [s * side * 0.32, -side * 0.62, -0.3], 0.07, side * 0.5, [0, 0, s * 0.12]); g.add(f.mesh()); const pl = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); g.add(pl); g.position.copy(c0); g.quaternion.copy(camQ()); st.play.add(g); void popIn(g); await wait(550);
  const at = (px: number, py: number) => { const a = pl.localToWorld(v(-side / 2, side / 2, 0)), b = pl.localToWorld(v(side / 2, -side / 2, 0)), A = toScreen(a), B = toScreen(b); return { x: ((px - A.x) / (B.x - A.x)) * 1024, y: ((py - A.y) / (B.y - A.y)) * 1024 }; }, d = defer<void>(); let hue = 0, len = 0, over = false;
  const buddy = make(one(['abeille', 'papillon', 'oiseau'])); st.add(buddy); buddy.root.scale.setScalar(side * 0.16); buddy.root.visible = false; const place = (X: number, Y: number) => { buddy.root.visible = true; buddy.root.position.copy(pl.localToWorld(v((X / 1024 - 0.5) * side, (0.5 - Y / 1024) * side, 0.25))); };
  dbg.auto = () => { const a = pl.localToWorld(v(-side / 2, side / 2, 0)), b = pl.localToWorld(v(side / 2, -side / 2, 0)), A = toScreen(a), B = toScreen(b), to = botAt(); onAny.raw?.(A.x + (to[0] / 1024) * (B.x - A.x), A.y + (to[1] / 1024) * (B.y - A.y), botN++ ? 1 : 0); }; let botN = 0, botAt = (): [number, number] => [150 + rnd(724), 150 + rnd(724)];
  if (lvl <= 3) {   // peinture libre au doigt : tout ce qu'il fait devient beau
    const last = new Map<number, { x: number; y: number }>(); let snd = 0; st.ask('draw');
    onAny.raw = (px, py, ph) => { const p = at(px, py); if (over || p.x < -30 || p.y < -30 || p.x > 1054 || p.y > 1054) { last.clear(); return false; } if (ph === 2) { last.clear(); return true; } const o = last.get(0); hue = (hue + 2.2) % 360; if (ph === 0) { sfx.pop(); x.fillStyle = `hsl(${hue} 92% 60%)`; x.beginPath(); x.arc(p.x, p.y, 44, 0, 7); x.fill(); len += 60; } else if (o) { x.strokeStyle = `hsl(${hue} 92% 60%)`; x.lineWidth = 62; x.beginPath(); x.moveTo(o.x, o.y); x.lineTo(p.x, p.y); x.stroke(); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 14; x.beginPath(); x.moveTo(o.x - 12, o.y - 14); x.lineTo(p.x - 12, p.y - 14); x.stroke(); const dd = Math.hypot(p.x - o.x, p.y - o.y); len += dd; snd += dd; if (snd > 95) { snd = 0; sfx.chime(rnd(8)); } } else return false; last.set(0, p); place(p.x, p.y); buddy.energy = 0.3; tx.needsUpdate = true; if (len > 6500) { over = true; st.q = []; void wait(500).then(() => d.ok(), () => {}); } return true; };
    await d.p;
  } else {
    let id: string, k: string | null = null, path: string; const ar = lvl >= 13 && r % 2 === 1 && S.lang !== 'fr';
    if (ar) { const i = rnd(ARAB_DRAW.length); id = ARABIC[i]![0]; k = `a-${i}`; path = ARAB_DRAW[i]!; } else { const init = S.name.normalize('NFD')[0]?.toUpperCase(), set = lvl <= 5 ? ['ligne', 'vague', 'zigzag', 'rond'] : lvl <= 7 ? ['rond', 'carre', 'triangle', 'etoile', '1', '4', '7'] : lvl <= 9 ? '123456789'.split('') : LATIN; id = lvl >= 10 && r === 0 && init && DRAW[init] ? init : one(set); path = DRAW[id]!; k = /^\d$/.test(id) ? `c-${id}` : /^[A-Z]$/.test(id) ? `l-${id}` : word(id) ? `n-${id}` : null; }
    const strokes = sample(path), tol = lvl <= 6 ? 105 : 82; let s = 0, i = 0;
    const paint = () => { x.fillStyle = '#fffdf6'; x.fillRect(0, 0, 1024, 1024); const line = (p: Array<[number, number]>, to: number, w: number, col: string | null) => { if (p.length === 1 || to < 1) { x.fillStyle = col ?? RAIN[s % 6]!; x.beginPath(); x.arc(p[0]![0], p[0]![1], w * 0.62, 0, 7); x.fill(); return; } x.lineWidth = w; for (let q = 1; q <= Math.min(to, p.length - 1); q++) { x.strokeStyle = col ?? `hsl(${(q / p.length) * 300 + s * 40} 92% 58%)`; x.beginPath(); x.moveTo(...p[q - 1]!); x.lineTo(...p[q]!); x.stroke(); } };
      strokes.forEach(p => line(p, p.length, 112, '#e9e2f7')); x.setLineDash([4, 34]); strokes.forEach((p, q) => { if (q >= s && p.length > 1) { x.strokeStyle = '#b7a6e0'; x.lineWidth = 10; x.beginPath(); p.forEach(([a, b], z) => (z ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); } }); x.setLineDash([]); strokes.forEach((p, q) => { if (q < s) line(p, p.length, 88, null); else if (q === s && i > 0) line(p, i, 88, null); }); const cur = strokes[s]; if (cur) { x.fillStyle = '#38b000'; x.beginPath(); x.arc(cur[0]![0], cur[0]![1], i ? 0 : 34, 0, 7); x.fill(); place(...cur[Math.min(i, cur.length - 1)]!); } tx.needsUpdate = true; };
    botAt = () => { const c = strokes[Math.min(s, strokes.length - 1)]!; return c[Math.min(i + 3, c.length - 1)]!; };
    paint(); st.ask(k ? [k, 'trace'] : ['trace']); let snd = 0;
    onAny.raw = (px, py, ph) => { const p = at(px, py); if (over || p.x < -60 || p.y < -60 || p.x > 1084 || p.y > 1084) return false; if (ph === 2) return true; const cur = strokes[s]!; let moved = false; for (let z = i; z < Math.min(cur.length, i + 7); z++) if (Math.hypot(cur[z]![0] - p.x, cur[z]![1] - p.y) < tol) { if (z > i || cur.length === 1 || z === cur.length - 1) { i = Math.max(z, i); moved = true; } } if (moved) { if (++snd % 3 === 0) sfx.chime(snd / 3); if (i >= cur.length - 2) { sfx.star(); s++; i = 0; if (s >= strokes.length) { over = true; s = strokes.length; st.q = []; paint(); buddy.energy = 1.4; void wait(500).then(() => d.ok(), () => {}); return true; } } paint(); } return true; };
    await d.p; if (k) { await Promise.race([say(k), wait(2000)]); if (word(id)) learn(id, true); }
  }
  dbg.auto = null; onAny.raw = null; burst(c0.clone().add(v(0, 0.5, 0.5)), 30, 1.2); await Promise.race([say('beautiful', { short: true }), wait(2200)]); await st.win(undefined, true); return true;
};

// ── 11. Le dodo ── (rituel calme : on finit toujours par lui)
export async function dodo(st: Stage): Promise<void> {
  setMood('night'); const ids = shuffle(['ours', 'lapin', 'mouton', 'elephant', 'chat', 'chien', 'canard']).slice(0, V.tall ? 4 : 5), sl = st.grid(ids.length, 0.36, V.tall ? -0.42 : -0.5), d = defer<void>(); let n = 0;
  const moon = make('lune'); moon.root.position.copy(air(0.55, 0.74, 16)); st.add(moon); void popIn(moon.root, 2); st.ask('sleepy');
  ids.forEach((id, i) => { const s = sl[i]!, p = G(s.x, s.y), sz = s.s * 0.76, bed = new Clay(); bed.box(0xc98a55, [0, 0.16, -0.3], [1, 0.24, 1.2], 0.08).box(0xe0a56e, [0, 0.42, -0.88], [1, 0.62, 0.1], 0.045).ball(0xffffff, [0, 0.33, -0.62], [0.38, 0.11, 0.2]); const bm = bed.mesh(); bm.position.copy(p); bm.scale.setScalar(sz); st.play.add(bm); void popIn(bm, sz);
    const bl = new Clay(); bl.ball(PASTEL[(i * 3 + 1) % 8]!, [0, 0.3, -0.02], [0.5, 0.24, 0.52]); const blm = bl.mesh(); blm.position.copy(p); blm.scale.setScalar(0.001); st.play.add(blm); const t = st.put(id, s.x, s.y - 0.02, sz * 0.7, 0, 200 + i * 120); t.root.position.z += sz * 0.62; let asleep = false;
    const tp = st.tap(t, () => { if (asleep) return; asleep = true; delTap(tp); void (async () => { sfx.hop(); await jump(t.root, p.clone().add(v(0, 0.3 * sz, -0.42 * sz)), 0.8, 700); void tw(500, k => { t.root.rotation.x = -0.75 * k; t.root.position.y = (0.3 - 0.03 * k) * sz; }); void tw(500, k => blm.scale.setScalar(Math.max(0.001, sz * k))); if (t.eyes) { const e = t.eyes; t.eyes = undefined; e.scale.y = 0.1; } bar(392, 0.18); bar(329, 0.16, 0.25); void say(`n-${id}`); st.fns.push(tt => { blm.scale.y = sz * (1 + Math.sin(tt * 1.6 + i) * 0.07); }); if (++n === ids.length) { await wait(1800); d.ok(); } })().catch(() => {}); }, 0.75); });
  await d.p; st.q = []; await st.win2();
  const d2 = defer<void>(); let off = 0; const some = shuffle(st.stars).slice(0, 5); st.ask('lights'); some.forEach((m, i) => { m.position.copy(air(-0.72 + i * 0.36, 0.62 + (i % 2) * 0.16, 15)); m.geometry.scale(3.4, 3.4, 3.4); addTap({ o: m, r: 0.9, y: 0, on: () => { if (m.userData['off']) return; m.userData['off'] = 1; bar([523, 440, 392, 330, 262][off]!, 0.2); if (++off === some.length) void wait(900).then(() => d2.ok(), () => {}); } }); });
  await Promise.race([d2.p, wait(25000)]); st.q = []; const nm = S.name ? await sayName('night') : false; if (!nm) await say('night'); else { await wait(3200); if (S.lang !== 'fr') await say('night', { short: true }); }
}
const dodoGame: Game = async st => { await dodo(st); return true; };
/** `baby` : nombre de manches avant 2 ans (l'attention d'un tout-petit tient une à deux minutes). */
export const GAMES: Record<string, { play: Game; rounds: number; baby?: number }> = { mots: { play: mots, rounds: 4, baby: 3 }, animaux: { play: animaux, rounds: 3 }, boum: { play: boum, rounds: 3 }, gestes: { play: gestes, rounds: 3 }, ferme: { play: ferme, rounds: 5 }, miam: { play: miam, rounds: 4, baby: 2 }, bulles: { play: bulles, rounds: 2, baby: 1 }, miroir: { play: miroir, rounds: 5, baby: 2 }, cachette: { play: (st, l, r) => (baby() ? coucou : cachette)(st, l, r), rounds: 4, baby: 3 }, train: { play: train, rounds: 3, baby: 2 }, musique: { play: musique, rounds: 1 }, formes: { play: formes, rounds: 3 }, oeufs: { play: oeufs, rounds: 3, baby: 2 }, dessin: { play: dessin, rounds: 2 }, dodo: { play: dodoGame, rounds: 1 } };
void TOY; void smile; void splat; void time;
import { dbg, toys as toysSet, talker as talkerRef, camera } from './engine.ts';
function toysAdd(t: Toy) { toysSet.add(t); }
function talk(t: Toy) { talkerRef.t = t; }
const camQ = () => camera.quaternion;
