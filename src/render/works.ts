import * as THREE from "three";
import { OBJECTIVE } from "../sim/balance";
import { groundAt, type GameMap } from "../sim/map";
import type { Sim } from "../sim/sim";
import { fuse } from "./fuse";
import type { SurfaceName } from "./textures";

type Mats = Record<SurfaceName, THREE.MeshStandardMaterial>;
export interface Kit {
  /** Gives a loose mesh the baked light found at a point. */
  baked(geo: THREE.BufferGeometry, x: number, y: number, z: number, n: [number, number, number] | null): THREE.BufferGeometry;
  halo(x: number, y: number, z: number, color: number, size: number, opacity: number): THREE.Sprite;
}
const ease = (k: number) => k * k * (3 - 2 * k);
const DOCK = { x: 34.4, z: -38.35 };

/** Moving parts of the objectives and traps. Reads the simulation every frame and keeps no rules of its own. */
export class Works {
  readonly group = new THREE.Group();
  readonly boat = new THREE.Group();
  private readonly fuses: { mesh: THREE.Group; glow: THREE.Sprite; group: number; spot: number }[] = [];
  private readonly sockets: THREE.Mesh[] = [];
  private readonly mainLamp: THREE.MeshBasicMaterial;
  private readonly lever: THREE.Mesh;
  private readonly aerial = new THREE.Group();
  private readonly drum: THREE.Mesh;
  private readonly consoleGlow: THREE.Sprite;
  private readonly fires: { flames: THREE.Sprite[]; mark: THREE.Sprite; y: number }[] = [];
  private readonly traps: { lamp: THREE.MeshBasicMaterial; arcs?: THREE.LineSegments; puffs?: THREE.Sprite[] }[] = [];
  private leaving = 0;

  constructor(private readonly map: GameMap, private readonly mats: Mats, private readonly kit: Kit) {
    this.mainLamp = new THREE.MeshBasicMaterial();
    this.lever = this.breaker();
    this.fusesOut();
    this.drum = this.winch();
    this.consoleGlow = kit.halo(map.console.x, 1.35, map.console.z - 0.2, 0x58e8d4, 1.1, 0);
    for (const b of map.beacons) {
      const y = groundAt(map, b.x, b.z) + 1.1;
      this.fires.push({
        y,
        mark: kit.halo(b.x, y + 0.25, b.z, 0x9fe8ff, 0.7, 0),
        flames: [0, 1, 2, 3].map((i) => kit.halo(b.x, y, b.z, i ? 0xff7a28 : 0xff5a18, i ? 0.7 : 2.6, 0)),
      });
    }
    this.trapParts();
    this.cutter();
    fuse(this.aerial);
    fuse(this.boat);
    for (const f of this.fuses) fuse(f.mesh);
    fuse(this.group, [this.aerial, this.lever, this.drum, ...this.fuses.map((f) => f.mesh)]);
    this.group.add(this.boat);
  }

  private part(to: THREE.Object3D, geo: THREE.BufferGeometry, mat: SurfaceName, at: THREE.Vector3Tuple, light: THREE.Vector3Tuple, n: [number, number, number] | null = null): THREE.Mesh {
    const m = new THREE.Mesh(this.kit.baked(geo, ...light, n), this.mats[mat]);
    m.position.set(...at);
    m.castShadow = true;
    to.add(m);
    return m;
  }

  private breaker(): THREE.Mesh {
    const b = this.map.breaker, g = new THREE.Group(), l: THREE.Vector3Tuple = [b.x, 1.4, b.z + 0.6], n: [number, number, number] = [0, 0, 1];
    g.position.set(b.x, 0, b.z);
    this.part(g, new THREE.BoxGeometry(1, 1.15, 0.16), "iron", [0, 1.45, 0], l, n);
    this.part(g, new THREE.BoxGeometry(0.86, 0.95, 0.04), "hull", [0, 1.45, 0.09], l, n);
    for (let i = 0; i < 3; i++) {
      const x = -0.27 + i * 0.27;
      for (const y of [1.36, 1.72]) this.part(g, new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12), "brass", [x, y, 0.15], l, n);
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.32, 12), new THREE.MeshBasicMaterial({ color: 0xffb648 }));
      glass.position.set(x, 1.54, 0.15);
      g.add(glass);
      this.sockets.push(glass);
    }
    const lever = this.part(g, new THREE.BoxGeometry(0.06, 0.3, 0.06).translate(0, 0.13, 0), "brass", [0.2, 1.08, 0.16], l, n);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), this.mainLamp);
    lamp.position.set(-0.22, 1.12, 0.12);
    g.add(lamp);
    this.group.add(g);
    return lever;
  }

  private fusesOut(): void {
    for (const [group, spots] of this.map.fuses.entries())
      for (const [spot, f] of spots.entries()) {
        const y = groundAt(this.map, f.x, f.z) + 0.56, mesh = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 14).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.45) }));
        mesh.add(glass);
        for (const k of [-0.17, 0.17]) this.part(mesh, new THREE.CylinderGeometry(0.062, 0.062, 0.07, 14).rotateZ(Math.PI / 2), "brass", [k, 0, 0], [f.x, y + 0.4, f.z]);
        mesh.position.set(f.x, y, f.z);
        mesh.rotation.y = 0.5;
        this.group.add(mesh);
        this.fuses.push({ mesh, group, spot, glow: this.kit.halo(f.x, y + 0.05, f.z, 0xffb648, 1.1, 0.5) });
      }
  }

  private winch(): THREE.Mesh {
    const { x, z } = this.map.winch, l: THREE.Vector3Tuple = [x, 1.4, z + 0.8];
    const g = new THREE.Group();
    g.position.set(x, 0.6, z - 0.45);
    for (const k of [-0.42, 0.42]) this.part(g, new THREE.BoxGeometry(0.08, 0.7, 0.5), "iron", [k, 0.35, 0], l);
    this.part(g, new THREE.BoxGeometry(0.5, 0.45, 0.4), "hull", [0.8, 0.23, 0], l);
    const drum = this.part(g, new THREE.CylinderGeometry(0.2, 0.2, 0.78, 18).rotateZ(Math.PI / 2), "brass", [0, 0.42, 0], l);
    const crank = new THREE.Mesh(this.kit.baked(new THREE.BoxGeometry(0.05, 0.5, 0.05), ...l, null), this.mats.iron);
    crank.position.set(-0.5, 0, 0);
    drum.add(crank);
    this.group.add(g);

    // Cross-arm with rods; it climbs the mast as the winch turns.
    const a = this.aerial, high: THREE.Vector3Tuple = [x, 6, this.map.winch.z - 1.7];
    a.position.set(29, 2.2, -7);
    this.part(a, new THREE.BoxGeometry(4.6, 0.09, 0.09), "iron", [0, 0, 1.3], high);
    this.part(a, new THREE.BoxGeometry(2.8, 0.09, 0.09), "iron", [0, 0, -1.3], high);
    for (let i = 0; i < 7; i++) this.part(a, new THREE.CylinderGeometry(0.02, 0.02, 1.9 - Math.abs(i - 3) * 0.3, 6), "brass", [-2.1 + i * 0.7, 0, 1.3], high);
    for (const k of [-1.3, 1.3]) this.part(a, new THREE.BoxGeometry(0.09, 0.09, 2.7), "iron", [k, 0, 0], high);
    this.group.add(a);
    return drum;
  }

  private trapParts(): void {
    for (const t of this.map.traps) {
      const p = t.panel, l: THREE.Vector3Tuple = [p.x + p.nx * 0.6, 1.4, p.z + p.nz * 0.6], n: [number, number, number] = [p.nx, 0, p.nz], g = new THREE.Group();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = Math.atan2(p.nx, p.nz);
      this.part(g, new THREE.BoxGeometry(0.46, 0.62, 0.14), "iron", [0, 1.4, 0], l, n);
      this.part(g, new THREE.BoxGeometry(0.06, 0.24, 0.1), "brass", [0.1, 1.34, 0.1], l, n);
      const lamp = new THREE.MeshBasicMaterial(), bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), lamp);
      bulb.position.set(-0.08, 1.56, 0.09);
      g.add(bulb);
      this.group.add(g);
      const { x0, x1, z0, z1 } = t.zone, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, at: THREE.Vector3Tuple = [cx, 0.6, cz];
      if (t.kind === "shock") {
        for (let i = 0; i <= 8; i++) this.part(this.group, new THREE.BoxGeometry(0.05, 0.03, d), "iron", [x0 + (w * i) / 8, 0.016, cz], at, [0, 1, 0]);
        for (const z of [z0, cz, z1]) this.part(this.group, new THREE.BoxGeometry(w + 0.05, 0.034, 0.07), "brass", [cx, 0.018, z], at, [0, 1, 0]);
        const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * 2 * 60), 3));
        const arcs = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 3.2, 5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
        arcs.frustumCulled = arcs.visible = false;
        this.group.add(arcs);
        this.traps.push({ lamp, arcs });
      } else {
        for (const x of [x0, x1]) {
          this.part(this.group, new THREE.CylinderGeometry(0.05, 0.05, d, 10).rotateX(Math.PI / 2), "brass", [x, 0.06, cz], at, [0, 1, 0]);
          for (let i = 0; i < 5; i++) this.part(this.group, new THREE.CylinderGeometry(0.03, 0.05, 0.1, 8), "iron", [x, 0.13, z0 + 0.4 + i * ((d - 0.8) / 4)], at);
        }
        this.traps.push({ lamp, puffs: Array.from({ length: 16 }, () => this.kit.halo(cx, 0.3, cz, 0xc8d8dc, 1, 0)) });
      }
    }
  }

  /** The relief cutter: a small motor launch with a lit wheelhouse. */
  private cutter(): void {
    const l: THREE.Vector3Tuple = [DOCK.x, 1.6, DOCK.z + 1.6], b = this.boat;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], A = 22, R = 10, L = 9.6, W = 1.55;
    for (let i = 0; i <= A; i++) {
      const u = i / A, x = -L / 2 + u * L, w = W * Math.pow(Math.min(1, u * 1.9 + 0.012), 0.62) * (u > 0.85 ? 1 - (u - 0.85) * 0.9 : 1), rise = Math.pow(1 - u, 2.4) * 0.55;
      for (let k = 0; k <= R; k++) {
        const a = (k / R) * Math.PI, y = 0.35 + rise - Math.sin(a) * (1.15 + rise * 0.6);
        pos.push(x, y, -Math.cos(a) * w * (0.86 + 0.14 * Math.abs(Math.cos(a))));
        uv.push(u * 5, (k / R) * 2.4);
      }
    }
    for (let i = 0; i < A; i++) for (let k = 0; k < R; k++) { const a = i * (R + 1) + k, c = a + R + 1; idx.push(a, a + 1, c, a + 1, c + 1, c, a, c, a + 1, a + 1, c, c + 1); }
    const hull = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)).setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    hull.setIndex(idx);
    const shell = hull.toNonIndexed();
    shell.computeVertexNormals();
    this.part(b, shell, "hull", [0, 0, 0], l);
    const deck = new THREE.Shape([new THREE.Vector2(-4.5, 0), new THREE.Vector2(-3.4, 0.95), new THREE.Vector2(-1.6, 1.4), new THREE.Vector2(3.6, 1.44), new THREE.Vector2(4.7, 1.25), new THREE.Vector2(4.7, -1.25), new THREE.Vector2(3.6, -1.44), new THREE.Vector2(-1.6, -1.4), new THREE.Vector2(-3.4, -0.95)]);
    this.part(b, new THREE.ShapeGeometry(deck).rotateX(-Math.PI / 2), "wood", [0, 0.22, 0], l, [0, 1, 0]);
    this.part(b, new THREE.BoxGeometry(0.12, 1.4, 2.5), "hull", [4.72, -0.25, 0], l);
    this.part(b, new THREE.BoxGeometry(2.4, 0.85, 1.9), "hull", [-0.5, 0.64, 0], l);
    this.part(b, new THREE.BoxGeometry(2.8, 0.12, 2.2), "wood", [-0.5, 2.05, 0], l);
    for (const x of [-1.66, -0.5, 0.66]) for (const z of [-0.9, 0.9]) this.part(b, new THREE.BoxGeometry(0.09, 1, 0.09), "wood", [x, 1.55, z], l);
    const pane = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.42, 0.24, 0.08), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    for (const [w, x, z, r] of [[2.3, -0.5, 0.93, 0], [2.3, -0.5, -0.93, 0], [1.8, -1.68, 0, Math.PI / 2]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.86), pane);
      p.position.set(x, 1.53, z);
      p.rotation.y = r;
      b.add(p);
    }
    this.part(b, new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8), "iron", [-0.2, 3.1, 0], l);
    this.part(b, new THREE.CylinderGeometry(0.17, 0.2, 0.9, 12), "iron", [0.4, 2.5, 0.5], l);
    for (const z of [-1.42, 1.42]) for (let i = 0; i < 4; i++) this.part(b, new THREE.TorusGeometry(0.2, 0.08, 8, 16), "iron", [-1.6 + i * 1.6, 0.05, z], l);
    this.part(b, new THREE.BoxGeometry(0.9, 0.5, 0.7), "wood", [3.2, 0.46, 0.4], l);
    for (const [x, y, z, c, s, o] of [[-0.2, 4.25, 0, 0xfff0c8, 1.5, 0.55], [-0.5, 1.6, 0, 0xffb45a, 3.4, 0.09], [-1.4, 2.2, 1.05, 0x46ff8a, 0.6, 0.5], [-1.4, 2.2, -1.05, 0xff4a3a, 0.6, 0.5]]) {
      const h = this.kit.halo(0, 0, 0, c, s, o);
      h.position.set(x, y, z);
      b.add(h);
    }
    b.visible = false;
  }

  reset(): void { this.leaving = 0; }

  update(dt: number, time: number, sim: Sim | null): void {
    const o = sim?.objectives, s = o?.state, stage = s?.stage ?? "power", pulse = 0.5 + 0.5 * Math.sin(time * 4);
    for (const f of this.fuses) {
      const on = !!s && s.fuses[f.group].spot === f.spot && !s.fuses[f.group].taken;
      f.mesh.visible = f.glow.visible = on;
      f.glow.material.opacity = 0.35 + pulse * 0.3;
    }
    for (const [i, m] of this.sockets.entries()) m.visible = i < (s?.fitted ?? 0);
    const power = !!o?.powered;
    this.mainLamp.color.setRGB(power ? 0.3 : 2.4, power ? 2.6 : 0.25, 0.3);
    this.lever.rotation.x += ((power ? 0.6 : 2.4) - this.lever.rotation.x) * Math.min(1, dt * 6);

    const up = stage === "power" ? 0 : stage === "tune" ? s!.aerial : 1;
    this.aerial.position.y += (2.2 + up * 11.4 - this.aerial.position.y) * Math.min(1, dt * 4);
    if (s?.winch) this.drum.rotation.x -= dt * 7;
    this.consoleGlow.material.opacity = stage === "call" ? 0.12 + pulse * 0.22 : 0;

    for (const [i, f] of this.fires.entries()) {
      const left = s?.beacons[i] ?? 0, lit = left > 0 || stage === "board", low = lit && stage === "beacons" ? Math.min(1, 0.35 + left / (OBJECTIVE.beaconBurn * 0.4)) : 1, b = this.map.beacons[i];
      f.mark.material.opacity = stage === "beacons" && !lit ? 0.15 + pulse * 0.4 : 0;
      for (const [k, h] of f.flames.entries()) {
        h.visible = lit;
        if (!lit) continue;
        const t = (time * (1.1 + k * 0.23) + k * 0.31) % 1;
        if (k === 0) { h.material.opacity = 0.16 * low + Math.sin(time * 23 + i) * 0.02; h.position.y = f.y + 0.3; continue; }
        h.position.set(b.x + Math.sin(time * 7 + k * 2) * 0.09, f.y + t * 0.9 * low, b.z + Math.cos(time * 6 + k) * 0.09);
        h.scale.setScalar((0.85 - t * 0.55) * low);
        h.material.opacity = 1 - t;
      }
    }
    this.updateTraps(time, sim);
    this.sailBoat(dt, time, sim);
  }

  private updateTraps(time: number, sim: Sim | null): void {
    for (const [i, t] of this.traps.entries()) {
      const s = sim?.traps.state[i].t ?? 0, zone = this.map.traps[i].zone, on = s > 0;
      if (!sim?.objectives.powered) t.lamp.color.setRGB(0.5, 0.06, 0.04);
      else if (on) t.lamp.color.setRGB(3, 2.2, 0.6);
      else if (s < 0) t.lamp.color.setRGB(1.6, 0.4, 0.1);
      else t.lamp.color.setRGB(0.3, 2.6, 0.5);
      if (t.arcs) {
        t.arcs.visible = on;
        if (on) {
          const a = t.arcs.geometry.attributes.position as THREE.BufferAttribute, r = Math.random;
          let x = 0, y = 0, z = 0;
          for (let k = 0; k < 60; k++) {
            if (k % 6 === 0) { x = zone.x0 + r() * (zone.x1 - zone.x0); z = zone.z0 + r() * (zone.z1 - zone.z0); y = 0.03; }
            a.setXYZ(k * 2, x, y, z);
            x += (r() - 0.5) * 0.45; z += (r() - 0.5) * 0.45; y = Math.max(0.03, y + r() * 0.32 - 0.06);
            a.setXYZ(k * 2 + 1, x, y, z);
          }
          a.needsUpdate = true;
        }
      }
      for (const [k, p] of (t.puffs ?? []).entries()) {
        const life = (time * 0.9 + k * 0.137) % 1;
        p.visible = on;
        p.position.set((k % 2 ? zone.x0 : zone.x1) + (k % 2 ? 1 : -1) * life * 0.9, 0.15 + life * 1.9, zone.z0 + 0.3 + ((k * 0.62) % 1) * (zone.z1 - zone.z0 - 0.6));
        p.scale.setScalar(0.5 + life * 1.7);
        p.material.opacity = 0.2 * (1 - life);
      }
    }
  }

  private sailBoat(dt: number, time: number, sim: Sim | null): void {
    const s = sim?.objectives.state, stage = s?.stage, b = this.boat;
    if (sim?.escaped || stage === "away") this.leaving += dt;
    else this.leaving = 0;
    b.visible = stage === "hold" || stage === "board" || (this.leaving > 0 && this.leaving < 26);
    if (!b.visible) return;
    const come = stage === "hold" ? 1 - ease(Math.min(1, s!.docking)) : 0, k = this.leaving, go = k < 6 ? k * k * 0.5 : 18 + (k - 6) * 6;
    b.position.set(DOCK.x + come * 82 + go, -0.05 + Math.sin(time * 1.1) * 0.13, DOCK.z - come * 34 - go * 0.41);
    b.rotation.set(Math.sin(time * 0.8) * 0.035, -come * 0.4 - Math.min(0.4, go * 0.03), Math.sin(time * 1.1 + 1) * 0.03);
  }

  /** Where the camera rides once the player has boarded. */
  ride(out: THREE.Vector3): void {
    out.set(3.4, 1.95, 0.2).applyEuler(this.boat.rotation).add(this.boat.position);
  }
}
