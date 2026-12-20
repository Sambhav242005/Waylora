import { POWER_INFO } from "./encounters";
import type { Block } from "./figures";
import type { Fusion, FusionBurst, FusionKind } from "./fusion";
import { cellAt, inside } from "./terrain";

const tau = 2 * Math.PI;
const ice = "#fffde6";
const ink = "#202039";
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const lift = (t: number) => 4 * t * (1 - t);
type Point = { x: number; z: number };

// One choreography for both cameras. Heights here are relative to the ground.
function particles(box: Block, burst: FusionBurst, unbounded = false) {
  const { art, time, duration, targets } = burst;
  if (time <= 0 || duration <= 0 || !targets.length) return;
  const t = clamp(1 - time / duration);
  const spin = t * tau;
  const fade = clamp((time / duration) * 4);
  const main = POWER_INFO[art.powers[0]].color;
  const accent = POWER_INFO[art.powers[1]].color;
  const first = targets[0];
  const block: Block = (x, y, z, w, h, d, color, pitch = 0, roll = 0) => {
    if ((unbounded || inside(x, z)) && Math.min(w, h, d) > 0)
      box(x, y, z, w * fade, h * fade, d * fade, color, pitch, roll);
  };
  const spark = (x: number, y: number, z: number, size: number, color: string) =>
    block(x, y, z, size, size, size, color, spin, spin * 0.5);
  const halo = (p: Point, r: number, y: number, color: string, n = 32) => {
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n + spin;
      const w = i % 4 ? 0.079 : 0.123;
      block(p.x + r * Math.cos(a), y, p.z + r * Math.sin(a), w, 0.055, w, i % 4 ? color : ice);
    }
  };
  const spray = (p: Point, progress: number, color: string, n = 22) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      const r = 0.18 + progress * (0.55 + (i % 4) * 0.27);
      const y = 0.14 + lift(progress) * (0.35 + (i % 5) * 0.22);
      spark(p.x + r * Math.sin(a), y, p.z + r * Math.cos(a), 0.105 * (1 - progress), i % 3 ? color : ice);
    }
  };

  // Show both colors converging by the caster even when the target is off camera.
  if (art.range && t < 0.58) {
    const angle = Math.atan2(first.z - burst.z, first.x - burst.x);
    for (let i = 0; i < 13; i++) {
      const u = (t - 0.012 * i) / 0.43;
      if (u < 0 || u > 1) continue;
      const reach = 0.67 + 0.29 * u;
      for (const side of [-1, 1]) {
        const a = angle + side * (1 - u) ** 2 * Math.PI;
        const size = (0.118 - i * 0.007) * clamp((1 - u) * 5);
        spark(
          burst.x + reach * Math.cos(a),
          0.15 + u * 0.5 + 0.19 * lift(u),
          burst.z + reach * Math.sin(a),
          size,
          side < 0 ? main : accent
        );
      }
    }
  }

  switch (art.kind) {
    case "eclipse": {
      // Two tipped orbits close around a dark star, then leave a ward on the caster.
      const y = 1.48 - 0.88 * t;
      const core = 0.35 + 0.24 * lift(t);
      block(first.x, y, first.z, core, core, core, ink, spin, spin / 2);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 38; i++) {
          const a = (i * tau) / 38 + side * spin;
          const r = 1.03 - 0.57 * t;
          const size = i % 5 ? 0.09 : 0.138;
          spark(
            first.x + r * Math.cos(a),
            y + 0.48 * side * Math.sin(a),
            first.z + r * Math.sin(a),
            size,
            i % 5 === 0 ? ice : side > 0 ? main : accent
          );
        }
      }
      halo(burst, 0.48 + 0.2 * lift(t), 0.12 + 0.6 * t, accent);
      if (t > 0.55) spray(first, (t - 0.55) / 0.45, main);
      break;
    }
    case "arc": {
      let from: Point = burst;
      for (const [index, to] of targets.entries()) {
        const head = clamp((t + 0.04) * 5 - index * 0.74);
        if (!head) break;
        const dx = to.x - from.x,
          dz = to.z - from.z;
        const angle = Math.atan2(dz, dx);
        const steps = Math.min(96, 12 + Math.ceil(Math.hypot(dx, dz) * 9));
        const phase = Math.floor(t * 13) * 2.3 + index;
        for (let i = 0; i <= steps * head; i++) {
          const u = i / steps;
          const ripple = Math.asin(Math.sin(phase + u * 23)) * lift(u);
          const sideways = ripple * 0.14;
          const x = from.x + u * dx - Math.sin(angle) * sideways;
          const z = from.z + u * dz + Math.cos(angle) * sideways;
          const y = 0.54 + lift(u) * 0.25 + ripple * 0.19;
          spark(x, y, z, 0.109, i % 4 === 1 ? ice : main);
          if (i % 3 === 0) spark(x, y + 0.19, z + 0.065, 0.071, accent);
        }
        if (head === 1) halo(to, 0.35 + 0.26 * t, 0.17, accent, 15);
        from = to;
      }
      break;
    }
    case "bloom":
    case "grove": {
      const thorns = art.kind === "grove";
      for (const p of targets) {
        for (let i = 0; i < 50; i++) {
          const a = (tau * i) / 50;
          const spread = 0.52 + 0.48 * lift(t);
          const radius = thorns ? 0.49 + 0.11 * Math.sin(3 * a) : spread * (0.62 + 0.28 * Math.sin(6 * a));
          const angle = thorns ? 3 * a + spin : a + spin * 0.23;
          const x = p.x + radius * Math.sin(angle),
            z = p.z + radius * Math.cos(angle);
          const y = thorns ? 0.06 + i * 0.035 * clamp(2.1 * t + 0.15) : 0.18 + 0.49 * radius;
          if (thorns && i % 4 === 0) block(x, y, z, 0.13, 0.26, 0.13, accent, angle, spin);
          else spark(x, y, z, thorns ? 0.12 : 0.146, i % 7 === 0 ? ice : thorns || radius < 0.5 ? main : accent);
        }
        for (let i = 0; i < 17; i++) {
          const k = clamp(t * 1.5 - i * 0.03);
          const x = p.x + (burst.x - p.x) * k,
            z = p.z + (burst.z - p.z) * k;
          spark(
            x,
            0.5 + 0.75 * lift(k),
            z + 0.12 * Math.sin(k * 16),
            0.14 - i * 0.005,
            i < 3 ? ice : i % 3 === 0 ? main : accent
          );
        }
      }
      break;
    }
    case "comet": {
      const fall = clamp(t / 0.47);
      const impact = clamp((t - 0.47) / 0.53);
      halo(first, 1.07 - 0.76 * fall + 1.52 * impact, 0.105, main);
      for (let i = 24; i >= 0; i--) {
        const u = clamp((t - i * 0.009) / 0.47);
        const r = 1 - u * u;
        if (!r) continue;
        const size = i === 0 ? 0.4 : 0.246 - 0.008 * i;
        spark(first.x + r * 1.28, 0.4 + r * 3.24, first.z - r * 0.85, size, i === 0 ? ice : i % 3 ? accent : main);
      }
      if (impact) spray(first, impact, accent, 48);
      break;
    }
    case "bastion": {
      const radius = 0.66 + 0.32 * lift(t);
      for (let i = 0; i < 12; i++) {
        const angle = (tau * i) / 12;
        const x = burst.x + radius * Math.cos(angle),
          z = burst.z + radius * Math.sin(angle);
        const h = (i % 2 ? 0.43 : 0.92) * clamp((t + 0.05) * 4);
        block(x, h / 2, z, 0.2, h, 0.2, accent);
        block(x, h + 0.04, z, 0.27, 0.1, 0.27, main);
        if (!(i % 2)) spark(x, h + 0.14 + 0.13 * lift(t), z, 0.11, ice);
      }
      halo(burst, radius + 0.19, 0.08 + 0.12 * lift(t), main, 44);
      break;
    }
    case "spring": {
      for (let i = 0; i < 9; i++) {
        const angle = spin / 3 + (tau * i) / 9;
        for (let j = 0; j < 12; j++) {
          const u = (t + j / 12) % 1;
          const r = 0.18 + u * 0.93;
          spark(
            burst.x + r * Math.cos(angle),
            0.16 + lift(u) * 1.12,
            burst.z + r * Math.sin(angle),
            0.044 + 0.063 * u,
            j % 3 ? accent : main
          );
        }
        if (i % 3 === 0) {
          const x = burst.x + Math.cos(angle) * 0.71,
            z = burst.z + Math.sin(angle) * 0.71;
          const y = 0.58 + 1.2 * t;
          block(x, y, z, 0.31, 0.078, 0.078, ice);
          block(x, y, z, 0.078, 0.31, 0.078, ice);
          block(x, y, z, 0.078, 0.078, 0.31, ice);
        }
      }
      halo(burst, 1.16, 0.1, main);
      break;
    }
    case "choir": {
      for (const [i, p] of targets.entries()) {
        const hover = 1.3 + 0.24 * Math.sin(spin + i);
        const flap = Math.sin(spin * 3 + i);
        spark(p.x, hover, p.z, 0.22, ice);
        for (const side of [-1, 1]) {
          for (let j = 1; j <= 5; j++) {
            const offset = side * j * 0.12;
            const h = hover + flap * j * 0.066;
            block(
              p.x + offset,
              h,
              p.z + offset * 0.53,
              0.12,
              0.14 + 0.042 * (5 - j),
              0.13,
              j > 3 ? main : accent,
              0,
              flap * side * 0.3
            );
          }
        }
        halo(p, 0.36 + 0.33 * t, hover + 0.31, main, 18);
      }
      halo(burst, 0.55 + 1.25 * t, 0.09, accent, 40);
      break;
    }
    case "forge": {
      const heat = clamp(t / 0.42);
      const blow = clamp((t - 0.42) / 0.58);
      for (let i = 0; i < 8; i++) {
        const a = (tau * i) / 8;
        const r = 1.19 - heat * 0.79;
        const x = first.x + r * Math.cos(a),
          z = first.z + r * Math.sin(a);
        const h = 0.17 + 0.98 * lift(heat) + 0.14 * blow;
        block(x, h / 2, z, 0.23, h, 0.23, main);
        block(x, h, z, 0.25, 0.09, 0.25, accent);
      }
      if (blow) {
        block(first.x, 0.85, first.z, 0.16, 1.68, 0.16, ice);
        spray(first, blow, main, 46);
        halo(first, 0.5 + 1.11 * blow, 0.14, accent);
      }
      break;
    }
    case "swarm": {
      for (let drone = 0; drone < 3; drone++) {
        const to = targets[drone % targets.length];
        for (let j = 13; j >= 0; j--) {
          const u = t - j * 0.013;
          if (u < 0) continue;
          const k = clamp(u * 2.3);
          const a = tau * (u * 1.42 + drone / 3);
          const x = burst.x + (to.x - burst.x) * k + Math.cos(a) * 0.68;
          const z = burst.z + (to.z - burst.z) * k + Math.sin(a) * 0.68;
          const y = 0.75 + 0.24 * Math.cos(a * 2) + 0.57 * lift(k);
          if (j) spark(x, y, z, 0.12 - j * 0.006, j % 3 ? accent : ice);
          else {
            block(x, y, z, 0.26, 0.2, 0.25, main, 0, a);
            block(x, y + 0.12, z, 0.12, 0.08, 0.12, ice);
            for (const side of [-1, 1]) {
              block(
                x + 0.22 * side,
                y + 0.052 * Math.sin(t * 49),
                z,
                0.17,
                0.065,
                0.18,
                accent,
                0,
                side * Math.sin(t * 49)
              );
            }
          }
        }
      }
      break;
    }
  }
}

export function fusionEffects(
  box: Block,
  burst: FusionBurst,
  levels: Float32Array | ((x: number, z: number) => number)
) {
  particles(
    (x, y, z, w, h, d, color, pitch, roll) =>
      box(x, (typeof levels === "function" ? levels(x, z) : levels[cellAt(x, z)]) + y, z, w, h, d, color, pitch, roll),
    burst,
    typeof levels === "function"
  );
}

export function drawFusion(
  ctx: CanvasRenderingContext2D,
  burst: FusionBurst,
  originX: number,
  originY: number,
  scale: number
) {
  ctx.save();
  particles((x, y, z, w, h, d, color) => {
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round((d + 0.45 * h) * scale));
    const left = Math.round(originX + x * scale - width / 2);
    const top = Math.round(originY + (z - y * 0.6) * scale - height / 2);
    ctx.fillStyle = color;
    ctx.fillRect(left, top, width, height);
  }, burst);
  ctx.restore();
}

// # and + pick out the two disciplines on a thirteen-pixel field.
const glyphs: Record<FusionKind, string[]> = {
  eclipse: [
    "......+......",
    "....#####....",
    "..###...###..",
    "..##..+...#..",
    ".##...++...#.",
    ".##..++++..#.",
    "+##.++++++.#+",
    ".##..++++..#.",
    ".###..++...#.",
    "..###.+...#..",
    "..####..###..",
    "....#####....",
    "......+......"
  ],
  arc: [
    "......##.....",
    ".....###..+..",
    "..+.###..+++.",
    "...###....+..",
    "..####.......",
    ".##########..",
    "..+...####...",
    ".....####..+.",
    "....####..++.",
    "...####...+..",
    "...###.......",
    "..##.........",
    "..#.........."
  ],
  bloom: [
    "......#......",
    "..++..#..++..",
    ".+++.+#+.+++.",
    "..++.###.++..",
    "....+###++...",
    ".++.##.##.++.",
    "###.##.##.###",
    ".++.#####.++.",
    "....+###++...",
    "..++.###.++..",
    ".+++.+#+.+++.",
    "..++..#..++..",
    "......#......"
  ],
  comet: [
    "...........+#",
    ".........+##.",
    "......+.###.+",
    ".....+.###.+.",
    ".....####.+..",
    "..+++###....+",
    ".++#+++...++.",
    "+.###.++.++..",
    "+#####++.....",
    "+.###.+..+...",
    ".++#++.++....",
    "..+++........",
    "............."
  ],
  bastion: [
    "......#......",
    "...#######...",
    ".###.+++.###.",
    ".#.+++.+++.#.",
    ".#.+++.+++.#.",
    ".#....#....#.",
    ".#.+++#+++.#.",
    "..#.++#++.#..",
    "..#.++#++.#..",
    "...#.+++.#...",
    "....##+##....",
    ".....###.....",
    "......#......"
  ],
  spring: [
    "......#......",
    ".....###.....",
    "....##+##....",
    "....#+++#....",
    "...#++.++#...",
    "..#+++.+++#..",
    "..#+.....+#..",
    "..#+++.+++#..",
    "..##++.++##..",
    "...##+++##...",
    "....#####....",
    ".++.......++.",
    "...+++++++..."
  ],
  choir: [
    "#...........#",
    "##..+++++..##",
    "###.+...+.###",
    ".##..+++.##..",
    ".###.....###.",
    "#.###+++###.#",
    ".####+.+####.",
    "..+.#####.+..",
    "...++###++...",
    "....+++++....",
    ".....+.+.....",
    "....+...+....",
    "............."
  ],
  forge: [
    "......+......",
    "...+..++.....",
    "..++..+++.+..",
    "..+++++.+++..",
    "...+++.+++...",
    "....+++++....",
    "#############",
    ".##..+++..##.",
    "..##..+..##..",
    "...#######...",
    ".....###.....",
    "....#####....",
    "...#######..."
  ],
  swarm: [
    "....+...+....",
    ".++..+.+..++.",
    "+..+.###.+..+",
    "++++#####++++",
    ".++##.#.##++.",
    "...#######...",
    ".++.......++.",
    "+..+#####+..+",
    ".++.......++.",
    "....#####....",
    ".....###.....",
    "......+......",
    "............."
  ],
  grove: [
    "......#......",
    ".....###.....",
    "..#..###..#..",
    ".###..+..###.",
    ".####.+.####.",
    "...##.+.##...",
    "....+++++....",
    "##....+....##",
    ".###.+++.###.",
    "..###+++###..",
    ".....+++.....",
    "....++.++....",
    "..++..+..++.."
  ]
};

export function fusionIcon(ctx: CanvasRenderingContext2D, art: Fusion, size: number) {
  const unit = size / 17;
  ctx.save();
  ctx.fillStyle = ink;
  ctx.fillRect(unit, 0, 15 * unit, size);
  ctx.fillRect(0, unit, size, 15 * unit);
  for (const [row, line] of glyphs[art.kind].entries()) {
    for (let col = 0; col < line.length; col++) {
      if (line[col] === ".") continue;
      ctx.fillStyle = POWER_INFO[art.powers[line[col] === "#" ? 0 : 1]].color;
      ctx.fillRect((col + 2) * unit, (row + 2) * unit, unit, unit);
    }
  }
  ctx.restore();
}
