export const STEP = 1 / 60;

export const PLAYER = {
  radius: 0.32,
  eye: 1.62,
  walk: 4.3,
  sprint: 6.4,
  backpedal: 0.8,
  adsMove: 0.6,
  health: 100,
  regenDelay: 3.4,
  regenRate: 45,
  stamina: 4,
  startPoints: 500,
} as const;

export const POINTS = { hit: 10, kill: 70, head: 110, melee: 130, board: 10, boardCapPerTide: 100, nuke: 400 } as const;

export const MELEE = { damage: 150, range: 1.9, time: 0.5, hitAt: 0.16 } as const;

export type WeaponId = "warden" | "harrier" | "breaker";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number;
  /** Share of damage left at `far` metres. */
  farShare: number;
  near: number;
  far: number;
  head: number;
  pellets: number;
  pierce: number;
  mag: number;
  reserve: number;
  interval: number;
  auto: boolean;
  reload: number;
  /** Loads one shell per `reload` seconds and can be interrupted by firing. */
  perShell: boolean;
  spreadHip: number;
  spreadAds: number;
  recoil: number;
  zoom: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  warden: {
    id: "warden", name: "Warden", damage: 34, farShare: 0.6, near: 14, far: 35, head: 3, pellets: 1, pierce: 0,
    mag: 10, reserve: 70, interval: 0.14, auto: false, reload: 1.45, perShell: false,
    spreadHip: 1.5, spreadAds: 0.3, recoil: 1.3, zoom: 1.25,
  },
  harrier: {
    id: "harrier", name: "Harrier", damage: 38, farShare: 0.6, near: 14, far: 32, head: 2.5, pellets: 1, pierce: 0,
    mag: 32, reserve: 192, interval: 0.077, auto: true, reload: 2.05, perShell: false,
    spreadHip: 2.4, spreadAds: 0.9, recoil: 0.75, zoom: 1.35,
  },
  breaker: {
    id: "breaker", name: "Breaker", damage: 30, farShare: 0.15, near: 6, far: 18, head: 1.5, pellets: 8, pierce: 1,
    mag: 6, reserve: 42, interval: 0.82, auto: false, reload: 0.46, perShell: true,
    spreadHip: 4.6, spreadAds: 3.4, recoil: 4.2, zoom: 1.2,
  },
};

export const UPGRADE = { cost: 3000, damage: 2, ammo: 1.25 } as const;

export type PerkId = "iron" | "hands" | "legs" | "wind";
export const PERKS: Record<PerkId, { name: string; cost: number; blurb: string }> = {
  iron: { name: "Iron Blood", cost: 2500, blurb: "Health 100 to 200" },
  hands: { name: "Quick Hands", cost: 3000, blurb: "Faster reloads and repairs" },
  legs: { name: "Long Legs", cost: 2000, blurb: "Sprint twice as long" },
  wind: { name: "Second Wind", cost: 1500, blurb: "Get up once when killed" },
};
export const PERK_LIMIT = 3;
export const SECOND_WIND_LIMIT = 3;

export type DropId = "flare" | "ammo" | "fury" | "double";
export const DROPS: Record<DropId, string> = {
  flare: "Flare Burst",
  ammo: "Full Ammo",
  fury: "One-Hit Fury",
  double: "Double Points",
};
export const DROP = { life: 26, duration: 30, perTide: 3 } as const;

export const ZOMBIE = {
  cap: 28,
  damage: 50,
  windowDamage: 30,
  reach: 1.45,
  attackTime: 1.05,
  hitAt: 0.5,
  vaultTime: 1.25,
  riseTime: 1.5,
  tearTime: 1.3,
  boards: 5,
} as const;

export type Gait = "walk" | "run" | "sprint";
export const GAIT_SPEED: Record<Gait, readonly [number, number]> = {
  walk: [1.3, 1.9],
  run: [2.9, 3.6],
  sprint: [4.7, 4.9],
};

export function tideCount(tide: number): number {
  const n = tide - 1;
  return Math.round(5 + 2.4 * n + 0.1 * n * n);
}

export function zombieHealth(tide: number): number {
  const linear = 100 + 65 * (Math.min(tide, 9) - 1);
  return Math.round(linear * Math.pow(1.1, Math.max(0, tide - 9)));
}

export function spawnDelay(tide: number): number {
  return Math.max(0.35, 1.9 * Math.pow(0.94, tide - 1));
}

/** Share of sprinters: none before tide 8, then 15% rising to 60%. */
export function sprinterShare(tide: number): number {
  return tide < 8 ? 0 : Math.min(0.6, 0.15 + 0.05 * (tide - 8));
}

export function runnerShare(tide: number): number {
  return Math.min(0.9, Math.max(0, (tide - 2) * 0.16));
}

export const OBJECTIVE = {
  fitTime: 1.2,
  winchTime: 35,
  winchRadius: 6.5,
  callTime: 3.5,
  lightTime: 1.4,
  /** Seconds a landing beacon burns before the wind puts it out. */
  beaconBurn: 90,
  holdTime: 35,
  boardTime: 1.5,
  sailTime: 60,
  /** Extra drowned drawn in while the winch turns or the cutter docks. */
  surge: 16,
  surgeSpawn: 0.75,
  supplyPoints: 2500,
  /** Tides before the cutter can cross again after it sails without you. */
  returnTides: 3,
} as const;

export const TRAP = {
  shock: { on: 14, off: 40, every: 0.5, damage: 900, player: 25 },
  steam: { on: 20, off: 35, every: 0.5, damage: 110, player: 10 },
} as const;

/** Drowned this far away by foot hurry, so a wide map never leaves a tide waiting on a straggler. */
export const STRAGGLER = { distance: 26, speed: 3.8 } as const;
