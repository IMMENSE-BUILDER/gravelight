import { clearLine } from "./collide";
import { idleInput, type Sim, type SimInput, type Zombie } from "./sim";

export interface BotSkill { aimError: number; turnRate: number; headBias: number }
export const AVERAGE: BotSkill = { aimError: 0.03, turnRate: 6, headBias: 0.35 };

/** Scripted player for balance runs: circles the generator, shoots what it can see, and buys when it can. */
export class Bot {
  private yaw = 0;
  private wp = 0;
  private tick = 0;
  private readonly route = [[-3.6, 2.6], [-3.6, -3.2], [3.8, -3.2], [3.8, 2.6]] as const;
  constructor(private readonly sim: Sim, private readonly skill: BotSkill = AVERAGE, private readonly shoots = true) {}

  next(): SimInput {
    const { sim } = this, p = sim.player, out = idleInput();
    this.tick++;
    const [tx, tz] = this.route[this.wp];
    if (Math.hypot(tx - p.x, tz - p.z) < 0.7) this.wp = (this.wp + 1) % this.route.length;
    let target: Zombie | null = null, bd = 14;
    if (this.shoots)
      for (const z of sim.zombies) {
        if (z.state === "dead" || z.state === "rise" || z.state === "approach") continue;
        const d = Math.hypot(z.x - p.x, z.z - p.z);
        if (d < bd && clearLine(p.x, p.y + 1.62, p.z, z.x, z.y + 1.3, z.z, sim.map.solids)) { bd = d; target = z; }
      }
    const want = target ? Math.atan2(-(target.x - p.x), -(target.z - p.z)) : Math.atan2(-(tx - p.x), -(tz - p.z));
    let turn = want - this.yaw;
    turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    this.yaw += turn * Math.min(1, this.skill.turnRate / 60);
    out.yaw = this.yaw;
    if (target) {
      const wobble = Math.sin(this.tick * 0.21) * this.skill.aimError;
      out.yaw += wobble;
      out.pitch = Math.atan2((this.skill.headBias > (target.id % 10) / 10 ? 1.62 : 1.2) + target.y - p.y - 1.62, bd);
      out.fire = Math.abs(turn) < 0.12 && (sim.held.def.auto || this.tick % 11 < 4);
      out.melee = bd < 1.4 && this.tick % 40 < 2;
    }
    const near = target !== null && bd < 5;
    if (!this.shoots || near) {
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1;
      out.moveX = (dx * Math.cos(out.yaw) - dz * Math.sin(out.yaw)) / d;
      out.moveY = -(dx * Math.sin(out.yaw) + dz * Math.cos(out.yaw)) / d;
    }
    out.reload = !target && this.tick % 60 === 0;
    return out;
  }
}
