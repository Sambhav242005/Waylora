import { expect, it } from "vitest";
import { DODGE_SECONDS, type Impact } from "./encounters";
import { Footwork, FrameMeter, MovementKeys, PlayClock } from "./play-loop";

it("starts the frame sample after world loading and first paint, counting later hitches but not pauses", () => {
  const meter = new FrameMeter();
  expect(meter.sample(4032)).toBeUndefined();
  expect(meter.sample(1383)).toBeUndefined();
  for (let i = 0; i < 95; i++) expect(meter.sample(20)).toBeUndefined();
  expect(meter.sample(100)).toEqual({ fps: 48, p95: 20, longest: 100 });
  meter.sample(900);
  meter.reset();
  meter.sample(5000);
  meter.sample(60);
  for (let i = 0; i < 39; i++) expect(meter.sample(50)).toBeUndefined();
  expect(meter.sample(50)).toEqual({ fps: 20, p95: 50, longest: 50 });
});

it("covers the same distance at 12, 16, 30, 60 and 144 fps and bounds catch-up after a stall", () => {
  for (const fps of [12, 16, 30, 60, 144]) {
    const clock = new PlayClock();
    let distance = 0;
    const walk = (dt: number) => {
      expect(dt).toBeLessThanOrEqual(1 / 60);
      distance += 1.63 * dt;
      return undefined;
    };
    for (let frame = 0; frame < 3 * fps; frame++) clock.advance(1 / fps, walk);
    expect(distance).toBeCloseTo(1.63 * 3, 8);
    distance = 0;
    clock.advance(4, walk);
    expect(distance).toBeLessThanOrEqual(1.63 * 0.125 + 1e-8);
    distance = 0;
    clock.advance(1 / 60, walk);
    expect(distance).toBeCloseTo(1.63 / 60, 8);
  }
});

it("holds one slam contact for 50 ms across frame rates, with no hold in reduced motion", () => {
  for (const fps of [12, 60, 144]) {
    for (const reduced of [false, true]) {
      const clock = new PlayClock();
      const impact: Impact = { kind: "slam", age: 0 };
      let elapsed = 0;
      for (let i = 0; i < fps; i++) {
        elapsed += clock.advance(1 / fps, () => impact, reduced);
      }
      expect(elapsed).toBeCloseTo(reduced ? 1 : 0.95, 8);
    }
  }
});

it("keeps keyboard and touch holds independent, captures between-frame taps and clears them on blur", () => {
  const input = new MovementKeys();
  input.press("KeyW", "w");
  input.press("ArrowUp", "w");
  input.press(42, "d");
  input.advance(0.1);
  input.release("KeyW");
  expect(input.motion(0)).toEqual({ forwards: 1, sideways: 1 });
  input.release("ArrowUp");
  expect(input.motion(0)).toEqual({ forwards: 0, sideways: 1 });
  input.release(42);
  input.press(53, "a");
  input.release(53);
  expect(input.motion(1)).toEqual({ forwards: -1, sideways: 0 });
  input.advance(0.06);
  expect(input.size).toBe(0);
  input.press(42, "s");
  input.clear();
  input.advance(0.01);
  expect(input.size).toBe(0);
});

it("steers a held pointer across the pad without releasing another finger or reviving a cancelled press", () => {
  const input = new MovementKeys();
  input.press(1, "w");
  input.press(2, "d");
  input.slide(1, "s");
  input.advance(0.06);
  expect(input.motion(0)).toEqual({ forwards: -1, sideways: 1 });
  input.release(1);
  input.slide(1, "w");
  expect(input.motion(0)).toEqual({ forwards: 0, sideways: 1 });
  input.clear();
  input.press("a", "a", true);
  input.advance(0.19);
  expect(input.motion(0).sideways).toBe(-1);
  input.advance(0.02);
  expect(input.size).toBe(0);
});

it("accelerates immediately, normalizes diagonal travel, stops promptly and keeps routes cardinal", () => {
  const feet = new Footwork();
  const dt = 1 / 120;
  const first = feet.step(dt, 1, 1, 1, false);
  expect(first.x).toBeCloseTo(-first.z);
  expect(first.x).toBeGreaterThan(0);
  expect(Math.hypot(first.x, first.z)).toBeLessThan(dt);
  for (let i = 0; i < 35; i++) feet.step(dt, 1, 1, 1, false);
  const full = feet.step(dt, 1, 1, 1, false);
  expect(Math.hypot(full.x, full.z)).toBeCloseTo(dt, 5);
  expect(feet.step(dt, -1, 0, 1, false).z).toBeGreaterThan(0);
  expect(feet.step(dt, 0, 1, 1, true)).toMatchObject({ x: dt });
  expect(feet.step(dt, 0, 0, 1, false).z).toBe(0);
  for (let i = 0; i < 35; i++) feet.step(dt, 0, -1, 1, false);
  const coast = Array.from({ length: 12 }, () => feet.step(dt, 0, 0, 1, false).x);
  expect(coast[0]).toBeLessThan(0);
  expect(coast.at(-1)).toBe(0);
  expect(Math.abs(coast.reduce((sum, n) => sum + n, 0))).toBeLessThan(0.02);
});

it("front-loads the dodge without changing its 1.9 tile distance, including a partial final tick", () => {
  for (const fps of [12, 30, 60, 120]) {
    const feet = new Footwork();
    let total = 0;
    for (let time = DODGE_SECONDS; time > 0; time -= 1 / fps) {
      const step = feet.step(1 / fps, 1, 0, 1, false, { dodgeTime: time, dodgeHeading: Math.PI / 2 });
      total += step.x;
      expect(step.z).toBeCloseTo(0);
      if (time === DODGE_SECONDS) expect(step.x).toBeGreaterThan(1.9 / (fps * DODGE_SECONDS));
    }
    expect(total).toBeCloseTo(1.9, 8);
  }
});
