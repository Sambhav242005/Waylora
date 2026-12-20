import { CONTACT, type Monster, POWER_INFO, SWING_SECONDS, windupSeconds } from "./encounters";

export type Block = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: string,
  pitch?: number,
  roll?: number
) => void;
export type TravellerAction = "swipe" | "slam" | "cast" | "summon" | "dash" | "fusion";

interface TravellerPose {
  time?: number;
  moving?: boolean | number;
  action?: TravellerAction;
  progress?: number;
  color?: string;
  secondColor?: string;
  hit?: number;
  variant?: number;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const pulse = (t: number) => (t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t));

// Local +Z is forward. Connect the two joints with a block aligned along its Y axis.
function limb(
  box: Block,
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  w: number,
  d: number,
  color: string
) {
  const dx = tx - x,
    dy = ty - y,
    dz = tz - z;
  const span = Math.hypot(dy, dz);
  box(
    (x + tx) / 2,
    (y + ty) / 2,
    (z + tz) / 2,
    w,
    Math.hypot(dx, span) + w * 0.2,
    d,
    color,
    Math.atan2(-dz, -dy),
    Math.atan2(dx, span)
  );
}

function lean(box: Block, pivot: number, offset: number, pitch: number, roll: number): Block {
  const a = Math.cos(pitch),
    b = Math.sin(pitch),
    c = Math.cos(roll),
    d = Math.sin(roll);
  return (x, y, z, w, h, depth, color, rx = 0, rz = 0) => {
    const dy = x * d + (y - pivot) * c;
    box(
      x * c - (y - pivot) * d,
      pivot + dy * a - z * b + offset,
      z * a + dy * b,
      w,
      h,
      depth,
      color,
      pitch + rx,
      roll + rz
    );
  };
}

// The blade and both trails cross the aiming direction on the contact frame.
export const sweepPhase = (t: number) => clamp(0.5 + (t - CONTACT.slash) / 0.72);
export const sweepAngle = (t: number) => ((sweepPhase(t) - 0.5) * 5 * Math.PI) / 6;

export function travellerMotion(action: TravellerAction | undefined, progress: number) {
  const wave = pulse(progress);
  const swipe = action === "swipe" ? wave : 0;
  const cast = action === "cast" ? wave : 0;
  const summon = action === "summon" ? wave : 0;
  const dash = action === "dash" ? wave : 0;
  const fusion = action === "fusion" ? wave : 0;
  const gather = action === "fusion" ? pulse(progress / 0.46) : 0;
  const release = action === "fusion" ? pulse((progress - 0.28) / 0.72) : 0;
  const lift = action === "slam" ? pulse(progress / 0.21) : 0;
  const slam = action === "slam" ? clamp((progress - 0.13) / 0.12) * (1 - clamp((progress - 0.33) / 0.48)) : 0;
  return { wave, swipe, cast, summon, dash, fusion, gather, release, lift, slam };
}

export function traveller(draw: Block, step: number, cloak: string, accent: string, pose: TravellerPose = {}) {
  const { time = 0, progress = 0, action, variant, hit = 0, color = "#ffde98" } = pose;
  const breath = Math.sin(time * 3.6);
  const { wave, swipe, cast, summon, dash, fusion, gather, release, lift, slam } = travellerMotion(action, progress);
  const walk = Number(pose.moving ?? step !== 0) * (1 - slam);
  const swing = Math.sin(step) * walk;
  const offset = breath * 0.014 + Math.abs(swing) * 0.034 - 0.124 * slam + 0.055 * lift;
  const pitch = 0.115 * walk + 0.5 * dash + 0.67 * slam + 0.23 * swipe - 0.39 * hit + 0.22 * gather - 0.18 * release;
  const roll = -0.09 * swing + (progress - 0.47) * swipe * 0.87 + hit * 0.21;
  const box = lean(draw, 0.27, offset, pitch, roll);
  const hair = variant === undefined ? "#3c2e36" : variant < 0.33 ? "#944a31" : variant < 0.66 ? "#413031" : "#c7ad87";
  const skin = variant === undefined ? "#dfab77" : variant < 0.5 ? "#b57c58" : "#e3af7d";
  for (const s of [-1, 1]) {
    const x = s * 0.097,
      footZ = s * swing * 0.155,
      kneeZ = footZ * 0.5 + 0.02 + slam * 0.077;
    const raise = 0.11 * Math.max(0, s * Math.cos(step)) * walk + 0.03 * lift;
    limb(draw, x, 0.275 + offset, 0, x, 0.145 + raise * 0.6, kneeZ, 0.147, 0.148, "#28212b");
    limb(draw, x, 0.145 + raise * 0.6, kneeZ, x, 0.06 + raise, footZ, 0.132, 0.13, "#332937");
    draw(x, 0.054 + raise, footZ + 0.027, 0.157, 0.105, 0.202, "#513633", -0.12 * s * swing);
    const side = s > 0 ? 1 : 0;
    const sweep = swipe * side;
    const arc = sweepAngle(progress);
    const handX =
      s * (0.235 + 0.17 * summon + 0.06 * lift - 0.147 * gather + 0.23 * release) +
      sweep * (Math.sin(arc) * 0.345 - 0.095);
    const handY =
      0.315 +
      0.04 * Math.abs(swing) +
      0.61 * lift +
      0.091 * slam +
      0.37 * summon +
      0.2 * gather +
      0.45 * release +
      0.245 * cast +
      0.26 * sweep +
      0.016 * breath;
    const handZ =
      0.042 -
      0.18 * s * swing * (1 - wave) +
      0.29 * cast +
      0.14 * summon +
      0.27 * slam +
      0.315 * Math.cos(arc) * sweep +
      0.29 * gather +
      0.16 * release;
    const elbowX = 0.241 * s + (handX - 0.23 * s) * 0.48;
    const elbowY = (0.53 + handY) / 2 - 0.047 * (cast + sweep + summon);
    const elbowZ = handZ * 0.42 - 0.037 + 0.11 * lift;
    limb(box, 0.206 * s, 0.527, 0, elbowX, elbowY, elbowZ, 0.135, 0.145, cloak);
    limb(box, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.111, 0.12, "#77503e");
    box(handX, handY, handZ, 0.122, 0.113, 0.126, skin);
    if (sweep > 0.01) {
      for (let k = 1; k <= 6; k++) {
        const reach = k * 0.114 * sweep;
        box(
          handX + Math.sin(arc) * reach,
          handY + 0.08 * reach,
          handZ + Math.cos(arc) * reach,
          0.129 * sweep,
          0.085 * sweep,
          0.129 * sweep,
          k % 2 ? color : "#fff1c5",
          0,
          arc
        );
      }
    }
    if (cast + summon + lift + fusion > 0.01) {
      const glow = 0.167 * (cast + summon + lift) + 0.22 * fusion;
      const tint = side && fusion ? (pose.secondColor ?? color) : color;
      box(handX, handY + 0.035, handZ + 0.112, glow, glow, glow, tint, time * 9, s * time * 6);
    }
  }
  box(0, 0.406, 0, 0.34, 0.39, 0.215, hit > 0.5 ? "#f58664" : cloak);
  box(0, 0.373, 0, 0.36, 0.065, 0.23, "#624034");
  box(0, 0.375, 0.12, 0.08, 0.07, 0.03, "#edbc55");
  box(0, 0.67, 0, 0.34, 0.31, 0.31, skin);
  box(0, 0.758, -0.03, 0.382, 0.2, 0.385, hair);
  box(0, 0.684, -0.137, 0.382, 0.21, 0.155, hair);
  if (variant !== undefined && variant > 0.48) {
    box(0, 0.811, -0.007, 0.49, 0.043, 0.453, variant > 0.78 ? "#d8a459" : accent);
    box(0, 0.856, -0.024, 0.348, 0.079, 0.315, cloak);
  }
  const blink = (time + (variant ?? 0) * 4) % 4.1 > 3.98;
  for (const s of [-1, 1]) box(s * 0.081, 0.647, 0.16, 0.045, blink ? 0.012 : 0.05, 0.021, "#231f29");
  box(0, 0.57, 0, 0.418, 0.094, 0.37, accent);
  const flap =
    0.105 + 0.085 * Math.sin(time * 4) + walk * (0.57 + 0.2 * Math.sin(step * 2)) + 0.43 * swipe + 0.68 * release;
  const tailY = 0.383 - 0.133 * Math.cos(flap),
    tailZ = -0.142 - 0.133 * Math.sin(flap);
  box(0, 0.464, -0.142, 0.385, 0.19, 0.062, accent);
  box(0, tailY, tailZ, 0.409, 0.27, 0.056, accent, flap);
  box(0, tailY * 2 - 0.383, tailZ * 2 + 0.142, 0.416, 0.034, 0.065, "#ffcc7b", flap);
  box(0, 0.455, -0.205, 0.145, 0.14, 0.061, "#603631");
  box(0, 0.468, -0.246, 0.075, 0.076, 0.03, "#ffd978");
}

export function creature(
  draw: Block,
  monster: Monster,
  time: number,
  gait: { step?: number; moving?: boolean | number } = {}
) {
  const walk = Number(gait.moving ?? 0);
  const step = gait.step ?? 0;
  const attack = monster.swing > 0 ? pulse(1 - monster.swing / SWING_SECONDS) : 0;
  const charge = monster.windup > 0 ? 0.35 + 0.65 * clamp(1 - monster.windup / windupSeconds(monster)) : 0;
  const hurt = clamp(monster.hit / 0.16);
  const dazed = monster.mode === "stunned" ? Math.min(1, monster.recovery * 4) : 0;
  const box = lean(
    draw,
    0.39,
    -0.151 * dazed - 0.06 * charge,
    0.53 * attack - 0.32 * charge - 0.49 * hurt + 0.39 * dazed,
    0.095 * Math.sin(step) * walk + 0.21 * hurt + 0.23 * dazed * Math.sin(time * 8)
  );
  const { body, head, mouth, hands, powers } = monster;
  const main = monster.hit > 0 ? "#fffacd" : POWER_INFO[powers[0]].color;
  const trim = monster.windup > 0 ? "#ff5031" : POWER_INFO[powers[1] ?? powers[0]].color;
  const dark = body === "mist" ? "#312845" : body === "shell" ? "#263742" : "#452d32";
  const bone = "#efd9a1";
  const sway = Math.sin(time * 5 + monster.id);
  const lift = body === "mist" ? 0.23 + sway * 0.08 : sway * 0.022 + Math.abs(Math.sin(step)) * walk * 0.044;
  const size = body === "shell" ? 0.83 : 0.64;
  box(0, 0.55 + lift, 0, size, 0.57, 0.57, dark);
  box(0, 0.56 + lift, 0.25, 0.53, 0.32, 0.14, main);
  box(0, 0.555 + lift, 0.33, 0.33, 0.16, 0.07, dark);
  if (body === "shell") {
    for (let y = 0; y < 3; y++) box(0, 0.48 + lift + y * 0.19, -0.28, 0.91 - 0.08 * y, 0.16, 0.45, main);
  }
  if (body === "hide") box(0, 0.76 + lift, -0.24, 0.76, 0.32, 0.47, "#8b5a43");
  for (const s of [-1, 1]) {
    if (body === "mist") {
      box(0.27 * s, 0.18 + lift, 0.02, 0.14, 0.26, 0.18, main);
      box(0.34 * s, 0.17 + sway * 0.1, 0.04, 0.11, 0.11, 0.12, trim);
    } else {
      const z = s * Math.sin(step) * 0.204 * walk;
      const rise = Math.max(0, s * Math.cos(step)) * walk * 0.157;
      limb(draw, s * 0.22, 0.4 + lift - dazed * 0.13, 0, s * 0.22, 0.09 + rise, z, 0.226, 0.276, dark);
      draw(s * 0.22, 0.097 + rise, z + 0.08, 0.29, 0.19, 0.39, main);
    }
    const fist = 0.45 + lift + 0.625 * charge + attack * 0.19 + s * sway * 0.035 - dazed * 0.039;
    const reach = 0.48 * attack + 0.17 * charge - s * Math.sin(step) * walk * 0.184;
    limb(box, s * 0.361, 0.715 + lift, 0, s * 0.52, fist, 0.135 + reach, 0.211, 0.24, dark);
    if (hands === "gauntlets") {
      box(0.52 * s, fist, 0.23 + reach, 0.35, 0.39, 0.42, trim);
      box(0.52 * s, fist, 0.455 + reach, 0.24, 0.1, 0.05, dark);
    } else {
      box(0.53 * s, fist, 0.17 + reach, 0.226, 0.223, 0.26, trim);
      for (let n = -1; n <= 1; n++)
        box(0.53 * s + n * 0.09, fist - 0.094, 0.325 + reach, 0.055, hands === "talons" ? 0.36 : 0.15, 0.105, bone);
    }
  }
  const y = lift + 0.965;
  if (dazed) {
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + i * 2.094;
      draw(Math.sin(a) * 0.39, 1.46 + 0.08 * Math.sin(a * 2), Math.cos(a) * 0.39, 0.1, 0.1, 0.1, "#ffdc78", a, a);
    }
  }
  box(0, y, 0.15, 0.65, 0.465, 0.49, head === "mask" ? bone : dark);
  box(0, y + 0.175, 0.195, 0.71, 0.146, 0.5, main);
  for (const s of [-1, 1]) {
    if (head === "horns") {
      box(s * 0.376, y + 0.255, 0.12, 0.166, 0.29, 0.2, bone);
      box(s * 0.45, y + 0.45, 0.12, 0.098, 0.154, 0.12, bone);
    } else if (head === "antlers") {
      box(s * 0.24, y + 0.31, 0.12, 0.087, 0.33, 0.09, trim);
      box(s * 0.365, y + 0.443, 0.12, 0.337, 0.08, 0.09, trim);
      for (const n of [0.38, 0.504]) box(s * n, y + 0.548, 0.12, 0.065, 0.219, 0.076, bone);
    } else {
      box(s * 0.275, y + 0.155, 0.32, 0.16, 0.374, 0.196, bone);
      box(s * 0.219, y, 0.417, 0.2, 0.26, 0.055, bone);
    }
    box(s * 0.154, y + 0.023, 0.439, 0.237, 0.14, 0.076, "#211925");
    box(s * 0.143, y + 0.034, 0.485, 0.138, 0.076, 0.03, monster.windup > 0 ? "#ffffff" : trim);
  }
  box(0, y - 0.153, 0.407, 0.403, 0.143, 0.13, "#231421");
  if (mouth === "beak") {
    box(0, y - 0.101, 0.49, 0.199, 0.151, 0.21, "#e9a447");
    box(0, y - 0.15, 0.615, 0.119, 0.092, 0.07, bone);
  } else if (mouth === "maw") {
    box(0, y - 0.165, 0.498, 0.36, 0.19, 0.091, "#a8314b");
    box(0, y - 0.158, 0.555, 0.19, 0.088, 0.02, "#28142a");
  } else for (const s of [-1, 1]) box(s * 0.139, y - 0.163, 0.514, 0.076, 0.153, 0.079, bone);
}

// A small orthographic portrait for the field guide and overhead camera.
export function portrait(monster: Monster) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  const blocks: Parameters<Block>[] = [];
  creature((...part) => blocks.push(part), monster, 0);
  blocks.sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  for (const [x, y, , w, h, , color] of blocks) {
    const left = Math.round(48 + 46 * (x - w / 2)),
      top = Math.round(91 - 46 * (y + h / 2));
    ctx.fillStyle = "#18161f";
    ctx.fillRect(left - 1, top - 1, Math.ceil(46 * w) + 2, Math.ceil(46 * h) + 2);
    ctx.fillStyle = color;
    ctx.fillRect(left, top, Math.ceil(46 * w), Math.ceil(46 * h));
  }
  return canvas;
}
