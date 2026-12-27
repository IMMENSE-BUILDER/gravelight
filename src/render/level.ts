import * as THREE from "three";
import { PERKS, type PerkId } from "../sim/balance";
import { DOOR_H, DOOR_W, SILL, WALL_H, WALL_T, WINDOW_TOP, WINDOW_W, type GameMap } from "../sim/map";
import type { Sim } from "../sim/sim";
import { Baker, useBake, type BakeLight } from "./bake";
import { gunModel } from "./guns";
import { supplyModel } from "./supplies";
import { Mesher } from "./mesher";
import { decal, softDot, type Surface, type SurfaceName } from "./textures";

export const PERK_COLOR: Record<PerkId, number> = { iron: 0xff4a3a, hands: 0x4fd6ff, legs: 0xffc23a, wind: 0x7dffb0 };

interface Board { mesh: THREE.Mesh; home: THREE.Vector3; rot: THREE.Euler; t: number; up: boolean; vel: THREE.Vector3 }
interface Lamp { x: number; y: number; z: number; color: number; power: number; range: number }

const LAMPS: Lamp[] = [
  { x: -4.4, y: 2.95, z: 2, color: 0xffa85a, power: 2.6, range: 10 },
  { x: 4.4, y: 2.95, z: -2.6, color: 0xffa85a, power: 2.4, range: 10 },
  { x: 11, y: 2.95, z: 2.6, color: 0xffb774, power: 1.7, range: 8 },
  { x: 17.6, y: 2.95, z: 2.2, color: 0xffb774, power: 1.8, range: 8 },
  { x: -4.6, y: 2.95, z: -13.4, color: 0xff9a4a, power: 2.2, range: 10 },
  { x: 5.6, y: 2.95, z: -8.6, color: 0xffa050, power: 1.9, range: 9 },
  { x: 17.4, y: 2.6, z: -16.6, color: 0xffd09a, power: 2, range: 7 },
];
const GLOWS: Lamp[] = [
  { x: 0, y: 1.3, z: 1, color: 0xff5a2a, power: 0.9, range: 4.5 },
  { x: 13.6, y: 1.6, z: 0.6, color: 0x46d8c8, power: 1.5, range: 6 },
  { x: 13.6, y: 1.6, z: -1.4, color: 0x46d8c8, power: 1.2, range: 6 },
];

export class Level {
  readonly group = new THREE.Group();
  readonly baker: Baker;
  readonly beam = new THREE.SpotLight(0xd8ecff, 0, 95, 0.13, 0.55, 0.6);
  readonly outside = new THREE.Group();
  private readonly boards: Board[][] = [];
  private readonly doors = new Map<string, { mesh: THREE.Object3D; t: number; open: boolean; axis: "x" | "z" }>();
  private readonly beamPivot = new THREE.Group();
  private readonly rain: THREE.LineSegments;
  private readonly sea: THREE.ShaderMaterial;
  private readonly sky: THREE.ShaderMaterial;
  private readonly portholes = new Map<PerkId, THREE.MeshBasicMaterial>();
  private readonly dials: THREE.MeshBasicMaterial;
  private bolt = 0;
  private nextBolt = 6;
  onThunder: (delay: number) => void = () => {};

  constructor(private readonly map: GameMap, surfaces: Record<SurfaceName, Surface>) {
    const b = map.bounds;
    const inside = (x: number, y: number, z: number) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y < WALL_H;
    const light = (l: Lamp): BakeLight => {
      const c = new THREE.Color(l.color).multiplyScalar(l.power);
      return { x: l.x, y: l.y - 0.12, z: l.z, r: c.r, g: c.g, b: c.b, range: l.range };
    };
    const lights = [...LAMPS, ...GLOWS].map(light);
    for (const w of map.windows)
      lights.push({
        x: w.x + w.nx * 1.6, y: 2.5, z: w.z + w.nz * 1.6, r: 0.55, g: 0.8, b: 1.25, range: 9,
        dir: [-w.nx * 0.88, -0.47, -w.nz * 0.88], cone: 0.55,
      });
    for (const s of map.stations)
      if (s.type === "perk") {
        const c = new THREE.Color(PERK_COLOR[s.perk]).multiplyScalar(1.3);
        lights.push({ x: s.x + s.nx * 0.75, y: 1.5, z: s.z + s.nz * 0.75, r: c.r, g: c.g, b: c.b, range: 3.6 });
      } else if (s.type === "gun") lights.push({ x: s.x + s.nx * 0.6, y: 2.35, z: s.z + s.nz * 0.6, r: 1.1, g: 0.85, b: 0.55, range: 2.8 });
    // Shut doors must not leave permanent shadows, so the bake treats them as open.
    this.baker = new Baker(map.solids.filter((s) => s.kind !== "door"), lights, inside);

    const mats = {} as Record<SurfaceName, THREE.MeshStandardMaterial>;
    for (const [k, s] of Object.entries(surfaces) as [SurfaceName, Surface][])
      mats[k] = useBake(new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normalMap, roughness: s.roughness, metalness: s.metalness, vertexColors: true }));

    const m = new Mesher();
    this.shell(m);
    this.props(m);
    this.terrain(m);
    for (const mesh of m.build(mats, this.baker)) {
      mesh.receiveShadow = true;
      mesh.castShadow = mesh.name !== "rock";
      this.group.add(mesh);
    }

    this.windowBoards(mats.wood);
    this.doorPanels(mats.iron);
    this.stations(mats);
    this.lamps();
    this.dials = this.radioDials();
    this.lighthouse();
    this.sea = this.makeSea();
    this.sky = this.makeSky();
    this.rain = this.makeRain();
    this.group.add(this.outside);
  }

  private shell(m: Mesher): void {
    const { x0, x1, z0, z1 } = this.map.bounds;
    m.quad("floor", [x0, 0, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], 2.4, 1, 0.45);
    m.quad("roof", [x0, WALL_H, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], 3.2, 0.9, 0.6);
    m.box("rock", (x0 + x1) / 2, WALL_H + 0.22, (z0 + z1) / 2, x1 - x0 + 1, 0.44, z1 - z0 + 1, 3, 0.8, 2);
    for (const s of this.map.solids) {
      const w = s.x1 - s.x0, d = s.z1 - s.z0, x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
      if (s.kind === "wall") m.box("wall", x, (s.y0 + s.y1) / 2, z, w, s.y1 - s.y0, d, WALL_H, 1, 0.42);
      if (s.kind === "pillar") {
        m.box("wall", x, WALL_H / 2, z, w, WALL_H, d, WALL_H, 0.95, 0.4);
        for (const y of [0.12, WALL_H - 0.12]) m.box("iron", x, y, z, w + 0.14, 0.24, d + 0.14, 0.8);
      }
    }
    for (const x of [-4.2, 0, 4.2, 11, 14.2, 17.4]) m.box("iron", x, WALL_H - 0.14, 0, 0.2, 0.28, 12, 1);
    for (const x of [-5, -1.6, 1.8, 5.2, 9.4, 13, 16.6]) m.box("wood", x, WALL_H - 0.16, -12, 0.26, 0.32, 12, 1.4, 0.9);
    for (const w of this.map.windows) {
      const along = w.nx === 0, cx = w.x, cz = w.z;
      for (const s of [-1, 1])
        m.box("iron", cx + (along ? s * (WINDOW_W / 2 + 0.03) : 0), (SILL + WINDOW_TOP) / 2, cz + (along ? 0 : s * (WINDOW_W / 2 + 0.03)),
          along ? 0.1 : WALL_T + 0.1, WINDOW_TOP - SILL + 0.16, along ? WALL_T + 0.1 : 0.1, 0.8);
      for (const y of [SILL, WINDOW_TOP])
        m.box("iron", cx, y, cz, along ? WINDOW_W + 0.24 : WALL_T + 0.14, 0.09, along ? WALL_T + 0.14 : WINDOW_W + 0.24, 0.8);
    }
    for (const d of this.map.doors)
      for (const s of [-1, 1])
        m.box("iron", d.x + (d.axis === "x" ? s * (DOOR_W / 2 + 0.02) : 0), DOOR_H / 2, d.z + (d.axis === "z" ? s * (DOOR_W / 2 + 0.02) : 0),
          d.axis === "x" ? 0.16 : WALL_T + 0.12, DOOR_H, d.axis === "z" ? 0.16 : WALL_T + 0.12, 0.8);
  }

  private pipe(m: Mesher, s: SurfaceName, pts: THREE.Vector3Tuple[], r: number): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]), d = b.clone().sub(a), l = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      m.geo(s, new THREE.CylinderGeometry(r, r, l, 10, Math.max(1, Math.ceil(l / 0.7))), new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)), 1, 2);
      m.geo(s, new THREE.SphereGeometry(r * 1.25, 10, 8), new THREE.Matrix4().makeTranslation(...pts[i + 1]));
    }
  }

  private props(m: Mesher): void {
    const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    const cyl = (r: number, l: number, seg = 18, rows = 4) => new THREE.CylinderGeometry(r, r, l, seg, rows);

    // Generator: engine block, dynamo and flywheel.
    m.box("iron", 0, 0.14, -0.2, 3.6, 0.28, 1.7, 1, 0.8);
    m.box("hull", -0.55, 0.78, -0.2, 1.9, 1, 1.15, 1.1);
    for (let i = 0; i < 4; i++) {
      m.geo("iron", cyl(0.17, 0.44), M(-1.2 + i * 0.44, 1.48, -0.2));
      m.geo("brass", cyl(0.08, 0.16), M(-1.2 + i * 0.44, 1.76, -0.2));
    }
    m.geo("hull", cyl(0.52, 1.05, 22), M(1.05, 0.82, -0.2, 0, 0, Math.PI / 2));
    m.geo("iron", cyl(0.56, 0.12, 22), M(0.68, 0.82, -0.2, 0, 0, Math.PI / 2));
    m.geo("iron", cyl(0.56, 0.12, 22), M(1.42, 0.82, -0.2, 0, 0, Math.PI / 2));
    m.geo("iron", new THREE.TorusGeometry(0.62, 0.09, 10, 28), M(-1.62, 0.86, -0.2, 0, Math.PI / 2, 0));
    this.pipe(m, "iron", [[-0.1, 1.7, -0.5], [-0.1, 2.9, -0.5], [-0.1, 2.9, -5.6]], 0.09);
    this.pipe(m, "brass", [[1.05, 1.3, 0], [1.05, 3.1, 0], [7.7, 3.1, 0]], 0.045);
    this.pipe(m, "iron", [[-7.6, 0.35, -5.6], [-7.6, 0.35, -1.2], [-7.6, 0.35, 1.4], [-7.6, 0.35, 5.6]], 0.07);

    // Radio room: console with sloped panels, racks of valves, chairs and paper.
    m.box("hull", 13.6, 0.45, -0.4, 3.4, 0.9, 1.3, 1.1);
    m.box("wood", 13.6, 0.94, -0.4, 3.5, 0.08, 1.4, 1.2);
    for (const s of [-1, 1]) m.geo("iron", new THREE.BoxGeometry(3.1, 0.5, 0.1, 6, 2, 1), M(13.6, 1.2, -0.4 + s * 0.2, s * -0.35));
    m.box("iron", 10.2, 1.15, -5.4, 2.6, 2.3, 0.7, 1);
    for (let i = 0; i < 4; i++) m.box("hull", 10.2, 0.4 + i * 0.52, -5.03, 2.4, 0.4, 0.08, 0.9);
    for (const [x, z, r] of [[12.4, 1.2, 0.4], [15.1, -2, 2.6]]) {
      m.geo("wood", new THREE.BoxGeometry(0.46, 0.05, 0.46), M(x, 0.46, z, 0, r));
      m.geo("wood", new THREE.BoxGeometry(0.46, 0.5, 0.05), M(x + Math.sin(r) * 0.22, 0.75, z + Math.cos(r) * 0.22, 0.12, r));
      m.geo("iron", cyl(0.03, 0.44, 8, 1), M(x, 0.22, z));
      m.geo("iron", cyl(0.2, 0.03, 12, 1), M(x, 0.02, z));
    }

    // Boathouse: lapstrake launch on a cradle, crates, barrels and hanging floats.
    const hull = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = [], idx: number[] = [], A = 18, R = 10;
    for (let i = 0; i <= A; i++) {
      const u = i / A, x = -2.8 + u * 5.6, w = Math.pow(Math.sin(Math.min(1, u * 0.62 + 0.38) * Math.PI), 0.55) * 1.05, lift = Math.pow(u < 0.5 ? 1 - u * 2 : 0, 2) * 0.3;
      for (let j = 0; j <= R; j++) {
        const a = -Math.PI / 2 + (j / R - 0.5) * Math.PI;
        pos.push(-x, 1.5 + lift + Math.sin(a) * (0.95 - lift * 0.4), Math.cos(a) * w);
        uv.push(u * 3, j / R * 1.5);
      }
    }
    for (let i = 0; i < A; i++)
      for (let j = 0; j < R; j++) {
        const a = i * (R + 1) + j, c = a + R + 1;
        idx.push(a, c, a + 1, a + 1, c, c + 1, a, a + 1, c, a + 1, c + 1, c);
      }
    hull.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    hull.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    hull.setIndex(idx);
    const shell = hull.toNonIndexed();
    shell.computeVertexNormals();
    m.geo("hull", shell, M(1.6, 0, -12));
    m.box("wood", 1.8, 1.42, -12, 4.2, 0.06, 1.7, 1.2, 0.8);
    for (const x of [-0.2, 3.2]) m.box("wood", x, 0.28, -12, 0.3, 0.56, 2, 1);
    m.box("wood", 1.6, 0.62, -12, 5, 0.12, 0.14, 1);

    for (const s of this.map.solids)
      if (s.kind === "crate") {
        const w = s.x1 - s.x0, h = s.y1, x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
        m.box("wood", x, h / 2, z, w - 0.06, h - 0.04, w - 0.06, 1.1);
        for (const y of [0.07, h - 0.07]) m.box("wood", x, y, z, w, 0.12, w, 0.9, 0.72);
        for (const a of [-1, 1]) for (const c of [-1, 1]) m.box("wood", x + a * (w / 2 - 0.05), h / 2, z + c * (w / 2 - 0.05), 0.11, h, 0.11, 0.9, 0.72);
      }
    for (const [x, z] of [[-7.2, -9], [-7.3, -8.2], [7.5, -17.4], [8.3, -17.5]]) {
      m.geo("iron", cyl(0.3, 0.9, 16), M(x, 0.45, z), 0.9, 2);
      for (const y of [0.3, 0.62]) m.geo("iron", new THREE.TorusGeometry(0.305, 0.018, 6, 20), M(x, y, z, Math.PI / 2));
    }
    for (const [x, z, y] of [[-5, -9.4, 2.4], [-4.6, -9.6, 2.1], [6.2, -14.8, 2.5], [12.8, -8.2, 2.3], [13.2, -8.4, 2]]) {
      m.geo("brass", new THREE.SphereGeometry(0.17, 14, 10), M(x, y, z));
      m.geo("iron", cyl(0.008, WALL_H - y, 5, 1), M(x, (WALL_H + y) / 2, z));
    }
    m.geo("iron", new THREE.TorusGeometry(0.34, 0.07, 10, 24), M(19.7, 1.9, -15.2, 0, Math.PI / 2, 0));

    // Aerial mast on the rocks.
    for (let i = 0; i < 7; i++) {
      const y = i * 2, w = 1.3 - i * 0.16;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.pipe(m, "iron", [[26 + a * w, y, -20 + c * w], [26 + a * (w - 0.16), y + 2, -20 + c * (w - 0.16)]], 0.05);
      this.pipe(m, "iron", [[26 - w, y, -20 - w], [26 + w - 0.16, y + 2, -20 - w + 0.16]], 0.03);
      this.pipe(m, "iron", [[26 - w, y, -20 + w], [26 + w - 0.16, y + 2, -20 + w - 0.16]], 0.03);
    }
  }

  private terrain(m: Mesher): void {
    const { x0, x1, z0, z1 } = this.map.bounds;
    const g = new THREE.PlaneGeometry(100, 100, 74, 74).rotateX(-Math.PI / 2).translate(6, 0, -6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const out = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
      const n = Math.sin(x * 0.7 + z * 0.31) * Math.cos(z * 0.63 - x * 0.2) + Math.sin(x * 1.9) * Math.sin(z * 1.7) * 0.4;
      const far = Math.max(0, out - 10);
      p.setY(i, out <= 0 ? -0.3 : -0.02 + far * 0.03 * (1 + n * 2.2) - Math.max(0, out - 17) * 0.36 + Math.min(1, far) * n * 0.35);
    }
    g.computeVertexNormals();
    m.geo("rock", g, new THREE.Matrix4(), 1, 24);
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4, r = 20 + ((i * 7) % 11), s = 0.5 + ((i * 13) % 10) * 0.17;
      const rock = new THREE.IcosahedronGeometry(s, 1), q = rock.attributes.position;
      for (let k = 0; k < q.count; k++) {
        const f = 0.8 + Math.abs(Math.sin(q.getX(k) * 9 + q.getY(k) * 7 + i)) * 0.4;
        q.setXYZ(k, q.getX(k) * f * 1.3, q.getY(k) * f * 0.8, q.getZ(k) * f);
      }
      rock.computeVertexNormals();
      m.geo("rock", rock, new THREE.Matrix4().makeTranslation(6 + Math.cos(a) * (r + 6), 0.1, -6 + Math.sin(a) * r), 0.9, 1);
    }
  }

  private baked(geo: THREE.BufferGeometry, x: number, y: number, z: number, n: [number, number, number] | null): THREE.BufferGeometry {
    const c = { r: 0, g: 0, b: 0 };
    this.baker.sample(x, y, z, n, c);
    const count = geo.attributes.position.count, a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) a.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute("bake", new THREE.BufferAttribute(a, 3));
    if (!geo.attributes.color) geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    return geo;
  }

  private windowBoards(mat: THREE.Material): void {
    for (const w of this.map.windows) {
      const list: Board[] = [];
      for (let i = 0; i < 5; i++) {
        const len = WINDOW_W + 0.36, geo = new THREE.BoxGeometry(len, 0.19, 0.045);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 1.3 + i * 0.31, uv.getY(k) * 0.12 + ((w.id + i * 3) % 8) / 8);
        this.baked(geo, w.x - w.nx * 0.5, 1.5, w.z - w.nz * 0.5, [-w.nx, 0, -w.nz]);
        const mesh = new THREE.Mesh(geo, mat);
        const y = SILL + 0.14 + i * 0.235;
        mesh.position.set(w.x - w.nx * (WALL_T / 2 + 0.05), y, w.z - w.nz * (WALL_T / 2 + 0.05));
        mesh.rotation.set(0, Math.atan2(w.nx, w.nz), (((i * 37 + w.id * 17) % 10) - 4.5) * 0.028, "YXZ");
        mesh.castShadow = true;
        this.group.add(mesh);
        list.push({ mesh, home: mesh.position.clone(), rot: mesh.rotation.clone(), t: 1, up: true, vel: new THREE.Vector3() });
      }
      this.boards.push(list);
    }
  }

  private doorPanels(mat: THREE.Material): void {
    for (const d of this.map.doors) {
      const g = new THREE.Group(), n: [number, number, number] = d.axis === "z" ? [-1, 0, 0] : [0, 0, 1];
      const slab = this.baked(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.14), d.x + n[0] * 0.5, 1.4, d.z + n[2] * 0.5, n);
      g.add(new THREE.Mesh(slab, mat));
      for (const y of [-0.8, 0, 0.8]) {
        const rib = new THREE.Mesh(this.baked(new THREE.BoxGeometry(DOOR_W - 0.1, 0.12, 0.22), d.x + n[0] * 0.5, 1.4, d.z + n[2] * 0.5, n), mat);
        rib.position.y = y;
        g.add(rib);
      }
      const wheel = new THREE.Mesh(this.baked(new THREE.TorusGeometry(0.2, 0.03, 8, 20), d.x + n[0] * 0.5, 1.4, d.z + n[2] * 0.5, n), mat);
      wheel.position.set(0, 0.35, 0.16);
      const back = wheel.clone();
      back.position.z = -0.16;
      g.add(wheel, back);
      g.position.set(d.x, DOOR_H / 2, d.z);
      if (d.axis === "z") g.rotation.y = Math.PI / 2;
      g.traverse((o) => { o.castShadow = true; });
      this.group.add(g);
      this.doors.set(d.id, { mesh: g, t: 0, open: false, axis: d.axis });
    }
  }

  private stations(mats: Record<SurfaceName, THREE.MeshStandardMaterial>): void {
    const sign = (text: string, sub: string, color: string) => decal(512, 160, (g) => {
      g.fillStyle = "rgba(12,16,18,0.92)";
      g.fillRect(6, 6, 500, 148);
      g.strokeStyle = color;
      g.lineWidth = 4;
      g.strokeRect(14, 14, 484, 132);
      g.fillStyle = color;
      g.textAlign = "center";
      g.font = "600 66px 'Barlow Condensed', sans-serif";
      g.fillText(text.toUpperCase(), 256, 84);
      g.font = "500 34px 'Barlow Condensed', sans-serif";
      g.fillStyle = "#d9d3c4";
      g.fillText(sub, 256, 128);
    });
    for (const s of this.map.stations) {
      const g = new THREE.Group(), n: [number, number, number] = [s.nx, 0, s.nz];
      g.position.set(s.x, 0, s.z);
      g.rotation.y = Math.atan2(s.nx, s.nz);
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(this.baked(geo, s.x + s.nx * 0.7, y, s.z + s.nz * 0.7, n), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        g.add(mesh);
        return mesh;
      };
      const plate = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number) => {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, color: 0xb0b0b0 }));
        p.position.set(x, y, z);
        g.add(p);
      };
      if (s.type === "gun") {
        add(new THREE.BoxGeometry(1.3, 0.62, 0.05), mats.wood, 0, 1.55, 0);
        for (const x of [-0.4, 0.4]) add(new THREE.BoxGeometry(0.05, 0.05, 0.14), mats.iron, x, 1.46, 0.08);
        const model = gunModel(s.weapon, 0);
        model.group.rotation.y = Math.PI / 2;
        model.group.position.set(s.weapon === "warden" ? 0.06 : 0.16, 1.56, 0.13);
        g.add(model.group);
        plate(sign(s.weapon, `${s.cost} points`, "#e8b458"), 0.72, 0.225, 0, 2.03, 0.03);
      } else if (s.type === "supply") {
        supplyModel(s.supply, add, plate, mats, sign);
      } else if (s.type === "bench") {
        add(new THREE.BoxGeometry(2, 0.1, 0.8), mats.wood, 0, 0.95, 0);
        for (const x of [-0.88, 0.88]) for (const z of [-0.3, 0.3]) add(new THREE.BoxGeometry(0.1, 0.9, 0.1), mats.iron, x, 0.45, z);
        add(new THREE.BoxGeometry(1.8, 0.05, 0.6), mats.wood, 0, 0.3, 0);
        add(new THREE.BoxGeometry(0.22, 0.2, 0.3), mats.iron, 0.62, 1.1, 0.1);
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.34, 10).rotateX(Math.PI / 2), mats.brass, 0.62, 1.16, 0.25);
        add(new THREE.BoxGeometry(0.5, 0.16, 0.26), mats.hull, -0.55, 1.08, -0.1);
        plate(sign("Workbench", "Upgrade the gun in your hands", "#ffd27a"), 1.3, 0.41, 0, 1.75, -0.38);
      } else {
        const c = PERK_COLOR[s.perk];
        add(new THREE.BoxGeometry(0.84, 1.95, 0.7), mats.hull, 0, 0.98, -0.08);
        add(new THREE.BoxGeometry(0.92, 0.14, 0.8), mats.iron, 0, 0.07, -0.05);
        add(new THREE.BoxGeometry(0.92, 0.12, 0.8), mats.iron, 0, 1.96, -0.05);
        add(new THREE.TorusGeometry(0.24, 0.05, 10, 28), mats.brass, 0, 1.42, 0.29);
        for (let i = 0; i < 6; i++) add(new THREE.SphereGeometry(0.02, 6, 5), mats.brass, Math.cos(i * 1.047) * 0.24, 1.42 + Math.sin(i * 1.047) * 0.24, 0.345);
        for (const x of [-0.24, 0, 0.24]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 12), mats.brass, x, 0.72, 0.3);
        const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6) });
        this.portholes.set(s.perk, glass);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.22, 28), glass);
        disc.position.set(0, 1.42, 0.285);
        g.add(disc);
        plate(sign(PERKS[s.perk].name, `${PERKS[s.perk].cost} points`, `#${c.toString(16).padStart(6, "0")}`), 0.74, 0.23, 0, 1.04, 0.285);
        this.halo(s.x + s.nx * 0.42, 1.42, s.z + s.nz * 0.42, c, 1.1, 0.3);
      }
      this.group.add(g);
    }
  }

  private halo(x: number, y: number, z: number, color: number, size: number, opacity: number): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: (this.dot ??= softDot()), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity }));
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    this.group.add(s);
    return s;
  }
  private dot?: THREE.Texture;

  private lamps(): void {
    const cage = new THREE.MeshStandardMaterial({ color: 0x20262a, roughness: 0.6, metalness: 0.5 });
    for (const l of LAMPS) {
      const c = new THREE.Color(l.color), g = new THREE.Group();
      g.position.set(l.x, l.y, l.z);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0x33443f, side: THREE.DoubleSide, roughness: 0.7 }));
      shade.position.y = 0.06;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(3.2) }));
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, WALL_H - l.y, 6), cage);
      rod.position.y = (WALL_H - l.y) / 2 + 0.1;
      g.add(shade, bulb, rod);
      this.group.add(g);
      this.halo(l.x, l.y - 0.03, l.z, l.color, 1.5, 0.42);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.5, 2.5, 24, 1, true).translate(0, -1.25, 0),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          uniforms: { c: { value: c } },
          vertexShader: "varying float h; varying vec3 n, v; void main(){ h = -position.y / 2.5; vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = p.xyz; gl_Position = projectionMatrix * p; }",
          fragmentShader: "uniform vec3 c; varying float h; varying vec3 n, v; void main(){ float e = abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(c, pow(1.0 - h, 2.2) * 0.1 * e * e * smoothstep(0.4, 2.0, length(v))); }",
        }),
      );
      cone.position.set(l.x, l.y, l.z);
      this.group.add(cone);
    }
  }

  private radioDials(): THREE.MeshBasicMaterial {
    const tex = decal(1024, 160, (g) => {
      g.fillStyle = "#071412";
      g.fillRect(0, 0, 1024, 160);
      for (let i = 0; i < 7; i++) {
        const x = 78 + i * 144;
        g.strokeStyle = "#58e8d4";
        g.fillStyle = "#0d3a35";
        g.lineWidth = 4;
        g.beginPath();
        if (i % 3 === 1) {
          g.rect(x - 60, 30, 120, 100);
          g.fill();
          g.stroke();
          g.beginPath();
          for (let k = 0; k <= 110; k += 5) g.lineTo(x - 55 + k, 80 + Math.sin(k * 0.22 + i) * 26 * Math.sin(k * 0.03));
          g.stroke();
        } else {
          g.arc(x, 80, 50, 0, Math.PI * 2);
          g.fill();
          g.stroke();
          g.beginPath();
          g.moveTo(x, 80);
          g.lineTo(x + Math.cos(i * 1.7 - 2) * 40, 80 + Math.sin(i * 1.7 - 2) * 40);
          g.stroke();
        }
      }
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.96, 0.42), mat);
      p.position.set(13.6, 1.21, -0.4 + s * 0.262);
      p.rotation.set(s > 0 ? -0.35 : 0.35, s > 0 ? 0 : Math.PI, 0, "YXZ");
      if (s < 0) p.rotation.set(-0.35, Math.PI, 0, "YXZ");
      this.group.add(p);
    }
    return mat;
  }

  private lighthouse(): void {
    const at = new THREE.Vector3(-34, -1, -44);
    const white = new THREE.MeshStandardMaterial({ color: 0x6d7880, roughness: 0.8, emissive: 0x11161c });
    const red = new THREE.MeshStandardMaterial({ color: 0x6b2119, roughness: 0.8, emissive: 0x120504 });
    for (let i = 0; i < 6; i++) {
      const r0 = 3.2 - i * 0.28, seg = new THREE.Mesh(new THREE.CylinderGeometry(r0 - 0.28, r0, 3.6, 24), i % 2 ? red : white);
      seg.position.copy(at).add(new THREE.Vector3(0, 1.8 + i * 3.6, 0));
      this.outside.add(seg);
    }
    const base = new THREE.Mesh(new THREE.IcosahedronGeometry(8, 1), new THREE.MeshStandardMaterial({ color: 0x20262b, flatShading: true }));
    base.position.copy(at).setY(-4.4);
    base.scale.y = 0.6;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.8, 20), red);
    cap.position.copy(at).setY(24.2);
    const room = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.2, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2, 2.4) }));
    room.position.copy(at).setY(22.2);
    this.outside.add(base, cap, room);
    this.beamPivot.position.copy(at).setY(22.2);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(9, 110, 32, 1, true).translate(0, -55, 0).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: "varying float h; varying vec3 n; varying vec3 v; void main(){ h = length(position) / 110.0; vec4 p = modelViewMatrix * vec4(position, 1.0); v = -p.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * p; }",
        fragmentShader: "varying float h; varying vec3 n; varying vec3 v; void main(){ float e = abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(vec3(0.75, 0.9, 1.0), smoothstep(0.0, 0.7, e) * pow(1.0 - h, 1.6) * 0.2); }",
      }),
    );
    cone.rotation.x = 0.17;
    this.beamPivot.add(cone);
    this.outside.add(this.beamPivot);
    this.beam.position.copy(this.beamPivot.position);
    this.beam.castShadow = true;
    this.beam.shadow.mapSize.set(1024, 1024);
    this.beam.shadow.camera.near = 18;
    this.beam.shadow.camera.far = 95;
    this.beam.shadow.bias = -0.0001;
    this.beam.shadow.normalBias = 0.03;
    this.group.add(this.beam, this.beam.target);
  }

  private makeSea(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 }, flash: { value: 0 }, sweep: { value: new THREE.Vector2(1, 0) } },
      vertexShader: `uniform float t; varying vec3 w; varying float h;
        float wave(vec2 p){ return sin(p.x*.16+t*1.1)*.5+sin(p.y*.21-t*.9+p.x*.07)*.45+sin((p.x+p.y)*.43+t*1.7)*.18; }
        void main(){ vec3 p = position; h = wave(p.xz); p.y += h; w = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float t; uniform float flash; varying vec3 w; varying float h;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
        void main(){
          float n = noise(w.xz*.7+t*.35)*.6+noise(w.xz*2.1-t*.6)*.4;
          float foam = smoothstep(.62,.95,n+h*.28);
          float d = length(w.xz - vec2(6.,-6.));
          vec3 c = mix(vec3(.008,.018,.028), vec3(.05,.085,.11), smoothstep(-1.,1.2,h+n*.5));
          c += foam*vec3(.13,.17,.2);
          c += flash*vec3(.1,.13,.18)*(.4+n);
          c = mix(c, vec3(.022,.034,.05)+flash*.05, smoothstep(40.,190.,d));
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    const g = new THREE.PlaneGeometry(420, 420, 120, 120).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = -2.1;
    this.outside.add(mesh);
    return mat;
  }

  private makeSky(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { t: { value: 0 }, flash: { value: 0 } },
      vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float t; uniform float flash; varying vec3 d;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
        void main(){
          vec3 n = normalize(d); vec2 p = n.xz / (max(n.y, 0.) + .22) * 1.6 + t * .025;
          float c = noise(p)*.5+noise(p*2.3+3.)*.28+noise(p*5.1-t*.03)*.16+noise(p*11.)*.06;
          vec3 k = mix(vec3(.022,.034,.05), vec3(.05,.07,.1), smoothstep(.3,.75,c)*smoothstep(-.05,.3,n.y));
          k += pow(max(0., dot(n, normalize(vec3(.42,.66,-.62)))), 18.) * vec3(.13,.17,.22) * smoothstep(.65,.3,c);
          k += flash * vec3(.3,.38,.5) * (.25 + c);
          gl_FragColor = vec4(k, 1.);
        }`,
    });
    this.outside.add(new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), mat));
    return mat;
  }

  private makeRain(): THREE.LineSegments {
    const n = 2600, { x0, x1, z0, z1 } = this.map.bounds;
    const pos = new Float32Array(n * 6), seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0;
      do { x = x0 - 16 + Math.random() * (x1 - x0 + 32); z = z0 - 16 + Math.random() * (z1 - z0 + 32); } while (x > x0 - 0.6 && x < x1 + 0.6 && z > z0 - 0.6 && z < z1 + 0.6);
      const s = Math.random();
      pos.set([x, 0, z, x + 0.05, 0.5, z + 0.03], i * 6);
      seed.set([s, s], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
      vertexShader: "attribute float seed; uniform float t; void main(){ vec3 p = position; p.y += 9.0 * (1.0 - fract(seed * 7.0 + t * (1.5 + seed * 0.6))); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }",
      fragmentShader: "void main(){ gl_FragColor = vec4(0.55, 0.68, 0.8, 0.2); }",
    });
    const l = new THREE.LineSegments(g, mat);
    l.frustumCulled = false;
    this.outside.add(l);
    return l;
  }

  setDetail(low: boolean): void {
    this.beam.castShadow = !low;
    this.beam.visible = !low;
    this.rain.geometry.setDrawRange(0, low ? 1800 : 5200);
  }

  reset(): void {
    for (const d of this.doors.values()) { d.open = false; d.t = 0; d.mesh.position.y = DOOR_H / 2; d.mesh.visible = true; }
    for (const l of this.boards) for (const b of l) { b.up = true; b.t = 1; b.mesh.visible = true; b.mesh.position.copy(b.home); b.mesh.rotation.copy(b.rot); }
  }

  openDoor(id: string): void {
    this.doors.get(id)!.open = true;
  }

  board(window: number, count: number): void {
    const w = this.map.windows[window];
    this.boards[window].forEach((b, i) => {
      const up = i < count;
      if (up === b.up) return;
      b.up = up;
      b.t = 0;
      if (!up) b.vel.set(-w.nx * 2.2 + (i % 2 ? 0.7 : -0.7) * w.nz, 1.6, -w.nz * 2.2 + (i % 2 ? 0.7 : -0.7) * w.nx);
    });
  }

  update(dt: number, time: number, sim: Sim | null): void {
    for (const d of this.doors.values()) {
      if (!d.open || d.t >= 1) continue;
      d.t = Math.min(1, d.t + dt * 0.75);
      d.mesh.position.y = DOOR_H / 2 + d.t * d.t * DOOR_H;
      d.mesh.visible = d.t < 1;
    }
    for (const [i, l] of this.boards.entries()) {
      const w = this.map.windows[i];
      for (const b of l) {
        if (b.up && b.t < 1) {
          b.t = Math.min(1, b.t + dt * 5);
          const k = 1 - b.t;
          b.mesh.visible = true;
          b.mesh.position.copy(b.home).add(new THREE.Vector3(-w.nx * k * 0.6, k * 0.2, -w.nz * k * 0.6));
          b.mesh.rotation.copy(b.rot);
          b.mesh.rotation.z += k * 0.7;
        } else if (!b.up && b.t < 3) {
          b.t += dt;
          b.vel.y -= dt * 9.8;
          b.mesh.position.addScaledVector(b.vel, dt);
          b.mesh.rotation.x += dt * 5 * (b.mesh.position.y > 0.05 ? 1 : 0);
          if (b.mesh.position.y < 0.05) { b.mesh.position.y = 0.05; b.vel.set(0, 0, 0); b.mesh.rotation.x = Math.PI / 2; }
          b.mesh.visible = b.t < 2.8;
        }
      }
    }
    const a = time * 0.42;
    this.beamPivot.rotation.y = a;
    this.beam.target.position.set(this.beam.position.x - Math.sin(a) * 60, 1, this.beam.position.z - Math.cos(a) * 60);
    this.beam.intensity = this.beam.visible ? 26 : 0;

    this.nextBolt -= dt;
    if (this.nextBolt <= 0) {
      this.nextBolt = 9 + Math.random() * 16;
      this.bolt = 1;
      this.onThunder(0.6 + Math.random() * 1.6);
    }
    this.bolt = Math.max(0, this.bolt - dt * 1.7);
    const flash = this.bolt > 0 ? this.bolt * (Math.sin(this.bolt * 40) > -0.3 ? 1 : 0.25) * this.flashScale : 0;
    this.flash = flash;
    this.sky.uniforms.flash.value = this.sea.uniforms.flash.value = flash;
    this.sky.uniforms.t.value = this.sea.uniforms.t.value = time;
    (this.rain.material as THREE.ShaderMaterial).uniforms.t.value = time;
    this.dials.color.setScalar(1.25 + Math.sin(time * 9) * 0.06 + Math.sin(time * 2.3) * 0.1);
    for (const [p, m] of this.portholes) {
      const owned = sim?.has(p);
      m.color.set(PERK_COLOR[p]).multiplyScalar(owned ? 0.5 : 1.5 + Math.sin(time * 2.4 + p.length) * 0.3);
    }
  }
  flash = 0;
  flashScale = 1;
}
