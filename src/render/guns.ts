import * as THREE from "three";
import type { Tier, WeaponId } from "../sim/balance";
import { arsenalModel, isArsenal, TIER_GLOW } from "./arsenal";

export interface GunModel { group: THREE.Group; muzzle: THREE.Vector3; sight: number; mag: THREE.Group; slide: THREE.Group; support: THREE.Vector3 }

export const mats = (upgraded: Tier) => ({
  steel: new THREE.MeshStandardMaterial({ color: upgraded ? 0x2b3f46 : 0x2c3034, roughness: 0.38, metalness: 0.75 }),
  worn: new THREE.MeshStandardMaterial({ color: 0x565c60, roughness: 0.32, metalness: 0.85 }),
  wood: new THREE.MeshStandardMaterial({ color: upgraded ? 0x2e1f18 : 0x4a3426, roughness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.8, metalness: 0.2 }),
  trim: upgraded
    ? new THREE.MeshStandardMaterial({ color: new THREE.Color(TIER_GLOW[upgraded]).multiplyScalar(0.3), emissive: TIER_GLOW[upgraded], emissiveIntensity: 1.6 })
    : new THREE.MeshStandardMaterial({ color: 0xa07c3c, roughness: 0.35, metalness: 0.8 }),
});

/** Side profile in (forward, up) metres, extruded to `w` wide with a small bevel. */
export function profile(pts: [number, number][], w: number, bevel = 0.004): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([f, u]) => new THREE.Vector2(f, u)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
  return g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(Math.PI / 2);
}
export const tube = (r: number, l: number, z: number, y: number, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(0, y, z);

export function gunModel(id: WeaponId, upgraded: Tier): GunModel {
  if (isArsenal(id)) return arsenalModel(id, upgraded);
  const m = mats(upgraded), group = new THREE.Group(), mag = new THREE.Group(), slide = new THREE.Group();
  group.add(mag, slide);
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D = group) => { to.add(new THREE.Mesh(g, mat)); };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, to?: THREE.Object3D) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, to);

  if (id === "warden") {
    add(profile([[-0.03, 0.02], [0.17, 0.02], [0.172, 0.052], [0.165, 0.062], [-0.035, 0.062], [-0.045, 0.045]], 0.03), m.steel, slide);
    for (let i = 0; i < 6; i++) box(0.033, 0.026, 0.0035, 0, 0.042, 0.018 - i * 0.008, m.dark, slide);
    box(0.006, 0.01, 0.012, 0, 0.069, -0.158, m.trim, slide);
    for (const x of [-0.008, 0.008]) box(0.005, 0.012, 0.01, x, 0.068, 0.02, m.dark, slide);
    add(profile([[-0.04, 0.02], [0.16, 0.02], [0.155, 0.0], [0.05, -0.004], [0.04, -0.02], [0.0, -0.022], [-0.03, 0.0]], 0.027), m.worn);
    add(profile([[0.012, 0.0], [-0.028, 0.004], [-0.062, -0.105], [-0.012, -0.112]], 0.032, 0.007), m.wood);
    add(new THREE.TorusGeometry(0.022, 0.0035, 6, 16).rotateY(Math.PI / 2).translate(0, -0.012, -0.034), m.steel);
    box(0.005, 0.02, 0.005, 0, -0.008, -0.03, m.worn);
    add(tube(0.0085, 0.02, -0.176, 0.042), m.worn);
    box(0.022, 0.1, 0.034, 0, -0.05, 0.032, m.steel, mag);
    box(0.03, 0.008, 0.045, 0, -0.113, 0.04, m.dark, mag);
    return { group, muzzle: new THREE.Vector3(0, 0.042, -0.19), sight: 0.077, mag, slide, support: new THREE.Vector3(-0.012, -0.07, 0.02) };
  }
  if (id === "harrier") {
    add(profile([[-0.09, 0.0], [0.17, 0.0], [0.175, 0.05], [0.16, 0.062], [-0.09, 0.062]], 0.042), m.steel);
    add(tube(0.024, 0.24, -0.29, 0.034, 20), m.steel);
    for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + (i % 2) * 0.5;
      add(new THREE.CylinderGeometry(0.0065, 0.0065, 0.003, 8).rotateX(Math.PI / 2).translate(0, 0, 0.0242).rotateX(-Math.PI / 2).rotateZ(a).translate(0, 0.034, -0.2 - i * 0.035), m.dark);
    }
    add(tube(0.01, 0.06, -0.43, 0.034), m.worn);
    add(tube(0.017, 0.03, -0.435, 0.034, 8), m.dark);
    add(profile([[-0.08, 0.045], [-0.13, 0.026], [-0.34, -0.012], [-0.345, -0.11], [-0.3, -0.105], [-0.14, -0.005], [-0.08, 0.0]], 0.036, 0.008), m.wood);
    box(0.04, 0.12, 0.012, 0, -0.061, 0.347, m.dark);
    add(profile([[-0.02, 0.005], [-0.06, 0.005], [-0.095, -0.09], [-0.05, -0.1]], 0.034, 0.008), m.wood);
    add(new THREE.TorusGeometry(0.026, 0.004, 6, 16).rotateY(Math.PI / 2).translate(0, -0.014, -0.005), m.steel);
    const c: [number, number][] = [];
    for (let i = 0; i <= 6; i++) c.push([0.075 + i * i * 0.0011, -i * 0.03]);
    for (let i = 6; i >= 0; i--) c.push([0.122 + i * i * 0.0011, -i * 0.03 + 0.004]);
    add(profile(c, 0.026), m.worn, mag);
    box(0.012, 0.012, 0.03, 0.028, 0.045, -0.02, m.worn, slide);
    box(0.005, 0.024, 0.008, 0, 0.072, -0.385, m.trim);
    for (const x of [-0.0105, 0.0105]) box(0.005, 0.022, 0.01, x, 0.072, 0.05, m.dark);
    if (upgraded) box(0.044, 0.006, 0.2, 0, 0.03, -0.05, m.trim);
    return { group, muzzle: new THREE.Vector3(0, 0.034, -0.46), sight: 0.083, mag, slide, support: new THREE.Vector3(0, 0.0, -0.27) };
  }
  add(profile([[-0.08, -0.012], [0.13, -0.012], [0.135, 0.05], [0.11, 0.064], [-0.05, 0.062], [-0.09, 0.03]], 0.044, 0.006), m.steel);
  add(tube(0.0135, 0.58, -0.41, 0.043), m.steel);
  add(tube(0.0125, 0.48, -0.36, 0.012), m.worn);
  box(0.03, 0.046, 0.016, 0, 0.028, -0.6, m.steel);
  box(0.006, 0.01, 0.006, 0, 0.061, -0.69, m.trim);
  add(tube(0.026, 0.17, -0.34, 0.012, 14), m.wood, slide);
  for (let i = 0; i < 7; i++) add(new THREE.TorusGeometry(0.026, 0.0025, 6, 16).translate(0, 0.012, -0.275 - i * 0.021), m.dark, slide);
  add(profile([[-0.07, 0.045], [-0.12, 0.03], [-0.36, 0.0], [-0.365, -0.12], [-0.31, -0.11], [-0.13, -0.03], [-0.07, -0.014]], 0.038, 0.009), m.wood);
  box(0.042, 0.125, 0.014, 0, -0.06, 0.367, m.dark);
  add(new THREE.TorusGeometry(0.026, 0.004, 6, 16).rotateY(Math.PI / 2).translate(0, -0.03, 0.02), m.steel);
  box(0.002, 0.024, 0.07, 0.0225, 0.03, -0.03, m.dark);
  if (upgraded) box(0.046, 0.006, 0.17, 0, 0.012, -0.03, m.trim);
  return { group, muzzle: new THREE.Vector3(0, 0.043, -0.71), sight: 0.071, mag, slide, support: new THREE.Vector3(0, -0.02, -0.34) };
}
