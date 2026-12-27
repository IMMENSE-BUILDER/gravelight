import { describe, expect, it } from "vitest";
import { BONES } from "../src/render/bodies";
import { GUNS } from "../src/render/guns";
import { sculpt, type Clay, type Stuff } from "../src/render/sculpt";
import { WEAPONS, type WeaponId } from "../src/sim/balance";

const stuff: Stuff = { color: [1, 1, 1], rough: 0.5, tint: "coat" };
const ball: Clay[] = [{ a: [0, 0, 0], b: [0, 0, 0], ra: 0.1, rb: 0.1, stuff, bone: 3 }];

describe("sculpt", () => {
  const s = sculpt(ball, 0.02);
  it("makes a closed surface that faces outward", () => {
    const edges = new Map<string, number>(), p = s.position;
    let volume = 0;
    for (let i = 0; i < s.index.length; i += 3) {
      const [a, b, c] = [s.index[i], s.index[i + 1], s.index[i + 2]];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) { const k = u < v ? `${u}-${v}` : `${v}-${u}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
      const [x, y, z] = [a, b, c].map((n) => [p[n * 3], p[n * 3 + 1], p[n * 3 + 2]]);
      volume += (x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0])) / 6;
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    expect(volume).toBeGreaterThan(0.0036);
    expect(volume).toBeLessThan(0.0044);
  });
  it("gives every vertex full bone weight on a real bone", () => {
    for (let i = 0; i < s.weights.length; i += 4) expect(s.weights[i] + s.weights[i + 1] + s.weights[i + 2] + s.weights[i + 3]).toBeCloseTo(1);
    expect(s.bones.every((b) => b >= 0 && b < BONES)).toBe(true);
  });
});

it("every weapon has its own first-person model", () => {
  for (const id of Object.keys(WEAPONS) as WeaponId[]) expect(GUNS[id], id).toBeDefined();
});
