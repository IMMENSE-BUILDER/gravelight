import type { PerkId, SupplyId, WeaponId } from "./balance";

export type ZoneId = "generator" | "radio" | "boathouse";
export type SolidKind =
  | "wall" | "door" | "window" | "generator" | "console" | "rack" | "boat" | "crate" | "pillar" | "machine" | "bench";

export interface Solid {
  x0: number; z0: number; x1: number; z1: number;
  y0: number; y1: number;
  kind: SolidKind;
  shot: boolean;
  enabled: boolean;
  id?: string;
}
export interface WindowDef { id: number; zone: ZoneId; x: number; z: number; nx: number; nz: number }
export interface DoorDef { id: string; name: string; cost: number; zones: [ZoneId, ZoneId]; x: number; z: number; axis: "x" | "z" }
export type StationDef = { x: number; z: number; nx: number; nz: number } & (
  | { type: "gun"; weapon: WeaponId; cost: number }
  | { type: "perk"; perk: PerkId }
  | { type: "bench" }
  | { type: "supply"; supply: SupplyId }
);
export interface GameMap {
  solids: Solid[];
  windows: WindowDef[];
  doors: DoorDef[];
  stations: StationDef[];
  bounds: { x0: number; z0: number; x1: number; z1: number };
  spawn: { x: number; z: number; yaw: number };
}

export const WALL_H = 3.4;
export const WALL_T = 0.4;
export const SILL = 0.95;
export const WINDOW_TOP = 2.15;
export const WINDOW_W = 1.5;
export const DOOR_W = 1.8;
export const DOOR_H = 2.4;

type Opening = { at: number; kind: "window" } | { at: number; kind: "door"; id: string };

export function buildMap(): GameMap {
  const solids: Solid[] = [];
  const windows: WindowDef[] = [];
  const box = (x: number, z: number, w: number, d: number, y0: number, y1: number, kind: SolidKind, id?: string, shot = true) =>
    solids.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0, y1, kind, shot, enabled: true, id });

  /** A wall along `axis`, split around its openings. */
  const wall = (axis: "x" | "z", fixed: number, from: number, to: number, openings: Opening[] = []) => {
    const h = WALL_T / 2;
    const seg = (a: number, b: number, y0: number, y1: number, kind: SolidKind = "wall", id?: string, shot = true) => {
      if (b - a < 0.01) return;
      const mid = (a + b) / 2;
      if (axis === "x") box(mid, fixed, b - a, WALL_T, y0, y1, kind, id, shot);
      else box(fixed, mid, WALL_T, b - a, y0, y1, kind, id, shot);
    };
    let cur = from - h;
    for (const o of [...openings].sort((a, b) => a.at - b.at)) {
      const w = o.kind === "window" ? WINDOW_W : DOOR_W;
      const a = o.at - w / 2, b = o.at + w / 2;
      seg(cur, a, 0, WALL_H);
      if (o.kind === "window") {
        seg(a, b, 0, SILL);
        seg(a, b, SILL, WINDOW_TOP, "window", undefined, false);
        seg(a, b, WINDOW_TOP, WALL_H);
      } else {
        seg(a, b, 0, DOOR_H, "door", o.id);
        seg(a, b, DOOR_H, WALL_H);
      }
      cur = b;
    }
    seg(cur, to + h, 0, WALL_H);
  };

  const win = (zone: ZoneId, x: number, z: number, nx: number, nz: number) =>
    windows.push({ id: windows.length, zone, x, z, nx, nz });
  const W = (at: number): Opening => ({ at, kind: "window" });
  const D = (at: number, id: string): Opening => ({ at, kind: "door", id });

  wall("z", -8, -18, 6, [W(-12), W(0)]);
  wall("z", 20, -18, 6, [W(-12), W(0)]);
  wall("x", 6, -8, 20, [W(-4), W(4), W(14)]);
  wall("x", -18, -8, 20, [W(0), W(12)]);
  wall("z", 8, -6, 6, [D(2, "radio")]);
  wall("x", -6, -8, 20, [D(-3, "slip"), D(14, "loop")]);

  win("generator", -8, 0, -1, 0);
  win("generator", -4, 6, 0, 1);
  win("generator", 4, 6, 0, 1);
  win("radio", 20, 0, 1, 0);
  win("radio", 14, 6, 0, 1);
  win("boathouse", -8, -12, -1, 0);
  win("boathouse", 0, -18, 0, -1);
  win("boathouse", 12, -18, 0, -1);
  win("boathouse", 20, -12, 1, 0);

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
    { type: "gun", weapon: "halyard", cost: 1500, x: 17.2, z: -5.78, nx: 0, nz: 1 },
    { type: "gun", weapon: "capstan", cost: 2400, x: 5.6, z: -6.22, nx: 0, nz: -1 },
    { type: "gun", weapon: "petrel", cost: 2600, x: -4.6, z: -17.78, nx: 0, nz: 1 },
    { type: "gun", weapon: "stormglass", cost: 4500, x: 19.78, z: -8.6, nx: -1, nz: 0 },
    { type: "supply", supply: "flask", x: 7.78, z: -0.7, nx: -1, nz: 0 },
    { type: "supply", supply: "vest", x: 8.22, z: -2.6, nx: 1, nz: 0 },
  ];
  for (const s of stations) {
    if (s.type === "perk") box(s.x, s.z, 0.9, 0.9, 0, 2, "machine");
    if (s.type === "bench") box(s.x, s.z, 2, 0.8, 0, 1, "bench");
  }

  return {
    solids,
    windows,
    doors: [
      { id: "radio", name: "Radio Room", cost: 750, zones: ["generator", "radio"], x: 8, z: 2, axis: "z" },
      { id: "slip", name: "Boathouse", cost: 1000, zones: ["generator", "boathouse"], x: -3, z: -6, axis: "x" },
      { id: "loop", name: "Slipway Hatch", cost: 750, zones: ["radio", "boathouse"], x: 14, z: -6, axis: "x" },
    ],
    stations,
    bounds: { x0: -8, z0: -18, x1: 20, z1: 6 },
    spawn: { x: 0, z: 3.4, yaw: 0 },
  };
}
