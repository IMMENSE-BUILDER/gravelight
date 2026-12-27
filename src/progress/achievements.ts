import type { KitId, RunSetup } from "../sim/rules";
import type { Sim } from "../sim/sim";
import type { Profile, Totals } from "./profile";
import type { RunStats } from "./tracker";

/** Lifetime totals already include the current run. */
export interface Progress { sim: Sim | null; run: RunStats; setup: RunSetup | null; totals: Totals; by: Record<string, number>; profile: Profile }
export type Reward = { kit: KitId } | { colour: string } | { reticle: string };
export interface Achievement { id: string; name: string; text: string; goal: number; at: (c: Progress) => number; reward?: Reward }

const tide = (c: Progress) => c.sim?.tide ?? 0;
const finished = (c: Progress) => (c.sim ? c.sim.tide - (c.sim.rest > 0 || c.sim.tide === 0 ? 0 : 1) : 0);
const best = (c: Progress) => Math.max(tide(c), ...Object.values(c.profile.best).map((b) => b.tide));

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "first", name: "Still Standing", text: "Finish your first tide", goal: 1, at: (c) => Math.max(finished(c), best(c) - 1), reward: { reticle: "dot" } },
  { id: "tide5", name: "Night Shift", text: "Reach tide 5", goal: 5, at: best, reward: { kit: "locksmith" } },
  { id: "tide10", name: "Double Shift", text: "Reach tide 10", goal: 10, at: best, reward: { colour: "kelp" } },
  { id: "tide15", name: "Lamp Keeper", text: "Reach tide 15", goal: 15, at: best, reward: { colour: "aurora" } },
  { id: "severe7", name: "Rough Weather", text: "Reach tide 7 on Severe", goal: 7, at: (c) => Math.max(c.profile.best.severe.tide, c.setup?.kind === "standard" && c.setup.difficulty === "severe" ? tide(c) : 0), reward: { colour: "ember" } },
  { id: "heads", name: "Clear Shot", text: "Make 100 head-shot kills", goal: 100, at: (c) => c.totals.heads, reward: { kit: "marksman" } },
  { id: "breaker", name: "Close Quarters", text: "Kill 40 with the Breaker", goal: 40, at: (c) => c.by.breaker ?? 0, reward: { kit: "breacher" } },
  { id: "harrier", name: "Long Burst", text: "Kill 150 with the Harrier", goal: 150, at: (c) => c.by.harrier ?? 0 },
  { id: "strike", name: "Out of Bullets", text: "Kill 20 by striking in one run", goal: 20, at: (c) => c.run.by.strike ?? 0 },
  { id: "boards", name: "Boarded Up", text: "Put back 150 boards", goal: 150, at: (c) => c.totals.boards, reward: { reticle: "bracket" } },
  { id: "clean", name: "Not a Scratch", text: "Finish tide 4 or later without being hurt in it", goal: 1, at: (c) => (c.run.clean >= 4 ? 1 : 0), reward: { colour: "bone" } },
  { id: "sidearm", name: "Sidearm Only", text: "Finish tide 5 having fired only the Warden", goal: 5, at: (c) => (c.run.fired.length === 1 && c.run.fired[0] === "warden" ? finished(c) : 0) },
  { id: "perks", name: "Full Set", text: "Carry three perks at once", goal: 3, at: (c) => c.sim?.player.perks.length ?? 0 },
  { id: "doors", name: "Open House", text: "Pay to open every door in one run", goal: 1, at: (c) => (c.sim && c.run.doors >= c.sim.map.doors.filter((d) => !d.powered).length ? 1 : 0) },
  { id: "bench", name: "Workbench", text: "Upgrade a gun", goal: 1, at: (c) => c.totals.upgrades },
  { id: "flare", name: "One Bright Moment", text: "Kill 10 with one Flare Burst", goal: 10, at: (c) => c.run.flare, reward: { reticle: "ring" } },
  { id: "escape", name: "Clear of Gravelight", text: "Leave on the cutter", goal: 1, at: (c) => c.totals.escapes, reward: { colour: "flare" } },
  { id: "boss", name: "Change of Command", text: "Bring down the Harbourmaster", goal: 1, at: (c) => c.run.bosses },
  { id: "tier3", name: "Fully Fitted", text: "Take a gun to its third upgrade", goal: 3, at: (c) => Math.max(0, ...(c.sim?.guns.map((g) => g.tier) ?? [])) },
  { id: "daily", name: "Tide Table", text: "Play a daily run", goal: 1, at: (c) => Object.keys(c.profile.daily).length, reward: { colour: "sea" } },
  { id: "daily5", name: "Regular", text: "Play daily runs on 5 different days", goal: 5, at: (c) => Object.keys(c.profile.daily).length },
  { id: "kills", name: "Nobody Left Ashore", text: "Kill 1,000", goal: 1000, at: (c) => c.totals.kills },
];

export const COLOURS: Record<string, { name: string; hex: string }> = {
  brass: { name: "Brass", hex: "#e8b458" }, sea: { name: "Sea glass", hex: "#8fd8df" }, kelp: { name: "Kelp", hex: "#a5d96b" },
  ember: { name: "Ember", hex: "#ff9d6b" }, bone: { name: "Bone", hex: "#f3efe4" }, aurora: { name: "Aurora", hex: "#c9b0ff" }, flare: { name: "Flare", hex: "#ff9aa8" },
};
export const RETICLES: Record<string, string> = { cross: "Cross", dot: "Dot", bracket: "Bracket", ring: "Ring" };

type Kind = "kit" | "colour" | "reticle";
/** The achievement that unlocks something, or undefined when it is free from the start. */
export const unlockedBy = (kind: Kind, id: string): Achievement | undefined =>
  ACHIEVEMENTS.find((a) => a.reward && kind in a.reward && (a.reward as Record<string, string>)[kind] === id);
export const isUnlocked = (p: Profile, kind: Kind, id: string): boolean => { const a = unlockedBy(kind, id); return !a || a.id in p.earned; };

/** Unearned achievements closest to done, for "next goal" lines. Untouched ones come last in list order. */
export function closest(c: Progress, n: number): { a: Achievement; value: number }[] {
  return ACHIEVEMENTS.filter((a) => !(a.id in c.profile.earned))
    .map((a) => ({ a, value: Math.min(a.goal, a.at(c)) }))
    .sort((x, y) => y.value / y.a.goal - x.value / x.a.goal)
    .slice(0, n);
}
