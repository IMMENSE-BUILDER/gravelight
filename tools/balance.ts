/* Plays whole runs with the scripted player and prints what happened. Usage: npm run balance -- [seeds] [weapon,weapon] [last tide]
   With a last tide, the player cannot die and each tide's length, hits taken and income are printed instead. */
import { WEAPONS, type WeaponId } from "../src/sim/balance";
import { Sim } from "../src/sim/sim";
import { endure, planFor, playRun, type TideStats } from "../src/sim/veteran";

declare const process: { argv: string[] };
const seeds = Number(process.argv[2] ?? 20), only = process.argv[3]?.split(",") as WeaponId[] | undefined;
const last = Number(process.argv[4] ?? 0);
const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const w of only ?? (Object.keys(WEAPONS) as WeaponId[])) {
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
