import type { PerkId, SupplyId, WeaponId } from "./balance";

export type ZoneId = "generator" | "radio" | "boathouse" | "quarters" | "yard" | "jetty";
export type SolidKind =
  | "wall" | "door" | "window" | "generator" | "console" | "rack" | "boat" | "crate" | "pillar" | "machine" | "bench"
  | "fence" | "rail" | "deck" | "step" | "mast" | "tank" | "container" | "bunk" | "table" | "stove" | "chest" | "beacon" | "water" | "reel";

export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface Solid extends Rect {
  y0: number; y1: number;
  kind: SolidKind;
  shot: boolean;
  enabled: boolean;
  /** Something to stand on: stops shots but never blocks walking. */
  walk?: boolean;
  id?: string;
}
export interface WindowDef {
  id: number; zone: ZoneId; x: number; z: number; nx: number; nz: number;
  /** Floor height inside, and ground height outside. */
  y: number; out: number;
  /** How far outside the drowned appear. */
  reach: readonly [number, number];
  /** Stops spawning once this zone opens, because its far side becomes part of the station. */
  until?: ZoneId;
}
export interface DoorDef {
  id: string; name: string; cost: number; zones: [ZoneId, ZoneId]; x: number; z: number; axis: "x" | "z";
  /** Opens with the station power instead of being bought. */
  powered?: boolean;
}
export type StationDef = { x: number; z: number; nx: number; nz: number } & (
  | { type: "gun"; weapon: WeaponId; cost: number }
  | { type: "perk"; perk: PerkId }
  | { type: "bench" }
  | { type: "supply"; supply: SupplyId }
);
export interface Area extends Rect { zone: ZoneId; name: string; y: number; roof: boolean }
export interface Ramp extends Rect { axis: "x" | "z"; from: number; to: number }
export interface Spot { x: number; z: number; nx: number; nz: number }
export interface TrapDef { id: string; name: string; kind: "shock" | "steam"; cost: number; zone: Rect; panel: Spot }
export interface FuseSpot { x: number; z: number; area: string }
export interface GameMap {
  solids: Solid[];
  /** Everything standing above the sea bed, down to its sides: the land, the jetty and the boardwalk. */
  ground: Solid[];
  areas: Area[];
  ramps: Ramp[];
  windows: WindowDef[];
  doors: DoorDef[];
  stations: StationDef[];
  traps: TrapDef[];
  /** One fuse is hidden at a random spot from each group. */
  fuses: FuseSpot[][];
  breaker: Spot;
  winch: Spot;
  console: Spot;
  berth: Spot;
  beacons: { x: number; z: number; area: string }[];
  bounds: Rect;
  spawn: { x: number; z: number; yaw: number };
}

export const DECK_H = 1.6;
export const RAIL_H = 1.05;
/** Sea bed beside the jetty, where the drowned wade in. */
export const WADE = -0.9;

export const within = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export const areaAt = (map: GameMap, x: number, z: number): Area | undefined => map.areas.find((a) => within(a, x, z));

/** Floor height. Every point has exactly one, so navigation stays a flat grid. */
export function groundAt(map: GameMap, x: number, z: number): number {
  for (const r of map.ramps)
    if (within(r, x, z)) return r.from + (r.to - r.from) * (r.axis === "x" ? (x - r.x0) / (r.x1 - r.x0) : (z - r.z0) / (r.z1 - r.z0));
  return areaAt(map, x, z)?.y ?? 0;
}

/** What a falling object lands on: a floor, the land outside, or the sea bed. */
export const landing = (map: GameMap, x: number, z: number): number => (z < -18 && !areaAt(map, x, z) ? WADE : groundAt(map, x, z));

export const WALL_H = 3.4;
export const WALL_T = 0.4;
export const SILL = 0.95;
export const WINDOW_TOP = 2.15;
export const WINDOW_W = 1.5;
export const DOOR_W = 1.8;
export const DOOR_H = 2.4;

type Opening = { at: number; kind: "window" } | { at: number; kind: "door"; id: string } | { at: number; kind: "gap"; w: number };
interface WallStyle { kind?: SolidKind; top?: number; floor?: number; shot?: boolean }

export function buildMap(): GameMap {
  const solids: Solid[] = [];
  const windows: WindowDef[] = [];
  const ramps: Ramp[] = [];
  const box = (x: number, z: number, w: number, d: number, y0: number, y1: number, kind: SolidKind, id?: string, shot = true): Solid => {
    const s: Solid = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0, y1, kind, shot, enabled: true, id };
    solids.push(s);
    return s;
  };

  /** A wall along `axis`, split around its openings. */
  const wall = (axis: "x" | "z", fixed: number, from: number, to: number, openings: Opening[] = [], style: WallStyle = {}) => {
    const h = WALL_T / 2, { kind: body = "wall", top = WALL_H, floor = 0, shot: solid = true } = style;
    const seg = (a: number, b: number, y0: number, y1: number, kind: SolidKind = body, id?: string, shot = solid) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const mid = (a + b) / 2;
      if (axis === "x") box(mid, fixed, b - a, WALL_T, y0, y1, kind, id, shot);
      else box(fixed, mid, WALL_T, b - a, y0, y1, kind, id, shot);
    };
    let cur = from - h;
    for (const o of [...openings].sort((a, b) => a.at - b.at)) {
      const w = o.kind === "window" ? WINDOW_W : o.kind === "door" ? DOOR_W : o.w;
      const a = o.at - w / 2, b = o.at + w / 2;
      seg(cur, a, 0, top);
      if (o.kind === "window") {
        seg(a, b, 0, floor + SILL);
        seg(a, b, floor + SILL, floor + WINDOW_TOP, "window", undefined, false);
        seg(a, b, floor + WINDOW_TOP, top);
      } else if (o.kind === "door") {
        seg(a, b, 0, DOOR_H, "door", o.id);
        seg(a, b, DOOR_H, top);
      }
      cur = b;
    }
    seg(cur, to + h, 0, top);
  };

  const win = (zone: ZoneId, x: number, z: number, nx: number, nz: number, more: Partial<WindowDef> = {}) =>
    windows.push({ id: windows.length, zone, x, z, nx, nz, y: 0, out: 0, reach: [6.5, 9.5], ...more });
  const W = (at: number): Opening => ({ at, kind: "window" });
  const D = (at: number, id: string): Opening => ({ at, kind: "door", id });
  const G = (at: number, w: number): Opening => ({ at, kind: "gap", w });

  // Main building
  wall("z", -8, -18, 6, [W(-12), W(0)]);
  wall("z", 20, -18, 18, [D(-12, "winch"), W(-1.2), D(3.4, "yard"), D(14, "deck")]);
  wall("x", 6, -8, 20, [W(-4), W(4), D(12.5, "quarters")]);
  wall("x", -18, -8, 20, [W(0), W(5.5), D(14.8, "slipgate")]);
  wall("z", 8, -6, 6, [D(2, "radio")]);
  wall("x", -6, -8, 20, [D(-3, "slip"), D(14, "loop")]);
  // Crew quarters, split by a partition that is open at both ends
  wall("z", 8, 6, 18, [W(12)]);
  wall("x", 18, 8, 20, [W(10.5), W(16.5)]);
  wall("z", 14, 9, 15);
  // Relay yard and signal deck
  const sea: WallStyle = { kind: "fence", top: 2.5 }, high: WallStyle = { kind: "fence", top: DECK_H + 2.3, floor: DECK_H };
  wall("z", 38, -18, 6, [W(-12), W(-1)], sea);
  wall("x", -18, 20, 38, [D(31, "seagate")], { kind: "fence", top: 2.9 });
  wall("x", 18, 20, 38, [W(27), W(34)], high);
  wall("z", 38, 6, 18, [], { kind: "fence", top: DECK_H + RAIL_H });
  wall("x", 6, 20, 38, [G(24, 2), G(35, 2)], { kind: "fence", top: DECK_H + RAIL_H });
  // Jetty and its boardwalk
  const rail: WallStyle = { kind: "rail", top: RAIL_H, shot: false };
  wall("z", 24, -36, -22, [W(-26)], rail);
  wall("z", 38, -36, -18, [W(-27)], rail);
  wall("x", -36, 24, 38, [W(27)], rail);
  wall("x", -22, 13, 24, [], rail);
  wall("z", 13, -22, -18, [], rail);

  win("generator", -8, 0, -1, 0);
  win("generator", -4, 6, 0, 1);
  win("generator", 4, 6, 0, 1);
  win("radio", 20, -1.2, 1, 0, { reach: [4.5, 6.5], until: "yard" });
  win("boathouse", -8, -12, -1, 0);
  win("boathouse", 0, -18, 0, -1);
  win("boathouse", 5.5, -18, 0, -1);
  win("quarters", 8, 12, -1, 0);
  win("quarters", 10.5, 18, 0, 1);
  win("quarters", 16.5, 18, 0, 1);
  win("yard", 38, -12, 1, 0);
  win("yard", 38, -1, 1, 0);
  win("yard", 27, 18, 0, 1, { y: DECK_H, out: DECK_H });
  win("yard", 34, 18, 0, 1, { y: DECK_H, out: DECK_H });
  const wade = { out: WADE };
  win("jetty", 24, -26, -1, 0, wade);
  win("jetty", 38, -27, 1, 0, wade);
  win("jetty", 27, -36, 0, -1, wade);

  box(0, -0.2, 3.6, 1.7, 0, 1.75, "generator");
  box(6.9, 5.1, 1, 1, 0, 1, "crate");
  box(5.9, 5.2, 0.8, 0.8, 0, 0.8, "crate");
  box(13.6, -0.4, 3.4, 1.3, 0, 1.05, "console");
  box(10.2, -5.4, 2.6, 0.7, 0, 2.3, "rack");
  box(1.6, -12, 5.6, 2.1, 0, 1.5, "boat");
  box(9.4, -9.6, 0.7, 0.7, 0, WALL_H, "pillar");
  box(9.4, -14.4, 0.7, 0.7, 0, WALL_H, "pillar");
  box(15.2, -12, 1.2, 1.2, 0, 1.2, "crate");
  box(16.3, -11.6, 0.9, 0.9, 0, 0.9, "crate");
  box(-6.9, -7.1, 1, 1, 0, 1, "crate");

  box(13.25, 10.4, 1.1, 2.1, 0, 1.75, "bunk");
  box(13.25, 13.4, 1.1, 2.1, 0, 1.75, "bunk");
  box(19.2, 10.2, 1.1, 2.1, 0, 1.75, "bunk");
  box(16.4, 11.4, 1.5, 0.9, 0, 0.78, "table");
  box(8.75, 8.6, 0.9, 0.9, 0, 1.1, "stove");

  box(29, -7, 3.2, 3.2, 0, 0.6, "mast");
  box(25.6, -13.4, 3, 3, 0, 2.6, "tank");
  box(34.4, -7.4, 2.4, 5, 0, 2.3, "container");
  box(31, 0.4, 1.2, 1.2, 0, 1.2, "crate");
  box(32.1, 0.8, 0.9, 0.9, 0, 0.9, "crate");
  box(36.8, -16.9, 0.7, 1.05, 0, 1.05, "reel");
  box(27.9, -17.25, 1.05, 0.7, 0, 1.05, "reel");
  box(29.5, 12, 3, 1.4, DECK_H, DECK_H + 1, "crate");

  // Open water in the middle of the jetty
  const pool = { x: 31, z: -27, w: 4.4, d: 9 };
  for (const s of [-1, 1]) {
    box(pool.x + s * (pool.w / 2 - 0.1), pool.z, 0.2, pool.d, 0, RAIL_H, "rail", undefined, false);
    box(pool.x, pool.z + s * (pool.d / 2 - 0.1), pool.w, 0.2, 0, RAIL_H, "rail", undefined, false);
  }
  box(pool.x, pool.z, pool.w - 0.4, pool.d - 0.4, -1, 0.05, "water", undefined, false);
  box(36.9, -19.3, 1.1, 1.1, 0, 1.1, "crate");
  box(36.8, -20.5, 0.8, 0.8, 0, 0.8, "crate");

  /** Stairs climb toward +x or +z between two stepped side walls. */
  const stairs = (axis: "x" | "z", at: number, from: number, to: number, w: number) => {
    const n = 9, len = to - from;
    ramps.push(axis === "x"
      ? { axis, x0: from, x1: to, z0: at - w / 2, z1: at + w / 2, from: 0, to: DECK_H }
      : { axis, z0: from, z1: to, x0: at - w / 2, x1: at + w / 2, from: 0, to: DECK_H });
    for (let i = 0; i < n; i++) {
      const mid = from + ((i + 0.5) / n) * len, top = ((i + 0.5) / n) * DECK_H;
      const s = axis === "x" ? box(mid, at, len / n, w, 0, top, "step") : box(at, mid, w, len / n, 0, top, "step");
      s.walk = true;
    }
    for (let i = 0; i < 3; i++)
      for (const side of [-1, 1]) {
        const mid = from + ((i + 0.5) / 3) * len, top = ((i + 1) / 3) * DECK_H + 0.85, off = at + side * (w / 2 + 0.1);
        if (axis === "x") box(mid, off, len / 3, 0.2, 0, DECK_H + RAIL_H, "rail");
        else box(off, mid, 0.2, len / 3, 0, top, "rail");
      }
  };
  stairs("x", 14, 20, 23.8, 2);
  stairs("z", 24, 2.4, 6, 2);
  stairs("z", 35, 2.4, 6, 2);
  for (const [x0, x1, z0, z1] of [[23.8, 38, 6, 18], [20, 23.8, 6, 12.9], [20, 23.8, 15.1, 18]])
    box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0, DECK_H, "deck").walk = true;

  const stations: StationDef[] = [
    { type: "gun", weapon: "breaker", cost: 900, x: 3.2, z: -5.78, nx: 0, nz: 1 },
    { type: "gun", weapon: "harrier", cost: 1300, x: 17.6, z: 5.78, nx: 0, nz: -1 },
    { type: "gun", weapon: "warden", cost: 200, x: -7.78, z: -3.4, nx: 1, nz: 0 },
    { type: "perk", perk: "legs", x: 7.35, z: -3.6, nx: -1, nz: 0 },
    { type: "perk", perk: "wind", x: -7.35, z: 3.8, nx: 1, nz: 0 },
    { type: "perk", perk: "iron", x: 19.35, z: -3.8, nx: -1, nz: 0 },
    { type: "perk", perk: "hands", x: -7.35, z: -15.8, nx: 1, nz: 0 },
    { type: "bench", x: 17.4, z: -17.35, nx: 0, nz: 1 },
    { type: "gun", weapon: "longwatch", cost: 1200, x: 0, z: 5.78, nx: 0, nz: -1 },
    { type: "gun", weapon: "halyard", cost: 1500, x: 14.22, z: 12, nx: 1, nz: 0 },
    { type: "gun", weapon: "capstan", cost: 2400, x: 20.22, z: -5.2, nx: 1, nz: 0 },
    { type: "gun", weapon: "petrel", cost: 2600, x: -4.6, z: -17.78, nx: 0, nz: 1 },
    { type: "gun", weapon: "stormglass", cost: 4500, x: 19.78, z: -8.6, nx: -1, nz: 0 },
    { type: "supply", supply: "flask", x: 7.78, z: -1.6, nx: -1, nz: 0 },
    { type: "supply", supply: "vest", x: 8.22, z: -2.6, nx: 1, nz: 0 },
  ];
  for (const s of stations) {
    if (s.type === "perk") box(s.x, s.z, 0.9, 0.9, 0, 2, "machine");
    if (s.type === "bench") box(s.x, s.z, 2, 0.8, 0, 1, "bench");
  }


  const fuses: FuseSpot[][] = [
    [{ x: 18.9, z: 5.2, area: "Radio Room" }, { x: 6.4, z: -17.35, area: "Boathouse" }, { x: -7.3, z: -13.8, area: "Boathouse" }],
    [{ x: 8.7, z: 17.2, area: "Crew Quarters" }, { x: 19.3, z: 6.8, area: "Crew Quarters" }],
    [{ x: 20.8, z: -17.3, area: "Relay Yard" }, { x: 37.3, z: -4.6, area: "Relay Yard" }, { x: 20.8, z: 17.3, area: "Signal Deck" }],
  ];
  for (const f of fuses.flat()) {
    const y = f.area === "Signal Deck" ? DECK_H : 0;
    box(f.x, f.z, 0.6, 0.45, y, y + 0.5, "chest");
  }
  const beacons = [
    { x: 36.6, z: 16.6, area: "Signal Deck" },
    { x: 21.3, z: -8, area: "Relay Yard" },
    { x: 25.1, z: -34.8, area: "Jetty" },
  ];
  for (const b of beacons) {
    const y = b.area === "Signal Deck" ? DECK_H : 0;
    box(b.x, b.z, 0.7, 0.7, y, y + 1.1, "beacon");
  }

  return {
    solids,
    ground: [
      { x0: -200, z0: -18, x1: 200, z1: 200 },
      { x0: 24, z0: -36, x1: 38, z1: -18 },
      { x0: 13, z0: -22, x1: 24, z1: -18 },
    ].map((r): Solid => ({ ...r, y0: WADE, y1: 0, kind: "deck", shot: true, enabled: true, walk: true })),
    windows,
    ramps,
    areas: [
      { zone: "generator", name: "Generator Hall", x0: -8, z0: -6, x1: 8, z1: 6, y: 0, roof: true },
      { zone: "radio", name: "Radio Room", x0: 8, z0: -6, x1: 20, z1: 6, y: 0, roof: true },
      { zone: "boathouse", name: "Boathouse", x0: -8, z0: -18, x1: 20, z1: -6, y: 0, roof: true },
      { zone: "quarters", name: "Crew Quarters", x0: 8, z0: 6, x1: 20, z1: 18, y: 0, roof: true },
      { zone: "yard", name: "Relay Yard", x0: 20, z0: -18, x1: 38, z1: 6, y: 0, roof: false },
      { zone: "yard", name: "Signal Deck", x0: 20, z0: 6, x1: 38, z1: 18, y: DECK_H, roof: false },
      { zone: "jetty", name: "Jetty", x0: 24, z0: -36, x1: 38, z1: -18, y: 0, roof: false },
      { zone: "jetty", name: "Boardwalk", x0: 13, z0: -22, x1: 24, z1: -18, y: 0, roof: false },
    ],
    doors: [
      { id: "radio", name: "Radio Room", cost: 750, zones: ["generator", "radio"], x: 8, z: 2, axis: "z" },
      { id: "slip", name: "Boathouse", cost: 1000, zones: ["generator", "boathouse"], x: -3, z: -6, axis: "x" },
      { id: "loop", name: "Slipway Hatch", cost: 750, zones: ["radio", "boathouse"], x: 14, z: -6, axis: "x" },
      { id: "quarters", name: "Crew Quarters", cost: 1000, zones: ["radio", "quarters"], x: 12.5, z: 6, axis: "x" },
      { id: "yard", name: "Relay Yard", cost: 1250, zones: ["radio", "yard"], x: 20, z: 3.4, axis: "z" },
      { id: "winch", name: "Yard Hatch", cost: 1250, zones: ["boathouse", "yard"], x: 20, z: -12, axis: "z" },
      { id: "deck", name: "Signal Deck", cost: 1000, zones: ["quarters", "yard"], x: 20, z: 14, axis: "z" },
      { id: "seagate", name: "Sea Gate", cost: 0, zones: ["yard", "jetty"], x: 31, z: -18, axis: "x", powered: true },
      { id: "slipgate", name: "Slip Gate", cost: 0, zones: ["boathouse", "jetty"], x: 14.8, z: -18, axis: "x", powered: true },
    ],
    stations,
    traps: [
      { id: "arch", name: "Shock Grating", kind: "shock", cost: 1000, zone: { x0: 6.8, x1: 9.2, z0: 1.1, z1: 2.9 }, panel: { x: 7.74, z: 0.2, nx: -1, nz: 0 } },
      { id: "steam", name: "Steam Line", kind: "steam", cost: 750, zone: { x0: 8.4, x1: 10.4, z0: -14, z1: -10 }, panel: { x: 9.4, z: -9.2, nx: 0, nz: 1 } },
      { id: "gate", name: "Shock Grating", kind: "shock", cost: 1000, zone: { x0: 30, x1: 32, z0: -19.4, z1: -16.6 }, panel: { x: 33, z: -17.74, nx: 0, nz: 1 } },
    ],
    fuses,
    breaker: { x: 0.4, z: -5.75, nx: 0, nz: 1 },
    winch: { x: 29, z: -5.3, nx: 0, nz: 1 },
    console: { x: 13.6, z: 0.3, nx: 0, nz: 1 },
    berth: { x: 34.4, z: -35.7, nx: 0, nz: 1 },
    beacons,
    bounds: { x0: -8, z0: -36, x1: 38, z1: 18 },
    spawn: { x: 0, z: 3.4, yaw: 0 },
  };
}
