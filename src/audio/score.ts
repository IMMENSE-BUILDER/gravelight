import type { Synth } from "./synth";

const D1 = 36.708, semi = (n: number) => D1 * Math.pow(2, n / 12);
/** Sixteen-step patterns. Numbers are semitones above low D, null is a rest. */
const BASS = [
  [0, null, null, 0, null, null, 0, null, 0, null, null, 0, null, null, 1, null],
  [0, null, null, 0, null, null, 0, null, 0, null, null, 0, null, 3, 1, null],
  [-4, null, null, -4, null, null, -4, null, -4, null, null, -4, null, null, -2, null],
  [-2, null, null, -2, null, null, -2, null, 1, null, null, 1, null, 1, null, 1],
];
const HIGH = [24, 25, 31, 27, 24, 32, 31, 25];

/** Generated music. Tension from 0 to 1 brings in the pulse, drums, bells and strings one after another. */
export class Score {
  private readonly drone: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly strings: GainNode;
  private readonly bite: BiquadFilterNode;
  private readonly bus: GainNode;
  private next = 0;
  private step = 0;
  private fight = false;

  constructor(private readonly s: Synth) {
    const c = s.ctx;
    this.bus = c.createGain();
    this.bus.gain.value = 0.9;
    this.bus.connect(s.music);
    this.drone = c.createGain();
    this.drone.gain.value = 0.0001;
    this.tone = c.createBiquadFilter();
    this.tone.type = "lowpass"; this.tone.frequency.value = 270; this.tone.Q.value = 2.5;
    for (const [n, det, g] of [[0, -6, 1], [0, 6, 1], [7, 3, 0.55], [12, -4, 0.4], [13, 5, 0.13]]) this.voice("sawtooth", semi(n), det, g, this.tone);
    this.tone.connect(this.drone).connect(this.bus);
    // High strings a semitone apart, silent until things get bad.
    this.strings = c.createGain();
    this.strings.gain.value = 0;
    this.bite = c.createBiquadFilter();
    this.bite.type = "bandpass"; this.bite.frequency.value = 900; this.bite.Q.value = 0.7;
    for (const [n, det] of [[36, -9], [36, 8], [37, -5], [43, 6], [44, -7]]) this.voice("sawtooth", semi(n), det, 0.3, this.bite, 4.5 + Math.random() * 1.5);
    this.bite.connect(this.strings).connect(this.bus);
  }

  private voice(type: OscillatorType, f: number, detune: number, gain: number, to: AudioNode, vibrato = 0): void {
    const c = this.s.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = detune; g.gain.value = gain;
    const l = c.createOscillator(), a = c.createGain();
    l.frequency.value = vibrato || 0.05 + Math.random() * 0.12; a.gain.value = vibrato ? 11 : 5;
    l.connect(a).connect(o.detune); l.start();
    o.connect(g).connect(to); o.start();
  }

  /** A tide began or ended. */
  wave(on: boolean): void { this.fight = on; if (on) this.step = 0; }

  update(tension: number, playing: boolean, fury: boolean): void {
    const c = this.s.ctx, t = c.currentTime, k = playing ? Math.min(1, tension + (this.fight ? 0.1 : 0) + (fury ? 0.25 : 0)) : 0;
    this.drone.gain.setTargetAtTime(playing ? 0.105 + k * 0.045 : 0.1, t, 1.5);
    this.tone.frequency.setTargetAtTime(270 + k * k * 700, t, 0.9);
    this.strings.gain.setTargetAtTime(Math.max(0, k - 0.5) * 0.2, t, 1.6);
    this.bite.frequency.setTargetAtTime(700 + k * 1500, t, 1.2);
    if (this.next < t) this.next = t + 0.06;
    // Notes are queued slightly ahead of the clock, so frame drops never bend the rhythm.
    while (this.next < t + 0.18) {
      if (playing && (this.fight || k > 0.12)) this.beat(this.step, this.next - t, k);
      this.next += 60 / (88 + Math.round(k * 5) * 6) / 4;
      this.step = (this.step + 1) % 128;
    }
  }

  private beat(step: number, delay: number, k: number): void {
    const s = this.s, i = step % 16, bar = BASS[(step >> 4) % 4], n = bar[i], hard = i % 8 === 0;
    if (n !== null && k > 0.08) {
      const g = Math.min(1, (k - 0.08) * 2.6) * (hard ? 0.3 : 0.2), f = semi(n + 12);
      s.tone(this.bus, { f, to: f * 0.985, wave: "triangle", gain: g, len: 0.24, attack: 0.006, delay });
      this.pluck(f, g * 0.7, delay, 420 + k * 1300);
    }
    if (k > 0.26) {
      const g = Math.min(1, (k - 0.26) * 2.4);
      if (i === 0 || i === 6 || (k > 0.6 && i === 11)) { s.tone(this.bus, { f: 96, to: 38, gain: 0.42 * g, len: 0.2, delay }); s.burst(this.bus, { type: "lowpass", f: 500, to: 110, gain: 0.24 * g, len: 0.09, delay }); }
      // Struck hull plates on the off beats.
      if (i === 4 || i === 12) { for (const f of [181, 293, 467, 713]) s.tone(this.bus, { f, to: f * 0.99, wave: "triangle", gain: 0.085 * g, len: 0.36, delay }); s.burst(this.bus, { f: 1500, to: 600, q: 0.9, gain: 0.24 * g, len: 0.12, delay }); }
    }
    if (k > 0.42 && i % 2 === 1) s.burst(this.bus, { type: "highpass", f: 6200, gain: 0.05 * Math.min(1, (k - 0.42) * 3) * (i % 4 === 3 ? 1 : 0.6), len: 0.045, delay });
    if (k > 0.62 && i % 4 === 2) { const f = semi(HIGH[((step >> 2) * 3) % HIGH.length] + 12); s.tone(this.bus, { f, wave: "triangle", gain: 0.055 * Math.min(1, (k - 0.62) * 4), len: 0.4, delay }); }
  }

  private pluck(f: number, gain: number, delay: number, cut: number): void {
    const s = this.s, c = s.ctx, at = c.currentTime + delay, o = c.createOscillator(), b = c.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.value = f; b.type = "lowpass"; b.Q.value = 4;
    b.frequency.setValueAtTime(cut * 2.4, at); b.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.4), at + 0.18);
    o.connect(b).connect(s.env(gain, 0.22, 0.004, at)).connect(this.bus);
    o.start(at); o.stop(at + 0.26);
  }

  /** A short run of bell notes for rewards and the end of a tide. */
  sting(notes: readonly number[], gap: number, len: number): void {
    const to = this.s.room(0.9, 0.75);
    for (const [i, f] of notes.entries()) for (const [k, g] of [[1, 0.15], [2.01, 0.05], [3.02, 0.02]]) this.s.tone(to, { f: f * k, gain: g, len: len / k, attack: 0.006, delay: i * gap });
  }
}
