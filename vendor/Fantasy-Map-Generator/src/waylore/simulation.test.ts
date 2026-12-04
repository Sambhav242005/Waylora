import { describe, expect, it } from "vitest";
import { SIMULATION_DEFAULTS, type SimulationMap, WorldSimulation } from "./simulation";

function valley(): SimulationMap {
  const columns = 11,
    rows = 11,
    size = columns * rows;
  return {
    columns,
    rows,
    seed: 42,
    ground: Float32Array.from(
      { length: size },
      (_, i) => 21 + (rows - 1 - Math.floor(i / columns)) * 0.1 + Math.abs((i % columns) - 5) * 0.1
    ),
    water: new Uint8Array(size),
    roads: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(4),
    precipitation: new Uint8Array(size).fill(64),
    temperature: new Float32Array(size).fill(15),
    downstream: Int32Array.from({ length: size }, (_, i) => (i < size - columns ? i + columns : -1)),
    crossing: [],
    destination: "Oakstead"
  };
}

describe("weather, water and story", () => {
  it("conserves water and soil sediment through rain, evaporation, groundwater and outlets", () => {
    const map = valley();
    map.crossing = [104];
    const simulation = new WorldSimulation(map);
    for (let i = 0; i < 36; i++) {
      const audit = simulation.advance(i < 12 ? "storm" : "dry");
      expect(Math.abs(audit.residual)).toBeLessThan(SIMULATION_DEFAULTS.waterTolerance);
      expect(Math.abs(audit.sedimentResidual)).toBeLessThan(SIMULATION_DEFAULTS.sedimentTolerance);
      expect(simulation.state.surface.every(n => n >= 0)).toBe(true);
    }
    expect(simulation.state.groundwater.some(n => n > 0)).toBe(true);
    expect(simulation.state.deposit.some(n => n > 0)).toBe(true);
  });

  it("holds water in a depression below its rim and spills only after it fills", () => {
    const map = valley();
    map.ground.fill(24);
    map.ground[60] = 20;
    const simulation = new WorldSimulation(map);
    simulation.state.soil.fill(0);
    simulation.state.groundwater.fill(0);
    simulation.state.surface[60] = 1;
    simulation.advance("dry");
    expect(simulation.state.surface[60]).toBeGreaterThan(0.9);
    expect(simulation.state.surface[59]).toBe(0);
    simulation.state.surface[60] = 10;
    simulation.advance("dry");
    expect(simulation.state.surface[59]).toBeGreaterThan(0);
  });

  it("produces more runoff on saturated soil and stores frozen precipitation as snow", () => {
    const map = valley();
    map.crossing = [104];
    const dry = new WorldSimulation(map),
      wet = new WorldSimulation(map);
    wet.state.soil.fill(SIMULATION_DEFAULTS.soilCapacity);
    wet.state.groundwater.fill(SIMULATION_DEFAULTS.groundwaterCapacity);
    dry.advance("storm");
    wet.advance("storm");
    expect(wet.state.surface.reduce((a, b) => a + b, 0)).toBeGreaterThan(dry.state.surface.reduce((a, b) => a + b, 0));
    map.temperature.fill(-20);
    const frozen = new WorldSimulation(map);
    frozen.advance("storm");
    expect(frozen.state.snow.some(n => n > 0)).toBe(true);
  });

  it("replays deterministic weather and restores an identical continuation", () => {
    const map = valley();
    map.crossing = [104];
    const first = new WorldSimulation(map),
      second = new WorldSimulation(map);
    for (let i = 0; i < 5; i++) {
      expect(first.advance("seasonal")).toEqual(second.advance("seasonal"));
    }
    const restored = new WorldSimulation(map);
    restored.restore(structuredClone(first.state));
    expect(restored.advance("storm")).toEqual(first.advance("storm"));
    expect(restored.state).toEqual(first.state);
    const invalid = structuredClone(first.state);
    invalid.soil[0] = Number.NaN;
    const previous = restored.state;
    expect(() => restored.restore(invalid)).toThrow("Invalid saved soil");
    expect(restored.state).toBe(previous);
  });

  it("records flood transitions once and makes delivery depend on actual route safety", () => {
    const map = valley();
    map.crossing = [59, 60, 61];
    map.roads[59] = map.roads[60] = map.roads[61] = 1;
    const simulation = new WorldSimulation(map);
    simulation.state.surface[60] = 2;
    map.ground[60] = 19;
    simulation.bed[60] = 38;
    simulation.advance("dry");
    simulation.advance("dry");
    expect(simulation.state.events.filter(e => e.kind === "closed")).toHaveLength(1);
    expect(() => simulation.choose("crossing")).toThrow("No safe connected road");
    expect(() => simulation.choose("detour")).toThrow("No safe connected road");
    simulation.state.surface.fill(0);
    simulation.advance("dry");
    expect(simulation.state.events.filter(e => e.kind === "reopened")).toHaveLength(1);
    simulation.choose("crossing");
    simulation.advance("dry");
    simulation.advance("dry");
    expect(simulation.state.courier.status).toBe("delivered");
    expect(simulation.state.events.at(-1)?.kind).toBe("arrived");
  });

  it("finds a real safe road detour and preserves position when the courier waits", () => {
    const map = valley();
    map.crossing = [59, 60, 61];
    for (const i of [59, 60, 61, 48, 49, 50]) map.roads[i] = 1;
    const simulation = new WorldSimulation(map);
    simulation.state.surface[60] = 1;
    expect(() => simulation.choose("crossing")).toThrow("flooded crossing");
    simulation.choose("detour");
    expect(simulation.state.courier.route).toEqual([48, 49, 50, 61]);
    simulation.advance("dry");
    expect(simulation.state.courier.current).toBe(48);
    simulation.choose("wait");
    simulation.advance("dry");
    expect(simulation.state.courier.current).toBe(48);
    simulation.choose("detour");
    expect(simulation.state.courier.route).toEqual([49, 50, 61]);
  });
});
