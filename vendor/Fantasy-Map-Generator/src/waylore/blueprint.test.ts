import { Vector3 } from "three";
import { expect, it } from "vitest";
import {
  type Blueprint,
  density,
  pitch,
  type Region,
  regionAt,
  regions,
  regionWeight,
  sea,
  validBlueprint
} from "./blueprint";
import { Expedition, Frontier, wilderness } from "./frontier";
import { COLUMNS, ROWS, type Terrain } from "./terrain";
import { crystalShard, palmFrond } from "./wildlife";

function world(primary: Region): Blueprint {
  return {
    version: 1,
    land: 0.6,
    rain: 110,
    relief: 0.5,
    primary,
    secondary: primary,
    axis: "uniform",
    trees: "regional",
    water: "regional",
    atmosphere: "regional",
    roofs: "regional",
    notes: []
  };
}
it("rejects damaged or unsupported saved blueprints", () => {
  const b = world("pasture");
  expect(validBlueprint(b)).toBe(true);
  for (const change of [
    { version: 2 },
    { primary: "constructor" },
    { axis: "any" },
    { notes: [23] },
    { trees: null },
    { water: "__proto__" }
  ])
    expect(validBlueprint({ ...b, ...change } as Blueprint)).toBe(false);
});
it("continues requested regions past every edge, including negative coordinates", () => {
  const b: Blueprint = { ...world("winter"), secondary: "basalt", axis: "north" };
  for (const x of [-1e6, 0, COLUMNS, 1e7]) {
    for (const z of [-1e6, -1, 0, 12]) expect(regionAt(b, x, z)).toBe("winter");
    for (const z of [ROWS - 1, ROWS, 1e6]) expect(regionAt(b, x, z)).toBe("basalt");
  }
  expect(regionWeight(b, COLUMNS / 2, ROWS / 2)).toBeCloseTo(0.5);
  expect(regionAt({ ...b, axis: "west" }, -500, 10)).toBe("winter");
  expect(regionAt({ ...b, axis: "west" }, 5000, 10)).toBe("basalt");
});
it("honors independent material, roof and vegetation choices", () => {
  const b: Blueprint = { ...world("lagoon"), water: "violet", roofs: "flat", trees: "none" };
  expect(sea(b, "lagoon")).not.toBe(regions.lagoon.sea);
  expect(pitch(b, "lagoon")).toBeLessThan(0.1);
  expect(density(b, "lagoon")).toBe(0);
});
function testField(blueprint: Blueprint, seed = 31821) {
  const mask = new Uint8Array(COLUMNS * ROWS);
  return new Frontier(
    {
      blueprint,
      seed,
      ground: new Float32Array(mask.length),
      water: mask,
      biomes: mask,
      roads: mask,
      buildings: mask
    } as Terrain,
    mask
  );
}
it.each(["lagoon", "pasture"] as const)("finds a dry %s landing when the initial area is sea", region => {
  const field = testField(
    { ...world(region), land: 0.3, relief: 0.9, rain: region === "lagoon" ? 220 : 40, trees: "sparse" },
    691706089
  );
  const start = field.landing();
  expect(field.generate(start.x - 0.5, start.z - 0.5).water).toBe(0);
  expect(field.canEnter(start.x, start.z)).toBe(true);
});
it("can finish the Bell Road across a long volcanic crossing", () => {
  const field = testField({ ...world("basalt"), land: 0.8, relief: 0.9, rain: 220 }, 597334677);
  const trip = new Expedition(field);
  trip.start(field.landing());
  for (let j = 0; j < 5; j++) {
    const goal = trip.book.nearby(trip.location!).find(s => s.kind === "arch" && trip.book.pageOf(s) < 0);
    expect(goal).toBeDefined();
    for (let turn = 0; turn < 12; turn++) {
      const here = trip.location!;
      if (Math.hypot(goal!.x - here.x, goal!.z - here.z) <= 2.25) break;
      for (const step of trip.book.route(here, goal!)) trip.move(step.x - here.x, step.z - here.z);
    }
    expect(trip.book.read(trip.location!, goal!)).toBe(j);
  }
});
it.each(Object.keys(regions) as Region[])("keeps %s reproducible, with a reachable landing and an arch", region => {
  const blueprint = world(region),
    field = testField(blueprint);
  const start = field.landing(),
    trip = new Expedition(field);
  trip.start(start);
  expect(field.at(start.x, start.z).water).toBe(0);
  expect(field.canEnter(start.x, start.z)).toBe(true);
  expect(trip.book.nearby(start).some(s => s.kind === "arch")).toBe(true);
  const restored = JSON.parse(JSON.stringify(blueprint));
  let dry = 0;
  for (let i = 0; i < 100; i++) {
    const x = i * 103 - 45923,
      z = 8765 - i * 33;
    const a = field.generate(x, z);
    expect(a).toEqual(wilderness(x, z, 31821, restored));
    if (!a.water) {
      dry++;
      expect(a.biome).toBe(regions[region].biome);
    }
  }
  expect(dry).toBeGreaterThan(0);
});

it("keeps palm leaflets and luminous facets finite and nondegenerate", () => {
  for (const geometry of [palmFrond(), crystalShard()]) {
    const vertices = geometry.getAttribute("position");
    const tones = geometry.getAttribute("color");
    expect(vertices.count % 3).toBe(0);
    if (tones) expect(tones.count).toBe(vertices.count);
    for (let i = 0; i < vertices.count; i += 3) {
      const a = new Vector3().fromBufferAttribute(vertices, i);
      const b = new Vector3().fromBufferAttribute(vertices, i + 1);
      const c = new Vector3().fromBufferAttribute(vertices, i + 2);
      expect(b.sub(a).cross(c.sub(a)).length()).toBeGreaterThan(0);
    }
    geometry.dispose();
  }
});
it("applies rainfall, relief and land fraction to the same wilderness coordinates", () => {
  const dry = { ...world("pasture"), rain: 40, relief: 0.1, land: 0.8 };
  for (const change of [{ rain: 210 }, { land: 0.3 }, { relief: 0.85 }]) {
    const differs = Array.from({ length: 90 }, (_, i) => -500 + i * 5).some(
      x => wilderness(x, -700, 1, dry).height !== wilderness(x, -700, 1, { ...dry, ...change }).height
    );
    expect(differs).toBe(true);
  }
});
