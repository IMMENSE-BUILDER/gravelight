import { describe, expect, it } from "vitest";
import { aimTarget } from "../src/input/assist";
import { bindable, bindKey, bindPad, defaultKeys, defaultPad, fits, readKeys, readPad } from "../src/input/bindings";
import { Sim } from "../src/sim/sim";

describe("bindings", () => {
  it("never leave one key on two actions", () => {
    const k = defaultKeys();
    expect(bindKey(k, "melee", 0, "KeyR")).toBe("reload");
    expect(k.melee).toEqual(["KeyR", "Mouse1"]);
    expect(k.reload).toEqual([]);
  });
  it("keep both keys of an action when one is entered again", () => {
    const k = defaultKeys();
    bindKey(k, "use", 0, "KeyE");
    expect(k.use).toEqual(["KeyE", "KeyF"]);
    bindKey(k, "use", 0, "KeyF");
    expect(k.use).toEqual(["KeyF", "KeyE"]);
  });
  it("keep the wheel off actions that must be held", () => {
    expect(["use", "ads", "forward"].map((b) => fits(b as "use", "Wheel"))).toEqual([false, false, false]);
    expect(fits("swap", "Wheel")).toBe(true);
  });
  it("swap controller buttons, so no action is lost", () => {
    const p = defaultPad();
    expect(bindPad(p, "fire", p.use)).toBe("use");
    expect([p.fire, p.use]).toEqual([0, 7]);
  });
  it("keep the pause keys reserved", () => {
    expect(["Escape", "F5", "MetaLeft", ""].map(bindable)).toEqual([false, false, false, false]);
    expect(readPad({ ...defaultPad(), fire: 9 })).toEqual(defaultPad());
  });
  it("read damaged storage as defaults, and keep an action the player left empty", () => {
    for (const bad of [null, 3, [], "x"]) { expect(readKeys(bad)).toEqual(defaultKeys()); expect(readPad(bad)).toEqual(defaultPad()); }
    const k = readKeys({ ...defaultKeys(), reload: [], use: [5, "KeyG"], melee: ["KeyG"] });
    expect([k.reload, k.use, k.melee]).toEqual([[], ["KeyG"], []]);
  });
});

describe("aim assist", () => {
  const scene = (x: number, z: number) => {
    const s = new Sim(1);
    s.tide = 1;
    const m = s.spawn("walk");
    Object.assign(m, { x, z, y: 0, state: "chase" });
    Object.assign(s.player, { x: -4, z: 3 });
    return s;
  };
  it("turns toward a zombie just off the aim and ignores one further away", () => {
    const s = scene(-4, -4);
    const t = aimTarget(s, 0.05, 0, false)!;
    expect(t.yaw).toBeCloseTo(-0.05);
    expect(aimTarget(s, 0.3, 0, true)).toBeNull();
  });
  it("never lifts the aim from the body to the head", () => {
    expect(aimTarget(scene(-4, -4), 0, -0.05, true)!.pitch).toBeCloseTo(0);
  });
  it("does not see through walls", () => {
    const s = scene(11, 0);
    Object.assign(s.player, { x: 6, z: 0 });
    expect(aimTarget(s, -Math.PI / 2, 0, true)).toBeNull();
  });
});
