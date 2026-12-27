import { FOES, PLAYER } from "../sim/balance";
import { clearLine } from "../sim/collide";
import type { Sim } from "../sim/sim";

export interface Assist { yaw: number; pitch: number; /** 1 on the target, 0 at the edge of the cone. */ near: number }
const RANGE = 24, wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** Turn needed to put the aim on the closest visible zombie inside a narrow cone, or null. */
export function aimTarget(sim: Sim, yaw: number, pitch: number, aiming: boolean): Assist | null {
  const p = sim.player, eye = p.y + PLAYER.eye, cone = aiming ? 0.13 : 0.09;
  let best: Assist | null = null;
  for (const z of sim.zombies) {
    if (z.state === "dead" || z.state === "rise") continue;
    const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz);
    if (d > RANGE || d < 0.6) continue;
    const dy = wrap(Math.atan2(-dx, -dz) - yaw);
    // Any height from waist to head counts as on target, so the player still has to choose the head.
    const [head, , , top] = FOES[z.kind].shape;
    const lo = Math.atan2(z.y + top * 0.6 - eye, d), hi = Math.atan2(z.y + head + 0.04 - eye, d);
    const dp = Math.max(lo, Math.min(hi, pitch)) - pitch;
    const near = 1 - Math.hypot(dy, dp) / cone;
    if (near <= 0 || (best && near <= best.near) || !clearLine(p.x, eye, p.z, z.x, z.y + top * 0.88, z.z, sim.map.solids)) continue;
    best = { yaw: dy, pitch: dp, near };
  }
  return best;
}
