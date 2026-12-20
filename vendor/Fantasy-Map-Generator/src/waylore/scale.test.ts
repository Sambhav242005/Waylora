import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { bearingMark } from "./compass";
import { attackEffects, strikeCue, strikeRing, warnings } from "./effects";
import { CONTACT, type Encounters, MELEE_RANGE, type Wave, waveRadius } from "./encounters";
import type { Block } from "./figures";
import { CameraLead, cameraRig, clearSlope, FOOT_DISTANCE, FOOT_PIXELS, face, stride, worldMotion } from "./scale";
import { COLUMNS, ROWS } from "./terrain";

function tileWidth(distance: number) {
  const { elevation, focus } = cameraRig(distance);
  const camera = new PerspectiveCamera(54, 16 / 9, 0.09, 65);
  camera.position.set(0, elevation, distance);
  camera.lookAt(0, focus, 0);
  camera.updateMatrixWorld();
  return 2 * new Vector3(0.5, 0, 0).project(camera).x;
}

it("triples the projected width of the tile underfoot in both cameras", () => {
  expect(tileWidth(FOOT_DISTANCE) / tileWidth(14)).toBeCloseTo(3, 5);
  expect(FOOT_PIXELS).toBe(27);
});

it("lifts the camera over a terrace while leaving flat terrain unchanged", () => {
  expect(clearSlope(5, 0.7, 3, () => 0)).toBe(0);
  const lift = clearSlope(5, 0.7, 3, d => (d >= 2 ? 2 : 0));
  expect(0.7 + (3 + lift - 0.7) * 0.4).toBeCloseTo(2.22);
  expect(clearSlope(5, 0.7, 3, () => 40)).toBeCloseTo(5.75);
});

it("keeps walking distance independent of frame rate and takes the short turn across north", () => {
  expect(stride(0.4) + stride(0.8)).toBeCloseTo(stride(1.2));
  expect(stride(0)).toBe(0);
  expect(face(3.12, -3.12, 1 / 30)).toBeGreaterThan(3.12);
});

it("leads actual travel in screen space, recenters and leaves reduced motion still", () => {
  const lead = new CameraLead();
  for (let i = 0; i < 30; i++) lead.update(1 / 60, 0, 1 / 60, 0, false);
  expect(lead.x).toBeGreaterThan(0.02);
  expect(lead.x).toBeLessThan(0.05);
  expect(lead.y).toBe(0);
  for (let i = 0; i < 30; i++) lead.update(1 / 60, Math.PI / 2, -1 / 60, 0, false);
  expect(lead.x).toBeCloseTo(0, 3);
  expect(lead.y).toBeLessThan(-0.01);
  for (let i = 0; i < 90; i++) lead.update(1 / 60, 0, 0, 0, false);
  expect(lead.y).toBe(0);
  lead.update(1 / 30, 0, 1, 0, false);
  lead.update(1 / 30, 0, 1, 0, true);
  expect(lead.x).toBe(0);
  expect(lead.y).toBe(0);
});

it("tracks across north and keeps off-screen destinations inside the visible compass", () => {
  expect(bearingMark(7.75, 0.25, 408)).toEqual({ offset: 44, edge: "" });
  expect(bearingMark(0.25, -0.25, 408)).toEqual({ offset: -44, edge: "" });
  expect(bearingMark(0, 0, 95)).toEqual({ offset: 0, edge: "" });
  expect(bearingMark(0, 1, 408).edge).toBe("");
  for (const width of [95, 155, 408]) {
    const left = bearingMark(0, -3, width);
    const right = bearingMark(0, 3, width);
    expect(left.edge).toBe("left");
    expect(right.edge).toBe("right");
    expect(right.offset).toBeGreaterThan(0);
    expect(right.offset).toBeLessThanOrEqual(width * 0.34);
    expect(left.offset).toBe(-right.offset);
    expect(bearingMark(0, 4, width)).toEqual(left);
  }
});

it("rotates walk and dodge inputs together for each quarter turn", () => {
  expect(worldMotion(1, 1, 0)).toEqual({ forwards: 1, sideways: 1 });
  expect(worldMotion(1, 1, 1)).toEqual({ forwards: 1, sideways: -1 });
  expect(worldMotion(1, 1, 2)).toEqual({ forwards: -1, sideways: -1 });
  expect(worldMotion(1, 1, -1)).toEqual({ forwards: -1, sideways: 1 });
});

it("moves along the free camera's heading without changing speed", () => {
  const { forwards, sideways } = worldMotion(1, 0, 0.5);
  expect(forwards).toBeCloseTo(Math.SQRT1_2);
  expect(sideways).toBeCloseTo(-Math.SQRT1_2);
  expect(Math.hypot(forwards, sideways)).toBeCloseTo(1);
});
it("keeps incoming attacks on the right side of the screen as the camera turns and signals the dodge window", () => {
  const behind = strikeCue(0, 3, 0, 0.6);
  expect(behind.y).toBeGreaterThan(0);
  expect(behind.imminent).toBe(false);
  const rotated = strikeCue(0, 3, Math.PI / 2, 0.25);
  expect(rotated.x).toBeLessThan(0);
  expect(rotated.y).toBeCloseTo(0);
  expect(rotated.imminent).toBe(true);
  expect(Math.abs(rotated.x)).toBeLessThan(behind.y);
});

const flat = new Float32Array(COLUMNS * ROWS);
it("keeps a frontal warning above the helmet and contracts the ground ring in the same cue colour", () => {
  for (const extent of [23, 83, 175]) {
    const cue = strikeCue(0, -3, 0, 0.01, extent);
    expect(cue.y).toBeLessThan(-extent - 12);
    expect(Math.abs(cue.x)).toBeLessThan(0.01);
  }
  const early = strikeRing(0.9, "windup");
  const late = strikeRing(0.21, "dodge");
  expect(late.radius).toBeLessThan(early.radius);
  expect(late.color).toBe(warnings.dodge.color);
  expect(strikeRing(0.1, "covered").color).toBe(warnings.covered.color);
});

function render(options: Pick<Encounters, "cast" | "wave">) {
  const result: Parameters<Block>[] = [];
  attackEffects((...args) => result.push(args), options, flat);
  return result;
}

it("tracks the stun radius and echo on the ground, including at world edges", () => {
  for (const progress of [0.3, 0.6, 0.7, 0.9]) {
    const wave: Wave = {
      x: 0.5,
      z: 0.5,
      duration: 1,
      time: 1 - progress,
      powers: ["Summoning"],
      radius: 3,
      echo: progress >= 0.78
    };
    const frame = render({ wave });
    expect(frame.length).toBeGreaterThan(50);
    for (const [x, y, z] of frame) {
      expect(Number.isFinite(y)).toBe(true);
      expect(Math.hypot(x - wave.x, z - wave.z)).toBeLessThanOrEqual(waveRadius(wave) + 1e-5);
    }
  }
});

it("draws a close arc and distinct ranged attacks, with no effect after recovery", () => {
  const cast = {
    x: 5,
    z: 8,
    toX: 5,
    toZ: 5.6,
    duration: 1,
    time: 0.57,
    kind: "slash",
    hit: false,
    powers: ["Magic"]
  } satisfies NonNullable<Encounters["cast"]>;
  const sweep = render({ cast });
  expect(sweep.length).toBeGreaterThan(0);
  expect(Math.max(...sweep.map(([x, , z]) => Math.hypot(x - 5, z - 8)))).toBeCloseTo(MELEE_RANGE);
  const hit = render({ cast: { ...cast, hit: true } });
  expect(hit.length).toBeGreaterThan(sweep.length);
  const far = render({ cast: { ...cast, kind: "bolt", hit: true, toZ: 1 } });
  expect(far.some(([, , z]) => z < 5)).toBe(true);
  const bolt = render({ cast: { ...cast, kind: "bolt", time: 1 - CONTACT.bolt, toZ: 1 } });
  expect(bolt[0][2]).toBeCloseTo(1);
  expect(render({})).toEqual([]);
});
