import { DODGE_SECONDS, type Encounters, MELEE_RANGE, POWER_INFO, waveRadius } from "./encounters";
import type { Block } from "./figures";
import { cellAt, inside } from "./terrain";

const tau = Math.PI * 2;
const peak = (t: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));

// Draw from the player's point of view even if the attacker is behind the camera.
export function strikeCue(dx: number, dz: number, bearing: number, seconds: number) {
  const angle = Math.atan2(dz, dx) + bearing;
  const radius = 46 + 30 * seconds;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), angle, imminent: seconds <= DODGE_SECONDS };
}

export function warnOfStrike(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dz: number,
  bearing: number,
  seconds: number
) {
  const cue = strikeCue(dx, dz, bearing, seconds);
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
  ctx.fillStyle = cue.imminent ? "#fff3bc" : "#ff6035";
  ctx.fill();
  if (cue.imminent) {
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 10);
    ctx.strokeStyle = "#ff5332";
    ctx.stroke();
  }
  ctx.restore();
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
    const radius = waveRadius(wave);
    const charge = Math.min(1, progress * 4);
    const end = Math.min(1, wave.time * 5);
    const color = wave.echo ? POWER_INFO.Summoning.color : primary;
    for (let i = 0; i < 56; i++) {
      const a = (tau * i) / 56;
      const r = radius || 0.7 - charge * 0.56;
      const cx = x + Math.sin(a) * r,
        cz = z + Math.cos(a) * r;
      const y = height(cx, cz);
      const width = (0.025 + 0.097 * r) * end;
      box(cx, y + 0.05 + 0.038 * (i % 2), cz, width, 0.08 * end, width, i % 4 ? color : "#fff7cc");
      if (i % 2 || !radius) continue;
      const k = radius / wave.radius;
      const spread = 0.87 - (i % 5) * 0.068;
      const bx = x + Math.sin(a) * r * spread,
        bz = z + Math.cos(a) * r * spread;
      const s = (0.048 + (i % 3) * 0.029) * end;
      const rise = peak(k) * (0.15 + (i % 4) * 0.14);
      box(bx, height(bx, bz) + s / 2 + rise, bz, s, s * (1 + peak(k)), s, i % 6 ? accent : "#92684d", k * 6, a);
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
      const u = Math.min(1, (t - 0.06) / 0.72);
      const a = heading + ((u - 0.5) * Math.PI * 5) / 6;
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
      const t = progress * 1.26 - j * 0.015;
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
  const burst = (progress - (cast.kind === "slash" ? 0.42 : 0.68)) / (cast.kind === "slash" ? 0.58 : 0.32);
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
