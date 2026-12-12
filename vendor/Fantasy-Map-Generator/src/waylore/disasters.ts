import type { SimulationMap, SimulationState } from "./simulation";
import { weatherNoise } from "./weather";

export type Hazard = "wildfire" | "landslide";
export interface Disaster {
  kind: Hazard;
  phase: "warning" | "active" | "aftermath";
  origin: number;
  tiles: number[];
  starts: number;
  ends: number;
  clears: number;
}

// Provisional gameplay values. Soil and evaporation use the weather model's metres.
export const DISASTER_RULES = {
  interval: 16,
  warning: 2,
  active: 3,
  aftermath: 4,
  maxTiles: 48,
  evaporation: 0.009,
  slipDepth: 0.045,
  wildfireDamage: 8,
  landslideDamage: 12
};

function distance(a: number, b: number, width: number) {
  return Math.hypot((a % width) - (b % width), Math.floor(a / width) - Math.floor(b / width));
}

function exposed(map: SimulationMap, tile: number) {
  return (
    Number.isInteger(tile) &&
    tile >= 0 &&
    tile < map.ground.length &&
    !map.water[tile] &&
    !map.buildings?.[tile] &&
    !map.crossing.includes(tile) &&
    tile !== map.spawn &&
    tile !== map.journey?.origin.tile &&
    tile !== map.journey?.destination.tile
  );
}

function fuel(map: SimulationMap, state: SimulationState, i: number) {
  return (
    map.biomes[i] >= 3 &&
    map.biomes[i] <= 9 &&
    map.temperature[i] > 0 &&
    state.snow[i] === 0 &&
    state.soil[i] < 0.085 &&
    state.surface[i] < 0.003
  );
}

function footprint(map: SimulationMap, state: SimulationState, kind: Hazard, origin: number) {
  const { columns, ground, downstream } = map;
  const tiles = [origin];
  for (let q = 0; q < tiles.length && tiles.length < DISASTER_RULES.maxTiles; q++) {
    const tile = tiles[q];
    const neighbors = [tile - columns, tile + columns, tile - 1, tile + 1];
    if (kind === "landslide") neighbors.unshift(downstream[tile]);
    for (const i of neighbors) {
      if (!exposed(map, i) || tiles.includes(i) || distance(tile, i, columns) > 1.5) continue;
      const range = distance(origin, i, columns);
      if (kind === "landslide") {
        if (range > 8 || ground[i] >= ground[tile]) continue;
      } else {
        const edge = weatherNoise(i % columns, Math.floor(i / columns), map.seed + state.hour);
        if (!fuel(map, state, i) || range > 3 + 2 * edge) continue;
      }
      tiles.push(i);
      if (tiles.length === DISASTER_RULES.maxTiles) break;
    }
  }
  return tiles;
}

// The first warning is local. Subsequent windows alternate between trade routes and the wider world.
function region(map: SimulationMap, cycle: number) {
  const { journey, columns, rows, seed } = map;
  if (cycle && cycle % 2 && journey) {
    return journey.path[Math.floor(weatherNoise(cycle, 0, seed) * journey.path.length)];
  }
  if (cycle) {
    for (let n = 0; n < 64; n++) {
      const i = Math.floor(weatherNoise(cycle, n, seed) * map.water.length);
      if (!map.water[i]) return i;
    }
  }
  return (
    journey?.origin.tile ?? map.spawn ?? map.crossing[0] ?? Math.floor(rows / 2) * columns + Math.floor(columns / 2)
  );
}

function forecast(map: SimulationMap, state: SimulationState, hazard?: Hazard): Disaster | undefined {
  const { columns, rows, seed, ground, downstream } = map;
  const { hour, weather } = state;
  const cycle = Math.floor(hour / DISASTER_RULES.interval);
  const roll = weatherNoise(cycle, 1, seed);
  const anchor = region(map, cycle);
  const preferred =
    hazard ??
    (cycle === 0 ? map.hazard : undefined) ??
    (weather === "dry" || (weather === "seasonal" && roll < 0.5) ? "wildfire" : "landslide");
  const candidates: { kind: Hazard; origin: number; score: number }[] = [];
  const cx = anchor % columns,
    cy = Math.floor(anchor / columns);
  for (let y = Math.max(0, cy - 24); y <= Math.min(rows - 1, cy + 24); y++) {
    for (let x = Math.max(0, cx - 24); x <= Math.min(columns - 1, cx + 24); x++) {
      const i = y * columns + x;
      const range = distance(anchor, i, columns);
      if (range < 7 || !exposed(map, i) || map.roads[i]) continue;
      const score = weatherNoise(x, y, seed + hour) * 4 - Math.abs(range - 10);
      const below = downstream[i];
      const slope = ground[i] - ground[below];
      if (slope > 0.2 && exposed(map, below)) {
        const yieldRisk = Math.min(3, slope) + state.soil[i] * 20;
        candidates.push({ kind: "landslide", origin: i, score: score + yieldRisk });
      }
      if (fuel(map, state, i)) candidates.push({ kind: "wildfire", origin: i, score: score - state.soil[i] * 20 });
    }
  }
  candidates.sort((a, b) => Number(b.kind === preferred) - Number(a.kind === preferred) || b.score - a.score);
  for (const { kind, origin } of candidates) {
    const tiles = footprint(map, state, kind, origin);
    if (tiles.length < 5) continue;
    const starts = hour + DISASTER_RULES.warning,
      ends = starts + DISASTER_RULES.active,
      clears = ends + DISASTER_RULES.aftermath;
    return { kind, phase: "warning", origin, tiles, starts, ends, clears };
  }
}

function phaseAt(hour: number, event: Disaster) {
  return hour < event.starts ? "warning" : hour < event.ends ? "active" : "aftermath";
}

export function validDisaster(map: SimulationMap, hour: number, event: Disaster): boolean {
  return Boolean(
    event &&
      (event.kind === "wildfire" || event.kind === "landslide") &&
      Number.isSafeInteger(event.starts) &&
      (event.starts - DISASTER_RULES.warning) % DISASTER_RULES.interval === 1 &&
      event.starts - DISASTER_RULES.warning <= hour &&
      event.ends === event.starts + DISASTER_RULES.active &&
      event.clears === event.ends + DISASTER_RULES.aftermath &&
      hour < event.clears &&
      event.phase === phaseAt(hour, event) &&
      Array.isArray(event.tiles) &&
      event.tiles.length >= 5 &&
      event.tiles.length <= DISASTER_RULES.maxTiles &&
      event.tiles[0] === event.origin &&
      new Set(event.tiles).size === event.tiles.length &&
      event.tiles.every(tile => exposed(map, tile) && distance(event.origin, tile, map.columns) <= 8)
  );
}

// Returns the extra evaporation to account for in the same turn's water audit.
export function advanceDisaster(map: SimulationMap, state: SimulationState, hazard?: Hazard): number {
  const { hour } = state;
  const last = state.disaster?.phase;
  if (!last && hour % DISASTER_RULES.interval === 1) state.disaster = forecast(map, state, hazard);
  const event = state.disaster;
  if (!event) return 0;
  if (hour >= event.clears) {
    delete state.disaster;
    return 0;
  }
  event.phase = phaseAt(hour, event);
  const { kind, origin, tiles, phase } = event;
  const fire = kind === "wildfire";
  if (fire && phase !== "aftermath" && tiles.every(i => !fuel(map, state, i))) {
    state.events.push({
      hour,
      kind: "disaster",
      text: "The wildfire danger has passed. The ground is soaked.",
      reason: "Snow, standing water or saturated soil left no dry vegetation in the forecast area."
    });
    delete state.disaster;
    return 0;
  }
  if (phase !== last) {
    const place = `(${origin % map.columns}, ${Math.floor(origin / map.columns)})`;
    const name = fire ? "Wildfire" : "Landslide";
    const text =
      phase === "warning"
        ? `${name} warning near ${place}. Leave the marked area within ${DISASTER_RULES.warning} hours.`
        : phase === "active"
          ? `${name} near ${place}. Avoid the ${tiles.length} affected tiles for ${DISASTER_RULES.active} hours.`
          : `The ${kind} near ${place} has subsided. Check for flooding before returning.`;
    const reason = fire
      ? "Dry grass and woodland allow fire to spread."
      : "Loose soil can slip downhill along the local drainage slope.";
    state.events.push({ hour, kind: "disaster", text, reason });
  }
  if (phase !== "active") return 0;
  let evaporation = 0;
  for (const i of tiles) {
    if (fire) {
      const loss = Math.min(state.soil[i], DISASTER_RULES.evaporation);
      state.soil[i] -= loss;
      evaporation += loss;
    } else if (hour === event.starts) {
      const below = map.downstream[i];
      if (!tiles.includes(below) || map.ground[below] >= map.ground[i]) continue;
      const slip = Math.min(state.topsoil[i], DISASTER_RULES.slipDepth);
      state.topsoil[i] -= slip;
      state.deposit[below] += slip;
    }
  }
  return evaporation;
}
