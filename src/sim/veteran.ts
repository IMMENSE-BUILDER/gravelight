import { clearLine } from "./collide";
import type { BotSkill } from "./bot";
import type { WeaponId } from "./balance";
import type { StationDef } from "./map";
import { Nav } from "./nav";
import { idleInput, type Sim, type SimInput, type Zombie } from "./sim";

export type Errand =
  | { buy: "gun"; weapon: WeaponId } | { buy: "ammo" } | { buy: "tier"; tier: number } | { buy: "perk"; perk: string }
  | { buy: "supply"; supply: string };

const g = (weapon: WeaponId): Errand => ({ buy: "gun", weapon });
const t = (tier: number): Errand => ({ buy: "tier", tier });
const p = (perk: string): Errand => ({ buy: "perk", perk });
export const planFor = (weapon: WeaponId): Errand[] => [g(weapon), p("iron"), t(1), p("wind"), p("hands"), t(2), t(3)];

export const PRACTISED: BotSkill = { aimError: 0.024, turnRate: 13, headBias: 0.35 };
const CELL = 0.5;

/** Finds routes a player can finish before any foe cuts them off. */
class Escape {
  private readonly w: number;
  private readonly h: number;
  private readonly open: Uint8Array;
  /** Share of open floor nearby: low in corners, where a crowd can trap you. */
  private readonly room: Float32Array;
  private readonly mine: Float32Array;
  private readonly theirs: Float32Array;
  private readonly from: Int32Array;
  private readonly x0: number;
  private readonly z0: number;

  constructor(private readonly sim: Sim) {
    const b = sim.map.bounds;
    this.x0 = b.x0; this.z0 = b.z0;
    this.w = Math.ceil((b.x1 - b.x0) / CELL); this.h = Math.ceil((b.z1 - b.z0) / CELL);
    const n = this.w * this.h;
    this.open = new Uint8Array(n); this.room = new Float32Array(n); this.mine = new Float32Array(n); this.theirs = new Float32Array(n); this.from = new Int32Array(n);
  }

  rebuild(): void {
    for (let i = 0; i < this.open.length; i++) {
      const x = this.x0 + ((i % this.w) + 0.5) * CELL, z = this.z0 + (Math.floor(i / this.w) + 0.5) * CELL;
      this.open[i] = this.sim.map.solids.some((s) => s.enabled && s.y0 < 1.7 && Math.hypot(x - Math.max(s.x0, Math.min(x, s.x1)), z - Math.max(s.z0, Math.min(z, s.z1))) < 0.33) ? 0 : 1;
    }
    for (let i = 0; i < this.open.length; i++) {
      let n = 0;
      for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
        const x = (i % this.w) + u, z = Math.floor(i / this.w) + v;
        if (x >= 0 && z >= 0 && x < this.w && z < this.h) n += this.open[z * this.w + x];
      }
      this.room[i] = n / 81;
    }
  }

  private cell(x: number, z: number): number {
    const ci = Math.floor((x - this.x0) / CELL), cj = Math.floor((z - this.z0) / CELL);
    let best = -1, bd = 9;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= this.w || j >= this.h || !this.open[j * this.w + i]) continue;
      const d = Math.hypot(this.x0 + (i + 0.5) * CELL - x, this.z0 + (j + 0.5) * CELL - z);
      if (d < bd) { bd = d; best = j * this.w + i; }
    }
    return best;
  }

  /** Arrival times over the grid from many starts, each moving at its own pace. */
  private flood(time: Float32Array, starts: [number, number, number][], limit: Float32Array | null): void {
    time.fill(99);
    const pace = new Map<number, number>(), queue: number[] = [];
    for (const [c, t, slow] of starts) if (c >= 0 && t < time[c]) { time[c] = t; pace.set(c, slow); queue.push(c); }
    const slow = new Float32Array(time.length);
    for (const [c, s] of pace) slow[c] = s;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q], ci = c % this.w, cj = Math.floor(c / this.w);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj, n = j * this.w + i;
        if (i < 0 || j < 0 || i >= this.w || j >= this.h || !this.open[n]) continue;
        if (di && dj && (!this.open[cj * this.w + i] || !this.open[j * this.w + ci])) continue;
        const t = time[c] + (di && dj ? 1.414 : 1) * CELL * slow[c];
        if (t >= time[n] - 1e-4 || t > 7 || (limit && t > limit[n] - 0.25)) continue;
        time[n] = t; slow[n] = slow[c]; this.from[n] = c;
        queue.push(n);
      }
    }
  }

  /** Direction of the first strides toward the best refuge, or null when surrounded. */
  route(foes: readonly Zombie[], speed: number): [number, number] | null {
    const p = this.sim.player;
    this.flood(this.theirs, foes.map((z) => [this.cell(z.x, z.z), -0.9 / Math.max(1, z.speed), 1 / Math.max(1, z.speed)]), null);
    const start = this.cell(p.x, p.z);
    if (start < 0) return null;
    this.flood(this.mine, [[start, 0, 1 / speed]], this.theirs);
    let best = -1, score = 0;
    for (let i = 0; i < this.mine.length; i++) {
      if (this.mine[i] > 6 || i === start) continue;
      const s = Math.min(this.mine[i], 4) + Math.min(3, this.theirs[i] - this.mine[i]) * 1.2 + this.room[i] * 4;
      if (s > score) { score = s; best = i; }
    }
    if (best < 0) return null;
    const path = [best];
    while (path[path.length - 1] !== start && path.length < 200) path.push(this.from[path[path.length - 1]]);
    const c = path[Math.max(0, path.length - 3)], x = this.x0 + ((c % this.w) + 0.5) * CELL - p.x, z = this.z0 + (Math.floor(c / this.w) + 0.5) * CELL - p.z, d = Math.hypot(x, z);
    return d < 0.05 ? null : [x / d, z / d];
  }
}

interface Stop { x: number; z: number; fx: number; fz: number; cost: number }

/** Scripted player that fights on the move, runs from crowds and spends its points. Works on any map. */
export class Veteran {
  private yaw = 0;
  private tick = 0;
  private planned = -99;
  private cornered = false;
  private route: [number, number] = [0, 0];
  private running = false;
  private ranFor = 0;
  private errand: Stop | null = null;
  private doors = -1;
  private readonly nav: Nav;
  private readonly escape: Escape;
  private navKey = "";
  private readonly dir = { x: 0, z: 0 };
  spent = 0;

  constructor(private readonly sim: Sim, private readonly plan: Errand[], private readonly skill: BotSkill = PRACTISED) {
    this.nav = new Nav(sim.map);
    this.escape = new Escape(sim);
    this.escape.rebuild();
  }

  private done(e: Errand): boolean {
    const { sim } = this;
    if (e.buy === "gun") return sim.guns.some((x) => x.def.id === e.weapon);
    if (e.buy === "tier") return sim.held.tier >= e.tier;
    if (e.buy === "perk") return sim.player.perks.some((x) => x === e.perk) || (e.perk === "wind" && sim.player.windsUsed > 0) || sim.player.perks.length >= 3;
    return false;
  }

  /** The next thing worth walking to: ammunition when low, otherwise the first unfinished errand. */
  private stop(): Stop | null {
    const { sim } = this, held = sim.held;
    const at = (f: (s: StationDef) => boolean, cost: number): Stop | null => {
      const s = sim.map.stations.find(f);
      return s ? { x: s.x + s.nx * 1.15, z: s.z + s.nz * 1.15, fx: s.x, fz: s.z, cost } : null;
    };
    const gun = at((s) => s.type === "gun" && s.weapon === held.def.id, sim.ammoCost(held));
    if (gun && held.reserve + held.mag < sim.reserveSize(held) * 0.35 && sim.player.points >= gun.cost) return this.reach(gun);
    if (sim.tide >= 7 && sim.player.vest <= 0) {
      const vest = at((s) => s.type === "supply" && s.supply === "vest", sim.supplyCost("vest"));
      if (vest && sim.player.points >= vest.cost * 1.5) return this.reach(vest);
    }
    const e = this.plan.find((x) => !this.done(x));
    if (!e) { const bench = at((x) => x.type === "bench", sim.tierCost(held)); return bench && this.reach(bench); }
    const costs = { iron: 2500, hands: 3000, legs: 2000, wind: 1500 } as Record<string, number>;
    let s: Stop | null = null;
    if (e.buy === "gun") { const d = sim.map.stations.find((x) => x.type === "gun" && x.weapon === e.weapon); s = at((x) => x === d, d?.type === "gun" ? d.cost : 0); }
    if (e.buy === "perk") s = at((x) => x.type === "perk" && x.perk === e.perk, costs[e.perk]);
    if (e.buy === "tier") s = at((x) => x.type === "bench", sim.tierCost(held));
    return s && this.reach(s);
  }

  /** The stop itself, or the cheapest shut door on the way to it. */
  private reach(s: Stop): Stop | null {
    const { sim } = this, p = sim.player;
    if (this.doors !== sim.openDoors.size) { this.doors = sim.openDoors.size; this.nav.rebuild(sim.map.solids); this.escape.rebuild(); this.navKey = ""; }
    if (this.aim(s.x, s.z)) return p.points >= s.cost ? s : null;
    for (const d of [...sim.map.doors].sort((a, b) => a.cost - b.cost)) {
      if (sim.openDoors.has(d.id) || p.points < d.cost) continue;
      for (const k of [-1, 1]) {
        const x = d.x + (d.axis === "z" ? k : 0), z = d.z + (d.axis === "x" ? k : 0);
        if (this.aim(x, z)) return { x, z, fx: d.x, fz: d.z, cost: d.cost };
      }
    }
    return null;
  }

  private aim(x: number, z: number): boolean {
    const key = `${x.toFixed(1)},${z.toFixed(1)}`;
    if (key !== this.navKey) { this.nav.setTarget(x, z); this.navKey = key; }
    return this.nav.distance(this.sim.player.x, this.sim.player.z) < Infinity;
  }

  next(): SimInput {
    const { sim } = this, p = sim.player, out = idleInput(), solids = sim.map.solids;
    this.tick++;
    const awake = sim.zombies.filter((z) => z.state !== "dead" && z.state !== "rise" && z.state !== "approach");
    let target: Zombie | null = null, bd = 22;
    for (const z of awake) {
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      if (d < bd && clearLine(p.x, p.y + 1.62, p.z, z.x, 1.1 + z.y, z.z, solids)) { bd = d; target = z; }
    }
    const loose = awake.filter((z) => z.state !== "window" && z.state !== "vault");
    const dry = sim.guns.every((g) => g.mag + g.reserve === 0), shop = loose.length < 4 || dry;
    if (this.tick % 12 === 0 || !this.errand) this.errand = shop && (this.tick % 12 === 0) ? this.stop() : this.errand;
    const stop = shop ? this.errand : null;
    if (stop) this.aim(stop.x, stop.z);
    const gap = loose.reduce((n, z) => Math.min(n, Math.hypot(z.x - p.x, z.z - p.z)), 99);
    this.ranFor = this.running ? this.ranFor + 1 : Math.max(0, this.ranFor - 1);
    if (gap < 1.9 && this.ranFor < 5 && loose.length > 1) this.running = true;
    if (gap > 3 || this.ranFor > 100) this.running = false;

    let mx = 0, mz = 0, face: number | null = null;
    if (this.running) {
      [mx, mz] = this.away(loose);
      if (!this.cornered) face = Math.atan2(-mx, -mz);
      out.sprint = gap < 2 && p.stamina > 1;
    } else if (stop && Math.hypot(stop.x - p.x, stop.z - p.z) > 0.5) {
      if (this.nav.steer(p.x, p.z, this.dir)) { mx = this.dir.x; mz = this.dir.z; }
      if (!target || bd > 7) { face = Math.atan2(-mx, -mz); out.sprint = true; target = null; }
    } else if (stop) {
      if (!target || bd > 4) { face = Math.atan2(-(stop.fx - p.x), -(stop.fz - p.z)); target = null; }
      out.use = this.tick % 20 < 2 && !!sim.prompt && sim.prompt.cost > 0;
    } else if (target && bd < 4) [mx, mz] = this.away(loose.length ? loose : [target]);
    else if (this.home() > 5 && this.aim(sim.map.spawn.x, sim.map.spawn.z) && this.nav.steer(p.x, p.z, this.dir)) { mx = this.dir.x; mz = this.dir.z; }

    const want = face ?? (target ? Math.atan2(-(target.x - p.x), -(target.z - p.z)) : Math.atan2(-mx, -mz));
    let turn = want - this.yaw;
    turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    if (face !== null || target || mx || mz) this.yaw += turn * Math.min(1, (face !== null ? 10 : this.skill.turnRate) / 60);
    out.yaw = this.yaw;
    if (target && face === null) {
      out.yaw += Math.sin(this.tick * 0.21) * this.skill.aimError;
      const high = this.skill.headBias > (target.id % 10) / 10, h = sim.aimHeight(target, high);
      out.pitch = Math.atan2(h + target.y - p.y - 1.62, bd);
      const held = sim.held.def;
      out.ads = bd > 6;
      out.fire = Math.abs(turn) < 0.14 && (held.auto || this.tick % 11 < 4);
      out.melee = bd < 1.4 && this.tick % 40 < 2;
      if (sim.held.mag === 0 && sim.held.reserve === 0 && !dry) out.swap = this.tick % 40 < 2;
      const crowd = loose.filter((z) => Math.hypot(z.x - target!.x, z.z - target!.z) < 2.2).length;
      out.throw = p.flasks > 0 && crowd >= 4 && bd > 3.5 && this.tick % 60 < 2;
    }
    out.moveX = mx * Math.cos(out.yaw) - mz * Math.sin(out.yaw);
    out.moveY = -(mx * Math.sin(out.yaw) + mz * Math.cos(out.yaw));
    out.reload = (sim.held.mag === 0 && this.tick % 10 === 0) || this.tick % 60 === 0 && (!target || bd > 9) && sim.held.mag < sim.magSize(sim.held) * 0.5;
    return out;
  }

  private home(): number { return Math.hypot(this.sim.player.x - this.sim.map.spawn.x, this.sim.player.z - this.sim.map.spawn.z); }

  private away(threats: Zombie[]): [number, number] {
    if (this.tick - this.planned < 9) return this.route;
    this.planned = this.tick;
    const way = this.escape.route(threats, 4.6);
    this.cornered = !way;
    if (way) this.route = way;
    return this.route;
  }
}

export interface RunStats { tide: number; minutes: number; kills: number; earned: number; accuracy: number; tiers: number; perks: number; bosses: number }

/** Plays one run to its end, or to `limit` minutes. */
export function playRun(sim: Sim, plan: Errand[], limit = 60, skill?: BotSkill): RunStats {
  const bot = new Veteran(sim, plan, skill);
  let i = 0, bosses = 0;
  for (; i < limit * 3600 && !sim.player.dead; i++) {
    sim.step(bot.next());
    for (const e of sim.events) if (e.type === "kill" && e.zombie.kind === "boss") bosses++;
    sim.events.length = 0;
  }
  const q = sim.player;
  return { tide: sim.tide, minutes: i / 3600, kills: q.kills, earned: q.earned, accuracy: q.hits / Math.max(1, q.shots), tiers: sim.held.tier, perks: q.perks.length, bosses };
}

export interface TideStats { tide: number; seconds: number; hits: number; earned: number; bank: number; tier: number; ammo: number }

/** Plays tides 1 to `last` with a player who cannot die, counting the hits taken instead. */
export function endure(sim: Sim, plan: Errand[], last: number): TideStats[] {
  const bot = new Veteran(sim, plan), p = sim.player, out: TideStats[] = [];
  let at = 0, start = 0, hits = 0, earned = 0;
  while (sim.tide <= last && sim.time < 3600 * 4) {
    p.hp = sim.maxHp;
    sim.step(bot.next());
    for (const e of sim.events) if (e.type === "hurt") hits++;
    sim.events.length = 0;
    if (sim.tide === at && !(sim.rest > 0 && start > 0)) continue;
    if (start > 0) {
      const held = sim.held;
      out.push({ tide: at, seconds: sim.time - start, hits, earned: p.earned - earned, bank: p.points, tier: held.tier, ammo: (held.mag + held.reserve) / (sim.magSize(held) + sim.reserveSize(held)) });
      start = 0; hits = 0; earned = p.earned;
    }
    if (sim.tide !== at) { at = sim.tide; start = sim.time; }
  }
  return out;
}
