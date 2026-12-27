import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, closest, COLOURS, isUnlocked, RETICLES } from "../src/progress/achievements";
import { dailyStreak, readProfile, recordDaily } from "../src/progress/profile";
import { Session, type Storage } from "../src/progress/session";
import { Tracker } from "../src/progress/tracker";
import { Bot } from "../src/sim/bot";
import { KITS } from "../src/sim/rules";
import { Sim } from "../src/sim/sim";

const memory = (init: Record<string, unknown> = {}) => {
  const m = new Map<string, string>(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  const store: Storage = { get: (k) => (m.has(k) ? JSON.parse(m.get(k)!) : null), set: (k, v) => { m.set(k, JSON.stringify(v)); return true; }, remove: (k) => { m.delete(k); } };
  return { m, store };
};
const step = (s: Sim, b: Bot, x: Session) => { s.step(b.next()); for (const e of s.events) x.handle(e, s); s.events.length = 0; };
const playToCalm = (s: Sim, x: Session, tide: number) => {
  const b = new Bot(s);
  while (!(s.tide >= tide && s.rest > 0)) { s.player.hp = 100; s.held.reserve = 40; step(s, b, x); }
};

describe("session", () => {
  it("resumes a run after the browser closes, with its statistics", () => {
    const { store } = memory(), a = new Session(store);
    const s = a.start("standard", "keeper", 7);
    playToCalm(s, a, 2);
    const b = new Session(store);
    expect(b.saved("standard")).toMatchObject({ tide: 2 });
    const t = b.resume("standard")!;
    expect(t.player.kills).toBe(s.player.kills);
    const c = b.progress(t);
    expect(Object.values(c.run.by).reduce((x, y) => x + y, 0)).toBe(s.player.kills);
    expect(c.totals.kills).toBe(s.player.kills);
  });
  it("counts a run once and removes its save when it ends", () => {
    const { store } = memory(), a = new Session(store);
    const s = a.start("standard", "keeper", 7);
    playToCalm(s, a, 1);
    const r = a.finish(s, "died")!;
    expect(r.record).toBe(true);
    expect(a.saved("standard")).toBeNull();
    expect(a.profile.totals).toMatchObject({ runs: 1, kills: s.player.kills, tides: 1 });
    expect(a.finish(s, "died")).toBeNull();
    expect(new Session(store).profile).toEqual(a.profile);
  });
  it("keeps a replaced run in the history", () => {
    const { store } = memory(), a = new Session(store);
    playToCalm(a.start("standard", "keeper", 7), a, 1);
    a.start("standard", "keeper", 8);
    expect(a.profile.history[0]).toMatchObject({ outcome: "left", tide: 1 });
  });
  it("keeps standard and daily runs in separate slots", () => {
    const { store } = memory(), a = new Session(store);
    playToCalm(a.start("standard", "keeper", 7), a, 1);
    playToCalm(a.startDaily("2026-12-27"), a, 1);
    expect(a.saved("standard")?.tide).toBe(1);
    expect(a.saved("daily")?.setup.date).toBe("2026-12-27");
  });
  it("scores the tide just cleared when a saved daily run is replaced", () => {
    const { store } = memory(), a = new Session(store), s = a.startDaily("2026-12-27");
    playToCalm(s, a, 1);
    const earned = (a.resume("daily") as Sim).player.earned;
    a.startDaily("2026-12-27");
    expect(a.profile.daily["2026-12-27"].score).toBe(earned + 500);
  });
  it("leaves a run alone once another tab has taken it further or ended it", () => {
    const { store } = memory(), first = new Session(store), old = first.start("standard", "keeper", 7);
    playToCalm(old, first, 1);
    const other = new Session(store), s = other.resume("standard")!;
    playToCalm(s, other, 2);
    first.save(old);
    expect(new Session(store).saved("standard")?.tide).toBe(2);
    first.finish(old, "left");
    expect(new Session(store).saved("standard")?.tide).toBe(2);
    other.finish(s, "died");
    const late = new Session(store);
    playToCalm(late.start("standard", "keeper", 8), late, 1);
    const stale = new Session(store), t = stale.resume("standard")!;
    late.finish(late.resume("standard")!, "left");
    stale.save(t);
    expect(new Session(store).saved("standard")).toBeNull();
  });
  it("drops a damaged save and says so once it is asked for", () => {
    const { store, m } = memory({ "gravelight.run.standard": { v: 1, sections: "?" } });
    const a = new Session(store);
    expect(a.saved("standard")).toBeNull();
    expect(a.lostSave).toBe(true);
    expect(m.has("gravelight.run.standard")).toBe(false);
  });
  it("keeps what another tab stored", () => {
    const { store } = memory(), old = new Session(store), other = new Session(store);
    playToCalm(other.start("standard", "keeper", 7), other, 1);
    old.sync("gravelight.profile.v1");
    old.startDaily("2026-12-27");
    old.persist();
    expect(new Session(store).profile.earned).toHaveProperty("first");
  });
  it("does not start with a locked kit", () => {
    const a = new Session(memory().store);
    a.start("standard", "breacher", 1);
    expect(a.setup?.kit).toBe("keeper");
  });
});

describe("profile", () => {
  it("survives damaged storage and keeps what is valid", () => {
    for (const bad of [null, 5, "x", [], { totals: 3, best: [], history: [null, {}], daily: { x: 1, "2026-13-99": {} }, earned: { a: "b" } }]) expect(() => readProfile(bad)).not.toThrow();
    const p = readProfile({ totals: { kills: 12, runs: "x" }, best: { severe: { tide: 4 } }, tutorial: true });
    expect([p.totals.kills, p.totals.runs, p.best.severe.tide, p.tutorial]).toEqual([12, 0, 4, true]);
  });
  it("carries over the best run from the first version", () => {
    expect(readProfile(null, { tide: 6, kills: 80, points: 9000 }).best.standard.tide).toBe(6);
  });
  it("keeps the best daily score and counts streaks across a month end", () => {
    const p = readProfile(null);
    expect(recordDaily(p, "2026-02-28", 500, 2)).toBe(true);
    expect(recordDaily(p, "2026-02-28", 300, 3)).toBe(false);
    recordDaily(p, "2026-03-01", 100, 1);
    expect(p.daily["2026-02-28"]).toEqual({ score: 500, tide: 3, tries: 2 });
    expect(dailyStreak(p, "2026-03-01")).toBe(2);
    expect(dailyStreak(p, "2026-03-02")).toBe(2);
    expect(dailyStreak(p, "2026-03-03")).toBe(0);
  });
});

describe("achievements", () => {
  it("have unique ids and rewards that exist", () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const { reward: r } of ACHIEVEMENTS)
      if (r) expect("kit" in r ? r.kit in KITS : "colour" in r ? r.colour in COLOURS : r.reticle in RETICLES).toBe(true);
  });
  it("are earned once, saved, and unlock their reward", () => {
    const { store } = memory(), a = new Session(store), got: string[] = [];
    a.onEarn = (x) => got.push(x.id);
    const s = a.start("standard", "keeper", 7);
    expect(isUnlocked(a.profile, "reticle", "dot")).toBe(false);
    playToCalm(s, a, 2);
    expect(got.filter((x) => x === "first")).toHaveLength(1);
    expect(isUnlocked(new Session(store).profile, "reticle", "dot")).toBe(true);
    expect(closest(a.progress(s), 3).map((x) => x.a.id)).not.toContain("first");
  });
  it("credit each kill to what caused it", () => {
    const s = new Sim(1), t = new Tracker();
    s.startTide(1);
    for (let i = 0; i < 4; i++) s.spawn("walk");
    s.activate("flare");
    for (const e of s.events) t.handle(e, s);
    expect([t.run.by.flare, t.run.flare]).toEqual([4, 4]);
  });
});
