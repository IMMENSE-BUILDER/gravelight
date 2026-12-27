export interface Burst { type?: BiquadFilterType; f: number; to?: number; q?: number; gain: number; len: number; attack?: number; delay?: number }
export interface Tone { f: number; to?: number; wave?: OscillatorType; gain: number; len: number; attack?: number; delay?: number }

/** Buses, room, and the two basic sounds everything else is made from: noise bursts and tones. */
export class Synth {
  readonly master: GainNode;
  readonly sfx: GainNode;
  readonly music: GainNode;
  /** Storm and music sit here so loud sounds can push them back for a moment. */
  readonly bed: GainNode;
  /** Wind, rain and sea. Follows the effects volume. */
  readonly weather: GainNode;
  readonly noise: AudioBuffer;
  private readonly wet: ConvolverNode;
  private readonly drive: WaveShaperNode;

  constructor(readonly ctx: BaseAudioContext) {
    const c = ctx, rate = c.sampleRate;
    this.master = c.createGain();
    const glue = c.createDynamicsCompressor(), limit = c.createDynamicsCompressor(), out = c.createGain();
    glue.threshold.value = -16; glue.ratio.value = 3; glue.attack.value = 0.004; glue.release.value = 0.16; glue.knee.value = 12;
    limit.threshold.value = -5; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08; limit.knee.value = 0;
    out.gain.value = 1.0;
    this.master.connect(glue).connect(limit).connect(out).connect(c.destination);
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.bed = c.createGain();
    this.sfx.connect(this.master);
    this.weather = c.createGain();
    this.weather.connect(this.bed);
    this.music.connect(this.bed);
    this.bed.connect(this.master);
    this.noise = c.createBuffer(1, rate * 3, rate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // A concrete hall: a few hard early echoes, then a tail that loses its highs.
    this.wet = c.createConvolver();
    const ir = c.createBuffer(2, rate * 1.9, rate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / x.length, a = 0.85 * Math.pow(1 - t, 1.5) + 0.06;
        low += ((Math.random() * 2 - 1) - low) * a;
        x[i] = low * Math.exp(-t * 6.2) * Math.min(1, i / (rate * 0.012)) * 0.9;
      }
      for (const [ms, g] of [[11, 0.8], [19, -0.6], [31, 0.5], [47, -0.36], [71, 0.25]]) { const at = Math.floor(((ms + ch * 2.7) / 1000) * rate); for (let k = 0; k < 26; k++) x[at + k] += g * Math.exp(-k / 7) * (k % 3 ? 0.5 : 1); }
    }
    this.wet.buffer = ir;
    const back = c.createGain();
    back.gain.value = 0.5;
    this.wet.connect(back).connect(this.sfx);

    this.drive = c.createWaveShaper();
    this.drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.6) * 0.92);
    this.drive.connect(this.sfx);
    const send = c.createGain();
    send.gain.value = 0.34;
    this.drive.connect(send).connect(this.wet);
  }

  get now(): number { return this.ctx.currentTime; }

  private send(from: AudioNode, amount: number): void {
    const g = this.ctx.createGain();
    g.gain.value = amount;
    from.connect(g).connect(this.wet);
  }

  /** A plain output next to the player's ears. */
  out(pan = 0, gain = 1): AudioNode {
    const g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.sfx);
    this.send(p, 0.16);
    return g;
  }

  /** Gunfire goes through soft clipping, which gives it density without harsh peaks. */
  hot(): AudioNode {
    const g = this.ctx.createGain();
    g.gain.value = 0.62;
    g.connect(this.drive);
    return g;
  }

  /** Mostly heard through the room. */
  room(wet: number, gain = 1): AudioNode {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(this.sfx);
    this.send(g, wet);
    return g;
  }

  /** A point in the world. `cut` is the treble left after air and walls. */
  point(x: number, y: number, z: number, gain: number, cut: number): AudioNode {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(), p = c.createPanner();
    g.gain.value = gain;
    f.type = "lowpass"; f.frequency.value = cut; f.Q.value = 0.4;
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = 2.2; p.rolloffFactor = 1.15; p.maxDistance = 60;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    g.connect(f).connect(p).connect(this.sfx);
    this.send(p, 0.42);
    return g;
  }

  listen(x: number, y: number, z: number, yaw: number): void {
    const l = this.ctx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      // Older Firefox and Safari only have the original calls.
      l.setPosition(x, y, z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** Pushes storm and music back for `len` seconds. */
  duck(depth: number, len: number): void {
    const g = this.bed.gain, t = this.now;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - Math.min(0.85, depth), t, 0.008);
    g.setTargetAtTime(1, t + 0.05, len);
  }

  env(gain: number, len: number, attack: number, at: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(len, attack + 0.005));
    return g;
  }

  burst(to: AudioNode, b: Burst): void {
    const c = this.ctx, at = c.currentTime + (b.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = this.noise; s.loop = true;
    f.type = b.type ?? "bandpass";
    f.frequency.setValueAtTime(b.f, at);
    if (b.to) f.frequency.exponentialRampToValueAtTime(b.to, at + b.len);
    f.Q.value = b.q ?? 0.8;
    s.connect(f).connect(this.env(b.gain, b.len, b.attack ?? 0.002, at)).connect(to);
    s.start(at, Math.random() * 1.2);
    s.stop(at + b.len + 0.03);
  }

  tone(to: AudioNode, o: Tone): void {
    const c = this.ctx, at = c.currentTime + (o.delay ?? 0), s = c.createOscillator();
    s.type = o.wave ?? "sine";
    s.frequency.setValueAtTime(o.f, at);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, at + o.len);
    s.connect(this.env(o.gain, o.len, o.attack ?? 0.003, at)).connect(to);
    s.start(at);
    s.stop(at + o.len + 0.03);
  }
}
