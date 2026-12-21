import { type Blueprint, density, regionAt, regions, regionWeight, treeKind } from "./blueprint";
import { COLUMNS, cellAt, inside, ROWS, type Terrain } from "./terrain";
import { TrailBook } from "./trail-book";

// Simulation, saved coordinates and monster districts share 128 × 128 chunks.
export const CHUNK = 128;
export const MAX_CHUNKS = 25;
export interface Place {
  x: number;
  z: number;
}
export interface Land {
  height: number;
  biome: number;
  tree: number;
  road: number;
  water: number;
  ruin: boolean;
  dwelling?: number;
  keep?: boolean;
  fortress?: boolean;
  village?: string;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (v: number) => v * v * (3 - 2 * v);
const saturate = (v: number) => Math.max(0, Math.min(1, v));

// Fold both halves of signed coordinates into the seed. The landscape does not
// repeat at the 32-bit truncation boundary of JavaScript bitwise operations.
export function scatter(x: number, z: number, seed: number) {
  let h = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77);
  h ^= Math.imul(Math.floor(x / 4294967296), 0xc2b2ae3d) ^ Math.imul(Math.floor(z / 4294967296), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ruinCandidate = (x: number, z: number, seed: number) => scatter(x, z, seed + 12) < 0.00082;

function noise(x: number, z: number, scale: number, seed: number) {
  const a = Math.floor(x / scale),
    b = Math.floor(z / scale);
  const u = ease(x / scale - a),
    v = ease(z / scale - b);
  return mix(
    mix(scatter(a, b, seed), scatter(a + 1, b, seed), u),
    mix(scatter(a, b + 1, seed), scatter(a + 1, b + 1, seed), u),
    v
  );
}

// Continuous fields span chunk edges. A broad continental shelf carries a
// warped ridge network, alluvial valleys and smaller weathered outcrops.
function wildCell(x: number, z: number, seed: number, plan?: Blueprint): Land {
  const nx = x + 38 * noise(x, z, 83, seed + 1);
  const nz = z + 38 * noise(x, z, 96, seed + 2);
  const continent = noise(nx, nz, 184, seed + 3);
  const moisture = noise(nx, nz, 87, seed + 4);
  const cold = noise(nx, nz, 137, seed + 5);
  const fold = 1 - Math.abs(noise(nx, nz, 56, seed + 6) * 2 - 1);
  const fine = noise(nx, nz, 13, seed + 7) - 0.5;
  const rock = noise(x, z, 4, seed + 8) - 0.5;
  const hills = ease(saturate((continent - 0.29) * 2.2));
  const stream = Math.abs(noise(nx, nz, 74, seed + 9) - 0.5);
  const river = ease(saturate(stream * (plan ? 42 - plan.rain * 0.133 : 24)));
  const ridge = hills * (fold ** 3 * 19 + 3 * fine + rock);
  let height =
    mix(-0.48, (continent - 0.27) * 15 + ridge + 1.5 * fine + rock * 0.42, 0.38 + 0.62 * river) - (1 - river) * 2.6;
  if (plan) {
    const t = regionWeight(plan, x, z);
    const landShift = (plan.land - 0.55) * 5 * river;
    const peaks = (plan.relief - 0.5) * ridge * 0.64;
    const shape = (r: keyof typeof regions) => {
      const dunes = r === "dunes" ? 1.3 * Math.sin(nx * 0.55 + nz * 0.18 + fine) + 1 : 0;
      const coast = r === "lagoon" ? -1.6 + fine * 2 + 1.9 * (moisture - 0.5) : 0;
      return (height + peaks) * regions[r].relief + (dunes + coast) * river + landShift;
    };
    height = mix(shape(plan.secondary), shape(plan.primary), t);
    const r = t >= 0.5 ? plan.primary : plan.secondary;
    const water = height < 0 ? 1 : 0;
    const ruin = height > 1 && height < 10 && stream > 0.08 && ruinCandidate(x, z, seed);
    const trees = noise(x, z, 17, seed + 10) * density(plan, r) * 0.24;
    const tree = !ruin && height > 0.14 && height < 14 && scatter(x, z, seed + 11) < trees ? treeKind(r) : 0;
    return { height, biome: water ? 0 : regions[r].biome, water, tree, road: 0, ruin };
  }
  const water = height < 0 ? 1 : 0;
  const biome = water
    ? 0
    : height > 16 || cold > 0.84
      ? 11
      : height > 11
        ? 10
        : moisture < 0.19
          ? 1
          : moisture < 0.33
            ? 3
            : cold > 0.59
              ? 9
              : moisture > 0.56
                ? 6
                : 4;
  const cover = noise(x, z, 17, seed + 10);
  const wooded = biome === 6 || biome === 9;
  const tree =
    height > 0.45 &&
    height < 12 &&
    biome !== 1 &&
    biome !== 11 &&
    scatter(x, z, seed + 11) < (wooded ? 0.125 : 0.038) * cover ** 1.6
      ? biome === 9 || cold > 0.46
        ? 2
        : biome === 3
          ? 3
          : 1
      : 0;
  const ruin = height > 1 && height < 10 && stream > 0.08 && ruinCandidate(x, z, seed);
  return { height, biome, water, tree: ruin ? 0 : tree, road: 0, ruin };
}

const firstNames = [
  "Dun",
  "Cinder",
  "Wyrm",
  "Thorn",
  "Grey",
  "Mist",
  "Oak",
  "Rime",
  "West",
  "Briar",
  "Black",
  "Hollow"
];
const lastNames = ["mere", "wick", "wood", "stead", "ford", "watch", "gate", "fall", "holm", "bridge", "well", "vale"];

const span = 80;
function crossroads(a: number, b: number, seed: number) {
  return {
    x: a * span + 16 + Math.floor(48 * scatter(a, b, seed + 19)),
    z: b * span + 16 + Math.floor(48 * scatter(a, b, seed + 20))
  };
}

export function plot(n: number, detached = true) {
  return { width: detached ? 1.52 + n * 0.24 : 0.94, depth: detached ? 1.26 + n * 0.18 : 0.93 };
}

// Place a small crossroads in suitable terrain. The centre and footprints are
// a function of the larger district, so houses can span multiple render chunks.
export function wilderness(x: number, z: number, seed: number, plan?: Blueprint): Land {
  const land = wildCell(x, z, seed, plan);
  const a = Math.floor(x / span),
    b = Math.floor(z / span);
  const { x: cx, z: cz } = crossroads(a, b, seed);
  const dx = x - cx,
    dz = z - cz,
    r = Math.max(Math.abs(dx), Math.abs(dz));
  if (r > 13 || inside(cx, cz) || Math.hypot(Math.max(0, -cx, cx - COLUMNS + 1), Math.max(0, -cz, cz - ROWS + 1)) < 36)
    return land;
  const center = wildCell(cx, cz, seed, plan);
  if (center.height < 1.2 || center.height > 9 || center.biome === 11) return land;
  const fortified = scatter(a, b, seed + 41) < 0.32;
  const margin = fortified ? Math.max((Math.abs(dx) - 7) / 6, (dz - 7) / 6, (-dz - 10) / 4) : (r - 7) / 6;
  land.height = mix(center.height, land.height, ease(saturate(margin)));
  land.water = Number(land.height < 0);
  if (land.water || !land.biome) land.biome = land.water ? 0 : center.biome;
  if (r > 9 && !(fortified && Math.abs(dx) <= 6 && dz >= -11 && dz <= -6)) return land;
  land.village =
    firstNames[Math.floor(scatter(a, b, seed + 37) * firstNames.length)] +
    lastNames[Math.floor(scatter(a, b, seed + 38) * lastNames.length)];
  land.ruin = false;
  if (r <= 7 || dx === 0 || dz === 0) land.tree = 0;
  if (fortified && dz <= -5 && dz >= -10 && Math.abs(dx) <= 4) {
    land.keep = dz === -5 && dx === 0;
    land.fortress = true;
    land.tree = 0;
    return land;
  }
  if (!land.water && (dx === 0 || dz === 0)) land.road = 1;
  if (
    !land.water &&
    r <= 6 &&
    ((Math.abs(dx) === 2 && dz % 3 === 0 && dz !== 0) || (Math.abs(dz) === 2 && Math.abs(dx) === 5))
  ) {
    if (scatter(x, z, seed + 29) > 0.19 || r === 3)
      land.dwelling = Math.abs(dx) === 2 ? (-Math.sign(dx) * Math.PI) / 2 : dz > 0 ? Math.PI : 0;
  }
  return land;
}

export const chunkOf = (v: number) => Math.floor(v / CHUNK);
export const chunkKey = (x: number, z: number) => `${x}/${z}`;

export class Frontier {
  private readonly chunks = new Map<string, Land[]>();
  constructor(
    readonly terrain: Terrain,
    readonly trees: Uint8Array
  ) {}
  get cachedChunks() {
    return this.chunks.size;
  }

  private native(x: number, z: number): Land {
    const { terrain: t } = this;
    const i = cellAt(x, z);
    const ocean = t.water[i] === 1;
    return {
      height: ocean
        ? -0.46
        : Math.max(0.055, (t.ground[i] - 20) * 0.235) - (t.water[i] === 2 && !t.roads[i] ? 0.12 : 0),
      water: t.water[i],
      road: t.roads[i],
      biome: t.biomes[i],
      tree: this.trees[i],
      ruin: false
    };
  }

  // Distant, low-resolution samples bypass the near-field cache.
  generate(x: number, z: number) {
    if (inside(x, z)) return this.native(x, z);
    const land = wilderness(x, z, this.terrain.seed, this.terrain.blueprint);
    // Join all four shores, including corners, to the existing campaign terrain.
    const cx = Math.max(0, Math.min(COLUMNS - 1, x)),
      cz = Math.max(0, Math.min(ROWS - 1, z));
    const delta = Math.hypot(x - cx, z - cz);
    if (delta < 22) {
      const edge = this.native(cx, cz);
      land.height = mix(edge.height, land.height, ease(delta / 22));
      land.water = Number(land.height < 0);
      if (land.water) {
        land.biome = 0;
        land.tree = 0;
        land.ruin = false;
      } else if (!land.biome)
        land.biome = this.terrain.blueprint ? regions[regionAt(this.terrain.blueprint, x, z)].biome : 4;
    }
    return land;
  }

  // Lazy generation also keeps overhead exploration and collision checks cheap.
  at(x: number, z: number) {
    x = Math.floor(x);
    z = Math.floor(z);
    const a = chunkOf(x),
      b = chunkOf(z),
      key = chunkKey(a, b);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Array<Land>(CHUNK * CHUNK);
      this.chunks.set(key, chunk);
      if (this.chunks.size > MAX_CHUNKS) this.chunks.delete(this.chunks.keys().next().value!);
    }
    const slot = (z - b * CHUNK) * CHUNK + x - a * CHUNK;
    chunk[slot] ??= this.generate(x, z);
    return chunk[slot];
  }

  // Same diagonal as the rendered mesh, with vertices at tile centres.
  height(x: number, z: number) {
    const a = Math.floor(x - 0.5),
      b = Math.floor(z - 0.5);
    const u = x - a - 0.5,
      v = z - b - 0.5;
    const h10 = this.at(a + 1, b).height,
      h01 = this.at(a, b + 1).height;
    return u + v <= 1
      ? this.at(a, b).height * (1 - u - v) + h10 * u + h01 * v
      : this.at(a + 1, b + 1).height * (u + v - 1) + h10 * (1 - v) + h01 * (1 - u);
  }

  // Check plots rather than single cells. The wider eaves project into the
  // street but the collidable footprint ends at the walls.
  houseAt(x: number, z: number) {
    if (inside(x, z)) return !!this.terrain.buildings[cellAt(x, z)];
    const a = Math.floor(x),
      b = Math.floor(z);
    for (let i = a - 1; i <= a + 1; i++)
      for (let j = b - 1; j <= b + 1; j++) {
        const angle = this.at(i, j).dwelling;
        if (angle === undefined) continue;
        const { width, depth } = plot(scatter(i, j, this.terrain.seed));
        const turned = Math.abs(Math.sin(angle)) > 0.5;
        if (
          Math.abs(x - i - 0.5) < (turned ? depth : width) / 2 + 0.056 &&
          Math.abs(z - j - 0.5) < (turned ? width : depth) / 2 + 0.056
        )
          return true;
      }
    return false;
  }
  canEnter(x: number, z: number) {
    const land = this.at(x, z);
    if (land.fortress || (land.tree && Math.hypot(x - Math.floor(x) - 0.5, z - Math.floor(z) - 0.5) < 0.14))
      return false;
    return !(land.village || inside(x, z)) || !this.houseAt(x, z);
  }
  private marker?: { key: string; village: ReturnType<Frontier["nearestVillage"]> };
  signpost(x: number, z: number) {
    if (inside(x, z)) return;
    const key = chunkKey(Math.floor(x / 6), Math.floor(z / 6));
    if (this.marker?.key !== key) this.marker = { key, village: this.nearestVillage({ x, z }) };
    return this.marker.village;
  }
  villageAt(x: number, z: number) {
    const { x: cx, z: cz } = crossroads(Math.floor(x / span), Math.floor(z / span), this.terrain.seed);
    const name = this.at(cx, cz).village;
    if (name) return { x: cx + 0.5, z: cz + 0.5, name, keep: !!this.at(cx, cz - 5).keep };
  }
  // Island chains may separate arches by several chunks. Only generate potential
  // arch tiles, keeping distant samples out of the player's collision cache.
  nearestRuin(from: Place, seen: readonly Place[]) {
    const a = Math.floor(from.x),
      b = Math.floor(from.z);
    let best: Place | undefined;
    let range = CHUNK * (this.terrain.blueprint ? 5 : 2);
    const check = (x: number, z: number) => {
      if (inside(x, z) || !ruinCandidate(x, z, this.terrain.seed)) return;
      const distance = Math.hypot(x + 0.5 - from.x, z + 0.5 - from.z);
      if (distance >= range || seen.some(p => p.x === x + 0.5 && p.z === z + 0.5)) return;
      if (!this.generate(x, z).ruin) return;
      range = distance;
      best = { x: x + 0.5, z: z + 0.5 };
    };
    check(a, b);
    for (let r = 1; r - 0.5 < range; r++) {
      if (inside(a - r, b - r) && inside(a + r, b + r)) continue;
      for (let i = -r; i < r; i++) {
        check(a + i, b - r);
        check(a + r, b + i);
        check(a - i, b + r);
        check(a - r, b - i);
      }
    }
    return best;
  }
  nearestVillage(from: Place, fortified = false) {
    const a = Math.floor(from.x / span),
      b = Math.floor(from.z / span);
    let best: { x: number; z: number; name: string; keep: boolean; distance: number } | undefined;
    const radius = fortified ? 14 : 2;
    for (let i = -radius; i <= radius; i++)
      for (let j = -radius; j <= radius; j++) {
        const { x, z } = crossroads(a + i, b + j, this.terrain.seed);
        if (inside(x, z)) continue;
        const distance = Math.hypot(x + 0.5 - from.x, z + 0.5 - from.z);
        if (best && distance >= best.distance) continue;
        const name = this.generate(x, z).village;
        if (!name) continue;
        const keep = !!this.generate(x, z - 5).keep;
        if (fortified && !keep) continue;
        best = { x: x + 0.5, z: z + 0.5, name, keep, distance };
      }
    return best;
  }
  keepApproach(): Place {
    const flat = this.landing();
    const village = this.nearestVillage(flat, true);
    return village ? { x: village.x, z: village.z + 5.2 } : flat;
  }
  // Prefer a dry bank, a clearing between trees or an open ridge. This is a
  // search of the real seed, so a trail back to either spot leads to the same scene.
  viewpoint(kind: "shore" | "grove" | "pass"): Place {
    const start = this.landing();
    let best = start,
      score = -Infinity;
    for (let k = 0; k < 2200; k++) {
      const x = Math.floor(start.x) + Math.floor(scatter(k, 27, this.terrain.seed) * 630) - 315;
      const z = -60 - Math.floor(scatter(k, 33, this.terrain.seed) * 430);
      const cell = this.generate(x, z);
      if (cell.water || cell.village || cell.tree || cell.ruin || cell.height < 0.09) continue;
      if (kind === "pass") {
        const h = cell.height;
        if (h < 9 || h > 18.5 || scatter(x, z, this.terrain.seed + 22) < 0.08) continue;
        const delta = (dx: number, dz: number) => this.generate(x + dx, z + dz).height - h;
        const back = Math.max(delta(0, 1), delta(0, 2));
        const footing = Math.max(
          Math.abs(delta(-1, 0)),
          Math.abs(delta(1, 0)),
          Math.abs(delta(0, 1)),
          Math.abs(delta(0, -1))
        );
        if (back > 0.44 || footing > 0.94) continue;
        // Reward a central valley and a clear horizon, flanked by distant
        // summits. Close walls and steep footing are poor arrival points.
        let scoreOpen = 0,
          highest = 0;
        for (const dx of [-3, 0, 3]) {
          for (const dz of [-4, -8, -13, -19, -26]) {
            const rise = delta(dx, dz);
            highest = Math.max(highest, rise / -dz);
            scoreOpen += Math.max(-6, Math.min(6, -rise));
          }
        }
        const peaks = [-1, 1].map(side => Math.max(...[8, 12, 17, 24].map(i => delta(side * i, -i * 2))));
        const merit = scoreOpen * 0.31 - 52 * highest + peaks[0] + peaks[1] + h - footing * 6;
        if (merit > score) {
          score = merit;
          best = { x: x + 0.5, z: z + 0.5 };
        }
        continue;
      }
      if (cell.biome === 11) continue;
      if (kind === "shore") {
        if (cell.height > 1.24 || !this.generate(x, z - 3).water || this.generate(x, z + 2).height > cell.height + 0.58)
          continue;
        let merit = 0;
        for (const dx of [-3, 0, 3]) {
          for (const d of [3, 5, 8, 11]) if (this.generate(x + dx, z - d).water) merit++;
          for (const d of [13, 17, 21]) if (!this.generate(x + dx, z - d).water) merit += 1.6;
          if (this.generate(x + dx, z - 1).tree) merit += dx === 0 ? -8 : 1;
        }
        if (merit > score) {
          score = merit;
          best = { x: x + 0.5, z: z + 0.5 };
        }
      } else {
        if (![6, 9].includes(cell.biome) || cell.height > 9 || this.generate(x, z + 2).height > cell.height + 0.4)
          continue;
        if (Math.abs(this.generate(x, z - 6).height - cell.height) > 1.3) continue;
        let merit = 0;
        for (let dx = -5; dx <= 5; dx++)
          for (let dz = -9; dz <= 0; dz++) {
            const land = this.generate(x + dx, z + dz);
            if (land.tree) merit += dx === 0 && dz > -4 ? -6 : dz > -5 ? 1.6 : 1;
            if (land.water || land.ruin || land.village) merit -= 0.5;
          }
        if (merit > score) {
          score = merit;
          best = { x: x + 0.5, z: z + 0.5 };
        }
      }
    }
    return best;
  }
  landing(): Place {
    const seed = this.terrain.seed;
    const start = Math.floor(scatter(seed, 90, 42) * 900) - 450;
    let fallback: Place | undefined;
    for (let j = 0; j < 160; j++) {
      const x = start + Math.floor(scatter(j, 15, seed) * 180),
        z = -72 - Math.floor(scatter(j, 37, seed) * 170);
      const land = this.at(x, z);
      if (this.terrain.blueprint) {
        if (!land.water && !land.tree && !land.village && !land.ruin && this.canEnter(x + 0.5, z + 0.5))
          fallback ??= { x: x + 0.5, z: z + 0.5 };
        if ([1, 2, 3, 4, 5].some(i => this.at(x, z - i).tree)) continue;
      }
      if (
        land.biome !== 11 &&
        (this.terrain.blueprint || land.biome !== 1) &&
        land.height > 1 &&
        land.height < 9 &&
        !land.tree &&
        !land.ruin &&
        !land.village &&
        land.dwelling === undefined &&
        this.at(x, z - 8).height < land.height &&
        this.at(x, z + 4).height < land.height + 1 &&
        this.at(x, z - 30).height > 0
      )
        return { x: x + 0.5, z: z + 0.5 };
    }
    // A small search window can fall entirely offshore. Probe progressively
    // wider rings without keeping every sampled chunk resident.
    if (this.terrain.blueprint && !fallback) {
      for (let radius = 96; radius <= 1536; radius += 48) {
        for (let i = 0; i < 48; i++) {
          const angle = (i * Math.PI) / 24;
          const x = start + 90 + Math.round(radius * Math.cos(angle));
          const z = -72 - Math.abs(Math.round(radius * Math.sin(angle)));
          const land = this.generate(x, z);
          if (
            land.height > 0.3 &&
            !land.water &&
            !land.tree &&
            !land.ruin &&
            !land.village &&
            this.canEnter(x + 0.5, z + 0.5)
          )
            return { x: x + 0.5, z: z + 0.5 };
        }
      }
    }
    return fallback ?? { x: start + 0.5, z: -96.5 };
  }
}

export class Expedition {
  readonly book: TrailBook;
  departures = 0;
  location?: Place;
  private last?: Place;
  private key = "";
  get storageKey() {
    return this.key || `waylore-frontier-v1-${this.field.terrain.seed}`;
  }
  private saved = "";
  constructor(readonly field: Frontier) {
    this.book = new TrailBook(field);
  }
  load(saveKey: string) {
    this.location = this.last = undefined;
    this.saved = "";
    this.book.load(saveKey);
    this.key = `waylore-frontier-v1-${saveKey}`;
    try {
      const entry = JSON.parse(localStorage.getItem(this.key) ?? "null");
      if (!entry || ![entry.x, entry.z].every(n => Number.isFinite(n) && Math.abs(n) < 2 ** 48)) return;
      this.last = { x: entry.x, z: entry.z };
      if (entry.active === true) {
        this.location = this.last;
        this.book.visit(this.location, true);
      }
    } catch {
      /* Storage may be unavailable. */
    }
  }
  start(origin?: Place) {
    this.departures++;
    this.location = origin ? { x: origin.x, z: origin.z } : (this.last ?? this.field.landing());
    this.book.visit(this.location, true);
    this.save(true);
  }
  home() {
    this.departures++;
    this.last = this.location ?? this.last;
    this.location = undefined;
    this.save(true);
  }
  save(force = false) {
    const p = this.location ?? this.last;
    if (!p || !this.key) return;
    const cell = chunkKey(Math.floor(p.x), Math.floor(p.z));
    if (!force && cell === this.saved) return;
    this.saved = cell;
    try {
      localStorage.setItem(this.key, JSON.stringify({ ...p, active: Boolean(this.location) }));
    } catch {
      /* optional */
    }
  }
  move(dx: number, dz: number) {
    const p = this.location;
    if (!p) return;
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.14);
    for (let j = 0; j < steps; j++) {
      if (dx && this.field.canEnter(p.x + dx / steps, p.z)) p.x += dx / steps;
      if (dz && this.field.canEnter(p.x, p.z + dz / steps)) p.z += dz / steps;
    }
    this.book.visit(p);
    this.save();
  }
}
