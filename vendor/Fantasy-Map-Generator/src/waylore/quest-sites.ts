import { type Frontier, type Place, scatter } from "./frontier";
import { distance } from "./trail-book";

export function storySeed(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

// All stops belong to one walkable component, even on an island with no roads.
// Prefer dry land. A small raft can carry a stop if the entire ring is offshore.
export function questSites(field: Frontier, landing: Place, seed: number) {
  const radius = 18;
  const neighbours = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0]
  ];
  const visited = new Set<number>([0]);
  const queue = [landing];
  const candidates: { point: Place; penalty: number }[] = [];
  for (let i = 0; i < queue.length; i++) {
    const { x, z } = queue[i];
    for (const [dx, dz] of neighbours) {
      const point = { x: x + dx, z: z + dz };
      const range = distance(landing, point);
      if (range > radius) continue;
      const code = (point.x - landing.x) * (2 * radius + 1) + point.z - landing.z;
      if (visited.has(code)) continue;
      visited.add(code);
      if (!field.canEnter(point.x, point.z)) continue;
      queue.push(point);
      if (range < 4) continue;
      const land = field.at(point.x, point.z);
      if (land.ruin || land.village || land.dwelling !== undefined) continue;
      // A tile centre is a mesh vertex. Compare it with the four neighbours
      // so a tent or clue is less likely to disappear into a steep bank.
      let penalty = land.water ? 60 : 0;
      for (const [a, b] of neighbours) {
        const side = field.at(point.x + a, point.z + b);
        penalty += side.tree || side.ruin ? 1.2 : Math.min(1, Math.abs(land.height - side.height) * 0.6);
      }
      candidates.push({ point, penalty });
    }
  }

  // Spread the routes around the landing. Keep the two outcomes on different trails.
  const stops: Place[] = [];
  const angle = scatter(3, 6, seed) * Math.PI * 2;
  for (const [offset, range] of [
    [0, 6],
    [0.45, 11],
    [1.1, 15],
    [-0.15, 16],
    [2.7, 7],
    [3.25, 13],
    [2.1, 14],
    [-1.3, 9],
    [-1.92, 15]
  ]) {
    const target = { x: landing.x + range * Math.sin(angle + offset), z: landing.z - range * Math.cos(angle + offset) };
    let best = landing;
    let score = Infinity;
    for (const { point, penalty } of candidates) {
      const cost = distance(target, point) + penalty;
      if (cost >= score || stops.some(p => distance(p, point) < 5)) continue;
      best = point;
      score = cost;
    }
    stops.push(best);
  }
  return stops;
}
