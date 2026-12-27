import * as THREE from "three";
import { ZOMBIE } from "../sim/balance";
import type { Zombie } from "../sim/sim";
import { useBake, type Baker } from "./bake";
import type { Surface } from "./textures";

/** Drowned station crew, drawn as one instanced mesh per body part. */
const MAX = 48;
type PartName = "head" | "hat" | "eyes" | "torso" | "skirt" | "armU" | "armL" | "hand" | "legU" | "legL" | "weed";

interface Pose {
  y: number; pitch: number; lean: number; twist: number; neck: number; roll: number;
  sl: number; sr: number; el: number; er: number; spread: number; hl: number; hr: number; kl: number; kr: number;
}
const REST: Pose = { y: 0, pitch: 0, lean: 0.12, twist: 0, neck: 0.1, roll: 0, sl: 0, sr: 0, el: 0.3, er: 0.3, spread: 0.12, hl: 0, hr: 0, kl: 0.1, kr: 0.1 };
const KEYS = Object.keys(REST) as (keyof Pose)[];

interface Body { pose: Pose; phase: number; px: number; pz: number; seen: boolean; r: number; g: number; b: number; probe: number }

const SKIN = [0x4f6a5c, 0x5d6b52, 0x486068, 0x646a58];
const COAT = [0x8a7634, 0x35474f, 0x51433a, 0x3d4a35, 0x7d6440];

function rough(g: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 31 + seed) * Math.sin(y * 27 + seed * 2) * Math.sin(z * 29 + seed * 3) + Math.sin(x * 67 + y * 59 + z * 61) * 0.4;
    const k = 1 + n * amount;
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const lathe = (pts: [number, number][], squash: number, seg = 14) =>
  new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(1, 1, squash);

function headGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.125, 22, 18), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 0.86, y = p.getY(i) * 1.18, z = p.getZ(i);
    const front = z > 0 ? z / 0.125 : 0;
    const eye = Math.exp(-(((Math.abs(x) - 0.045) / 0.027) ** 2) - ((y - 0.022) / 0.026) ** 2) * front;
    const mouth = Math.exp(-((x / 0.05) ** 2) - ((y + 0.075) / 0.03) ** 2) * front;
    const nose = Math.exp(-((x / 0.017) ** 2) - ((y + 0.012) / 0.03) ** 2) * front;
    const cheek = Math.exp(-(((Math.abs(x) - 0.07) / 0.022) ** 2) - ((y + 0.045) / 0.03) ** 2) * front;
    z += -eye * 0.034 - mouth * 0.045 + nose * 0.022 - cheek * 0.02;
    if (y < -0.05) { x *= 0.84; y *= 1.12; z = z * 0.9 + 0.012; }
    p.setXYZ(i, x, y, z);
    const dark = Math.max(0.05, 1 - eye * 1.1 - mouth * 1.4 - cheek * 0.35);
    col.set([dark, dark * (1 - mouth * 0.4), dark * (1 - mouth * 0.4)], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function handGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const push = (g: THREE.BufferGeometry) => {
    const b = pos.length / 3;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array);
    for (const i of g.index!.array) idx.push(i + b);
  };
  push(new THREE.BoxGeometry(0.035, 0.09, 0.08).translate(0, -0.04, 0));
  for (let i = 0; i < 4; i++) push(new THREE.BoxGeometry(0.016, 0.1, 0.015).rotateX(0.15 * (i - 1.5)).rotateZ(0.25).translate(-0.01, -0.125, -0.031 + i * 0.021));
  push(new THREE.BoxGeometry(0.016, 0.07, 0.016).rotateX(-0.7).translate(0, -0.06, 0.055));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function geometries(): Record<PartName, THREE.BufferGeometry> {
  const weed = new THREE.BufferGeometry(), wp: number[] = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7, r = 0.17, x = Math.cos(a) * r, z = Math.sin(a) * r * 0.75, l = 0.22 + ((i * 7) % 5) * 0.07;
    wp.push(x - 0.02, 0.02, z, x + 0.02, 0.02, z, x * 1.25, -l, z * 1.25);
  }
  weed.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3));
  weed.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(54), 2));
  weed.computeVertexNormals();
  const eyes = new THREE.BufferGeometry(), e: number[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(0.0135, 8, 6).translate(s * 0.041, 0.024, 0.097).toNonIndexed();
    e.push(...g.attributes.position.array);
  }
  eyes.setAttribute("position", new THREE.Float32BufferAttribute(e, 3));
  return {
    head: headGeometry(),
    eyes,
    hat: rough(lathe([[0.001, 0.15], [0.09, 0.135], [0.128, 0.07], [0.135, 0.03], [0.21, -0.005], [0.225, -0.03], [0.13, 0.015]], 1.12, 18), 0.03, 4),
    torso: rough(lathe([[0.001, 0.54], [0.075, 0.535], [0.1, 0.49], [0.2, 0.45], [0.215, 0.34], [0.19, 0.16], [0.18, 0], [0.001, -0.02]], 0.68, 18), 0.05, 1),
    skirt: rough(lathe([[0.178, 0.06], [0.2, -0.06], [0.23, -0.2], [0.265, -0.36], [0.24, -0.33]], 0.78, 18), 0.09, 2),
    armU: rough(lathe([[0.001, 0.05], [0.066, 0.03], [0.072, -0.06], [0.056, -0.28], [0.001, -0.3]], 1, 10), 0.07, 3),
    armL: rough(lathe([[0.001, 0.02], [0.054, 0], [0.058, -0.12], [0.064, -0.22], [0.04, -0.225], [0.03, -0.27], [0.001, -0.28]], 1, 10), 0.06, 5),
    hand: handGeometry(),
    legU: rough(lathe([[0.001, 0.04], [0.092, 0.02], [0.098, -0.12], [0.07, -0.42], [0.001, -0.44]], 1, 10), 0.05, 6),
    legL: rough(lathe([[0.001, 0.02], [0.07, 0], [0.074, -0.14], [0.088, -0.17], [0.078, -0.34], [0.08, -0.43], [0.001, -0.44]], 1.1, 10), 0.03, 7),
    weed,
  };
}

const v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), eu = new THREE.Euler(), tmp = new THREE.Matrix4();

export class Crew {
  readonly group = new THREE.Group();
  private readonly mesh = {} as Record<PartName, THREE.InstancedMesh>;
  private readonly bodies = new Map<number, Body>();
  private readonly count = {} as Record<PartName, number>;
  private readonly root = new THREE.Matrix4();
  private readonly hips = new THREE.Matrix4();
  private readonly chest = new THREE.Matrix4();
  private readonly col = new THREE.Color();
  onStep: (x: number, z: number) => void = () => {};

  constructor(cloth: Surface, private readonly baker: Baker) {
    const coat = useBake(new THREE.MeshStandardMaterial({ map: cloth.map, normalMap: cloth.normalMap, roughness: 0.55, vertexColors: false }));
    const coat2 = useBake(new THREE.MeshStandardMaterial({ map: cloth.map, normalMap: cloth.normalMap, roughness: 0.6, side: THREE.DoubleSide }));
    const skin = useBake(new THREE.MeshStandardMaterial({ roughness: 0.42, vertexColors: true }));
    const bare = useBake(new THREE.MeshStandardMaterial({ roughness: 0.42 }));
    const weed = useBake(new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }));
    const eye = new THREE.MeshBasicMaterial();
    const by: Record<PartName, THREE.Material> = { head: skin, hat: coat2, eyes: eye, torso: coat, skirt: coat2, armU: coat, armL: coat, hand: bare, legU: coat, legL: coat, weed };
    for (const [k, g] of Object.entries(geometries()) as [PartName, THREE.BufferGeometry][]) {
      const n = /^(arm|leg|hand|weed)/.test(k) ? MAX * 2 : MAX;
      const m = new THREE.InstancedMesh(g, by[k], n);
      g.setAttribute("bake", new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      m.setColorAt(0, new THREE.Color());
      m.frustumCulled = false;
      m.castShadow = k !== "eyes" && k !== "weed";
      m.receiveShadow = true;
      this.mesh[k] = m;
      this.group.add(m);
    }
  }

  /** Remembers positions before a simulation step so drawing can blend between steps. */
  mark(zombies: readonly Zombie[]): void {
    for (const z of zombies) {
      const b = this.bodies.get(z.id);
      if (b) { b.px = z.x; b.pz = z.z; }
    }
  }

  private local(parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, out: THREE.Matrix4): THREE.Matrix4 {
    q.setFromEuler(eu.set(rx, ry, rz, "YXZ"));
    return out.multiplyMatrices(parent, tmp.compose(v3.set(x, y, z), q, one));
  }

  private put(part: PartName, m: THREE.Matrix4, color: THREE.Color, b: Body): void {
    const mesh = this.mesh[part], i = this.count[part]++;
    if (i >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, color);
    const a = mesh.geometry.attributes.bake as THREE.InstancedBufferAttribute | undefined;
    a?.setXYZ(i, b.r, b.g, b.b);
  }

  private goal(z: Zombie, b: Body): Pose {
    const p = { ...REST }, s = Math.sin(b.phase), c = Math.cos(b.phase), run = z.gait === "walk" ? 0.5 : z.gait === "run" ? 0.9 : 1.2;
    const idle = Math.sin(z.t * 1.7 + z.look * 9);
    p.roll = (z.look - 0.5) * 0.5 + idle * 0.06;
    const stride = Math.min(1, z.moved / 0.8) * run;
    p.hl = s * 0.62 * stride;
    p.hr = -s * 0.62 * stride;
    p.kl = 0.12 + Math.max(0, c) * 0.95 * stride;
    p.kr = 0.12 + Math.max(0, -c) * 0.95 * stride;
    p.y = -Math.abs(s) * 0.045 * stride - 0.02;
    p.lean = 0.12 + run * 0.16;
    p.twist = s * 0.16 * stride;
    const reach = z.gait === "sprint" ? 0.5 : 0.95 + z.look * 0.35;
    p.sl = reach + s * 0.35 * run;
    p.sr = (z.look > 0.6 ? 0.35 : reach) - s * 0.35 * run;
    p.el = 0.35 + z.look * 0.3;
    p.er = 0.7 - z.look * 0.4;
    if (z.gait === "sprint") { p.sl = 0.5 + s * 1.1; p.sr = 0.5 - s * 1.1; p.el = p.er = 1.1; p.neck = -0.15; }
    const bell = (t: number, a: number, m: number, e: number) => (t < a || t > e ? 0 : t < m ? (t - a) / (m - a) : 1 - (t - m) / (e - m));
    switch (z.state) {
      case "rise": {
        const k = Math.min(1, z.t / ZOMBIE.riseTime);
        p.y = -1.75 * (1 - k * k * (3 - 2 * k));
        p.sl = 2.6 - k * 1.6 + Math.sin(z.t * 9) * 0.2;
        p.sr = 2.6 - k * 1.6 - Math.sin(z.t * 9) * 0.2;
        p.lean = 0.5 * (1 - k);
        break;
      }
      case "window": {
        const k = bell(z.t, 0.1, 0.6, 1.1);
        p.sl = 1.25 + k * 0.7; p.sr = 1.5 - k * 0.5 + Math.sin(z.t * 6) * 0.1;
        p.el = 0.9 - k * 0.7; p.er = 0.5;
        p.lean = 0.25 + k * 0.15;
        break;
      }
      case "vault": {
        const k = Math.min(1, z.t / ZOMBIE.vaultTime), m = Math.sin(k * Math.PI);
        p.lean = 0.35 + m * 0.75; p.sl = p.sr = 1.4 - k * 0.4; p.el = p.er = 0.3;
        p.hl = m * 1.5; p.hr = m * 0.7; p.kl = m * 1.9; p.kr = m * 1.6;
        break;
      }
      case "attack": {
        const up = bell(z.t, 0, 0.3, 0.55), down = bell(z.t, 0.35, 0.55, 1);
        p.sl = 1.1 + up * 1.4 - down * 0.35; p.sr = 1.2 + up * 0.9 - down * 0.2;
        p.el = 0.2 + up * 0.8; p.er = 0.3 + up * 0.6;
        p.lean = 0.2 - up * 0.25 + down * 0.5; p.twist = up * 0.35 - down * 0.5; p.neck = -0.1;
        break;
      }
      case "dead": {
        const k = Math.min(1, z.t / 0.62), e = k * k;
        p.pitch = z.fallDir * e * 1.5; p.y = -e * 0.06 - Math.max(0, z.t - 4.6) * 0.35;
        p.sl = 1.4 * e; p.sr = 0.6 * e; p.spread = 0.12 + e * 0.8; p.hl = 0.3 * e; p.hr = -0.1; p.kl = 0.6 * e; p.kr = 0.2;
        p.lean = -0.1 * e; p.neck = -0.3 * z.fallDir * e; p.roll = (z.look - 0.5) * 1.6 * e;
      }
    }
    if (z.stagger > 0) { p.lean -= 0.5; p.neck -= 0.4; p.twist += z.look > 0.5 ? 0.4 : -0.4; }
    if (z.stun > 0 && z.state !== "dead") { p.lean = 0.7; p.sl = p.sr = 0.1; p.neck = 0.6; }
    return p;
  }

  update(dt: number, zombies: readonly Zombie[], alpha: number, fury: boolean): void {
    for (const k of Object.keys(this.mesh) as PartName[]) this.count[k] = 0;
    for (const b of this.bodies.values()) b.seen = false;
    const c = this.col, m = new THREE.Matrix4(), n = new THREE.Matrix4();
    for (const z of zombies) {
      if (z.kind !== "crew") continue;
      let b = this.bodies.get(z.id);
      if (!b) this.bodies.set(z.id, (b = { pose: this.goal(z, { phase: 0 } as Body), phase: z.look * 6, px: z.x, pz: z.z, seen: true, r: 0, g: 0, b: 0, probe: 0 }));
      b.seen = true;
      const before = Math.sin(b.phase);
      b.phase += dt * Math.min(z.moved, 5) * (z.gait === "walk" ? 3.6 : 2.7);
      if (z.state !== "dead" && Math.sign(before) !== Math.sign(Math.sin(b.phase))) this.onStep(z.x, z.z);
      const goal = this.goal(z, b), k = 1 - Math.exp(-dt * (z.state === "dead" ? 30 : 13));
      for (const key of KEYS) b.pose[key] += (goal[key] - b.pose[key]) * k;
      b.probe -= dt;
      if (b.probe <= 0) {
        b.probe = 0.12 + z.look * 0.08;
        const old = { r: b.r, g: b.g, b: b.b }, fresh = b.r + b.g === 0;
        this.baker.sample(z.x, 1.2 + z.y, z.z, null, b);
        if (!fresh) { b.r = (b.r + old.r) / 2; b.g = (b.g + old.g) / 2; b.b = (b.b + old.b) / 2; }
      }
      const p = b.pose, s = 0.96 + z.look * 0.09;
      const x = b.px + (z.x - b.px) * alpha, zz = b.pz + (z.z - b.pz) * alpha;
      q.setFromEuler(eu.set(0, z.yaw, 0));
      this.root.compose(v3.set(x, z.y + p.y, zz), q, new THREE.Vector3(s, s, s));
      const root = this.local(this.root, 0, 0.05, 0, p.pitch, 0, 0, new THREE.Matrix4());
      this.local(root, 0, 0.83, 0, 0, 0, 0, this.hips);
      this.local(this.hips, 0, 0.04, 0, p.lean, p.twist, 0, this.chest);
      const coat = COAT[Math.floor(z.look * 97) % COAT.length], skin = SKIN[Math.floor(z.look * 53) % SKIN.length];
      c.setHex(coat);
      this.put("torso", this.chest, c, b);
      this.local(this.hips, 0, 0.02, 0, p.lean * 0.4, p.twist * 0.5, 0, m);
      this.put("skirt", m, c, b);
      for (const side of [-1, 1]) {
        const left = side > 0;
        c.setHex(coat);
        this.local(this.chest, side * 0.215, 0.4, 0, -(left ? p.sl : p.sr), 0, side * p.spread, m);
        this.put("armU", m, c, b);
        this.local(m, 0, -0.28, 0, -(left ? p.el : p.er), 0, 0, n);
        this.put("armL", n, c, b);
        c.setHex(skin);
        this.local(n, 0, -0.26, 0, -0.25, side * 1.2, 0, m);
        this.put("hand", m, c, b);
        c.setHex(0x23282b);
        this.local(this.hips, side * 0.095, 0, 0, -(left ? p.hl : p.hr), 0, side * 0.04, m);
        this.put("legU", m, c, b);
        this.local(m, 0, -0.42, 0, left ? p.kl : p.kr, 0, 0, n);
        c.setHex(0x14181a);
        this.put("legL", n, c, b);
      }
      if (!z.headless || z.state !== "dead") {
        this.local(this.chest, 0, 0.52, 0.02, p.neck - p.lean * 0.6, 0, p.roll, m);
        this.local(m, 0, 0.14, 0.025, 0, 0, 0, n);
        c.setHex(skin);
        this.put("head", n, c, b);
        if (z.look > 0.45) { c.setHex(coat); this.local(n, 0, 0.045, -0.01, -0.12, 0, 0, m); this.put("hat", m, c, b); }
        else { c.setHex(0x1d2a1c); this.local(n, 0, 0.12, 0, 0, z.look * 9, 0, m); this.put("weed", m, c, b); }
        if (z.state !== "dead") {
          if (fury) c.setRGB(4, 0.8, 0.3);
          else if (z.gait === "sprint") c.setRGB(4.5, 2, 0.5);
          else c.setRGB(1.6, 3.6, 3.4);
          this.put("eyes", n, c, b);
        }
      }
      c.setHex(0x26341f);
      this.local(this.chest, 0, 0.46, 0, 0, z.look * 5, 0, m);
      this.put("weed", m, c, b);
    }
    for (const [id, b] of this.bodies) if (!b.seen) this.bodies.delete(id);
    for (const [k, mesh] of Object.entries(this.mesh) as [PartName, THREE.InstancedMesh][]) {
      mesh.count = Math.min(this.count[k], mesh.instanceMatrix.count);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      const a = mesh.geometry.attributes.bake;
      if (a) a.needsUpdate = true;
    }
  }

  clear(): void { this.bodies.clear(); }
}
