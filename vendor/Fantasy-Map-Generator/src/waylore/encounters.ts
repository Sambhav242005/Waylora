import { FrontierHunt, habitat, NATIVE, SPECIES, type Species, wildBeast } from "./bestiary";
import type { Expedition, Frontier } from "./frontier";
import { type FusionBurst, fusionFor, fusionImpact } from "./fusion";
import type { Shrine } from "./sanctuaries";
import { COLUMNS, cellAt, inside, ROWS, type Terrain, variation } from "./terrain";

export const DISCIPLINES = ["Magic", "Aura", "Machines", "Alchemy", "Summoning"] as const;
export type Discipline = (typeof DISCIPLINES)[number];
export type CombatAction = "attack" | "slam" | "fusion" | "dodge";
export interface Impact {
  kind: "slash" | "bolt" | "slam" | "fusion" | "dodge" | "hurt";
  age: number;
}

interface Power {
  color: string;
  effect: string;
  beats: Discipline;
  range: number;
}

export const POWER_INFO: Record<Discipline, Power> = {
  Magic: { color: "#9de8ff", effect: "Long-range bolt with extra damage", beats: "Machines", range: 9 },
  Aura: { color: "#ffd776", effect: "Each hit briefly halves incoming damage", beats: "Summoning", range: 4 },
  Machines: { color: "#ff9662", effect: "Shorter recovery between attacks", beats: "Aura", range: 7 },
  Alchemy: { color: "#b5ed72", effect: "Drain health from the target", beats: "Magic", range: 6 },
  Summoning: { color: "#d5a1ff", effect: "A spirit follows up your strike", beats: "Alchemy", range: 8 }
};

export const BLESSINGS: Record<Discipline, string> = {
  Magic: "+1 tile of cast range",
  Aura: "20% less damage from creatures",
  Machines: "25% shorter dodge cooldown",
  Alchemy: "+3 extra HP per kill",
  Summoning: "+8 ground slam damage"
};

interface Point {
  x: number;
  z: number;
}
interface Options {
  dominant?: Discipline;
  threat?: "low" | "normal" | "high";
  shrines?: readonly Shrine[];
}
type Ground = Pick<Terrain, "seed" | "biomes" | "water" | "buildings" | "roads" | "fields" | "ground">;
type Blocked = (tile: number) => boolean;

export interface Monster extends Point {
  id: number;
  guardian?: Discipline;
  species?: Species;
  den?: Point;
  name: string;
  hp: number;
  maxHp: number;
  powers: Discipline[];
  head: "horns" | "mask" | "antlers";
  mouth: "fangs" | "beak" | "maw";
  hands: "claws" | "gauntlets" | "talons";
  body: "hide" | "shell" | "mist";
  mode: "patrol" | "chase" | "strike" | "stunned";
  windup: number;
  swing: number;
  hit: number;
  recovery: number;
  ward: number;
}

interface Action extends Point {
  time: number;
  duration: number;
  powers: Discipline[];
}

interface Cast extends Action {
  kind: "slash" | "bolt";
  hit: boolean;
  toX: number;
  toZ: number;
}

export interface Wave extends Action {
  radius: number;
  echo: boolean;
  charged?: boolean;
}

export const CAST_SECONDS = 0.24;
export const MELEE_RANGE = 1.5;
export const SWING_SECONDS = 0.28;
export const HURT_SECONDS = 0.25;
export const DODGE_SECONDS = 0.36;
const INPUT_WINDOW = 0.15;
export const CLAIM_RANGE = 1.6;
const SLASH_SECONDS = 0.36;
const SLASH_COSINE = Math.cos((75 * Math.PI) / 180);
const WAVE_SECONDS = 0.72;
const ECHO_START = 0.78;
export const CONTACT = { slash: 0.42, bolt: 0.68 };

function crosses(action: Pick<Action, "time" | "duration">, fraction: number, dt: number) {
  const until = action.time - action.duration * (1 - fraction);
  return until > 1e-8 && until <= dt + 1e-8;
}

export function waveRadius(wave: Wave): number {
  const progress = 1 - wave.time / wave.duration;
  const fraction = wave.echo ? (progress - ECHO_START) / (1 - ECHO_START) : (progress - 0.25) / 0.38;
  return wave.radius * Math.min(1, Math.max(0, fraction));
}

export const windupSeconds = (m: Monster) => (m.guardian ? 0.95 : m.mouth === "beak" ? 0.52 : 0.78);
export const strikeReach = (m: Monster) =>
  m.powers.includes("Magic") ? 4.5 : m.guardian ? 1.46 : m.mouth === "maw" ? 1.18 : 1.03;
const center = (i: number) => ({ x: (i % COLUMNS) + 0.5, z: Math.floor(i / COLUMNS) + 0.5 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const countdown = (value: number, dt: number) => (value <= dt + 1e-8 ? 0 : value - dt);
const validPowers = (value: unknown): value is Discipline[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= 2 &&
  new Set(value).size === value.length &&
  value.every(power => DISCIPLINES.includes(power));

export function affinity(attack: readonly Discipline[], defense: readonly Discipline[]): number {
  const wins = attack.some(power => defense.includes(POWER_INFO[power].beats));
  const loses = defense.some(power => attack.includes(POWER_INFO[power].beats));
  return 1 + (Number(wins) - Number(loses)) * 0.35;
}

type Form = Pick<Monster, "name" | "head" | "mouth" | "hands" | "body" | "maxHp">;
const WARDENS: Record<Discipline, Form & { secondary: Discipline }> = {
  Magic: {
    name: "Hoarfrost Warden",
    secondary: "Summoning",
    maxHp: 116,
    head: "antlers",
    mouth: "beak",
    hands: "talons",
    body: "mist"
  },
  Aura: {
    name: "Daybreak Warden",
    secondary: "Alchemy",
    maxHp: 128,
    head: "horns",
    mouth: "maw",
    hands: "gauntlets",
    body: "hide"
  },
  Machines: {
    name: "Kiln Warden",
    secondary: "Magic",
    maxHp: 136,
    head: "mask",
    mouth: "fangs",
    hands: "gauntlets",
    body: "shell"
  },
  Alchemy: {
    name: "Briar Warden",
    secondary: "Machines",
    maxHp: 124,
    head: "mask",
    mouth: "maw",
    hands: "claws",
    body: "hide"
  },
  Summoning: {
    name: "Veil Warden",
    secondary: "Aura",
    maxHp: 120,
    head: "horns",
    mouth: "fangs",
    hands: "claws",
    body: "mist"
  }
};

function monster(id: number, powers: Discipline[], form: Form): Monster {
  return {
    ...center(id),
    ...form,
    id,
    powers,
    hp: form.maxHp,
    mode: "patrol",
    windup: 0,
    swing: 0,
    hit: 0,
    recovery: 0,
    ward: 0
  };
}

function creature(land: Ground, id: number, options: Options, den?: number): Monster {
  const roll = (salt: number) => variation(id, salt, land.seed);
  const biome = land.biomes[id];
  const native = habitat(biome);
  const primary = options.dominant && (den === 0 || roll(1) < 0.6) ? options.dominant : native;
  const powers: Discipline[] = [primary];
  if (den === 1 || (den === undefined && roll(2) < 0.55)) {
    const alternatives = DISCIPLINES.filter(power => power !== primary);
    powers.push(alternatives[Math.floor(roll(3) * alternatives.length)]);
  }
  const species =
    den === 0
      ? NATIVE[primary]
      : den === 1
        ? "wing"
        : roll(4) < 0.42
          ? NATIVE[native]
          : SPECIES[Math.floor(roll(5) * SPECIES.length)];
  return wildBeast(id, center(id), powers, species);
}

function accessible(land: Ground, from: number, to: number): boolean {
  return (
    !land.buildings[to] &&
    (!land.water[to] || (land.water[to] === 2 && land.roads[to] !== 0)) &&
    Math.abs(land.ground[to] - land.ground[from]) <= 6
  );
}

function clear(land: Ground, from: Point, to: Point, blocked?: Blocked, field?: Frontier): boolean {
  if (!field && (!inside(from.x, from.z) || !inside(to.x, to.z))) return false;
  // Walk cell boundaries so short strikes and glancing hits cannot skip walls.
  let x = Math.floor(from.x),
    z = Math.floor(from.z);
  const endX = Math.floor(to.x),
    endZ = Math.floor(to.z);
  const dx = to.x - from.x,
    dz = to.z - from.z;
  const stepX = Math.sign(dx),
    stepZ = Math.sign(dz);
  const solid = (cx: number, cz: number) => {
    if (inside(cx, cz)) {
      const i = cellAt(cx, cz);
      return land.buildings[i] || blocked?.(i);
    }
    const cell = field?.at(cx, cz);
    return !cell || cell.fortress || cell.dwelling !== undefined;
  };
  while (true) {
    if (solid(x, z)) return false;
    if (x === endX && z === endZ) return true;
    const nextX = x === endX ? Infinity : (x + Number(dx > 0) - from.x) / dx;
    const nextZ = z === endZ ? Infinity : (z + Number(dz > 0) - from.z) / dz;
    if (nextX === nextZ && solid(x + stepX, z) && solid(x, z + stepZ)) return false;
    if (nextX <= nextZ) x += stepX;
    if (nextZ <= nextX) z += stepZ;
  }
}

function dens(land: Ground, spawn: Point, options: Options) {
  const sites: { id: number; opening?: number }[] = [];
  const wild = (i: number) => !land.water[i] && !land.buildings[i] && !land.roads[i] && !land.fields[i];
  // Preserve the original den scoring because save files identify monsters by their den tile.
  const coverPenalty = (point: Point) => {
    const steps = Math.ceil(distance(spawn, point) * 3);
    for (let s = 1; s < steps; s++) {
      const tile = cellAt(spawn.x + ((point.x - spawn.x) * s) / steps, spawn.z + ((point.z - spawn.z) * s) / steps);
      if (land.buildings[tile]) return 5;
    }
    return 0;
  };
  // Find two reachable dens in the opening vista, even on a narrow or broken coast.
  const visited = new Set([cellAt(spawn.x, spawn.z)]);
  for (const i of visited) {
    const { x, z } = center(i);
    if (distance({ x, z }, spawn) > 11) continue;
    for (const [a, b] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1]
    ]) {
      const n = cellAt(a, b);
      if (inside(a, b) && accessible(land, i, n)) visited.add(n);
    }
  }
  for (const offset of [-3, 4]) {
    const ideal = { x: spawn.x + offset, z: spawn.z - (offset === -3 ? 6 : 7) };
    let best = -1,
      score = Infinity;
    for (const i of visited) {
      const point = center(i);
      if (!wild(i) || distance(point, spawn) < 5 || sites.some(site => distance(center(site.id), point) < 5)) continue;
      const cost = distance(point, ideal) + coverPenalty(point);
      if (cost < score) {
        best = i;
        score = cost;
      }
    }
    if (best >= 0) sites.push({ id: best, opening: sites.length });
  }
  const spacing = { low: 32, normal: 24, high: 17 }[options.threat ?? "normal"];
  for (let z = 0; z < ROWS; z += spacing) {
    for (let x = 0; x < COLUMNS; x += spacing) {
      for (let k = 0; k < 8; k++) {
        const a = x + 3 + Math.floor(variation(x, z, land.seed + 2 * k) * (spacing - 6));
        const b = z + 3 + Math.floor(variation(x, z, land.seed + 2 * k + 1) * (spacing - 6));
        const id = cellAt(a, b);
        if (!inside(a, b) || !wild(id) || distance(center(id), spawn) < 14) continue;
        sites.push({ id });
        break;
      }
    }
  }
  return sites;
}

// Thin the old roster without moving the retained dens or shrine sites.
function inhabited(land: Ground, site: { id: number; opening?: number }) {
  return site.opening !== undefined || variation(site.id, 62, land.seed) < 0.46;
}
export function denTiles(land: Ground, spawn: Point, options: Options, reserveVacant = false): Set<number> {
  return new Set(
    dens(land, spawn, options)
      .filter(site => reserveVacant || inhabited(land, site))
      .map(site => site.id)
  );
}

export class Encounters {
  private readonly campaign: Monster[];
  private hunt?: FrontierHunt;
  private wild = false;
  private departure = 0;
  get monsters() {
    return this.wild && this.hunt ? this.hunt.monsters : this.campaign;
  }
  private get field() {
    return this.wild ? this.hunt?.trip.field : undefined;
  }
  travel(trip: Expedition) {
    const p = trip.location;
    const wild = !!p && !inside(p.x, p.z);
    if (this.wild !== wild || this.departure !== trip.departures) {
      this.departure = trip.departures;
      this.cancelInput();
      this.cast = this.wave = this.burst = this.echo = this.familiar = undefined;
      this.impact = undefined;
      this.message = "";
      this.reactions.clear();
      this.waveHits.clear();
      this.dodgeTime = 0;
      this.wild = wild;
    }
    if (wild && p) {
      this.hunt ??= new FrontierHunt(trip);
      this.hunt.update(p);
    }
  }
  readonly shrines: readonly Shrine[];
  readonly blessings: Discipline[] = [];
  hp = 100;
  powers: Discipline[] = ["Magic", "Aura"];
  charge = 100;
  burst?: FusionBurst;
  shards = 0;
  revision = 0;
  message = "";
  cooldown = 0;
  private castDuration = 1;
  slamCooldown = 0;
  private slamDuration = 1;
  dodgeTime = 0;
  dodgeHeading = 0;
  dodgeCooldown = 0;
  private dodgeDuration = 1;
  private readonly waveHits = new Set<Monster>();
  private readonly reactions = new Map<Monster, number>();
  ward = 0;
  grace = 0;
  hurtTime = 0;
  impact?: Impact;
  cast?: Cast;
  wave?: Wave;
  familiar?: Point;
  private echo?: Monster;
  private time = 0;
  private readonly key: string;
  private pending?: { action: CombatAction; heading: number };

  constructor(
    private readonly land: Ground,
    private readonly spawn: Point,
    options: Options = {},
    saved?: unknown
  ) {
    const sites = dens(land, spawn, options);
    this.campaign = sites
      .filter(site => inhabited(land, site))
      .map(site => creature(land, site.id, options, site.opening));
    this.shrines = options.shrines ?? [];
    for (const { power, guardian } of this.shrines) {
      const { secondary, ...form } = WARDENS[power];
      const warden = monster(guardian, [power, secondary], form);
      warden.guardian = power;
      warden.species = NATIVE[power];
      this.monsters.push(warden);
    }
    this.key = [2, land.seed, cellAt(spawn.x, spawn.z), options.dominant, options.threat].join("/");
    if (saved && typeof saved === "object") {
      const save = saved as ReturnType<Encounters["snapshot"]>;
      // The previous version keyed wounds by den. Keep progression and remove
      // only retired dens on import, clamping survivors to their new health.
      if (save.key === `1${this.key.slice(1)}` && Array.isArray(save.wounds)) {
        const legacy = new Set(sites.map(site => site.id));
        const byId = new Map(this.campaign.map(m => [m.id, m]));
        if (
          !save.wounds.every(
            pair =>
              Array.isArray(pair) &&
              Number.isInteger(pair[1]) &&
              pair[1] >= 0 &&
              (legacy.has(pair[0]) ? pair[1] <= 82 : pair[1] <= (byId.get(pair[0])?.maxHp ?? -1))
          )
        )
          return;
        this.restore({
          ...save,
          key: this.key,
          wounds: save.wounds.filter(([id]) => byId.has(id)).map(([id, hp]) => [id, Math.min(hp, byId.get(id)!.maxHp)])
        });
      } else this.restore(save);
    }
  }

  snapshot() {
    return {
      key: this.key,
      hp: this.hp,
      charge: this.charge,
      powers: [...this.powers],
      blessings: [...this.blessings],
      shards: this.shards,
      wounds: this.campaign.filter(m => m.hp < m.maxHp).map(m => [m.id, m.hp])
    };
  }

  private restore(save: ReturnType<Encounters["snapshot"]>): void {
    const { blessings = [], charge = 100 } = save;
    if (
      save.key !== this.key ||
      !validPowers(save.powers) ||
      !Number.isInteger(save.hp) ||
      save.hp < 1 ||
      save.hp > 100 ||
      !Number.isInteger(charge) ||
      charge < 0 ||
      charge > 100 ||
      !Number.isSafeInteger(save.shards) ||
      save.shards < 0 ||
      !Array.isArray(blessings) ||
      blessings.length > this.shrines.length ||
      !blessings.every(power => DISCIPLINES.includes(power)) ||
      new Set(blessings).size !== blessings.length ||
      !Array.isArray(save.wounds) ||
      save.wounds.length > this.monsters.length
    )
      return;
    const byId = new Map(this.monsters.map(m => [m.id, m]));
    if (
      !save.wounds.every(
        pair =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          byId.has(pair[0]) &&
          Number.isInteger(pair[1]) &&
          pair[1] >= 0 &&
          pair[1] <= byId.get(pair[0])!.maxHp
      ) ||
      new Set(save.wounds.map(([id]) => id)).size !== save.wounds.length ||
      !blessings.every(power => save.wounds.some(([id, hp]) => hp === 0 && byId.get(id)?.guardian === power))
    )
      return;
    this.hp = save.hp;
    this.charge = charge;
    this.powers = [...save.powers];
    this.shards = save.shards;
    this.blessings.push(...blessings);
    for (const [id, hp] of save.wounds) byId.get(id)!.hp = hp;
  }

  claim(shrine: Shrine, player: Point, blocked?: Blocked): boolean {
    const { tile, power, guardian } = shrine;
    if (!this.shrines.some(s => s.tile === tile && s.power === power && s.guardian === guardian)) return false;
    if (this.blessings.includes(power)) return false;
    const altar = center(tile);
    if (distance(player, altar) > CLAIM_RANGE || !clear(this.land, player, altar, blocked, this.field)) {
      this.message = `Move closer to ${shrine.name}.`;
      return false;
    }
    const warden = this.monsters.find(m => m.id === guardian && m.guardian === power);
    if (!warden) return false;
    if (warden.hp) {
      this.message = `Defeat the ${warden.name} to claim this blessing.`;
      return false;
    }
    this.blessings.push(power);
    this.message = `${power} blessing · ${BLESSINGS[power]}`;
    this.revision++;
    return true;
  }

  get fusion() {
    return fusionFor(this.powers);
  }

  unleash(player: Point, blocked?: Blocked): boolean {
    const art = this.fusion;
    if (!art) {
      this.message = "Equip two powers to combine them.";
      return false;
    }
    if (this.delay("fusion")) {
      this.message = "Finish your current move first.";
      return false;
    }
    if (this.charge < 100) {
      this.message = `${art.name} · ${this.charge}% · Land hits or dodge strikes to recharge.`;
      return false;
    }
    const visible = (from: Point, to: Point) => clear(this.land, from, to, blocked, this.field);
    if (!visible(player, player)) {
      this.message = "Move to safe ground first.";
      return false;
    }
    const impact = fusionImpact(art, player, this.monsters, visible);
    if (!impact) {
      this.message = `${art.name} needs a visible foe within ${art.range} tiles.`;
      return false;
    }
    const { x, z } = player;
    const { strikes, ward, heal, refresh } = impact;
    const targets = strikes.length ? strikes.map(({ foe }) => ({ x: foe.x, z: foe.z })) : [{ x, z }];
    const duration = 0.8;
    this.burst = { art, x, z, targets, duration, time: duration };
    this.charge = 0;
    const beforeHP = this.hp;
    const beforeShards = this.shards;
    if (ward) this.ward = Math.max(ward, this.ward);
    if (heal) this.hp = Math.min(100, this.hp + heal);
    if (refresh) this.cooldown = this.slamCooldown = this.dodgeCooldown = 0;
    let total = 0;
    for (const { foe, damage, breakWard, stun } of strikes) {
      if (breakWard) foe.ward = 0;
      const health = foe.hp;
      this.hit(foe, damage, art.powers);
      total += health - foe.hp;
      if (stun) this.stun(foe, stun);
    }
    const loot = this.shards - beforeShards;
    const details = [art.name];
    if (total) details.push(`${total} damage`);
    if (this.hp > beforeHP) details.push(`+${this.hp - beforeHP} HP`);
    if (ward) details.push(`${ward}s ward`);
    if (loot) details.push(`+${loot} ${loot === 1 ? "shard" : "shards"}`);
    this.message = details.join(" · ");
    this.revision++;
    return true;
  }

  get buffered() {
    return this.pending?.action;
  }

  get aim() {
    const { cast, burst } = this;
    if (cast) return Math.atan2(cast.toX - cast.x, cast.toZ - cast.z);
    const target = burst?.targets[0];
    if (target && burst?.art.range) return Math.atan2(target.x - burst.x, target.z - burst.z);
    return undefined;
  }

  get threat() {
    let first: Monster | undefined;
    for (const m of this.monsters) {
      if (m.hp && m.windup && (!first || m.windup < first.windup)) first = m;
    }
    return first;
  }

  defense(foe: Monster) {
    const remaining = foe.windup;
    if (this.dodgeTime + 1e-8 >= remaining || this.grace > remaining) return "covered";
    if (remaining > DODGE_SECONDS + 1e-8) return "windup";
    const wait = this.delay("dodge");
    if (wait >= remaining - 1e-8) return "move";
    if (wait > INPUT_WINDOW + 1e-8) return "windup";
    return this.buffered === "dodge" ? "queued" : "dodge";
  }

  cancelInput() {
    this.pending = undefined;
  }

  private delay(action: CombatAction) {
    const recovery =
      action === "attack"
        ? this.cooldown
        : action === "slam"
          ? this.slamCooldown
          : action === "dodge"
            ? this.dodgeCooldown
            : 0;
    return Math.max(recovery, this.cast?.time ?? this.wave?.time ?? this.burst?.time ?? this.dodgeTime);
  }

  press(action: CombatAction, player: Point, heading: number, blocked?: Blocked): boolean {
    if (!Number.isFinite(heading)) return false;
    const delay = this.delay(action);
    if (delay > 0 && delay <= INPUT_WINDOW + 1e-8 && (action !== "fusion" || (this.charge === 100 && this.fusion))) {
      this.pending = { action, heading };
      return true;
    }
    const accepted =
      action === "dodge"
        ? this.dodge(heading)
        : action === "slam"
          ? this.slam(player, blocked)
          : action === "fusion"
            ? this.unleash(player, blocked)
            : this.attack(player, blocked, heading);
    if (accepted) this.cancelInput();
    return accepted;
  }

  get readiness(): number {
    if (this.burst) return 1 - this.burst.time / this.burst.duration;
    if (this.wave) return 1 - this.wave.time / this.wave.duration;
    return Math.min(1 - this.cooldown / this.castDuration, 1 - this.dodgeTime / DODGE_SECONDS);
  }

  get slamReadiness(): number {
    const ready = Math.min(1 - this.slamCooldown / this.slamDuration, 1 - this.dodgeTime / DODGE_SECONDS);
    const action = this.cast ?? this.burst;
    return action ? Math.min(ready, 1 - action.time / action.duration) : ready;
  }

  get dodgeReadiness(): number {
    const ready = 1 - this.dodgeCooldown / this.dodgeDuration;
    const action = this.cast ?? this.wave ?? this.burst;
    return action ? Math.min(ready, 1 - action.time / action.duration) : ready;
  }

  dodge(heading: number): boolean {
    if (!Number.isFinite(heading) || this.delay("dodge")) return false;
    this.dodgeHeading = heading;
    this.dodgeTime = DODGE_SECONDS;
    this.dodgeDuration = 1.35 * (this.blessings.includes("Machines") ? 0.75 : 1);
    this.dodgeCooldown = this.dodgeDuration;
    return true;
  }

  get slamRadius(): number {
    return this.powers.includes("Magic") ? 4 : 3;
  }

  get range(): number {
    return Math.max(...this.powers.map(power => POWER_INFO[power].range)) + (this.blessings.includes("Magic") ? 1 : 0);
  }

  equip(powers: Discipline[]): void {
    if (!validPowers(powers)) throw Error("Choose one or two different disciplines.");
    this.cancelInput();
    this.powers = [...powers];
    if (!powers.includes("Summoning")) this.familiar = undefined;
    this.revision++;
  }

  target(player: Point, blocked?: Blocked): Monster | undefined {
    let target: Monster | undefined,
      best = 14;
    for (const monster of this.monsters) {
      if (!monster.hp || Math.abs(player.x - monster.x) > best || Math.abs(player.z - monster.z) > best) continue;
      const d = distance(player, monster);
      if (d <= best && clear(this.land, player, monster, blocked, this.field)) {
        best = d;
        target = monster;
      }
    }
    return target;
  }

  attack(player: Point, blocked?: Blocked, heading?: number): boolean {
    if (this.delay("attack")) return false;
    const nearest = this.target(player, blocked);
    const target = nearest && distance(player, nearest) <= this.range ? nearest : undefined;
    if (!target) {
      this.message = nearest ? `Move within ${this.range} tiles of the ${nearest.name}.` : "No creature in sight.";
      if (heading === undefined || !Number.isFinite(heading)) return false;
    }
    const melee = !target || distance(player, target) <= MELEE_RANGE;
    const duration = melee ? SLASH_SECONDS : CAST_SECONDS;
    const { x, z } = player;
    const toX = target?.x ?? x + Math.sin(heading ?? 0) * MELEE_RANGE;
    const toZ = target?.z ?? z + Math.cos(heading ?? 0) * MELEE_RANGE;
    this.cast = {
      x,
      z,
      toX,
      toZ,
      hit: Boolean(target),
      kind: melee ? "slash" : "bolt",
      time: duration,
      duration,
      powers: [...this.powers]
    };
    this.castDuration = this.powers.includes("Machines") ? 0.44 : 0.7;
    this.cooldown = this.castDuration;
    if (!target) return true;
    this.charge = Math.min(100, this.charge + 20);
    if (this.powers.includes("Aura")) this.ward = Math.max(1.2, this.ward);
    if (this.powers.includes("Summoning")) this.echo = target;
    const base = (this.powers.includes("Magic") ? 22 : 16) + Math.min(8, Math.floor(this.shards / 3));
    if (melee) {
      const angle = toX === x && toZ === z ? (heading ?? 0) : Math.atan2(toX - x, toZ - z);
      const dx = Math.sin(angle),
        dz = Math.cos(angle);
      for (const foe of this.monsters) {
        if (!foe.hp || foe === target) continue;
        const d = distance(foe, player);
        if (d > MELEE_RANGE || (foe.x - x) * dx + (foe.z - z) * dz < SLASH_COSINE * d) continue;
        if (clear(this.land, player, foe, blocked, this.field)) this.hit(foe, base);
      }
    }
    this.hit(target, base + (melee ? 8 : 0));
    return true;
  }

  slam(player: Point, blocked?: Blocked): boolean {
    if (this.delay("slam") || (inside(player.x, player.z) && blocked?.(cellAt(player.x, player.z)))) return false;
    const { x, z } = player;
    const powers = [...this.powers];
    this.wave = { x, z, radius: this.slamRadius, time: WAVE_SECONDS, duration: WAVE_SECONDS, powers, echo: false };
    this.slamDuration = powers.includes("Machines") ? 2.6 : 4;
    this.slamCooldown = this.slamDuration;
    if (powers.includes("Aura")) this.ward = Math.max(2.5, this.ward);
    if (this.impact?.kind !== "dodge") this.message = "Ground slam";
    return true;
  }

  private advanceWave(wave: Wave, dt: number, blocked?: Blocked): void {
    wave.time = countdown(wave.time, dt);
    if (!wave.echo && wave.powers.includes("Summoning") && 1 - wave.time / wave.duration >= ECHO_START) {
      wave.echo = true;
      this.waveHits.clear();
    }
    const radius = waveRadius(wave);
    if (!radius) return;
    for (const m of this.monsters) {
      if (
        !m.hp ||
        this.waveHits.has(m) ||
        distance(m, wave) > radius ||
        !clear(this.land, wave, m, blocked, this.field)
      )
        continue;
      this.waveHits.add(m);
      if (!wave.charged) {
        this.impact = { kind: "slam", age: 0 };
        this.charge = Math.min(100, this.charge + 30);
        wave.charged = true;
      }
      this.hit(m, wave.echo ? 10 : this.blessings.includes("Summoning") ? 34 : 26, wave.powers);
      this.stun(m, 1.1);
    }
    if (!wave.time) {
      this.wave = undefined;
      this.waveHits.clear();
    }
  }

  private stun(m: Monster, seconds: number) {
    m.mode = "stunned";
    m.swing = m.windup = 0;
    m.recovery = Math.max(m.recovery, seconds);
  }

  // Damage is authoritative as soon as the player acts. Only the visible
  // health, recoil and death animation wait for the sword or spell to arrive.
  displayHP(m: Monster) {
    return this.reactions.get(m) ?? m.hp;
  }

  private contact(kind: "slash" | "bolt" | "fusion") {
    this.impact = { kind, age: 0 };
    for (const m of this.reactions.keys()) m.hit = 0.16;
    this.reactions.clear();
  }

  private hit(m: Monster, base: number, powers = this.powers): void {
    const factor = affinity(powers, m.powers);
    const damage = Math.min(m.hp, Math.round(base * factor * (m.ward ? 0.5 : 1)));
    if (this.cast?.time || this.burst) this.reactions.set(m, m.hp);
    else m.hit = 0.16;
    m.hp -= damage;
    if (m.den) this.hunt?.record(m);
    if (m.mode === "patrol") m.mode = "chase";
    if (powers.includes("Alchemy")) this.hp = Math.min(100, this.hp + Math.ceil(damage / 3));
    const detail = factor > 1 ? "Strong hit" : factor < 1 ? "Resisted" : "Hit";
    this.message = `${detail} · ${m.name} −${damage} HP`;
    if (!m.hp) {
      m.windup = m.swing = 0;
      const loot = m.guardian ? 4 : m.powers.length;
      this.shards += loot;
      this.hp = Math.min(100, this.hp + (this.blessings.includes("Alchemy") ? 17 : 14));
      this.message = `${m.name} fell · +${loot} ${loot === 1 ? "shard" : "shards"}`;
    }
    this.revision++;
  }

  hurt(amount: number, reason: string): void {
    if (this.grace || !Number.isFinite(amount) || amount <= 0) return;
    const damage = Math.ceil(amount * (this.ward ? 0.5 : 1));
    this.hurtTime = HURT_SECONDS;
    this.impact = { kind: "hurt", age: 0 };
    this.hp -= damage;
    this.message = `${reason} · −${damage} HP`;
    if (this.hp <= 0) {
      this.cancelInput();
      this.hp = 100;
      this.grace = 6;
      this.message = `Revived${this.shards ? " · −1 shard" : ""} · protected for 6s`;
      this.shards = Math.max(0, this.shards - 1);
      for (const m of this.monsters) {
        if (m.mode === "patrol") continue;
        m.mode = "stunned";
        m.windup = m.swing = 0;
        m.recovery = 3;
      }
    }
    this.revision++;
  }

  update(dt: number, player: Point, blocked?: Blocked): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Bound each movement step so neither a slope nor a blocked tile can be skipped.
    for (let left = Math.min(dt, 10); left > 1e-8; ) {
      const wait = this.pending && this.delay(this.pending.action);
      const step = Math.min(0.1, left, wait || left);
      this.tick(step, player, blocked);
      left -= step;
      const next = this.pending;
      if (next && !this.delay(next.action)) {
        this.cancelInput();
        this.press(next.action, player, next.heading, blocked);
      }
    }
  }

  private tick(dt: number, player: Point, blocked?: Blocked): void {
    this.time += dt;
    if (this.impact) {
      this.impact.age += dt;
      if (this.impact.age >= 0.24) this.impact = undefined;
    }
    const dodgeWindow = this.dodgeTime;
    this.dodgeTime = countdown(this.dodgeTime, dt);
    this.dodgeCooldown = countdown(this.dodgeCooldown, dt);
    this.cooldown = countdown(this.cooldown, dt);
    this.slamCooldown = countdown(this.slamCooldown, dt);
    this.hurtTime = countdown(this.hurtTime, dt);
    this.ward = countdown(this.ward, dt);
    this.grace = countdown(this.grace, dt);
    if (this.burst) {
      if (this.reactions.size && crosses(this.burst, 0.32, dt)) this.contact("fusion");
      this.burst.time = countdown(this.burst.time, dt);
      if (!this.burst.time) this.burst = undefined;
    }
    if (this.wave) this.advanceWave(this.wave, dt, blocked);
    if (this.cast) {
      if (this.cast.hit && crosses(this.cast, CONTACT[this.cast.kind], dt)) this.contact(this.cast.kind);
      this.cast.time = countdown(this.cast.time, dt);
    }
    if (this.cast && !this.cast.time) {
      if (this.echo?.hp && distance(player, this.echo) < 11 && clear(this.land, player, this.echo, blocked, this.field))
        this.hit(this.echo, 9, this.cast.powers);
      this.echo = this.cast = undefined;
    }
    if (this.powers.includes("Summoning")) {
      this.familiar ??= { x: player.x, z: player.z };
      const spirit = this.familiar;
      const to = this.echo ?? { x: player.x + 0.8, z: player.z - 0.5 };
      spirit.x += (to.x - spirit.x) * Math.min(1, 10 * dt);
      spirit.z += (to.z - spirit.z) * Math.min(1, 10 * dt);
    }
    const safe = distance(player, this.spawn) < 3 || this.grace > 0;
    for (const m of this.monsters) {
      if (!m.hp) continue;
      if (Math.abs(player.x - m.x) > 48 || Math.abs(player.z - m.z) > 48) {
        if (m.windup) {
          m.windup = 0;
          m.mode = "patrol";
        }
        continue;
      }
      m.hit = countdown(m.hit, dt);
      m.swing = countdown(m.swing, dt);
      m.ward = countdown(m.ward, dt);
      m.recovery = countdown(m.recovery, dt);
      if (m.mode === "stunned" && m.recovery) continue;
      const home = m.den ?? center(m.id);
      const d = distance(m, player);
      const reach = strikeReach(m);
      const tracking = m.mode === "chase" || m.mode === "strike";
      const awareness = m.guardian ? 8 : m.head === "antlers" ? 6 : 5;
      if (
        (tracking ? d <= 12 : !safe && d < awareness) &&
        distance(home, player) <= (m.guardian ? 11 : 15) &&
        clear(this.land, m, player, blocked, this.field)
      ) {
        if (m.windup) {
          // A strike can land before the roll expires even when both end in this tick.
          const dodged = m.windup <= dodgeWindow + 1e-8;
          m.windup = countdown(m.windup, dt);
          if (m.windup) continue;
          m.mode = "chase";
          m.swing = SWING_SECONDS;
          m.recovery = m.powers.includes("Machines") ? 0.65 : 1.25;
          if (dodged) {
            this.impact = { kind: "dodge", age: 0 };
            const gain = Math.min(25, 100 - this.charge);
            if (gain) {
              this.charge += gain;
              this.revision++;
            }
            this.message = `Dodged the ${m.name}${gain ? ` · +${gain}% charge` : ""}`;
            continue;
          }
          if (d > reach + 0.4) continue;
          const strength =
            (m.guardian ? 17 : 12) + (m.head === "horns" ? 3 : 0) + (m.powers.includes("Summoning") ? 5 : 0);
          const protection = this.blessings.includes("Aura") ? 0.8 : 1;
          const damage = Math.round(strength * affinity(m.powers, this.powers) * protection);
          if (m.powers.includes("Alchemy") && !this.grace) {
            m.hp = Math.min(m.maxHp, m.hp + Math.ceil(damage / 3));
            if (m.den) this.hunt?.record(m);
          }
          if (m.powers.includes("Aura")) m.ward = 1.2;
          this.hurt(damage, m.name);
        } else if (d <= reach && !m.recovery) {
          m.mode = "strike";
          m.windup = windupSeconds(m);
        } else {
          m.mode = "chase";
          if (d > reach) this.move(m, player, dt * (m.guardian ? 4 : m.hands === "talons" ? 3.6 : 2.8), blocked);
        }
      } else {
        m.mode = "patrol";
        m.windup = 0;
        const angle = this.time * 0.45 + m.id;
        const radius = m.guardian ? 1 : 2;
        const goal = { x: home.x + radius * Math.cos(angle), z: home.z + 0.75 * radius * Math.sin(angle) };
        this.move(m, goal, dt * 0.92, blocked);
      }
    }
  }

  private move(m: Monster, to: Point, step: number, blocked?: Blocked): void {
    const fraction = step / Math.max(step, distance(m, to));
    const canEnter = (x: number, z: number) => {
      if (this.field) {
        const cell = this.field.at(x, z);
        return (
          !inside(x, z) &&
          !cell.water &&
          !cell.fortress &&
          (!cell.village || !this.field.houseAt(x, z)) &&
          !cell.tree &&
          Math.abs(cell.height - this.field.at(m.x, m.z).height) < 1.2
        );
      }
      const tile = cellAt(x, z);
      return inside(x, z) && accessible(this.land, cellAt(m.x, m.z), tile) && !blocked?.(tile);
    };
    const x = m.x + (to.x - m.x) * fraction,
      z = m.z + (to.z - m.z) * fraction;
    if (canEnter(x, m.z)) m.x = x;
    if (canEnter(m.x, z)) m.z = z;
  }
}
