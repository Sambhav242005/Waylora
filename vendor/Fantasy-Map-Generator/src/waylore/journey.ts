export const JOURNEY_DEFAULTS = {
  tilesPerHour: 12,
  interactionRadius: 2,
  payment: 10,
  latePayment: 4,
  reportPayment: 3
}; // gameplay defaults

interface RoadMap {
  columns: number;
  rows: number;
  roads: Uint8Array;
  water: Uint8Array;
  ground: Float32Array;
}

export interface RoadStop {
  name: string;
  tile: number;
}

export interface JourneyPlan {
  origin: RoadStop;
  destination: RoadStop;
  path: number[];
}

export interface JourneyState {
  tile: number;
  phase: "pickup" | "carrying" | "return" | "complete";
  deadline: number | null;
  late: boolean;
  gold: number;
  walked: number;
  remainder: number;
  dialogue: string;
}

function roadTree(map: RoadMap, start: number, blocked: (tile: number) => boolean): Int32Array {
  const parent = new Int32Array(map.roads.length).fill(-2),
    queue = [start];
  parent[start] = -1;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q],
      x = i % map.columns,
      y = Math.floor(i / map.columns);
    const neighbors = [
      x > 0 ? i - 1 : -1,
      x + 1 < map.columns ? i + 1 : -1,
      y > 0 ? i - map.columns : -1,
      y + 1 < map.rows ? i + map.columns : -1
    ];
    for (const n of neighbors) {
      if (
        n < 0 ||
        parent[n] !== -2 ||
        !map.roads[n] ||
        map.water[n] === 1 ||
        blocked(n) ||
        Math.abs(map.ground[n] - map.ground[i]) > 6
      )
        continue;
      parent[n] = i;
      queue.push(n);
    }
  }
  return parent;
}

function trace(parent: Int32Array, end: number): number[] {
  if (parent[end] === -2) return [];
  const path: number[] = [];
  for (let i = end; i >= 0; i = parent[i]) path.push(i);
  return path.reverse();
}

export function roadPath(
  map: RoadMap,
  start: number,
  end: number,
  blocked: (tile: number) => boolean = () => false
): number[] {
  return trace(roadTree(map, start, blocked), end);
}

export function roadStops(map: RoadMap, towns: { name: string; x: number; z: number; radius: number }[]): RoadStop[] {
  return towns.flatMap(town => {
    let best = -1,
      distance = Infinity;
    for (let dz = -town.radius - 2; dz <= town.radius + 2; dz++) {
      for (let dx = -town.radius - 2; dx <= town.radius + 2; dx++) {
        const x = Math.floor(town.x) + dx,
          z = Math.floor(town.z) + dz;
        if (x < 0 || z < 0 || x >= map.columns || z >= map.rows) continue;
        const i = z * map.columns + x,
          d = Math.hypot(x + 0.5 - town.x, z + 0.5 - town.z);
        if (!map.roads[i] || map.water[i] || d >= distance) continue;
        best = i;
        distance = d;
      }
    }
    return best < 0 ? [] : [{ name: town.name, tile: best }];
  });
}

export function reachableStops(map: RoadMap, start: number, places: RoadStop[], blocked: (tile: number) => boolean) {
  if (!map.roads[start] || blocked(start)) return [];
  const parent = roadTree(map, start, blocked);
  return places
    .map((place, index) => ({ index, steps: trace(parent, place.tile).length - 1 }))
    .filter(stop => stop.steps > 0)
    .sort((a, b) => a.steps - b.steps);
}

export type RoadReport =
  | { status: "open" | "disconnected" | "off-road" | "arrived"; path: number[]; closure?: undefined }
  | { status: "closed"; path: number[]; closure: number }
  | { status: "detour"; path: number[]; closure: number; extraSteps: number };

// Search back from the destination so walking a tile only retraces the remaining route.
export class RoadGuide {
  private readonly normal: Int32Array;
  private bypass?: Int32Array;
  private hour = -1;

  constructor(
    private readonly map: RoadMap,
    readonly goal: RoadStop
  ) {
    this.normal = roadTree(map, goal.tile, () => false);
  }

  from(start: number, hour: number, blocked: (tile: number) => boolean): RoadReport {
    if (!this.map.roads[start]) return { status: "off-road", path: [] };
    const direct = trace(this.normal, start).reverse();
    if (!direct.length) return { status: "disconnected", path: [] };
    const closure = direct.find(blocked);
    if (closure === undefined) return { status: start === this.goal.tile ? "arrived" : "open", path: direct };
    if (closure === start || blocked(this.goal.tile)) return { status: "closed", path: [], closure };
    if (!this.bypass || this.hour !== hour) {
      this.bypass = roadTree(this.map, this.goal.tile, blocked);
      this.hour = hour;
    }
    const path = trace(this.bypass, start).reverse();
    if (!path.length) return { status: "closed", path, closure };
    return { status: "detour", path, closure, extraSteps: path.length - direct.length };
  }
}

export function planJourney(
  map: RoadMap,
  towns: { name: string; x: number; z: number; radius: number }[],
  crossing: number[]
): JourneyPlan | undefined {
  const places = roadStops(map, towns);
  const forbidden = new Set(crossing.slice(1, -1));
  const startTree = crossing.length
    ? roadTree(map, crossing[0], i => forbidden.has(i))
    : new Int32Array(map.roads.length).fill(-2);
  const endTree = crossing.length ? roadTree(map, crossing.at(-1)!, i => forbidden.has(i)) : startTree;
  const origins = places
    .map(place => ({ place, path: trace(startTree, place.tile) }))
    .filter(p => p.path.length)
    .sort((a, b) => a.path.length - b.path.length);
  for (const origin of origins) {
    const destination = places
      .filter(place => place.name !== origin.place.name && place.tile !== origin.place.tile)
      .map(place => ({ place, path: trace(endTree, place.tile) }))
      .filter(p => p.path.length)
      .sort((a, b) => a.path.length - b.path.length)[0];
    if (!destination) continue;
    const path = roadPath(map, origin.place.tile, destination.place.tile);
    if (path.length < 6) continue;
    return { origin: origin.place, destination: destination.place, path };
  }
  // Some crossings serve an isolated hamlet. Fall back to a verified connected town pair.
  for (const origin of places) {
    const parent = roadTree(map, origin.tile, () => false);
    const destination = places
      .filter(place => place.name !== origin.name && place.tile !== origin.tile)
      .map(place => ({ place, path: trace(parent, place.tile) }))
      .filter(candidate => candidate.path.length >= 12)
      .sort((a, b) => a.path.length - b.path.length)[0];
    if (destination) return { origin, destination: destination.place, path: destination.path };
  }
}

export function initialJourney(plan: JourneyPlan): JourneyState {
  return {
    tile: plan.origin.tile,
    phase: "pickup",
    deadline: null,
    late: false,
    gold: 0,
    walked: 0,
    remainder: 0,
    dialogue: `The apothecary in ${plan.origin.name} needs a courier. Enter the shop to collect medicine for ${plan.destination.name}.`
  };
}

export function journeyGoal(plan: JourneyPlan, state: JourneyState) {
  return state.phase === "carrying" ? plan.destination : plan.origin;
}

export function validateJourney(value: JourneyState, map: RoadMap): boolean {
  return Boolean(
    value &&
      Number.isInteger(value.tile) &&
      value.tile >= 0 &&
      value.tile < map.roads.length &&
      ["pickup", "carrying", "return", "complete"].includes(value.phase) &&
      (value.deadline === null || (Number.isSafeInteger(value.deadline) && value.deadline >= 0)) &&
      typeof value.late === "boolean" &&
      Number.isSafeInteger(value.gold) &&
      value.gold >= 0 &&
      Number.isSafeInteger(value.walked) &&
      value.walked >= 0 &&
      Number.isInteger(value.remainder) &&
      value.remainder >= 0 &&
      value.remainder < JOURNEY_DEFAULTS.tilesPerHour &&
      typeof value.dialogue === "string" &&
      value.dialogue.length <= 2000
  );
}
