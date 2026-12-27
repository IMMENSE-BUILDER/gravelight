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

export type WeaponId = "warden" | "harrier" | "breaker" | "longwatch" | "halyard" | "capstan" | "petrel" | "stormglass";
export type Tier = 0 | 1 | 2 | 3;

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
  /** Shots per trigger pull. */
  burst?: number;
  /** Walking speed while held. */
  heft?: number;
  /** Goes straight through a hatch shield. */
  breach?: boolean;
  /** Fires a shell or a forked arc instead of bullets. */
  fires?: "shell" | "arc";
  /** What the third upgrade adds. */
  trait: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  warden: {
    id: "warden", name: "Warden", damage: 40, farShare: 0.6, near: 14, far: 35, head: 3, pellets: 1, pierce: 0,
    mag: 10, reserve: 100, interval: 0.14, auto: false, reload: 1.45, perShell: false,
    spreadHip: 1.5, spreadAds: 0.3, recoil: 1.3, zoom: 1.25, trait: "bursting rounds",
  },
  harrier: {
    id: "harrier", name: "Harrier", damage: 38, farShare: 0.6, near: 14, far: 32, head: 2.5, pellets: 1, pierce: 0,
    mag: 32, reserve: 192, interval: 0.077, auto: true, reload: 2.05, perShell: false,
    spreadHip: 2.4, spreadAds: 0.9, recoil: 0.75, zoom: 1.35, trait: "rounds that slow",
  },
  breaker: {
    id: "breaker", name: "Breaker", damage: 30, farShare: 0.15, near: 6, far: 18, head: 1.5, pellets: 8, pierce: 1,
    mag: 6, reserve: 42, interval: 0.82, auto: false, reload: 0.46, perShell: true,
    spreadHip: 4.6, spreadAds: 3.4, recoil: 4.2, zoom: 1.2, trait: "burning shot", heft: 0.97,
  },
  longwatch: {
    id: "longwatch", name: "Longwatch", damage: 210, farShare: 1, near: 40, far: 60, head: 3.6, pellets: 1, pierce: 3,
    mag: 5, reserve: 45, interval: 1.02, auto: false, reload: 2.3, perShell: false,
    spreadHip: 3.6, spreadAds: 0.05, recoil: 3.6, zoom: 2.1, heft: 0.95, breach: true, trait: "head shots that burst",
  },
  halyard: {
    id: "halyard", name: "Halyard", damage: 60, farShare: 0.8, near: 20, far: 45, head: 3, pellets: 1, pierce: 0,
    mag: 30, reserve: 180, interval: 0.36, auto: false, reload: 1.9, perShell: false,
    spreadHip: 2, spreadAds: 0.35, recoil: 0.9, zoom: 1.55, burst: 3, trait: "arcing rounds",
  },
  capstan: {
    id: "capstan", name: "Capstan", damage: 46, farShare: 0.7, near: 16, far: 38, head: 2.2, pellets: 1, pierce: 1,
    mag: 90, reserve: 270, interval: 0.092, auto: true, reload: 4.4, perShell: false,
    spreadHip: 3.8, spreadAds: 1.3, recoil: 0.95, zoom: 1.25, heft: 0.78, trait: "rounds that pass through four",
  },
  petrel: {
    id: "petrel", name: "Petrel", damage: 300, farShare: 1, near: 1, far: 2, head: 1, pellets: 1, pierce: 0,
    mag: 4, reserve: 28, interval: 0.75, auto: false, reload: 0.7, perShell: true,
    spreadHip: 1.4, spreadAds: 0.4, recoil: 3.4, zoom: 1.2, heft: 0.92, fires: "shell", trait: "burning ground",
  },
  stormglass: {
    id: "stormglass", name: "Stormglass", damage: 85, farShare: 1, near: 1, far: 2, head: 1, pellets: 1, pierce: 3,
    mag: 28, reserve: 140, interval: 0.24, auto: true, reload: 2.7, perShell: false,
    spreadHip: 1, spreadAds: 0.5, recoil: 0.5, zoom: 1.2, heft: 0.95, fires: "arc", trait: "arcs to eight",
  },
};

export const SHELL = { speed: 24, gravity: 5, radius: 3.1, selfDamage: 22 } as const;
export const ARC = { range: 19, reach: 4.2, aim: 0.07, falloff: 0.85, daze: 0.22 } as const;

/** Indexed by tier. Cost is the price of reaching that tier. Ammo price multiplies half the wall price. */
export const TIERS = [
  { cost: 0, damage: 1, ammo: 1, reload: 1, refill: 1 },
  { cost: 2500, damage: 2, ammo: 1.25, reload: 1, refill: 3 },
  { cost: 5000, damage: 3.8, ammo: 1.5, reload: 0.85, refill: 5 },
  { cost: 9000, damage: 6.5, ammo: 1.75, reload: 0.75, refill: 8 },
] as const;
/** After the last tier the workbench keeps honing a gun: a little more damage each time, at a rising price. */
export const HONE = { cost: 6000, rise: 2000, damage: 0.12 } as const;
export const REFILL_CAP = 5000;

export type SupplyId = "flask" | "vest";
export const SUPPLIES: Record<SupplyId, { name: string; blurb: string }> = {
  flask: { name: "Fire flasks", blurb: "fill to four" },
  vest: { name: "Cork vest", blurb: "absorbs 100 damage" },
};
export const FLASK = { start: 2, perTide: 1, limit: 4, speed: 12, gravity: 11, radius: 2.5, time: 5, share: 0.42, wait: 0.7 } as const;
export const VEST = 100;
/** Supplies stay worth buying late, so their price follows the tide. */
export function supplyPrice(id: SupplyId, tide: number): number {
  const t = Math.max(0, tide - 5);
  return id === "flask" ? 400 + 50 * t : 1000 + 125 * t;
}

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
  return Math.round(linear * Math.pow(1.085, Math.max(0, tide - 9)));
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
  /** The most a pulse takes from the boss, as a share of his full health. */
  bossShare: 0.012,
  shock: { on: 14, off: 40, every: 0.5, damage: 900, player: 25 },
  steam: { on: 20, off: 35, every: 0.5, damage: 110, player: 10 },
} as const;

/** Drowned this far away by foot hurry, so a wide map never leaves a tide waiting on a straggler. */
export const STRAGGLER = { distance: 26, speed: 3.8 } as const;

// Special foes

export type FoeKind = "crew" | "scuttler" | "swell" | "hatchman" | "angler" | "bosun" | "boss";
export interface FoeDef {
  name: string;
  /** Multiplies the crew's health. */
  hp: number;
  speed: readonly [number, number];
  damage: number;
  kill: number;
  head: number;
  /** First tide it appears in, relative chance per arrival, and how many may be up at once. */
  first: number;
  share: number;
  limit: number;
  /** Radius used for walls and crowding. */
  r: number;
  /** Hit shape: head height, forward offset and radius, then chest height and radius, then leg radius. */
  shape: readonly [headY: number, headZ: number, headR: number, top: number, chestR: number, legR: number];
  /** Ignores stagger from ordinary hits. */
  steady: boolean;
}
const MAN = [1.62, 0.14, 0.19, 1.46, 0.29, 0.22] as const;
export const FOES: Record<FoeKind, FoeDef> = {
  crew: { name: "Drowned crew", hp: 1, speed: [1.3, 1.9], damage: 50, kill: 70, head: 110, first: 1, share: 0, limit: 99, r: 0.3, shape: MAN, steady: false },
  scuttler: { name: "Scuttler", hp: 0.4, speed: [4.4, 5], damage: 25, kill: 80, head: 120, first: 4, share: 0.13, limit: 5, r: 0.3, shape: [0.46, 0.46, 0.2, 0.62, 0.36, 0.3], steady: false },
  swell: { name: "Swell", hp: 2.2, speed: [1.6, 2], damage: 60, kill: 120, head: 160, first: 5, share: 0.08, limit: 3, r: 0.38, shape: [1.72, 0.12, 0.18, 1.56, 0.5, 0.3], steady: true },
  hatchman: { name: "Hatchman", hp: 1.9, speed: [2, 2.5], damage: 55, kill: 160, head: 220, first: 7, share: 0.08, limit: 3, r: 0.34, shape: [1.68, 0.12, 0.19, 1.5, 0.34, 0.24], steady: true },
  angler: { name: "Angler", hp: 1.1, speed: [2.3, 2.8], damage: 35, kill: 140, head: 200, first: 9, share: 0.08, limit: 3, r: 0.3, shape: [1.86, 0.2, 0.19, 1.68, 0.25, 0.2], steady: false },
  bosun: { name: "Bosun", hp: 1.6, speed: [2.5, 3], damage: 50, kill: 200, head: 300, first: 11, share: 0.05, limit: 1, r: 0.3, shape: [1.72, 0.08, 0.19, 1.54, 0.3, 0.22], steady: false },
  boss: { name: "The Harbourmaster", hp: 16, speed: [2.5, 2.5], damage: 65, kill: 1500, head: 1500, first: 6, share: 0, limit: 1, r: 0.42, shape: [2.12, 0.34, 0.22, 2, 0.52, 0.36], steady: true },
};

export const SCUTTLE = { near: 1.6, far: 4.6, coil: 0.55, leap: 0.42, speed: 10, rest: 0.75 } as const;
export const SWELL = { near: 2.1, fuse: 1.15, pop: 0.3, radius: 3.3 } as const;
export const HATCH = { shield: 2.2, arc: 0.45, turn: 2.1, near: 2, wind: 0.8, reach: 2.15, open: 1.6, dent: 0.45 } as const;
export const ANGLE = { near: 5, far: 13, wind: 1, speed: 10.5, rest: 3, casts: 4, slow: 1.4 } as const;
export const PIPE = { near: 4, far: 15, wind: 1.9, rest: 8, calls: 3, radius: 16, haste: 7, boost: 1.55, top: 5.1 } as const;
export const BOSS = {
  every: 6, rise: 3, growth: 0.45,
  /** The brass helmet: head shots on him multiply damage by at most this. */
  helmet: 1.6,
  slam: { near: 3.1, wind: 1.05, ahead: 1.5, radius: 2.7, end: 1.9 },
  rush: { near: 4, far: 13, wind: 0.95, speed: 10.5, time: 1.15, damage: 55, daze: 2.6 },
  hurl: { from: 12, wind: 0.95, count: 5, fan: 0.26 },
  call: { time: 1.9, at: 1.1 },
  dazed: 1.6, fury: 4, flare: 0.12,
} as const;

export function bossHealth(tide: number): number {
  return zombieHealth(tide) * (FOES.boss.hp + BOSS.growth * Math.max(0, tide - BOSS.every));
}

// Tide moods

export type Mood = "steady" | "boss" | "swarm" | "surge";
/** `count` scales arrivals. `batch` arrivals come quickly, then the tide draws breath for `lull` seconds. */
export const MOODS: Record<Mood, { count: number; pace: number; batch: number; lull: number }> = {
  steady: { count: 1, pace: 0.8, batch: 7, lull: 2.6 },
  boss: { count: 0.5, pace: 1.5, batch: 6, lull: 5 },
  swarm: { count: 0.85, pace: 0.7, batch: 6, lull: 3.6 },
  surge: { count: 1.05, pace: 0.45, batch: 12, lull: 7 },
};
export function moodOf(tide: number): Mood {
  if (tide >= BOSS.every && tide % BOSS.every === 0) return "boss";
  if (tide >= 8 && tide % 6 === 2) return "swarm";
  if (tide >= 10 && tide % 6 === 4) return "surge";
  return "steady";
}
