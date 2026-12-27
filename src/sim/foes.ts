import {
  ANGLE, BOSS, FOES, HATCH, MOODS, PIPE, SCUTTLE, SWELL, moodOf, zombieHealth, type FoeKind,
} from "./balance";
import { clearLine, pushOut } from "./collide";
import type { Sim, Zombie } from "./sim";

/** What a special foe is doing while its state is "act". */
export type Move = "none" | "coil" | "leap" | "rest" | "fuse" | "bash" | "open" | "aim" | "whistle" | "slam" | "wind" | "rush" | "dazed" | "hurl" | "call";

const TELLS: readonly Move[] = ["coil", "fuse", "bash", "aim", "whistle", "slam", "wind", "hurl", "call"];

export function begin(sim: Sim, z: Zombie, move: Move): void {
  z.state = "act";
  z.move = move;
  z.t = 0;
  z.swiped = false;
  if (TELLS.includes(move)) sim.emit({ type: "warn", zombie: z, move });
}

function end(z: Zombie, wait: number): void {
  z.state = "chase";
  z.move = "none";
  z.t = 0;
  z.cool = wait;
}

/** Chooses which foe rises next. A kind's first tide always brings one. */
export function rollKind(sim: Sim): FoeKind {
  const tide = sim.tide, up = (k: FoeKind) => sim.zombies.reduce((n, z) => n + (z.kind === k && z.state !== "dead" ? 1 : 0), 0);
  if (moodOf(tide) === "swarm" && sim.rng.next() < 0.6) return up("scuttler") < 8 ? "scuttler" : "crew";
  for (const k of Object.keys(FOES) as FoeKind[]) {
    const f = FOES[k];
    if (f.share === 0 || tide < f.first || up(k) >= f.limit) continue;
    if (tide === f.first && !sim.met.has(k) && sim.spawned >= 3) return k;
    if (sim.rng.next() < f.share * Math.min(1.35, 1 + (tide - f.first) * 0.04)) return k;
  }
  return "crew";
}

/** Seconds until the next arrival: quick within a batch, then a pause for breath. */
export function nextArrival(sim: Sim, base: number): number {
  const m = MOODS[moodOf(sim.tide)];
  return base * m.pace + (sim.spawned % m.batch === 0 ? m.lull : 0);
}

const sight = (sim: Sim, z: Zombie, h = 1.3) => clearLine(z.x, z.y + h, z.z, sim.player.x, sim.player.y + h, sim.player.z, sim.map.solids);

/** True when shots from this direction meet the hatch instead of the foe. */
export function guarded(z: Zombie, dx: number, dz: number): boolean {
  if (z.kind !== "hatchman" || z.shield <= 0 || z.move === "open" || z.state === "vault" || z.state === "window") return false;
  if (z.move === "bash" && z.t > HATCH.wind * 0.35) return false;
  const l = Math.hypot(dx, dz) || 1;
  return -(dx * Math.sin(z.yaw) + dz * Math.cos(z.yaw)) / l > HATCH.arc;
}

/** Runs a special foe for one step. Returns false to let it chase like the rest of the crew. */
export function think(sim: Sim, z: Zombie, dt: number): boolean {
  const p = sim.player, dx = p.x - z.x, dz = p.z - z.z, d = Math.hypot(dx, dz) || 1e-4;
  if (p.dead && z.state !== "act") return false;
  switch (z.kind) {
    case "scuttler": return scuttler(sim, z, dt, dx, dz, d);
    case "swell":
      if (z.state === "act") {
        if (z.t >= SWELL.fuse) {
          sim.drop(z);
          sim.hazards.burst(sim, z.x, z.z);
        }
        return true;
      }
      if (d < SWELL.near && sight(sim, z)) { begin(sim, z, "fuse"); return true; }
      return false;
    case "hatchman": return hatchman(sim, z, dt, dx, dz, d);
    case "angler":
      if (z.state === "act") {
        sim.turn(z, dx, dz, dt, 7);
        if (!z.swiped && z.t >= ANGLE.wind) { z.swiped = true; lob(sim, z, dx, dz, d, 0); }
        if (z.t >= ANGLE.wind + 0.4) end(z, ANGLE.rest);
        return true;
      }
      if (z.patience <= 0 || d < 2.4 || d > ANGLE.far || !sight(sim, z)) return false;
      if (z.cool <= 0) { z.patience--; begin(sim, z, "aim"); return true; }
      sim.turn(z, dx, dz, dt, 7);
      if (d < ANGLE.near) step(sim, z, -dx / d, -dz / d, z.speed * 0.7, dt);
      return true;
    case "bosun":
      if (z.state === "act") {
        sim.turn(z, dx, dz, dt, 4);
        if (z.t >= PIPE.wind) {
          rally(sim, z);
          end(z, PIPE.rest);
        }
        return true;
      }
      if (z.patience <= 0 || d > PIPE.far) return false;
      if (z.cool <= 0 && sight(sim, z)) { z.patience--; begin(sim, z, "whistle"); return true; }
      if (d > 7 || !sight(sim, z)) return false;
      sim.turn(z, dx, dz, dt, 6);
      if (d < PIPE.near) step(sim, z, -dx / d, -dz / d, z.speed, dt);
      return true;
    case "boss": return boss(sim, z, dt, dx, dz, d);
  }
  return false;
}

function step(sim: Sim, z: Zombie, x: number, zz: number, speed: number, dt: number): number {
  const ox = z.x, oz = z.z;
  z.x += x * speed * dt;
  z.z += zz * speed * dt;
  pushOut(z, FOES[z.kind].r, sim.map.solids);
  return Math.hypot(z.x - ox, z.z - oz);
}

function scuttler(sim: Sim, z: Zombie, dt: number, dx: number, dz: number, d: number): boolean {
  if (z.state !== "act") {
    if (z.cool > 0 || d < SCUTTLE.near || d > SCUTTLE.far || !sight(sim, z, 0.5)) return false;
    begin(sim, z, "coil");
    return true;
  }
  if (z.move === "coil") {
    if (z.t < SCUTTLE.coil * 0.7) { sim.turn(z, dx, dz, dt, 14); z.ax = dx / d; z.az = dz / d; }
    if (z.t >= SCUTTLE.coil) begin(sim, z, "leap");
  } else if (z.move === "leap") {
    const k = z.t / SCUTTLE.leap;
    step(sim, z, z.ax, z.az, SCUTTLE.speed, dt);
    z.air = Math.sin(Math.min(1, k) * Math.PI) * 0.75;
    if (!z.swiped && d < 0.85) {
      z.swiped = true;
      sim.hurt(FOES.scuttler.damage, z.x, z.z);
    }
    if (k >= 1) { z.air = 0; begin(sim, z, "rest"); }
  } else if (z.t >= SCUTTLE.rest) end(z, 1.4 + sim.rng.next());
  return true;
}

function hatchman(sim: Sim, z: Zombie, dt: number, dx: number, dz: number, d: number): boolean {
  if (z.state !== "act") {
    if (z.shield <= 0 || d > HATCH.near || !sight(sim, z)) return false;
    begin(sim, z, "bash");
    return true;
  }
  if (z.move === "bash") {
    if (z.t < HATCH.wind * 0.75) sim.turn(z, dx, dz, dt, 3.5);
    else if (z.t < HATCH.wind + 0.12) step(sim, z, Math.sin(z.yaw), Math.cos(z.yaw), 5.5, dt);
    if (!z.swiped && z.t >= HATCH.wind) {
      z.swiped = true;
      const facing = (dx * Math.sin(z.yaw) + dz * Math.cos(z.yaw)) / d;
      sim.emit({ type: "swing", x: z.x, z: z.z });
      if (d < HATCH.reach && facing > 0.5 && sight(sim, z)) {
        sim.hurt(FOES.hatchman.damage, z.x, z.z);
        sim.player.vx += (dx / d) * 9;
        sim.player.vz += (dz / d) * 9;
      }
    }
    if (z.t >= HATCH.wind + 0.7) end(z, 0);
  } else if (z.t >= HATCH.open) end(z, 0);
  return true;
}

function lob(sim: Sim, z: Zombie, dx: number, dz: number, d: number, turn: number): void {
  const h = z.y + (z.kind === "boss" ? 1.9 : 1.75), a = Math.atan2(dx, dz) + turn, t = d / ANGLE.speed;
  sim.hazards.launch({
    kind: "glob", x: z.x + Math.sin(a) * 0.6, y: h, z: z.z + Math.cos(a) * 0.6,
    vx: Math.sin(a) * ANGLE.speed, vz: Math.cos(a) * ANGLE.speed, vy: (sim.player.y + 1.25 - h) / t + 1.5 * t,
    damage: FOES.angler.damage, radius: 0, burns: false,
  });
  sim.emit({ type: "lob", x: z.x, z: z.z });
}

/** The pipe call: every crew member in earshot breaks into a run. */
function rally(sim: Sim, z: Zombie): void {
  for (const m of sim.zombies)
    if (m.kind === "crew" && m.state !== "dead" && Math.hypot(m.x - z.x, m.z - z.z) < PIPE.radius) m.haste = PIPE.haste;
  sim.emit({ type: "rally", x: z.x, z: z.z });
}

/** Three walkable lines, so a charge never starts where the body would not fit. */
function lane(sim: Sim, z: Zombie, dx: number, dz: number, d: number): boolean {
  const px = (-dz / d) * 0.4, pz = (dx / d) * 0.4, p = sim.player;
  return Math.abs(p.y - z.y) < 0.3 && [-1, 0, 1].every((k) => clearLine(z.x + px * k, z.y + 0.5, z.z + pz * k, p.x + px * k, p.y + 0.5, p.z + pz * k, sim.map.solids));
}

function boss(sim: Sim, z: Zombie, dt: number, dx: number, dz: number, d: number): boolean {
  const { slam, rush, hurl, call } = BOSS, late = z.hp < z.maxHp * 0.5 ? 0.6 : 1;
  if (z.state !== "act") {
    const share = z.hp / z.maxHp;
    if (share < (z.patience === 2 ? 0.66 : z.patience === 1 ? 0.33 : 0)) { z.patience--; begin(sim, z, "call"); return true; }
    if (z.cool <= 0) {
      if (d < slam.near && sight(sim, z)) { begin(sim, z, "slam"); return true; }
      if (d > rush.near && d < rush.far && sight(sim, z)) {
        const throwing = sim.tide >= hurl.from && sim.rng.next() < 0.45;
        if (throwing) { begin(sim, z, "hurl"); return true; }
        if (lane(sim, z, dx, dz, d)) { begin(sim, z, "wind"); return true; }
        z.cool = 0.4;
      }
    }
    if (d < 1.1) { sim.turn(z, dx, dz, dt, 5); return true; }
    return false;
  }
  switch (z.move) {
    case "slam":
      if (z.t < slam.wind * 0.6) sim.turn(z, dx, dz, dt, 6);
      if (!z.swiped && z.t >= slam.wind) {
        z.swiped = true;
        const x = z.x + Math.sin(z.yaw) * slam.ahead, zz = z.z + Math.cos(z.yaw) * slam.ahead;
        sim.emit({ type: "blast", kind: "slam", x, y: z.y + 0.1, z: zz, r: slam.radius });
        if (Math.hypot(sim.player.x - x, sim.player.z - zz) < slam.radius && sight(sim, z)) sim.hurt(FOES.boss.damage, z.x, z.z);
      }
      if (z.t >= slam.end) end(z, 1.3 * late);
      return true;
    case "wind":
      if (z.t < rush.wind * 0.7) { sim.turn(z, dx, dz, dt, 12); z.ax = dx / d; z.az = dz / d; }
      if (z.t >= rush.wind) begin(sim, z, "rush");
      return true;
    case "rush": {
      const went = step(sim, z, z.ax, z.az, rush.speed, dt);
      sim.turn(z, z.ax, z.az, dt, 14);
      for (const m of sim.zombies) {
        if (m === z || m.state === "dead" || Math.hypot(m.x - z.x, m.z - z.z) > 0.95) continue;
        m.stagger = 0.6;
        m.kx += z.ax * 1.2 + z.az * 1.5;
        m.kz += z.az * 1.2 - z.ax * 1.5;
      }
      if (!z.swiped && d < 1.2 && sight(sim, z)) {
        z.swiped = true;
        sim.hurt(rush.damage, z.x, z.z);
        sim.player.vx += z.ax * 12;
        sim.player.vz += z.az * 12;
      }
      if (went < rush.speed * dt * 0.35) {
        sim.emit({ type: "blast", kind: "slam", x: z.x + z.ax * 0.5, y: z.y + 1, z: z.z + z.az * 0.5, r: 1 });
        begin(sim, z, "dazed");
      } else if (z.t >= rush.time) end(z, 1.5 * late);
      return true;
    }
    case "dazed":
      if (z.t >= rush.daze) end(z, 0.6);
      return true;
    case "hurl":
      sim.turn(z, dx, dz, dt, 6);
      if (!z.swiped && z.t >= hurl.wind) {
        z.swiped = true;
        for (let i = 0; i < hurl.count; i++) lob(sim, z, dx, dz, d, (i - (hurl.count - 1) / 2) * hurl.fan);
      }
      if (z.t >= hurl.wind + 0.6) end(z, 1.6 * late);
      return true;
    case "call":
      if (!z.swiped && z.t >= call.at) {
        z.swiped = true;
        sim.toSpawn += 4 + Math.floor(sim.tide / 4);
        for (const m of sim.zombies) if (m.kind === "crew" && m.state !== "dead") m.haste = 4;
      }
      if (z.t >= call.time) end(z, 0.8);
      return true;
  }
  end(z, 1);
  return true;
}

/** Picks open ground the player can reach, away from where they stand. */
export function openGround(sim: Sim): { x: number; z: number } {
  const b = sim.map.bounds, p = sim.player;
  let best = { x: p.x, z: p.z }, score = -Infinity;
  for (let i = 0; i < 60; i++) {
    const s = { x: sim.rng.range(b.x0 + 1, b.x1 - 1), z: sim.rng.range(b.z0 + 1, b.z1 - 1) }, was = { ...s };
    pushOut(s, 0.7, sim.map.solids);
    if (Math.hypot(s.x - was.x, s.z - was.z) > 0.01) continue;
    const walk = sim.nav.distance(s.x, s.z);
    if (walk === Infinity) continue;
    const v = -Math.abs(walk - 9) - (Math.hypot(s.x - p.x, s.z - p.z) < 5 ? 20 : 0);
    if (v > score) { score = v; best = s; }
  }
  return best;
}

export const shieldFor = (tide: number): number => zombieHealth(tide) * HATCH.shield;
