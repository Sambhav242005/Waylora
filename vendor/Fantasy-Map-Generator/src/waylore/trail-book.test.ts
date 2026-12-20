import { afterEach, expect, it, vi } from "vitest";
import { Expedition, Frontier } from "./frontier";
import { COLUMNS, ROWS, type Terrain } from "./terrain";
import { bearing, MAX_PINS, PAGES, REACH, TrailBook } from "./trail-book";

function frontier(seed = 31821) {
  const empty = new Uint8Array(COLUMNS * ROWS);
  const ground = new Float32Array(empty.length).fill(24);
  return new Frontier({ seed, water: empty, roads: empty, buildings: empty, biomes: empty, ground } as Terrain, empty);
}

function storage() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value)
  });
  return data;
}
afterEach(() => vi.unstubAllGlobals());

it("offers the stone only in reach, traces walks and never draws a path across a landing or the campaign", () => {
  storage();
  const trip = new Expedition(frontier());
  trip.load("walk");
  const arch = trip.book.nearby(trip.field.landing()).find(s => s.kind === "arch")!;
  trip.start({ x: arch.x + REACH + 0.1, z: arch.z });
  expect(trip.book.readable(trip.location!)).toBeUndefined();
  trip.move(-0.2, 0);
  expect(trip.book.readable(trip.location!)?.id).toBe(arch.id);
  trip.move(-1.4, 0);
  expect(trip.book.steps.length).toBeGreaterThan(1);
  trip.book.track(arch);
  trip.home();
  trip.start(trip.field.keepApproach());
  expect(trip.book.steps).toHaveLength(1);
  expect(trip.book.towns).toHaveLength(1);
  const restored = new Expedition(frontier());
  restored.load("walk");
  expect(restored.book.tracked).toEqual(arch);
  expect(restored.book.steps).toHaveLength(1);
  expect(restored.book.towns).toEqual(trip.book.towns);
});

it("charts real arches and crossings around the player without granting discoveries remotely", () => {
  const field = frontier();
  const book = new TrailBook(field);
  const player = field.landing();
  const sites = book.nearby(player);
  const arch = sites.find(s => s.kind === "arch")!;
  expect(arch.z).toBeLessThan(0);
  expect(field.at(arch.x, arch.z).ruin).toBe(true);
  expect(sites.some(s => s.name === "Miststead")).toBe(true);
  expect(new Set(sites.map(s => s.id)).size).toBe(sites.length);
  expect(book.read(player, arch)).toBeUndefined();
  expect(book.pages).toHaveLength(0);
  expect(book.towns).toHaveLength(0);
  expect(book.read(arch, arch)).toBe(0);
  expect(book.read(arch, arch)).toBe(0);
  expect(book.pages).toHaveLength(1);
});

it.each([31821, 52886, 1234, 42, 1597334677, 3194669354, 1, 0])(
  "walks all five routes from landing in world %i",
  seed => {
    const field = frontier(seed);
    const trip = new Expedition(field);
    trip.start();
    const { book } = trip;
    const p = trip.location!;
    for (let i = 0; i < PAGES.length; i++) {
      const next = book.nearby(p).find(s => s.kind === "arch" && book.pageOf(s) < 0);
      expect(next, `arch ${i + 1} starting at ${p.x}, ${p.z}`).toBeDefined();
      expect(field.at(next!.x, next!.z).ruin).toBe(true);
      expect(book.pages).toHaveLength(i);
      book.track(next);
      for (let leg = 0; leg < 6 && book.readable(p)?.id !== next!.id; leg++) {
        for (const step of book.route(p, next!)) {
          trip.move(step.x - p.x, step.z - p.z);
          expect(p.x).toBeCloseTo(step.x);
          expect(p.z).toBeCloseTo(step.z);
        }
      }
      expect(book.readable(p)).toEqual(next);
      expect(book.read(p, book.readable(p)!)).toBe(i);
    }
    expect(book.complete).toBe(true);
    const other = book.nearby(field.viewpoint("shore")).find(s => s.kind === "arch" && book.pageOf(s) < 0);
    if (other) {
      book.track(other);
      book.visit(other);
      expect(book.readable(other)).toBeUndefined();
    }
  }
);

it("places an unread bell in camera space, including a close unmarked one, then silences the stone", () => {
  const field = frontier();
  const book = new TrailBook(field);
  const arch = book.nearby(field.landing()).find(s => s.kind === "arch")!;
  const west = { x: arch.x - 6, z: arch.z };
  book.visit(west);
  expect(book.bell(west, 0)).toBeUndefined();
  book.track(arch);
  expect(book.bell(west, 0)!.pan).toBeGreaterThan(0.6);
  expect(book.bell(west, Math.PI)!.pan).toBeLessThan(-0.6);
  expect(book.bell(west, Math.PI / 2)!.pan).toBeCloseTo(0);
  expect(book.bell({ ...west, x: west.x - 24 }, 0)).toBeUndefined();
  book.track();
  book.visit(arch);
  expect(book.bell(arch, 0)).toEqual({ id: arch.id, pan: 0 });
  book.read(arch, arch);
  book.track(arch);
  expect(book.bell(arch, 0)).toBeUndefined();
});

it("keeps pins, the chosen landmark and visited towns in their own world across reloads", () => {
  storage();
  const field = frontier();
  const book = new TrailBook(field);
  book.load("one");
  const p = field.keepApproach();
  book.visit(p);
  book.visit({ ...p, z: p.z - 1 });
  expect(book.towns.map(t => t.name)).toEqual(["Briarholm Keep"]);
  const pin = book.pin({ x: -128.1, z: -0.25 }, "  Last   ford  ")!;
  expect(pin).toMatchObject({ x: -128.5, z: -0.5, name: "Last ford" });
  book.track(pin);
  book.pin(pin, "South camp");
  const next = new TrailBook(field);
  next.load("one");
  expect(next.pins).toHaveLength(1);
  expect(next.tracked?.name).toBe("South camp");
  expect(next.towns).toEqual(book.towns);
  const other = new TrailBook(field);
  other.load("two");
  expect(other.pins).toHaveLength(0);
  expect(other.tracked).toBeUndefined();
  next.remove(next.pins[0]);
  const after = new TrailBook(field);
  after.load("one");
  expect(after.pins).toHaveLength(0);
  expect(after.tracked).toBeUndefined();
  expect(bearing(pin, { x: -124.5, z: -3.5 })).toBe("25 m NE");
});

it("awards each chapter once, checks reach at the moment of reading and restores the cloak", () => {
  storage();
  const field = frontier();
  const book = new TrailBook(field);
  book.load("ruins");
  const arches = [field.landing(), field.keepApproach(), field.viewpoint("shore"), field.viewpoint("grove")]
    .flatMap(p => book.nearby(p))
    .filter(s => s.kind === "arch");
  expect(new Set(arches.map(s => s.id)).size).toBeGreaterThan(PAGES.length);
  expect(book.toggleCloak()).toBe(false);
  for (const arch of arches) {
    const here = { x: arch.x + REACH - 0.01, z: arch.z };
    expect(book.read({ ...here, x: here.x + 0.02 }, arch)).toBeUndefined();
    if (book.pages.length < PAGES.length) {
      book.track(arch);
      expect(book.read(here, arch)).toBeTypeOf("number");
      expect(book.tracked).toBeUndefined();
    }
    book.read(here, arch);
  }
  expect(book.pages).toHaveLength(5);
  expect(book.toggleCloak()).toBe(true);
  const next = new TrailBook(field);
  next.load("ruins");
  expect(next.pages).toEqual(book.pages);
  expect(next.wearing).toBe(true);
  expect(next.toggleCloak()).toBe(false);
});

it("preserves a pre-map expedition, then clears the player and journal when changing worlds", () => {
  const memory = storage();
  const field = frontier();
  const trip = new Expedition(field);
  const p = field.landing();
  memory.set("waylore-frontier-v1-old", JSON.stringify({ ...p, active: true }));
  trip.load("old");
  expect(trip.location).toEqual(p);
  expect(trip.book.pages).toHaveLength(0);
  const arch = trip.book.nearby(p).find(s => s.kind === "arch")!;
  trip.start(arch);
  trip.book.read(arch, arch);
  trip.book.track(trip.book.pin(arch, "Bell"));
  trip.load("new");
  expect(trip.location).toBeUndefined();
  expect(trip.book.pages).toHaveLength(0);
  expect(trip.book.tracked).toBeUndefined();
  expect(trip.book.steps).toHaveLength(0);
  trip.start();
  expect(trip.location).toEqual(p);
  trip.load("old");
  expect(trip.book.pages).toEqual([arch]);
  expect(trip.book.tracked?.name).toBe("Bell");
});

it("never awards a chapter for a pin or duplicated or stale coordinates in a save", () => {
  const memory = storage();
  const book = new TrailBook(frontier());
  const p = book.field.landing();
  const arch = book.nearby(p).find(s => s.kind === "arch")!;
  const forged = { ...p, kind: "arch", name: "Old arch", id: arch.id };
  memory.set(
    "waylore-trail-v1-damaged",
    JSON.stringify({
      pages: [arch, { ...arch, id: "copy" }, forged, { ...arch, kind: "pin" }, null],
      wearing: true,
      tracked: forged
    })
  );
  book.load("damaged");
  expect(book.pages).toEqual([arch]);
  expect(book.wearing).toBe(false);
  expect(book.tracked).toBeUndefined();
});

it("bounds saved pins, rejects corrupt locations and keeps working with storage disabled", () => {
  const memory = storage();
  const field = frontier();
  const book = new TrailBook(field);
  book.load("q");
  expect(book.pin({ x: Infinity, z: 0 }, "Bad")).toBeUndefined();
  for (let x = 0; x < MAX_PINS; x++) book.pin({ x, z: -10 }, "Pin");
  expect(book.pin({ x: 11, z: -22 }, "No space")).toBeUndefined();
  expect(book.pins).toHaveLength(MAX_PINS);
  const key = [...memory.keys()][0];
  memory.set(key, JSON.stringify({ pins: [null, {}, { x: 2 ** 49, z: 1 }], pages: [book.pins[0]], wearing: true }));
  const next = new TrailBook(field);
  next.load("q");
  expect(next.pins).toHaveLength(0);
  expect(next.wearing).toBe(false);
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error();
    },
    setItem: () => {
      throw new Error();
    }
  });
  next.load("unavailable");
  expect(next.pin({ x: 1, z: -2 }, "Camp")?.name).toBe("Camp");
  expect(next.temporary).toBe(true);
});
