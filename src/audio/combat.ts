import type { FoeKind, WeaponId } from "../sim/balance";
import type { Move } from "../sim/foes";
import type { Sim, SimEvent } from "../sim/sim";

export interface Burst { type?: BiquadFilterType; f: number; to?: number; q?: number; gain: number; len: number; attack?: number; delay?: number }
export interface Tone { f: number; to?: number; wave?: OscillatorType; gain: number; len: number; attack?: number; delay?: number }
/** The parts of `Audio` this file plays through. */
interface Desk {
  out(pan?: number, gain?: number): AudioNode;
  burst(to: AudioNode, b: Burst): void;
  tone(to: AudioNode, o: Tone): void;
  place(sim: Sim, x: number, z: number): { pan: number; gain: number };
}

/** Sounds for the added weapons, special foes and blasts. */
export class CombatAudio {
  private beat = 0;
  constructor(private readonly desk: Desk) {}

  private shot(id: WeaponId, tier: number): boolean {
    const d = this.desk, to = d.out();
    if (id === "longwatch") {
      d.burst(to, { type: "lowpass", f: 7000, to: 300, gain: 1, len: 0.2 });
      d.tone(to, { f: 130, to: 34, gain: 0.95, len: 0.26 });
      d.burst(to, { f: 900, to: 180, q: 0.4, gain: 0.42, len: 1.1, delay: 0.03 });
      for (const [t, f] of [[0.38, 2300], [0.5, 1500], [0.66, 2600]]) d.burst(to, { f, q: 3, gain: 0.26, len: 0.05, delay: t });
    } else if (id === "halyard") {
      d.burst(to, { type: "lowpass", f: 6200, to: 600, gain: 0.7, len: 0.11 });
      d.burst(to, { f: 2100, to: 500, q: 0.6, gain: 0.3, len: 0.24, delay: 0.01 });
      d.tone(to, { f: 210, to: 55, gain: 0.55, len: 0.11 });
    } else if (id === "capstan") {
      d.burst(to, { type: "lowpass", f: 3600, to: 300, gain: 0.85, len: 0.14 });
      d.tone(to, { f: 118, to: 38, gain: 0.85, len: 0.14 });
      d.burst(to, { f: 3100, q: 5, gain: 0.11, len: 0.03, delay: 0.045 });
    } else if (id === "petrel") {
      d.tone(to, { f: 240, to: 48, gain: 0.95, len: 0.22 });
      d.burst(to, { type: "lowpass", f: 1500, to: 200, gain: 0.8, len: 0.2 });
      d.burst(to, { type: "highpass", f: 2600, to: 5200, gain: 0.13, len: 0.55, attack: 0.05, delay: 0.04 });
    } else if (id === "stormglass") {
      const k = 0.9 + Math.random() * 0.25;
      d.tone(to, { f: 1900 * k, to: 160, wave: "sawtooth", gain: 0.2, len: 0.17 });
      d.tone(to, { f: 92, to: 60, wave: "square", gain: 0.22, len: 0.2 });
      for (let i = 0; i < 4; i++) d.burst(to, { type: "highpass", f: 3600 + Math.random() * 2800, gain: 0.3, len: 0.03, delay: i * 0.028 + Math.random() * 0.014 });
    } else return false;
    if (tier) d.tone(to, { f: 1100 + tier * 260, to: 240, wave: "square", gain: 0.05, len: 0.15 });
    return true;
  }

  private warn(kind: FoeKind, move: Move, to: AudioNode): void {
    const d = this.desk;
    if (move === "coil") { d.tone(to, { f: 720, to: 1500, wave: "sawtooth", gain: 0.2, len: 0.42, attack: 0.05 }); for (let i = 0; i < 6; i++) d.burst(to, { f: 2600, q: 6, gain: 0.3, len: 0.02, delay: i * 0.06 }); }
    if (move === "leap") d.burst(to, { f: 800, to: 2600, q: 1, gain: 0.4, len: 0.25 });
    if (move === "fuse") { d.burst(to, { type: "highpass", f: 1400, to: 5200, gain: 0.4, len: 1.1, attack: 0.7 }); d.tone(to, { f: 90, to: 240, wave: "sawtooth", gain: 0.24, len: 1.1, attack: 0.6 }); for (let i = 0; i < 6; i++) d.tone(to, { f: 170 + i * 28, to: 110, gain: 0.35, len: 0.09, delay: 0.95 - 0.95 * Math.pow(0.68, i) }); }
    if (move === "bash") { d.burst(to, { f: 480, to: 1300, q: 4, gain: 0.5, len: 0.6, attack: 0.25 }); d.tone(to, { f: 95, to: 150, wave: "sawtooth", gain: 0.2, len: 0.6, attack: 0.2 }); }
    if (move === "aim") { d.tone(to, { f: 320, to: 960, gain: 0.3, len: 0.95, attack: 0.55 }); d.tone(to, { f: 326, to: 980, wave: "triangle", gain: 0.18, len: 0.95, attack: 0.55 }); }
    if (move === "whistle") {
      // A two-note pipe call that keeps climbing until it is stopped.
      d.tone(to, { f: 1750, to: 1780, gain: 0.3, len: 0.55, attack: 0.06 });
      d.tone(to, { f: 2350, to: 2420, gain: 0.32, len: 0.6, attack: 0.05, delay: 0.5 });
      d.tone(to, { f: 1900, to: 3100, gain: 0.34, len: 0.8, attack: 0.1, delay: 1.05 });
      d.burst(to, { f: 2300, q: 2, gain: 0.08, len: 1.8, attack: 0.1 });
    }
    if (move === "slam") { d.burst(to, { f: 260, to: 700, q: 3, gain: 0.7, len: 0.8, attack: 0.5 }); for (let i = 0; i < 7; i++) d.burst(to, { f: 2100 + i * 160, q: 9, gain: 0.35, len: 0.05, delay: i * 0.09 }); }
    if (move === "wind") { d.tone(to, { f: 52, to: 88, wave: "sawtooth", gain: 0.6, len: 0.95, attack: 0.35 }); d.burst(to, { type: "lowpass", f: 300, to: 900, gain: 0.6, len: 0.95, attack: 0.6 }); }
    if (move === "call" || (kind === "boss" && move === "hurl")) { for (const f of [61, 65, 92]) d.tone(to, { f, to: f * 0.8, wave: "sawtooth", gain: 0.36, len: 1.8, attack: 0.3 }); d.burst(to, { f: 420, to: 200, q: 1.2, gain: 0.45, len: 1.7, attack: 0.3 }); }
  }

  /** Plays an event. Returns true when no other sound should follow. */
  handle(e: SimEvent, sim: Sim): boolean {
    const d = this.desk, at = (x: number, z: number, k = 1) => { const s = d.place(sim, x, z); return d.out(s.pan, s.gain * k); };
    switch (e.type) {
      case "shot": return this.shot(e.weapon, e.tier);
      case "blast": {
        const to = at(e.x, e.z, e.kind === "glob" ? 0.8 : 1.4);
        if (e.kind === "glob") { d.burst(to, { f: 900, to: 260, q: 1.4, gain: 0.7, len: 0.2 }); return true; }
        const big = e.kind === "spark" ? 0.5 : 1;
        d.tone(to, { f: e.kind === "slam" ? 74 : 96, to: 28, gain: 1 * big, len: 0.5 * big + 0.12 });
        d.burst(to, { type: "lowpass", f: e.kind === "swell" ? 1300 : 2600, to: 90, gain: 1 * big, len: 0.6 * big + 0.1 });
        if (e.kind === "swell") for (let i = 0; i < 6; i++) d.burst(to, { f: 500 + Math.random() * 900, q: 3, gain: 0.35, len: 0.07, delay: 0.05 + Math.random() * 0.35 });
        if (e.kind === "slam") d.burst(to, { f: 1900, q: 7, gain: 0.4, len: 0.5 });
        return true;
      }
      case "blocked": {
        const to = at(e.x, e.z, 1.2);
        for (const f of e.broke ? [310, 520, 870, 1430] : [740, 1240]) d.tone(to, { f: f * (0.95 + Math.random() * 0.1), wave: "triangle", gain: e.broke ? 0.3 : 0.16, len: e.broke ? 0.7 : 0.16 });
        d.burst(to, { f: 3200, q: 3, gain: 0.25, len: 0.04 });
        return true;
      }
      case "hitmark": if (e.blocked) return true; return false;
      case "warn": this.warn(e.zombie.kind, e.move, at(e.zombie.x, e.zombie.z, 1.5)); return true;
      case "lob": { const to = at(e.x, e.z); d.burst(to, { f: 420, to: 1300, q: 1.6, gain: 0.7, len: 0.2 }); return true; }
      case "rally": { const to = at(e.x, e.z, 1.4); for (const f of [98, 147, 196]) d.tone(to, { f, to: f * 1.25, wave: "sawtooth", gain: 0.2, len: 0.9, attack: 0.1 }); return true; }
      case "interrupt": d.tone(d.out(), { f: 1900, to: 520, wave: "triangle", gain: 0.22, len: 0.22 }); return true;
      case "throw": d.burst(d.out(), { f: 700, to: 1900, gain: 0.24, len: 0.18 }); return true;
      case "shatter": { const to = at(e.x, e.z, 1.3); for (let i = 0; i < 5; i++) d.tone(to, { f: 2200 + Math.random() * 2600, wave: "triangle", gain: 0.12, len: 0.14, delay: Math.random() * 0.09 }); d.burst(to, { type: "lowpass", f: 500, to: 1500, gain: 0.8, len: 0.9, attack: 0.08 }); d.burst(to, { f: 2600, q: 0.6, gain: 0.12, len: 4.4, attack: 0.3 }); return true; }
      case "supply": for (const [i, f] of [330, 440, 660].entries()) d.tone(d.out(), { f, wave: "triangle", gain: 0.15, len: 0.22, delay: 0.1 + i * 0.06 }); return true;
      case "meet": { const to = d.out(0, 0.8); for (const f of [110, 116.5]) d.tone(to, { f, to: f * 0.94, wave: "sawtooth", gain: 0.11, len: 1.5, attack: 0.2 }); return true; }
      case "boss": {
        const to = d.out();
        if (e.up) { for (const [i, f] of [49, 49, 58.3].entries()) d.tone(to, { f, to: f * 0.96, wave: "sawtooth", gain: 0.34, len: 1.4, attack: 0.12, delay: i * 0.85 }); d.burst(to, { type: "lowpass", f: 220, to: 700, gain: 0.7, len: 2.9, attack: 1.8 }); }
        else { for (const [i, f] of [147, 220, 294, 440].entries()) d.tone(to, { f, wave: "triangle", gain: 0.24, len: 1.7, attack: 0.03, delay: 0.25 + i * 0.13 }); d.tone(to, { f: 80, to: 24, gain: 1, len: 1.4 }); }
        return true;
      }
    }
    return false;
  }

  /** Two low drums while a boss is up, faster as he weakens. */
  update(dt: number, sim: Sim, music: AudioNode): void {
    const b = sim.boss;
    if (!b || sim.player.dead) { this.beat = 0; return; }
    if ((this.beat -= dt) > 0) return;
    const hurt = 1 - b.hp / b.maxHp;
    this.beat = 0.86 - hurt * 0.3;
    for (const [t, g] of [[0, 0.6], [0.2, 0.34]]) this.desk.tone(music, { f: 84, to: 34, gain: g, len: 0.24, delay: t });
    if (hurt > 0.5) this.desk.burst(music, { f: 5200, q: 1, gain: 0.08, len: 0.05, delay: this.beat / 2 });
  }
}
