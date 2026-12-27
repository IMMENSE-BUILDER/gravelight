import { DROPS, PERKS, WEAPONS } from "../sim/balance";
import type { Tutorial, Say } from "../progress/tutorial";
import type { Beat } from "../sim/objectives";
import type { Sim, SimEvent } from "../sim/sim";
import { GoalPanel } from "./goal";

export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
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
  private toastT = 0;
  private readonly toasts: [string, string, string][] = [];
  subtitles = true;
  private readonly goal: GoalPanel;
  /** Names the key, button or touch control for an action. */
  label: Say = (b) => b;

  constructor(private readonly root: HTMLElement) {
    root.innerHTML = `
      <div id="cross"><i></i><i></i><i></i><i></i></div><div id="hit"></div><div id="arc"></div>
      <div id="tide"><small>Tide</small><b data-k="tide"></b><span data-k="left"></span></div>
      <div id="banner" role="status"><b data-k="banner"></b><span data-k="sub"></span></div>
      <div id="timers" data-k="timers"></div>
      <div id="prompt" data-k="prompt"></div>
      <div id="task"><small data-k="taskn"></small><b data-k="task"></b><span data-k="tasktext"></span></div>
      <div id="toast"><small data-k="toasthead"></small><b data-k="toast"></b><span data-k="toastsub"></span></div>
      <div id="hint" data-k="hint"></div>
      <div id="caption" data-k="caption"></div>
      <div id="bank"><b data-k="points"></b><span data-k="gain"></span><div data-k="perks" class="perks"></div></div>
      <div id="gun"><small data-k="name"></small><b data-k="mag"></b><span data-k="reserve"></span><em data-k="ammo"></em></div>`;
    for (const e of root.querySelectorAll<HTMLElement>("[data-k]")) this.el[e.dataset.k!] = e;
    for (const id of ["cross", "hit", "arc", "banner", "task", "toast"]) this.el[`#${id}`] = root.querySelector(`#${id}`)!;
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
    if (this.root.classList.contains("practice")) return;
    this.set("banner", title);
    this.set("sub", sub);
    this.noteT = time;
    const b = this.el["#banner"];
    b.classList.remove("on");
    void b.offsetWidth;
    b.classList.add("on");
  }

  /** Announces something that lasts beyond the run. Several in a row are shown one after another. */
  toast(head: string, title: string, sub = ""): void { this.toasts.push([head, title, sub]); }

  /** Shows one tutorial step, or clears the panel. */
  task(t: Tutorial | null, device: Parameters<Tutorial["step"]["text"]>[1]): void {
    const el = this.el["#task"];
    el.classList.toggle("on", !!t);
    this.root.classList.toggle("practice", !!t);
    if (!t) return;
    el.classList.toggle("done", t.resting);
    this.set("taskn", t.resting ? "Done" : `Step ${Math.min(t.index + 1, t.count)} of ${t.count}`);
    this.set("task", t.step.title);
    this.set("tasktext", t.step.text(this.label, device));
  }
  hint(text: string): void { this.set("hint", text); }

  private captionT = 0;
  caption(text: string): void {
    if (!this.subtitles) return;
    this.set("caption", text);
    this.captionT = 2;
  }

  handle(e: SimEvent): void {
    switch (e.type) {
      case "tide": this.note(`Tide ${e.tide}`, TIPS[e.tide - 1]?.replace("{use}", this.label("use")) ?? "", 3.8); this.caption("[Foghorn sounds]"); break;
      case "ebb": this.note("The tide goes out", "Repair, reload and spend.", 3.2); break;
      case "drop": this.note(DROPS[e.drop]); break;
      case "perk": this.note(PERKS[e.perk].name, PERKS[e.perk].blurb); break;
      case "upgrade": if (e.hone) { this.note(`${WEAPONS[e.weapon].name} honed`, "More damage."); break; } this.note(`${WEAPONS[e.weapon].name} ${["", "II", "III", "IV"][e.tier]}`, e.tier === 3 ? `Now with ${WEAPONS[e.weapon].trait}.` : "More damage and more ammo."); break;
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

  update(dt: number, sim: Sim, height: number, fov: number): void {
    const p = sim.player, g = sim.held;
    for (const k of ["mark", "gainT", "noteT", "hurtT", "captionT", "toastT"] as const) this[k] = Math.max(0, this[k] - dt);
    this.root.classList.toggle("won", sim.escaped);
    this.goal.update(sim);
    this.set("tide", String(sim.tide || 1));
    this.set("left", this.root.classList.contains("practice") ? "Practice" : sim.rest > 0 ? (sim.tide ? "Calm" : "Get ready") : `${sim.remaining} left`);
    this.set("points", p.points.toLocaleString("en"));
    this.set("gain", this.gainT > 0 ? `${this.gain > 0 ? "+" : ""}${this.gain}` : "");
    this.el.gain.classList.toggle("spent", this.gain < 0);
    this.set("perks", p.perks.map((k) => `<i class="${k}">${PERKS[k].name}</i>`).join(""), true);
    this.set("name", g.def.name + (["", " II", " III", " IV"][g.tier]) + (g.hone ? ` +${g.hone}` : ""));
    this.set("mag", String(g.mag));
    this.set("reserve", String(g.reserve));
    const low = g.mag <= sim.magSize(g) * 0.25;
    this.el.mag.classList.toggle("low", low);
    this.set("ammo", !low || sim.action === "reload" ? "" : g.reserve > 0 ? `Reload: ${this.label("reload")}` : g.mag === 0 ? "Empty" : "Last rounds");
    if (this.toastT === 0 && this.toasts.length) {
      const [head, title, sub] = this.toasts.shift()!;
      this.set("toasthead", head); this.set("toast", title); this.set("toastsub", sub);
      this.toastT = 4.5;
    }
    this.el["#toast"].classList.toggle("on", this.toastT > 0.3);
    this.set("timers", [[sim.furyT, DROPS.fury], [sim.doubleT, DROPS.double]].filter(([t]) => (t as number) > 0).map(([t, n]) => `<i>${n} <b>${Math.ceil(t as number)}</b></i>`).join(""), true);
    const q = sim.prompt;
    const short = q ? q.cost - p.points : 0;
    this.set("prompt", q && !p.dead ? `<kbd>${esc(this.label("use"))}</kbd> ${q.hold ? "Hold: " : ""}${esc(q.text)}${q.cost ? ` <b class="${q.affordable ? "" : "poor"}">${q.cost.toLocaleString("en")}</b>${q.affordable ? "" : ` <small>${short.toLocaleString("en")} short</small>`}` : ""}${q.progress ? `<i class="bar"><u style="width:${Math.round(q.progress * 100)}%"></u></i>` : ""}` : "", true);
    if (this.captionT === 0) this.set("caption", "");
    this.el["#banner"].classList.toggle("on", this.noteT > 0);
    const gap = Math.max(5, (Math.tan((sim.spread * Math.PI) / 180) / Math.tan((fov * Math.PI) / 360)) * height * 0.5);
    this.el["#cross"].style.setProperty("--g", `${gap.toFixed(1)}px`);
    this.el["#cross"].style.opacity = p.ads > 0.6 || p.sprinting || p.dead || sim.action === "melee" ? "0" : "0.9";
    this.el["#hit"].style.opacity = this.mark > 0 ? "1" : "0";
    this.el["#arc"].style.opacity = String(Math.min(1, this.hurtT * 1.4));
  }
}
