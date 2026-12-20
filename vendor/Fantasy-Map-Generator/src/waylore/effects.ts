import { CONTACT, DODGE_SECONDS, type Encounters, MELEE_RANGE, POWER_INFO, type Wave, waveRadius } from "./encounters";
import { type Block, sweepAngle, sweepPhase } from "./figures";
import { cellAt, inside } from "./terrain";

const tau = Math.PI * 2;
const peak = (t: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

type Defense = ReturnType<Encounters["defense"]>;
export const warnings = {
  windup: { text: "Winding up", color: "#ff9868" },
  dodge: { text: "Dodge now!", color: "#ffe28c" },
  move: { text: "Move clear!", color: "#ff967f" },
  queued: { text: "Dodge queued", color: "#d1eaff" },
  covered: { text: "Protected", color: "#a0f3dc" }
} satisfies Record<Defense, { text: string; color: string }>;

// Draw from the player's point of view even if the attacker is behind the camera.
export function strikeCue(dx: number, dz: number, bearing: number, seconds: number, halfHeight = 0) {
  const angle = Math.atan2(dz, dx) + bearing;
  const clearance = halfHeight * Math.hypot(0.45 * Math.cos(angle), Math.sin(angle));
  const radius = Math.max(46, clearance + 18) + 30 * seconds;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), angle, imminent: seconds <= DODGE_SECONDS };
}

export function strikeRing(remaining: number, defense: Defense) {
  return { radius: 0.8 + 0.65 * remaining, color: warnings[defense].color };
}

export function warnOfStrike(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dz: number,
  bearing: number,
  seconds: number,
  defense: Defense,
  halfHeight = 0
) {
  const cue = strikeCue(dx, dz, bearing, seconds, halfHeight);
  ctx.save();
  ctx.translate(x + cue.x, y + cue.y);
  ctx.rotate(cue.angle);
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-5, 10);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-5, -10);
  ctx.closePath();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#4a161b";
  ctx.stroke();
  ctx.fillStyle = warnings[defense].color;
  ctx.fill();
  if (defense === "dodge") {
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 10);
    ctx.strokeStyle = "#48201a";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = warnings.dodge.color;
    ctx.stroke();
  }
  ctx.restore();
}

export function waveStyle(wave: Wave) {
  const radius = waveRadius(wave);
  const charge = Math.min(1, (1 - wave.time / wave.duration) * 4);
  return {
    radius,
    rim: radius || 0.7 - charge * 0.56,
    color: POWER_INFO[wave.echo ? "Summoning" : wave.powers[0]].color,
    alpha: Math.min(1, wave.time * 5)
  };
}

export function attackEffects(
  box: Block,
  encounters: Pick<Encounters, "cast" | "wave">,
  levels: Float32Array | ((x: number, z: number) => number)
) {
  const { cast, wave } = encounters;
  if (!cast && !wave) return;
  const origin = (cast ?? wave)!;
  const { x, z, powers } = origin;
  const h = typeof levels === "function" ? levels(x, z) : levels[cellAt(x, z)];
  const progress = 1 - origin.time / origin.duration;
  const primary = POWER_INFO[powers[0]].color;
  const accent = POWER_INFO[powers[1] ?? powers[0]].color;
  const height =
    typeof levels === "function" ? levels : (cx: number, cz: number) => (inside(cx, cz) ? levels[cellAt(cx, cz)] : h);
  if (wave) {
    const { radius, rim, alpha, color } = waveStyle(wave);
    const k = radius / wave.radius;
    for (let i = 0; i < 56; i++) {
      const a = (tau * i) / 56;
      const spread = radius ? 0.98 - ((i * 7) % 13) * 0.031 : 1;
      const cx = x + Math.sin(a) * rim * spread,
        cz = z + Math.cos(a) * rim * spread;
      const size = (0.014 + (i % 3) * 0.008) * alpha;
      const rise = peak(k) * (0.08 + (i % 4) * 0.084);
      box(
        cx,
        height(cx, cz) + 0.046 + rise,
        cz,
        size,
        size * (1 + 2 * peak(k)),
        size,
        i % 3 ? color : accent,
        k * 6,
        a
      );
    }
    return;
  }
  if (!cast) return;
  const { toX, toZ } = cast;
  const dx = toX - x,
    dz = toZ - z;
  const heading = Math.atan2(dx, dz);
  if (cast.kind === "slash") {
    // A curved trail follows the swinging hand through the same 150 degree arc as the hit.
    for (let j = 0; j < 35; j++) {
      const t = progress - j * 0.011;
      if (t < 0.06) break;
      const u = sweepPhase(t);
      const a = heading + sweepAngle(t);
      const r = 0.39 + (MELEE_RANGE - 0.39) * Math.sqrt(peak(u));
      const tail = (1 - j / 36) * peak(t);
      for (let k = 0; k < 3; k++) {
        const along = r * (1 - k * 0.11);
        const cx = x + Math.sin(a) * along,
          cz = z + Math.cos(a) * along;
        const s = (0.044 + tail * (0.16 - k * 0.025)) * Math.min(1, cast.time * 11);
        box(
          cx,
          Math.max(h, height(cx, cz)) + 0.27 + u * 0.22 + Math.sin(u * Math.PI) * 0.09,
          cz,
          s,
          s * 0.48,
          s,
          k === 0 ? "#fff9ce" : k === 1 ? primary : accent,
          0,
          a
        );
      }
    }
  } else {
    const rise = height(toX, toZ) - h;
    for (let j = 0; j < 26; j++) {
      const t = progress / CONTACT.bolt - j * 0.015;
      if (t < 0 || t > 1) continue;
      const width = 0.105 * (1 - j / 28);
      const wobble = Math.sin(t * 16) * 0.078;
      box(
        x + dx * t + Math.cos(heading) * wobble,
        h + 0.32 + rise * t + peak(t) * 0.31,
        z + dz * t - Math.sin(heading) * wobble,
        width,
        width,
        width,
        j < 5 ? "#fff8d6" : j % 4 < 2 ? primary : accent,
        t * 9
      );
    }
  }
  const contact = CONTACT[cast.kind];
  const burst = (progress - contact) / (1 - contact);
  if (cast.hit && burst > 0 && (typeof levels === "function" || inside(toX, toZ))) {
    for (let i = 0; i < 11; i++) {
      const a = (i * tau) / 11;
      const d = burst * (0.25 + 0.09 * (i % 4)),
        size = 0.085 * (1 - burst);
      box(
        toX + d * Math.sin(a),
        height(toX, toZ) + 0.25 + peak(burst) * (i % 3) * 0.19,
        toZ + d * Math.cos(a),
        size,
        size * 1.5,
        size,
        i % 2 ? primary : "#fff8df",
        a,
        burst * 4
      );
    }
  }
}
