import * as THREE from "three";
import { attach, join, sculpt, type Clay, type Sculpt, type Stuff, type V3 } from "./sculpt";

/** Bone order. The rest pose stands on y = 0, faces +z and holds its arms out by `SPLAY`. */
export const BONE = { hips: 0, chest: 1, head: 2, armU: 3, armL: 5, hand: 7, legU: 9, legL: 11, foot: 13 } as const;
export const BONES = 15;
export const SPLAY = 0.62;
const DX = Math.sin(SPLAY), DY = -Math.cos(SPLAY);
export const JOINT = {
  hips: [0, 0.9, 0], chest: [0, 0.96, 0], head: [0, 1.46, -0.012], shoulder: [0.185, 1.385, -0.01],
  upper: 0.28, fore: 0.255, hip: [0.095, 0.88, 0], thigh: 0.4, shin: 0.4,
} as const;

const S = JOINT.shoulder, along = (l: number, out = 0, z = 0): V3 => [S[0] + DX * l - DY * out, S[1] + DY * l + DX * out, S[2] + z];
const side = (v: V3, s: number): V3 => [v[0] * s, v[1], v[2]];
const swap = (b: number) => (b < 3 ? b : b % 2 ? b + 1 : b - 1);

const SKIN: Stuff = { color: [0.62, 0.62, 0.6], rough: 0.4, tint: "skin" };
const SORE: Stuff = { color: [0.5, 0.3, 0.3], rough: 0.32, tint: "skin" };
const DARK: Stuff = { color: [0.018, 0.012, 0.012], rough: 0.5 };
const GORE: Stuff = { color: [0.13, 0.016, 0.014], rough: 0.22 };
const TOOTH: Stuff = { color: [0.42, 0.37, 0.24], rough: 0.4 };
const OIL: Stuff = { color: [0.9, 0.9, 0.9], rough: 0.36, tint: "coat", cloth: 1 };
const KNIT: Stuff = { color: [0.72, 0.72, 0.72], rough: 0.9, tint: "coat", cloth: 0.7 };
const CANVAS: Stuff = { color: [1, 0.96, 0.88], rough: 0.8, tint: "coat", cloth: 1.3 };
const TROUSER: Stuff = { color: [0.9, 0.9, 0.9], rough: 0.8, tint: "legs", cloth: 1 };
const BOOT: Stuff = { color: [0.022, 0.024, 0.026], rough: 0.34 };
const STRAP: Stuff = { color: [0.075, 0.042, 0.024], rough: 0.55 };
const BRASS: Stuff = { color: [0.42, 0.27, 0.09], rough: 0.34, metal: 0.8 };
const LEAD: Stuff = { color: [0.12, 0.13, 0.14], rough: 0.5, metal: 0.5 };
const ROPE: Stuff = { color: [0.3, 0.24, 0.14], rough: 0.95 };
const SHELL: Stuff = { color: [0.42, 0.42, 0.37], rough: 0.85 };
const KELP: Stuff = { color: [0.035, 0.05, 0.018], rough: 0.25 };
const EYE: Stuff = { color: [0.4, 0.45, 0.42], rough: 0.15 };

const limbs = (sleeve: Stuff, cuff: number, bulk: number, legs = TROUSER, shaft = 0.34): Clay[] => [-1, 1].flatMap((s) => {
  const i = s > 0 ? 0 : 1, bare = cuff < 0.52, j = JOINT.hip, x = j[0] * s;
  const arm: Clay[] = [
    { a: side(along(0), s), b: side(along(JOINT.upper), s), ra: 0.066 * bulk, rb: 0.05 * bulk, k: 0.04, stuff: sleeve, bone: BONE.armU + i },
    bare
      ? { a: side(along(JOINT.upper), s), b: side(along(0.52), s), ra: 0.043, rb: 0.028, k: 0.02, stuff: SKIN, bone: BONE.armL + i }
      : { a: side(along(JOINT.upper), s), b: side(along(0.515), s), ra: 0.05 * bulk, rb: 0.049 * bulk, k: 0.02, stuff: sleeve, bone: BONE.armL + i },
  ];
  if (bare) arm.push({ a: side(along(JOINT.upper - 0.05), s), b: side(along(cuff), s), ra: 0.056 * bulk, rb: 0.058 * bulk, k: 0.004, stuff: sleeve, bone: BONE.armL + i });
  return [
    ...arm,
    { a: [x, 0.88, 0], b: [x * 1.1, 0.48, 0.008], ra: 0.088, rb: 0.064, k: 0.03, stuff: legs, bone: BONE.legU + i },
    { a: [x * 1.1, 0.48, 0.008], b: [x * 1.15, 0.14, -0.012], ra: 0.064, rb: 0.05, k: 0.02, stuff: legs, bone: BONE.legL + i },
    { a: [x * 1.12, shaft, 0], b: [x * 1.15, 0.09, -0.014], ra: 0.072, rb: 0.056, k: 0.006, stuff: BOOT, bone: BONE.legL + i },
    { a: [x * 1.16, 0.052, -0.035], b: [x * 1.28, 0.046, 0.14], ra: 0.05, rb: 0.044, k: 0.03, stuff: BOOT, bone: BONE.foot + i },
  ] as Clay[];
});

const stump: Clay[] = [
  { a: [0, 1.4, -0.018], b: [0, 1.475, -0.016], ra: 0.056, rb: 0.05, k: 0.02, stuff: SKIN, bone: BONE.chest },
  { a: [0.008, 1.5, -0.016], b: [-0.01, 1.508, -0.01], ra: 0.036, rb: 0.03, k: 0.008, stuff: GORE, bone: BONE.chest },
];

const keeper = (): Clay[] => [
  ...stump,
  { a: [0, 1.29, -0.012], b: [0, 1.0, 0], ra: 0.158, rb: 0.146, flat: 0.68, wide: 1.06, stuff: OIL, bone: BONE.chest },
  { a: [-0.13, 1.355, -0.018], b: [0.13, 1.355, -0.018], ra: 0.078, rb: 0.078, k: 0.05, stuff: OIL, bone: BONE.chest },
  ...limbs(OIL, 0.56, 1.12),
  { a: [0, 1.0, 0], b: [0, 0.86, 0], ra: 0.15, rb: 0.16, flat: 0.72, k: 0.02, stuff: OIL, bone: BONE.hips },
  ...[-1, 1].map((s): Clay => ({ a: [s * 0.045, 0.93, 0], b: [s * 0.088, 0.5, -0.005], ra: 0.122, rb: 0.152, flat: 0.86, k: 0.03, stuff: OIL, bone: BONE.legU + (s > 0 ? 0 : 1), hem: s > 0 ? 0.53 : 0.57 })),
  { a: [0, 0.5, 0.2], b: [0, 0.9, 0.155], ra: 0.05, rb: 0.012, k: 0.01, stuff: DARK, carve: true },
  // Shoulder cape and turned-up collar.
  { a: [0, 1.38, -0.02], b: [0, 1.25, -0.012], ra: 0.125, rb: 0.186, flat: 0.72, wide: 1.2, k: 0.004, stuff: OIL, bone: BONE.chest, hem: 1.235 },
  { a: [0, 1.445, -0.028], b: [0, 1.46, -0.03], ra: 0.092, rb: 0.096, flat: 0.95, k: 0.012, stuff: OIL, bone: BONE.chest, band: 0.045 },
  { a: [0, 1.5, -0.005], b: [0, 1.42, 0.09], ra: 0.066, rb: 0.03, k: 0.008, stuff: DARK, carve: true },
  { a: [0, 1.0, 0], b: [0, 1.0, 0], ra: 0.161, rb: 0.161, flat: 0.74, k: 0.003, stuff: STRAP, bone: BONE.hips, band: 0.02 },
  { a: [-0.018, 1.0, 0.119], b: [0.018, 1.0, 0.119], ra: 0.018, rb: 0.018, flat: 0.6, k: 0.002, stuff: BRASS, bone: BONE.hips },
  ...[1.09, 1.18, 1.27].map((y): Clay => ({ a: [0.035, y, 0.104], b: [0.035, y, 0.104], ra: 0.012, rb: 0.012, k: 0.002, stuff: BRASS, bone: BONE.chest })),
];

const stoker = (): Clay[] => [
  ...stump,
  { a: [0, 1.29, -0.008], b: [0, 1.12, 0], ra: 0.15, rb: 0.122, flat: 0.66, wide: 1.04, stuff: SKIN, bone: BONE.chest },
  { a: [0, 1.1, 0.02], b: [0, 1.0, 0.02], ra: 0.118, rb: 0.122, flat: 0.86, k: 0.05, stuff: SKIN, bone: BONE.hips },
  { a: [-0.135, 1.365, -0.012], b: [0.135, 1.365, -0.012], ra: 0.062, rb: 0.062, k: 0.05, stuff: SKIN, bone: BONE.chest },
  ...[-1, 1].flatMap((s) => [0, 1, 2, 3, 4].map((i): Clay => ({ a: [s * 0.128, 1.285 - i * 0.038, 0.035], b: [s * 0.028, 1.262 - i * 0.044, 0.094 - i * 0.004], ra: 0.011, rb: 0.009, k: 0.012, stuff: SKIN, bone: BONE.chest }))),
  { a: [-0.09, 1.12, 0.09], b: [-0.035, 1.05, 0.13], ra: 0.03, rb: 0.022, k: 0.012, stuff: GORE, carve: true },
  ...limbs(KNIT, 0.36, 1.05),
  // What is left of a jersey: one shoulder, the back and a torn flap.
  { a: [0.07, 1.36, -0.02], b: [0.1, 1.16, -0.012], ra: 0.1, rb: 0.1, flat: 0.84, k: 0.004, stuff: KNIT, bone: BONE.chest, hem: 1.13 },
  { a: [-0.06, 1.36, -0.045], b: [-0.06, 1.05, -0.045], ra: 0.092, rb: 0.09, flat: 0.7, k: 0.004, stuff: KNIT, bone: BONE.chest, hem: 1.05 },
  { a: [0, 1.0, 0.004], b: [0, 0.88, 0], ra: 0.137, rb: 0.146, flat: 0.8, k: 0.01, stuff: TROUSER, bone: BONE.hips },
  ...[-1, 1].flatMap((s): Clay[] => [
    { a: [s * 0.075, 1.0, 0.114], b: [s * 0.088, 1.33, 0.082], ra: 0.014, rb: 0.014, flat: 0.5, k: 0.002, stuff: STRAP, bone: BONE.chest },
    { a: [s * 0.088, 1.33, 0.082], b: [s * 0.08, 1.425, -0.01], ra: 0.014, rb: 0.014, k: 0.002, stuff: STRAP, bone: BONE.chest },
    { a: [s * 0.08, 1.425, -0.01], b: [s * 0.03, 1.04, -0.13], ra: 0.014, rb: 0.014, k: 0.002, stuff: STRAP, bone: BONE.chest },
  ]),
  { a: [0, 0.99, 0.004], b: [0, 0.99, 0.004], ra: 0.152, rb: 0.152, flat: 0.82, k: 0.003, stuff: ROPE, bone: BONE.hips, band: 0.016 },
];

const diver = (): Clay[] => [
  ...stump,
  { a: [0, 1.28, -0.012], b: [0, 1.0, 0], ra: 0.176, rb: 0.17, flat: 0.78, wide: 1.04, stuff: CANVAS, bone: BONE.chest },
  { a: [-0.14, 1.35, -0.015], b: [0.14, 1.35, -0.015], ra: 0.088, rb: 0.088, k: 0.05, stuff: CANVAS, bone: BONE.chest },
  { a: [0, 0.99, 0.006], b: [0, 0.86, 0], ra: 0.168, rb: 0.165, flat: 0.86, k: 0.04, stuff: CANVAS, bone: BONE.hips },
  ...limbs(CANVAS, 0.56, 1.25, CANVAS, 0.26),
  { a: [0, 1.405, -0.012], b: [0, 1.4, -0.012], ra: 0.17, rb: 0.17, flat: 0.84, k: 0.004, stuff: BRASS, bone: BONE.chest, band: 0.024 },
  { a: [0, 1.445, -0.012], b: [0, 1.44, -0.012], ra: 0.128, rb: 0.128, k: 0.004, stuff: BRASS, bone: BONE.chest, band: 0.03 },
  { a: [0, 1.52, -0.012], b: [0, 1.46, -0.012], ra: 0.098, rb: 0.098, k: 0.004, stuff: DARK, carve: true },
  { a: [0, 1.4, -0.016], b: [0, 1.475, -0.016], ra: 0.05, rb: 0.048, k: 0.01, stuff: SKIN, bone: BONE.chest },
  ...Array.from({ length: 7 }, (_, i): Clay => { const a = (i / 7) * 6.283 + 0.4; const p: V3 = [Math.sin(a) * 0.15, 1.43, -0.012 + Math.cos(a) * 0.126]; return { a: p, b: p, ra: 0.015, rb: 0.015, k: 0.002, stuff: BRASS, bone: BONE.chest }; }),
  { a: [-0.055, 1.2, 0.128], b: [0.055, 1.2, 0.128], ra: 0.052, rb: 0.052, flat: 0.5, k: 0.003, stuff: LEAD, bone: BONE.chest },
  ...[-1, 1].map((s): Clay => ({ a: [s * 0.07, 1.23, 0.13], b: [s * 0.1, 1.39, 0.07], ra: 0.013, rb: 0.013, k: 0.002, stuff: STRAP, bone: BONE.chest })),
  { a: [0, 0.985, 0.006], b: [0, 0.985, 0.006], ra: 0.183, rb: 0.183, flat: 0.86, k: 0.003, stuff: STRAP, bone: BONE.hips, band: 0.025 },
  // A cut air hose hangs from the back plate.
  { a: [-0.06, 1.33, -0.14], b: [-0.13, 1.12, -0.2], ra: 0.021, rb: 0.021, k: 0.004, stuff: BOOT, bone: BONE.chest },
  { a: [-0.13, 1.12, -0.2], b: [-0.11, 0.86, -0.19], ra: 0.021, rb: 0.019, k: 0.004, stuff: BOOT, bone: BONE.chest },
];

const hand = (): Clay[] => {
  const w = JOINT.upper + JOINT.fore, clay: Clay[] = [
    { a: along(w - 0.05), b: along(w + 0.015), ra: 0.027, rb: 0.025, flat: 1.15, stuff: SKIN, bone: BONE.armL },
    { a: along(w + 0.03, 0, 0.012), b: along(w + 0.082, 0, 0.008), ra: 0.026, rb: 0.026, flat: 1.35, k: 0.02, stuff: SKIN, bone: BONE.hand },
    { a: along(w + 0.03, -0.004, 0.03), b: along(w + 0.066, -0.014, 0.062), ra: 0.015, rb: 0.012, k: 0.014, stuff: SKIN, bone: BONE.hand },
    { a: along(w + 0.066, -0.014, 0.062), b: along(w + 0.108, -0.03, 0.066), ra: 0.012, rb: 0.006, k: 0.004, stuff: SORE, bone: BONE.hand },
  ];
  for (let i = 0; i < 4; i++) {
    const z = 0.038 - i * 0.022, l = [0.92, 1.04, 1, 0.82][i], a = along(w + 0.09, 0.004, z), b = along(w + 0.09 + 0.05 * l, -0.004, z * 1.2), c = along(w + 0.09 + 0.096 * l, -0.034, z * 1.25);
    clay.push({ a, b, ra: 0.0115, rb: 0.0098, k: 0.007, stuff: SKIN, bone: BONE.hand }, { a: b, b: c, ra: 0.0104, rb: 0.0045, k: 0.004, stuff: SORE, bone: BONE.hand });
  }
  return clay;
};

/** Head space: the origin is the middle of the skull. */
const H: V3 = [0, 1.605, 0.012];
const at = (c: Clay): Clay => ({ bone: BONE.head, ...c, a: [c.a[0] + H[0], c.a[1] + H[1], c.a[2] + H[2]], b: [c.b[0] + H[0], c.b[1] + H[1], c.b[2] + H[2]] });
const dab = (p: V3, r: number, stuff: Stuff, more: Partial<Clay> = {}): Clay => ({ a: p, b: p, ra: r, rb: r, stuff, ...more });
const both = (f: (s: number) => Clay[]): Clay[] => [...f(-1), ...f(1)];

function skull(gape: number, fat: number, torn: boolean): Clay[] {
  const jy = -0.092 - gape, jz = 0.066 - gape * 0.5, teeth: Clay[] = [];
  for (let i = -3; i <= 3; i++) {
    const z = 0.087 - i * i * 0.0028, x = i * 0.0085;
    if (i !== 1) teeth.push({ a: [x, -0.05, z], b: [x, -0.063, z + 0.001], ra: 0.0046, rb: 0.0036, k: 0.001, stuff: TOOTH });
    if (i !== -2) teeth.push({ a: [x, jy + 0.012, z - 0.004 - gape * 0.35], b: [x, jy + 0.026, z - 0.004 - gape * 0.25], ra: 0.0046, rb: 0.0034, k: 0.001, stuff: TOOTH });
  }
  const clay: Clay[] = [
    { a: [0, 0.03, -0.022], b: [0, 0.036, 0.008], ra: 0.09, rb: 0.084, wide: 0.88, stuff: SKIN },
    { a: [0, 0.0, 0.03], b: [0, -0.045, 0.045], ra: 0.062, rb: 0.044, wide: 1 + fat * 0.12, k: 0.03, stuff: SKIN },
    { a: [0, -0.06, -0.022], b: [0, -0.17, -0.028], ra: 0.05 + fat * 0.012, rb: 0.054 + fat * 0.014, k: 0.025, stuff: SKIN },
    ...both((s) => [
      { a: [s * 0.054, -0.035, 0.004], b: [s * 0.045, jy + 0.022, jz - 0.04], ra: 0.018 + fat * 0.012, rb: 0.017 + fat * 0.01, k: 0.02, stuff: SKIN },
      { a: [s * 0.045, jy + 0.022, jz - 0.04], b: [s * 0.012, jy, jz], ra: 0.017 + fat * 0.008, rb: 0.017, k: 0.018, stuff: SKIN },
      { a: [s * 0.012, 0.024, 0.086], b: [s * 0.054, 0.028, 0.063], ra: 0.013, rb: 0.012, k: 0.014, stuff: SKIN },
      { a: [s * 0.036, -0.016, 0.077], b: [s * 0.062, -0.008, 0.042], ra: 0.015 + fat * 0.006, rb: 0.012, k: 0.014, stuff: SKIN },
      { a: [s * 0.078, 0.022, -0.008], b: [s * 0.075, -0.02, -0.004], ra: 0.014, rb: 0.009, wide: 0.7, k: 0.008, stuff: SKIN },
    ]),
    ...both((s) => [
      dab([s * 0.032, 0.006, 0.094], 0.0205, DARK, { carve: true, k: 0.014 }),
      dab([s * 0.057, -0.05, 0.062], 0.022 - fat * 0.012, SORE, { carve: true, k: 0.028 }),
      dab([s * 0.094, 0.03, 0.04], 0.022, SKIN, { carve: true, k: 0.03 }),
    ]),
    { a: [0, 0.018, 0.09], b: [0, -0.02, 0.107], ra: 0.0085, rb: 0.0125, k: 0.012, stuff: SKIN },
    ...both((s) => [dab([s * 0.0065, -0.031, 0.11], 0.0045, DARK, { carve: true, k: 0.003 })]),
    { a: [-0.02, -0.044, 0.08], b: [0.02, -0.044, 0.08], ra: 0.012, rb: 0.012, k: 0.012, stuff: SKIN },
    { a: [0, -0.062, 0.088], b: [0, -0.066 - gape * 0.8, 0.075], ra: 0.014, rb: 0.014 + gape * 0.25, wide: 2, k: 0.006, stuff: GORE, carve: true },
    ...(torn ? [{ a: [0.034, -0.05, 0.08], b: [0.052, -0.052 - gape * 0.4, 0.05], ra: 0.016, rb: 0.017, k: 0.006, stuff: GORE, carve: true } as Clay] : []),
    ...teeth,
  ];
  return clay.map(at);
}

const eyeballs = (s: Sculpt) => { for (const x of [-1, 1]) {
  attach(s, new THREE.SphereGeometry(0.0118, 10, 8).translate(x * 0.0315, H[1] + 0.005, H[2] + 0.0735), EYE, BONE.head, 0.05, 0.5);
  attach(s, new THREE.SphereGeometry(0.0062, 8, 6).translate(x * 0.031, H[1] + 0.004, H[2] + 0.0808), EYE, BONE.head, 1);
} };

/** Flat tapering strands, used for kelp and wet hair. */
function strands(to: Sculpt, bone: number, n: number, seed: number, place: (t: number) => { p: V3; out: V3; len: number; w: number }, stuff = KELP): void {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const { p, out, len, w } = place(i / n), tx = -out[2], tz = out[0], base = pos.length / 3, bend = Math.sin(i * 5.3 + seed) * 0.03;
    for (let j = 0; j <= 4; j++) {
      const t = j / 4, r = Math.sin(t * 2.2 + 0.2) * 0.03 + bend * t, ww = w * Math.min(1, 0.25 + t * 4) * (1 - t * 0.8) * (0.9 + 0.3 * Math.sin(j * 3 + i));
      for (const s of [-1, 1]) {
        pos.push(p[0] + out[0] * r + tx * ww * s, p[1] - len * t, p[2] + out[2] * r + tz * ww * s);
        nor.push(out[0] + tx * s * 0.4, 0.2, out[2] + tz * s * 0.4);
      }
      // Wound both ways, so strands are visible from either side.
      if (j) { const q = base + j * 2; idx.push(q - 2, q - 1, q + 1, q - 2, q + 1, q, q - 2, q + 1, q - 1, q - 2, q, q + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  attach(to, g, stuff, bone, 0, 0.9);
}

const crust = (to: Sculpt, bone: number, spots: readonly V3[], c: V3): void => {
  for (const [i, p] of spots.entries()) for (let k = 0; k < 4; k++) {
    const q = new THREE.Vector3(p[0] + Math.sin(k * 2.1 + i) * 0.014, p[1] + Math.cos(k * 2.6 + i) * 0.014, p[2]), d = q.clone().sub(new THREE.Vector3(...c)).normalize();
    const g = new THREE.CylinderGeometry(0.0035, 0.0085, 0.011, 7, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)).translate(q.x, q.y, q.z);
    attach(to, g, SHELL, bone, 0, 0.9);
  }
};

const hat = {
  none(s: Sculpt) {
    strands(s, BONE.head, 17, 2, (t) => { const a = 2.0 + t * 5.0; return { p: [Math.cos(a) * 0.072, H[1] + 0.075 + Math.sin(t * 40) * 0.02, H[2] - 0.012 + Math.sin(a) * 0.083], out: [Math.cos(a), 0, Math.sin(a)], len: 0.13 + 0.1 * Math.abs(Math.sin(t * 31)), w: 0.013 }; });
    crust(s, BONE.head, [[0.066, H[1] + 0.075, H[2] + 0.02], [0.05, H[1] + 0.1, H[2] - 0.02]], H);
  },
  souwester: (): Clay[] => ([
    { a: [0, 0.075, -0.014], b: [0, 0.05, -0.012], ra: 0.092, rb: 0.1, k: 0.01, stuff: OIL, hem: 1.63 },
    // The brim is short in front and droops long over the neck.
    { a: [0, 0.058, 0.0], b: [0, 0.05, 0.03], ra: 0.105, rb: 0.122, k: 0.012, stuff: OIL, band: 0.011 },
    { a: [0, 0.05, -0.03], b: [0, -0.035, -0.085], ra: 0.112, rb: 0.135, k: 0.014, stuff: OIL, hem: H[1] - 0.045 },
    { a: [0, -0.085, 0.05], b: [0, -0.2, 0.05], ra: 0.118, rb: 0.125, k: 0.004, stuff: OIL, carve: true },
    { a: [0, 0.052, -0.02], b: [0, 0.052, -0.02], ra: 0.104, rb: 0.104, k: 0.002, stuff: STRAP, band: 0.014 },
  ] as Clay[]).map(at),
  watchcap: (): Clay[] => ([
    { a: [0, 0.058, -0.01], b: [0.006, 0.086, -0.024], ra: 0.097, rb: 0.078, k: 0.004, stuff: KNIT, hem: H[1] + 0.045 },
    { a: [0, 0.052, -0.006], b: [0, 0.052, -0.006], ra: 0.107, rb: 0.107, k: 0.004, stuff: KNIT, band: 0.019 },
  ] as Clay[]).map(at),
};

export interface Shape { near: THREE.InstancedBufferGeometry; far: THREE.InstancedBufferGeometry }

function geometry(s: Sculpt): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), f = (a: number[], n: number) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute("position", f(s.position, 3));
  g.setAttribute("normal", f(s.normal, 3));
  g.setAttribute("aTone", f(s.color, 4));
  g.setAttribute("aFinish", f(s.finish, 3));
  g.setAttribute("aTint", f(s.tint, 3));
  g.setAttribute("aBone", new THREE.Uint8BufferAttribute(s.bones, 4));
  g.setAttribute("aWeight", f(s.weights, 4));
  g.setIndex(s.index);
  return g;
}

const shape = (make: (fine: boolean) => Sculpt): Shape => ({ near: geometry(make(true)), far: geometry(make(false)) });

function body(clay: Clay[], extra?: (s: Sculpt) => void): Shape {
  return shape((fine) => {
    const h = sculpt(hand(), fine ? 0.0092 : 0.021), s = join([{ s: sculpt(clay, fine ? 0.0235 : 0.045, 0.006) }, { s: h }, { s: h, mirror: swap }]);
    extra?.(s);
    return s;
  });
}

const drape = (n: number, seed: number, r: number, len: number) => (s: Sculpt) => strands(s, BONE.chest, n, seed, (t) => {
  const a = seed + t * 6.1;
  return { p: [Math.cos(a) * r * 1.25, 1.43 - Math.abs(Math.cos(a)) * 0.035, -0.012 + Math.sin(a) * r * 0.8], out: [Math.cos(a), 0, Math.sin(a)], len: len * (0.5 + 0.8 * Math.abs(Math.sin(t * 23 + seed))), w: 0.017 };
});

/** Bodies, heads and hats mix freely. Add an entry here, then name it in a `LOOKS` rule in crew.ts. */
export const BODIES = {
  keeper: () => body(keeper(), (s) => { drape(5, 0.7, 0.14, 0.3)(s); crust(s, BONE.chest, [[-0.15, 1.36, 0.045], [-0.17, 1.33, 0.02]], [0, 1.25, -0.03]); }),
  stoker: () => body(stoker(), drape(4, 2.2, 0.13, 0.26)),
  diver: () => body(diver(), (s) => { drape(6, 1.1, 0.155, 0.42)(s); crust(s, BONE.chest, [[0.17, 1.33, 0.05], [0.14, 1.12, 0.1], [0.16, 1.38, 0.0]], [0, 1.25, -0.03]); }),
};
const headShape = (gape: number, fat: number, torn: boolean) => () => shape((fine) => { const s = sculpt(skull(gape, fat, torn), fine ? 0.0082 : 0.018); eyeballs(s); return s; });
export const HEADS = { gaunt: headShape(0.03, 0, false), torn: headShape(0.012, 0.15, true), bloated: headShape(0.006, 1, false) };
export const HATS = {
  none: () => shape(() => { const s = join([]); hat.none(s); return s; }),
  souwester: () => shape((fine) => sculpt(hat.souwester(), fine ? 0.013 : 0.021, 0.002)),
  watchcap: () => shape((fine) => sculpt(hat.watchcap(), fine ? 0.013 : 0.021, 0.003)),
};
export type BodyName = keyof typeof BODIES;
export type HeadName = keyof typeof HEADS;
export type HatName = keyof typeof HATS;
