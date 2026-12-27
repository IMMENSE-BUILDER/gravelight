import { isObj, list } from "../sim/save";

export type Action = "fire" | "ads" | "reload" | "use" | "melee" | "throw" | "swap" | "sprint";
export type KeyBind = Action | "forward" | "back" | "left" | "right" | "gun1" | "gun2";
export type Keys = Record<KeyBind, string[]>;
export type Pad = Record<Action, number>;

export const BIND_NAMES: Record<KeyBind, string> = {
  forward: "Forward", back: "Back", left: "Left", right: "Right", sprint: "Sprint", fire: "Fire", ads: "Aim", reload: "Reload",
  use: "Use, buy, repair", melee: "Strike", throw: "Throw a fire flask", swap: "Swap gun", gun1: "First gun", gun2: "Second gun",
};
export const ACTIONS: readonly Action[] = ["fire", "ads", "reload", "use", "melee", "throw", "swap", "sprint"];
export const defaultKeys = (): Keys => ({
  forward: ["KeyW", "ArrowUp"], back: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"], fire: ["Mouse0"], ads: ["Mouse2"], reload: ["KeyR"], use: ["KeyE", "KeyF"], melee: ["KeyV", "Mouse1"], throw: ["KeyG"],
  swap: ["KeyQ", "Wheel"], gun1: ["Digit1"], gun2: ["Digit2"],
});
export const defaultPad = (): Pad => ({ fire: 7, ads: 6, reload: 2, use: 0, melee: 5, throw: 4, swap: 3, sprint: 10 });

export const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "Left stick press", "Right stick press", "D-pad up", "D-pad down", "D-pad left", "D-pad right"];
/** Always pauses, so it cannot be bound to anything else. */
export const PAD_PAUSE = 9;
const RESERVED = /^(Escape|F\d+|Meta.*|OS.*|ContextMenu|)$/;
/** The wheel cannot be held, so it only fits actions that happen once per press. */
const HELD: readonly KeyBind[] = ["forward", "back", "left", "right", "sprint", "ads", "use"];
export const fits = (bind: KeyBind, code: string): boolean => code !== "Wheel" || !HELD.includes(bind);
export const bindable = (code: string): boolean => !RESERVED.test(code);

const NAMES: Record<string, string> = {
  Mouse0: "Left click", Mouse1: "Middle click", Mouse2: "Right click", Mouse3: "Mouse back", Mouse4: "Mouse forward", Wheel: "Wheel",
  ShiftLeft: "Shift", ShiftRight: "Right Shift", ControlLeft: "Ctrl", ControlRight: "Right Ctrl", AltLeft: "Alt", AltRight: "Right Alt",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Backquote: "`", CapsLock: "Caps Lock",
};
let layout: ReadonlyMap<string, string> | null = null;
/** Shows the letters printed on the player's own keyboard where the browser allows it. */
export async function loadLayout(): Promise<void> {
  const k = (navigator as { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }).keyboard;
  layout = (await k?.getLayoutMap?.().catch(() => null)) ?? null;
}
export function keyName(code: string): string {
  const own = layout?.get(code);
  if (own && own.trim()) return own.toUpperCase();
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Gives a key to one action. Another action that used it loses it and is returned. */
export function bindKey(keys: Keys, bind: KeyBind, at: number, code: string): KeyBind | null {
  const own = keys[bind].indexOf(code);
  if (own >= 0) {
    const swapped = [...keys[bind]];
    if (at < swapped.length) [swapped[own], swapped[at]] = [swapped[at], swapped[own]];
    keys[bind] = swapped;
    return null;
  }
  let lost: KeyBind | null = null;
  for (const k of Object.keys(keys) as KeyBind[]) {
    if (!keys[k].includes(code)) continue;
    lost = k;
    keys[k] = keys[k].filter((c) => c !== code);
  }
  const l = [...keys[bind]];
  l[Math.min(at, l.length)] = code;
  keys[bind] = l;
  return lost;
}

/** Swaps buttons, so every controller action always has one. */
export function bindPad(pad: Pad, action: Action, button: number): Action | null {
  const other = ACTIONS.find((a) => a !== action && pad[a] === button) ?? null;
  if (other) pad[other] = pad[action];
  pad[action] = button;
  return other;
}

export function readKeys(v: unknown): Keys {
  const d = defaultKeys(), used = new Set<string>();
  if (!isObj(v)) return d;
  for (const k of Object.keys(d) as KeyBind[]) {
    const mine = Array.isArray(v[k]) ? list(v[k]).filter((c): c is string => typeof c === "string" && bindable(c) && fits(k, c)).slice(0, 2) : d[k];
    d[k] = mine.filter((c) => !used.has(c) && used.add(c));
  }
  return d;
}
export function readPad(v: unknown): Pad {
  const d = defaultPad();
  if (!isObj(v)) return d;
  // An action added after the player saved their buttons gets its default.
  const mine = ACTIONS.map((a) => v[a] ?? d[a]);
  const ok = mine.every((b) => Number.isInteger(b) && (b as number) >= 0 && (b as number) < PAD_NAMES.length && b !== PAD_PAUSE) && new Set(mine).size === mine.length;
  return ok ? (Object.fromEntries(ACTIONS.map((a, i) => [a, mine[i]])) as Pad) : d;
}
