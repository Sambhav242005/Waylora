import { describe, expect, it } from "vitest";
import { DRAINAGE_DEFAULTS, drainTerrain } from "./drainage";

function basin() {
  const columns = 80,
    rows = 80,
    size = columns * rows;
  const heights = Float32Array.from({ length: size }, (_, i) => {
    const x = i % columns,
      z = Math.floor(i / columns);
    return 20 + (rows - 1 - z) * 0.2 + Math.abs(x - columns / 2) * 0.6;
  });
  const water = new Uint8Array(size);
  water.fill(1, size - columns);
  return { columns, rows, heights, water, rain: new Uint8Array(size).fill(64) };
}

describe("rainfall drainage", () => {
  it("conserves rainfall, joins tributaries and reaches outlets without cycles or uphill steps", () => {
    const { columns, rows, heights, water, rain } = basin();
    heights[40 * columns + 40] -= 8;
    const result = drainTerrain(columns, rows, heights, water, rain);
    let rainfall = 0,
      discharged = 0;
    for (let i = 0; i < heights.length; i++) {
      if (water[i] !== 1) rainfall += rain[i] / DRAINAGE_DEFAULTS.precipitationScale;
      if (result.downstream[i] < 0) discharged += result.runoff[i];
      let cell = i,
        steps = 0;
      while (result.downstream[cell] >= 0 && steps++ <= heights.length) {
        const receiver = result.downstream[cell];
        if (result.filled[receiver] > result.filled[cell]) throw Error(`Uphill flow from ${cell} to ${receiver}`);
        if (result.runoff[receiver] < result.runoff[cell]) throw Error(`Lost runoff from ${cell} to ${receiver}`);
        cell = receiver;
      }
      expect(steps).toBeLessThan(heights.length);
      expect(
        water[cell] === 1 ||
          cell % columns === 0 ||
          cell % columns === columns - 1 ||
          cell < columns ||
          cell >= (rows - 1) * columns
      ).toBe(true);
    }
    expect(discharged).toBeCloseTo(rainfall, 4);
    expect(result.streams.length).toBeGreaterThan(0);
    for (const stream of result.streams) {
      const source = stream.points[0];
      const i = Math.floor(source.z) * columns + Math.floor(source.x);
      expect(result.catchment[i]).toBeGreaterThanOrEqual(DRAINAGE_DEFAULTS.minimumCatchment);
      expect(source.flow).toBeGreaterThanOrEqual(DRAINAGE_DEFAULTS.minimumRunoff);
    }
  });

  it("does not create rivers without rainfall", () => {
    const { columns, rows, heights, water, rain } = basin();
    rain.fill(0);
    expect(drainTerrain(columns, rows, heights, water, rain).streams).toEqual([]);
  });

  it("does not terminate runoff on an existing river marking and is repeatable", () => {
    const { columns, rows, heights, water, rain } = basin();
    const marked = 40 * columns + 40;
    water[marked] = 2;
    const first = drainTerrain(columns, rows, heights, water, rain);
    expect(first.downstream[marked]).toBeGreaterThanOrEqual(0);
    expect(drainTerrain(columns, rows, heights, water, rain)).toEqual(first);
  });
});
