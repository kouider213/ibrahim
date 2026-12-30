// MON MONDE — les cinématiques : arrivée de Fennou en fusée, ouverture du cadeau, bonne nuit. Un doigt posé les passe toujours.
import * as THREE from 'three';
import { scene, shot, sky, tw, wait, ease, burst, puff, confetti, jump, popIn, G, V, addTap, clearTaps, toys, ticks, defer, dispose, dolly, resetShot, toScreen, type Tap } from './engine.ts';
import { Clay, make, GLOSS, type Toy } from './toys.ts';
import { rays, motes } from './world.ts';
import { say, sfx, cry } from './audio.ts';
import { word } from './store.ts';
import type { Stage } from './stage.ts';
import type { Planet } from './planet.ts';

const $ = (id: string) => document.getElementById(id)!;
/** Bandes noires de cinéma + « toucher pour passer ». */
export function film(on: boolean, skip?: () => void): void { const b = $('film'); b.classList.toggle('on', on); b.onpointerdown = on && skip ? e => { e.preventDefault(); skip(); } : null; }
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Ouverture : l'espace, la petite planète, une fusée qui en fait le tour… et Fennou qui saute dehors. ~8 s, une fois par jour. */
export async function intro(pl: Planet, day: [string, string, string]): Promise<void> {
  const space: [string, string, string] = ['#070a2c', '#1b1f63', '#4b3a93'], A = space.map(c => new THREE.Color(c)), B = day.map(c => new THREE.Color(c)), C = new THREE.Color(), mix = (k: number) => { const s = A.map((a, i) => '#' + C.copy(a).lerp(B[i]!, k).getHexString()); sky(s[0]!, s[1]!, s[2]!, 0.75 + 0.25 * k); scene.fog = null; };
  const g = new THREE.Group(); scene.add(g); pl.busy = true; pl.label.hidden = true; pl.guide.root.visible = false;
  const st = motes(170, [70, 60, 6], 0xfff4c8, 0.42, true); st.o.position.set(0, -26, -26); g.add(st.o);
  const ship = make('fusee'); ship.root.scale.setScalar(1.5); g.add(ship.root); const top = pl.root.position.y + 4.6, foot = pl.guide.root.position.clone().add(pl.root.position), c0 = pl.root.position;
  let done = false; const skip = defer<void>(), eyeTo = v(0, 0, 0), eyeAt = v(0, 0, 0), P = v(0, 0, 0), Q = v(0, 0, 0);
  // trajectoire : arrive de loin, passe derrière la planète, revient se poser devant la maison
  const path = new THREE.CatmullRomCurve3([v(-15, 13, 9), v(-6, top + 1.5, 5), v(3, top + 3.2, 0.5), v(7.6, 0.5, -3), v(3, c0.y - 1, -8), v(-7.4, 0, -3.5), v(-4.4, top + 2.4, 1.8), v(-0.6, top + 3.6, 3), v(0.95, top + 2, 2.6), v(1.15, foot.y + 0.1, foot.z + 0.35)]);
  let k = 0, sm = 0; const base = { d: V.tall ? 13.6 : 12.4, y: V.tall ? 0.9 : 1.05, l: V.tall ? 0.05 : 0.6 };
  shot.free = e => {
    const z = ease.io(Math.min(1, k * 1.06)), d = base.d * (1 + 2.1 * (1 - z)), sw = Math.sin(z * Math.PI) * 5.5; eyeTo.set(sw, base.y + d * 0.2 + (1 - z) * 5, d); eyeAt.set(0, base.l * z + (1 - z) * -1.5, 0); e.position.copy(eyeTo); e.up.set(Math.sin((1 - z) * 0.35), 1, 0); e.lookAt(eyeAt);
  };
  const fly = (t: number, dt: number) => { st.tick(t); if (k >= 1) return; path.getPointAt(Math.min(0.999, k), P); path.getPointAt(Math.min(1, k + 0.012), Q); ship.root.position.copy(P); const dir = Q.clone().sub(P).normalize(), land = Math.max(0, (k - 0.86) / 0.14); ship.root.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), dir.lerp(v(0, 1, 0), Math.min(1, land * 1.6)).normalize()), Math.min(1, dt * 9)); sm += dt; if (sm > 0.035) { sm = 0; const tail = P.clone().addScaledVector(v(0, 1, 0).applyQuaternion(ship.root.quaternion), -0.15); puff(tail, k > 0.8 ? 0xffffff : 0xffd9a0, 3); } };
  ticks.add(fly); mix(0); film(true, () => { skip.ok(); });
  const show = (async () => {
    sfx.drum(); void tw(6200, q => { k = q; mix(Math.min(1, Math.max(0, (q - 0.25) / 0.6))); }, q => 1 - (1 - q) ** 1.55); await wait(500); sfx.whoosh(); void cry('fusee', 0.35); await wait(2600); sfx.whoosh(); await wait(3150);
    sfx.land(); shot.shake = 0.12; puff(foot.clone().add(v(1.1, 0.1, 0.4)), 0xffffff, 16); await wait(260);
    const f = pl.guide; f.root.visible = true; const s = f.root.scale.x, to = f.root.position.clone(); f.root.position.copy(ship.root.position).sub(c0).add(v(0, 0.7, 0.2)); f.root.scale.setScalar(s * 0.4); sfx.boing(); void tw(620, q => f.root.scale.setScalar(s * (0.4 + 0.6 * q))); await jump(f.root, to, 1.5, 720, 6.283); f.root.rotation.y = 0; sfx.land(); f.energy = 1.6; burst(foot.clone().add(v(0, 0.6, 0.4)), 34, 1.1); await wait(500);
  })(); show.catch(() => {});
  try { await Promise.race([show, skip.p]); } finally {
    if (!done) { done = true; film(false); ticks.delete(fly); k = 1; pl.guide.root.visible = true; pl.label.hidden = false; const s = ship.root.scale.x; void tw(420, q => ship.root.scale.setScalar(Math.max(0.001, s * (1 - q)))).then(() => dispose(g), () => dispose(g)); mix(1); }
  }
  pl.settle(); resetShot(); shot.drift = 0.6; pl.busy = false;
}

/** Le cadeau de fin de partie : la boîte tombe du ciel, il tape dessus trois fois, elle s'ouvre, le trésor sort dans la lumière. */
export async function chest(st: Stage, id: string): Promise<void> {
  await st.clear(); clearTaps(); const p = G(0, V.tall ? -0.12 : -0.3), S = V.tall ? 1.9 : 2.1, box = new THREE.Group(), b = new Clay(), l = new Clay(), HB = 0xff5d8f, RB = 0xffd23d;
  b.box(HB, [0, 0.36, 0], [0.92, 0.72, 0.92], 0.08).box(RB, [0, 0.36, 0], [0.2, 0.735, 0.94], 0.03).box(RB, [0, 0.36, 0], [0.94, 0.735, 0.2], 0.03); for (const [x, y] of [[-0.3, 0.52], [0.3, 0.2], [0.3, 0.55], [-0.3, 0.18]] as const) b.bit(0xffffff, [x, y, 0.46], [0.055, 0.055, 0.012]);
  l.box(0xff7ba4, [0, 0.09, 0], [1.02, 0.2, 1.02], 0.07).box(RB, [0, 0.092, 0], [0.22, 0.21, 1.035], 0.03).box(RB, [0, 0.092, 0], [1.035, 0.21, 0.22], 0.03); for (const s of [-1, 1]) l.add(new THREE.TorusGeometry(0.16, 0.055, 12, 28), RB, [s * 0.18, 0.31, 0], [1.1, 0.8, 1], [0, 0, s * 0.45]); l.ball(0xffc21a, [0, 0.24, 0], 0.09);
  const bm = b.mesh(GLOSS), lm = l.mesh(GLOSS); lm.position.y = 0.7; box.add(bm, lm); box.position.copy(p).setY(9); box.scale.setScalar(S); st.play.add(box);
  const r = rays(9, 0xfff2b0), rm = r.material as THREE.ShaderMaterial; r.position.copy(p).add(v(0, S * 0.55, -1.6)); r.lookAt(p.clone().add(v(0, 9, 12))); r.scale.setScalar(0.001); rm.uniforms['o']!.value = 0.55; st.play.add(r);
  void dolly({ z: 0 }, 1); sfx.whoosh(); await tw(520, k => { box.position.y = 9 * (1 - k * k); }, ease.lin); sfx.land(); shot.shake = 0.16; puff(p, 0xffffff, 14); void tw(380, k => { const q = Math.sin(k * Math.PI) * 0.26; box.scale.set(S * (1 + q), S * (1 - q), S * (1 + q)); }); void tw(700, k => r.scale.setScalar(Math.max(0.001, 0.75 * k)), ease.back); void say('party', { short: true });
  const open = defer<void>(); let n = 0, last = 0; const hit = (): void => { if (n >= 3) return; n++; last = 0; sfx.boing(); burst(p.clone().add(v(0, S * 0.8, 0.5)), 10 + n * 6, 0.8 + n * 0.1); void tw(420, k => { box.rotation.z = Math.sin(k * 18) * 0.13 * (1 - k); const q = Math.sin(k * Math.PI) * 0.12; box.scale.set(S * (1 + q + n * 0.03), S * (1 - q + n * 0.03), S * (1 + q + n * 0.03)); lm.position.y = 0.7 + Math.abs(Math.sin(k * 9)) * 0.12 * (1 - k); }, ease.lin); if (n === 3) void wait(430).then(() => open.ok(), () => {}); };
  addTap({ o: box, r: S * 0.95, y: S * 0.5, on: hit }); st.fns.push((t, dt) => { last += dt; if (n < 3) bm.position.x = lm.position.x = Math.sin(t * 22) * 0.012 * (last > 1.2 ? 1 : 0); if (last > 3.2) hit(); });   // s'il ne touche pas, elle s'ouvre toute seule
  await open.p; clearTaps(); sfx.open(); void dolly({ z: 0 }, 1); void tw(500, k => { shot.z = -1.5 * k; }); void tw(620, k => { lm.position.set(0.9 * k, 0.7 + Math.sin(k * 2.6) * 1.7 - k * 0.65, -0.5 * k); lm.rotation.set(-k * 2.2, 0, -k * 2.4); }); void tw(600, k => { r.scale.setScalar(0.75 + 0.55 * k); rm.uniforms['o']!.value = 0.55 + 0.4 * k; }); confetti(70);
  const t = make(id); st.add(t); const T = S * 0.98; t.root.position.copy(p).setY(S * 0.3); void tw(700, k => { t.root.scale.setScalar(Math.max(0.001, T * k)); t.root.rotation.y = (1 - k) * 7; }, ease.out); await jump(t.root, p.clone().setY(S * 0.74), S * 0.8, 760); t.energy = 1.8; burst(p.clone().add(v(0, S * 1.4, 0.6)), 34, 1.2); sfx.party(); void cry(word(id).cry, 0.6); st.guide.energy = 1.8;
  await wait(500); await Promise.race([say(`n-${id}`), wait(2800)]); await wait(500);
  const to = toScreen(t.root.position); void to; sfx.whoosh(); void tw(560, k => { t.root.scale.setScalar(Math.max(0.001, T * (1 - k * 0.7))); t.root.rotation.y = k * 7; }); await tw(560, k => { t.root.position.y = S * 0.74 + k * k * 9; }, ease.lin);
}

/** Bonne nuit : la caméra monte doucement vers la lune et les étoiles. */
export async function goodnight(): Promise<void> { film(true); shot.drift = 0.3; await tw(3600, k => { shot.y = k * 3.2; shot.z = k * 2; shot.tilt = k * 0.42; }, ease.io); film(false); }

/** Entrée d'un jeu : la caméra plonge du ciel, Fennou arrive en sautant. Le jeu démarre pendant ce temps : personne n'attend. */
export function enter(st: Stage, calm = false): void {
  void dolly(calm ? { z: 3, y: 1.6 } : { z: 6.5, y: 3.4, tilt: -0.14, roll: Math.random() < 0.5 ? 0.05 : -0.05 }, calm ? 2400 : 1500, (k: number) => 1 - (1 - k) ** 3);
  const g = st.guide; if (!g) return; const to = g.root.position.clone(), a = to.clone().add(v(-3.4, 0, 0.4)); g.root.position.copy(a);
  void (async () => { await wait(260); for (let i = 1; i <= 3; i++) { if (!calm) sfx.hop(); await jump(g.root, a.clone().lerp(to, i / 3), 0.55, 270); puff(g.root.position.clone(), 0xffffff, 4); } g.energy = 0.9; })().catch(() => {});
}
void popIn; void toys; export type { Tap, Toy };
