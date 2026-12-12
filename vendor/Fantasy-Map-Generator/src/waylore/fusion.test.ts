import { expect, it } from "vitest";
import { DISCIPLINES, DODGE_SECONDS, Encounters, type Monster } from "./encounters";
import { FUSIONS, type FusionKind, fusionFor } from "./fusion";
import { COLUMNS, cellAt, ROWS } from "./terrain";

const size = COLUMNS * ROWS;
const ground = {
  seed: 31821,
  biomes: new Uint8Array(size).fill(4),
  water: new Uint8Array(size),
  roads: new Uint8Array(size),
  fields: new Uint8Array(size),
  ground: new Float32Array(size)
};
const player = { x: 50.5, z: 50.5 };
const spawn = { x: 60.5, z: 60.5 };
const tile = cellAt(player.x, player.z);

function arena(kind: FusionKind, offsets: number[] = [1]) {
  const terrain = { ...ground, buildings: new Uint8Array(size) };
  const scene = new Encounters(terrain, spawn);
  const art = FUSIONS.find(f => f.kind === kind)!;
  scene.equip(art.powers);
  const foes = offsets.map(
    (dx): Monster => ({
      ...scene.monsters[0],
      id: tile + dx,
      x: player.x + dx,
      z: player.z,
      hp: 200,
      maxHp: 200,
      powers: art.powers
    })
  );
  scene.monsters.splice(0, scene.monsters.length, ...foes);
  return { scene, foes, terrain };
}
const losses = (foes: Monster[]) => foes.map(foe => foe.maxHp - foe.hp);

it("maps each unordered pair to one technique and leaves single powers alone", () => {
  expect(new Set(FUSIONS.map(art => art.kind)).size).toBe(10);
  expect(fusionFor([])).toBeUndefined();
  for (const [i, left] of DISCIPLINES.entries()) {
    expect(fusionFor([left])).toBeUndefined();
    expect(fusionFor([left, left])).toBeUndefined();
    for (const right of DISCIPLINES.slice(i + 1)) {
      const art = fusionFor([left, right]);
      expect(art?.powers).toEqual([left, right]);
      expect(fusionFor([right, left])).toBe(art);
    }
  }
  const { scene } = arena("eclipse");
  scene.equip(["Magic"]);
  expect(scene.unleash(player)).toBe(false);
  expect(scene.charge).toBe(100);
});

it("breaks a ward, freezes burst positions and keeps actions locked only while the effect plays", () => {
  const { scene, foes } = arena("eclipse", [1, 2]);
  foes[0].ward = 1;
  expect(scene.unleash(player)).toBe(true);
  expect(losses(foes)).toEqual([48, 0]);
  expect(foes[0].ward).toBe(0);
  expect(scene.ward).toBe(4);
  expect(scene.charge).toBe(0);
  expect(scene.message).toContain("Eclipse");
  expect(scene.unleash(player)).toBe(false);
  expect(scene.attack(player)).toBe(false);
  expect(scene.slam(player)).toBe(false);
  expect(scene.dodge(0)).toBe(false);
  expect([scene.readiness, scene.slamReadiness, scene.dodgeReadiness]).toEqual([0, 0, 0]);
  scene.equip(["Aura", "Machines"]);
  foes[0].x += 0.5;
  expect(scene.burst?.targets).toEqual([{ x: 51.5, z: 50.5 }]);
  expect(scene.burst?.art.kind).toBe("eclipse");
  scene.update(0.4, player);
  expect(scene.readiness).toBeCloseTo(0.5);
  scene.update(0.4, player);
  expect(scene.burst).toBeUndefined();
  expect(scene.unleash(player)).toBe(false);
  expect(scene.attack(player)).toBe(true);
});

it("chains by nearest available link up to four foes, respecting cover across each jump", () => {
  const { scene, foes } = arena("arc", [1, -2, 3, 5, 7, 9]);
  expect(scene.unleash(player)).toBe(true);
  expect(losses(foes)).toEqual([42, 0, 36, 30, 24, 0]);
  expect(scene.burst?.targets.map(p => p.x - player.x)).toEqual([1, 3, 5, 7]);
  const duel = arena("arc", [2, 3, -4]);
  duel.foes[1].x = player.x;
  duel.foes[1].z = player.z + 3;
  duel.terrain.buildings[tile + COLUMNS + 1] = 1;
  expect(duel.scene.unleash(player)).toBe(true);
  expect(losses(duel.foes)).toEqual([42, 0, 0]);
});

it("limits bloom to a visible cluster and caps healing", () => {
  const { scene, foes } = arena("bloom", [2, 3, 4, 5, 6, -3]);
  scene.hp = 50;
  expect(scene.unleash(player)).toBe(true);
  expect(losses(foes)).toEqual([40, 24, 24, 24, 0, 0]);
  expect(scene.hp).toBe(88);
  const grove = arena("grove", [1, 2, 3, 4]);
  grove.scene.hp = 95;
  expect(grove.scene.unleash(player)).toBe(true);
  expect(grove.scene.hp).toBe(100);
  expect(losses(grove.foes)).toEqual([30, 30, 30, 0]);
  expect(grove.foes.map(m => m.recovery)).toEqual([2, 2, 2, 0]);
});

it("interrupts windups with Starfall at distance or Spirit Choir in a crowd", () => {
  const { scene, foes } = arena("comet", [11]);
  foes[0].windup = 0.1;
  expect(scene.unleash(player)).toBe(true);
  expect(foes[0]).toMatchObject({ mode: "stunned", windup: 0, recovery: 1.6, hp: 142 });
  const choir = arena("choir", [1, -1, 2, -2, 3, -3, 4]);
  expect(choir.scene.unleash(player)).toBe(true);
  expect(choir.scene.ward).toBe(3);
  expect(choir.foes.map(m => m.recovery)).toEqual([3, 3, 3, 3, 3, 3, 0]);
});

it("casts defensive techniques without enemies and spends no charge on unsafe ground", () => {
  const { scene } = arena("bastion", []);
  scene.slamCooldown = 2;
  scene.dodgeCooldown = 1;
  scene.cooldown = 0.5;
  expect(scene.unleash(player, i => i === tile)).toBe(false);
  expect(scene.charge).toBe(100);
  expect(scene.unleash(player)).toBe(true);
  expect(scene.burst?.targets).toEqual([player]);
  expect(scene).toMatchObject({ ward: 8, charge: 0, cooldown: 0, slamCooldown: 0, dodgeCooldown: 0 });
  scene.update(0.8, player);
  expect(scene.slam(player)).toBe(true);
  expect(scene.ward).toBeCloseTo(7.2);
  const spring = arena("spring", []).scene;
  spring.hp = 40;
  expect(spring.unleash(player)).toBe(true);
  expect(spring).toMatchObject({ hp: 75, ward: 4, charge: 0 });
});

it("finishes weakened targets with Crucible and awards loot only once", () => {
  const { scene, foes } = arena("forge");
  foes[0].hp = 100;
  scene.unleash(player);
  expect(foes[0].hp).toBe(20);
  const injured = arena("forge");
  injured.foes[0].hp = 101;
  injured.scene.unleash(player);
  expect(injured.foes[0].hp).toBe(61);
  const final = arena("forge");
  final.foes[0].hp = 1;
  final.foes[0].guardian = "Machines";
  final.scene.unleash(player);
  expect(final.scene.shards).toBe(4);
  expect(final.scene.message).toContain("+4 shards");
  final.scene.update(1, player);
  expect(final.scene.shards).toBe(4);
});

it("divides all three drone strikes among available targets", () => {
  for (const expected of [[66], [44, 22], [22, 22, 22, 0]]) {
    const { scene, foes } = arena(
      "swarm",
      expected.map((_, i) => i + 1)
    );
    scene.unleash(player);
    expect(losses(foes)).toEqual(expected);
  }
});

it("keeps the charge when a target is missing, too far, blocked or behind a wall", () => {
  for (const art of FUSIONS.filter(f => f.range)) {
    const { scene, foes, terrain } = arena(art.kind, [art.range + 1]);
    expect(scene.unleash(player)).toBe(false);
    foes[0].x--;
    expect(scene.unleash(player, i => i === tile + 1)).toBe(false);
    terrain.buildings[tile + 1] = 1;
    expect(scene.unleash(player)).toBe(false);
    expect(scene.charge).toBe(100);
    expect(scene.burst).toBeUndefined();
    expect(scene.message).toContain(art.name);
  }
});

it("earns one charge award per connecting attack or slam, including when there are echoes", () => {
  const { scene } = arena("comet", [1, 2]);
  scene.charge = 0;
  const blocked = () => true;
  expect(scene.attack(player, blocked, 0)).toBe(true);
  scene.update(scene.cooldown, player, blocked);
  expect(scene.charge).toBe(0);
  expect(scene.slam(player, i => i !== tile)).toBe(true);
  scene.update(scene.slamCooldown, player, blocked);
  expect(scene.charge).toBe(0);
  scene.attack(player);
  scene.update(scene.cooldown, player);
  expect(scene.charge).toBe(20);
  scene.slam(player);
  scene.update(scene.wave!.duration, player);
  expect(scene.charge).toBe(50);
  scene.equip(["Aura", "Alchemy"]);
  expect(scene.charge).toBe(50);
  scene.charge = 95;
  scene.attack(player);
  expect(scene.charge).toBe(100);
});

it("only rewards timed dodges and rejects unleashing during another animation", () => {
  const { scene, foes } = arena("eclipse");
  scene.charge = 0;
  scene.dodge(0);
  scene.update(DODGE_SECONDS, player);
  expect(scene.charge).toBe(0);
  scene.update(scene.dodgeCooldown, player);
  foes[0].windup = 0.2;
  foes[0].mode = "strike";
  scene.dodge(0);
  const before = scene.revision;
  scene.update(DODGE_SECONDS, player);
  expect(scene.charge).toBe(25);
  expect(scene.revision).toBeGreaterThan(before);
  scene.charge = 100;
  expect(scene.attack(player)).toBe(true);
  expect(scene.unleash(player)).toBe(false);
  scene.update(scene.cooldown, player);
  scene.slam(player);
  expect(scene.unleash(player)).toBe(false);
  expect(scene.charge).toBe(100);
});

it("loads pre-fusion worlds ready, validates stored charge and persists spending without replaying bursts", () => {
  const { scene, terrain } = arena("spring", []);
  const load = (value: unknown) => new Encounters(terrain, spawn, {}, value);
  scene.hp = 40;
  const { charge: _, ...legacy } = scene.snapshot();
  expect(load(legacy)).toMatchObject({ hp: 40, charge: 100 });
  scene.unleash(player);
  const saved = scene.snapshot();
  const restored = load(saved);
  expect(restored.snapshot()).toEqual(saved);
  expect(restored.burst).toBeUndefined();
  expect(restored.unleash(player)).toBe(false);
  for (const charge of [-1, 101, null, 1.2, "12"]) {
    expect(load({ ...saved, charge })).toMatchObject({ hp: 100, charge: 100 });
  }
});
