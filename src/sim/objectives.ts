import { OBJECTIVE } from "./balance";
import { areaAt, type GameMap } from "./map";
import { Rng } from "./rng";

export type Stage = "power" | "tune" | "call" | "beacons" | "hold" | "board" | "away";
export type Beat = "fuse" | "power" | "winch" | "aerial" | "call" | "beacon" | "gust" | "inbound" | "docked" | "sail";

/** Everything about the run's objectives, as plain data that survives JSON. */
export interface ObjectiveState {
  stage: Stage;
  /** `spot` indexes the matching group in `map.fuses`. */
  fuses: { spot: number; taken: boolean }[];
  fitted: number;
  winch: boolean;
  /** 0 to 1 */
  aerial: number;
  /** Seconds each beacon has left. */
  beacons: number[];
  /** 0 to 1: how far the cutter has come. */
  docking: number;
  sail: number;
  surge: number;
  returns: number;
  visits: number;
}

/** Something the player can use. `hold` is in seconds; zero means a single press. */
export interface Task { id: string; x: number; z: number; range: number; text: string; cost: number; hold: number; run: () => void }
export interface ObjectiveInfo { title: string; detail: string; progress: number | null; marker: { x: number; z: number } | null }

/** The parts of the simulation that objectives need. */
export interface World {
  readonly map: GameMap;
  readonly tide: number;
  readonly player: { x: number; z: number };
  beat(beat: Beat): void;
  openDoor(id: string): void;
  supply(): void;
  escape(): void;
}

const plural = (n: number) => `${Math.ceil(n)} s`;

export class Objectives {
  state: ObjectiveState;

  constructor(private readonly world: World, seed: number) {
    const rng = new Rng((seed ^ 0x5eaf00d) >>> 0);
    this.state = {
      stage: "power",
      fuses: world.map.fuses.map((g) => ({ spot: Math.floor(rng.next() * g.length), taken: false })),
      fitted: 0, winch: false, aerial: 0, beacons: world.map.beacons.map(() => 0), docking: 0, sail: 0, surge: 0, returns: 0, visits: 0,
    };
  }

  get powered(): boolean { return this.state.stage !== "power"; }
  get carried(): number { return this.state.fuses.filter((f) => f.taken).length - this.state.fitted; }
  /** True while noise or light keeps drawing the drowned in. */
  get surging(): boolean { return (this.state.stage === "tune" && this.state.winch) || this.state.stage === "hold"; }

  fuseSpot(i: number) { return this.world.map.fuses[i][this.state.fuses[i].spot]; }

  private nearMast(): boolean {
    const { winch } = this.world.map, p = this.world.player;
    return Math.hypot(p.x - winch.x, p.z - winch.z) < OBJECTIVE.winchRadius;
  }
  private onJetty(): boolean {
    const p = this.world.player;
    return areaAt(this.world.map, p.x, p.z)?.name === "Jetty";
  }

  step(dt: number): void {
    const s = this.state, w = this.world;
    for (const [i, t] of s.beacons.entries()) {
      if (t <= 0 || s.stage !== "beacons") continue;
      s.beacons[i] = Math.max(0, t - dt);
      if (s.beacons[i] === 0) w.beat("gust");
    }
    if (s.stage === "tune" && s.winch) {
      s.aerial = Math.max(0, Math.min(1, s.aerial + (this.nearMast() ? dt : -dt * 0.3) / OBJECTIVE.winchTime));
      if (s.aerial >= 1) {
        s.winch = false;
        s.stage = "call";
        w.beat("aerial");
      }
    } else if (s.stage === "hold") {
      if (this.onJetty()) s.docking = Math.min(1, s.docking + dt / OBJECTIVE.holdTime);
      if (s.docking >= 1) {
        s.stage = "board";
        s.sail = OBJECTIVE.sailTime;
        s.visits++;
        w.beat("docked");
      }
    } else if (s.stage === "board") {
      s.sail -= dt;
      if (s.sail <= 0) {
        s.stage = "away";
        s.sail = 0;
        s.docking = 0;
        s.beacons.fill(0);
        s.returns = w.tide + OBJECTIVE.returnTides;
        w.beat("sail");
        w.supply();
      }
    } else if (s.stage === "away" && w.tide >= s.returns) s.stage = "call";
  }

  /** What can be used right now. */
  tasks(): Task[] {
    const s = this.state, w = this.world, map = w.map, list: Task[] = [];
    if (s.stage === "power") {
      for (const [i, f] of s.fuses.entries()) {
        if (f.taken) continue;
        const at = this.fuseSpot(i);
        list.push({ id: `fuse${i}`, x: at.x, z: at.z, range: 1.7, text: "Take the fuse", cost: 0, hold: 0, run: () => { f.taken = true; w.beat("fuse"); } });
      }
      if (this.carried > 0)
        list.push({ id: "breaker", x: map.breaker.x, z: map.breaker.z, range: 1.8, text: "Fit the fuses", cost: 0, hold: OBJECTIVE.fitTime, run: () => this.fit() });
    }
    if (s.stage === "tune" && !s.winch)
      list.push({
        id: "winch", x: map.winch.x, z: map.winch.z, range: 1.9, text: "Start the aerial winch. The noise will draw them", cost: 0, hold: 0,
        run: () => { s.winch = true; s.surge = OBJECTIVE.surge; w.beat("winch"); },
      });
    if (s.stage === "call")
      list.push({ id: "call", x: map.console.x, z: map.console.z, range: 2, text: "Call the cutter", cost: 0, hold: OBJECTIVE.callTime, run: () => { s.stage = "beacons"; w.beat("call"); } });
    if (s.stage === "beacons")
      for (const [i, b] of map.beacons.entries())
        if (s.beacons[i] < OBJECTIVE.beaconBurn * 0.75)
          list.push({ id: `beacon${i}`, x: b.x, z: b.z, range: 1.8, text: s.beacons[i] > 0 ? "Feed the beacon" : "Light the beacon", cost: 0, hold: OBJECTIVE.lightTime, run: () => this.light(i) });
    if (s.stage === "board")
      list.push({ id: "board", x: map.berth.x, z: map.berth.z, range: 2.2, text: "Board the cutter and leave", cost: 0, hold: OBJECTIVE.boardTime, run: () => w.escape() });
    return list;
  }

  private fit(): void {
    const s = this.state;
    s.fitted += this.carried;
    if (s.fitted < s.fuses.length) {
      this.world.beat("fuse");
      return;
    }
    s.stage = "tune";
    this.world.beat("power");
    for (const d of this.world.map.doors) if (d.powered) this.world.openDoor(d.id);
  }

  private light(i: number): void {
    const s = this.state;
    s.beacons[i] = OBJECTIVE.beaconBurn;
    this.world.beat("beacon");
    if (s.beacons.some((t) => t <= 0)) return;
    s.stage = "hold";
    s.docking = 0;
    s.surge = OBJECTIVE.surge;
    this.world.beat("inbound");
  }

  /** Text and direction for the HUD. */
  info(): ObjectiveInfo {
    const s = this.state, map = this.world.map, left = s.fuses.map((_, i) => i).filter((i) => !s.fuses[i].taken);
    switch (s.stage) {
      case "power": {
        if (this.carried > 0 && !left.length) return { title: "Restore the power", detail: "Fit the fuses at the breaker board", progress: null, marker: map.breaker };
        const areas = left.map((i) => this.fuseSpot(i).area);
        return { title: `Find glass fuses: ${s.fuses.length - left.length} of ${s.fuses.length}`, detail: `Look in: ${areas.join(", ")}`, progress: null, marker: null };
      }
      case "tune":
        if (!s.winch) return { title: "Raise the aerial", detail: "Start the winch in the Relay Yard", progress: null, marker: map.winch };
        return { title: "Raise the aerial", detail: this.nearMast() ? "Stay near the mast" : "Get back to the mast", progress: s.aerial, marker: map.winch };
      case "call": return { title: "Call the relief cutter", detail: "Use the console in the Radio Room", progress: null, marker: map.console };
      case "beacons": {
        const lit = s.beacons.filter((t) => t > 0), dark = map.beacons.filter((_, i) => s.beacons[i] <= 0);
        const p = this.world.player, next = [...dark].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        return {
          title: `Light the beacons: ${lit.length} of ${s.beacons.length}`,
          detail: lit.length ? `First one goes out in ${plural(Math.min(...lit))}` : `Next: ${next.area}. Each burns ${plural(OBJECTIVE.beaconBurn)}`,
          progress: null, marker: next ?? null,
        };
      }
      case "hold": return { title: "Hold the Jetty", detail: this.onJetty() ? "The cutter is coming in" : "It will not dock unless you are there", progress: s.docking, marker: map.berth };
      case "board": return { title: "Leave, or stay and fight", detail: `The cutter sails in ${plural(s.sail)}`, progress: null, marker: map.berth };
      case "away": return { title: "Hold the station", detail: `The cutter can cross again at tide ${s.returns}`, progress: null, marker: null };
    }
  }
}
