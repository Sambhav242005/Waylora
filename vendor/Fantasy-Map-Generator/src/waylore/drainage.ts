import type { RiverPoint, Waterway } from "./waterways";

export const DRAINAGE_DEFAULTS = {
  minimumCatchment: 400, // upstream tiles (default)
  minimumRunoff: 300, // relative runoff (default)
  precipitationScale: 32 // Azgaar precipitation units per relative runoff unit (default)
};

// Cardinal neighbors come first to keep equivalent choices stable.
const NEIGHBORS = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1]
];

export interface Drainage {
  downstream: Int32Array; // -1 is open water or the map edge
  filled: Float32Array;
  catchment: Uint32Array;
  runoff: Float32Array;
  streams: Waterway[];
}

export function drainTerrain(
  columns: number,
  rows: number,
  height: Float32Array,
  water: Uint8Array,
  rain: Uint8Array
): Drainage {
  const size = columns * rows;
  const filled = height.slice();
  const downstream = new Int32Array(size).fill(-2);
  const rank = new Int32Array(size).fill(-1);
  const order = new Int32Array(size);
  const heap: number[] = [];
  const less = (a: number, b: number) => filled[a] < filled[b] || (filled[a] === filled[b] && a < b);
  const push = (cell: number) => {
    let i = heap.length;
    heap.push(cell);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!less(cell, heap[parent])) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = cell;
  };
  const pop = () => {
    const result = heap[0],
      last = heap.pop()!;
    if (!heap.length) return result;
    let i = 0;
    while (i * 2 + 1 < heap.length) {
      let child = i * 2 + 1;
      if (child + 1 < heap.length && less(heap[child + 1], heap[child])) child++;
      if (!less(heap[child], last)) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    return result;
  };

  // Only standing water and the map boundary are outlets.
  for (let i = 0; i < size; i++) {
    if (water[i] === 1) {
      downstream[i] = -1;
      continue;
    }
    const x = i % columns,
      z = Math.floor(i / columns);
    if (x === 0 || x === columns - 1 || z === 0 || z === rows - 1) {
      downstream[i] = -1;
      push(i);
    } else {
      const outlet = NEIGHBORS.find(([dx, dz]) => water[i + dz * columns + dx] === 1);
      if (outlet) {
        downstream[i] = i + outlet[1] * columns + outlet[0];
        push(i);
      }
    }
  }

  let count = 0;
  while (heap.length) {
    const i = pop();
    rank[i] = count;
    order[count++] = i;
    const x = i % columns,
      z = Math.floor(i / columns);
    for (const [dx, dz] of NEIGHBORS) {
      const nx = x + dx,
        nz = z + dz;
      if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
      const near = nz * columns + nx;
      if (downstream[near] !== -2) continue;
      downstream[near] = i;
      filled[near] = Math.max(height[near], filled[i]);
      push(near);
    }
  }

  const catchment = new Uint32Array(size);
  const runoff = new Float32Array(size);
  for (let p = 0; p < count; p++) {
    const i = order[p],
      receiver = downstream[i];
    catchment[i] = 1;
    runoff[i] = rain[i] / DRAINAGE_DEFAULTS.precipitationScale;
    if (receiver < 0 || water[receiver] === 1) continue;
    const x = i % columns,
      z = Math.floor(i / columns);
    let best = 0;
    for (const [dx, dz] of NEIGHBORS) {
      if (x + dx < 0 || x + dx >= columns || z + dz < 0 || z + dz >= rows) continue;
      const near = i + dz * columns + dx;
      if (rank[near] < 0 || rank[near] >= p) continue;
      const grade = (filled[i] - filled[near]) / (dx && dz ? Math.SQRT2 : 1);
      if (grade > best) {
        best = grade;
        downstream[i] = near;
      }
    }
  }
  for (let p = count - 1; p >= 0; p--) {
    const i = order[p],
      receiver = downstream[i];
    if (receiver < 0) continue;
    catchment[receiver] += catchment[i];
    runoff[receiver] += runoff[i];
  }

  const active = (i: number) =>
    i >= 0 &&
    water[i] !== 1 &&
    catchment[i] >= DRAINAGE_DEFAULTS.minimumCatchment &&
    runoff[i] >= DRAINAGE_DEFAULTS.minimumRunoff;
  const fromUpstream = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (active(i) && downstream[i] >= 0) fromUpstream[downstream[i]]++;
  }
  const streams: Waterway[] = [];
  const drawn = new Uint8Array(size);
  for (let start = 0; start < size; start++) {
    if (!active(start) || fromUpstream[start]) continue;
    const points: RiverPoint[] = [];
    const point = (i: number) => ({ x: (i % columns) + 0.5, z: Math.floor(i / columns) + 0.5, flow: runoff[i] });
    let i = start;
    while (active(i) && !drawn[i]) {
      points.push(point(i));
      drawn[i] = 1;
      i = downstream[i];
    }
    // Include the confluence or outlet so the rendered branch meets it.
    if (i >= 0) points.push(point(i));
    streams.push({ id: -1 - start, name: "Rainfall river", discharge: points.at(-1)!.flow, points });
  }
  return { downstream, filled, catchment, runoff, streams };
}
