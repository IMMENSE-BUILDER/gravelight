import * as THREE from "three";
import { ZOMBIE } from "../sim/balance";
import type { Zombie } from "../sim/sim";
import type { Baker } from "./bake";
import { BODIES, BONE, BONES, HATS, HEADS, JOINT, SPLAY, type BodyName, type HatName, type HeadName, type Shape } from "./bodies";
import { softDot } from "./textures";

/** Drowned station crew: sculpted bodies, bent on the GPU by a texture of bone matrices. */
const MAX = 48;
const TEXELS = BONES * 3 + 5;
/** Beyond this many metres a zombie uses its coarse mesh. */
const FINE = 6.5;
/** At most this many fine meshes at once, however tight the crowd. */
const FINE_MAX = 7;

export interface Look {
  body: BodyName; head: HeadName; hat: HatName;
  coat: number; skin: number; legs: number;
  scale: number; bulk: number;
  /** Glow color of the eyes. Left out, it shows how fast the zombie is. */
  eyes?: readonly [number, number, number];
}

const pick = <T>(a: readonly T[], z: Zombie, salt: number): T => a[Math.floor(z.look * salt) % a.length];
const COAT: Record<BodyName, readonly number[]> = {
  keeper: [0x7e5f22, 0x613520, 0x414b31, 0x465458], stoker: [0x2f3d4e, 0x5a2a25, 0x4d493c], diver: [0x7d7356, 0x676150, 0x6e5136],
};
const SKIN = [0x84968b, 0x74846f, 0x8c8a78, 0x6a838b], LEGS = [0x3a424b, 0x4c3f31, 0x37433a];

/**
 * How each kind of zombie looks, keyed by `zombie.kind`. A new kind needs one line here,
 * plus an entry in bodies.ts only if it wants a new body, head or hat.
 */
export const LOOKS: Record<string, (z: Zombie) => Look> = {
  crew: (z) => {
    const body = pick(["keeper", "stoker", "diver", "keeper", "stoker"] as const, z, 97);
    return {
      body, head: pick(["gaunt", "torn", "bloated", "gaunt"] as const, z, 53),
      hat: body === "keeper" ? pick(["souwester", "souwester", "none"] as const, z, 31) : body === "stoker" ? pick(["watchcap", "none"] as const, z, 37) : "none",
      coat: pick(COAT[body], z, 71), skin: pick(SKIN, z, 43), legs: pick(LEGS, z, 29),
      scale: 0.96 + z.look * 0.08, bulk: 0.96 + ((z.look * 17) % 1) * 0.12,
    };
  },
};

interface Pose {
  y: number; pitch: number; roll: number; hips: number; lean: number; twist: number; tip: number;
  nod: number; turn: number; tilt: number;
  sl: number; sr: number; ol: number; or: number; el: number; er: number; wl: number; wr: number;
  hl: number; hr: number; kl: number; kr: number; fl: number; fr: number;
}
const REST: Pose = { y: 0, pitch: 0, roll: 0, hips: 0, lean: 0.12, twist: 0, tip: 0, nod: 0, turn: 0, tilt: 0, sl: 0, sr: 0, ol: 0.14, or: 0.14, el: 0.3, er: 0.3, wl: 0.2, wr: 0.2, hl: 0, hr: 0, kl: 0.1, kr: 0.1, fl: 0, fr: 0 };
const KEYS = Object.keys(REST) as (keyof Pose)[];
const LEG = new Set<keyof Pose>(["hl", "hr", "kl", "kr", "fl", "fr", "y"]);

interface Body {
  look: Look; pose: Pose; phase: number; px: number; pz: number; seen: boolean;
  r: number; g: number; b: number; probe: number;
  /** Springs for the jolt when shot: forward, sideways and twist, with their speeds. */
  jolt: [number, number, number]; speed: [number, number, number]; hit: number; flop: number;
}

const HEAD = /* glsl */ `
  uniform sampler2D bones; attribute vec4 aBone, aWeight; attribute float aRow;
  mat4 bone(float b){ int x = int(b) * 3, y = int(aRow); return transpose(mat4(texelFetch(bones, ivec2(x, y), 0), texelFetch(bones, ivec2(x + 1, y), 0), texelFetch(bones, ivec2(x + 2, y), 0), vec4(0., 0., 0., 1.))); }
  mat4 skinned(){ return bone(aBone.x) * aWeight.x + bone(aBone.y) * aWeight.y + bone(aBone.z) * aWeight.z + bone(aBone.w) * aWeight.w; }
  vec4 extra(int i){ return texelFetch(bones, ivec2(${BONES * 3} + i, int(aRow)), 0); }`;

function crewMaterial(bones: THREE.Texture, detail: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    s.uniforms.bones = { value: bones };
    s.uniforms.detail = { value: detail };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>${HEAD}
        attribute vec4 aTone; attribute vec3 aFinish, aTint;
        varying vec4 vTone; varying vec3 vFinish, vRest, vRestN, vBake, vEye, vTint; varying vec2 vSeed;`)
      .replace("#include <beginnormal_vertex>", "mat4 sk = skinned(); vec3 objectNormal = mat3(sk) * normal;")
      .replace("#include <begin_vertex>", `vec3 transformed = (sk * vec4(position, 1.)).xyz;
        vec4 coat = extra(0), skin = extra(1);
        vTone = vec4(aTone.rgb + coat.rgb * aTint.x + skin.rgb * aTint.y + extra(2).rgb * aTint.z, aTone.a);
        vFinish = aFinish; vRest = position; vRestN = normal; vBake = extra(4).rgb; vEye = extra(3).rgb * aFinish.z; vSeed = vec2(coat.a, skin.a); vTint = aTint;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D detail; varying vec4 vTone; varying vec3 vFinish, vRest, vRestN, vBake, vEye, vTint; varying vec2 vSeed;
        // One skewed lookup instead of three axis-aligned ones: a crowd fills the screen.
        vec3 grit(vec3 p){ return texture2D(detail, vec2(p.x + p.z * .71, p.y + p.z * .37)).rgb; }`)
      .replace("#include <map_fragment>", `
        vec3 rn = normalize(vRestN), off = vec3(vSeed.x * 7.3, vSeed.x * 3.1, vSeed.x * 5.7);
        vec3 big = grit(vRest * 1.7 + off), small = grit(vRest * 7. + off);
        float cloth = min(1., vTint.x + vTint.z), flesh = min(1., vTint.y * 1.6);
        vec3 tone = vTone.rgb * mix(.6, 1.15, big.r) * mix(.72, 1.12, small.g);
        // Tide marks: soaked from the hem up, with algae where water sat on the shoulders.
        float soak = smoothstep(.95, .35, vRest.y + (big.r - .5) * .7);
        tone *= mix(1., .5, soak * cloth);
        tone = mix(tone, tone * vec3(.42, .5, .3) + vec3(.004, .008, .002), cloth * smoothstep(.45, .95, big.g + rn.y * .2));
        // Bruised, veined skin.
        tone = mix(tone, tone * vec3(.52, .4, .5), flesh * smoothstep(.5, .75, big.r) * .85);
        tone = mix(tone, vec3(.04, .055, .075), flesh * small.b * smoothstep(.35, .7, big.g) * .55);
        float gore = smoothstep(.12, .5, big.g * .75 + (vSeed.x - .55) * .5 - .28 + .3 * smoothstep(.3, .0, distance(vRest, vec3(.05, 1.4, .13)))) * smoothstep(-.02, .06, vRest.z);
        gore *= smoothstep(.95, 1.2, vRest.y);
        tone = mix(tone, vec3(.085, .008, .007), gore * .7);
        diffuseColor.rgb = tone * vTone.a;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vFinish.x * mix(.7, 1.25, small.r) - gore * .12 - soak * cloth * .15, .26, 1.);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y * smoothstep(.75, .4, big.r);")
      .replace("#include <normal_fragment_maps>", `
        #ifdef RELIEF
        float fade = clamp(1.6 - length(vViewPosition) * .22, 0., 1.);
        if (fade > 0.) {
          float hgt = (small.g * .0018 + small.r * .0026 + small.b * flesh * .001) * fade;
          vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
          normal = normalize(abs(det) * normal + grad);
        }
        #endif`)
      .replace("#include <emissivemap_fragment>", `
        vec3 toEye = normalize(vViewPosition);
        float up = normal.y * .5 + .5, rim = pow(1. - clamp(dot(normal, toEye), 0., 1.), 3.) * vTone.a;
        totalEmissiveRadiance += diffuseColor.rgb * vBake * mix(.25, 1., up) * mix(.6, 1., vTone.a);
        // A wet sheen on the outline keeps bodies readable against dark rooms.
        totalEmissiveRadiance += rim * (diffuseColor.rgb * .7 + .03) * (vec3(.10, .17, .24) + vBake * .55) * mix(.2, 1.2, up);
        totalEmissiveRadiance += vEye + vec3(.3, .03, .02) * vSeed.y * (.04 + rim * .5);`);
  };
  m.customProgramCacheKey = () => "crew";
  return m;
}

function shadowMaterial(bones: THREE.Texture): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.bones = { value: bones };
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>${HEAD}`).replace("#include <begin_vertex>", "vec3 transformed = (skinned() * vec4(position, 1.)).xyz;");
  };
  m.customProgramCacheKey = () => "crew-shadow";
  return m;
}

interface Layer { mesh: THREE.Mesh<THREE.InstancedBufferGeometry>; row: THREE.InstancedBufferAttribute; n: number }

const m4 = () => new THREE.Matrix4();
const q = new THREE.Quaternion(), eu = new THREE.Euler(), tmp = m4(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color(), frustum = new THREE.Frustum(), ball = new THREE.Sphere();
const bell = (t: number, a: number, m: number, e: number) => (t <= a || t >= e ? 0 : t < m ? (t - a) / (m - a) : 1 - (t - m) / (e - m));
const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** Cycle length in metres, share of the cycle a foot is down, and foot lift for each gait. */
const STRIDE = { walk: [1.0, 0.64, 0.09], run: [1.75, 0.44, 0.2], sprint: [2.35, 0.34, 0.3] } as const;

/** Hip and knee angles that put an ankle `f` metres ahead of the hip and `d` below it. */
function reachLeg(f: number, d: number): [number, number] {
  const a = JOINT.thigh, b = JOINT.shin, l = Math.min(a + b - 0.004, Math.hypot(f, d));
  const knee = Math.PI - Math.acos(Math.max(-1, (a * a + b * b - l * l) / (2 * a * b)));
  return [Math.atan2(f, d) + Math.acos(Math.min(1, (a * a + l * l - b * b) / (2 * a * l))), knee];
}

export class Crew {
  readonly group = new THREE.Group();
  private readonly data = new Float32Array(MAX * TEXELS * 4);
  private readonly tex = new THREE.DataTexture(this.data, TEXELS, MAX, THREE.RGBAFormat, THREE.FloatType);
  private readonly layers = new Map<string, Layer>();
  private readonly shapes = new Map<string, Shape>();
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly depth = shadowMaterial(this.tex);
  private readonly bodies = new Map<number, Body>();
  private readonly world = Array.from({ length: BONES }, m4);
  private readonly root = m4();
  private readonly shade: THREE.InstancedMesh;
  /** Fine meshes near the camera. Turned off by the low quality setting. */
  private detail = true;
  onStep: (x: number, z: number) => void = () => {};

  constructor(detail: THREE.Texture, private readonly baker: Baker) {
    this.mat = crewMaterial(this.tex, detail);
    // Soft contact shadows keep feet on the ground where no lamp casts a real one.
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDot(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), MAX);
    this.shade.frustumCulled = false;
    this.group.add(this.shade);
    for (const k of Object.keys(BODIES)) this.prepare("body", k);
    for (const k of Object.keys(HEADS)) this.prepare("head", k);
    for (const k of Object.keys(HATS)) this.prepare("hat", k);
  }

  /** Low detail drops the fine meshes and the per-pixel cloth and skin relief. */
  setDetail(on: boolean): void {
    this.detail = on;
    (this.mat as unknown as { defines: Record<string, unknown> }).defines = { STANDARD: "", ...(on && { RELIEF: 1 }) };
    this.mat.needsUpdate = true;
  }

  private prepare(kind: "body" | "head" | "hat", name: string): void {
    const make = (kind === "body" ? BODIES : kind === "head" ? HEADS : HATS) as Record<string, () => Shape>, s = make[name](), key = `${kind}:${name}`;
    this.shapes.set(key, s);
    for (const lod of ["near", "far"] as const) {
      const g = s[lod], row = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("aRow", row);
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, this.mat);
      mesh.customDepthMaterial = this.depth;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      // Zombies hide much of the room, so drawing them first saves shading what is behind.
      mesh.renderOrder = lod === "near" ? -2 : -1;
      this.layers.set(`${key}:${lod}`, { mesh, row, n: 0 });
      this.group.add(mesh);
    }
  }

  /** Remembers positions before a simulation step so drawing can blend between steps. */
  mark(zombies: readonly Zombie[]): void {
    for (const z of zombies) {
      const b = this.bodies.get(z.id);
      if (b) { b.px = z.x; b.pz = z.z; }
    }
  }

  /** Jolts whichever zombie stands at a hit point, away from the shooter. */
  hit(zombies: readonly Zombie[], x: number, y: number, z: number, from: { x: number; z: number }): void {
    let best: Zombie | null = null, bd = 0.8;
    for (const c of zombies) { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
    const b = best && this.bodies.get(best.id);
    if (!best || !b) return;
    const dx = best.x - from.x, dz = best.z - from.z, l = Math.hypot(dx, dz) || 1, s = Math.sin(best.yaw), c = Math.cos(best.yaw);
    const fwd = (dx * s + dz * c) / l, lat = (dx * c - dz * s) / l, off = (x - best.x) * c - (z - best.z) * s, high = Math.min(1.3, (y - best.y) / 1.2);
    b.speed[0] += fwd * 5.5 * high; b.speed[1] += lat * 5 * high; b.speed[2] -= Math.max(-1, Math.min(1, off * 9)) * fwd * -7;
    for (let i = 0; i < 3; i++) b.speed[i] = Math.max(-11, Math.min(11, b.speed[i]));
    b.hit = 1;
  }

  private goal(z: Zombie, b: Body): Pose {
    const p = { ...REST }, style = Math.floor(z.look * 89) % 4, wob = Math.sin(z.t * 1.7 + z.look * 9), wob2 = Math.sin(z.t * 2.9 + z.look * 23);
    const [cycle, down, lift] = STRIDE[z.gait], go = Math.min(1, z.moved / 0.7), slow = Math.min(1, z.moved / (z.gait === "walk" ? 1.2 : z.gait === "run" ? 2.6 : 4));
    const run = z.gait === "walk" ? 0 : z.gait === "run" ? 0.6 : 1, limp = z.gait === "sprint" ? 0 : [0, 0.55, 0.3, 0.75][style];
    const s = Math.sin(b.phase), c = Math.cos(b.phase);
    p.y = -0.035 - run * 0.045 - (0.016 + run * 0.03) * go * (1 + Math.cos(b.phase * 2)) * 0.5 - limp * 0.045 * go * Math.max(0, s);
    for (const [i, side] of ["l", "r"].entries()) {
      const u = ((b.phase / 6.2832 + (i ? 0.5 : 0)) % 1 + 1) % 1, half = cycle * down * 0.5 * slow, lame = i ? limp : 0;
      let f: number, up = 0, toe = 0;
      if (u < down) f = half * (1 - 2 * u / down);
      else {
        const k = (u - down) / (1 - down);
        f = half * (2 * ease(k) - 1);
        up = Math.sin(Math.PI * k) * lift * go * (1 - lame * 0.8);
        toe = Math.sin(Math.PI * Math.min(1, k * 1.4)) * 0.7 * go * (1 - lame * 0.4) + lame * 0.25;
      }
      const [h, k] = reachLeg(f + run * -0.05, 0.79 + p.y - up);
      p[`h${side}` as "hl"] = h; p[`k${side}` as "kl"] = k; p[`f${side}` as "fl"] = h - k + toe;
    }
    p.hips = -s * 0.05 * go - limp * 0.05;
    p.lean = 0.16 + run * 0.26 + Math.cos(b.phase * 2) * 0.03 * go;
    p.twist = c * (0.13 + run * 0.12) * go + (style === 3 ? 0.22 : 0);
    p.tip = s * (0.07 - run * 0.03) * go + limp * 0.09 + wob * 0.02;
    p.nod = -p.lean * 0.55 - 0.06 + wob2 * 0.03 + Math.cos(b.phase * 2 + 1) * 0.04 * go;
    p.tilt = (z.look - 0.5) * 0.65 + wob * 0.08 - s * 0.06 * go;
    p.turn = wob2 * 0.08 - p.twist * 0.7;
    // Four ways to carry the arms: reaching, one limp, clawing low, or one high.
    const sway = c * (0.1 + run * 0.22) * go;
    [p.sl, p.sr] = ([[1.28, 1.12], [0.1, 1.3], [0.7, 0.62], [1.45, 0.45]] as const)[style];
    [p.el, p.er] = ([[0.25, 0.4], [0.22, 0.3], [0.85, 0.95], [0.2, 0.8]] as const)[style];
    p.sl += sway + wob * 0.07; p.sr -= sway - wob2 * 0.07;
    p.ol = 0.1 + z.look * 0.1; p.or = 0.2 - z.look * 0.1; p.wl = 0.35 + wob * 0.15; p.wr = 0.35 + wob2 * 0.15;
    if (z.gait === "sprint") { p.sl = 0.45 - c * 1.15 * go; p.sr = 0.45 + c * 1.15 * go; p.el = p.er = 1.15; p.nod -= 0.05; }

    switch (z.state) {
      case "rise": {
        const k = z.t / ZOMBIE.riseTime, e = ease(k), claw = Math.sin(z.t * 8);
        p.y = -1.8 * (1 - e); p.lean = 0.75 * (1 - e) + 0.12; p.nod = -0.6 * (1 - e);
        p.sl = 2.5 - e * 1.5 + claw * 0.3 * (1 - e); p.sr = 2.5 - e * 1.5 - claw * 0.3 * (1 - e); p.el = 0.5 + claw * 0.35; p.er = 0.5 - claw * 0.35; p.wl = p.wr = 0.7;
        break;
      }
      case "window": {
        const k = bell(z.t, 0.1, 0.5, 0.95), grab = Math.sin(z.t * 6);
        p.sl = 1.35 + k * 0.55; p.sr = 1.5 - k * 0.4 + grab * 0.18; p.el = 0.95 - k * 0.75; p.er = 0.55 - grab * 0.3; p.wl = p.wr = 0.6;
        p.lean = 0.2 + k * 0.28; p.twist = k * 0.35 - 0.1; p.nod = -0.3; p.tilt += grab * 0.1;
        break;
      }
      case "vault": {
        const k = Math.min(1, z.t / ZOMBIE.vaultTime), m = Math.sin(k * Math.PI);
        p.lean = 0.25 + m * 0.95; p.nod = -0.5 * m; p.sl = p.sr = 1.5 - k * 0.5; p.el = p.er = 0.25 + m * 0.3; p.tip = m * 0.2;
        p.hl = m * 1.7; p.hr = Math.sin(Math.max(0, k - 0.2) / 0.8 * Math.PI) * 1.3; p.kl = m * 1.9; p.kr = m * 1.5; p.fl = p.fr = -0.2;
        break;
      }
      case "attack": {
        // The blow lands at ZOMBIE.hitAt: wind up, then throw the whole body behind it.
        const w = ease(z.t / 0.3) * (1 - ease((z.t - 0.34) / 0.14)), d = ease((z.t - 0.34) / 0.14) * (1 - ease((z.t - 0.62) / 0.4)), l = style % 2 ? -1 : 1;
        const lead = 1.3 + w * 1.35 - d * 0.35, rear = 1.0 + w * 0.5 + d * 0.35;
        [p.sl, p.sr] = l > 0 ? [lead, rear] : [rear, lead];
        [p.el, p.er] = l > 0 ? [0.3 + w * 1.1, 0.5 + w * 0.5 - d * 0.3] : [0.5 + w * 0.5 - d * 0.3, 0.3 + w * 1.1];
        p.wl = p.wr = 0.3 - w * 0.7 + d * 0.8;
        p.lean = 0.12 - w * 0.3 + d * 0.62; p.twist = l * (w * 0.55 - d * 0.6); p.tip = l * d * 0.12; p.nod = -0.12 - w * 0.25 - d * 0.35; p.y -= d * 0.07;
        break;
      }
      case "dead": {
        const f = z.fallDir, k = z.t / (f > 0 ? 0.78 : 0.68), e = Math.min(1, Math.pow(Math.max(0, k), 2.1)), buckle = Math.sin(Math.min(1, k) * Math.PI), bump = bell(k, 1, 1.12, 1.35) * 0.05;
        const q0 = z.look * 2 - 1;
        p.pitch = f * (e * 1.52 - bump); p.roll = q0 * 0.35 * e;
        p.y = -buckle * 0.2 + e * 0.115 - Math.max(0, z.t - 4.6) * 0.3;
        p.lean = f > 0 ? buckle * 0.5 : -buckle * 0.15; p.twist = q0 * 0.35 * e; p.hips = 0; p.tip = q0 * 0.12 * e;
        p.nod = f > 0 ? buckle * 0.6 - 0.25 * e : buckle * 0.5 - 0.2 * e; p.tilt = q0 * 0.7 * e; p.turn = q0 * 0.9 * e;
        p.sl = f > 0 ? 0.3 + e * 2.1 : 0.9 * (1 - e) + 0.1; p.sr = f > 0 ? 0.2 + e * 0.5 : 0.7 * (1 - e) - 0.05;
        p.ol = 0.2 + e * (0.35 + z.look * 0.7); p.or = 0.2 + e * (1 - z.look * 0.6); p.el = 0.35 + (1 - e) * 0.4 + e * z.look * 0.8; p.er = 0.8 - z.look * 0.6; p.wl = p.wr = 0.1;
        p.hl = buckle * 0.75 + e * 0.12; p.kl = buckle * 1.35 + e * (0.15 + z.look * 0.5); p.hr = buckle * 0.5 - 0.05; p.kr = buckle * 1.1 + e * 0.12; p.fl = p.fr = 0.5 * e;
      }
    }
    if (z.stagger > 0 && z.state !== "dead") { const k = Math.min(1, z.stagger / 0.2); p.lean -= 0.42 * k; p.nod += 0.3 * k; p.sl *= 1 - 0.5 * k; p.sr *= 1 - 0.3 * k; p.ol += 0.5 * k; p.or += 0.4 * k; }
    if (z.stun > 0 && z.state !== "dead") { p.lean = 0.75; p.sl = p.sr = 0.05 - 0.3 * wob2; p.el = p.er = 0.2; p.nod = 0.55; p.tip = wob * 0.15; }
    return p;
  }

  private bone(i: number, parent: THREE.Matrix4, at: readonly [number, number, number], from: readonly [number, number, number], rx: number, ry: number, rz: number): THREE.Matrix4 {
    return this.world[i].multiplyMatrices(parent, tmp.compose(v3.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]), q.setFromEuler(eu.set(rx, ry, rz, "YXZ")), one));
  }

  /** Writes a bone matrix that carries rest-pose vertices, undoing the arms' rest angle. */
  private store(row: number, i: number, joint: readonly [number, number, number], unsplay = 0): void {
    const w = this.world[i].elements, c = Math.cos(unsplay), s = Math.sin(unsplay), o = (row * TEXELS + i * 3) * 4, d = this.data;
    for (let r = 0; r < 3; r++) {
      const a = w[r] * c + w[r + 4] * s, b = w[r + 4] * c - w[r] * s, e = w[r + 8];
      d[o + r * 4] = a; d[o + r * 4 + 1] = b; d[o + r * 4 + 2] = e;
      d[o + r * 4 + 3] = w[r + 12] - a * joint[0] - b * joint[1] - e * joint[2];
    }
  }

  private place(key: string, row: number): void {
    const l = this.layers.get(key)!;
    l.row.array[l.n++] = row;
  }

  update(dt: number, zombies: readonly Zombie[], alpha: number, fury: boolean, cam: THREE.Camera): void {
    // Special foes are drawn by Foes.
    zombies = zombies.filter((z) => z.kind === "crew");
    const eye = cam.position;
    frustum.setFromProjectionMatrix(tmp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const dist = zombies.map((z) => Math.hypot(z.x - eye.x, z.z - eye.z)).sort((a, b) => a - b), fine = this.detail ? Math.min(FINE, dist[FINE_MAX] ?? FINE) : 0;
    for (const l of this.layers.values()) l.n = 0;
    for (const b of this.bodies.values()) b.seen = false;
    let row = 0;
    // Nearest first, so early depth testing rejects the ranks behind.
    const order = [...zombies].sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z));
    for (const z of order) {
      if (row >= MAX) break;
      let b = this.bodies.get(z.id);
      if (!b) {
        b = { look: (LOOKS[z.kind] ?? LOOKS.crew)(z), pose: { ...REST }, phase: z.look * 6, px: z.x, pz: z.z, seen: true, r: 0, g: 0, b: 0, probe: 0, jolt: [0, 0, 0], speed: [0, 0, 0], hit: 0, flop: 0 };
        b.pose = this.goal(z, b);
        this.bodies.set(z.id, b);
      }
      b.seen = true;
      const dead = z.state === "dead", cycle = STRIDE[z.gait][0], foot = Math.floor(b.phase / Math.PI);
      b.phase += (dt * Math.min(z.moved, 6) * 6.2832) / cycle;
      if (!dead && Math.floor(b.phase / Math.PI) !== foot) this.onStep(z.x, z.z);
      const goal = this.goal(z, b), k = 1 - Math.exp(-dt * (dead ? 26 : z.state === "attack" ? 22 : 12)), legs = 1 - Math.exp(-dt * 34);
      for (const key of KEYS) b.pose[key] += (goal[key] - b.pose[key]) * (LEG.has(key) ? legs : k);
      for (let i = 0; i < 3; i++) {
        // Two short substeps keep the stiff spring stable at low frame rates.
        const h = Math.min(dt, 0.05) / 2;
        for (let n = 0; n < 2; n++) { b.speed[i] += (-b.jolt[i] * 170 - b.speed[i] * 15) * h; b.jolt[i] += b.speed[i] * h; }
      }
      b.hit = Math.max(0, b.hit - dt * 7);
      b.probe -= dt;
      if (b.probe <= 0 && (!dead || z.t < 1 || b.r + b.g === 0)) {
        b.probe = 0.16 + z.look * 0.1;
        const or = b.r, og = b.g, ob = b.b, fresh = or + og === 0;
        this.baker.sample(z.x, 1.2 + z.y, z.z, null, b);
        if (!fresh) { b.r = (b.r + or) / 2; b.g = (b.g + og) / 2; b.b = (b.b + ob) / 2; }
      }
      const x = b.px + (z.x - b.px) * alpha, zz = b.pz + (z.z - b.pz) * alpha;
      if (!frustum.intersectsSphere(ball.set(v3.set(x, z.y + 0.9, zz), 1.6))) continue;
      this.bend(row, b, x, z.y, zz, z.yaw);
      this.tint(row, z, b, fury);
      const flat = dead ? Math.min(1, z.t) : 0, w = z.state === "rise" ? 0.5 : 1.05 + flat * 0.5, off = flat * 0.8 * z.fallDir;
      this.shade.setMatrixAt(row, tmp.compose(v3.set(x + Math.sin(z.yaw) * off, z.y + 0.02, zz + Math.cos(z.yaw) * off), q.setFromEuler(eu.set(0, z.yaw, 0)), new THREE.Vector3(w, 1, w + flat * 0.9)));
      const lod = Math.hypot(z.x - eye.x, z.z - eye.z) < fine ? "near" : "far", L = b.look;
      this.place(`body:${L.body}:${lod}`, row);
      if (!z.headless || !dead) { this.place(`head:${L.head}:${lod}`, row); this.place(`hat:${L.hat}:${lod}`, row); }
      row++;
    }
    for (const [id, b] of this.bodies) if (!b.seen) this.bodies.delete(id);
    this.tex.needsUpdate = true;
    this.shade.count = row;
    this.shade.instanceMatrix.needsUpdate = true;
    for (const l of this.layers.values()) {
      l.mesh.visible = l.n > 0;
      l.mesh.geometry.instanceCount = l.n;
      l.row.needsUpdate = l.n > 0;
    }
  }

  private bend(row: number, b: Body, x: number, y: number, z: number, yaw: number): void {
    const p = b.pose, s = b.look.scale, j = b.jolt, w = this.world, J = JOINT, none = [0, 0, 0] as const;
    this.root.compose(v3.set(x, y, z), q.setFromEuler(eu.set(0, yaw, 0)), one);
    this.root.multiply(tmp.compose(v3.set(0, p.y * s, 0), q.setFromEuler(eu.set(p.pitch, 0, p.roll, "YXZ")), new THREE.Vector3(s * b.look.bulk, s, s * b.look.bulk)));
    this.bone(BONE.hips, this.root, J.hips, none, j[0] * 0.12, 0, p.hips);
    this.bone(BONE.chest, w[0], J.chest, J.hips, p.lean + j[0] * 0.75, p.twist + j[2] * 0.7, p.tip - p.hips - j[1] * 0.6);
    this.bone(BONE.head, w[1], J.head, J.chest, p.nod - j[0] * 0.9, p.turn - j[2] * 0.3, p.tilt + j[1] * 0.9);
    this.store(row, 0, J.hips); this.store(row, 1, J.chest); this.store(row, 2, J.head);
    for (let i = 0; i < 2; i++) {
      const L = i === 0, d = L ? 1 : -1, sh = [J.shoulder[0] * d, J.shoulder[1], J.shoulder[2]] as const, un = -SPLAY * d;
      this.bone(BONE.armU + i, w[1], sh, J.chest, -(L ? p.sl : p.sr) - j[0] * 0.5, 0, d * (L ? p.ol : p.or));
      this.bone(BONE.armL + i, w[BONE.armU + i], [0, -J.upper, 0], none, -(L ? p.el : p.er), 0, 0);
      this.bone(BONE.hand + i, w[BONE.armL + i], [0, -J.fore, 0], none, -(L ? p.wl : p.wr) * 0.3, 0, -d * (L ? p.wl : p.wr));
      const dx = Math.sin(SPLAY) * d, dy = -Math.cos(SPLAY), el = [sh[0] + dx * J.upper, sh[1] + dy * J.upper, sh[2]] as const, wr = [el[0] + dx * J.fore, el[1] + dy * J.fore, sh[2]] as const;
      this.store(row, BONE.armU + i, sh, un); this.store(row, BONE.armL + i, el, un); this.store(row, BONE.hand + i, wr, un);
      const hp = [J.hip[0] * d, J.hip[1], J.hip[2]] as const, kn = [hp[0] * 1.1, hp[1] - J.thigh, 0.008] as const, an = [hp[0] * 1.15, hp[1] - J.thigh - J.shin, -0.012] as const;
      this.bone(BONE.legU + i, w[0], hp, J.hips, -(L ? p.hl : p.hr), 0, -p.hips + d * 0.03);
      this.bone(BONE.legL + i, w[BONE.legU + i], [kn[0], kn[1], kn[2]], hp, L ? p.kl : p.kr, 0, 0);
      this.bone(BONE.foot + i, w[BONE.legL + i], an, kn, L ? p.fl : p.fr, d * 0.12, 0);
      this.store(row, BONE.legU + i, hp); this.store(row, BONE.legL + i, kn); this.store(row, BONE.foot + i, an);
    }
  }

  private tint(row: number, z: Zombie, b: Body, fury: boolean): void {
    let o = (row * TEXELS + BONES * 3) * 4;
    const put = (r: number, g: number, bl: number, a: number) => { this.data[o++] = r; this.data[o++] = g; this.data[o++] = bl; this.data[o++] = a; };
    col.setHex(b.look.coat); put(col.r, col.g, col.b, z.look);
    col.setHex(b.look.skin); put(col.r, col.g, col.b, b.hit);
    col.setHex(b.look.legs); put(col.r, col.g, col.b, 0);
    const k = z.state === "dead" ? Math.max(0, 1 - z.t * 2.5) : 1, blink = Math.sin(z.t * 0.9 + z.look * 40) > 0.985 ? 0.2 : 1;
    const e = b.look.eyes ?? (fury ? [5, 0.5, 0.18] : z.gait === "sprint" ? [4.8, 1.8, 0.25] : [1, 3.2, 2.7]);
    put(e[0] * k * blink, e[1] * k * blink, e[2] * k * blink, 0);
    put(b.r, b.g, b.b, 0);
  }

  clear(): void { this.bodies.clear(); }
}
