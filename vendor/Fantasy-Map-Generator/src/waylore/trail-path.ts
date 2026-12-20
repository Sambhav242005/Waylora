import { FlatQueue } from "@/utils/flat-queue";
import type { Frontier, Place } from "./frontier";

// Plan just beyond the chart, even if the destination is billions of cells
// away. Local indices also keep consecutive cells distinct on signed maps.
const radius = 56;
const width = 2 * radius + 1;
const size = width * width;
const centre = radius * width + radius;
const directions = [-width, 1, width, -1, -width + 1, width + 1, width - 1, -width - 1];

export class TrailPath {
  private readonly open = new FlatQueue();
  private readonly cost = new Float32Array(size);
  private readonly via = new Uint16Array(size);
  private readonly ground = new Int8Array(size);
  private readonly closed = new Uint8Array(size);
  private x = NaN;
  private z = NaN;
  private goalX = NaN;
  private goalZ = NaN;
  private path: Place[] = [];

  plan(field: Frontier, from: Place, target: Place): readonly Place[] {
    const x = Math.floor(from.x),
      z = Math.floor(from.z);
    const tx = Math.floor(target.x),
      tz = Math.floor(target.z);
    if (x === this.x && z === this.z && tx === this.goalX && tz === this.goalZ) return this.path;
    this.x = x;
    this.z = z;
    this.goalX = tx;
    this.goalZ = tz;
    this.path = [];
    if (tx === x && tz === z) return this.path;
    const scale = Math.max(1, Math.max(Math.abs(tx - x), Math.abs(tz - z)) / (radius - 2));
    const endX = radius + Math.round((tx - x) / scale);
    const endZ = radius + Math.round((tz - z) / scale);
    const wx = (i: number) => x + (i % width) - radius + 0.5;
    const wz = (i: number) => z + Math.floor(i / width) - radius + 0.5;
    const remaining = (i: number) => Math.hypot(endX - (i % width), endZ - Math.floor(i / width));
    const { open, cost, via, ground, closed } = this;
    open.clear();
    ground.fill(0);
    closed.fill(0);
    cost.fill(Infinity);
    cost[centre] = 0;
    open.push(centre, 0);

    // Prefer dry ground. Water is slower but still swimmable. Tile centres
    // and the two sides of a diagonal use the same collision test as walking.
    const terrain = (i: number) => {
      if (!ground[i]) {
        const a = wx(i),
          b = wz(i);
        ground[i] = !field.canEnter(a, b) ? -1 : field.at(a, b).water ? 2 : 1;
      }
      return ground[i];
    };
    let best = centre;
    let nearest = remaining(best);
    const goalBlocked = terrain(endZ * width + endX) < 0;
    for (let budget = 960; open.length && budget > 0; ) {
      const current = open.pop();
      if (closed[current]) continue;
      closed[current] = 1;
      budget--;
      const range = remaining(current);
      if (range < nearest) {
        nearest = range;
        best = current;
      }
      if (range === 0 || (goalBlocked && range <= Math.SQRT2)) break;
      if (current < width || current >= size - width || current % width === 0 || current % width === width - 1)
        continue;
      for (const delta of directions) {
        const next = current + delta;
        if (closed[next] || terrain(next) < 0) continue;
        const diagonal = Math.abs(delta) !== 1 && Math.abs(delta) !== width;
        if (diagonal) {
          const side = Math.sign(delta) * width;
          if (terrain(current + side) < 0 || terrain(next - side) < 0) continue;
        }
        const travel = cost[current] + ground[next] * (diagonal ? Math.SQRT2 : 1);
        if (travel + 0.0001 >= cost[next]) continue;
        via[next] = current;
        cost[next] = travel;
        open.push(next, travel + remaining(next) * 1.08);
      }
    }
    for (let i = best; i !== centre; i = via[i]) this.path.push({ x: wx(i), z: wz(i) });
    return this.path.reverse();
  }
}
