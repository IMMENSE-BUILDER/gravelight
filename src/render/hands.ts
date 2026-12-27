import * as THREE from "three";
import type { Tier, WeaponId } from "../sim/balance";
import type { Sim } from "../sim/sim";
import { ARSENAL_AIM, ARSENAL_HIP, TIER_GLOW } from "./arsenal";
import { gunModel, type GunModel } from "./guns";
import { softDot } from "./textures";

const HIP: Record<WeaponId, [number, number, number]> = { warden: [0.13, -0.135, -0.4], harrier: [0.135, -0.15, -0.36], breaker: [0.135, -0.145, -0.34], ...ARSENAL_HIP };
const AIM_Z: Record<WeaponId, number> = { warden: -0.4, harrier: -0.42, breaker: -0.42, ...ARSENAL_AIM };

/** First-person gun and gloved arms, drawn in their own scene so they never clip into walls. */
export class Hands {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private readonly rig = new THREE.Group();
  private readonly models = new Map<string, GunModel>();
  private readonly right: THREE.Group;
  private readonly left: THREE.Group;
  private readonly hemi = new THREE.HemisphereLight(0xbfd4e6, 0x3a2c20, 1);
  private readonly key = new THREE.DirectionalLight(0xffffff, 1);
  private readonly spark: THREE.Sprite;
  private readonly glint = new THREE.PointLight(0xffb268, 0, 2);
  private model!: GunModel;
  private kick = 0;
  private kickVel = 0;
  private slide = 0;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  private sprint = 0;
  private readonly muzzleWorld = new THREE.Vector3();

  constructor() {
    const glove = new THREE.MeshStandardMaterial({ color: 0x33302b, roughness: 0.75 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b3a40, roughness: 0.85 });
    const arm = (side: number) => {
      const g = new THREE.Group();
      const add = (geo: THREE.BufferGeometry, m: THREE.Material) => g.add(new THREE.Mesh(geo, m));
      add(new THREE.CapsuleGeometry(0.03, 0.034, 6, 12).scale(1, 1, 0.82), glove);
      for (let i = 0; i < 4; i++) add(new THREE.CapsuleGeometry(0.0098, 0.032, 4, 8).rotateX(Math.PI / 2 - 0.3).translate(side * -0.026, 0.028 - i * 0.018, -0.024), glove);
      add(new THREE.CapsuleGeometry(0.0115, 0.03, 4, 8).rotateX(1.2).translate(side * 0.022, 0.034, -0.016), glove);
      const fore = new THREE.CylinderGeometry(0.036, 0.056, 0.4, 16, 4).translate(0, -0.23, 0);
      add(fore, sleeve);
      add(new THREE.TorusGeometry(0.037, 0.009, 8, 18).rotateX(Math.PI / 2).translate(0, -0.035, 0), sleeve);
      return g;
    };
    this.right = arm(1);
    this.left = arm(-1);
    this.spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: new THREE.Color(5, 3, 1.4), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, opacity: 0 }));
    this.key.position.set(-0.4, 1, 0.5);
    this.rig.add(this.right, this.left, this.spark, this.glint);
    this.scene.add(this.rig, this.hemi, this.key);
  }

  fire(recoil: number, tier: Tier): void {
    this.kickVel += 1.1 + recoil * 0.45;
    this.slide = 1;
    const m = this.spark.material as THREE.SpriteMaterial;
    m.opacity = 1;
    m.rotation = Math.random() * 6;
    m.color.set(TIER_GLOW[tier]).multiplyScalar(5);
    this.spark.scale.setScalar(0.13 + recoil * 0.025 + Math.random() * 0.05);
    this.glint.intensity = 1.6;
  }

  update(dt: number, sim: Sim, dx: number, dy: number, light: { r: number; g: number; b: number }): void {
    const g = sim.held, id = g.def.id, key = id + g.tier, p = sim.player;
    let m = this.models.get(key);
    if (!m) { m = gunModel(id, g.tier); this.models.set(key, m); this.rig.add(m.group); }
    for (const x of this.models.values()) x.group.visible = x === m;
    this.model = m;

    // Small slices keep the spring stable at low frame rates.
    for (let n = Math.ceil(dt * 60), h = dt / Math.max(1, n); n > 0; n--) {
      this.kickVel += (-this.kick * 260 - this.kickVel * 24) * h;
      this.kick += this.kickVel * h;
    }
    this.slide = Math.max(0, this.slide - dt * (id === "breaker" || id === "longwatch" ? 1.6 : 13));
    const sp = this.spark.material as THREE.SpriteMaterial;
    sp.opacity = Math.max(0, sp.opacity - dt * 22);
    this.glint.intensity *= Math.exp(-dt * 26);
    const s = Math.min(1, dt * 9);
    this.swayX += (Math.max(-0.06, Math.min(0.06, dx * 0.9)) - this.swayX) * s;
    this.swayY += (Math.max(-0.05, Math.min(0.05, dy * 0.9)) - this.swayY) * s;
    this.sprint += ((p.sprinting && p.moving > 4 ? 1 : 0) - this.sprint) * Math.min(1, dt * 9);
    this.bob += dt * p.moving * 2.05;
    const a = p.ads * p.ads * (3 - 2 * p.ads), hip = HIP[id], still = 1 - a * 0.88;
    const amp = Math.min(1, p.moving / 4) * still * (1 + this.sprint);
    let x = hip[0] * (1 - a), y = hip[1] + (-m.sight - hip[1]) * a, z = hip[2] + (AIM_Z[id] - hip[2]) * a;
    x += Math.sin(this.bob) * 0.0085 * amp + this.swayX * 0.35 * still;
    y += -Math.abs(Math.cos(this.bob)) * 0.01 * amp + this.swayY * 0.3 * still + Math.sin(sim.time * 1.6) * 0.0016 * still;
    let rx = this.kick * 0.055 * (1 - a * 0.55) + this.swayY * still, ry = this.swayX * still + this.sprint * 0.75, rz = this.swayX * 0.8 * still + this.sprint * 0.25;
    z += this.kick * 0.03;
    y -= this.sprint * 0.055;
    x -= this.sprint * 0.04;
    let mag = 0, melee = 0, reach = 0;
    const k = Math.min(1, sim.actionT / sim.actionLen), hump = Math.sin(Math.PI * k);
    if (sim.action === "reload") {
      if (g.def.perShell) { rx += 0.34; rz += 0.42; y -= 0.01; reach = hump; }
      else {
        const lift = Math.min(1, k * 5, (1 - k) * 6);
        rx += lift * 0.4; rz += lift * 0.45; y -= lift * 0.012;
        mag = k < 0.18 ? 0 : k < 0.36 ? (k - 0.18) / 0.18 : k < 0.52 ? 1 : k < 0.7 ? 1 - (k - 0.52) / 0.18 : 0;
        reach = mag;
        if (k > 0.78 && k < 0.9) this.slide = 1;
      }
    }
    if (sim.action === "swap") { const down = sim.actionLen > 0.4 ? k : 1 - k; y -= down * 0.3; rx -= down * 0.7; }
    if (sim.action === "melee") { melee = hump; x -= hump * 0.1; z -= hump * 0.15; ry += hump * 1.05; rz -= hump * 0.45; y += hump * 0.035; }
    this.rig.position.set(x, y, z);
    this.rig.rotation.set(rx, ry, rz, "YXZ");
    m.slide.position.z = this.slide * (id === "breaker" || id === "longwatch" ? Math.sin(Math.min(1, this.slide) * Math.PI) * 0.085 : 0.034);
    m.mag.position.set(0, -mag * 0.24, mag * 0.05);
    m.mag.visible = mag < 0.93;
    this.right.position.set(0.004, id === "warden" ? -0.062 : -0.05, id === "breaker" ? 0.1 : id === "warden" ? 0.038 : 0.078);
    this.right.rotation.set(0.95, -0.16, 0.12);
    this.left.position.copy(m.support).add(new THREE.Vector3(-0.018, -0.026, m.slide.position.z * (id === "breaker" ? 1 : 0)));
    if (reach) this.left.position.lerp(new THREE.Vector3(-0.03, -0.2 - reach * 0.06, 0.02), reach * 0.85);
    if (melee) this.left.position.y -= melee * 0.1;
    this.left.rotation.set(1.02, 0.45, -0.38);
    this.spark.position.copy(m.muzzle);
    this.glint.position.copy(m.muzzle).add(new THREE.Vector3(0, 0.06, 0.1));

    const l = 1.7 + this.glint.intensity * 0.4;
    this.hemi.color.setRGB(0.12 + light.r * l, 0.14 + light.g * l, 0.17 + light.b * l);
    this.hemi.groundColor.setRGB(0.05 + light.r * 0.5, 0.05 + light.g * 0.45, 0.06 + light.b * 0.4);
    this.key.color.setRGB(0.1 + light.r * 1.5, 0.12 + light.g * 1.5, 0.16 + light.b * 1.5);
    this.hemi.intensity = 2.1;
    this.key.intensity = 2.4;
  }

  /** Muzzle position in the world, for lights and smoke. */
  muzzle(cam: THREE.PerspectiveCamera): THREE.Vector3 {
    this.rig.updateMatrixWorld();
    this.muzzleWorld.copy(this.model?.muzzle ?? new THREE.Vector3(0, 0, -0.5));
    return cam.localToWorld(this.rig.localToWorld(this.muzzleWorld));
  }
}
