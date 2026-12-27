import { areaAt, type GameMap, type Solid } from "./map";

const CELL = 0.4;
const FAR = 0xffff;
const DIRS = [
  [1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10],
  [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14],
] as const;

/** Grid distance field toward the player, shared by every zombie. */
export class Nav {
  readonly w: number;
  readonly h: number;
  private readonly open: Uint8Array;
  /** Cells inside the station. Steering must never aim at the ground beyond a wall. */
  private readonly base: Uint8Array;
  private readonly dist: Uint16Array;
  private readonly buckets: number[][] = Array.from({ length: 15 }, () => []);
  private readonly x0: number;
  private readonly z0: number;

  constructor(map: GameMap) {
    this.x0 = map.bounds.x0;
    this.z0 = map.bounds.z0;
    this.w = Math.round((map.bounds.x1 - map.bounds.x0) / CELL);
    this.h = Math.round((map.bounds.z1 - map.bounds.z0) / CELL);
    this.open = new Uint8Array(this.w * this.h);
    this.base = new Uint8Array(this.w * this.h);
    for (let c = 0; c < this.base.length; c++)
      this.base[c] = areaAt(map, this.x0 + ((c % this.w) + 0.5) * CELL, this.z0 + (((c / this.w) | 0) + 0.5) * CELL) ? 1 : 0;
    this.dist = new Uint16Array(this.w * this.h).fill(FAR);
    this.rebuild(map.solids);
  }

  rebuild(solids: readonly Solid[]): void {
    const r = 0.34, { x0, z0, w, h, open } = this;
    open.set(this.base);
    for (const s of solids) {
      if (!s.enabled || s.walk || s.y0 > 1.7) continue;
      const i0 = Math.max(0, Math.floor((s.x0 - r - x0) / CELL)), i1 = Math.min(w - 1, Math.ceil((s.x1 + r - x0) / CELL));
      const j0 = Math.max(0, Math.floor((s.z0 - r - z0) / CELL)), j1 = Math.min(h - 1, Math.ceil((s.z1 + r - z0) / CELL));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
          const dx = x - Math.max(s.x0, Math.min(x, s.x1));
          const dz = z - Math.max(s.z0, Math.min(z, s.z1));
          if (dx * dx + dz * dz < r * r) open[j * w + i] = 0;
        }
    }
  }

  private cell(x: number, z: number): number {
    const ci = Math.floor((x - this.x0) / CELL), cj = Math.floor((z - this.z0) / CELL);
    let best = -1, bd = Infinity;
    for (let j = cj - 2; j <= cj + 2; j++)
      for (let i = ci - 2; i <= ci + 2; i++) {
        if (i < 0 || j < 0 || i >= this.w || j >= this.h || !this.open[j * this.w + i]) continue;
        const d = Math.hypot(this.x0 + (i + 0.5) * CELL - x, this.z0 + (j + 0.5) * CELL - z);
        if (d < bd) { bd = d; best = j * this.w + i; }
      }
    return best;
  }

  setTarget(x: number, z: number): void {
    const { dist, open, w, h, buckets } = this;
    const start = this.cell(x, z);
    if (start < 0) return;
    dist.fill(FAR);
    dist[start] = 0;
    for (const b of buckets) b.length = 0;
    buckets[0].push(start);
    let pending = 1;
    for (let d = 0; pending > 0; d++) {
      const b = buckets[d % 15];
      while (b.length) {
        const c = b.pop()!;
        pending--;
        if (dist[c] !== d) continue;
        const ci = c % w, cj = (c / w) | 0;
        for (const [di, dj, cost] of DIRS) {
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= w || j >= h) continue;
          const n = j * w + i;
          if (!open[n] || (di && dj && (!open[cj * w + i] || !open[j * w + ci]))) continue;
          if (d + cost < dist[n]) {
            dist[n] = d + cost;
            buckets[(d + cost) % 15].push(n);
            pending++;
          }
        }
      }
    }
  }

  /** Walking distance in metres to the player, or Infinity when cut off. */
  distance(x: number, z: number): number {
    const c = this.cell(x, z);
    return c < 0 || this.dist[c] === FAR ? Infinity : (this.dist[c] / 10) * CELL;
  }

  /** Unit direction toward the player, looking a few cells ahead to smooth corners. */
  steer(x: number, z: number, out: { x: number; z: number }): boolean {
    let c = this.cell(x, z);
    if (c < 0 || this.dist[c] === FAR) return false;
    for (let n = 0; n < 3; n++) {
      const ci = c % this.w, cj = (c / this.w) | 0;
      let best = c;
      for (const [di, dj] of DIRS) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
        const k = j * this.w + i;
        if (di && dj && (!this.open[cj * this.w + i] || !this.open[j * this.w + ci])) continue;
        if (this.dist[k] < this.dist[best]) best = k;
      }
      c = best;
    }
    const dx = this.x0 + ((c % this.w) + 0.5) * CELL - x;
    const dz = this.z0 + (((c / this.w) | 0) + 0.5) * CELL - z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return false;
    out.x = dx / d;
    out.z = dz / d;
    return true;
  }
}
