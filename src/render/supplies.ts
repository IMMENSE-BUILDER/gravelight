import * as THREE from "three";
import { FLASK, SUPPLIES, VEST, supplyPrice, type SupplyId } from "../sim/balance";
import type { SurfaceName } from "./textures";

type Add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => THREE.Mesh;
type Plate = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number) => void;

/** A wall shelf of fire flasks, or a hook with cork vests. */
export function supplyModel(
  id: SupplyId, add: Add, plate: Plate, mats: Record<SurfaceName, THREE.MeshStandardMaterial>, sign: (a: string, b: string, c: string) => THREE.Texture,
): void {
  add(new THREE.BoxGeometry(0.94, 0.86, 0.05), mats.wood, 0, 1.4, 0);
  if (id === "flask") {
    add(new THREE.BoxGeometry(0.94, 0.04, 0.24), mats.wood, 0, 1.12, 0.12);
    add(new THREE.BoxGeometry(0.94, 0.05, 0.02), mats.iron, 0, 1.24, 0.23);
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a30).multiplyScalar(1.5) });
    for (let i = 0; i < FLASK.limit; i++) {
      const x = -0.33 + i * 0.22;
      add(new THREE.LatheGeometry([[0, 0], [0.062, 0], [0.07, 0.02], [0.07, 0.13], [0.026, 0.19], [0.022, 0.25], [0, 0.25]].map(([r, y]) => new THREE.Vector2(r, y)), 18), mats.brass, x, 1.145, 0.12);
      add(new THREE.CylinderGeometry(0.072, 0.072, 0.035, 18), glow, x, 1.22, 0.12);
      add(new THREE.CylinderGeometry(0.016, 0.02, 0.05, 8), mats.cloth, x, 1.41, 0.12);
    }
  } else {
    for (const s of [-1, 1]) {
      const x = s * 0.21, cork = mats.wood;
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8).rotateX(Math.PI / 2), mats.brass, x, 1.72, 0.08);
      for (let i = 0; i < 3; i++) for (const k of [-1, 1]) add(new THREE.CapsuleGeometry(0.052, 0.09, 4, 10).scale(1, 1, 0.7), cork, x + k * 0.075, 1.19 + i * 0.15, 0.1);
      for (const y of [1.24, 1.41]) add(new THREE.BoxGeometry(0.31, 0.03, 0.11), mats.cloth, x, y, 0.1);
      for (const k of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.2, 0.03), mats.cloth, x + k * 0.07, 1.64, 0.09);
    }
  }
  const text = id === "flask" ? "Fill to four" : `Absorbs ${VEST} damage`;
  plate(sign(SUPPLIES[id].name, `${text}, from ${supplyPrice(id, 0)}`, id === "flask" ? "#ff9a4a" : "#e0b98a"), 0.8, 0.25, 0, 1.98, 0.03);
}
