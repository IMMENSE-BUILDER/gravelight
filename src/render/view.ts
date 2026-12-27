import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { PLAYER, WEAPONS } from "../sim/balance";
import { groundAt } from "../sim/map";
import type { Sim, SimEvent } from "../sim/sim";
import { CombatView } from "./combat";
import { Crew } from "./crew";
import { DROP_COLOR, Fx } from "./fx";
import { Hands } from "./hands";
import { TIER_GLOW } from "./kit";
import { Level, PERK_COLOR } from "./level";
import { makeDetail, makeSurfaces } from "./textures";

export type Quality = "low" | "medium" | "high";
const PRESETS: Record<Quality, { ratio: number; samples: number; bloom: boolean; shadow: boolean }> = {
  low: { ratio: 0.75, samples: 0, bloom: false, shadow: false },
  medium: { ratio: 1, samples: 2, bloom: true, shadow: true },
  high: { ratio: 1.75, samples: 4, bloom: true, shadow: true },
};

const Grade = {
  uniforms: { tDiffuse: { value: null }, hurt: { value: 0 }, low: { value: 0 }, white: { value: 0 }, t: { value: 0 } },
  vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float hurt, low, white, t; varying vec2 v;
    vec3 film(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + t) * 43758.5453); }
    bool bad(vec3 c){ return !(abs(c.r) + abs(c.g) + abs(c.b) < 1e4); }
    // An invalid pixel borrows the nearest valid one.
    vec3 mend(vec2 p){ vec2 d = 2. / vec2(textureSize(tDiffuse, 0)); for (int i = 0; i < 8; i++) { float a = float(i) * .785; vec3 c = texture2D(tDiffuse, p + d * vec2(cos(a), sin(a))).rgb; if (!bad(c)) return c; } return vec3(0.); }
    void main(){
      vec2 q = v - .5; float r = length(q * vec2(1.05, 1.));
      vec2 ca = q * r * r * (.004 + hurt * .012);
      vec3 c = vec3(texture2D(tDiffuse, v - ca).r, texture2D(tDiffuse, v).g, texture2D(tDiffuse, v + ca).b) * 1.95;
      if (bad(c)) c = mend(v) * 1.95;
      float l = dot(c, vec3(.2126,.7152,.0722));
      c = mix(vec3(l), c, .93 - low * .72);
      // Sea-green shadows against amber lamplight.
      c = c * mix(vec3(.78,1.,1.1), vec3(1.09,1.,.88), smoothstep(.015, .55, l)) + vec3(-.0012, .0004, .0016);
      c = pow(film(max(c, 0.)), vec3(1./2.2));
      c = mix(c, c * c * (3. - 2. * c), .3);
      c *= mix(1., .42, smoothstep(.36, .88, r));
      c = mix(c, vec3(.36,.012,.016), smoothstep(.22, .75, r) * hurt);
      c += (hash(v) - .5) * mix(.03, .012, clamp(l * 2., 0., 1.));
      gl_FragColor = vec4(mix(c, vec3(1.,.93,.84), white), 1.);
    }`,
};

/** A dim lamplit room for metal and wet floors to reflect. It matches no real room, so any map works. */
function reflections(gl: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(), gen = new THREE.PMREMGenerator(gl);
  const add = (w: number, h: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  s.background = new THREE.Color(0.016, 0.024, 0.032);
  add(20, 20, 0, -5, 0, 0.012, 0.014, 0.016);
  add(1.6, 1.6, -4, 5, -5, 9, 5.2, 2.2); add(1.2, 1.2, 6, 4, 2, 6, 3.6, 1.6); add(1, 1, -2, 5, 6, 6, 3.8, 1.8);
  add(4, 2.4, 9, 1.5, -5, 0.5, 0.95, 1.3); add(5, 2.4, -9, 2, 3, 0.35, 0.62, 0.85); add(9, 0.7, 0, 0.6, -9, 0.16, 0.24, 0.26);
  const t = gen.fromScene(s, 0.015).texture;
  s.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  gen.dispose();
  return t;
}

/** Draws the hands scene over the world, keeping color but clearing depth. */
class HandsPass extends Pass {
  constructor(private readonly hands: Hands) { super(); this.needsSwap = false; }
  render(r: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    r.setRenderTarget(read);
    r.clearDepth();
    r.render(this.hands.scene, this.hands.camera);
  }
}

export class View {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 500);
  readonly level: Level;
  readonly crew: Crew;
  readonly fx = new Fx();
  readonly hands = new Hands();
  readonly combat: CombatView;
  private readonly shine: THREE.Texture;
  private readonly glossy = new Map<THREE.MeshStandardMaterial, THREE.Texture>();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly fill = new THREE.PointLight(0xa8c4d8, 0.55, 7, 1.5);
  private readonly sky = new THREE.HemisphereLight(0x9fbce0, 0x10161c, 0.05);
  private preset = PRESETS.medium;
  private scale = 1;
  private slow = 0;
  private shake = 0;
  private hurt = 0;
  private white = 0;
  private px = 0;
  private pz = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private death = 0;
  private bobT = 0;
  private menuT = 0;
  private readonly light = { r: 0, g: 0, b: 0 };
  private readonly probe = { r: 0, g: 0, b: 0 };
  private probeIn = 0;
  private caseIn = 0;
  private readonly aim = new THREE.Vector3();
  shakeScale = 1;
  /** Turns off camera drift, bob and field-of-view kicks. */
  still = false;
  fov = 75;

  constructor(host: HTMLElement, sim: Sim) {
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.autoClear = false;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.gl.domElement);
    const surfaces = makeSurfaces();
    this.level = new Level(sim.map, surfaces);
    this.crew = new Crew(makeDetail(), this.level.baker);
    this.combat = new CombatView(surfaces.cloth, this.level.baker, this.fx);
    this.fx.ground = (x, z) => groundAt(sim.map, x, z);
    this.scene.add(this.combat.group, this.level.group, this.crew.group, this.fx.group, this.fill, this.sky);
    this.shine = this.hands.scene.environment = reflections(this.gl);
    // Puddles and damp paint, applied by surface name so a rebuilt level gets them too.
    this.level.group.traverse((o) => {
      const s = surfaces[o.name as keyof typeof surfaces];
      if (s && o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        // Reflections cost fill rate, so only the glossiest surfaces get them.
        if (/floor|iron|brass/.test(o.name)) this.glossy.set(o.material, s.roughnessMap);
      }
    });
    this.scene.fog = new THREE.FogExp2(0x0b1118, 0.011);
    this.composer = new EffectComposer(this.gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }));
    const world = new RenderPass(this.scene, this.camera);
    world.clear = true;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.5, 1);
    // One invalid pixel from any shader would be smeared by the blur until the whole frame is black.
    const bright = this.bloom.materialHighPassFilter;
    bright.fragmentShader = bright.fragmentShader.replace(/(vec4 texel = texture2D\( tDiffuse, vUv \);)/, "$1\n if (!(abs(texel.r) + abs(texel.g) + abs(texel.b) < 1e4)) texel = vec4(0.);");
    if (!bright.fragmentShader.includes("1e4")) throw new Error("Bloom shader changed: update the invalid pixel guard");
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(world);
    this.composer.addPass(new HandsPass(this.hands));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    addEventListener("resize", () => this.resize());
    this.setQuality("medium");
  }

  setQuality(q: Quality): void {
    this.preset = PRESETS[q];
    this.scale = 1;
    this.bloom.enabled = this.preset.bloom;
    this.composer.renderTarget1.samples = this.composer.renderTarget2.samples = this.preset.samples;
    this.level.setDetail(!this.preset.shadow);
    this.crew.setDetail(this.preset.shadow);
    this.fx.setDetail(this.preset.shadow);
    for (const [m, wet] of this.glossy) {
      m.roughnessMap = this.preset.shadow ? wet : null;
      m.envMap = this.preset.shadow ? this.shine : null;
      m.envMapIntensity = 0.22;
      m.needsUpdate = true;
    }
    this.resize();
  }

  resize(): void {
    const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, this.preset.ratio) * this.scale;
    this.gl.setPixelRatio(r);
    this.gl.setSize(w, h);
    this.composer.setPixelRatio(r);
    this.composer.setSize(w, h);
    // Bloom is a blur, so half resolution looks the same and costs a quarter.
    this.bloom.setSize(w * r * 0.5, h * r * 0.5);
    this.camera.aspect = this.hands.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.hands.camera.updateProjectionMatrix();
  }

  /** Lowers resolution after sustained slow frames. */
  adapt(dt: number): void {
    if (dt > 0.2) return;
    this.slow += dt > 1 / 45 ? dt : -dt * 0.6;
    this.slow = Math.max(-6, this.slow);
    if (this.slow > 2.5 && this.scale > 0.55) { this.scale -= 0.15; this.slow = 0; this.resize(); }
  }

  mark(sim: Sim): void {
    this.px = sim.player.x;
    this.pz = sim.player.z;
    this.crew.mark(sim.zombies);
    this.combat.foes.mark(sim.zombies);
  }

  reset(sim: Sim): void {
    this.level.reset();
    this.crew.clear();
    this.combat.clear();
    this.fx.clear();
    this.px = sim.player.x;
    this.pz = sim.player.z;
    this.shake = this.hurt = this.white = this.death = 0;
  }

  handle(e: SimEvent, sim: Sim): void {
    const p = sim.player;
    this.combat.handle(e, sim, () => this.hands.muzzle(this.camera));
    switch (e.type) {
      case "shot": {
        const { recoil: r, interval, pellets } = WEAPONS[e.weapon], cam = this.camera;
        this.hands.fire(r, e.tier, interval);
        this.shake = Math.min(1, this.shake + r * 0.06);
        this.fx.muzzle(this.hands.muzzle(cam), TIER_GLOW[e.tier], cam.getWorldDirection(this.aim), pellets > 1 ? 3 : 1);
        this.caseIn = this.hands.pumps ? interval * 0.36 : 0.001;
        break;
      }
      case "blood": this.fx.blood(e.x, e.y, e.z, e.head, this.camera.position); this.fx.tracer(this.hands.muzzle(this.camera), e.x, e.y, e.z); this.crew.hit(sim.zombies, e.x, e.y, e.z, p); break;
      case "impact": this.fx.impact(e.x, e.y, e.z, this.camera.position); this.fx.tracer(this.hands.muzzle(this.camera), e.x, e.y, e.z); break;
      case "kill":
        this.fx.pool(e.zombie.x, e.zombie.z, e.zombie.y);
        if (e.zombie.headless) for (let i = 0; i < 3; i++) this.fx.blood(e.zombie.x, e.zombie.y + 1.55, e.zombie.z, true);
        break;
      case "hurt": this.hurt = 1; this.shake = 1; break;
      case "board": this.level.board(e.window, sim.barriers[e.window].boards); break;
      case "door": this.level.openDoor(e.id); this.shake = Math.min(1, this.shake + 0.3); break;
      case "drop":
        this.fx.burst(p.x, p.y + 1.1, p.z, DROP_COLOR[e.drop]);
        if (e.drop === "flare") { this.white = 0.85; this.shake = 1; }
        break;
      case "revive": this.white = 0.7; this.fx.burst(p.x, p.y + 0.8, p.z, PERK_COLOR.wind, 90); break;
      case "perk": this.fx.burst(p.x - Math.sin(p.yaw), p.y + 1.3, p.z - Math.cos(p.yaw), PERK_COLOR[e.perk]); break;
      case "upgrade": this.fx.burst(p.x - Math.sin(p.yaw), p.y + 1.1, p.z - Math.cos(p.yaw), TIER_GLOW[e.tier], 70); break;
    }
  }

  draw(dt: number, time: number, sim: Sim, alpha: number, yaw: number, pitch: number, playing: boolean): void {
    const p = sim.player, cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
    this.white = Math.max(0, this.white - dt * 1.4);
    this.bobT += dt * p.moving * 1.95;
    const s = this.shake * this.shake * 0.03 * this.shakeScale;
    if (playing) {
      if (p.dead) this.death = Math.min(1, this.death + dt * 1.1);
      const d = this.death * this.death;
      const bob = Math.abs(Math.cos(this.bobT)) * 0.03 * Math.min(1, p.moving / 4) * (1 - p.ads * 0.8) * (this.still ? 0 : this.shakeScale);
      const x = this.px + (p.x - this.px) * alpha, z = this.pz + (p.z - this.pz) * alpha;
      cam.position.set(x, groundAt(sim.map, x, z) + PLAYER.eye - bob - d * 1.25, z);
      cam.rotation.set(pitch + p.recoil + Math.sin(time * 71) * s, yaw + Math.sin(time * 59) * s, Math.sin(time * 47) * s + (this.still ? 0 : d * 1.1), "YXZ");
      const zoom = 1 + (sim.held.def.zoom - 1) * p.ads;
      const fov = this.fov / zoom + (p.sprinting && !this.still ? 3 : 0);
      if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 14); cam.updateProjectionMatrix(); }
      if (sim.escaped) {
        this.level.works.ride(cam.position);
        cam.lookAt(30, 3, -18);
      }
    } else {
      if (!this.still) this.menuT += dt;
      cam.position.set(-6.6, 1.75, 4.6);
      cam.rotation.set(-0.03 + Math.sin(this.menuT * 0.3) * 0.01, -0.72 + Math.sin(this.menuT * 0.12) * 0.16, 0, "YXZ");
      if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
    }
    cam.updateMatrixWorld();
    this.probeIn -= dt;
    if (this.probeIn <= 0) { this.probeIn = 0.08; this.level.baker.sample(p.x, p.y + 1.5, p.z, null, this.probe); }
    for (const c of ["r", "g", "b"] as const) this.fx.light[c] = this.light[c] += (this.probe[c] - this.light[c]) * Math.min(1, dt * 12);
    if (this.caseIn > 0 && (this.caseIn -= dt) <= 0) {
      const from = this.hands.eject(cam);
      if (from) this.fx.eject(from, this.aim.set(1, 0, 0).applyQuaternion(cam.quaternion), this.hands.pumps);
    }
    this.fill.position.copy(cam.position);
    this.level.update(dt, time, sim);
    this.sky.intensity = 0.05 + this.level.flash * 0.9;
    this.combat.update(dt, time, sim, alpha, cam);
    this.shake = Math.min(1, this.shake + this.combat.shake);
    this.combat.shake = 0;
    this.crew.update(dt, sim.zombies, alpha, sim.furyT > 0, cam);
    for (const z of sim.zombies) if (z.state === "rise" && z.kind !== "boss" && Math.random() < dt * 14) this.fx.dirt(z.x, z.z, z.y);
    this.fx.syncDrops(sim.drops, time);
    this.fx.update(dt, this.gl.domElement.height * 0.75, time, cam.position);
    this.hands.scene.visible = playing && !p.dead && !sim.escaped;
    this.hands.update(dt, sim, yaw - this.lastYaw, pitch - this.lastPitch, this.light);
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    const u = this.grade.uniforms, frail = playing ? Math.max(0, 1 - p.hp / (sim.maxHp * 0.7)) : 0;
    u.hurt.value = Math.min(1, this.hurt * 0.6 + frail * 0.75);
    u.low.value = frail;
    u.white.value = this.white * this.level.flashScale;
    u.t.value = time % 10;
    this.composer.render(dt);
  }
}
