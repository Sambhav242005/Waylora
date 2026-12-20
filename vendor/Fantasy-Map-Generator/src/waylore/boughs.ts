import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace, Vector3 } from "three";
import { scatter } from "./frontier";

// Two hand-grown sprays share an alpha atlas. The unpainted gaps between
// leaves let both the camera and the shadow pass see through the canopy.
export function foliageAtlas() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext("2d")!;
  ctx.lineCap = "round";
  function shoot(x: number, y: number, u: number, v: number, width: number, tint: number) {
    ctx.strokeStyle = `rgb(${tint},${tint},${tint * 0.87})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  function leaf(x: number, y: number, angle: number, r: number, tone: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-0.62 * r, -0.42 * r, -0.21 * r, -0.76 * r, 0, -r);
    ctx.bezierCurveTo(0.21 * r, -0.84 * r, 0.52 * r, -0.47 * r, 0, 0);
    ctx.fillStyle = `rgb(${tone * 0.93},${tone},${tone * 0.8})`;
    ctx.fill();
    shoot(0, 0, 0, -0.81 * r, 0.9, tone + 19);
    ctx.restore();
  }
  for (const pine of [false, true]) {
    const bottom = pine ? 1015 : 505;
    ctx.save();
    ctx.beginPath();
    ctx.rect(2, bottom - 500, 508, 505);
    ctx.clip();
    shoot(256, bottom, 256, bottom - 461, pine ? 5 : 6, 89);
    for (let b = 0; b < (pine ? 41 : 27); b++) {
      const t = b / (pine ? 41 : 27),
        side = b % 2 ? 1 : -1;
      const reach = (0.54 + scatter(b, 21, 49) * 0.46) * (pine ? 223 * (1 - t * 0.76) : 204 * Math.sqrt(1 - t * t));
      const x = 256,
        y = bottom - 22 - t * 384;
      const dx = side * reach,
        dy = -34 - 66 * (1 - t);
      shoot(x, y, x + dx, y + dy, pine ? 3 : 2.7, 116);
      const count = pine ? 30 : 11;
      for (let k = 1; k <= count; k++) {
        const f = k / count;
        const a = scatter(b, k, 57),
          d = scatter(b, k, 96);
        const px = x + f * dx,
          py = y + dy * f;
        const light = 123 + Math.round((d * 0.8 + t * 0.2) * 126);
        for (const dir of [-1, 1]) {
          if (pine) {
            const ex = px + side * (11 + 21 * d),
              ey = py + dir * (7 + 18 * a) - 9;
            shoot(px, py, ex, ey, 1.6 + a * 1.76, light);
          } else {
            if (scatter(k, b, dir * 201) < 0.08) continue;
            const ex = px + side * (4 + 8 * d),
              ey = py + dir * (8 + a * 10);
            shoot(px, py, ex, ey, 1.35, 121);
            leaf(ex, ey, side * (1.28 + dir * 1.08 + d * 0.41), 13 + 19 * scatter(k, dir * b, 19), light);
          }
        }
      }
    }
    ctx.restore();
  }
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const vertical = new Vector3(0, 1, 0);
const horizontal = new Vector3(1, 0, 0);
const tau = Math.PI * 2;
class Branches {
  readonly points: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];
  readonly colours: number[] = [];
  readonly weights: number[] = [];
  push(v: Vector3, u: number, t: number, light: number, flex = 0) {
    this.points.push(v.x, v.y, v.z);
    this.uv.push(u, t);
    this.colours.push(light, light, light);
    this.weights.push(flex);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.points, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
    g.setAttribute("bend", new Float32BufferAttribute(this.weights, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  // Rings share a frame along a curved limb. Tapering the final ring avoids
  // the open cuts visible when looking straight up into a crown.
  limb(path: Vector3[], base: number, tip: number, sides: number) {
    let axis: Vector3 | undefined;
    let distance = 0;
    const start = this.points.length / 3;
    for (let j = 0; j < path.length; j++) {
      const at = path[j],
        t = j / (path.length - 1);
      const tangent = path[Math.min(path.length - 1, j + 1)]
        .clone()
        .sub(path[Math.max(j - 1, 0)])
        .normalize();
      if (!axis) axis = (Math.abs(tangent.y) > 0.95 ? horizontal : vertical).clone();
      axis.addScaledVector(tangent, -axis.dot(tangent)).normalize();
      const binormal = new Vector3().crossVectors(tangent, axis).normalize();
      const radius = base + (tip - base) * t;
      if (j) distance += at.distanceTo(path[j - 1]);
      for (let k = 0; k <= sides; k++) {
        const a = (k * tau) / sides;
        const r = radius * (1 + 0.08 * Math.sin(3 * a + 2 * t));
        const pt = at
          .clone()
          .addScaledVector(axis, Math.cos(a) * r)
          .addScaledVector(binormal, Math.sin(a) * r);
        this.push(pt, k / sides, distance * 5, 0.94 + 0.21 * Math.cos(a * 3));
        if (!j || k === sides) continue;
        const p = start + (j - 1) * (sides + 1) + k,
          q = p + sides + 1;
        this.index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  }
  spray(point: Vector3, delta: Vector3, width: number, roll: number, oak: boolean, light: number) {
    const side = new Vector3().crossVectors(delta, vertical);
    if (side.lengthSq() < 0.000001) side.copy(horizontal);
    side.normalize().applyAxisAngle(delta.clone().normalize(), roll);
    const start = this.points.length / 3;
    for (const t of [0, 0.54, 1]) {
      const mid = point.clone().addScaledVector(delta, t);
      mid.y += width * 0.21 * Math.sin(t * Math.PI);
      for (const sign of [-1, 1]) {
        const p = mid.clone().addScaledVector(side, sign * width * (0.79 + 0.21 * t));
        this.push(p, sign * 0.49 + 0.5, (oak ? 0.5 : 0) + 0.006 + t * 0.488, light * (0.65 + t * 0.7), t * t * 0.006);
      }
    }
    for (const i of [start, start + 2]) this.index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }
}

// One deterministic tree per species, instanced with varied height, rotation
// and pigment. Near trees recursively fork into leaders, laterals and twigs.
// Distant trees retain the same trunk and principal branch angles.
export function treeModel(oak: boolean, near: boolean, seed: number) {
  const wood = new Branches(),
    crown = new Branches();
  const random = (i: number, k: number) => scatter(i, k, seed + (oak ? 978 : 647));
  const trunk = (y: number) => new Vector3(0.022 * Math.sin(y * 6) * y, y, 0.029 * Math.sin(y * 5.8) * y);
  const stem = Array.from({ length: 10 }, (_, i) => trunk(-0.09 + i * (oak ? 0.103 : 0.119)));
  wood.limb(stem, oak ? 0.037 : 0.024, 0.003, near ? 10 : 5);
  if (near)
    for (let i = 0; i < 6; i++) {
      const a = (tau * i) / 6;
      wood.limb(
        [
          trunk(0.115),
          new Vector3(0.033 * Math.sin(a), 0.013, 0.033 * Math.cos(a)),
          new Vector3(0.092 * Math.sin(a), -0.032, 0.092 * Math.cos(a))
        ],
        0.021,
        0.005,
        5
      );
    }
  function fork(from: Vector3, angle: number, span: number, lift: number, id: number, depth: number) {
    const dir = new Vector3(Math.sin(angle) * span, lift, Math.cos(angle) * span);
    const knee = from.clone().addScaledVector(dir, 0.49);
    knee.y -= span * 0.14;
    const end = from.clone().add(dir);
    const thickness = depth === 2 ? 0.014 : depth === 1 ? 0.008 : 0.004;
    if (near || depth === 2) wood.limb([from, knee, end], thickness, thickness * 0.48, depth === 2 ? 6 : 4);
    if (depth === 0 || !near) {
      const count = near ? 3 : 4;
      for (let j = 0; j < count; j++) {
        const yaw = angle + (j - (count - 1) / 2) * 0.92;
        const size = (near ? 0.152 : 0.295) * (0.82 + 0.35 * random(id, j + 2));
        const base = near ? end.clone().lerp(knee, random(id, j + 9) * 0.8) : knee.clone().lerp(end, 0.17);
        const rise = near ? 0.03 + 0.131 * random(id, j + 18) : 0.128 + 0.129 * random(id, j + 18);
        crown.spray(
          base,
          new Vector3(Math.sin(yaw) * size, rise, Math.cos(yaw) * size),
          size * 0.64,
          random(id, j + 7) * 2.74 - 1.37,
          true,
          1.09 + random(id, j + 56) * 0.93
        );
      }
      return;
    }
    for (let j = 0; j < 3; j++) {
      const yaw = angle + (j - 1) * (0.57 + 0.58 * random(id, j + 31)) + 0.27 * (random(id, j + 33) - 0.5);
      const base = j === 1 ? end : knee.clone().lerp(end, 0.15 + 0.57 * random(id, j + 13));
      fork(
        base,
        yaw,
        span * (0.48 + 0.22 * random(id, j + 77)),
        lift * (0.43 + random(id, j + 44) * 0.47) + 0.019,
        id * 4 + j + 1,
        depth - 1
      );
    }
  }
  if (oak) {
    for (let i = 0; i < 14; i++) {
      const t = i / 14,
        y = 0.217 + t * 0.545;
      const a = i * 2.39996 + 0.63 * random(i, 2);
      const span = (0.175 + 0.118 * random(i, 4)) * (1 - 0.71 * t * t);
      fork(trunk(y), a, span, 0.087 + 0.109 * random(i, 3), i + 1, 2);
    }
  } else {
    const count = 59;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count,
        y = 0.117 + t * 0.849;
      const a = i * 2.39996 + 0.28 * random(i, 1);
      const r = (0.28 + 0.146 * random(i, 6)) * (1.09 - t);
      const rise = -0.106 * (1 - t) + 0.031 + 0.056 * (random(i, 72) - 0.5);
      const base = trunk(y);
      const delta = new Vector3(Math.sin(a) * r, rise, Math.cos(a) * r);
      const mid = base.clone().addScaledVector(delta, 0.55);
      mid.y -= r * 0.097;
      if (near) wood.limb([base, mid, base.clone().addScaledVector(delta, 0.9)], 0.0065, 0.001, 4);
      crown.spray(base, delta, r * (near ? 0.41 : 0.64), random(i, 12) * 1.56 - 0.78, false, 1.32 + random(i, 2));
      if (near || i % 2 === 0)
        for (const side of [-1, 1]) {
          const off = base.clone().lerp(mid, 0.54);
          const twig = delta
            .clone()
            .multiplyScalar(0.72)
            .applyAxisAngle(vertical, side * 0.51);
          twig.y += 0.04;
          crown.spray(off, twig, r * 0.305, side * 0.87, false, 1.41 + random(i, 3));
        }
    }
  }
  return { wood: wood.geometry(), leaves: crown.geometry() };
}

// Separate masks for a divided fern frond and a cluster of slender reeds.
// The stem meets the soil at the UV origin of every curved strip.
export function frondAtlas() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  const colour = (n: number) => `rgb(${n * 0.96},${n},${n * 0.82})`;
  ctx.lineCap = "round";
  ctx.strokeStyle = colour(179);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 252);
  ctx.lineTo(128, 15);
  ctx.stroke();
  for (let i = 0; i < 19; i++)
    for (const side of [-1, 1]) {
      const t = i / 19;
      const y = 222 - i * 10.8 + side * 1.5;
      const reach = (108 - 85 * t * t) * (0.8 + scatter(i, side, 92) * 0.2) * side;
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.bezierCurveTo(128 + reach * 0.34, y - 12, 128 + reach * 0.6, y - 7, 128 + reach, y - 19);
      ctx.quadraticCurveTo(128 + reach * 0.72, y - 1, 128, y + 3);
      ctx.fillStyle = colour(171 + t * 58 + scatter(i, side, 781) * 31);
      ctx.fill();
      ctx.strokeStyle = colour(212);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.lineTo(128 + reach * 0.88, y - 14);
      ctx.stroke();
    }
  for (let i = 0; i < 26; i++) {
    const offset = 2 * scatter(i, 2, 81) - 1;
    const tip = 126 + offset * 112,
      start = 127 + offset * 68;
    const y = 276 + scatter(i, 7, 4) * 132;
    ctx.fillStyle = colour(134 + scatter(i, 8, 51) * 118);
    ctx.beginPath();
    ctx.moveTo(start - 3, 510);
    ctx.quadraticCurveTo(127 + offset * 98, 391, tip, y);
    ctx.quadraticCurveTo(131 + offset * 103, 400, start + 4, 510);
    ctx.fill();
    if (i % 4) continue;
    for (let j = 0; j < 10; j++) {
      ctx.fillStyle = colour(241 - j * 4);
      ctx.beginPath();
      ctx.ellipse(tip + Math.sin(j * 3.8) * 3, y + j * 2 - 9, 2, 4, Math.sin(j * 2.5) * 0.7, 0, tau);
      ctx.fill();
    }
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function understory(fern: boolean) {
  const g = new Branches();
  for (let i = 0; i < (fern ? 12 : 4); i++) {
    const angle = i * 2.39996;
    const x = Math.sin(angle),
      z = Math.cos(angle),
      width = fern ? 0.041 : 0.099;
    const size = 0.72 + 0.43 * scatter(i, 6, 91);
    const start = g.points.length / 3;
    for (let j = 0; j <= 4; j++) {
      const t = j * 0.25;
      const r = fern ? 0.009 + 0.178 * t * t : 0.021 + 0.098 * t * t;
      const y = fern ? 0.261 * t - (0.21 - 0.059 * (i % 3)) * t * t : 0.21 * t;
      for (const side of [-1, 1]) {
        const p = new Vector3(x * r + z * side * width, y, z * r - x * side * width).multiplyScalar(size);
        g.push(
          p,
          0.5 + 0.494 * side,
          (fern ? 0.5 : 0) + 0.004 + t * 0.492,
          0.62 + t * 1.25,
          t * t * (fern ? 0.014 : 0.042)
        );
      }
      if (j === 0) continue;
      const k = start + 2 * j - 2;
      g.index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  return g.geometry();
}
