import type { NavEvent } from "../input/input";

const FOCUSABLE = "button:not([disabled]), input:not([disabled])";
const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null);

/** Moves focus to the nearest control in a direction. Sliders use left and right to change value. */
export function moveFocus(root: HTMLElement, dir: NavEvent & ("up" | "down" | "left" | "right")): void {
  const all = items(root), cur = document.activeElement as HTMLElement | null;
  if (!cur || !all.includes(cur)) { (root.querySelector<HTMLElement>(".main") ?? all[0])?.focus(); return; }
  if (cur instanceof HTMLInputElement && cur.type === "range" && (dir === "left" || dir === "right")) {
    if (dir === "right") cur.stepUp(); else cur.stepDown();
    cur.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  const side = dir === "left" || dir === "right", sign = dir === "down" || dir === "right" ? 1 : -1;
  const a = cur.getBoundingClientRect();
  let best: HTMLElement | null = null, score = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const ahead = side ? (sign > 0 ? b.left - a.right : a.left - b.right) : sign > 0 ? b.top - a.bottom : a.top - b.bottom;
    if (ahead < -4) continue;
    const gap = side ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    if (side && gap > 4) continue;
    const edge = side ? 0 : Math.abs(b.left - a.left) * 0.05;
    const s = Math.max(0, ahead) + gap * (side ? 2 : 0.3) + edge;
    if (s < score) { score = s; best = e; }
  }
  best?.focus();
  best?.scrollIntoView({ block: "nearest" });
}
