import { expect, it } from "vitest";
import { COLUMNS, type NativeMap, ROWS, sampleNativeWorld } from "./terrain";

it("renders native towns beside roads and derives rivers from rain even without native river paths", () => {
  const native = {
    options: { map: { seed: "42", graph: { width: COLUMNS, height: ROWS } } },
    grid: {
      points: [
        [0, 0],
        [COLUMNS / 2, 0],
        [COLUMNS, 0],
        [0, ROWS],
        [COLUMNS / 2, ROWS],
        [COLUMNS, ROWS]
      ],
      cells: {
        h: [70, 60, 70, 30, 20, 30],
        prec: [64, 64, 64, 64, 64, 64],
        c: Array.from({ length: 6 }, () => [0, 1, 2, 3, 4, 5])
      }
    },
    Grid: { findCell: (x: number, z: number) => (z < ROWS / 2 ? 0 : 3) + Math.round((x * 2) / COLUMNS) },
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
  const terrain = sampleNativeWorld(native);
  expect(terrain.settlements.map(town => town.name)).toEqual(["Rainford", "Oakstead"]);
  expect(terrain.settlements[0].radius).toBeGreaterThan(terrain.settlements[1].radius);
  expect(terrain.roads.filter(Boolean).length).toBeGreaterThan(500);
  expect(terrain.buildings.filter(Boolean).length).toBeGreaterThan(0);
  expect(terrain.residents.filter(Boolean).length).toBeGreaterThan(0);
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
