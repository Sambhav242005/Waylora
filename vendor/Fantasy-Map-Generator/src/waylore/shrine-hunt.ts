import { CLAIM_RANGE, denTiles, type Encounters } from "./encounters";
import { placeShrines, type Shrine, trailTo } from "./sanctuaries";
import { COLUMNS, type Terrain, type WorldDirection } from "./terrain";

interface Position {
  x: number;
  z: number;
}

export function worldShrines(
  terrain: Terrain,
  spawn: Position,
  direction: WorldDirection,
  landmarks: number[]
): Shrine[] {
  const occupied = denTiles(terrain, spawn, direction, true);
  for (const tile of landmarks) {
    for (let row = -4; row <= 2; row++) {
      for (let col = -3; col <= 3; col++) occupied.add(tile + row * COLUMNS + col);
    }
  }
  return placeShrines(terrain, spawn, direction.dominant, occupied);
}

export function warden(scene: Encounters, shrine: Shrine) {
  return scene.monsters.find(m => m.guardian === shrine.power && m.id === shrine.guardian);
}

export function shrineState(scene: Encounters, shrine: Shrine) {
  if (scene.blessings.includes(shrine.power)) return "claimed";
  return warden(scene, shrine)?.hp === 0 ? "ready" : "guarded";
}

export function distanceTo(shrine: Shrine, player: Position) {
  return Math.hypot((shrine.tile % COLUMNS) + 0.5 - player.x, Math.floor(shrine.tile / COLUMNS) + 0.5 - player.z);
}

export function nearShrine(scene: Encounters, player: Position) {
  return scene.shrines.find(s => !scene.blessings.includes(s.power) && distanceTo(s, player) <= CLAIM_RANGE);
}

export function bearingTo(shrine: Shrine, player: Position) {
  const dx = (shrine.tile % COLUMNS) + 0.5 - player.x,
    dz = Math.floor(shrine.tile / COLUMNS) + 0.5 - player.z;
  const distance = Math.round(Math.hypot(dx, dz));
  if (!distance) return "Here";
  const direction = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
    (Math.round((Math.atan2(dx, -dz) * 4) / Math.PI) + 8) % 8
  ];
  return `${distance} ${distance === 1 ? "tile" : "tiles"} ${direction}`;
}

export class ShrineTrail {
  private path: number[] = [];
  private hour = -1;
  private start = -1;
  constructor(
    readonly shrine: Shrine,
    private readonly terrain: Parameters<typeof trailTo>[0]
  ) {}
  from(start: number, hour: number, blocked: (tile: number) => boolean) {
    if (hour === this.hour && this.path[1] === start) this.path = this.path.slice(1);
    else if (hour !== this.hour || this.start !== start) {
      this.path = trailTo(this.terrain, start, this.shrine.tile, blocked);
    }
    this.start = start;
    this.hour = hour;
    return this.path;
  }
}
