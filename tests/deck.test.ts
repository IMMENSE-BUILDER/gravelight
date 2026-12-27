import { describe, expect, it } from "vitest";
import { ANGLE, FOES, STEP, TRAP, type FoeKind } from "../src/sim/balance";
import { clearLine, pushOut } from "../src/sim/collide";
import { DECK_H, groundAt } from "../src/sim/map";
import { idleInput, Sim, type SimInput } from "../src/sim/sim";

const run = (s: Sim, seconds: number, input: Partial<SimInput> = {}) => {
  for (let t = 0; t < seconds; t += STEP) s.step({ ...idleInput(), ...input });
};
const upTop = () => {
  const s = new Sim(3);
  for (const d of s.map.doors) s.openDoor(d.id);
  s.rest = 1e9;
  Object.assign(s.player, { x: 24, z: 9, y: DECK_H });
  return s;
};
const place = (s: Sim, kind: FoeKind, x: number, z: number) => {
  const f = s.spawn("walk", kind);
  s["leaveWindow"](f);
  Object.assign(f, { x, z, y: groundAt(s.map, x, z), state: "chase", t: 0, cool: 0, yaw: 0 });
  return f;
};

describe("fighting on the Signal Deck", () => {
  it("bursts flares and burns flasks at deck height", () => {
    const s = upTop();
    s.give("petrel");
    run(s, 1, { pitch: -0.5, yaw: Math.PI });
    s.events.length = 0;
    run(s, 1.2, { pitch: -0.5, yaw: Math.PI, fire: true });
    const blast = s.events.find((e) => e.type === "blast");
    expect(blast && blast.type === "blast" ? blast.y : 0).toBeGreaterThan(DECK_H - 0.05);
    s.hazards.ignite(24, DECK_H, 9, 2, 100);
    const z = place(s, "crew", 24, 10);
    run(s, 0.3);
    expect(z.hp).toBeLessThan(z.maxHp);
  });
  it("lets an Angler hit a player standing up there", () => {
    const s = upTop();
    place(s, "angler", 24, 15);
    run(s, ANGLE.wind + 1.5);
    expect(s.player.hp).toBeLessThan(100);
  });
  it("keeps a leaping Scuttler above the planks", () => {
    const s = upTop(), z = place(s, "scuttler", 24, 12.4);
    let top = 0;
    for (let i = 0; i < 120; i++) {
      s.step(idleInput());
      expect(z.y).toBeGreaterThan(DECK_H - 0.01);
      top = Math.max(top, z.y);
    }
    expect(top).toBeGreaterThan(DECK_H + 0.4);
  });
  it("raises the Harbourmaster on whatever floor he picks", () => {
    const s = upTop();
    s.tide = 6;
    s.nav.setTarget(s.player.x, s.player.z);
    const b = s.raiseBoss();
    expect(b.y).toBe(groundAt(s.map, b.x, b.z));
  });
});

describe("the combined station", () => {
  it("leaves room to stand in front of everything for sale", () => {
    const s = upTop();
    for (const t of s.map.stations) {
      const x = t.x + t.nx * 0.95, z = t.z + t.nz * 0.95, q = { x, z };
      pushOut(q, 0.32, s.map.solids);
      const name = JSON.stringify(t);
      expect(Math.hypot(q.x - x, q.z - z), name).toBeLessThan(0.05);
      expect(s.nav.distance(x, z), name).toBeLessThan(Infinity);
      if (t.type !== "bench" && t.type !== "perk") expect(clearLine(x, 1.2, z, t.x + t.nx * 0.02, 1.2, t.z + t.nz * 0.02, s.map.solids), name).toBe(true);
    }
  });
  it("does not let one trap run finish the Harbourmaster", () => {
    const s = upTop();
    s.tide = 6;
    s.objectives.state.stage = "call";
    const b = place(s, "crew", 8, 2);
    Object.assign(b, { kind: "boss", hp: 1e4, maxHp: 1e4, speed: FOES.boss.speed[0], stun: 99 });
    s.traps.tasks().find((t) => t.id === "trap-arch")!.run();
    run(s, TRAP.shock.on);
    expect(b.hp).toBeLessThan(1e4);
    expect(b.hp).toBeGreaterThan(5e3);
  });
});
