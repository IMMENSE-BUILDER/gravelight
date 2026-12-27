import { FLASK, FOES, PLAYER, SHELL, SWELL, zombieHealth } from "./balance";
import { clearLine, rayWorld } from "./collide";
import { groundAt, landing } from "./map";
import type { Cause, Sim, Zombie } from "./sim";

export type ShellKind = "flare" | "flask" | "glob";
export interface Shell {
  id: number; kind: ShellKind;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  t: number; damage: number; radius: number; burns: boolean; by?: Cause;
}
export interface Fire { id: number; x: number; y: number; z: number; r: number; t: number; dps: number }
export type BlastKind = "flare" | "swell" | "spark" | "glob" | "slam";

/** Things that hurt over space rather than along a line: shells in flight, blasts and burning ground. */
export class Hazards {
  readonly shells: Shell[] = [];
  readonly fires: Fire[] = [];
  private readonly fuses: { x: number; z: number; t: number }[] = [];
  private nextId = 1;

  launch(s: Omit<Shell, "id" | "t">): void { this.shells.push({ ...s, id: this.nextId++, t: 0 }); }
  ignite(x: number, y: number, z: number, r: number, dps: number, time: number = FLASK.time): void {
    this.fires.push({ id: this.nextId++, x, y, z, r, t: time, dps });
  }
  /** A dying Swell bursts a moment later, so one death can set off the next. */
  prime(x: number, z: number): void { this.fuses.push({ x, z, t: SWELL.pop }); }

  step(sim: Sim, dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) if (this.fly(sim, this.shells[i], dt)) this.shells.splice(i, 1);
    for (let i = this.fuses.length - 1; i >= 0; i--) {
      const f = this.fuses[i];
      if ((f.t -= dt) > 0) continue;
      this.fuses.splice(i, 1);
      this.burst(sim, f.x, f.z);
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      for (const z of sim.zombies) {
        const d = Math.hypot(z.x - f.x, z.z - f.z);
        if (z.state !== "dead" && z.state !== "rise" && Math.abs(z.y - f.y) < 0.8 && d < f.r + FOES[z.kind].r && clearLine(f.x, f.y + 1.1, f.z, z.x, z.y + 1.1, z.z, sim.map.solids))
          sim.damage(z, f.dps * dt, false, "burn", 0, 0);
      }
      if (f.t <= 0) this.fires.splice(i, 1);
    }
  }

  /** Moves a shell one step. Returns true when it is spent. */
  private fly(sim: Sim, s: Shell, dt: number): boolean {
    const p = sim.player;
    s.t += dt;
    s.vy -= (s.kind === "flare" ? SHELL.gravity : s.kind === "flask" ? FLASK.gravity : 3) * dt;
    const v = Math.hypot(s.vx, s.vy, s.vz), dx = s.vx / v, dy = s.vy / v, dz = s.vz / v, d = v * dt;
    const floor = landing(sim.map, s.x + dx * d, s.z + dz * d);
    const free = rayWorld(s.x, s.y, s.z, dx, dy, dz, d, sim.map.solids, floor);
    s.x += dx * Math.max(0, free - 0.02); s.y += dy * Math.max(0, free - 0.02); s.z += dz * Math.max(0, free - 0.02);
    let hit = free < d - 1e-6 || s.t > 6;
    if (s.kind === "glob") {
      if (!hit && Math.hypot(s.x - p.x, s.z - p.z) < 0.5 && s.y > p.y && s.y < p.y + 1.95) {
        hit = true;
        sim.hurt(s.damage, s.x - s.vx, s.z - s.vz);
        sim.slow();
      }
      if (hit) sim.emit({ type: "blast", kind: "glob", x: s.x, y: s.y, z: s.z, r: 0.8 });
      return hit;
    }
    if (!hit)
      for (const z of sim.zombies) {
        if (z.state === "dead" || z.state === "rise") continue;
        const top = FOES[z.kind].shape[0] + 0.25;
        if (Math.hypot(z.x - s.x, z.z - s.z) < FOES[z.kind].shape[4] + 0.14 && s.y > z.y && s.y < z.y + top) { hit = true; break; }
      }
    if (!hit) return false;
    if (s.kind === "flask") {
      this.ignite(s.x, floor, s.z, FLASK.radius, zombieHealth(sim.tide || 1) * FLASK.share);
      sim.emit({ type: "blast", kind: "spark", x: s.x, y: floor + 0.2, z: s.z, r: FLASK.radius });
      sim.emit({ type: "shatter", x: s.x, z: s.z });
      return true;
    }
    if (this.blast(sim, s.x, s.y, s.z, s.radius, s.damage, "flare", undefined, s.by) > 0) p.hits++;
    if (s.burns) this.ignite(s.x, floor, s.z, 2.1, s.damage * 0.22, 4);
    const d2 = Math.hypot(s.x - p.x, s.z - p.z);
    if (d2 < s.radius * 0.8) sim.hurt(SHELL.selfDamage * (1 - d2 / s.radius), s.x, s.z);
    return true;
  }

  /** Hurts every foe in range with a clear line, losing 60% at the edge. Returns how many it hit. */
  blast(sim: Sim, x: number, y: number, z: number, r: number, damage: number, kind: BlastKind, skip?: Zombie, by?: Cause): number {
    let hit = 0;
    sim.emit({ type: "blast", kind, x, y, z, r });
    const g = groundAt(sim.map, x, z), h = Math.max(g + 0.5, Math.min(g + 1.8, y));
    for (const m of [...sim.zombies]) {
      if (m === skip || m.state === "dead" || m.state === "rise") continue;
      const dx = m.x - x, dz = m.z - z, d = Math.max(0, Math.hypot(dx, dz) - FOES[m.kind].r);
      if (d > r || (d > 0.7 && !clearLine(x, h, z, m.x, m.y + 1, m.z, sim.map.solids))) continue;
      const l = Math.max(0.1, Math.hypot(dx, dz)), push = 5 * (1 - d / r);
      if (!FOES[m.kind].steady) { m.kx += (dx / l) * push; m.kz += (dz / l) * push; }
      sim.damage(m, damage * (1 - (0.6 * d) / r), false, "blast", dx / l, dz / l, by);
      hit++;
    }
    return hit;
  }

  burst(sim: Sim, x: number, z: number): void {
    const p = sim.player, y = groundAt(sim.map, x, z) + 1.1;
    this.blast(sim, x, y, z, SWELL.radius, zombieHealth(sim.tide || 1) * 1.6, "swell", undefined, "swell");
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < SWELL.radius && clearLine(x, y, z, p.x, p.y + PLAYER.eye, p.z, sim.map.solids)) sim.hurt(FOES.swell.damage * (1 - (0.7 * d) / SWELL.radius), x, z);
  }
}
