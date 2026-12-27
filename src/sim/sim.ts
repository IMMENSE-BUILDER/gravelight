import {
  ANGLE, ARC, BOSS, DROP, DROPS, FLASK, FOES, GAIT_SPEED, HATCH, HONE, MELEE, MOODS, OBJECTIVE, PERKS, PERK_LIMIT, PIPE, PLAYER, POINTS, REFILL_CAP,
  SECOND_WIND_LIMIT, SHELL, STEP, STRAGGLER, SUPPLIES, TIERS, TRAP, VEST, WEAPONS, ZOMBIE,
  bossHealth, moodOf, runnerShare, spawnDelay, sprinterShare, supplyPrice, tideCount, zombieHealth,
  type DropId, type FoeKind, type Gait, type PerkId, type SupplyId, type Tier, type WeaponDef, type WeaponId,
} from "./balance";
import { begin as act, guarded, nextArrival, openGround, rollKind, shieldFor, think, type Move } from "./foes";
import { Hazards, type BlastKind } from "./hazards";
import { clearLine, pushOut, rayColumn, raySphere, rayWorld } from "./collide";
import { areaAt, buildMap, groundAt, WADE, type DoorDef, type GameMap, type StationDef, type WindowDef, type ZoneId } from "./map";
import { Nav } from "./nav";
import { Objectives, type Beat, type Task } from "./objectives";
import { Rng } from "./rng";
import { Traps } from "./traps";
import { STANDARD, type Rules } from "./rules";

export interface SimInput {
  moveX: number;
  moveY: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  fire: boolean;
  ads: boolean;
  reload: boolean;
  use: boolean;
  melee: boolean;
  throw: boolean;
  swap: boolean;
  slot: number;
}
export const idleInput = (): SimInput => ({
  moveX: 0, moveY: 0, yaw: 0, pitch: 0, sprint: false, fire: false, ads: false,
  reload: false, use: false, melee: false, throw: false, swap: false, slot: -1,
});

export interface Gun { def: WeaponDef; tier: Tier; /** Times honed after the last tier. */ hone: number; mag: number; reserve: number }
export type GunAction = "ready" | "reload" | "melee" | "swap";
export type ZombieState = "rise" | "approach" | "window" | "vault" | "chase" | "attack" | "act" | "dead";

export interface Zombie {
  id: number;
  x: number; y: number; z: number;
  yaw: number;
  speed: number;
  moved: number;
  gait: Gait;
  hp: number;
  maxHp: number;
  state: ZombieState;
  t: number;
  window: Barrier;
  swiped: boolean;
  stagger: number;
  stun: number;
  headless: boolean;
  fallDir: number;
  look: number;
  slot: number;
  stuck: number;
  kind: FoeKind;
  /** The special move in progress while `state` is "act", and the direction it is aimed. */
  move: Move;
  ax: number; az: number;
  /** Seconds until the next special move, and how many more it will hold back for. */
  cool: number;
  patience: number;
  shield: number;
  /** Seconds left of slowing, speeding up and burning. */
  chill: number; haste: number; burn: number;
  /** Knockback velocity. */
  kx: number; kz: number;
  /** Height above the ground while leaping. */
  air: number;
}
export interface Barrier { def: WindowDef; boards: number; queue: Zombie[] }
export interface Drop { id: number; type: DropId; x: number; z: number; life: number }

/** What killed a zombie when it was not the last shot, strike or Flare Burst. */
/** What killed a foe, when it is not simply the latest shot or strike. */
export type Cause = "fire" | "trap" | "self" | "swell" | WeaponId;
export type SimEvent =
  | { type: "shot"; weapon: WeaponId; tier: Tier }
  | { type: "dry" | "reload" | "shell" | "swap" | "denied" | "buy" | "revive" | "death" }
  | { type: "impact"; x: number; y: number; z: number }
  | { type: "blood"; x: number; y: number; z: number; head: boolean }
  | { type: "hitmark"; kill: boolean; head: boolean; blocked?: boolean }
  | { type: "blocked"; x: number; y: number; z: number; broke: boolean }
  | { type: "blast"; kind: BlastKind; x: number; y: number; z: number; r: number }
  | { type: "arc"; points: [number, number, number][] }
  | { type: "warn"; zombie: Zombie; move: Move }
  | { type: "lob" | "rally" | "shatter"; x: number; z: number }
  | { type: "meet"; kind: FoeKind }
  | { type: "boss"; up: boolean; x: number; z: number }
  | { type: "supply"; supply: SupplyId }
  | { type: "throw" | "interrupt" }
  | { type: "melee"; hit: boolean }
  | { type: "kill"; zombie: Zombie; by?: Cause }
  | { type: "swing"; x: number; z: number }
  | { type: "hurt"; angle: number }
  | { type: "points"; amount: number }
  | { type: "board"; window: number; up: boolean }
  | { type: "door"; id: string }
  | { type: "tide"; tide: number }
  | { type: "ebb"; tide: number }
  | { type: "drop"; drop: DropId }
  | { type: "perk"; perk: PerkId }
  | { type: "upgrade"; weapon: WeaponId; tier: Tier; hone: number }
  | { type: "objective"; beat: Beat }
  | { type: "trap"; id: string; on: boolean }
  | { type: "escaped" };

export interface Prompt { text: string; cost: number; hold: boolean; affordable: boolean; progress?: number }

type Target =
  | { kind: "door"; door: DoorDef }
  | { kind: "station"; station: StationDef }
  | { kind: "window"; barrier: Barrier }
  | { kind: "task"; task: Task };

export class Sim {
  readonly map: GameMap;
  readonly nav: Nav;
  readonly rng: Rng;
  readonly events: SimEvent[] = [];
  readonly zombies: Zombie[] = [];
  readonly barriers: Barrier[];
  readonly drops: Drop[] = [];
  readonly openDoors = new Set<string>();
  readonly objectives: Objectives;
  readonly traps: Traps;
  /** The player left on the cutter. The simulation stops here. */
  escaped = false;
  readonly hazards = new Hazards();
  /** Special foes seen so far this run. */
  readonly met = new Set<FoeKind>();

  time = 0;
  tide = 0;
  toSpawn = 0;
  /** Arrivals so far this tide. */
  spawned = 0;
  rest = 3;
  /** 0 to 1: recent damage and crowding. High values slow the spawner for a moment. */
  pressure = 0;
  furyT = 0;
  doubleT = 0;

  player = {
    x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0,
    /** Upward kick in radians, shared by the shots and the view. */
    recoil: 0,
    hp: PLAYER.health as number, stamina: PLAYER.stamina as number,
    points: PLAYER.startPoints as number, earned: 0, kills: 0, heads: 0, shots: 0, hits: 0,
    sprinting: false, winded: false, ads: 0, dead: false, lastHurt: -99, perks: [] as PerkId[], windsUsed: 0, moving: 0,
    flasks: FLASK.start as number, vest: 0,
    /** Seconds of slowed movement left. */
    slowed: 0,
  };
  guns: Gun[] = [];
  gun = 0;
  action: GunAction = "ready";
  actionT = 0;
  actionLen = 1;
  prompt: Prompt | null = null;

  private cooldown = 0;
  private burstLeft = 0;
  private throwIn = 0;
  private bloom = 0;
  private meleeDone = false;
  private nextGun = 0;
  private spawnIn = 0;
  navIn = 0;
  private repairT = 0;
  private taskT = 0;
  private taskId = "";
  boardPoints = 0;
  private dropsThisTide = 0;
  dropChance = 0.02;
  nextId = 1;
  private prev = idleInput();
  private readonly dir = { x: 0, z: 0 };

  constructor(seed: number, readonly rules: Rules = STANDARD) {
    this.rng = new Rng(seed);
    this.map = buildMap();
    this.nav = new Nav(this.map);
    this.barriers = this.map.windows.map((def) => ({ def, boards: rules.boards, queue: [] }));
    this.player.x = this.map.spawn.x;
    this.player.z = this.map.spawn.z;
    this.guns.push(this.makeGun(rules.weapon));
    this.guns[0].reserve = rules.reserve;
    this.player.points = rules.points;
    this.player.perks.push(...rules.perks);
    for (const d of this.map.doors.filter((d) => !d.powered).sort((a, b) => a.cost - b.cost).slice(0, rules.doors)) this.openDoor(d.id);
    this.events.length = 0;
    this.nav.setTarget(this.player.x, this.player.z);
    const sim = this;
    this.objectives = new Objectives({
      map: this.map,
      player: this.player,
      get tide() { return sim.tide; },
      beat: (beat) => this.emit({ type: "objective", beat }),
      openDoor: (id) => this.openDoor(id),
      supply: () => { for (const g of this.guns) g.reserve = this.reserveSize(g); this.addPoints(OBJECTIVE.supplyPoints, true); },
      escape: () => { this.escaped = true; this.emit({ type: "escaped" }); },
    }, seed);
    this.traps = new Traps({
      map: this.map,
      player: this.player,
      zombies: this.zombies,
      trapHit: (i, damage) => {
        const z = this.zombies[i];
        if (z.kind === "boss") { this.damage(z, Math.min(damage, z.maxHp * TRAP.bossShare), false, "burn", 0, 0); return; }
        z.hp -= damage;
        if (z.hp <= 0) this.kill(z, false, "trap");
      },
      trapPlayer: (damage, x, z) => this.hurt(damage, x, z),
      trapSwitched: (id, on) => this.emit({ type: "trap", id, on }),
    });
  }

  get held(): Gun { return this.guns[this.gun]; }
  get maxHp(): number { return this.has("iron") ? 200 : PLAYER.health; }
  get maxStamina(): number { return this.has("legs") ? PLAYER.stamina * 2 : PLAYER.stamina; }
  get alive(): number { return this.zombies.reduce((n, z) => n + (z.state === "dead" ? 0 : 1), 0); }
  get remaining(): number { return this.toSpawn + this.alive; }
  has(p: PerkId): boolean { return this.player.perks.includes(p); }
  magSize(g: Gun): number { return Math.round(g.def.mag * TIERS[g.tier].ammo); }
  reserveSize(g: Gun): number { return Math.round(g.def.reserve * TIERS[g.tier].ammo); }
  tierCost(g: Gun): number { return g.tier === 3 ? HONE.cost + HONE.rise * g.hone : TIERS[g.tier + 1].cost; }
  ammoCost(g: Gun): number {
    const s = this.map.stations.find((x) => x.type === "gun" && x.weapon === g.def.id);
    return Math.min(REFILL_CAP, Math.round((s?.type === "gun" ? s.cost : 1000) / 20) * 10 * TIERS[g.tier].refill);
  }
  supplyCost(id: SupplyId): number { return supplyPrice(id, this.tide); }
  get boss(): Zombie | null { return this.zombies.find((z) => z.kind === "boss" && z.state !== "dead") ?? null; }
  aimHeight(z: Zombie, head: boolean): number { const f = FOES[z.kind].shape; return head ? f[0] : f[3] * 0.82; }
  get spread(): number {
    const d = this.held.def, p = this.player;
    const hip = d.spreadHip * (1 + Math.min(1, p.moving / PLAYER.walk) * 0.35) + this.bloom;
    return hip + (d.spreadAds + this.bloom * 0.3 - hip) * p.ads;
  }

  private makeGun(id: WeaponId): Gun {
    const def = WEAPONS[id];
    return { def, tier: 0, hone: 0, mag: def.mag, reserve: def.reserve };
  }
  emit(e: SimEvent): void { this.events.push(e); }

  step(input: SimInput): void {
    if (this.escaped) return;
    const dt = STEP;
    this.time += dt;
    if (this.player.dead) {
      this.updateZombies(dt);
      return;
    }
    this.updatePlayer(input, dt);
    this.updateGun(input, dt);
    this.updateInteract(input, dt);
    if (this.escaped) return;
    this.objectives.step(dt);
    this.traps.step(dt);
    this.navIn -= dt;
    if (this.navIn <= 0) {
      this.navIn = 0.2;
      this.nav.setTarget(this.player.x, this.player.z);
    }
    this.updateTide(dt);
    this.updateZombies(dt);
    this.hazards.step(this, dt);
    this.updateDrops(dt);
    this.prev = { ...input };
  }

  // Player

  private updatePlayer(input: SimInput, dt: number): void {
    const p = this.player;
    p.yaw = input.yaw;
    p.pitch = Math.max(-1.5, Math.min(1.5, input.pitch));
    const len = Math.hypot(input.moveX, input.moveY);
    const k = len > 1 ? 1 / len : 1;
    const mx = input.moveX * k, my = input.moveY * k;
    const wants = input.sprint && my > 0.3 && !input.ads && !input.fire && this.action !== "reload" && this.action !== "melee";
    if (p.stamina <= 0) p.winded = true;
    if (p.stamina >= 1) p.winded = false;
    p.sprinting = wants && !p.winded && p.stamina > 0;
    p.stamina = p.sprinting ? Math.max(0, p.stamina - dt) : Math.min(this.maxStamina, p.stamina + dt * 0.9);

    let speed: number = p.sprinting ? PLAYER.sprint : PLAYER.walk;
    if (my < 0) speed *= 1 - (1 - PLAYER.backpedal) * -my;
    speed *= (1 - (1 - PLAYER.adsMove) * p.ads) * (this.held.def.heft ?? 1) * (p.slowed > 0 ? 0.6 : 1);
    p.slowed = Math.max(0, p.slowed - dt);
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    const tx = (mx * cos - my * sin) * speed, tz = (-mx * sin - my * cos) * speed;
    const a = Math.min(1, dt * 13);
    p.vx += (tx - p.vx) * a;
    p.vz += (tz - p.vz) * a;
    const ox = p.x, oz = p.z;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    let px = 0, pz = 0;
    for (const z of this.zombies) {
      if (z.state !== "chase" && z.state !== "attack" && (z.state !== "act" || z.air > 0)) continue;
      const dx = p.x - z.x, dz = p.z - z.z, d = Math.hypot(dx, dz), gap = 0.32 + FOES[z.kind].r;
      if (d < gap && d > 1e-4) {
        px += (dx / d) * (gap - d);
        pz += (dz / d) * (gap - d);
      }
    }
    // A packed crowd must not be able to squeeze the player through a wall.
    const push = Math.min(1, 0.12 / Math.max(1e-6, Math.hypot(px, pz)));
    p.x += px * push;
    p.z += pz * push;
    pushOut(p, PLAYER.radius, this.map.solids);
    if (!areaAt(this.map, p.x, p.z)) { p.x = ox; p.z = oz; }
    p.y = groundAt(this.map, p.x, p.z);
    p.moving = Math.hypot(p.x - ox, p.z - oz) / dt;

    const adsGoal = input.ads && !p.sprinting && this.action !== "reload" && this.action !== "melee" ? 1 : 0;
    p.ads += Math.max(-dt * 5.5, Math.min(dt * 5.5, adsGoal - p.ads));
    if (this.time - p.lastHurt > PLAYER.regenDelay) p.hp = Math.min(this.maxHp, p.hp + PLAYER.regenRate * dt);
  }

  private addPoints(n: number, flat = false): void {
    const v = this.doubleT > 0 && !flat ? n * 2 : n;
    this.player.points += v;
    this.player.earned += v;
    this.emit({ type: "points", amount: v });
  }

  private spend(cost: number): boolean {
    if (this.player.points < cost) {
      this.emit({ type: "denied" });
      return false;
    }
    this.player.points -= cost;
    this.emit({ type: "points", amount: -cost });
    this.emit({ type: "buy" });
    return true;
  }

  slow(): void { this.player.slowed = 1.4; }

  hurt(damage: number, fromX: number, fromZ: number): void {
    const p = this.player;
    if (p.dead) return;
    damage *= this.rules.damage;
    const soaked = Math.min(p.vest, damage);
    p.vest -= soaked;
    p.hp -= damage - soaked;
    p.lastHurt = this.time;
    this.pressure = Math.min(1, this.pressure + 0.45);
    this.emit({ type: "hurt", angle: Math.atan2(-(fromX - p.x), -(fromZ - p.z)) - p.yaw });
    if (p.hp > 0) return;
    if (this.has("wind")) {
      p.perks = p.perks.filter((k) => k !== "wind");
      p.windsUsed++;
      p.hp = this.maxHp;
      for (const z of this.zombies) if (z.kind !== "boss" && Math.hypot(z.x - p.x, z.z - p.z) < 7) z.stun = 3;
      this.emit({ type: "revive" });
      return;
    }
    p.hp = 0;
    p.dead = true;
    this.emit({ type: "death" });
  }

  // Guns

  private begin(action: GunAction, len: number): void {
    this.action = action;
    this.actionT = 0;
    this.actionLen = len;
  }

  private startReload(): void {
    const g = this.held;
    if (this.action !== "ready" || g.reserve <= 0 || g.mag >= this.magSize(g)) return;
    this.begin("reload", g.def.reload * (this.has("hands") ? 0.65 : 1) * TIERS[g.tier].reload);
    this.emit({ type: "reload" });
  }

  private updateGun(input: SimInput, dt: number): void {
    const g = this.held, p = this.player;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 9);
    p.recoil *= Math.exp(-dt * 11);
    if (this.action !== "ready") {
      this.actionT += dt;
      if (this.action === "melee" && !this.meleeDone && this.actionT >= MELEE.hitAt) {
        this.meleeDone = true;
        this.meleeHit();
      }
      if (this.actionT >= this.actionLen) this.finishAction();
    }
    const pressed = input.fire && !this.prev.fire;
    this.throwIn = Math.max(0, this.throwIn - dt);
    if (input.throw && !this.prev.throw) this.throwFlask();
    if (this.burstLeft > 0) {
      if (this.action !== "ready" || g.mag <= 0) this.burstLeft = 0;
      else if (this.cooldown === 0) this.fire(g);
      return;
    }
    if (input.melee && !this.prev.melee && (this.action === "ready" || this.action === "reload")) {
      this.meleeDone = false;
      this.begin("melee", MELEE.time);
      return;
    }
    let want = -1;
    if (input.swap && !this.prev.swap) want = (this.gun + 1) % this.guns.length;
    if (input.slot >= 0 && input.slot !== this.prev.slot) want = input.slot;
    if (want >= 0 && want < this.guns.length && want !== this.gun && this.action !== "swap") {
      this.nextGun = want;
      this.begin("swap", 0.45);
      this.emit({ type: "swap" });
      return;
    }
    if (input.reload && !this.prev.reload) this.startReload();
    if (this.action === "reload" && g.def.perShell && pressed && g.mag > 0 && this.cooldown === 0) this.action = "ready";
    if (this.action !== "ready" || this.cooldown > 0 || p.sprinting) return;
    if (!(g.def.auto ? input.fire : pressed)) return;
    if (g.mag <= 0) {
      if (pressed) this.emit({ type: "dry" });
      this.startReload();
      return;
    }
    this.burstLeft = g.def.burst ?? 1;
    this.fire(g);
  }

  private finishAction(): void {
    const g = this.held, was = this.action;
    this.action = "ready";
    if (was === "swap") {
      if (this.gun !== this.nextGun) {
        this.gun = this.nextGun;
        this.begin("swap", 0.3);
      }
    } else if (was === "reload") {
      const n = Math.min(g.def.perShell ? 1 : Infinity, this.magSize(g) - g.mag, g.reserve);
      g.mag += n;
      g.reserve -= n;
      if (g.def.perShell) {
        this.emit({ type: "shell" });
        this.startReload();
      }
    }
  }

  private fire(g: Gun): void {
    const p = this.player, d = g.def, eye = p.y + PLAYER.eye;
    g.mag--;
    p.shots++;
    this.burstLeft = Math.max(0, this.burstLeft - 1);
    this.cooldown = this.burstLeft > 0 ? 0.055 : d.interval;
    this.emit({ type: "shot", weapon: d.id, tier: g.tier });
    const power = d.damage * TIERS[g.tier].damage * (1 + HONE.damage * g.hone), trait = g.tier === 3;
    if (d.fires) {
      if (d.fires === "shell") this.fireShell(power * this.rules.body, trait);
      else this.fireArc(power * this.rules.body, trait ? 7 : d.pierce);
      this.kickBack(d.recoil);
      return;
    }
    const spread = (this.spread * Math.PI) / 180;
    let hit = false;
    const best = new Map<Zombie, { damage: number; head: boolean; blocked: boolean; dx: number; dz: number }>();
    const pierce = d.pierce + (trait && d.id === "capstan" ? 2 : 0);
    for (let i = 0; i < d.pellets; i++) {
      const r = spread * Math.sqrt(this.rng.next()), a = this.rng.range(0, Math.PI * 2);
      const yaw = p.yaw + Math.cos(a) * r, pitch = p.pitch + p.recoil + Math.sin(a) * r;
      const c = Math.cos(pitch);
      const dx = -Math.sin(yaw) * c, dy = Math.sin(pitch), dz = -Math.cos(yaw) * c;
      const ground = rayWorld(p.x, eye, p.z, dx, dy, dz, 80, this.map.ground, WADE);
      const wall = rayWorld(p.x, eye, p.z, dx, dy, dz, ground, this.map.solids, WADE);
      const found = this.zombies
        .map((z) => ({ z, ...this.rayZombie(z, dx, dy, dz) }))
        .filter((f) => f.t < wall)
        .sort((x, y) => x.t - y.t)
        .slice(0, pierce + 1);
      for (const [n, f] of found.entries()) {
        hit = true;
        const fall = Math.min(1, Math.max(0, (f.t - d.near) / (d.far - d.near)));
        const dmg = power * (1 + (d.farShare - 1) * fall) * (f.head ? Math.min(d.head, f.z.kind === "boss" ? BOSS.helmet : Infinity) * this.rules.head : this.rules.body) * (n ? 0.6 : 1);
        const acc = best.get(f.z) ?? { damage: 0, head: false, blocked: false, dx, dz };
        best.set(f.z, acc);
        // Shots below the plate still find the shins.
        if (!d.breach && this.furyT === 0 && guarded(f.z, dx, dz) && eye + dy * f.t - f.z.y > 0.42) {
          acc.blocked = true;
          this.dent(f.z, dmg, p.x + dx * (f.t - 0.3), eye + dy * (f.t - 0.3), p.z + dz * (f.t - 0.3));
          break;
        }
        acc.damage += dmg;
        acc.head ||= f.head;
        this.emit({ type: "blood", x: p.x + dx * f.t, y: eye + dy * f.t, z: p.z + dz * f.t, head: f.head });
      }
      if (!found.length && wall < 80) this.emit({ type: "impact", x: p.x + dx * wall, y: eye + dy * wall, z: p.z + dz * wall });
    }
    if (hit) p.hits++;
    for (const [z, h] of best) {
      if (h.damage === 0) { if (h.blocked) this.emit({ type: "hitmark", kill: false, head: false, blocked: true }); continue; }
      const alive = z.state !== "dead", y = this.aimHeight(z, h.head) + z.y;
      if (alive && d.pellets > 1 && !FOES[z.kind].steady) { z.kx += h.dx * h.damage / z.maxHp * 4; z.kz += h.dz * h.damage / z.maxHp * 4; }
      this.damage(z, h.damage, h.head, "gun", h.dx, h.dz);
      if (!trait || !alive) continue;
      if (d.id === "warden") this.hazards.blast(this, z.x, y, z.z, 1.9, power * 0.6, "spark", z);
      if (d.id === "harrier") z.chill = 1.6;
      if (d.id === "breaker") z.burn = 3;
      if (d.id === "longwatch" && h.head && z.hp <= 0) this.hazards.blast(this, z.x, y, z.z, 2.8, power * 0.8, "spark", z);
      if (d.id === "halyard" && this.burstLeft === 0) this.fork(z, power * 0.8, 2, [[z.x, y, z.z]]);
    }
    this.kickBack(d.recoil);
  }

  private kickBack(recoil: number): void {
    this.bloom = Math.min(3, this.bloom + recoil * 0.4);
    this.player.recoil += recoil * 0.0085;
  }

  private fireShell(power: number, burns: boolean): void {
    const p = this.player, pitch = p.pitch + p.recoil, c = Math.cos(pitch);
    const dx = -Math.sin(p.yaw) * c, dy = Math.sin(pitch), dz = -Math.cos(p.yaw) * c;
    this.hazards.launch({
      kind: "flare", x: p.x + dx * 0.3, y: p.y + PLAYER.eye - 0.06, z: p.z + dz * 0.3,
      vx: dx * SHELL.speed, vy: dy * SHELL.speed + 0.6, vz: dz * SHELL.speed, damage: power, radius: SHELL.radius, burns, by: this.held.def.id,
    });
  }

  private throwFlask(): void {
    const p = this.player;
    if (this.throwIn > 0) return;
    if (p.flasks <= 0) { this.emit({ type: "dry" }); return; }
    p.flasks--;
    this.throwIn = FLASK.wait;
    const c = Math.cos(p.pitch);
    this.hazards.launch({
      kind: "flask", x: p.x, y: p.y + PLAYER.eye - 0.1, z: p.z, vx: -Math.sin(p.yaw) * c * FLASK.speed, vy: Math.sin(p.pitch) * FLASK.speed + 2.6,
      vz: -Math.cos(p.yaw) * c * FLASK.speed, damage: 0, radius: FLASK.radius, burns: true,
    });
    this.emit({ type: "throw" });
  }

  /** The foe nearest the aim line, within a narrow cone, then forks to its neighbours. */
  private fireArc(power: number, forks: number): void {
    const p = this.player, eye = p.y + PLAYER.eye, pitch = p.pitch + p.recoil, c = Math.cos(pitch);
    const dx = -Math.sin(p.yaw) * c, dy = Math.sin(pitch), dz = -Math.cos(p.yaw) * c;
    let first: Zombie | null = null, best = 1;
    for (const z of this.zombies) {
      if (z.state === "dead" || z.state === "rise") continue;
      const f = FOES[z.kind].shape, x = z.x - p.x, y = z.y + f[3] * 0.75 - eye, zz = z.z - p.z, d = Math.hypot(x, y, zz);
      const off = Math.acos(Math.min(1, (x * dx + y * dy + zz * dz) / d)) / (ARC.aim + f[4] / d);
      if (d < ARC.range && off < best && clearLine(p.x, eye, p.z, z.x, eye + y, z.z, this.map.solids)) { best = off; first = z; }
    }
    if (first) {
      p.hits++;
      this.fork(first, power, forks, [], first);
      return;
    }
    const ground = rayWorld(p.x, eye, p.z, dx, dy, dz, ARC.range, this.map.ground, WADE);
    const far = rayWorld(p.x, eye, p.z, dx, dy, dz, ground, this.map.solids, WADE);
    this.emit({ type: "arc", points: [[p.x + dx * far, eye + dy * far, p.z + dz * far]] });
  }

  private fork(from: Zombie, power: number, forks: number, points: [number, number, number][], first?: Zombie): void {
    const seen = new Set<Zombie>([from]), hits: Zombie[] = first ? [first] : [];
    let at = from;
    for (let i = 0; i < forks; i++) {
      let next: Zombie | null = null, bd: number = ARC.reach;
      for (const z of this.zombies) {
        if (seen.has(z) || z.state === "dead" || z.state === "rise") continue;
        const d = Math.hypot(z.x - at.x, z.z - at.z);
        if (d < bd && clearLine(at.x, at.y + 1.1, at.z, z.x, z.y + 1.1, z.z, this.map.solids)) { bd = d; next = z; }
      }
      if (!next) break;
      seen.add(next);
      hits.push(next);
      at = next;
    }
    for (const [i, z] of hits.entries()) {
      points.push([z.x, z.y + FOES[z.kind].shape[3] * 0.75, z.z]);
      if (z.kind !== "boss") z.stun = Math.max(z.stun, ARC.daze);
      this.damage(z, power * Math.pow(ARC.falloff, i), false, "arc", z.x - this.player.x, z.z - this.player.z);
    }
    if (points.length > (first ? 0 : 1)) this.emit({ type: "arc", points: first ? points : [...points] });
  }

  private dent(z: Zombie, amount: number, x: number, y: number, zz: number): void {
    z.shield -= amount * HATCH.dent;
    const broke = z.shield <= 0;
    if (broke) { z.stagger = 0.6; z.speed = 3.7; }
    this.emit({ type: "blocked", x, y, z: zz, broke });
  }

  private rayZombie(z: Zombie, dx: number, dy: number, dz: number): { t: number; head: boolean } {
    if (z.state === "dead" || z.state === "rise") return { t: Infinity, head: false };
    const p = this.player, y = z.y, eye = p.y + PLAYER.eye, [headY, headZ, headR, top, chestR, legR] = FOES[z.kind].shape, waist = top * 0.56;
    const hx = z.x + Math.sin(z.yaw) * headZ, hz = z.z + Math.cos(z.yaw) * headZ;
    const head = raySphere(p.x, eye, p.z, dx, dy, dz, hx, y + headY, hz, headR);
    const torso = rayColumn(p.x, eye, p.z, dx, dy, dz, z.x, z.z, chestR, y + waist, y + top);
    const legs = rayColumn(p.x, eye, p.z, dx, dy, dz, z.x, z.z, legR, y, y + waist);
    const body = Math.min(torso, legs);
    return head <= body ? { t: head, head: head < Infinity } : { t: body, head: false };
  }

  private meleeHit(): void {
    const p = this.player;
    let target: Zombie | null = null, bd: number = MELEE.range;
    for (const z of this.zombies) {
      if (z.state === "dead" || z.state === "rise") continue;
      const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * -Math.sin(p.yaw) + dz * -Math.cos(p.yaw)) / Math.max(d, 1e-4) > 0.55 && this.inReach(z)) {
        bd = d;
        target = z;
      }
    }
    this.emit({ type: "melee", hit: !!target });
    if (!target) return;
    this.emit({ type: "blood", x: target.x, y: target.y + 1.3, z: target.z, head: false });
    if (guarded(target, target.x - p.x, target.z - p.z)) {
      if (target.state === "chase" || target.state === "attack" || target.state === "act") act(this, target, "open");
      this.emit({ type: "blocked", x: target.x, y: target.y + 1.2, z: target.z, broke: false });
      this.emit({ type: "hitmark", kill: false, head: false, blocked: true });
      return;
    }
    if (!FOES[target.kind].steady) { target.kx += -Math.sin(p.yaw) * 3; target.kz += -Math.cos(p.yaw) * 3; }
    this.damage(target, MELEE.damage, false, "melee", target.x - p.x, target.z - p.z);
  }

  damage(z: Zombie, amount: number, head: boolean, how: "gun" | "melee" | "blast" | "arc" | "burn", dx: number, dz: number, by?: Cause): void {
    if (z.state === "dead") return;
    const f = FOES[z.kind], boss = z.kind === "boss";
    if (boss && z.move === "dazed") amount *= BOSS.dazed;
    if (this.furyT > 0 && how !== "burn") amount = boss ? amount * BOSS.fury : z.hp + 1;
    if (z.kind === "hatchman" && z.shield > 0 && how === "blast") this.dent(z, amount * 1.5, z.x, z.y + 1.1, z.z);
    z.hp -= amount;
    const kill = z.hp <= 0;
    if (how !== "burn" || kill) this.emit({ type: "hitmark", kill, head });
    if (!kill) {
      if (how === "burn") return;
      if (z.move === "whistle" && (head || amount > z.maxHp * 0.25)) {
        z.state = "chase";
        z.move = "none";
        z.cool = PIPE.rest * 0.6;
        z.stagger = 0.7;
        this.emit({ type: "interrupt" });
      } else if (!f.steady && z.state !== "act" && (amount > z.maxHp * 0.3 || how === "melee")) z.stagger = 0.35;
      if (how === "gun" || how === "melee" || how === "arc") this.addPoints(POINTS.hit);
      return;
    }
    z.headless = head && !boss && this.rng.next() < 0.6;
    z.fallDir = dx * Math.sin(z.yaw) + dz * Math.cos(z.yaw) > 0 ? 1 : -1;
    if (head) this.player.heads++;
    this.addPoints(how === "melee" ? Math.max(POINTS.melee, f.kill) : head ? f.head : f.kill, boss);
    this.kill(z, false, by ?? (how === "burn" ? "fire" : undefined));
    if (boss) {
      this.emit({ type: "boss", up: false, x: z.x, z: z.z });
      this.drops.push({ id: this.nextId++, type: "ammo", x: z.x - 0.5, z: z.z, life: DROP.life });
      this.drops.push({ id: this.nextId++, type: "double", x: z.x + 0.5, z: z.z, life: DROP.life });
    } else this.maybeDrop(z);
  }

  /** Removes a foe that ended itself, without credit. */
  drop(z: Zombie, by: Cause | null = "self"): void {
    this.leaveWindow(z);
    z.state = "dead";
    z.t = 0;
    this.emit(by ? { type: "kill", zombie: z, by } : { type: "kill", zombie: z });
  }

  private kill(z: Zombie, quiet = false, by?: Cause): void {
    if (z.kind === "swell" && !quiet) this.hazards.prime(z.x, z.z);
    this.player.kills++;
    this.drop(z, by ?? null);
  }

  // Power-ups

  private maybeDrop(z: Zombie): void {
    const area = areaAt(this.map, z.x, z.z);
    if (this.dropsThisTide >= DROP.perTide || !area || !this.zones().has(area.zone)) return;
    this.dropChance += 0.003;
    if (this.rng.next() > this.dropChance * this.rules.drops) return;
    this.dropChance = 0.01;
    this.dropsThisTide++;
    this.drops.push({ id: this.nextId++, type: this.rng.pick(Object.keys(DROPS) as DropId[]), x: z.x, z: z.z, life: DROP.life });
  }

  activate(type: DropId): void {
    this.emit({ type: "drop", drop: type });
    if (type === "ammo") {
      for (const g of this.guns) g.reserve = this.reserveSize(g);
      this.player.flasks = FLASK.limit;
    }
    if (type === "fury") this.furyT = DROP.duration;
    if (type === "double") this.doubleT = DROP.duration;
    if (type === "flare") {
      for (const z of this.zombies)
        if (z.kind === "boss") z.hp = Math.max(1, z.hp - z.maxHp * BOSS.flare);
        else if (z.state !== "dead") this.kill(z, true);
      this.addPoints(POINTS.nuke, true);
    }
  }

  private updateDrops(dt: number): void {
    this.furyT = Math.max(0, this.furyT - dt);
    this.doubleT = Math.max(0, this.doubleT - dt);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      const got = Math.hypot(d.x - this.player.x, d.z - this.player.z) < 1.1;
      if (got) this.activate(d.type);
      if (got || d.life <= 0) this.drops.splice(i, 1);
    }
  }

  // Buying and repairing

  private findTarget(): Target | null {
    const p = this.player;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let best: Target | null = null, score = -Infinity;
    const consider = (x: number, z: number, range: number, t: Target) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      const facing = (dx * fx + dz * fz) / Math.max(d, 0.3);
      if (d > range || facing < 0.4) return;
      const s = facing * 2 - d;
      if (s > score) { score = s; best = t; }
    };
    for (const door of this.map.doors) if (!this.openDoors.has(door.id)) consider(door.x, door.z, 2, { kind: "door", door });
    for (const task of [...this.objectives.tasks(), ...(this.objectives.powered ? this.traps.tasks() : [])])
      if (clearLine(p.x, p.y + 1.2, p.z, task.x, p.y + 1.2, task.z, this.map.solids)) consider(task.x, task.z, task.range, { kind: "task", task });
    for (const station of this.map.stations)
      if (Math.hypot(station.x - p.x, station.z - p.z) <= 2.1 && clearLine(p.x, p.y + PLAYER.eye, p.z, station.x + station.nx * 0.8, p.y + PLAYER.eye, station.z + station.nz * 0.8, this.map.solids)) consider(station.x, station.z, 2.1, { kind: "station", station });
    for (const barrier of this.barriers)
      if (barrier.boards < ZOMBIE.boards) consider(barrier.def.x, barrier.def.z, 1.7, { kind: "window", barrier });
    return best;
  }

  private offer(t: Target): { text: string; cost: number; buy: () => void } | null {
    const p = this.player;
    if (t.kind === "door" && t.door.powered) return { text: `The ${t.door.name} needs power`, cost: 0, buy: () => this.emit({ type: "denied" }) };
    if (t.kind === "door") return { text: `Open the ${t.door.name}`, cost: t.door.cost, buy: () => this.openDoor(t.door.id) };
    if (t.kind === "window") return null;
    if (t.kind === "task") return { text: t.task.text, cost: t.task.cost, buy: t.task.run };
    const s = t.station;
    if (s.type === "gun") {
      const def = WEAPONS[s.weapon], owned = this.guns.find((g) => g.def.id === s.weapon);
      if (!owned) return { text: `Take the ${def.name}`, cost: s.cost, buy: () => this.give(s.weapon) };
      const cost = this.ammoCost(owned);
      if (owned.reserve >= this.reserveSize(owned)) return { text: `${def.name} ammo is full`, cost: 0, buy: () => this.emit({ type: "denied" }) };
      return { text: `${def.name} ammo`, cost, buy: () => { owned.reserve = this.reserveSize(owned); } };
    }
    const no = (text: string) => ({ text, cost: 0, buy: () => this.emit({ type: "denied" }) });
    if (s.type === "bench") {
      const g = this.held;
      if (g.tier === 3) return { text: `Hone the ${g.def.name}: +${Math.round(HONE.damage * 100)}% damage`, cost: this.tierCost(g), buy: () => this.upgrade(g) };
      const to = TIERS[g.tier + 1], times = (to.damage / TIERS[g.tier].damage).toFixed(1).replace(".0", "");
      return { text: `${g.def.name} to mark ${g.tier + 2}: damage x${times}${g.tier === 2 ? `, ${g.def.trait}` : ""}`, cost: to.cost, buy: () => this.upgrade(g) };
    }
    if (s.type === "supply") {
      const d = SUPPLIES[s.supply];
      if (s.supply === "flask" ? p.flasks >= FLASK.limit : p.vest >= VEST) return no(s.supply === "flask" ? "Your flasks are full" : "Your vest is whole");
      return {
        text: `${d.name}: ${d.blurb}`, cost: this.supplyCost(s.supply),
        buy: () => { if (s.supply === "flask") p.flasks = FLASK.limit; else p.vest = VEST; this.emit({ type: "supply", supply: s.supply }); },
      };
    }
    const perk = PERKS[s.perk];
    if (this.has(s.perk)) return no(`${perk.name} is active`);
    if (s.perk === "wind" && p.windsUsed >= SECOND_WIND_LIMIT) return no("Second Wind is used up");
    if (p.perks.length >= PERK_LIMIT) return no(`You can carry ${PERK_LIMIT} perks`);
    return {
      text: `${perk.name}: ${perk.blurb}`, cost: perk.cost,
      buy: () => { p.perks.push(s.perk); this.emit({ type: "perk", perk: s.perk }); },
    };
  }

  private updateInteract(input: SimInput, dt: number): void {
    const t = this.findTarget();
    this.prompt = null;
    if (t?.kind === "window") {
      this.prompt = { text: "Repair the window", cost: 0, hold: true, affordable: true };
      this.repairT = input.use ? this.repairT + dt * (this.has("hands") ? 2 : 1) : 0;
      if (this.repairT >= 0.65) {
        this.repairT = 0;
        t.barrier.boards++;
        this.emit({ type: "board", window: t.barrier.def.id, up: true });
        if (this.boardPoints < POINTS.boardCapPerTide) {
          this.boardPoints += POINTS.board;
          this.addPoints(POINTS.board);
        }
      }
      return;
    }
    this.repairT = 0;
    if (t?.kind === "task" && t.task.hold > 0) {
      const { id, text, hold, run } = t.task;
      if (!input.use || this.taskId !== id) this.taskT = 0;
      this.taskId = id;
      if (input.use) this.taskT += dt;
      this.prompt = { text, cost: 0, hold: true, affordable: true, progress: Math.min(1, this.taskT / hold) };
      if (this.taskT >= hold) {
        this.taskT = 0;
        run();
      }
      return;
    }
    this.taskT = 0;
    const o = t && this.offer(t);
    if (!o) return;
    this.prompt = { text: o.text, cost: o.cost, hold: false, affordable: this.player.points >= o.cost };
    if (input.use && !this.prev.use && (o.cost === 0 || this.spend(o.cost))) o.buy();
  }

  openDoor(id: string): void {
    if (this.openDoors.has(id)) return;
    this.openDoors.add(id);
    for (const s of this.map.solids) if (s.id === id) s.enabled = false;
    this.nav.rebuild(this.map.solids);
    this.nav.setTarget(this.player.x, this.player.z);
    this.emit({ type: "door", id });
  }

  give(id: WeaponId): void {
    const g = this.makeGun(id);
    if (this.guns.length < 2) this.guns.push(g);
    else this.guns[this.gun] = g;
    this.gun = this.guns.indexOf(g);
    this.nextGun = this.gun;
    this.begin("swap", 0.35);
    this.emit({ type: "swap" });
  }

  private upgrade(g: Gun): void {
    if (g.tier === 3) g.hone++;
    else g.tier = (g.tier + 1) as Tier;
    g.mag = this.magSize(g);
    g.reserve = this.reserveSize(g);
    this.nextGun = this.gun;
    this.begin("swap", 0.6);
    this.emit({ type: "upgrade", weapon: g.def.id, tier: g.tier, hone: g.hone });
  }

  zones(): Set<ZoneId> {
    const open = new Set<ZoneId>(["generator"]);
    for (let grew = true; grew;) {
      grew = false;
      for (const d of this.map.doors) {
        if (!this.openDoors.has(d.id) || open.has(d.zones[0]) === open.has(d.zones[1])) continue;
        open.add(d.zones[0]).add(d.zones[1]);
        grew = true;
      }
    }
    return open;
  }

  // Tides

  startTide(tide: number): void {
    this.tide = tide;
    const mood = moodOf(tide);
    this.toSpawn = Math.max(1, Math.round(tideCount(tide) * MOODS[mood].count * this.rules.count));
    this.spawned = 0;
    if (tide > 1) this.player.flasks = Math.min(FLASK.limit, this.player.flasks + FLASK.perTide);
    this.spawnIn = 1.5;
    this.rest = 0;
    this.boardPoints = 0;
    this.dropsThisTide = 0;
    this.emit({ type: "tide", tide });
    if (mood === "boss") this.raiseBoss();
  }

  private updateTide(dt: number): void {
    const p = this.player;
    const near = this.zombies.reduce((n, z) => n + (z.state !== "dead" && Math.hypot(z.x - p.x, z.z - p.z) < 4 ? 1 : 0), 0);
    this.pressure = Math.max(0, Math.min(1, this.pressure + dt * (near >= 5 ? 0.12 : -0.14)));
    const o = this.objectives;
    if (o.surging && this.tide > 0) {
      this.rest = Math.min(this.rest, 0.5);
      if (this.toSpawn === 0 && o.state.surge > 0) { o.state.surge--; this.toSpawn = 1; }
    }
    if (this.rest > 0) {
      this.rest -= dt;
      if (this.rest <= 0) this.startTide(this.tide + 1);
      return;
    }
    this.spawnIn -= dt;
    if (this.toSpawn > 0 && this.spawnIn <= 0 && this.alive < ZOMBIE.cap) {
      this.spawn(undefined, rollKind(this));
      this.toSpawn--;
      this.spawned++;
      this.spawnIn = nextArrival(this, spawnDelay(this.tide) * (1 + this.pressure * 0.8)) * (o.surging ? OBJECTIVE.surgeSpawn : 1);
    }
    if (this.toSpawn === 0 && this.alive === 0) {
      this.rest = 9;
      this.emit({ type: "ebb", tide: this.tide });
    }
  }

  private rollGait(): Gait {
    if (this.rng.next() < sprinterShare(this.tide)) return "sprint";
    return this.rng.next() < runnerShare(this.tide) ? "run" : "walk";
  }

  spawn(gait = this.rollGait(), kind: FoeKind = "crew"): Zombie {
    const zones = this.zones();
    const near = this.barriers
      .filter((b) => zones.has(b.def.zone) && !(b.def.until && zones.has(b.def.until)))
      .map((b) => ({ b, d: this.nav.distance(b.def.x - b.def.nx * 0.8, b.def.z - b.def.nz * 0.8) + b.queue.length * 3 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    const { b } = this.rng.pick(near);
    const side = this.rng.range(-3, 3), out = this.rng.range(...b.def.reach);
    const f = FOES[kind];
    if (kind !== "crew") gait = "run";
    const [lo, hi] = kind === "crew" ? GAIT_SPEED[gait] : f.speed;
    const hp = zombieHealth(this.tide) * this.rules.health * (gait === "sprint" ? 0.5 : 1) * f.hp;
    const z: Zombie = {
      id: this.nextId++,
      x: b.def.x + b.def.nx * out - b.def.nz * side, y: b.def.out, z: b.def.z + b.def.nz * out + b.def.nx * side,
      yaw: Math.atan2(-b.def.nx, -b.def.nz), speed: this.rng.range(lo, hi) * this.rules.speed, moved: 0, gait, hp, maxHp: hp,
      state: "rise", t: 0, window: b, swiped: false, stagger: 0, stun: 0, headless: false, fallDir: 1,
      look: this.rng.next(), slot: this.rng.range(-1, 1), stuck: 0,
      kind, move: "none", ax: 0, az: 1, cool: 1, patience: kind === "angler" ? ANGLE.casts : kind === "bosun" ? PIPE.calls : 0,
      shield: kind === "hatchman" ? shieldFor(this.tide) * this.rules.health : 0, chill: 0, haste: 0, burn: 0, kx: 0, kz: 0, air: 0,
    };
    this.meet(kind);
    b.queue.push(z);
    this.zombies.push(z);
    return z;
  }

  private meet(kind: FoeKind): void {
    if (kind === "crew" || this.met.has(kind)) return;
    this.met.add(kind);
    this.emit({ type: "meet", kind });
  }

  /** The Harbourmaster is too big for a window, so he comes up through the floor. */
  raiseBoss(): Zombie {
    const z = this.spawn("walk", "crew"), hp = bossHealth(this.tide) * this.rules.health, at = openGround(this);
    this.leaveWindow(z);
    Object.assign(z, at, { kind: "boss", hp, maxHp: hp, speed: FOES.boss.speed[0] * this.rules.speed, patience: 2, cool: 1.5, y: groundAt(this.map, at.x, at.z), yaw: Math.atan2(this.player.x - at.x, this.player.z - at.z) });
    this.meet("boss");
    this.emit({ type: "boss", up: true, ...at });
    return z;
  }

  private leaveWindow(z: Zombie): void {
    const i = z.window.queue.indexOf(z);
    if (i >= 0) z.window.queue.splice(i, 1);
  }

  // Zombies

  private updateZombies(dt: number): void {
    for (const z of this.zombies) {
      const ox = z.x, oz = z.z;
      z.t += dt;
      z.stagger = Math.max(0, z.stagger - dt);
      z.stun = Math.max(0, z.stun - dt);
      if (z.state === "dead") continue;
      for (const k of ["cool", "chill", "haste", "burn"] as const) z[k] = Math.max(0, z[k] - dt);
      if (z.burn > 0) {
        this.damage(z, zombieHealth(this.tide || 1) * 0.2 * dt, false, "burn", 0, 0);
        if (z.hp <= 0) continue;
      }
      if (z.stun === 0) this.updateZombie(z, dt);
      if (z.kx || z.kz) this.shove(z, dt);
      if (z.state === "chase" || z.state === "attack" || z.state === "act") z.y = groundAt(this.map, z.x, z.z) + z.air;
      z.moved = Math.hypot(z.x - ox, z.z - oz) / dt;
    }
    this.separate();
    for (let i = this.zombies.length - 1; i >= 0; i--)
      if (this.zombies[i].state === "dead" && this.zombies[i].t > 6) this.zombies.splice(i, 1);
  }

  private shove(z: Zombie, dt: number): void {
    if (z.state === "chase" || z.state === "attack" || z.state === "act") {
      z.x += z.kx * dt;
      z.z += z.kz * dt;
      pushOut(z, FOES[z.kind].r, this.map.solids);
    }
    const k = Math.exp(-dt * 9);
    z.kx = Math.abs(z.kx) < 0.05 ? 0 : z.kx * k;
    z.kz = Math.abs(z.kz) < 0.05 ? 0 : z.kz * k;
  }

  private pace(z: Zombie, least = 0): number {
    const s = Math.max(least, z.haste > 0 ? Math.max(z.speed, Math.min(PIPE.top, z.speed * PIPE.boost + 0.6)) : z.speed);
    return s * (z.stagger > 0 ? 0.25 : 1) * (z.chill > 0 ? 0.55 : 1);
  }

  private set(z: Zombie, s: ZombieState): void {
    z.state = s;
    z.t = 0;
  }

  turn(z: Zombie, dx: number, dz: number, dt: number, rate = 8): void {
    let d = Math.atan2(dx, dz) - z.yaw;
    d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
    z.yaw += d * Math.min(1, dt * rate);
  }

  private walkTo(z: Zombie, x: number, zz: number, dt: number): boolean {
    const dx = x - z.x, dz = zz - z.z, d = Math.hypot(dx, dz);
    if (d < 0.06) return true;
    const s = Math.min(d, this.pace(z) * dt);
    z.x += (dx / d) * s;
    z.z += (dz / d) * s;
    this.turn(z, dx, dz, dt);
    return false;
  }

  private updateZombie(z: Zombie, dt: number): void {
    const p = this.player, w = z.window, def = w.def;
    if (z.kind !== "crew" && (z.state === "chase" || z.state === "act") && think(this, z, dt)) return;
    switch (z.state) {
      case "rise":
        if (z.kind === "boss") { if (z.t >= BOSS.rise) this.set(z, "chase"); return; }
        if (z.t >= ZOMBIE.riseTime) this.set(z, "approach");
        return;
      case "approach": {
        const place = w.queue.indexOf(z);
        const back = place === 0 ? 0.75 : 1.5 + (place - 1) * 0.35;
        const side = place === 0 ? 0 : z.slot * 1.1;
        const there = this.walkTo(z, def.x + def.nx * back - def.nz * side, def.z + def.nz * back + def.nx * side, dt);
        if (there) {
          this.turn(z, -def.nx, -def.nz, dt);
          if (place === 0) this.set(z, "window");
        }
        return;
      }
      case "window":
        this.atWindow(z, dt);
        return;
      case "vault": {
        const k = Math.min(1, z.t / ZOMBIE.vaultTime), s = k * k * (3 - 2 * k);
        const from = 0.75, to = -0.85;
        z.x = def.x + def.nx * (from + (to - from) * s);
        z.z = def.z + def.nz * (from + (to - from) * s);
        z.y = def.out + (def.y - def.out) * Math.min(1, k * 2) + Math.sin(Math.min(1, k * 1.05) * Math.PI) * 0.98;
        if (k >= 1) {
          z.y = def.y;
          this.leaveWindow(z);
          this.set(z, "chase");
        }
        return;
      }
      case "attack": {
        const dx = p.x - z.x, dz = p.z - z.z, d = Math.hypot(dx, dz);
        this.turn(z, dx, dz, dt, 5);
        if (z.t < ZOMBIE.hitAt && d > 0.8) {
          z.x += (dx / d) * z.speed * 0.45 * dt;
          z.z += (dz / d) * z.speed * 0.45 * dt;
          pushOut(z, 0.3, this.map.solids);
        }
        if (!z.swiped && z.t >= ZOMBIE.hitAt) {
          z.swiped = true;
          if (d < ZOMBIE.reach && z.stagger === 0 && this.inReach(z)) this.hurt(FOES[z.kind].damage, z.x, z.z);
        }
        if (z.t >= ZOMBIE.attackTime) this.set(z, "chase");
        return;
      }
      case "chase":
        this.chase(z, dt);
    }
  }

  private atWindow(z: Zombie, dt: number): void {
    const p = this.player, w = z.window, def = w.def;
    this.turn(z, -def.nx, -def.nz, dt);
    if (w.boards <= 0) {
      this.set(z, "vault");
      return;
    }
    if (z.stagger > 0) return;
    const inside = (p.x - def.x) * -def.nx + (p.z - def.z) * -def.nz;
    const across = Math.abs((p.x - def.x) * def.nz + (p.z - def.z) * def.nx);
    const reachable = w.boards < ZOMBIE.boards && inside > 0 && inside < 1.15 && across < 0.9 && !p.dead;
    if (reachable && z.t < 0.02) this.emit({ type: "swing", x: def.x, z: def.z });
    if (z.t < ZOMBIE.tearTime) {
      if (reachable && !z.swiped && z.t > 0.55) {
        z.swiped = true;
        this.hurt(ZOMBIE.windowDamage, z.x, z.z);
      }
      return;
    }
    z.t = 0;
    if (!z.swiped) {
      w.boards--;
      this.emit({ type: "board", window: def.id, up: false });
    }
    z.swiped = false;
  }

  /** True when nothing solid stands between a zombie and the player at arm height. */
  private inReach(z: Zombie): boolean {
    return clearLine(z.x, z.y + 1.2, z.z, this.player.x, this.player.y + 1.2, this.player.z, this.map.solids);
  }

  private chase(z: Zombie, dt: number): void {
    const p = this.player, dx = p.x - z.x, dz = p.z - z.z, d = Math.hypot(dx, dz);
    if (p.dead) return;
    if (d < 1.15 && z.kind !== "boss" && z.stagger === 0 && this.inReach(z)) {
      z.swiped = false;
      this.set(z, "attack");
      this.emit({ type: "swing", x: z.x, z: z.z });
      return;
    }
    const direct = d < 4 && clearLine(z.x, z.y + 0.5, z.z, p.x, p.y + 0.5, p.z, this.map.solids);
    if (direct || !this.nav.steer(z.x, z.z, this.dir)) {
      this.dir.x = dx / Math.max(d, 1e-4);
      this.dir.z = dz / Math.max(d, 1e-4);
    }
    const far = d > 12 && this.nav.distance(z.x, z.z) > STRAGGLER.distance;
    const speed = this.pace(z, far ? STRAGGLER.speed : 0);
    const ox = z.x, oz = z.z;
    z.x += this.dir.x * speed * dt;
    z.z += this.dir.z * speed * dt;
    pushOut(z, FOES[z.kind].r, this.map.solids);
    this.turn(z, this.dir.x, this.dir.z, dt, z.kind === "hatchman" && z.shield > 0 ? HATCH.turn : 9);
    const progress = Math.hypot(z.x - ox, z.z - oz);
    z.stuck = progress < speed * dt * 0.25 ? z.stuck + dt : 0;
    if (z.stuck > 0.5) {
      const a = this.rng.range(0, Math.PI * 2);
      z.x += Math.cos(a) * 0.15;
      z.z += Math.sin(a) * 0.15;
      pushOut(z, FOES[z.kind].r, this.map.solids);
    }
  }

  private separate(): void {
    const list = this.zombies.filter((z) => z.state === "chase" || z.state === "attack" || (z.state === "act" && z.air === 0));
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        const gap = FOES[a.kind].r + FOES[b.kind].r;
        if (d2 > gap * gap || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), k = (gap - d) * 0.25, ka = a.kind === "boss" ? 0 : k, kb = b.kind === "boss" ? 0 : k;
        a.x -= (dx / d) * ka; a.z -= (dz / d) * ka;
        b.x += (dx / d) * kb; b.z += (dz / d) * kb;
        pushOut(a, FOES[a.kind].r, this.map.solids);
        pushOut(b, FOES[b.kind].r, this.map.solids);
      }
  }

}
