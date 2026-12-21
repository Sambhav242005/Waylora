import type { Grid } from "@/model/graph/grid-generator";
import type { Pack } from "@/model/graph/pack-generator";
import type { Rivers } from "@/model/physical/river-generator";
import { WAYLORE_SETTLEMENT_DEFAULTS } from "@/services/waylore-generation";
import type { GridGraph } from "@/types/grid-graph";
import type { PackedGraph } from "@/types/packed-graph";
import { SEA_LEVEL } from "@/utils/height-utils";
import { type Blueprint, regionAt, regions, regionWeight } from "./blueprint";
import type { Hazard } from "./disasters";
import { DRAINAGE_DEFAULTS, type Drainage, drainTerrain } from "./drainage";
import type { Discipline } from "./encounters";
import { layStreets } from "./streets";
import { findRiverValley, rasterWaterways, type Valley, WATERWAY_DEFAULTS } from "./waterways";

export interface NativeMap {
  grid: GridGraph;
  pack: PackedGraph;
  Grid: typeof Grid;
  Pack: typeof Pack;
  Rivers: typeof Rivers;
  options: {
    map: {
      seed: string;
      viewOnly?: boolean;
      graph: { width: number; height: number };
      units?: { population: { scale: number; urbanization: { rate: number } } };
    };
  };
  Services: { Save: { prepareMapData(): Promise<string> } };
}

// Grid dimensions stay fixed for the lifetime of the terrain, renderer and save.
export const MAP_SIZES = {
  large: { columns: 918, rows: 612 },
  classic: { columns: 612, rows: 408 }
};
export const mapSize = new URLSearchParams(globalThis.location?.search).get("size") === "classic" ? "classic" : "large";
export const { columns: COLUMNS, rows: ROWS } = MAP_SIZES[mapSize];

const surfaceColors = [
  "#478f9c",
  "#dfb165",
  "#9e9473",
  "#c3a44f",
  "#829952",
  "#6f8e49",
  "#6a9050",
  "#51854a",
  "#5a8251",
  "#607b54",
  "#949d86",
  "#cbd9d7",
  "#71875f"
];
const sandColor = "#c7aa77";
const roadColor = "#b09a6e";
export const riverColor = "#499ca5";

export interface WorldDirection {
  layout: "market" | "citadel" | "hamlet";
  dominant: Discipline;
  threat: "low" | "normal" | "high";
  hazard: Hazard;
}

export function defaultDirection(seed: number): WorldDirection {
  return {
    layout: "market",
    dominant: seed % 2 ? "Summoning" : "Magic",
    threat: "normal",
    hazard: seed % 2 ? "landslide" : "wildfire"
  };
}

export interface SettlementCount {
  id: number;
  name: string;
  type: "City" | "Town";
  x: number;
  z: number;
  population: number;
  roofs: number;
  villagers: number;
  farms: number;
}

export interface Terrain {
  wildlands?: boolean;
  seed: number;
  blueprint?: Blueprint;
  direction?: WorldDirection;
  heights: Float32Array;
  ground: Float32Array;
  precipitation: Uint8Array;
  temperature: Float32Array;
  biomes: Uint8Array;
  water: Uint8Array; // 1 ocean or lake, 2 river
  roads: Uint8Array;
  beaches: Uint8Array;
  riverPixels: Uint8Array;
  visibleRivers: number;
  valley: Valley | undefined;
  cuts: Uint8Array;
  drainage: Drainage;
  localStreams: number;
  settlements: { name: string; x: number; z: number; capital: boolean; radius: number }[];
  buildings: Uint8Array;
  residents: Uint8Array;
  fields: Uint8Array;
  census: SettlementCount[];
}

export const cellAt = (x: number, z: number) => Math.floor(z) * COLUMNS + Math.floor(x);
export const inside = (x: number, z: number) => x >= 0 && x < COLUMNS && z >= 0 && z < ROWS;

// Coordinate-based so walking, rendering and revisiting a seed use the same details.
export function variation(x: number, z: number, seed: number): number {
  let n = Math.imul(x ^ seed, 0x4b1d) ^ Math.imul(z, 0x27d4eb2d);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 0x100000000;
}

// Sample an absolute grid so adjacent patches share the same boundary values.
export function groveNoise(x: number, z: number, scale: number, seed: number) {
  const a = Math.floor(x / scale),
    b = Math.floor(z / scale);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const u = ease(x / scale - a),
    v = ease(z / scale - b);
  const row = (r: number) => variation(a, r, seed) * (1 - u) + variation(a + 1, r, seed) * u;
  return row(b) * (1 - v) + row(b + 1) * v;
}

export function shapeWildlands(
  columns: number,
  heights: Float32Array,
  water: Uint8Array,
  roads: Uint8Array,
  biomes: Uint8Array,
  seed: number
) {
  // Feather relief out as it meets the coast or a mapped road.
  const strength = new Uint8Array(heights.length).fill(5);
  for (let i = 0; i < heights.length; i++) {
    if (water[i] || roads[i]) strength[i] = 0;
    else strength[i] = Math.min(5, 1 + (i % columns ? strength[i - 1] : 5), 1 + (strength[i - columns] ?? 5));
  }
  for (let i = heights.length - 1; i >= 0; i--) {
    const x = i % columns,
      z = Math.floor(i / columns);
    strength[i] = Math.min(strength[i], 1 + (x + 1 < columns ? strength[i + 1] : 5), 1 + (strength[i + columns] ?? 5));
    if (!strength[i]) continue;
    const region = groveNoise(x, z, 38, seed + 31);
    const fold = 1 - Math.abs(2 * groveNoise(x + 9 * region, z, 16, seed + 32) - 1);
    const detail = groveNoise(x, z, 5, seed + 33);
    const rise = ((fold ** 3 * (3 + 11 * region) + 3 * detail - 2.5) * strength[i]) / 5;
    const h = Math.min(100, Math.max(SEA_LEVEL, heights[i] + rise));
    heights[i] = Math.min(100, Math.max(SEA_LEVEL, h + ((Math.round(h / 1.6) * 1.6 - h) * 0.68 * strength[i]) / 5));
    // Keep arid, alpine and polar habitat from the climate model.
    if (biomes[i] >= 4 && biomes[i] <= 7) {
      const moisture = groveNoise(x, z, 21, seed + 34) * 0.8 + detail * 0.2;
      if (moisture < 0.34) biomes[i] = 4;
      else if (moisture > 0.62) biomes[i] = h > 48 ? 9 : 6;
    }
  }
}

export function sampleNativeWorld(
  native: NativeMap,
  refineValley = true,
  direction?: WorldDirection,
  wildlands = false,
  blueprint?: Blueprint
): Terrain {
  const { width, height } = native.options.map.graph;
  const { grid, pack } = native;
  const count = COLUMNS * ROWS;
  const heights = new Float32Array(count);
  const biomes = new Uint8Array(count);
  const water = new Uint8Array(count);
  const roads = new Uint8Array(count);
  const beaches = new Uint8Array(count);
  const rain = new Uint8Array(count);
  const temperature = new Float32Array(count);

  for (let z = 0; z < ROWS; z++) {
    for (let x = 0; x < COLUMNS; x++) {
      const i = cellAt(x, z);
      const mx = ((x + 0.5) * width) / COLUMNS;
      const mz = ((z + 0.5) * height) / ROWS;
      const nearest = native.Grid.findCell(mx, mz);
      temperature[i] = grid.cells.temp?.[nearest] ?? 15;
      rain[i] = grid.cells.prec[nearest];
      if (grid.cells.h[nearest] < SEA_LEVEL) {
        water[i] = 1;
        heights[i] = grid.cells.h[nearest];
        continue;
      }
      let weightedHeight = 0;
      let weightedRain = 0;
      let weightSum = 0;
      for (const other of [nearest, ...grid.cells.c[nearest]]) {
        const [px, pz] = grid.points[other];
        const weight = 1 / (2 + (px - mx) ** 2 + (pz - mz) ** 2);
        weightedHeight += Math.max(SEA_LEVEL, grid.cells.h[other]) * weight;
        weightedRain += grid.cells.prec[other] * weight;
        weightSum += weight;
      }
      const h = weightedHeight / weightSum;
      heights[i] = h;
      rain[i] = Math.round(weightedRain / weightSum);
      const packed = native.Pack.findCell(mx, mz);
      biomes[i] = packed === undefined ? 4 : pack.cells.biome[packed] || 4;
    }
  }

  const traceRoad = (points: number[][]) => {
    const mark = (x: number, z: number) => {
      const i = cellAt(x, z);
      if (water[i] !== 1) roads[i] = 1;
    };
    let previous: [number, number] | undefined;
    for (let p = 1; p < points.length; p++) {
      const a = points[p - 1],
        b = points[p];
      const ax = (a[0] * COLUMNS) / width,
        az = (a[1] * ROWS) / height;
      const bx = (b[0] * COLUMNS) / width,
        bz = (b[1] * ROWS) / height;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * 4));
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps,
          z = az + ((bz - az) * s) / steps;
        if (!inside(x, z)) {
          previous = undefined;
          continue;
        }
        const col = Math.floor(x),
          row = Math.floor(z);
        if (previous && previous[0] !== col && previous[1] !== row) {
          // Connect rasterized diagonal roads for the explorer's cardinal movement.
          mark(col, previous[1]);
          mark(previous[0], row);
        }
        mark(col, row);
        previous = [col, row];
      }
    }
  };
  for (const route of pack.routes) {
    if (route?.group === "roads" || route?.group === "trails") traceRoad(route.points);
  }

  if (wildlands) shapeWildlands(COLUMNS, heights, water, roads, biomes, Number(native.options.map.seed));
  if (blueprint) {
    const a = regions[blueprint.primary],
      b = regions[blueprint.secondary];
    for (let i = 0; i < count; i++) {
      const x = i % COLUMNS,
        z = Math.floor(i / COLUMNS),
        t = regionWeight(blueprint, x, z);
      const r = t >= 0.5 ? a : b;
      const heat = b.heat + (a.heat - b.heat) * t;
      temperature[i] = Math.round(heat + 0.18 * (temperature[i] - 15));
      if (water[i]) continue;
      const relief = b.relief + (a.relief - b.relief) * t;
      heights[i] = Math.min(100, SEA_LEVEL + (heights[i] - SEA_LEVEL) * relief);
      biomes[i] = r.biome;
      if (r === regions.dunes) rain[i] = Math.min(rain[i], 12);
      if (r === regions.lagoon) rain[i] = Math.max(rain[i], 45);
    }
  }
  const gridLayers = { columns: COLUMNS, rows: ROWS, heights, roads, water };
  const drainage = drainTerrain(COLUMNS, ROWS, heights, water, rain);
  const ground = heights.slice();
  // Display the depression spill surface used by the drainage solver.
  heights.set(drainage.filled);
  const { pixels: riverPixels, visibleRivers } = rasterWaterways(gridLayers, drainage.streams);
  const cuts = new Uint8Array(count);
  // Classic must keep the original crossing and journey for existing saves.
  const valley = refineValley
    ? findRiverValley(gridLayers, drainage.streams, mapSize === "classic" ? undefined : ground)
    : undefined;
  const localStreams = visibleRivers;
  const settlements: Terrain["settlements"] = [];
  const census: SettlementCount[] = [];
  const units = native.options.map.units?.population;
  const buildings = new Uint8Array(count);
  const seed = Number(native.options.map.seed);
  const streets = { columns: COLUMNS, rows: ROWS, water, roads, ground, buildings };
  for (const burg of pack.burgs) {
    if (!burg?.i || burg.removed) continue;
    const x = Math.floor((burg.x * COLUMNS) / width),
      z = Math.floor((burg.y * ROWS) / height);
    if (!inside(x, z)) continue;
    const { minimumRadius, maximumRadius, populationRadiusScale, neighborRadiusFraction } = WAYLORE_SETTLEMENT_DEFAULTS;
    let nearestTown = Infinity;
    for (const neighbor of pack.burgs) {
      if (!neighbor?.i || neighbor.removed || neighbor.i === burg.i) continue;
      nearestTown = Math.min(
        nearestTown,
        Math.hypot(((neighbor.x - burg.x) * COLUMNS) / width, ((neighbor.y - burg.y) * ROWS) / height)
      );
    }
    const populationRadius = minimumRadius + Math.log1p(Math.max(0, burg.population ?? 1)) * populationRadiusScale;
    const expansion = !direction ? 0 : burg.capital ? 3 : direction.layout === "hamlet" ? 1 : 2;
    const radius = Math.max(
      1,
      Math.floor(
        Math.min(maximumRadius + expansion, populationRadius + expansion, nearestTown * neighborRadiusFraction)
      )
    );
    const name = burg.name || `Town ${burg.i}`;
    const population = Math.round((burg.population ?? 0) * (units?.scale ?? 1000) * (units?.urbanization.rate ?? 1));
    const count: SettlementCount = {
      id: burg.i,
      name,
      type: burg.capital ? "City" : "Town",
      x,
      z,
      population,
      roofs: 0,
      villagers: 0,
      farms: 0
    };
    census.push(count);
    settlements.push({
      name,
      x: x + 0.5,
      z: z + 0.5,
      capital: Boolean(burg.capital),
      radius
    });
    if (direction) {
      layStreets(streets, { x, z, radius }, direction.layout, variation(x, z, seed) * Math.PI * 2);
    }
    const density = direction?.layout === "hamlet" ? 0.48 : burg.capital ? 0.84 : 0.69;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const col = x + dx,
          row = z + dz;
        if (!inside(col, row) || Math.hypot(dx, dz) > radius) continue;
        const i = cellAt(col, row);
        if (water[i] || roads[i] || buildings[i]) continue;
        if (direction ? variation(col, row, seed + 17) > density : (col + row) % 2) continue;
        const besideRoad = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1]
        ].some(([ox, oz]) => {
          const n = cellAt(col + ox, row + oz);
          return (
            inside(col + ox, row + oz) &&
            roads[n] &&
            (!direction || (!water[n] && Math.abs(ground[n] - ground[i]) <= 6))
          );
        });
        if (!besideRoad) continue;
        buildings[i] = burg.capital ? 2 : 1;
        count.roofs++;
      }
    }
  }

  for (let z = 1; z < ROWS - 1; z++) {
    for (let x = 1; x < COLUMNS - 1; x++) {
      const i = cellAt(x, z);
      if (
        !water[i] &&
        heights[i] <= SEA_LEVEL + 4 &&
        [i - 1, i + 1, i - COLUMNS, i + COLUMNS].some(n => water[n] === 1)
      ) {
        beaches[i] = 1;
      }
    }
  }
  const residents = new Uint8Array(count);
  const fields = new Uint8Array(count);
  // Outfit by biome: desert linen, savanna ochre, wetland blue, forest green, cold-weather violet.
  const outfits = [0, 1, 1, 2, 4, 2, 4, 3, 3, 5, 5, 5, 3];
  for (const [index, town] of settlements.entries()) {
    const plots: number[] = [];
    for (let dz = -town.radius; dz <= town.radius; dz++) {
      for (let dx = -town.radius; dx <= town.radius; dx++) {
        const x = Math.floor(town.x) + dx,
          z = Math.floor(town.z) + dz;
        if (!inside(x, z)) continue;
        const i = cellAt(x, z);
        if (roads[i] && !water[i] && !residents[i]) plots.push(i);
      }
    }
    plots.sort((a, b) => variation(a, 0, seed) - variation(b, 0, seed));
    const villagers = direction ? Math.min(12, 1 + Math.ceil(census[index].roofs / 5)) : town.capital ? 4 : 2;
    for (const i of plots.slice(0, villagers)) {
      residents[i] = outfits[biomes[i]] ?? 4;
      census[index].villagers++;
    }
    // Keep farms on level, temperate ground within walking distance of a town road.
    if (!plots.length) continue;
    const reach = town.radius + 7;
    const connected = new Set(plots);
    for (const i of connected) {
      for (const n of [i - 1, i + 1, i - COLUMNS, i + COLUMNS]) {
        if (connected.has(n) || n < 0 || n >= count || buildings[n] || water[n] || Math.abs(ground[i] - ground[n]) > 6)
          continue;
        if (Math.abs((n % COLUMNS) - town.x) > reach + 4 || Math.abs(Math.floor(n / COLUMNS) - town.z) > reach + 4)
          continue;
        connected.add(n);
      }
    }
    let farms = 0;
    const target = (town.capital ? 5 : 3) + (direction?.layout === "hamlet" ? 3 : 0);
    for (let attempt = 0; attempt < (direction ? 64 : 32) && farms < target; attempt++) {
      const x = Math.floor(town.x + reach * (2 * variation(plots[0], attempt, seed) - 1));
      const z = Math.floor(town.z + reach * (2 * variation(plots[0], attempt, seed + 1) - 1));
      const width = 3 + (attempt % 3),
        height = 3 + (attempt % 2);
      if (!inside(x, z) || !inside(x + width - 1, z + height - 1)) continue;
      const plot: number[] = [];
      const base = ground[cellAt(x, z)];
      for (let dz = 0; dz < height; dz++) {
        for (let dx = 0; dx < width; dx++) {
          const i = cellAt(x + dx, z + dz);
          if (
            !connected.has(i) ||
            water[i] ||
            beaches[i] ||
            roads[i] ||
            buildings[i] ||
            fields[i] ||
            rain[i] < 10 ||
            temperature[i] < 4 ||
            Math.abs(ground[i] - base) > 1.5 ||
            biomes[i] === 12
          )
            continue;
          plot.push(i);
        }
      }
      if (plot.length !== width * height) continue;
      for (const i of plot) fields[i] = 1 + (attempt % 2);
      farms++;
    }
    census[index].farms = farms;
  }
  return {
    seed,
    blueprint,
    wildlands,
    direction,
    heights,
    ground,
    precipitation: rain,
    temperature,
    biomes,
    water,
    roads,
    beaches,
    riverPixels,
    visibleRivers,
    valley,
    cuts,
    drainage,
    localStreams,
    settlements,
    fields,
    census,
    residents,
    buildings
  };
}

export async function nativeWorldHash(native: NativeMap): Promise<string> {
  const { grid, pack } = native;
  const data = JSON.stringify({
    seed: native.options.map.seed,
    graph: native.options.map.graph,
    heights: Array.from(grid.cells.h),
    precipitation: Array.from(grid.cells.prec),
    temperatures: Array.from(grid.cells.temp),
    biomes: Array.from(pack.cells.biome),
    rivers: pack.rivers.map(river => [river.cells, river.points]),
    roads: pack.routes.map(route => [route?.group, route?.points]),
    towns: pack.burgs.map(burg => [burg?.cell, burg?.x, burg?.y, burg?.name, burg?.removed])
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function terrainAudit(terrain: Terrain, nativeHash: string) {
  const layers = [
    new Uint8Array(terrain.heights.buffer),
    new Uint8Array(terrain.ground.buffer),
    terrain.precipitation,
    new Uint8Array(terrain.temperature.buffer),
    terrain.biomes,
    terrain.beaches,
    terrain.water,
    terrain.roads,
    terrain.riverPixels,
    terrain.cuts,
    new Uint8Array(terrain.drainage.downstream.buffer),
    new Uint8Array(terrain.drainage.runoff.buffer),
    terrain.buildings,
    terrain.residents,
    new TextEncoder().encode(JSON.stringify(terrain.settlements))
  ];
  if (mapSize !== "classic") {
    layers.push(new TextEncoder().encode(JSON.stringify([COLUMNS, ROWS, terrain.valley?.crossingPath])));
  }
  // Earlier saves omit direction and keep their original byte sequence.
  if (terrain.direction) {
    const { layout, dominant, threat, hazard } = terrain.direction;
    layers.push(terrain.fields, new TextEncoder().encode(JSON.stringify([layout, dominant, threat, hazard])));
  }
  const bytes = new Uint8Array(layers.reduce((size, layer) => size + layer.length, 0));
  let offset = 0;
  for (const layer of layers) {
    bytes.set(layer, offset);
    offset += layer.length;
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return {
    seed: terrain.seed,
    nativeHash,
    parameters: {
      ...WATERWAY_DEFAULTS,
      ...DRAINAGE_DEFAULTS,
      ...WAYLORE_SETTLEMENT_DEFAULTS,
      wildlands: terrain.wildlands,
      direction: terrain.direction,
      columns: COLUMNS,
      rows: ROWS
    },
    decisions: [
      {
        reason:
          "Accumulate rainfall across complete catchments, route across depression spill surfaces, and widen channels downstream.",
        rejected: [
          "Start rivers from arbitrary points or terminate runoff at painted channels.",
          "Move the native bridges."
        ],
        visibleRivers: terrain.visibleRivers,
        localStreams: terrain.localStreams
      },
      terrain.valley
        ? {
            reason: "Select a verified road crossing on the rainfall-fed river network.",
            rejected: [
              "Move the crossing.",
              "Carve a valley after calculating drainage and invalidate its flow paths."
            ],
            valley: terrain.valley
          }
        : {
            reason: "No suitable two-bank crossing could be verified.",
            rejected: ["Cut a valley at an unverified crossing."]
          },
      {
        reason: terrain.direction
          ? "Fit Watabou streets to dry Azgaar land, join trade routes and place homes beside walkable lanes."
          : "Space generated towns by usable land capacity and size footprints by population and nearest-neighbor distance.",
        rejected: [
          "Force the requested count by collapsing spacing.",
          "Use equal footprints that merge neighboring towns.",
          "Place buildings on rivers or roads."
        ],
        settlements: terrain.settlements.length,
        cultivatedTiles: terrain.fields.filter(Boolean).length,
        buildings: terrain.buildings.filter(Boolean).length
      },
      {
        reason:
          "Regional warmth and rainfall shape native biomes. Residents use local clothing and stand on settlement roads.",
        rejected: ["Paint a desert over wet terrain.", "Place villagers in water or inside buildings."],
        landBiomes: [...new Set(terrain.biomes)].filter(Boolean).sort((a, b) => a - b),
        residents: terrain.residents.filter(Boolean).length
      }
    ],
    terrainHash: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  };
}

export function landColor(terrain: Terrain, i: number): string {
  const plan = terrain.blueprint;
  const region = plan && regionAt(plan, i % COLUMNS, Math.floor(i / COLUMNS));
  if (terrain.roads[i])
    return region === "winter"
      ? "#97a9b8"
      : region === "basalt"
        ? "#836257"
        : region === "dunes"
          ? "#bc884f"
          : roadColor;
  if (region && region !== "pasture" && region !== "woodland" && !terrain.beaches[i]) return regions[region].ground;
  if (terrain.beaches[i]) return sandColor;
  if (terrain.fields[i]) return terrain.fields[i] === 1 ? "#a2a554" : "#b8a35a";
  if (region) return regions[region].ground;
  return surfaceColors[terrain.biomes[i]] ?? surfaceColors[4];
}
