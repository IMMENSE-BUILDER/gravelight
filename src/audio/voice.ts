import type { Synth } from "./synth";

export type Mood = "idle" | "attack" | "sprint" | "die" | "rise";

/** Mouth shapes as three resonances in Hz. */
const VOWEL = { oo: [320, 800, 2250], oh: [430, 900, 2450], uh: [600, 1180, 2500], ah: [760, 1240, 2650], eh: [560, 1720, 2550] } as const;
type Vowel = keyof typeof VOWEL;
/** Length, pitch, pitch shape as multiples at start, middle and end, mouth movement, breath and rasp. */
const MOODS: Record<Mood, { len: number; vary: number; f: number; bend: readonly [number, number, number]; mouth: readonly [Vowel, Vowel, Vowel]; breath: number; rasp: number; attack: number; gain: number }> = {
  idle: { len: 1.5, vary: 0.9, f: 74, bend: [0.92, 1.12, 0.7], mouth: ["oo", "uh", "oh"], breath: 0.3, rasp: 0.32, attack: 0.3, gain: 0.8 },
  attack: { len: 0.62, vary: 0.15, f: 118, bend: [0.8, 1.5, 0.75], mouth: ["uh", "ah", "eh"], breath: 0.5, rasp: 0.55, attack: 0.12, gain: 1.15 },
  sprint: { len: 0.95, vary: 0.35, f: 150, bend: [0.8, 1.7, 1.05], mouth: ["oh", "eh", "ah"], breath: 0.6, rasp: 0.6, attack: 0.16, gain: 1 },
  die: { len: 0.95, vary: 0.35, f: 104, bend: [1.45, 1, 0.42], mouth: ["ah", "uh", "oo"], breath: 0.55, rasp: 0.5, attack: 0.03, gain: 1 },
  rise: { len: 1.25, vary: 0.3, f: 62, bend: [0.8, 1.3, 1.1], mouth: ["oo", "oh", "ah"], breath: 0.9, rasp: 0.5, attack: 0.55, gain: 0.9 },
};

/** A drowned throat: a rough buzz and wet breath shaped by moving resonances. Returns its length. */
export function growl(s: Synth, to: AudioNode, mood: Mood, look: number): number {
  const c = s.ctx, at = c.currentTime + Math.random() * 0.02, m = MOODS[mood], len = m.len + Math.random() * m.vary, size = 0.84 + look * 0.34;
  const f = m.f * size * (0.94 + Math.random() * 0.12), out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.linearRampToValueAtTime(m.gain, at + m.attack);
  out.gain.setTargetAtTime(m.gain * 0.72, at + m.attack, len * 0.2);
  out.gain.setTargetAtTime(0.0001, at + len * 0.72, len * 0.1);
  out.connect(to);

  const buzz = c.createOscillator(), sub = c.createOscillator(), throat = c.createGain(), flutter = c.createOscillator(), depth = c.createGain(), rough = c.createGain();
  buzz.type = "sawtooth"; sub.type = "square";
  for (const [o, k] of [[buzz, 1], [sub, 0.5]] as const) {
    o.frequency.setValueAtTime(f * m.bend[0] * k, at);
    o.frequency.linearRampToValueAtTime(f * m.bend[1] * k, at + len * 0.38);
    o.frequency.linearRampToValueAtTime(f * m.bend[2] * k, at + len);
  }
  // Vocal fry: uneven pitch and a fast uneven tremble in loudness.
  const jitter = c.createBufferSource(), jf = c.createBiquadFilter(), jg = c.createGain();
  jitter.buffer = s.noise; jitter.loop = true; jf.type = "lowpass"; jf.frequency.value = 38; jg.gain.value = f * 2.6 * m.rasp;
  jitter.connect(jf).connect(jg);
  jg.connect(buzz.frequency); jg.connect(sub.frequency);
  flutter.type = "triangle"; flutter.frequency.setValueAtTime(24 + look * 12, at); flutter.frequency.linearRampToValueAtTime(15 + look * 8, at + len);
  rough.gain.value = 1 - m.rasp * 0.6; depth.gain.value = m.rasp * 0.6;
  flutter.connect(depth).connect(rough.gain);
  const half = c.createGain();
  half.gain.value = 0.45;
  buzz.connect(throat); sub.connect(half).connect(throat);
  const air = c.createBufferSource(), ag = c.createGain();
  air.buffer = s.noise; air.loop = true; ag.gain.value = m.breath * 0.5;
  air.connect(ag).connect(throat);
  throat.connect(rough);

  for (let i = 0; i < 3; i++) {
    const b = c.createBiquadFilter(), g = c.createGain(), at0 = (v: Vowel) => VOWEL[v][i] / (0.86 + size * 0.14);
    b.type = "bandpass"; b.Q.value = [5, 7, 8][i];
    b.frequency.setValueAtTime(at0(m.mouth[0]), at);
    b.frequency.linearRampToValueAtTime(at0(m.mouth[1]), at + len * 0.4);
    b.frequency.linearRampToValueAtTime(at0(m.mouth[2]), at + len);
    g.gain.value = [1.5, 2.1, 1.7][i];
    rough.connect(b).connect(g).connect(out);
  }
  const chest = c.createBiquadFilter(), cg = c.createGain();
  chest.type = "lowpass"; chest.frequency.value = 210; cg.gain.value = 0.16;
  rough.connect(chest).connect(cg).connect(out);

  // Water in the lungs: short bubbles that rise in pitch.
  const bubbles = mood === "die" ? 9 : mood === "rise" ? 7 : mood === "idle" ? 4 : 2;
  for (let i = 0; i < bubbles; i++) { const b = 210 + Math.random() * 420; s.tone(to, { f: b, to: b * 1.7, gain: 0.16, len: 0.045 + Math.random() * 0.04, delay: len * (0.25 + Math.random() * 0.7) }); }
  for (const o of [buzz, sub, flutter, jitter, air]) { o.start(at); o.stop(at + len + 0.1); }
  return len;
}
