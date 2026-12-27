import * as THREE from "three";
import type { DropId } from "../sim/balance";
import type { Drop } from "../sim/sim";
import { softDot } from "./textures";

const N = 700;
export const DROP_COLOR: Record<DropId, number> = { flare: 0xff6a3c, ammo: 0x8bd8ff, fury: 0xff3355, double: 0xffd65a };

/** Pooled point particles plus blood stains, bullet marks and floating drops. */
export class Fx {
  readonly group = new THREE.Group();
  readonly flash = new THREE.PointLight(0xffb268, 0, 11, 1.6);
  private readonly pos = new Float32Array(N * 3);
  private readonly vel = new Float32Array(N * 3);
  private readonly col = new Float32Array(N * 4);
  private readonly size = new Float32Array(N);
  private readonly life = new Float32Array(N);
  private readonly span = new Float32Array(N).fill(1);
  private readonly grav = new Float32Array(N);
  private readonly alpha = new Float32Array(N);
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private readonly stains: THREE.InstancedMesh;
  private readonly marks: THREE.InstancedMesh;
  private stain = 0;
  private hole = 0;
  private readonly drops = new Map<number, THREE.Group>();
  private readonly dot = softDot();

  constructor() {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("tint", new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: this.dot }, h: { value: 700 } },
      vertexShader: "attribute vec4 tint; attribute float size; uniform float h; varying vec4 c; void main(){ c = tint; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * h / max(0.1, -p.z); gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform sampler2D map; varying vec4 c; void main(){ float a = texture2D(map, gl_PointCoord).a * c.a; if (a < 0.01) discard; gl_FragColor = vec4(c.rgb, a); }",
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.frustumCulled = false;
    const flat = (color: number, n: number, opacity: number) => {
      const m = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: this.dot, color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), n);
      m.count = 0;
      m.frustumCulled = false;
      return m;
    };
    this.stains = flat(0x120304, 90, 0.85);
    this.marks = flat(0x050505, 80, 0.8);
    this.group.add(points, this.flash, this.stains, this.marks);
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: [number, number, number, number], size: number, life: number, gravity: number): void {
    const i = this.next;
    this.next = (i + 1) % N;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set(c, i * 4);
    this.alpha[i] = c[3];
    this.size[i] = size;
    this.life[i] = this.span[i] = life;
    this.grav[i] = gravity;
  }

  blood(x: number, y: number, z: number, head: boolean): void {
    const r = Math.random;
    for (let i = 0; i < (head ? 16 : 8); i++) this.spawn(x, y, z, (r() - 0.5) * 2.6, r() * 2.4, (r() - 0.5) * 2.6, [0.2, 0.018, 0.02, 0.95], 0.03 + r() * 0.05, 0.35 + r() * 0.3, 9);
    this.spawn(x, y, z, 0, 0.3, 0, [0.16, 0.02, 0.02, 0.5], head ? 0.5 : 0.32, 0.3, 0);
  }

  impact(x: number, y: number, z: number, cam: THREE.Vector3): void {
    const r = Math.random;
    for (let i = 0; i < 5; i++) this.spawn(x, y, z, (r() - 0.5) * 3, r() * 2.6, (r() - 0.5) * 3, [2.6, 1.5, 0.6, 1], 0.018, 0.16 + r() * 0.2, 9);
    this.spawn(x, y, z, 0, 0.5, 0, [0.4, 0.4, 0.4, 0.3], 0.28, 0.55, -0.4);
    const d = new THREE.Object3D(), n = new THREE.Vector3(cam.x - x, cam.y - y, cam.z - z);
    const ax = Math.abs(n.x), az = Math.abs(n.z);
    if (y < 0.03) n.set(0, 1, 0);
    else if (ax > az) n.set(Math.sign(n.x), 0, 0);
    else n.set(0, 0, Math.sign(n.z));
    d.position.set(x, y, z).addScaledVector(n, 0.012);
    d.lookAt(d.position.clone().add(n));
    d.scale.setScalar(0.07);
    d.updateMatrix();
    this.marks.setMatrixAt(this.hole++ % 80, d.matrix);
    this.marks.count = Math.min(80, this.hole);
    this.marks.instanceMatrix.needsUpdate = true;
  }

  pool(x: number, z: number, y = 0): void {
    const d = new THREE.Object3D();
    d.position.set(x, y + 0.015 + (this.stain % 9) * 0.001, z);
    d.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
    d.scale.set(0.9 + Math.random() * 0.7, 0.8 + Math.random() * 0.5, 1);
    d.updateMatrix();
    this.stains.setMatrixAt(this.stain++ % 90, d.matrix);
    this.stains.count = Math.min(90, this.stain);
    this.stains.instanceMatrix.needsUpdate = true;
  }

  dirt(x: number, z: number, y = 0): void {
    this.spawn(x + (Math.random() - 0.5) * 0.6, y + 0.05, z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 1.6, (Math.random() - 0.5) * 1.2, [0.09, 0.1, 0.11, 0.9], 0.08, 0.6, 8);
  }

  muzzle(p: THREE.Vector3, upgraded: boolean): void {
    this.flash.position.copy(p);
    this.flash.color.set(upgraded ? 0x6fe6ff : 0xffb268);
    this.flash.intensity = 13;
    this.spawn(p.x, p.y, p.z, 0, 0.5, 0, [0.5, 0.5, 0.52, 0.12], 0.3, 0.6, -0.3);
  }

  burst(x: number, y: number, z: number, color: number, n = 40): void {
    const c = new THREE.Color(color).multiplyScalar(2.5), r = Math.random;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, s = 1 + r() * 4;
      this.spawn(x, y, z, Math.cos(a) * s, r() * 4 - 0.5, Math.sin(a) * s, [c.r, c.g, c.b, 1], 0.05, 0.5 + r() * 0.5, 3);
    }
  }

  syncDrops(list: readonly Drop[], time: number, ground: (x: number, z: number) => number): void {
    for (const d of list) {
      let g = this.drops.get(d.id);
      if (!g) {
        g = new THREE.Group();
        const color = new THREE.Color(DROP_COLOR[d.type]);
        const core = new THREE.MeshStandardMaterial({ color: 0x20282c, emissive: color, emissiveIntensity: 1.3, roughness: 0.3, metalness: 0.6 });
        const add = (geo: THREE.BufferGeometry) => g!.add(new THREE.Mesh(geo, core));
        if (d.type === "ammo") for (let i = 0; i < 3; i++) add(new THREE.CapsuleGeometry(0.045, 0.2, 4, 10).translate(-0.12 + i * 0.12, 0, 0));
        if (d.type === "flare") { add(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 14).rotateZ(0.5)); add(new THREE.SphereGeometry(0.09, 12, 10).translate(-0.1, 0.18, 0)); }
        if (d.type === "fury") { add(new THREE.OctahedronGeometry(0.19)); add(new THREE.TorusGeometry(0.24, 0.018, 8, 28)); }
        if (d.type === "double") for (const x of [-0.09, 0.09]) add(new THREE.CylinderGeometry(0.14, 0.14, 0.035, 22).rotateX(Math.PI / 2).translate(x, x * 0.4, x * 0.4));
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 }));
        halo.scale.setScalar(1.3);
        g.add(halo);
        this.drops.set(d.id, g);
        this.group.add(g);
      }
      g.position.set(d.x, ground(d.x, d.z) + 0.95 + Math.sin(time * 2.6) * 0.06, d.z);
      g.rotation.y = time * 1.8;
      g.visible = d.life > 7 || Math.sin(d.life * 14) > -0.3;
    }
    for (const [id, g] of this.drops) if (!list.some((d) => d.id === id)) this.removeDrop(id, g);
  }

  private removeDrop(id: number, g: THREE.Group): void {
    this.group.remove(g);
    this.drops.delete(id);
    for (const o of g.children) {
      // Sprites share one geometry inside Three.js, so only their material is freed.
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) o.material.dispose();
    }
  }

  update(dt: number, height: number): void {
    this.flash.intensity *= Math.exp(-dt * 30);
    this.mat.uniforms.h.value = height;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3] = this.vel[i * 3 + 2] = 0; }
      if (this.grav[i] <= 0) this.size[i] += dt * 0.5;
      this.col[i * 4 + 3] = Math.max(0, this.life[i] / this.span[i]) * this.alpha[i];
    }
    for (const k of ["position", "tint", "size"]) this.geo.attributes[k].needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.stain = this.hole = this.stains.count = this.marks.count = 0;
    for (const [id, g] of this.drops) this.removeDrop(id, g);
  }
}
