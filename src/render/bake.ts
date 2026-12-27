import * as THREE from "three";
import { rayWorld } from "../sim/collide";
import type { Solid } from "../sim/map";

export interface BakeLight { x: number; y: number; z: number; r: number; g: number; b: number; range: number; dir?: [number, number, number]; cone?: number }

const AO_DIRS = Array.from({ length: 10 }, (_, i) => {
  const y = 1 - (i + 0.5) / 5, r = Math.sqrt(1 - y * y), a = i * 2.39996;
  return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
});
const MOON = [0.42, 0.66, -0.62] as const;

/** Static light with real shadows, computed once per vertex when the level is built. */
export class Baker {
  constructor(
    private readonly solids: readonly Solid[],
    private readonly lights: readonly BakeLight[],
    private readonly inside: (x: number, y: number, z: number) => boolean,
  ) {}

  private near: readonly Solid[] = [];
  private readonly cells = new Map<string, Solid[]>();

  /** Solids that can shade a point: lamps reach 12 m and moonlight clears a wall well inside that. */
  private around(x: number, z: number): Solid[] {
    const i = Math.floor(x / 4), j = Math.floor(z / 4), key = `${i},${j}`;
    let list = this.cells.get(key);
    if (!list) {
      list = this.solids.filter((s) => s.x1 > i * 4 - 12 && s.x0 < i * 4 + 16 && s.z1 > j * 4 - 12 && s.z0 < j * 4 + 16);
      this.cells.set(key, list);
    }
    return list;
  }

  private ray(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): number {
    return rayWorld(x, y, z, dx, dy, dz, max, this.near);
  }

  sample(x: number, y: number, z: number, n: readonly [number, number, number] | null, out: { r: number; g: number; b: number }): void {
    const px = x + (n ? n[0] * 0.04 : 0), py = Math.max(0.03, y + (n ? n[1] * 0.04 : 0)), pz = z + (n ? n[2] * 0.04 : 0);
    const indoors = this.inside(px, py, pz);
    // Detailed props sit inside their simple collision box, which must not shadow them.
    this.near = this.around(px, pz).filter((s) => !within(s, px, py, pz));
    let open = 0, total = 0;
    for (const d of AO_DIRS) {
      const k = n ? d[0] * n[0] + d[1] * n[1] + d[2] * n[2] : 0.5;
      if (k <= 0.05) continue;
      total += k;
      open += (Math.min(1.1, this.ray(px, py, pz, d[0], d[1], d[2], 1.1)) / 1.1) * k;
    }
    const ao = total ? Math.pow(open / total, 1.4) : 1;
    const amb = indoors ? 0.2 : 0.22;
    out.r = amb * 0.75 * ao;
    out.g = amb * ao;
    out.b = amb * 1.35 * ao;
    if (!indoors) {
      const k = n ? Math.max(0, n[0] * MOON[0] + n[1] * MOON[1] + n[2] * MOON[2]) : 0.6;
      if (k > 0 && this.ray(px, py, pz, MOON[0], MOON[1], MOON[2], 30) >= 30) {
        out.r += 0.16 * k; out.g += 0.23 * k; out.b += 0.34 * k;
      }
    }
    for (const l of this.lights) {
      const dx = l.x - px, dy = l.y - py, dz = l.z - pz, d = Math.hypot(dx, dy, dz);
      if (d >= l.range) continue;
      const ux = dx / d, uy = dy / d, uz = dz / d;
      let k = n ? ux * n[0] + uy * n[1] + uz * n[2] : 0.55;
      if (k <= 0) continue;
      if (l.dir) {
        const c = -(ux * l.dir[0] + uy * l.dir[1] + uz * l.dir[2]);
        const s = (c - l.cone!) / (1 - l.cone!);
        if (s <= 0) continue;
        k *= Math.min(1, s * 1.8);
      }
      if (this.ray(px, py, pz, ux, uy, uz, d - 0.05) < d - 0.1) continue;
      const f = 1 - (d / l.range) ** 2;
      k *= (f * f) / (1 + d * d * 0.22);
      out.r += l.r * k; out.g += l.g * k; out.b += l.b * k;
    }
  }
}

/** Adds the baked light (per vertex or per instance) on top of the live lights. */
export function useBake<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 bake;\nvarying vec3 vBake;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBake = bake;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBake;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vBake * (0.75 + 0.5 * dot(normal, normalize(vec3(0.15, 0.9, 0.4))) * 0.5);",
      );
  };
  m.customProgramCacheKey = () => "bake";
  return m;
}

function within(s: Solid, x: number, y: number, z: number): boolean {
  return s.kind !== "wall" && x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1 && z > s.z0 && z < s.z1;
}
