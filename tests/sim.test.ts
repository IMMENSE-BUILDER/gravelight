import { describe, expect, it } from "vitest";
import { GAIT_SPEED, PLAYER, POINTS, STEP, WEAPONS, sprinterShare, tideCount, zombieHealth } from "../src/sim/balance";
import { Bot } from "../src/sim/bot";
import { idleInput, Sim, type SimInput } from "../src/sim/sim";

const run = (sim: Sim, seconds: number, input: Partial<SimInput> = {}) => {
  for (let i = 0; i < seconds * 60; i++) sim.step({ ...idleInput(), ...input });
};
const quiet = (seed = 1) => {
  const s = new Sim(seed);
  s.rest = 1e9;
  return s;
};
const place = (s: Sim, x: number, z: number, state: "chase" | "window" = "chase", gait: "walk" | "run" | "sprint" = "walk") => {
  s.tide ||= 1;
  const m = s.spawn(gait);
  Object.assign(m, { x, z, y: 0, state, t: 0 });
  if (state === "chase") m.window.queue.length = 0;
  return m;
};

describe("balance curves", () => {
  it("grow every tide", () => {
    for (let t = 1; t < 40; t++) {
      expect(tideCount(t + 1)).toBeGreaterThan(tideCount(t));
      expect(zombieHealth(t + 1)).toBeGreaterThan(zombieHealth(t));
    }
  });
  it("introduce sprinters at tide 8 that outrun a walking player but not a sprinting one", () => {
    expect(sprinterShare(7)).toBe(0);
    expect(sprinterShare(8)).toBeGreaterThan(0);
    expect(GAIT_SPEED.sprint[0]).toBeGreaterThan(PLAYER.walk);
    expect(GAIT_SPEED.sprint[1]).toBeLessThan(PLAYER.sprint);
  });
});

describe("movement", () => {
  it("backs up slower than it walks forward", () => {
    const dist = (moveY: number) => {
      const s = quiet();
      Object.assign(s.player, { x: -3.5, z: 0 });
      run(s, 0.6, { moveY });
      return Math.abs(s.player.z);
    };
    expect(dist(-1) / dist(1)).toBeCloseTo(PLAYER.backpedal, 1);
  });
  it("never leaves the station", () => {
    const s = quiet(3);
    for (const d of s.map.doors) s.openDoor(d.id);
    for (let i = 0; i < 60 * 60; i++) s.step({ ...idleInput(), moveY: 1, sprint: true, yaw: Math.sin(i / 97) * 9 });
    const { bounds: b } = s.map;
    expect(s.player.x).toBeGreaterThan(b.x0);
    expect(s.player.x).toBeLessThan(b.x1);
    expect(s.player.z).toBeGreaterThan(b.z0);
    expect(s.player.z).toBeLessThan(b.z1);
  });
});

describe("combat", () => {
  it("kills with head shots and pays for them", () => {
    const s = quiet();
    Object.assign(s.player, { x: -3.5, z: 4 });
    const m = place(s, -3.5, 0);
    m.speed = 0;
    m.yaw = 0;
    const before = s.player.points;
    s.step({ ...idleInput(), ads: true });
    run(s, 0.5, { ads: true });
    s.step({ ...idleInput(), ads: true, fire: true });
    expect(m.state).toBe("dead");
    expect(s.player.points - before).toBe(POINTS.head);
    expect(s.player.heads).toBe(1);
  });
  it("cannot shoot through walls", () => {
    const s = quiet();
    Object.assign(s.player, { x: 6, z: 0 });
    const m = place(s, 11, 0);
    m.speed = 0;
    s.step({ ...idleInput(), yaw: -Math.PI / 2, fire: true });
    expect(m.hp).toBe(m.maxHp);
  });
  it("a flare burst pays 400 and counts every kill", () => {
    const s = quiet();
    for (let i = 0; i < 6; i++) place(s, -6 + i, -4);
    const { points, kills } = s.player;
    s.activate("flare");
    expect(s.player.points - points).toBe(400);
    expect(s.player.kills - kills).toBe(6);
    expect(s.alive).toBe(0);
  });
  it("reloads only from reserve", () => {
    const s = quiet();
    s.held.mag = 0;
    s.held.reserve = 4;
    s.step({ ...idleInput(), reload: true });
    run(s, WEAPONS.warden.reload + 0.1);
    expect([s.held.mag, s.held.reserve]).toEqual([4, 0]);
  });
});

describe("windows", () => {
  it("hurt a player who stands against broken boards", () => {
    const s = quiet();
    const b = s.barriers[0];
    b.boards = 3;
    const m = place(s, b.def.x - 0.75, b.def.z, "window");
    m.window = b;
    b.queue.push(m);
    Object.assign(s.player, { x: -7.2, z: 0 });
    run(s, 0.8);
    expect(s.player.hp).toBeLessThan(PLAYER.health);
  });
  it("let zombies in once the boards are gone", () => {
    const s = quiet(5);
    s.tide = 1;
    const m = s.spawn("run");
    Object.assign(s.player, { x: 5, z: -4.5 });
    s.player.hp = 1e9;
    let inside = false;
    for (let i = 0; i < 60 * 25 && !inside; i++) {
      s.step(idleInput());
      inside = m.state === "chase";
    }
    expect(inside).toBe(true);
    expect(m.window.boards).toBe(0);
  });
});

describe("spending", () => {
  const use = (s: Sim) => { s.step(idleInput()); s.step({ ...idleInput(), yaw: s.player.yaw, use: true }); };
  const stand = (s: Sim, x: number, z: number, yaw: number) => { Object.assign(s.player, { x, z }); s.step({ ...idleInput(), yaw }); };

  it("limits perks to three", () => {
    const s = quiet();
    s.player.perks.push("iron", "hands", "legs");
    s.player.points = 9999;
    stand(s, -6, 3.8, Math.PI / 2);
    s.step({ ...idleInput(), yaw: Math.PI / 2, use: true });
    expect(s.player.perks).toHaveLength(3);
    expect(s.player.points).toBe(9999);
  });
  it("refuses a purchase without enough points", () => {
    const s = quiet();
    s.player.points = 100;
    stand(s, 3.2, -4.6, 0);
    use(s);
    expect(s.guns).toHaveLength(1);
    expect(s.player.points).toBe(100);
  });
  it("Second Wind gives one extra life", () => {
    const s = quiet();
    s.player.perks.push("wind");
    s.player.hp = 10;
    place(s, s.player.x, s.player.z - 1);
    run(s, 0.8);
    expect(s.player.dead).toBe(false);
    expect(s.player.hp).toBe(PLAYER.health);
    expect(s.has("wind")).toBe(false);
  });
  it("every station can be reached and used", () => {
    const s = quiet();
    for (const d of s.map.doors) s.openDoor(d.id);
    for (const st of s.map.stations) {
      const x = st.x + st.nx * 1.15, z = st.z + st.nz * 1.15;
      expect(s.nav.distance(x, z), JSON.stringify(st)).toBeLessThan(60);
      stand(s, x, z, Math.atan2(st.nx, st.nz));
      expect(s.prompt, JSON.stringify(st)).not.toBeNull();
    }
  });
});

describe("whole runs", () => {
  it("replay exactly from a seed", () => {
    const play = () => {
      const s = new Sim(42), b = new Bot(s);
      for (let i = 0; i < 60 * 90; i++) s.step(b.next());
      return [s.tide, s.player.kills, s.player.points, s.player.x, s.zombies.length];
    };
    expect(play()).toEqual(play());
  });
  it("punish endless circling by tide 12", () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = new Sim(seed), b = new Bot(s, undefined, false);
      s.startTide(12);
      let t = 0;
      while (!s.player.dead && t < 120 * 60) { s.step(b.next()); t++; }
      expect(s.player.dead, `seed ${seed}`).toBe(true);
    }
  });
  it("leave no zombie stranded", () => {
    const s = new Sim(9), b = new Bot(s);
    for (const d of s.map.doors) s.openDoor(d.id);
    s.startTide(6);
    const last = new Map<number, { x: number; z: number; t: number }>();
    for (let i = 0; i < 60 * 120; i++) {
      s.player.hp = 100;
      s.step(b.next());
      for (const z of s.zombies) {
        if (z.state !== "chase") { last.delete(z.id); continue; }
        const l = last.get(z.id);
        if (!l || Math.hypot(l.x - z.x, l.z - z.z) > 0.5 || Math.hypot(s.player.x - z.x, s.player.z - z.z) < 3) last.set(z.id, { x: z.x, z: z.z, t: i });
        else expect(i - l.t, `zombie ${z.id} at ${z.x.toFixed(1)},${z.z.toFixed(1)}`).toBeLessThan(60 * 8);
      }
    }
  });
});

describe("sprinting", () => {
  it("breaks into a shot when the trigger is pulled", () => {
    const s = new Sim(5);
    const run = { ...idleInput(), moveY: 1, sprint: true };
    for (let i = 0; i < 30; i++) s.step(run);
    expect(s.player.sprinting).toBe(true);
    const mag = s.held.mag;
    s.step({ ...run, fire: true });
    expect(s.held.mag).toBe(mag - 1);
  });
});

describe("shell reload", () => {
  it("ignores the trigger until the gun can fire again", () => {
    const s = quiet();
    s.give("breaker");
    run(s, 1);
    run(s, STEP, { fire: true });
    run(s, STEP, { reload: true });
    run(s, STEP, { fire: true });
    expect(s.action).toBe("reload");
    run(s, WEAPONS.breaker.interval);
    const mag = s.held.mag;
    run(s, STEP, { fire: true });
    expect(s.held.mag).toBe(mag - 1);
  });
});

const splitByPillar = (s: Sim) => {
  s.map.solids.push({ x0: -4.05, x1: -3.95, z0: -0.5, z1: 0.5, y0: 0, y1: 3, kind: "wall", shot: true, enabled: true });
  Object.assign(s.player, { x: -4.5, z: 0 });
  return place(s, -3.6, 0);
};

describe("cover", () => {
  it("stops a swing that has already started", () => {
    const s = quiet();
    const z = splitByPillar(s);
    z.state = "attack";
    run(s, 0.8);
    expect(s.player.hp).toBe(PLAYER.health);
  });
  it("stops a player strike", () => {
    const s = quiet();
    const z = splitByPillar(s);
    run(s, 0.3, { melee: true, yaw: -Math.PI / 2 });
    expect(z.hp).toBe(z.maxHp);
  });
});

describe("recoil", () => {
  it("lifts the aim while firing and settles afterwards", () => {
    const s = quiet();
    s.give("harrier");
    run(s, 1);
    run(s, 0.5, { fire: true });
    expect(s.player.recoil).toBeGreaterThan(0.005);
    run(s, 1);
    expect(s.player.recoil).toBeLessThan(0.0001);
  });
});
