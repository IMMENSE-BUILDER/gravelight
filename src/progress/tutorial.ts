import type { Device } from "../input/input";
import type { KeyBind } from "../input/bindings";
import { WEAPONS } from "../sim/balance";
import { STANDARD } from "../sim/rules";
import { Sim, type Barrier, type SimEvent, type Zombie } from "../sim/sim";

export type Say = (b: KeyBind) => string;
interface Spot { x: number; y: number; z: number; text: string }
interface Step {
  title: string;
  text: (say: Say, device: Device) => string;
  start?: () => void;
  done: (events: readonly SimEvent[]) => boolean;
  spot?: () => Spot | null;
}
const NEVER = 1e9;

/** A practice run in the real station. Each step waits until the player has done the thing it teaches. */
export class Tutorial {
  readonly sim = new Sim(11, { ...STANDARD, damage: 0.3, count: 1 });
  index = -1;
  finished = false;
  private zombie: Zombie | null = null;
  private window: Barrier;
  private turned = 0;
  private ran = 0;
  private lastYaw = 0;
  private wait = 0;
  private reloaded = false;
  private readonly steps: Step[];

  constructor() {
    const s = this.sim, p = s.player;
    s.rest = NEVER;
    s.tide = 1;
    this.lastYaw = s.map.spawn.yaw;
    const reach = (b: Barrier) => s.nav.distance(b.def.x - b.def.nx * 0.8, b.def.z - b.def.nz * 0.8);
    this.window = [...s.barriers].sort((a, b) => reach(a) - reach(b)).find((b) => reach(b) > 3) ?? s.barriers[0];
    const at = this.window.def, gun = s.map.stations
      .filter((x) => x.type === "gun" && x.weapon !== "warden" && s.nav.distance(x.x + x.nx, x.z + x.nz) < 1e3)
      .sort((a, b) => (a.type === "gun" && b.type === "gun" ? a.cost - b.cost : 0))[0];
    const over = (text: string): Spot | null => (this.zombie ? { x: this.zombie.x, y: this.zombie.y + 2.1, z: this.zombie.z, text } : null);
    this.steps = [
      { title: "Look around", text: (_, d) => ({ keys: "Move the mouse to look around the station.", pad: "Use the right stick to look around the station.", touch: "Drag on the right side of the screen to look around." })[d], done: () => this.turned > 1 },
      {
        title: "Walk to the window",
        text: (say, d) => `${{ keys: `Walk with ${say("forward")}, ${say("left")}, ${say("back")} and ${say("right")}.`, pad: "Walk with the left stick.", touch: "Drag on the left side of the screen to walk." }[d]} Boards are missing at the marked window.`,
        start: () => { this.window.boards = 2; },
        done: () => Math.hypot(p.x - at.x, p.z - at.z) < 1.7,
        spot: () => ({ x: at.x, y: 1.7, z: at.z, text: "Window" }),
      },
      { title: "Put the boards back", text: (say) => `Face the window and hold ${say("use")}. Boards slow them down and pay 10 points each.`, done: () => this.window.boards >= 5, spot: () => ({ x: at.x, y: 1.7, z: at.z, text: "Window" }) },
      { title: "Sprint", text: (say, d) => `Turn to open floor. ${d === "touch" ? "Push the walk stick all the way up" : `${d === "pad" ? "Press" : "Hold"} ${say("sprint")} while walking forward`} to sprint.`, done: () => this.ran > 0.8 },
      {
        title: "Shoot for the head",
        text: (say) => `One is climbing in. Aim with ${say("ads")}, then press ${say("fire")}. Head shots kill faster and pay more.`,
        start: () => this.send(),
        done: () => this.zombie?.state === "dead",
        spot: () => over("Zombie"),
      },
      { title: "Reload", text: (say) => `Press ${say("reload")}. Do it when nothing is close.`, start: () => { s.held.mag = Math.min(s.held.mag, 4); s.held.reserve = Math.max(s.held.reserve, 20); this.reloaded = false; }, done: () => this.reloaded && s.action !== "reload" },
      {
        title: "Strike up close",
        text: (say) => `Let it reach you, then press ${say("melee")}. A strike costs no ammo and pays well.`,
        start: () => this.send(),
        done: (events) => {
          const struck = events.some((e) => e.type === "melee" && e.hit);
          if (this.zombie?.state !== "dead") return false;
          if (!struck) this.send();
          return struck;
        },
        spot: () => over("Strike this one"),
      },
      ...(gun?.type === "gun" ? [{
        title: "Buy a gun",
        text: (say: Say) => `Kills earn points. Walk to the marked gun on the wall and press ${say("use")} to buy the ${WEAPONS[gun.weapon].name}.`,
        start: () => { p.points = Math.max(p.points, gun.cost); },
        done: () => s.guns.length > 1,
        spot: () => ({ x: gun.x, y: 1.75, z: gun.z, text: WEAPONS[gun.weapon].name }),
      }, {
        title: "Swap guns", text: (say: Say) => `Press ${say("swap")}. You carry two guns.`, start: () => { this.held = s.gun; }, done: () => s.gun !== this.held,
      }] : []),
      {
        title: "Clear a tide",
        text: () => "Zombies come in tides. Clear this small one to finish. In a real run, each tide is bigger than the last.",
        start: () => { s.startTide(1); s.toSpawn = 4; for (const g of s.guns) g.reserve = Math.max(g.reserve, 24); },
        done: (events) => events.some((e) => e.type === "ebb"),
      },
    ];
    this.next();
  }
  private held = 0;

  get step(): Step { return this.steps[Math.min(this.index, this.steps.length - 1)]; }
  get count(): number { return this.steps.length; }
  get spot(): Spot | null { return this.wait > 0 ? null : (this.step.spot?.() ?? null); }
  /** True for a moment after a step is done, before the next one appears. */
  get resting(): boolean { return this.wait > 0; }

  private next(): void {
    this.index++;
    if (this.index >= this.steps.length) { this.finished = true; return; }
    this.step.start?.();
  }

  private send(): void {
    const s = this.sim, z = s.spawn("walk"), d = z.window.def;
    z.window.boards = 0;
    // Start close to the window so nobody waits for the walk in.
    z.x = d.x + d.nx * 4; z.z = d.z + d.nz * 4;
    z.speed = 1.9;
    this.zombie = z;
  }

  /** Call after every simulation step with the events it produced. */
  update(dt: number, events: readonly SimEvent[]): void {
    const s = this.sim, p = s.player;
    if (this.finished) return;
    if (events.some((e) => e.type === "ebb")) s.rest = NEVER;
    if (events.some((e) => e.type === "reload" || e.type === "shell")) this.reloaded = true;
    this.turned += Math.abs(p.yaw - this.lastYaw);
    this.lastYaw = p.yaw;
    if (p.sprinting && p.moving > 4) this.ran += dt;
    if (s.held.mag + s.held.reserve < 4) s.held.reserve += 20;
    if (this.wait > 0) { if ((this.wait -= dt) <= 0) this.next(); return; }
    if (this.step.done(events)) this.wait = 0.9;
  }
}
