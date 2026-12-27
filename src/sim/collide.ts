import type { Solid } from "./map";

export interface P2 { x: number; z: number }

/** Pushes a circle out of every enabled solid that reaches below head height. */
export function pushOut(p: P2, r: number, solids: readonly Solid[]): void {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const s of solids) {
      if (!s.enabled || s.walk || s.y0 > 1.7) continue;
      const cx = Math.max(s.x0, Math.min(p.x, s.x1));
      const cz = Math.max(s.z0, Math.min(p.z, s.z1));
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      moved = true;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        p.x += (dx / d) * (r - d);
        p.z += (dz / d) * (r - d);
      } else {
        const l = p.x - s.x0, rr = s.x1 - p.x, t = p.z - s.z0, b = s.z1 - p.z;
        const m = Math.min(l, rr, t, b);
        if (m === l) p.x = s.x0 - r;
        else if (m === rr) p.x = s.x1 + r;
        else if (m === t) p.z = s.z0 - r;
        else p.z = s.z1 + r;
      }
    }
    if (!moved) return;
  }
}

/** Distance along a unit ray to the first solid that stops shots, or `max`. */
export function rayWorld(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  max: number, solids: readonly Solid[], floor = 0,
): number {
  let best = max;
  if (dy < 0) best = Math.min(best, (floor - oy) / dy);
  for (const s of solids) {
    if (!s.enabled || !s.shot) continue;
    let t0 = 0, t1 = best;
    const slab = (o: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
      let a = (lo - o) / d, b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      return t0 <= t1;
    };
    if (slab(ox, dx, s.x0, s.x1) && slab(oy, dy, s.y0, s.y1) && slab(oz, dz, s.z0, s.z1) && t0 < best) best = t0;
  }
  return best;
}

export function clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number, solids: readonly Solid[]): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return true;
  return rayWorld(ax, ay, az, dx / d, dy / d, dz / d, d, solids) >= d - 1e-4;
}

export function raySphere(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  cx: number, cy: number, cz: number, r: number,
): number {
  const mx = ox - cx, my = oy - cy, mz = oz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const c = mx * mx + my * my + mz * mz - r * r;
  if (c > 0 && b > 0) return Infinity;
  const disc = b * b - c;
  return disc < 0 ? Infinity : Math.max(0, -b - Math.sqrt(disc));
}

/** Ray against an upright cylinder; good enough for limbs and torsos at these sizes. */
export function rayColumn(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  cx: number, cz: number, r: number, y0: number, y1: number,
): number {
  const mx = ox - cx, mz = oz - cz;
  const a = dx * dx + dz * dz;
  let t0 = 0, t1 = Infinity;
  if (a < 1e-9) {
    if (mx * mx + mz * mz > r * r) return Infinity;
  } else {
    const b = mx * dx + mz * dz, c = mx * mx + mz * mz - r * r;
    const disc = b * b - a * c;
    if (disc < 0) return Infinity;
    const q = Math.sqrt(disc);
    t0 = Math.max(0, (-b - q) / a);
    t1 = (-b + q) / a;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < y0 || oy > y1) return Infinity;
  } else {
    let a0 = (y0 - oy) / dy, a1 = (y1 - oy) / dy;
    if (a0 > a1) [a0, a1] = [a1, a0];
    t0 = Math.max(t0, a0);
    t1 = Math.min(t1, a1);
  }
  return t0 <= t1 ? t0 : Infinity;
}
