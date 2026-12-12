import { expect, it } from "vitest";
import { POWER_INFO } from "./encounters";
import type { Block } from "./figures";
import { FUSIONS, type Fusion, type FusionBurst, type FusionKind } from "./fusion";
import { drawFusion, fusionEffects, fusionIcon } from "./fusion-art";
import { COLUMNS, cellAt, inside, ROWS } from "./terrain";

const terrain = new Float32Array(COLUMNS * ROWS);
for (let i = 0; i < terrain.length; i++) terrain[i] = (i % 9) * 0.1;

function burst(art: Fusion): FusionBurst {
  const origin = { x: 12.5, z: 8.5 };
  const limits: Partial<Record<FusionKind, number>> = { arc: 4, bloom: 4, choir: 6, swarm: 3, grove: 3 };
  const count = limits[art.kind] ?? 1;
  const targets = Array.from({ length: count }, (_, i) =>
    art.range ? { x: origin.x + 2 + i * 0.6, z: origin.z + (i % 2) } : origin
  );
  return { ...origin, targets, art, duration: 0.8, time: 0.45 };
}

function draw(effect: FusionBurst) {
  const parts: Parameters<Block>[] = [];
  fusionEffects((...args) => parts.push(args), effect, terrain);
  return parts;
}

it("animates distinct formations in both discipline colors and releases the particles at expiry", () => {
  const shapes = new Set<string>();
  for (const art of FUSIONS) {
    const effect = burst(art);
    const parts = draw(effect);
    expect(parts.length).toBeGreaterThan(10);
    expect(draw(effect)).toEqual(parts);
    expect(draw({ ...effect, time: 0.71 })).not.toEqual(parts);
    expect(draw({ ...effect, time: 0 })).toEqual([]);
    expect(draw({ ...effect, targets: [] })).toEqual([]);
    for (const power of art.powers) expect(parts.some(part => part[6] === POWER_INFO[power].color)).toBe(true);
    shapes.add(JSON.stringify(parts.map(part => part.slice(0, 6))));
  }
  expect(shapes.size).toBe(10);
});

it("samples only valid terrain tiles near all four boundaries and keeps each frame bounded", () => {
  for (const art of FUSIONS) {
    for (const x of [0.01, COLUMNS - 0.01]) {
      for (const z of [0.01, ROWS - 0.01]) {
        const effect = { ...burst(art), x, z, targets: [{ x, z }] };
        for (let tick = 0; tick < 16; tick++) {
          const parts = draw({ ...effect, time: 0.8 - tick * 0.05 });
          expect(parts.length).toBeLessThan(600);
          for (const [px, py, pz, w, h, d, color, pitch, roll] of parts) {
            if (
              !inside(px, pz) ||
              ![px, py, pz, w, h, d, pitch, roll].every(Number.isFinite) ||
              Math.min(w, h, d) <= 0 ||
              !/^#[0-9a-f]{6}$/i.test(color)
            )
              throw Error(`Invalid ${art.kind} particle`);
            const dy = py - terrain[cellAt(px, pz)];
            if (dy < 0 || dy > 4 || Math.hypot(px - x, pz - z) > 2) throw Error(`Out-of-bounds ${art.kind} particle`);
          }
        }
      }
    }
  }
});

function paper() {
  const marks: { x: number; y: number; w: number; h: number; color: string }[] = [];
  const states: string[] = [];
  const ctx = {
    fillStyle: "",
    save() {
      states.push("save");
    },
    restore() {
      states.push("restore");
    },
    fillRect(x: number, y: number, w: number, h: number) {
      marks.push({ x, y, w, h, color: String(this.fillStyle) });
    }
  } as CanvasRenderingContext2D;
  return { marks, states, ctx };
}

it("draws the same particles in the overhead camera and pixel-aligned, distinct icons", () => {
  const icons = new Set<string>();
  for (const art of FUSIONS) {
    const effect = burst(art);
    const map = paper(),
      icon = paper();
    drawFusion(map.ctx, effect, -22, 63, 27);
    expect(map.states).toEqual(["save", "restore"]);
    expect(map.marks.map(mark => mark.color)).toEqual(draw(effect).map(part => part[6]));
    fusionIcon(icon.ctx, art, 34);
    expect(icon.states).toEqual(["save", "restore"]);
    for (const power of art.powers) expect(icon.marks.some(mark => mark.color === POWER_INFO[power].color)).toBe(true);
    expect(
      icon.marks.every(
        ({ x, y, w, h }) => [x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0 && x + w <= 34 && y + h <= 34
      )
    ).toBe(true);
    icons.add(JSON.stringify(icon.marks.map(({ x, y }) => [x, y])));
  }
  expect(icons.size).toBe(10);
});
