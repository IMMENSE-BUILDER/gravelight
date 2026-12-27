import type { Sim, SimEvent } from "../sim/sim";
import { int, isObj, list } from "../sim/save";

/** What happened in one run, beyond what the simulation already counts. */
export interface RunStats {
  /** Kills by weapon id, plus "strike" and "flare". Unknown sources are kept, so new weapons need no change here. */
  by: Record<string, number>;
  fired: string[];
  boards: number;
  doors: number;
  perks: number;
  upgrades: number;
  drops: number;
  hurts: number;
  bosses: number;
  /** Highest tide finished without being hurt. */
  clean: number;
  /** Most kills from one Flare Burst. */
  flare: number;
}
const COUNTS = ["boards", "doors", "perks", "upgrades", "drops", "hurts", "bosses", "clean", "flare"] as const;
export const emptyRun = (): RunStats => ({ by: {}, fired: [], boards: 0, doors: 0, perks: 0, upgrades: 0, drops: 0, hurts: 0, bosses: 0, clean: 0, flare: 0 });

export const readCounts = (v: unknown): Record<string, number> =>
  isObj(v) ? Object.fromEntries(Object.entries(v).slice(0, 64).map(([k, n]) => [k, int(n, 0, 1e12, 0)])) : {};

export function readRunStats(v: unknown): RunStats {
  const r = emptyRun();
  if (!isObj(v)) return r;
  r.by = readCounts(v.by);
  r.fired = list(v.fired).filter((x): x is string => typeof x === "string").slice(0, 32);
  for (const k of COUNTS) r[k] = int(v[k], 0, 1e12, 0);
  return r;
}

export class Tracker {
  private cause = "strike";
  private hurtThisTide = false;
  private burst = 0;
  constructor(readonly run: RunStats = emptyRun()) {}

  /** Instant kills follow the shot, strike or flare that caused them. Delayed ones name their cause in `by`. */
  handle(e: SimEvent, sim: Sim): void {
    const r = this.run;
    switch (e.type) {
      case "shot": this.cause = e.weapon; if (!r.fired.includes(e.weapon)) r.fired.push(e.weapon); break;
      case "melee": this.cause = "strike"; break;
      case "drop": r.drops++; if (e.drop === "flare") { this.cause = "flare"; this.burst = 0; } break;
      case "kill":
        if (e.by === "self") break;
        r.by[e.by ?? this.cause] = (r.by[e.by ?? this.cause] ?? 0) + 1;
        if (e.zombie.kind === "boss") r.bosses++;
        if (!e.by && this.cause === "flare") r.flare = Math.max(r.flare, ++this.burst);
        break;
      case "board": if (e.up) r.boards++; break;
      case "door": if (!sim.map.doors.find((d) => d.id === e.id)?.powered) r.doors++; break;
      case "perk": r.perks++; break;
      case "upgrade": if (!e.hone) r.upgrades++; break;
      case "hurt": r.hurts++; this.hurtThisTide = true; break;
      case "tide": this.hurtThisTide = false; break;
      case "ebb": if (!this.hurtThisTide) r.clean = Math.max(r.clean, sim.tide); break;
    }
  }
}
