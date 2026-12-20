import { expect, it } from "vitest";
import { branchStatus, createRealm, hallPath, moveCart, newRealm, stone, storyPath } from "./realm";
import { WorldSimulation } from "./simulation";

const path = Array.from({ length: 10 }, (_, i) => 25 + i);
const journey = { origin: { name: "Alder", tile: 25 }, destination: { name: "Mist", tile: 34 }, path };
function world() {
  const size = 60;
  const roads = new Uint8Array(size);
  roads.fill(1, 25, 35);
  return new WorldSimulation({
    columns: 12,
    rows: 5,
    seed: 42,
    roads,
    ground: new Float32Array(size).fill(22),
    water: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(4),
    precipitation: new Uint8Array(size).fill(80),
    temperature: new Float32Array(size).fill(15),
    downstream: new Int32Array(size).fill(-1),
    crossing: [29, 30],
    destination: "Mist",
    journey
  });
}

it("generates varied, reproducible layouts with reachable objectives", () => {
  expect(createRealm(journey, 42)).toEqual(createRealm(journey, 42));
  expect(createRealm(journey, 42).vault.floor).not.toEqual(createRealm(journey, 43).vault.floor);
  for (let seed = 0; seed < 100; seed++) {
    for (const hall of Object.values(createRealm(journey, seed))) {
      for (const target of [...hall.veins, hall.altar]) {
        const route = hallPath(hall, hall.entry, target);
        expect(route.at(-1)).toBe(target);
        expect(route.every(i => hall.floor[i])).toBe(true);
      }
    }
  }
});

it("makes the castle ending depend on stone inventory and changes actual road clearance", () => {
  const sim = world(),
    { vault, castle } = sim.realm!;
  const state = sim.state.realm!;
  expect(() => sim.act({ kind: "mine", cell: vault.veins[0] })).toThrow();
  sim.walk(path.slice(1));
  for (const cell of vault.veins) sim.act({ kind: "mine", cell });
  expect(() => sim.act({ kind: "mine", cell: vault.veins[0] })).toThrow();
  sim.act({ kind: "take", cell: vault.altar });
  sim.walk(path.slice(0, -1).reverse());
  sim.act({ kind: "pave" });
  sim.state.surface[25] = 0.25;
  expect(sim.blocked(25)).toBe(false);
  expect(stone(state)).toBe(2);
  expect(() => sim.act({ kind: "causeway", cell: castle.altar })).toThrow("three");
  sim.act({ kind: "lift" });
  expect(sim.blocked(25)).toBe(true);
  sim.state.surface[25] = 0;
  sim.state.surface[29] = 0.2;
  expect(sim.blocked(29)).toBe(true);
  sim.act({ kind: "causeway", cell: castle.altar });
  expect(sim.blocked(29)).toBe(false);
  expect(sim.state.floodedRoads).toBe(0);
  expect(stone(state)).toBe(0);
  expect(() => sim.act({ kind: "crown", cell: castle.altar })).toThrow();
  const next = world();
  next.restore(sim.state);
  expect(next.blocked(29)).toBe(false);
  next.state.surface[29] = 0.9;
  expect(next.blocked(29)).toBe(true);
  state.mined.pop();
  expect(() => next.restore(sim.state)).toThrow("Invalid saved realm");
});

it.each(["storm", "crown"] as const)("makes %s change simulated precipitation and conserves water", ending => {
  const base = world(),
    sim = world(),
    { vault, castle } = sim.realm!;
  sim.walk(path.slice(1));
  if (ending === "storm") sim.act({ kind: "storm", cell: vault.altar });
  else {
    sim.act({ kind: "take", cell: vault.altar });
    sim.walk(path.slice(0, -1).reverse());
    sim.act({ kind: "crown", cell: castle.altar });
  }
  const hour = Array.from({ length: 100 }, (_, i) => i).find(i => base.weatherAt(29, i).rain > 0)!;
  expect(hour).toBeDefined();
  expect(sim.weatherAt(29, hour).rain).toBeCloseTo(base.weatherAt(29, hour).rain * (ending === "storm" ? 1.8 : 0.4), 9);
  expect(sim.weatherAt(29, hour, "dry").rain).toBe(0);
  expect(Math.abs(sim.advance("seasonal").residual)).toBeLessThan(1e-6);
});

it("moves trade independently and waits for an impassable tile to reopen", () => {
  const sim = world();
  sim.advance("dry");
  expect(sim.state.realm?.cart).toBe(3);
  const state = newRealm();
  moveCart(state, path, i => i === 27);
  expect(state).toMatchObject({ cart: 1, waiting: true });
  for (let i = 0; i < 3; i++) moveCart(state, path, () => false);
  expect(state).toMatchObject({ cart: 9, waiting: false, direction: -1, deliveries: 1 });
});

it("tracks both forks, permanent endings and reclaimable riverstone without changing the save", () => {
  const state = newRealm();
  expect(storyPath(state)).toEqual(["vault"]);
  expect(branchStatus(state, "storm")).toBe("Open");
  state.seal = "carried";
  expect(branchStatus(state, "storm")).toBe("Closed");
  state.mined.push(1, 2, 3);
  state.paving.push(9);
  expect(branchStatus(state, "causeway")).toBe("Needs 3 stones");
  state.paving.pop();
  expect(branchStatus(state, "causeway")).toBe("Open");
  for (const seal of ["crown", "causeway", "storm"] as const) {
    state.seal = seal;
    const snapshot = structuredClone(state);
    expect(storyPath(state)).toEqual(seal === "storm" ? ["vault", "storm"] : ["vault", "carried", seal]);
    expect(branchStatus(state, seal)).toBe("Your ending");
    expect(branchStatus(state, seal === "storm" ? "carried" : "storm")).toBe("Closed");
    expect(state).toEqual(snapshot);
  }
});
