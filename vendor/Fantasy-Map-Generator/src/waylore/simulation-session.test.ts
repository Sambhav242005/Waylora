import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorldSimulation } from "./simulation";
import { SimulationSession } from "./simulation-session";

// Exercise transaction and recovery behavior without adding an IndexedDB dependency.
const saved = new Map<string, unknown>();
beforeEach(() => {
  saved.clear();
  const db = {
    close() {},
    transaction() {
      let aborted = false;
      const transaction = {
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
        onerror: undefined as (() => void) | undefined,
        error: null,
        abort() {
          aborted = true;
          queueMicrotask(() => transaction.onabort?.());
        },
        objectStore() {
          return {
            get(key: string) {
              const request = { result: undefined as unknown, onsuccess: undefined as (() => void) | undefined };
              queueMicrotask(() => {
                request.result = structuredClone(saved.get(key));
                request.onsuccess?.();
                queueMicrotask(() => {
                  if (!aborted) transaction.oncomplete?.();
                });
              });
              return request;
            },
            put(value: unknown, key: string) {
              saved.set(key, structuredClone(value));
            }
          };
        }
      };
      return transaction;
    }
  };
  vi.stubGlobal("indexedDB", {
    open() {
      const request = { result: db, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

function simulation(): WorldSimulation {
  return new WorldSimulation({
    columns: 3,
    rows: 3,
    seed: 42,
    ground: new Float32Array(9).fill(22),
    water: new Uint8Array(9),
    roads: new Uint8Array(9),
    biomes: new Uint8Array(9).fill(4),
    precipitation: new Uint8Array(9).fill(30),
    temperature: new Float32Array(9).fill(15),
    downstream: new Int32Array(9).fill(-1),
    crossing: [],
    destination: "Town"
  });
}

it("restores a mined block and rolls back a conflicting chapter choice", async () => {
  const start = () => {
    const map = simulation().map;
    map.roads.fill(1);
    map.journey = { origin: { name: "East", tile: 0 }, destination: { name: "West", tile: 8 }, path: [0, 1, 2, 5, 8] };
    return new SimulationSession(new WorldSimulation(map), "chapter");
  };
  const first = start();
  const vault = first.simulation.realm!.vault;
  await first.walk([1, 2, 5, 8], "seasonal");
  await first.act({ kind: "mine", cell: vault.veins[0] });
  const second = start();
  expect(await second.restore()).toBe(true);
  expect(second.simulation.state.realm?.mined).toEqual([vault.veins[0]]);
  await first.act({ kind: "take", cell: vault.altar });
  await expect(second.act({ kind: "storm", cell: vault.altar })).rejects.toThrow("Another tab");
  expect(second.simulation.state.realm?.seal).toBe("sealed");
  const restored = start();
  await restored.restore();
  expect(restored.simulation.state.realm?.seal).toBe("carried");
  expect(JSON.parse(await restored.export().text()).receipts.at(-1).command.decision.kind).toBe("take");
});

it("upgrades a pre-chapter save once without resetting the player or the clock", async () => {
  const map = simulation().map;
  map.roads.fill(1);
  map.journey = { origin: { name: "East", tile: 0 }, destination: { name: "West", tile: 8 }, path: [0, 1, 2, 5, 8] };
  const legacy = new SimulationSession(new WorldSimulation(map), "legacy");
  await legacy.walk([1, 2], "dry");
  delete legacy.simulation.state.realm;
  await legacy.advance("dry");
  await legacy.persist();
  for (let i = 0; i < 2; i++) {
    const upgraded = new SimulationSession(new WorldSimulation(map), "legacy");
    expect(await upgraded.restore()).toBe(true);
    expect(upgraded.simulation.state).toMatchObject({ hour: 1, journey: { tile: 2 }, realm: { seal: "sealed" } });
    expect(JSON.parse(await upgraded.export().text()).receipts).toHaveLength(3);
  }
});

it("restores a saved turn with its event log and continues the same water balance", async () => {
  const first = new SimulationSession(simulation(), "world-hash");
  expect(await first.restore()).toBe(false);
  await first.record({ hour: 0, action: "start" });
  await first.advance("seasonal");
  await first.persist();
  const second = new SimulationSession(simulation(), "world-hash");
  expect(await second.restore()).toBe(true);
  expect(second.simulation.state).toEqual(first.simulation.state);
  expect(await second.advance("dry")).toEqual(await first.advance("dry"));
  const exported = JSON.parse(await second.export().text());
  expect(exported.inputs.seed).toBe(42);
  expect(exported.receipts).toHaveLength(3);
  expect(exported.receipts[2].previousHash).toBe(exported.receipts[1].hash);
});

it("records a director's forecast on the turn triggered by a walk and preserves it through reload", async () => {
  const size = 41 * 41;
  const path = Array.from({ length: 41 }, (_, i) => 820 + i);
  const map = {
    ...simulation().map,
    columns: 41,
    rows: 41,
    ground: Float32Array.from({ length: size }, (_, i) => 60 - Math.floor(i / 41)),
    water: new Uint8Array(size),
    roads: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(5),
    precipitation: new Uint8Array(size).fill(60),
    temperature: new Float32Array(size).fill(18),
    downstream: Int32Array.from({ length: size }, (_, i) => (i + 41 < size ? i + 41 : -1)),
    journey: { origin: { name: "Alder", tile: path[0] }, destination: { name: "Bay", tile: path[40] }, path }
  };
  for (const i of path) map.roads[i] = 1;
  const first = new SimulationSession(new WorldSimulation(map), "disaster");
  await first.record({ hour: 0, action: "start" });
  await first.walk(path.slice(1, 13), "dry", "landslide");
  expect(first.simulation.state.disaster).toMatchObject({ kind: "landslide", phase: "warning" });
  await first.advance("dry", "wildfire");
  await first.persist();
  const second = new SimulationSession(new WorldSimulation(map), "disaster");
  expect(await second.restore()).toBe(true);
  await second.advance("dry");
  expect(second.simulation.state.disaster).toMatchObject({ kind: "landslide", phase: "active" });
  const exported = JSON.parse(await second.export().text());
  expect(exported.receipts[2].command).toMatchObject({ action: "advance", hour: 1, hazard: "landslide" });
  expect(exported.receipts[3].command.hazard).toBeUndefined();
});

it("detects fractional state damage and rejects a stale tab saving over a newer turn", async () => {
  const first = new SimulationSession(simulation(), "world-hash");
  await first.record({ hour: 0, action: "start" });
  await first.persist();
  const second = new SimulationSession(simulation(), "world-hash");
  await second.restore();
  await first.advance("dry");
  await first.persist();
  await second.advance("seasonal");
  await expect(second.persist()).rejects.toThrow("Another tab saved");
  const value = saved.get("world-hash") as { state: { soil: Float64Array } };
  value.state.soil[4] += 0.0000001;
  const corrupted = new SimulationSession(simulation(), "world-hash");
  await expect(corrupted.restore()).rejects.toThrow("state hash");
  expect(corrupted.simulation.state.hour).toBe(0);
});

it("rejects altered event receipts and rolls back a failed story command", async () => {
  const first = new SimulationSession(simulation(), "world-hash");
  await first.record({ hour: 0, action: "start" });
  await first.persist();
  const previous = structuredClone(first.simulation.state);
  await expect(first.choose("crossing")).rejects.toThrow("No active courier");
  expect(first.simulation.state).toEqual(previous);
  const value = saved.get("world-hash") as { receipts: { command: { hour: number } }[] };
  value.receipts[0].command.hour = 7;
  await expect(new SimulationSession(simulation(), "world-hash").restore()).rejects.toThrow("audit chain");
});

it("advances time from walking and atomically rejects an invalid movement batch", async () => {
  const map = simulation().map;
  map.roads.fill(1);
  map.journey = { origin: { name: "A", tile: 4 }, destination: { name: "B", tile: 5 }, path: [4, 5] };
  const session = new SimulationSession(new WorldSimulation(map), "journey-world");
  await session.record({ hour: 0, action: "start" });
  await session.walk([5, 4, 5, 4, 5, 4, 5, 4, 5, 4, 5, 4], "dry");
  expect(session.simulation.state.hour).toBe(1);
  expect(session.simulation.state.journey).toMatchObject({ tile: 4, walked: 12, remainder: 0 });
  const before = structuredClone(session.simulation.state);
  await expect(session.walk([5, 0], "dry")).rejects.toThrow("blocked");
  expect(session.simulation.state).toEqual(before);
  await session.persist();
  const restored = new SimulationSession(new WorldSimulation(map), "journey-world");
  await restored.restore();
  expect(restored.simulation.state).toEqual(before);
});

it("migrates a legacy save into a player quest and saves a valid continuation hash", async () => {
  const map = simulation().map;
  map.roads.fill(1);
  const old = new SimulationSession(new WorldSimulation(map), "migration-world");
  await old.record({ hour: 0, action: "start" });
  await old.advance("dry");
  await old.persist();
  map.journey = { origin: { name: "A", tile: 4 }, destination: { name: "B", tile: 5 }, path: [4, 5] };
  const next = new SimulationSession(new WorldSimulation(map), "migration-world");
  expect(await next.restore()).toBe(true);
  expect(next.simulation.state.hour).toBe(1);
  expect(next.simulation.state.journey?.phase).toBe("pickup");
  const restored = new SimulationSession(new WorldSimulation(map), "migration-world");
  expect(await restored.restore()).toBe(true);
  expect(restored.simulation.state).toEqual(next.simulation.state);
});
