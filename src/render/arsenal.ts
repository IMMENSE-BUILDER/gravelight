import * as THREE from "three";
import type { Tier, WeaponId } from "../sim/balance";
import type { GunModel, GunSpec } from "./guns";
import { finish, TIER_GLOW } from "./kit";

export type ArsenalId = Exclude<WeaponId, "warden" | "harrier" | "breaker">;

const mats = (tier: Tier) => ({
  steel: finish("blued", tier), worn: finish("steel", tier), wood: finish("walnut", tier), dark: finish("black", tier),
  trim: tier ? new THREE.MeshStandardMaterial({ color: new THREE.Color(TIER_GLOW[tier]).multiplyScalar(0.3), emissive: TIER_GLOW[tier], emissiveIntensity: 1.1 }) : finish("brass", tier),
});

/** Side profile in (forward, up) metres, extruded to `w` wide with a small bevel. */
function profile(pts: [number, number][], w: number, bevel = 0.004): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([f, u]) => new THREE.Vector2(f, u)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
  return g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(Math.PI / 2);
}
const tube = (r: number, l: number, z: number, y: number, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(0, y, z);

function build(id: ArsenalId, tier: Tier, { group, mag, slide }: GunModel): void {
  const m = mats(tier);
  const add = (g: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D = group) => { const o = new THREE.Mesh(g, mat); to.add(o); return o; };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, to?: THREE.Object3D) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, to);
  const ring = (r: number, t: number, y: number, z: number, mat: THREE.Material, to?: THREE.Object3D) => add(new THREE.TorusGeometry(r, t, 8, 22).translate(0, y, z), mat, to);
  const guard = (y: number, z: number) => add(new THREE.TorusGeometry(0.025, 0.004, 6, 16).rotateY(Math.PI / 2).translate(0, y, z), m.steel);

  if (id === "longwatch") {
    // Full-length stock under a slim barrel, with a brass spotting scope.
    add(profile([[0.42, 0.0], [0.42, 0.022], [0.1, 0.034], [-0.08, 0.034], [-0.14, 0.012], [-0.38, -0.004], [-0.385, -0.12], [-0.33, -0.112], [-0.15, -0.04], [-0.07, -0.022], [0.12, -0.02]], 0.036, 0.008), m.wood);
    add(profile([[-0.08, 0.026], [0.12, 0.026], [0.125, 0.05], [-0.075, 0.054]], 0.03), m.steel);
    add(tube(0.0115, 0.66, -0.44, 0.04), m.steel);
    add(tube(0.017, 0.07, -0.775, 0.04, 10), m.worn);
    for (const z of [-0.2, -0.38]) ring(0.021, 0.005, 0.028, z, m.trim);
    const lens = new THREE.MeshStandardMaterial({ color: 0x5a6b6d, transparent: true, opacity: 0.12, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false });
    const shell = m.dark.clone();
    shell.side = THREE.DoubleSide;
    add(new THREE.CylinderGeometry(0.0195, 0.0195, 0.22, 26, 1, true).rotateX(Math.PI / 2).translate(0, 0.092, -0.03), shell);
    add(new THREE.CylinderGeometry(0.0195, 0.027, 0.07, 26, 1, true).rotateX(-Math.PI / 2).translate(0, 0.092, -0.175), shell);
    for (const [z, r] of [[0.08, 0.0205], [-0.21, 0.0275]]) ring(r, 0.0028, 0.092, z, m.trim);
    for (const z of [0.02, -0.09]) box(0.014, 0.024, 0.02, 0, 0.063, z, m.worn);
    add(new THREE.CircleGeometry(0.019, 24).translate(0, 0.092, -0.1), lens);
    const hair = new THREE.MeshBasicMaterial({ color: tier ? TIER_GLOW[tier] : 0xff7a4a });
    box(0.0006, 0.014, 0.0004, 0, 0.0845, -0.1, hair);
    for (const s of [-1, 1]) box(0.012, 0.0006, 0.0004, s * 0.011, 0.092, -0.1, hair);
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 10).rotateZ(Math.PI / 2).translate(0.042, 0.044, 0.05), m.worn, slide);
    add(new THREE.SphereGeometry(0.0115, 12, 10).translate(0.075, 0.042, 0.05), m.trim, slide);
    add(tube(0.012, 0.1, 0.035, 0.044), m.worn, slide);
    box(0.024, 0.06, 0.07, 0, -0.04, -0.03, m.steel, mag);
    guard(-0.036, 0.055);
    return;
  }
  if (id === "halyard") {
    add(profile([[-0.12, 0.0], [0.15, 0.0], [0.155, 0.056], [-0.11, 0.06]], 0.04), m.steel);
    add(profile([[0.15, -0.004], [0.38, 0.004], [0.38, 0.05], [0.15, 0.056]], 0.046, 0.009), m.wood);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) box(0.004, 0.026, 0.02, s * 0.0235, 0.03, -0.19 - i * 0.038, m.dark);
    add(tube(0.0105, 0.16, -0.45, 0.032), m.worn);
    for (let i = 0; i < 3; i++) ring(0.0125, 0.003, 0.032, -0.5 - i * 0.012, m.dark);
    add(profile([[0.1, 0.062], [0.08, 0.1], [-0.05, 0.1], [-0.07, 0.062], [-0.055, 0.062], [-0.04, 0.09], [0.07, 0.09], [0.085, 0.062]], 0.014, 0.003), m.steel);
    ring(0.0085, 0.0024, 0.114, 0.045, m.dark);
    box(0.004, 0.056, 0.007, 0, 0.082, -0.365, m.trim);
    add(profile([[-0.11, 0.05], [-0.15, 0.04], [-0.36, 0.02], [-0.365, -0.1], [-0.33, -0.1], [-0.16, -0.012], [-0.11, 0.002]], 0.034, 0.008), m.wood);
    add(profile([[-0.045, 0.004], [-0.085, 0.006], [-0.125, -0.09], [-0.08, -0.1]], 0.032, 0.008), m.wood);
    add(profile([[0.03, 0.0], [0.045, -0.08], [0.075, -0.15], [0.122, -0.135], [0.095, -0.07], [0.088, 0.0]], 0.026), m.worn, mag);
    box(0.016, 0.012, 0.024, 0.026, 0.044, -0.01, m.worn, slide);
    if (tier) box(0.043, 0.005, 0.22, 0, 0.012, -0.02, m.trim);
    guard(-0.012, 0.022);
    return;
  }
  if (id === "capstan") {
    add(profile([[-0.12, -0.01], [0.17, -0.01], [0.18, 0.05], [0.12, 0.068], [-0.11, 0.068]], 0.058, 0.006), m.steel);
    add(tube(0.018, 0.42, -0.38, 0.036, 18), m.steel);
    for (let i = 0; i < 9; i++) add(new THREE.CylinderGeometry(0.03, 0.03, 0.005, 18).rotateX(Math.PI / 2).translate(0, 0.036, -0.2 - i * 0.019), i % 3 ? m.dark : m.worn);
    add(new THREE.CylinderGeometry(0.02, 0.031, 0.06, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0.036, -0.6), m.worn);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.0055, 0.0045, 0.17, 8).rotateX(1.15).translate(s * 0.024, -0.012, -0.44), m.dark);
    // Drum with a capstan head: spokes and a brass hub.
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.062, 28).rotateZ(Math.PI / 2).translate(0, -0.082, -0.05), m.steel, mag);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.008, 16).rotateZ(Math.PI / 2).translate(s * 0.034, -0.082, -0.05), m.trim, mag);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(new THREE.BoxGeometry(0.005, 0.05, 0.009).translate(0, 0.042, 0).rotateX(a).translate(s * 0.033, -0.082, -0.05), m.worn, mag); }
    }
    add(profile([[0.03, 0.06], [0.03, 0.084], [0.14, 0.09], [0.145, 0.08], [0.045, 0.074], [0.045, 0.06]], 0.02, 0.005), m.wood);
    add(profile([[-0.11, 0.054], [-0.16, 0.046], [-0.33, 0.03], [-0.335, -0.1], [-0.29, -0.1], [-0.17, -0.01], [-0.11, -0.004]], 0.046, 0.01), m.wood);
    add(profile([[-0.05, -0.006], [-0.095, -0.004], [-0.125, -0.1], [-0.08, -0.108]], 0.034, 0.008), m.wood);
    box(0.02, 0.014, 0.05, 0.038, 0.04, 0.0, m.worn, slide);
    box(0.005, 0.05, 0.008, 0, 0.088, -0.52, m.trim);
    for (const x of [-0.011, 0.011]) box(0.006, 0.036, 0.01, x, 0.096, 0.075, m.dark);
    if (tier) for (const s of [-1, 1]) box(0.003, 0.006, 0.24, s * 0.0305, 0.03, -0.03, m.trim);
    guard(-0.022, 0.02);
    return;
  }
  if (id === "petrel") {
    // A break-open flare gun grown to shoulder size, with spare shells along the stock.
    const bore = m.dark.clone();
    bore.side = THREE.DoubleSide;
    add(new THREE.CylinderGeometry(0.034, 0.034, 0.36, 26, 1, true).rotateX(Math.PI / 2).translate(0, 0.03, -0.27), bore, slide);
    add(tube(0.037, 0.3, -0.255, 0.03, 26), m.steel, slide);
    for (const z of [-0.12, -0.28, -0.42]) ring(0.037, 0.006, 0.03, z, z === -0.42 ? m.trim : m.worn, slide);
    add(profile([[-0.06, -0.02], [0.1, -0.02], [0.105, 0.05], [0.06, 0.066], [-0.05, 0.05]], 0.05, 0.007), m.steel);
    add(profile([[0.12, -0.012], [0.36, -0.012], [0.35, -0.036], [0.12, -0.044]], 0.04, 0.01), m.wood, slide);
    add(profile([[-0.05, 0.036], [-0.1, 0.02], [-0.3, 0.0], [-0.305, -0.12], [-0.26, -0.115], [-0.11, -0.04], [-0.05, -0.022]], 0.042, 0.01), m.wood);
    for (let i = 0; i < 3; i++) {
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 14).translate(0.032, -0.018 - i * 0.012, 0.15 + i * 0.038), m.trim);
      add(new THREE.CylinderGeometry(0.0155, 0.0155, 0.014, 14).translate(0.032, -0.044 - i * 0.012, 0.15 + i * 0.038), m.worn);
    }
    for (const x of [-0.0105, 0.0105]) box(0.009, 0.03, 0.006, x, 0.079, 0.0, m.dark);
    box(0.005, 0.03, 0.006, 0, 0.079, -0.4, m.trim, slide);
    add(new THREE.CylinderGeometry(0.029, 0.029, 0.065, 20).rotateX(Math.PI / 2), finish("paint", tier), mag);
    add(new THREE.CylinderGeometry(0.031, 0.031, 0.016, 20).rotateX(Math.PI / 2).translate(0, 0, 0.036), finish("brass", tier), mag);
    mag.visible = false;
    guard(-0.042, 0.01);
    return;
  }
  // Stormglass: a lightning rod in a glass bulb, held in a brass cradle.
  const brass = finish("brass", tier);
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(tier ? TIER_GLOW[tier] : 0x7fb4ff).multiplyScalar(2.2) });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false });
  add(profile([[-0.1, -0.012], [0.12, -0.012], [0.13, 0.02], [-0.09, 0.05]], 0.046, 0.007), m.steel);
  add(new THREE.CapsuleGeometry(0.036, 0.16, 8, 20).rotateX(Math.PI / 2).translate(0, 0.05, -0.2), glass);
  const bolt: THREE.Vector3[] = [];
  for (let i = 0; i <= 7; i++) bolt.push(new THREE.Vector3(i % 2 ? 0.011 : -0.009, 0.05 + Math.sin(i * 2.1) * 0.01, -0.09 - i * 0.03));
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bolt, false, "catmullrom", 0.1), 40, 0.0032, 6), glow);
  for (const z of [-0.09, -0.16, -0.24, -0.31]) ring(0.039, 0.0045, 0.05, z, brass);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    add(new THREE.CylinderGeometry(0.0028, 0.0055, 0.13, 8).rotateX(-Math.PI / 2 + 0.16).translate(0, 0.03, 0).rotateZ(a).translate(0, 0.05, -0.38), brass);
  }
  add(new THREE.SphereGeometry(0.0085, 12, 10).translate(0, 0.05, -0.36), glow);
  add(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 18).translate(0, -0.05, -0.05), glass, mag);
  add(new THREE.CylinderGeometry(0.007, 0.007, 0.06, 8).translate(0, -0.05, -0.05), glow, mag);
  for (const y of [-0.014, -0.086]) add(new THREE.CylinderGeometry(0.025, 0.025, 0.01, 18).translate(0, y, -0.05), brass, mag);
  add(profile([[-0.09, 0.046], [-0.14, 0.03], [-0.32, 0.0], [-0.325, -0.1], [-0.28, -0.1], [-0.14, -0.012], [-0.09, -0.01]], 0.036, 0.009), m.wood);
  add(profile([[-0.03, -0.01], [-0.07, -0.008], [-0.105, -0.1], [-0.06, -0.106]], 0.032, 0.008), m.wood);
  for (const x of [-0.011, 0.011]) box(0.005, 0.05, 0.008, x, 0.083, 0.05, brass);
  box(0.005, 0.02, 0.006, 0, 0.098, -0.31, m.trim);
  guard(-0.024, 0.0);
}

const spec = (id: ArsenalId, s: Omit<GunSpec, "build" | "hold">): GunSpec => ({ ...s, hold: "fore", build: (k, m) => build(id, k.tier, m) });
export const ARSENAL: Record<ArsenalId, GunSpec> = {
  longwatch: spec("longwatch", {
    muzzle: [0, 0.04, -0.82], sight: 0.092, eject: [0.026, 0.046, 0.0], hip: [0.12, -0.15, -0.34], aimZ: -0.36,
    grip: [0, -0.03, 0.105], lean: 0.8, support: [0, 0.008, -0.33], mag: [0.004, -0.07, 0.005], action: "hand", travel: 0.085,
  }),
  halyard: spec("halyard", {
    muzzle: [0, 0.032, -0.54], sight: 0.112, eject: [0.026, 0.044, -0.01], hip: [0.118, -0.145, -0.29], aimZ: -0.26,
    grip: [0, -0.05, 0.084], lean: 0.4, support: [0, 0.026, -0.27], action: "bolt", travel: 0.034,
  }),
  capstan: spec("capstan", {
    muzzle: [0, 0.036, -0.63], sight: 0.112, eject: [0.038, 0.04, 0.0], hip: [0.132, -0.162, -0.28], aimZ: -0.28,
    grip: [0, -0.054, 0.09], lean: 0.35, support: [0, 0.03, -0.24], action: "bolt", travel: 0.034,
  }),
  petrel: spec("petrel", {
    muzzle: [0, 0.03, -0.46], sight: 0.094, eject: null, hip: [0.128, -0.145, -0.29], aimZ: -0.28,
    grip: [0, -0.02, 0.085], lean: 0.8, support: [0, -0.012, -0.24], action: "bolt", travel: 0.02,
    breech: { hinge: [0, -0.02, -0.17], tilt: 0.6, load: [0, 0.066, -0.13] },
  }),
  stormglass: spec("stormglass", {
    muzzle: [0, 0.05, -0.44], sight: 0.106, eject: null, hip: [0.123, -0.145, -0.3], aimZ: -0.28,
    grip: [0, -0.054, 0.07], lean: 0.35, support: [0, 0.02, -0.2], mag: [0.004, -0.062, -0.012], action: "bolt", travel: 0.034,
  }),
};
