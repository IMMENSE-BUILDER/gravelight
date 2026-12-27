import { defaultKeys, defaultPad, readKeys, readPad, type Keys, type Pad } from "../input/bindings";
import type { Storage } from "../progress/session";
import type { Quality } from "../render/view";

export interface Settings {
  sensitivity: number; padSensitivity: number; fov: number; quality: Quality; master: number; sfx: number; music: number;
  invertY: boolean; southpaw: boolean; aimMode: "hold" | "toggle"; sprintMode: "hold" | "toggle"; assist: number; speed: number;
  shake: number; flashes: boolean; motion: boolean; subtitles: boolean; hudScale: number; textScale: number; touchScale: number;
  safeColours: boolean; labels: boolean; keys: Keys; pad: Pad;
}

const KEY = "gravelight.settings.v1";
const media = (q: string) => matchMedia(q).matches;
export const defaults = (): Settings => {
  const calm = media("(prefers-reduced-motion: reduce)");
  return {
    sensitivity: 1, padSensitivity: 1, fov: 75, quality: "medium", master: 0.8, sfx: 1, music: 0.7,
    invertY: false, southpaw: false, aimMode: media("(pointer: coarse)") ? "toggle" : "hold", sprintMode: "hold", assist: 0.6, speed: 1,
    shake: calm ? 0 : 1, flashes: !calm, motion: !calm, subtitles: false, hudScale: 1, textScale: 1, touchScale: 1,
    safeColours: false, labels: false, keys: defaultKeys(), pad: defaultPad(),
  };
};
const LIMITS: Partial<Record<keyof Settings, [number, number]>> = {
  sensitivity: [0.2, 3], padSensitivity: [0.2, 3], fov: [60, 100], master: [0, 1], sfx: [0, 1], music: [0, 1], assist: [0, 1], speed: [0.6, 1],
  shake: [0, 1], hudScale: [0.8, 1.5], textScale: [0.9, 1.5], touchScale: [0.8, 1.4],
};

/** Local storage that answers with nothing instead of throwing when it is blocked, full or damaged. */
export const local: Storage = {
  get(key) { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return key.startsWith("gravelight.run.") ? "damaged" : null; } },
  set(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* storage can be blocked */ } },
};

export function loadSettings(): Settings {
  const s = defaults(), raw = local.get(KEY), v = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}, out = s as unknown as Record<string, unknown>;
  for (const k of Object.keys(s) as (keyof Settings)[]) {
    if (typeof v[k] !== typeof s[k] || k === "keys" || k === "pad") continue;
    const lim = LIMITS[k];
    out[k] = lim ? (Number.isFinite(v[k]) ? Math.max(lim[0], Math.min(lim[1], v[k] as number)) : s[k]) : v[k];
  }
  s.keys = readKeys(v.keys);
  s.pad = readPad(v.pad);
  if (!["low", "medium", "high"].includes(s.quality)) s.quality = "medium";
  for (const k of ["aimMode", "sprintMode"] as const) if (s[k] !== "toggle") s[k] = "hold";
  return s;
}
export const saveSettings = (s: Settings): boolean => local.set(KEY, s);
