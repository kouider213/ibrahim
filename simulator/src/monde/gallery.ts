// Page de contrôle (?test&gallery) : tous les personnages d'un coup.
import * as THREE from 'three';
import { scene, start, sky, G, span, toys, camera, V, PITCH } from './engine.ts';
import { make, block, fennou } from './toys.ts';
import { WORDS } from './words.ts';
/** ?test&icon : Fennou en gros plan, pour l'icône de l'app. */
export function icon(): void {
  start(); sky('#2f9bff', '#6ec3ff', '#d9f3ff');
  const g = new THREE.Mesh(new THREE.SphereGeometry(9, 64, 48), new THREE.MeshStandardMaterial({ color: 0x8fd96a, roughness: 0.9 })), p = G(0, -0.62); g.position.copy(p).add(new THREE.Vector3(0, -9, 0)); g.receiveShadow = true; scene.add(g);
  const f = fennou(); f.root.position.copy(p); f.root.scale.setScalar(2.45); toys.add(f); scene.add(f.root);
}
export function gallery(from: number, n: number): void {
  start(); sky('#6ec3ff', '#bfe6ff', '#fff3d6'); void PITCH; void camera;
  const g = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 1, 64), new THREE.MeshStandardMaterial({ color: 0x9bdc7a, roughness: 0.9 })); g.position.y = -0.5; g.receiveShadow = true; scene.add(g);
  const ids = ['fennou', 'poussin', ...WORDS.filter(w => !['body', 'family'].includes(w.cat)).map(w => w.id), '#A', '#7', '#ب'].slice(from, from + n), cols = V.tall ? 4 : 7, rows = Math.ceil(ids.length / cols);
  ids.forEach((id, i) => { const p = G(-0.86 + ((i % cols) + 0.5) * (1.72 / cols), 0.78 - ((Math.floor(i / cols) + 0.75) / rows) * 1.6), t = id[0] === '#' ? block(id[1]!, 0xff7a7a) : id === 'fennou' ? fennou() : make(id); t.root.position.copy(p); t.root.scale.setScalar(span(p, 1.72 / cols) * 0.78); scene.add(t.root); toys.add(t); });
}
