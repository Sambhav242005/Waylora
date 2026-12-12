import { SEA_LEVEL } from "@/utils/height-utils";

export const TERRAIN_TEXELS = 4;
export const WATERWAY_DEFAULTS = {
  minimumLocalFlow: 300, // relative accumulated rainfall before a channel widens (default)
  blockingWidth: 0.95, // tiles (default)
  crossingRadius: 14, // tiles (default)
  valleyRadius: 42, // tiles (default)
  maximumCut: 8 // Azgaar elevation units (default)
};

export interface RiverPoint {
  x: number;
  z: number;
  flow: number;
}

export interface Waterway {
  id: number;
  name: string;
  discharge: number;
  points: RiverPoint[];
}

interface TerrainGrid {
  columns: number;
  rows: number;
  heights: Float32Array;
  water: Uint8Array;
  roads: Uint8Array;
}

export interface Valley {
  riverId: number;
  name: string;
  crossing: number;
  crossingPath: number[]; // dry approach, bridge cells, opposite dry approach
  loweredCells: number;
  maximumCut: number;
  profile: number[];
}

export function channelWidth(flow: number): number {
  const excess = flow - WATERWAY_DEFAULTS.minimumLocalFlow;
  return excess > 0 ? Math.min(2.8, 0.12 + 0.042 * Math.sqrt(excess)) : 0; // (default)
}

function projection(x: number, z: number, a: RiverPoint, b: RiverPoint): number {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  return Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx ** 2 + dz ** 2 || 1)));
}

export function rasterWaterways(grid: TerrainGrid, rivers: Waterway[], tributaryLayer?: Uint8Array) {
  const { columns, rows, water } = grid;
  const stride = columns * TERRAIN_TEXELS,
    depth = rows * TERRAIN_TEXELS;
  const pixels = tributaryLayer ?? new Uint8Array(stride * depth);
  // Fine drainage remains shallow at the walking scale (default).
  const widthFor = tributaryLayer ? (runoff: number) => Math.min(0.72, 0.22 + 0.012 * Math.sqrt(runoff)) : channelWidth;
  const visible = new Set<number>();
  for (const river of rivers) {
    for (let index = 1; index < river.points.length; index++) {
      const a = river.points[index - 1],
        b = river.points[index];
      const margin = widthFor(Math.max(a.flow, b.flow)) / 2;
      if (!margin) continue;
      const minX = Math.max(0, Math.floor((Math.min(a.x, b.x) - margin) * TERRAIN_TEXELS));
      const maxX = Math.min(stride - 1, Math.floor((Math.max(a.x, b.x) + margin) * TERRAIN_TEXELS));
      const minZ = Math.max(0, Math.floor((Math.min(a.z, b.z) - margin) * TERRAIN_TEXELS));
      const maxZ = Math.min(depth - 1, Math.floor((Math.max(a.z, b.z) + margin) * TERRAIN_TEXELS));
      for (let pz = minZ; pz <= maxZ; pz++) {
        for (let px = minX; px <= maxX; px++) {
          const tile = Math.floor(pz / TERRAIN_TEXELS) * columns + Math.floor(px / TERRAIN_TEXELS);
          if (water[tile] === 1) continue;
          const x = (px + 0.5) / TERRAIN_TEXELS,
            z = (pz + 0.5) / TERRAIN_TEXELS;
          const t = projection(x, z, a, b);
          const width = widthFor(a.flow + (b.flow - a.flow) * t);
          if (!width || (x - a.x - (b.x - a.x) * t) ** 2 + (z - a.z - (b.z - a.z) * t) ** 2 > (width / 2) ** 2)
            continue;
          const pixel = pz * stride + px;
          const blocking = width >= WATERWAY_DEFAULTS.blockingWidth;
          pixels[pixel] = Math.max(pixels[pixel], blocking ? 2 : 1);
          if (blocking) water[tile] = 2;
          visible.add(river.id);
        }
      }
    }
  }
  return { pixels, visibleRivers: visible.size };
}

function findBanks(grid: TerrainGrid, crossing: number, a: RiverPoint, b: RiverPoint): number[] | undefined {
  const { columns, rows, roads, water, heights } = grid;
  const cx = crossing % columns,
    cz = Math.floor(crossing / columns);
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const axis = Math.hypot(dx, dz) || 1;
  const parent = new Map<number, number>([[crossing, -1]]);
  const queue = [crossing];
  let left = -1,
    right = -1;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const i = queue[cursor];
    const x = i % columns,
      z = Math.floor(i / columns);
    const side = ((x - cx) * dz - (z - cz) * dx) / axis;
    if (water[i] === 0 && side >= 4 && right === -1) right = i;
    if (water[i] === 0 && side <= -4 && left === -1) left = i;
    if (left !== -1 && right !== -1) break;
    for (const [nx, nz] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1]
    ]) {
      if (
        nx < 0 ||
        nz < 0 ||
        nx >= columns ||
        nz >= rows ||
        Math.hypot(nx - cx, nz - cz) > WATERWAY_DEFAULTS.crossingRadius
      )
        continue;
      const next = nz * columns + nx;
      if (!roads[next] || water[next] === 1 || parent.has(next) || Math.abs(heights[i] - heights[next]) > 6) continue;
      parent.set(next, i);
      queue.push(next);
    }
  }
  if (left === -1 || right === -1) return;
  const towardCrossing = (end: number) => {
    const result = [];
    for (let i = end; i !== crossing; i = parent.get(i)!) result.push(i);
    return result;
  };
  return [...towardCrossing(left), crossing, ...towardCrossing(right).reverse()];
}

function selectCrossing(grid: TerrainGrid, rivers: Waterway[], ground?: Float32Array) {
  const { columns, rows, water, roads } = grid;
  let bestScore = -Infinity;
  let hasDryApproach = false;
  let selected: { river: Waterway; segment: number; crossing: number; path: number[] } | undefined;
  for (const river of rivers) {
    const tried = new Set<number>();
    for (let segment = 1; segment < river.points.length; segment++) {
      const a = river.points[segment - 1],
        b = river.points[segment];
      if (channelWidth(Math.max(a.flow, b.flow)) < WATERWAY_DEFAULTS.blockingWidth) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 3));
      for (let s = 0; s <= steps; s++) {
        const x = Math.floor(a.x + ((b.x - a.x) * s) / steps);
        const z = Math.floor(a.z + ((b.z - a.z) * s) / steps);
        if (x < 12 || x >= columns - 12 || z < 12 || z >= rows - 12) continue;
        const crossing = z * columns + x;
        if (!roads[crossing] || water[crossing] !== 2 || tried.has(crossing)) continue;
        tried.add(crossing);
        const path = findBanks(grid, crossing, a, b);
        if (!path) continue;
        const radius = 12;
        const inland = [
          crossing - radius,
          crossing + radius,
          crossing - radius * columns,
          crossing + radius * columns
        ].filter(i => water[i] === 0).length;
        const score = inland * 3 + Math.log2(river.discharge) - path.length * 0.18;
        // Road tiles below the spill surface can stay flooded even after rain stops.
        const dryApproach = !ground || path.every(i => water[i] === 2 || ground[i] >= grid.heights[i]);
        if (hasDryApproach && !dryApproach) continue;
        if (dryApproach === hasDryApproach && score <= bestScore) continue;
        hasDryApproach = dryApproach;
        bestScore = score;
        selected = { river, segment, crossing, path };
      }
    }
  }
  return selected;
}

export function shapeRiverValley(grid: TerrainGrid, rivers: Waterway[], cuts: Uint8Array): Valley | undefined {
  const site = selectCrossing(grid, rivers);
  if (!site) return;
  const { columns, rows, water, roads, heights } = grid;
  const { valleyRadius: radius, maximumCut: cap } = WATERWAY_DEFAULTS;
  const cx = (site.crossing % columns) + 0.5,
    cz = Math.floor(site.crossing / columns) + 0.5;
  const source = site.river.points;
  let first = site.segment - 1,
    last = site.segment;
  while (first > 0 && Math.hypot(source[first].x - cx, source[first].z - cz) <= radius + 8) first--;
  while (last < source.length - 1 && Math.hypot(source[last].x - cx, source[last].z - cz) <= radius + 8) last++;
  const course = source.slice(first, last + 1);

  // Fit a downstream bed profile inside the native elevation envelope.
  const floor = course.map(({ x, z }) => {
    const col = Math.max(0, Math.min(columns - 1, Math.floor(x)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(z)));
    return Math.max(SEA_LEVEL, heights[row * columns + col] - 3.5);
  });
  for (let i = 1; i < floor.length; i++) floor[i] = Math.min(floor[i - 1], floor[i]);

  let loweredCells = 0,
    maximumCut = 0;
  for (let z = Math.max(1, Math.floor(cz - radius)); z < Math.min(rows - 1, cz + radius); z++) {
    for (let x = Math.max(1, Math.floor(cx - radius)); x < Math.min(columns - 1, cx + radius); x++) {
      const i = z * columns + x;
      if (water[i] === 1 || roads[i]) continue;
      let dist = Infinity,
        bed = SEA_LEVEL,
        along = Infinity;
      for (let p = 1; p < course.length; p++) {
        const a = course[p - 1],
          b = course[p];
        const t = projection(x + 0.5, z + 0.5, a, b);
        const distance = Math.hypot(x + 0.5 - a.x - (b.x - a.x) * t, z + 0.5 - a.z - (b.z - a.z) * t);
        if (distance >= dist) continue;
        dist = distance;
        bed = floor[p - 1] + (floor[p] - floor[p - 1]) * t;
        along = Math.hypot(a.x + (b.x - a.x) * t - cx, a.z + (b.z - a.z) * t - cz);
      }
      // Fade along the river course; a radial bowl around the bridge creates round ponds.
      const taper = Math.max(0, 1 - along / radius);
      if (!taper) continue;
      const bank = bed + 0.19 * dist + 0.032 * dist ** 2; // cross-valley grade (default)
      const approach = [i - 1, i + 1, i - columns, i + columns].some(n => roads[n]) ? 0.25 : 1;
      const cut = Math.max(0, Math.min(cap, heights[i] - bank)) * taper ** 2 * (3 - 2 * taper) * approach;
      if (cut <= 0.03) continue;
      const previous = heights[i];
      heights[i] = Math.max(SEA_LEVEL, previous - cut);
      if (heights[i] >= previous) continue;
      cuts[i] = Math.round(((previous - heights[i]) / cap) * 255);
      loweredCells++;
      maximumCut = Math.max(maximumCut, previous - heights[i]);
    }
  }
  return {
    riverId: site.river.id,
    name: site.river.name,
    crossing: site.crossing,
    crossingPath: site.path,
    loweredCells,
    maximumCut,
    profile: floor
  };
}

export function findRiverValley(grid: TerrainGrid, rivers: Waterway[], ground?: Float32Array): Valley | undefined {
  const site = selectCrossing(grid, rivers, ground);
  if (!site) return;
  return {
    riverId: site.river.id,
    name: site.river.name,
    crossing: site.crossing,
    crossingPath: site.path,
    loweredCells: 0,
    maximumCut: 0,
    profile: site.river.points.map(point => grid.heights[Math.floor(point.z) * grid.columns + Math.floor(point.x)])
  };
}
