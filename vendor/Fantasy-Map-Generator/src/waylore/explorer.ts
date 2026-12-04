import { DRAINAGE_DEFAULTS } from "./drainage";
import { journeyGoal } from "./journey";
import { SIMULATION_DEFAULTS, type WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, inside, landColor, ROWS, riverColor, type Terrain, variation } from "./terrain";
import { TERRAIN_TEXELS as TEXELS } from "./waterways";
import { weatherFront, weatherNoise } from "./weather";

export const DEFAULT_TILE_PIXELS = 9; // display scale in CSS pixels (default)
const WALK_SPEED = 12;
const WATER = "#3d7387";

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function paintGround(terrain: Terrain, simulation?: WorldSimulation): HTMLCanvasElement {
  const sheet = newCanvas(COLUMNS * TEXELS, ROWS * TEXELS);
  const ctx = sheet.getContext("2d")!;
  const image = ctx.createImageData(sheet.width, sheet.height);
  const palette = new Map<string, [number, number, number]>();
  const channelColor = Number.parseInt(riverColor.slice(1), 16);
  for (let z = 0; z < ROWS; z++) {
    for (let x = 0; x < COLUMNS; x++) {
      const i = cellAt(x, z);
      const { heights, water, roads } = terrain;
      const h = simulation ? terrain.ground[i] : heights[i];
      const east = heights[x + 1 < COLUMNS ? i + 1 : i];
      const south = heights[z + 1 < ROWS ? i + COLUMNS : i];
      const sea = water[i] === 1 && (!simulation || simulation.ocean[i] || simulation.state.surface[i] > 0.005);
      const bridge = water[i] === 2 && roads[i];
      const color = sea
        ? WATER
        : water[i] === 1
          ? "#b6a27b"
          : bridge
            ? "#bd9c62"
            : h > 60 && terrain.biomes[i] > 3 && terrain.biomes[i] < 10 && !roads[i]
              ? "#aeb19c"
              : landColor(terrain, i);
      let rgb = palette.get(color);
      if (!rgb) {
        const hex = Number.parseInt(color.slice(1), 16);
        rgb = [hex >> 16, (hex >> 8) & 255, hex & 255];
        palette.set(color, rgb);
      }
      const noise = variation(x, z, terrain.seed);
      const relief = Math.max(-11, Math.min(12, (east + south - 2 * h) * 2.8));
      const wetSoil = simulation ? (simulation.state.soil[i] / SIMULATION_DEFAULTS.soilCapacity) * 12 : 0;
      const tone = sea ? (h / 20) * 24 - 10 : relief + (noise - 0.5) * 13 + terrain.cuts[i] / 30 - wetSoil;
      const dune =
        !water[i] && !roads[i] && terrain.biomes[i] === 1
          ? 9 * Math.cos(z * 0.68 + Math.sin(x * 0.13 + terrain.seed) * 2)
          : 0;
      const [red, green, blue] = rgb.map(channel => channel + dune);
      for (let py = 0; py < TEXELS; py++) {
        for (let px = 0; px < TEXELS; px++) {
          const wrinkle = variation(x * TEXELS + px, z * TEXELS + py, terrain.seed + 1);
          const pixelIndex = (z * TEXELS + py) * sheet.width + x * TEXELS + px;
          const river = roads[i] ? 0 : terrain.riverPixels[pixelIndex];
          const ripple = (sea || river) && (z * TEXELS + py + Math.floor((x * TEXELS + px) / 13)) % 19 === 0;
          const detail = bridge ? (py === 0 ? -23 : 3) : ripple ? 12 : (wrinkle - 0.5) * (sea ? 5 : 14);
          const pixel = pixelIndex * 4;
          // Shallow streams use a muted palette and retain the relief beneath them.
          const channelWetness = simulation ? Math.min(1, simulation.state.surface[i] / 0.03) : 1;
          const opacity = (river === 2 ? 1 : river === 1 ? 0.68 : 0) * channelWetness;
          const tint = river === 2 ? channelColor : 0x537f83;
          image.data[pixel] = (red + tone) * (1 - opacity) + (tint >> 16) * opacity + detail;
          image.data[pixel + 1] = (green + tone) * (1 - opacity) + ((tint >> 8) & 255) * opacity + detail;
          image.data[pixel + 2] = (blue + tone) * (1 - opacity) + (tint & 255) * opacity + detail;
          image.data[pixel + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  for (let z = 1; z < ROWS - 1; z++) {
    for (let x = 1; x < COLUMNS - 1; x++) {
      const i = cellAt(x, z),
        px = x * TEXELS,
        py = z * TEXELS;
      if (terrain.roads[i]) {
        ctx.fillStyle = "#725c3c";
        if (!terrain.roads[i - 1]) ctx.fillRect(px, py, 1, TEXELS);
        if (!terrain.roads[i + 1]) ctx.fillRect(px + TEXELS - 1, py, 1, TEXELS);
        if (!terrain.roads[i - COLUMNS]) ctx.fillRect(px, py, TEXELS, 1);
        if (!terrain.roads[i + COLUMNS]) ctx.fillRect(px, py + TEXELS - 1, TEXELS, 1);
        if (terrain.water[i] === 2) {
          ctx.fillStyle = "#ead3a2";
          ctx.fillRect(px + 1, py + 1, TEXELS - 2, 1);
        }
      }
      if (!terrain.buildings[i]) continue;
      ctx.fillStyle = "#302b24";
      ctx.fillRect(px, py, TEXELS + 1, TEXELS + 1);
      ctx.fillStyle = terrain.buildings[i] === 2 ? "#b45e42" : "#986244";
      ctx.fillRect(px, py, TEXELS, TEXELS - 1);
      ctx.fillStyle = "#dfb980";
      ctx.fillRect(px, py + TEXELS - 1, TEXELS, 1);
      ctx.fillStyle = "#e9a477";
      ctx.fillRect(px, py, TEXELS, 1);
    }
  }
  return sheet;
}

function treeSprite(kind: number): HTMLCanvasElement {
  const sprite = newCanvas(15, 18);
  const ctx = sprite.getContext("2d")!;
  if (kind === 4 || kind === 5) {
    if (kind === 4) {
      ctx.fillStyle = "#4b6542";
      ctx.fillRect(6, 5, 3, 12);
      ctx.fillRect(3, 8, 2, 5);
      ctx.fillRect(4, 11, 3, 2);
      ctx.fillRect(9, 9, 3, 2);
      ctx.fillRect(11, 6, 2, 4);
      ctx.fillStyle = "#8eaa65";
      ctx.fillRect(6, 5, 1, 11);
    } else {
      ctx.fillStyle = "#69482e";
      ctx.fillRect(7, 6, 2, 11);
      ctx.fillRect(4, 6, 4, 2);
      ctx.fillStyle = "#596736";
      ctx.fillRect(1, 3, 13, 4);
      ctx.fillStyle = "#889047";
      ctx.fillRect(3, 2, 9, 2);
    }
    return sprite;
  }
  const pine = kind === 2;
  const colors =
    kind === 3
      ? ["#354e35", "#527347", "#789252"]
      : pine
        ? ["#244b39", "#3d694c", "#5b8251"]
        : ["#305837", "#4f7943", "#789a50"];
  ctx.fillStyle = "#20362c70";
  ctx.fillRect(4, 15, 10, 2);
  ctx.fillRect(6, 17, 6, 1);
  ctx.fillStyle = "#503d2e";
  ctx.fillRect(6, 9, 3, 7);
  ctx.fillStyle = "#866543";
  ctx.fillRect(6, 11, 1, 4);
  for (let y = 0; y < 14; y++) {
    for (let x = 0; x < 15; x++) {
      const n = variation(x, y, 20 + kind);
      const distance = pine
        ? Math.abs(x - 7) - (1 + (y % 5) * 0.7 + y * 0.26)
        : ((x - 7) / 6.8) ** 2 + ((y - 6.5) / 6.3) ** 2 - 1;
      if (distance > n * (pine ? 1 : 0.27)) continue;
      const shade = y < 8 && x < 8 && n > 0.37 ? 2 : y > 10 || x > 11 || n < 0.21 ? 0 : 1;
      ctx.fillStyle = colors[shade];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return sprite;
}

function placeTrees(terrain: Terrain): Uint8Array {
  const trees = new Uint8Array(COLUMNS * ROWS);
  for (let z = 3; z < ROWS - 3; z += 3) {
    for (let x = 3; x < COLUMNS - 3; x += 3) {
      const jitter = variation(x, z, terrain.seed - 7);
      const tx = x + Math.floor(jitter * 3) - 1;
      const tz = z + Math.floor(variation(x, z, terrain.seed - 8) * 3) - 1;
      const i = cellAt(tx, tz),
        biome = terrain.biomes[i];
      if (terrain.water[i] || terrain.roads[i] || terrain.beaches[i] || terrain.heights[i] > 61) continue;
      if (terrain.settlements.some(town => Math.hypot(tx - town.x, tz - town.z) < town.radius + 2)) continue;
      const forest = biome >= 5 && biome <= 9;
      const density = forest
        ? 0.56 * (1 - terrain.cuts[i] / 370)
        : biome === 4
          ? 0.11
          : biome === 12
            ? 0.07
            : biome === 3
              ? 0.18
              : biome === 1
                ? 0.045
                : 0;
      if (variation(x, z, terrain.seed - 9) >= density) continue;
      trees[i] = biome === 1 ? 4 : biome === 3 ? 5 : biome === 8 || biome === 9 ? 2 : jitter > 0.62 ? 3 : 1;
    }
  }
  return trees;
}

function playerSprite(back: boolean, coat = "#a55339", trim = "#d57949", hat = "#805846"): HTMLCanvasElement {
  const rows = [
    "....hhhh....",
    "...hHHHHh...",
    "..hHHHHHHh..",
    "..hhHHHHhh..",
    "..hssssssh..",
    "...seesks...",
    "...rrrrrr...",
    "..rRrrrrRr..",
    "..sRrrrrRs..",
    "...RbbbbR...",
    "...RrRRrR...",
    "...RrRRrR...",
    "...B...B....",
    "...BB..BB..."
  ];
  const colors: Record<string, string> = {
    h: "#493735",
    H: hat,
    s: "#d8966e",
    k: "#f5c394",
    e: "#39393c",
    r: coat,
    R: trim,
    b: "#e5ad69",
    B: "#3d333b"
  };
  const sprite = newCanvas(12, 14);
  const ctx = sprite.getContext("2d")!;
  rows.forEach((row, y) => {
    [...row].forEach((mark, x) => {
      if (mark === ".") return;
      const hue = back && (mark === "e" || mark === "s" || mark === "k") && y < 7 ? "H" : mark;
      ctx.fillStyle = colors[hue];
      ctx.fillRect(x, y, 1, 1);
    });
  });
  return sprite;
}

function chooseSpawn(terrain: Terrain, trees: Uint8Array): [number, number] {
  const towns = [...terrain.settlements].sort(
    (a, b) =>
      Number(b.capital) - Number(a.capital) ||
      Math.hypot(a.x - COLUMNS / 2, a.z - ROWS / 2) - Math.hypot(b.x - COLUMNS / 2, b.z - ROWS / 2)
  );
  for (const town of towns) {
    for (let radius = 0; radius <= 8; radius++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const x = Math.floor(town.x) + dx,
            z = Math.floor(town.z) + dz;
          if (!inside(x, z)) continue;
          const i = cellAt(x, z);
          if (terrain.roads[i] && !terrain.water[i] && !trees[i] && !terrain.buildings[i]) return [x + 0.5, z + 0.5];
        }
      }
    }
  }
  let best = -Infinity;
  let start = -1;
  for (let z = 27; z < ROWS - 27; z += 4) {
    for (let x = 27; x < COLUMNS - 27; x += 4) {
      const i = cellAt(x, z);
      if (terrain.water[i] || trees[i] || terrain.buildings[i]) continue;
      const open = [i - COLUMNS, i - 2 * COLUMNS, i - 3 * COLUMNS, i + 1, i - 1, i + COLUMNS].every(
        n => !terrain.water[n] && !trees[n] && Math.abs(terrain.heights[n] - terrain.heights[i]) < 6
      );
      if (!open) continue;
      const distance = [i - 25, i + 25, i - 25 * COLUMNS, i + 25 * COLUMNS];
      const shore = distance.some(n => terrain.water[n]) ? 3 : 0;
      const forest = terrain.biomes[i] >= 5 && terrain.biomes[i] <= 9 ? 2 : 0;
      const road = terrain.roads[i] ? 1.5 : 0;
      const score =
        shore +
        forest +
        road +
        variation(x, z, terrain.seed) -
        Math.hypot((x - COLUMNS / 2) / 165, (z - ROWS / 2) / 110);
      if (score <= best) continue;
      best = score;
      start = i;
    }
  }
  if (start < 0) start = terrain.water.findIndex((water, i) => !water && !trees[i] && !terrain.buildings[i]);
  if (start < 0) throw Error("Azgaar did not generate walkable land for this seed.");
  return [(start % COLUMNS) + 0.5, Math.floor(start / COLUMNS) + 0.5];
}

function paintDrainage(terrain: Terrain, ground: HTMLCanvasElement): HTMLCanvasElement {
  const layer = newCanvas(COLUMNS, ROWS);
  const ctx = layer.getContext("2d")!;
  const image = ctx.createImageData(COLUMNS, ROWS);
  const { water, heights, drainage } = terrain;
  for (let i = 0; i < heights.length; i++) {
    const altitude = Math.max(0, heights[i] - 20);
    const intensity = water[i] === 2 ? 1 : Math.min(0.7, Math.log1p(drainage.runoff[i]) / 12);
    const shade = 26 + altitude * 1.4;
    const p = i * 4;
    image.data[p] = water[i] === 1 ? 19 : shade * (1 - intensity) + 41 * intensity;
    image.data[p + 1] = water[i] === 1 ? 40 : shade * (1 - intensity) + 183 * intensity;
    image.data[p + 2] = water[i] === 1 ? 62 : (shade + 7) * (1 - intensity) + 219 * intensity;
    image.data[p + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // Smoothly interpolate the subsurface runoff & moisture field so it follows terrain naturally without blocky/circular spots.
  const stride = COLUMNS * TEXELS;
  const full = newCanvas(ground.width, ground.height);
  const detail = full.getContext("2d")!;
  detail.imageSmoothingEnabled = true;
  detail.imageSmoothingQuality = "high";
  detail.drawImage(layer, 0, 0, full.width, full.height);
  const colors = detail.getImageData(0, 0, full.width, full.height);
  for (let i = 0; i < terrain.riverPixels.length; i++) {
    const channel = terrain.riverPixels[i];
    if (!channel) continue;
    const tile = Math.floor(Math.floor(i / stride) / TEXELS) * COLUMNS + Math.floor((i % stride) / TEXELS);
    const bridge = terrain.water[tile] === 2 && terrain.roads[tile];
    colors.data[i * 4] = bridge ? 231 : channel === 1 ? 66 : 73;
    colors.data[i * 4 + 1] = bridge ? 175 : channel === 1 ? 168 : 212;
    colors.data[i * 4 + 2] = bridge ? 109 : channel === 1 ? 201 : 238;
  }
  detail.putImageData(colors, 0, 0);
  return full;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const viewportStart = (center: number, visible: number, extent: number) =>
  visible >= extent ? (extent - visible) / 2 : clamp(center - visible / 2, 0, extent - visible);

export class Explorer {
  private readonly context: CanvasRenderingContext2D;
  private ground: HTMLCanvasElement;
  private readonly waterLayer = newCanvas(COLUMNS, ROWS);
  private readonly previousWater = newCanvas(COLUMNS, ROWS);
  private readonly clouds = newCanvas(64, 48);
  private waterBlend = 1;
  private questVisible = false;
  private simulation: WorldSimulation | undefined;
  private hasFlooding = false;
  private readonly trees: Uint8Array;
  private readonly sprites = [treeSprite(1), treeSprite(2), treeSprite(3), treeSprite(4), treeSprite(5)];
  private readonly hero = [playerSprite(false), playerSprite(true)];
  private readonly villagers = [
    playerSprite(false, "#926a32", "#f1d898", "#ead399"),
    playerSprite(false, "#92452d", "#e0aa4f", "#866131"),
    playerSprite(false, "#315e68", "#77b7ae", "#525f69"),
    playerSprite(false, "#52603d", "#a7ad69", "#6b4835"),
    playerSprite(false, "#604866", "#c7b7c9", "#a6aab3")
  ];
  readonly destinations = new Map<number, number>();
  private readonly start: [number, number];
  private x = 0;
  private z = 0;
  private facing = 0;
  private scale = DEFAULT_TILE_PIXELS;
  private previous = "";
  private weatherFrame = 0;
  private god: { x: number; z: number; scale: number; drainage: boolean } | undefined;
  private drainageGround: HTMLCanvasElement | undefined;
  private inspected = -1;
  private walked: number[] = [];
  private routeHint: number[] = [];
  feedback = "";

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly terrain: Terrain
  ) {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw Error("The browser could not open a 2D canvas.");
    this.context = context;
    this.ground = paintGround(terrain);
    this.trees = placeTrees(terrain);
    this.start = chooseSpawn(terrain, this.trees);
    // Prefer a representative interior tile near a settled road when available.
    const scores = new Map<number, number>();
    for (let z = 4; z < ROWS - 4; z++) {
      for (let x = 4; x < COLUMNS - 4; x++) {
        const i = cellAt(x, z),
          biome = terrain.biomes[i];
        if (terrain.water[i] || this.trees[i] || terrain.buildings[i]) continue;
        const neighbors = [i - 4, i + 4, i - 4 * COLUMNS, i + 4 * COLUMNS];
        const score =
          neighbors.filter(n => terrain.biomes[n] === biome).length * 2 +
          Number(Boolean(terrain.roads[i])) +
          variation(x, z, terrain.seed);
        if (score > (scores.get(biome) ?? -1)) {
          scores.set(biome, score);
          this.destinations.set(biome, i);
        }
      }
    }
    this.reset();
  }

  reset(): void {
    [this.x, this.z] = this.start;
    this.facing = 0;
  }

  restorePlayer(): void {
    const tile = this.simulation?.state.journey?.tile;
    if (tile !== undefined) {
      this.x = (tile % COLUMNS) + 0.5;
      this.z = Math.floor(tile / COLUMNS) + 0.5;
    }
    this.walked = [];
    this.previous = "";
  }

  takeWalkedTiles(): number[] {
    const tiles = this.walked;
    this.walked = [];
    return tiles;
  }

  showRoute(path: number[]): void {
    this.routeHint = path;
    this.previous = "";
  }

  showQuest(enabled: boolean): void {
    this.questVisible = enabled;
    this.previous = "";
  }

  paintInterior(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext("2d")!;
    canvas.width = 320;
    canvas.height = 160;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#b99363";
    ctx.fillRect(0, 0, 320, 160);
    ctx.strokeStyle = "#836443";
    for (let y = 0; y < 160; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(320, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#4a463a";
    ctx.fillRect(0, 0, 320, 32);
    ctx.fillStyle = "#d2bb84";
    ctx.fillRect(12, 12, 296, 3);
    for (let x = 22; x < 310; x += 26) {
      ctx.fillStyle = x % 3 ? "#87ab81" : "#bf744f";
      ctx.fillRect(x, 2, 8, 10);
    }
    ctx.fillStyle = "#745539";
    ctx.fillRect(45, 66, 230, 24);
    ctx.fillStyle = "#ead1a0";
    ctx.fillRect(45, 66, 230, 4);
    ctx.drawImage(this.villagers[2], 148, 35, 24, 28);
    ctx.drawImage(this.hero[1], 148, 112, 24, 28);
    ctx.fillStyle = "#344c37";
    ctx.fillRect(12, 122, 22, 24);
    ctx.fillStyle = "#91ac6a";
    ctx.fillRect(8, 110, 30, 17);
  }

  updateSimulation(simulation: WorldSimulation): void {
    const first = !this.simulation;
    const previous = this.previousWater.getContext("2d")!;
    previous.clearRect(0, 0, COLUMNS, ROWS);
    previous.drawImage(this.waterLayer, 0, 0);
    this.waterBlend = first ? 1 : 0;
    this.simulation = simulation;
    this.ground = paintGround(this.terrain, simulation);
    const ctx = this.waterLayer.getContext("2d")!;
    const image = ctx.createImageData(COLUMNS, ROWS);
    for (let i = 0; i < simulation.state.surface.length; i++) {
      if (simulation.ocean[i]) continue;
      const water = simulation.state.surface[i];
      const flood = simulation.floodDepth(i);
      if (water < 0.005 && simulation.state.snow[i] < 0.002) continue;
      const p = i * 4;
      const snowy = simulation.state.snow[i] > water;
      image.data[p] = snowy ? 225 : simulation.blocked(i) && this.terrain.roads[i] ? 178 : 56;
      image.data[p + 1] = snowy ? 237 : simulation.blocked(i) && this.terrain.roads[i] ? 91 : 146;
      image.data[p + 2] = snowy ? 239 : simulation.blocked(i) && this.terrain.roads[i] ? 64 : 173;
      image.data[p + 3] = snowy ? 180 : Math.min(205, 35 + Math.max(water, flood) * 350);
    }
    ctx.putImageData(image, 0, 0);
    this.hasFlooding = simulation.state.floodedRoads > 0 || simulation.state.surface.some((_, i) => !simulation.ocean[i] && simulation.floodDepth(i) > 0.02);
    this.previous = "";
  }

  visitBiome(biome: number): void {
    const tile = this.destinations.get(biome);
    if (tile === undefined) return;
    if (this.god) {
      this.god.x = (tile % COLUMNS) + 0.5;
      this.god.z = Math.floor(tile / COLUMNS) + 0.5;
      this.inspected = -1;
      return;
    }
    this.x = (tile % COLUMNS) + 0.5;
    this.z = Math.floor(tile / COLUMNS) + 0.5;
  }

  visitFlood(): void {
    if (!this.simulation) return;
    let target = -1,
      distance = Infinity;
    for (let i = 0; i < this.terrain.roads.length; i++) {
      if (!this.terrain.roads[i] || !this.simulation.blocked(i)) continue;
      const next = Math.hypot((i % COLUMNS) - this.x, Math.floor(i / COLUMNS) - this.z);
      if (next < distance) {
        target = i;
        distance = next;
      }
    }
    if (target < 0) return;
    this.setGodMode(true);
    this.god!.x = (target % COLUMNS) + 0.5;
    this.god!.z = Math.floor(target / COLUMNS) + 0.5;
    this.god!.scale = 8;
    this.inspected = target;
  }

  visitValley(): void {
    const bank = this.terrain.valley?.crossingPath[0];
    if (bank === undefined) return;
    if (this.god) {
      this.god.x = (bank % COLUMNS) + 0.5;
      this.god.z = Math.floor(bank / COLUMNS) + 0.5;
      this.inspected = -1;
      return;
    }
    this.x = (bank % COLUMNS) + 0.5;
    this.z = Math.floor(bank / COLUMNS) + 0.5;
    this.facing = 0;
  }

  zoom(step: number): number {
    if (this.god) {
      this.god.scale = clamp(this.god.scale * 1.35 ** step, 0.35, 14);
      return this.god.scale;
    }
    this.scale = clamp(this.scale * 1.25 ** step, 0.45, 12);
    return this.scale;
  }

  setGodMode(enabled: boolean): void {
    if (enabled) this.god ??= { x: this.x, z: this.z, scale: this.scale, drainage: false };
    else this.god = undefined;
    this.inspected = -1;
  }

  fitWorld(width: number, height: number): number {
    const fitScale = Math.max(0.35, Math.min(width / COLUMNS, height / ROWS));
    if (this.god) {
      this.god.x = COLUMNS / 2;
      this.god.z = ROWS / 2;
      this.god.scale = fitScale;
      this.inspected = -1;
      return this.god.scale;
    }
    this.scale = fitScale;
    this.previous = "";
    return this.scale;
  }

  pan(dx: number, dz: number): void {
    if (!this.god) return;
    this.god.x = clamp(this.god.x + dx / this.god.scale, 0.5, COLUMNS - 0.5);
    this.god.z = clamp(this.god.z + dz / this.god.scale, 0.5, ROWS - 0.5);
  }

  private worldAt(px: number, py: number, width: number, height: number) {
    const camera = this.god ?? { x: this.x, z: this.z, scale: this.scale };
    const scale = camera.scale;
    const left = viewportStart(camera.x, width / scale, COLUMNS);
    const top = viewportStart(camera.z, height / scale, ROWS);
    return { x: left + px / scale, z: top + py / scale };
  }

  zoomAt(step: number, px: number, py: number, width: number, height: number): number {
    const aim = this.worldAt(px, py, width, height);
    const scale = this.zoom(step);
    if (this.god) {
      this.god.x = clamp(aim.x + (width / 2 - px) / scale, 0.5, COLUMNS - 0.5);
      this.god.z = clamp(aim.z + (height / 2 - py) / scale, 0.5, ROWS - 0.5);
    }
    return scale;
  }

  toggleDrainage(): boolean {
    if (!this.god) return false;
    this.god.drainage = !this.god.drainage;
    if (this.god.drainage) this.drainageGround ??= paintDrainage(this.terrain, this.ground);
    return this.god.drainage;
  }

  pointAt(px: number, py: number, width: number, height: number): void {
    if (!this.god) return;
    const { x, z } = this.worldAt(px, py, width, height);
    this.inspected = inside(x, z) ? cellAt(x, z) : -1;
  }

  inspection() {
    if (!this.god) return;
    const index = this.inspected < 0 ? cellAt(this.god.x, this.god.z) : this.inspected;
    const { water, heights, drainage } = this.terrain;
    return {
      x: index % COLUMNS,
      z: Math.floor(index / COLUMNS),
      cameraX: this.god.x,
      cameraZ: this.god.z,
      height: heights[index],
      runoff: drainage.runoff[index],
      catchment: drainage.catchment[index],
      surface: this.simulation?.state.surface[index] ?? 0,
      soil: this.simulation?.state.soil[index] ?? 0,
      groundwater: this.simulation?.state.groundwater[index] ?? 0,
      snow: this.simulation?.state.snow[index] ?? 0,
      deposit: this.simulation?.state.deposit[index] ?? 0,
      outlet:
        water[index] === 1
          ? "Open water"
          : water[index] === 2
            ? "Rainfall channel"
            : drainage.downstream[index] < 0
              ? "Map edge"
              : "Downstream",
      drains:
        drainage.runoff[index] >= DRAINAGE_DEFAULTS.minimumRunoff &&
        drainage.catchment[index] >= DRAINAGE_DEFAULTS.minimumCatchment
    };
  }

  get tileScale(): number {
    return this.god?.scale ?? this.scale;
  }

  position(): { x: number; z: number; biome: number } {
    return { x: this.x, z: this.z, biome: this.terrain.biomes[cellAt(this.x, this.z)] };
  }

  private obstruction(x: number, z: number): string {
    if (!inside(x, z)) return "World boundary";
    const i = cellAt(x, z),
      previous = cellAt(this.x, this.z);
    const { water, roads, heights } = this.terrain;
    const ground = this.simulation ? this.terrain.ground : heights;
    const dryBed = Boolean(this.simulation && !this.simulation.ocean[i] && this.simulation.state.surface[i] < 0.005);
    if (water[i] === 1 && !dryBed) return "Deep water — follow a road crossing";
    if (water[i] === 2 && !roads[i] && !dryBed) return "River channel — find a bridge";
    if (this.trees[i]) return "Tree ahead — move around it";
    if (this.terrain.buildings[i]) return "Building ahead — use the marked entrance";
    if (this.simulation?.blocked(i) && this.simulation.floodDepth(i) >= this.simulation.floodDepth(previous))
      return "Floodwater blocks this way";
    if (Math.abs(ground[previous] - ground[i]) > 6) return "Steep ground — follow the road";
    return "";
  }

  draw(dt: number, forwards: number, sideways: number, width: number, height: number): void {
    this.weatherFrame += dt;
    this.waterBlend = Math.min(1, this.waterBlend + dt / 1.4); // visual interpolation only (default)
    const time = dt / Math.max(1, Math.hypot(forwards, sideways));
    if (this.god) {
      this.pan(sideways * time * 255, -forwards * time * 255); // camera speed in pixels/sec (default)
    } else {
      const x = this.x + sideways * WALK_SPEED * time,
        z = this.z - forwards * WALK_SPEED * time;
      this.feedback = "";
      const horizontal = sideways ? this.obstruction(x, this.z) : "";
      const before = cellAt(this.x, this.z);
      if (!horizontal) this.x = x;
      else this.feedback = horizontal;
      if (cellAt(this.x, this.z) !== before) this.walked.push(cellAt(this.x, this.z));
      const vertical = forwards ? this.obstruction(this.x, z) : "";
      const middle = cellAt(this.x, this.z);
      if (!vertical) this.z = z;
      else this.feedback = vertical;
      if (cellAt(this.x, this.z) !== middle) this.walked.push(cellAt(this.x, this.z));
      if (forwards) this.facing = Number(forwards > 0);
    }
    const camera = this.god ?? { x: this.x, z: this.z, scale: this.scale };
    const scale = camera.scale;
    const centerWeather = this.simulation?.weatherAt(cellAt(camera.x, camera.z));
    const isStorm = (centerWeather?.rain ?? 0) >= 0.012;
    const animFrame =
      centerWeather?.rain || isStorm || this.hasFlooding
        ? Math.floor(this.weatherFrame * 16)
        : Math.floor(this.weatherFrame * 4);
    const state = [
      camera.x,
      camera.z,
      width,
      height,
      scale,
      this.facing,
      this.god?.drainage,
      this.inspected,
      animFrame
    ].join(",");
    if (state === this.previous) return;
    this.previous = state;

    const dpr = Math.min(devicePixelRatio, 2);
    const pixelsX = Math.round(width * dpr),
      pixelsY = Math.round(height * dpr);
    if (this.canvas.width !== pixelsX || this.canvas.height !== pixelsY) {
      this.canvas.width = pixelsX;
      this.canvas.height = pixelsY;
    }
    const left = viewportStart(camera.x, width / scale, COLUMNS);
    const top = viewportStart(camera.z, height / scale, ROWS);
    const originX = Math.round(-left * scale),
      originY = Math.round(-top * scale);
    const ctx = this.context;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = WATER;
    ctx.fillRect(0, 0, width, height);
    const ground = this.god?.drainage && this.drainageGround ? this.drainageGround : this.ground;
    ctx.drawImage(ground, originX, originY, COLUMNS * scale, ROWS * scale);
    if (this.simulation) {
      ctx.globalAlpha = 1 - this.waterBlend;
      ctx.drawImage(this.previousWater, originX, originY, COLUMNS * scale, ROWS * scale);
      ctx.globalAlpha = this.waterBlend;
      ctx.drawImage(this.waterLayer, originX, originY, COLUMNS * scale, ROWS * scale);
      ctx.globalAlpha = 1;
      {
        const minRow = Math.max(0, Math.floor(top));
        const maxRow = Math.min(ROWS - 1, Math.ceil(top + height / scale));
        const minCol = Math.max(0, Math.floor(left));
        const maxCol = Math.min(COLUMNS - 1, Math.ceil(left + width / scale));
        for (let r = minRow; r <= maxRow; r++) {
          for (let c = minCol; c <= maxCol; c++) {
            const tile = cellAt(c, r);
            const depth = this.simulation.floodDepth(tile);
            if (depth <= 0.015 && !this.terrain.water[tile]) continue;
            if (variation(c, r, this.terrain.seed) > (scale < 3 ? 0.012 : 0.06)) continue;
            const next = this.terrain.drainage.downstream[tile];
            const dx = next >= 0 ? Math.max(-1, Math.min(1, (next % COLUMNS) - c)) : 1;
            const dy = next >= 0 ? Math.max(-1, Math.min(1, Math.floor(next / COLUMNS) - r)) : 0;
            const phase = (this.weatherFrame * 0.6 + variation(c, r, 82)) % 1;
            const sx = originX + (c + 0.5 + dx * (phase - 0.5)) * scale;
            const sy = originY + (r + 0.5 + dy * (phase - 0.5)) * scale;
            ctx.strokeStyle = depth > 0.015 ? "#b5dce678" : "#a6d4dc45";
            ctx.lineWidth = Math.max(0.7, scale * 0.1);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + (dx || 0.7) * scale * 0.6, sy + dy * scale * 0.6);
            ctx.stroke();
          }
        }
      }
    }
    if (this.god?.drainage) {
      this.drawFlowPath(originX, originY, scale);
      return;
    }
    if (this.questVisible && this.routeHint.length) {
      ctx.beginPath();
      this.routeHint.forEach((tile, index) => {
        const x = originX + ((tile % COLUMNS) + 0.5) * scale,
          y = originY + (Math.floor(tile / COLUMNS) + 0.5) * scale;
        if (index) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.strokeStyle = "#ffe59b";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const drawHero = () => {
      const px = Math.round(originX + this.x * scale),
        py = Math.round(originY + this.z * scale);
      ctx.fillStyle = "#243723a0";
      ctx.fillRect(px - scale, py - scale * 0.2, scale * 2, scale * 0.65);
      ctx.drawImage(this.hero[this.facing], px - scale * 1.65, py - scale * 3.75, scale * 3.3, scale * 3.85);
      ctx.strokeStyle = "#eaf8c4";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py + scale * 0.2, scale * 1.2, scale * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "#f5ffdf";
      ctx.fillText("YOU", px, py - scale * 4.1);
    };
    let heroDrawn = Boolean(this.god);
    for (let row = Math.max(0, Math.floor(top) - 1); row < Math.min(ROWS, top + height / scale + 6); row++) {
      if (!heroDrawn && row + 0.5 >= this.z) {
        drawHero();
        heroDrawn = true;
      }
      for (let col = Math.max(0, Math.floor(left) - 3); col < Math.min(COLUMNS, left + width / scale + 3); col++) {
        const tile = cellAt(col, row),
          resident = this.simulation?.blocked(tile) ? 0 : this.terrain.residents[tile];
        if (resident && scale >= 3 && (this.god || tile !== cellAt(this.x, this.z))) {
          ctx.drawImage(
            this.villagers[resident - 1],
            originX + (col - 0.45) * scale,
            originY + (row - 1.6) * scale,
            scale * 2,
            scale * 2.5
          );
        }
        const tree = this.trees[tile];
        if (!tree) continue;
        const px = originX + (col + 0.5) * scale,
          py = originY + (row + 0.5) * scale;
        const front = row + 0.5 - this.z;
        const coversPlayer = front >= 0 && front < 4.2 && Math.abs(col + 0.5 - this.x) < 3.6;
        if (coversPlayer) ctx.globalAlpha = 0.55;
        const sway = Math.sin(this.weatherFrame * (isStorm ? 4 : 1.3) + col * 0.21 + row * 0.16) * scale * (isStorm ? 0.16 : 0.035);
        ctx.drawImage(this.sprites[tree - 1], px - scale * 2 + sway, py - scale * 4.25, scale * 4, scale * 4.8);
        if (coversPlayer) ctx.globalAlpha = 1;
      }
    }
    if (!heroDrawn) drawHero();
    if (this.simulation) {
      // Terrain-anchored cloud field, not oval stamps or groundwater markers.
      const cloudContext = this.clouds.getContext("2d")!;
      const cloudImage = cloudContext.createImageData(this.clouds.width, this.clouds.height);
      for (let y = 0; y < this.clouds.height; y++) {
        for (let x = 0; x < this.clouds.width; x++) {
          const wx = left + (x / this.clouds.width) * width / scale;
          const wz = top + (y / this.clouds.height) * height / scale;
          const cover = weatherFront(wx, wz, this.simulation.state.hour + this.weatherFrame / 60, this.terrain.seed);
          const edge = weatherNoise(wx / 11, wz / 13, this.terrain.seed + 63);
          const p = (y * this.clouds.width + x) * 4;
          cloudImage.data[p] = 14; cloudImage.data[p + 1] = 25; cloudImage.data[p + 2] = 31;
          cloudImage.data[p + 3] = this.simulation.state.weather === "dry" ? 0 : Math.max(0, cover + edge * 0.16 - 0.4) * 95;
        }
      }
      cloudContext.putImageData(cloudImage, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.clouds, 0, 0, width, height);
      ctx.imageSmoothingEnabled = false;
      const daylight = Math.max(0, Math.sin((this.simulation.state.hour % 24 - 6) * Math.PI / 12));
      ctx.fillStyle = `rgba(12, 21, 40, ${(0.14 * (1 - daylight)).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);

      // Storm lightning flash
      if (isStorm && this.weatherFrame % 11 < 0.12) {
        ctx.fillStyle = "rgba(228, 245, 255, 0.12)";
        ctx.fillRect(0, 0, width, height);
        ctx.beginPath();
        const strike = Math.floor(this.weatherFrame / 11);
        const boltX = width * (0.3 + weatherNoise(strike, 0, this.terrain.seed) * 0.4);
        for (let i = 0; i < 7; i++) {
          const bx = boltX + (weatherNoise(strike, i, 67) - 0.5) * 65;
          if (!i) ctx.moveTo(bx, 0); else ctx.lineTo(bx, i * height / 14);
        }
        ctx.strokeStyle = "#e9f4fc"; ctx.lineWidth = 2; ctx.stroke();
      }

      // Animated rain / storm / snow particles
      const wind = isStorm ? 7 : 3;
      const stepX = isStorm ? 22 : 30;
      const stepY = isStorm ? 26 : 34;
      const speed = isStorm ? 210 : 110;
      const driftY = (this.weatherFrame * speed) % stepY;
      const driftX = (this.weatherFrame * speed * (wind / 14)) % stepX;
      ctx.strokeStyle = isStorm ? "rgba(205, 236, 250, 0.72)" : "rgba(191, 223, 235, 0.55)";
      ctx.lineWidth = isStorm ? 1.5 : 1;
      ctx.beginPath();
      for (let py = -stepY; py < height + stepY; py += stepY) {
        for (let px = -stepX; px < width + stepX; px += stepX) {
          const x = left + (px + driftX) / scale,
            z = top + (py + driftY) / scale;
          if (!inside(x, z)) continue;
          const weather = this.simulation.weatherAt(cellAt(x, z));
          if (!weather.rain) continue;
          const sx = px + ((py * 7) % 13) - driftX;
          const sy = py + driftY;
          if (weather.temperature < 0) {
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + 2, sy + 2);
          } else {
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx - wind, sy + (isStorm ? 14 : 9));
          }
        }
      }
      ctx.stroke();
    }
    if (this.simulation && this.questVisible) {
      const courier = this.simulation.state.courier;
      const journey = this.simulation.state.journey,
        plan = this.simulation.map.journey;
      const tile = journey && plan ? journeyGoal(plan, journey).tile : courier.current;
      if (tile !== null) {
        const x = originX + ((tile % COLUMNS) + 0.5) * scale;
        const y = originY + (Math.floor(tile / COLUMNS) + 0.5) * scale;
        ctx.fillStyle = "#fff2a8";
        ctx.fillRect(x - 3, y - 3, 6, 6);
        if (journey && plan) {
          ctx.font = "bold 12px system-ui";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fff0af";
          ctx.strokeStyle = "#263b2d";
          ctx.lineWidth = 3;
          const label = journey.phase === "carrying" ? "HEALER · E" : "APOTHECARY · E";
          ctx.strokeText(label, x, y - scale * 6.5);
          ctx.fillText(label, x, y - scale * 6.5);
          ctx.drawImage(this.villagers[2], x + scale, y - scale * 2.5, scale * 2, scale * 2.5);
        }
      }
    }
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    const labels: { x: number; y: number; width: number }[] = [];
    for (const town of [...this.terrain.settlements].sort((a, b) => Number(b.capital) - Number(a.capital))) {
      if (scale < 3 && !town.capital) continue; // Show regional centers at world scale (default).
      const x = originX + town.x * scale,
        y = originY + town.z * scale;
      if (x < 0 || x > width || y < 0 || y > height) continue;
      ctx.fillStyle = "#f2d99c";
      ctx.strokeStyle = "#493825";
      ctx.beginPath();
      ctx.arc(x, y, town.capital ? 3 : 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
      const label = `${town.name}${town.capital ? " · City" : " · Town"}`;
      const labelWidth = ctx.measureText(label).width;
      if (
        labels.some(other => Math.abs(other.y - y) < 28 && Math.abs(other.x - x) < (other.width + labelWidth) / 2 + 12)
      )
        continue;
      ctx.strokeText(label, x, y - 10);
      ctx.fillText(label, x, y - 10);
      labels.push({ x, y, width: labelWidth });
    }
  }

  private drawFlowPath(originX: number, originY: number, scale: number): void {
    const start = this.inspected < 0 ? cellAt(this.god!.x, this.god!.z) : this.inspected;
    const coordinates = (i: number): [number, number] => [
      originX + ((i % COLUMNS) + 0.5) * scale,
      originY + (Math.floor(i / COLUMNS) + 0.5) * scale
    ];
    const ctx = this.context;
    ctx.beginPath();
    ctx.moveTo(...coordinates(start));
    const { downstream } = this.terrain.drainage;
    for (let i = downstream[start], steps = 0; i >= 0 && steps < downstream.length; i = downstream[i], steps++) {
      ctx.lineTo(...coordinates(i));
    }
    ctx.strokeStyle = "#fff2a8";
    ctx.lineWidth = Math.max(1.4, scale * 0.2);
    ctx.stroke();
    const [x, z] = coordinates(start);
    ctx.fillStyle = "#fff2a8";
    ctx.fillRect(x - 2, z - 2, 4, 4);
  }
}
