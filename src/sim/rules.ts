import { PLAYER, ZOMBIE, type PerkId, type WeaponId } from "./balance";
import { Rng } from "./rng";

/** Numbers a run can change without touching the shared balance table. Multipliers unless noted. */
export interface Rules {
  count: number;
  health: number;
  speed: number;
  /** Damage the player takes. */
  damage: number;
  head: number;
  body: number;
  drops: number;
  /** Starting points. */
  points: number;
  weapon: WeaponId;
  /** Starting reserve ammo. */
  reserve: number;
  perks: readonly PerkId[];
  /** How many doors start open, cheapest first. */
  doors: number;
  /** Boards on each window at the start. */
  boards: number;
}
export const STANDARD: Rules = {
  count: 1, health: 1, speed: 1, damage: 1, head: 1, body: 1, drops: 1,
  points: PLAYER.startPoints, weapon: "warden", reserve: 40, perks: [], doors: 0, boards: ZOMBIE.boards,
};

type Change = (r: Rules) => void;
interface Choice { name: string; text: string; change: Change }

export type DifficultyId = "calm" | "standard" | "severe";
export const DIFFICULTIES: Record<DifficultyId, Choice> = {
  calm: { name: "Calm", text: "Smaller tides. You take 40% less damage.", change: (r) => { r.count *= 0.8; r.health *= 0.85; r.damage *= 0.6; } },
  standard: { name: "Standard", text: "The game as designed.", change: () => {} },
  severe: { name: "Severe", text: "Bigger, faster tides. You take 40% more damage.", change: (r) => { r.count *= 1.2; r.speed *= 1.08; r.damage *= 1.4; } },
};

export type KitId = "keeper" | "breacher" | "locksmith" | "marksman";
export const KITS: Record<KitId, Choice> = {
  keeper: { name: "Keeper", text: "Warden pistol and 500 points.", change: () => {} },
  breacher: { name: "Breacher", text: "Breaker shotgun with 12 spare shells. No points and no pistol.", change: (r) => { r.weapon = "breaker"; r.reserve = 12; r.points = 0; } },
  locksmith: { name: "Locksmith", text: "The cheapest door starts open, so more windows need watching. No points.", change: (r) => { r.doors = 1; r.points = 0; } },
  marksman: { name: "Marksman", text: "Head shots do 40% more damage. Body shots do 35% less.", change: (r) => { r.head *= 1.4; r.body *= 0.65; } },
};

export type ModId =
  | "highwater" | "thinskin" | "current" | "drought" | "splinter"
  | "pockets" | "cache" | "opendoors" | "longlegs"
  | "breaker" | "harrier" | "skulls";
type Group = "hard" | "help" | "twist";
export const MODS: Record<ModId, Choice & { group: Group }> = {
  highwater: { group: "hard", name: "High Water", text: "35% more zombies in every tide", change: (r) => { r.count *= 1.35; } },
  thinskin: { group: "hard", name: "Thin Skin", text: "You take 50% more damage", change: (r) => { r.damage *= 1.5; } },
  current: { group: "hard", name: "Fast Current", text: "Zombies move 12% faster", change: (r) => { r.speed *= 1.12; } },
  drought: { group: "hard", name: "Bare Shelves", text: "Zombies never leave power-ups", change: (r) => { r.drops = 0; } },
  splinter: { group: "hard", name: "Splintered", text: "Windows start with one board", change: (r) => { r.boards = 1; } },
  pockets: { group: "help", name: "Full Pockets", text: "Start with 1,500 more points", change: (r) => { r.points += 1500; } },
  cache: { group: "help", name: "Storm Cache", text: "Power-ups appear three times as often", change: (r) => { r.drops *= 3; } },
  opendoors: { group: "help", name: "Open House", text: "Every door starts open", change: (r) => { r.doors = 99; } },
  longlegs: { group: "help", name: "Sea Legs", text: "Start with Long Legs", change: (r) => { r.perks = [...r.perks, "legs"]; } },
  breaker: { group: "twist", name: "Shell Shock", text: "Start with the Breaker instead of the Warden", change: (r) => { r.weapon = "breaker"; r.reserve = 18; } },
  harrier: { group: "twist", name: "Loose Trigger", text: "Start with the Harrier instead of the Warden", change: (r) => { r.weapon = "harrier"; r.reserve = 64; } },
  skulls: { group: "twist", name: "Aim High", text: "Head shots do double damage, body shots do half", change: (r) => { r.head *= 2; r.body *= 0.5; } },
};

/** Everything needed to rebuild the rules of a run. Saves store this rather than the numbers. */
export interface RunSetup {
  kind: "standard" | "daily";
  difficulty: DifficultyId;
  kit: KitId;
  mods: ModId[];
  /** UTC date of a daily run, as YYYY-MM-DD. Empty for standard runs. */
  date: string;
}

export function rulesFor(s: RunSetup): Rules {
  const r: Rules = { ...STANDARD };
  DIFFICULTIES[s.difficulty].change(r);
  KITS[s.kit].change(r);
  for (const m of s.mods) MODS[m].change(r);
  return r;
}

export const utcDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;
export const shiftDate = (date: string, days: number): string => utcDate(Date.parse(date) + days * DAY);

/** The same date gives every player the same seed and modifiers: one of each group. */
export function dailyFor(date: string): { seed: number; setup: RunSetup } {
  let h = 2166136261;
  for (const c of `gravelight ${date}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rng = new Rng(h), ids = Object.keys(MODS) as ModId[];
  const one = (g: Group) => rng.pick(ids.filter((m) => MODS[m].group === g));
  const mods = [one("hard"), one("twist"), one("help")];
  return { seed: h >>> 0, setup: { kind: "daily", difficulty: "standard", kit: "keeper", mods, date } };
}

export const runScore = (earned: number, finishedTides: number, escaped = false): number => earned + finishedTides * 500 + (escaped ? 10_000 : 0);
