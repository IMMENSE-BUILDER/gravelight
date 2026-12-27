import { describe, expect, it } from "vitest";
import {
  ANGLE, BOSS, FLASK, FOES, HONE, PIPE, SCUTTLE, STEP, SWELL, TIERS, VEST, WEAPONS, bossHealth, moodOf, supplyPrice,
  type FoeKind, type Tier, type WeaponId,
} from "../src/sim/balance";
import { begin } from "../src/sim/foes";
import { groundAt } from "../src/sim/map";
import { idleInput, Sim, type SimEvent, type SimInput } from "../src/sim/sim";
import { Veteran, planFor } from "../src/sim/veteran";

/** A quiet sim with the player in open floor facing -z, and everything that has happened in it. */
const arena = (tide = 12, seed = 1) => {
  const s = new Sim(seed), log: SimEvent[] = [];
  s.rest = 1e9;
  s.tide = tide;
  Object.assign(s.player, { x: -3.5, z: 4 });
  const run = (seconds: number, input: Partial<SimInput> = {}) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      s.step({ ...idleInput(), ...input });
      log.push(...s.events.splice(0));
    }
  };
  const foe = (kind: FoeKind, ahead: number, side = 0) => {
    const m = s.spawn("walk", kind === "boss" ? "crew" : kind);
    m.window.queue.splice(m.window.queue.indexOf(m), 1);
    if (kind === "boss") Object.assign(m, { kind, hp: bossHealth(tide), maxHp: bossHealth(tide), speed: 2.5, patience: 2 });
    return Object.assign(m, { x: s.player.x + side, z: s.player.z - ahead, y: 0, yaw: 0, state: "chase" as const, t: 0, cool: 0 });
  };
  const arm = (id: WeaponId, tier: Tier = 0) => {
    s.give(id);
    s.held.tier = tier;
    run(0.5);
  };
  /** Aims at a foe and pulls the trigger once. */
  const shoot = (m: { x: number; z: number }, height: number) => {
    const dx = m.x - s.player.x, dz = m.z - s.player.z;
    s.player.ads = 1;
    s.player.recoil = 0;
    run(STEP, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(height - 1.62, Math.hypot(dx, dz)), ads: true, fire: true });
  };
  const seen = (type: SimEvent["type"]) => log.filter((e) => e.type === type).length;
  const warned = (move: string) => log.some((e) => e.type === "warn" && e.move === move);
  return { s, log, run, foe, arm, shoot, seen, warned };
};

describe("workbench tiers", () => {
  it("sells three upgrades, each dearer and stronger, then hones at a rising price", () => {
    const { s, run } = arena(), bench = s.map.stations.find((x) => x.type === "bench")!;
    Object.assign(s.player, { x: bench.x + bench.nx, z: bench.z + bench.nz, points: 50000 });
    const yaw = Math.atan2(bench.nx, bench.nz);
    let bank = 50000, power = 1;
    for (const tier of [1, 2, 3] as const) {
      run(STEP, { yaw, use: true });
      expect(s.held.tier).toBe(tier);
      expect(bank - s.player.points).toBe(TIERS[tier].cost);
      expect(TIERS[tier].damage).toBeGreaterThan(power);
      expect(s.held.mag).toBe(s.magSize(s.held));
      bank = s.player.points;
      power = TIERS[tier].damage;
      run(0.7, { yaw });
    }
    for (const hone of [1, 2]) {
      run(STEP, { yaw, use: true });
      expect(s.held.tier).toBe(3);
      expect(s.held.hone).toBe(hone);
      expect(bank - s.player.points).toBe(HONE.cost + HONE.rise * (hone - 1));
      bank = s.player.points;
      run(0.7, { yaw });
    }
  });
  it("raises the ammo price with the tier", () => {
    const { s } = arena(), prices = ([0, 1, 2, 3] as const).map((tier) => s.ammoCost({ ...s.held, tier }));
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
    expect(new Set(prices).size).toBe(4);
  });
});

describe("weapons", () => {
  it("are all for sale somewhere, except the one carried from the start", () => {
    const { s } = arena(), sold = s.map.stations.flatMap((x) => (x.type === "gun" ? [x.weapon] : []));
    for (const id of Object.keys(WEAPONS) as WeaponId[]) if (id !== "warden") expect(sold).toContain(id);
  });
  it("Halyard fires three rounds per pull", () => {
    const { s, run, arm } = arena();
    arm("halyard");
    run(0.4, { fire: true });
    run(1);
    expect(s.held.mag).toBe(WEAPONS.halyard.mag - 3);
  });
  it("Longwatch passes through a line of crew", () => {
    const { arm, foe, shoot } = arena(25), line = [2.5, 3.5, 4.5];
    arm("longwatch");
    const crew = line.map((d) => foe("crew", d));
    shoot(crew[0], 1.2);
    for (const m of crew) expect(m.hp).toBeLessThan(m.maxHp);
  });
  it("Petrel's shell hurts everyone near where it lands", () => {
    const { s, arm, foe, shoot, run } = arena(25);
    arm("petrel");
    const crew = [foe("crew", 5), foe("crew", 5.6, 0.8)];
    shoot(crew[0], 1.2);
    run(0.5);
    for (const m of crew) expect(m.hp).toBeLessThan(m.maxHp);
    expect(s.player.hits).toBe(1);
  });
  it("Stormglass forks to neighbours and stuns them", () => {
    const { arm, foe, shoot } = arena(25);
    arm("stormglass");
    const crew = [foe("crew", 4), foe("crew", 5, 1), foe("crew", 6, 2)];
    shoot(crew[0], 1.1);
    for (const m of crew) {
      expect(m.hp).toBeLessThan(m.maxHp);
      expect(m.stun).toBeGreaterThan(0);
    }
  });
  it("the third upgrade adds each weapon's trait", () => {
    const chill = (tier: Tier) => {
      const { arm, foe, shoot } = arena(29);
      arm("harrier", tier);
      const m = foe("crew", 3);
      shoot(m, 1.2);
      return m.chill;
    };
    expect(chill(2)).toBe(0);
    expect(chill(3)).toBeGreaterThan(1);
  });
});

describe("supplies", () => {
  it("a flask burns the ground it lands on", () => {
    const { s, run, foe } = arena();
    const m = foe("crew", 5);
    m.stun = 9;
    run(STEP, { throw: true, pitch: -0.1 });
    run(1.5);
    expect(s.player.flasks).toBe(FLASK.start - 1);
    expect(s.hazards.fires).toHaveLength(1);
    expect(m.hp).toBeLessThan(m.maxHp);
    run(FLASK.time);
    expect(s.hazards.fires).toHaveLength(0);
  });
  it("fire does not burn through a wall", () => {
    const burnt = (wall: boolean) => {
      const { s, run, foe } = arena(), m = foe("crew", 4), z = m.z - 0.6;
      m.stun = 9;
      if (wall) s.map.solids.push({ ...s.map.solids[0], x0: m.x - 2, x1: m.x + 2, z0: z - 0.05, z1: z + 0.05, y0: 0, y1: 3, shot: true, enabled: true });
      s.hazards.ignite(m.x, 0, m.z - 1.2, FLASK.radius, 100);
      run(0.5);
      return m.hp < m.maxHp;
    };
    expect(burnt(false)).toBe(true);
    expect(burnt(true)).toBe(false);
  });
  it("a vest takes damage before health", () => {
    const { s } = arena();
    s.player.vest = VEST;
    s.hurt(70, 0, 0);
    expect(s.player.hp).toBe(100);
    s.hurt(70, 0, 0);
    expect(s.player.vest).toBe(0);
    expect(s.player.hp).toBe(60);
  });
  it("cost more in later tides", () => {
    expect(supplyPrice("vest", 20)).toBeGreaterThan(supplyPrice("vest", 5));
    expect(supplyPrice("flask", 20)).toBeGreaterThan(supplyPrice("flask", 5));
  });
});

describe("special foes", () => {
  it("appear on their first tide and never before", () => {
    for (const k of ["scuttler", "swell", "hatchman", "angler", "bosun"] as const) {
      for (const tide of [FOES[k].first - 1, FOES[k].first]) {
        const { s, run } = arena(tide);
        s.startTide(tide);
        for (let i = 0; i < 300 && s.toSpawn > 0; i++) {
          run(0.5);
          s.player.hp = 100;
          for (const z of s.zombies) z.state = "dead";
        }
        expect(s.met.has(k), `${k} at tide ${tide}`).toBe(tide === FOES[k].first);
      }
    }
  });
  it("Scuttler warns, and its leap misses a player who sidesteps", () => {
    const leap = (moveX: number) => {
      const { s, run, foe, warned } = arena();
      foe("scuttler", 3);
      run(SCUTTLE.coil * 0.7);
      expect(warned("coil")).toBe(true);
      expect(s.player.hp).toBe(100);
      run(SCUTTLE.coil * 0.3 + SCUTTLE.leap, { moveX });
      return s.player.hp;
    };
    expect(leap(0)).toBeLessThan(100);
    expect(leap(1)).toBe(100);
  });
  it("Swell gives time to back away before it bursts", () => {
    const { s, run, foe, warned } = arena();
    const m = foe("swell", 2);
    run(SWELL.fuse * 0.9);
    expect(warned("fuse")).toBe(true);
    expect(s.player.hp).toBe(100);
    run(0.3);
    expect(m.state).toBe("dead");
    expect(s.player.hp).toBeLessThan(100);
  });
  it("Swell shot in a crowd takes the crowd with it", () => {
    const { s, run, foe } = arena(), near = foe("crew", 7), m = foe("swell", 6);
    s.damage(m, m.hp, false, "gun", 0, -1);
    run(SWELL.pop + 0.1);
    expect(near.state).toBe("dead");
  });
  it("Hatchman stops bullets but not strikes, shins, fire or the Longwatch", () => {
    const hit = (id: WeaponId, height: number) => {
      const { arm, foe, shoot } = arena();
      arm(id);
      const m = foe("hatchman", 4);
      shoot(m, height);
      return m.hp < m.maxHp;
    };
    expect(hit("harrier", 1.2)).toBe(false);
    expect(hit("harrier", 0.2)).toBe(true);
    expect(hit("longwatch", 1.2)).toBe(true);

    const a = arena(), m = a.foe("hatchman", 1.5);
    a.run(0.3, { melee: true });
    expect(m.move).toBe("open");
    a.arm("harrier");
    a.shoot(m, 1.2);
    expect(m.hp).toBeLessThan(m.maxHp);
  });
  it("a strike never pulls a Hatchman out of the window queue", () => {
    const { s, run, seen } = arena(), m = s.spawn("walk", "hatchman"), w = m.window.def;
    Object.assign(s.player, { x: w.x - w.nx * 0.6, z: w.z - w.nz * 0.6 });
    Object.assign(m, { x: w.x + w.nx * 1.15, z: w.z + w.nz * 1.15, yaw: Math.atan2(-w.nx, -w.nz), state: "approach", speed: 0.1 });
    m.window.boards = 0;
    run(0.3, { yaw: Math.atan2(-w.nx, -w.nz), melee: true });
    expect(seen("blocked")).toBe(1);
    expect(m.state).toBe("approach");
    for (let i = 0; i < 40 && m.window.queue.includes(m); i++) { m.speed = 2; run(0.25); }
    expect(m.window.queue).not.toContain(m);
  });
  it("Hatchman loses the hatch after enough bullets", () => {
    const { s, arm, foe, shoot, run, log } = arena(7);
    arm("harrier", 3);
    const m = foe("hatchman", 5);
    for (let i = 0; i < 40 && m.shield > 0; i++) {
      Object.assign(m, { z: s.player.z - 5, x: s.player.x, yaw: 0, state: "chase", stun: 1 });
      shoot(m, 1.2);
      run(0.1);
    }
    expect(m.shield).toBeLessThanOrEqual(0);
    expect(log.some((e) => e.type === "blocked" && e.broke)).toBe(true);
  });
  it("Angler flares its lamp before spitting, and the hit slows", () => {
    const { s, run, foe, warned, seen } = arena();
    foe("angler", 6);
    run(ANGLE.wind * 0.9);
    expect(warned("aim")).toBe(true);
    expect(seen("lob")).toBe(0);
    run(1);
    expect(s.player.hp).toBeLessThan(100);
    expect(s.player.slowed).toBeGreaterThan(0);
  });
  it("Bosun's call speeds up the crew unless a head shot stops it", () => {
    const call = (stop: boolean) => {
      const { s, run, foe, warned, seen } = arena(), crew = foe("crew", 7, 1), m = foe("bosun", 6);
      crew.stun = 9;
      run(0.5);
      expect(warned("whistle")).toBe(true);
      if (stop) s.damage(m, 1, true, "gun", 0, -1);
      run(PIPE.wind - 0.3);
      expect(seen("interrupt")).toBe(stop ? 1 : 0);
      return crew.haste > 0;
    };
    expect(call(false)).toBe(true);
    expect(call(true)).toBe(false);
  });
});

describe("boss tides", () => {
  it("return every six tides with a tougher Harbourmaster", () => {
    for (let t = 1; t <= 30; t++) expect(moodOf(t) === "boss").toBe(t % BOSS.every === 0);
    expect(bossHealth(12)).toBeGreaterThan(bossHealth(6));
    const { s } = arena();
    s.startTide(6);
    expect(s.boss).not.toBeNull();
    s.startTide(7);
    expect(s.zombies.filter((z) => z.kind === "boss")).toHaveLength(1);
  });
  it("his slam can be walked out of once the warning shows", () => {
    const slam = (moveY: number) => {
      const { s, run, foe, warned } = arena();
      s.player.z = 0;
      foe("boss", 2.5);
      run(0.25);
      expect(warned("slam")).toBe(true);
      run(BOSS.slam.wind, { moveY, yaw: Math.PI });
      return s.player.hp;
    };
    expect(slam(0)).toBeLessThan(100);
    expect(slam(1)).toBe(100);
  });
  it("a charge does not hit through a wall", () => {
    const hurt = (wall: boolean) => {
      const { s, run, foe } = arena(6), m = foe("boss", 1.15), z = s.player.z - 0.55;
      if (wall) s.map.solids.push({ ...s.map.solids[0], x0: s.player.x - 2, x1: s.player.x + 2, z0: z - 0.05, z1: z + 0.05, y0: 0, y1: 3, shot: true, enabled: true });
      begin(s, m, "rush");
      Object.assign(m, { ax: 0, az: 1 });
      run(STEP);
      return s.player.hp < 100;
    };
    expect(hurt(false)).toBe(true);
    expect(hurt(true)).toBe(false);
  });
  it("a charge into a wall leaves him dazed and open", () => {
    const { s, run, foe, warned } = arena(6), m = foe("boss", 6);
    run(BOSS.rush.wind * 0.8);
    expect(warned("wind")).toBe(true);
    Object.assign(s.player, { x: s.player.x + 2 });
    run(BOSS.rush.wind * 0.3 + BOSS.rush.time);
    if (m.move !== "dazed") begin(s, m, "dazed");
    const before = m.hp;
    s.damage(m, 100, false, "gun", 0, -1);
    expect(before - m.hp).toBeCloseTo(100 * BOSS.dazed);
  });
  it("pays a bounty and leaves two drops", () => {
    const { s, foe } = arena(), m = foe("boss", 6), bank = s.player.points;
    s.damage(m, m.hp, false, "gun", 0, -1);
    expect(s.player.points - bank).toBe(FOES.boss.kill);
    expect(s.drops).toHaveLength(2);
  });
});

it("replays identically with specials, hazards and a boss in play", () => {
  const play = () => {
    const s = new Sim(9), bot = new Veteran(s, planFor("petrel"));
    s.player.points = 20000;
    s.startTide(12);
    for (let i = 0; i < 60 * 60; i++) { s.player.hp = 100; s.step(bot.next()); s.events.length = 0; }
    return JSON.stringify([s.player, s.zombies.map((z) => [z.id, z.kind, z.x, z.z, z.hp]), s.hazards.fires]);
  };
  expect(play()).toBe(play());
});

describe("wall stations", () => {
  it("sell from their own side of the wall only", () => {
    const s = new Sim(1);
    s.rest = 1e9;
    for (const d of s.map.stations) {
      const offers = (side: number) => {
        Object.assign(s.player, { x: d.x + d.nx * side, z: d.z + d.nz * side, vx: 0, vz: 0, points: 50000 });
        s.player.y = groundAt(s.map, s.player.x, s.player.z);
        const t = s["findTarget"].call(Object.assign(s, { player: { ...s.player, yaw: Math.atan2(d.nx * side, d.nz * side) } }));
        return t?.kind === "station" && t.station === d;
      };
      expect(offers(1.2), JSON.stringify(d)).toBe(true);
      expect(offers(-1.2), JSON.stringify(d)).toBe(false);
    }
  });
});

describe("delayed kills", () => {
  it("are credited to the shell or burst that made them", () => {
    const { s, log, foe, run } = arena();
    foe("crew", 3).hp = 1;
    s.hazards.blast(s, s.player.x, 1, s.player.z - 3, 2, 50, "flare", undefined, "petrel");
    foe("crew", 3).hp = 1;
    s.hazards.burst(s, s.player.x, s.player.z - 3);
    run(STEP);
    expect(log.flatMap((e) => (e.type === "kill" ? [e.by] : []))).toEqual(["petrel", "swell"]);
  });
});
