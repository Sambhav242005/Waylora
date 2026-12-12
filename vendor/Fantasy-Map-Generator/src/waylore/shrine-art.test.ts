import { expect, it } from "vitest";
import { DISCIPLINES, type Discipline, POWER_INFO } from "./encounters";
import type { Block } from "./figures";
import { shrineIcon, shrineModel, wardenCrown } from "./shrine-art";

type Part = Parameters<Block>;
const states = ["guarded", "ready", "claimed"] as const;

function draw(power: Discipline, time: number, state: (typeof states)[number], tracked = false) {
  const parts: Part[] = [];
  shrineModel((...args) => parts.push(args), power, time, state, tracked);
  return parts;
}

function bounds(parts: Part[]) {
  let edge = 0,
    top = 0,
    bottom = Infinity;
  for (const [x, y, z, w, h, d, color, pitch = 0, roll = 0] of parts) {
    if (Math.min(w, h, d) <= 0 || !/^#[0-9a-f]{6}$/i.test(color)) throw Error("Invalid shrine block");
    const width = Math.abs(Math.cos(roll)) * w + Math.abs(Math.sin(roll)) * h;
    const rotated = Math.abs(Math.sin(roll)) * w + Math.abs(Math.cos(roll)) * h;
    const height = Math.abs(Math.cos(pitch)) * rotated + Math.abs(Math.sin(pitch)) * d;
    const depth = Math.abs(Math.cos(pitch)) * d + Math.abs(Math.sin(pitch)) * rotated;
    edge = Math.max(edge, Math.abs(x) + width / 2, Math.abs(z) + depth / 2);
    bottom = Math.min(bottom, y - height / 2);
    top = Math.max(top, y + height / 2);
  }
  return { edge, top, bottom };
}

it("keeps shrine bases grounded, animates each relic and reserves a tall beacon for a tracked site", () => {
  const shapes = new Set<string>();
  for (const power of DISCIPLINES) {
    const guarded = draw(power, 0, "guarded");
    shapes.add(JSON.stringify(guarded.map(([x, y, z, w, h, d]) => [x, y, z, w, h, d])));
    expect(guarded.some(part => part[6] === POWER_INFO[power].color)).toBe(true);
    expect(draw(power, 1, "guarded")).not.toEqual(guarded);
    for (const state of states) {
      for (let tick = 0; tick < 17; tick++) {
        const time = tick * 0.41;
        const model = draw(power, time, state);
        const tracked = draw(power, time, state, true);
        const { edge, top, bottom } = bounds(model);
        expect(bottom).toBeCloseTo(0);
        expect(top).toBeGreaterThan(1.7);
        expect(top).toBeLessThan(2.15);
        expect(edge).toBeLessThan(0.64);
        expect(tracked.length).toBeLessThan(100);
        expect(bounds(tracked).top).toBeGreaterThan(4.5);
        expect(model[0]).toEqual(guarded[0]);
      }
    }
  }
  expect(shapes.size).toBe(DISCIPLINES.length);
});

it("floats a small warden crown in the shrine colour above any supplied head height", () => {
  for (const power of DISCIPLINES) {
    const parts: Part[] = [];
    wardenCrown((...args) => parts.push(args), power, 1.3, 1.9);
    expect(parts.some(part => part[6] === POWER_INFO[power].color)).toBe(true);
    const { bottom, top, edge } = bounds(parts);
    expect(bottom).toBeGreaterThan(1.9);
    expect(top).toBeLessThan(2.4);
    expect(edge).toBeLessThan(0.4);
  }
});

it("distinguishes every shrine and claim state without changing the caller's canvas transform", () => {
  const icons = new Set<string>();
  for (const power of DISCIPLINES)
    for (const state of states)
      for (const tracked of [true, false]) {
        const marks: string[] = [];
        const ctx = {
          fillStyle: "",
          save() {
            marks.push("save");
          },
          restore() {
            marks.push("restore");
          },
          translate(x: number, y: number) {
            marks.push(`origin ${x},${y}`);
          },
          scale(x: number, y: number) {
            marks.push(`scale ${x},${y}`);
          },
          fillRect(x: number, y: number, w: number, h: number) {
            marks.push([x, y, w, h, this.fillStyle].join(","));
          }
        } as CanvasRenderingContext2D;
        shrineIcon(ctx, 100, 130, 34, power, state, tracked);
        expect(marks.slice(0, 3)).toEqual(["save", "origin 83,113", "scale 2,2"]);
        expect(marks.at(-1)).toBe("restore");
        icons.add(marks.join("/"));
      }
  expect(icons.size).toBe(DISCIPLINES.length * states.length * 2);
});
