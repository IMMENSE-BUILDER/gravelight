import * as THREE from "three";
import type { Tier } from "../sim/balance";
import type { Sim } from "../sim/sim";
import { gunModel, gunSpec, type GunModel, type GunSpec } from "./guns";
import { flesh, pulse, solid, TIER_GLOW } from "./kit";
import { join, sculpt, type Clay, type Stuff, type V3 } from "./sculpt";
import { flare } from "./textures";

const GLOVE: Stuff = { color: [0.034, 0.021, 0.013], rough: 0.62 };
const SEAM: Stuff = { color: [0.02, 0.012, 0.008], rough: 0.7 };
const SKIN: Stuff = { color: [0.27, 0.145, 0.095], rough: 0.5 };
const NAIL: Stuff = { color: [0.33, 0.21, 0.16], rough: 0.32 };
const OIL: Stuff = { color: [0.2, 0.11, 0.02], rough: 0.4, cloth: 1 };
const CUFF: Stuff = { color: [0.022, 0.027, 0.03], rough: 0.7, cloth: 0.5 };
const BRASS: Stuff = { color: [0.55, 0.36, 0.13], rough: 0.3, metal: 0.9 };

/** A fingerless-gloved finger through four points. */
const finger = (p: readonly V3[], r: number): Clay[] => {
  const tip = p[3], d = new THREE.Vector3(tip[0] - p[2][0], tip[1] - p[2][1], tip[2] - p[2][2]).multiplyScalar(0.25);
  return [
    { a: p[0], b: p[1], ra: r * 1.14, rb: r * 1.08, k: 0.007, stuff: GLOVE },
    { a: p[1], b: [(p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2, (p[1][2] + p[2][2]) / 2], ra: r * 1.1, rb: r * 1.1, k: 0.003, stuff: SEAM },
    { a: p[1], b: p[2], ra: r, rb: r * 0.92, k: 0.003, stuff: SKIN },
    { a: p[2], b: tip, ra: r * 0.92, rb: r * 0.78, k: 0.003, stuff: SKIN },
    { a: [tip[0] - d.x, tip[1] - d.y, tip[2] - d.z], b: tip, ra: r * 0.72, rb: r * 0.74, k: 0.002, stuff: NAIL },
  ];
};

/** A sleeve from the wrist back along the forearm, with a rubber cuff. */
function sleeve(w: V3, e: V3): ReturnType<typeof sculpt> {
  const m = (t: number, dy = 0): V3 => [w[0] + (e[0] - w[0]) * t, w[1] + (e[1] - w[1]) * t + dy, w[2] + (e[2] - w[2]) * t];
  return sculpt([
    { a: m(0.0), b: m(0.13), ra: 0.031, rb: 0.034, stuff: CUFF },
    { a: m(0.13), b: m(0.19), ra: 0.041, rb: 0.042, k: 0.003, stuff: OIL },
    { a: m(0.17), b: m(1), ra: 0.037, rb: 0.058, k: 0.006, stuff: OIL },
    { a: m(0.155, 0.041), b: m(0.158, 0.041), ra: 0.006, rb: 0.006, k: 0.001, stuff: BRASS },
  ], 0.0085, 0.0028);
}

/** Right hand round a grip that stands along y, trigger finger forward. */
function fist(): THREE.BufferGeometry {
  const clay: Clay[] = [
    { a: [0.021, -0.034, 0.014], b: [0.021, 0.026, 0.016], ra: 0.021, rb: 0.02, stuff: GLOVE },
    { a: [0.028, -0.03, -0.008], b: [0.03, 0.028, -0.006], ra: 0.0135, rb: 0.014, k: 0.012, stuff: GLOVE },
    { a: [0.012, 0.004, 0.034], b: [0.02, -0.036, 0.038], ra: 0.019, rb: 0.021, k: 0.018, stuff: GLOVE },
    { a: [0.018, -0.036, 0.034], b: [0.03, -0.064, 0.078], ra: 0.024, rb: 0.026, k: 0.02, stuff: GLOVE },
    { a: [0.008, 0.03, 0.032], b: [-0.015, 0.038, 0.022], ra: 0.0145, rb: 0.012, k: 0.012, stuff: GLOVE },
    { a: [-0.015, 0.038, 0.022], b: [-0.021, 0.039, -0.004], ra: 0.0118, rb: 0.0104, k: 0.004, stuff: SKIN },
    { a: [-0.021, 0.039, -0.004], b: [-0.021, 0.037, -0.017], ra: 0.0102, rb: 0.0084, k: 0.003, stuff: SKIN },
  ];
  for (let i = 0; i < 3; i++) { const y = 0.011 - i * 0.0205; clay.push(...finger([[0.031, y + 0.004, -0.006], [0.024, y, -0.034], [-0.006, y - 0.002, -0.04], [-0.02, y - 0.002, -0.022]], 0.0098 - i * 0.0005)); }
  clay.push(...finger([[0.031, 0.029, -0.005], [0.026, 0.036, -0.036], [0.012, 0.034, -0.054], [0.0, 0.032, -0.05]], 0.0094));
  return solid(join([{ s: sculpt(clay, 0.0036) }, { s: sleeve([0.032, -0.068, 0.085], [0.09, -0.24, 0.42]) }]));
}

/** Left hand wrapped over the front of the right fist. */
function cup(): THREE.BufferGeometry {
  const clay: Clay[] = [
    { a: [-0.036, -0.036, 0.014], b: [-0.036, 0.02, 0.012], ra: 0.019, rb: 0.018, stuff: GLOVE },
    { a: [-0.04, -0.034, -0.014], b: [-0.041, 0.018, -0.016], ra: 0.013, rb: 0.0135, k: 0.014, stuff: GLOVE },
    { a: [-0.034, -0.04, 0.02], b: [-0.055, -0.076, 0.06], ra: 0.022, rb: 0.026, k: 0.02, stuff: GLOVE },
    { a: [-0.034, 0.02, 0.016], b: [-0.032, 0.036, -0.004], ra: 0.0135, rb: 0.012, k: 0.012, stuff: GLOVE },
    { a: [-0.032, 0.036, -0.004], b: [-0.027, 0.04, -0.034], ra: 0.0112, rb: 0.0088, k: 0.004, stuff: SKIN },
  ];
  for (let i = 0; i < 4; i++) { const y = 0.014 - i * 0.0185; clay.push(...finger([[-0.041, y + 0.003, -0.016], [-0.03, y, -0.05], [0.004, y - 0.001, -0.058], [0.027, y - 0.001, -0.044]], 0.0096 - i * 0.0004)); }
  return solid(join([{ s: sculpt(clay, 0.0036) }, { s: sleeve([-0.059, -0.082, 0.067], [-0.17, -0.27, 0.4]) }]));
}

/** Left hand under a barrel that runs along z. */
function fore(): THREE.BufferGeometry {
  const clay: Clay[] = [
    { a: [-0.006, -0.041, 0.03], b: [-0.004, -0.042, -0.03], ra: 0.0165, rb: 0.0155, stuff: GLOVE },
    { a: [-0.02, -0.036, 0.03], b: [-0.016, -0.038, -0.024], ra: 0.016, rb: 0.015, k: 0.014, stuff: GLOVE },
    { a: [-0.014, -0.044, 0.036], b: [-0.046, -0.08, 0.082], ra: 0.023, rb: 0.026, k: 0.02, stuff: GLOVE },
    { a: [-0.022, -0.036, 0.024], b: [-0.037, -0.016, 0.004], ra: 0.0145, rb: 0.012, k: 0.012, stuff: GLOVE },
    { a: [-0.037, -0.016, 0.004], b: [-0.0365, 0.006, -0.016], ra: 0.0112, rb: 0.0088, k: 0.004, stuff: SKIN },
  ];
  for (let i = 0; i < 4; i++) { const z = 0.027 - i * 0.02; clay.push(...finger([[0.006, -0.044, z], [0.031, -0.031, z - 0.002], [0.0385, -0.006, z - 0.004], [0.03, 0.013, z - 0.006]], 0.0094 + (i === 3 ? 0 : 0.0004))); }
  return solid(join([{ s: sculpt(clay, 0.0036) }, { s: sleeve([-0.052, -0.087, 0.09], [-0.2, -0.3, 0.4]) }]));
}

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
/** Eases through [time, value] keys. */
const track = (t: number, keys: readonly (readonly [number, number])[]): number => {
  for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * smooth((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  return keys[keys.length - 1][1];
};

/** First-person gun and gloved arms, drawn in their own scene so they never clip into walls. */
export class Hands {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private readonly rig = new THREE.Group();
  private readonly models = new Map<string, GunModel>();
  private readonly right: THREE.Mesh;
  private readonly cup: THREE.Mesh;
  private readonly fore: THREE.Mesh;
  private readonly hemi = new THREE.HemisphereLight(0xbfd4e6, 0x3a2c20, 1);
  private readonly key = new THREE.DirectionalLight(0xffffff, 1);
  private readonly rim = new THREE.DirectionalLight(0x9fc4e0, 1);
  private readonly spark: THREE.Sprite;
  private readonly glint = new THREE.PointLight(0xffb268, 0, 2);
  private spec: GunSpec = gunSpec("warden");
  /** Recoil springs: back, up, roll and sideways, each with its speed. */
  private readonly kick = [0, 0, 0, 0];
  private readonly speed = [0, 0, 0, 0];
  private cycle = 1;
  private cycleLen = 0.1;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  private sprint = 0;
  private strafe = 0;
  private land = 0;
  private tip = 0;
  private lx = 0;
  private lz = 0;
  private flashT = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor() {
    const mat = flesh();
    this.right = new THREE.Mesh(fist(), mat);
    this.cup = new THREE.Mesh(cup(), mat);
    this.fore = new THREE.Mesh(fore(), mat);
    this.spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: flare(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    this.key.position.set(-0.5, 1, 0.35);
    this.rim.position.set(0.9, 0.5, -0.9);
    this.rig.add(this.right, this.cup, this.fore, this.spark, this.glint);
    this.scene.add(this.rig, this.hemi, this.key, this.rim);
  }

  private get(id: Sim["held"]["def"]["id"], tier: Tier): GunModel {
    const key = id + tier;
    let m = this.models.get(key);
    if (!m) { m = gunModel(id, tier); this.models.set(key, m); this.rig.add(m.group); }
    return m;
  }

  fire(recoil: number, tier: Tier, interval = 0.1): void {
    const r = Math.random() - 0.5, k = Math.min(recoil, 4.5);
    this.speed[0] += 1.1 + k * 0.62;
    this.speed[1] += 1.5 + k * 1.75;
    this.speed[2] += r * (5 + k * 2.4);
    this.speed[3] += r * (1.2 + k * 0.5);
    this.cycle = 0;
    this.cycleLen = this.pumps ? Math.min(0.62, interval * 0.76) : 0.085;
    const m = this.spark.material;
    m.rotation = Math.random() * 6.28;
    m.color.set(TIER_GLOW[tier]).multiplyScalar(4.3);
    this.spark.scale.setScalar(0.11 + k * 0.028 + Math.random() * 0.04);
    this.glint.color.set(TIER_GLOW[tier]);
    this.glint.intensity = 0.9;
    this.flashT = 0.045;
  }

  update(dt: number, sim: Sim, dx: number, dy: number, light: { r: number; g: number; b: number }): void {
    const g = sim.held, p = sim.player, spec = (this.spec = gunSpec(g.def.id)), m = this.get(g.def.id, g.tier);
    for (const x of this.models.values()) x.group.visible = x === m;
    pulse.value = sim.time;

    for (let n = 0; n < 3; n++) {
      const h = Math.min(dt, 0.05) / 3;
      for (const [i, [k, c]] of [[230, 21], [190, 17], [210, 13], [160, 15]].entries()) { this.speed[i] += (-this.kick[i] * k - this.speed[i] * c) * h; this.kick[i] += this.speed[i] * h; }
    }
    this.cycle = Math.min(1, this.cycle + dt / this.cycleLen);
    this.flashT -= dt;
    this.spark.material.opacity = this.flashT > 0 ? 1 : 0;
    this.glint.intensity *= Math.exp(-dt * 26);
    const s = Math.min(1, dt * 9), t = sim.time;
    this.swayX += (Math.max(-0.07, Math.min(0.07, dx * 0.9)) - this.swayX) * s;
    this.swayY += (Math.max(-0.055, Math.min(0.055, dy * 0.9)) - this.swayY) * s;
    const run = p.sprinting && p.moving > 4 ? 1 : 0;
    this.sprint += (run - this.sprint) * Math.min(1, dt * (run ? 8 : 13));
    if (dt > 0) {
      const side = ((p.x - this.lx) * Math.cos(p.yaw) - (p.z - this.lz) * Math.sin(p.yaw)) / Math.max(dt, 0.004);
      this.strafe += (Math.max(-1, Math.min(1, side / 4.3)) - this.strafe) * Math.min(1, dt * 7);
      this.lx = p.x; this.lz = p.z;
    }
    this.land += ((p.moving > 0.5 ? 1 : 0) - this.land) * Math.min(1, dt * 7);
    this.bob += dt * p.moving * 2.05;
    const a = smooth(p.ads), still = 1 - a * 0.9, hip = spec.hip, run2 = smooth(this.sprint);
    const amp = Math.min(1, p.moving / 4) * still * this.land, sn = Math.sin(this.bob), dip = Math.cos(this.bob * 2);
    // Aiming passes through a small arc so the gun swings up instead of sliding.
    const arc = Math.sin(a * Math.PI);
    let x = hip[0] * (1 - a), y = hip[1] + (-spec.sight - hip[1]) * a - arc * 0.012, z = hip[2] + (spec.aimZ - hip[2]) * a + arc * 0.02;
    let rx = this.swayY * 1.1 * still, ry = this.swayX * 1.15 * still + 0.035 * (1 - a), rz = this.swayX * 0.9 * still - 0.045 * (1 - a) - this.strafe * 0.05 * still - arc * 0.09;
    x += sn * 0.0075 * amp + this.swayX * 0.3 * still - this.strafe * 0.006 * still;
    y += dip * 0.0058 * amp + this.swayY * 0.3 * still + Math.sin(t * 1.5) * 0.0018 * still;
    rz += sn * 0.012 * amp; rx += Math.sin(t * 1.5 + 0.7) * 0.004 * still + dip * 0.006 * amp;
    // Sprinting carries the gun across the chest and pumps it with the arms.
    x += run2 * (-0.035 + sn * 0.022); y += run2 * (-0.012 + dip * 0.016); z += run2 * 0.0;
    ry += run2 * (0.82 + sn * 0.07); rx += run2 * (0.12 + dip * 0.035); rz += run2 * (0.34 + sn * 0.05);
    // Recoil.
    const kb = 1 - a * 0.42;
    z += this.kick[0] * 0.55 * kb; rx += this.kick[1] * 0.52 * (1 - a * 0.68); rz += this.kick[2] * 0.22 * kb; ry += this.kick[3] * 0.25 * kb;
    y += this.kick[1] * 0.04 * kb;

    let slide = 0, magOut = 0, magIn = true, grab = 0, open = 0;
    const cyc = this.cycle, pump = this.pumps;
    if (pump) {
      const c = track(cyc, [[0, 0], [0.34, 0], [0.55, 1], [0.66, 1], [0.9, 0]]);
      slide = c;
      rx += c * 0.07 * still; rz += c * 0.09 * still; y -= c * 0.01 * still;
    } else slide = cyc < 0.35 ? cyc / 0.35 : 1 - (cyc - 0.35) / 0.65;
    if (g.mag === 0 && !pump && sim.action !== "reload") slide = Math.max(slide, 0.85);

    const k = Math.min(1, sim.actionT / sim.actionLen);
    if (sim.action === "reload") {
      if (g.def.perShell) {
        const push = track(k, [[0, 0], [0.3, 0.25], [0.55, 1], [0.7, 1], [1, 0]]);
        rx += 0.26 + push * 0.035; rz += 0.52; ry += 0.1; y += 0.035; x -= 0.045; z -= 0.04; grab = 1; open = push;
      } else {
        const lift = track(k, [[0, 0], [0.13, 1], [0.8, 1], [1, 0]]), slap = track(k, [[0, 0], [0.62, 0], [0.66, 1], [0.76, 0]]), tug = track(k, [[0, 0], [0.76, 0], [0.84, 1], [0.92, 0]]);
        rx += lift * 0.34 - slap * 0.05 + tug * 0.05; rz += lift * 0.42 - tug * 0.12; ry += lift * 0.16; x -= lift * 0.05; y += lift * 0.05; z -= lift * 0.05; y += slap * 0.014; z += tug * 0.014;
        magOut = track(k, [[0, 0], [0.16, 0], [0.32, 1], [0.44, 1], [0.62, 0]]);
        magIn = magOut < 0.94;
        grab = track(k, [[0, 0], [0.13, 1], [0.7, 1], [0.8, 0]]);
        slide = k < 0.78 && g.mag === 0 ? 0.85 : tug;
      }
    }
    if (sim.action === "swap") {
      const down = sim.actionLen > 0.4 ? smooth(k) : 1 - smooth(k);
      y -= down * 0.34; rx -= down * 0.75; rz += down * 0.5; x += down * 0.05;
    }
    let bash = 0;
    if (sim.action === "melee") {
      const back = track(k, [[0, 0], [0.14, 1], [0.32, 0]]);
      bash = track(k, [[0, 0], [0.14, 0], [0.34, 1], [0.5, 0.9], [1, 0]]);
      x += back * 0.05 - bash * 0.2; z += back * 0.05 - bash * 0.17; y += bash * 0.075 - back * 0.02;
      ry += bash * 1.25 - back * 0.25; rz += bash * 0.75 - back * 0.3; rx += bash * 0.22 + back * 0.12;
    }
    this.rig.position.set(x, y, z);
    this.rig.rotation.set(rx, ry, rz, "YXZ");
    m.slide.position.z = slide * spec.travel;
    m.mag.position.set(0, -magOut * 0.26, magOut * 0.05);
    m.mag.rotation.x = magOut * 0.25;
    m.mag.visible = magIn;
    const b = spec.breech, load = sim.action === "reload" ? 1 : 0;
    this.tip += (load - this.tip) * Math.min(1, dt * 14);
    if (b) {
      const t = -b.tilt * this.tip, c = Math.cos(t), s = Math.sin(t), [, hy, hz] = b.hinge;
      m.slide.rotation.x = t;
      m.slide.position.set(0, hy - hy * c + hz * s, hz - hy * s - hz * c + slide * spec.travel * (1 - this.tip));
      m.mag.visible = load > 0 && k < 0.62;
      m.mag.rotation.x = -b.tilt * open;
      m.mag.position.set(b.load[0], b.load[1] - (1 - open) * 0.22, b.load[2] + (1 - open) * 0.12);
    }

    this.right.position.set(...spec.grip as [number, number, number]);
    this.right.rotation.x = -spec.lean;
    const carry = spec.action === "pump" ? slide * spec.travel : 0;
    this.at.set(...spec.support as [number, number, number]);
    this.at.z += carry;
    const hold = spec.hold === "cup" ? this.cup : this.fore;
    // Reloading always uses the wrapped hand: it pulls the magazine or feeds shells.
    const take = grab > 0.5 ? this.cup : hold;
    if (grab > 0) {
      if (b) this.tmp.copy(m.mag.position).setZ(m.mag.position.z + 0.035);
      else if (g.def.perShell) this.tmp.set(-0.012, -0.05 - (1 - open) * 0.17, 0.0 + (1 - open) * 0.1);
      else { const h = spec.mag ?? [0.004, -0.115, spec.hold === "cup" ? 0.052 : -0.085]; this.tmp.set(h[0], h[1] - magOut * 0.26, h[2] + magOut * 0.05); }
      if (magOut >= 0.94) this.tmp.y -= 0.03;
      this.at.lerp(this.tmp, smooth(grab));
    }
    this.at.y -= bash * 0.14; this.at.x -= bash * 0.05;
    this.cup.visible = take === this.cup;
    this.fore.visible = take === this.fore;
    take.position.copy(this.at);
    take.rotation.set(take === this.cup ? -spec.lean * (1 - grab) + grab * 0.12 : 0, 0, grab * 0.2 + bash * 0.4);
    this.spark.position.set(...spec.muzzle as [number, number, number]).z -= 0.02;
    this.glint.position.set(spec.muzzle[0] - 0.05, spec.muzzle[1] + 0.08, Math.max(spec.muzzle[2], -0.35) + 0.05);

    const f = this.glint.intensity * 0.12;
    this.hemi.color.setRGB(0.1 + light.r * 1.05, 0.13 + light.g * 1.05, 0.17 + light.b * 1.05);
    this.hemi.groundColor.setRGB(0.03 + light.r * 0.35, 0.034 + light.g * 0.3, 0.04 + light.b * 0.28);
    this.key.color.setRGB(0.12 + light.r * 1.5 + f, 0.14 + light.g * 1.45, 0.17 + light.b * 1.4);
    this.rim.color.setRGB(0.12 + light.r * 0.5, 0.2 + light.g * 0.55, 0.27 + light.b * 0.6);
    this.hemi.intensity = 1.5;
    this.key.intensity = 1.6;
    this.rim.intensity = 1.2;
    this.scene.environmentIntensity = 0.32 + (light.r + light.g + light.b) * 0.75;
  }

  /** A point given in gun space, in the world. Used for flashes, smoke and spent cases. */
  world(cam: THREE.PerspectiveCamera, p: V3, out = new THREE.Vector3()): THREE.Vector3 {
    this.rig.updateMatrixWorld();
    return cam.localToWorld(this.rig.localToWorld(out.set(p[0], p[1], p[2])));
  }
  muzzle(cam: THREE.PerspectiveCamera): THREE.Vector3 { return this.world(cam, this.spec.muzzle); }
  eject(cam: THREE.PerspectiveCamera): THREE.Vector3 | null { return this.spec.eject && this.world(cam, this.spec.eject); }
  /** Worked by hand between shots. */
  get pumps(): boolean { return this.spec.action === "pump" || this.spec.action === "hand"; }
}
