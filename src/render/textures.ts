import * as THREE from "three";
import { Rng } from "../sim/rng";

const N = 512;

/** Tileable fractal noise in 0..1. */
function fbm(seed: number, base: number, octaves: number): Float32Array {
  const rng = new Rng(seed), out = new Float32Array(N * N);
  let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++) {
    const f = base << o, g = Float32Array.from({ length: f * f }, () => rng.next());
    for (let y = 0; y < N; y++) {
      const v = (y / N) * f, y0 = v | 0, ty = v - y0, sy = ty * ty * (3 - 2 * ty), r0 = y0 * f, r1 = ((y0 + 1) % f) * f;
      for (let x = 0; x < N; x++) {
        const u = (x / N) * f, x0 = u | 0, tx = u - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
        const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * sx;
        const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * sx;
        out[y * N + x] += (a + (b - a) * sy) * amp;
      }
    }
    sum += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

export interface Surface { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; roughness: number; metalness: number }
/** Color, height, and how wet the pixel is from 0 to 1. */
type Paint = (x: number, y: number, i: number) => [number, number, number, number, number?];

const canvasOf = (data: Uint8ClampedArray<ArrayBuffer>) => {
  const c = document.createElement("canvas");
  c.width = c.height = N;
  c.getContext("2d")!.putImageData(new ImageData(data, N, N), 0, 0);
  return c;
};

/** Paints color plus height per pixel, then derives the normal map from the height. */
function surface(paint: Paint, strength: number, roughness: number, metalness = 0): Surface {
  const col = new Uint8ClampedArray(N * N * 4), nor = new Uint8ClampedArray(N * N * 4), h = new Float32Array(N * N), rough = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const [r, g, b, height, wet = 0] = paint(i % N, (i / N) | 0, i);
    rough[i * 4 + 1] = (1 - wet * 0.88) * 255; rough[i * 4 + 2] = rough[i * 4 + 3] = 255;
    col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = 255;
    h[i] = height;
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = (h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]) * strength;
      const dy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) * strength;
      const l = Math.hypot(dx, dy, 1);
      nor[i * 4] = (-dx / l * 0.5 + 0.5) * 255;
      nor[i * 4 + 1] = (dy / l * 0.5 + 0.5) * 255;
      nor[i * 4 + 2] = (0.5 / l + 0.5) * 255;
      nor[i * 4 + 3] = 255;
    }
  const tex = (d: Uint8ClampedArray<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.CanvasTexture(canvasOf(d));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(col, true), normalMap: tex(nor, false), roughnessMap: tex(rough, false), roughness, metalness };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export type SurfaceName = "wall" | "floor" | "roof" | "wood" | "iron" | "rock" | "hull" | "brass" | "cloth";

export function makeSurfaces(): Record<SurfaceName, Surface> {
  const a = fbm(11, 4, 6), b = fbm(23, 8, 5), c = fbm(37, 3, 3), fine = fbm(51, 64, 3);
  const at = (f: Float32Array, x: number, y: number) => f[((y + N) % N) * N + ((x + N) % N)];
  const drip = (x: number, y: number) => clamp((at(b, x, (y / 14) | 0) - 0.56) * 6) * clamp(at(a, x, y) * 1.5);
  return {
    wall: surface((x, y, i) => {
      const v = y / N, paint = clamp((v - 0.6) * 60) * (1 - clamp((a[i] - 0.56) * 14));
      const crack = 1 - 0.6 * clamp(1.6 - Math.abs(c[i] - 0.5) * 300) * clamp((b[i] - 0.5) * 14);
      const seam = y % 128 < 3 || (x + (y >> 7) * 90) % 256 < 3 ? 0.6 : 1;
      const base = (96 + (a[i] - 0.5) * 90 + (fine[i] - 0.5) * 34) * crack * seam, rust = drip(x, y) * (1 - paint * 0.4);
      const stripe = v > 0.6 && v < 0.618 ? 0.55 : 1;
      return [
        mix(mix(base, 62 + a[i] * 26, paint), 92, rust * 0.65) * stripe,
        mix(mix(base * 0.98, 88 + a[i] * 30, paint), 56, rust * 0.65) * stripe,
        mix(mix(base * 0.92, 82 + a[i] * 26, paint), 36, rust * 0.65) * stripe,
        a[i] * 0.5 + fine[i] * 0.25 + paint * 0.12 + (seam < 1 ? -0.4 : 0) + (crack - 1) * 0.8,
        paint * 0.35 + rust * 0.3,
      ];
    }, 2.2, 0.86),
    floor: surface((x, y, i) => {
      const seam = x % 256 < 4 || y % 256 < 4;
      const wet = clamp((c[i] - 0.5) * 7);
      const base = (74 + (a[i] - 0.5) * 80 + (fine[i] - 0.5) * 40) * (seam ? 0.45 : 1) * (1 - wet * 0.45);
      return [base, base * 0.97, base * 0.93, a[i] * 0.5 * (1 - wet) + fine[i] * 0.35 * (1 - wet) - (seam ? 0.5 : 0), wet];
    }, 2, 0.62),
    roof: surface((x, _y, i) => {
      const w = Math.sin((x / N) * Math.PI * 32) * 0.5 + 0.5, r = clamp((a[i] - 0.5) * 5);
      const base = 46 + w * 26 + (fine[i] - 0.5) * 20;
      return [mix(base, 92, r * 0.6), mix(base * 1.02, 54, r * 0.6), mix(base * 1.05, 34, r * 0.6), w * 2.2 + a[i] * 0.2, (1 - r) * 0.3];
    }, 1.6, 0.7, 0.35),
    wood: surface((x, y, i) => {
      const plank = (y / 64) | 0, gap = y % 64 < 3;
      const grain = at(fine, x >> 3, y) * 0.6 + at(b, (x >> 2) + plank * 77, y * 3) * 0.6;
      const tone = 0.78 + at(a, plank * 91, 7) * 0.5, k = (gap ? 0.3 : 1) * tone;
      return [(66 + grain * 68) * k, (48 + grain * 50) * k, (32 + grain * 34) * k, grain * 0.7 - (gap ? 0.8 : 0) + a[i] * 0.1];
    }, 2, 0.82),
    iron: surface((_x, _y, i) => {
      const r = clamp((a[i] - 0.52) * 9), base = 66 + (fine[i] - 0.5) * 26 + b[i] * 18;
      return [mix(base, 112 * b[i] * 1.7, r), mix(base * 1.02, 58 * b[i] * 1.6, r), mix(base * 1.05, 30, r), a[i] * 0.3 + r * fine[i] * 0.7];
    }, 1.8, 0.58, 0.55),
    rock: surface((_x, _y, i) => {
      const v = Math.pow(a[i], 1.3), base = 26 + v * 74 + (fine[i] - 0.5) * 22;
      return [base * 0.95, base, base * 1.05, a[i] * 2.4 + b[i] * 0.6];
    }, 2.4, 0.72),
    hull: surface((_x, y, i) => {
      const gap = y % 56 < 3, worn = clamp((a[i] - 0.5) * 9), k = gap ? 0.4 : 1;
      return [mix(44 + b[i] * 22, 122, worn * 0.7) * k, mix(76 + b[i] * 26, 104, worn * 0.7) * k, mix(84 + b[i] * 26, 82, worn * 0.7) * k, fine[i] * 0.3 - (gap ? 0.7 : 0) - worn * 0.25];
    }, 1.8, 0.7),
    brass: surface((_x, _y, i) => {
      const t = clamp((a[i] - 0.5) * 5), base = 0.75 + b[i] * 0.5;
      return [mix(150 * base, 60, t), mix(112 * base, 92, t), mix(56 * base, 74, t), fine[i] * 0.2 + a[i] * 0.2];
    }, 1.2, 0.42, 0.8),
    cloth: surface((x, y, i) => {
      const weave = ((x >> 1) + (y >> 1)) % 2 ? 0.92 : 1.05, s = clamp((a[i] - 0.48) * 4), base = 205 * weave * (0.72 + b[i] * 0.5) * (1 - s * 0.5);
      return [base, base * 0.97, base * 0.92, a[i] * 1.2 + weave * 0.3];
    }, 1.8, 0.94),
  };
}

/** Tiling noise for sculpted things: broad stains, pits, streaks and weave, one per channel. */
let detail: THREE.CanvasTexture | undefined;
export const makeDetail = (): THREE.CanvasTexture => (detail ??= paintDetail());
function paintDetail(): THREE.CanvasTexture {
  const a = fbm(71, 4, 6), b = fbm(83, 16, 4), c = fbm(97, 8, 3), px = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = (i / N) | 0;
    px[i * 4] = clamp((a[i] - 0.5) * 2.2 + 0.5) * 255;
    px[i * 4 + 1] = clamp((b[i] - 0.5) * 2.2 + 0.5) * 255;
    px[i * 4 + 2] = clamp(1.2 - Math.abs(c[i] - 0.5) * 26) * 255;
    px[i * 4 + 3] = 255;
    if ((x + y) % 4 < 2) px[i * 4 + 1] *= 0.86;
  }
  const t = new THREE.CanvasTexture(canvasOf(px));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Text or icon painted on a transparent card. */
export function decal(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function softDot(): THREE.CanvasTexture {
  return decal(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.12, "rgba(255,255,255,0.72)");
    r.addColorStop(0.3, "rgba(255,255,255,0.3)");
    r.addColorStop(0.6, "rgba(255,255,255,0.07)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Ragged star for muzzle flashes. */
export function flare(): THREE.CanvasTexture {
  return decal(128, 128, (g) => {
    const rng = new Rng(9);
    g.translate(64, 64);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * 6.283 + rng.next() * 0.3, l = 26 + rng.next() * 36, w = 3 + rng.next() * 6;
      const r = g.createLinearGradient(0, 0, Math.cos(a) * l, Math.sin(a) * l);
      r.addColorStop(0, "rgba(255,255,255,0.8)"); r.addColorStop(0.5, "rgba(255,220,180,0.35)"); r.addColorStop(1, "rgba(255,180,120,0)");
      g.fillStyle = r;
      g.beginPath();
      g.moveTo(-Math.sin(a) * w, Math.cos(a) * w); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.lineTo(Math.sin(a) * w, -Math.cos(a) * w);
      g.fill();
    }
    const c = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    c.addColorStop(0, "rgba(255,255,255,1)"); c.addColorStop(0.45, "rgba(255,225,190,0.5)"); c.addColorStop(1, "rgba(255,190,130,0)");
    g.fillStyle = c;
    g.fillRect(-64, -64, 128, 128);
  });
}

/** Irregular splash with satellite drops. */
export function splat(): THREE.CanvasTexture {
  return decal(256, 256, (g) => {
    const rng = new Rng(41);
    g.fillStyle = "#fff";
    const blob = (x: number, y: number, r: number, wild: number) => {
      g.beginPath();
      for (let i = 0; i <= 40; i++) { const a = i / 40 * 6.283, k = r * (1 + wild * (Math.sin(a * 3 + x) * 0.5 + Math.sin(a * 7 + y) * 0.35 + Math.sin(a * 13) * 0.15)); g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); }
      g.fill();
    };
    blob(128, 128, 56, 0.4);
    for (let i = 0; i < 46; i++) { const a = rng.next() * 6.283, d = 50 + rng.next() * 68, r = 1.5 + rng.next() * 9 * (1 - (d - 50) / 80); g.globalAlpha = 0.6 + rng.next() * 0.4; blob(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r, 0.25); }
  });
}
