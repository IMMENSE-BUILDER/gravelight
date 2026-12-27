import { rayWorld } from "../sim/collide";
import { groundAt } from "../sim/map";
import type { Beat } from "../sim/objectives";
import type { Sim, SimEvent, Zombie } from "../sim/sim";
import { CombatAudio } from "./combat";
import { Score } from "./score";
import { Storm } from "./storm";
import { Synth, type Burst, type Tone } from "./synth";
import { growl, type Mood } from "./voice";

/** What makes one gun sound different from another. */
interface Report {
  /** Overall size, about 0.7 for a light gun to 1.6 for a heavy one. */
  weight: number;
  crack: number; body: number; tail: number;
  /** Seconds after the shot at which moving parts are heard. */
  clack: readonly number[];
}
const REPORT: Partial<Record<string, Report>> = {
  warden: { weight: 1, crack: 5200, body: 1500, tail: 0.6, clack: [0.045, 0.085] },
  harrier: { weight: 0.84, crack: 4300, body: 1150, tail: 0.38, clack: [0.035] },
  breaker: { weight: 1.5, crack: 3300, body: 780, tail: 1.05, clack: [0.31, 0.36, 0.52, 0.57] },
  longwatch: { weight: 1.6, crack: 4800, body: 700, tail: 1.3, clack: [0.38, 0.5, 0.66] },
  halyard: { weight: 1.05, crack: 5600, body: 1300, tail: 0.55, clack: [0.04] },
  capstan: { weight: 1.2, crack: 3000, body: 800, tail: 0.5, clack: [0.045] },
};
const VOICES = 7;

/** Every sound is synthesized here at runtime, so the game ships no audio files. */
export class Audio {
  private s: Synth | null = null;
  private readonly combat = new CombatAudio(this);
  private storm!: Storm;
  private score!: Score;
  private beat = 0;
  private groanIn = 2;
  private stepLen = 0;
  private foot = 1;
  private zombieSteps = 0;
  private tension = 0;
  private hot = 0;
  private readonly voices: number[] = [];
  private readonly spoke = new Map<number, number>();
  volume = { master: 0.8, sfx: 1, music: 0.7 };

  /** Browsers only allow this after a click. Tests may pass an offline context. */
  start(ctx?: BaseAudioContext): void {
    if (this.s) { this.suspend(false); return; }
    this.s = new Synth(ctx ?? new AudioContext());
    this.apply();
    this.storm = new Storm(this.s);
    this.score = new Score(this.s);
  }

  apply(): void {
    const s = this.s;
    if (!s) return;
    const t = s.now;
    s.master.gain.setTargetAtTime(this.volume.master, t, 0.05);
    s.sfx.gain.setTargetAtTime(this.volume.sfx, t, 0.05);
    s.weather.gain.setTargetAtTime(this.volume.sfx, t, 0.05);
    s.music.gain.setTargetAtTime(this.volume.music, t, 0.05);
  }

  suspend(on: boolean): void {
    const c = this.s?.ctx;
    if (c && "close" in c) void (on ? (c as AudioContext).suspend() : (c as AudioContext).resume());
  }

  // Entry points for sounds kept in other files. Call them only after `start`.
  out(pan = 0, gain = 1): AudioNode { return this.s!.out(pan, gain); }
  burst(to: AudioNode, b: Burst): void { this.s!.burst(to, b); }
  tone(to: AudioNode, o: Tone): void { this.s!.tone(to, o); }
  place(sim: Sim, x: number, z: number): { pan: number; gain: number } {
    const p = sim.player, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    return { pan: ((dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) / Math.max(1, d)) * 0.8, gain: 1 / (1 + d * d * 0.05) };
  }

  /** A spatial output at a point in the world, dulled when a wall is in the way. */
  private at(sim: Sim, x: number, z: number, gain: number, y = sim.player.y + 1.4): AudioNode {
    const p = sim.player, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    const hidden = d > 1 && rayWorld(p.x, p.y + 1.6, p.z, dx / d, 0, dz / d, d, sim.map.solids) < d - 0.3;
    return this.s!.point(x, y, z, gain * (hidden ? 0.62 : 1), hidden ? 900 : Math.max(2600, 15000 - d * 620));
  }

  private speak(sim: Sim, z: Zombie, mood: Mood): void {
    const s = this.s!, now = s.now;
    while (this.voices.length && this.voices[0] < now) this.voices.shift();
    if (this.voices.length >= VOICES && mood === "idle") return;
    const len = growl(s, this.at(sim, z.x, z.z, mood === "idle" ? 0.6 : 0.95, z.y + 1.6), mood, z.look);
    this.voices.push(now + len);
    this.voices.sort((a, b) => a - b);
    this.spoke.set(z.id, now + len);
  }

  private step(gain: number, to: AudioNode): void {
    const s = this.s!, wet = Math.random();
    s.tone(to, { f: 92 + Math.random() * 16, to: 48, gain: gain * 1.5, len: 0.085 });
    s.burst(to, { type: "lowpass", f: 520 + Math.random() * 240, to: 160, gain: gain * 1.4, len: 0.075 });
    s.burst(to, { f: 2300 + wet * 1500, q: 0.7, gain: gain * (0.12 + wet * 0.2), len: 0.05 + wet * 0.05, delay: 0.018, attack: 0.008 });
  }

  zombieStep(sim: Sim, x: number, z: number): void {
    if (!this.s) return;
    const d = Math.hypot(x - sim.player.x, z - sim.player.z), now = this.s.now;
    if (d > 9 || now - this.zombieSteps < 0.045) return;
    this.zombieSteps = now;
    const to = this.at(sim, x, z, 0.5, groundAt(sim.map, x, z) + 0.1);
    this.step(0.26, to);
    this.s.burst(to, { f: 1200, to: 480, q: 1.4, gain: 0.12, len: 0.13, attack: 0.05 });
  }

  /** A spent case landing. */
  casing(sim: Sim, x: number, z: number, big: boolean): void {
    if (!this.s) return;
    const to = this.at(sim, x, z, big ? 0.3 : 0.22, groundAt(sim.map, x, z) + 0.05), f = (big ? 1250 : 3300) * (0.9 + Math.random() * 0.25);
    for (const [i, d] of [0, 0.07 + Math.random() * 0.03].entries()) {
      this.s.tone(to, { f, gain: 0.3 / (1 + i), len: 0.07, delay: d });
      this.s.tone(to, { f: f * 2.36, gain: 0.16 / (1 + i), len: 0.05, delay: d });
      this.s.burst(to, { f: f * 1.6, q: 3, gain: 0.2 / (1 + i), len: 0.02, delay: d });
    }
  }

  thunder(delay: number): void { if (this.s) this.storm.thunder(delay); }

  private shot(e: Extract<SimEvent, { type: "shot" }>, sim: Sim): void {
    const s = this.s!, d = sim.held.def, v = 0.94 + Math.random() * 0.12;
    const r = REPORT[e.weapon] ?? { weight: Math.max(0.75, Math.min(1.7, 0.7 + d.recoil * 0.2)), crack: 4400, body: 1200, tail: 0.5, clack: [0.05] };
    const w = r.weight, to = s.hot();
    s.duck(0.25 + w * 0.22, 0.18 + w * 0.12);
    // Crack, chest punch, low thump, then the room answering.
    s.burst(to, { type: "highpass", f: r.crack * 0.55 * v, gain: 0.95 * w, len: 0.03, attack: 0.0006 });
    s.burst(to, { type: "lowpass", f: r.crack * 1.7 * v, to: 380, gain: 0.95 * w, len: 0.1 + w * 0.05, attack: 0.0008 });
    s.burst(to, { f: r.body * v, to: 210, q: 0.6, gain: 1.5 * w, len: 0.17 * w + 0.05, attack: 0.002 });
    s.tone(to, { f: (158 / w) * v, to: 37, gain: 0.8 * w, len: 0.13 + w * 0.09, attack: 0.001 });
    s.tone(to, { f: (310 / w) * v, to: 70, wave: "triangle", gain: 0.45 * w, len: 0.07, attack: 0.001 });
    s.burst(s.room(0.5), { type: "lowpass", f: 1900, to: 190, gain: 0.32 * w, len: r.tail, attack: 0.012, delay: 0.02 });
    for (const [i, t] of r.clack.entries()) {
      s.burst(s.out(0.12, 0.6), { f: i % 2 ? 2700 : 1750, q: 3.5, gain: 0.34, len: 0.035, delay: t });
      s.tone(s.out(0.12, 0.5), { f: i % 2 ? 540 : 390, wave: "triangle", gain: 0.16, len: 0.045, delay: t });
    }
    if (e.tier) {
      s.tone(to, { f: 1900 * v, to: 190, wave: "triangle", gain: 0.24, len: 0.24 });
      for (const f of [622, 932, 1398]) s.tone(s.room(0.6), { f: f * v, to: f * 0.97, gain: 0.05, len: 0.55, attack: 0.02 });
    }
  }

  handle(e: SimEvent, sim: Sim): void {
    const s = this.s;
    if (!s) return;
    if (e.type === "shot") this.hot = 1;
    if (this.combat.handle(e, sim)) {
      if (e.type === "shot") s.duck(0.45, 0.32);
      return;
    }
    const to = s.out();
    const click = (f: number, d: number, g = 0.3) => { s.burst(to, { f, q: 3, gain: g, len: 0.032, delay: d }); s.tone(to, { f: f * 0.24, to: f * 0.17, wave: "triangle", gain: g * 0.5, len: 0.05, delay: d }); };
    switch (e.type) {
      case "shot": this.shot(e, sim); break;
      case "dry": click(3300, 0, 0.2); click(2100, 0.03, 0.12); break;
      case "reload": {
        if (sim.held.def.perShell) { click(1300, 0.02, 0.16); break; }
        const l = sim.actionLen;
        s.burst(to, { f: 1500, to: 700, gain: 0.1, len: 0.2, attack: 0.08 });
        click(1900, 0.15 * l, 0.26); s.burst(to, { f: 900, to: 420, q: 1.5, gain: 0.2, len: 0.12, delay: 0.17 * l });
        click(1100, 0.6 * l, 0.26); click(760, 0.64 * l, 0.42); s.tone(to, { f: 170, to: 80, gain: 0.3, len: 0.07, delay: 0.64 * l });
        click(2300, 0.79 * l, 0.26); click(1500, 0.87 * l, 0.4);
        break;
      }
      case "shell": click(1500, 0.0, 0.24); click(950, 0.055, 0.3); s.tone(to, { f: 190, to: 110, gain: 0.16, len: 0.05, delay: 0.055 }); break;
      case "swap": s.burst(to, { f: 700, to: 1500, gain: 0.12, len: 0.17, attack: 0.06 }); click(1700, 0.16, 0.14); break;
      case "impact": {
        const o = this.at(sim, e.x, e.z, 0.5, e.y);
        s.burst(o, { f: 2100 + Math.random() * 2200, to: 800, q: 1.2, gain: 0.5, len: 0.06 });
        if (Math.random() < 0.22) s.tone(o, { f: 2600 + Math.random() * 1500, to: 900, gain: 0.07, len: 0.26 });
        break;
      }
      case "blood": {
        const o = this.at(sim, e.x, e.z, 0.6, e.y);
        s.burst(o, { type: "lowpass", f: 1300, to: 240, gain: 0.55, len: 0.09 });
        s.burst(o, { f: 900, to: 2300, q: 2.2, gain: 0.22, len: 0.07, delay: 0.015 });
        break;
      }
      case "hitmark":
        s.tone(to, { f: e.head ? 2100 : 1350, wave: "triangle", gain: e.kill ? 0.11 : 0.055, len: 0.04 });
        if (e.kill) { s.tone(to, { f: 128, to: 46, gain: 0.42, len: 0.14 }); if (e.head) for (const d of [0, 0.022, 0.04]) s.burst(to, { f: 2500 - d * 24000, q: 2.4, gain: 0.32, len: 0.035, delay: d }); }
        break;
      case "melee":
        s.burst(to, { f: 420, to: 1700, q: 1.3, gain: 0.3, len: 0.16, attack: 0.07 });
        if (e.hit) { s.burst(to, { type: "lowpass", f: 900, to: 130, gain: 0.95, len: 0.14, delay: 0.02 }); s.tone(to, { f: 140, to: 48, gain: 0.75, len: 0.16, delay: 0.02 }); s.burst(to, { f: 2100, q: 2, gain: 0.26, len: 0.04, delay: 0.03 }); }
        break;
      case "kill": {
        if (!e.zombie.headless) this.speak(sim, e.zombie, "die");
        const o = this.at(sim, e.zombie.x, e.zombie.z, 0.7, e.zombie.y + 0.2);
        s.tone(o, { f: 96, to: 42, gain: 0.6, len: 0.16, delay: 0.6 });
        s.burst(o, { type: "lowpass", f: 620, to: 150, gain: 0.5, len: 0.2, delay: 0.6 });
        break;
      }
      case "swing": {
        // A swing at a window reports the window, and crowding can nudge the attacker, so take the nearest.
        let z: Zombie | null = null, near = 2.5;
        for (const q of sim.zombies) { const d = Math.hypot(q.x - e.x, q.z - e.z); if (q.state !== "dead" && d < near) { near = d; z = q; } }
        if (z) this.speak(sim, z, "attack");
        s.burst(this.at(sim, e.x, e.z, 0.6), { f: 380, to: 1200, q: 1.2, gain: 0.35, len: 0.24, attack: 0.14, delay: 0.22 });
        break;
      }
      case "hurt":
        s.duck(0.5, 0.5);
        s.tone(to, { f: 120, to: 40, gain: 0.95, len: 0.3 }); s.burst(to, { type: "lowpass", f: 1300, to: 170, gain: 0.7, len: 0.18 });
        s.tone(to, { f: 2950, gain: 0.02, len: 1.1, attack: 0.05 });
        break;
      case "board": {
        const w = sim.map.windows[e.window], o = this.at(sim, w.x, w.z, 1);
        if (e.up) for (const d of [0, 0.12, 0.23]) { s.burst(o, { f: 1500, q: 2.2, gain: 0.5, len: 0.05, delay: d }); s.tone(o, { f: 260, to: 150, wave: "triangle", gain: 0.5, len: 0.07, delay: d }); }
        else {
          s.tone(o, { f: 190, to: 70, wave: "triangle", gain: 0.6, len: 0.14 });
          for (let i = 0; i < 6; i++) s.burst(o, { f: 700 + Math.random() * 1900, q: 2.5, gain: 0.55 - i * 0.06, len: 0.04 + Math.random() * 0.03, delay: i * 0.022 + Math.random() * 0.012 });
          s.burst(o, { type: "lowpass", f: 500, gain: 0.35, len: 0.16, delay: 0.32 });
        }
        break;
      }
      case "door":
        s.burst(to, { type: "lowpass", f: 260, gain: 0.55, len: 1.3, attack: 0.12 });
        s.tone(to, { f: 61, to: 88, wave: "sawtooth", gain: 0.1, len: 1.25, attack: 0.1 });
        for (const f of [412, 655, 1130]) s.tone(s.room(0.4), { f, to: f * 1.18, wave: "sawtooth", gain: 0.012, len: 0.9, attack: 0.3, delay: 0.15 });
        s.burst(to, { f: 420, to: 160, gain: 0.95, len: 0.26, delay: 1.25 }); s.tone(to, { f: 84, to: 40, gain: 0.7, len: 0.3, delay: 1.25 });
        break;
      case "objective": this.cue(e.beat, to); break;
      case "trap":
        s.burst(to, { f: e.on ? 700 : 1600, to: e.on ? 2600 : 200, q: 1.4, gain: 0.4, len: 0.35 });
        if (e.on) for (let i = 0; i < 14; i++) s.burst(to, { type: "highpass", f: 2400 + Math.random() * 2600, gain: 0.12, len: 0.12 + Math.random() * 0.2, delay: 0.2 + i * 0.4 });
        break;
      case "escaped": for (const [i, f] of [196, 247, 294, 392, 494].entries()) s.tone(to, { f, wave: "triangle", gain: 0.16, len: 4, attack: 0.5, delay: i * 0.4 }); break;
      case "buy": click(1400, 0, 0.22); for (const [i, f] of [440, 659].entries()) s.tone(s.room(0.4), { f, wave: "triangle", gain: 0.13, len: 0.24, delay: 0.05 + i * 0.075 }); break;
      case "denied": for (const d of [0, 0.11]) s.tone(to, { f: 146, to: 118, wave: "triangle", gain: 0.24, len: 0.09, delay: d }); break;
      case "perk": this.score.sting([146.8, 220, 293.7, 440], 0.1, 1.3); s.burst(to, { f: 700, to: 2600, q: 1.5, gain: 0.12, len: 0.6, attack: 0.3 }); break;
      case "upgrade": s.burst(to, { type: "lowpass", f: 200, to: 3800, gain: 0.35, len: 0.8, attack: 0.65 }); this.score.sting([146.8, 233, 311, 466, 622, 932], 0.075, 1.6); s.tone(to, { f: 70, to: 35, gain: 0.7, len: 0.7, delay: 0.45 }); break;
      case "drop":
        this.score.sting([293.7, 349.2, 440, 587.3], 0.055, 1);
        if (e.drop === "flare") { s.duck(0.8, 1.2); s.burst(to, { type: "lowpass", f: 2400, to: 45, gain: 1.2, len: 1.9 }); s.tone(to, { f: 88, to: 24, gain: 1, len: 1.5 }); }
        break;
      case "revive": s.tone(to, { f: 73, to: 294, gain: 0.45, len: 1.2, attack: 0.3 }); this.score.sting([220, 293.7, 440], 0.16, 1.4); break;
      case "tide": this.horn(e.tide); this.score.wave(true); break;
      case "ebb": this.score.wave(false); this.score.sting([146.8, 174.6, 220, 261.6], 0.34, 3.2); break;
      case "death": s.duck(0.7, 2.5); s.tone(to, { f: 98, to: 24, wave: "triangle", gain: 0.7, len: 2.8 }); s.burst(to, { type: "lowpass", f: 700, to: 45, gain: 0.8, len: 2.4 }); this.score.wave(false); break;
    }
  }

  private cue(beat: Beat, to: AudioNode): void {
    const chime = (notes: number[], len: number, gap: number) => { for (const [i, f] of notes.entries()) this.tone(to, { f, wave: "triangle", gain: 0.17, len, delay: i * gap }); };
    switch (beat) {
      case "fuse": chime([880, 1175], 0.3, 0.08); break;
      case "power": this.tone(to, { f: 38, to: 98, wave: "sawtooth", gain: 0.2, len: 2.4, attack: 0.8 }); this.burst(to, { f: 900, gain: 0.7, len: 0.2 }); chime([294, 440, 587], 1.2, 0.2); break;
      case "winch": this.tone(to, { f: 60, to: 92, wave: "sawtooth", gain: 0.14, len: 3, attack: 0.4 }); for (let i = 0; i < 12; i++) this.burst(to, { f: 1300, q: 3, gain: 0.25, len: 0.05, delay: i * 0.22 }); break;
      case "call": this.burst(to, { f: 1800, q: 0.6, gain: 0.25, len: 1.6, attack: 0.1 }); for (const [i, l] of [0.08, 0.08, 0.26, 0.08, 0.26].entries()) this.tone(to, { f: 760, gain: 0.14, len: l, delay: 0.3 + i * 0.26 }); break;
      case "beacon": this.burst(to, { f: 400, to: 1500, q: 0.5, gain: 0.6, len: 0.7, attack: 0.12 }); break;
      case "gust": this.burst(to, { f: 900, to: 180, q: 0.6, gain: 0.5, len: 1.1, attack: 0.3 }); break;
      case "aerial": chime([392, 494, 659], 1, 0.12); break;
      case "inbound": case "docked": case "sail":
        for (const d of beat === "docked" ? [0, 0.9] : [0]) for (const f of [147, 185]) this.tone(to, { f, wave: "sawtooth", gain: 0.09, len: beat === "docked" ? 0.8 : 2, attack: 0.12, delay: d });
    }
  }

  /** The station foghorn announces each tide. */
  private horn(tide: number): void {
    const s = this.s!, to = s.room(0.8, 0.85), len = 3.1;
    for (const [f, g] of [[55, 0.3], [55.6, 0.22], [82.4, 0.16], [110.6, 0.1], [165, 0.05]]) s.tone(to, { f: f * 0.93, to: f, wave: "sawtooth", gain: g * 0.55, len, attack: 0.3 });
    if (tide >= 8) for (const f of [116.5, 174.6]) s.tone(to, { f, to: f * 1.03, wave: "sawtooth", gain: 0.05, len: 2.6, attack: 0.9 });
    s.burst(to, { type: "lowpass", f: 380, gain: 0.3, len, attack: 0.3 });
    s.tone(to, { f: 55 * 0.8, to: 30, wave: "sawtooth", gain: 0.12, len: 0.7, attack: 0.05, delay: len - 0.1 });
  }

  update(dt: number, sim: Sim, playing: boolean): void {
    const s = this.s;
    if (!s) return;
    const p = sim.player;
    s.listen(p.x, p.y + 1.6, p.z, p.yaw);
    let near = 0;
    if (playing) for (const z of sim.zombies) if (z.state !== "dead") { const d = Math.hypot(z.x - p.x, z.z - p.z); near += d < 3 ? 1.6 : d < 7 ? 1 : d < 14 ? 0.4 : 0.1; }
    this.hot = Math.max(0, this.hot - dt * 0.22);
    const want = playing ? Math.min(1, near / 10 + (1 - p.hp / sim.maxHp) * 0.35 + this.hot * 0.18) : 0;
    // Tension climbs quickly and lets go slowly, so the music does not flicker.
    this.tension += (want - this.tension) * (1 - Math.exp(-dt * (want > this.tension ? 0.9 : 0.28)));
    this.score.update(this.tension, playing && !p.dead, sim.furyT > 0);
    this.storm.update(dt);
    if (!playing || p.dead) return;
    this.combat.update(dt, sim, s.music);
    this.beat -= dt;
    if (p.hp < sim.maxHp * 0.5 && this.beat <= 0) {
      this.beat = 0.55 + (p.hp / sim.maxHp) * 0.5;
      s.tone(s.out(), { f: 58, to: 36, gain: 0.75, len: 0.14 });
      s.tone(s.out(), { f: 50, to: 32, gain: 0.5, len: 0.14, delay: 0.17 });
    }
    this.stepLen -= p.moving * dt;
    if (p.moving > 0.8 && this.stepLen <= 0) { this.stepLen = p.sprinting ? 2.1 : 1.65; this.foot = -this.foot; this.step(p.sprinting ? 0.26 : 0.16, s.out(this.foot * 0.14)); }
    this.groanIn -= dt;
    if (this.groanIn <= 0) {
      const now = s.now, awake = sim.zombies.filter((z) => z.state !== "dead" && (this.spoke.get(z.id) ?? 0) < now - 1.2);
      this.groanIn = (0.5 + Math.random() * 1.7) / (1 + awake.length * 0.05);
      // Nearer zombies speak more often, which also warns of one behind the player.
      let best: Zombie | null = null, score = 0;
      for (const z of awake) { const k = Math.random() / (2 + Math.hypot(z.x - p.x, z.z - p.z)); if (k > score) { score = k; best = z; } }
      if (best) this.speak(sim, best, best.state === "rise" ? "rise" : best.gait === "sprint" ? "sprint" : "idle");
      if (this.spoke.size > 80) for (const [id, t] of this.spoke) if (t < now - 10) this.spoke.delete(id);
    }
  }
}
