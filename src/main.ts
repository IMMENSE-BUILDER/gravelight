import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import { Audio } from "./audio/audio";
import { Input } from "./input/input";
import { View } from "./render/view";
import { loadLayout } from "./input/bindings";
import { COLOURS } from "./progress/achievements";
import { Session } from "./progress/session";
import { Tutorial } from "./progress/tutorial";
import { STEP } from "./sim/balance";
import { utcDate } from "./sim/rules";
import { Sim } from "./sim/sim";
import { CombatHud } from "./ui/combat-hud";
import { Hud } from "./ui/hud";
import { Markers, worldLabels, type Mark } from "./ui/markers";
import { Menu, rewardText } from "./ui/menu";
import { loadSettings, local, saveSettings, type Settings } from "./ui/store";
import "./ui/style.css";

const $ = (id: string) => document.getElementById(id)!;
const settings = loadSettings();
const session = new Session(local);
const audio = new Audio();
const hud = new Hud($("hud"));
const combatHud = new CombatHud($("hud"));
const markers = new Markers($("marks"));
let state: "menu" | "playing" | "paused" | "over" = "menu";
let sim = new Sim(1);
let lesson: Tutorial | null = null;
let view: View;
let input: Input;

function apply(s: Settings, quality = true): void {
  input.sensitivity = s.sensitivity;
  input.padSensitivity = s.padSensitivity;
  input.invertY = s.invertY;
  input.southpaw = s.southpaw;
  input.keys = s.keys;
  input.padMap = s.pad;
  input.aimToggle = s.aimMode === "toggle";
  input.sprintToggle = s.sprintMode === "toggle";
  input.assist = s.assist;
  view.fov = s.fov;
  view.shakeScale = s.shake;
  view.still = !s.motion;
  view.level.flashScale = s.flashes ? 1 : 0;
  hud.subtitles = s.subtitles;
  const root = document.documentElement, look = session.profile.look;
  root.style.setProperty("--hud", String(s.hudScale * s.textScale));
  root.style.setProperty("--text", String(s.textScale));
  root.style.setProperty("--tb", String(s.touchScale));
  root.style.setProperty("--accent", s.safeColours ? "" : (COLOURS[look.colour] ?? COLOURS.brass).hex);
  root.classList.toggle("safe", s.safeColours);
  root.classList.toggle("still", !s.motion);
  $("cross").dataset.r = look.reticle;
  audio.volume = { master: s.master, sfx: s.sfx, music: s.music };
  audio.apply();
  if (quality) view.setQuality(s.quality);
}

/** Puts a fresh or restored simulation on screen. */
function stage(next: Sim): void {
  sim = next;
  bank = 0;
  view.reset(sim);
  combatHud.reset();
  for (const d of sim.map.doors) if (sim.openDoors.has(d.id)) view.level.openDoor(d.id);
  sim.barriers.forEach((b, i) => view.level.board(i, b.boards));
}
function begin(next: Sim, yaw = next.map.spawn.yaw): void {
  lesson = null;
  stage(next);
  input.yaw = yaw;
  input.pitch = 0;
  enter();
}
const newSeed = () => (Math.random() * 2 ** 32) >>> 0;

let quality = settings.quality;
const menu = new Menu($("menu"), settings, session, {
  start: (d, k) => begin(session.start(d, k, newSeed())),
  daily: () => begin(session.startDaily(utcDate(Date.now()))),
  load(k) {
    const s = session.resume(k);
    if (s) begin(s, s.player.yaw);
    else menu.show("main");
  },
  tutorial() {
    const t = new Tutorial();
    begin(t.sim);
    lesson = t;
  },
  restart() {
    if (lesson) return this.tutorial();
    const old = session.setup ?? last;
    if (session.setup) session.finish(sim, "left");
    if (old?.kind === "daily") begin(session.startDaily(old.date));
    else begin(session.start(old?.difficulty ?? "standard", old?.kit ?? "keeper", newSeed()));
  },
  resume: () => enter(),
  quit() {
    session.save(sim);
    if (lesson) { session.profile.tutorial = true; session.persist(); }
    leave();
    menu.show("main");
  },
  change(s) {
    session.blocked = !saveSettings(s);
    apply(s, s.quality !== quality);
    quality = s.quality;
  },
});
session.onEarn = (a) => hud.toast("Goal reached", a.name, a.reward ? `Unlocked: ${rewardText(a.reward)}` : a.text);

/** Drops the current run and shows the empty station behind the menu. */
function leave(): void {
  state = "menu";
  lesson = null;
  session.setup = null;
  hud.show(false);
  hud.task(null, input.device);
  markers.show([], view.camera);
  input.setActive(false);
  stage(new Sim(1));
}

function enter(): void {
  state = "playing";
  audio.start();
  menu.hide();
  hud.show(true);
  input.setActive(true);
  input.lock();
}

function pause(): void {
  if (state !== "playing" || sim.player.dead || overIn > 0) return;
  state = "paused";
  session.save(sim);
  hud.show(false);
  markers.show([], view.camera);
  input.setActive(false);
  menu.showPause(sim, !!lesson);
}

let lastT = 0, bank = 0, clock = 0, overIn = 0, last = session.setup, result: ReturnType<Session["finish"]> = null;
function end(outcome: "died" | "escaped"): void {
  overIn = outcome === "died" ? 2.4 : 5.5;
  last = session.setup;
  result = session.finish(sim, outcome);
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(0.25, (now - lastT) / 1000), dt = Math.min(0.1, real);
  lastT = now;
  clock += dt;
  const asked = input.poll(dt, sim);
  if (state !== "playing") menu.nav(asked);
  if (state === "playing") {
    bank += dt * settings.speed;
    while (bank >= STEP) {
      bank -= STEP;
      view.mark(sim);
      sim.step(input.read());
      for (const e of sim.events) {
        view.handle(e, sim);
        audio.handle(e, sim);
        hud.handle(e);
        combatHud.handle(e);
        session.handle(e, sim);
        if (overIn > 0) continue;
        if (e.type === "death") end("died");
        else if (e.type === "escaped") end("escaped");
      }
      lesson?.update(STEP, sim.events);
      sim.events.length = 0;
    }
    hud.update(dt, sim, innerHeight, view.camera.fov);
    combatHud.update(dt, sim);
    hud.task(lesson, input.device);
    hud.hint(input.device === "keys" && !input.touch && !input.locked ? "Click to look around" : "");
    if (lesson?.finished) {
      session.profile.tutorial = true;
      session.persist();
      leave();
      menu.show("taught");
    } else if (overIn > 0 && (overIn -= dt) <= 0) {
      state = "over";
      input.setActive(false);
      hud.show(false);
      markers.show([], view.camera);
      if (result) menu.showOver(result);
      else menu.show("main");
    }
  }
  if (state !== "paused") {
    audio.update(dt, sim, state === "playing");
    view.draw(dt, clock, sim, bank / STEP, input.yaw, input.pitch, state !== "menu");
    view.adapt(real);
    if (state === "playing") {
      const marks: Mark[] = settings.labels ? worldLabels(sim) : [], spot = lesson?.spot;
      if (spot) marks.push({ ...spot, kind: "goal", pin: true });
      markers.show(marks, view.camera);
    }
  }
}

async function boot(): Promise<void> {
  menu.progress("Lighting the lamp…");
  await document.fonts.load("600 40px 'Barlow Condensed'").catch(() => {});
  void loadLayout();
  await new Promise((r) => setTimeout(r, 30));
  view = new View($("game"), sim);
  view.combat.foes.onStep = (x, z) => audio.zombieStep(sim, x, z);
  view.crew.onStep = (x, z) => audio.zombieStep(sim, x, z);
  view.fx.onCase = (x, z, big) => audio.casing(sim, x, z, big);
  view.level.onThunder = (d) => audio.thunder(d);
  input = new Input(view.gl.domElement);
  input.onPause = pause;
  menu.input = input;
  hud.label = (b) => input.label(b);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
    audio.suspend(document.hidden);
  });
  addEventListener("storage", (e) => session.sync(e.key));
  addEventListener("pagehide", () => session.save(sim));
  apply(settings);
  view.combat.warm(true);
  await view.gl.compileAsync(view.scene, view.camera);
  view.combat.warm(false);
  menu.show("main");
  requestAnimationFrame((t) => { lastT = t; frame(t); });
}

if (import.meta.env.DEV)
  Object.assign(window, { gravelight: { get sim() { return sim; }, get view() { return view; }, get input() { return input; }, get session() { return session; }, get lesson() { return lesson; } } });

boot().catch((e) => {
  console.error(e);
  menu.progress("This browser could not start 3D graphics. Turn on hardware acceleration, then reload.");
});
