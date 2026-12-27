import { idleInput, type Sim, type SimInput } from "../sim/sim";

import { aimTarget } from "./assist";
import { ACTIONS, defaultKeys, defaultPad, keyName, PAD_NAMES, PAD_PAUSE, type Action, type KeyBind, type Keys, type Pad } from "./bindings";

const PULSE: readonly Action[] = ["fire", "reload", "use", "melee", "throw", "swap"];
const TOUCH: [Action, string][] = [["fire", "Fire"], ["ads", "Aim"], ["reload", "Reload"], ["use", "Use"], ["melee", "Strike"], ["throw", "Throw"], ["swap", "Swap"]];

export type Device = "keys" | "pad" | "touch";
export type NavEvent = "up" | "down" | "left" | "right" | "ok" | "back" | "prev" | "next" | "start";
const NAV: [number, NavEvent][] = [[0, "ok"], [1, "back"], [4, "prev"], [5, "next"], [9, "start"], [12, "up"], [13, "down"], [14, "left"], [15, "right"]];

/** Merges mouse and keyboard, gamepad and touch into one simulation input. */
export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 1;
  padSensitivity = 1;
  invertY = false;
  southpaw = false;
  keys: Keys = defaultKeys();
  padMap: Pad = defaultPad();
  aimToggle = false;
  sprintToggle = false;
  /** Strength of aim assist for controller and touch, 0 to 1. */
  assist = 0.6;
  /** Takes the next controller button instead of the game or menu. */
  capturePad: ((button: number) => void) | null = null;
  device: Device = "keys";
  readonly touch = matchMedia("(pointer: coarse)").matches || new URLSearchParams(location.search).has("touch");
  onPause: () => void = () => {};
  active = false;
  private readonly down = new Set<string>();
  private readonly held = new Set<Action>();
  private readonly pulse = new Set<Action>();
  private readonly padHeld = new Set<Action>();
  private slot = -1;
  private stick = { x: 0, y: 0 };
  private pad = { x: 0, y: 0 };
  private readonly padDown = new Set<number>();
  private navHeld: NavEvent | "" = "";
  private navIn = 0;
  private aimLatch = false;
  private sprintLatch = false;
  private near = 0;
  private dropFingers = () => {};
  private readonly ui = document.createElement("div");

  constructor(private readonly target: HTMLElement) {
    addEventListener("keydown", (e) => {
      if (!this.active) return;
      if (e.code === "Escape") { if (!document.pointerLockElement) this.onPause(); return; }
      if (e.code === "Tab" || e.code === "Space") e.preventDefault();
      if (e.repeat) return;
      this.device = "keys";
      if (e.altKey || e.ctrlKey) e.preventDefault();
      this.code(e.code);
    });
    addEventListener("keyup", (e) => {
      this.up(e.code);
    });
    addEventListener("mousedown", (e) => {
      if (!this.active || this.touch) return;
      this.device = "keys";
      if (!document.pointerLockElement) { this.lock(); return; }
      if (e.button) e.preventDefault();
      this.code(`Mouse${e.button}`);
    });
    addEventListener("mouseup", (e) => this.up(`Mouse${e.button}`));
    addEventListener("mousemove", (e) => {
      if (!this.active || !document.pointerLockElement) return;
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      if (e.movementX || e.movementY) this.device = "keys";
      this.look(e.movementX * 0.0021, e.movementY * 0.0021);
    });
    addEventListener("wheel", () => { if (this.active) { this.code("Wheel"); this.up("Wheel"); } }, { passive: true });
    addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("blur", () => this.release());
    document.addEventListener("pointerlockchange", () => { if (!document.pointerLockElement && this.active && !this.touch) this.onPause(); });
    addEventListener("gamepaddisconnected", () => { if (this.active && this.device === "pad") this.onPause(); });
    if (this.touch) { this.device = "touch"; this.buildTouch(); addEventListener("resize", () => this.release()); }
  }

  private code(c: string): void {
    this.down.add(c);
    const b = this.bound(c);
    if (b === "gun1") this.slot = 0;
    else if (b === "gun2") this.slot = 1;
    else if (b && b !== "forward" && b !== "back" && b !== "left" && b !== "right") this.press(b);
  }
  private up(c: string): void {
    this.down.delete(c);
    const b = this.bound(c);
    if (b && !this.keys[b].some((k) => this.down.has(k))) this.held.delete(b as Action);
  }
  private bound(c: string): KeyBind | undefined { return (Object.keys(this.keys) as KeyBind[]).find((k) => this.keys[k].includes(c)); }

  /** What to press for an action on the device in use. */
  label(b: KeyBind): string {
    if (this.device === "keys") return this.keys[b][0] ? keyName(this.keys[b][0]) : "unbound key";
    if (this.device === "pad") return b in this.padMap ? PAD_NAMES[this.padMap[b as Action]] : "Left stick";
    return TOUCH.find(([a]) => a === b)?.[1] ?? "Left side";
  }
  get locked(): boolean { return !!document.pointerLockElement; }

  lock(): void {
    if (this.touch || document.pointerLockElement) return;
    const r = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
    r?.catch(() => {});
  }

  setActive(on: boolean): void {
    this.active = on;
    this.near = 0;
    this.ui.classList.toggle("on", on);
    if (!on) { this.release(); if (document.pointerLockElement) document.exitPointerLock(); }
  }

  private press(a: Action): void {
    if (a === "ads" && this.aimToggle) { this.aimLatch = !this.aimLatch; this.showAim(); return; }
    if (a === "sprint" && this.sprintToggle) { this.sprintLatch = !this.sprintLatch; return; }
    this.held.add(a);
    if (PULSE.includes(a)) this.pulse.add(a);
  }

  private release(): void {
    this.down.clear();
    this.held.clear();
    this.pulse.clear();
    this.padHeld.clear();
    this.stick = { x: 0, y: 0 };
    this.dropFingers();
    this.aimLatch = this.sprintLatch = false;
    this.ui.querySelector(".stick")?.removeAttribute("style");
    this.ui.querySelector(".stick b")?.removeAttribute("style");
    this.ui.querySelectorAll(".down").forEach((e) => e.classList.remove("down"));
  }

  private showAim(): void { this.ui.querySelector("[data-a=ads]")?.classList.toggle("down", this.aimLatch); }

  private look(dx: number, dy: number, ads = 0): void {
    const k = (this.device === "pad" ? this.padSensitivity : this.sensitivity) * (1 - ads * 0.35) * (this.device === "keys" ? 1 : 1 - this.near * 0.5 * this.assist);
    this.yaw -= dx * k;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * k * (this.invertY ? -1 : 1)));
  }

  private buildTouch(): void {
    this.ui.id = "touch";
    const base = document.createElement("i"), knob = document.createElement("b");
    base.className = "stick";
    base.append(knob);
    this.ui.append(base);
    for (const [a, label] of TOUCH) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.a = a;
      b.textContent = label;
      b.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        b.setPointerCapture(e.pointerId);
        this.device = "touch";
        if (!(a === "ads" && this.aimToggle)) b.classList.add("down");
        this.press(a);
      });
      const up = () => { if (!(a === "ads" && this.aimToggle)) b.classList.remove("down"); this.held.delete(a); };
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      let lx = 0, ly = 0;
      b.addEventListener("pointerdown", (e) => { lx = e.clientX; ly = e.clientY; });
      b.addEventListener("pointermove", (e) => { if (a === "fire" && this.held.has("fire")) { this.look((e.clientX - lx) * 0.006, (e.clientY - ly) * 0.006); lx = e.clientX; ly = e.clientY; } });
      this.ui.append(b);
    }
    const pause = document.createElement("button");
    pause.type = "button";
    pause.dataset.a = "pause";
    pause.textContent = "Pause";
    pause.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.onPause(); });
    this.ui.append(pause);
    let moveId = -1, lookId = -1, ox = 0, oy = 0, lx = 0, ly = 0;
    // A finger lifted while the controls are hidden never reports it, so pausing forgets every finger.
    this.dropFingers = () => { moveId = lookId = -1; };
    this.ui.addEventListener("pointerdown", (e) => {
      this.device = "touch";
      this.ui.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth * 0.42 && moveId < 0) {
        moveId = e.pointerId; ox = e.clientX; oy = e.clientY;
        base.style.left = `${ox}px`; base.style.top = `${oy}px`; base.style.bottom = "auto";
      } else if (lookId < 0) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; }
    });
    this.ui.addEventListener("pointermove", (e) => {
      if (e.pointerId === moveId) {
        const dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy), k = Math.min(1, d / 52);
        this.stick = d < 6 ? { x: 0, y: 0 } : { x: (dx / d) * k, y: (-dy / d) * k };
        knob.style.transform = `translate(${(dx / Math.max(d, 1)) * k * 44}px, ${(dy / Math.max(d, 1)) * k * 44}px)`;
      } else if (e.pointerId === lookId) { this.look((e.clientX - lx) * 0.006, (e.clientY - ly) * 0.006); lx = e.clientX; ly = e.clientY; }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === moveId) { moveId = -1; this.stick = { x: 0, y: 0 }; knob.style.transform = ""; }
      if (e.pointerId === lookId) lookId = -1;
    };
    this.ui.addEventListener("pointerup", end);
    this.ui.addEventListener("pointercancel", end);
    document.body.append(this.ui);
  }

  /** Reads the gamepad once per frame and returns what it asks of the menu. */
  poll(dt: number, sim: Sim): NavEvent[] {
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === "standard");
    if (!g) { this.pad = { x: 0, y: 0 }; this.padHeld.clear(); this.padDown.clear(); if (this.device !== "pad") this.assistAim(dt, sim, false); return []; }
    const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    const [mx, my, rx, ry] = (this.southpaw ? [2, 3, 0, 1] : [0, 1, 2, 3]).map((i) => dead(g.axes[i] ?? 0));
    this.pad = { x: mx, y: -my };
    const fresh: number[] = [];
    g.buttons.forEach((b, i) => {
      if (b.value <= 0.35 && !b.pressed) this.padDown.delete(i);
      else if (!this.padDown.has(i)) { this.padDown.add(i); fresh.push(i); }
    });
    if (mx || my || rx || ry || fresh.length) this.device = "pad";
    if (this.capturePad && fresh.length) { this.capturePad(fresh[0]); return []; }
    if (!this.active) return this.nav(dt, fresh);
    if (rx || ry) this.look(rx * Math.abs(rx) * dt * 3.6, ry * Math.abs(ry) * dt * 2.6, sim.player.ads);
    this.assistAim(dt, sim, !!(mx || my || rx || ry));
    for (const a of ACTIONS) {
      if (fresh.includes(this.padMap[a])) {
        if (a === "ads" && this.aimToggle) { this.aimLatch = !this.aimLatch; this.showAim(); }
    // A stick press is awkward to hold down, so it always works as press once.
        else if (a === "sprint" && (this.sprintToggle || this.padMap.sprint >= 10 && this.padMap.sprint <= 11)) this.sprintLatch = !this.sprintLatch;
        else this.padHeld.add(a);
        if (PULSE.includes(a)) this.pulse.add(a);
      }
      if (!this.padDown.has(this.padMap[a])) this.padHeld.delete(a);
    }
    if (fresh.includes(PAD_PAUSE)) this.onPause();
    return [];
  }

  /** Direction repeats while held; buttons fire once. */
  private nav(dt: number, fresh: number[]): NavEvent[] {
    const { x, y } = this.pad, out: NavEvent[] = [];
    let dir: NavEvent | "" = Math.max(Math.abs(x), Math.abs(y)) < 0.5 ? "" : Math.abs(y) >= Math.abs(x) ? (y > 0 ? "up" : "down") : x > 0 ? "right" : "left";
    for (const [b, e] of NAV) if (b >= 12) { if (this.padDown.has(b)) dir = e; } else if (fresh.includes(b)) out.push(e);
    this.navIn -= dt;
    if (dir && (dir !== this.navHeld || this.navIn <= 0)) { this.navIn = dir === this.navHeld ? 0.11 : 0.38; out.push(dir); }
    this.navHeld = dir;
    return out;
  }

  /** Slows the look near a zombie and turns gently toward it. It never fires and never picks the head. */
  private assistAim(dt: number, sim: Sim, moving: boolean): void {
    this.near = 0;
    if (!this.active || this.device === "keys" || this.assist <= 0 || sim.player.dead) return;
    const aiming = sim.player.ads > 0.3, t = aimTarget(sim, this.yaw, this.pitch, aiming);
    if (!t) return;
    this.near = t.near;
    if (!aiming && !moving && !this.stick.x && !this.stick.y && !this.held.has("fire")) return;
    const k = Math.min(1, dt * (aiming ? 7 : 3.5) * this.assist * Math.min(1, t.near * 2));
    this.yaw += t.yaw * k;
    this.pitch += t.pitch * k;
  }

  /** Presses shorter than one simulation step are kept until a step consumes them. */
  read(): SimInput {
    const o = idleInput(), k = (b: KeyBind) => (this.keys[b].some((c) => this.down.has(c)) ? 1 : 0), on = (a: Action) => this.held.has(a) || this.padHeld.has(a) || this.pulse.has(a);
    o.moveX = k("right") - k("left") + this.stick.x + this.pad.x;
    o.moveY = k("forward") - k("back") + this.stick.y + this.pad.y;
    o.yaw = this.yaw;
    o.pitch = this.pitch;
    o.fire = on("fire");
    o.ads = on("ads") || this.aimLatch;
    o.reload = on("reload");
    o.use = on("use");
    o.melee = on("melee");
    o.throw = on("throw");
    o.swap = on("swap");
    if (o.moveY <= 0.3) this.sprintLatch = false;
    o.sprint = on("sprint") || this.sprintLatch || this.stick.y > 0.93;
    o.slot = this.slot;
    this.slot = -1;
    this.pulse.clear();
    return o;
  }
}
