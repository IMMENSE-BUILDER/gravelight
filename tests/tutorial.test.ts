import { describe, expect, it } from "vitest";
import { defaultKeys, keyName, type KeyBind } from "../src/input/bindings";
import { Tutorial } from "../src/progress/tutorial";
import { STEP } from "../src/sim/balance";
import { idleInput } from "../src/sim/sim";

const say = (b: KeyBind) => keyName(defaultKeys()[b][0]);

/** Does what each step asks for, walking with the navigation grid like a player who follows the marker. */
function follow(t: Tutorial, seconds: number): number {
  const s = t.sim;
  let yaw = 0, n = 0;
  for (; n < seconds * 60 && !t.finished; n++) {
    const o = idleInput(), p = s.player, spot = t.spot, title = t.step.title, tap = n % 24 === 0;
    const z = s.zombies.filter((m) => m.state !== "dead" && m.state !== "rise").sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    const face = (x: number, zz: number) => { yaw = Math.atan2(-(x - p.x), -(zz - p.z)); };
    if (title === "Look around") yaw += 0.03;
    else if (title === "Sprint") { o.sprint = true; o.moveY = 1; yaw += 0.02; }
    else if (z && title !== "Reload") {
      face(z.x, z.z);
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      o.pitch = Math.atan2(z.y + 1.62 - 1.62, d);
      if (title === "Strike up close") o.melee = d < 1.5 && tap;
      else { o.ads = true; o.fire = tap; }
      o.reload = s.held.mag === 0;
    } else if (spot) {
      face(spot.x, spot.z);
      if (Math.hypot(spot.x - p.x, spot.z - p.z) > 1.3) o.moveY = 1;
      o.use = title === "Put the boards back" || tap;
    }
    if (title === "Reload") o.reload = tap;
    if (title === "Swap guns") o.swap = tap;
    o.yaw = yaw;
    s.step(o);
    t.update(STEP, s.events);
    s.events.length = 0;
  }
  return n / 60;
}

describe("tutorial", () => {
  it("can be finished in two minutes by doing what it says", () => {
    const t = new Tutorial();
    const took = follow(t, 180);
    expect(t.finished, `stopped at ${t.step.title}`).toBe(true);
    expect(took).toBeLessThan(120);
    expect(t.sim.player.dead).toBe(false);
  });
  it("waits forever for a player who does nothing", () => {
    const t = new Tutorial();
    for (let i = 0; i < 60 * 300; i++) { t.sim.step(idleInput()); t.update(STEP, t.sim.events); t.sim.events.length = 0; }
    expect(t.index).toBe(0);
    expect(t.sim.player.dead).toBe(false);
  });
  it("names real controls in every step on every device", () => {
    const t = new Tutorial();
    for (; t.index < t.count - 1; t.index++)
      for (const d of ["keys", "pad", "touch"] as const) expect(t.step.text(say, d)).not.toMatch(/undefined|\{|\}/);
  });
});
