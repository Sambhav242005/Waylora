import { type Discipline, POWER_INFO } from "./encounters";
import type { Block } from "./figures";

type ShrineState = "guarded" | "ready" | "claimed";
export const WARDEN_SCALE = 1.35;
const basalt = "#29313f",
  slate = "#506070",
  brass = "#bd7c42",
  gold = "#ffd06a",
  ivory = "#fff7d0";
const seals = { guarded: "#ff7355", ready: gold, claimed: "#87edbd" };
const sides = [-1, 1];
const tau = 2 * Math.PI;

function altar(box: Block, light: string, state: ShrineState) {
  box(0, 0.047, 0, 1.16, 0.094, 1.16, basalt);
  box(0, 0.114, 0, 1.04, 0.052, 1.04, slate);
  box(0, 0.168, 0, 0.82, 0.056, 0.82, brass);
  box(0, 0.202, 0, 0.73, 0.034, 0.73, basalt);
  for (const s of sides) {
    box(s * 0.465, 0.143, 0, 0.034, 0.014, 0.86, light);
    box(0, 0.143, s * 0.465, 0.86, 0.014, 0.034, light);
    for (const t of sides) {
      const x = s * 0.464,
        z = t * 0.464;
      box(x, 0.22, z, 0.15, 0.17, 0.15, basalt);
      box(x, 0.311, z, 0.17, 0.04, 0.17, brass);
      box(x, 0.39, z, 0.087, 0.087, 0.087, seals[state], 0, Math.PI / 4);
    }
  }
}

function crystal(box: Block, time: number, height: number, light: string) {
  for (const side of sides) {
    for (let i = 0; i < 5; i++) {
      const width = 0.163 - i * 0.022;
      box(side * (0.294 + 0.055 * i), 0.334 + 0.197 * i, 0, width, 0.203, width + 0.12, i % 2 ? "#526a9e" : "#36466e");
    }
    box(side * 0.523, 1.27, 0, 0.086, 0.21, 0.086, light, 0, side * 0.41);
  }
  for (let k = -4; k <= 4; k++) {
    const d = 0.5 - Math.abs(k) * 0.099;
    const y = height + k * 0.112;
    box(0, y, 0, d, 0.115, d, k > 1 ? light : k < 0 ? "#2868b1" : "#45accf");
    box(-d * 0.21, y, d * 0.5, 0.062, 0.111, 0.019, k > 0 ? "#f1ffff" : light);
  }
  for (let i = 0; i < 11; i++) {
    const a = time * 1.31 + (tau * i) / 11;
    box(
      Math.sin(a) * 0.46,
      height + Math.sin(a) * 0.19,
      Math.cos(a) * 0.38,
      0.089,
      0.047,
      0.089,
      i % 3 ? gold : ivory,
      0,
      a
    );
  }
}

function sun(box: Block, time: number, height: number, light: string) {
  box(0, 0.442, 0, 0.31, 0.45, 0.31, "#973f2a");
  for (const s of sides) {
    box(s * 0.276, 0.541, 0, 0.154, 0.622, 0.215, brass, 0, -s * 0.8);
    box(s * 0.437, 0.788, 0, 0.19, 0.116, 0.26, gold);
  }
  box(0, height, 0, 0.49, 0.49, 0.235, "#e87125", 0, Math.PI / 4);
  box(0, height, 0, 0.402, 0.402, 0.273, light);
  box(0, height, 0, 0.217, 0.217, 0.313, ivory, 0, Math.PI / 4);
  for (let i = 0; i < 16; i++) {
    const a = (tau * i) / 16 + time * 0.43,
      dx = -Math.sin(a),
      dy = Math.cos(a);
    const length = (i % 2 ? 0.113 : 0.194) + 0.029 * Math.sin(3 * time + i);
    box(dx * 0.373, height + dy * 0.373, 0, 0.166, 0.058, 0.099, brass, 0, a);
    box(dx * 0.47, height + dy * 0.47, 0, 0.059, length, 0.057, i % 2 ? gold : ivory, 0, a);
  }
}

function clockwork(box: Block, time: number, height: number, light: string) {
  const copper = "#bf5932";
  for (const s of sides) {
    const lift = 0.74 + s * 0.129 * Math.sin(time * 3);
    box(s * 0.374, 0.485, -0.04, 0.226, 0.53, 0.28, basalt);
    box(s * 0.374, lift, -0.04, 0.116, 0.421, 0.152, light);
    box(s * 0.374, lift + 0.236, -0.04, 0.201, 0.084, 0.248, copper);
    box(s * 0.374, 0.674, -0.04, 0.261, 0.067, 0.294, brass);
  }
  box(0, 0.715, -0.128, 0.225, 1.021, 0.163, slate);
  box(0, 0.551, 0.033, 0.285, 0.307, 0.285, copper, 0, -time * 1.1);
  box(0, 0.551, 0.033, 0.31, 0.12, 0.313, gold, 0, -time * 1.1);
  for (let k = 0; k < 12; k++) {
    const a = (tau * k) / 12 + time * 0.57,
      dx = -Math.sin(a),
      dy = Math.cos(a);
    box(dx * 0.354, height + dy * 0.354, 0, 0.227, 0.145, 0.163, copper, 0, a);
    box(dx * 0.466, height + dy * 0.466, 0, 0.127, 0.135, 0.15, brass, 0, a);
    if (k % 2 === 0) box(dx * 0.209, height + dy * 0.209, 0, 0.071, 0.251, 0.122, slate, 0, a);
  }
  box(0, height, 0, 0.27, 0.27, 0.248, basalt, 0, time * 0.57);
  box(0, height, 0, 0.172, 0.172, 0.279, light, 0, time * 0.57);
  box(0, height, 0, 0.069, 0.069, 0.296, ivory, 0, time * 0.57);
}

function spring(box: Block, time: number, height: number, light: string) {
  for (const s of sides) {
    box(s * 0.31, 0.412, 0, 0.122, 0.412, 0.124, brass, 0, s * 0.39);
    box(s * 0.46, 0.77, 0, 0.147, 0.129, 0.216, gold);
    box(s * 0.426, 0.757, -0.251, 0.1, 1.079, 0.121, "#286651", 0, -s * 0.12);
    box(s * 0.366, 1.342, -0.251, 0.126, 0.389, 0.142, "#55a560", 0, s * 0.79);
    box(s * 0.479, 1.264, -0.245, 0.163, 0.079, 0.192, brass);
  }
  box(0, 0.381, 0, 0.393, 0.212, 0.381, "#e56729");
  box(0, 0.534, 0, 0.593, 0.148, 0.596, "#1b4650");
  box(0, 0.688, 0, 0.758, 0.198, 0.713, "#296460");
  box(0, 0.817, 0, 0.867, 0.089, 0.784, brass);
  box(0, 0.864, 0, 0.713, 0.04, 0.663, light);
  // The hanging retort slowly fills as bubbles rise from the bath.
  box(0, height, 0, 0.346, 0.292, 0.346, "#458578");
  box(0, height - 0.036, 0, 0.361, 0.15 + 0.06 * Math.sin(time * 2), 0.363, light);
  box(0, height + 0.216, 0, 0.126, 0.151, 0.131, "#99dcbb");
  box(0, height + 0.31, 0, 0.205, 0.061, 0.207, gold);
  box(0, height + 0.364, 0, 0.137, 0.064, 0.138, "#854e2e");
  for (let i = 0; i < 10; i++) {
    const t = (i / 10 + time * 0.71) % 1,
      a = 2.4 * i + t,
      size = 0.031 + 0.049 * Math.sin(t * Math.PI);
    box(0.303 * Math.sin(a), 0.886 + 0.797 * t, 0.303 * Math.cos(a), size, size, size, i % 3 ? light : ivory, 0, a);
  }
}

function spirit(box: Block, time: number, height: number, light: string) {
  const frame = "#543660";
  for (const s of sides) {
    const x = s * 0.367;
    box(x, 0.905, -0.132, 0.145, 1.385, 0.186, frame);
    for (const y of [0.378, 1.488]) box(x, y, -0.132, 0.184, 0.08, 0.224, brass);
    box(x, 0.993, -0.035, 0.041, 0.912, 0.021, light);
    box(s * 0.46, 1.78, -0.132, 0.236, 0.107, 0.294, "#7c4897", 0, s * 0.36);
    box(x, 1.856, -0.132, 0.092, 0.185, 0.129, gold);
  }
  box(0, 1.594, -0.132, 0.991, 0.123, 0.223, brass);
  box(0, 1.702, -0.132, 1.14, 0.108, 0.284, frame);
  box(0, 1.77, -0.132, 0.821, 0.036, 0.264, light);
  const x = 0.078 * Math.sin(time * 2);
  box(x, height, 0.081, 0.38, 0.298, 0.312, light);
  box(x, height - 0.093, 0.091, 0.285, 0.243, 0.32, "#955dc4");
  for (const s of sides) {
    box(x + s * 0.157, height + 0.155, 0.082, 0.084, 0.181, 0.194, ivory, 0, -s * 0.33);
    box(x + s * 0.087, height + 0.014, 0.24, 0.058, 0.087, 0.041, frame);
  }
  for (let k = 0; k < 5; k++) {
    const size = 0.183 - k * 0.034;
    box(x + Math.sin(time * 4 - k * 0.91) * k * 0.047, height - 0.222 - k * 0.078, 0.068, size, 0.081, size, light);
  }
}

export function shrineModel(box: Block, power: Discipline, time: number, state: ShrineState, tracked: boolean) {
  const light = POWER_INFO[power].color;
  const ready = state === "ready";
  const height = 1.29 + (ready ? 0.084 : 0) + Math.sin(time * (ready ? 3.3 : 1.9)) * (ready ? 0.083 : 0.044);
  altar(box, light, state);
  switch (power) {
    case "Magic":
      crystal(box, time, height, light);
      break;
    case "Aura":
      sun(box, time, height, light);
      break;
    case "Machines":
      clockwork(box, time, height, light);
      break;
    case "Alchemy":
      spring(box, time, height + 0.111, light);
      break;
    case "Summoning":
      spirit(box, time, height - 0.269, light);
      break;
  }

  if (state === "guarded") {
    for (const side of sides) box(0, 0.538, side * 0.402, 0.167, 0.167, 0.042, seals.guarded, 0, Math.PI / 4);
  } else {
    for (let i = 0; i < 13; i++) {
      const a = (tau * i) / 13 + time * (ready ? 1.9 : 0.49);
      const y = ready ? 0.3 + ((time + i * 0.673) % 1.67) : 0.266 + Math.sin(a * 3) * 0.052;
      box(
        Math.sin(a) * 0.55,
        y,
        Math.cos(a) * 0.55,
        0.047,
        ready ? 0.11 : 0.049,
        0.049,
        i % 2 ? seals[state] : ivory,
        0,
        a
      );
    }
  }
  if (!tracked) return;
  box(0, 3.126, 0, 0.058, 2.176, 0.058, light);
  for (let i = 0; i < 16; i++) {
    const u = (time * 0.51 + i / 16) % 1;
    const a = tau * u + time + i * Math.PI;
    const r = 0.264 * (1 - u) + 0.065;
    box(Math.sin(a) * r, 2 + u * 2.25, Math.cos(a) * r, 0.043, 0.159, 0.043, i % 2 ? ivory : light);
  }
  const y = 4.539 + Math.sin(time * 3) * 0.083;
  box(0, y, 0, 0.272, 0.272, 0.271, gold, 0, Math.PI / 4);
  box(0, y, 0, 0.143, 0.143, 0.292, ivory, 0, Math.PI / 4);
}

export function wardenCrown(box: Block, power: Discipline, time: number, headHeight: number) {
  const y = headHeight + 0.119 + Math.sin(time * 3.52) * 0.039;
  const light = POWER_INFO[power].color;
  for (const s of sides) {
    box(0, y, s * 0.193, 0.528, 0.068, 0.076, brass);
    box(0, y + 0.021, s * 0.222, 0.568, 0.032, 0.036, gold);
    box(s * 0.244, y, 0, 0.076, 0.068, 0.398, brass);
    for (const t of sides) box(s * 0.242, y + 0.127, t * 0.178, 0.091, 0.241, 0.089, gold, 0, -s * 0.29);
    box(0, y + 0.159, s * 0.201, 0.196, 0.196, 0.069, gold, 0, Math.PI / 4);
    box(0, y + 0.159, s * 0.234, 0.119, 0.119, 0.044, light, 0, Math.PI / 4);
  }
}

// A pixel of # is the discipline colour. + catches the light.
const glyphs: Record<Discipline, string[]> = {
  Magic: [
    "....+....",
    "...+#@...",
    "..+##@@..",
    ".+###@@@.",
    "+###@@@@@",
    ".@####@@.",
    "..####@..",
    "...@#@...",
    "....@...."
  ],
  Aura: [
    "....#....",
    ".#..#..#.",
    "...@@@...",
    "..@+++@..",
    "##@+++@##",
    "..@+++@..",
    "...@@@...",
    ".#..#..#.",
    "....#...."
  ],
  Machines: [
    "...###...",
    ".###+###.",
    ".#+@@@@#.",
    "##@...@##",
    "#+@.+.@+#",
    "##@...@##",
    ".#@@@@+#.",
    ".###+###.",
    "...###..."
  ],
  Alchemy: [
    "..+++++..",
    "...+.#...",
    "...+.#...",
    "..+...#..",
    "..+.#.#..",
    ".+###++#.",
    "+###+####",
    "+@####@@#",
    ".@@@@@@@."
  ],
  Summoning: [
    "#.......#",
    "##.....##",
    "#+#####+#",
    "###+++###",
    "##..#..##",
    ".@@###@@.",
    "..@###@..",
    "..#@@....",
    "...#....."
  ]
};

export function shrineIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  power: Discipline,
  state: ShrineState,
  tracked: boolean
) {
  const light = POWER_INFO[power].color;
  const edge = tracked ? gold : light;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 17, size / 17);
  const rect = (left: number, top: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(left, top, w, h);
  };
  rect(2, 0, 13, 17, basalt);
  rect(0, 2, 17, 13, basalt);
  rect(2, 1, 13, 15, edge);
  rect(1, 2, 15, 13, edge);
  rect(3, 2, 11, 13, "#16242c");
  rect(2, 3, 13, 11, "#16242c");
  for (const [row, line] of glyphs[power].entries()) {
    for (let col = 0; col < line.length; col++) {
      const p = line[col];
      if (p !== ".") rect(4 + col, 4 + row, 1, 1, p === "+" ? ivory : p === "#" ? light : "#778690");
    }
  }
  if (tracked) {
    rect(0, 0, 4, 2, ivory);
    rect(0, 2, 2, 2, ivory);
  }
  rect(11, 11, 6, 6, basalt);
  if (state === "claimed") {
    rect(12, 13, 1, 2, seals.claimed);
    rect(13, 14, 1, 2, seals.claimed);
    rect(14, 13, 1, 2, seals.claimed);
    rect(15, 12, 1, 2, seals.claimed);
  } else if (state === "guarded") {
    rect(13, 12, 2, 3, seals.guarded);
    rect(12, 14, 4, 2, seals.guarded);
    rect(13.5, 13, 1, 1, basalt);
  } else {
    rect(13, 12, 2, 4, gold);
    rect(12, 13, 4, 2, gold);
    rect(13, 13, 2, 2, ivory);
  }
  ctx.restore();
}
