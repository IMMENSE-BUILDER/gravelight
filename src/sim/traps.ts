import { TRAP } from "./balance";
import { within, type GameMap, type TrapDef } from "./map";
import type { Task } from "./objectives";

/** Above zero the trap is running; below zero it is recharging. Plain numbers, so it can be saved. */
export interface TrapState { id: string; t: number; pulse: number }

interface World {
  readonly map: GameMap;
  readonly player: { x: number; z: number };
  readonly zombies: readonly { x: number; z: number; state: string; stagger: number }[];
  trapHit(index: number, damage: number): void;
  trapPlayer(damage: number, x: number, z: number): void;
  trapSwitched(id: string, on: boolean): void;
}

export class Traps {
  state: TrapState[];
  constructor(private readonly world: World) {
    this.state = world.map.traps.map((t) => ({ id: t.id, t: 0, pulse: 0 }));
  }

  tasks(): Task[] {
    return this.world.map.traps.flatMap((d, i) => {
      const s = this.state[i];
      if (s.t !== 0) return [];
      return [{
        id: `trap-${d.id}`, x: d.panel.x, z: d.panel.z, range: 1.8, text: `Run the ${d.name}`, cost: d.cost, hold: 0,
        run: () => { s.t = TRAP[d.kind].on; s.pulse = 0; this.world.trapSwitched(d.id, true); },
      }];
    });
  }

  step(dt: number): void {
    const w = this.world;
    for (const [i, d] of w.map.traps.entries()) {
      const s = this.state[i], def = TRAP[d.kind];
      if (s.t < 0) s.t = Math.min(0, s.t + dt);
      if (s.t <= 0) continue;
      s.t -= dt;
      s.pulse -= dt;
      if (d.kind === "steam") for (const z of w.zombies) if (this.caught(d, z)) z.stagger = Math.max(z.stagger, 0.1);
      if (s.pulse <= 0) {
        s.pulse += def.every;
        for (let k = w.zombies.length - 1; k >= 0; k--) if (this.caught(d, w.zombies[k])) w.trapHit(k, def.damage);
        if (within(d.zone, w.player.x, w.player.z)) w.trapPlayer(def.player, (d.zone.x0 + d.zone.x1) / 2, (d.zone.z0 + d.zone.z1) / 2);
      }
      if (s.t <= 0) {
        s.t = -def.off;
        w.trapSwitched(d.id, false);
      }
    }
  }

  private caught(d: TrapDef, z: { x: number; z: number; state: string }): boolean {
    return (z.state === "chase" || z.state === "attack" || z.state === "act") && within(d.zone, z.x, z.z);
  }
}
