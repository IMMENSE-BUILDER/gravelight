import * as THREE from "three";
import type { DropId } from "../sim/balance";
import type { Drop } from "../sim/sim";
import { makeDetail, softDot, splat } from "./textures";

const N = 1100, CASES = 48, TRACERS = 24;
/** Particle shapes drawn by the point shader. */
const SOFT = 0, SMOKE = 1, STREAK = 2, DROP = 3;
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
  private readonly kind = new Float32Array(N);
  private readonly drag = new Float32Array(N);
  private readonly grow = new Float32Array(N);
  private readonly cases: THREE.InstancedMesh;
  private readonly caseMat = new THREE.MeshStandardMaterial({ color: 0xb98a3c, metalness: 0.9, roughness: 0.3 });
  private readonly shells = Array.from({ length: CASES }, () => ({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), t: 0, s: 1, rang: false }));
  private shell = 0;
  private readonly tracers: THREE.InstancedMesh;
  private readonly rays = Array.from({ length: TRACERS }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), t: 0 }));
  private ray = 0;
  private readonly motes: THREE.ShaderMaterial;
  private readonly specks: THREE.Points;
  /** Light where the player stands, so smoke and brass match the room. */
  readonly light = { r: 0.2, g: 0.2, b: 0.2 };
  /** Called when a spent case first hits the floor. */
  onCase: (x: number, z: number, big: boolean) => void = () => {};
  /** Floor height at a point. */
  ground: (x: number, z: number) => number = () => 0;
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
    this.geo.setAttribute("vel", new THREE.BufferAttribute(this.vel, 3));
    this.geo.setAttribute("kind", new THREE.BufferAttribute(this.kind, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { detail: { value: makeDetail() }, h: { value: 700 } },
      vertexShader: `attribute vec4 tint; attribute vec3 vel; attribute float size, kind; uniform float h; varying vec4 c; varying vec3 f; varying vec2 dir;
        void main(){
          c = tint; vec4 p = modelViewMatrix * vec4(position, 1.); vec3 v = mat3(modelViewMatrix) * vel;
          f = vec3(kind, fract(position.x * 3.1 + position.z * 1.7) * step(kind, 1.5) , smoothstep(.15, .7, -p.z));
          float s = length(v.xy) + .001; dir = v.xy / s;
          gl_PointSize = min(size * h / max(.1, -p.z), 900.); gl_Position = projectionMatrix * p;
          if (tint.a <= 0.) gl_Position = vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: `uniform sampler2D detail; varying vec4 c; varying vec3 f; varying vec2 dir;
        void main(){
          vec2 q = gl_PointCoord * 2. - 1.; float d = length(q), a;
          if (f.x > 1.5 && f.x < 2.5) { vec2 k = vec2(q.x, -q.y); float l = dot(k, dir), w = dot(k, vec2(-dir.y, dir.x)); a = smoothstep(1., .1, abs(l)) * smoothstep(.16, .02, abs(w)); }
          else if (f.x > .5 && f.x < 1.5) { float n = texture2D(detail, gl_PointCoord * .34 + f.y).r; a = smoothstep(1., .15, d + (n - .5) * .9) * mix(.55, 1., n) * f.z; }
          else if (f.x > 2.5) a = smoothstep(1., .75, d);
          else { a = max(0., 1. - d); a *= a; }
          a *= c.a; if (a < .008) discard;
          gl_FragColor = vec4(c.rgb, a);
        }`,
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.frustumCulled = false;
    const flat = (map: THREE.Texture, color: number, n: number, opacity: number) => {
      const m = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), n);
      m.count = 0;
      m.frustumCulled = false;
      return m;
    };
    this.stains = flat(splat(), 0x1a0304, 90, 0.92);
    this.marks = flat(this.dot, 0x030303, 80, 1);
    this.cases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0055, 0.006, 0.026, 8), this.caseMat, CASES);
    this.tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.012, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.7), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }), TRACERS);
    this.cases.frustumCulled = this.tracers.frustumCulled = false;
    this.cases.count = this.tracers.count = 0;
    const M = 420, mg = new THREE.BufferGeometry(), mp = Float32Array.from({ length: M * 3 }, () => Math.random());
    mg.setAttribute("position", new THREE.BufferAttribute(mp, 3));
    // Damp air: specks that wrap around the camera, so they need no knowledge of the map.
    this.motes = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, eye: { value: new THREE.Vector3() }, h: { value: 700 }, tint: { value: new THREE.Color() } },
      vertexShader: `uniform float t, h; uniform vec3 eye; varying float a;
        void main(){ vec3 b = vec3(9., 4., 9.), s = position, p = s * b + vec3(sin(t * .21 + s.y * 40.) * .5 + t * .1, -t * (.05 + s.x * .08), cos(t * .17 + s.x * 30.) * .5);
          p = mod(p - eye, b) - b * .5 + eye; vec4 v = viewMatrix * vec4(p, 1.); float d = -v.z;
          a = smoothstep(4.4, 2., d) * smoothstep(.3, 1., d) * (.35 + .65 * fract(s.z * 17.)); gl_PointSize = max(1.2, h * .0052 * (.5 + s.x) / max(.1, d)); gl_Position = projectionMatrix * v; }`,
      fragmentShader: "uniform vec3 tint; varying float a; void main(){ float d = length(gl_PointCoord * 2. - 1.); gl_FragColor = vec4(tint * a * max(0., 1. - d), 1.); }",
    });
    const specks = new THREE.Points(mg, this.motes);
    specks.frustumCulled = false;
    this.specks = specks;
    this.group.add(points, this.flash, this.stains, this.marks, this.cases, this.tracers, specks);
  }

  setDetail(on: boolean): void { this.specks.visible = on; }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: [number, number, number, number], size: number, life: number, gravity: number, kind = SOFT, grow = 0, drag = 0): void {
    const i = this.next;
    this.next = (i + 1) % N;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set(c, i * 4);
    this.alpha[i] = c[3];
    this.size[i] = size;
    this.life[i] = this.span[i] = life;
    this.grav[i] = gravity;
    this.kind[i] = kind;
    this.grow[i] = grow;
    this.drag[i] = drag;
  }

  /** Smoke tinted by the light around the player. */
  private smoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, a: number, size: number, life: number, grow: number): void {
    const l = this.light;
    this.spawn(x, y, z, vx, vy, vz, [0.05 + l.r * 0.55, 0.055 + l.g * 0.55, 0.065 + l.b * 0.55, a], size, life, -0.25, SMOKE, grow, 2.2);
  }

  blood(x: number, y: number, z: number, head: boolean, cam?: THREE.Vector3): void {
    const r = Math.random, l = cam ? Math.hypot(x - cam.x, z - cam.z) || 1 : 1, dx = cam ? (x - cam.x) / l : 0, dz = cam ? (z - cam.z) / l : 0;
    for (let i = 0; i < (head ? 26 : 13); i++) {
      const s = r() * (head ? 4.4 : 3), back = i % 3 ? 1 : -0.6;
      this.spawn(x, y, z, dx * s * back + (r() - 0.5) * 2.2, r() * 2.6 - 0.3, dz * s * back + (r() - 0.5) * 2.2, [0.11, 0.008, 0.009, 0.95], 0.014 + r() * 0.03, 0.4 + r() * 0.35, 10, i % 2 ? STREAK : DROP);
    }
    for (let i = 0; i < (head ? 3 : 1); i++) this.spawn(x, y, z, dx * 1.6 + (r() - 0.5), 0.4, dz * 1.6 + (r() - 0.5), [0.1, 0.012, 0.012, 0.62], head ? 0.24 : 0.16, 0.42, 0, SMOKE, 0.9, 3);
    if (r() < (head ? 1 : 0.3)) {
      const px = x + dx * (0.5 + r() * 0.6) + (r() - 0.5) * 0.4, pz = z + dz * (0.5 + r() * 0.6) + (r() - 0.5) * 0.4;
      this.pool(px, pz, this.ground(px, pz), 0.28 + r() * 0.3);
    }
  }

  tracer(a: THREE.Vector3, x: number, y: number, z: number): void {
    const t = this.rays[this.ray++ % TRACERS];
    t.a.copy(a); t.b.set(x, y, z); t.t = 1;
  }

  /** Throws a spent case out of the gun. */
  eject(p: THREE.Vector3, right: THREE.Vector3, big: boolean): void {
    const c = this.shells[this.shell++ % CASES], r = Math.random;
    c.p.copy(p); c.v.copy(right).multiplyScalar(1.7 + r() * 0.9); c.v.y += 1.6 + r() * 0.8; c.t = 7; c.rang = false; c.s = big ? 1.9 : 1;
    c.r.set(r() * 6, r() * 6, r() * 6); c.w.set(r() * 30 - 15, r() * 30 - 15, r() * 24);
  }

  impact(x: number, y: number, z: number, cam: THREE.Vector3): void {
    const r = Math.random, l = Math.hypot(cam.x - x, cam.y - y, cam.z - z) || 1, bx = (cam.x - x) / l, bz = (cam.z - z) / l;
    for (let i = 0; i < 8; i++) this.spawn(x, y, z, bx * r() * 3 + (r() - 0.5) * 3.4, r() * 3.2, bz * r() * 3 + (r() - 0.5) * 3.4, [4.2, 2.1, 0.7, 1], 0.05 + r() * 0.05, 0.12 + r() * 0.22, 9, STREAK);
    for (let i = 0; i < 2; i++) this.smoke(x + bx * 0.05, y, z + bz * 0.05, bx * (0.5 + r()), 0.25 + r() * 0.4, bz * (0.5 + r()), 0.4, 0.09, 0.7 + r() * 0.4, 0.55);
    for (let i = 0; i < 3; i++) this.spawn(x, y, z, bx * r() * 2 + (r() - 0.5) * 2, r() * 2, bz * r() * 2 + (r() - 0.5) * 2, [0.06, 0.06, 0.06, 1], 0.014, 0.5, 9, DROP);
    const d = new THREE.Object3D(), n = new THREE.Vector3(cam.x - x, cam.y - y, cam.z - z);
    const ax = Math.abs(n.x), az = Math.abs(n.z);
    if (y < this.ground(x, z) + 0.03) n.set(0, 1, 0);
    else if (ax > az) n.set(Math.sign(n.x), 0, 0);
    else n.set(0, 0, Math.sign(n.z));
    d.position.set(x, y, z).addScaledVector(n, 0.012);
    d.lookAt(d.position.clone().add(n));
    d.scale.setScalar(0.06 + Math.random() * 0.035);
    d.updateMatrix();
    this.marks.setMatrixAt(this.hole++ % 80, d.matrix);
    this.marks.count = Math.min(80, this.hole);
    this.marks.instanceMatrix.needsUpdate = true;
  }

  pool(x: number, z: number, y = 0, size = 0.9 + Math.random() * 0.6): void {
    const d = new THREE.Object3D();
    d.position.set(x, y + 0.015 + (this.stain % 9) * 0.001, z);
    d.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
    d.scale.set(size, size * (0.75 + Math.random() * 0.4), 1);
    d.updateMatrix();
    this.stains.setMatrixAt(this.stain++ % 90, d.matrix);
    this.stains.count = Math.min(90, this.stain);
    this.stains.instanceMatrix.needsUpdate = true;
  }

  dirt(x: number, z: number, y = 0): void {
    const r = Math.random, px = x + (r() - 0.5) * 0.6, pz = z + (r() - 0.5) * 0.6;
    for (let i = 0; i < 2; i++) this.spawn(px, y + 0.05, pz, (r() - 0.5) * 1.6, 1.4 + r() * 1.8, (r() - 0.5) * 1.6, [0.07, 0.08, 0.09, 0.95], 0.03 + r() * 0.03, 0.6, 9, DROP);
    this.smoke(px, y + 0.1, pz, 0, 0.5, 0, 0.22, 0.2, 0.9, 0.5);
  }

  muzzle(p: THREE.Vector3, color: number, aim: THREE.Vector3, power = 1): void {
    const r = Math.random;
    this.flash.position.copy(p);
    this.flash.color.set(color);
    this.flash.intensity = 11 + power * 4;
    for (let i = 0; i < 2 + power; i++) this.smoke(p.x, p.y, p.z, aim.x * (1.5 + r() * 1.5), aim.y + 0.25 + r() * 0.2, aim.z * (1.5 + r() * 1.5), 0.13, 0.05, 0.6 + r() * 0.5, 0.5);
    const k = this.flash.color, c: [number, number, number, number] = [k.r * 4.4, k.g * 4.4, k.b * 4.4, 1];
    for (let i = 0; i < 2 + power * 3; i++) this.spawn(p.x, p.y, p.z, aim.x * 9 + (r() - 0.5) * 4, aim.y * 9 + (r() - 0.5) * 4, aim.z * 9 + (r() - 0.5) * 4, c, 0.035, 0.05 + r() * 0.09, 6, STREAK);
  }

  burst(x: number, y: number, z: number, color: number, n = 40): void {
    const c = new THREE.Color(color).multiplyScalar(2.5), r = Math.random;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, s = 1 + r() * 4;
      this.spawn(x, y, z, Math.cos(a) * s, r() * 4 - 0.5, Math.sin(a) * s, [c.r, c.g, c.b, 1], i % 2 ? 0.11 : 0.05, 0.5 + r() * 0.5, 3, i % 2 ? STREAK : SOFT, 0, 1.4);
    }
  }

  syncDrops(list: readonly Drop[], time: number): void {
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
      g.position.set(d.x, this.ground(d.x, d.z) + 0.95 + Math.sin(time * 2.6) * 0.06, d.z);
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

  update(dt: number, height: number, time: number, cam: THREE.Vector3): void {
    this.flash.intensity *= Math.exp(-dt * 30);
    this.mat.uniforms.h.value = this.motes.uniforms.h.value = height;
    this.motes.uniforms.t.value = time;
    this.motes.uniforms.eye.value.copy(cam);
    this.motes.uniforms.tint.value.setRGB(0.05 + this.light.r * 0.3, 0.06 + this.light.g * 0.3, 0.07 + this.light.b * 0.3);
    this.caseMat.emissive.setRGB(this.light.r * 0.5, this.light.g * 0.32, this.light.b * 0.12);
    this.moveCases(dt);
    this.moveTracers(dt);
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      if (this.drag[i]) { const k = Math.exp(-dt * this.drag[i]); for (let a = 0; a < 3; a++) this.vel[i * 3 + a] *= k; }
      for (let k = 0; k < 3; k++) this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3] = this.vel[i * 3 + 2] = 0; }
      this.size[i] += dt * this.grow[i];
      this.col[i * 4 + 3] = Math.max(0, this.life[i] / this.span[i]) * this.alpha[i];
    }
    for (const k of ["position", "tint", "size", "vel", "kind"]) this.geo.attributes[k].needsUpdate = true;
  }

  private moveCases(dt: number): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let n = 0;
    for (const c of this.shells) {
      if (c.t <= 0) continue;
      c.t -= dt;
      c.v.y -= 9.8 * dt;
      c.p.addScaledVector(c.v, dt);
      c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
      const rest = this.ground(c.p.x, c.p.z) + 0.007 * c.s;
      if (c.p.y < rest) {
        if (!c.rang) this.onCase(c.p.x, c.p.z, c.s > 1);
        c.rang = true;
        c.p.y = rest; c.v.y = c.v.y < -0.7 ? c.v.y * -0.36 : 0; c.v.x *= 0.55; c.v.z *= 0.55; c.w.multiplyScalar(0.45);
        if (!c.v.y) { c.w.set(0, 0, 0); c.r.set(Math.PI / 2, c.r.y, 0, "YXZ"); }
      }
      this.cases.setMatrixAt(n++, m.compose(c.p, q.setFromEuler(c.r), s.setScalar(c.s * Math.min(1, c.t))));
    }
    this.cases.count = n;
    this.cases.instanceMatrix.needsUpdate = true;
  }

  private moveTracers(dt: number): void {
    const o = new THREE.Object3D();
    let n = 0;
    for (const t of this.rays) {
      if (t.t <= 0) continue;
      const len = t.a.distanceTo(t.b), k = 1 - t.t, near = Math.min(0.92, k + 0.12), far = Math.min(1, near + 0.4);
      t.t -= dt * 15;
      if (len < 2.5) continue;
      o.position.lerpVectors(t.a, t.b, (near + far) / 2);
      o.lookAt(t.b);
      o.scale.set(1, 1, len * (far - near));
      o.updateMatrix();
      this.tracers.setMatrixAt(n++, o.matrix);
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (const c of this.shells) c.t = 0;
    for (const t of this.rays) t.t = 0;
    this.life.fill(0);
    this.stain = this.hole = this.stains.count = this.marks.count = 0;
    for (const [id, g] of this.drops) this.removeDrop(id, g);
  }
}
