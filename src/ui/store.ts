import type { Quality } from "../render/view";

export interface Settings {
  sensitivity: number; fov: number; quality: Quality; master: number; sfx: number; music: number;
  invertY: boolean; shake: number; flashes: boolean; subtitles: boolean; hudScale: number;
}
export interface Best { tide: number; kills: number; points: number }

const KEY = "gravelight.settings.v1", BEST = "gravelight.best.v1";
export const DEFAULTS: Settings = {
  sensitivity: 1, fov: 75, quality: "medium", master: 0.8, sfx: 1, music: 0.7,
  invertY: false, shake: 1, flashes: true, subtitles: false, hudScale: 1,
};

const read = <T extends object>(key: string): Partial<T> => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
};
const write = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage can be blocked */ }
};

export function loadSettings(): Settings {
  const s = { ...DEFAULTS, ...read<Settings>(KEY) };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches && !("shake" in read<Settings>(KEY))) { s.shake = 0; s.flashes = false; }
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) if (typeof s[k] !== typeof DEFAULTS[k]) (s as unknown as Record<string, unknown>)[k] = DEFAULTS[k];
  if (!["low", "medium", "high"].includes(s.quality)) s.quality = DEFAULTS.quality;
  return s;
}
export const saveSettings = (s: Settings) => write(KEY, s);
export const loadBest = (): Best => ({ tide: 0, kills: 0, points: 0, ...read<Best>(BEST) });

/** Stores the run if it beats the best one: later tide first, then kills. */
export function recordRun(r: Best): boolean {
  const b = loadBest();
  if (r.tide < b.tide || (r.tide === b.tide && r.kills <= b.kills)) return false;
  write(BEST, r);
  return true;
}
