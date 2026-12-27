import * as THREE from "three";
import { BOSS, FOES, SWELL } from "../sim/balance";
import type { Shell } from "../sim/hazards";
import { groundAt } from "../sim/map";
import type { Sim, SimEvent, Zombie } from "../sim/sim";
import { TIER_GLOW } from "./arsenal";
import type { Baker } from "./bake";
import { Foes } from "./foes";
import type { Fx } from "./fx";
import { softDot, type Surface } from "./textures";

const SEGMENTS = 260, RINGS = 8;
type RGBA = [number, number, number, number];
interface Arc { points: THREE.Vector3[]; t: number; color: THREE.Color }
interface Wave { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number; span: number; r: number }
interface Flash { sprite: THREE.Sprite; t: number; span: number; size: number }

const MARK = `
  uniform vec3 color; uniform float fill, alpha, lane; varying vec2 v;
  void main(){
    float a;
    if (lane > .5) {
      float edge = smoothstep(.36, .46, abs(v.x - .5)), run = smoothstep(.0, .02, fill - v.y);
      float chevron = smoothstep(.55, .75, fract((v.y - abs(v.x - .5) * .16) * 7. - fill * 2.));
      a = edge * .9 + run * (.16 + chevron * .3);
      a *= smoothstep(1., .85, v.y) * smoothstep(0., .06, v.y);
    } else {
      float r = length(v - .5) * 2.;
      if (r > 1.) discard;
      a = smoothstep(.93, .97, r) + smoothstep(fill + .01, fill - .02, r) * (.14 + .3 * smoothstep(fill - .3, fill, r));
    }
    gl_FragColor = vec4(color * (1. + fill), a * alpha);
  }`;

/** Everything drawn for special foes, thrown things, blasts, fire and attack warnings. */
export class CombatView {
  readonly group = new THREE.Group();
  readonly foes: Foes;
  /** Extra camera shake asked for since the last frame. */
  shake = 0;
  private readonly dot = softDot();
  private readonly boom = new THREE.PointLight(0xffa050, 0, 12, 1.6);
  private readonly blaze = new THREE.PointLight(0xff8030, 0, 8, 1.7);
  private readonly shells = new Map<number, THREE.Group>();
  private readonly flames = new Map<number, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>();
  private readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly waves: Wave[] = [];
  private readonly flashes: Flash[] = [];
  private readonly arcs: Arc[] = [];
  private readonly ribbon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly shellGeo = {
    flare: new THREE.CapsuleGeometry(0.035, 0.08, 4, 10).rotateX(Math.PI / 2),
    glob: new THREE.SphereGeometry(0.13, 14, 10),
    flask: new THREE.LatheGeometry([[0, -0.1], [0.06, -0.1], [0.068, 0], [0.024, 0.07], [0.02, 0.13], [0, 0.13]].map(([r, y]) => new THREE.Vector2(r, y)), 14),
  };
  private readonly shellMat = {
    flare: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.4, 0.9) }),
    glob: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.5, 1.15) }),
    flask: new THREE.MeshStandardMaterial({ color: 0xa8763a, emissive: 0xff7a28, emissiveIntensity: 1.2, roughness: 0.3 }),
  };

  constructor(cloth: Surface, baker: Baker, private readonly fx: Fx) {
    this.foes = new Foes(cloth, baker, this.dot);
    this.group.add(this.foes.group, this.boom, this.blaze);
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4,
        uniforms: { color: { value: new THREE.Color() }, fill: { value: 0 }, alpha: { value: 1 }, lane: { value: 0 } },
        vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: MARK,
      }));
      m.visible = false;
      m.frustumCulled = false;
      this.marks.push(m);
      this.group.add(m);
    }
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5,
        uniforms: { color: { value: new THREE.Color() }, k: { value: 0 } },
        vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 color; uniform float k; varying vec2 v; void main(){ float r = length(v - .5) * 2.; float a = smoothstep(k - .22, k, r) * smoothstep(k + .02, k, r); gl_FragColor = vec4(color, a * (1. - k) * .9); }",
      }));
      mesh.visible = false;
      this.waves.push({ mesh, t: 1, span: 1, r: 1 });
      this.group.add(mesh);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sprite.visible = false;
      this.flashes.push({ sprite, t: 1, span: 1, size: 1 });
      this.group.add(sprite);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SEGMENTS * 12), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(SEGMENTS * 12), 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    g.setIndex(idx);
    this.ribbon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.ribbon.frustumCulled = false;
    this.group.add(this.ribbon);
  }

  private wave(x: number, y: number, z: number, r: number, color: number, span: number): void {
    const w = this.waves.reduce((a, b) => (b.t / b.span > a.t / a.span ? b : a));
    w.t = 0; w.span = span; w.r = r;
    w.mesh.position.set(x, y, z);
    w.mesh.material.uniforms.color.value.set(color).multiplyScalar(2);
  }

  private flash(x: number, y: number, z: number, size: number, color: number, span: number, light: number): void {
    const f = this.flashes.reduce((a, b) => (b.t / b.span > a.t / a.span ? b : a));
    f.t = 0; f.span = span; f.size = size;
    f.sprite.position.set(x, y, z);
    f.sprite.material.color.set(color).multiplyScalar(4);
    f.sprite.material.rotation = Math.random() * 6;
    if (light > this.boom.intensity * 0.5) { this.boom.position.set(x, y + 0.4, z); this.boom.color.set(color); this.boom.intensity = light; }
  }

  private spray(x: number, y: number, z: number, n: number, speed: number, up: number, c: RGBA, size: number, life: number, gravity: number): void {
    const r = Math.random;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, s = speed * (0.25 + r() * 0.75);
      this.fx.spawn(x, y, z, Math.cos(a) * s, up * (r() * 1.3 - 0.2), Math.sin(a) * s, c, size * (0.6 + r() * 0.8), life * (0.6 + r() * 0.7), gravity);
    }
  }

  handle(e: SimEvent, sim: Sim, muzzle: () => THREE.Vector3): void {
    const p = sim.player, g = "x" in e && "z" in e ? groundAt(sim.map, e.x, e.z) : 0;
    switch (e.type) {
      case "blast": {
        const near = Math.max(0, 1 - Math.hypot(e.x - p.x, e.z - p.z) / 12);
        if (e.kind === "flare") {
          this.flash(e.x, e.y + 0.2, e.z, 3.4, 0xff9038, 0.26, 34);
          this.wave(e.x, g + 0.05, e.z, e.r, 0xff9a4a, 0.4);
          this.spray(e.x, e.y, e.z, 26, 6, 4.5, [4, 1.7, 0.4, 1], 0.05, 0.55, 8);
          this.spray(e.x, e.y + 0.1, e.z, 7, 1.6, 1.4, [0.16, 0.13, 0.12, 0.55], 0.7, 1.1, -0.5);
          this.shake += near * 0.55;
        } else if (e.kind === "swell") {
          this.flash(e.x, g + 1.1, e.z, 3, 0xb8d838, 0.24, 22);
          this.wave(e.x, g + 0.05, e.z, e.r, 0xb8d838, 0.45);
          this.spray(e.x, g + 1.1, e.z, 34, 5.5, 4.5, [0.5, 0.62, 0.14, 1], 0.09, 0.8, 9);
          this.spray(e.x, g + 0.9, e.z, 14, 3.4, 2.6, [0.24, 0.05, 0.04, 0.95], 0.12, 0.8, 9);
          this.spray(e.x, g + 0.9, e.z, 9, 1.8, 0.8, [0.22, 0.27, 0.1, 0.4], 0.9, 1.5, -0.25);
          for (let i = 0; i < 3; i++) this.fx.pool(e.x + Math.random() * 1.6 - 0.8, e.z + Math.random() * 1.6 - 0.8, g);
          this.shake += near * 0.6;
        } else if (e.kind === "slam") {
          this.wave(e.x, g + 0.06, e.z, e.r, 0xd8c8a8, 0.42);
          this.spray(e.x, g + 0.12, e.z, 26, 5, 3.4, [0.3, 0.28, 0.25, 0.95], 0.07, 0.7, 9);
          this.spray(e.x, g + 0.2, e.z, 9, 2.6, 0.7, [0.3, 0.29, 0.28, 0.35], 0.8, 1.1, -0.2);
          this.flash(e.x, g + 0.3, e.z, 1.4, 0xffc88a, 0.12, 8);
          this.shake += near * 0.85;
        } else if (e.kind === "glob") {
          this.spray(e.x, e.y, e.z, 14, 2.8, 2.6, [0.15, 0.85, 0.65, 0.95], 0.06, 0.5, 9);
          this.flash(e.x, e.y, e.z, 0.8, 0x38d8b0, 0.14, 4);
        } else {
          this.flash(e.x, e.y, e.z, e.r * 0.75, 0xff9040, 0.17, 12);
          this.spray(e.x, e.y, e.z, 12, 4, 3, [4, 1.6, 0.4, 1], 0.035, 0.4, 7);
        }
        break;
      }
      case "blocked":
        this.spray(e.x, e.y, e.z, e.broke ? 30 : 7, e.broke ? 5 : 3, 2.6, [4.5, 3, 1.3, 1], 0.02, 0.35, 9);
        if (e.broke) { this.wave(e.x, g + 0.05, e.z, 1.4, 0xffd890, 0.35); this.shake += 0.2; }
        break;
      case "arc": {
        const at = e.points.map((q) => new THREE.Vector3(...q)), tier = sim.held.tier;
        if (sim.held.def.id === "stormglass") at.unshift(muzzle());
        this.arcs.push({ points: at, t: 0.13, color: new THREE.Color(tier ? TIER_GLOW[tier] : 0x7fb4ff).multiplyScalar(3.4) });
        const last = at[at.length - 1];
        this.flash(last.x, last.y, last.z, 0.9, tier ? TIER_GLOW[tier] : 0x8fc0ff, 0.12, 9);
        for (const q of at.slice(1)) this.spray(q.x, q.y, q.z, 3, 2, 2, [1.6, 2.6, 4, 1], 0.02, 0.25, 6);
        break;
      }
      case "rally": this.wave(e.x, g + 0.05, e.z, 7, 0xffd070, 0.9); break;
      case "boss":
        if (e.up) { this.shake += 0.8; for (let i = 0; i < 4; i++) this.fx.pool(e.x + Math.random() - 0.5, e.z + Math.random() - 0.5, g); }
        else { this.flash(e.x, g + 1.4, e.z, 5, 0xffb050, 0.6, 40); this.wave(e.x, g + 0.05, e.z, 9, 0xffb868, 1.1); this.spray(e.x, g + 1.5, e.z, 70, 6, 6, [3.5, 1.9, 0.6, 1], 0.05, 1.2, 6); this.shake += 1; }
        break;
      case "kill":
        // Heavy damage takes more than a head.
        if (e.zombie.kind === "crew" && e.zombie.hp < -e.zombie.maxHp * 0.8) this.spray(e.zombie.x, g + 1.1, e.zombie.z, 16, 3.4, 3.4, [0.22, 0.02, 0.02, 0.95], 0.08, 0.6, 9);
        break;
    }
  }

  private tells(sim: Sim): void {
    let n = 0;
    const next = (x: number, z: number, w: number, l: number, turn: number, fill: number, color: number, lane = 0, alpha = 0.26) => {
      const m = this.marks[n++];
      if (!m) return;
      const u = m.material.uniforms;
      m.visible = true;
      m.position.set(x, groundAt(sim.map, x, z) + 0.035, z);
      m.scale.set(w, 1, l);
      m.rotation.y = turn;
      u.fill.value = Math.min(1, fill); u.color.value.set(color); u.lane.value = lane; u.alpha.value = alpha;
    };
    const tell = (z: Zombie) => {
      if (z.kind === "boss" && z.state === "rise") { next(z.x, z.z, 3, 3, 0, z.t / BOSS.rise, 0xff9a3a); return; }
      if (z.state !== "act") return;
      if (z.move === "fuse") next(z.x, z.z, SWELL.radius * 2, SWELL.radius * 2, 0, z.t / SWELL.fuse, 0xb8e02a);
      if (z.move === "slam" && !z.swiped) next(z.x + Math.sin(z.yaw) * BOSS.slam.ahead, z.z + Math.cos(z.yaw) * BOSS.slam.ahead, BOSS.slam.radius * 2, BOSS.slam.radius * 2, 0, z.t / BOSS.slam.wind, 0xff5a2a);
      if (z.move === "wind" || z.move === "rush") {
        const l = BOSS.rush.speed * BOSS.rush.time;
        const x = z.move === "wind" ? z.x : z.x - z.ax * BOSS.rush.speed * z.t, zz = z.move === "wind" ? z.z : z.z - z.az * BOSS.rush.speed * z.t;
        next(x + z.ax * l * 0.5, zz + z.az * l * 0.5, 1.7, l, Math.atan2(-z.ax, -z.az), z.move === "wind" ? z.t / BOSS.rush.wind : 1, 0xff5a2a, 1, z.move === "wind" ? 0.4 : 0.2);
      }
    };
    for (const z of sim.zombies) if (z.kind !== "crew" && z.state !== "dead") tell(z);
    for (; n < this.marks.length; n++) this.marks[n].visible = false;
  }

  private syncShells(sim: Sim, ahead: number): void {
    for (const s of sim.hazards.shells) {
      let g = this.shells.get(s.id);
      if (!g) {
        g = new THREE.Group();
        g.add(new THREE.Mesh(this.shellGeo[s.kind], this.shellMat[s.kind]));
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: { flare: 0xff7a30, flask: 0xff8a30, glob: 0x3affc8 }[s.kind], blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8 }));
        halo.scale.setScalar(s.kind === "glob" ? 0.75 : 0.55);
        g.add(halo);
        this.shells.set(s.id, g);
        this.group.add(g);
      }
      g.position.set(s.x + s.vx * ahead, s.y + s.vy * ahead, s.z + s.vz * ahead);
      if (s.kind === "flask") g.rotation.x = s.t * 11;
      else g.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      this.trail(s);
    }
    for (const [id, g] of this.shells) if (!sim.hazards.shells.some((s) => s.id === id)) {
      this.group.remove(g);
      ((g.children[1] as THREE.Sprite).material as THREE.Material).dispose();
      this.shells.delete(id);
    }
  }

  private trail(s: Shell): void {
    const r = () => Math.random() - 0.5;
    if (s.t < 0.04) return;
    if (s.kind === "glob") { if (Math.random() < 0.6) this.fx.spawn(s.x + r() * 0.1, s.y + r() * 0.1, s.z + r() * 0.1, r() * 0.4, 0, r() * 0.4, [0.1, 0.8, 0.6, 0.7], 0.07, 0.35, 3); }
    else this.fx.spawn(s.x, s.y, s.z, r() * 0.7, r() * 0.7 + 0.3, r() * 0.7, s.kind === "flare" ? [3, 1.1, 0.35, 0.9] : [1.8, 0.7, 0.2, 0.7], 0.05, 0.22, -0.6);
  }

  private syncFires(sim: Sim, dt: number, time: number): void {
    const p = sim.player;
    let near = Infinity, power = 0;
    for (const f of sim.hazards.fires) {
      let m = this.flames.get(f.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, uniforms: { t: { value: 0 }, life: { value: 1 } },
          vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
          fragmentShader: `uniform float t, life; varying vec2 v;
            float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
            float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
            void main(){ vec2 q = v - .5; float r = length(q) * 2.; float w = n(q * 9. + vec2(t, -t * .7)) * .6 + n(q * 21. - t * 1.7) * .4;
              float a = smoothstep(1., .55, r + (w - .5) * .7) * life; gl_FragColor = vec4(mix(vec3(.3,.035,.0), vec3(1.5,.5,.06), smoothstep(.4, .85, w)) * a * (.15 + w * .75), 1.); }`,
        }));
        m.scale.setScalar(f.r * 2.1);
        m.position.set(f.x, f.y + 0.03, f.z);
        this.flames.set(f.id, m);
        this.group.add(m);
      }
      const life = Math.min(1, f.t / 0.8);
      m.material.uniforms.t.value = time * 2.2; m.material.uniforms.life.value = life;
      for (let k = dt * 46 * life; k > Math.random(); k--) {
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * f.r * 0.9;
        this.fx.spawn(f.x + Math.cos(a) * r, f.y + 0.08, f.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.4, 1 + Math.random() * 1.3, (Math.random() - 0.5) * 0.4, [2.6, 0.85 + Math.random() * 0.5, 0.16, 0.6], 0.05 + Math.random() * 0.06, 0.35 + Math.random() * 0.35, -0.9);
      }
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < near) { near = d; power = life; this.blaze.position.set(f.x, f.y + 0.8, f.z); }
    }
    this.blaze.intensity = power * (3.6 + Math.sin(time * 23) * 0.7 + Math.sin(time * 37) * 0.5);
    for (const [id, m] of this.flames) if (!sim.hazards.fires.some((f) => f.id === id)) { this.group.remove(m); m.geometry.dispose(); m.material.dispose(); this.flames.delete(id); }
  }

  private syncArcs(dt: number, cam: THREE.Camera): void {
    const g = this.ribbon.geometry, pos = g.attributes.position as THREE.BufferAttribute, col = g.attributes.color as THREE.BufferAttribute;
    let n = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3(), eye = new THREE.Vector3();
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const arc = this.arcs[i];
      if ((arc.t -= dt) <= 0) { this.arcs.splice(i, 1); continue; }
      const c = arc.color.clone().multiplyScalar(arc.t / 0.13);
      for (let k = 0; k + 1 < arc.points.length; k++) {
        const from = arc.points[k], to = arc.points[k + 1], l = from.distanceTo(to), steps = Math.max(4, Math.min(14, Math.ceil(l / 0.4)));
        for (let strand = 0; strand < 2; strand++) {
          a.copy(from);
          for (let s = 1; s <= steps && n < SEGMENTS; s++, n++) {
            const w = Math.sin((s / steps) * Math.PI) * (0.16 + strand * 0.12);
            b.lerpVectors(from, to, s / steps).add(eye.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(s === steps ? 0 : w * 2));
            side.subVectors(b, a).cross(eye.subVectors(cam.position, a)).normalize().multiplyScalar(strand ? 0.007 : 0.017);
            pos.setXYZ(n * 4, a.x - side.x, a.y - side.y, a.z - side.z); pos.setXYZ(n * 4 + 1, a.x + side.x, a.y + side.y, a.z + side.z);
            pos.setXYZ(n * 4 + 2, b.x - side.x, b.y - side.y, b.z - side.z); pos.setXYZ(n * 4 + 3, b.x + side.x, b.y + side.y, b.z + side.z);
            for (let v = 0; v < 4; v++) col.setXYZ(n * 4 + v, c.r, c.g, c.b);
            a.copy(b);
          }
        }
      }
    }
    g.setDrawRange(0, n * 6);
    this.ribbon.visible = n > 0;
    if (n) pos.needsUpdate = col.needsUpdate = true;
  }

  update(dt: number, time: number, sim: Sim, alpha: number, cam: THREE.Camera): void {
    this.foes.update(dt, sim.zombies, alpha, sim.furyT > 0);
    this.tells(sim);
    this.syncShells(sim, (alpha - 1) / 60);
    this.syncFires(sim, dt, time);
    this.syncArcs(dt, cam);
    for (const z of sim.zombies) {
      if (z.state === "dead") continue;
      const h = FOES[z.kind].shape[3];
      if (z.burn > 0 && Math.random() < dt * 26) this.fx.spawn(z.x + (Math.random() - 0.5) * 0.4, z.y + 0.5 + Math.random() * (h - 0.4), z.z + (Math.random() - 0.5) * 0.4, 0, 1.3, 0, [2.6, 0.9, 0.2, 0.8], 0.12, 0.4, -0.8);
      if (z.chill > 0 && Math.random() < dt * 14) this.fx.spawn(z.x + (Math.random() - 0.5) * 0.5, z.y + Math.random() * h, z.z + (Math.random() - 0.5) * 0.5, 0, -0.3, 0, [0.7, 1.3, 1.9, 0.7], 0.05, 0.5, 0.4);
      if (z.haste > 0 && Math.random() < dt * 9) this.fx.spawn(z.x, z.y + 1.72, z.z, 0, 0.5, 0, [2.6, 1.7, 0.4, 0.8], 0.05, 0.4, -0.4);
      if (z.kind === "boss" && z.state === "rise") for (let i = 0; i < 2; i++) this.spray(z.x, z.y + 0.06, z.z, 1, 2.2, 3, [0.12, 0.16, 0.18, 0.9], 0.1, 0.7, 8);
      if (z.move === "coil" && Math.random() < dt * 20) this.fx.dirt(z.x, z.z, z.y);
    }
    this.boom.intensity *= Math.exp(-dt * 11);
    for (const w of this.waves) {
      w.t += dt;
      const k = w.t / w.span;
      w.mesh.visible = k < 1;
      w.mesh.scale.setScalar(w.r * 2);
      w.mesh.material.uniforms.k.value = Math.min(1, 1 - (1 - k) * (1 - k));
    }
    for (const f of this.flashes) {
      f.t += dt;
      const k = f.t / f.span;
      f.sprite.visible = k < 1;
      f.sprite.scale.setScalar(f.size * (0.55 + k * 0.6));
      f.sprite.material.opacity = Math.max(0, 1 - k * k);
    }
  }

  /** Shows one of everything so its shaders compile before play begins. */
  warm(on: boolean): void {
    this.foes.warm(on);
    this.marks[0].visible = on;
    for (const w of this.waves) w.mesh.visible = on;
    for (const f of this.flashes) f.sprite.visible = on;
    this.ribbon.visible = on;
  }

  clear(): void {
    this.foes.clear();
    this.arcs.length = 0;
    this.boom.intensity = this.blaze.intensity = this.shake = 0;
  }
}
