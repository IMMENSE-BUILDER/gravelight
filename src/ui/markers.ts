import { Vector3, type PerspectiveCamera } from "three";
import { DROPS, PLAYER } from "../sim/balance";
import { clearLine } from "../sim/collide";
import { groundAt } from "../sim/map";
import type { Sim } from "../sim/sim";

export interface Mark { x: number; y: number; z: number; text: string; kind: "goal" | "drop" | "fast"; /** Stays at the screen edge when out of view. */ pin?: boolean }

/** Text labels placed over points in the world. */
export class Markers {
  private readonly pool: HTMLElement[] = [];
  private readonly v = new Vector3();
  constructor(private readonly root: HTMLElement) {}

  show(marks: readonly Mark[], cam: PerspectiveCamera): void {
    marks.forEach((m, i) => {
      const el = (this.pool[i] ??= this.root.appendChild(document.createElement("div")));
      const v = this.v.set(m.x, m.y, m.z).project(cam), behind = v.z > 1;
      let x = v.x * (behind ? -1 : 1), y = v.y * (behind ? -1 : 1);
      const off = behind || Math.abs(x) > 0.9 || Math.abs(y) > 0.8;
      if (off && m.pin) {
        if (behind) y = -0.35;
        const k = Math.min(0.9 / Math.max(Math.abs(x), 1e-3), 0.8 / Math.max(Math.abs(y), 1e-3), behind ? Infinity : 1);
        x = Math.max(-0.9, Math.min(0.9, x * k)); y *= Math.min(1, k);
      }
      el.hidden = off && !m.pin;
      if (el.hidden) return;
      const cls = `${m.kind}${off ? (x < 0 ? " left" : " right") : ""}`;
      if (el.className !== cls) el.className = cls;
      if (el.textContent !== m.text) el.textContent = m.text;
      el.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2) * innerHeight}px) translate(-50%, -100%)`;
    });
    for (let i = marks.length; i < this.pool.length; i++) this.pool[i].hidden = true;
  }
}

/** Names for things that are otherwise told apart by colour: power-ups and fast zombies. */
export function worldLabels(sim: Sim): Mark[] {
  const p = sim.player, out: Mark[] = [];
  for (const d of sim.drops) out.push({ x: d.x, y: groundAt(sim.map, d.x, d.z) + 1.35, z: d.z, text: `${DROPS[d.type]} ${Math.ceil(d.life)}s`, kind: "drop" });
  for (const z of sim.zombies)
    if (z.gait === "sprint" && z.state !== "dead" && z.state !== "rise" && Math.hypot(z.x - p.x, z.z - p.z) < 14 && clearLine(p.x, p.y + PLAYER.eye, p.z, z.x, z.y + 1.6, z.z, sim.map.solids))
      out.push({ x: z.x, y: z.y + 2.05, z: z.z, text: "Fast", kind: "fast" });
  return out;
}
