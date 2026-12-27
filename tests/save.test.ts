import { describe, expect, it } from "vitest";
import { Bot } from "../src/sim/bot";
import { PLAYER, tideCount } from "../src/sim/balance";
import { DIFFICULTIES, KITS, MODS, dailyFor, rulesFor, shiftDate, type DifficultyId, type KitId, type RunSetup } from "../src/sim/rules";
import { canSave, readRun, SAVE_VERSION, writeRun } from "../src/sim/save";
import { idleInput, Sim } from "../src/sim/sim";

const setup: RunSetup = { kind: "standard", difficulty: "standard", kit: "keeper", mods: [], date: "" };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Plays with the bot until the calm after `tide`, then stands still until it is ready. */
const calmAfter = (tide: number, seed = 42) => {
  const s = new Sim(seed), b = new Bot(s);
  while (!(s.tide === tide && s.rest > 0)) { s.player.hp = 100; s.held.reserve = 40; s.step(b.next()); }
  while (s.action !== "ready" || s.rest > 6) s.step({ ...idleInput(), yaw: s.player.yaw });
  s.events.length = 0;
  return s;
};

describe("saved runs", () => {
  it("continue exactly where they stopped", () => {
    const a = calmAfter(2);
    a.openDoor("slip");
    a.give("breaker");
    for (let i = 0; i < 60; i++) a.step({ ...idleInput(), yaw: a.player.yaw });
    const b = readRun(clone(writeRun(a, 42, setup, null, 0)))!.sim;
    const play = (s: Sim) => {
      const bot = new Bot(s);
      for (let i = 0; i < 60 * 40; i++) s.step(bot.next());
      return [s.tide, s.player.kills, s.player.points, s.player.x, s.player.z, s.zombies.length, s.held.mag, s.rng.s];
    };
    expect(b.openDoors).toEqual(a.openDoors);
    expect(play(b)).toEqual(play(a));
  });
  it("keep the repair pay limit of the current tide", () => {
    const s = calmAfter(1);
    s.boardPoints = 100;
    expect(readRun(clone(writeRun(s, 42, setup, null, 0)))!.sim.boardPoints).toBe(100);
  });
  it("are only taken between tides", () => {
    const s = new Sim(1);
    expect(canSave(s)).toBe(false);
    s.startTide(1);
    expect(canSave(s)).toBe(false);
    expect(canSave(calmAfter(1))).toBe(true);
  });
  it("are refused when damaged or from another version", () => {
    const good = clone(writeRun(calmAfter(1), 42, setup, null, 0));
    expect(readRun(good)).not.toBeNull();
    for (const bad of [null, undefined, 7, "x", [], {}, { ...good, v: SAVE_VERSION + 1 }, { ...good, v: "__proto__" }, { ...good, setup: { ...setup, kit: "toString" } },
      { ...good, seed: "a" }, { ...good, sections: {} }, { ...good, sections: { ...good.sections, world: { tide: null } } }])
      expect(readRun(bad)).toBeNull();
  });
  it("never break the game, whatever single value is wrong", () => {
    const good = clone(writeRun(calmAfter(1), 42, setup, null, 0));
    const junk = [null, -1, 1e300, "x", [], {}, [null], true];
    let read = 0;
    const visit = (o: Record<string, unknown>) => {
      for (const k of Object.keys(o)) {
        const was = o[k];
        for (const j of junk) {
          o[k] = j;
          const r = readRun(clone(good));
          if (!r) continue;
          read++;
          const bot = new Bot(r.sim);
          for (let i = 0; i < 5; i++) r.sim.step(bot.next());
          const p = r.sim.player;
          expect([p.x, p.z, p.hp, p.points, r.sim.held.mag].every(Number.isFinite), `${k} = ${JSON.stringify(j)}`).toBe(true);
        }
        o[k] = was;
        if (was && typeof was === "object") visit(was as Record<string, unknown>);
      }
    };
    visit(good as unknown as Record<string, unknown>);
    expect(read).toBeGreaterThan(50);
  });
  it("move the player to the start when the map no longer has room at the saved place", () => {
    const save = clone(writeRun(calmAfter(1), 42, setup, null, 0));
    Object.assign(save.sections.player as object, { x: 0, z: -0.2 });
    const { sim } = readRun(save)!;
    expect([sim.player.x, sim.player.z]).toEqual([sim.map.spawn.x, sim.map.spawn.z]);
  });
  it("drop weapons this version does not have", () => {
    const save = clone(writeRun(calmAfter(1), 42, setup, null, 0));
    (save.sections.guns as { list: unknown[]; held: number }) = { held: 1, list: [{ id: "future", tier: 3, mag: 5, reserve: 5 }] };
    expect(readRun(save)!.sim.held.def.id).toBe("warden");
  });
});

describe("run rules", () => {
  it("leave the standard game unchanged", () => {
    const s = new Sim(1, rulesFor(setup));
    expect([s.player.points, s.held.def.id, s.held.reserve, s.openDoors.size]).toEqual([PLAYER.startPoints, "warden", 40, 0]);
    s.startTide(3);
    expect(s.toSpawn).toBe(tideCount(3));
  });
  it("build a playable run for every difficulty, kit and modifier", () => {
    const sets: RunSetup[] = [
      ...(Object.keys(DIFFICULTIES) as DifficultyId[]).map((difficulty) => ({ ...setup, difficulty })),
      ...(Object.keys(KITS) as KitId[]).map((kit) => ({ ...setup, kit })),
      ...(Object.keys(MODS) as (keyof typeof MODS)[]).map((m) => ({ ...setup, mods: [m] })),
    ];
    for (const x of sets) {
      const s = new Sim(3, rulesFor(x)), b = new Bot(s);
      for (let i = 0; i < 60 * 30; i++) s.step(b.next());
      expect(s.tide, JSON.stringify(x)).toBeGreaterThan(0);
      expect(s.player.kills, JSON.stringify(x)).toBeGreaterThan(0);
      expect(readRun(clone(writeRun(s, 3, x, null, 0))), JSON.stringify(x)).not.toBeNull();
    }
  });
  it("never let the fastest zombies outrun a sprinting player", () => {
    for (const x of [{ ...setup, difficulty: "severe" as const }, { ...setup, mods: ["current" as const] }])
      expect(4.9 * rulesFor(x).speed).toBeLessThan(PLAYER.sprint);
  });
});

describe("daily challenge", () => {
  it("is the same for everyone on one UTC date and changes the next day", () => {
    expect(dailyFor("2026-12-27")).toEqual(dailyFor("2026-12-27"));
    expect(dailyFor("2026-12-27").seed).not.toBe(dailyFor("2026-12-28").seed);
  });
  it("uses one modifier of each group and all of them within a year", () => {
    const seen = new Set<string>();
    for (let i = 0, d = "2026-01-01"; i < 365; i++, d = shiftDate(d, 1)) {
      const { mods } = dailyFor(d).setup;
      expect(mods.map((m) => MODS[m].group)).toEqual(["hard", "twist", "help"]);
      mods.forEach((m) => seen.add(m));
    }
    expect(seen.size).toBe(Object.keys(MODS).length);
  });
});

describe("saves of the combined game", () => {
  it("keep gun tiers, supplies, objectives, traps and foes already met", () => {
    const s = calmAfter(1), p = s.player, o = s.objectives.state;
    s.held.tier = 3;
    s.held.hone = 2;
    p.flasks = 1;
    p.vest = 40;
    s.met.add("swell");
    for (const f of o.fuses) f.taken = true;
    Object.assign(o, { stage: "beacons", fitted: 3, aerial: 1, beacons: [40, 0, 12], visits: 2 });
    s.openDoor("seagate");
    s.openDoor("slipgate");
    s.traps.state[1].t = -20;
    const b = readRun(clone(writeRun(s, 42, setup, null, 0)))!.sim;
    expect(b.held.tier).toBe(3);
    expect([b.player.flasks, b.player.vest]).toEqual([1, 40]);
    expect([...b.met]).toEqual(["swell"]);
    expect(b.objectives.state).toEqual(o);
    expect(b.traps.state).toEqual(s.traps.state);
    expect(b.openDoors.has("seagate") && b.openDoors.has("slipgate")).toBe(true);
  });
  it("load without the sections that older saves lack", () => {
    const old = clone(writeRun(calmAfter(1), 42, setup, null, 0));
    for (const k of ["foes", "objectives", "traps"]) delete old.sections[k];
    expect(readRun(old)!.sim.objectives.state.stage).toBe("power");
  });
  it("never start a run with a powered gate open", () => {
    const s = new Sim(1, rulesFor({ ...setup, kit: "locksmith" }));
    expect([...s.openDoors]).toEqual(["radio"]);
  });
});
