/* Plays whole runs with the scripted player and prints what happened. Usage: npm run balance -- [seeds] [weapon,weapon] [last tide]
   With a last tide, the player cannot die and each tide's length, hits taken and income are printed instead.
   "npm run balance -- arena [seeds]" gives an undying player one weapon at the tier expected by then and times each tide. */
import { WEAPONS, type Tier, type WeaponId } from "../src/sim/balance";
import { Sim } from "../src/sim/sim";
import { Veteran, endure, planFor, playRun, type TideStats } from "../src/sim/veteran";

declare const process: { argv: string[] };
const arena = process.argv[2] === "arena", seeds = Number(process.argv[arena ? 3 : 2] ?? (arena ? 7 : 20)), only = arena ? undefined : (process.argv[3]?.split(",") as WeaponId[] | undefined);
const last = arena ? 0 : Number(process.argv[4] ?? 0);
const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Seconds to clear one tide, with reserve ammo topped up whenever it runs out. */
function clear(seed: number, w: WeaponId, tide: number, tier: Tier): number {
  const s = new Sim(seed), bot = new Veteran(s, []);
  for (const d of s.map.doors) s.openDoor(d.id);
  s.guns.length = 0;
  s.give(w);
  s.held.tier = tier;
  s.held.mag = s.magSize(s.held);
  s.startTide(tide);
  while (s.time < 600 && s.tide === tide && s.rest <= 0) {
    s.player.hp = 200;
    if (s.held.reserve < 5) s.held.reserve = s.reserveSize(s.held);
    s.step(bot.next());
    s.events.length = 0;
  }
  return s.time;
}
const STAGES: readonly (readonly [number, Tier])[] = [[5, 0], [11, 1], [17, 2], [29, 3]];
if (arena) for (const w of Object.keys(WEAPONS) as WeaponId[])
  console.log(w.padEnd(11), STAGES.map(([t, tier]) => `tide ${t} tier ${tier}: ${mid(Array.from({ length: seeds }, (_, i) => clear(i + 1, w, t, tier))).toFixed(0)} s`).join("  "));

else for (const w of only ?? (Object.keys(WEAPONS) as WeaponId[])) {
  if (last) {
    const all = Array.from({ length: seeds }, (_, i) => endure(new Sim(i + 1), planFor(w), last));
    console.log(w);
    for (let t = 0; t < last; t++) {
      const of = (k: keyof TideStats) => mid(all.filter((r) => r[t]).map((r) => r[t][k]));
      if (all.some((r) => r[t])) console.log(`  tide ${t + 1}: ${of("seconds").toFixed(0)} s, ${of("hits")} hits, +${of("earned")}, bank ${of("bank")}, tier ${of("tier")}, ammo ${(of("ammo") * 100).toFixed(0)}%`);
    }
    continue;
  }
  const runs = Array.from({ length: seeds }, (_, i) => playRun(new Sim(i + 1), planFor(w), 60)), tides = runs.map((r) => r.tide);
  console.log([
    w.padEnd(11), `tide ${mid(tides)} (${Math.min(...tides)}-${Math.max(...tides)})`, `${mid(runs.map((r) => r.minutes)).toFixed(1)} min`,
    `earned ${mid(runs.map((r) => r.earned))}`, `accuracy ${(mid(runs.map((r) => r.accuracy)) * 100).toFixed(0)}%`,
    `tier ${mid(runs.map((r) => r.tiers))}`, `perks ${mid(runs.map((r) => r.perks))}`, `bosses ${mid(runs.map((r) => r.bosses))}`,
  ].join("  "));
}
