import { expect, it } from "vitest";
import {
  BLESSINGS,
  CLAIM_RANGE,
  DISCIPLINES,
  type Discipline,
  DODGE_SECONDS,
  denTiles,
  Encounters,
  HURT_SECONDS,
  MELEE_RANGE,
  POWER_INFO,
  SWING_SECONDS,
  waveRadius
} from "./encounters";
import { placeShrines } from "./sanctuaries";
import { COLUMNS, cellAt, ROWS } from "./terrain";

const spawn = { x: 58.5, z: 53.5 };

function plains() {
  const size = COLUMNS * ROWS;
  return {
    seed: 31821,
    biomes: new Uint8Array(size).fill(4),
    water: new Uint8Array(size),
    buildings: new Uint8Array(size),
    roads: new Uint8Array(size),
    ground: new Float32Array(size).fill(30),
    fields: new Uint8Array(size)
  };
}

function duel(dominant: Discipline = "Machines") {
  const terrain = plains();
  const battle = new Encounters(terrain, spawn, { dominant });
  battle.monsters.splice(1);
  const foe = battle.monsters[0];
  const player = { x: foe.x, z: foe.z + 1 };
  return { terrain, battle, foe, player };
}

it("accepts one late attack press and casts from the player's new position when recovery ends", () => {
  const { battle, player, foe } = duel();
  foe.hp = foe.maxHp = 500;
  expect(battle.press("attack", player, Math.PI)).toBe(true);
  const first = foe.hp;
  expect(battle.press("attack", player, Math.PI)).toBe(false);
  battle.update(battle.cooldown - 0.12, player);
  expect(battle.press("attack", player, Math.PI)).toBe(true);
  expect(battle.buffered).toBe("attack");
  expect(foe.hp).toBe(first);
  const away = { x: player.x + 3, z: player.z };
  battle.update(0.12, away);
  expect(battle.cast).toMatchObject({ ...away, kind: "bolt" });
  expect(battle.buffered).toBeUndefined();
  expect(foe.hp).toBeLessThan(first);
  const second = foe.hp;
  battle.update(2, away);
  expect(foe.hp).toBe(second);
});

it("preserves a dodge direction through a slam and drops queued input on interruption", () => {
  const { battle, player } = duel();
  expect(battle.press("slam", player, 0)).toBe(true);
  battle.update(battle.wave!.duration - 0.15, player);
  expect(battle.press("attack", player, 0)).toBe(true);
  expect(battle.press("dodge", player, -1.4)).toBe(true);
  expect(battle.press("slam", player, 0)).toBe(false);
  expect(battle.buffered).toBe("dodge");
  battle.update(0.19, player);
  expect(battle.cast).toBeUndefined();
  expect(battle.dodgeHeading).toBe(-1.4);
  expect(battle.dodgeTime).toBeCloseTo(DODGE_SECONDS - 0.04);
  battle.update(battle.dodgeTime - 0.1, player);
  expect(battle.press("fusion", player, 0)).toBe(true);
  battle.equip(["Magic", "Machines"]);
  expect(battle.buffered).toBeUndefined();
  expect(battle.press("attack", player, 0)).toBe(true);
  battle.hurt(500, "Landslide");
  battle.update(0.11, player);
  expect(battle.cast).toBeUndefined();
  expect(battle.burst).toBeUndefined();
  expect(battle.charge).toBe(100);
});

it("populates the same habitat deterministically, adjusting density and anatomy to the story", () => {
  const terrain = plains();
  const sparse = new Encounters(terrain, spawn, { dominant: "Machines", threat: "low" });
  const dense = new Encounters(terrain, spawn, { dominant: "Alchemy", threat: "high" });
  expect(sparse.monsters).toEqual(new Encounters(terrain, spawn, { dominant: "Machines", threat: "low" }).monsters);
  expect(dense.monsters.length).toBeGreaterThan(sparse.monsters.length);
  expect(new Set(dense.monsters.map(m => m.id)).size).toBe(dense.monsters.length);
  expect(sparse.monsters[0]).toMatchObject({ x: spawn.x - 3, z: spawn.z - 6, head: "mask", powers: ["Machines"] });
  expect(sparse.monsters[1].powers).toHaveLength(2);
  expect(sparse.monsters[1].name).not.toBe(sparse.monsters[0].name);
  expect(dense.monsters[0]).toMatchObject({ mouth: "maw", powers: ["Alchemy"] });
  for (const part of ["body", "head", "mouth", "hands"] as const) {
    expect(new Set(dense.monsters.map(m => m[part])).size).toBe(3);
  }
  expect(dense.monsters.every(m => new Set(m.powers).size === m.powers.length)).toBe(true);
});

it("finds reachable dens on a narrow coast and leaves fields, roofs, roads and open water empty", () => {
  const terrain = plains();
  terrain.water.fill(1);
  const start = cellAt(spawn.x, spawn.z);
  terrain.water.fill(0, start, start + 13);
  terrain.roads[start + 5] = 1;
  terrain.fields[start + 6] = 1;
  terrain.buildings[start + 8] = 1;
  const { monsters } = new Encounters(terrain, spawn);
  expect(monsters.map(m => m.id)).toEqual([start + 7]);
  terrain.ground[start + 6] += 7;
  expect(new Encounters(terrain, spawn).monsters).toHaveLength(0);
});

it("keeps the starting player safe while creatures patrol, then chases and telegraphs a dodgeable attack", () => {
  const { battle, foe } = duel();
  const original = { ...foe };
  battle.update(10, spawn);
  expect(foe.mode).toBe("patrol");
  expect(foe.x).not.toBe(original.x);
  expect(battle.hp).toBe(100);
  const approaching = { x: foe.x + 3, z: foe.z };
  battle.update(0.1, approaching);
  expect(foe.mode).toBe("chase");
  const adjacent = { x: foe.x, z: foe.z + 1 };
  battle.update(0.1, adjacent);
  expect(foe.mode).toBe("strike");
  expect(foe.windup).toBeGreaterThan(0);
  battle.update(foe.windup, { x: foe.x, z: foe.z + 4 });
  expect(battle.hp).toBe(100);
  battle.update(2, adjacent);
  expect(battle.hp).toBeLessThan(100);
});

it("warns about the first incoming blow and calls for a dodge only when a press can cover it", () => {
  const { battle, foe, player } = duel();
  battle.update(0.01, player);
  expect(battle.threat).toBe(foe);
  expect(battle.defense(foe)).toBe("windup");
  const second = { ...foe, x: foe.x + 0.35, id: foe.id + 1, windup: DODGE_SECONDS };
  battle.monsters.push(second);
  expect(battle.target(player)).toBe(foe);
  expect(battle.threat).toBe(second);
  battle.dodgeCooldown = 0.2;
  expect(battle.defense(second)).toBe("windup");
  battle.dodgeCooldown = 0;
  expect(battle.defense(second)).toBe("dodge");
  expect(battle.press("dodge", player, 0)).toBe(true);
  expect(battle.defense(second)).toBe("covered");
  battle.update(DODGE_SECONDS + 0.1, player);
  expect(battle.hp).toBe(100);
  expect(battle.threat).toBe(foe);
  expect(battle.defense(foe)).toBe("move");
  foe.hp = 0;
  expect(battle.threat).toBeUndefined();
});

it("keeps aiming along the cast or fusion and only reports the charge a dodge actually earns", () => {
  const { battle, player, foe } = duel();
  foe.hp = foe.maxHp = 500;
  const side = { x: foe.x + 4, z: foe.z };
  expect(battle.attack(side)).toBe(true);
  expect(battle.aim).toBeCloseTo(-Math.PI / 2);
  battle.update(0.3, side);
  expect(battle.aim).toBeUndefined();
  expect(battle.unleash(player)).toBe(true);
  expect(battle.aim).toBeCloseTo(Math.atan2(foe.x - player.x, foe.z - player.z));
  battle.update(0.81, player);
  foe.mode = "strike";
  foe.windup = 0.25;
  battle.charge = 90;
  expect(battle.dodge(0)).toBe(true);
  battle.update(0.22, player);
  expect(battle.press("slam", player, 0)).toBe(true);
  battle.update(0.15, player);
  expect(battle.message).toContain("Dodged");
  expect(battle.message).toContain("+10%");
  expect(battle.charge).toBe(100);
  expect(battle.wave).toBeDefined();
});

it("marks one contact at the sweep's impact frame and none for an empty swing or empty slam", () => {
  const { battle, player, foe } = duel();
  expect(battle.attack(player)).toBe(true);
  battle.update(0.12, player);
  expect(battle.impact).toBeUndefined();
  expect(foe.hit).toBe(0);
  expect(battle.displayHP(foe)).toBe(foe.maxHp);
  battle.update(0.05, player);
  expect(battle.impact?.kind).toBe("slash");
  expect(foe.hit).toBeGreaterThan(0);
  expect(battle.displayHP(foe)).toBe(foe.hp);
  const hit = battle.impact;
  battle.update(0.08, player);
  expect(battle.impact).toBe(hit);
  battle.update(0.5, player);
  expect(battle.impact).toBeUndefined();
  foe.hp = 0;
  expect(battle.attack(player, undefined, 0)).toBe(true);
  battle.update(0.2, player);
  expect(battle.impact).toBeUndefined();
  battle.update(0.2, player);
  expect(battle.slam(player)).toBe(true);
  battle.update(0.42, player);
  expect(battle.impact).toBeUndefined();
});

it("saves a lethal shot immediately and removes the target from view when the bolt arrives", () => {
  const { battle, foe } = duel();
  const player = { x: foe.x, z: foe.z + 3 };
  foe.hp = 2;
  expect(battle.attack(player)).toBe(true);
  expect(battle.snapshot().wounds).toContainEqual([foe.id, 0]);
  expect(battle.target(player)).toBeUndefined();
  battle.update(0.155, player);
  expect(battle.displayHP(foe)).toBe(2);
  battle.update(0.01, player);
  expect(battle.impact?.kind).toBe("bolt");
  expect(battle.displayHP(foe)).toBe(0);
});

it("respects blocked ground, cliffs, buildings and impassable channels", () => {
  const { terrain, battle, foe } = duel();
  const player = { x: foe.x, z: foe.z + 4 };
  const barrier = foe.id + 2 * COLUMNS;
  const closed = (tile: number) => tile === barrier;
  expect(battle.target(player, closed)).toBeUndefined();
  expect(battle.attack(player, closed)).toBe(false);
  terrain.buildings[barrier] = 1;
  expect(battle.attack(player)).toBe(false);
  terrain.buildings[barrier] = 0;
  terrain.ground[barrier] += 8;
  battle.update(1, player);
  expect(foe.z).toBeLessThan(player.z - 2);
  terrain.ground[barrier] -= 8;
  terrain.water[barrier] = 2;
  battle.update(1, player);
  expect(foe.z).toBeLessThan(player.z - 2);
  terrain.roads[barrier] = 1;
  battle.update(1, player);
  expect(foe.z).toBeGreaterThan(player.z - 2);
});

it("keeps blocked endpoints and narrow building corners out of reach", () => {
  const { terrain, battle, foe } = duel();
  const start = { x: foe.x, z: foe.z };
  expect(battle.target({ x: foe.x, z: foe.z + 0.1 }, tile => tile === foe.id)).toBeUndefined();
  const across = { x: foe.x + 1.2, z: foe.z + 1.35 };
  terrain.buildings[foe.id + COLUMNS] = 1;
  expect(battle.target(across)).toBeUndefined();
  expect(battle.attack(across)).toBe(false);
  const diagonal = { x: foe.x + 1, z: foe.z + 1 };
  expect(battle.target(diagonal)).toBe(foe);
  expect(battle.target(diagonal, tile => tile === foe.id + 1)).toBeUndefined();
  battle.update(0.1, across);
  expect(foe.mode).toBe("patrol");
  Object.assign(foe, start);
  expect(battle.slam(across)).toBe(true);
  foe.mode = "stunned";
  foe.recovery = 1;
  battle.update(battle.wave!.duration, across);
  expect(foe.hp).toBe(foe.maxHp);
  terrain.buildings[foe.id + COLUMNS] = 0;
  expect(battle.attack(across)).toBe(true);
});

it("allows any one or two different disciplines, with a counter for each", () => {
  const { battle } = duel();
  expect(new Set(DISCIPLINES.map(power => POWER_INFO[power].beats))).toEqual(new Set(DISCIPLINES));
  for (const left of DISCIPLINES) {
    battle.equip([left]);
    expect(battle.range).toBe(POWER_INFO[left].range);
    for (const right of DISCIPLINES) {
      if (left === right) continue;
      battle.equip([left, right]);
      expect(battle.powers).toEqual([left, right]);
      expect(battle.range).toBe(Math.max(POWER_INFO[left].range, POWER_INFO[right].range));
    }
  }
  expect(() => battle.equip([])).toThrow();
  expect(() => battle.equip(["Magic", "Magic"])).toThrow();
  expect(() => battle.equip(["Aura", "Magic", "Machines"])).toThrow();
});

it("resolves advantages and resistance for the same attack against different monsters", () => {
  const hit = (enemy: Discipline) => {
    const { battle, foe, player } = duel(enemy);
    battle.equip(["Magic"]);
    battle.attack(player);
    return foe.maxHp - foe.hp;
  };
  expect(hit("Machines")).toBeGreaterThan(hit("Aura"));
  expect(hit("Aura")).toBeGreaterThan(hit("Alchemy"));
});

it("sweeps a forward arc in melee, rewarding proximity while respecting distance, cover and facing", () => {
  const { battle, player, foe, terrain } = duel();
  const flank = { ...foe, x: foe.x + 1, id: foe.id + 1 };
  const behind = { ...foe, z: player.z + 1.5, id: foe.id + 3 * COLUMNS };
  const hidden = { ...foe, x: foe.x - 1.5, id: foe.id - 2 };
  const distant = { ...foe, z: player.z - MELEE_RANGE - 0.1, id: foe.id - 2 * COLUMNS };
  battle.monsters.push(flank, behind, hidden, distant);
  terrain.buildings[foe.id - 1] = 1;
  expect(battle.attack(player)).toBe(true);
  expect(battle.cast).toMatchObject({ kind: "slash", hit: true, toX: foe.x, toZ: foe.z });
  expect(foe.hp).toBeLessThan(flank.hp);
  expect(flank.hp).toBeLessThan(flank.maxHp);
  for (const spared of [behind, hidden, distant]) expect(spared.hp).toBe(spared.maxHp);
  const ranged = duel();
  ranged.battle.attack(spawn);
  expect(ranged.battle.cast?.kind).toBe("bolt");
  expect(ranged.foe.hp).toBeGreaterThan(foe.hp);
});

it("animates a free swing in the current direction without triggering powers or hitting through a wall", () => {
  const { battle, foe, player } = duel();
  const blocked = (tile: number) => tile === foe.id;
  expect(battle.attack(player, blocked, Math.PI / 2)).toBe(true);
  expect(battle.cast).toMatchObject({ kind: "slash", hit: false, toX: player.x + MELEE_RANGE, toZ: player.z });
  expect(foe.hp).toBe(foe.maxHp);
  expect(battle.ward).toBe(0);
  expect(battle.revision).toBe(0);
  expect(battle.slam(player)).toBe(false);
  expect(battle.slamReadiness).toBe(0);
  battle.update(battle.cast!.duration, player, blocked);
  expect(battle.cast).toBeUndefined();
  expect(battle.slamReadiness).toBe(1);
});

it("delivers one expanding ground hit, interrupts a windup, and locks attacks until the animation ends", () => {
  const { battle, foe, player } = duel();
  battle.update(0.05, player);
  expect(foe.mode).toBe("strike");
  expect(battle.slam(player)).toBe(true);
  expect(battle.ward).toBe(2.5);
  expect(battle.readiness).toBe(0);
  expect(battle.slamReadiness).toBe(0);
  expect(waveRadius(battle.wave!)).toBe(0);
  expect(battle.attack(player)).toBe(false);
  battle.update(0.18, player);
  expect(foe.hp).toBe(foe.maxHp);
  battle.update(0.1, player);
  expect(waveRadius(battle.wave!)).toBeGreaterThan(1);
  expect(foe.hp).toBeLessThan(foe.maxHp);
  expect(foe).toMatchObject({ mode: "stunned", windup: 0, swing: 0 });
  const health = foe.hp;
  battle.update(battle.wave!.time, player);
  expect(battle.wave).toBeUndefined();
  expect(foe.hp).toBe(health);
  expect(battle.hp).toBe(100);
  expect(battle.slam(player)).toBe(false);
  expect(battle.readiness).toBe(1);
  expect(battle.attack(player)).toBe(true);
  battle.update(battle.slamCooldown, spawn);
  expect(battle.slamReadiness).toBe(1);
});

it("applies the original combined powers to both pulses and protects targets behind barriers", () => {
  const { battle, foe, player, terrain } = duel();
  const far = { ...foe, z: player.z + 4, id: foe.id + 5 * COLUMNS, recovery: 2, mode: "stunned" as const };
  const hidden = { ...far, z: player.z, x: player.x - 3, id: foe.id + COLUMNS - 3 };
  const closed = { ...far, z: player.z, x: player.x + 3, id: foe.id + COLUMNS + 3 };
  terrain.buildings[hidden.id + 1] = 1;
  const blocked = (tile: number) => tile === closed.id - 1;
  battle.monsters.push(far, hidden, closed);
  battle.equip(["Magic", "Summoning"]);
  expect(battle.slam(player, blocked)).toBe(true);
  expect(battle.wave!.radius).toBe(4);
  battle.equip(["Machines", "Alchemy"]);
  expect(battle.slamRadius).toBe(3);
  expect(battle.wave!.powers).toEqual(["Magic", "Summoning"]);
  battle.update(0.5, player, blocked);
  expect(far.hp).toBeLessThan(far.maxHp);
  expect(foe.hp).toBe(far.hp);
  const first = far.hp;
  battle.update(0.08, player, blocked);
  expect(battle.wave!.echo).toBe(true);
  battle.update(battle.wave!.time, player, blocked);
  expect(far.hp).toBeLessThan(first);
  expect(foe.hp).toBe(far.hp);
  for (const spared of [hidden, closed]) expect(spared.hp).toBe(spared.maxHp);
});

it("keeps the shockwave at its origin, drains nearby enemies, and recharges faster with Machines", () => {
  const { battle, foe, player } = duel();
  battle.equip(["Machines", "Alchemy"]);
  battle.hurt(40, "Fall");
  expect(battle.slam(player)).toBe(true);
  expect(battle.slamCooldown).toBe(2.6);
  expect(battle.ward).toBe(0);
  battle.update(0.4, spawn);
  expect(battle.wave).toMatchObject(player);
  expect(foe.hp).toBeLessThan(foe.maxHp);
  expect(battle.hp).toBeGreaterThan(60);
});

it("shows the enemy swing after windup and player recoil only when the swing connects", () => {
  const { battle, foe, player } = duel();
  battle.update(0.05, player);
  battle.update(foe.windup, player);
  expect(foe.swing).toBe(SWING_SECONDS);
  expect(battle.hurtTime).toBe(HURT_SECONDS);
  battle.update(SWING_SECONDS, player);
  expect(foe.swing).toBe(0);
  expect(battle.hurtTime).toBe(0);
  battle.update(foe.recovery, player);
  expect(foe.windup).toBeGreaterThan(0);
  battle.update(foe.windup, { x: foe.x, z: foe.z + 4 });
  expect(foe.swing).toBe(SWING_SECONDS);
  expect(battle.hurtTime).toBe(0);
});

it("keeps the original cast recovery when switching powers mid-cast", () => {
  const { battle, player } = duel();
  expect(battle.readiness).toBe(1);
  battle.attack(player);
  battle.equip(["Machines"]);
  expect(battle.readiness).toBe(0);
  battle.update(battle.cooldown / 2, player);
  expect(battle.readiness).toBeCloseTo(0.5);
  battle.update(battle.cooldown, player);
  expect(battle.readiness).toBe(1);
});

it("combines reach and ward, rapid strikes and healing, and a delayed spirit hit", () => {
  const { battle, foe } = duel();
  battle.equip(["Aura"]);
  expect(battle.attack(spawn)).toBe(false);
  battle.equip(["Magic", "Aura"]);
  expect(battle.attack(spawn)).toBe(true);
  expect(battle.attack(spawn)).toBe(false);
  battle.hurt(30, "Rockfall");
  expect(battle.hp).toBe(85);
  battle.update(0.7, spawn);
  battle.equip(["Machines", "Alchemy"]);
  expect(battle.attack(spawn)).toBe(true);
  expect(battle.cooldown).toBeLessThan(0.7);
  expect(battle.hp).toBeGreaterThan(85);
  battle.update(battle.cooldown, spawn);
  foe.hp = foe.maxHp;
  battle.equip(["Summoning"]);
  expect(battle.attack(spawn)).toBe(true);
  const afterStrike = foe.hp;
  battle.update(0.15, spawn);
  expect(foe.hp).toBe(afterStrike);
  expect(battle.familiar).toBeDefined();
  battle.update(0.1, spawn);
  expect(foe.hp).toBeLessThan(afterStrike);
  battle.equip(["Aura"]);
  expect(battle.familiar).toBeUndefined();
});

it("persists player progression, wounds and kills, rejecting corrupt and mismatched saves", () => {
  const terrain = plains();
  const battle = new Encounters(terrain, spawn);
  const [first, second] = battle.monsters;
  battle.equip(["Magic", "Machines"]);
  for (let n = 0; n < 8 && first.hp; n++) {
    expect(battle.attack(spawn)).toBe(true);
    battle.update(battle.cooldown, spawn);
  }
  expect(first.hp).toBe(0);
  expect(battle.shards).toBe(first.powers.length);
  battle.hurt(22, "Lightning");
  battle.attack({ x: second.x, z: second.z + 1 });
  const saved = JSON.parse(JSON.stringify(battle.snapshot()));
  const restored = new Encounters(terrain, spawn, {}, saved);
  expect(restored.snapshot()).toEqual(battle.snapshot());
  expect(restored.monsters[0].hp).toBe(0);
  expect(restored.monsters[1].hp).toBeLessThan(second.maxHp);
  expect(new Encounters(terrain, spawn, { threat: "high" }, saved).hp).toBe(100);
  for (const invalid of [{ powers: ["Chaos"] }, { hp: -4 }, { wounds: [[first.id, 999]] }, { shards: -1 }]) {
    expect(new Encounters(terrain, spawn, {}, { ...saved, ...invalid }).shards).toBe(0);
  }
  restored.hurt(100, "Rockfall");
  expect(restored.hp).toBe(100);
  expect(restored.shards).toBe(0);
  restored.hurt(10, "Rockfall");
  expect(restored.hp).toBe(100);
  restored.update(6, spawn);
  restored.hurt(10, "Rockfall");
  expect(restored.hp).toBe(90);
});

it("adds five distinct Wardens without displacing the dens, powers or wounds in a pre-shrine save", () => {
  const terrain = plains();
  const options = { dominant: "Alchemy", threat: "high" } as const;
  const prior = new Encounters(terrain, spawn, options);
  prior.monsters[0].hp = 0;
  prior.monsters[1].hp -= 17;
  prior.shards = 3;
  prior.equip(["Summoning", "Machines"]);
  const { blessings: _, ...legacy } = prior.snapshot();
  const occupied = denTiles(terrain, spawn, options);
  expect(occupied).toEqual(new Set(prior.monsters.map(m => m.id)));
  const shrines = placeShrines(terrain, spawn, options.dominant, occupied);
  const battle = new Encounters(terrain, spawn, { ...options, shrines }, legacy);
  expect(battle.snapshot()).toEqual({ ...legacy, blessings: [] });
  expect(battle.monsters.slice(0, prior.monsters.length)).toEqual(prior.monsters);
  const wardens = battle.monsters.filter(m => m.guardian);
  expect(new Set(wardens.map(m => m.guardian))).toEqual(new Set(DISCIPLINES));
  expect(new Set(wardens.map(m => m.name)).size).toBe(5);
  expect(new Set(wardens.map(m => [m.head, m.mouth, m.hands, m.body].join())).size).toBe(5);
  const strongest = Math.max(...prior.monsters.map(m => m.maxHp));
  for (const shrine of shrines) {
    const warden = wardens.find(m => m.id === shrine.guardian)!;
    expect(warden.guardian).toBe(shrine.power);
    expect(warden.powers[0]).toBe(shrine.power);
    expect(new Set(warden.powers).size).toBe(2);
    expect(warden.hp).toBeGreaterThan(strongest);
    expect(occupied.has(warden.id)).toBe(false);
  }
});

const center = (tile: number) => ({ x: (tile % COLUMNS) + 0.5, z: Math.floor(tile / COLUMNS) + 0.5 });

function shrineDuel() {
  const terrain = plains();
  const [shrine] = placeShrines(terrain, spawn, "Magic", denTiles(terrain, spawn, {}));
  const battle = new Encounters(terrain, spawn, { shrines: [shrine] });
  battle.monsters.splice(0, battle.monsters.length - 1);
  return { battle, shrine, terrain, player: center(shrine.tile), warden: battle.monsters[0] };
}

it("telegraphs a Warden strike, abandons a fleeing player and returns to guard its shrine", () => {
  const { battle, player, warden } = shrineDuel();
  const home = { x: warden.x, z: warden.z };
  battle.update(0.05, player);
  expect(warden.windup).toBeGreaterThan(0.8);
  battle.update(0.5, player);
  expect(battle.hp).toBe(100);
  battle.update(warden.windup, player);
  expect(battle.hp).toBeLessThan(100);
  battle.update(1, { x: home.x + 10, z: home.z });
  expect(warden.mode).toBe("chase");
  expect(warden.x).toBeGreaterThan(home.x + 2);
  battle.update(10, { x: home.x + 13, z: home.z });
  expect(warden.mode).toBe("patrol");
  expect(Math.hypot(warden.x - home.x, warden.z - home.z)).toBeLessThanOrEqual(1.01);
});

it("awards four shards and one persistent blessing only at the defeated Warden's shrine", () => {
  const { battle, shrine, terrain, player, warden } = shrineDuel();
  expect(battle.claim(shrine, player)).toBe(false);
  for (let i = 0; i < 10 && warden.hp; i++) {
    expect(battle.attack(player)).toBe(true);
    battle.update(battle.cooldown, player);
  }
  expect(warden.hp).toBe(0);
  expect(battle.shards).toBe(4);
  expect(battle.claim(shrine, { ...player, x: player.x + CLAIM_RANGE + 0.1 })).toBe(false);
  expect(battle.claim(shrine, player, tile => tile === shrine.tile)).toBe(false);
  expect(battle.claim({ ...shrine, tile: shrine.tile + 1 }, player)).toBe(false);
  const before = battle.revision;
  expect(battle.claim(shrine, player)).toBe(true);
  expect(battle.message).toContain(BLESSINGS.Magic);
  expect(battle.claim(shrine, player)).toBe(false);
  expect(battle.revision).toBe(before + 1);
  const saved = battle.snapshot();
  const restore = (state: unknown) => new Encounters(terrain, spawn, { shrines: [shrine] }, state);
  const restored = restore(saved);
  expect(restored.blessings).toEqual(["Magic"]);
  expect(restored.claim(shrine, player)).toBe(false);
  expect(restored.snapshot()).toEqual(saved);
  for (const invalid of [
    { blessings: ["Magic", "Magic"] },
    { blessings: ["Aura"] },
    { blessings: null },
    { wounds: [[warden.id, 1]] },
    {
      wounds: [
        [warden.id, 0],
        [warden.id, 1]
      ]
    }
  ]) {
    expect(restore({ ...saved, ...invalid }).blessings).toEqual([]);
  }
});

it("keeps every blessing active after reloading with its corresponding power unequipped", () => {
  const terrain = plains();
  const shrines = placeShrines(terrain, spawn, "Machines", denTiles(terrain, spawn, {}));
  const options = { shrines, dominant: "Machines" } as const;
  const journey = new Encounters(terrain, spawn, options);
  for (const shrine of shrines) {
    journey.monsters.find(m => m.id === shrine.guardian)!.hp = 0;
    expect(journey.claim(shrine, center(shrine.tile))).toBe(true);
  }
  const battle = new Encounters(terrain, spawn, options, journey.snapshot());
  expect(new Set(battle.blessings)).toEqual(new Set(DISCIPLINES));
  battle.monsters.splice(1);
  const foe = battle.monsters[0];
  const player = { x: foe.x, z: foe.z + 1 };
  battle.equip(["Machines"]);
  expect(battle.range).toBe(POWER_INFO.Machines.range + 1);
  battle.hurt(30, "Wildfire");
  expect(battle.hp).toBe(70);
  battle.update(0.1, player);
  battle.update(foe.windup, player);
  expect(battle.hp).toBe(60);
  battle.slam(player);
  battle.update(battle.wave!.duration, player);
  expect(foe.maxHp - foe.hp).toBe(34);
  foe.hp = 1;
  battle.attack(player);
  expect(battle.hp).toBe(77);
  battle.update(battle.cast!.duration, player);
  battle.equip(["Aura"]);
  expect(battle.dodge(0)).toBe(true);
  expect(battle.dodgeCooldown).toBeCloseTo(1.35 * 0.75);
});

it("dodges a late strike without allowing lifesteal, while leaving disasters dangerous", () => {
  const { battle, player, foe } = duel("Alchemy");
  foe.hp -= 10;
  battle.update(0.05, player);
  battle.update(foe.windup - DODGE_SECONDS + 0.01, player);
  expect(battle.dodge(Number.NaN)).toBe(false);
  expect(battle.dodgeReadiness).toBe(1);
  expect(battle.dodge(1.2)).toBe(true);
  expect(battle.dodgeReadiness).toBe(0);
  expect(battle.dodge(0)).toBe(false);
  expect(battle.dodgeHeading).toBe(1.2);
  expect(battle.attack(player)).toBe(false);
  expect(battle.slam(player)).toBe(false);
  battle.hurt(5, "Landslide");
  expect(battle.hp).toBe(95);
  battle.update(DODGE_SECONDS + 0.04, player);
  expect(battle.dodgeTime).toBe(0);
  expect(foe.swing).toBeGreaterThan(0);
  expect(foe.hp).toBe(foe.maxHp - 10);
  expect(battle.hp).toBe(95);
  expect(battle.dodge(0)).toBe(false);
  battle.update(battle.dodgeCooldown, player);
  expect(battle.dodgeReadiness).toBe(1);
  expect(battle.dodge(0)).toBe(true);
});

it("takes hits after a mistimed dodge and permits rolling during attack recovery", () => {
  const { battle, player, foe } = duel();
  battle.update(0.05, player);
  battle.update(foe.windup - DODGE_SECONDS - 0.01, player);
  battle.dodge(0);
  battle.update(DODGE_SECONDS + 0.04, player);
  expect(battle.hp).toBeLessThan(100);
  battle.update(battle.dodgeCooldown, player);
  expect(battle.attack(player)).toBe(true);
  expect(battle.dodge(0)).toBe(false);
  battle.update(battle.cast!.duration, player);
  expect(battle.cooldown).toBeGreaterThan(0);
  expect(battle.dodge(0)).toBe(true);
  battle.update(battle.dodgeCooldown, player);
  battle.slam(player);
  expect(battle.dodge(0)).toBe(false);
  battle.update(battle.wave!.duration, player);
  expect(battle.dodge(0)).toBe(true);
});
