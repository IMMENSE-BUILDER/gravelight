import * as THREE from "three";
import type { Tier, WeaponId } from "../sim/balance";
import { ARSENAL } from "./arsenal";
import { Kit } from "./kit";
import { sculpt, type Clay, type Stuff, type V3 } from "./sculpt";

export interface GunModel {
  group: THREE.Group;
  /** Moving parts: `slide` cycles on each shot, `mag` drops out during a reload. */
  mag: THREE.Group; slide: THREE.Group;
}

/** Everything the hands and effects need to know about one gun. */
export interface GunSpec {
  build(k: Kit, m: GunModel): void;
  muzzle: V3;
  /** Height of the sight line. */
  sight: number;
  /** Where spent cases leave, or null for none. */
  eject: V3 | null;
  hip: V3; aimZ: number;
  /** Grip centre and its backward lean in radians. */
  grip: V3; lean: number;
  /** Where the left hand holds, and how: `cup` round the right fist, `fore` under the barrel. */
  support: V3; hold: "cup" | "fore";
  /** Where the left hand takes the magazine. Unset uses the long-magazine default. */
  mag?: V3;
  /** A barrel that tips open to load: its hinge, how far it opens in radians, and where the shell goes in. The `mag` group is that shell. */
  breech?: { hinge: V3; tilt: number; load: V3 };
  /** `hand` is worked by the right hand after each shot, `pump` by the left. */
  action: "slide" | "bolt" | "pump" | "hand";
  /** Travel of the moving part in metres. */
  travel: number;
}

const W: Stuff = { color: [1, 1, 1], rough: 0.5 };
const wood = (clay: Omit<Clay, "stuff">[], cell = 0.0055) => sculpt(clay.map((c) => ({ ...c, stuff: W })), cell);

const warden: GunSpec = {
  muzzle: [0, 0.043, -0.2], sight: 0.0775, eject: [0.018, 0.055, -0.03],
  hip: [0.112, -0.118, -0.33], aimZ: -0.36, grip: [0, -0.05, 0.034], lean: 0.24, support: [0, -0.052, 0.024], hold: "cup", action: "slide", travel: 0.036,
  build(k, { group: g, slide: s, mag: m }) {
    // Slide with a cut-away top that shows the barrel.
    k.side("blued", s, [[-0.045, 0.026], [0.062, 0.026], [0.066, 0.044], [0.05, 0.064], [-0.04, 0.066], [-0.05, 0.05]], 0.031, 0.004);
    k.side("blued", s, [[0.13, 0.026], [0.176, 0.026], [0.179, 0.05], [0.17, 0.062], [0.134, 0.062], [0.128, 0.05]], 0.031, 0.004);
    for (const x of [-1, 1]) {
      k.box("blued", s, 0.0045, 0.018, 0.07, x * 0.0128, 0.035, -0.096);
      for (let i = 0; i < 7; i++) k.box("black", s, 0.0016, 0.026, 0.0032, x * 0.0156, 0.047, 0.036 - i * 0.0068, 0.2);
    }
    k.tube("steel", g, 0.044, -0.04, -0.188, 0.0098);
    k.turn("steel", g, 0.044, [[-0.184, 0.0098], [-0.186, 0.0125], [-0.2, 0.0125], [-0.202, 0.0105], [-0.2, 0.0062], [-0.19, 0.0055]]);
    k.ring("brass", s, 0.0135, 0.0022, 0, 0.044, -0.176);
    // Frame, dust cover, guard and trigger.
    k.side("steel", g, [[-0.046, 0.024], [0.158, 0.024], [0.154, 0.006], [0.062, 0.0], [0.05, -0.012], [0.0, -0.014], [-0.034, 0.0]], 0.026, 0.003);
    k.side("steel", g, [[-0.028, 0.012], [-0.058, 0.02], [-0.066, 0.012], [-0.04, -0.004]], 0.018, 0.004);
    k.ring("steel", g, 0.0235, 0.0034, 0, -0.012, -0.034, "side");
    k.side("brass", g, [[0.026, 0.0], [0.034, 0.0], [0.036, -0.016], [0.03, -0.026], [0.027, -0.014]], 0.006, 0.0015);
    k.box("brass", g, 0.004, 0.005, 0.03, -0.0148, 0.016, 0.0);
    // Swept walnut grips with brass medallions.
    k.clay("walnut", g, wood([
      { a: [0, 0.0, 0.012], b: [0, -0.095, 0.045], ra: 0.024, rb: 0.026, wide: 0.72 },
      { a: [0, 0.002, 0.026], b: [0, -0.095, 0.054], ra: 0.02, rb: 0.022, wide: 0.8, k: 0.01 },
      { a: [0, -0.1, 0.05], b: [0, -0.108, 0.05], ra: 0.03, rb: 0.024, wide: 0.72, k: 0.008 },
    ], 0.0042));
    k.screw(g, 0.0185, -0.028, 0.026, 0.0065);
    k.ring("brass", g, 0.009, 0.0018, 0, -0.128, 0.062, "side");
    // Sights: brass bead ahead, square notch behind.
    k.box("blued", s, 0.004, 0.013, 0.012, 0, 0.068, -0.162).add("brass", new THREE.SphereGeometry(0.0032, 10, 8).translate(0, 0.0755, -0.157), s);
    for (const x of [-0.0075, 0.0075]) k.box("blued", s, 0.007, 0.013, 0.01, x, 0.0712, 0.03);
    k.box("blued", s, 0.022, 0.006, 0.01, 0, 0.0665, 0.03);
    k.side("steel", s, [[-0.05, 0.052], [-0.068, 0.062], [-0.07, 0.054], [-0.05, 0.036]], 0.008, 0.002);
    k.box("steel", m, 0.019, 0.1, 0.03, 0, -0.05, 0.031, -0.28).box("brass", m, 0.024, 0.009, 0.044, 0, -0.112, 0.05, -0.1);
    k.add("brass", new THREE.CapsuleGeometry(0.0055, 0.016, 4, 8).rotateX(Math.PI / 2).translate(0, 0.002, 0.014), m);
  },
};

const harrier: GunSpec = {
  muzzle: [0, 0.036, -0.47], sight: 0.087, eject: [0.03, 0.045, -0.04],
  hip: [0.118, -0.142, -0.29], aimZ: -0.215, grip: [0, -0.052, 0.072], lean: 0.32, support: [0, 0.014, -0.265], hold: "fore", action: "bolt", travel: 0.05,
  build(k, { group: g, slide: s, mag: m }) {
    // Painted tube receiver over a pressed steel lower.
    k.turn("enamel", g, 0.036, [[0.1, 0], [0.1, 0.022], [0.096, 0.027], [-0.17, 0.027], [-0.176, 0.024]], 26);
    k.turn("brass", g, 0.036, [[0.118, 0], [0.12, 0.01], [0.117, 0.021], [0.112, 0.026], [0.1, 0.028], [0.094, 0.028]], 14);
    k.side("blued", g, [[-0.084, 0.02], [0.168, 0.02], [0.17, 0.004], [0.13, -0.012], [0.066, -0.012], [0.055, -0.004], [-0.07, -0.004]], 0.038, 0.004);
    k.box("blued", g, 0.009, 0.006, 0.24, 0, 0.0655, -0.04);
    for (let i = 0; i < 11; i++) k.box("black", g, 0.0095, 0.0022, 0.0045, 0, 0.069, 0.05 - i * 0.017);
    k.box("black", g, 0.004, 0.019, 0.062, 0.0265, 0.042, -0.04).tube("steel", s, 0.0415, -0.01, -0.07, 0.0085, 12, 0.0215);
    k.tube("steel", s, 0.036, 0.028, 0.022, 0.004, 8, 0.03).add("brass", new THREE.CapsuleGeometry(0.0062, 0.017, 4, 10).rotateZ(Math.PI / 2).translate(0.043, 0.036, 0.024), s);
    k.screw(g, 0.0195, 0.006, 0.04).screw(g, 0.0195, 0.006, -0.05).screw(g, 0.0195, 0.006, -0.14);
    // Vented shroud: rings and ribs with the barrel visible inside.
    k.tube("steel", g, 0.036, -0.16, -0.44, 0.0105);
    for (let i = 0; i < 6; i++) k.turn("blued", g, 0.036, [[-0.175 - i * 0.037, 0.0215], [-0.175 - i * 0.037, 0.0245], [-0.187 - i * 0.037, 0.0245], [-0.187 - i * 0.037, 0.0215]], 20);
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; k.add("blued", new THREE.BoxGeometry(0.0085, 0.0035, 0.205).translate(0, 0.0228, 0).rotateZ(a).translate(0, 0.036, -0.275), g); }
    k.turn("brass", g, 0.036, [[-0.376, 0.02], [-0.378, 0.0265], [-0.39, 0.0265], [-0.394, 0.021], [-0.396, 0.012]], 24);
    k.turn("blued", g, 0.036, [[-0.425, 0.0105], [-0.428, 0.0165], [-0.468, 0.0175], [-0.471, 0.0155], [-0.47, 0.009], [-0.45, 0.0075]], 16);
    for (let i = 0; i < 3; i++) k.ring("black", g, 0.0172, 0.0016, 0, 0.036, -0.436 - i * 0.01);
    // Tarred rope wound round the forward grip.
    k.clay("walnut", g, wood([{ a: [0, 0.008, -0.2], b: [0, 0.008, -0.34], ra: 0.026, rb: 0.024, wide: 0.92 }, { a: [0, 0.05, -0.15], b: [0, 0.05, -0.4], ra: 0.03, rb: 0.03, carve: true, k: 0.002 }], 0.006));
    for (let i = 0; i < 15; i++) k.add("rope", new THREE.TorusGeometry(0.0268, 0.0036, 6, 22, Math.PI * 1.02).rotateZ(Math.PI * 0.99).rotateX(0.07).translate(0, 0.012, -0.217 - i * 0.0072), g);
    // Stock and grip.
    k.clay("walnut", g, wood([
      { a: [0, 0.016, 0.1], b: [0, 0.002, 0.17], ra: 0.021, rb: 0.022, wide: 0.8 },
      { a: [0, 0.002, 0.17], b: [0, -0.022, 0.33], ra: 0.022, rb: 0.034, wide: 0.66, k: 0.012 },
      { a: [0, -0.03, 0.22], b: [0, -0.075, 0.335], ra: 0.016, rb: 0.034, wide: 0.66, k: 0.03 },
    ]));
    k.side("brass", g, [[-0.352, 0.018], [-0.364, 0.02], [-0.37, -0.108], [-0.358, -0.108]], 0.044, 0.004);
    k.clay("walnut", g, wood([{ a: [0, 0.0, 0.05], b: [0, -0.095, 0.085], ra: 0.021, rb: 0.022, wide: 0.78 }, { a: [0, -0.002, 0.064], b: [0, -0.095, 0.097], ra: 0.018, rb: 0.02, wide: 0.82, k: 0.01 }], 0.0045));
    k.screw(g, 0.017, -0.036, 0.068, 0.005);
    k.ring("blued", g, 0.026, 0.0036, 0, -0.016, 0.008, "side").side("brass", g, [[-0.012, -0.004], [-0.004, -0.004], [-0.002, -0.022], [-0.01, -0.032], [-0.012, -0.018]], 0.006, 0.0015);
    k.ring("steel", g, 0.011, 0.0022, -0.026, 0.01, 0.11, "side");
    // Ring sight with a hooded post.
    k.side("blued", g, [[-0.062, 0.062], [-0.034, 0.062], [-0.042, 0.078], [-0.054, 0.078]], 0.012, 0.002).ring("blued", g, 0.0095, 0.0022, 0, 0.087, 0.048);
    k.side("blued", g, [[0.352, 0.058], [0.386, 0.058], [0.376, 0.074], [0.362, 0.074]], 0.008, 0.002).ring("blued", g, 0.0125, 0.0018, 0, 0.087, -0.368).box("brass", g, 0.0022, 0.017, 0.003, 0, 0.078, -0.368);
    // Curved magazine with a witness slot of brass.
    const c: [number, number][] = [];
    for (let i = 0; i <= 7; i++) c.push([0.078 + i * i * 0.0009, 0.004 - i * 0.027]);
    for (let i = 7; i >= 0; i--) c.push([0.122 + i * i * 0.0009, 0.007 - i * 0.027]);
    k.side("steel", m, c, 0.024, 0.003);
    for (let i = 1; i < 7; i++) for (const x of [-1, 1]) k.box("black", m, 0.0014, 0.002, 0.034, x * 0.0122, 0.004 - i * 0.027, -0.1 - i * i * 0.0009, 0.12 + i * 0.03).add("brass", new THREE.SphereGeometry(0.0036, 8, 6).translate(x * 0.0112, -0.008 - i * 0.027, -0.1 - i * i * 0.0009), m);
    k.side("brass", m, [[0.115, -0.184], [0.176, -0.176], [0.174, -0.188], [0.115, -0.196]], 0.03, 0.003);
  },
};

const breaker: GunSpec = {
  muzzle: [0, 0.046, -0.72], sight: 0.0725, eject: [0.026, 0.036, -0.03],
  hip: [0.118, -0.136, -0.27], aimZ: -0.215, grip: [0, -0.036, 0.105], lean: 0.72, support: [0, 0.012, -0.32], hold: "fore", action: "pump", travel: 0.09,
  build(k, { group: g, slide: s }) {
    // Brass-bellied receiver with a steel top strap.
    k.side("brass", g, [[-0.075, -0.01], [0.128, -0.012], [0.132, 0.03], [-0.08, 0.034], [-0.085, 0.01]], 0.04, 0.005);
    k.side("blued", g, [[-0.085, 0.024], [0.134, 0.024], [0.137, 0.048], [0.118, 0.063], [-0.05, 0.062], [-0.088, 0.042]], 0.043, 0.006);
    k.box("black", g, 0.003, 0.02, 0.066, 0.0212, 0.037, -0.032).tube("steel", s, 0.037, -0.004, -0.058, 0.0085, 12, 0.0165);
    k.screw(g, 0.0208, 0.008, 0.052, 0.005).screw(g, 0.0208, 0.008, -0.1, 0.005).screw(g, 0.0208, 0.002, -0.01, 0.0038);
    for (const x of [-1, 1]) for (let i = 0; i < 3; i++) k.ring("black", g, 0.012 - i * 0.0035, 0.0006, x * 0.0202, 0.01, -0.05, "side");
    // Barrel, rib and the loading tube below it.
    k.turn("blued", g, 0.044, [[-0.12, 0.0165], [-0.2, 0.0155], [-0.69, 0.0135], [-0.695, 0.0165], [-0.717, 0.0165], [-0.72, 0.0145], [-0.718, 0.0108], [-0.69, 0.0098]], 24);
    k.box("blued", g, 0.007, 0.004, 0.55, 0, 0.0605, -0.41);
    for (let i = 0; i < 26; i++) k.box("black", g, 0.0074, 0.0014, 0.0035, 0, 0.0628, -0.16 - i * 0.02);
    k.tube("steel", g, 0.012, -0.12, -0.6, 0.0128);
    k.turn("brass", g, 0.012, [[-0.598, 0.0128], [-0.6, 0.0155], [-0.62, 0.0155], [-0.628, 0.011], [-0.63, 0]], 16);
    k.side("blued", g, [[0.55, 0.064], [0.568, 0.064], [0.568, -0.004], [0.55, -0.004]], 0.034, 0.005).screw(g, 0.0172, 0.028, -0.559, 0.004);
    k.add("brass", new THREE.SphereGeometry(0.0038, 10, 8).translate(0, 0.0695, -0.7), g).box("blued", g, 0.0035, 0.006, 0.01, 0, 0.0645, -0.7);
    for (const x of [-0.0095, 0.0095]) k.box("blued", g, 0.007, 0.011, 0.012, x, 0.067, 0.045);
    // Ribbed walnut pump.
    const ribs: [number, number][] = [[-0.245, 0.013], [-0.247, 0.024]];
    for (let i = 0; i < 9; i++) ribs.push([-0.256 - i * 0.016, 0.0285], [-0.265 - i * 0.016, 0.0285], [-0.267 - i * 0.016, 0.0255], [-0.27 - i * 0.016, 0.0255]);
    ribs.push([-0.405, 0.024], [-0.408, 0.013]);
    k.turn("walnut", s, 0.01, ribs, 24).turn("brass", s, 0.01, [[-0.243, 0.0135], [-0.243, 0.0255], [-0.251, 0.0255], [-0.251, 0.0135]], 24);
    for (const x of [-1, 1]) k.box("steel", s, 0.003, 0.008, 0.14, x * 0.0165, 0.02, -0.18);
    // Stock with a pistol wrist.
    k.clay("walnut", g, wood([
      { a: [0, 0.016, 0.07], b: [0, -0.01, 0.13], ra: 0.026, rb: 0.022, wide: 0.78 },
      { a: [0, -0.004, 0.13], b: [0, -0.02, 0.34], ra: 0.022, rb: 0.036, wide: 0.62, k: 0.02 },
      { a: [0, -0.034, 0.15], b: [0, -0.085, 0.345], ra: 0.019, rb: 0.034, wide: 0.66, k: 0.03 },
      { a: [0, -0.01, 0.09], b: [0, -0.055, 0.128], ra: 0.019, rb: 0.017, wide: 0.86, k: 0.02 },
    ]));
    k.side("black", g, [[-0.366, 0.016], [-0.384, 0.018], [-0.39, -0.118], [-0.372, -0.118]], 0.044, 0.006);
    k.ring("blued", g, 0.026, 0.0038, 0, -0.03, 0.024, "side").side("steel", g, [[-0.03, -0.012], [-0.021, -0.012], [-0.018, -0.032], [-0.027, -0.044], [-0.03, -0.028]], 0.006, 0.0015);
    // Three spare shells in a leather side loop.
    k.box("black", g, 0.006, 0.026, 0.09, -0.0245, 0.026, -0.03);
    for (let i = 0; i < 3; i++) k.add("paint", new THREE.CylinderGeometry(0.0095, 0.0095, 0.04, 14).translate(-0.034, 0.034, -0.002 - i * 0.027), g).add("brass", new THREE.CylinderGeometry(0.01, 0.0104, 0.013, 14).translate(-0.034, 0.009, -0.002 - i * 0.027), g);
  },
};

/** Every gun in the game. */
export const GUNS: Record<WeaponId, GunSpec> = { warden, harrier, breaker, ...ARSENAL };
export const gunSpec = (id: WeaponId): GunSpec => GUNS[id];

export function gunModel(id: WeaponId, tier: Tier): GunModel {
  const m: GunModel = { group: new THREE.Group(), mag: new THREE.Group(), slide: new THREE.Group() }, k = new Kit(tier);
  m.group.add(m.mag, m.slide);
  gunSpec(id).build(k, m);
  k.finish();
  return m;
}
