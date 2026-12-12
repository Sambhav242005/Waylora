import { expect, it } from "vitest";
import { type Block, traveller } from "./figures";
import { TRAVELLER_SCALE } from "./scale";
import { frontage, house, monument, tree } from "./scenery";

function blocks(draw: (box: Block) => void) {
  const result: Parameters<Block>[] = [];
  draw((...args) => result.push(args));
  return result;
}

function bounds(parts: Parameters<Block>[]) {
  let xEdge = 0,
    top = 0,
    zEdge = 0;
  for (const [x, y, z, w, h, d, , pitch = 0, roll = 0] of parts) {
    const rolled = Math.abs(Math.sin(roll)) * w + Math.abs(Math.cos(roll)) * h;
    xEdge = Math.max(xEdge, Math.abs(x) + (Math.abs(Math.cos(roll)) * w + Math.abs(Math.sin(roll)) * h) / 2);
    top = Math.max(top, y + (Math.abs(Math.cos(pitch)) * rolled + Math.abs(Math.sin(pitch)) * d) / 2);
    zEdge = Math.max(zEdge, Math.abs(z) + (Math.abs(Math.cos(pitch)) * d + Math.abs(Math.sin(pitch)) * rolled) / 2);
  }
  return { xEdge, top, zEdge };
}

const seeds = Array.from({ length: 64 }, (_, i) => (i + 0.5) / 64);

it("fits the traveller through the front doors and keeps awnings and steps within the lot", () => {
  const player = bounds(blocks(box => traveller(box, 0, "#123456", "#abcdef")));
  for (const city of [false, true])
    for (const n of seeds) {
      const home = blocks(box => house(box, n, city, 0));
      const { xEdge, zEdge, top } = bounds(home);
      const door = home.find(([, y, z, w, h, d]) => y - h / 2 < 0.02 && z > 0.25 && d < 0.04 && w > 0.3);
      expect(door?.[3]).toBeGreaterThan(2 * player.xEdge * TRAVELLER_SCALE);
      expect(door?.[4]).toBeGreaterThan(Math.max(0.57, player.top * TRAVELLER_SCALE));
      expect(top).toBeGreaterThan(2.4 * player.top * TRAVELLER_SCALE);
      expect(Math.max(xEdge, zEdge)).toBeLessThanOrEqual(0.5);
      expect(home.length).toBeLessThanOrEqual(90);
      expect(blocks(box => house(box, n, city)).length).toBeLessThanOrEqual(16);
    }
});

it("varies roof profiles, wall colours and storeys, preserving the house when distant", () => {
  for (const city of [false, true]) {
    const profiles = new Set<string>(),
      paints = new Set<string>();
    for (const n of seeds) {
      const home = blocks(box => house(box, n, city));
      const close = blocks(box => house(box, n, city, 1));
      const [, , , , eave, , paint] = home[0];
      const roof = home.filter(([, y]) => y > eave + 0.14);
      const profile = roof.map(([, , , w, , d]) => [w > 0.68, d > 0.48]);
      profiles.add(JSON.stringify(profile));
      paints.add(paint);
      expect(close[0]).toEqual(home[0]);
    }
    expect(profiles.size).toBeGreaterThanOrEqual(5);
    expect(paints.size).toBeGreaterThanOrEqual(5);
  }
  expect(blocks(box => house(box, 0, false))[0][4]).toBeLessThan(blocks(box => house(box, 0, true))[0][4]);
});

it("orients the front door toward a road without wrapping across map edges", () => {
  for (const [turn, road] of [7, 5, 1, 3].entries()) {
    const roads = new Uint8Array(9);
    roads[road] = 1;
    expect(frontage(4, roads, 3, 0.88)).toBeCloseTo((turn * Math.PI) / 2);
  }
  const edge = new Uint8Array(9);
  edge[3] = 1;
  expect(frontage(2, edge, 3, 0.25)).toBe(0);
  edge[2] = 1;
  expect(frontage(3, edge, 3, 0.75)).toBe(0);
});

it("keeps all five plant families well below the castle towers", () => {
  const castle = bounds(blocks(box => monument(box, true)));
  expect(castle.top).toBeCloseTo(5.85, 1);
  expect(castle.xEdge).toBeLessThan(2.12);
  for (let kind = 1; kind <= 5; kind++) {
    const heights = seeds.map(n => bounds(blocks(box => tree(box, kind, n, 2))).top);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(1.2);
    expect(Math.max(...heights)).toBeLessThan(Math.min(2.45, castle.top / 2));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.45);
  }
});

it("animates foliage, shop cloth, chimney smoke and landmarks while their bases stay put", () => {
  const models = [
    (box: Block, t: number) => tree(box, 1, 0.4, t),
    (box: Block, t: number) => house(box, 0.2, true, t),
    (box: Block, t: number) => house(box, 0, false, t),
    (box: Block, t: number) => monument(box, true, t),
    (box: Block, t: number) => monument(box, false, t)
  ];
  for (const draw of models) {
    const first = blocks(box => draw(box, 0));
    const next = blocks(box => draw(box, 0.35));
    expect(first[0]).toEqual(next[0]);
    expect(first).not.toEqual(next);
    expect(first).toEqual(blocks(box => draw(box, 0)));
  }
});
