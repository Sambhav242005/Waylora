import { expect, it, vi } from "vitest";
import { Encounters } from "./encounters";
import type { Shrine } from "./sanctuaries";
import { bearingTo, nearShrine, ShrineTrail, shrineState, warden } from "./shrine-hunt";
import { COLUMNS, cellAt, ROWS } from "./terrain";

const start = cellAt(5, 5);
const altar = { tile: start + 10, guardian: start + 9, power: "Magic", name: "The Pale Orrery" } satisfies Shrine;
const spawn = { x: 5.5, z: 5.5 };
const size = COLUMNS * ROWS;
const land = {
  seed: 23,
  ground: new Float32Array(size),
  biomes: new Uint8Array(size),
  fields: new Uint8Array(size),
  water: new Uint8Array(size).fill(1),
  roads: new Uint8Array(size),
  buildings: new Uint8Array(size)
};
land.water.fill(0, start, altar.tile + 1);
land.water.fill(0, start + COLUMNS, altar.tile + COLUMNS + 1);

it("reuses an open trail and recomputes on world changes, including after a full closure", () => {
  const blocked = vi.fn((_i: number) => false);
  const trail = new ShrineTrail(altar, land);
  const first = trail.from(start, 1, blocked);
  expect(first).toHaveLength(11);
  blocked.mockClear();
  expect(trail.from(start + 1, 1, blocked)).toEqual(first.slice(1));
  expect(blocked).not.toHaveBeenCalled();
  blocked.mockImplementation(i => i === start + 5);
  const rerouted = trail.from(start + 1, 2, blocked);
  expect(rerouted).not.toContain(start + 5);
  expect(rerouted).toContain(start + 5 + COLUMNS);
  blocked.mockReturnValue(true);
  expect(trail.from(start + 1, 3, blocked)).toEqual([]);
  blocked.mockClear();
  expect(trail.from(start + 1, 3, blocked)).toEqual([]);
  expect(blocked).not.toHaveBeenCalled();
  blocked.mockReturnValue(false);
  expect(trail.from(start, 4, blocked)).toEqual(first);
});

it("tracks guarded, ready and claimed states across a save and limits prompts to nearby unclaimed sites", () => {
  const options = { shrines: [altar] };
  const scene = new Encounters(land, spawn, options);
  const close = { x: 14.5, z: 5.5 };
  expect(bearingTo(altar, spawn)).toBe("10 tiles E");
  expect(bearingTo(altar, close)).toBe("1 tile E");
  expect(bearingTo(altar, { x: 15.5, z: 5.5 })).toBe("Here");
  expect(bearingTo(altar, { x: 16.5, z: 6.5 })).toBe("1 tile NW");
  expect(nearShrine(scene, spawn)).toBeUndefined();
  expect(nearShrine(scene, close)).toBe(altar);
  expect(shrineState(scene, altar)).toBe("guarded");
  warden(scene, altar)!.hp = 0;
  expect(shrineState(scene, altar)).toBe("ready");
  expect(scene.claim(altar, close)).toBe(true);
  const restored = new Encounters(land, spawn, options, scene.snapshot());
  expect(shrineState(restored, altar)).toBe("claimed");
  expect(nearShrine(restored, close)).toBeUndefined();
});
