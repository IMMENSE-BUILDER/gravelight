import * as THREE from "three";
import { areaAt, DECK_H, WALL_H, type GameMap, type Rect } from "../sim/map";
import type { Mesher } from "./mesher";

/** Lamps on posts for the open-air areas. `y` is the ground they stand on. */
export const POSTS = [
  { x: 20.35, y: 0, z: -4.4, color: 0xffb070, power: 2.6, range: 11 },
  { x: 33.1, y: 0, z: -10.1, color: 0xffb070, power: 2.4, range: 11 },
  { x: 37.4, y: 0, z: 2.6, color: 0xffa860, power: 2.6, range: 11 },
  { x: 22.4, y: 0, z: -17.4, color: 0xffb070, power: 2, range: 9 },
  { x: 26.4, y: DECK_H, z: 6.6, color: 0xffc890, power: 2.2, range: 10 },
  { x: 37.4, y: DECK_H, z: 10.8, color: 0xffc890, power: 2, range: 10 },
  { x: 24.5, y: 0, z: -22.8, color: 0x9fd0ff, power: 2.6, range: 11 },
  { x: 37.5, y: 0, z: -23.4, color: 0x9fd0ff, power: 2.4, range: 11 },
  { x: 30.4, y: 0, z: -35.5, color: 0xffb070, power: 2.8, range: 12 },
].map((p) => ({ ...p, h: p.y + 3.1 }));

const smooth = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const gap = (r: Rect, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/** Rock around the station: level near the walls, a headland by the deck, shallows by the jetty, then down to the sea. */
export function terrainHeight(map: GameMap, x: number, z: number): number {
  const out = Math.min(...map.areas.map((a) => gap(a, x, z)));
  const shoal = smooth(-18, -20.5, z) * smooth(9, 13.5, x);
  if (out <= 0) return -0.35 - shoal * 2.4;
  const channel = smooth(29.5, 32, x) * smooth(-36, -37.5, z) * 2.6;
  const n = Math.sin(x * 0.7 + z * 0.31) * Math.cos(z * 0.63 - x * 0.2) + Math.sin(x * 1.9) * Math.sin(z * 1.7) * 0.4;
  const far = Math.max(0, out - 10);
  const head = DECK_H * smooth(20, 22, x) * smooth(16.5, 18, z);
  return head - channel - shoal * (0.98 + n * 0.1) - 0.02 + far * 0.03 * (1 + n * 2.2) * (1 - shoal) - Math.max(0, out - 17) * 0.36 + Math.min(1, far) * n * 0.35 * (1 - shoal);
}

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
const cyl = (r: number, l: number, seg = 18, rows = 4) => new THREE.CylinderGeometry(r, r, l, seg, rows);

/** Fixed geometry for the yard, deck, jetty and quarters, one mesher per area so off-screen areas are skipped. */
export function buildGrounds(map: GameMap, meshers: { quarters: Mesher; yard: Mesher; deck: Mesher; jetty: Mesher }): void {
  const { quarters: q, yard: y, deck: d, jetty: j } = meshers;
  const pick = (r: Rect) => {
    const x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
    return z <= -18 ? j : x < 20 ? q : z >= 6 ? d : y;
  };
  y.quad("floor", [20, 0, 6], [18, 0, 0], [0, 0, -24], 3.4, 0.82, 0.7);

  for (const s of map.solids) {
    const m = pick(s), w = s.x1 - s.x0, l = s.z1 - s.z0, h = s.y1 - s.y0, x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
    switch (s.kind) {
      case "fence":
        m.box("wall", x, s.y0 + h / 2, z, w, h, l, 3.4, 0.8, 0.6);
        m.box("floor", x, s.y1 + 0.05, z, w + (w > l ? 0 : 0.16), 0.1, l + (w > l ? 0.16 : 0), 1.4, 1.1, 0.8);
        break;
      case "rail":
        if (s.shot) {
          m.box("wall", x, h / 2, z, w, h, l, 3.4, 0.8, 0.6);
          m.box("iron", x, h + 0.03, z, w + (w > l ? 0 : 0.06), 0.06, l + (w > l ? 0.06 : 0), 1, 1, 0.8);
        } else openRail(m, x, z, w, l, h);
        break;
      case "deck": m.box("floor", x, h / 2, z, w, h, l, 3, 0.85, 0.7); break;
      case "step":
        m.box("floor", x, s.y1 / 2, z, w, s.y1, l, 2.2, 0.9, 0.7);
        m.box("iron", w < l ? s.x0 + 0.04 : x, s.y1 + 0.006, w < l ? z : s.z0 + 0.04, w < l ? 0.08 : w - 0.1, 0.02, w < l ? l - 0.1 : 0.08, 0.8);
        break;
      case "mast":
        m.box("floor", x, h / 2, z, w, h, l, 2, 0.9, 0.7);
        m.box("iron", x, h, z, w + 0.08, 0.08, l + 0.08, 1);
        break;
      case "tank":
        m.box("floor", x, 0.12, z, w, 0.24, l, 2, 0.9);
        m.geo("hull", cyl(1.4, 2.2, 32), at(x, 1.34, z), 1, 4);
        m.geo("iron", new THREE.SphereGeometry(1.4, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1), at(x, 2.44, z), 1, 3);
        for (const k of [0.5, 1.4, 2.3]) m.geo("iron", new THREE.TorusGeometry(1.41, 0.035, 6, 36), at(x, k, z, Math.PI / 2));
        for (let i = 0; i < 7; i++) m.geo("iron", cyl(0.018, 0.46, 6, 1), at(x - 1.52, 0.4 + i * 0.32, z, Math.PI / 2));
        for (const k of [-0.23, 0.23]) m.geo("iron", cyl(0.022, 2.5, 6, 3), at(x - 1.52, 1.35, z + k));
        break;
      case "container":
        m.box("hull", x, h / 2, z, w - 0.1, h - 0.06, l - 0.1, 1.6);
        for (let i = 0; i < 13; i++) for (const k of [-1, 1]) m.box("hull", x + k * (w / 2 - 0.03), h / 2, s.z0 + 0.3 + i * ((l - 0.6) / 12), 0.07, h - 0.3, 0.16, 1, 0.8, 1);
        for (const a of [-1, 1]) for (const c of [-1, 1]) m.box("iron", x + a * (w / 2 - 0.05), h / 2, z + c * (l / 2 - 0.05), 0.12, h, 0.12, 0.9);
        for (const k of [0.06, h - 0.06]) for (const c of [-1, 1]) {
          m.box("iron", x, k, z + c * (l / 2 - 0.05), w, 0.12, 0.12, 0.9);
          m.box("iron", x + c * (w / 2 - 0.05), k, z, 0.12, 0.12, l, 0.9);
        }
        break;
      case "bunk":
        for (const k of [0.45, 1.3]) {
          m.box("iron", x, k, z, w, 0.07, l, 0.9);
          m.box("cloth", x, k + 0.1, z, w - 0.1, 0.14, l - 0.1, 1.1, 0.5);
          m.box("cloth", x, k + 0.2, s.z0 + 0.26, w - 0.3, 0.1, 0.34, 0.8, 0.8);
        }
        for (const a of [-1, 1]) for (const c of [-1, 1]) m.box("iron", x + a * (w / 2 - 0.03), h / 2, z + c * (l / 2 - 0.03), 0.06, h, 0.06, 0.9);
        break;
      case "table":
        m.box("wood", x, h - 0.03, z, w, 0.06, l, 1.1);
        for (const a of [-1, 1]) for (const c of [-1, 1]) m.box("wood", x + a * (w / 2 - 0.08), h / 2 - 0.03, z + c * (l / 2 - 0.08), 0.08, h - 0.06, 0.08, 0.9, 0.8);
        for (const [a, c] of [[-0.4, 0.1], [0.3, -0.15], [0.1, 0.2]]) m.geo("brass", cyl(0.045, 0.1, 10, 1), at(x + a, h + 0.05, z + c));
        break;
      case "stove":
        m.geo("iron", cyl(0.38, 0.9, 20), at(x, 0.58, z), 0.8, 2);
        m.geo("iron", cyl(0.44, 0.06, 20, 1), at(x, 1.04, z));
        m.geo("iron", cyl(0.1, WALL_H - 1, 12), at(x - 0.12, (WALL_H + 1) / 2, z));
        for (let i = 0; i < 3; i++) m.geo("iron", cyl(0.03, 0.2, 6, 1), at(x + Math.cos(i * 2.1) * 0.28, 0.08, z + Math.sin(i * 2.1) * 0.28));
        break;
      case "reel": {
        const r = w < l ? Math.PI / 2 : 0;
        for (const k of [-0.29, 0.29]) m.geo("wood", cyl(0.52, 0.06, 20, 1), at(x + Math.sin(r) * k, 0.52, z + Math.cos(r) * k, Math.PI / 2, 0, -r));
        m.geo("iron", cyl(0.3, 0.54, 14, 2), at(x, 0.52, z, Math.PI / 2, 0, -r));
        break;
      }
      case "chest": {
        m.box("wood", x, s.y0 + 0.21, z, w, 0.42, l, 0.9, 0.85);
        for (const a of [-1, 1]) m.box("iron", x + a * 0.2, s.y0 + 0.22, z, 0.05, 0.46, l + 0.03, 0.8);
        break;
      }
      case "beacon":
        for (let i = 0; i < 3; i++) m.geo("iron", cyl(0.03, 0.9, 6, 2), at(x + Math.cos(i * 2.1) * 0.2, s.y0 + 0.42, z + Math.sin(i * 2.1) * 0.2, Math.sin(i * 2.1) * 0.16, 0, -Math.cos(i * 2.1) * 0.16));
        m.geo("iron", new THREE.CylinderGeometry(0.36, 0.24, 0.34, 12, 1, true), at(x, s.y0 + 0.93, z));
        m.geo("iron", new THREE.CylinderGeometry(0.34, 0.22, 0.33, 12, 1, true).scale(-1, 1, 1), at(x, s.y0 + 0.93, z), 0.5);
        for (let i = 0; i < 4; i++) m.geo("wood", cyl(0.05, 0.5, 6, 1), at(x, s.y0 + 1, z, 1.2, i * 0.8, 0), 0.7);
        break;
    }
  }

  // Quarters: beams, a rug, lockers against the partition and a shelf of mugs.
  for (const x of [10, 12.4, 15.8, 18]) q.box("wood", x, WALL_H - 0.16, 12, 0.24, 0.32, 12, 1.4, 0.9);
  q.box("cloth", 16.4, 0.012, 11.4, 3, 0.02, 2.4, 1.6, 0.35);
  for (let i = 0; i < 3; i++) {
    q.box("hull", 14.42, 1, 9.6 + i * 0.62, 0.36, 2, 0.58, 1.1);
    for (let k = 0; k < 3; k++) q.box("iron", 14.61, 1.62 + k * 0.08, 9.6 + i * 0.62, 0.02, 0.025, 0.3, 0.6);
  }
  q.box("wood", 11.6, 1.7, 17.68, 2, 0.05, 0.22, 1);

  // Yard: a duct along the radio wall and puddled drains.
  y.box("iron", 20.4, 2.75, -7, 0.3, 0.3, 8.4, 1);
  for (const z of [-10, -6]) y.box("iron", 28.4, 0.012, z - 5, 1.6, 0.02, 0.36, 0.5);
  mast(y, 29, -7);

  // Jetty: planks around the pool, joists, piles and hoops of rope.
  const planks = (x0: number, z0: number, x1: number, z1: number) => {
    j.quad("wood", [x0, 0, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], 1.7, 0.95, 0.6);
    j.box("wood", (x0 + x1) / 2, -0.17, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0, 1.6, 0.6, 1.4);
  };
  planks(24, -22.6, 38, -18);
  planks(24, -36, 38, -31.4);
  planks(24, -31.4, 28.9, -22.6);
  planks(33.1, -31.4, 38, -22.6);
  planks(13, -22, 24, -18);
  for (const [x, z] of [[13, -22], [18, -22], [24, -23.4], [24, -29], [24, -36], [30.6, -36], [38, -36], [38, -30.5], [38, -23.6], [28.9, -31.4], [33.1, -31.4], [28.9, -22.6], [33.1, -22.6]])
    j.geo("wood", cyl(0.17, 3.6, 10, 6), at(x, -0.5, z), 0.7, 2);
  for (const [x, z] of [[33, -35.5], [36.2, -35.5]]) {
    j.geo("iron", cyl(0.13, 0.42, 12, 2), at(x, 0.21, z));
    j.geo("iron", cyl(0.19, 0.08, 12, 1), at(x, 0.44, z));
    j.geo("wood", new THREE.TorusGeometry(0.2, 0.045, 8, 18), at(x, 0.12, z, Math.PI / 2), 1.3);
  }

  for (const p of POSTS) {
    const m = pick({ x0: p.x, x1: p.x, z0: p.z, z1: p.z });
    m.geo("iron", cyl(0.05, 3.3, 8, 6), at(p.x, p.y + 1.65, p.z));
    m.geo("iron", cyl(0.12, 0.12, 10, 1), at(p.x, p.y + 0.06, p.z));
  }

  const span = (x: number, z: number) => terrainHeight(map, x, z);
  for (let i = 0; i < 70; i++) {
    const a = i * 2.4, r = 26 + ((i * 7) % 17), s = 0.5 + ((i * 13) % 10) * 0.17, x = 15 + Math.cos(a) * (r + 4), z = -9 + Math.sin(a) * r;
    if (areaAt(map, x, z) || (x > 22 && z < -36) || map.areas.some((o) => gap(o, x, z) < 11)) continue;
    const rock = new THREE.IcosahedronGeometry(s, 1), p = rock.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const f = 0.8 + Math.abs(Math.sin(p.getX(k) * 9 + p.getY(k) * 7 + i)) * 0.4;
      p.setXYZ(k, p.getX(k) * f * 1.3, p.getY(k) * f * 0.8, p.getZ(k) * f);
    }
    rock.computeVertexNormals();
    (z < -9 ? j : z > 6 ? d : y).geo("rock", rock, at(x, Math.max(-1.4, span(x, z)) + 0.1, z), 0.9, 1);
  }
}

function openRail(m: Mesher, x: number, z: number, w: number, l: number, h: number): void {
  const along = w > l, len = Math.max(w, l), n = Math.max(1, Math.round(len / 1.5));
  for (let i = 0; i <= n; i++) {
    const k = -len / 2 + 0.06 + ((len - 0.12) * i) / n;
    m.box("wood", x + (along ? k : 0), h / 2, z + (along ? 0 : k), 0.12, h, 0.12, 1, 0.85, 1);
  }
  for (const [y, t] of [[h - 0.03, 0.07], [h * 0.62, 0.13], [h * 0.3, 0.13]])
    m.box("wood", x, y, z, along ? len : t === 0.07 ? 0.2 : 0.05, t, along ? (t === 0.07 ? 0.2 : 0.05) : len, 1.4, 0.95, 0.9);
}

/** Lattice mast in the middle of the yard. */
function mast(m: Mesher, x: number, z: number): void {
  const strut = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number) => {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), l = d.length();
    m.geo("iron", new THREE.CylinderGeometry(r, r, l, 6, 2), new THREE.Matrix4().compose(p.add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)), 1, 2);
  };
  for (let i = 0; i < 8; i++) {
    const y = 0.6 + i * 2, w = 1.2 - i * 0.12, v = w - 0.12;
    for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      strut([x + a * w, y, z + c * w], [x + a * v, y + 2, z + c * v], 0.05);
      const [e, f] = a === c ? [-a, c] : [a, -c];
      strut([x + a * w, y, z + c * w], [x + e * v, y + 2, z + f * v], 0.025);
      strut([x + a * v, y + 2, z + c * v], [x + e * v, y + 2, z + f * v], 0.025);
    }
  }
}
