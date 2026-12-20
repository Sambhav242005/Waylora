import { expect, it, vi } from "vitest";
import { CHUNK, chunkOf, Expedition, Frontier, MAX_CHUNKS, scatter, wilderness } from "./frontier";
import { patchGeometry } from "./landscape";
import { COLUMNS, cellAt, ROWS, type Terrain } from "./terrain";

const size = COLUMNS * ROWS;
function makeField(seed = 31821) {
  const terrain = {
    seed,
    water: new Uint8Array(size),
    roads: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(4),
    buildings: new Uint8Array(size),
    ground: new Float32Array(size).fill(29)
  } as Terrain;
  return new Frontier(terrain, new Uint8Array(size));
}
it("generates signed, non-wrapping coordinates beyond all four map edges", () => {
  const field = makeField();
  expect(CHUNK).toBe(128);
  expect(chunkOf(127.99)).toBe(0);
  expect(chunkOf(128)).toBe(1);
  expect(chunkOf(-0.001)).toBe(-1);
  expect(chunkOf(-CHUNK)).toBe(-1);
  expect(chunkOf(-CHUNK - 0.01)).toBe(-2);
  for (const [x, z] of [
    [-96, 0],
    [COLUMNS + 82, 5],
    [0, -84],
    [30, ROWS + 96],
    [-831000, 178403],
    [2 ** 34, -(2 ** 35)]
  ]) {
    expect(field.at(x, z)).toEqual(wilderness(x, z, 31821));
    expect(field.at(x, z).height).not.toEqual(wilderness(x, z, 52886).height);
    expect(Number.isFinite(field.height(x + 0.13, z + 0.48))).toBe(true);
    expect(scatter(x, z, 31821)).not.toBe(scatter(x + 2 ** 32, z, 31821));
  }
});
it("shares geometry and normals at signed chunk seams, including the campaign boundary", () => {
  const field = makeField();
  for (const [a, b] of [
    [-1, 0],
    [-13, -8],
    [0, -1],
    [40, 27],
    [1000000, -3400000]
  ]) {
    const patch = patchGeometry(field, a, b);
    const east = patchGeometry(field, a + 1, b),
      south = patchGeometry(field, a, b + 1);
    for (let k = 0; k <= CHUNK; k++) {
      for (const [other, i, j] of [
        [east, k * (CHUNK + 1) + CHUNK, k * (CHUNK + 1)],
        [south, CHUNK * (CHUNK + 1) + k, k]
      ] as const) {
        expect(patch.getAttribute("position").getY(i)).toEqual(other.getAttribute("position").getY(j));
        for (let c = 0; c < 3; c++)
          expect(patch.getAttribute("normal").getComponent(i, c)).toEqual(
            other.getAttribute("normal").getComponent(j, c)
          );
      }
    }
    patch.dispose();
    east.dispose();
    south.dispose();
  }
});
it("keeps the data cache bounded across long trips and reconstructs the same landmarks", () => {
  const field = makeField();
  const start = field.landing();
  const sample = { ...field.at(start.x, start.z) };
  for (let k = 0; k < 2000; k++) field.at(-k * CHUNK, 19 * k);
  expect(field.cachedChunks).toBeLessThanOrEqual(MAX_CHUNKS);
  expect(field.at(start.x, start.z)).toEqual(sample);
  const biomes = new Set<number>();
  let ruins = 0,
    wood = 0;
  for (let i = -128; i < 128; i++)
    for (let j = -250; j < -120; j++) {
      const cell = field.at(i, j);
      biomes.add(cell.biome);
      if (cell.ruin) ruins++;
      if (cell.tree) wood++;
    }
  expect(biomes.size).toBeGreaterThan(3);
  expect(ruins).toBeGreaterThan(0);
  expect(wood).toBeGreaterThan(0);
});
it("walks across the campaign edge, persists separately per world, and resumes after returning home", () => {
  const field = makeField();
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => mem.get(key),
    setItem: (key: string, v: string) => mem.set(key, v)
  });
  try {
    const walk = new Expedition(field);
    walk.load("worldA");
    const anchor = { x: 0.5, z: 24.5 };
    walk.start(anchor);
    for (let i = 0; i < 900; i++) walk.move(-0.21, 0.03);
    walk.save(true);
    expect(walk.location!.x).toBeLessThan(-CHUNK);
    expect(anchor).toEqual({ x: 0.5, z: 24.5 });
    const next = new Expedition(field);
    next.load("worldA");
    expect(next.location).toEqual(walk.location);
    next.home();
    expect(next.location).toBeUndefined();
    const resumed = new Expedition(field);
    resumed.load("worldA");
    expect(resumed.location).toBeUndefined();
    resumed.start();
    expect(resumed.location).toEqual(walk.location);
    const other = new Expedition(field);
    other.load("worldB");
    expect(other.location).toBeUndefined();
    field.terrain.buildings[cellAt(1, 24)] = 1;
    other.start(anchor);
    other.move(1, 0);
    // Advance to the wall in short steps. A second dash must stop there.
    expect(other.location!.x).toBeGreaterThan(anchor.x);
    expect(other.location!.x).toBeLessThan(1);
    const stop = { ...other.location! };
    other.move(2, 0);
    expect(other.location).toEqual(stop);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("matches terrain heights on both triangles of every traversed cell", () => {
  const field = makeField(57054);
  for (let i = -100; i < 0; i++) {
    const at = (x: number, z: number) => field.at(i + x, -83 + z).height;
    expect(field.height(i + 0.75, -82.25)).toBeCloseTo(at(0, 0) * 0.5 + at(1, 0) * 0.25 + at(0, 1) * 0.25);
    expect(field.height(i + 1.25, -81.75)).toBeCloseTo(at(1, 1) * 0.5 + at(1, 0) * 0.25 + at(0, 1) * 0.25);
  }
});

it("bends the gold trail around the cottage west of the third stone in Greybridge", () => {
  const field = makeField();
  const trip = new Expedition(field);
  const from = { x: -206.5, z: -59.5 };
  const arch = { x: -181.5, z: -59.5 };
  expect(field.at(arch.x, arch.z).ruin).toBe(true);
  expect(field.houseAt(from.x + 1, from.z)).toBe(true);
  trip.start(from);
  const route = trip.book.route(from, arch);
  expect(route.some(p => p.z !== from.z)).toBe(true);
  for (const p of route) {
    const here = trip.location!;
    expect(Math.hypot(here.x - p.x, here.z - p.z)).toBeLessThan(1.42);
    trip.move(p.x - here.x, p.z - here.z);
    expect(here.x).toBeCloseTo(p.x);
    expect(here.z).toBeCloseTo(p.z);
  }
  expect(trip.book.readable(trip.location!)).toMatchObject(arch);
});

it("keeps directions to a far-off pin local, reusing them until the player leaves the cell", () => {
  const field = makeField();
  const { book } = new Expedition(field);
  const from = field.landing();
  const target = { x: -(2 ** 36), z: -(2 ** 34) };
  const route = book.route(from, target);
  expect(route.length).toBeGreaterThan(32);
  expect(route.length).toBeLessThan(100);
  expect(route.at(-1)!.x).toBeLessThan(from.x - 35);
  expect(book.route({ x: from.x + 0.3, z: from.z }, target)).toBe(route);
  expect(field.cachedChunks).toBeLessThanOrEqual(4);
  expect(book.route(from, from)).toHaveLength(0);
});

it("does not cut diagonally between solid corners or send a player through a closed keep", () => {
  const field = makeField();
  const { book } = new Expedition(field);
  const from = { x: 90.5, z: 90.5 };
  field.terrain.buildings[cellAt(91, 90)] = 1;
  field.terrain.buildings[cellAt(90, 91)] = 1;
  const path = book.route(from, { x: 97.5, z: 97.5 });
  expect(path[0].x < from.x || path[0].z < from.z).toBe(true);
  expect(path.at(-1)).toEqual({ x: 97.5, z: 97.5 });
  const gate = field.keepApproach();
  const towards = book.route(gate, { x: gate.x, z: gate.z - 17 });
  expect(towards.length).toBeGreaterThan(10);
  expect(towards.every(p => !field.at(p.x, p.z).fortress)).toBe(true);
});

it("fits dry, full-sized cottages and a keep around a traversable road across a signed chunk edge", () => {
  for (const seed of [31821, 140, 2212, 101213]) {
    const field = makeField(seed);
    const entrance = field.keepApproach();
    const village = field.nearestVillage(entrance, true)!;
    expect(village.keep).toBe(true);
    const { x, z } = village;
    const road = field.at(x, z);
    expect(road.road).toBe(1);
    expect(road.water).toBe(0);
    expect(field.at(x, z - 5).keep).toBe(true);
    expect(field.at(x, z - 9).height).toBeCloseTo(road.height);
    let lots = 0;
    for (let i = -6; i <= 6; i++)
      for (let j = -6; j <= 6; j++) {
        const cell = field.at(x + i, z + j);
        if (cell.dwelling === undefined) continue;
        expect(cell.water || cell.tree || cell.road || cell.fortress).toBeFalsy();
        expect(cell.village).toBe(village.name);
        expect(field.houseAt(x + i + 0.54, z + j)).toBe(true);
        expect(field.houseAt(x + i, z + j + 0.54)).toBe(true);
        lots++;
      }
    expect(lots).toBeGreaterThanOrEqual(4);
    const trip = new Expedition(field);
    trip.start(entrance);
    trip.move(0, -12);
    expect(trip.location!.z).toBeGreaterThanOrEqual(z - 4.5);
    expect(trip.location!.z).toBeLessThan(z - 4.33);
    if (seed === 31821) expect(chunkOf(trip.location!.z)).not.toBe(chunkOf(entrance.z));
    trip.start({ x, z: z + 3 });
    trip.move(5, 0);
    expect(trip.location!.x - x).toBeGreaterThan(0.98);
    expect(trip.location!.x - x).toBeLessThan(1.5);
  }
});
