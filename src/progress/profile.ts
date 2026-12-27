import type { DifficultyId, KitId } from "../sim/rules";
import { DIFFICULTIES, KITS, shiftDate } from "../sim/rules";
import { int, isObj, known, list, num } from "../sim/save";
import { readCounts } from "./tracker";

export type Outcome = "died" | "escaped" | "left";
export interface Best { tide: number; kills: number; points: number }
export interface HistoryEntry { at: number; kind: "standard" | "daily"; date: string; difficulty: DifficultyId; kit: KitId; outcome: Outcome; tide: number; kills: number; points: number; time: number }
export interface DailyResult { score: number; tide: number; tries: number }
export const TOTALS = ["runs", "escapes", "time", "kills", "heads", "shots", "hits", "points", "boards", "doors", "perks", "upgrades", "tides"] as const;
export type Totals = Record<(typeof TOTALS)[number], number>;

export interface Profile {
  v: 1;
  totals: Totals;
  /** Lifetime kills by weapon id, plus "strike" and "flare". */
  by: Record<string, number>;
  best: Record<DifficultyId, Best>;
  /** Newest first. */
  history: HistoryEntry[];
  daily: Record<string, DailyResult>;
  /** Achievement id to the time it was earned. */
  earned: Record<string, number>;
  look: { colour: string; reticle: string };
  last: { difficulty: DifficultyId; kit: KitId };
  tutorial: boolean;
}

export const HISTORY_LIMIT = 40;
const DAILY_LIMIT = 60;
const isDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s));
const each = <K extends string, V>(table: Record<K, unknown>, make: (k: K) => V) =>
  Object.fromEntries((Object.keys(table) as K[]).map((k) => [k, make(k)])) as Record<K, V>;

/** Reads a stored profile, keeping every value that is still valid and replacing the rest. Never throws. */
export function readProfile(raw: unknown, oldBest?: unknown): Profile {
  const v = isObj(raw) ? raw : {}, obj = (x: unknown) => (isObj(x) ? x : {});
  const best = obj(v.best), totals = obj(v.totals), look = obj(v.look), last = obj(v.last);
  if (!isObj(v.best) && isObj(oldBest)) best.standard = oldBest;
  const readBest = (x: unknown): Best => { const b = obj(x); return { tide: int(b.tide, 0, 9999, 0), kills: int(b.kills, 0, 1e9, 0), points: int(b.points, 0, 1e12, 0) }; };
  const history = list(v.history).filter(isObj).slice(0, HISTORY_LIMIT).map((h): HistoryEntry => ({
    at: num(h.at, 0, 1e14, 0), kind: h.kind === "daily" ? "daily" : "standard", date: typeof h.date === "string" && isDate(h.date) ? h.date : "",
    difficulty: known(h.difficulty, DIFFICULTIES) ? h.difficulty : "standard", kit: known(h.kit, KITS) ? h.kit : "keeper",
    outcome: h.outcome === "escaped" || h.outcome === "left" ? h.outcome : "died", ...readBest(h), time: num(h.time, 0, 1e9, 0),
  }));
  const daily: Profile["daily"] = {};
  for (const [k, d] of Object.entries(obj(v.daily))) if (isDate(k) && isObj(d)) daily[k] = { score: int(d.score, 0, 1e12, 0), tide: int(d.tide, 0, 9999, 0), tries: int(d.tries, 1, 1e6, 1) };
  return {
    v: 1,
    totals: Object.fromEntries(TOTALS.map((k) => [k, num(totals[k], 0, 1e12, 0)])) as Totals,
    by: readCounts(v.by),
    best: each(DIFFICULTIES, (k) => readBest(best[k])),
    history, daily,
    earned: Object.fromEntries(Object.entries(obj(v.earned)).filter(([, t]) => typeof t === "number" && Number.isFinite(t))) as Record<string, number>,
    look: { colour: typeof look.colour === "string" ? look.colour : "brass", reticle: typeof look.reticle === "string" ? look.reticle : "cross" },
    last: { difficulty: known(last.difficulty, DIFFICULTIES) ? last.difficulty : "standard", kit: known(last.kit, KITS) ? last.kit : "keeper" },
    tutorial: v.tutorial === true,
  };
}

/** Days in a row with a daily run, ending today or yesterday. */
export function dailyStreak(p: Profile, today: string): number {
  let d = p.daily[today] ? today : shiftDate(today, -1), n = 0;
  while (p.daily[d]) { n++; d = shiftDate(d, -1); }
  return n;
}

/** Adds a daily score. Returns true when it is the best score of that day. */
export function recordDaily(p: Profile, date: string, score: number, tide: number): boolean {
  const old = p.daily[date];
  p.daily[date] = { score: Math.max(score, old?.score ?? 0), tide: Math.max(tide, old?.tide ?? 0), tries: (old?.tries ?? 0) + 1 };
  for (const k of Object.keys(p.daily).sort().slice(0, -DAILY_LIMIT)) delete p.daily[k];
  return !old || score > old.score;
}

/** Stores the run if it beats the best one at its difficulty: later tide first, then kills. */
export function recordBest(p: Profile, d: DifficultyId, r: Best): boolean {
  const b = p.best[d];
  if (r.tide < b.tide || (r.tide === b.tide && r.kills <= b.kills)) return false;
  p.best[d] = r;
  return true;
}
