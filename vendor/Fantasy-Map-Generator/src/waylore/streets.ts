import type { WorldDirection } from "./terrain";

interface Grid {
  columns: number;
  rows: number;
  roads: Uint8Array;
  water: Uint8Array;
  ground: Float32Array;
  buildings: Uint8Array;
}

type Line = [number, number][];

// Simplified central streets and outer wall from the project's Ashford/Fenstead Watabou GeoJSON exports.
const ashford: Line[] = [
  [
    [0, 0],
    [-12, -1],
    [-29, 6],
    [-70, 16]
  ],
  [
    [-12, -1],
    [-17, -5],
    [-45, -12],
    [-62, -19]
  ],
  [
    [0, 0],
    [-1, -8],
    [-6, -34],
    [1, -60],
    [9, -71]
  ],
  [
    [-17, -5],
    [-19, -22],
    [-32, -38],
    [-45, -44]
  ],
  [
    [0, 0],
    [0, 24],
    [12, 51],
    [26, 74]
  ],
  [
    [0, 0],
    [-28, 23],
    [-61, 38]
  ],
  [
    [-28, 23],
    [-23, 50],
    [-21, 67]
  ],
  [
    [-1, -8],
    [14, -14],
    [33, -39],
    [44, -47],
    [40, -63]
  ]
];
const rampart: Line = [
  [-73, 4],
  [-67, 28],
  [-44, 62],
  [-21, 67],
  [14, 77],
  [39, 72],
  [36, 48],
  [44, 30],
  [35, 16],
  [46, -8],
  [45, -26],
  [65, -47],
  [65, -60],
  [9, -71],
  [-12, -70],
  [-35, -57],
  [-55, -31],
  [-70, -7],
  [-73, 4]
];
const fenstead: Line[] = [
  [
    [0, 0],
    [0, -4],
    [-9, 4],
    [-25, 6]
  ],
  [
    [0, -4],
    [5, -7],
    [8, -30]
  ],
  [
    [0, -4],
    [-6, -8],
    [-24, -8],
    [-29, -11]
  ]
];

export function layStreets(
  grid: Grid,
  town: { x: number; z: number; radius: number },
  layout: WorldDirection["layout"],
  angle: number
): void {
  const { x, z, radius } = town;
  const { columns, rows, water, roads, ground, buildings } = grid;
  const available = (col: number, row: number) => {
    if (col < 0 || col >= columns || row < 0 || row >= rows || Math.hypot(col - x, row - z) > radius) return false;
    const i = row * columns + col;
    return !water[i] && !buildings[i];
  };
  let hub = -1;
  let best = Infinity;
  for (let row = z - radius; row <= z + radius; row++) {
    for (let col = x - radius; col <= x + radius; col++) {
      if (!available(col, row)) continue;
      const i = row * columns + col;
      const distance = Math.hypot(col - x, row - z) - (roads[i] ? 1.5 : 0);
      if (distance >= best) continue;
      best = distance;
      hub = i;
    }
  }
  if (hub < 0) return;

  const centerX = hub % columns;
  const centerZ = Math.floor(hub / columns);
  const plan = new Set([hub]);
  const add = (col: number, row: number) => {
    if (available(col, row)) plan.add(row * columns + col);
  };
  const lanes =
    layout === "hamlet"
      ? fenstead
      : layout === "market"
        ? ashford
        : [ashford[0], ashford[2], ashford[4], ashford[7], rampart];
  const scale = (radius - 0.5) / (layout === "hamlet" ? 32 : 84);
  const cosine = Math.cos(angle) * scale;
  const sine = Math.sin(angle) * scale;
  for (const line of lanes) {
    let previous: [number, number] | undefined;
    for (const [u, v] of line) {
      const endX = centerX + Math.round(u * cosine - v * sine);
      const endZ = centerZ + Math.round(u * sine + v * cosine);
      if (previous) {
        let [col, row] = previous;
        const dx = endX - col,
          dz = endZ - row;
        // A one-cell lane must stay connected under cardinal movement.
        while (col !== endX || row !== endZ) {
          if (Math.abs((endX - col) * dz) >= Math.abs((endZ - row) * dx) && col !== endX) col += Math.sign(dx);
          else row += Math.sign(dz);
          add(col, row);
        }
      } else add(endX, endZ);
      previous = [endX, endZ];
    }
  }
  if (layout === "market" && radius >= 4) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) add(centerX + dx, centerZ + dz);
  }

  // Find a dry link to the old trade route. A coastal obstacle may cut a branch off the plan.
  function visit(i: number, accept: (next: number) => void) {
    const col = i % columns,
      row = Math.floor(i / columns);
    for (const [nx, nz] of [
      [col - 1, row],
      [col + 1, row],
      [col, row - 1],
      [col, row + 1]
    ]) {
      const next = nz * columns + nx;
      if (available(nx, nz) && Math.abs(ground[next] - ground[i]) <= 6) accept(next);
    }
  }
  const parent = new Map([[hub, -1]]);
  for (const i of parent.keys()) {
    if (roads[i]) {
      for (let j = i; j !== -1; j = parent.get(j)!) plan.add(j);
      break;
    }
    visit(i, n => {
      if (!parent.has(n)) parent.set(n, i);
    });
  }
  const reachable = new Set([hub]);
  for (const i of reachable) {
    roads[i] = 1;
    visit(i, n => {
      if (plan.has(n)) reachable.add(n);
    });
  }
}
