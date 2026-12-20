import { expect, it } from "vitest";
import { censusCSV, peoplePerRoof, totals } from "./census";
import { DEFAULT_TILE_PIXELS } from "./explorer";
import {
  COLUMNS,
  defaultDirection,
  MAP_SIZES,
  type NativeMap,
  sampleNativeWorld,
  shapeWildlands,
  terrainAudit
} from "./terrain";

function nativeMap(): NativeMap {
  const { columns: width, rows: height } = MAP_SIZES.classic;
  return {
    options: {
      map: {
        seed: "42",
        graph: { width, height },
        units: { population: { scale: 500, urbanization: { rate: 1.5 } } }
      }
    },
    grid: {
      points: [
        [0, 0],
        [width / 2, 0],
        [width, 0],
        [0, height],
        [width / 2, height],
        [width, height]
      ],
      cells: {
        h: [70, 60, 70, 30, 20, 30],
        prec: [64, 64, 64, 64, 64, 64],
        c: Array.from({ length: 6 }, () => [0, 1, 2, 3, 4, 5])
      }
    },
    Grid: { findCell: (x: number, z: number) => (z < height / 2 ? 0 : 3) + Math.round((x * 2) / width) },
    Pack: { findCell: () => 0 },
    pack: {
      cells: { biome: [4] },
      rivers: [],
      routes: [
        {
          group: "roads",
          points: [
            [40, 150],
            [560, 150]
          ]
        }
      ],
      burgs: [
        { i: 1, name: "Rainford", x: 200, y: 150, capital: 1, population: 100 },
        { i: 2, name: "Oakstead", x: 400, y: 150, population: 1 },
        { i: 3, name: "Removed", x: 300, y: 150, removed: true }
      ]
    }
  } as unknown as NativeMap;
}

it("renders native towns beside roads and derives rivers from rain even without native river paths", () => {
  const native = nativeMap();
  const terrain = sampleNativeWorld(native);
  expect(terrain.settlements.map(town => town.name)).toEqual(["Rainford", "Oakstead"]);
  expect(terrain.settlements[0].radius).toBeGreaterThan(terrain.settlements[1].radius);
  // The same 200-unit trip now takes 300 steps without enlarging the player.
  expect(terrain.settlements[1].x - terrain.settlements[0].x).toBe(300);
  expect(terrain.ground.length).toBe(918 * 612);
  expect(DEFAULT_TILE_PIXELS).toBe(27);
  expect(terrain.roads.filter(Boolean).length).toBeGreaterThan(750);
  expect(terrain.buildings.filter(Boolean).length).toBeGreaterThan(0);
  expect(totals(terrain.census)).toMatchObject({
    cities: 1,
    population: 75750,
    roofs: terrain.buildings.filter(Boolean).length,
    villagers: terrain.residents.filter(Boolean).length
  });
  const town = { ...terrain.census[1], name: '=SUM("1",2)', roofs: 0 };
  expect(peoplePerRoof(town)).toBeNull();
  expect(censusCSV([town])).toContain(`"'=SUM(""1"",2)"`);
  expect(terrain.residents.filter(Boolean).length).toBeGreaterThan(0);
  expect(terrain.fields.some(Boolean)).toBe(true);
  expect(
    terrain.fields.every((field, i) => !field || !(terrain.water[i] || terrain.roads[i] || terrain.buildings[i]))
  ).toBe(true);
  expect(
    terrain.residents.every(
      (outfit, i) => !outfit || (outfit === 4 && terrain.roads[i] && !terrain.water[i] && !terrain.buildings[i])
    )
  ).toBe(true);
  expect(terrain.visibleRivers).toBeGreaterThan(0);
  expect(terrain.riverPixels.some(Boolean)).toBe(true);
  for (let i = 0; i < terrain.buildings.length; i++) {
    if (!terrain.buildings[i]) continue;
    expect(terrain.water[i]).toBe(0);
    expect(terrain.roads[i]).toBe(0);
    expect([i - 1, i + 1, i - COLUMNS, i + COLUMNS].some(n => terrain.roads[n])).toBe(true);
  }
  for (let i = 0; i < terrain.drainage.downstream.length; i++) {
    const receiver = terrain.drainage.downstream[i];
    if (receiver >= 0 && terrain.heights[receiver] > terrain.heights[i]) throw Error("Displayed river flows uphill");
  }
});

it("fits directed streets, roofs and farms without moving the native route or overwriting a different story", async () => {
  const native = nativeMap();
  const direction = defaultDirection(42);
  const terrain = sampleNativeWorld(native, true, direction);
  const classic = sampleNativeWorld(native);
  expect(terrain.roads.filter(Boolean).length).toBeGreaterThan(classic.roads.filter(Boolean).length);
  expect(classic.roads.every((road, tile) => !road || terrain.roads[tile])).toBe(true);
  expect(terrain.buildings.filter(Boolean).length).toBeGreaterThan(classic.buildings.filter(Boolean).length);
  expect(terrain.fields.every((f, i) => !f || !(terrain.buildings[i] || terrain.roads[i] || terrain.water[i]))).toBe(
    true
  );
  expect(
    terrain.buildings.every(
      (roof, i) =>
        !roof ||
        (!terrain.roads[i] &&
          !terrain.water[i] &&
          [i - 1, i + 1, i - COLUMNS, i + COLUMNS].some(
            n => terrain.roads[n] && !terrain.water[n] && Math.abs(terrain.ground[n] - terrain.ground[i]) <= 6
          ))
    )
  ).toBe(true);
  const audit = await terrainAudit(terrain, "fixture");
  const other = await terrainAudit({ ...terrain, direction: { ...direction, threat: "high" } }, "fixture");
  expect(other.terrainHash).not.toBe(audit.terrainHash);
});

it("generates reproducible wildlands without moving roads, oceans or desert habitat", () => {
  const sample = (seed: number) => {
    const width = 96,
      size = width ** 2;
    const height = new Float32Array(size).fill(42);
    const water = new Uint8Array(size),
      roads = new Uint8Array(size);
    const biome = new Uint8Array(size).fill(5);
    water.fill(1, 0, width);
    height.fill(10, 0, width);
    roads.fill(1, width * 8, width * 9);
    biome.fill(1, width, width * 2);
    shapeWildlands(width, height, water, roads, biome, seed);
    expect(height.slice(0, width).every(h => h === 10)).toBe(true);
    expect(height.slice(width * 8, width * 9).every(h => h === 42)).toBe(true);
    expect(biome.slice(width, width * 2).every(b => b === 1)).toBe(true);
    expect(new Set(biome).size).toBeGreaterThan(2);
    expect(Math.max(...height)).toBeGreaterThan(48);
    return { height, biome };
  };
  const original = sample(724);
  expect(sample(724)).toEqual(original);
  expect(sample(725).height).not.toEqual(original.height);
});
