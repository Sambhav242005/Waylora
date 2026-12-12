import { expect, it } from "vitest";
import { layStreets } from "./streets";
import type { WorldDirection } from "./terrain";

const columns = 24;
const rows = 24;
const size = columns * rows;
const town = { x: 12, z: 12, radius: 9 };

function streets(layout: WorldDirection["layout"], angle = 0) {
  const grid = {
    columns,
    rows,
    water: new Uint8Array(size),
    roads: new Uint8Array(size),
    buildings: new Uint8Array(size),
    ground: new Float32Array(size)
  };
  grid.water.fill(2, 8 * columns, 9 * columns);
  grid.ground.fill(50, 17 * columns);
  grid.buildings[11 * columns + 11] = 1;
  grid.roads.fill(1, 15 * columns, 16 * columns);
  layStreets(grid, town, layout, angle);
  return grid;
}

it("uses distinct reproducible layouts and rotates the plan within a town", () => {
  const market = streets("market").roads;
  expect(streets("market").roads).toEqual(market);
  expect(streets("market", 1.2).roads).not.toEqual(market);
  expect(streets("citadel").roads).not.toEqual(market);
  expect(streets("hamlet").roads.filter(Boolean).length).toBeLessThan(market.filter(Boolean).length);
});

it.each(["market", "citadel", "hamlet"] as const)(
  "keeps every %s street connected to the trade route across dry, walkable land",
  layout => {
    const { roads, water, buildings, ground } = streets(layout, 0.79);
    const connected = new Set([15 * columns + 12]);
    for (const i of connected) {
      for (const n of [i - 1, i + 1, i - columns, i + columns]) {
        if (roads[n] && Math.abs((n % columns) - (i % columns)) <= 1 && Math.abs(ground[n] - ground[i]) <= 6)
          connected.add(n);
      }
    }
    expect(connected.has(12 * columns + 12)).toBe(true);
    expect(roads.every((road, i) => !road || (!water[i] && !buildings[i] && connected.has(i)))).toBe(true);
  }
);
