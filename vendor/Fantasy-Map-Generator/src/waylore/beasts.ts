import { Color, type Scene } from "three";
import type { Species } from "./bestiary";
import { type Monster, SWING_SECONDS, windupSeconds } from "./encounters";
import type { Frontier } from "./frontier";
import { type Ring, Sculpt, skin, type Weight } from "./sculpt";

const sides = [-1, 1];
const dark = "#171516",
  tusk = "#d7c698",
  iron = "#59616b",
  bronze = "#b48a50",
  blood = "#882e25";
const plan = {
  hound: {
    hide: "#534339",
    ridge: "#221d20",
    belly: "#987351",
    eyes: 0xff7032,
    height: 0.624,
    length: 0.407,
    width: 0.178,
    head: 0.782,
    nose: 0.706,
    mask: 0.17,
    leg: 0.082,
    tail: 0.712
  },
  hart: {
    hide: "#45606a",
    ridge: "#192b36",
    belly: "#b3b5a6",
    eyes: 0x52fff7,
    height: 0.884,
    length: 0.428,
    width: 0.167,
    head: 1.286,
    nose: 0.646,
    mask: 0.142,
    leg: 0.063,
    tail: 0.229
  },
  tusker: {
    hide: "#553c2f",
    ridge: "#392823",
    belly: "#8d7961",
    eyes: 0xffae2e,
    height: 0.586,
    length: 0.384,
    width: 0.269,
    head: 0.521,
    nose: 0.676,
    mask: 0.223,
    leg: 0.105,
    tail: 0.382
  },
  drake: {
    hide: "#356253",
    ridge: "#17332d",
    belly: "#bfa766",
    eyes: 0xbaff42,
    height: 0.298,
    length: 0.539,
    width: 0.246,
    head: 0.39,
    nose: 0.844,
    mask: 0.24,
    leg: 0.112,
    tail: 1.165
  },
  wing: {
    hide: "#524354",
    ridge: "#252031",
    belly: "#b49887",
    eyes: 0xe673ff,
    height: 0.763,
    length: 0.292,
    width: 0.231,
    head: 1.08,
    nose: 0.49,
    mask: 0.165,
    leg: 0.094,
    tail: 0.71
  },
  maul: {
    hide: "#453335",
    ridge: "#211d20",
    belly: "#987050",
    eyes: 0xff3c1d,
    height: 0.761,
    length: 0.313,
    width: 0.288,
    head: 1.028,
    nose: 0.651,
    mask: 0.237,
    leg: 0.15,
    tail: 0
  }
} as const;
export const crests: Record<Species, number> = {
  hound: 1.18,
  hart: 2.04,
  tusker: 1.26,
  drake: 0.89,
  wing: 1.509,
  maul: 1.61
};
interface Limb {
  upper: number;
  lower: number;
  toe: number;
  s: number;
  front: boolean;
}
function anatomy(kind: Species) {
  const shape = new Sculpt();
  const {
    hide,
    ridge,
    belly,
    eyes,
    height: h,
    length: l,
    width: w,
    head: hy,
    nose: hz,
    mask: r,
    leg,
    tail
  } = plan[kind];
  const wolf = kind === "hound",
    elk = kind === "hart",
    boar = kind === "tusker",
    reptile = kind === "drake",
    bird = kind === "wing",
    brute = kind === "maul";
  const root = shape.joint(-1, 0, 0, 0);
  const spine = shape.joint(root, 0, h, -l * 0.26);
  const neck = shape.joint(spine, 0, h + 0.045, l * 0.58);
  const head = shape.joint(neck, 0, hy, hz - r * 0.91);
  const jaw = shape.joint(head, 0, hy - r * 0.26, hz + 0.013);
  const rear = shape.joint(root, 0, h, -l * 1.14);
  const limbs: Limb[] = [];
  const wings: number[] = [];
  const eye = new Color(eyes).multiplyScalar(5.4);
  const feather = (bone: number, color: string, start: Ring, end: Ring, accent: string) => {
    const blended = (f: number, radius: number): Ring => [
      start[0] + (end[0] - start[0]) * f,
      start[1] + (end[1] - start[1]) * f + 0.02,
      start[2] + (end[2] - start[2]) * f,
      radius,
      radius * 0.42
    ];
    shape.sweep(
      bone,
      color,
      [start, blended(0.31, start[3] * 1.25), blended(0.73, start[3] * 0.83), end],
      7,
      1,
      accent
    );
  };
  const torso: Weight = (_t, _x, _y, z) => [root, spine, 0.53 + z / (1.67 * l)];
  const rise = brute ? 0.172 : bird ? 0.18 : boar ? 0.064 : 0;
  // Pelvis, flank, rib cage and breastbone share a weighted spine.
  shape.sweep(
    torso,
    hide,
    [
      [0, h, -l * 1.39, 0.016],
      [0, h, -l * 1.21, w * 0.85, w * 0.91],
      [0, h, -l * 0.87, w * 1.06, w * 1.22],
      [0, h - 0.026, -l * 0.43, w * 0.79, w * (elk ? 1.19 : 0.93)],
      [0, h + rise * 0.63, l * 0.18, w * 1.14, w * (reptile ? 0.79 : 1.39)],
      [0, h + rise, l * 0.73, w * (brute ? 1.39 : 1.18), w * (reptile ? 0.83 : 1.45)],
      [0, h + rise, l * 1.12, w * 0.88, w * (reptile ? 0.82 : 1.14)],
      [0, h + rise + 0.022, l * 1.38, 0.052]
    ],
    24,
    4,
    ridge,
    0.052
  );
  const throat: Weight = t => [neck, head, (t - 0.37) * 1.58];
  shape.sweep(
    throat,
    hide,
    [
      [0, h + rise * 0.58, l * 0.19, w * 0.88, w * 0.92],
      [0, h + rise + 0.049, l * 0.74, w * 1.08, w * 1.12],
      [0, (h + rise + hy) * 0.5 + 0.034, (l + hz) * 0.5, w * (elk ? 0.622 : 0.9), r * 1.09],
      [0, hy, hz - 0.079, r * 0.856, r * 0.903],
      [0, hy, hz, 0.063]
    ],
    19,
    4,
    ridge,
    0.062
  );
  if (elk || wolf || brute) {
    for (let j = 0; j < 7; j++) {
      const t = j / 7;
      const z = l + (hz - l) * t,
        y = h + 0.03 + (hy - h - 0.03) * t;
      feather(neck, belly, [0, y, z + 0.044, 0.072], [0, y - (elk ? 0.27 : 0.196), z + 0.143, 0.001], ridge);
    }
  }
  if (tail) {
    if (bird) {
      for (let k = -6; k <= 6; k++)
        feather(
          rear,
          k % 2 ? hide : ridge,
          [k * 0.017, h, -l, 0.062],
          [k * 0.066, h - 0.13 - 0.018 * Math.abs(k), -l - tail + 0.039 * Math.abs(k), 0.003],
          "#a68b86"
        );
    } else {
      const radius = reptile ? 0.186 : boar ? 0.027 : elk ? 0.081 : 0.091;
      shape.sweep(
        rear,
        hide,
        [
          [0, h, -l * 0.955, radius * 0.86],
          [0, h + 0.013, -l - tail * 0.27, radius],
          [0.04, h - (boar ? 0.157 : 0.115), -l - tail * 0.58, radius * (wolf ? 1.25 : 0.73)],
          [0.119, h - (wolf ? 0.296 : elk ? 0.115 : 0.137), -l - tail * 0.86, radius * (reptile ? 0.304 : 0.516)],
          [0.14, h - (wolf ? 0.34 : 0.09), -l - tail - 0.04, 0.001]
        ],
        13,
        4,
        reptile ? bronze : ridge,
        0.115
      );
    }
  }
  for (const s of sides) {
    for (const front of [false, true]) {
      if (bird && front) continue;
      const z = bird ? -0.028 : front ? l : -l;
      const x = s * w * (brute && front ? 1.49 : reptile ? 1.17 : bird ? 0.61 : 0.846);
      const y = h + (front ? rise : 0);
      const thick = leg * (brute && front ? 1.337 : front ? 1 : 0.936);
      const kneeZ = z + (front ? -1 : 1) * (reptile ? 0.122 : brute ? 0.079 : 0.105);
      const kneeX = x + (reptile ? 0.171 : brute && front ? 0.073 : 0.014) * s;
      const kneeY = h * (reptile ? 0.751 : 0.539);
      const footX = x + (reptile ? 0.129 : 0) * s;
      const footZ = z + (front ? (brute ? 0.159 : 0.045) : bird ? 0.027 : -0.047);
      const upper = shape.joint(front ? spine : root, x, y, z);
      const lower = shape.joint(upper, kneeX, kneeY, kneeZ);
      const toe = shape.joint(lower, footX, 0.074, footZ);
      limbs.push({ upper, lower, toe, front, s });
      const muscle: Weight = t => [upper, lower, (t - 0.52) * 4];
      shape.sweep(
        muscle,
        hide,
        [
          [x * 0.89, y + thick * 1.55, z - 0.012, 0.012],
          [x * 0.92, y + thick * 0.82, z, thick * 1.34, thick * 1.46],
          [x, y - 0.018, z, thick * 1.46, thick * 1.63],
          [x + (kneeX - x) * 0.48, (y + kneeY) * 0.5, (z + kneeZ) * 0.5, thick * 1.11, thick * 1.29],
          [kneeX, kneeY, kneeZ, thick * 0.706, thick * 0.89],
          [
            kneeX * 0.98,
            0.076 + (kneeY - 0.076) * 0.476,
            kneeZ + (footZ - kneeZ) * 0.62 - (front ? 0 : 0.062),
            thick * 0.69,
            thick * 0.79
          ],
          [footX, 0.087, footZ, thick * 0.51],
          [footX, 0.058, footZ, thick * 0.497]
        ],
        14,
        3,
        brute ? belly : ridge,
        0.063
      );
      if (elk || boar) {
        for (const side of sides)
          shape.sweep(
            toe,
            dark,
            [
              [footX, 0.096, footZ, 0.029],
              [footX + thick * 0.239 * side, 0.047, footZ + 0.011, thick * 0.383, thick * 0.756],
              [footX + thick * 0.327 * side, 0.002, footZ + 0.036, thick * 0.33, thick * 0.891]
            ],
            9,
            2,
            "#725c4c"
          );
      } else {
        shape.oval(toe, ridge, footX, 0.062, footZ + 0.028, thick * 0.974, 0.061, thick * 1.16);
        const toes = brute ? 5 : 3;
        for (let j = 0; j < toes; j++) {
          const t = (j - (toes - 1) / 2) / (toes / 2);
          const tx = footX + thick * t,
            tz = footZ + thick * (1.22 - 0.25 * Math.abs(t));
          shape.oval(toe, brute ? "#756059" : ridge, tx, 0.042, tz, thick * 0.376, 0.039, thick * 0.544);
          shape.sweep(
            toe,
            reptile ? bronze : tusk,
            [
              [tx, 0.043, tz + 0.019, thick * 0.217],
              [tx + 0.017 * t, 0.057, tz + 0.061, 0.016],
              [tx + 0.045 * t, 0.009, tz + (bird ? 0.166 : 0.104), 0.001]
            ],
            7,
            2,
            dark
          );
        }
      }
      if (brute && front) {
        for (let k = 0; k < 4; k++) {
          const alt = 0.332 + k * 0.139;
          shape.sweep(
            k < 2 ? lower : upper,
            iron,
            [
              [x, alt, z, 0.115],
              [x + s * 0.191, alt + 0.046, z - 0.021, 0.098],
              [x + s * (0.26 + 0.045 * k), alt + 0.132, z - 0.145, 0.002]
            ],
            9,
            2,
            bronze
          );
        }
      }
    }
  }
  // Sculpt the muzzle, recessed sockets and lower jaw together, then hinge
  // the teeth off the jaw so a lunge opens the mouth instead of stretching it.
  const face = elk ? "#d7cbae" : bird ? "#776577" : boar ? "#6c6559" : hide;
  const snout = reptile ? 0.506 : brute ? 0.164 : bird ? 0.228 : boar ? 0.353 : 0.273;
  const flat = reptile ? 0.55 : 1;
  const tipY = hy - (elk ? 0.145 : boar ? 0.092 : 0.042);
  shape.sweep(
    head,
    face,
    [
      [0, hy, hz - r * 1.37, 0.017],
      [0, hy + 0.018, hz - r * 0.57, r, r * 0.92 * flat],
      [0, hy + 0.031, hz + r * 0.18, r * 1.06, r * 0.86 * flat],
      [0, hy, hz + r * 0.69, r * 0.837, r * 0.59 * flat],
      [0, (hy + tipY) * 0.5, hz + snout * 0.67, r * (reptile ? 0.59 : 0.515), r * 0.363],
      [0, tipY, hz + snout, r * (bird ? 0.31 : boar ? 0.56 : 0.432), r * (boar ? 0.39 : 0.245)]
    ],
    22,
    4,
    elk ? tusk : belly,
    0.042
  );
  shape.sweep(
    jaw,
    ridge,
    [
      [0, hy - 0.04, hz - 0.032, r * 0.635, r * 0.428],
      [0, hy - 0.096, hz + 0.069, r * 0.827, r * 0.334],
      [0, (tipY + hy) * 0.5 - 0.107, hz + snout * 0.656, r * 0.54, 0.041],
      [0, tipY - 0.086, hz + snout * 0.94, r * 0.377, 0.033]
    ],
    13,
    3,
    hide
  );
  shape.sweep(
    jaw,
    blood,
    [
      [0, hy - 0.078, hz + 0.068, r * 0.632, 0.022],
      [0, tipY - 0.06, hz + 0.74 * snout, r * 0.419, 0.021],
      [0, tipY - 0.075, hz + 0.89 * snout, 0.027, 0.01]
    ],
    9,
    3
  );
  if (bird) {
    shape.sweep(
      head,
      bronze,
      [
        [0, hy + 0.022, hz + 0.094, 0.102, 0.109],
        [0, hy + 0.046, hz + 0.202, 0.074, 0.072],
        [0, hy + 0.013, hz + 0.292, 0.053, 0.048],
        [0, hy - 0.053, hz + 0.325, 0.029],
        [0, hy - 0.124, hz + 0.297, 0.002]
      ],
      12,
      3,
      dark
    );
  } else {
    shape.oval(
      head,
      brute ? "#312527" : dark,
      0,
      tipY + 0.007,
      hz + snout,
      r * (boar ? 0.561 : 0.429),
      boar ? 0.087 : 0.049,
      0.046
    );
    for (const s of sides)
      shape.oval(head, "#070607", s * r * 0.273, tipY + 0.009, hz + snout + 0.033, 0.018, boar ? 0.032 : 0.013, 0.014);
  }
  for (const s of sides) {
    const ex = s * r * 0.672,
      ey = hy + 0.048,
      ez = hz + r * (boar ? 0.765 : 0.711);
    shape.oval(head, dark, ex, ey, ez, 0.052, 0.046, 0.038);
    shape.oval(head, eye, ex + s * 0.009, ey + 0.002, ez + 0.028, 0.036, 0.023, 0.027);
    shape.oval(head, dark, ex + s * 0.016, ey + 0.002, ez + 0.052, 0.004, 0.015, 0.004);
    shape.sweep(
      head,
      elk ? tusk : ridge,
      [
        [s * r * 1.09, ey + 0.071, hz - 0.034, 0.018],
        [s * r * 0.87, ey + 0.057, ez - 0.019, 0.054, 0.043],
        [ex, ey + 0.022, ez + 0.031, 0.032, 0.022],
        [s * r * 0.25, ey + 0.003, ez + 0.048, 0.016]
      ],
      10,
      3,
      face
    );
    if (!bird) {
      for (let k = 0; k < (reptile ? 10 : 5); k++) {
        const t = 0.28 + (reptile ? 0.064 : 0.13) * k;
        const z = hz + snout * t,
          x = s * r * (0.782 - 0.36 * t);
        const y = hy + (tipY - hy) * t - 0.027;
        const fang = k === (reptile ? 5 : 3);
        const height = fang ? (wolf ? 0.138 : 0.084) : 0.042 + 0.023 * Math.sin(k * 3.4);
        shape.sweep(
          head,
          "#aa865d",
          [
            [x, y, z, fang ? 0.021 : 0.015],
            [x * 1.08, y - height * 0.61, z + 0.005, 0.013],
            [x * 1.043, y - height, z - 0.01, 0.001]
          ],
          7,
          2,
          tusk
        );
      }
    }
    if (wolf || elk || boar) {
      const ear = wolf ? 0.253 : elk ? 0.091 : 0.128;
      shape.sweep(
        head,
        hide,
        [
          [r * s * 0.59, hy + 0.047, hz - 0.092, 0.078, 0.04],
          [r * s * 0.89, hy + 0.123, hz - 0.13, 0.083, 0.042],
          [s * (r + (elk ? 0.217 : 0.055)), hy + 0.104 + ear, hz - 0.216, 0.002]
        ],
        11,
        3,
        ridge
      );
    }
    if (elk) {
      const antler = (rings: Ring[]) =>
        shape.sweep(
          head,
          "#554737",
          rings.map(([x, y, z, w]) => [s * x, hy + y, hz + z, w]),
          10,
          3,
          "#f9edc8",
          0.122
        );
      antler([
        [0.069, 0.091, -0.021, 0.064],
        [0.134, 0.268, -0.061, 0.052],
        [0.303, 0.378, -0.19, 0.05],
        [0.475, 0.426, -0.278, 0.033],
        [0.612, 0.556, -0.315, 0.025],
        [0.626, 0.756, -0.237, 0.001]
      ]);
      antler([
        [0.121, 0.228, -0.052, 0.034],
        [0.174, 0.323, 0.044, 0.028],
        [0.205, 0.432, 0.102, 0.001]
      ]);
      for (let k = 0; k < 3; k++) {
        const i = k * 0.107;
        antler([
          [0.252 + i, 0.355 + i * 0.43, -0.158 - i * 0.59, 0.038],
          [0.315 + i, 0.46 + k * 0.054, -0.194 - i * 0.38, 0.029],
          [0.275 + i, 0.64 + k * 0.049, -0.121 - i * 0.385, 0.001]
        ]);
      }
    } else if (boar || brute) {
      const big = boar ? 0.272 : 0.202;
      shape.sweep(
        jaw,
        "#9e7754",
        [
          [r * 0.432 * s, hy - 0.095, hz + snout * 0.622, 0.064],
          [(r * 0.66 + 0.04) * s, hy - 0.084, hz + snout * 0.947, 0.052],
          [(r + 0.052) * s, hy + 0.014, hz + snout + 0.04, 0.041],
          [(r + 0.057) * s, hy + big * 0.65, hz + snout + 0.016, 0.024],
          [(r + 0.015) * s, hy + big, hz + snout - 0.087, 0.001]
        ],
        13,
        4,
        tusk,
        0.082
      );
      if (brute) {
        shape.sweep(
          head,
          "#493730",
          [
            [s * 0.16, hy + 0.131, hz - 0.034, 0.142],
            [s * 0.27, hy + 0.31, hz - 0.143, 0.138],
            [s * 0.443, hy + 0.407, hz - 0.056, 0.103],
            [s * 0.536, hy + 0.342, hz + 0.098, 0.087],
            [s * 0.511, hy + 0.207, hz + 0.216, 0.052],
            [s * 0.419, hy + 0.164, hz + 0.251, 0.021],
            [s * 0.344, hy + 0.223, hz + 0.247, 0.001]
          ],
          15,
          4,
          bronze,
          0.103
        );
      }
    } else if (wolf) {
      shape.sweep(
        head,
        "#763d24",
        [
          [s * 0.086, hy + 0.092, hz, 0.056],
          [s * 0.147, hy + 0.186, hz - 0.041, 0.051],
          [s * 0.216, hy + 0.267, hz - 0.177, 0.03],
          [s * 0.266, hy + 0.344, hz - 0.361, 0.001]
        ],
        10,
        3,
        tusk,
        0.11
      );
    }
    if (wolf || brute || elk) {
      for (let j = 0; j < 19; j++) {
        const t = j / 19,
          x = (w * 0.891 + Math.sin(j * 2.7) * 0.033) * s;
        const y = h + rise + 0.159 - 0.312 * t + Math.sin(j * 1.25) * 0.045,
          z = l + 0.016 + Math.cos(j * 3) * 0.112;
        feather(
          neck,
          j % 3 ? hide : belly,
          [x, y, z, 0.049],
          [x + s * (0.088 + 0.039 * Math.cos(j * 5)), y - 0.095 - 0.189 * t, z - 0.251, 0.001],
          ridge
        );
      }
    }
    if (reptile) {
      for (let k = 0; k < 5; k++) {
        const t = k * 0.066;
        feather(
          head,
          hide,
          [s * 0.157, hy + 0.086 - t * 0.48, hz - 0.037, 0.087],
          [s * (0.461 - t * 0.265), hy + 0.29 - t * 1.473, hz - 0.284, 0.002],
          k % 2 ? bronze : "#953723"
        );
      }
    }
  }
  if (bird) {
    for (const s of sides) {
      const wing = shape.joint(spine, s * 0.158, h + 0.146, 0.156);
      wings.push(wing);
      shape.sweep(
        wing,
        ridge,
        [
          [s * 0.09, h + 0.11, 0.135, 0.153],
          [s * 0.346, h + 0.264, 0.016, 0.122],
          [s * 0.616, h + 0.335, -0.012, 0.114],
          [s * 0.847, h + 0.305, -0.164, 0.057],
          [s * 1.259, h + 0.106, -0.513, 0.004]
        ],
        13,
        3,
        hide
      );
      for (let k = 0; k < 21; k++) {
        const t = k / 20;
        const x = 0.203 + t * 0.795,
          y = h + 0.236 + 0.099 * Math.sin(t * 3.7),
          z = -t * 0.246;
        const tip = 0.25 + t * 1.314;
        feather(
          wing,
          k % 2 ? hide : ridge,
          [s * x, y, z, 0.101],
          [s * tip, y - 0.517 + t * 0.277, z - 0.872 + 0.28 * Math.sin(t * 4.7), 0.002],
          k % 4 ? "#25212b" : "#8c7064"
        );
        feather(
          wing,
          k % 2 ? "#8e7770" : hide,
          [s * x, y + 0.04, z + 0.04, 0.079],
          [s * (x + 0.1), y - 0.351, z - 0.336, 0.001],
          ridge
        );
      }
      for (let j = 0; j < 11; j++) {
        const t = j / 10;
        feather(
          head,
          j % 2 ? bronze : hide,
          [s * 0.089, hy + 0.081, hz - 0.08, 0.061],
          [s * (0.068 + t * 0.255), hy + 0.387 - t * 0.269, hz - 0.399, 0.003],
          ridge
        );
      }
    }
  }
  if (!bird && !elk) {
    const n = reptile ? 17 : boar ? 12 : 8;
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1),
        z = l * (1.04 - t * 2.2);
      const rearSlope = Math.max(0, t - 0.71) * 0.317;
      const y = h + (1 - t) * rise + w * (reptile ? 0.671 : 1.108) + Math.cos(6 * t) * 0.027 - rearSlope;
      const height = (boar ? 0.28 : wolf ? 0.202 : 0.197) * (1.12 - 0.625 * t);
      const bone = torso;
      if (boar || reptile || brute) {
        const rings: Ring[] = [];
        for (let k = -5; k <= 5; k++) {
          const a = k * 0.265;
          rings.push([
            Math.sin(a) * w * (brute ? 1.387 : 1.154),
            y - (1 - Math.cos(a)) * w * 1.34,
            z - 0.016 * Math.abs(k),
            0.071,
            0.054
          ]);
        }
        shape.sweep(bone, boar ? iron : reptile ? "#375c44" : "#67605b", rings, 10, 2, ridge, 0.091);
        if (boar && j % 2 === 0)
          for (const sign of sides) {
            shape.oval(bone, bronze, sign * w * 1.07, y - w * 0.336, z - 0.073, 0.022, 0.023, 0.025);
          }
      }
      for (const s of sides) {
        const x = 0.052 * s,
          ink = boar || wolf ? "#633223" : ridge;
        shape.sweep(
          bone,
          ink,
          [
            [x, y - 0.129, z, 0.067],
            [x * 1.28, y + 0.014, z - 0.025, 0.051],
            [x * 1.573, y + height, z - 0.139, 0.001]
          ],
          8,
          2,
          boar ? dark : reptile ? bronze : tusk
        );
      }
    }
  }
  return { ...shape.finish(), spine, neck, head, jaw, rear, limbs, wings };
}

export type Anatomy = ReturnType<typeof anatomy>;
export class Models {
  private readonly library = new Map<Species, Anatomy>();
  get(species: Species) {
    let sculpt = this.library.get(species);
    if (!sculpt) {
      sculpt = anatomy(species);
      this.library.set(species, sculpt);
    }
    return sculpt;
  }
  dispose() {
    for (const sculpt of this.library.values()) sculpt.geometry.dispose();
    this.library.clear();
  }
}
export type Motion = { step: number; moving: number; angle: number };
export class Animal {
  readonly mesh;
  constructor(readonly model: Anatomy) {
    this.mesh = skin(model);
  }
  pose(kind: Species, t: number, step: number, walk: number, bite: number, charge: number, stunned = false, hurt = 0) {
    const bones = this.mesh.skeleton.bones;
    const { spine, neck, head, jaw, rear, limbs, wings } = this.model;
    const bob = Math.sin(t * 2.3),
      stretch = Math.sin(step * 2) * walk;
    const slump = stunned ? 0.167 : 0;
    bones[spine].rotation.x = 0.021 * bob + 0.049 * stretch + charge * 0.133 - bite * 0.208 + slump;
    bones[neck].rotation.x =
      0.028 * Math.sin(t * 2.3 - 0.82) +
      charge * 0.365 +
      (kind === "hart" ? bite * 0.674 : 0.32 * bite) +
      slump * 1.563;
    bones[head].rotation.y = 0.076 * Math.sin(t * 1.28) * (1 - walk);
    bones[head].rotation.x = (kind === "drake" ? -0.251 : 0) * bite - 0.115 * charge + 0.037 * Math.cos(t * 1.942);
    bones[jaw].rotation.x = 0.073 + 0.064 * bob + charge * 0.286 + bite * (kind === "drake" ? 0.857 : 0.612);
    bones[rear].rotation.y = (kind === "drake" ? 0.376 : 0.21) * Math.sin(2.059 * t + 0.53 * walk);
    bones[rear].rotation.x = 0.102 * bob;
    for (const { upper, lower, toe, s, front } of limbs) {
      const phase = step + (s * (front ? 1 : -1) > 0 ? Math.PI : 0);
      const swing = Math.sin(phase) * walk * (kind === "drake" ? 0.48 : 0.397);
      const up = Math.max(0, Math.cos(phase)) * walk;
      const lift = front ? bite * (kind === "maul" ? 1.01 : 0.5) : 0;
      bones[upper].rotation.x = swing - lift + (front ? 0.131 : -0.092) * charge;
      bones[lower].rotation.x = up * (front ? 0.596 : -0.433) + lift * 0.54;
      bones[toe].rotation.x = -(bones[upper].rotation.x + bones[lower].rotation.x) * 0.81;
    }
    for (let i = 0; i < wings.length; i++) {
      const wing = bones[wings[i]];
      wing.rotation.z = (i ? 1 : -1) * (-0.342 + 0.129 * bob + 0.948 * charge + 0.53 * bite + 0.116 * stretch);
      wing.rotation.y = (i ? 1 : -1) * (0.378 - 0.34 * bite);
    }
    this.mesh.material.emissive.setRGB(0.441 * hurt + charge * 0.078, 0.067 * hurt, 0.024 * hurt);
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.skeleton.dispose();
    this.mesh.material.dispose();
  }
}

export class Beasts {
  private readonly models = new Models();
  private readonly active = new Map<Monster, Animal>();
  private readonly seen = new Set<Monster>();
  constructor(
    private readonly scene: Scene,
    private readonly field: Frontier
  ) {}
  draw(m: Monster, y: number, scale: number, time: number, gait: Motion, ox: number, oz: number) {
    const species = m.species ?? "hound";
    let animal = this.active.get(m);
    if (!animal) {
      animal = new Animal(this.models.get(species));
      this.active.set(m, animal);
      this.scene.add(animal.mesh);
    }
    this.seen.add(m);
    const bite = m.swing ? Math.sin((Math.PI * m.swing) / SWING_SECONDS) : 0;
    const charge = m.windup ? 1 - m.windup / windupSeconds(m) : 0;
    const forward =
      (bite * (species === "tusker" ? 0.802 : species === "hound" ? 0.67 : 0.497) - 0.119 * charge) * scale;
    const sine = Math.sin(gait.angle),
      cosine = Math.cos(gait.angle);
    // Estimate the local tangent at the four paws. Keep claws in contact on
    // hills without pitching the entire skeleton through a cliff face.
    const slope = (dx: number, dz: number) => {
      const offset = scale * 0.42;
      const high = this.field.height(m.x + dx * offset, m.z + dz * offset);
      const low = this.field.height(m.x - dx * offset, m.z - dz * offset);
      return Math.max(-0.56, Math.min(0.56, Math.atan2(high - low, 2 * offset)));
    };
    const along = slope(sine, cosine),
      across = slope(cosine, -sine);
    animal.mesh.position.set(
      m.x - ox + Math.sin(gait.angle) * forward,
      y + forward * Math.tan(along) - 0.003,
      m.z - oz + Math.cos(gait.angle) * forward
    );
    animal.mesh.rotation.set(-along, gait.angle, across, "YXZ");
    animal.mesh.scale.setScalar(scale);
    animal.pose(species, time + (m.id % 17), gait.step, gait.moving, bite, charge, m.mode === "stunned", m.hit / 0.16);
  }
  finish() {
    for (const [m, animal] of this.active)
      if (!this.seen.has(m)) {
        animal.dispose();
        this.active.delete(m);
      }
    this.seen.clear();
  }
  dispose() {
    for (const animal of this.active.values()) animal.dispose();
    this.active.clear();
    this.models.dispose();
  }
}
