import type { Synth } from "./synth";

/** Wind, rain on the roof, the sea, and the small noises of an old station. */
export class Storm {
  private creakIn = 5;
  private bellIn = 11;

  constructor(private readonly s: Synth) {
    // Each side of the head gets its own noise, so the weather surrounds the player.
    for (const side of [-1, 1]) {
      this.loop(side * 0.85, "bandpass", 340, 0.9, 0.17, [[0.071, 150], [0.19, 70]], 0.5, 0);
      this.loop(side * 0.7, "bandpass", 760 + side * 60, 5, 0.05, [[0.113, 210], [0.31, 60]], 0.8, 0.7);
      this.loop(side, "highpass", 3400, 0.5, 0.016, [[0.05, 700]], 0.25, 1.1);
      this.loop(side * 0.5, "lowpass", 95, 0.7, 0.3, [[0.09, 35]], 0.75, 0.4);
    }
    this.roof();
  }

  private lfo(rate: number, depth: number, to: AudioParam): void {
    const o = this.s.ctx.createOscillator(), g = this.s.ctx.createGain();
    o.frequency.value = rate * (0.93 + Math.random() * 0.14);
    g.gain.value = depth;
    o.connect(g).connect(to);
    o.start();
  }

  private loop(pan: number, type: BiquadFilterType, f: number, q: number, gain: number, sway: readonly (readonly [number, number])[], swell: number, offset: number): void {
    const c = this.s.ctx, n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    n.buffer = this.s.noise; n.loop = true;
    b.type = type; b.frequency.value = f; b.Q.value = q;
    g.gain.value = gain; p.pan.value = pan;
    for (const [r, d] of sway) this.lfo(r, d, b.frequency);
    this.lfo(sway[0][0] * 0.63, gain * swell * 0.6, g.gain);
    n.connect(b).connect(g).connect(p).connect(this.s.weather);
    n.start(0, offset + (pan > 0 ? 1.3 : 0));
  }

  /** Separate drops on sheet metal, looped. */
  private roof(): void {
    const c = this.s.ctx, len = 4, r = c.sampleRate, b = c.createBuffer(2, len * r, r);
    for (let ch = 0; ch < 2; ch++) {
      const x = b.getChannelData(ch);
      for (let i = 0; i < 1500; i++) {
        const at = Math.floor(Math.random() * len * r), f = 900 + Math.random() * 3600, a = Math.pow(Math.random(), 4) * 0.5 + 0.02, n = Math.floor(r * (0.004 + Math.random() * 0.012));
        for (let k = 0; k < n; k++) x[(at + k) % x.length] += Math.sin((k / r) * 6.283 * f) * a * Math.exp((-k / n) * 5);
      }
    }
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; s.loop = true; g.gain.value = 0.085;
    s.connect(g).connect(this.s.weather);
    s.start();
  }

  update(dt: number): void {
    const s = this.s;
    this.creakIn -= dt;
    this.bellIn -= dt;
    if (this.creakIn <= 0) {
      this.creakIn = 7 + Math.random() * 14;
      // Strained timber or steel: a slow stick-slip buzz through narrow resonances.
      const c = s.ctx, at = s.now, len = 0.7 + Math.random() * 0.9, o = c.createOscillator(), e = s.env(0.1, len, len * 0.4, at), to = s.room(0.8, 0.5), f = 24 + Math.random() * 26;
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f, at); o.frequency.linearRampToValueAtTime(f * (1.3 + Math.random()), at + len * 0.6); o.frequency.linearRampToValueAtTime(f * 0.8, at + len);
      for (const k of [330, 610, 1180]) { const b = c.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = k * (0.9 + Math.random() * 0.3); b.Q.value = 14; o.connect(b).connect(e); }
      e.connect(to);
      o.start(at); o.stop(at + len + 0.05);
    }
    if (this.bellIn <= 0) {
      this.bellIn = 16 + Math.random() * 22;
      // A buoy bell somewhere out at sea.
      const to = s.room(1.2, 0.35), n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) for (const [k, g, l] of [[1, 0.07, 3], [2.03, 0.045, 2], [2.74, 0.03, 1.4], [4.1, 0.014, 0.7]]) s.tone(to, { f: 392 * k, gain: g / (1 + i * 0.5), len: l, delay: i * 1.35 });
    }
  }

  thunder(delay: number): void {
    const s = this.s, pan = Math.random() * 1.2 - 0.6, to = s.out(pan, 0.8), near = delay < 1.2 ? 1 : 0.45;
    for (let i = 0; i < 7; i++) s.burst(to, { type: "lowpass", f: 3400 * near, to: 300, gain: 0.42 * near, len: 0.09 + Math.random() * 0.2, delay: delay + i * 0.045 + Math.random() * 0.06 });
    s.burst(to, { type: "lowpass", f: 520, to: 70, gain: 0.95, len: 3.2, attack: 0.05, delay: delay + 0.1 });
    for (let i = 0; i < 4; i++) s.burst(s.out(-pan * 0.6, 0.8), { type: "lowpass", f: 170, to: 42, gain: 0.95 - i * 0.16, len: 2 + Math.random() * 1.6, attack: 0.35 + Math.random() * 0.4, delay: delay + 0.35 + i * 0.75 });
  }
}
