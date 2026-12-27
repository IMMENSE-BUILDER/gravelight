import type { Beat } from "../sim/objectives";
import type { Sim, SimEvent } from "../sim/sim";
import { CombatAudio } from "./combat";

interface Burst { type?: BiquadFilterType; f: number; to?: number; q?: number; gain: number; len: number; attack?: number; delay?: number }
interface Tone { f: number; to?: number; wave?: OscillatorType; gain: number; len: number; attack?: number; delay?: number }

/** Every sound is synthesized here at runtime, so the game ships no audio files. */
export class Audio {
  private ctx: AudioContext | null = null;
  private readonly combat = new CombatAudio(this);
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private wet!: ConvolverNode;
  private noise!: AudioBuffer;
  private drone: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private beat = 0;
  private groanIn = 2;
  private stepLen = 0;
  volume = { master: 0.8, sfx: 1, music: 0.7 };

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -14;
    squash.ratio.value = 5;
    this.master.connect(squash).connect(c.destination);
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.wet = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 1.3, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3.2);
    }
    this.wet.buffer = ir;
    const send = c.createGain();
    send.gain.value = 0.2;
    this.wet.connect(send).connect(this.sfx);
    this.apply();
    this.weather();
    this.score();
  }

  apply(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volume.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volume.sfx, t, 0.05);
    this.music.gain.setTargetAtTime(this.volume.music, t, 0.05);
  }

  suspend(on: boolean): void {
    if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume());
  }

  out(pan = 0, gain = 1): AudioNode {
    const g = this.ctx!.createGain(), p = this.ctx!.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    p.connect(this.sfx);
    p.connect(this.wet);
    return g;
  }

  private env(gain: number, len: number, attack: number, at: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    return g;
  }

  burst(to: AudioNode, b: Burst): void {
    const c = this.ctx!, at = c.currentTime + (b.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = this.noise;
    f.type = b.type ?? "bandpass";
    f.frequency.setValueAtTime(b.f, at);
    if (b.to) f.frequency.exponentialRampToValueAtTime(b.to, at + b.len);
    f.Q.value = b.q ?? 0.8;
    s.connect(f).connect(this.env(b.gain, b.len, b.attack ?? 0.002, at)).connect(to);
    s.start(at, Math.random() * 1.2);
    s.stop(at + b.len + 0.02);
  }

  tone(to: AudioNode, o: Tone): void {
    const c = this.ctx!, at = c.currentTime + (o.delay ?? 0), s = c.createOscillator();
    s.type = o.wave ?? "sine";
    s.frequency.setValueAtTime(o.f, at);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, at + o.len);
    s.connect(this.env(o.gain, o.len, o.attack ?? 0.003, at)).connect(to);
    s.start(at);
    s.stop(at + o.len + 0.02);
  }

  private loop(filter: BiquadFilterType, freq: number, gain: number, wobble: number, rate: number): void {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), a = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = filter;
    f.frequency.value = freq;
    g.gain.value = gain;
    l.frequency.value = rate;
    a.gain.value = wobble;
    l.connect(a).connect(f.frequency);
    s.connect(f).connect(g).connect(this.sfx);
    s.start();
    l.start();
  }

  private weather(): void {
    this.loop("bandpass", 420, 0.05, 190, 0.09);
    this.loop("highpass", 4200, 0.012, 500, 0.21);
    this.loop("lowpass", 130, 0.12, 60, 0.13);
  }

  private score(): void {
    const c = this.ctx!, gain = c.createGain(), filter = c.createBiquadFilter();
    gain.gain.value = 0.05;
    filter.type = "lowpass";
    filter.frequency.value = 180;
    filter.Q.value = 3;
    for (const [f, d] of [[36.7, 0], [36.7, 7], [55, -5], [77.8, 4]]) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(filter);
      o.start();
    }
    filter.connect(gain).connect(this.music);
    this.drone = { gain, filter };
  }

  place(sim: Sim, x: number, z: number): { pan: number; gain: number } {
    const p = sim.player, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    return { pan: ((dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) / Math.max(1, d)) * 0.8, gain: 1 / (1 + d * d * 0.05) };
  }

  groan(sim: Sim, x: number, z: number, mood: "idle" | "attack" | "sprint" | "die"): void {
    if (!this.ctx) return;
    const c = this.ctx, at = c.currentTime, s = this.place(sim, x, z), to = this.out(s.pan, s.gain * (mood === "idle" ? 0.55 : 0.85));
    const len = mood === "attack" ? 0.55 : mood === "die" ? 0.75 : mood === "sprint" ? 0.9 : 1.1 + Math.random() * 0.8;
    const base = (mood === "sprint" ? 165 : mood === "attack" ? 120 : 82) * (0.85 + Math.random() * 0.35);
    const o = c.createOscillator(), wob = c.createOscillator(), wg = c.createGain(), e = this.env(0.5, len, len * 0.25, at);
    o.type = "sawtooth";
    o.frequency.setValueAtTime(base, at);
    o.frequency.linearRampToValueAtTime(base * (mood === "attack" || mood === "sprint" ? 1.5 : 1.15), at + len * 0.4);
    o.frequency.linearRampToValueAtTime(base * 0.62, at + len);
    wob.frequency.value = 23 + Math.random() * 14;
    wg.gain.value = base * 0.2;
    wob.connect(wg).connect(o.frequency);
    for (const [f, k] of [[480, 0.7], [1050, 0.35], [2300, 0.12]]) {
      const b = c.createBiquadFilter(), g = c.createGain();
      b.type = "bandpass";
      b.frequency.setValueAtTime(f * 0.8, at);
      b.frequency.linearRampToValueAtTime(f * 1.15, at + len * 0.4);
      b.frequency.linearRampToValueAtTime(f * 0.7, at + len);
      b.Q.value = 6;
      g.gain.value = k;
      o.connect(b).connect(g).connect(e);
    }
    e.connect(to);
    o.start(at); wob.start(at);
    o.stop(at + len + 0.05); wob.stop(at + len + 0.05);
    this.burst(to, { f: 700, to: 380, q: 1.5, gain: 0.12, len, attack: len * 0.3 });
  }

  step(gain: number, pan = 0): void {
    if (!this.ctx) return;
    const to = this.out(pan, gain);
    this.burst(to, { type: "lowpass", f: 260 + Math.random() * 120, gain: 0.8, len: 0.09 });
    this.burst(to, { f: 2200, gain: 0.1, len: 0.05, delay: 0.015 });
  }

  zombieStep(sim: Sim, x: number, z: number): void {
    const s = this.place(sim, x, z);
    if (s.gain > 0.25) this.step(s.gain * 0.22, s.pan);
  }

  thunder(delay: number): void {
    if (!this.ctx) return;
    const to = this.out(Math.random() - 0.5, 0.9);
    this.burst(to, { type: "lowpass", f: 420, to: 60, gain: 0.7, len: 3.4, attack: 0.05, delay });
    this.burst(to, { type: "lowpass", f: 160, to: 45, gain: 0.8, len: 4.6, attack: 0.5, delay: delay + 0.2 });
  }

  handle(e: SimEvent, sim: Sim): void {
    if (!this.ctx || this.combat.handle(e, sim)) return;
    const to = this.out();
    switch (e.type) {
      case "shot": {
        const k = e.weapon === "breaker" ? 1.5 : e.weapon === "harrier" ? 0.75 : 1;
        this.burst(to, { type: "lowpass", f: 5200, to: 420, gain: 0.75 * Math.min(1.1, k), len: 0.13 + k * 0.06 });
        this.burst(to, { f: 1500, to: 300, q: 0.5, gain: 0.32, len: 0.32 * k, delay: 0.012 });
        this.tone(to, { f: 170 / k, to: 42, gain: 0.7 * Math.min(1.2, k), len: 0.12 + k * 0.05 });
        if (e.tier) this.tone(to, { f: 1500, to: 240, wave: "square", gain: 0.07, len: 0.16 });
        if (e.weapon === "breaker") for (const d of [0.34, 0.5]) this.burst(to, { f: 1900, q: 2, gain: 0.28, len: 0.06, delay: d });
        break;
      }
      case "dry": this.burst(to, { f: 3200, q: 4, gain: 0.25, len: 0.03 }); break;
      case "reload":
        if (sim.held.def.perShell) break;
        for (const [d, f] of [[0.2, 1500], [0.6, 1100], [0.68, 2100], [0.85, 2600]]) this.burst(to, { f, q: 2.5, gain: 0.3, len: 0.05, delay: d * sim.actionLen });
        break;
      case "shell": this.burst(to, { f: 1700, q: 3, gain: 0.32, len: 0.05 }); this.burst(to, { f: 900, q: 3, gain: 0.2, len: 0.05, delay: 0.05 }); break;
      case "swap": this.burst(to, { f: 900, to: 1800, gain: 0.16, len: 0.14 }); break;
      case "impact": this.burst(this.out(0, 0.35), { f: 2600 + Math.random() * 1500, q: 2, gain: 0.2, len: 0.06 }); break;
      case "hitmark": this.tone(to, { f: e.head ? 1900 : 1250, wave: "triangle", gain: e.kill ? 0.16 : 0.07, len: 0.05 }); if (e.kill) this.burst(to, { type: "lowpass", f: 900, to: 160, gain: 0.4, len: 0.16 }); break;
      case "melee": this.burst(to, { f: 900, to: 2600, q: 1.5, gain: 0.2, len: 0.12 }); if (e.hit) this.burst(to, { type: "lowpass", f: 700, to: 120, gain: 0.7, len: 0.16, delay: 0.02 }); break;
      case "kill": this.groan(sim, e.zombie.x, e.zombie.z, "die"); break;
      case "swing": this.groan(sim, e.x, e.z, "attack"); break;
      case "hurt": this.tone(to, { f: 130, to: 50, gain: 0.8, len: 0.25 }); this.burst(to, { type: "lowpass", f: 1000, to: 200, gain: 0.5, len: 0.2 }); break;
      case "board": {
        const w = sim.map.windows[e.window], s = this.place(sim, w.x, w.z), o = this.out(s.pan, s.gain);
        if (e.up) for (const d of [0, 0.13]) this.burst(o, { f: 1300, q: 2, gain: 0.55, len: 0.06, delay: d });
        else { this.burst(o, { f: 900, to: 300, q: 0.7, gain: 0.9, len: 0.2 }); for (const d of [0.05, 0.11]) this.burst(o, { f: 1800, q: 1.5, gain: 0.4, len: 0.05, delay: d }); }
        break;
      }
      case "door": this.burst(to, { type: "lowpass", f: 300, gain: 0.5, len: 1.3, attack: 0.1 }); this.tone(to, { f: 74, to: 110, wave: "sawtooth", gain: 0.1, len: 1.2, attack: 0.1 }); this.burst(to, { f: 500, gain: 0.7, len: 0.2, delay: 1.25 }); break;
      case "objective": this.cue(e.beat, to); break;
      case "trap":
        this.burst(to, { f: e.on ? 700 : 1600, to: e.on ? 2600 : 200, q: 1.4, gain: 0.4, len: 0.35 });
        if (e.on) for (let i = 0; i < 14; i++) this.burst(to, { type: "highpass", f: 2400 + Math.random() * 2600, gain: 0.12, len: 0.12 + Math.random() * 0.2, delay: 0.2 + i * 0.4 });
        break;
      case "escaped": for (const [i, f] of [196, 247, 294, 392, 494].entries()) this.tone(to, { f, wave: "triangle", gain: 0.16, len: 4, attack: 0.5, delay: i * 0.4 }); break;
      case "buy": for (const [i, f] of [523, 784].entries()) this.tone(to, { f, wave: "triangle", gain: 0.16, len: 0.18, delay: i * 0.07 }); break;
      case "denied": this.tone(to, { f: 160, to: 120, wave: "square", gain: 0.09, len: 0.18 }); break;
      case "perk": for (const [i, f] of [196, 294, 392, 587].entries()) this.tone(to, { f, wave: "triangle", gain: 0.2, len: 0.7, delay: 0.1 + i * 0.09 }); break;
      case "upgrade": for (let i = 0; i < 6; i++) this.tone(to, { f: 220 * Math.pow(1.335, i), wave: "sine", gain: 0.16, len: 0.6, delay: i * 0.07 }); break;
      case "drop": for (const [i, f] of [392, 494, 587, 784].entries()) this.tone(to, { f, gain: 0.22, len: 0.8, delay: i * 0.06 }); if (e.drop === "flare") this.burst(to, { type: "lowpass", f: 900, to: 50, gain: 1, len: 1.6 }); break;
      case "revive": this.tone(to, { f: 98, to: 392, gain: 0.5, len: 1.1, attack: 0.2 }); break;
      case "tide": this.horn(e.tide); break;
      case "ebb": for (const [i, f] of [220, 277, 330].entries()) this.tone(to, { f, wave: "triangle", gain: 0.13, len: 2.4, attack: 0.3, delay: i * 0.22 }); break;
      case "death": this.tone(to, { f: 110, to: 30, wave: "sawtooth", gain: 0.3, len: 2.6 }); this.burst(to, { type: "lowpass", f: 400, to: 60, gain: 0.8, len: 2.2 }); break;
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
    const to = this.out(0, 0.7);
    for (const f of [58, 87.5, 117]) this.tone(to, { f, to: f * 0.96, wave: "sawtooth", gain: 0.16, len: 2.8, attack: 0.35 });
    if (tide >= 8) this.tone(to, { f: 174, to: 185, wave: "sawtooth", gain: 0.06, len: 2.4, attack: 0.8 });
    this.burst(to, { type: "lowpass", f: 300, gain: 0.25, len: 2.8, attack: 0.3 });
  }

  update(dt: number, sim: Sim, playing: boolean): void {
    if (!this.ctx || !this.drone) return;
    const p = sim.player, t = this.ctx.currentTime;
    const near = playing ? sim.zombies.filter((z) => z.state !== "dead" && Math.hypot(z.x - p.x, z.z - p.z) < 9).length : 0;
    const tension = Math.min(1, near / 9 + (playing ? 1 - p.hp / sim.maxHp : 0) * 0.5);
    this.drone.gain.gain.setTargetAtTime(0.045 + tension * 0.06, t, 1.2);
    this.drone.filter.frequency.setTargetAtTime(150 + tension * 520, t, 1.2);
    if (!playing || p.dead) return;
    this.combat.update(dt, sim, this.music);
    this.beat -= dt;
    if (p.hp < sim.maxHp * 0.5 && this.beat <= 0) {
      this.beat = 0.75;
      const to = this.out(0, 0.8);
      this.tone(to, { f: 62, to: 40, gain: 0.7, len: 0.13 });
      this.tone(to, { f: 55, to: 36, gain: 0.5, len: 0.13, delay: 0.19 });
    }
    this.stepLen -= p.moving * dt;
    if (p.moving > 0.8 && this.stepLen <= 0) { this.stepLen = p.sprinting ? 2.1 : 1.65; this.step(p.sprinting ? 0.38 : 0.24); }
    this.groanIn -= dt;
    if (this.groanIn <= 0) {
      this.groanIn = 0.9 + Math.random() * 2.4;
      const awake = sim.zombies.filter((z) => z.state !== "dead");
      if (awake.length) { const z = awake[Math.floor(Math.random() * awake.length)]; this.groan(sim, z.x, z.z, z.gait === "sprint" ? "sprint" : "idle"); }
    }
  }
}
