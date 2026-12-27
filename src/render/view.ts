import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { PLAYER, WEAPONS } from "../sim/balance";
import { groundAt } from "../sim/map";
import type { Sim, SimEvent } from "../sim/sim";
import { TIER_GLOW } from "./arsenal";
import { CombatView } from "./combat";
import { Crew } from "./crew";
import { DROP_COLOR, Fx } from "./fx";
import { Hands } from "./hands";
import { Level, PERK_COLOR } from "./level";
import { makeSurfaces } from "./textures";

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
    void main(){
      vec2 q = v - .5; float r = length(q * vec2(1.05, 1.));
      vec3 c = texture2D(tDiffuse, v).rgb * 1.75;
      float l = dot(c, vec3(.2126,.7152,.0722));
      c = mix(vec3(l), c, .84 - low * .6);
      c *= mix(vec3(.86,.99,1.12), vec3(1.06,1.,.93), smoothstep(0., .5, l));
      c = pow(film(c), vec3(1./2.2));
      c *= mix(1., .5, smoothstep(.35, .85, r));
      c = mix(c, vec3(.42,.015,.02), smoothstep(.22, .75, r) * hurt);
      c += (hash(v) - .5) * .018;
      gl_FragColor = vec4(mix(c, vec3(1.,.93,.84), white), 1.);
    }`,
};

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
    this.crew = new Crew(surfaces.cloth, this.level.baker);
    this.combat = new CombatView(surfaces.cloth, this.level.baker, this.fx);
    this.scene.add(this.combat.group, this.level.group, this.crew.group, this.fx.group, this.fill, this.sky);
    this.scene.fog = new THREE.FogExp2(0x0b1118, 0.011);
    this.composer = new EffectComposer(this.gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }));
    const world = new RenderPass(this.scene, this.camera);
    world.clear = true;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.55, 0.55, 1);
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
    this.resize();
  }

  resize(): void {
    const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, this.preset.ratio) * this.scale * (this.preset.ratio < 1 ? 1 : 1);
    this.gl.setPixelRatio(r);
    this.gl.setSize(w, h);
    this.composer.setPixelRatio(r);
    this.composer.setSize(w, h);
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
        const r = WEAPONS[e.weapon].recoil;
        this.hands.fire(r, e.tier);
        this.shake = Math.min(1, this.shake + r * 0.06);
        this.fx.muzzle(this.hands.muzzle(this.camera), TIER_GLOW[e.tier]);
        break;
      }
      case "blood": this.fx.blood(e.x, e.y, e.z, e.head); break;
      case "impact": this.fx.impact(e.x, e.y, e.z, this.camera.position); break;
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
      case "perk": this.fx.burst(p.x - Math.sin(p.yaw), 1.3, p.z - Math.cos(p.yaw), PERK_COLOR[e.perk]); break;
      case "upgrade": this.fx.burst(p.x - Math.sin(p.yaw), 1.1, p.z - Math.cos(p.yaw), TIER_GLOW[e.tier], 70); break;
    }
  }

  draw(dt: number, time: number, sim: Sim, alpha: number, yaw: number, pitch: number, playing: boolean): void {
    const p = sim.player, cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
    this.white = Math.max(0, this.white - dt * 1.4);
    this.bobT += dt * p.moving * 2.05;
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
    this.level.baker.sample(p.x, p.y + 1.5, p.z, null, this.light);
    this.fill.position.copy(cam.position);
    this.level.update(dt, time, sim);
    this.sky.intensity = 0.05 + this.level.flash * 0.9;
    this.combat.update(dt, time, sim, alpha, cam);
    this.shake = Math.min(1, this.shake + this.combat.shake);
    this.combat.shake = 0;
    this.crew.update(dt, sim.zombies, alpha, sim.furyT > 0);
    for (const z of sim.zombies) if (z.state === "rise" && z.kind !== "boss" && Math.random() < dt * 14) this.fx.dirt(z.x, z.z, z.y);
    this.fx.syncDrops(sim.drops, time, (x, z) => groundAt(sim.map, x, z));
    this.fx.update(dt, this.gl.domElement.height * 0.75);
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
