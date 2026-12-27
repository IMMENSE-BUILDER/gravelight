import { describe, expect, it } from "vitest";
import { OBJECTIVE, STEP, TRAP } from "../src/sim/balance";
import { clearLine, pushOut } from "../src/sim/collide";
import { areaAt, groundAt, type ZoneId } from "../src/sim/map";
import { Nav } from "../src/sim/nav";
import { idleInput, Sim, type SimInput } from "../src/sim/sim";

const run = (sim: Sim, seconds: number, input: Partial<SimInput> = {}) => {
  for (let i = 0; i < seconds * 60; i++) sim.step({ ...idleInput(), ...input });
};
const quiet = (seed = 1) => {
  const s = new Sim(seed);
  s.rest = 1e9;
  return s;
};
const openAll = (s: Sim) => { for (const d of s.map.doors) s.openDoor(d.id); };

/** Walks the player to a point with its own distance field, the way a person who knows the map would. */
class Walker {
  private nav: Nav;
  private doors = -1;
  private key = "";
  private readonly dir = { x: 0, z: 0 };
  constructor(private readonly sim: Sim) { this.nav = new Nav(sim.map); }
  input(x: number, z: number, near = 0.6): SimInput | null {
    const { sim } = this, p = sim.player, out = idleInput();
    if (this.doors !== sim.openDoors.size) { this.doors = sim.openDoors.size; this.nav.rebuild(sim.map.solids); this.key = ""; }
    if (this.key !== `${x},${z}`) { this.key = `${x},${z}`; this.nav.setTarget(x, z); }
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < near) return null;
    if (d < 1 || !this.nav.steer(p.x, p.z, this.dir)) { this.dir.x = dx / d; this.dir.z = dz / d; }
    out.yaw = Math.atan2(-this.dir.x, -this.dir.z);
    out.moveY = 1;
    out.sprint = true;
    return out;
  }
  go(x: number, z: number, limit = 40, near = 0.6): boolean {
    for (let i = 0; i < limit * 60; i++) {
      const input = this.input(x, z, near);
      if (!input) return true;
      this.sim.step(input);
    }
    return false;
  }
}

const reachable = (s: Sim, x: number, z: number) => s.nav.distance(x, z) < Infinity;

describe("the station", () => {
  it("connects every area once the doors are open", () => {
    const s = quiet();
    openAll(s);
    for (const a of s.map.areas) {
      let n = 0;
      for (let x = a.x0 + 0.6; x < a.x1; x += 0.8) for (let z = a.z0 + 0.6; z < a.z1; z += 0.8) if (reachable(s, x, z)) n++;
      expect(n, a.name).toBeGreaterThan(20);
    }
  });
  it("has no dead ends: closing any one door still leaves every zone connected", () => {
    const all = new Sim(1).map.doors.map((d) => d.id);
    for (const shut of all) {
      const s = quiet();
      for (const id of all) if (id !== shut) s.openDoor(id);
      const zones = new Set<ZoneId>(s.zones());
      expect(zones.size, `without ${shut}`).toBe(6);
      for (const a of s.map.areas) expect(reachable(s, a.zone === "jetty" ? a.x0 + 1.2 : (a.x0 + a.x1) / 2 + 2, a.z1 - 1.2), `${a.name} without ${shut}`).toBe(true);
    }
  });
  it("only changes floor height along stairs", () => {
    const s = quiet();
    openAll(s);
    const { bounds: b } = s.map, step = 0.2;
    for (let x = b.x0; x < b.x1; x += step)
      for (let z = b.z0; z < b.z1; z += step) {
        const free = (px: number, pz: number) => s.map.solids.every((o) => !o.enabled || o.walk || o.y0 > 1.7 || px < o.x0 - 0.3 || px > o.x1 + 0.3 || pz < o.z0 - 0.3 || pz > o.z1 + 0.3);
        if (!areaAt(s.map, x, z) || !free(x, z)) continue;
        for (const [dx, dz] of [[step, 0], [0, step]])
          if (free(x + dx, z + dz)) expect(Math.abs(groundAt(s.map, x, z) - groundAt(s.map, x + dx, z + dz)), `${x.toFixed(1)},${z.toFixed(1)}`).toBeLessThan(0.2);
      }
  });
  it("gives the drowned a clear walk to every window", () => {
    const s = quiet();
    for (const w of s.map.windows)
      for (const side of [-3, 0, 3])
        for (let k = 0; k <= 1; k += 0.05) {
          const far = w.reach[1] * (1 - k) + 1.5 * k, off = side * (1 - k);
          const x = w.x + w.nx * far - w.nz * off, z = w.z + w.nz * far + w.nx * off;
          if (!w.until) expect(areaAt(s.map, x, z), `window ${w.id}`).toBeUndefined();
          for (const o of s.map.solids)
            if (!o.walk) expect(x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1, `window ${w.id} through ${o.kind}`).toBe(false);
        }
  });
  it("stops spawning in the yard once the yard is part of the station", () => {
    const s = quiet();
    s.tide = 1;
    openAll(s);
    for (let i = 0; i < 300; i++) {
      Object.assign(s.player, { x: 15 + (i % 4), z: 2 });
      expect(s.spawn().window.def.until).toBeUndefined();
    }
  });
  it("never traps the player", () => {
    const s = quiet(4), w = new Walker(s);
    openAll(s);
    for (let n = 0; n < 60; n++) {
      const a = s.map.areas[Math.floor(s.rng.next() * s.map.areas.length)];
      const x = s.rng.range(a.x0 + 0.6, a.x1 - 0.6), z = s.rng.range(a.z0 + 0.6, a.z1 - 0.6);
      if (s.map.solids.some((o) => !o.walk && o.y0 < 1.7 && x > o.x0 - 0.45 && x < o.x1 + 0.45 && z > o.z0 - 0.45 && z < o.z1 + 0.45)) continue;
      expect(w.go(x, z), `to ${a.name} ${x.toFixed(1)},${z.toFixed(1)} from ${s.player.x.toFixed(1)},${s.player.z.toFixed(1)}`).toBe(true);
      expect(areaAt(s.map, s.player.x, s.player.z)).toBeDefined();
      expect(s.player.y).toBeCloseTo(groundAt(s.map, s.player.x, s.player.z), 5);
      run(s, 0.6, { moveY: 1, sprint: true, yaw: s.rng.range(0, 6.3) });
      expect(areaAt(s.map, s.player.x, s.player.z)).toBeDefined();
    }
  });
  it("strands nobody while the player tours every area", () => {
    for (const seed of [2, 7]) {
      const s = new Sim(seed), w = new Walker(s);
      openAll(s);
      s.startTide(7);
      const last = new Map<number, { x: number; z: number; t: number }>();
      let tick = 0;
      const watch = () => {
        tick++;
        s.player.hp = 1e9;
        for (const z of s.zombies) {
          if (z.state !== "chase") { last.delete(z.id); continue; }
          expect(areaAt(s.map, z.x, z.z), `zombie at ${z.x.toFixed(1)},${z.z.toFixed(1)}`).toBeDefined();
          const l = last.get(z.id);
          if (!l || Math.hypot(l.x - z.x, l.z - z.z) > 0.5 || Math.hypot(s.player.x - z.x, s.player.z - z.z) < 3) last.set(z.id, { x: z.x, z: z.z, t: tick });
          else expect(tick - l.t, `zombie ${z.id} at ${z.x.toFixed(1)},${z.z.toFixed(1)}`).toBeLessThan(60 * 8);
        }
      };
      for (const [x, z] of [[16, 14], [30, 15], [36, 9], [30, -2], [26, -34], [36, -30], [18, -20], [-6, -15], [0, 4], [30, 9], [22, -15], [36, -34]]) {
        for (let i = 0; i < 60 * 22; i++) {
          s.step(w.input(x, z) ?? idleInput());
          watch();
        }
      }
      expect(s.zombies.some((z) => z.state === "chase")).toBe(true);
    }
  }, 60_000);
});

/** Stands in for shooting: clears whoever is close enough to block the way. */
const fend = (s: Sim) => {
  s.player.hp = 100;
  if (Math.floor(s.time * 60) % 20) return;
  const z = s.zombies.find((m) => (m.state === "chase" || m.state === "attack" || m.state === "act") && Math.hypot(m.x - s.player.x, m.z - s.player.z) < 1.8);
  if (z) s["damage"](z, 1e9, false, "gun", 0, 1);
};

/** An open spot next to a task with nothing solid in between. */
const standAt = (s: Sim, t: { x: number; z: number }) => {
  for (let a = 0; a < 6.28; a += 0.3) {
    const x = t.x + Math.sin(a) * 1.1, z = t.z + Math.cos(a) * 1.1, q = { x, z }, y = groundAt(s.map, x, z) + 1.2;
    pushOut(q, 0.4, s.map.solids);
    if (areaAt(s.map, x, z) && Math.hypot(q.x - x, q.z - z) < 0.01 && clearLine(x, y, z, t.x, y, t.z, s.map.solids)) return q;
  }
  throw new Error(`nowhere to stand near ${t.x},${t.z}`);
};

/** Uses whatever prompt is at a task: walks up, faces it and holds the button. */
const perform = (s: Sim, w: Walker, id: string, limit = 60) => {
  const find = () => [...s.objectives.tasks(), ...s.traps.tasks()].find((t) => t.id === id);
  for (let i = 0; i < limit * 60; i++) {
    const t = find();
    if (!t) return true;
    fend(s);
    const p = s.player, from = standAt(s, t);
    const ready = Math.hypot(t.x - p.x, t.z - p.z) < 1.45 && clearLine(p.x, p.y + 1.2, p.z, t.x, p.y + 1.2, t.z, s.map.solids);
    const at = ready ? null : w.input(from.x, from.z, 0.1);
    s.step(at ?? { ...idleInput(), yaw: Math.atan2(-(t.x - s.player.x), -(t.z - s.player.z)), use: i % 240 !== 0 });
    if (s.escaped) return true;
  }
  return false;
};
const play = (s: Sim, w: Walker) => {
  openPaid(s);
  for (let i = 0; i < 3; i++) expect(perform(s, w, `fuse${i}`), `fuse ${i}`).toBe(true);
  expect(s.openDoors.has("seagate")).toBe(false);
  expect(perform(s, w, "breaker")).toBe(true);
  expect(s.openDoors.has("seagate") && s.openDoors.has("slipgate")).toBe(true);
  expect(perform(s, w, "winch")).toBe(true);
};
const openPaid = (s: Sim) => { for (const d of s.map.doors) if (!d.powered) s.openDoor(d.id); };
const wait = (s: Sim, w: Walker, x: number, z: number, until: () => boolean, limit = 120) => {
  for (let i = 0; i < limit * 60 && !until(); i++) { fend(s); s.step(w.input(x, z) ?? idleInput()); }
  return until();
};
const toBoat = (s: Sim, w: Walker) => {
  const o = s.objectives;
  expect(perform(s, w, "call")).toBe(true);
  for (const i of [0, 1, 2]) expect(perform(s, w, `beacon${i}`, 40), `beacon ${i}`).toBe(true);
  expect(o.state.stage).toBe("hold");
  expect(wait(s, w, 33, -34, () => o.state.stage === "board")).toBe(true);
};

describe("objectives", () => {
  it("can be completed from start to escape while the tides keep coming", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = new Sim(seed), w = new Walker(s);
      play(s, w);
      expect(wait(s, w, 27, -4.4, () => s.objectives.state.stage === "call")).toBe(true);
      toBoat(s, w);
      s.events.length = 0;
      expect(perform(s, w, "board", 30)).toBe(true);
      expect(s.escaped).toBe(true);
      expect(s.events.some((e) => e.type === "escaped")).toBe(true);
      const t = s.time;
      run(s, 1);
      expect(s.time).toBe(t);
    }
  }, 60_000);
  it("lets the cutter sail, pays for staying, and offers the crossing again later", () => {
    const s = quiet(3), w = new Walker(s), o = s.objectives;
    openAll(s);
    o.state.stage = "call";
    s.tide = 5;
    toBoat(s, w);
    s.rest = 1e9;
    s.toSpawn = s.zombies.length = 0;
    const before = s.player.points;
    s.guns[0].reserve = 0;
    run(s, OBJECTIVE.sailTime + 1);
    expect(s.escaped).toBe(false);
    expect(o.state.stage).toBe("away");
    expect(s.guns[0].reserve).toBeGreaterThan(0);
    expect(s.player.points - before).toBeGreaterThanOrEqual(OBJECTIVE.supplyPoints);
    s.tide = o.state.returns;
    run(s, 0.1);
    expect(o.state.stage).toBe("call");
  });
  it("only raises the aerial while the player stays close", () => {
    const s = quiet(), o = s.objectives;
    openAll(s);
    Object.assign(o.state, { stage: "tune", winch: true });
    Object.assign(s.player, { x: 29, z: -4 });
    run(s, 10);
    const up = o.state.aerial;
    expect(up).toBeCloseTo(10 / OBJECTIVE.winchTime, 2);
    Object.assign(s.player, { x: 0, z: 3 });
    run(s, 5);
    expect(o.state.aerial).toBeLessThan(up);
  });
  it("puts out a beacon that is not fed", () => {
    const s = quiet(), o = s.objectives;
    o.state.stage = "beacons";
    o.state.beacons[0] = 2;
    run(s, 2.1);
    expect(o.state.beacons[0]).toBe(0);
    expect(s.events.some((e) => e.type === "objective" && e.beat === "gust")).toBe(true);
  });
  it("limits how many extra drowned the noise draws in", () => {
    const s = new Sim(1), o = s.objectives;
    openAll(s);
    s.startTide(3);
    s.toSpawn = 0;
    Object.assign(o.state, { stage: "tune", winch: true, surge: 3 });
    for (let i = 0; i < 60 * 30; i++) { s.player.hp = 100; s.step(idleInput()); if (s.tide > 3) break; }
    expect(o.state.surge).toBe(0);
  });
  it("keeps its progress as plain data and hides fuses by seed", () => {
    const s = new Sim(8);
    expect(JSON.parse(JSON.stringify(s.objectives.state))).toEqual(s.objectives.state);
    expect(new Sim(8).objectives.state).toEqual(s.objectives.state);
    const spots = new Set(Array.from({ length: 30 }, (_, i) => new Sim(i).objectives.state.fuses.map((f) => f.spot).join()));
    expect(spots.size).toBeGreaterThan(5);
  });
});

describe("traps", () => {
  const stage = () => {
    const s = quiet();
    openAll(s);
    s.tide = 1;
    s.objectives.state.stage = "tune";
    s.player.points = 5000;
    return s;
  };
  it("need power", () => {
    const s = stage();
    s.objectives.state.stage = "power";
    Object.assign(s.player, { x: 6.6, z: 0.2 });
    run(s, STEP, { yaw: -Math.PI / 2 });
    expect(s.prompt).toBeNull();
    s.objectives.state.stage = "tune";
    run(s, STEP, { yaw: -Math.PI / 2 });
    expect(s.prompt?.cost).toBe(1000);
  });
  it("kill the drowned, hurt the player, then recharge", () => {
    const s = stage(), arch = s.traps.state[0];
    Object.assign(s.player, { x: 6.6, z: 0.2 });
    run(s, STEP, { yaw: -Math.PI / 2 });
    run(s, STEP, { yaw: -Math.PI / 2, use: true });
    expect(s.player.points).toBe(4000);
    expect(arch.t).toBeGreaterThan(0);
    const z = s.spawn("walk");
    Object.assign(z, { x: 8, z: 2, y: 0, state: "chase", speed: 0 });
    z.window.queue.length = 0;
    Object.assign(s.player, { x: 3, z: 4 });
    run(s, 1);
    expect(z.state).toBe("dead");
    Object.assign(s.player, { x: 8, z: 2 });
    run(s, 0.7);
    expect(s.player.hp).toBeLessThan(100);
    Object.assign(s.player, { x: 3, z: 4 });
    run(s, TRAP.shock.on);
    expect(arch.t).toBeLessThan(0);
    run(s, TRAP.shock.off);
    expect(arch.t).toBe(0);
  });
});

describe("boarding", () => {
  it("ends the run before anything else can happen that step", () => {
    const s = quiet(), { berth } = s.map;
    openAll(s);
    s.tide = 1;
    Object.assign(s.objectives.state, { stage: "board", sail: OBJECTIVE.boardTime });
    Object.assign(s.player, { x: berth.x, z: berth.z + 1.2 });
    const points = s.player.points;
    run(s, OBJECTIVE.boardTime + 0.1, { use: true });
    expect(s.escaped).toBe(true);
    expect(s.player.points).toBe(points);
    expect(s.events.some((e) => e.type === "objective")).toBe(false);
  });
});

describe("walls", () => {
  it("keep a fuse out of reach from the next room", () => {
    const s = quiet(), at = s.map.fuses[1][1];
    s.objectives.state.fuses[1].spot = 1;
    Object.assign(s.player, { x: at.x, z: 5.4 });
    run(s, STEP, { yaw: Math.PI });
    expect(s.prompt?.text).not.toBe("Take the fuse");
    Object.assign(s.player, { x: at.x, z: at.z + 1.2 });
    run(s, STEP);
    expect(s.prompt?.text).toBe("Take the fuse");
  });
});

describe("wading zombies", () => {
  it("can be shot in the legs from the jetty", () => {
    const s = quiet(), w = s.barriers.find((b) => b.def.zone === "jetty" && b.def.nz < 0)!;
    openAll(s);
    s.tide = 1;
    const z = s.spawn("walk");
    Object.assign(z, { x: w.def.x, z: w.def.z - 4, y: w.def.out, state: "approach", speed: 0 });
    Object.assign(s.player, { x: w.def.x, z: w.def.z + 0.6 });
    const aim = { pitch: Math.atan2(-0.35 - 1.62, 4.6), ads: true };
    run(s, 0.5, aim);
    run(s, STEP, { ...aim, fire: true });
    expect(z.hp).toBeLessThan(z.maxHp);
  });

  it("are covered by the side of the jetty", () => {
    const hurt = (x: number) => {
      const s = quiet();
      openAll(s);
      s.tide = 1;
      const z = s.spawn("walk");
      Object.assign(z, { x, z: -26, y: -0.9, state: "approach", speed: 0 });
      Object.assign(s.player, { x: 20, z: -21.6 });
      const d = Math.hypot(x - 20, 4.4);
      const aim = { yaw: Math.atan2(20 - x, 4.4), pitch: Math.atan2(-0.4 - 1.62, d), ads: true };
      run(s, 0.5, aim);
      run(s, STEP, { ...aim, fire: true });
      return z.hp < z.maxHp;
    };
    expect(hurt(23)).toBe(true);
    expect(hurt(25)).toBe(false);
  });
});

describe("drops", () => {
  it("only land where the player can walk", () => {
    const s = quiet();
    s.tide = 1;
    const fell = (x: number, z: number) => {
      s["dropChance"] = 1;
      s["dropsThisTide"] = 0;
      s.drops.length = 0;
      s["maybeDrop"](Object.assign(s.spawn(), { x, z }));
      return s.drops.length;
    };
    expect(fell(24, -1)).toBe(0);
    openAll(s);
    expect(fell(24, -1)).toBe(1);
  });
});
