import { ACTIONS, bindable, bindKey, bindPad, BIND_NAMES, defaultKeys, defaultPad, fits, keyName, PAD_NAMES, PAD_PAUSE, type Action, type KeyBind } from "../input/bindings";
import type { Input, NavEvent } from "../input/input";
import { ACHIEVEMENTS, closest, COLOURS, isUnlocked, RETICLES, unlockedBy, type Achievement, type Reward } from "../progress/achievements";
import { dailyStreak, type HistoryEntry, type Outcome } from "../progress/profile";
import type { Kind, RunResult, Session } from "../progress/session";
import { WEAPONS } from "../sim/balance";
import { dailyFor, DIFFICULTIES, KITS, MODS, shiftDate, utcDate, type DifficultyId, type KitId, type RunSetup } from "../sim/rules";
import type { Sim } from "../sim/sim";
import { moveFocus } from "./focus";
import { esc } from "./hud";
import { defaults, type Settings } from "./store";

export type Screen = "loading" | "main" | "run" | "daily" | "record" | "settings" | "help" | "pause" | "over" | "confirm" | "taught";
export interface Hooks {
  start(d: DifficultyId, k: KitId): void; daily(): void; load(k: Kind): void; tutorial(): void;
  resume(): void; restart(): void; quit(): void; change(s: Settings): void;
}
interface PauseInfo { sim: Sim; practice: boolean }

const pct = (v: number) => `${Math.round(v * 100)}%`;
const int = (n: number) => Math.round(n).toLocaleString("en");
const clock = (s: number) => { const m = Math.floor(s / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : m ? `${m} min ${Math.floor(s % 60)} s` : `${Math.floor(s)} s`; };
const dayName = (d: string) => new Date(`${d}T00:00Z`).toLocaleDateString("en", { day: "numeric", month: "long", timeZone: "UTC" });
const OUTCOMES: Record<Outcome, string> = { died: "Died", escaped: "Escaped", left: "Left" };

type Row =
  | { k: keyof Settings; t: string; range: [number, number, number, (v: number) => string]; note?: string }
  | { k: keyof Settings; t: string; pick: [string | boolean, string][]; note?: string };
const ONOFF: [boolean, string][] = [[false, "Off"], [true, "On"]];
const HOLD: [string, string][] = [["hold", "Hold"], ["toggle", "Press once"]];
const TABS: Record<string, { name: string; rows: Row[] }> = {
  play: {
    name: "Play", rows: [
      { k: "sensitivity", t: "Mouse and touch look speed", range: [0.2, 3, 0.05, (v) => v.toFixed(2)] },
      { k: "padSensitivity", t: "Controller look speed", range: [0.2, 3, 0.05, (v) => v.toFixed(2)] },
      { k: "invertY", t: "Invert vertical look", pick: ONOFF },
      { k: "aimMode", t: "Aim", pick: HOLD },
      { k: "sprintMode", t: "Sprint", pick: HOLD },
      { k: "assist", t: "Aim assist", range: [0, 1, 0.1, (v) => (v ? pct(v) : "Off")], note: "Controller and touch only. Slows and steadies the aim near a zombie." },
      { k: "speed", t: "Game speed", range: [0.6, 1, 0.05, pct], note: "Slows everything, including you." },
      { k: "southpaw", t: "Swap controller sticks", pick: ONOFF },
      { k: "touchScale", t: "Touch button size", range: [0.8, 1.4, 0.05, pct] },
    ],
  },
  keys: { name: "Keys", rows: [] },
  pad: { name: "Controller", rows: [] },
  comfort: {
    name: "Comfort", rows: [
      { k: "textScale", t: "Text size", range: [0.9, 1.5, 0.05, pct] },
      { k: "hudScale", t: "In-game display size", range: [0.8, 1.5, 0.05, pct] },
      { k: "safeColours", t: "Colour-blind-safe colours", pick: ONOFF, note: "Warnings turn pink and highlights turn yellow." },
      { k: "labels", t: "Name power-ups and fast zombies", pick: ONOFF },
      { k: "subtitles", t: "Sound captions", pick: ONOFF },
      { k: "motion", t: "Camera and menu motion", pick: ONOFF, note: "Off stops head bob, drift, tilt and zoom kicks." },
      { k: "shake", t: "Camera shake", range: [0, 1, 0.1, pct] },
      { k: "flashes", t: "Lightning and screen flashes", pick: ONOFF },
    ],
  },
  video: {
    name: "Sound and video", rows: [
      { k: "quality", t: "Graphics", pick: [["low", "Low"], ["medium", "Medium"], ["high", "High"]] },
      { k: "fov", t: "Field of view", range: [60, 100, 1, (v) => `${v}°`] },
      { k: "master", t: "Master volume", range: [0, 1, 0.05, pct] },
      { k: "sfx", t: "Effects volume", range: [0, 1, 0.05, pct] },
      { k: "music", t: "Music volume", range: [0, 1, 0.05, pct] },
    ],
  },
};
const RECORD_TABS: Record<string, string> = { goals: "Goals", stats: "Statistics", runs: "Runs", look: "Look" };

const btn = (d: string, t: string, o: { main?: boolean; sub?: string } = {}) => `<button type="button" data-do="${d}"${o.main ? ' class="main"' : ""}><b>${t}</b>${o.sub ? `<small>${o.sub}</small>` : ""}</button>`;
const opt = (group: string, v: string, on: boolean, name: string, text = "", locked = "") =>
  `<button type="button" role="radio" aria-checked="${on}" data-set="${group}" data-v="${v}"${locked ? ' aria-disabled="true"' : ""}><b>${name}</b>${locked || text ? `<small>${locked || text}</small>` : ""}</button>`;
export const rewardText = (r: Reward) => ("kit" in r ? `${KITS[r.kit].name} start` : "colour" in r ? `${COLOURS[r.colour].name} display colour` : `${RETICLES[r.reticle]} reticle`);
const bar = (v: number, max: number) => `<i class="bar" style="--v:${max ? Math.min(1, v / max) : 0}"></i>`;
export const reticle = (id: string) => `<span class="reticle" data-r="${id}" style="--g:7px"><i></i><i></i><i></i><i></i></span>`;
const sourceName = (id: string) => (id === "strike" ? "Strikes" : id === "flare" ? "Flare Burst" : id === "fire" ? "Fire" : id === "trap" ? "Traps" : id === "swell" ? "Swell bursts" : ((WEAPONS as Record<string, { name: string }>)[id]?.name ?? id));

export class Menu {
  screen: Screen = "loading";
  private stack: Screen[] = [];
  private tab = { settings: "play", record: "goals" };
  private pick: { difficulty: DifficultyId; kit: KitId };
  private paused: PauseInfo | null = null;
  private result: RunResult | null = null;
  private next: { text: string; yes: string; go: () => void } | null = null;
  private capture: { bind: KeyBind; at: number } | { pad: Action } | null = null;
  private notice = "";
  input: Input | null = null;

  constructor(private readonly root: HTMLElement, private readonly s: Settings, private readonly session: Session, private readonly hooks: Hooks) {
    this.pick = { ...session.profile.last };
    root.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("button");
      if (!b || this.capture) return;
      if (b.dataset.do) this.run(b.dataset.do);
      else if (b.dataset.set) this.choose(b.dataset.set, b.dataset.v!, b.getAttribute("aria-disabled") === "true");
      else if (b.dataset.tab) { this.tab[this.screen as "settings" | "record"] = b.dataset.tab; this.notice = ""; this.render(); }
      else if (b.dataset.key) this.listen({ bind: b.dataset.key as KeyBind, at: Number(b.dataset.at) });
      else if (b.dataset.pad) this.listen({ pad: b.dataset.pad as Action });
    });
    root.addEventListener("input", (e) => {
      const i = e.target as HTMLInputElement, row = this.row(i.dataset.s);
      if (!row || !("range" in row)) return;
      this.put(row.k, Number(i.value));
      i.parentElement!.querySelector("output")!.textContent = row.range[3](Number(i.value));
    });
    // Capture phase, so a key being bound never reaches the menu or the browser.
    addEventListener("keydown", (e) => this.key(e), true);
    addEventListener("mousedown", (e) => {
      if (!this.capture || !("bind" in this.capture)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const bind = () => setTimeout(() => this.bound(`Mouse${e.button}`));
      // The click that follows must not press the button under the pointer. Binding on release keeps it ignored.
      addEventListener("mouseup", bind, { once: true, capture: true });
    }, true);
    root.addEventListener("wheel", () => { if (this.capture && "bind" in this.capture) this.bound("Wheel"); }, { passive: true });
  }

  // Opening and closing

  progress(text: string): void { this.root.innerHTML = `<h1>Gravelight</h1><p role="status">${text}</p>`; this.root.className = "on loading"; }
  hide(): void { this.root.className = ""; this.root.innerHTML = ""; this.stack = []; this.stopListening(); }

  show(to: Screen): void {
    this.stack = [];
    this.open(to);
  }
  showPause(sim: Sim, practice: boolean): void { this.paused = { sim, practice }; this.show("pause"); }
  showOver(r: RunResult): void { this.result = r; this.show("over"); }

  private open(to: Screen): void {
    this.screen = to;
    this.notice = "";
    if (to === "main") this.paused = null;
    this.render(true);
  }
  private go(to: Screen): void { this.stack.push(this.screen); this.open(to); }
  back(): void {
    if (this.capture) { this.stopListening(); this.render(); return; }
    const to = this.stack.pop();
    if (to) this.open(to);
    else if (this.screen === "pause") this.hooks.resume();
    else if (this.screen === "over" || this.screen === "taught") this.hooks.quit();
  }

  private run(d: string): void {
    const live = this.paused && !this.paused.practice ? this.paused.sim : null;
    switch (d) {
      case "back": this.back(); break;
      case "resume": this.hooks.resume(); break;
      case "quit": this.hooks.quit(); break;
      case "restart": this.ask("Restart this run? What you have done so far is added to your history.", "Restart", () => this.hooks.restart(), !!live && live.tide > 1); break;
      case "again": this.hooks.restart(); break;
      case "tutorial": this.hooks.tutorial(); break;
      case "load-standard": this.hooks.load("standard"); break;
      case "load-daily": this.hooks.load("daily"); break;
      case "start": {
        const old = this.session.saved("standard");
        this.ask(`A new run replaces the one saved after tide ${old?.tide}.`, "Start new run", () => this.hooks.start(this.pick.difficulty, this.pick.kit), !!old);
        break;
      }
      case "start-daily": this.ask("Starting again replaces your saved daily run.", "Start again", () => this.hooks.daily(), !!this.session.saved("daily")); break;
      case "yes": this.next?.go(); break;
      case "keys-reset": this.s.keys = defaultKeys(); this.hooks.change(this.s); this.notice = "Keys are back to the defaults."; this.render(); break;
      case "pad-reset": this.s.pad = defaultPad(); this.hooks.change(this.s); this.notice = "Buttons are back to the defaults."; this.render(); break;
      case "defaults": Object.assign(this.s, defaults(), { keys: this.s.keys, pad: this.s.pad }); this.hooks.change(this.s); this.notice = "All settings except keys and buttons are back to the defaults."; this.render(); break;
      default: this.go(d as Screen);
    }
  }
  private ask(text: string, yes: string, go: () => void, needed: boolean): void {
    if (!needed) { go(); return; }
    this.next = { text, yes, go };
    this.go("confirm");
  }

  private choose(group: string, v: string, locked: boolean): void {
    const p = this.session.profile;
    if (locked) return;
    if (group === "difficulty") this.pick.difficulty = v as DifficultyId;
    else if (group === "kit") this.pick.kit = v as KitId;
    else if (group === "colour") { p.look.colour = v; this.session.persist(); this.hooks.change(this.s); }
    else if (group === "reticle") { p.look.reticle = v; this.session.persist(); this.hooks.change(this.s); }
    else {
      const row = this.row(group);
      if (row && "pick" in row) this.put(row.k, row.pick.find(([x]) => String(x) === v)![0]);
    }
    this.render();
  }
  private row(k?: string): Row | undefined { return Object.values(TABS).flatMap((t) => t.rows).find((r) => r.k === k); }
  private put(k: keyof Settings, v: unknown): void { (this.s as unknown as Record<string, unknown>)[k] = v; this.hooks.change(this.s); }

  // Keyboard and controller

  private key(e: KeyboardEvent): void {
    if (!this.root.classList.contains("on") || this.screen === "loading") return;
    if (this.capture) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === "Escape") this.back();
      else if ("bind" in this.capture) {
        if (e.code === "Backspace") { const l = [...this.s.keys[this.capture.bind]]; l.splice(this.capture.at, 1); this.s.keys[this.capture.bind] = l; this.hooks.change(this.s); this.stopListening(); this.render(); }
        else if (bindable(e.code)) this.bound(e.code);
      }
      return;
    }
    const dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.code] as "up" | undefined;
    if (dir) { e.preventDefault(); moveFocus(this.root, dir); }
    else if (e.code === "Escape" && !e.repeat && this.screen !== "pause") this.back();
  }

  nav(events: readonly NavEvent[]): void {
    for (const e of events) {
      if (this.screen === "loading") return;
      this.root.classList.add("pad");
      if (e === "up" || e === "down" || e === "left" || e === "right") moveFocus(this.root, e);
      else if (e === "ok") { const el = document.activeElement as HTMLElement; if (this.root.contains(el)) el.click(); else moveFocus(this.root, "down"); }
      else if (e === "back") this.back();
      else if (e === "start") { if (this.screen === "pause") this.hooks.resume(); }
      else this.shiftTab(e === "next" ? 1 : -1);
    }
  }
  private shiftTab(n: number): void {
    const tabs = [...this.root.querySelectorAll<HTMLElement>("[data-tab]")], i = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
    if (tabs.length) tabs[(i + n + tabs.length) % tabs.length].click();
  }

  private listen(c: NonNullable<Menu["capture"]>): void {
    this.capture = c;
    this.notice = "";
    if (this.input) this.input.capturePad = (b) => {
      if (!this.capture) return;
      if (!("pad" in this.capture)) { if (b === 1) this.back(); return; }
      if (b === PAD_PAUSE) { this.back(); return; }
      if (b >= PAD_NAMES.length) return;
      const { pad } = this.capture, other = bindPad(this.s.pad, pad, b);
      this.done(other && `${BIND_NAMES[other]} moved to ${PAD_NAMES[this.s.pad[other]]}.`);
    };
    this.render();
  }
  private bound(code: string): void {
    if (!this.capture || !("bind" in this.capture)) return;
    if (!fits(this.capture.bind, code)) { this.done(`The wheel cannot be held down, so it does not work for ${BIND_NAMES[this.capture.bind]}.`); return; }
    const lost = bindKey(this.s.keys, this.capture.bind, this.capture.at, code);
    this.done(lost && `${esc(keyName(code))} was used for ${BIND_NAMES[lost]}. ${this.s.keys[lost].length ? "That action still has another key." : "That action has no key now."}`);
  }
  private done(notice: string | null): void { this.stopListening(); this.hooks.change(this.s); this.notice = notice ?? ""; this.render(); }
  private stopListening(): void { this.capture = null; if (this.input) this.input.capturePad = null; }

  // Drawing

  private render(fresh = false): void {
    const was = document.activeElement as HTMLElement | null, key = !fresh && was && this.root.contains(was) ? this.id(was) : "", top = this.root.scrollTop;
    const pad = this.root.classList.contains("pad");
    this.root.innerHTML = this.html();
    this.root.className = `on ${this.screen}${["main", "pause", "over", "confirm", "taught"].includes(this.screen) ? "" : " sheet"}${this.screen === "over" && this.result?.outcome === "escaped" ? " won" : ""}${pad ? " pad" : ""}`;
    this.root.scrollTop = fresh ? 0 : top;
    const all = [...this.root.querySelectorAll<HTMLElement>("button, input")];
    (all.find((e) => key && this.id(e) === key) ?? this.root.querySelector<HTMLElement>("button.main") ?? all.find((e) => !e.closest("header")) ?? all[0])?.focus({ preventScroll: true });
  }
  private id(e: HTMLElement): string { const d = e.dataset; return [d.do, d.set, d.v, d.s, d.tab, d.key, d.at, d.pad].join("|"); }

  private head(title: string, tabs?: Record<string, string>, cur?: string): string {
    return `<header>${btn("back", "Back")}<h2>${title}</h2>${tabs ? `<div role="tablist">${Object.entries(tabs).map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === cur}">${t}</button>`).join("")}</div>` : ""}</header>`;
  }

  private html(): string {
    switch (this.screen) {
      case "main": return this.mainHtml();
      case "run": return this.runHtml();
      case "daily": return this.dailyHtml();
      case "record": return this.recordHtml();
      case "settings": return this.settingsHtml();
      case "help": return this.helpHtml();
      case "pause": return this.pauseHtml();
      case "over": return this.overHtml(this.result!);
      case "confirm": return `<h2>Are you sure?</h2><p>${this.next!.text}</p><nav>${btn("back", "Keep it", { main: true })}${btn("yes", this.next!.yes)}</nav>`;
      case "taught": return `<h2>You are ready</h2><p>Spend points on doors, perks and gun upgrades between tides. Your run is saved after every tide.</p><nav>${btn("run", "Start a run", { main: true })}${btn("quit", "Main menu")}</nav>`;
      default: return "";
    }
  }

  private mainHtml(): string {
    const { session } = this, p = session.profile, saved = session.saved("standard"), today = utcDate(Date.now()), day = p.daily[today];
    const isNew = !p.tutorial && p.totals.runs === 0 && !saved, best = Math.max(...Object.values(p.best).map((b) => b.tide)), goal = closest(session.progress(null), 1)[0];
    const lost = session.lostSave || (session.saved("daily"), session.lostSave);
    session.lostSave = false;
    return `<h1>Gravelight</h1>
      ${isNew ? "<p>The storm cut the road three days ago. The crew that went out to the light has started coming back.</p>" : ""}
      ${lost ? '<p class="note" role="status">A saved run was damaged and could not be opened. Your statistics are safe.</p>' : ""}
      ${session.blocked ? '<p class="note" role="status">This browser is blocking storage, so progress will be lost when you close the page.</p>' : ""}
      <nav>
        ${isNew ? btn("tutorial", "Learn to play", { main: true, sub: "Two minutes, inside the station" }) : ""}
        ${saved ? btn("load-standard", "Continue", { main: true, sub: `Next is tide ${saved.tide + 1}. ${DIFFICULTIES[saved.setup.difficulty].name}, ${clock(saved.time)} played` }) : ""}
        ${btn("run", "New run", { main: !isNew && !saved })}
        ${btn("daily", "Daily challenge", { sub: day ? `Your best today: ${int(day.score)}` : dailyFor(today).setup.mods.map((m) => MODS[m].name).join(", ") })}
        ${btn("record", "Record and goals", { sub: `${ACHIEVEMENTS.filter((a) => a.id in p.earned).length} of ${ACHIEVEMENTS.length} goals` })}
        ${btn("settings", "Settings")}${btn("help", "How to play")}
      </nav>
      <footer>${best ? `Best run: tide ${best}. ` : ""}${goal ? `Next goal: ${goal.a.text[0].toLowerCase()}${goal.a.text.slice(1)}${goal.a.goal > 1 ? ` (${int(goal.value)} of ${int(goal.a.goal)})` : ""}.` : ""}</footer>`;
  }

  private runHtml(): string {
    const p = this.session.profile, kitLock = (k: KitId) => (isUnlocked(p, "kit", k) ? "" : `Locked. ${unlockedBy("kit", k)!.text}.`);
    return `${this.head("New run")}
      <section><h3 id="d">Difficulty</h3><div class="cards" role="radiogroup" aria-labelledby="d">${(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => opt("difficulty", d, d === this.pick.difficulty, DIFFICULTIES[d].name, `${DIFFICULTIES[d].text}${p.best[d].tide ? ` Best: tide ${p.best[d].tide}.` : ""}`)).join("")}</div></section>
      <section><h3 id="k">Starting kit</h3><div class="cards" role="radiogroup" aria-labelledby="k">${(Object.keys(KITS) as KitId[]).map((k) => opt("kit", k, k === this.pick.kit, KITS[k].name, KITS[k].text, kitLock(k))).join("")}</div></section>
      <nav class="row">${btn("start", "Start run", { main: true })}</nav>`;
  }

  private dailyHtml(): string {
    const p = this.session.profile, today = utcDate(Date.now()), { setup } = dailyFor(today), saved = this.session.saved("daily"), best = p.daily[today], streak = dailyStreak(p, today);
    const mins = Math.max(1, Math.ceil((Date.parse(shiftDate(today, 1)) - Date.now()) / 60000)), days = Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
    const max = Math.max(1, ...days.map((d) => p.daily[d]?.score ?? 0)), old = saved && saved.setup.date !== today;
    return `${this.head("Daily challenge")}
      <p>${dayName(today)}. The same tides and changes for everyone today. A new one starts in ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`}.</p>
      ${this.mods(setup)}
      <dl><div><dt>Your best today</dt><dd>${best ? int(best.score) : "None yet"}</dd></div><div><dt>Tries today</dt><dd>${best?.tries ?? 0}</dd></div><div><dt>Days in a row</dt><dd>${streak}</dd></div></dl>
      <section><h3>Last seven days</h3><ol class="gauge">${days.map((d) => { const s = p.daily[d]?.score ?? 0; return `<li style="--v:${s / max}"><b>${s ? int(s) : ""}</b><i></i><span>${d === today ? "Today" : new Date(`${d}T00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}</span></li>`; }).join("")}</ol></section>
      <p class="fine">Score is points earned, plus 500 for each tide finished. Scores stay on this device.</p>
      <nav class="row">${saved ? btn("load-daily", "Continue", { main: true, sub: `${old ? `From ${dayName(saved.setup.date)}. ` : ""}Next is tide ${saved.tide + 1}` }) : ""}${btn("start-daily", saved ? "Start today again" : best ? "Try again" : "Start", { main: !saved })}</nav>`;
  }
  private mods(setup: RunSetup): string {
    return `<ul class="mods">${setup.mods.map((m) => `<li class="${MODS[m].group}"><small>${{ hard: "Harder", twist: "Different", help: "Easier" }[MODS[m].group]}</small><b>${MODS[m].name}</b><span>${MODS[m].text}.</span></li>`).join("")}</ul>`;
  }

  private recordHtml(): string {
    const { session } = this, p = session.profile, t = p.totals, tab = this.tab.record, c = session.progress(this.paused?.sim ?? null);
    let body = "";
    if (tab === "goals") {
      const row = (a: Achievement) => {
        const at = p.earned[a.id], v = Math.min(a.goal, a.at(c));
        return `<li class="${at ? "got" : ""}"><div><b>${a.name}</b><span>${a.text}.${a.reward ? ` <em>${at ? "Unlocked" : "Unlocks"}: ${rewardText(a.reward)}</em>` : ""}</span></div>${at ? `<small>Done ${new Date(at).toLocaleDateString("en", { day: "numeric", month: "short" })}</small>` : a.goal > 1 ? `<small>${int(v)} of ${int(a.goal)}</small>${bar(v, a.goal)}` : "<small>Not yet</small>"}</li>`;
      };
      const open = ACHIEVEMENTS.filter((a) => !(a.id in p.earned)), got = ACHIEVEMENTS.filter((a) => a.id in p.earned).sort((a, b) => p.earned[b.id] - p.earned[a.id]);
      body = `<ul class="goals">${[...open, ...got].map(row).join("")}</ul>`;
    }
    if (tab === "stats") {
      const by = Object.entries(p.by).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]), max = by[0]?.[1] ?? 1;
      const cells: [string, string][] = [["Runs", int(t.runs)], ["Time played", clock(t.time)], ["Tides finished", int(t.tides)], ["Kills", int(t.kills)], ["Head-shot kills", int(t.heads)],
        ["Shots that hit", t.shots ? pct(t.hits / t.shots) : "None yet"], ["Points earned", int(t.points)], ["Boards put back", int(t.boards)], ["Perks bought", int(t.perks)], ["Guns upgraded", int(t.upgrades)]];
      if (t.escapes) cells.splice(1, 0, ["Escapes", int(t.escapes)]);
      body = `<dl>${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
        <section><h3>Best tide</h3><dl>${(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => `<div><dt>${DIFFICULTIES[d].name}</dt><dd>${p.best[d].tide || "None yet"}</dd></div>`).join("")}</dl></section>
        ${by.length ? `<section><h3>Kills by weapon</h3><ul class="bars">${by.map(([k, n]) => `<li><span>${esc(sourceName(k))}</span>${bar(n, max)}<b>${int(n)}</b></li>`).join("")}</ul></section>` : ""}
        <p class="fine">Totals update when a run ends.</p>`;
    }
    if (tab === "runs") {
      const h = p.history, g = h.slice(0, 20).reverse(), max = Math.max(1, ...g.map((r) => r.tide));
      const what = (r: HistoryEntry) => (r.kind === "daily" ? "Daily" : `${DIFFICULTIES[r.difficulty].name}, ${KITS[r.kit].name}`);
      body = h.length ? `<ol class="gauge">${g.map((r) => `<li class="${r.kind}" style="--v:${r.tide / max}"><b>${r.tide}</b><i></i></li>`).join("")}</ol><p class="fine">Tide reached in your last ${g.length} runs, newest on the right. Hollow bars are daily runs.</p>
        <table><thead><tr><th>Tide</th><th>Run</th><th>End</th><th>Kills</th><th>Points</th><th>Time</th><th>Date</th></tr></thead><tbody>${h.slice(0, 20).map((r) => `<tr><th scope="row">${r.tide}</th><td>${what(r)}</td><td>${OUTCOMES[r.outcome]}</td><td>${int(r.kills)}</td><td>${int(r.points)}</td><td>${clock(r.time)}</td><td>${new Date(r.at).toLocaleDateString("en", { day: "numeric", month: "short" })}</td></tr>`).join("")}</tbody></table>`
        : "<p>Your runs will be listed here after the first one ends.</p>";
    }
    if (tab === "look") {
      const lock = (kind: "colour" | "reticle", id: string) => (isUnlocked(p, kind, id) ? "" : `${unlockedBy(kind, id)!.text}.`);
      body = `<section><h3 id="c">Display colour</h3><div class="cards look" role="radiogroup" aria-labelledby="c">${Object.entries(COLOURS).map(([k, x]) => opt("colour", k, k === p.look.colour, `<i class="swatch" style="background:${x.hex}"></i>${x.name}`, "", lock("colour", k))).join("")}</div>
        ${this.s.safeColours ? '<p class="fine">Colour-blind-safe colours are on, so the display colour is not used.</p>' : ""}</section>
        <section><h3 id="r">Reticle</h3><div class="cards look" role="radiogroup" aria-labelledby="r">${Object.entries(RETICLES).map(([k, n]) => opt("reticle", k, k === p.look.reticle, `${reticle(k)}${n}`, "", lock("reticle", k))).join("")}</div></section>`;
    }
    return this.head("Record", RECORD_TABS, tab) + body;
  }

  private settingsHtml(): string {
    const tab = this.tab.settings, { s } = this, note = `<p class="note" role="status">${this.notice}</p>`;
    let body: string;
    if (tab === "keys") {
      const cap = this.capture && "bind" in this.capture ? this.capture : null;
      const cell = (b: KeyBind, i: number) => `<td><button type="button" data-key="${b}" data-at="${i}" aria-label="${BIND_NAMES[b]}, ${i ? "second" : "first"} key"${cap?.bind === b && cap.at === i ? ' class="wait"' : ""}>${cap?.bind === b && cap.at === i ? "Press a key" : s.keys[b][i] ? esc(keyName(s.keys[b][i])) : "Not set"}</button></td>`;
      body = `<p class="fine">Choose a key to change it. Esc cancels and Backspace clears. Esc always pauses the game.</p>${note}
        <table class="binds"><tbody>${(Object.keys(BIND_NAMES) as KeyBind[]).map((b) => `<tr><th scope="row">${BIND_NAMES[b]}</th>${cell(b, 0)}${cell(b, 1)}</tr>`).join("")}</tbody></table><nav class="row">${btn("keys-reset", "Reset keys")}</nav>`;
    } else if (tab === "pad") {
      const cap = this.capture && "pad" in this.capture ? this.capture.pad : null, on = [...(navigator.getGamepads?.() ?? [])].some((g) => g?.connected);
      body = `<p class="fine">${on ? "Choose an action, then press the new button. If it is taken, the two swap. Menu always pauses the game." : "Connect a controller and press any button on it to change these."}</p>${note}
        <table class="binds"><tbody>${ACTIONS.map((a) => `<tr><th scope="row">${BIND_NAMES[a]}</th><td><button type="button" data-pad="${a}"${cap === a ? ' class="wait"' : ""}>${cap === a ? "Press a button" : PAD_NAMES[s.pad[a]]}</button></td></tr>`).join("")}</tbody></table><nav class="row">${btn("pad-reset", "Reset buttons")}</nav>`;
    } else {
      body = `<div class="rows">${TABS[tab].rows.map((r) => {
        const v = s[r.k], n = r.note ? `<small>${r.note}</small>` : "";
        if ("range" in r) return `<label><span>${r.t}${n}</span><input type="range" data-s="${r.k}" min="${r.range[0]}" max="${r.range[1]}" step="${r.range[2]}" value="${v}"><output>${r.range[3](v as number)}</output></label>`;
        return `<div class="field" role="radiogroup" aria-label="${r.t}"><span>${r.t}${n}</span><div class="seg">${r.pick.map(([x, t]) => opt(r.k, String(x), x === v, t)).join("")}</div></div>`;
      }).join("")}</div>${note}<nav class="row">${btn("defaults", "Reset all settings")}</nav>`;
    }
    return this.head("Settings", Object.fromEntries(Object.entries(TABS).map(([k, t]) => [k, t.name])), tab) + body;
  }

  private helpHtml(): string {
    const { keys, pad } = this.s, k = (b: KeyBind) => esc(keys[b].map(keyName).join(" or ") || "Not set");
    const rows = [["Move", (["forward", "left", "back", "right"] as const).map((b) => esc(keys[b][0] ? keyName(keys[b][0]) : "?")).join(" "), this.s.southpaw ? "Right stick" : "Left stick"], ["Look", "Mouse", this.s.southpaw ? "Left stick" : "Right stick"],
      ...ACTIONS.map((a) => [BIND_NAMES[a], k(a), PAD_NAMES[pad[a]]]), ["Pause", "Esc", "Menu"]];
    return `${this.head("How to play")}
      <ul class="rules">
        <li><b>Hold out.</b> Zombies come in tides. Clear a tide to get a short calm.</li>
        <li><b>Earn.</b> Every hit and kill pays points. Head shots and strikes pay the most.</li>
        <li><b>Spend.</b> Buy guns, doors, perks and upgrades during the calm.</li>
        <li><b>Repair.</b> Boards on windows buy you time. Put them back between tides.</li>
        <li><b>Get out.</b> Restore the power, call the cutter and board it to win. The current objective is at the top left.</li>
        <li><b>Come back.</b> The run is saved in every calm. Dying ends it.</li>
      </ul>
      <nav class="row">${this.paused ? "" : btn("tutorial", "Play the tutorial", { main: true, sub: "Two minutes. Leave any time from the pause menu" })}</nav>
      <section><h3>Controls</h3><table><thead><tr><th>Action</th><th>Keyboard and mouse</th><th>Controller</th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</tbody></table>
      <p class="fine">On a phone or tablet, drag on the left to walk and on the right to look. Buttons are on screen.</p></section>`;
  }

  private pauseHtml(): string {
    const { sim, practice } = this.paused!, { session } = this;
    if (practice) return `<h2>Tutorial paused</h2><nav>${btn("resume", "Resume", { main: true })}${btn("settings", "Settings")}${btn("restart", "Start the tutorial again")}${btn("quit", "Skip the tutorial")}</nav>`;
    const calm = sim.rest > 0 && sim.tide > 0, last = calm ? sim.tide : sim.tide - 1, setup = session.setup!;
    return `<h2>Paused</h2><p>${setup.kind === "daily" ? `Daily challenge, ${dayName(setup.date)}. ` : `${DIFFICULTIES[setup.difficulty].name} difficulty. `}${last > 0 ? `Saved after tide ${last}.${calm ? "" : ` If you leave now, tide ${sim.tide} starts over next time.`}` : "The first save is after tide 1."}</p>
      ${setup.mods.length ? this.mods(setup) : ""}
      <nav>${btn("resume", "Resume", { main: true })}${btn("record", "Record and goals")}${btn("settings", "Settings")}${btn("help", "How to play")}${btn("restart", "Restart")}${btn("quit", last > 0 ? "Save and leave" : "Leave")}</nav>
      ${this.goals(sim)}`;
  }
  private goals(sim: Sim | null): string {
    const list = closest(this.session.progress(sim), 3);
    return list.length ? `<section class="near"><h3>Closest goals</h3><ul class="goals">${list.map(({ a, value }) => `<li><div><b>${a.name}</b><span>${a.text}.${a.reward ? ` <em>Unlocks: ${rewardText(a.reward)}</em>` : ""}</span></div><small>${int(value)} of ${int(a.goal)}</small>${bar(value, a.goal)}</li>`).join("")}</ul></section>` : "";
  }

  private overHtml(r: RunResult): string {
    const daily = r.setup.kind === "daily", { tide } = r;
    const line = daily
      ? r.record ? (r.previous ? `New best for today. It was ${int(r.previous)}.` : "Your first score for today.") : `Your best today is ${int(r.previous)}.`
      : r.record ? (r.previous ? `New best on ${DIFFICULTIES[r.setup.difficulty].name}. It was tide ${r.previous}.` : `Your first ${DIFFICULTIES[r.setup.difficulty].name} run.`) : `Your best on ${DIFFICULTIES[r.setup.difficulty].name} is tide ${r.previous}.`;
    const cells: [string, string][] = [["Kills", int(r.kills)], ["Head-shot kills", int(r.heads)], ["Shots that hit", r.shots ? pct(r.hits / r.shots) : "None"], ["Points earned", int(r.points)], ["Boards", int(r.boards)], ["Time", clock(r.time)]];
    if (daily) cells.unshift(["Score", int(r.score)]);
    return `<h2>${r.outcome === "escaped" ? "You got out" : "The tide took you"}</h2><p>${r.outcome === "escaped" ? `The cutter took you off at tide ${tide}. Gravelight goes dark behind you.` : `You reached tide ${tide}.`} ${line}</p>
      <dl>${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      ${r.earned.length ? `<section class="near"><h3>Goals reached</h3><ul class="goals">${r.earned.map((a) => `<li class="got"><div><b>${a.name}</b><span>${a.text}.${a.reward ? ` <em>Unlocked: ${rewardText(a.reward)}</em>` : ""}</span></div></li>`).join("")}</ul></section>` : ""}
      <nav>${btn("again", "Try again", { main: true })}${daily ? "" : btn("run", "Change difficulty or kit")}${btn("quit", "Main menu")}</nav>
      ${this.goals(null)}`;
  }
}
