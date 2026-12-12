import { expect, it } from "vitest";
import { DISASTER_RULES, type Hazard } from "./disasters";
import { type SimulationMap, WorldSimulation } from "./simulation";

function hillside(hazard: Hazard): SimulationMap {
  const columns = 41,
    rows = 41,
    size = columns * rows;
  const path = Array.from({ length: columns }, (_, x) => columns * 20 + x);
  const roads = new Uint8Array(size);
  for (const i of path) roads[i] = 1;
  return {
    columns,
    rows,
    seed: 31821,
    hazard,
    roads,
    ground: Float32Array.from({ length: size }, (_, i) => 62 - Math.floor(i / columns)),
    water: new Uint8Array(size),
    buildings: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(5),
    precipitation: new Uint8Array(size).fill(50),
    temperature: new Float32Array(size).fill(20),
    downstream: Int32Array.from({ length: size }, (_, i) => (i < size - columns ? i + columns : -1)),
    crossing: [path[19], path[20]],
    destination: "Rainford",
    journey: { origin: { name: "Alder", tile: path[0] }, destination: { name: "Rainford", tile: path[40] }, path }
  };
}

it.each(["wildfire", "landslide"] as const)(
  "forecasts, replays and clears a %s without losing water or sediment",
  kind => {
    const map = hillside(kind);
    const simulation = new WorldSimulation(map);
    simulation.advance("dry");
    const alert = simulation.state.disaster!;
    expect(alert).toMatchObject({ kind, phase: "warning", starts: 3, ends: 6, clears: 10 });
    expect(alert.tiles.every(i => !simulation.blocked(i))).toBe(true);
    const { origin } = alert;
    simulation.advance("dry");
    const replay = new WorldSimulation(map);
    replay.restore(simulation.state);
    for (let hour = 3; hour <= 10; hour++) {
      const audit = simulation.advance("dry");
      expect(replay.advance("dry")).toEqual(audit);
      expect(replay.state.disaster).toEqual(simulation.state.disaster);
      expect(Math.abs(audit.residual)).toBeLessThan(1e-6);
      expect(Math.abs(audit.sedimentResidual)).toBeLessThan(1e-6);
      expect(simulation.blocked(origin)).toBe(hour < 6);
      expect(simulation.dangerAt(origin) > 0).toBe(hour < 6);
      expect(simulation.state.floodedRoads).toBe(0);
      if (hour === 3) {
        expect(simulation.state.disaster?.phase).toBe("active");
        if (kind === "wildfire") expect(simulation.state.soil[origin]).toBeLessThan(0.032);
        else {
          expect(simulation.state.topsoil[origin]).toBeCloseTo(0.3 - DISASTER_RULES.slipDepth);
          expect(simulation.state.deposit[map.downstream[origin]]).toBeCloseTo(DISASTER_RULES.slipDepth);
        }
      }
      if (hour === 6) expect(simulation.state.disaster?.phase).toBe("aftermath");
    }
    expect(simulation.state.disaster).toBeUndefined();
    expect(simulation.state.events.filter(event => event.kind === "disaster")).toHaveLength(3);
    expect(replay.state).toEqual(simulation.state);
    while (simulation.state.hour < DISASTER_RULES.interval + 1) simulation.advance("storm");
    expect(simulation.state.disaster).toMatchObject({ phase: "warning", kind: "landslide" });
  }
);

it("protects entrances, water and buildings and rejects corrupt footprints before restoring", () => {
  const map = hillside("wildfire");
  const probe = new WorldSimulation(map);
  probe.advance("dry");
  const [origin, house] = probe.state.disaster!.tiles;
  map.water[origin] = 1;
  map.buildings![house] = 1;
  const sim = new WorldSimulation(map);
  sim.advance("dry");
  const warning = sim.state.disaster!;
  const excluded = [origin, house, ...map.crossing, map.journey!.origin.tile, map.journey!.destination.tile];
  expect(warning.tiles.some(i => excluded.includes(i))).toBe(false);
  const saved = structuredClone(sim.state);
  saved.disaster!.tiles[1] = house;
  expect(() => sim.restore(saved)).toThrow("Invalid saved disaster");
  saved.disaster = { ...warning, phase: "active" };
  expect(() => sim.restore(saved)).toThrow("Invalid saved disaster");
  expect(sim.state.disaster).toBe(warning);
});

it("stops road traffic, permits escape and restores access after the fire", () => {
  const map = hillside("wildfire");
  const path = map.journey!.path;
  map.biomes.fill(11);
  // A single strip of dry brush on either side of the trade road.
  for (const center of path.slice(8, 14)) {
    for (let dy = -2; dy <= 2; dy++) map.biomes[center + dy * map.columns] = 4;
  }
  const sim = new WorldSimulation(map);
  sim.advance("dry");
  const warning = sim.state.disaster!;
  const hit = path.findIndex(i => warning.tiles.includes(i));
  expect(hit).toBeGreaterThan(6);
  sim.advance("dry");
  sim.walk(path.slice(1, hit + 1));
  sim.advance("dry");
  const replay = new WorldSimulation(map);
  replay.restore(sim.state);
  replay.walk([path[hit - 1]]);
  expect(() => replay.walk([path[hit]])).toThrow("blocked");
  while (sim.state.hour < 5) sim.advance("dry");
  expect(sim.state.realm?.waiting).toBe(true);
  expect(sim.state.realm?.cart).toBe(hit - 1);
  sim.advance("dry");
  expect(sim.state.realm?.waiting).toBe(false);
  expect(sim.state.realm!.cart).toBeGreaterThan(hit);
});

it("skips a forecast without fuel or a downhill run", () => {
  const map = hillside("wildfire");
  map.ground.fill(25);
  map.temperature.fill(-10);
  const sim = new WorldSimulation(map);
  sim.advance("dry");
  expect(sim.state.disaster).toBeUndefined();
});
