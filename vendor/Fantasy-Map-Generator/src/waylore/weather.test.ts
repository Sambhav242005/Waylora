import { describe, expect, it } from "vitest";
import { weatherFront, weatherNoise, WorldClock } from "./weather";

describe("living-world weather and clock", () => {
  it("keeps seeded fronts bounded, continuous and moving", () => {
    const samples = Array.from({ length: 100 }, (_, x) => weatherFront(x * 3, x, 8, 31821));
    expect(samples.every(v => v >= 0 && v <= 1)).toBe(true);
    expect(weatherFront(28, 53, 8, 31821)).toBe(weatherFront(28, 53, 8, 31821));
    expect(weatherFront(28, 53, 8, 31821)).not.toBe(weatherFront(28, 53, 18, 31821));
    expect(Math.abs(weatherNoise(1 - 0.0001, 2.4, 42) - weatherNoise(1 + 0.0001, 2.4, 42))).toBeLessThan(0.001);
  });

  it("advances without walking, pauses safely, and never catches up hidden-tab time", () => {
    const clock = new WorldClock();
    expect(clock.tick(0.5, 1, true)).toBe(false);
    expect(clock.tick(0.5, 1, true)).toBe(true);
    clock.tick(0.5, 1, true);
    expect(clock.tick(5, 1, false)).toBe(false);
    expect(clock.tick(0.5, 1, true)).toBe(false);
    expect(clock.tick(500, 1, true)).toBe(true);
    expect(clock.tick(500, 0, true)).toBe(false);
    expect(clock.tick(0.5, 1, true)).toBe(false);
  });
});
