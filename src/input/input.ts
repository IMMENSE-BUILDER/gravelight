import { idleInput, type Sim, type SimInput } from "../sim/sim";

export type Action = "fire" | "ads" | "reload" | "use" | "melee" | "throw" | "swap" | "sprint";
const KEYS: Record<string, Action> = { KeyR: "reload", KeyE: "use", KeyF: "use", KeyV: "melee", KeyG: "throw", KeyQ: "swap", ShiftLeft: "sprint", ShiftRight: "sprint" };
const MOUSE: Record<number, Action> = { 0: "fire", 2: "ads", 1: "melee" };
const PAD: [number, Action][] = [[7, "fire"], [6, "ads"], [2, "reload"], [0, "use"], [5, "melee"], [4, "throw"], [3, "swap"], [10, "sprint"]];
const PULSE: readonly Action[] = ["fire", "reload", "use", "melee", "throw", "swap"];
const TOUCH: [Action, string][] = [["fire", "Fire"], ["ads", "Aim"], ["reload", "Reload"], ["use", "Use"], ["melee", "Strike"], ["throw", "Throw"], ["swap", "Swap"]];

export type Device = "keys" | "pad" | "touch";

/** Merges mouse and keyboard, gamepad and touch into one simulation input. */
export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 1;
  invertY = false;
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
  private padStart = false;
  private aimLatch = false;
  private readonly ui = document.createElement("div");

  constructor(private readonly target: HTMLElement) {
    addEventListener("keydown", (e) => {
      if (!this.active) return;
      if (e.code === "Escape" || e.code === "KeyP") { if (!document.pointerLockElement) this.onPause(); return; }
      if (e.code === "Tab" || e.code === "Space") e.preventDefault();
      if (e.repeat) return;
      this.device = "keys";
      this.down.add(e.code);
      const a = KEYS[e.code];
      if (a) this.press(a);
      if (e.code === "Digit1") this.slot = 0;
      if (e.code === "Digit2") this.slot = 1;
    });
    addEventListener("keyup", (e) => {
      this.down.delete(e.code);
      const a = KEYS[e.code];
      if (a) this.held.delete(a);
    });
    addEventListener("mousedown", (e) => {
      if (!this.active || this.touch) return;
      this.device = "keys";
      if (!document.pointerLockElement) { this.lock(); return; }
      const a = MOUSE[e.button];
      if (a) this.press(a);
    });
    addEventListener("mouseup", (e) => { const a = MOUSE[e.button]; if (a) this.held.delete(a); });
    addEventListener("mousemove", (e) => {
      if (!this.active || !document.pointerLockElement) return;
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.look(e.movementX * 0.0021, e.movementY * 0.0021);
    });
    addEventListener("wheel", () => { if (this.active) this.pulse.add("swap"); }, { passive: true });
    addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("blur", () => this.release());
    document.addEventListener("pointerlockchange", () => { if (!document.pointerLockElement && this.active && !this.touch && this.device === "keys") this.onPause(); });
    if (this.touch) { this.device = "touch"; this.buildTouch(); }
  }

  lock(): void {
    if (this.touch || document.pointerLockElement) return;
    const r = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
    r?.catch(() => {});
  }

  setActive(on: boolean): void {
    this.active = on;
    this.ui.classList.toggle("on", on);
    if (!on) { this.release(); if (document.pointerLockElement) document.exitPointerLock(); }
  }

  private press(a: Action): void {
    this.held.add(a);
    if (PULSE.includes(a)) this.pulse.add(a);
  }

  private release(): void {
    this.down.clear();
    this.held.clear();
    this.pulse.clear();
    this.padHeld.clear();
    this.stick = { x: 0, y: 0 };
    this.aimLatch = false;
    this.ui.querySelectorAll(".down").forEach((e) => e.classList.remove("down"));
  }

  private look(dx: number, dy: number, ads = 0): void {
    const k = this.sensitivity * (1 - ads * 0.35);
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
        if (a === "ads") { this.aimLatch = !this.aimLatch; b.classList.toggle("down", this.aimLatch); return; }
        b.classList.add("down");
        this.press(a);
      });
      const up = () => { if (a !== "ads") { b.classList.remove("down"); this.held.delete(a); } };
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

  /** Reads the gamepad once per frame. Returns true when a menu button was pressed. */
  poll(dt: number, sim: Sim): boolean {
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === "standard");
    if (!g) { this.pad = { x: 0, y: 0 }; this.padHeld.clear(); return false; }
    const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    this.pad = { x: dead(g.axes[0]), y: -dead(g.axes[1]) };
    const rx = dead(g.axes[2]), ry = dead(g.axes[3]);
    if (this.active && (rx || ry)) this.look(rx * Math.abs(rx) * dt * 3.6, ry * Math.abs(ry) * dt * 2.6, sim.player.ads);
    if (this.pad.x || this.pad.y || rx || ry || g.buttons.some((b) => b.pressed)) this.device = "pad";
    for (const [i, a] of PAD) {
      const on = g.buttons[i]?.value > 0.35;
      if (on && !this.padHeld.has(a) && this.active) { this.padHeld.add(a); if (PULSE.includes(a)) this.pulse.add(a); }
      if (!on) this.padHeld.delete(a);
    }
    const start = !!g.buttons[9]?.pressed, edge = start && !this.padStart;
    this.padStart = start;
    if (edge && this.active) { this.onPause(); return false; }
    return edge;
  }

  /** Presses shorter than one simulation step are kept until a step consumes them. */
  read(): SimInput {
    const o = idleInput(), k = (c: string) => (this.down.has(c) ? 1 : 0), on = (a: Action) => this.held.has(a) || this.padHeld.has(a) || this.pulse.has(a);
    o.moveX = k("KeyD") + k("ArrowRight") - k("KeyA") - k("ArrowLeft") + this.stick.x + this.pad.x;
    o.moveY = k("KeyW") + k("ArrowUp") - k("KeyS") - k("ArrowDown") + this.stick.y + this.pad.y;
    o.yaw = this.yaw;
    o.pitch = this.pitch;
    o.fire = on("fire");
    o.ads = on("ads") || this.aimLatch;
    o.reload = on("reload");
    o.use = on("use");
    o.melee = on("melee");
    o.throw = on("throw");
    o.swap = on("swap");
    o.sprint = on("sprint") || this.stick.y > 0.93;
    o.slot = this.slot;
    this.slot = -1;
    this.pulse.clear();
    return o;
  }
}
