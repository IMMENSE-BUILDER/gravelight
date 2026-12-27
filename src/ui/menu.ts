import type { Sim } from "../sim/sim";
import { loadBest, type Settings } from "./store";

type Screen = "loading" | "main" | "pause" | "settings" | "controls" | "over" | "won";
interface Hooks { play(): void; resume(): void; quit(): void; change(s: Settings): void }

const RANGES: [keyof Settings, string, number, number, number, (v: number) => string][] = [
  ["sensitivity", "Look sensitivity", 0.2, 3, 0.05, (v) => v.toFixed(2)],
  ["fov", "Field of view", 60, 100, 1, (v) => `${v}°`],
  ["master", "Master volume", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["sfx", "Effects volume", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["music", "Music volume", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["shake", "Camera shake", 0, 1, 0.1, (v) => `${Math.round(v * 100)}%`],
  ["hudScale", "HUD size", 0.8, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`],
];
const CHECKS: [keyof Settings, string][] = [["invertY", "Invert vertical look"], ["flashes", "Lightning and screen flashes"], ["subtitles", "Sound captions"]];
const CONTROLS = [
  ["Move", "W A S D", "Left stick"], ["Look", "Mouse", "Right stick"], ["Fire", "Left click", "RT"], ["Aim", "Right click", "LT"],
  ["Use, buy, repair", "E or F", "A"], ["Reload", "R", "X"], ["Swap gun", "Q, wheel, 1, 2", "Y"], ["Strike", "V", "RB"], ["Throw a fire flask", "G", "LB"], ["Sprint", "Shift", "Press left stick"], ["Pause", "Esc", "Start"],
];

export class Menu {
  screen: Screen = "loading";
  private back: Screen = "main";

  constructor(private readonly root: HTMLElement, private readonly s: Settings, hooks: Hooks) {
    root.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-do]");
      if (!b) return;
      const d = b.dataset.do!;
      if (d === "play") hooks.play();
      else if (d === "resume") hooks.resume();
      else if (d === "quit") hooks.quit();
      else if (d === "back") this.show(this.back);
      else { this.back = this.screen; this.show(d as Screen); }
    });
    root.addEventListener("input", (e) => {
      const i = e.target as HTMLInputElement, k = i.dataset.s as keyof Settings | undefined;
      if (!k) return;
      const v = i.type === "checkbox" ? i.checked : i.type === "range" ? Number(i.value) : i.value;
      (s as unknown as Record<string, unknown>)[k] = v;
      const r = RANGES.find((x) => x[0] === k), o = i.parentElement!.querySelector("output");
      if (r && o) o.textContent = r[5](v as number);
      hooks.change(s);
    });
    addEventListener("keydown", (e) => { if (e.code === "Escape" && (this.screen === "settings" || this.screen === "controls")) this.show(this.back); });
  }

  progress(text: string): void {
    this.screen = "loading";
    this.root.className = "on loading";
    this.root.innerHTML = `<h1>Gravelight</h1><p role="status">${text}</p>`;
  }

  hide(): void { this.root.className = ""; this.root.innerHTML = ""; }

  show(to: Screen, sim?: Sim, record = false): void {
    this.screen = to;
    this.root.className = `on ${to}`;
    const best = loadBest(), btn = (d: string, t: string, main = false) => `<button type="button" data-do="${d}"${main ? ' class="main"' : ""}>${t}</button>`;
    if (to === "main")
      this.root.innerHTML = `<h1>Gravelight</h1><p>The storm took the crew. Tonight the tide brings them back. Hold the station.</p>
        <nav>${btn("play", "Hold the station", true)}${btn("settings", "Settings")}${btn("controls", "Controls")}</nav>
        <footer>${best.tide ? `Best run: tide ${best.tide}, ${best.kills} kills` : "No runs yet"}</footer>`;
    if (to === "pause") this.root.innerHTML = `<h2>Paused</h2><nav>${btn("resume", "Resume", true)}${btn("settings", "Settings")}${btn("controls", "Controls")}${btn("play", "Restart")}${btn("quit", "Main menu")}</nav>`;
    if ((to === "over" || to === "won") && sim) {
      const p = sim.player, acc = p.shots ? Math.round((p.hits / p.shots) * 100) : 0;
      this.root.innerHTML = `<h2>${to === "won" ? "You made it out" : "The tide took you"}</h2><p>${record ? "New best run. " : ""}${to === "won" ? `The cutter took you off at tide ${sim.tide}. Gravelight goes dark behind you.` : `You reached tide ${sim.tide}.`}</p>
        <dl><div><dt>Kills</dt><dd>${p.kills}</dd></div><div><dt>Head shots</dt><dd>${p.heads}</dd></div><div><dt>Accuracy</dt><dd>${acc}%</dd></div><div><dt>Points earned</dt><dd>${p.earned.toLocaleString("en")}</dd></div></dl>
        <nav>${btn("play", to === "won" ? "Play again" : "Try again", true)}${btn("quit", "Main menu")}</nav>`;
    }
    if (to === "controls") this.root.innerHTML = `<h2>Controls</h2><table><thead><tr><th>Action</th><th>Keyboard and mouse</th><th>Controller</th></tr></thead><tbody>${CONTROLS.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</tbody></table><nav>${btn("back", "Back", true)}</nav>`;
    if (to === "settings")
      this.root.innerHTML = `<h2>Settings</h2><form>
        <label><span>Graphics</span><select data-s="quality">${["low", "medium", "high"].map((q) => `<option value="${q}"${this.s.quality === q ? " selected" : ""}>${q[0].toUpperCase()}${q.slice(1)}</option>`).join("")}</select></label>
        ${RANGES.map(([k, t, a, b, st, f]) => `<label><span>${t}</span><input type="range" data-s="${k}" min="${a}" max="${b}" step="${st}" value="${this.s[k]}"><output>${f(this.s[k] as number)}</output></label>`).join("")}
        ${CHECKS.map(([k, t]) => `<label><span>${t}</span><input type="checkbox" data-s="${k}"${this.s[k] ? " checked" : ""}></label>`).join("")}
        </form><nav>${btn("back", "Back", true)}</nav>`;
    this.root.querySelector<HTMLElement>("button.main")?.focus({ preventScroll: true });
  }
}
