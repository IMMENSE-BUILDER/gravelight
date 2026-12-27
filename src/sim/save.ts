import { DROPS, FLASK, FOES, OBJECTIVE, PERKS, PERK_LIMIT, SECOND_WIND_LIMIT, TRAP, VEST, WEAPONS, ZOMBIE, type DropId, type FoeKind, type PerkId, type WeaponId } from "./balance";
import { DIFFICULTIES, KITS, MODS, rulesFor, type RunSetup } from "./rules";
import { groundAt } from "./map";
import type { Stage } from "./objectives";
import { Sim, type Gun } from "./sim";

/**
 * Raise this when an old save would load wrongly, and add the matching entry to MIGRATIONS.
 * A new section or field that has a safe default does not need a new version.
 */
export const SAVE_VERSION = 1;
const MIGRATIONS: Record<number, (old: Raw) => Raw> = {};

type Raw = Record<string, unknown>;
export interface RunSave { v: number; seed: number; setup: RunSetup; savedAt: number; sections: Raw; run: unknown }

export const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A finite number inside limits, or the fallback. */
export const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
export const int = (v: unknown, lo: number, hi: number, fallback: number): number => Math.floor(num(v, lo, hi, fallback));
export const known = <K extends string>(v: unknown, table: Record<K, unknown>): v is K => typeof v === "string" && Object.hasOwn(table, v);
const need = (v: unknown, lo: number, hi: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new Error("save is damaged");
  return v;
};
const BIG = 1e9;
const STAGES: Record<Stage, true> = { power: true, tune: true, call: true, beacons: true, hold: true, board: true, away: true };

/**
 * One entry per system. `read` runs on a fresh Sim built from the same setup, may throw when the run
 * cannot continue without the value, and otherwise falls back to that Sim's defaults.
 * To save a new system, add a section here. Saves made before it existed skip its `read`.
 */
interface Section { write(s: Sim): Raw; read(s: Sim, v: Raw): void; required?: boolean }
export const SECTIONS: Record<string, Section> = {
  world: {
    required: true,
    write: (s) => ({
      rng: s.rng.s, time: s.time, tide: s.tide, rest: s.rest, nextId: s.nextId, dropChance: s.dropChance,
      fury: s.furyT, double: s.doubleT, pressure: s.pressure, navIn: s.navIn, boardPoints: s.boardPoints, doors: [...s.openDoors], boards: s.barriers.map((b) => b.boards),
      drops: s.drops.map(({ id, type, x, z, life }) => ({ id, type, x, z, life })),
    }),
    read(s, v) {
      s.tide = Math.floor(need(v.tide, 1, 9999));
      s.rng.s = need(v.rng, 0, 0xffffffff) >>> 0;
      s.time = num(v.time, 0, BIG, 0);
      s.rest = num(v.rest, 3, 30, 9);
      s.nextId = int(v.nextId, 1, BIG, 1);
      s.dropChance = num(v.dropChance, 0, 1, 0.02);
      s.furyT = num(v.fury, 0, 60, 0);
      s.doubleT = num(v.double, 0, 60, 0);
      s.pressure = num(v.pressure, 0, 1, 0);
      s.navIn = num(v.navIn, 0, 1, 0);
      s.boardPoints = num(v.boardPoints, 0, BIG, 0);
      const doors = list(v.doors);
      for (const d of s.map.doors) if (doors.includes(d.id)) s.openDoor(d.id);
      const boards = list(v.boards);
      s.barriers.forEach((b, i) => { b.boards = int(boards[i], 0, ZOMBIE.boards, ZOMBIE.boards); });
      for (const d of list(v.drops)) {
        if (!isObj(d) || !known<DropId>(d.type, DROPS)) continue;
        s.drops.push({ id: int(d.id, 1, BIG, s.nextId++), type: d.type, x: num(d.x, -999, 999, 0), z: num(d.z, -999, 999, 0), life: num(d.life, 0, 60, 0) });
      }
    },
  },
  player: {
    required: true,
    write: ({ player: p }) => ({
      x: p.x, z: p.z, yaw: p.yaw, hp: p.hp, stamina: p.stamina, lastHurt: p.lastHurt, points: p.points, earned: p.earned,
      kills: p.kills, heads: p.heads, shots: p.shots, hits: p.hits, perks: [...p.perks], winds: p.windsUsed, flasks: p.flasks, vest: p.vest,
    }),
    read(s, v) {
      const p = s.player, stat = (x: unknown) => int(x, 0, BIG, 0);
      p.points = Math.floor(need(v.points, 0, BIG));
      p.perks = [...new Set(list(v.perks))].filter((k): k is PerkId => known(k, PERKS)).slice(0, PERK_LIMIT);
      p.hp = num(v.hp, 1, s.maxHp, s.maxHp);
      p.stamina = num(v.stamina, 0, s.maxStamina, s.maxStamina);
      p.lastHurt = num(v.lastHurt, -99, s.time, -99);
      [p.earned, p.kills, p.heads, p.shots, p.hits] = [v.earned, v.kills, v.heads, v.shots, v.hits].map(stat);
      p.windsUsed = int(v.winds, 0, SECOND_WIND_LIMIT, 0);
      p.flasks = int(v.flasks, 0, FLASK.limit, p.flasks);
      p.vest = num(v.vest, 0, VEST, 0);
      p.yaw = num(v.yaw, -BIG, BIG, p.yaw);
      // A changed map can put the old position inside a wall or behind a closed door. Keep the spawn point then.
      const x = num(v.x, -999, 999, NaN), z = num(v.z, -999, 999, NaN);
      if (Number.isFinite(x + z) && Number.isFinite(s.nav.distance(x, z))) { p.x = x; p.z = z; }
      p.y = groundAt(s.map, p.x, p.z);
      s.nav.setTarget(p.x, p.z);
    },
  },
  guns: {
    required: true,
    write: (s) => ({ held: s.gun, list: s.guns.map((g) => ({ id: g.def.id, tier: g.tier, hone: g.hone, mag: g.mag, reserve: g.reserve })) }),
    read(s, v) {
      const guns = list(v.list).filter((g): g is Raw & { id: WeaponId } => isObj(g) && known(g.id, WEAPONS)).slice(0, 2).map((g) => {
        const gun: Gun = { def: WEAPONS[g.id], tier: int(g.tier, 0, 3, 0) as Gun["tier"], hone: 0, mag: 0, reserve: 0 };
        if (gun.tier === 3) gun.hone = int(g.hone, 0, 999, 0);
        gun.mag = int(g.mag, 0, s.magSize(gun), s.magSize(gun));
        gun.reserve = int(g.reserve, 0, s.reserveSize(gun), 0);
        return gun;
      });
      if (guns.length) s.guns = guns;
      s.gun = int(v.held, 0, s.guns.length - 1, 0);
    },
  },
  foes: {
    write: (s) => ({ met: [...s.met] }),
    read(s, v) { for (const k of list(v.met)) if (known<FoeKind>(k, FOES)) s.met.add(k); },
  },
  objectives: {
    write: ({ objectives: { state } }) => ({ ...state, fuses: state.fuses.map((f) => f.taken), beacons: [...state.beacons] }),
    read(s, v) {
      if (!known<Stage>(v.stage, STAGES)) return;
      const o = s.objectives.state, taken = list(v.fuses), lit = list(v.beacons), powered = v.stage !== "power";
      o.stage = v.stage;
      o.fuses.forEach((f, i) => { f.taken = powered || taken[i] === true; });
      o.fitted = powered ? o.fuses.length : int(v.fitted, 0, Math.min(o.fuses.length - 1, o.fuses.filter((f) => f.taken).length), 0);
      o.winch = v.winch === true && v.stage === "tune";
      o.aerial = num(v.aerial, 0, 1, 0);
      o.beacons = o.beacons.map((_, i) => num(lit[i], 0, OBJECTIVE.beaconBurn, 0));
      o.docking = num(v.docking, 0, 1, 0);
      o.sail = num(v.sail, 0, OBJECTIVE.sailTime, v.stage === "board" ? OBJECTIVE.sailTime : 0);
      o.surge = int(v.surge, 0, OBJECTIVE.surge, 0);
      o.returns = int(v.returns, 0, s.tide + OBJECTIVE.returnTides, 0);
      o.visits = int(v.visits, 0, BIG, 0);
      if (powered) for (const d of s.map.doors) if (d.powered) s.openDoor(d.id);
    },
  },
  traps: {
    write: (s) => ({ list: s.traps.state.map((t) => ({ ...t })) }),
    read(s, v) {
      const saved = list(v.list).filter(isObj);
      s.map.traps.forEach((d, i) => {
        const t = saved.find((x) => x.id === d.id), def = TRAP[d.kind];
        if (t) { s.traps.state[i].t = num(t.t, -def.off, def.on, 0); s.traps.state[i].pulse = num(t.pulse, 0, def.every, 0); }
      });
    },
  },
};

/** A run can be saved only in the calm between tides, when no zombie is alive. */
export const canSave = (s: Sim): boolean => s.tide > 0 && s.rest > 0 && s.rest < 1000 && !s.player.dead && s.alive === 0;

export function writeRun(sim: Sim, seed: number, setup: RunSetup, run: unknown, now: number): RunSave {
  return { v: SAVE_VERSION, seed, setup, savedAt: now, sections: Object.fromEntries(Object.entries(SECTIONS).map(([k, x]) => [k, x.write(sim)])), run };
}

export function readSetup(v: unknown): RunSetup | null {
  if (!isObj(v) || !known(v.difficulty, DIFFICULTIES) || !known(v.kit, KITS)) return null;
  const daily = v.kind === "daily", date = typeof v.date === "string" && /^\d{4}-\d\d-\d\d$/.test(v.date) ? v.date : "";
  if (daily && !date) return null;
  return { kind: daily ? "daily" : "standard", difficulty: v.difficulty, kit: v.kit, date: daily ? date : "", mods: list(v.mods).filter((m) => known(m, MODS)) as RunSetup["mods"] };
}

/** Rebuilds a run, or returns null when the save is damaged or from an unknown version. Never throws. */
export function readRun(raw: unknown): { sim: Sim; save: RunSave } | null {
  try {
    let v = raw;
    for (let n = 0; isObj(v) && v.v !== SAVE_VERSION; n++) {
      const step: ((old: Raw) => Raw) | undefined = MIGRATIONS[v.v as number];
      if (!step || n > SAVE_VERSION) return null;
      v = step(v);
    }
    if (!isObj(v) || !isObj(v.sections)) return null;
    const setup = readSetup(v.setup);
    if (!setup) return null;
    const seed = need(v.seed, 0, 0xffffffff), sim = new Sim(seed, rulesFor(setup));
    for (const [k, x] of Object.entries(SECTIONS)) {
      const part = v.sections[k];
      if (isObj(part)) x.read(sim, part);
      else if (x.required) return null;
    }
    sim.events.length = 0;
    return { sim, save: { v: SAVE_VERSION, seed, setup, savedAt: num(v.savedAt, 0, 1e14, 0), sections: v.sections, run: v.run } };
  } catch {
    return null;
  }
}
