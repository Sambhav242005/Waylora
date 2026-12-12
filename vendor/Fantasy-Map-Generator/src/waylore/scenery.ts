import type { Block } from "./figures";

const sides = [-1, 1];
const oak = "#533435",
  iron = "#362e39",
  amber = "#ffcf79",
  ivory = "#ffe4b0";
const leaves = [
  ["#204c3b", "#407443", "#669341", "#9ebf5a"],
  ["#1e493d", "#2f7254", "#549349", "#8cbd5e"],
  ["#305440", "#5c853d", "#80ad49", "#b1ca5c"],
  ["#862e27", "#b34823", "#e0712d", "#f7b839"],
  ["#604e2e", "#8b722c", "#cb9735", "#fed077"]
];

// Coordinates and sizes are in tiles. A time is supplied only for nearby, animated scenery.
export function tree(box: Block, kind: number, n: number, time?: number) {
  const h = 1.22 + n * 1.03;
  const spread = 0.74 + ((n * 37) % 1) * 0.48;
  const wind = time === undefined ? 0 : (Math.sin(time * 1.5 + n * 17) + Math.sin(time * 2.4 + n * 4) * 0.42) * 0.033;
  const side = (n * 13) % 1 < 0.5 ? 1 : -1;
  if (kind === 4) {
    // Saguaro.
    const height = 1.2 + n * 0.52;
    box(0, height / 2, 0, 0.21, height, 0.2, "#4c7243");
    for (const s of sides) {
      const y = height * (0.34 + (s === side ? 0.21 : 0.06));
      box(s * 0.16, y, 0, 0.34, 0.13, 0.14, "#537e4a");
      box(s * 0.31, y + height * 0.128, 0, 0.15, height * 0.31, 0.16, "#7f9c4d");
    }
    if (time !== undefined) {
      box(-0.045, height * 0.5, 0.105, 0.056, height, 0.023, "#9bac69");
      box(0, height + 0.038, 0.031, 0.105, 0.085, 0.099, "#ec634d");
    }
    return;
  }
  const pale = kind === 1 && (n * 7) % 1 < 0.32;
  const wood = pale ? "#ede1c7" : "#6b4636";
  const width = pale ? 0.13 : 0.172;
  box(0, h * 0.355, 0, width, h * 0.71, width, wood);
  if (time !== undefined) {
    if (pale)
      for (let k = 1; k <= 3; k++)
        box(0.021 * side * (k % 2 ? 1 : -1), k * h * 0.128, 0, 0.105, 0.046, 0.14, "#695745");
    else box(0, 0.12, 0, width + 0.075, 0.24, width + 0.061, "#533934");
  }
  if (kind === 2) {
    const layers = (n * 11) % 1 > 0.55 ? 5 : 4;
    const pine =
      (n * 29) % 1 > 0.5
        ? ["#133e39", "#1d5a46", "#306d4f", "#478955", "#74ab61"]
        : ["#1e3c42", "#285b58", "#42786b", "#5c9377", "#88b693"];
    for (let j = 0; j < layers; j++) {
      const a = j / layers;
      const size = spread * (1.06 - a);
      const rise = (h * 0.73) / layers;
      box(wind * a, h - (layers - j - 0.5) * rise, wind * a * 0.45, size, rise + 0.008, size, pine[j]);
      if (time !== undefined && j < layers - 1)
        box(wind * a, h - (layers - j) * rise, 0, size * 0.8, 0.104, size * 1.09, pine[j]);
    }
    return;
  }
  const hue = leaves[kind === 5 ? 4 : kind === 3 ? ((n * 11) % 1 > 0.38 ? 3 : 4) : Math.floor(((n * 17) % 1) * 3)];
  if (kind === 5) {
    for (const s of sides) {
      box(0.17 * s, h * 0.665, 0, 0.41, 0.112, 0.145, wood);
      box(
        0.363 * s + wind,
        h * (s === side ? 0.826 : 0.746),
        0,
        spread * 0.7,
        h * 0.24,
        spread * 0.78,
        hue[s === side ? 2 : 1]
      );
    }
    box(wind, h * 0.913, 0, spread * 0.91, h * 0.174, spread * 0.78, hue[3]);
    return;
  }
  const w = spread * (pale ? 0.72 : 1);
  box(0, h * 0.605, 0, w * 0.82, h * 0.314, w * 0.84, hue[0]);
  box(wind * 0.6, h * 0.718, 0, w, h * 0.33, w * 0.89, hue[1]);
  box(side * w * 0.155 + wind, h * 0.817, 0.09, w * 0.765, h * 0.24, w * 0.745, hue[2]);
  box(side * w * 0.077 + wind, h * 0.917, 0, w * 0.606, h * 0.166, w * 0.52, hue[3]);
  if (time === undefined) return;
  for (const s of sides) {
    box(
      s * 0.423 * w + wind,
      h * (s === side ? 0.639 : 0.754),
      -0.174 * s,
      w * 0.36,
      h * 0.249,
      w * 0.437,
      hue[s === side ? 1 : 2]
    );
    box(
      s * 0.196 * w + wind,
      h * (s === side ? 0.735 : 0.641),
      0.39 * w,
      w * 0.398,
      h * 0.181,
      w * 0.28,
      hue[s === side ? 2 : 1]
    );
  }
  if ((n * 41) % 1 < 0.28) {
    for (let k = 0; k < 4; k++)
      box((k - 1.5) * w * 0.17 + wind, h * (k % 2 ? 0.677 : 0.743), w * 0.538, 0.079, 0.087, 0.072, "#d4492f");
  }
}

export function frontage(i: number, roads: Uint8Array, columns: number, n: number) {
  const x = i % columns;
  for (let j = 0; j < 4; j++) {
    const turn = (Math.floor(n * 4) + j) % 4;
    if ((turn === 1 && x === columns - 1) || (turn === 3 && !x)) continue;
    const next = i + (turn === 0 ? columns : turn === 1 ? 1 : turn === 2 ? -columns : -1);
    if (roads[next]) return (turn * Math.PI) / 2;
  }
  return 0;
}

// Wall plaster, shaded tiles, ridge caps and the shop's dyed canvas.
const finishes = [
  ["#f9daa3", "#973e2b", "#cd6345", "#b64730"],
  ["#e9d0b8", "#3c556c", "#607d91", "#29596c"],
  ["#d99465", "#613039", "#954137", "#c08b30"],
  ["#e7d8b2", "#246061", "#438882", "#418574"],
  ["#c6b69f", "#4b475e", "#75607a", "#a04754"],
  ["#f2c781", "#773627", "#b4532d", "#466f54"]
];
const village = ["cottage", "stall", "gable", "cottage", "inn", "terrace", "loft", "spire"];
const capital = ["gable", "stall", "loft", "inn", "spire", "terrace", "gable", "inn"];

export function house(box: Block, n: number, city: boolean, time?: number) {
  const near = time !== undefined;
  const style = (city ? capital : village)[Math.floor(n * 8) % 8];
  const [wall, tile, cap, paint] = finishes[Math.floor(((n * 101) % 1) * finishes.length)];
  const shop = style === "stall" || style === "inn";
  const tower = style === "spire";
  const flat = style === "terrace";
  const thatch = style === "cottage";
  const cross = style === "loft" || thatch;
  const upper = !thatch && (city || style !== "stall");
  const x = (tower ? 0.378 : 0.4) + ((n * 31) % 1) * 0.033;
  const z = (shop ? 0.261 : 0.346) + ((n * 11) % 1) * 0.028;
  const h = (flat ? 1.62 : upper ? 1.5 : 0.86) + ((n * 17) % 1) * 0.115;
  const trim = tower || flat ? "#8c7360" : oak;
  const pane = (n * 83) % 1 > 0.4 ? amber : "#9cc6bd";
  const sign = (n * 13) % 1 < 0.5 ? -1 : 1;
  const door = -0.132 * sign;
  box(0, h / 2, 0, x * 2, h, z * 2, tower ? "#bab0a6" : wall);
  box(0, 0.09, 0, x * 2 + 0.051, 0.18, z * 2 + 0.053, "#837466");
  box(door, 0.342, z + 0.022, 0.452, 0.684, 0.052, iron);
  if (upper) box(0, 0.813, 0, x * 2 + 0.066, 0.076, z * 2 + 0.07, trim);
  if (near) {
    const front = z + 0.057;
    box(door, 0.326, front, 0.409, 0.637, 0.036, shop ? paint : "#845035");
    box(door + sign * 0.123, 0.32, front + 0.024, 0.041, 0.039, 0.025, amber);
    box(door, 0.528, front + 0.021, 0.121, 0.104, 0.018, amber);
    box(door, 0.021, z + 0.065, 0.468, 0.042, 0.11, "#c8b69d");
    const window = (cx: number, cy: number, cz: number, w: number) => {
      const s = Math.sign(cz);
      box(cx, cy, cz, w + 0.049, 0.33, 0.05, iron);
      box(cx, cy, cz + s * 0.031, w, 0.255, 0.036, pane);
      box(cx, cy, cz + s * 0.052, 0.023, 0.257, 0.019, trim);
      box(cx, cy - 0.171, cz + s * 0.03, w + 0.099, 0.048, 0.105, trim);
    };
    window(sign * 0.227, 0.462, z + 0.009, tower ? 0.117 : 0.205);
    for (const s of sides) {
      for (const t of sides) box((x - 0.007) * s, h * 0.5, (z - 0.007) * t, 0.054, h, 0.056, trim);
      window(s * 0.169, 0.47, -z - 0.01, 0.154);
      if (upper) {
        window(s * 0.171, 1.17, z + 0.018, 0.172);
        window(s * 0.171, 1.17, -z - 0.019, 0.172);
      }
      for (let floor = 0; floor <= (upper ? 1 : 0); floor++) {
        const y = 0.458 + floor * 0.711;
        box(s * x, y, 0, 0.057, 0.364, 0.236, trim);
        box(s * (x + 0.032), y, 0, 0.023, 0.281, 0.17, pane);
        box(s * (x + 0.047), y, 0, 0.019, 0.286, 0.024, trim);
      }
    }
    if (shop) {
      for (let k = -3; k <= 3; k++) {
        const cloth = k % 2 === 0 ? paint : ivory;
        box(k * 0.126, 0.76, z + 0.091, 0.126, 0.041, 0.194, cloth, 0.313);
        box(k * 0.126, 0.694 + 0.009 * Math.sin(time * 3 + k), z + 0.181, 0.123, 0.084, 0.036, cloth);
      }
    }
    if (style === "inn") {
      box(0, 0.892, z + 0.102, 0.783, 0.071, 0.198, oak);
      for (let k = -2; k <= 2; k++) box(0.176 * k, 1.036, z + 0.174, 0.042, 0.23, 0.041, oak);
      box(0, 1.137, z + 0.173, 0.777, 0.042, 0.046, oak);
    } else if (style === "gable" || thatch) {
      box(sign * 0.227, 0.256, z + 0.07, 0.273, 0.083, 0.095, paint);
      for (let k = -1; k <= 1; k++)
        box(sign * 0.227 + k * 0.078, 0.322, z + 0.082, 0.063, 0.067, 0.062, k ? "#ef5a41" : "#f5cb57");
    }
  }

  const width = x * 2 + 0.116,
    depth = z * 2 + 0.105;
  box(0, h, 0, width, 0.086, depth, trim);
  if (flat) {
    box(0, h + 0.065, 0, width - 0.032, 0.071, depth - 0.039, tile);
    for (const s of sides) {
      box(s * x, h + 0.162, 0, 0.077, 0.18, depth - 0.053, wall);
      box(0, h + 0.162, s * z, x * 2, 0.18, 0.078, wall);
      if (near) {
        box(s * 0.224, h + 0.221, -0.13, 0.194, 0.242, 0.201, "#b85b37");
        box(s * 0.224, h + 0.385, -0.13, 0.249, 0.205, 0.257, "#537447");
        box(s * 0.22, h + 0.525, -0.13, 0.188, 0.162, 0.184, "#769c4d");
      }
    }
    return;
  }
  const hip = tower || shop;
  const rise = tower ? 0.82 : hip ? 0.55 : thatch ? 0.523 : 0.619;
  const course = tower ? 8 : 6;
  for (let k = 0; k < course; k++) {
    const span = width * (cross ? 1 : 1 - k / course);
    const run = depth * (cross || hip ? 1 - k / course : 1);
    const y = h + 0.042 + ((k + 0.5) * rise) / course;
    box(
      0,
      y,
      0,
      span,
      rise / course + 0.002,
      run,
      thatch ? (k < 3 ? "#ad7031" : "#cf9342") : k === course - 1 ? cap : tile
    );
    if (near && !cross && !hip && span > 0.245) {
      box(0, y, 0, span - 0.205, rise / course + 0.003, run + 0.016, wall);
    }
  }
  const top = h + 0.042 + rise;
  if (tower) {
    box(0, top + 0.073, 0, 0.053, 0.15, 0.053, amber);
    if (near) box(0, top + 0.138, 0, 0.093, 0.09, 0.093, amber);
    return;
  }
  if (!near) return;
  if (!hip && !cross) {
    box(0, h + 0.228, z + 0.069, 0.171, 0.21, 0.041, trim);
    box(0, h + 0.226, z + 0.096, 0.105, 0.15, 0.022, amber);
  }
  if (cross) {
    box(sign * 0.131, h + 0.209, 0.216, 0.272, 0.314, 0.297, wall);
    box(sign * 0.131, h + 0.22, 0.367, 0.172, 0.198, 0.03, oak);
    box(sign * 0.131, h + 0.22, 0.39, 0.113, 0.148, 0.024, amber);
    for (let j = 0; j < 3; j++) box(sign * 0.131, h + 0.381 + j * 0.066, 0.218, 0.346 - j * 0.108, 0.071, 0.38, tile);
  }
  if (!shop || style === "inn") {
    const chimney = -sign * 0.246;
    box(chimney, h + 0.314, -0.195, 0.131, 0.626, 0.134, "#88594a");
    box(chimney, h + 0.606, -0.195, 0.181, 0.088, 0.184, "#c29272");
    if ((n * 31) % 1 < 0.38)
      for (let k = 0; k < 3; k++) {
        const life = (time * 0.51 + n + k / 3) % 1;
        const size = 0.022 + 0.102 * Math.sin(Math.PI * life);
        box(
          chimney + life * 0.126,
          h + 0.652 + life * 0.55,
          -0.2 + 0.045 * Math.sin(life * 6),
          size,
          size,
          size,
          "#bcafa0"
        );
      }
  }
}

function vault(box: Block, time: number) {
  for (let j = 0; j < 5; j++) {
    box(0, 0.218 + j * 0.427, 0, 3.53 - j * 0.538, 0.436, 1.88 - j * 0.211, j % 2 ? "#43575b" : "#677676");
  }
  box(0, 0.61, 0.948, 1.38, 1.22, 0.092, "#132537");
  box(0, 1.3, 0.842, 0.977, 0.33, 0.298, "#132537");
  for (const s of sides) {
    box(s * 0.756, 0.694, 0.941, 0.117, 1.38, 0.23, "#2b403f");
    box(s * 0.757, 0.69, 1.066, 0.053, 1.34, 0.048, "#78e5d9");
    box(s * 1.408, 0.866, 0.532, 0.251, 1.735, 0.397, "#365055");
    box(s * 1.408, 1.766, 0.532, 0.355, 0.081, 0.447, "#a3ae93");
    const pulse = 0.161 + Math.sin(time * 5 + s) * 0.044;
    box(s * 1.408, 1.949, 0.532, pulse, pulse, pulse, "#84ffff");
    for (let k = 0; k < 4; k++) {
      const y = (time * 0.54 + 0.25 * k) % 1;
      box(s * (0.525 - 0.13 * Math.sin(y * 8)), y + 0.123, 1.042, 0.038, 0.108, 0.032, "#a4f5dc");
    }
  }
  box(0, 1.469, 0.949, 1.643, 0.193, 0.22, "#768483");
  box(0, 1.628, 0.817, 1.154, 0.159, 0.258, "#a3ae93");
  box(0, 1.797, 0.687, 0.594, 0.153, 0.249, "#bec9b5");
  box(0, 1.6, 1.04, 0.204, 0.204, 0.136, "#84ffff", 0, Math.PI / 4);
}

function spire(box: Block, x: number, z: number, eave: number, w: number, d: number, rise: number) {
  box(x, eave - 0.047, z, w, 0.128, d, "#272d48");
  for (let k = 0; k < 8; k++) {
    const fraction = 1 - k * 0.12;
    box(
      x,
      eave + ((k + 0.5) * rise) / 8,
      z,
      w * fraction,
      rise / 8 + 0.005,
      d * fraction,
      k === 0 || k === 5 ? "#576999" : "#354676"
    );
  }
  box(x, eave + rise + 0.041, z, 0.097, 0.114, 0.094, amber);
}

export function monument(box: Block, castle: boolean, time = 0) {
  if (!castle) return vault(box, time);
  const stone = "#b4a995",
    shadow = "#73695f",
    light = "#d9c6a1",
    wine = "#99283a";
  const lancet = (x: number, y: number, z: number) => {
    const front = z < -1.5 ? -1 : 1;
    box(x, y, z, 0.196, 0.435, 0.049, iron);
    box(x, y + 0.228, z, 0.119, 0.09, 0.048, iron);
    box(x, y + 0.012, z + front * 0.028, 0.092, 0.343, 0.022, amber);
    box(x, y - 0.24, z, 0.254, 0.065, 0.144, light);
  };

  // Behind the gatehouse, the great hall and two roofed watchtowers.
  box(0, 1.128, -0.713, 3.094, 2.256, 1.641, stone);
  box(0, 1.822, -1.102, 1.74, 3.644, 1.313, light);
  box(0, 2.64, -1.109, 1.836, 0.13, 1.353, shadow);
  box(0, 3.573, -1.099, 1.844, 0.119, 1.37, shadow);
  spire(box, 0, -1.026, 3.721, 1.937, 1.474, 1.267);
  for (const s of sides) {
    const x = s * 1.469;
    box(x, 1.6, -1.204, 0.782, 3.2, 0.803, stone);
    box(x, 2.551, -1.204, 0.837, 0.114, 0.921, shadow);
    spire(box, x, -1.176, 3.25, 1.021, 1.064, 1.078);
    lancet(x, 2.916, -1.616);
    lancet(s * 0.428, 3.094, -0.438);
    for (const y of [1.039, 2.052, 3.115]) lancet(s * 0.458, y, -1.766);

    // Flanking towers use deep foundations, crenellations and dressed stone corners.
    const wing = s * 1.53;
    box(wing, 1.471, 0, 0.935, 2.942, 0.95, stone);
    box(wing, 0.226, 0, 1.055, 0.452, 1.095, shadow);
    for (const y of [0.499, 1.854, 2.857]) box(wing, y, 0, 1.024, 0.115, 1.053, light);
    box(wing, 2.995, 0, 1.085, 0.145, 1.102, shadow);
    box(wing, 3.152, 0, 1.123, 0.175, 1.146, light);
    for (const t of sides) {
      for (const dx of [-0.424, 0, 0.424]) box(wing + dx, 3.363, t * 0.431, 0.269, 0.29, 0.276, stone);
      box(wing + t * 0.417, 3.363, 0, 0.278, 0.29, 0.253, stone);
      box(wing + t * 0.382, 1.689, 0.469, 0.117, 2.345, 0.064, "#cdc0a2");
    }
    for (const y of [1.189, 2.333]) {
      lancet(wing, y, 0.487);
      box(wing + 0.47 * s, y, 0, 0.048, 0.448, 0.164, iron);
      box(wing + 0.503 * s, y, 0, 0.044, 0.357, 0.079, amber);
    }
    box(s * 0.844, 1.429, 0.151, 0.305, 1.315, 0.08, wine);
    box(s * 0.844, 0.762, 0.15, 0.201, 0.154, 0.086, wine);
    box(s * 0.844, 1.61, 0.2, 0.141, 0.141, 0.047, amber, 0, Math.PI / 4);
    box(s * 0.844, 1.375, 0.201, 0.053, 0.395, 0.053, amber);
    box(s * 0.844, 2.081, 0.164, 0.417, 0.074, 0.114, amber);
    box(s * 0.577, 0.613, 0.194, 0.203, 1.226, 0.274, light);
    for (const y of [0.11, 1.144]) box(s * 0.577, y, 0.205, 0.285, 0.17, 0.322, shadow);
    box(s * 0.585, 0.824, 0.38, 0.097, 0.327, 0.086, iron);
    const flicker = 0.185 + 0.027 * Math.sin(time * 10 + 3 * s);
    box(s * 0.585, 1.003, 0.381, 0.109, flicker, 0.114, "#f6722e");
    box(s * 0.585, 1.003, 0.422, 0.063, flicker * 0.84, 0.073, "#ffea87");
  }
  // Recessed arched door, lintel and raised portcullis.
  box(0, 0.621, 0.124, 0.953, 1.242, 0.071, "#201f2d");
  for (let k = 0; k < 3; k++) {
    box(0, 1.269 + k * 0.126, 0.219, 1.109 - k * 0.217, 0.132, 0.192, light);
    box(0, 1.239 + k * 0.111, 0.268, 0.892 - k * 0.213, 0.115, 0.127, "#201f2d");
  }
  box(0, 1.576, 0.229, 0.165, 0.267, 0.247, ivory);
  for (let i = -3; i <= 3; i++) box(i * 0.119, 1.203, 0.322, 0.042, 0.307, 0.062, "#604f46");
  box(0, 1.214, 0.326, 0.889, 0.057, 0.077, iron);
  box(0, 2.184, 0.054, 2.186, 0.129, 0.287, light);
  for (let i = -3; i <= 3; i++) box(i * 0.311, 2.335, 0.04, 0.179, 0.207, 0.256, stone);
  // The flag ripples from the fixed hoist out to its free edge.
  box(0, 5.398, -1.026, 0.047, 0.803, 0.054, iron);
  box(0, 5.808, -1.026, 0.092, 0.084, 0.093, amber);
  for (let k = 0; k < 9; k++) {
    const wave = (Math.sin(5 * time - (k * 2 * Math.PI) / 9) * k) / 8;
    box(
      0.068 + k * 0.102,
      5.498 + wave * 0.077,
      -1.026 + wave * 0.104,
      0.11,
      k > 6 ? 0.315 : 0.404,
      0.093,
      k === 2 ? amber : k < 4 ? wine : "#ce3c38"
    );
  }
}
