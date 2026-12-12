import { expect, it } from "vitest";
import { type JourneyPlan, planJourney, RoadGuide, reachableStops, roadPath, roadStops } from "./journey";
import { type SimulationMap, WorldSimulation } from "./simulation";

function world(): SimulationMap {
  const columns = 12,
    rows = 5,
    size = columns * rows;
  const roads = new Uint8Array(size);
  roads.fill(1, 24, 36);
  const journey: JourneyPlan = {
    origin: { name: "Oakstead", tile: 25 },
    destination: { name: "Rainford", tile: 34 },
    path: Array.from({ length: 10 }, (_, i) => 25 + i)
  };
  return {
    columns,
    rows,
    seed: 42,
    roads,
    ground: new Float32Array(size).fill(22),
    water: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(4),
    precipitation: new Uint8Array(size).fill(30),
    temperature: new Float32Array(size).fill(15),
    downstream: new Int32Array(size).fill(-1),
    crossing: [29, 30],
    destination: "Rainford",
    journey
  };
}

it("lists connected road stops nearest first without offering a flooded or missing road", () => {
  const map = world();
  const places = roadStops(map, [
    { name: "Rainford", x: 10.5, z: 2.5, radius: 1 },
    { name: "Oakstead", x: 1.5, z: 2.5, radius: 1 },
    { name: "Brook", x: 3.5, z: 2.5, radius: 1 }
  ]);
  expect(reachableStops(map, 25, places, () => false)).toEqual([
    { index: 2, steps: 2 },
    { index: 0, steps: 9 }
  ]);
  expect(reachableStops(map, 25, places, i => i === 30)).toEqual([{ index: 2, steps: 2 }]);
  expect(reachableStops(map, 25, places, i => i === 25)).toEqual([]);
  map.roads.fill(0);
  expect(roadStops(map, [{ name: "Island", x: 1, z: 2, radius: 1 }])).toEqual([]);
});

it("reroutes around a flooded bridge, loses the bypass and recovers as water recedes", () => {
  const map = world();
  map.roads.fill(1, 17, 20);
  map.water[30] = 2;
  const simulation = new WorldSimulation(map);
  const guide = new RoadGuide(map, map.journey!.destination);
  const report = (tile: number, hour: number) => guide.from(tile, hour, i => simulation.blocked(i));
  expect(report(25, 0)).toEqual({ status: "open", path: map.journey!.path });
  simulation.state.surface[30] = 1;
  expect(report(25, 1)).toEqual({
    status: "detour",
    path: [25, 26, 27, 28, 29, 17, 18, 19, 31, 32, 33, 34],
    closure: 30,
    extraSteps: 2
  });
  expect(report(29, 1).path).toEqual([29, 17, 18, 19, 31, 32, 33, 34]);
  simulation.state.surface[18] = 1;
  expect(report(29, 2)).toEqual({ status: "closed", path: [], closure: 30 });
  simulation.state.surface[30] = 0;
  expect(report(29, 3)).toEqual({ status: "open", path: [29, 30, 31, 32, 33, 34] });
  expect(report(34, 3).status).toBe("arrived");
  simulation.state.surface[34] = 1;
  expect(report(31, 4)).toEqual({ status: "closed", path: [], closure: 34 });
  expect(report(34, 4).status).toBe("closed");
});

it("distinguishes leaving the road or a steep divide from a temporary flood closure", () => {
  const map = world();
  map.ground[29] += 7;
  const guide = new RoadGuide(map, map.journey!.destination);
  expect(guide.from(13, 0, () => false).status).toBe("off-road");
  expect(guide.from(25, 0, () => false).status).toBe("disconnected");
  expect(guide.from(31, 0, i => i === 31)).toEqual({ status: "closed", path: [], closure: 31 });
});

it("plans two different connected towns and rejects an unsafe road hint", () => {
  const map = world();
  const plan = planJourney(
    map,
    [
      { name: "Oakstead", x: 1.5, z: 2.5, radius: 2 },
      { name: "Rainford", x: 10.5, z: 2.5, radius: 2 }
    ],
    [29, 30]
  );
  expect(plan?.origin.name).not.toBe(plan?.destination.name);
  expect(plan?.path.length).toBeGreaterThan(5);
  expect(roadPath(map, 25, 34, i => i === 30)).toEqual([]);
});

it("finds a delivery journey on a connected road when there is no verified river crossing", () => {
  const map = world();
  const plan = planJourney(
    map,
    [
      { name: "A", x: 0.5, z: 2.5, radius: 1 },
      { name: "B", x: 11.5, z: 2.5, radius: 1 }
    ],
    []
  );
  expect(plan?.path).toHaveLength(12);
  expect(plan?.origin.name).not.toBe(plan?.destination.name);
});

it("requires pickup, physical travel and handover, then rewards a completed return quest", () => {
  const simulation = new WorldSimulation(world());
  expect(simulation.state.journey?.phase).toBe("pickup");
  simulation.interact();
  expect(simulation.state.journey?.phase).toBe("carrying");
  expect(() => simulation.interact()).toThrow("Walk closer");
  simulation.walk([26, 27, 28, 29, 30, 31, 32, 33, 34]);
  expect(simulation.state.journey?.phase).toBe("carrying");
  simulation.interact();
  expect(simulation.state.journey).toMatchObject({ phase: "return", late: false, gold: 10 });
  simulation.walk([33, 32, 31, 30, 29, 28, 27, 26, 25]);
  simulation.interact();
  expect(simulation.state.journey).toMatchObject({ phase: "complete", gold: 13 });
  simulation.interact();
  expect(simulation.state.journey?.gold).toBe(13);
});

it("changes dialogue, payment and the return message for an overdue delivery", () => {
  const simulation = new WorldSimulation(world());
  simulation.interact();
  for (let i = 0; i < 10; i++) simulation.advance("dry");
  simulation.walk([26, 27, 28, 29, 30, 31, 32, 33, 34]);
  const response = simulation.interact();
  expect(response).toContain("ration");
  expect(response).toContain("resupply request");
  expect(simulation.state.journey).toMatchObject({ phase: "return", late: true, gold: 4 });
  expect(simulation.state.events.filter(e => e.text.includes("overdue"))).toHaveLength(1);
});

it("restores an old world by adding the quest while keeping its water and clock", () => {
  const map = world();
  delete map.journey;
  const old = new WorldSimulation(map);
  old.advance("dry");
  const next = new WorldSimulation(world());
  next.restore(old.state);
  expect(next.state.hour).toBe(1);
  expect(next.state.surface).toEqual(old.state.surface);
  expect(next.state.journey).toMatchObject({ phase: "pickup", tile: 25 });
  const saved = structuredClone(next.state);
  saved.journey!.tile = -1;
  expect(() => next.restore(saved)).toThrow("Invalid saved player journey");
});
