import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import { Audio } from "./audio/audio";
import { Input } from "./input/input";
import { View } from "./render/view";
import { STEP } from "./sim/balance";
import { Sim } from "./sim/sim";
import { CombatHud } from "./ui/combat-hud";
import { Hud } from "./ui/hud";
import { Menu } from "./ui/menu";
import { loadSettings, recordRun, saveSettings, type Settings } from "./ui/store";
import "./ui/style.css";

const $ = (id: string) => document.getElementById(id)!;
const settings = loadSettings();
const audio = new Audio();
const hud = new Hud($("hud"));
const combatHud = new CombatHud($("hud"));
let state: "menu" | "playing" | "paused" | "over" = "menu";
let sim = new Sim(1);
let view: View;
let input: Input;

function apply(s: Settings, quality = true): void {
  input.sensitivity = s.sensitivity;
  input.invertY = s.invertY;
  view.fov = s.fov;
  view.shakeScale = s.shake;
  view.level.flashScale = s.flashes ? 1 : 0;
  hud.subtitles = s.subtitles;
  document.documentElement.style.setProperty("--hud", String(s.hudScale));
  audio.volume = { master: s.master, sfx: s.sfx, music: s.music };
  audio.apply();
  if (quality) view.setQuality(s.quality);
}

let quality = settings.quality;
const menu = new Menu($("menu"), settings, {
  play() {
    audio.start();
    sim = new Sim((Math.random() * 2 ** 32) >>> 0);
    view.reset(sim);
    combatHud.reset();
    input.yaw = sim.map.spawn.yaw;
    input.pitch = 0;
    enter();
  },
  resume: () => enter(),
  quit() {
    state = "menu";
    sim = new Sim(1);
    view.reset(sim);
    hud.show(false);
    menu.show("main");
  },
  change(s) {
    saveSettings(s);
    apply(s, s.quality !== quality);
    quality = s.quality;
  },
});

function enter(): void {
  state = "playing";
  audio.start();
  menu.hide();
  hud.show(true);
  input.setActive(true);
  input.lock();
}

function pause(): void {
  if (state !== "playing") return;
  state = "paused";
  input.setActive(false);
  menu.show("pause");
}

let last = 0, bank = 0, clock = 0, overIn = 0, record = false;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(0.25, (now - last) / 1000), dt = Math.min(0.1, real);
  last = now;
  clock += dt;
  if (input.poll(dt, sim) && state !== "playing" && menu.screen !== "settings" && menu.screen !== "controls") $("menu").querySelector<HTMLElement>("button.main")?.click();
  if (state === "playing") {
    bank += dt;
    while (bank >= STEP) {
      bank -= STEP;
      view.mark(sim);
      sim.step(input.read());
      for (const e of sim.events) {
        view.handle(e, sim);
        audio.handle(e, sim);
        hud.handle(e, input.device);
        combatHud.handle(e);
        if (e.type === "death" || e.type === "escaped") {
          overIn = e.type === "death" ? 2.4 : 5.5;
          record = recordRun({ tide: sim.tide, kills: sim.player.kills, points: sim.player.earned });
        }
      }
      sim.events.length = 0;
    }
    hud.update(dt, sim, input.device, innerHeight, view.camera.fov);
    combatHud.update(dt, sim);
    if ((sim.player.dead || sim.escaped) && (overIn -= dt) <= 0) {
      state = "over";
      input.setActive(false);
      hud.show(false);
      menu.show(sim.escaped ? "won" : "over", sim, record);
    }
  }
  if (state !== "paused") {
    audio.update(dt, sim, state === "playing");
    view.draw(dt, clock, sim, bank / STEP, input.yaw, input.pitch, state !== "menu");
    view.adapt(real);
  }
}

async function boot(): Promise<void> {
  menu.progress("Lighting the lamp…");
  await document.fonts.load("600 40px 'Barlow Condensed'").catch(() => {});
  await new Promise((r) => setTimeout(r, 30));
  view = new View($("game"), sim);
  view.combat.foes.onStep = (x, z) => audio.zombieStep(sim, x, z);
  view.crew.onStep = (x, z) => audio.zombieStep(sim, x, z);
  view.level.onThunder = (d) => audio.thunder(d);
  input = new Input(view.gl.domElement);
  input.onPause = pause;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
    audio.suspend(document.hidden);
  });
  apply(settings);
  view.combat.warm(true);
  await view.gl.compileAsync(view.scene, view.camera);
  view.combat.warm(false);
  menu.show("main");
  requestAnimationFrame((t) => { last = t; frame(t); });
}

if (import.meta.env.DEV)
  Object.assign(window, { gravelight: { get sim() { return sim; }, get view() { return view; }, get input() { return input; } } });

boot().catch((e) => {
  console.error(e);
  menu.progress("This browser could not start 3D graphics. Turn on hardware acceleration, then reload.");
});
