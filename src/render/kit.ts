import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Tier } from "../sim/balance";
import type { Sculpt } from "./sculpt";
import { makeDetail } from "./textures";

type Finish = { color: number; rough: number; metal: number; /** Bare metal showing on edges, 0 to 1. */ wear?: number; /** How strongly grain and dirt show. */ grime?: number; grain?: number };

const FINISH = {
  blued: { color: 0x23282e, rough: 0.3, metal: 0.85, wear: 0.9, grime: 0.5 },
  steel: { color: 0x7b8286, rough: 0.3, metal: 0.95, wear: 0.3, grime: 0.8 },
  enamel: { color: 0x1d4a4c, rough: 0.42, metal: 0.15, wear: 1, grime: 0.9 },
  brass: { color: 0xa87a35, rough: 0.28, metal: 0.95, wear: 0.4, grime: 0.8 },
  black: { color: 0x0d0e10, rough: 0.6, metal: 0.3, wear: 0.15, grime: 0.4 },
  walnut: { color: 0x54301b, rough: 0.42, metal: 0, wear: 0, grime: 0.7, grain: 1 },
  rope: { color: 0x8a7650, rough: 0.95, metal: 0, wear: 0, grime: 1 },
  paint: { color: 0x7a2418, rough: 0.6, metal: 0, wear: 0, grime: 0.8 },
} satisfies Record<string, Finish>;
export type FinishName = keyof typeof FINISH;

const cache = new Map<string, THREE.MeshStandardMaterial>();
/** Trim, veins and muzzle color of each upgrade: brass, sea light, phosphor, ember. */
export const TIER_GLOW = [0xffb268, 0x38e0e8, 0x9dff5a, 0xff8a2c] as const;
/** Shared clock so tempered metal can pulse. */
export const pulse = { value: 0 };

/** Metal and wood with worn edges. Upgraded guns add glowing veins in the color of their tier. */
export function finish(name: FinishName, tier: Tier): THREE.MeshStandardMaterial {
  const key = name + tier, old = cache.get(key);
  if (old) return old;
  const f: Finish = FINISH[name], m = new THREE.MeshStandardMaterial({ color: f.color, roughness: f.rough, metalness: f.metal });
  const glow = new THREE.Color(TIER_GLOW[tier]).multiplyScalar(1.75), veins = tier > 0 && (name === "blued" || name === "enamel" || name === "steel" || name === "brass");
  if (veins) m.color.lerp(new THREE.Color(TIER_GLOW[tier]).multiplyScalar(0.03), 0.6);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { detail: { value: makeDetail() }, pulse });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vP, vN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position; vN = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D detail; uniform float pulse; varying vec3 vP, vN;
        vec3 grit(vec3 p, vec3 n){ vec3 w = n * n; return texture2D(detail, p.zy).rgb * w.x + texture2D(detail, p.xz).rgb * w.y + texture2D(detail, p.xy).rgb * w.z; }`)
      .replace("#include <map_fragment>", `
        vec3 on = normalize(vN), an = abs(on), g1 = grit(vP * 5., on), g2 = grit(vP * 19., on);
        float edge = 1. - smoothstep(.9, .985, max(an.x, max(an.y, an.z)));
        float worn = smoothstep(.46, .62, edge * .5 + g2.r * .35 + g1.r * .2) * ${(f.wear ?? 0).toFixed(2)};
        worn = max(worn, smoothstep(.84, .96, g1.r + g2.g * .16) * ${((f.wear ?? 0) * 0.55).toFixed(2)});
        float dirt = mix(1., .45 + g1.g * .75, ${(f.grime ?? 0.5).toFixed(2)});
        ${f.grain ? "float ring = texture2D(detail, vec2(vP.z * 1.3 + vP.y * .4, vP.y * 16. + vP.x * 9. + g1.r * .5)).r; diffuseColor.rgb *= mix(.45, 1.45, ring);" : ""}
        diffuseColor.rgb *= dirt;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.27, .28, .29), worn);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(roughness * mix(.75, 1.7, g2.g) - worn * .08, .1, 1.);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = mix(metalness, .95, worn);")
      .replace("#include <emissivemap_fragment>", veins ? `
        float vein = grit(vP * 2.6 + .13, on).b, thin = smoothstep(.55, 1., vein);
        totalEmissiveRadiance += vec3(${glow.toArray().map((v) => v.toFixed(3)).join(", ")}) * (thin * .95 + smoothstep(0., .8, vein) * .1) * (.65 + .35 * sin(pulse * 2.4 + vP.z * 22.));` : "");
  };
  m.customProgramCacheKey = () => key;
  cache.set(key, m);
  return m;
}

/** Skin, leather and cloth from a sculpt. */
export const flesh = (): THREE.MeshStandardMaterial => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.detail = { value: makeDetail() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aFinish; varying vec3 vP, vN, vF;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position; vN = normal; vF = aFinish;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D detail; varying vec3 vP, vN, vF;
        vec3 grit(vec3 p, vec3 n){ vec3 w = n * n; return texture2D(detail, p.zy).rgb * w.x + texture2D(detail, p.xz).rgb * w.y + texture2D(detail, p.xy).rgb * w.z; }`)
      .replace("#include <map_fragment>", "vec3 on = normalize(vN), g1 = grit(vP * 4., on), g2 = grit(vP * 17., on); diffuseColor.rgb *= mix(.6, 1.25, g1.r) * mix(.75, 1.15, g2.g);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vF.x * mix(.7, 1.3, g2.r), .15, 1.);")
      .replace("#include <normal_fragment_maps>", `float hgt = g2.g * .0004 + g1.g * .0005; vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1); normal = normalize(abs(det) * normal + sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2));`);
  };
  m.customProgramCacheKey = () => "flesh";
  return m;
};

/** A sculpt as a plain mesh geometry, with its creases baked into the colors. */
export function solid(s: Sculpt): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = s.position.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) col[i * 3 + k] = s.color[i * 4 + k] * s.color[i * 4 + 3];
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aFinish", new THREE.Float32BufferAttribute(s.finish, 3));
  g.setIndex(s.index);
  return g;
}

/** Parts bin for building guns. Bore runs along -z, up is +y. Everything of one finish becomes one mesh. */
export class Kit {
  private readonly bins = new Map<string, { to: THREE.Object3D; name: FinishName; list: THREE.BufferGeometry[] }>();
  constructor(readonly tier: Tier) {}

  add(name: FinishName, g: THREE.BufferGeometry, to: THREE.Object3D): this {
    const key = name + to.id, bin = this.bins.get(key) ?? { to, name, list: [] };
    this.bins.set(key, bin);
    const c = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(c.attributes)) if (k !== "position" && k !== "normal") c.deleteAttribute(k);
    bin.list.push(c);
    return this;
  }
  /** Side profile in (forward, up) metres, extruded to `w` wide with a bevel. */
  side(name: FinishName, to: THREE.Object3D, pts: [number, number][], w: number, bevel = 0.003, x = 0): this {
    const s = new THREE.Shape(pts.map(([f, u]) => new THREE.Vector2(f, u)));
    const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
    return this.add(name, g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(Math.PI / 2).translate(x, 0, 0), to);
  }
  /** Lathe along the bore from (z, radius) pairs. */
  turn(name: FinishName, to: THREE.Object3D, y: number, pts: [number, number][], seg = 22, x = 0): this {
    return this.add(name, new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(Math.max(0.0001, r), -z)).reverse(), seg).rotateX(-Math.PI / 2).translate(x, y, 0), to);
  }
  tube(name: FinishName, to: THREE.Object3D, y: number, z0: number, z1: number, r: number, seg = 18, x = 0): this {
    const b = Math.min(0.002, r * 0.2);
    return this.turn(name, to, y, [[z0, 0], [z0, r - b], [z0 - b, r], [z1 + b, r], [z1, r - b], [z1, 0]], seg, x);
  }
  box(name: FinishName, to: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): this {
    return this.add(name, new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), to);
  }
  ring(name: FinishName, to: THREE.Object3D, r: number, wire: number, x: number, y: number, z: number, face: "side" | "bore" = "bore", arc = Math.PI * 2): this {
    const g = new THREE.TorusGeometry(r, wire, 8, 24, arc);
    if (face === "side") g.rotateY(Math.PI / 2);
    return this.add(name, g.translate(x, y, z), to);
  }
  /** Slotted screw heads on both sides. */
  screw(to: THREE.Object3D, x: number, y: number, z: number, r = 0.0042): this {
    for (const s of [-1, 1]) {
      this.add("steel", new THREE.CylinderGeometry(r, r * 1.1, 0.0016, 12).rotateZ(-s * Math.PI / 2).translate(s * x, y, z), to);
      this.add("black", new THREE.BoxGeometry(0.0006, r * 1.7, 0.001).rotateX(0.6).translate(s * (x + 0.0008), y, z), to);
    }
    return this;
  }
  clay(name: FinishName, to: THREE.Object3D, s: Sculpt): this {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
    g.setIndex(s.index);
    return this.add(name, g, to);
  }
  finish(): void {
    for (const { to, name, list } of this.bins.values()) {
      const g = mergeGeometries(list);
      for (const l of list) l.dispose();
      to.add(new THREE.Mesh(g, finish(name, this.tier)));
    }
    this.bins.clear();
  }
}
