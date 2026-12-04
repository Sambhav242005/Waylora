import { heightmapTemplates } from "@/data/heightmap-templates";
import { SEA_LEVEL } from "@/utils/height-utils";

export const WAYLORE_SETTLEMENT_DEFAULTS = {
  minimumSpacingFraction: 0.04, // fraction of geometric mean map dimension (default)
  minimumRadius: 2, // explorer tiles (default)
  maximumRadius: 7, // explorer tiles (default)
  populationRadiusScale: 1.5, // logarithmic footprint growth (default)
  neighborRadiusFraction: 0.3 // reserve countryside between footprints (default)
};

export function wayloreSettlementSpacing(): number {
  const { width, height } = options.map.graph;
  return Math.sqrt(width * height) * WAYLORE_SETTLEMENT_DEFAULTS.minimumSpacingFraction;
}

export interface WayloreControls {
  template: string;
  relief: number;
  precipitation: number;
  equator: number;
  pole: number;
}

export function readWayloreControls(params: URLSearchParams): WayloreControls | undefined {
  if (params.get("waylore") !== "1") return;
  const template = params.get("template");
  if (!template || !Object.hasOwn(heightmapTemplates, template)) return;
  const score = (key: string, min: number, max: number) => {
    const raw = params.get(key);
    if (!raw?.trim()) return;
    const value = Number(raw);
    if (Number.isFinite(value) && value >= min && value <= max) return value;
  };
  const relief = score("relief", 0.1, 0.9);
  const precipitation = score("precipitation", 20, 220);
  const equator = score("equator", 15, 40);
  const pole = score("pole", -40, 10);
  if (relief === undefined || precipitation === undefined || equator === undefined || pole === undefined) return;
  return { template, relief, precipitation, equator, pole };
}

export function applyWayloreClimate(controls: WayloreControls): void {
  options.generation.template = controls.template;
  options.map.climate.precipitation = controls.precipitation;
  options.map.climate.temperature.equator = controls.equator;
  options.map.climate.temperature.northPole = controls.pole;
  options.map.climate.temperature.southPole = controls.pole;
}

// Regional climate defaults, calibrated in relative map units.
export function applyRegionalClimate(): void {
  const { h, t, temp, prec } = grid.cells;
  const { width, height } = options.map.graph;
  let center = -1;
  let best = -Infinity;
  for (let i = 0; i < h.length; i++) {
    if (h[i] < SEA_LEVEL || temp[i] < 8) continue;
    const score = temp[i] + Math.min(8, t[i]) * 2 - h[i] / 10 - prec[i] / 20;
    if (score > best) {
      best = score;
      center = i;
    }
  }
  if (center < 0) return;
  const [cx, cy] = grid.points[center];
  for (let i = 0; i < h.length; i++) {
    if (h[i] < SEA_LEVEL) continue;
    const [x, y] = grid.points[i];
    const distance = Math.hypot((x - cx) / (width * 0.23), (y - cy) / (height * 0.22));
    const influence = Math.max(0, 1 - distance);
    const moisture = Math.min(1, Math.max(0, (distance - 0.27) / 0.73));
    prec[i] = Math.round(prec[i] * moisture * moisture);
    temp[i] = Math.min(45, Math.round(temp[i] + 14 * influence));
  }
}

export function applyWayloreRelief(heights: Uint8Array, relief: number): void {
  // Relief gain (default). Preserve the exact water/land split before the native
  // hydrology pass, and let Azgaar form lakes and route rivers over this terrain.
  const gain = 0.6 + 0.8 * relief;
  for (let index = 0; index < heights.length; index++) {
    const height = heights[index];
    if (height > SEA_LEVEL) heights[index] = Math.min(100, Math.round(SEA_LEVEL + (height - SEA_LEVEL) * gain));
  }
}
