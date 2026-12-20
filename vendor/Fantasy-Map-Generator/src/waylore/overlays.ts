import type { Disaster } from "./disasters";
import { strikeRing, warnings, warnOfStrike, waveStyle } from "./effects";
import {
  CONTACT,
  DODGE_SECONDS,
  type Encounters,
  MELEE_RANGE,
  type Monster,
  POWER_INFO,
  windupSeconds
} from "./encounters";
import { portrait, sweepAngle, sweepPhase } from "./figures";
import { drawFusion } from "./fusion-art";
import type { Shrine } from "./sanctuaries";
import { shrineIcon, WARDEN_SCALE } from "./shrine-art";
import { shrineState } from "./shrine-hunt";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, variation } from "./terrain";

type Brush = CanvasRenderingContext2D;
const sprites = new WeakMap<Monster, { pose: number; image: HTMLCanvasElement }>();

function sprite(monster: Monster) {
  const pose = Number(monster.hit > 0) + 2 * Number(monster.windup > 0);
  const cached = sprites.get(monster);
  if (cached?.pose === pose) return cached.image;
  const image = portrait(monster);
  sprites.set(monster, { pose, image });
  return image;
}

function label(ctx: Brush, text: string, x: number, y: number, color: string) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#19161bf2";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Echo the compass diamond over the actual landmark. Combat warnings
// take precedence over its caption and are painted on top.
export function drawWaypoint(ctx: Brush, x: number, y: number, name?: string) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.lineTo(7, -13);
  ctx.lineTo(0, -23);
  ctx.lineTo(-7, -13);
  ctx.closePath();
  ctx.fillStyle = "#142420";
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#17201fc9";
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ctx.fillStyle = "#ffda83";
  ctx.stroke();
  ctx.fillRect(-1.5, -14.5, 3, 3);
  if (name) {
    ctx.font = "600 12px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    label(ctx, name, 0, -30, "#ffe3a0");
  }
  ctx.restore();
}

function ring(ctx: Brush, x: number, y: number, r: number, color: string) {
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.48, 0, 0, 2 * Math.PI);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#291928aa";
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function dodgeTrail(ctx: Brush, encounters: Encounters, x: number, y: number, size: number) {
  const progress = 1 - encounters.dodgeTime / DODGE_SECONDS;
  const color = POWER_INFO[encounters.powers[0]].color;
  ctx.save();
  ctx.globalAlpha = Math.sin(progress * Math.PI);
  ring(ctx, x, y, size * (0.31 + progress * 0.32), color);
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 2 - encounters.dodgeHeading);
  for (let i = -2; i <= 2; i++) {
    const length = (1.37 - Math.abs(i) * 0.22) * size;
    const tail = (0.22 + progress * 0.38) * size;
    ctx.fillStyle = i % 2 ? "#fffde4" : color;
    ctx.fillRect(-tail - length, i * size * 0.096, length, Math.max(1, size * 0.042));
  }
  ctx.restore();
}

function showDisaster(ctx: Brush, event: Disaster, ox: number, oy: number, scale: number, time: number) {
  const { kind, phase, tiles, origin } = event;
  const warning = phase === "warning",
    active = phase === "active",
    fire = kind === "wildfire";
  const pulse = (Math.sin(time * 5) + 1) / 2;
  const color = warning ? "#ffde69" : active ? "#ff6f3b" : "#dcc59b";
  let top = Infinity;
  ctx.beginPath();
  for (const i of tiles) {
    const x = ox + (i % COLUMNS) * scale,
      y = oy + Math.floor(i / COLUMNS) * scale;
    top = Math.min(top, y);
    ctx.fillStyle = warning ? `rgba(255, 178, 43, ${0.24 + pulse * 0.3})` : active ? "#633223c9" : "#34282499";
    ctx.fillRect(x, y, scale, scale);
    if (scale < 4) continue;
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0]
    ]) {
      if (tiles.includes(i + dx + dy * COLUMNS)) continue;
      ctx.moveTo(x + ((dx - dy + 1) * scale) / 2, y + ((dy + dx + 1) * scale) / 2);
      ctx.lineTo(x + ((dx + dy + 1) * scale) / 2, y + ((dy - dx + 1) * scale) / 2);
    }
    if (warning) continue;
    const salt = variation(i, 2, origin);
    const drift = (time * 0.8 + salt) % 1;
    const flicker = Math.sin(time * 9 + salt * 15);
    const block = (left: number, bottom: number, size: number, height: number, tint: string) => {
      ctx.fillStyle = tint;
      ctx.fillRect(x + scale * left, y + (1 - bottom - height) * scale, size * scale, height * scale);
    };
    if (active && fire) {
      block(0.14, 0.1, 0.72, 0.68 + flicker * 0.21, "#e84f16");
      block(0.33, 0.22, 0.37, 0.78 + flicker * 0.34, "#ff9e1c");
      block(0.27, 0.15, 0.53, 0.34 - flicker * 0.13, "#ffe776");
      block(0.18 + 0.62 * drift, 0.88 + drift, 0.13, 0.13, "#ffda75");
    } else {
      const lift = active ? Math.abs(flicker) * 0.16 : 0;
      block(0.18, 0.15 + lift, 0.63, fire ? 0.19 : 0.5, fire ? "#291e23" : "#6d5244");
      if (!fire) block(0.18, 0.52 + lift, 0.57, 0.12 + 0.21 * salt, "#c49c77");
    }
    if (salt < 0.26) block(0.28 + drift * 0.55, 0.55 + drift * 1.7, 0.41, 0.43, "#dccbb362");
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  const x = ox + ((origin % COLUMNS) + 0.5) * scale;
  const y = oy + (Math.floor(origin / COLUMNS) + 0.5) * scale;
  if (scale < 4) {
    ctx.beginPath();
    ctx.arc(x, y, 7 + (warning || active ? pulse * 6 : 0), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  const name = fire ? "Wildfire" : "Landslide";
  const text = warning ? `${name} warning` : active ? name : fire ? "Burn scar" : "Debris";
  label(ctx, text, x, Math.min(y - 17, top - 6), color);
}

export function drawOverlays(
  ctx: Brush,
  simulation: WorldSimulation,
  encounters: Encounters,
  originX: number,
  originY: number,
  scale: number,
  time: number,
  player?: { x: number; z: number },
  trackedShrine?: Shrine
): void {
  const disaster = simulation.state.disaster;
  if (!disaster && !player && scale <= 4 && !encounters.shrines.length) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.font = "600 11px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  if (disaster) showDisaster(ctx, disaster, originX, originY, scale, time);
  for (const shrine of encounters.shrines) {
    const tracked = trackedShrine?.tile === shrine.tile;
    const state = shrineState(encounters, shrine);
    const size = Math.round(Math.min(64, Math.max(tracked ? 23 : 17, scale * 1.15)));
    const cx = (shrine.tile % COLUMNS) + 0.5,
      cz = Math.floor(shrine.tile / COLUMNS) + 0.5;
    const x = Math.round(originX + cx * scale),
      y = Math.round(originY + cz * scale);
    const tone = POWER_INFO[shrine.power].color;
    // Lift the icon clear of the traveller when they stand on the shrine.
    const near = player && Math.hypot(player.x - cx, player.z - cz) < 0.9;
    const lift = near ? size * 1.5 : scale > 4 ? size * 0.55 : 0;
    const top = Math.round(y - lift);
    if (tracked || state === "ready") {
      ring(ctx, x, y, size * (0.58 + 0.08 * Math.sin(time * 4)), state === "ready" ? "#ffe088" : tone);
    }
    if (near) {
      ctx.fillStyle = tone;
      ctx.fillRect(x - 1, top, 2, size * 0.72);
    }
    shrineIcon(ctx, x, top, size, shrine.power, state, tracked);
    if (tracked && scale >= 5) label(ctx, shrine.name, x, top - size * 0.5 - 5, tone);
  }
  ctx.restore();
  if (player || scale > 4) drawCombat(ctx, simulation, encounters, originX, originY, scale, time, player);
}

export function drawCombat(
  ctx: Brush,
  simulation: WorldSimulation,
  encounters: Encounters,
  originX: number,
  originY: number,
  scale: number,
  time: number,
  player?: { x: number; z: number }
) {
  ctx.save();
  ctx.font = "600 11px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.imageSmoothingEnabled = false;
  const { a, d } = ctx.getTransform();
  const width = ctx.canvas.width / a,
    height = ctx.canvas.height / d;
  const figureSize = Math.round(Math.min(110, Math.max(13, scale * 1.36)));
  const target = player && encounters.target(player, i => simulation.blocked(i));
  const px = originX + (player?.x ?? 0) * scale,
    py = originY + (player?.z ?? 0) * scale;
  for (const monster of encounters.monsters) {
    const hp = encounters.displayHP(monster);
    if (!hp) continue;
    const defense = monster.windup ? encounters.defense(monster) : undefined;
    if (player && defense)
      warnOfStrike(
        ctx,
        px,
        py,
        monster.x - player.x,
        monster.z - player.z,
        0,
        monster.windup,
        defense,
        figureSize * 0.58
      );
    const size = monster.guardian ? Math.round(figureSize * WARDEN_SCALE) : figureSize;
    const x = Math.round(originX + monster.x * scale),
      y = Math.round(originY + monster.z * scale);
    if (x < -size || y < -size || x > width + size || y > height + size + 24) continue;
    const windup = monster.windup > 0,
      focused = monster === target;
    const tone = POWER_INFO[monster.powers[0]].color;
    const bob = Math.sin(time * 5 + monster.id) * size * (monster.body === "mist" ? 0.075 : 0.026);
    const top = Math.round(y - 0.94 * size + bob);
    ctx.fillStyle = "#22162695";
    ctx.fillRect(x - 0.31 * size, y - 0.05 * size, 0.62 * size, 0.13 * size);
    if (defense && player) {
      const cue = strikeRing(monster.windup / windupSeconds(monster), defense);
      ctx.strokeStyle = cue.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.setLineDash([]);
      ring(ctx, x, y, size * 0.5 * cue.radius, cue.color);
    } else if (focused || monster.ward) ring(ctx, x, y, size * 0.37, monster.ward ? "#ffd776" : tone);
    ctx.drawImage(sprite(monster), Math.round(x - size / 2), top, size, size);
    const crown = monster.guardian ? Math.max(1, Math.round(size / 19)) : 0;
    if (crown) {
      ctx.fillStyle = "#ffce60";
      ctx.fillRect(x - 3.5 * crown, top - 2 * crown, 7 * crown, 2 * crown);
      for (const k of [-3, 0, 3]) ctx.fillRect(x + (k - 0.5) * crown, top - 4 * crown, crown, 2 * crown);
      ctx.fillStyle = tone;
      ctx.fillRect(x - crown, top - 2 * crown, 2 * crown, crown);
    }
    if (monster.guardian || focused || monster.mode !== "patrol" || hp < monster.maxHp || scale >= 15) {
      const bar = Math.max(26, size * 0.75);
      const barY = top - 4 * crown;
      ctx.fillStyle = "#23151e";
      ctx.fillRect(x - bar / 2 - 1, barY - 5, bar + 2, 5);
      ctx.fillStyle = windup ? "#ff5838" : "#ed7968";
      ctx.fillRect(x - bar / 2, barY - 4, bar * (hp / monster.maxHp), 3);
      if (focused || windup || scale >= 15) {
        const warning = defense && warnings[defense];
        label(ctx, warning?.text ?? monster.name, x, barY - 9, warning?.color ?? tone);
      }
    }
  }
  if (player) {
    const size = figureSize;
    const { ward, grace, cast, familiar, wave, burst } = encounters;
    if (burst) drawFusion(ctx, burst, originX, originY, scale);
    if (encounters.dodgeTime > 0) dodgeTrail(ctx, encounters, px, py, size);
    if (ward || grace) ring(ctx, px, py, size * 0.43, grace ? "#c6fff3" : "#ffd776");
    if (wave) {
      const { rim, color, alpha } = waveStyle(wave);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(2, scale * 0.11);
      ctx.beginPath();
      ctx.arc(originX + wave.x * scale, originY + wave.z * scale, rim * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (cast?.kind === "slash") {
      const aim = Math.atan2(cast.toZ - cast.z, cast.toX - cast.x);
      const progress = 1 - cast.time / cast.duration;
      const a = aim - sweepAngle(progress);
      ctx.save();
      ctx.globalAlpha = Math.sin(progress * Math.PI);
      ctx.lineCap = "round";
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k === 0 ? "#fff8cb" : POWER_INFO[cast.powers[(k - 1) % cast.powers.length]].color;
        ctx.lineWidth = Math.max(2, scale * 0.12);
        ctx.beginPath();
        ctx.arc(
          originX + cast.x * scale,
          originY + cast.z * scale,
          (0.76 + (MELEE_RANGE - 0.76) * Math.sin(sweepPhase(progress) * Math.PI) - k * 0.14) * scale,
          a,
          Math.min(aim + 1.31, a + 1.4)
        );
        ctx.stroke();
      }
      ctx.restore();
    } else if (cast) {
      const powers = cast.powers;
      for (let k = 0; k < 15; k++) {
        const t = (1 - cast.time / cast.duration) / CONTACT.bolt - k * 0.018;
        if (t < 0) break;
        if (t > 1) continue;
        const x = originX + (cast.x + (cast.toX - cast.x) * t) * scale;
        const y = originY + (cast.z + (cast.toZ - cast.z) * t) * scale - size * (0.45 + 0.26 * Math.sin(t * Math.PI));
        const s = Math.ceil(size * (0.16 - k * 0.009));
        ctx.fillStyle = k === 0 ? "#ffffdf" : POWER_INFO[powers[k % powers.length]].color;
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
    }
    if (cast?.hit) {
      const progress = 1 - cast.time / cast.duration;
      const contact = CONTACT[cast.kind];
      if (progress >= contact) {
        const burst = (progress - contact) / (1 - contact);
        ctx.save();
        ctx.globalAlpha = 1 - burst;
        ring(
          ctx,
          originX + cast.toX * scale,
          originY + cast.toZ * scale - size * 0.45,
          size * (0.14 + burst * 0.55),
          "#fff4bf"
        );
        ctx.restore();
      }
    }
    if (familiar) {
      const x = originX + familiar.x * scale,
        y = originY + familiar.z * scale - size * (0.41 + 0.08 * Math.sin(time * 5));
      const unit = size / 16;
      ctx.fillStyle = "#693c95";
      ctx.fillRect(x - unit * 2.5, y - 2 * unit, 5 * unit, 4 * unit);
      ctx.fillStyle = POWER_INFO.Summoning.color;
      ctx.fillRect(x - unit * 2, y - 2 * unit, 4 * unit, 3.4 * unit);
      ctx.fillRect(x - unit, y + unit, 2 * unit, 2 * unit);
      ctx.fillStyle = "#fff4ff";
      for (const s of [-1, 1]) ctx.fillRect(x + (s - 0.5) * unit, y - unit, unit, unit);
    }
  }
  ctx.restore();
}
