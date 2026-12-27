import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { ANGLE, BOSS, HATCH, PIPE, SCUTTLE, SWELL, ZOMBIE, type FoeKind } from "../sim/balance";
import type { Zombie } from "../sim/sim";
import type { Baker } from "./bake";
import type { Surface } from "./textures";

type Special = Exclude<FoeKind, "crew">;
type V3 = [number, number, number];

/** Collects coloured shapes into one mesh so each limb costs one draw call. */
class Clay {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];

  add(g: THREE.BufferGeometry, color: number, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale));
    const s = (g.index ? g.toNonIndexed() : g).applyMatrix4(m), c = new THREE.Color(color), n = s.attributes.position.count;
    this.pos.push(...s.attributes.position.array); this.nor.push(...s.attributes.normal.array); this.uv.push(...s.attributes.uv.array);
    const y0 = s.attributes.position;
    for (let i = 0; i < n; i++) {
      // Uneven grime keeps large shapes from looking like plastic.
      const x = y0.getX(i), y = y0.getY(i), z = y0.getZ(i), k = 0.86 + 0.24 * Math.sin(x * 23 + y * 17) * Math.sin(y * 19 - z * 21);
      this.col.push(c.r * k, c.g * k, c.b * k);
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    return mergeVertices(g, 1e-4);
  }
}

const lathe = (pts: [number, number][], squash = 1, seg = 18) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(1, 1, squash);
function gnarl(g: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + amount * (Math.sin(x * 29 + seed) * Math.sin(y * 25 + seed * 2) * Math.sin(z * 27 + seed * 3) + 0.4 * Math.sin(x * 61 + y * 53 + z * 57));
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Skull with sunken sockets and an open jaw. `jaw` drops the mouth. */
function skull(c: Clay, skin: number, r: number, jaw: number, at: V3 = [0, 0, 0]): void {
  const g = new THREE.SphereGeometry(r, 26, 20), p = g.attributes.position, k = 1 / r;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 0.84, y = p.getY(i) * 1.16, z = p.getZ(i);
    const u = x * k, v = y * k, front = Math.max(0, z * k);
    const eye = Math.exp(-(((Math.abs(u) - 0.36) / 0.2) ** 2) - ((v - 0.16) / 0.2) ** 2) * front;
    const mouth = Math.exp(-((u / 0.36) ** 2) - ((v + 0.62) / (0.18 + jaw)) ** 2) * front;
    const nose = Math.exp(-((u / 0.13) ** 2) - ((v + 0.1) / 0.2) ** 2) * front;
    z += (-eye * 0.3 - mouth * 0.42 + nose * 0.14) * r;
    if (v < -0.4) { x *= 0.86; y *= 1.1 + jaw * 0.6; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  c.add(g, skin, at);
}

function hand(c: Clay, skin: number, at: V3, size: number, claw = 1): void {
  c.add(new THREE.BoxGeometry(0.05, 0.1, 0.09), skin, [at[0], at[1] - 0.04 * size, at[2]], [0, 0, 0], [size, size, size]);
  for (let i = 0; i < 4; i++)
    c.add(new THREE.CapsuleGeometry(0.011, 0.075 * claw, 3, 6), skin, [at[0], at[1] - (0.13 + 0.02 * claw) * size, at[2] + (-0.034 + i * 0.023) * size], [0.18 * (i - 1.5), 0, 0.22], [size, size, size]);
}

interface Sizes { hip: number; torso: number; shoulder: number; armU: number; armL: number; legU: number; legL: number; wide: number; scale: number }
interface Joints {
  body: THREE.Group; hips: THREE.Group; chest: THREE.Group; head: THREE.Group;
  armL: THREE.Group; foreL: THREE.Group; armR: THREE.Group; foreR: THREE.Group;
  legL: THREE.Group; shinL: THREE.Group; legR: THREE.Group; shinR: THREE.Group;
}
interface Pose { y: number; pitch: number; lean: number; twist: number; neck: number; roll: number; sl: number; sr: number; ol: number; or: number; el: number; er: number; hl: number; hr: number; kl: number; kr: number; extra: number }
const REST: Pose = { y: 0, pitch: 0, lean: 0.14, twist: 0, neck: 0, roll: 0, sl: 0.2, sr: 0.2, ol: 0.14, or: 0.14, el: 0.4, er: 0.4, hl: 0, hr: 0, kl: 0.1, kr: 0.1, extra: 0 };
const POSE_KEYS = Object.keys(REST) as (keyof Pose)[];

interface Foe {
  kind: Special; root: THREE.Group; j: Joints; size: Sizes; pose: Pose; phase: number; px: number; pz: number; seen: boolean; probe: number;
  bake: THREE.Vector3; glow: THREE.MeshBasicMaterial[]; extra: THREE.Object3D | null; halo: THREE.Sprite | null;
}

const SIZES: Record<Special, Sizes> = {
  scuttler: { hip: 0.5, torso: 0.5, shoulder: 0.2, armU: 0.36, armL: 0.38, legU: 0.4, legL: 0.42, wide: 0.12, scale: 1 },
  swell: { hip: 0.76, torso: 0.78, shoulder: 0.4, armU: 0.27, armL: 0.26, legU: 0.36, legL: 0.38, wide: 0.17, scale: 1 },
  hatchman: { hip: 0.86, torso: 0.62, shoulder: 0.29, armU: 0.32, armL: 0.3, legU: 0.42, legL: 0.43, wide: 0.13, scale: 1 },
  angler: { hip: 1.02, torso: 0.64, shoulder: 0.2, armU: 0.42, armL: 0.46, legU: 0.5, legL: 0.52, wide: 0.09, scale: 1 },
  bosun: { hip: 0.9, torso: 0.58, shoulder: 0.23, armU: 0.3, armL: 0.29, legU: 0.44, legL: 0.45, wide: 0.1, scale: 1 },
  boss: { hip: 1.02, torso: 0.92, shoulder: 0.46, armU: 0.5, armL: 0.5, legU: 0.5, legL: 0.52, wide: 0.22, scale: 1 },
};
const EYES: Record<Special, number> = { scuttler: 0xff5a3a, swell: 0xc8ff4a, hatchman: 0xffd27a, angler: 0x5affd8, bosun: 0x8fb8ff, boss: 0xffb23a };
const SKIN = 0x5a6e60, PALE = 0x8f9f86, IRON = 0x54524c, RUST = 0x7a4a2c, BRASS = 0xa8803a;

const bakeShader = (value: THREE.Vector3): THREE.MeshStandardMaterial["onBeforeCompile"] => (s) => {
  s.uniforms.uBake = { value };
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uBake;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uBake * (0.72 + 0.36 * dot(normal, normalize(vec3(0.15, 0.9, 0.4))));");
};

/** Geometry for every joint of one kind, built once and shared. */
type Parts = Partial<Record<keyof Joints | "extra", THREE.BufferGeometry>>;

function limb(c: Clay, r0: number, r1: number, l: number, color: number, seed: number): Clay {
  return c.add(gnarl(lathe([[0.001, 0.05], [r0 * 0.9, 0.03], [r0, -l * 0.2], [r1, -l * 0.95], [0.001, -l]], 1, 12), 0.06, seed), color);
}

function partsFor(kind: Special): Parts {
  const s = SIZES[kind], out: Parts = {}, B = (f: (c: Clay) => void) => { const c = new Clay(); f(c); return c.build(); };
  const legs = (r: number, cloth: number, boot: number) => {
    out.legL = B((c) => { limb(c, r, r * 0.76, s.legU, cloth, 1); }); out.legR = B((c) => { limb(c, r, r * 0.76, s.legU, cloth, 2); });
    const shin = (seed: number) => B((c) => {
      limb(c, r * 0.76, r * 0.62, s.legL * 0.72, cloth, seed);
      c.add(lathe([[0.001, 0], [r * 0.84, 0], [r * 0.8, -s.legL * 0.42], [r * 0.9, -s.legL * 0.5], [0.001, -s.legL * 0.5]], 1.1, 12), boot, [0, -s.legL * 0.5, 0]);
      c.add(new THREE.CapsuleGeometry(r * 0.66, r * 0.95, 4, 10).rotateX(Math.PI / 2), boot, [0, -s.legL + r * 0.4, r * 0.55], [0, 0, 0], [1, 0.72, 1]);
    });
    out.shinL = shin(3); out.shinR = shin(4);
  };
  const arms = (r: number, sleeve: number, skin: number, size: number, claw = 1) => {
    out.armL = B((c) => { limb(c, r, r * 0.8, s.armU, sleeve, 5); }); out.armR = B((c) => { limb(c, r, r * 0.8, s.armU, sleeve, 6); });
    const fore = (seed: number) => B((c) => { limb(c, r * 0.8, r * 0.62, s.armL, skin, seed); hand(c, skin, [0, -s.armL, 0], size, claw); });
    out.foreL = fore(7); out.foreR = fore(8);
  };

  if (kind === "scuttler") {
    // Bent backwards on long limbs, ribs to the ceiling.
    out.chest = B((c) => {
      c.add(gnarl(lathe([[0.001, 0.52], [0.09, 0.5], [0.15, 0.42], [0.17, 0.28], [0.12, 0.1], [0.13, 0], [0.001, -0.03]], 0.7), 0.05, 3), 0x5d7166);
      for (let i = 0; i < 5; i++) c.add(new THREE.TorusGeometry(0.15 - Math.abs(i - 2) * 0.012, 0.011, 6, 16, Math.PI * 1.1).rotateX(Math.PI / 2), PALE, [0, 0.18 + i * 0.062, 0.012], [0, -0.16, 0], [1, 1, 0.78]);
      for (let i = 0; i < 6; i++) c.add(new THREE.ConeGeometry(0.02, 0.085, 6), PALE, [0, 0.06 + i * 0.085, -0.12], [-1.5, 0, 0]);
      for (let i = 0; i < 7; i++) c.add(new THREE.PlaneGeometry(0.03, 0.26), 0x24331f, [Math.sin(i * 2.1) * 0.13, 0.16 + (i % 3) * 0.1, 0.06], [2.4, i, 0]);
    });
    out.head = B((c) => { skull(c, 0x6c7f70, 0.125, 0.28, [0, 0.1, 0.02]); for (let i = 0; i < 7; i++) c.add(new THREE.ConeGeometry(0.007, 0.035, 5), 0xc9c6a8, [-0.045 + i * 0.015, 0.02, 0.1], [Math.PI, 0, 0]); });
    arms(0.05, 0x55685c, 0x64786a, 1.15, 1.7);
    out.legL = B((c) => { limb(c, 0.062, 0.046, s.legU, 0x2c3a3c, 1); }); out.legR = B((c) => { limb(c, 0.062, 0.046, s.legU, 0x2c3a3c, 2); });
    const shin = B((c) => { limb(c, 0.046, 0.034, s.legL, 0x5f7266, 3); hand(c, 0x5f7266, [0, -s.legL, 0], 1, 1.4); });
    out.shinL = shin; out.shinR = shin;
    return out;
  }
  if (kind === "swell") {
    out.chest = B((c) => {
      c.add(gnarl(lathe([[0.001, 0.84], [0.12, 0.82], [0.27, 0.74], [0.42, 0.56], [0.5, 0.34], [0.49, 0.14], [0.36, -0.06], [0.001, -0.14]], 0.92, 26), 0.035, 2), PALE);
      for (const x of [-1, 1]) c.add(new THREE.TorusGeometry(0.43, 0.035, 6, 24, 2.1).rotateY(Math.PI / 2), 0x4a3e2e, [x * 0.2, 0.36, 0], [0, 0, 0], [1, 1, 1.02]);
      c.add(lathe([[0.46, 0.02], [0.51, 0.06], [0.5, -0.04], [0.42, -0.12]], 0.93, 26), 0x3b4a4e, [0, 0.06, 0]);
      for (let i = 0; i < 14; i++) { const a = i * 2.4, y = 0.12 + ((i * 37) % 60) / 100, r = 0.5 - Math.abs(y - 0.3) * 0.28; c.add(new THREE.SphereGeometry(0.018 + (i % 4) * 0.007, 8, 6), 0x9fa06a, [Math.cos(a) * r, y, Math.sin(a) * r * 0.92]); }
    });
    out.extra = B((c) => { for (let i = 0; i < 9; i++) { const a = i * 0.77 - 1.6, y = 0.16 + ((i * 29) % 50) / 100, r = 0.485 - Math.abs(y - 0.3) * 0.26; c.add(new THREE.SphereGeometry(0.05 + (i % 3) * 0.018, 14, 10), 0xffffff, [Math.sin(a) * r, y, Math.cos(a) * r * 0.92], [0, 0, 0], [1, 1.1, 0.7]); } });
    out.head = B((c) => { skull(c, 0x95a58c, 0.115, 0.2, [0, 0.07, 0.03]); c.add(new THREE.TorusGeometry(0.1, 0.045, 8, 18).rotateX(Math.PI / 2), 0x8b9b82, [0, -0.02, 0]); });
    arms(0.085, 0x84947b, 0x8c9c83, 1.05); legs(0.125, 0x36454a, 0x1b2022);
    return out;
  }
  if (kind === "hatchman") {
    out.chest = B((c) => {
      c.add(gnarl(lathe([[0.001, 0.64], [0.1, 0.63], [0.22, 0.56], [0.27, 0.42], [0.24, 0.2], [0.2, 0], [0.001, -0.02]], 0.72, 20), 0.04, 1), 0x6b4e2a);
      for (const x of [-1, 1]) c.add(new THREE.SphereGeometry(0.13, 14, 10), 0x4d3c25, [x * 0.26, 0.5, 0], [0, 0, 0], [1, 0.8, 1]);
      c.add(lathe([[0.2, 0.04], [0.25, -0.14], [0.31, -0.42], [0.28, -0.4]], 0.8, 20), 0x5f4526);
      c.add(new THREE.TorusGeometry(0.21, 0.024, 6, 22).rotateX(Math.PI / 2), 0x2a231a, [0, 0.03, 0], [0, 0, 0], [1, 1, 0.78]);
      for (let i = 0; i < 5; i++) c.add(new THREE.TorusGeometry(0.026, 0.008, 5, 10), IRON, [-0.2 + i * 0.06, 0.52 - i * 0.06, 0.18], [0, i % 2 ? 1.4 : 0, 0.6]);
    });
    out.head = B((c) => {
      skull(c, SKIN, 0.115, 0.1, [0, 0.12, 0.02]);
      c.add(lathe([[0.001, 0.16], [0.085, 0.145], [0.13, 0.08], [0.137, 0.02], [0.15, -0.01], [0.13, 0]], 1.1), IRON, [0, 0.14, 0]);
      for (const x of [-1, 1]) c.add(new THREE.BoxGeometry(0.02, 0.13, 0.12), IRON, [x * 0.12, 0.1, 0.0]);
    });
    arms(0.088, 0x5a4327, 0x4c5b50, 1.15); legs(0.1, 0x2f3234, 0x17191a);
    // The hatch: a riveted oval deck door with a porthole and a locking wheel.
    out.extra = B((c) => {
      const plate = (w: number, h: number, r: number, t: number) => {
        const p = new THREE.Shape(), x = w / 2, y = h / 2;
        p.moveTo(-x + r, -y); p.lineTo(x - r, -y); p.quadraticCurveTo(x, -y, x, -y + r); p.lineTo(x, y - r); p.quadraticCurveTo(x, y, x - r, y);
        p.lineTo(-x + r, y); p.quadraticCurveTo(-x, y, -x, y - r); p.lineTo(-x, -y + r); p.quadraticCurveTo(-x, -y, -x + r, -y);
        const eye = new THREE.Path(); eye.absellipse(0, y * 0.52, 0.09, 0.09, 0, Math.PI * 2); p.holes.push(eye);
        return new THREE.ExtrudeGeometry(p, { depth: t, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 10 });
      };
      c.add(plate(0.88, 1.36, 0.24, 0.045), 0x6d6a62);
      c.add(plate(0.72, 1.18, 0.18, 0.02), RUST, [0, 0, 0.05]);
      c.add(new THREE.TorusGeometry(0.1, 0.022, 8, 24), BRASS, [0, 0.354, 0.075]);
      c.add(new THREE.TorusGeometry(0.15, 0.018, 8, 26), 0x8b3b26, [0, -0.17, 0.13]);
      for (let i = 0; i < 3; i++) c.add(new THREE.CylinderGeometry(0.012, 0.012, 0.29, 8), 0x8b3b26, [0, -0.17, 0.13], [0, 0, i * 1.047]);
      c.add(new THREE.CylinderGeometry(0.03, 0.04, 0.09, 12).rotateX(Math.PI / 2), IRON, [0, -0.17, 0.1]);
      for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; c.add(new THREE.SphereGeometry(0.018, 8, 6), 0x8a877d, [Math.sign(Math.cos(a)) * Math.min(0.395, Math.abs(Math.cos(a)) * 0.56), Math.sign(Math.sin(a)) * Math.min(0.63, Math.abs(Math.sin(a)) * 0.9), 0.06]); }
      for (const y of [-0.4, 0.05]) c.add(new THREE.BoxGeometry(0.08, 0.16, 0.05), IRON, [-0.45, y, 0.03]);
    });
    return out;
  }
  if (kind === "angler") {
    out.chest = B((c) => {
      c.add(gnarl(lathe([[0.001, 0.66], [0.07, 0.65], [0.14, 0.58], [0.19, 0.46], [0.16, 0.22], [0.12, 0.05], [0.14, -0.04], [0.001, -0.06]], 0.74, 18), 0.06, 4), 0x2f4a50);
      c.add(lathe([[0.13, 0.03], [0.17, -0.16], [0.2, -0.44], [0.17, -0.4]], 0.85), 0x28393f);
      for (let i = 0; i < 6; i++) c.add(new THREE.ConeGeometry(0.03, 0.2 - Math.abs(i - 2.5) * 0.03, 4), 0x4f7f7d, [0, 0.14 + i * 0.085, -0.17], [-2.1, 0, 0], [0.35, 1, 1]);
      // The rod: grown from the spine, arching over the head.
      const rod = new THREE.CatmullRomCurve3([[0, 0.46, -0.12], [0, 0.85, -0.3], [0, 1.2, -0.12], [0, 1.24, 0.28], [0, 1.02, 0.52]].map((p) => new THREE.Vector3(...(p as V3))));
      c.add(new THREE.TubeGeometry(rod, 26, 0.017, 7), 0x45635c);
    });
    out.extra = B((c) => { c.add(new THREE.SphereGeometry(0.085, 18, 14), 0xffffff, [0, 0.93, 0.53], [0, 0, 0], [1, 1.25, 1]); });
    out.head = B((c) => {
      skull(c, 0x4d6e68, 0.14, 0.42, [0, 0.09, 0.07]);
      for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2; c.add(new THREE.ConeGeometry(0.008, 0.075, 5), 0xd8d6b8, [Math.sin(a) * 0.075, 0.03, 0.09 + Math.cos(a) * 0.07], [Math.PI, 0, 0]); c.add(new THREE.ConeGeometry(0.008, 0.06, 5), 0xd8d6b8, [Math.sin(a) * 0.07, -0.085, 0.08 + Math.cos(a) * 0.06]); }
      for (const x of [-1, 1]) c.add(new THREE.ConeGeometry(0.05, 0.2, 5), 0x4f7f7d, [x * 0.14, 0.1, -0.03], [0, 0, x * -2], [0.3, 1, 1]);
    });
    arms(0.05, 0x2f4a50, 0x4a6b64, 1.3, 1.8); legs(0.07, 0x26353a, 0x3f5a54);
    return out;
  }
  if (kind === "bosun") {
    const NAVY = 0x232f47;
    out.chest = B((c) => {
      c.add(gnarl(lathe([[0.001, 0.6], [0.09, 0.59], [0.19, 0.53], [0.22, 0.4], [0.19, 0.18], [0.18, 0], [0.001, -0.02]], 0.7, 20), 0.025, 1), NAVY);
      c.add(lathe([[0.18, 0.04], [0.22, -0.12], [0.3, -0.5], [0.33, -0.62], [0.29, -0.58]], 0.86, 22), NAVY);
      for (const x of [-1, 1]) {
        for (let i = 0; i < 4; i++) c.add(new THREE.SphereGeometry(0.015, 8, 6), BRASS, [x * 0.06, 0.12 + i * 0.1, 0.145 - Math.abs(i - 2) * 0.006]);
        c.add(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 14), BRASS, [x * 0.2, 0.545, 0], [0, 0, x * -0.25]);
        for (let i = 0; i < 7; i++) c.add(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 5), BRASS, [x * (0.24 + Math.cos(i) * 0.03), 0.505, -0.05 + i * 0.016]);
      }
      c.add(new THREE.TorusGeometry(0.105, 0.028, 8, 20).rotateX(Math.PI / 2), 0x9a2f25, [0, 0.56, 0.01]);
    });
    out.head = B((c) => {
      skull(c, 0x7c8b86, 0.115, 0.05, [0, 0.12, 0.02]);
      c.add(lathe([[0.001, 0.13], [0.16, 0.125], [0.175, 0.1], [0.128, 0.05], [0.126, 0.0], [0.001, 0]], 1.05, 22), 0xb9bcb4, [0, 0.17, 0.005], [-0.08, 0, 0]);
      c.add(new THREE.CylinderGeometry(0.129, 0.129, 0.04, 22), 0x141a26, [0, 0.185, 0.005], [-0.08, 0, 0], [1, 1, 1.05]);
      c.add(new THREE.CylinderGeometry(0.1, 0.12, 0.012, 18, 1, false, -1.3, 2.6), 0x0e1116, [0, 0.17, 0.07], [0.22, 0, 0]);
      c.add(new THREE.SphereGeometry(0.02, 8, 6), BRASS, [0, 0.215, 0.14]);
      for (let i = 0; i < 6; i++) c.add(new THREE.PlaneGeometry(0.03, 0.15), 0x2e3f2c, [-0.06 + i * 0.024, -0.01, 0.09], [0.3, i * 0.3 - 0.7, 0]);
    });
    arms(0.068, NAVY, 0x6c7a74, 1);
    const fore = new Clay(); limb(fore, 0.056, 0.05, s.armL * 0.9, NAVY, 7); hand(fore, 0xcfcdc2, [0, -s.armL, 0], 1);
    // The call: a brass pipe held across the palm.
    fore.add(new THREE.CylinderGeometry(0.013, 0.018, 0.26, 10).rotateX(Math.PI / 2), BRASS, [0, -s.armL - 0.08, 0.06]).add(new THREE.SphereGeometry(0.034, 12, 10), BRASS, [0, -s.armL - 0.095, 0.18]);
    out.foreR = fore.build();
    legs(0.085, 0x1c2536, 0x101214);
    return out;
  }
  // The Harbourmaster: a diver's helmet, an oilskin coat and the anchor that drowned him.
  const COAT = 0x77725a;
  out.chest = B((c) => {
    c.add(gnarl(lathe([[0.001, 0.98], [0.2, 0.96], [0.4, 0.86], [0.5, 0.66], [0.44, 0.36], [0.36, 0.08], [0.34, 0], [0.001, -0.04]], 0.72, 26), 0.03, 1), COAT);
    c.add(gnarl(lathe([[0.34, 0.08], [0.4, -0.16], [0.5, -0.56], [0.53, -0.72], [0.47, -0.66]], 0.8, 26), 0.05, 5), COAT);
    c.add(lathe([[0.001, 0.24], [0.14, 0.22], [0.3, 0.12], [0.4, 0], [0.37, -0.03]], 0.86, 26), BRASS, [0, 0.78, 0]);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.add(new THREE.SphereGeometry(0.022, 8, 6), 0xc49a4c, [Math.cos(a) * 0.365, 0.8, Math.sin(a) * 0.315]); }
    for (const x of [-1, 1]) {
      c.add(gnarl(new THREE.SphereGeometry(0.24, 16, 12), 0.12, x), 0x4b4a3d, [x * 0.46, 0.76, 0], [0, 0, 0], [1, 0.84, 1]);
      for (let i = 0; i < 11; i++) { const a = i * 1.7; c.add(new THREE.ConeGeometry(0.032 + (i % 3) * 0.013, 0.06, 7, 1, true), 0xb3b09a, [x * (0.5 + Math.cos(a) * 0.14), 0.93 - (i % 4) * 0.035, Math.sin(a) * 0.17], [Math.sin(a) * 0.9, 0, -x * Math.cos(a) * 0.9 - x * 0.3]); }
    }
    for (let i = 0; i < 17; i++) { const t = i / 16; c.add(new THREE.TorusGeometry(0.04, 0.013, 6, 12), IRON, [0.4 - t * 0.74, 0.76 - t * 0.62, 0.32 + Math.sin(t * Math.PI) * 0.08], [0, i % 2 ? 1.5 : 0.1, 0.72]); }
    c.add(new THREE.TorusGeometry(0.125, 0.032, 8, 22), BRASS, [0, 0.4, 0.33], [-0.1, 0, 0]);
    for (let i = 0; i < 9; i++) c.add(new THREE.PlaneGeometry(0.06, 0.55), 0x27361f, [Math.sin(i * 1.9) * 0.44, 0.55, Math.cos(i * 1.9) * 0.34], [0, i * 1.9, 0.1]);
  });
  out.extra = B((c) => { c.add(new THREE.SphereGeometry(0.118, 18, 14), 0xffffff, [0, 0.4, 0.31], [0, 0, 0], [1, 1, 0.5]); });
  out.head = B((c) => {
    c.add(new THREE.SphereGeometry(0.235, 28, 22), BRASS, [0, 0.13, 0.03], [0, 0, 0], [1, 1.06, 1]);
    c.add(lathe([[0.18, 0.05], [0.235, 0], [0.23, -0.05], [0.17, -0.07]], 1, 24), 0x8a6a30, [0, -0.05, 0.02]);
    c.add(new THREE.TorusGeometry(0.115, 0.026, 8, 24), 0xc49a4c, [0, 0.14, 0.245]);
    for (const k of [-1, 0, 1]) c.add(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 6), 0x6a5226, [k * 0.055, 0.14, 0.262]);
    for (const x of [-1, 1]) { c.add(new THREE.TorusGeometry(0.075, 0.02, 8, 20), 0xc49a4c, [x * 0.22, 0.14, 0.06], [0, x * 1.45, 0]); c.add(new THREE.CylinderGeometry(0.03, 0.03, 0.09, 10), IRON, [x * 0.13, 0.33, -0.09], [-0.5, 0, x * -0.4]); }
    c.add(new THREE.TorusGeometry(0.16, 0.02, 6, 20, 3), 0x44413a, [0, 0.12, -0.2], [0, 1.57, 0.6]);
    for (let i = 0; i < 6; i++) c.add(new THREE.PlaneGeometry(0.04, 0.34), 0x2b3b22, [Math.sin(i * 1.3 + 2) * 0.2, 0.08, Math.cos(i * 1.3 + 2) * 0.2], [0, i * 1.3, 0]);
  });
  arms(0.145, COAT, 0x55664f, 2, 1.1);
  const fore = new Clay(); limb(fore, 0.12, 0.1, s.armL, COAT, 9); hand(fore, 0x55664f, [0, -s.armL, 0], 2);
  // Anchor held at the ring, flukes down.
  const y = -s.armL - 0.12;
  fore.add(new THREE.TorusGeometry(0.08, 0.02, 8, 18), IRON, [0, y, 0.02], [0, 1.57, 0]);
  fore.add(new THREE.CylinderGeometry(0.045, 0.06, 0.66, 12), 0x8a8474, [0, y - 0.36, 0.02]);
  fore.add(new THREE.CylinderGeometry(0.034, 0.034, 0.54, 10).rotateZ(Math.PI / 2), 0x8a8474, [0, y - 0.16, 0.02]);
  for (const x of [-1, 1]) fore.add(new THREE.SphereGeometry(0.042, 10, 8), RUST, [x * 0.27, y - 0.16, 0.02]);
  fore.add(new THREE.TorusGeometry(0.36, 0.062, 10, 26, Math.PI).rotateZ(Math.PI), 0xa05a34, [0, y - 0.36, 0.02]);
  for (const x of [-1, 1]) fore.add(new THREE.ConeGeometry(0.15, 0.32, 4), 0xa05a34, [x * 0.38, y - 0.3, 0.02], [0, 0, x * -0.28], [1, 1, 0.42]);
  out.foreR = fore.build();
  legs(0.175, 0x2b2c28, 0x1a1a18);
  return out;
}

const bell = (t: number, a: number, m: number, e: number) => (t < a || t > e ? 0 : t < m ? (t - a) / (m - a) : 1 - (t - m) / (e - m));
const ease = (k: number) => { const c = Math.max(0, Math.min(1, k)); return c * c * (3 - 2 * c); };

/** Draws the special foes. Ordinary crew stay in `Crew`. */
export class Foes {
  readonly group = new THREE.Group();
  private readonly parts = new Map<Special, Parts>();
  private readonly live = new Map<number, Foe>();
  private readonly spare: Foe[] = [];
  onStep: (x: number, z: number, heavy: boolean) => void = () => {};

  constructor(private readonly cloth: Surface, private readonly baker: Baker, private readonly dot: THREE.Texture) {
    // Build and show one of each up front so nothing stalls or compiles mid-fight.
    for (const k of Object.keys(SIZES) as Special[]) this.spare.push(this.make(k));
  }

  /** One of every kind, visible, for shader warm-up. */
  warm(on: boolean): void { for (const f of this.spare) f.root.visible = on; }

  private make(kind: Special): Foe {
    let p = this.parts.get(kind);
    if (!p) this.parts.set(kind, (p = partsFor(kind)));
    const s = SIZES[kind], bake = new THREE.Vector3(0.1, 0.12, 0.15);
    const mat = new THREE.MeshStandardMaterial({ map: this.cloth.map, normalMap: this.cloth.normalMap, roughness: kind === "swell" || kind === "angler" ? 0.36 : 0.52, metalness: kind === "boss" ? 0.12 : 0, vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = bakeShader(bake);
    mat.customProgramCacheKey = () => "foe";
    const root = new THREE.Group(), G = (parent: THREE.Object3D, part: keyof Joints, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const geo = p![part];
      if (geo) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; m.name = part; g.add(m); }
      parent.add(g);
      return g;
    };
    const body = G(root, "body"), hips = G(body, "hips", 0, s.hip, 0), chest = G(hips, "chest", 0, 0.03, 0), head = G(chest, "head", 0, s.torso, 0.02);
    const armY = s.torso * (kind === "scuttler" ? 0.8 : kind === "boss" ? 0.8 : 0.84);
    const armL = G(chest, "armL", s.shoulder, armY, 0), foreL = G(armL, "foreL", 0, -s.armU, 0), armR = G(chest, "armR", -s.shoulder, armY, 0), foreR = G(armR, "foreR", 0, -s.armU, 0);
    const legL = G(hips, "legL", s.wide, 0, 0), shinL = G(legL, "shinL", 0, -s.legU, 0), legR = G(hips, "legR", -s.wide, 0, 0), shinR = G(legR, "shinR", 0, -s.legU, 0);
    const glow: THREE.MeshBasicMaterial[] = [new THREE.MeshBasicMaterial({ color: EYES[kind] })];
    const eye = (x: number, y: number, z: number, r: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), glow[0]); m.position.set(x, y, z); head.add(m); };
    if (kind === "boss") eye(0, 0.14, 0.2, 0.085);
    else { const [y, z, w, r] = { scuttler: [0.12, 0.118, 0.042, 0.015], swell: [0.09, 0.118, 0.036, 0.012], hatchman: [0.138, 0.112, 0.038, 0.014], angler: [0.115, 0.185, 0.046, 0.017], bosun: [0.138, 0.112, 0.038, 0.014] }[kind]; for (const k of [-1, 1]) eye(k * w, y, z, r); }
    let extra: THREE.Object3D | null = null, halo: THREE.Sprite | null = null;
    if (p.extra) {
      if (kind === "hatchman") {
        extra = new THREE.Group();
        const m = new THREE.Mesh(p.extra, mat);
        m.castShadow = m.receiveShadow = true;
        extra.add(m);
        body.add(extra);
      } else {
        glow.push(new THREE.MeshBasicMaterial({ color: kind === "swell" ? 0x9ab83a : kind === "angler" ? 0x4affd0 : 0xff9a30 }));
        extra = new THREE.Mesh(p.extra, glow[1]);
        chest.add(extra);
      }
    }
    if (kind === "angler" || kind === "boss" || kind === "bosun") {
      halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: kind === "angler" ? 0x4affd0 : kind === "boss" ? 0xff9a30 : 0xffe08a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4 }));
      halo.position.set(0, kind === "angler" ? 0.93 : kind === "boss" ? 0.4 : 0.2, kind === "angler" ? 0.53 : kind === "boss" ? 0.45 : 0.25);
      (kind === "bosun" ? head : chest).add(halo);
    }
    this.group.add(root);
    root.visible = false;
    return { kind, root, j: { body, hips, chest, head, armL, foreL, armR, foreR, legL, shinL, legR, shinR }, size: s, pose: { ...REST }, phase: 0, px: 0, pz: 0, seen: true, probe: 0, bake, glow, extra, halo };
  }

  mark(zombies: readonly Zombie[]): void {
    for (const z of zombies) { const f = this.live.get(z.id); if (f) { f.px = z.x; f.pz = z.z; } }
  }

  private goal(z: Zombie, f: Foe): Pose {
    const p = { ...REST }, s = Math.sin(f.phase), c = Math.cos(f.phase), go = Math.min(1, z.moved / 1.1), kind = f.kind;
    const heavy = kind === "swell" || kind === "boss" ? 0.7 : 1, idle = Math.sin(z.t * 1.8 + z.look * 9);
    p.hl = s * 0.6 * go * heavy; p.hr = -s * 0.6 * go * heavy;
    p.kl = 0.12 + Math.max(0, c) * 0.9 * go; p.kr = 0.12 + Math.max(0, -c) * 0.9 * go;
    p.y = -Math.abs(s) * 0.05 * go; p.twist = s * 0.14 * go; p.roll = idle * 0.05 + (z.look - 0.5) * 0.2;
    p.sl += -s * 0.4 * go; p.sr += s * 0.4 * go;
    if (kind === "swell") { p.ol = p.or = 0.5; p.lean = -0.06; p.roll = s * 0.07 * go; p.sl = p.sr = 0.3; }
    if (kind === "hatchman") { p.lean = 0.3; p.sl = 1.15; p.el = 0.9; p.ol = -0.25; p.sr = 0.95; p.er = 1.1; p.or = -0.1; p.neck = 0.05; }
    if (kind === "angler") { p.lean = 0.34; p.neck = -0.1; p.sl = 0.7 - s * 0.3 * go; p.sr = 0.7 + s * 0.3 * go; p.el = p.er = 1.2; p.ol = p.or = 0.22; }
    if (kind === "bosun") { p.lean = 0.02; p.neck = 0.02; p.sr = 0.5; p.er = 1.2; }
    if (kind === "boss") { p.lean = 0.3; p.neck = -0.12; p.sl = 0.35 - s * 0.35 * go; p.sr = 0.1 + s * 0.16 * go; p.ol = 0.28; p.or = 0.42; p.er = 0.12; p.el = 0.6; p.y -= Math.abs(s) * 0.04 * go; }
    if (kind === "scuttler") {
      // Four-legged gait on the ground.
      p.lean = 1.42; p.y = -0.08 + Math.abs(s) * 0.05 * go; p.neck = -1.25;
      p.sl = 1.4 + s * 0.8 * go; p.sr = 1.4 - s * 0.8 * go; p.ol = p.or = 0.75; p.el = p.er = 0.55;
      p.hl = 0.95 - s * 0.7 * go; p.hr = 0.95 + s * 0.7 * go; p.kl = 1.75; p.kr = 1.75;
      p.twist = s * 0.12 * go;
    }
    const strike = () => {
      const up = bell(z.t, 0, 0.3, 0.55), down = bell(z.t, 0.35, 0.55, 1);
      p.sl = 1 + up * 1.4 - down * 0.4; p.sr = 1.1 + up - down * 0.2; p.lean += down * 0.35 - up * 0.2; p.el = p.er = 0.3 + up * 0.7;
    };
    if (z.state === "rise") {
      const k = ease(z.t / (kind === "boss" ? BOSS.rise : ZOMBIE.riseTime));
      p.y = -(kind === "scuttler" ? 0.9 : kind === "boss" ? 2.7 : 1.9) * (1 - k);
      if (kind !== "scuttler") { p.sl = 2.5 - k * 1.7; p.sr = kind === "boss" ? 2.9 - k * 2.6 : 2.4 - k * 1.6; }
    } else if (z.state === "window") {
      const k = bell(z.t, 0.1, 0.6, 1.1);
      if (kind === "scuttler") { p.lean = 0.5; p.y = 0.42; p.neck = -0.4; p.hl = p.hr = 0.4; p.kl = p.kr = 0.7; }
      p.sl = 1.2 + k * 0.7; p.sr = 1.5 - k * 0.5; p.el = 0.9 - k * 0.6; p.er = 0.5;
    } else if (z.state === "vault") {
      const m = Math.sin(Math.min(1, z.t / ZOMBIE.vaultTime) * Math.PI);
      if (kind !== "scuttler") { p.lean = 0.35 + m * 0.7; p.sl = p.sr = 1.4; p.hl = m * 1.4; p.hr = m * 0.7; p.kl = m * 1.8; p.kr = m * 1.5; }
      if (kind === "swell") p.y -= 0.1 * m;
    } else if (z.state === "attack") strike();
    else if (z.state === "act") this.act(z, p);
    else if (z.state === "dead") {
      const k = ease(z.t / (kind === "boss" ? 1.5 : 0.6));
      if (kind === "scuttler") { p.roll = 0; p.y = -0.3 * k; p.sl = p.sr = 2.2; p.ol = p.or = 1.4; p.hl = p.hr = 1.4; p.kl = p.kr = 0.4; p.lean = 1.5; }
      else { p.pitch = z.fallDir * k * 1.5; p.y = -0.05 * k; p.sl = 1.3 * k; p.sr = 0.5 * k; p.ol = p.or = 0.7 * k; p.lean = 0; p.neck = -0.3 * k; }
      p.y -= Math.max(0, z.t - 4.6) * 0.5;
    }
    if (z.stagger > 0 && z.state !== "dead") { p.lean -= 0.45; p.twist += z.look > 0.5 ? 0.5 : -0.5; p.neck -= 0.3; }
    if (z.stun > 0 && z.state !== "dead") { p.roll += Math.sin(z.stun * 90) * 0.2; p.neck += 0.4; p.sl += Math.sin(z.stun * 70) * 0.3; }
    return p;
  }

  private act(z: Zombie, p: Pose): void {
    switch (z.move) {
      case "coil": { const k = ease(z.t / (SCUTTLE.coil * 0.6)); p.y = -0.08 - k * 0.15; p.lean = 1.42 - k * 0.5; p.neck = -1.1 + k * 0.2; p.hl = p.hr = 1.5; p.kl = p.kr = 2.3; p.sl = p.sr = 1.7; p.roll = Math.sin(z.t * 60) * 0.06; break; }
      case "leap": p.lean = 1.15; p.y = 0.1; p.neck = -0.9; p.sl = p.sr = 2.5; p.ol = p.or = 0.3; p.hl = p.hr = -0.5; p.kl = p.kr = 0.4; break;
      case "rest": p.y = -0.14; p.roll = Math.sin(z.t * 14) * 0.1; break;
      case "fuse": { const k = z.t / SWELL.fuse; p.extra = k; p.lean = -0.25 * k; p.neck = -0.6 * k; p.ol = p.or = 0.5 + k * 1; p.sl = p.sr = 0.3; p.roll = Math.sin(z.t * (20 + k * 50)) * 0.05 * k; break; }
      case "bash": {
        const w = HATCH.wind, back = bell(z.t, 0, w * 0.75, w), hit = bell(z.t, w * 0.85, w + 0.08, w + 0.6);
        p.extra = back - hit * 1.2; p.lean = 0.3 - back * 0.45 + hit * 0.4; p.twist = back * 0.75 - hit * 0.5; p.sl = 1.15 + back * 0.5; p.hr = -0.35 * back; p.hl = 0.4 * hit; break;
      }
      case "open": { const k = bell(z.t, 0, 0.18, HATCH.open); p.extra = 2 * Math.min(1, k * 1.6); p.lean = 0.3 - k * 0.6; p.twist = -k * 0.7; p.sl = 1.2; p.ol = 1; p.neck = -0.3 * k; break; }
      case "aim": { const k = Math.min(1, z.t / ANGLE.wind), go = bell(z.t, ANGLE.wind * 0.92, ANGLE.wind + 0.08, ANGLE.wind + 0.4); p.extra = z.t < ANGLE.wind ? k : 0; p.lean = 0.34 - k * 0.4 + go * 0.75; p.neck = -0.45 * k + go * 0.6; p.sl = p.sr = 1.2 + k * 1.1 - go * 1.2; p.ol = p.or = 0.45; break; }
      case "whistle": { const k = ease(z.t / 0.35); p.extra = z.t / PIPE.wind; p.sr = 0.2 + k * 1.45; p.er = 1.2 + k * 0.95; p.or = -0.28 * k; p.lean = -0.1 * k; p.neck = -0.25 * k; p.sl = 0.2 + k * 0.5; p.ol = 0.14 + k * 0.7; p.y = Math.sin(z.t * 24) * 0.006; break; }
      case "slam": {
        const w = BOSS.slam.wind, up = ease(z.t / (w * 0.7)), down = ease((z.t - w * 0.86) / (w * 0.14)), back = ease((z.t - w - 0.35) / 0.5);
        p.sr = (0.1 + up * 1.85 - down * 1.15) * (1 - back) + 0.1 * back; p.er = 0.1 + up * 1.85 * (1 - down); p.or = 0.3; p.sl = (0.5 + up * 0.9 - down * 0.5) * (1 - back) + 0.35 * back;
        p.lean = 0.3 - up * 0.5 + down * (1 - back) * 0.9; p.neck = -0.1 - down * 0.2; p.hr = -0.3 * up; p.kl = 0.2 + down * 0.6 * (1 - back); break;
      }
      case "wind": { const k = ease(z.t / (BOSS.rush.wind * 0.6)); p.lean = 0.3 + k * 0.4; p.y = -0.12 * k; p.sr = -0.9 * k; p.er = 0.3; p.or = 0.5; p.sl = 0.9 * k; p.el = 1.4; p.neck = -0.45 * k; p.hl = 0.7 * k; p.kl = 0.9 * k; p.hr = -0.4 * k; p.roll = Math.sin(z.t * 34) * 0.03; p.extra = k * 0.6; break; }
      case "rush": p.lean = 0.85; p.neck = -0.6; p.sl = 1.2; p.el = 1.5; p.sr = -0.7; p.or = 0.6; break;
      case "dazed": { const w = Math.sin(z.t * 5); p.extra = 1; p.lean = 0.05 + w * 0.08; p.neck = 0.35; p.roll = w * 0.18; p.y = -0.16; p.kl = p.kr = 0.55; p.hl = p.hr = 0.3; p.sl = p.sr = 0.05; break; }
      case "hurl": { const k = Math.min(1, z.t / BOSS.hurl.wind), go = bell(z.t, BOSS.hurl.wind * 0.9, BOSS.hurl.wind + 0.1, BOSS.hurl.wind + 0.6); p.extra = 0.5 * k; p.sl = 0.4 + k * 2.2 - go * 1.6; p.ol = 0.5; p.el = 0.8; p.twist = k * 0.6 - go * 1.2; p.lean = 0.3 - k * 0.3 + go * 0.6; break; }
      case "call": { const k = ease(z.t / 0.5) * (1 - ease((z.t - BOSS.call.time + 0.4) / 0.4)); p.extra = k; p.lean = 0.3 - k * 0.65; p.neck = -0.7 * k; p.sl = 0.4 + k * 1.1; p.sr = 0.1 + k * 1.2; p.ol = p.or = 0.3 + k * 1; p.y = Math.sin(z.t * 40) * 0.012 * k; break; }
    }
  }

  update(dt: number, zombies: readonly Zombie[], alpha: number, fury: boolean): void {
    for (const f of this.live.values()) f.seen = false;
    for (const z of zombies) {
      if (z.kind === "crew") continue;
      let f = this.live.get(z.id);
      if (!f) {
        const i = this.spare.findIndex((s) => s.kind === z.kind);
        f = i >= 0 ? this.spare.splice(i, 1)[0] : this.make(z.kind);
        f.pose = this.goal(z, f);
        f.phase = z.look * 6; f.px = z.x; f.pz = z.z; f.probe = -1000;
        f.root.visible = true;
        this.live.set(z.id, f);
      }
      f.seen = true;
      this.draw(f, z, dt, alpha, fury);
    }
    for (const [id, f] of this.live) if (!f.seen) { f.root.visible = false; this.live.delete(id); this.spare.push(f); }
  }

  private draw(f: Foe, z: Zombie, dt: number, alpha: number, fury: boolean): void {
    const before = Math.sin(f.phase), kind = f.kind;
    f.phase += dt * Math.min(z.moved, 6) * (kind === "scuttler" ? 3.4 : kind === "boss" ? 1.9 : kind === "angler" ? 2.2 : 2.9);
    if (z.state !== "dead" && Math.sign(before) !== Math.sign(Math.sin(f.phase))) this.onStep(z.x, z.z, kind === "boss" || kind === "swell");
    const goal = this.goal(z, f), quick = z.state === "act" || z.state === "dead", k = 1 - Math.exp(-dt * (quick ? 26 : 13)), p = f.pose;
    for (const key of POSE_KEYS) p[key] += (goal[key] - p[key]) * k;
    if ((f.probe -= dt) <= 0) {
      const o = { r: 0, g: 0, b: 0 }, first = f.probe < -900;
      f.probe = 0.14;
      this.baker.sample(z.x, 1.2 + z.y, z.z, null, o);
      f.bake.lerp(new THREE.Vector3(o.r, o.g, o.b), first ? 1 : 0.55);
    }
    const { j } = f;
    f.root.position.set(f.px + (z.x - f.px) * alpha, z.y, f.pz + (z.z - f.pz) * alpha);
    f.root.rotation.set(0, z.yaw, 0);
    if (kind === "boss") f.root.scale.setScalar(1.1);
    j.body.position.y = p.y; j.body.rotation.x = p.pitch;
    j.chest.rotation.set(p.lean, p.twist, 0, "YXZ");
    j.head.rotation.set(p.neck - p.lean * 0.55, 0, p.roll, "YXZ");
    j.armL.rotation.set(-p.sl, 0, p.ol); j.armR.rotation.set(-p.sr, 0, -p.or);
    j.foreL.rotation.x = -p.el; j.foreR.rotation.x = -p.er;
    j.legL.rotation.set(-p.hl, 0, kind === "scuttler" ? 0.7 : 0.04); j.legR.rotation.set(-p.hr, 0, kind === "scuttler" ? -0.7 : -0.04);
    j.shinL.rotation.x = p.kl; j.shinR.rotation.x = p.kr;
    j.head.visible = !(z.headless && z.state === "dead");
    const lit = z.state === "dead" ? Math.max(0, 1 - z.t * 1.5) : 1, pulse = 0.5 + 0.5 * Math.sin(z.t * (6 + p.extra * 26));
    f.glow[0].color.set(fury ? 0xff4a20 : EYES[kind]).multiplyScalar((kind === "boss" ? 1.7 : 3.2) * lit);
    if (kind === "swell") {
      const s = 1 + p.extra * 0.3 + p.extra * pulse * 0.05;
      j.chest.scale.setScalar(z.state === "dead" ? Math.max(0.35, 1.25 - z.t * 3) : s);
      f.glow[1].color.setRGB(0.5, 0.62, 0.16).multiplyScalar(lit * (0.45 + p.extra * (1.3 + pulse * 2.2)));
      if (z.state === "dead") f.root.visible = z.t < 0.32;
    }
    if (kind === "angler") {
      f.glow[1].color.setRGB(0.25, 1, 0.8).multiplyScalar(lit * (0.8 + p.extra * 3));
      const h = f.halo!;
      h.scale.setScalar(0.55 + p.extra * 0.6 + pulse * p.extra * 0.12); h.material.opacity = lit * (0.16 + p.extra * 0.3);
    }
    if (kind === "bosun") { f.halo!.scale.setScalar(0.25 + p.extra * 0.5); f.halo!.material.opacity = z.move === "whistle" ? 0.12 + p.extra * 0.3 : 0; }
    if (kind === "boss") {
      f.glow[1].color.setRGB(1, 0.5, 0.14).multiplyScalar(lit * (0.7 + p.extra * (2.4 + pulse * 2)));
      f.halo!.scale.setScalar(0.6 + p.extra * 1.5); f.halo!.material.opacity = lit * (0.1 + p.extra * 0.32);
    }
    if (kind === "hatchman" && f.extra) {
      f.extra.visible = z.shield > 0;
      const swing = Math.min(1, Math.max(0, p.extra)), wide = Math.max(0, p.extra - 1), push = Math.max(0, -p.extra);
      f.extra.position.set(0.06 + swing * 0.4 + wide * 0.18, 1.06 + swing * 0.1 - wide * 0.1, 0.5 - swing * 0.2 + push * 0.42);
      f.extra.rotation.set(-0.1 + push * 0.12, swing * 1.0 + wide * 0.3, Math.sin(f.phase) * 0.03 * Math.min(1, z.moved) + wide * -0.5);
      if (z.state === "dead") { f.extra.position.y = Math.max(0.06, 1.06 - z.t * z.t * 5); f.extra.rotation.x = -Math.min(1.5, z.t * 3); }
    }
  }

  clear(): void { for (const [id, f] of this.live) { f.root.visible = false; this.live.delete(id); this.spare.push(f); } }
}
