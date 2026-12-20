import { Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { Animal, Models } from "./beasts";
import { FORMS, FrontierHunt, SPECIES } from "./bestiary";
import { denTiles, Encounters } from "./encounters";
import { CHUNK, Expedition, Frontier } from "./frontier";
import { COLUMNS, ROWS, type Terrain } from "./terrain";

const size = COLUMNS * ROWS;
const plains = () =>
  ({
    seed: 31821,
    water: new Uint8Array(size),
    roads: new Uint8Array(size),
    buildings: new Uint8Array(size),
    biomes: new Uint8Array(size).fill(4),
    ground: new Float32Array(size).fill(32),
    fields: new Uint8Array(size)
  }) as Terrain;
const spawn = { x: 45.5, z: 62.5 };

it("limits the roster to six rigs and keeps fewer than half the original ordinary dens", () => {
  const land = plains();
  const oldDens = denTiles(land, spawn, {}, true);
  const scene = new Encounters(land, spawn);
  expect(SPECIES).toHaveLength(6);
  expect(new Set(scene.monsters.map(m => m.name))).toEqual(new Set(SPECIES.map(s => FORMS[s].name)));
  expect(scene.monsters.length).toBeLessThan(oldDens.size * 0.5);
  const retired = Array.from(oldDens).find(id => !scene.monsters.some(m => m.id === id))!;
  const original = scene.snapshot();
  const prior = {
    ...original,
    key: `1${original.key.slice(1)}`,
    shards: 21,
    wounds: [
      [scene.monsters[0].id, 0],
      [retired, 0]
    ]
  };
  const imported = new Encounters(land, spawn, {}, prior);
  expect(imported.shards).toBe(21);
  expect(imported.monsters[0].hp).toBe(0);
  expect(imported.snapshot().wounds).toEqual([[scene.monsters[0].id, 0]]);
});
it("builds six single skinned meshes with finite animated poses and valid weights", () => {
  const models = new Models();
  try {
    const dimensions = new Set<string>();
    for (const kind of SPECIES) {
      const model = models.get(kind);
      const creature = new Animal(model);
      const { mesh } = creature;
      const { geometry } = mesh;
      const size = geometry.boundingBox!.getSize(new Vector3());
      dimensions.add(
        size
          .toArray()
          .map(v => v.toFixed(2))
          .join("/")
      );
      expect(size.y).toBeGreaterThan(0.62);
      expect(mesh.isSkinnedMesh).toBe(true);
      const { skinIndex, skinWeight, position, normal } = geometry.attributes;
      expect(position.count).toBeLessThan(30000);
      let invalid = 0;
      for (let i = 0; i < position.count; i++) {
        if (
          Math.abs(skinWeight.getX(i) + skinWeight.getY(i) - 1) > 1e-5 ||
          skinIndex.getX(i) >= model.joints.length ||
          skinIndex.getY(i) >= model.joints.length ||
          !Number.isFinite(normal.getY(i) + position.getX(i))
        )
          invalid++;
      }
      expect(invalid).toBe(0);
      creature.pose(kind, 0.15, 1.1, 1, 0.95, 0, false);
      mesh.updateMatrixWorld(true);
      const jaw = mesh.skeleton.bones[model.jaw].rotation.x;
      for (let i = 0; i < position.count; i += 73)
        expect(Number.isFinite(mesh.getVertexPosition(i, new Vector3()).lengthSq())).toBe(true);
      creature.pose(kind, 0.15, 1.1, 1, 0, 0, false);
      expect(mesh.skeleton.bones[model.jaw].rotation.x).toBeLessThan(jaw);
      creature.dispose();
    }
    expect(dimensions.size).toBe(6);
  } finally {
    models.dispose();
  }
});
it("streams dry dens without duplicates, fights on signed coordinates and saves wounds separately", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v)
  });
  try {
    const land = plains();
    const trip = new Expedition(new Frontier(land, new Uint8Array(size)));
    trip.load("test");
    const encounter = new Encounters(land, spawn);
    const campaign = encounter.monsters;
    const expedition = new FrontierHunt(trip);
    const p = { x: -1003, z: -789 };
    expedition.update(p);
    expect(expedition.monsters.length).toBeGreaterThan(0);
    expect(expedition.monsters.length).toBeLessThanOrEqual(9 * 9);
    const kinds = new Set();
    for (let j = 0; j < 6; j++) {
      expedition.update({ x: p.x - j * CHUNK, z: p.z + CHUNK });
      const all = new Set();
      for (const m of expedition.monsters) {
        const tile = trip.field.at(m.x, m.z);
        expect(tile.water || tile.tree || tile.village || tile.road).toBeFalsy();
        all.add(`${m.x}/${m.z}`);
        kinds.add(m.species);
      }
      expect(all.size).toBe(expedition.monsters.length);
    }
    expect(kinds.size).toBe(6);
    const den = expedition.monsters[0].den!;
    trip.start(den);
    encounter.travel(trip);
    const foe = encounter.target(trip.location!)!;
    expect(foe.den).toEqual(den);
    const neverNative = () => {
      throw new Error("A frontier attack used a campaign tile");
    };
    expect(encounter.attack(den, neverNative)).toBe(true);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    const hp = foe.hp;
    trip.start({ x: p.x - 30000, z: p.z - 30000 });
    encounter.travel(trip);
    expect(encounter.monsters).not.toContain(foe);
    trip.start(den);
    encounter.travel(trip);
    expect(encounter.target(den)?.hp).toBe(hp);
    for (let j = 0; j < 12 && encounter.target(den)?.hp; j++) {
      encounter.update(0.75, den, neverNative);
      encounter.attack(den, neverNative);
    }
    expect(encounter.shards).toBeGreaterThan(0);
    const revisit = new FrontierHunt(trip);
    revisit.update(den);
    expect(revisit.monsters.find(m => m.den?.x === den.x && m.den.z === den.z)?.hp).toBe(0);
    expect(encounter.snapshot().wounds).toEqual([]);
    trip.home();
    encounter.travel(trip);
    expect(encounter.monsters).toBe(campaign);
  } finally {
    vi.unstubAllGlobals();
  }
});
