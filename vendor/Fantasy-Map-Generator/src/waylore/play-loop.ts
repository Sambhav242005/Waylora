import { DODGE_SECONDS, type Encounters, type Impact } from "./encounters";
import { worldMotion } from "./scale";

const STEP = 1 / 120;
const MAX_STEPS = 15;
const HOLD_TICKS = { slash: 4, bolt: 1, slam: 6, fusion: 5, dodge: 3, hurt: 2 };

type Source = string | number;
export class MovementKeys {
  private readonly inputs = new Map<Source, { key: string; held: boolean; remaining: number }>();
  get size() {
    return this.inputs.size;
  }
  press(source: Source, key: string, tap = false) {
    this.inputs.set(source, { key, held: !tap, remaining: tap ? 0.2 : 0.04 });
  }
  slide(pointer: number, key: string) {
    const input = this.inputs.get(pointer);
    if (input?.held && input.key !== key) this.press(pointer, key);
  }
  release(source: Source) {
    const input = this.inputs.get(source);
    if (!input) return;
    if (input.remaining > 0) input.held = false;
    else this.inputs.delete(source);
  }
  advance(dt: number) {
    for (const [source, input] of this.inputs) {
      if (input.remaining <= 0) continue;
      input.remaining -= dt;
      if (!input.held && input.remaining <= 0) this.inputs.delete(source);
    }
  }
  clear() {
    this.inputs.clear();
  }
  motion(bearing: number) {
    let north = 0,
      south = 0,
      east = 0,
      west = 0;
    for (const { key } of this.inputs.values()) {
      if (key === "w") north = 1;
      if (key === "s") south = 1;
      if (key === "d") east = 1;
      if (key === "a") west = 1;
    }
    return worldMotion(north - south, east - west, bearing);
  }
}

export class FrameMeter {
  private readonly intervals: number[] = [];
  private elapsed = 0;
  private warmup = 2;

  reset() {
    this.intervals.length = this.elapsed = 0;
    this.warmup = 2;
  }

  sample(ms: number) {
    // First exclude the gap spent loading or paused, then the initial scene upload.
    if (this.warmup) {
      this.warmup--;
      return;
    }
    const times = this.intervals;
    times.push(ms);
    this.elapsed += ms;
    if (this.elapsed < 2000) return;
    times.sort((a, b) => a - b);
    const stats = {
      fps: Math.round((times.length * 1000) / this.elapsed),
      p95: Math.round(times[Math.ceil(times.length * 0.95) - 1]),
      longest: Math.round(times[times.length - 1])
    };
    times.length = this.elapsed = 0;
    return stats;
  }
}

export class PlayClock {
  private remainder = 0;
  private previous?: Impact;

  reset() {
    this.remainder = 0;
  }

  advance(seconds: number, tick: (dt: number) => Impact | undefined, reduced = false) {
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    this.remainder += Math.min(seconds, MAX_STEPS * STEP);
    let elapsed = 0;
    while (this.remainder >= STEP - 1e-9) {
      this.remainder -= STEP;
      const impact = tick(STEP);
      if (!reduced && impact && impact !== this.previous) this.remainder -= HOLD_TICKS[impact.kind] * STEP;
      this.previous = impact;
      elapsed += STEP;
    }
    return elapsed;
  }
}

// Integrate the same dodge curve over any slice, even the final fraction of a tick.
const roll = (t: number) => 1.9 * t * (1 + 0.72 * (1 - t));

export class Footwork {
  private x = 0;
  private z = 0;

  reset() {
    this.x = this.z = 0;
  }

  step(
    dt: number,
    forwards: number,
    sideways: number,
    speed: number,
    following: boolean,
    scene?: Pick<Encounters, "dodgeTime" | "dodgeHeading">
  ) {
    if (scene?.dodgeTime) {
      this.reset();
      const progress = 1 - scene.dodgeTime / DODGE_SECONDS;
      const distance = roll(Math.min(1, progress + dt / DODGE_SECONDS)) - roll(progress);
      return { x: Math.sin(scene.dodgeHeading) * distance, z: Math.cos(scene.dodgeHeading) * distance };
    }
    const length = Math.max(1, Math.hypot(forwards, sideways));
    const x = sideways / length,
      z = -forwards / length;
    if (following) {
      this.reset();
      return { x: x * speed * dt, z: z * speed * dt };
    }
    const reverse = x * this.x + z * this.z < 0;
    const rate = reverse ? 120 : x || z ? 36 : 65;
    const response = 1 - Math.exp(-rate * dt);
    this.x += (x - this.x) * response;
    this.z += (z - this.z) * response;
    if (Math.abs(x - this.x) < 0.005) this.x = x || 0;
    if (Math.abs(z - this.z) < 0.005) this.z = z || 0;
    return { x: this.x * dt * speed, z: this.z * dt * speed };
  }
}
