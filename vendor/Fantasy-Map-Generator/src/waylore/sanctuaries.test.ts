import { expect, it } from "vitest";
import { DISCIPLINES } from "./encounters";
import { placeShrines, trailTo } from "./sanctuaries";
import { COLUMNS, cellAt, ROWS } from "./terrain";

const spawn = { x: 33.5, z: 21.5 };
const start = cellAt(spawn.x, spawn.z);
const clear = () => false;

function sea() {
  const size = COLUMNS * ROWS;
  return {
    seed: 31821,
    biomes: new Uint8Array(size).fill(4),
    water: new Uint8Array(size).fill(1),
    buildings: new Uint8Array(size),
    roads: new Uint8Array(size),
    ground: new Float32Array(size).fill(30),
    fields: new Uint8Array(size)
  };
}

it("guides travelers from a roadside shrine of the story power into four distinct habitats", () => {
  const land = sea();
  land.roads.fill(1, start, start + 200);
  for (let x = 0; x < 200; x++) {
    for (let z = 0; z < 4; z++) {
      const i = start + x + z * COLUMNS;
      land.water[i] = 0;
      land.biomes[i] = x < 24 ? 12 : x < 50 ? 10 : x < 85 ? 4 : x < 130 ? 1 : 7;
    }
  }
  const shrines = placeShrines(land, spawn, "Alchemy", new Set());
  expect(shrines).toEqual(placeShrines(land, spawn, "Alchemy", new Set()));
  expect(shrines[0].power).toBe("Alchemy");
  expect(new Set(shrines.map(site => site.power))).toEqual(new Set(DISCIPLINES));
  expect(new Set(shrines.map(site => site.name)).size).toBe(5);
  expect(new Set(shrines.flatMap(site => [site.tile, site.guardian])).size).toBe(10);
  expect(shrines.map(site => land.biomes[site.tile])).toEqual([12, 10, 4, 1, 7]);
  const steps: number[] = [];
  for (const { tile, guardian } of shrines) {
    expect(land.roads[tile] || land.roads[guardian]).toBe(0);
    expect(land.roads[tile - COLUMNS]).toBe(1);
    expect(trailTo(land, tile - COLUMNS, tile, clear)).toEqual([tile - COLUMNS, tile]);
    expect(trailTo(land, guardian, tile, clear)).toEqual([guardian, tile]);
    steps.push(trailTo(land, start, tile, clear).length - 1);
  }
  expect(steps[0]).toBeGreaterThanOrEqual(12);
  expect(steps[0]).toBeLessThanOrEqual(18);
  expect(steps.slice(1).every((distance, i) => distance > steps[i] + 10)).toBe(true);
});

it("prefers a nearby native biome over an equally accessible patch of grass", () => {
  const land = sea();
  land.water.fill(0, start, start + 240);
  land.biomes[start + 43] = 10;
  const shrines = placeShrines(land, spawn, "Summoning", new Set());
  expect(shrines.find(site => site.power === "Magic")?.tile).toBe(start + 43);
  expect(trailTo(land, start + 239, shrines[0].tile, clear)).toHaveLength(225);
});

it("fits a single pair on a narrow shore and never uses the island across the strait", () => {
  const land = sea();
  land.water.fill(0, start, start + 18);
  land.water.fill(0, start + 19, start + 250);
  land.fields[start + 15] = 1;
  const occupied = new Set([start + 14, start + 16]);
  const shrines = placeShrines(land, spawn, "Aura", occupied);
  expect(shrines).toHaveLength(1);
  for (const tile of [shrines[0].tile, shrines[0].guardian]) {
    expect(tile).toBeGreaterThan(start);
    expect(tile).toBeLessThan(start + 14);
  }
  expect(occupied.size).toBe(2);
  land.buildings[start + 7] = 1;
  expect(placeShrines(land, spawn, "Aura", occupied)).toEqual([]);
});

it("reroutes around disasters and only crosses a river on a bridge", () => {
  const land = sea();
  const goal = start + 2;
  land.water.fill(0, start, goal + 1);
  land.water.fill(0, start + COLUMNS, goal + COLUMNS + 1);
  const flooded = (i: number) => i === start + 1;
  const bridge = start + COLUMNS + 1;
  land.water[bridge] = 2;
  expect(trailTo(land, start, goal, clear)).toEqual([start, start + 1, goal]);
  expect(trailTo(land, start, goal, flooded)).toEqual([]);
  land.roads[bridge] = 1;
  expect(trailTo(land, start, goal, flooded)).toEqual([start, start + COLUMNS, bridge, goal + COLUMNS, goal]);
  land.water[bridge] = 1;
  expect(trailTo(land, start, goal, flooded)).toEqual([]);
  expect(trailTo(land, start, start + 1, flooded)).toEqual([]);
});

it("respects cliffs, walls, map boundaries and both endpoints", () => {
  const land = sea();
  const end = COLUMNS - 1;
  land.water.fill(0, end - 1, end + 2);
  expect(trailTo(land, end, end, clear)).toEqual([end]);
  expect(trailTo(land, end, end + 1, clear)).toEqual([]);
  expect(trailTo(land, end, -1, clear)).toEqual([]);
  land.ground[end] += 7;
  expect(trailTo(land, end - 1, end, clear)).toEqual([]);
  land.ground[end]--;
  expect(trailTo(land, end - 1, end, clear)).toEqual([end - 1, end]);
  land.buildings[end] = 1;
  expect(trailTo(land, end - 1, end, clear)).toEqual([]);
});
