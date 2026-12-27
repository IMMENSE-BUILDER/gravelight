import { dailyFor, rulesFor, runScore, type DifficultyId, type KitId, type RunSetup } from "../sim/rules";
import { canSave, readRun, readSetup, writeRun, type RunSave } from "../sim/save";
import { Sim, type SimEvent } from "../sim/sim";
import { ACHIEVEMENTS, isUnlocked, type Achievement, type Progress } from "./achievements";
import { HISTORY_LIMIT, readProfile, recordBest, recordDaily, type Outcome, type Profile } from "./profile";
import { emptyRun, readRunStats, Tracker } from "./tracker";

export interface Storage { get(key: string): unknown; set(key: string, v: unknown): boolean; remove(key: string): void }
export type Kind = RunSetup["kind"];
export interface SaveSummary { kind: Kind; tide: number; time: number; setup: RunSetup }
export interface RunResult {
  outcome: Outcome; setup: RunSetup; tide: number; time: number; kills: number; heads: number; shots: number; hits: number; points: number; boards: number;
  score: number; record: boolean; previous: number; earned: Achievement[];
}
const PROFILE = "gravelight.profile.v1", OLD_BEST = "gravelight.best.v1";
const slot = (k: Kind) => `gravelight.run.${k}`;

const finishedTides = (s: Sim): number => Math.max(0, s.tide - (s.rest > 0 ? 0 : 1));

/** Owns the current run and everything kept on this device: the profile, saved runs and achievements. */
export class Session {
  readonly profile: Profile;
  /** Set when a stored run could not be read. The menu shows it once. */
  lostSave = false;
  blocked = false;
  setup: RunSetup | null = null;
  seed = 0;
  private tracker = new Tracker();
  /** The stored run as this session last left it. Anything else there belongs to another tab. */
  private mine = "null";
  private earnedNow: Achievement[] = [];
  onEarn: (a: Achievement) => void = () => {};

  constructor(private readonly store: Storage, private readonly now: () => number = Date.now) {
    this.profile = readProfile(store.get(PROFILE), store.get(OLD_BEST));
    this.check(null);
  }

  /** Takes in what another tab stored, so saving here does not undo it. */
  sync(key: string | null): void { if (key === PROFILE) Object.assign(this.profile, readProfile(this.store.get(PROFILE))); }

  persist(): void { this.blocked = !this.store.set(PROFILE, this.profile); }

  start(difficulty: DifficultyId, kit: KitId, seed: number): Sim {
    this.discard("standard");
    this.profile.last = { difficulty, kit: isUnlocked(this.profile, "kit", kit) ? kit : "keeper" };
    this.persist();
    return this.begin({ kind: "standard", difficulty, kit: this.profile.last.kit, mods: [], date: "" }, seed);
  }

  startDaily(date: string): Sim {
    this.discard("daily");
    const d = dailyFor(date);
    return this.begin(d.setup, d.seed);
  }

  private begin(setup: RunSetup, seed: number): Sim {
    this.setup = setup;
    this.seed = seed;
    this.tracker = new Tracker();
    this.earnedNow = [];
    this.mine = this.stored(setup.kind);
    return new Sim(seed, rulesFor(setup));
  }

  // Saved runs

  private stored(kind: Kind): string { return JSON.stringify(this.store.get(slot(kind)) ?? null); }

  private load(kind: Kind): { sim: Sim; save: RunSave } | null {
    const raw = this.store.get(slot(kind));
    if (raw === undefined || raw === null) return null;
    const run = readRun(raw);
    if (run && run.save.setup.kind === kind) return run;
    this.store.remove(slot(kind));
    this.lostSave = true;
    return null;
  }

  saved(kind: Kind): SaveSummary | null {
    const r = this.load(kind);
    return r && { kind, tide: r.sim.tide, time: r.sim.time, setup: r.save.setup };
  }

  resume(kind: Kind): Sim | null {
    const r = this.load(kind);
    if (!r) return null;
    this.setup = r.save.setup;
    this.seed = r.save.seed;
    this.tracker = new Tracker(readRunStats(r.save.run));
    this.earnedNow = [];
    this.mine = this.stored(kind);
    return r.sim;
  }

  /** Saves in the calm between tides. During a tide the last calm stays saved. */
  save(sim: Sim): void {
    if (!this.setup || !canSave(sim) || this.stored(this.setup.kind) !== this.mine) return;
    this.blocked = !this.store.set(slot(this.setup.kind), writeRun(sim, this.seed, this.setup, this.tracker.run, this.now()));
    this.mine = this.stored(this.setup.kind);
  }

  /** A saved run that is replaced still counts in the history and totals. */
  private discard(kind: Kind): void {
    const old = this.load(kind);
    if (!old) return;
    this.setup = readSetup(old.save.setup);
    this.tracker = new Tracker(readRunStats(old.save.run));
    this.mine = this.stored(kind);
    this.finish(old.sim, "left");
  }

  // Progress

  handle(e: SimEvent, sim: Sim): void {
    if (!this.setup) return;
    this.tracker.handle(e, sim);
    if (e.type === "ebb") this.save(sim);
    if (["ebb", "tide", "kill", "board", "door", "perk", "upgrade"].includes(e.type)) this.check(sim);
  }

  progress(sim: Sim | null): Progress {
    const { profile } = this, live = sim && this.setup ? sim : null, run = live ? this.tracker.run : emptyRun();
    const by = { ...profile.by }, totals = { ...profile.totals };
    if (live) this.addTo(totals, by, live);
    return { sim: live, run, setup: live ? this.setup : null, totals, by, profile };
  }

  private addTo(t: Profile["totals"], by: Record<string, number>, sim: Sim): void {
    const p = sim.player, r = this.tracker.run;
    t.time += sim.time; t.kills += p.kills; t.heads += p.heads; t.shots += p.shots; t.hits += p.hits; t.points += p.earned;
    t.boards += r.boards; t.doors += r.doors; t.perks += r.perks; t.upgrades += r.upgrades;
    t.tides += finishedTides(sim);
    for (const [k, n] of Object.entries(r.by)) by[k] = (by[k] ?? 0) + n;
  }

  private check(sim: Sim | null): void {
    const c = this.progress(sim);
    let any = false;
    for (const a of ACHIEVEMENTS) {
      if (a.id in this.profile.earned || a.at(c) < a.goal) continue;
      this.profile.earned[a.id] = this.now();
      this.earnedNow.push(a);
      this.onEarn(a);
      any = true;
    }
    if (any) this.persist();
  }

  /** Ends the run, adds it to the totals and removes its save. */
  finish(sim: Sim, outcome: Outcome): RunResult | null {
    const { setup, profile } = this, p = sim.player;
    if (!setup) return null;
    if (sim.tide === 0) { this.setup = null; return null; }
    this.check(sim);
    this.addTo(profile.totals, profile.by, sim);
    profile.totals.runs++;
    if (outcome === "escaped") profile.totals.escapes++;
    const base = { tide: sim.tide, kills: p.kills, points: p.earned }, score = runScore(p.earned, finishedTides(sim), outcome === "escaped");
    const daily = setup.kind === "daily";
    const previous = daily ? (profile.daily[setup.date]?.score ?? 0) : profile.best[setup.difficulty].tide;
    const record = daily ? recordDaily(profile, setup.date, score, sim.tide) : recordBest(profile, setup.difficulty, base);
    profile.history.unshift({ at: this.now(), kind: setup.kind, date: setup.date, difficulty: setup.difficulty, kit: setup.kit, outcome, ...base, time: sim.time });
    profile.history.length = Math.min(profile.history.length, HISTORY_LIMIT);
    this.setup = null;
    this.check(null);
    this.persist();
    if (this.stored(setup.kind) === this.mine) this.store.remove(slot(setup.kind));
    return { outcome, setup, ...base, time: sim.time, heads: p.heads, shots: p.shots, hits: p.hits, boards: this.tracker.run.boards, score, record, previous, earned: this.earnedNow };
  }
}
