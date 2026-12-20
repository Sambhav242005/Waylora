import {
  Matrix4,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  type Points,
  Scene,
  Vector3,
  Vector4,
  type WebGLRenderer
} from "three";
import { expect, it, vi } from "vitest";
import { treeModel, understory } from "./boughs";
import { Frontier } from "./frontier";
import { patchGeometry, RidgeGrid, refinePatch } from "./landscape";
import { Particles } from "./particles";
import { Meadow, periodic, poissonSquare, renderRatio, turbulence } from "./patterns";
import type { Terrain } from "./terrain";
import { currentField, mirrorView, Water } from "./water";

function wild(seed = 31821) {
  return new Frontier({ seed } as Terrain, new Uint8Array());
}

it("tiles the six octaves and stores independent height, turbulence and grit channels", () => {
  for (const n of [4, 8, 16, 32, 64, 128]) {
    for (const t of [-0.892, -0.01, 0, 0.46, 1.005]) {
      expect(periodic(t, 0.271, n, 71)).toBeCloseTo(periodic(t - 17, 3.271, n, 71), 10);
      const dx = 1e-6;
      expect(Math.abs(periodic(dx, t, n, 17) - periodic(-dx, t, n, 17))).toBeLessThan(1e-8);
    }
  }
  const a = turbulence(947, 32),
    b = turbulence(947, 32),
    c = turbulence(219, 32);
  expect(a.image.data).toEqual(b.image.data);
  expect(a.image.data).not.toEqual(c.image.data);
  const data = a.image.data as Uint8Array;
  for (let i = 0; i < 4; i++) {
    const channel = data.filter((_, j) => j % 4 === i);
    expect(Math.max(...channel) - Math.min(...channel)).toBeGreaterThan(83);
  }
  a.dispose();
  b.dispose();
  c.dispose();
});

it("keeps a Poisson exclusion radius across repeated negative and positive grass tiles", () => {
  const ps = poissonSquare(4, 0.35, 678, 4500);
  expect(ps.length).toBeGreaterThan(60);
  let minimum = Infinity;
  for (const [i, p] of ps.entries())
    for (let k = 0; k < i; k++) {
      const q = ps[k],
        dx = Math.abs(p.x - q.x),
        dz = Math.abs(p.z - q.z);
      minimum = Math.min(minimum, Math.hypot(Math.min(4 - dx, dx), Math.min(4 - dz, dz)));
    }
  expect(minimum).toBeGreaterThanOrEqual(0.35);
  const meadow = new Meadow(773);
  for (const i of [-17, -8, -1, 0, 7, 18]) {
    expect(meadow.at(i, 1)).toEqual(meadow.at(i + 8, -7));
    for (const p of meadow.at(i, 1))
      for (const q of meadow.at(i + 1, 1)) minimum = Math.min(minimum, Math.hypot(q.x + 1 - p.x, q.z - p.z));
  }
  expect(minimum).toBeGreaterThanOrEqual(0.118);
});

it("preserves tile heights, slopes and patch edges when refining land across signed chunks", () => {
  const field = wild(),
    span = 8,
    steps = 8;
  for (const a of [-17, 0, 399, -400, 628100]) {
    const b = -22;
    const base = patchGeometry(field, a, b, span);
    const dense = refinePatch(base, span, steps);
    const east = patchGeometry(field, a + 1, b, span);
    expect(refinePatch(base, span, 1)).toBe(base);
    const coords = dense.getAttribute("position");
    let error = 0;
    expect(dense.index?.count).toBe(6 * span * span * steps * steps);
    for (let k = 0; k < coords.count; k++) {
      const x = a * span + coords.getX(k),
        z = b * span + coords.getZ(k);
      error = Math.max(error, Math.abs(coords.getY(k) - field.height(x, z)));
    }
    expect(error).toBeLessThan(0.00001);
    for (let j = 0; j <= span; j++) {
      const k = steps * j * (steps * span + 1) + steps * span;
      const other = j * (span + 1);
      expect(coords.getY(k)).toBe(east.getAttribute("position").getY(other));
      expect(dense.getAttribute("normal").getY(k)).toBe(east.getAttribute("normal").getY(other));
    }
    dense.dispose();
    base.dispose();
    east.dispose();
  }
});
it("grows finite, seeded oak and pine branches and separates leaf masks in the atlas", () => {
  for (const oak of [true, false]) {
    const near = treeModel(oak, true, 157),
      far = treeModel(oak, false, 157);
    const other = treeModel(oak, true, 842);
    expect(near.wood.getAttribute("position").count).toBeGreaterThan(far.wood.getAttribute("position").count);
    expect(near.leaves.getAttribute("position").array).not.toEqual(other.leaves.getAttribute("position").array);
    for (const model of [near, far, other]) {
      for (const g of [model.wood, model.leaves]) {
        const count = g.getAttribute("position").count;
        expect(g.index?.array.every(index => index >= 0 && index < count)).toBe(true);
        expect(g.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
        expect(g.boundingSphere?.radius).toBeGreaterThan(0.25);
        g.dispose();
      }
      const uv = model.leaves.getAttribute("uv");
      expect(uv.array.every((n, k) => k % 2 === 0 || (oak ? n > 0.5 : n < 0.5))).toBe(true);
    }
  }
});

it("advects the same currents and foam when a signed streaming window moves", () => {
  const field = wild();
  const size = 96;
  const a = new Uint8Array(size * size * 4),
    b = new Uint8Array(a.length);
  currentField(field, -200, -120, a);
  currentField(field, -184, -120, b);
  for (let z = 0; z < size; z++) {
    const from = z * size * 4;
    expect(a.slice(from + 64, from + size * 4)).toEqual(b.slice(from, from + size * 4 - 64));
  }
});

it("projects the true mirror image on the plane and clips the submerged half even in portrait", () => {
  for (const [w, h] of [
    [1440, 900],
    [390, 844]
  ]) {
    const camera = new PerspectiveCamera(58, w / h, 0.019, 300);
    camera.position.set(-191, 2, -178);
    camera.lookAt(-192, 0.4, -183);
    camera.setViewOffset(w, h, 0, h > w ? 43 : 0, w, h);
    const reflected = new PerspectiveCamera(),
      vp = new Matrix4();
    expect(mirrorView(camera, reflected, vp)).toBe(true);
    expect(reflected.position.y).toBe(-camera.position.y);
    for (const y of [0, 1.2, 3.4]) {
      const p = new Vector3(-191.9, -y, -185.7).project(camera);
      const q = new Vector4(-191.9, y, -185.7, 1).applyMatrix4(vp);
      // A mirror view reverses one screen axis relative to the original.
      expect(q.x / q.w).toBeCloseTo(-p.x, 5);
      expect(q.y / q.w).toBeCloseTo(p.y, 5);
      expect(q.z / q.w).toBeGreaterThan(-1);
    }
    const below = new Vector4(-191.9, -0.22, -185.7, 1).applyMatrix4(vp);
    expect(below.z / below.w).toBeLessThan(-1);
  }
});

it("reuses one bounded particle pool and keeps precipitation near the camera after teleports", () => {
  const scene = new Scene(),
    texture = turbulence(77, 16);
  const fx = new Particles(scene, 441, texture, { value: 0 });
  const cloud = scene.children[0] as Points;
  expect(cloud.isPoints).toBe(true);
  const geo = cloud.geometry,
    coords = geo.getAttribute("position"),
    data = geo.getAttribute("particle");
  const lamps = [new PointLight(), new PointLight()];
  fx.update(new Vector3(), 54, 0.6, 500, "high", lamps, [{ x: 1, y: 3, z: -2 }]);
  expect(geo.drawRange.count).toBeGreaterThan(420);
  const original = coords.array.slice(0, geo.drawRange.count * 3);
  fx.update(new Vector3(), 56, 0.6, 500, "high", lamps, [{ x: 1, y: 3, z: -2 }]);
  expect(coords.array.slice(0, geo.drawRange.count * 3)).not.toEqual(original);
  for (const temperature of [-3, 24]) {
    const eye = new Vector3(-1490.5, 7.12, 1860.75);
    fx.update(eye, 1000, 0.5, 750, "high", [], [], { temperature, rain: 0.2 });
    expect(geo.drawRange.count).toBeLessThan(coords.count);
    expect(geo.drawRange.count).toBeGreaterThan(1000);
    expect(data.getZ(0)).toBe(temperature < 0 ? 4 : 3);
    let d = 0;
    for (let i = 0; i < geo.drawRange.count; i++)
      d = Math.max(d, Math.abs(coords.getX(i) - eye.x), Math.abs(coords.getZ(i) - eye.z));
    expect(d).toBeLessThanOrEqual(8);
    expect(coords).toBe(geo.getAttribute("position"));
  }
  fx.dispose();
  texture.dispose();
  expect(scene.children.length).toBe(0);
});

it("finds dry, repeatable shore and forest locations on the current world", () => {
  for (const seed of [31821, 77, 11603]) {
    const field = wild(seed);
    const shore = field.viewpoint("shore"),
      grove = field.viewpoint("grove");
    expect(shore).toEqual(field.viewpoint("shore"));
    expect(grove).toEqual(field.viewpoint("grove"));
    expect(field.height(shore.x, shore.z)).toBeGreaterThan(0);
    expect(field.height(shore.x, shore.z - 3)).toBeLessThan(0);
    expect(field.height(grove.x, grove.z)).toBeGreaterThan(0);
    const cover = field.generate(Math.floor(grove.x), Math.floor(grove.z));
    expect([6, 9]).toContain(cover.biome);
    expect(cover.tree).toBe(0);
    const pass = field.viewpoint("pass");
    const high = field.height(pass.x, pass.z);
    expect(high).toBeGreaterThanOrEqual(9);
    expect(field.height(pass.x, pass.z + 2) - high).toBeLessThan(0.45);
    expect(field.viewpoint("pass")).toEqual(pass);
  }
});
it("reuses ridge strips on a westward step and matches a cold generation bit for bit", () => {
  const field = wild(),
    cached = new RidgeGrid();
  const warm = new PlaneGeometry(480, 480, 240, 240);
  const cold = new PlaneGeometry(480, 480, 240, 240);
  const lookup = vi.spyOn(field, "generate");
  cached.update(field, -432, -528, warm);
  const first = lookup.mock.calls.length;
  lookup.mockClear();
  cached.update(field, -464, -496, warm);
  expect(lookup.mock.calls.length).toBeLessThan(first * 0.3);
  new RidgeGrid().update(field, -464, -496, cold);
  for (const attr of ["normal", "position"]) {
    const actual = warm.getAttribute(attr).array,
      expected = cold.getAttribute(attr).array;
    expect(actual.every((n, i) => n === expected[i] && Number.isFinite(n))).toBe(true);
  }
  lookup.mockRestore();
  warm.dispose();
  cold.dispose();
});

it("keeps the bind points rooted and tips flexible on both ground-cover masks", () => {
  for (const fern of [false, true]) {
    const plants = understory(fern);
    const position = plants.getAttribute("position"),
      bend = plants.getAttribute("bend"),
      uv = plants.getAttribute("uv");
    for (let i = 0; i < position.count; i++) {
      expect(uv.getY(i) > 0.5).toBe(fern);
      if (position.getY(i) === 0) expect(bend.getX(i)).toBe(0);
      else expect(bend.getX(i)).toBeGreaterThan(0);
    }
    plants.dispose();
  }
});
it("never leaves the primary renderer pointed at the mirror after an interrupted reflection", () => {
  const point = new Vector3(-172.5, 0.19, -77.5);
  const noise = turbulence(9, 16),
    water = new Water(wild(), noise, { value: 0 }, point);
  water.update(point.x, point.z, 0, 0);
  const scene = new Scene(),
    camera = new PerspectiveCamera(56, 1.6, 0.019, 300);
  scene.add(water.mesh);
  camera.position.set(point.x, 1, point.z + 2);
  camera.lookAt(point);
  const target = { name: "world" };
  let active: unknown = target;
  const render = vi.fn(() => {
    expect(water.mesh.visible).toBe(false);
    expect(active).not.toBe(target);
    throw new Error("stop test mirror");
  });
  const renderer = {
    domElement: { width: 1024, height: 640 },
    shadowMap: { autoUpdate: true },
    extensions: { has: () => false },
    getRenderTarget: () => active,
    setRenderTarget: (t: unknown) => {
      active = t;
    },
    render
  } as unknown as WebGLRenderer;
  water.reflect(renderer, scene, camera, "fast");
  expect(render).not.toHaveBeenCalled();
  expect(() => water.reflect(renderer, scene, camera, "balanced")).toThrow("stop test mirror");
  expect(water.mesh.visible).toBe(true);
  expect(renderer.shadowMap.autoUpdate).toBe(true);
  expect(active).toBe(target);
  noise.dispose();
  water.dispose();
  expect(scene.children).toHaveLength(0);
});
it("fits the colour and depth buffers on small screens and 4K monitors", () => {
  expect(renderRatio("balanced", 390, 844, 3)).toBe(1);
  expect(renderRatio("high", 1440, 900, 2)).toBe(1.25);
  expect(renderRatio("fast", 1440, 900, 1)).toBe(0.8);
  const display = 3840 * 2160;
  const high = renderRatio("high", 3840, 2160, 2);
  expect(display * high ** 2).toBeLessThanOrEqual(3_800_001);
  expect(high).toBeGreaterThan(renderRatio("balanced", 3840, 2160, 2));
  expect(renderRatio("balanced", 3840, 2160, 2)).toBeGreaterThan(renderRatio("fast", 3840, 2160, 2));
});
