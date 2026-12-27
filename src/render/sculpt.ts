import * as THREE from "three";

export type V3 = readonly [number, number, number];

/** What a sculpted surface is made of. With `tint`, the instance color is used, scaled by `color`. */
export interface Stuff { color: V3; rough: number; metal?: number; tint?: "coat" | "skin" | "legs"; cloth?: number }

/** A tapered, optionally flattened capsule. Every shape is built from these. */
export interface Clay {
  a: V3; b: V3; ra: number; rb: number;
  /** Depth scale: below 1 flattens the shape front to back. */
  flat?: number;
  /** Width scale. */
  wide?: number;
  /** Blend radius into the shapes before it. */
  k?: number;
  stuff: Stuff; bone?: number;
  /** Cuts the shape out of everything before it. */
  carve?: boolean;
  /** Keeps only the part above this height, with a torn edge. */
  hem?: number;
  /** Keeps only a ring this far above and below `a`. */
  band?: number;
}

export interface Sculpt {
  position: number[]; normal: number[]; index: number[];
  color: number[]; finish: number[]; tint: number[]; bones: number[]; weights: number[];
}

const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const m = (a: number, b: number, t: number) => a + (b - a) * t;
  return m(
    m(m(hash(i, j, k), hash(i + 1, j, k), u), m(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    m(m(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), m(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w) * 2 - 1;
}

function dist(c: Clay, x: number, y: number, z: number): number {
  const fz = c.flat ?? 1, fx = c.wide ?? 1;
  const px = (x - c.a[0]) / fx, py = y - c.a[1], pz = (z - c.a[2]) / fz;
  const dx = (c.b[0] - c.a[0]) / fx, dy = c.b[1] - c.a[1], dz = (c.b[2] - c.a[2]) / fz;
  const l = dx * dx + dy * dy + dz * dz, t = l ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / l)) : 0;
  let d = (Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (c.ra + (c.rb - c.ra) * t)) * Math.min(1, fz, fx);
  if (c.hem !== undefined) d = Math.max(d, c.hem + noise(x * 24, 3, z * 24) * 0.02 + noise(x * 70, 9, z * 70) * 0.008 - y);
  if (c.band !== undefined) d = Math.max(d, Math.abs(y - c.a[1]) - c.band);
  return d;
}

function field(clay: readonly Clay[], folds: number, x: number, y: number, z: number): number {
  let d = 1e3, cloth = 0;
  for (const c of clay) {
    const e = dist(c, x, y, z), k = c.k ?? 0.02;
    if (c.carve) {
      const h = Math.max(0, k - Math.abs(-e - d)) / k;
      d = Math.max(d, -e) + h * h * k * 0.25;
    } else {
      const h = Math.max(0, k - Math.abs(d - e)) / k;
      if (e < d) cloth = c.stuff.cloth ?? 0;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
  }
  if (folds && cloth && Math.abs(d) < 0.08) {
    const w = noise(x * 9, y * 5, z * 9);
    d -= folds * cloth * (Math.sin(y * 42 + w * 6 + Math.abs(x) * 24) * 0.45 + noise(x * 22, y * 9, z * 22) * 0.8);
  }
  return d;
}

/**
 * Turns clay into a mesh with surface nets. Bone weights, colors and soft shadowing in the
 * creases all come from the same shapes, so a new body is only a list of them.
 */
export function sculpt(clay: readonly Clay[], cell: number, folds = 0): Sculpt {
  const lo = [1e3, 1e3, 1e3], hi = [-1e3, -1e3, -1e3];
  for (const c of clay) if (!c.carve) for (const [p, r] of [[c.a, c.ra], [c.b, c.rb]] as const) for (let i = 0; i < 3; i++) {
    const s = i === 2 ? c.flat ?? 1 : i === 0 ? c.wide ?? 1 : 1;
    lo[i] = Math.min(lo[i], p[i] - r * s - cell * 3 - folds * 2); hi[i] = Math.max(hi[i], p[i] + r * s + cell * 3 + folds * 2);
  }
  const B = 5, n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell / B) * B + 1), [nx, ny, nz] = n;
  const f = new Float32Array(nx * ny * nz).fill(1), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const reach = cell * B * 0.87 + 0.03;
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    const h = B / 2, mx = lo[0] + (i + h) * cell, my = lo[1] + (j + h) * cell, mz = lo[2] + (k + h) * cell;
    // Blocks far from every surface keep a constant sign and are skipped.
    const near = clay.filter((c) => dist(c, mx, my, mz) < reach + (c.k ?? 0.02) + 0.03);
    if (!near.some((c) => !c.carve)) continue;
    for (let c = k; c <= k + B; c++) for (let b = j; b <= j + B; b++) for (let a = i; a <= i + B; a++) {
      f[at(a, b, c)] = field(near, folds, lo[0] + a * cell, lo[1] + b * cell, lo[2] + c * cell);
    }
  }
  const out: Sculpt = { position: [], normal: [], index: [], color: [], finish: [], tint: [], bones: [], weights: [] };
  const id = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0, sx = 0, sy = 0, sz = 0, cnt = 0;
    const v: number[] = [];
    for (let c = 0; c < 8; c++) { const q = f[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; v.push(q); if (q < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) {
      if (c & b || v[c] < 0 === v[c | b] < 0) continue;
      const t = v[c] / (v[c] - v[c | b]);
      sx += (c & 1) + (b === 1 ? t : 0); sy += ((c >> 1) & 1) + (b === 2 ? t : 0); sz += (c >> 2) + (b === 4 ? t : 0); cnt++;
    }
    id[at(i, j, k)] = out.position.length / 3;
    vertex(out, clay, folds, lo[0] + (i + sx / cnt) * cell, lo[1] + (j + sy / cnt) * cell, lo[2] + (k + sz / cnt) * cell, cell);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) out.index.push(a, c, b, a, d, c); else out.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  return out;
}

function vertex(out: Sculpt, clay: readonly Clay[], folds: number, x: number, y: number, z: number, cell: number): void {
  const e = Math.min(0.006, cell * 0.5), near = clay.filter((c) => dist(c, x, y, z) < 0.09 + (c.k ?? 0.02));
  const g = (dx: number, dy: number, dz: number) => field(near, folds, x + dx, y + dy, z + dz);
  let a = g(e, 0, 0) - g(-e, 0, 0), b = g(0, e, 0) - g(0, -e, 0), c = g(0, 0, e) - g(0, 0, -e);
  const l = Math.hypot(a, b, c) || 1;
  a /= l; b /= l; c /= l;
  out.position.push(x, y, z);
  out.normal.push(a, b, c);
  let shade = 1;
  for (const [h, w] of [[0.012, 0.45], [0.04, 0.55]]) shade -= w * Math.max(0, 1 - g(a * h, b * h, c * h) / h);
  const col = [0, 0, 0], fin = [0, 0], tint = [0, 0, 0], by = new Map<number, number>();
  let sum = 0;
  for (const s of near) {
    const d = dist(s, x, y, z);
    if (s.carve) {
      // Carved hollows take their own color where they reach the surface.
      const w = d < 0.004 ? 60 : 0;
      if (!w) continue;
      add(s, w);
      continue;
    }
    add(s, Math.exp(-Math.max(-0.012, d) * 420));
    if (s.bone !== undefined) by.set(s.bone, (by.get(s.bone) ?? 0) + Math.exp(-Math.max(0, d) / 0.016));
  }
  function add(s: Clay, w: number): void {
    const m = s.stuff;
    sum += w;
    fin[0] += m.rough * w; fin[1] += (m.metal ?? 0) * w;
    // Tinted stuff adds to its tint only, so the join between two materials never turns pale.
    if (m.tint) tint[m.tint === "coat" ? 0 : m.tint === "skin" ? 1 : 2] += w * m.color[1];
    else for (let i = 0; i < 3; i++) col[i] += m.color[i] * w;
  }
  sum ||= 1;
  out.color.push(...col.map((v) => v / sum), Math.max(0.12, shade));
  out.finish.push(fin[0] / sum, fin[1] / sum, 0);
  out.tint.push(...tint.map((v) => v / sum));
  const top = [...by].sort((p, q) => q[1] - p[1]).slice(0, 4), tot = top.reduce((p, q) => p + q[1], 0) || 1;
  for (let i = 0; i < 4; i++) { out.bones.push(top[i]?.[0] ?? 0); out.weights.push(top[i] ? top[i][1] / tot : i === 0 && !top.length ? 1 : 0); }
}

/** Joins sculpts, optionally mirrored left to right with their bones swapped. */
export function join(list: readonly { s: Sculpt; mirror?: (bone: number) => number }[]): Sculpt {
  const out: Sculpt = { position: [], normal: [], index: [], color: [], finish: [], tint: [], bones: [], weights: [] };
  for (const { s, mirror } of list) {
    const base = out.position.length / 3, m = mirror ? -1 : 1;
    for (let i = 0; i < s.position.length; i += 3) {
      out.position.push(s.position[i] * m, s.position[i + 1], s.position[i + 2]);
      out.normal.push(s.normal[i] * m, s.normal[i + 1], s.normal[i + 2]);
    }
    for (let i = 0; i < s.index.length; i += 3) out.index.push(base + s.index[i], base + s.index[i + (mirror ? 2 : 1)], base + s.index[i + (mirror ? 1 : 2)]);
    for (const k of ["color", "finish", "tint", "weights"] as const) for (const v of s[k]) out[k].push(v);
    for (const b of s.bones) out.bones.push(mirror ? mirror(b) : b);
  }
  return out;
}

/** Adds an ordinary geometry, such as an eye or a strand of kelp, to a sculpt. */
export function attach(to: Sculpt, g: THREE.BufferGeometry, stuff: Stuff, bone: number, glow = 0, shade = 1): void {
  const base = to.position.length / 3, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    to.position.push(p.getX(i), p.getY(i), p.getZ(i));
    to.normal.push(n.getX(i), n.getY(i), n.getZ(i));
    to.color.push(...(stuff.tint ? [0, 0, 0] : stuff.color), shade);
    to.finish.push(stuff.rough, stuff.metal ?? 0, glow);
    const l = stuff.color[1];
    to.tint.push(stuff.tint === "coat" ? l : 0, stuff.tint === "skin" ? l : 0, stuff.tint === "legs" ? l : 0);
    to.bones.push(bone, 0, 0, 0);
    to.weights.push(1, 0, 0, 0);
  }
  if (g.index) for (const i of g.index.array) to.index.push(base + i);
  else for (let i = 0; i < p.count; i++) to.index.push(base + i);
  g.dispose();
}
