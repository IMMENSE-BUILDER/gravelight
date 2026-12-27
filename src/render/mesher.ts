import * as THREE from "three";
import type { Baker } from "./bake";
import type { SurfaceName } from "./textures";

interface Part { pos: number[]; nor: number[]; uv: number[]; idx: number[]; col: number[] }

/** Collects static geometry into one mesh per surface. */
export class Mesher {
  private readonly parts = new Map<SurfaceName, Part>();

  private part(s: SurfaceName): Part {
    let p = this.parts.get(s);
    if (!p) this.parts.set(s, (p = { pos: [], nor: [], uv: [], idx: [], col: [] }));
    return p;
  }

  /** A subdivided rectangle: origin plus two edge vectors. `scale` is metres per texture repeat. */
  quad(s: SurfaceName, o: THREE.Vector3Tuple, u: THREE.Vector3Tuple, v: THREE.Vector3Tuple, scale: number, tint = 1, cell = 0.5): void {
    const p = this.part(s);
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu < 0.01 || lv < 0.01) return;
    const nu = Math.max(1, Math.ceil(lu / cell)), nv = Math.max(1, Math.ceil(lv / cell));
    const n = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).normalize();
    const base = p.pos.length / 3;
    const flat = Math.abs(n.y) > 0.7;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = i / nu, b = j / nv;
        const x = o[0] + u[0] * a + v[0] * b, y = o[1] + u[1] * a + v[1] * b, z = o[2] + u[2] * a + v[2] * b;
        p.pos.push(x, y, z);
        p.nor.push(n.x, n.y, n.z);
        p.col.push(tint, tint, tint);
        if (flat) p.uv.push(x / scale, -z / scale);
        else p.uv.push((Math.abs(n.x) > 0.7 ? z : x) / scale, y / scale);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i, c = a + nu + 1;
        p.idx.push(a, a + 1, c + 1, a, c + 1, c);
      }
  }

  box(s: SurfaceName, x: number, y: number, z: number, w: number, h: number, d: number, scale = 1.2, tint = 1, cell = 0.5): void {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    this.quad(s, [x0, y0, z1], [w, 0, 0], [0, h, 0], scale, tint, cell);
    this.quad(s, [x1, y0, z0], [-w, 0, 0], [0, h, 0], scale, tint, cell);
    this.quad(s, [x1, y0, z1], [0, 0, -d], [0, h, 0], scale, tint, cell);
    this.quad(s, [x0, y0, z0], [0, 0, d], [0, h, 0], scale, tint, cell);
    this.quad(s, [x0, y1, z1], [w, 0, 0], [0, 0, -d], scale, tint, cell);
    if (y0 > 0.02) this.quad(s, [x0, y0, z0], [w, 0, 0], [0, 0, d], scale, tint, cell);
  }

  geo(s: SurfaceName, g: THREE.BufferGeometry, m: THREE.Matrix4, tint = 1, uvScale = 1): void {
    const p = this.part(s), base = p.pos.length / 3;
    const src = g.clone().applyMatrix4(m), pos = src.attributes.position, nor = src.attributes.normal, uv = src.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      p.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      p.nor.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      p.uv.push((uv?.getX(i) ?? 0) * uvScale, (uv?.getY(i) ?? 0) * uvScale);
      p.col.push(tint, tint, tint);
    }
    if (src.index) for (let i = 0; i < src.index.count; i++) p.idx.push(base + src.index.getX(i));
    else for (let i = 0; i < pos.count; i++) p.idx.push(base + i);
    src.dispose();
  }

  build(mats: Record<SurfaceName, THREE.Material>, baker: Baker): THREE.Mesh[] {
    const c = { r: 0, g: 0, b: 0 };
    return [...this.parts].map(([s, p]) => {
      const bake = new Float32Array(p.pos.length);
      for (let i = 0; i < bake.length; i += 3) {
        baker.sample(p.pos[i], p.pos[i + 1], p.pos[i + 2], [p.nor[i], p.nor[i + 1], p.nor[i + 2]], c);
        bake[i] = c.r; bake[i + 1] = c.g; bake[i + 2] = c.b;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(p.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(p.nor, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(p.uv, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(p.col, 3));
      g.setAttribute("bake", new THREE.BufferAttribute(bake, 3));
      g.setIndex(p.idx);
      const m = new THREE.Mesh(g, mats[s]);
      m.name = s;
      return m;
    });
  }
}
