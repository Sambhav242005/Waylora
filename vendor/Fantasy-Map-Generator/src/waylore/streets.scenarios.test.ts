import Alea from "alea";
import { expect, it, vi } from "vitest";
import { GenerationPipeline } from "@/model/generation-pipeline";
import { Grid } from "@/model/graph/grid-generator";
import { Pack } from "@/model/graph/pack-generator";
import { Rivers } from "@/model/physical/river-generator";
import { applyWayloreClimate } from "@/services/waylore-generation";
import { DISCIPLINES, Encounters } from "./encounters";
import { planJourney, reachableStops, roadStops } from "./journey";
import { trailTo } from "./sanctuaries";
import { worldShrines } from "./shrine-hunt";
import { COLUMNS, defaultDirection, type NativeMap, ROWS, sampleNativeWorld } from "./terrain";

it("grows walkable towns on the Alder Reach without severing the real crossing", async () => {
  Object.assign(globalThis, { grid: undefined, pack: {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const random = vi.spyOn(Math, "random").mockImplementation(Alea("31821"));
  try {
    options.map.seed = "31821";
    options.map.graph = { ...options.map.graph, width: 1440, height: 960, points: 10000 };
    applyWayloreClimate({ template: "highIsland", relief: 0.5, precipitation: 120, equator: 18, pole: -28 });
    await GenerationPipeline.run({ relief: 0.5 });
    const native = { grid, pack, options, Grid, Pack, Rivers } as unknown as NativeMap;
    const legacy = sampleNativeWorld(native);
    const direction = defaultDirection(31821);
    const terrain = sampleNativeWorld(native, true, direction);
    const { roads, water, ground, buildings, settlements } = terrain;
    expect(terrain.valley?.crossingPath).toEqual(legacy.valley?.crossingPath);
    const map = { columns: COLUMNS, rows: ROWS, roads, water, ground };
    const journey = planJourney(map, settlements, terrain.valley!.crossingPath);
    expect(journey).toBeDefined();
    const { tile } = journey!.origin;
    const spawn = { x: (tile % COLUMNS) + 0.5, z: Math.floor(tile / COLUMNS) + 0.5 };
    const landmarks = [tile, journey!.destination.tile];
    const shrines = worldShrines(terrain, spawn, direction, landmarks);
    const encounters = new Encounters(terrain, spawn, { ...direction, shrines });
    const wild = encounters.monsters.filter(monster => !monster.guardian);
    const nearby = wild.filter(monster => Math.hypot(monster.x - spawn.x, monster.z - spawn.z) < 14);
    const occupied = new Set([...landmarks, ...wild.map(monster => monster.id)]);
    expect(shrines).toHaveLength(5);
    expect(shrines[0].power).toBe(direction.dominant);
    expect(new Set(shrines.map(site => site.power))).toEqual(new Set(DISCIPLINES));
    const trails = shrines.map(site => {
      for (const i of [site.tile, site.guardian]) {
        expect(occupied.has(i) || water[i] || roads[i] || buildings[i] || terrain.fields[i]).toBeFalsy();
        occupied.add(i);
      }
      expect(encounters.monsters.find(monster => monster.id === site.guardian)?.guardian).toBe(site.power);
      expect(trailTo(terrain, site.guardian, site.tile, () => false)).toEqual([site.guardian, site.tile]);
      const path = trailTo(terrain, tile, site.tile, () => false);
      expect(path[0]).toBe(tile);
      expect(path.at(-1)).toBe(site.tile);
      return { name: site.name, steps: path.length - 1 };
    });
    expect(trails[0].steps).toBeGreaterThanOrEqual(12);
    expect(trails[0].steps).toBeLessThanOrEqual(18);
    const places = roadStops(map, settlements);
    const destinations = reachableStops(map, journey!.origin.tile, places, () => false);
    const houses = buildings.filter(Boolean).length;
    const previous = legacy.buildings.filter(Boolean).length;
    const populated = terrain.census.filter(town => town.roofs).length;
    console.info("Alder Reach street survey", {
      previous,
      houses,
      settlements: settlements.length,
      populated,
      stops: places.length,
      reachable: destinations.length,
      monsters: encounters.monsters.length,
      trails,
      nearby: nearby.map(monster => [monster.name, monster.x - spawn.x, monster.z - spawn.z]),
      origin: journey!.origin,
      destination: journey!.destination
    });
    expect(destinations.length).toBeGreaterThan(0);
    expect(nearby.length).toBeGreaterThan(0);
    expect(houses).toBeGreaterThan(previous);
    expect(legacy.roads.every((road, i) => !road || roads[i])).toBe(true);
    expect(roads.every((road, i) => !road || !water[i] || legacy.roads[i])).toBe(true);
  } finally {
    random.mockRestore();
    vi.unstubAllGlobals();
  }
}, 120000);
