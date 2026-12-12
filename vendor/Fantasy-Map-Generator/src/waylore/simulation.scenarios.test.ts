import Alea from "alea";
import { expect, it, vi } from "vitest";
import { GenerationPipeline } from "@/model/generation-pipeline";
import { Grid } from "@/model/graph/grid-generator";
import { Pack } from "@/model/graph/pack-generator";
import { Rivers } from "@/model/physical/river-generator";
import { applyWayloreClimate } from "@/services/waylore-generation";
import { planJourney } from "./journey";
import { WorldSimulation } from "./simulation";
import { COLUMNS, type NativeMap, ROWS, sampleNativeWorld } from "./terrain";

it("runs weather and a real river crossing on the starter world with conservative replay", async () => {
  Object.assign(globalThis, { grid: undefined, pack: {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const random = vi.spyOn(Math, "random").mockImplementation(Alea("31821"));
  try {
    options.map.seed = "31821";
    options.map.graph = { ...options.map.graph, width: 1440, height: 960, points: 10000 };
    applyWayloreClimate({ template: "highIsland", relief: 0.5, precipitation: 120, equator: 18, pole: -28 });
    await GenerationPipeline.run({ relief: 0.5 });
    const native = { grid, pack, options, Grid, Pack, Rivers } as unknown as NativeMap;
    const terrain = sampleNativeWorld(native);
    expect(terrain.valley).toBeDefined();
    const simulation = new WorldSimulation({
      columns: COLUMNS,
      rows: ROWS,
      seed: 31821,
      ground: terrain.ground,
      water: terrain.water,
      roads: terrain.roads,
      buildings: terrain.buildings,
      biomes: terrain.biomes,
      precipitation: terrain.precipitation,
      temperature: terrain.temperature,
      downstream: terrain.drainage.downstream,
      crossing: terrain.valley!.crossingPath,
      destination: "the far-bank town"
    });
    expect(simulation.stormCatchment.filter(Boolean).length).toBeGreaterThan(1);
    const journey = planJourney(simulation.map, terrain.settlements, simulation.map.crossing);
    expect(journey).toBeDefined();
    const explorer = new WorldSimulation({ ...simulation.map, journey });
    explorer.advance("seasonal");
    expect(explorer.state.disaster?.phase).toBe("warning");
    const warning = explorer.state.disaster!;
    console.info("Starter warning", { kind: warning.kind, origin: warning.origin, tiles: warning.tiles.length });
    expect(warning.tiles.every(i => !terrain.water[i] && !terrain.buildings[i])).toBe(true);
    expect(warning.tiles).not.toContain(journey!.origin.tile);
    const first = simulation.advance("storm");
    expect(Math.abs(first.residual)).toBeLessThan(0.000001);
    for (let i = 0; i < 23; i++) simulation.advance("storm");
    const peak = simulation.map.crossing.reduce((depth, i) => Math.max(depth, simulation.floodDepth(i)), 0);
    console.info("Starter storm scenario", {
      peak,
      closed: simulation.state.closed,
      events: simulation.state.events.map(event => event.kind),
      catchment: simulation.stormCatchment.filter(Boolean).length
    });
    expect(simulation.state.surface.some(depth => depth > 0.12)).toBe(true);
    const floodedRoads = simulation.map.roads.filter((road, i) => road && simulation.blocked(i)).length;
    expect(floodedRoads, `Crossing peak overflow ${peak}`).toBeGreaterThan(0);
    const restored = new WorldSimulation(simulation.map);
    restored.restore(simulation.state);
    expect(restored.advance("dry")).toEqual(simulation.advance("dry"));
    const courier = new WorldSimulation(simulation.map);
    courier.choose("crossing");
    for (let turn = 0; turn < 60 && courier.state.courier.status === "traveling"; turn++) courier.advance("dry");
    expect(courier.state.courier.status).toBe("delivered");
  } finally {
    random.mockRestore();
    vi.unstubAllGlobals();
  }
}, 120000);
