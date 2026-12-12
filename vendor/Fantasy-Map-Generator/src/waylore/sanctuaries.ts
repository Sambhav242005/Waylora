import { DISCIPLINES, type Discipline } from "./encounters";
import { COLUMNS, cellAt, inside, type Terrain, variation } from "./terrain";

export interface Shrine {
  tile: number;
  power: Discipline;
  name: string;
  guardian: number;
}

type Ground = Pick<Terrain, "seed" | "biomes" | "water" | "buildings" | "roads" | "fields" | "ground">;

const sites: Record<Discipline, { name: string; biomes: number[] }> = {
  Magic: { name: "The Pale Orrery", biomes: [9, 10, 11] },
  Aura: { name: "Cairn of Noon", biomes: [3, 4] },
  Machines: { name: "The Brass Vigil", biomes: [0, 1, 2] },
  Alchemy: { name: "The Verdant Still", biomes: [12] },
  Summoning: { name: "Grove of Echoes", biomes: [5, 6, 7, 8] }
};
const ranges = [15, 38, 68, 108, 160];
const surveyRadius = 192;
const directions = [-1, 1, -COLUMNS, COLUMNS];

function walkable(land: Ground, i: number): boolean {
  return (
    Number.isInteger(i) &&
    i >= 0 &&
    i < land.water.length &&
    !land.buildings[i] &&
    (!land.water[i] || (land.water[i] === 2 && land.roads[i] !== 0))
  );
}

function canStep(land: Ground, from: number, to: number): boolean {
  return (
    walkable(land, to) &&
    Math.abs((to % COLUMNS) - (from % COLUMNS)) <= 1 &&
    Math.abs(land.ground[from] - land.ground[to]) <= 6
  );
}

// Distances start at one so zero marks unvisited ground.
function explore(land: Ground, start: number, goal?: number, blocked?: (i: number) => boolean) {
  const distance = new Uint32Array(land.water.length);
  const queue = new Uint32Array(land.water.length);
  distance[start] = 1;
  queue[0] = start;
  let tail = 1;
  for (let head = 0; head < tail; head++) {
    const tile = queue[head];
    if (goal === undefined ? distance[tile] > surveyRadius : distance[goal]) break;
    for (const offset of directions) {
      const next = tile + offset;
      if (distance[next] !== 0 || !canStep(land, tile, next) || blocked?.(next)) continue;
      distance[next] = distance[tile] + 1;
      queue[tail++] = next;
    }
  }
  return { distance, reached: queue.subarray(0, tail) };
}

export function trailTo(terrain: Ground, start: number, goal: number, blocked: (i: number) => boolean): number[] {
  if (!walkable(terrain, start) || !walkable(terrain, goal) || blocked(goal)) return [];
  if (goal === start) return [start];
  const { distance } = explore(terrain, start, goal, blocked);
  if (!distance[goal]) return [];
  const path = [goal];
  let i = goal;
  while (i !== start) {
    for (const offset of directions) {
      const next = i + offset;
      if (distance[next] !== distance[i] - 1 || !canStep(terrain, i, next)) continue;
      path.push(next);
      i = next;
      break;
    }
  }
  return path.reverse();
}

function separation(a: number, b: number): number {
  return Math.abs((a % COLUMNS) - (b % COLUMNS)) + Math.abs(Math.floor(a / COLUMNS) - Math.floor(b / COLUMNS));
}

export function placeShrines(
  terrain: Ground,
  spawn: { x: number; z: number },
  dominant: Discipline,
  occupied: ReadonlySet<number>
): Shrine[] {
  const start = cellAt(spawn.x, spawn.z);
  if (!inside(spawn.x, spawn.z) || !walkable(terrain, start)) return [];
  const { distance, reached } = explore(terrain, start);
  const wild = (i: number) => !terrain.water[i] && !terrain.roads[i] && !terrain.fields[i] && !occupied.has(i);
  const shrines: Shrine[] = [];
  const powers = [dominant, ...DISCIPLINES.filter(power => power !== dominant)];
  for (const [order, power] of powers.entries()) {
    const { name, biomes } = sites[power];
    let best: Shrine | undefined;
    let score = Infinity;
    for (const tile of reached) {
      const delta = distance[tile] - 1 - ranges[order];
      if (delta >= score) break;
      if (Math.abs(delta) >= score || distance[tile] <= 8 || !wild(tile)) continue;
      if (shrines.some(site => separation(tile, site.tile) < 10)) continue;
      let guardian = -1;
      let roadside = false;
      for (const offset of directions) {
        const next = tile + offset;
        if (!canStep(terrain, tile, next)) continue;
        if (terrain.roads[next]) roadside = true;
        if (guardian < 0 && wild(next)) guardian = next;
      }
      if (guardian < 0) continue;
      const detour = roadside ? 0 : order === 0 ? 2 : 7;
      const habitat = biomes.includes(terrain.biomes[tile]) ? 0 : order === 0 ? 1 : 12;
      const cost = Math.abs(delta) + detour + habitat + variation(tile, order, terrain.seed);
      if (cost < score) {
        score = cost;
        best = { tile, power, name, guardian };
      }
    }
    if (!best) break;
    shrines.push(best);
  }
  return shrines;
}
