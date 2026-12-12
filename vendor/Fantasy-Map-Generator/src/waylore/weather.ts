// Seeded weather texture; scales and speeds are provisional visual/gameplay defaults.
const smooth = (v: number) => v * v * (3 - 2 * v);
const hash = (x: number, y: number, seed: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 0.017) * 43758.5453;
  return value - Math.floor(value);
};

export function weatherNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    sx = smooth(x - ix),
    sy = smooth(y - iy);
  const north = hash(ix, iy, seed) * (1 - sx) + hash(ix + 1, iy, seed) * sx;
  const south = hash(ix, iy + 1, seed) * (1 - sx) + hash(ix + 1, iy + 1, seed) * sx;
  return north * (1 - sy) + south * sy;
}

export function weatherFront(x: number, y: number, hour: number, seed: number): number {
  return (
    weatherNoise(x / 48 - hour / 14, y / 62 + hour / 31, seed) * 0.72 +
    weatherNoise(x / 17 - hour / 22, y / 23, seed + 11) * 0.28
  );
}

export class WorldClock {
  private elapsed = 0;
  reset(): void {
    this.elapsed = 0;
  }
  tick(seconds: number, interval: number, allowed: boolean): boolean {
    if (!allowed || interval <= 0) {
      this.reset();
      return false;
    }
    this.elapsed += Math.max(0, Math.min(0.5, seconds));
    if (this.elapsed < interval) return false;
    this.reset();
    return true;
  }
}
