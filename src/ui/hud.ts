import { DROPS, PERKS, WEAPONS } from "../sim/balance";
import type { Device } from "../input/input";
import type { Beat } from "../sim/objectives";
import type { Sim, SimEvent } from "../sim/sim";
import { GoalPanel } from "./goal";

const USE: Record<Device, string> = { keys: "E", pad: "A", touch: "Use" };
const TIPS = [
  "Hold {use} at a window to put boards back.",
  "Head shots pay 110 points. Body kills pay 70.",
  "Boards with gaps let them reach through. Step back.",
  "Orange eyes run faster than you walk.",
  "Throw fire flasks at crowds. You get one more each tide.",
];

const BEATS: Record<Beat, [string, string]> = {
  fuse: ["Fuse found", ""],
  power: ["Power restored", "The sea gates are open. Traps can run."],
  winch: ["The winch is turning", "Stay close. They can hear it."],
  aerial: ["Aerial raised", "Call the cutter from the Radio Room."],
  call: ["The cutter answered", "Light all three beacons to guide it in."],
  beacon: ["Beacon lit", ""],
  gust: ["A beacon blew out", "Light it again."],
  inbound: ["Cutter inbound", "Get to the Jetty and hold it."],
  docked: ["The cutter is alongside", "Board it to win, or let it sail and keep fighting."],
  sail: ["The cutter sails without you", "It left you ammo and points."],
};

/** Heads-up display. Only touches the page when a value changes. */
export class Hud {
  private readonly el: Record<string, HTMLElement> = {};
  private readonly last = new Map<string, string>();
  private mark = 0;
  private gainT = 0;
  private gain = 0;
  private noteT = 0;
  private hurtT = 0;
  subtitles = true;
  private readonly goal: GoalPanel;

  constructor(private readonly root: HTMLElement) {
    root.innerHTML = `
      <div id="cross"><i></i><i></i><i></i><i></i></div><div id="hit"></div><div id="arc"></div>
      <div id="tide"><small>Tide</small><b data-k="tide"></b><span data-k="left"></span></div>
      <div id="banner" role="status"><b data-k="banner"></b><span data-k="sub"></span></div>
      <div id="timers" data-k="timers"></div>
      <div id="prompt" data-k="prompt"></div>
      <div id="caption" data-k="caption"></div>
      <div id="bank"><b data-k="points"></b><span data-k="gain"></span><div data-k="perks" class="perks"></div></div>
      <div id="gun"><small data-k="name"></small><b data-k="mag"></b><span data-k="reserve"></span></div>`;
    for (const e of root.querySelectorAll<HTMLElement>("[data-k]")) this.el[e.dataset.k!] = e;
    for (const id of ["cross", "hit", "arc", "banner"]) this.el[`#${id}`] = root.querySelector(`#${id}`)!;
    this.goal = new GoalPanel(root);
  }

  private set(k: string, v: string, html = false): void {
    if (this.last.get(k) === v) return;
    this.last.set(k, v);
    if (html) this.el[k].innerHTML = v;
    else this.el[k].textContent = v;
  }

  show(on: boolean): void { this.root.classList.toggle("on", on); }

  note(title: string, sub = "", time = 2.8): void {
    this.set("banner", title);
    this.set("sub", sub);
    this.noteT = time;
    const b = this.el["#banner"];
    b.classList.remove("on");
    void b.offsetWidth;
    b.classList.add("on");
  }

  private captionT = 0;
  caption(text: string): void {
    if (!this.subtitles) return;
    this.set("caption", text);
    this.captionT = 2;
  }

  handle(e: SimEvent, device: Device): void {
    switch (e.type) {
      case "tide": this.note(`Tide ${e.tide}`, TIPS[e.tide - 1]?.replace("{use}", USE[device]) ?? "", 3.8); this.caption("[Foghorn sounds]"); break;
      case "ebb": this.note("The tide goes out", "Repair, reload and spend.", 3.2); break;
      case "drop": this.note(DROPS[e.drop]); break;
      case "perk": this.note(PERKS[e.perk].name, PERKS[e.perk].blurb); break;
      case "upgrade": this.note(`${WEAPONS[e.weapon].name} ${["", "II", "III", "IV"][e.tier]}`, e.tier === 3 ? `Now with ${WEAPONS[e.weapon].trait}.` : "More damage and more ammo."); break;
      case "objective": this.note(...BEATS[e.beat], e.beat === "docked" ? 5 : 3.4); break;
      case "trap": this.caption(e.on ? "[Trap running]" : "[Trap powers down]"); break;
      case "escaped": this.note("You are clear of Gravelight", "", 5); break;
      case "revive": this.note("Second Wind", "Get moving."); break;
      case "points": this.gain = this.gainT > 0 && Math.sign(this.gain) === Math.sign(e.amount) ? this.gain + e.amount : e.amount; this.gainT = 1.1; break;
      case "hitmark": this.mark = e.kill ? 0.24 : 0.12; this.el["#hit"].className = e.blocked ? "blocked" : e.kill ? "kill" : e.head ? "head" : ""; break;
      case "hurt": this.hurtT = 1; this.el["#arc"].style.setProperty("--a", `${-e.angle}rad`); break;
      case "board": if (!e.up) this.caption("[Boards splinter]"); break;
      case "swing": this.caption("[Snarl, close]"); break;
    }
  }

  update(dt: number, sim: Sim, device: Device, height: number, fov: number): void {
    const p = sim.player, g = sim.held;
    for (const k of ["mark", "gainT", "noteT", "hurtT", "captionT"] as const) this[k] = Math.max(0, this[k] - dt);
    this.root.classList.toggle("won", sim.escaped);
    this.goal.update(sim);
    this.set("tide", String(sim.tide || 1));
    this.set("left", sim.rest > 0 ? (sim.tide ? "Calm" : "Get ready") : `${sim.remaining} left`);
    this.set("points", p.points.toLocaleString("en"));
    this.set("gain", this.gainT > 0 ? `${this.gain > 0 ? "+" : ""}${this.gain}` : "");
    this.el.gain.classList.toggle("spent", this.gain < 0);
    this.set("perks", p.perks.map((k) => `<i class="${k}">${PERKS[k].name}</i>`).join(""), true);
    this.set("name", g.def.name + (["", " II", " III", " IV"][g.tier]));
    this.set("mag", String(g.mag));
    this.set("reserve", String(g.reserve));
    this.el.mag.classList.toggle("low", g.mag <= sim.magSize(g) * 0.25);
    this.set("timers", [[sim.furyT, DROPS.fury], [sim.doubleT, DROPS.double]].filter(([t]) => (t as number) > 0).map(([t, n]) => `<i>${n} <b>${Math.ceil(t as number)}</b></i>`).join(""), true);
    const q = sim.prompt;
    this.set("prompt", q && !p.dead ? `<kbd>${USE[device]}</kbd> ${q.hold ? "Hold: " : ""}${q.text}${q.cost ? ` <b class="${q.affordable ? "" : "poor"}">${q.cost.toLocaleString("en")}</b>` : ""}${q.progress ? `<i class="bar"><u style="width:${Math.round(q.progress * 100)}%"></u></i>` : ""}` : "", true);
    if (this.captionT === 0) this.set("caption", "");
    this.el["#banner"].classList.toggle("on", this.noteT > 0);
    const gap = Math.max(5, (Math.tan((sim.spread * Math.PI) / 180) / Math.tan((fov * Math.PI) / 360)) * height * 0.5);
    this.el["#cross"].style.setProperty("--g", `${gap.toFixed(1)}px`);
    this.el["#cross"].style.opacity = p.ads > 0.6 || p.sprinting || p.dead || sim.action === "melee" ? "0" : "0.9";
    this.el["#hit"].style.opacity = this.mark > 0 ? "1" : "0";
    this.el["#arc"].style.opacity = String(Math.min(1, this.hurtT * 1.4));
  }
}
