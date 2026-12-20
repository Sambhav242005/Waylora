import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three";
import { scatter } from "./frontier";

export type Detail = "high" | "balanced" | "fast";

const detailKey = "waylore-graphics";
let preference: Detail | undefined;
export function chooseDetail(value: string) {
  if (value !== "fast" && value !== "balanced" && value !== "high") return defaultDetail();
  preference = value;
  try {
    localStorage.setItem(detailKey, value);
  } catch {
    /* Keep the session preference even in a private tab. */
  }
  return value;
}
export function defaultDetail(): Detail {
  if (preference) return preference;
  try {
    const stored = localStorage.getItem(detailKey);
    if (stored === "fast" || stored === "balanced" || stored === "high") return stored;
  } catch {
    /* Storage is optional. */
  }
  return window.matchMedia("(pointer:coarse)").matches ? "balanced" : "high";
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function smooth(t: number) {
  return t * t * t * (10 + t * (6 * t - 15));
}

// Periodic value noise, sampled in normalised texture coordinates. Each
// octave closes on itself, including the first derivative at the seam.
export function periodic(u: number, v: number, period: number, seed: number) {
  const x = u * period,
    z = v * period;
  const a = Math.floor(x),
    b = Math.floor(z);
  const wrap = (n: number) => ((n % period) + period) % period;
  const p = wrap(a),
    q = wrap(b),
    r = wrap(a + 1),
    s = wrap(b + 1);
  const dx = smooth(x - a),
    dz = smooth(z - b);
  return mix(mix(scatter(p, q, seed), scatter(r, q, seed), dx), mix(scatter(p, s, seed), scatter(r, s, seed), dx), dz);
}

// R: broad variation, G: fractal height, B: folded turbulence, A: fine grit.
// Reuse one mipmapped data map across rock, water, plaster, dust and wind.
export function turbulence(seed: number, size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = i / size,
        v = j / size;
      let amplitude = 1,
        sum = 0,
        fbm = 0,
        fold = 0;
      const k = (j * size + i) * 4;
      for (let l = 0; l < 6; l++) {
        const value = periodic(u, v, 4 << l, seed + l * 197);
        sum += amplitude;
        fbm += value * amplitude;
        fold += Math.abs(value * 2 - 1) * amplitude;
        if (!l) data[k] = Math.round(value * 255);
        amplitude *= 0.61;
      }
      data[k + 1] = Math.round((255 * fbm) / sum);
      data[k + 2] = Math.round((255 * fold) / sum);
      data[k + 3] = Math.round(scatter(i, j, seed + 17) * 255);
    }
  const map = new DataTexture(data, size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export type Dot = { x: number; z: number };
// Deterministic dart throwing with a wrapped spatial grid. Distances are
// checked across tile boundaries as well as within the repeat.
export function poissonSquare(width: number, radius: number, seed: number, attempts: number): Dot[] {
  const grid = Math.max(1, Math.floor(width / radius));
  const cells = Array.from({ length: grid * grid }, () => [] as Dot[]);
  const samples: Dot[] = [];
  for (let i = 0; i < attempts; i++) {
    const x = scatter(i, 0, seed) * width,
      z = scatter(i, 1, seed) * width;
    const a = Math.floor((x * grid) / width),
      b = Math.floor((z * grid) / width);
    let accepted = true;
    for (let j = -1; j <= 1 && accepted; j++)
      for (let k = -1; k <= 1 && accepted; k++) {
        const cell = cells[((b + j + grid) % grid) * grid + ((a + k + grid) % grid)];
        for (const p of cell) {
          const dx = Math.abs(x - p.x),
            dz = Math.abs(z - p.z);
          if (Math.min(dx, width - dx) ** 2 + Math.min(dz, width - dz) ** 2 < radius * radius) {
            accepted = false;
            break;
          }
        }
      }
    if (accepted) {
      const dot = { x, z };
      samples.push(dot);
      cells[b * grid + a].push(dot);
    }
  }
  return samples;
}

// Every density tier takes a prefix of the same point sequence, so sparse
// meadows gain blades as you approach without moving their existing tufts.
export class Meadow {
  private readonly cells = Array.from({ length: 64 }, () => [] as Dot[]);
  constructor(seed: number) {
    for (const { x, z } of poissonSquare(8, 0.118, seed + 287, 36000)) {
      const i = Math.floor(x),
        j = Math.floor(z);
      this.cells[j * 8 + i].push({ x: x - i, z: z - j });
    }
  }
  at(x: number, z: number) {
    return this.cells[(z & 7) * 8 + (x & 7)];
  }
}

// Keep the lighting passes available on large displays by limiting the
// internal pixel count. The interface retains its CSS resolution throughout.
export function renderRatio(detail: Detail, width: number, height: number, deviceRatio: number) {
  const scale = detail === "high" ? 1.25 : detail === "balanced" ? 1 : 0.8;
  const budget = detail === "high" ? 3_800_000 : detail === "balanced" ? 2_500_000 : 1_550_000;
  return Math.min(deviceRatio, scale, Math.sqrt(budget / Math.max(1, width * height)));
}
