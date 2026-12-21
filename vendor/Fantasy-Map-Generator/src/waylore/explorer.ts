import type { VistaAssets } from "./art";
import { regionAt, density as regionalDensity, treeKind, sea as waterTint } from "./blueprint";
import { DRAINAGE_DEFAULTS } from "./drainage";
import { type Encounters, POWER_INFO } from "./encounters";
import { CHUNK, Expedition, Frontier, type Place } from "./frontier";
import { journeyGoal, type RoadStop } from "./journey";
import { drawCombat, drawOverlays, drawWaypoint } from "./overlays";
import type { EdgeSmoothing, GraphicsSetting } from "./patterns";
import { PhotoMode } from "./photo";
import { Footwork } from "./play-loop";
import type { Shrine } from "./sanctuaries";
import { FOOT_PIXELS, stride } from "./scale";
import { SIMULATION_DEFAULTS, type WorldSimulation } from "./simulation";
import { Survey } from "./survey";
import { COLUMNS, cellAt, groveNoise, inside, landColor, ROWS, riverColor, type Terrain, variation } from "./terrain";
import { distance, REACH } from "./trail-book";
import { Vista } from "./vista";
import { TERRAIN_TEXELS as TEXELS } from "./waterways";
import { weatherFront, weatherNoise } from "./weather";

export const DEFAULT_TILE_PIXELS = FOOT_PIXELS;
const WALK_SPEED = 12;
const WATER = "#3d7387";

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function paintGround(terrain: Terrain): HTMLCanvasElement {
  const sheet = newCanvas(COLUMNS * TEXELS, ROWS * TEXELS);
  const ctx = sheet.getContext("2d")!;
  const image = ctx.createImageData(sheet.width, sheet.height);
  const palette = new Map<string, [number, number, number]>();
  const channelColor = Number.parseInt(riverColor.slice(1), 16);
  for (let z = 0; z < ROWS; z++) {
    for (let x = 0; x < COLUMNS; x++) {
      const i = cellAt(x, z);
      const { heights, water, roads } = terrain;
      const h = terrain.ground[i];
      const east = heights[x + 1 < COLUMNS ? i + 1 : i];
      const south = heights[z + 1 < ROWS ? i + COLUMNS : i];
      const sea = water[i] === 1;
      const bridge = water[i] === 2 && roads[i];
      const regionalSea = terrain.blueprint && waterTint(terrain.blueprint, regionAt(terrain.blueprint, x, z));
      const color = sea
        ? (regionalSea ?? WATER)
        : bridge
          ? "#bd9c62"
          : !terrain.blueprint && h > 60 && terrain.biomes[i] > 3 && terrain.biomes[i] < 10 && !roads[i]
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
      const tone = sea ? (h / 20) * 24 - 10 : relief + (noise - 0.5) * 13 + terrain.cuts[i] / 30;
      const dune =
        !water[i] && !roads[i] && terrain.biomes[i] === 1
          ? 9 * Math.cos(z * 0.68 + Math.sin(x * 0.13 + terrain.seed) * 2)
          : 0;
      const streamTint = regionalSea ? Number.parseInt(regionalSea.slice(1), 16) : undefined;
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
          const opacity = river === 2 ? 1 : river === 1 ? 0.68 : 0;
          const tint = streamTint ?? (river === 2 ? channelColor : 0x537f83);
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
      if (terrain.fields[i]) {
        ctx.fillStyle = "#756532";
        if (terrain.fields[i] === 1) ctx.fillRect(px, py, TEXELS, 1);
        else ctx.fillRect(px, py, 1, TEXELS);
      }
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

function landmarkSprite(castle: boolean) {
  const sprite = newCanvas(32, 32);
  const ctx = sprite.getContext("2d")!;
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  box(1, 28, 30, 4, "#151d23a8");
  if (castle) {
    box(16, 0, 1, 9, "#533326");
    box(17, 0, 8, 4, "#a8392b");
    box(17, 0, 6, 1, "#fa9663");
    for (const x of [9, 1, 21]) {
      const y = x === 9 ? 7 : 14,
        w = x === 9 ? 14 : 10;
      box(x, y + 2, w, 28 - y, "#393139");
      box(x + 1, y + 3, w - 2, 25 - y, "#ac947c");
      box(x + 1, y + 3, 3, 25 - y, "#dac6a4");
      box(x + w - 3, y + 3, 2, 25 - y, "#75655d");
      for (let i = 0; i < w; i += 4) box(x + i, y, 2, 4, "#e8d3b3");
      box(x, y + 4, w, 1, "#6a5651");
      box(x + w / 2 - 1, y + 6, 2, 4, "#4a3935");
      box(x + w / 2 - 1, y + 7, 1, 2, "#ffc867");
    }
    box(10, 19, 12, 10, "#c9ac8b");
    box(10, 19, 12, 2, "#f6d7a7");
    box(12, 24, 8, 6, "#352b2a");
    box(14, 22, 4, 3, "#352b2a");
    for (const x of [5, 25]) box(x, 26, 2, 4, "#a03629");
  } else {
    for (let i = 0; i < 6; i++) {
      box(2 + i * 2, 24 - i * 3, 28 - i * 4, 6, "#263138");
      box(3 + i * 2, 23 - i * 3, 26 - i * 4, 3, "#78817e");
      box(4 + i * 2, 23 - i * 3, 7, 1, "#adbcac");
    }
    box(9, 19, 14, 11, "#0e131c");
    box(12, 16, 8, 5, "#0e131c");
    for (const x of [7, 23]) box(x, 20, 2, 8, "#55ded3");
    for (let i = 0; i < 3; i++) box(12 - i, 26 + i * 2, 8 + i * 2, 1, "#82a9a6");
    box(14, 11, 4, 4, "#9dffff");
  }
  return sprite;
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
      if (terrain.water[i] || terrain.roads[i] || terrain.fields[i] || terrain.beaches[i] || terrain.heights[i] > 61)
        continue;
      if (terrain.settlements.some(town => Math.hypot(tx - town.x, tz - town.z) < town.radius + 2)) continue;
      const forest = biome >= 5 && biome <= 9;
      const region = terrain.blueprint && regionAt(terrain.blueprint, tx, tz);
      const density =
        terrain.blueprint && region
          ? regionalDensity(terrain.blueprint, region)
          : forest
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
      const grove = terrain.wildlands ? groveNoise(tx, tz, 13, terrain.seed + 35) : 0.5;
      if (variation(x, z, terrain.seed - 9) >= density * (0.2 + 1.6 * grove)) continue;
      trees[i] = region
        ? treeKind(region)
        : biome === 1
          ? 4
          : biome === 3
            ? 5
            : biome === 8 || biome === 9
              ? 2
              : jitter > 0.62
                ? 3
                : 1;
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
  private readonly survey = new Survey();
  private readonly context: CanvasRenderingContext2D;
  private readonly ground: HTMLCanvasElement;
  private readonly waterLayer = newCanvas(COLUMNS, ROWS);
  private readonly previousWater = newCanvas(COLUMNS, ROWS);
  private readonly clouds = newCanvas(Math.ceil(COLUMNS / 4), Math.ceil(ROWS / 4));
  private readonly precipitation = new Uint8Array(COLUMNS * ROWS);
  private readonly towns: Terrain["settlements"];
  private waterBlend = 1;
  private questVisible = false;
  private simulation: WorldSimulation | undefined;
  private hasFlooding = false;
  private readonly trees: Uint8Array;
  private readonly sprites = [treeSprite(1), treeSprite(2), treeSprite(3), treeSprite(4), treeSprite(5)];
  private readonly red = [playerSprite(false), playerSprite(true)];
  private readonly blue = [false, true].map(back => playerSprite(back, "#106583", "#3ca9bc"));
  private get hero() {
    return this.expedition.book.wearing ? this.blue : this.red;
  }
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
  private routeGoal?: RoadStop;
  private routeClosure?: number;
  private readonly landmarks = { castle: landmarkSprite(true), vault: landmarkSprite(false) };
  feedback = "";
  private encounters?: Encounters;
  trackedShrine?: Shrine;

  populate(scene: Encounters) {
    this.encounters = scene;
    for (const shrine of scene.shrines) {
      for (const i of [shrine.tile, shrine.guardian]) {
        this.trees[i] = 0;
        for (const d of [1, -1, COLUMNS, -COLUMNS]) {
          if (Math.abs(((i + d) % COLUMNS) - (i % COLUMNS)) <= 1) this.trees[i + d] = 0;
        }
      }
    }
  }
  readonly expedition: Expedition;
  private vista?: Vista;
  smoothing: EdgeSmoothing = "auto";
  get supportsSmoothing() {
    return this.vista?.supportsSmoothing;
  }
  readonly photo = new PhotoMode();
  setDetail(value: GraphicsSetting) {
    this.vista?.setDetail(value);
    this.previous = "";
  }

  get renderStatus() {
    if (!this.in3D || !this.vista) return `${this.tileScale.toFixed(1)} px/tile`;
    const { width, height, dataset } = this.vista.canvas;
    return `${dataset.quality}${dataset.smoothing === "fxaa" ? " + FXAA" : ""} · ${width}×${height}`;
  }
  private perspective = false;
  private steps = 0;
  private readonly feet = new Footwork();
  private dx = 0;
  private dz = 0;
  heading = Math.PI;

  get in3D() {
    return this.perspective && !this.god;
  }
  get cameraBearing() {
    return this.vista?.cameraBearing ?? 0;
  }
  get mapHeading() {
    return this.in3D ? (-this.cameraBearing * Math.PI) / 2 : Math.PI - this.heading;
  }
  get bearing() {
    return this.in3D ? (this.vista?.direction ?? 0) : 0;
  }

  setPerspective(enabled: boolean, assets?: VistaAssets) {
    this.stop();
    if (enabled && !this.vista) {
      try {
        this.vista = new Vista(this.expedition.field, this.photo, assets);
        this.canvas.before(this.vista.canvas);
      } catch (error) {
        console.warn("Using the overhead camera", error);
        this.feedback = "3D needs WebGL 2. You can keep playing overhead.";
        return;
      }
    }
    this.perspective = enabled;
    if (this.vista) this.vista.canvas.hidden = !this.in3D;
    this.previous = "";
  }

  look(dx: number, dy: number) {
    if (this.photo.active) this.photo.look(dx, dy);
    else if (this.in3D) this.vista?.look(dx, dy);
  }
  resetView(pitch = 0) {
    this.vista?.resetView(pitch);
    this.heading = Math.PI;
  }
  faceQuest(camp = false) {
    const { location: p, field, book } = this.expedition;
    const target = camp ? book.camp : book.tracked;
    if (!p || target?.kind !== "quest" || !this.in3D || distance(p, target) < 0.1) return;
    const angle = Math.atan2(p.x - target.x, p.z - target.z);
    const slope =
      (Math.max(0, field.height(p.x, p.z)) - Math.max(0, field.height(target.x, target.z))) / distance(p, target);
    this.vista?.resetView(Math.max(-0.16, Math.min(0.23, slope)), angle);
    this.heading = Math.PI + angle;
  }
  rotate(side: number) {
    if (this.in3D) this.vista?.rotate(side);
  }

  dispose() {
    this.photo.close();
    this.vista?.dispose();
  }

  inspectDisaster() {
    const tile = this.simulation?.state.disaster?.origin;
    if (tile === undefined) return;
    this.god = { x: (tile % COLUMNS) + 0.5, z: Math.floor(tile / COLUMNS) + 0.5, scale: 19, drainage: false };
    this.inspected = tile;
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly terrain: Terrain
  ) {
    const context = canvas.getContext("2d");
    if (!context) throw Error("The browser could not open a 2D canvas.");
    this.context = context;
    this.ground = paintGround(terrain);
    this.towns = [...terrain.settlements].sort((a, b) => Number(b.capital) - Number(a.capital));
    this.trees = placeTrees(terrain);
    this.expedition = new Expedition(new Frontier(terrain, this.trees));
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
    this.stop();
    [this.x, this.z] = this.start;
    this.facing = 0;
  }

  restorePlayer(): void {
    this.stop();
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

  showRoute(path: number[], goal?: RoadStop, closure?: number): void {
    this.routeHint = path;
    this.routeGoal = goal;
    this.routeClosure = closure;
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
    this.precipitation.fill(0);
    const cloudContext = this.clouds.getContext("2d")!;
    const cloud = cloudContext.createImageData(this.clouds.width, this.clouds.height);
    if (simulation.state.weather !== "dry") {
      for (let i = 0; i < cloud.data.length / 4; i++) {
        const x = (i % this.clouds.width) * 4 + 2,
          z = Math.floor(i / this.clouds.width) * 4 + 2;
        const cover = weatherFront(x, z, simulation.state.hour, this.terrain.seed);
        const edge = weatherNoise(x / 11, z / 13, this.terrain.seed + 63);
        cloud.data.set([14, 25, 31, Math.max(0, cover + edge * 0.16 - 0.4) * 95], 4 * i);
      }
    }
    cloudContext.putImageData(cloud, 0, 0);
    const ctx = this.waterLayer.getContext("2d")!;
    const image = ctx.createImageData(COLUMNS, ROWS);
    for (let i = 0; i < simulation.state.surface.length; i++) {
      if (simulation.ocean[i]) continue;
      const water = simulation.state.surface[i];
      const flood = simulation.floodDepth(i);
      const p = i * 4;
      if (water < 0.005 && simulation.state.snow[i] < 0.002) {
        const soil = simulation.state.soil[i];
        if (this.terrain.water[i] && !this.terrain.roads[i]) {
          image.data.set([182, 162, 123, 230], p);
        } else if (this.terrain.fields[i]) {
          image.data.set(soil < 0.025 ? [155, 104, 74, 100] : [60, 120, 52, Math.min(120, soil * 950)], p);
        } else image.data[p + 3] = (soil / SIMULATION_DEFAULTS.soilCapacity) * 25;
        continue;
      }
      const snowy = simulation.state.snow[i] > water;
      image.data[p] = snowy ? 225 : simulation.flooded(i) && this.terrain.roads[i] ? 178 : 56;
      image.data[p + 1] = snowy ? 237 : simulation.flooded(i) && this.terrain.roads[i] ? 91 : 146;
      image.data[p + 2] = snowy ? 239 : simulation.flooded(i) && this.terrain.roads[i] ? 64 : 173;
      image.data[p + 3] = snowy ? 180 : Math.min(205, 35 + Math.max(water, flood) * 350);
    }
    ctx.putImageData(image, 0, 0);
    this.hasFlooding =
      simulation.state.floodedRoads > 0 ||
      simulation.state.surface.some((_, i) => !simulation.ocean[i] && simulation.floodDepth(i) > 0.02);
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
      if (!this.terrain.roads[i] || !this.simulation.flooded(i)) continue;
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
    if (this.in3D) {
      if (this.photo.active) this.photo.zoom(step);
      else this.vista?.zoom(step);
      return this.scale;
    }
    const fit = Math.min(this.canvas.clientWidth / COLUMNS, this.canvas.clientHeight / ROWS);
    const scale = clamp(this.tileScale * 1.3 ** step, Math.max(0.1, Math.min(fit, 0.45)), 96);
    if (this.god) this.god.scale = scale;
    else this.scale = scale;
    return scale;
  }

  setGodMode(enabled: boolean): void {
    if (enabled) this.god ??= { x: this.x, z: this.z, scale: this.scale, drainage: false };
    else this.god = undefined;
    this.previous = "";
    if (this.vista) this.vista.canvas.hidden = !this.in3D;
    this.inspected = -1;
  }

  frameTown(x: number, z: number, progress: number): void {
    if (!this.god) return;
    const scale = clamp(this.canvas.clientWidth / 30, 15, 38) * (0.9 + progress * 0.2);
    this.god.x = x;
    this.god.z = Math.min(ROWS - 0.5, z + Math.min(3, 70 / scale));
    this.god.scale = scale;
    this.god.drainage = false;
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

  private drawFrontier(ctx: CanvasRenderingContext2D, p: Place, width: number, height: number) {
    const scale = Math.max(this.scale, 8, Math.max(width, height) / (3 * CHUNK));
    this.survey.draw(
      ctx,
      this.expedition.field,
      p.x - width / (2 * scale),
      p.z - height / (2 * scale),
      width,
      height,
      scale
    );
    const target = this.expedition.book.tracked;
    const camp = this.expedition.book.camp;
    for (const site of [target, camp === target ? undefined : camp]) {
      if (site?.kind !== "quest" || distance(p, site) > 32) continue;
      ctx.save();
      ctx.translate(width / 2 + (site.x - p.x) * scale, height / 2 + (site.z - p.z) * scale);
      if (site.prop === "witness") ctx.drawImage(this.hero[0], -12, -24, 24, 32);
      ctx.fillStyle = "#3c2b1f";
      ctx.fillRect(-7, -23, 3, 24);
      ctx.fillStyle = "#ffcb61";
      ctx.fillRect(-5, -23, 13, 8);
      ctx.fillStyle = "#853b24";
      ctx.fillRect(-1, -21, 4, 4);
      if (site.prop !== "witness") {
        ctx.fillStyle = "#422f1e";
        ctx.fillRect(-9, -9, 18, 10);
        ctx.fillStyle = site.prop === "camp" ? "#5eb6ae" : "#eab963";
        ctx.fillRect(-7, -7, 14, 5);
        if (site.fate === "ward") {
          ctx.fillStyle = "#1777d3";
          ctx.fillRect(-2, -13, 7, 9);
          ctx.fillStyle = "#86faff";
          ctx.fillRect(0, -16, 3, 11);
        } else if (site.fate === "bell") {
          ctx.fillStyle = "#f5b938";
          ctx.fillRect(-15, -14, 6, 7);
          ctx.fillStyle = "#ffe085";
          ctx.fillRect(-17, -8, 10, 3);
          ctx.fillRect(-13, -5, 2, 3);
        }
      }
      ctx.restore();
    }
    if (target && distance(p, target) > REACH) {
      const path = this.expedition.book.route(p, target);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(width / 2, height / 2);
      for (const step of path) ctx.lineTo(width / 2 + (step.x - p.x) * scale, height / 2 + (step.z - p.z) * scale);
      ctx.setLineDash([3, 10]);
      ctx.lineCap = "round";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#423320a0";
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffde83";
      ctx.stroke();
      ctx.restore();
      const x = width / 2 + (target.x - p.x) * scale;
      const y = height / 2 + (target.z - p.z) * scale;
      drawWaypoint(ctx, x, y - 0.5 * scale, this.encounters?.threat ? undefined : target.name);
    }
    ctx.drawImage(this.hero[this.facing], width / 2 - 12, height / 2 - 24, 24, 32);
    if (this.encounters && this.simulation)
      drawCombat(
        ctx,
        this.simulation,
        this.encounters,
        width / 2 - p.x * scale,
        height / 2 - p.z * scale,
        scale,
        this.weatherFrame,
        p
      );
  }

  combatPosition() {
    return this.expedition.location ?? this.position();
  }

  footstep() {
    if (!this.in3D) return;
    const { x, z } = this.combatPosition();
    const field = this.expedition.field;
    const swimming = this.expedition.location && field.height(x, z) < 0;
    const surface = swimming ? "water" : field.at(x, z).road ? "path" : "grass";
    return { index: Math.floor(this.steps / Math.PI), surface } as const;
  }

  // Campaign services only see the saved anchor, never an unbounded array index.
  position(): { x: number; z: number; biome: number } {
    return { x: this.x, z: this.z, biome: this.terrain.biomes[cellAt(this.x, this.z)] };
  }

  private obstruction(x: number, z: number): string {
    const i = cellAt(x, z),
      previous = cellAt(this.x, this.z);
    if (i === previous) return "";
    const { water, roads, heights } = this.terrain;
    const ground = this.simulation ? this.terrain.ground : heights;
    const dryBed = Boolean(this.simulation && !this.simulation.ocean[i] && this.simulation.state.surface[i] < 0.005);
    if (water[i] === 1 && !dryBed) return "Deep water · G to swim beyond the charted coast";
    if (water[i] === 2 && !roads[i] && !dryBed) return "River channel — find a bridge";
    if (this.terrain.buildings[i]) return "Building ahead — use the marked entrance";
    if (this.simulation && !this.simulation.canStep(previous, i))
      return this.simulation.dangerAt(i) ? "Danger ahead — skirt the marked ground" : "Floodwater blocks this way";
    if (Math.abs(ground[previous] - ground[i]) > 6) return "Steep ground — follow the road";
    return "";
  }

  stop() {
    this.feet.reset();
    this.dx = this.dz = 0;
  }

  move(dt: number, forwards: number, sideways: number, following: boolean) {
    if (this.god) {
      const step = (dt * 255) / Math.max(1, Math.hypot(forwards, sideways));
      this.pan(sideways * step, -forwards * step);
      return;
    }
    const trip = this.expedition;
    const oldX = trip.location?.x ?? this.x,
      oldZ = trip.location?.z ?? this.z;
    const speed = !this.in3D
      ? Math.min(WALK_SPEED, 210 / this.scale)
      : trip.location
        ? trip.field.height(oldX, oldZ) < 0
          ? 0.83
          : 1.63
        : 1.24;
    const { x: dx, z: dz } = this.feet.step(dt, forwards, sideways, speed, following, this.encounters);
    this.feedback = "";
    if (!forwards && !sideways) this.heading = this.encounters?.aim ?? this.heading;
    if (!dx && !dz) return;
    if (this.encounters?.dodgeTime) this.heading = this.encounters.dodgeHeading;
    else if (forwards || sideways) this.heading = Math.atan2(sideways, -forwards);
    if (dz) this.facing = Number(dz < 0);
    const x = oldX + dx,
      z = oldZ + dz;
    if (trip.location || !inside(x, z)) {
      if (!trip.location) trip.start(this.position());
      trip.move(dx, dz);
    } else {
      const horizontal = dx ? this.obstruction(x, this.z) : "";
      const before = cellAt(this.x, this.z);
      if (!horizontal) this.x = x;
      else this.feedback = horizontal;
      const middle = cellAt(this.x, this.z);
      if (middle !== before) this.walked.push(middle);
      const vertical = dz ? this.obstruction(this.x, z) : "";
      if (!vertical) this.z = z;
      else this.feedback = vertical;
      if (cellAt(this.x, this.z) !== middle) this.walked.push(cellAt(this.x, this.z));
    }
    const movedX = (trip.location?.x ?? this.x) - oldX,
      movedZ = (trip.location?.z ?? this.z) - oldZ;
    this.dx += movedX;
    this.dz += movedZ;
    this.steps += stride(Math.hypot(movedX, movedZ));
  }

  draw(dt: number, width: number, height: number, reduced: boolean, elapsed: number): void {
    this.weatherFrame += dt;
    this.waterBlend = Math.min(1, this.waterBlend + dt / 1.4);
    const { dx, dz } = this;
    const distance = Math.hypot(dx, dz);
    this.dx = this.dz = 0;
    const trip = this.expedition;
    const player = trip.location ?? this.position();
    const camera = this.god ?? { x: player.x, z: player.z, scale: this.scale };
    const scale = camera.scale;
    const centerWeather =
      trip.location && !this.god ? undefined : this.simulation?.weatherAt(cellAt(camera.x, camera.z));
    const isStorm = (centerWeather?.rain ?? 0) >= 0.012;
    const animationRate = !this.god && scale >= 3 ? 30 : centerWeather?.rain || this.hasFlooding ? 16 : 4;
    const animFrame = Math.floor(this.weatherFrame * animationRate);
    const state = [
      camera.x,
      camera.z,
      width,
      height,
      scale,
      this.facing,
      trip.book.wearing,
      trip.book.tracked?.id,
      trip.book.camp?.id,
      trip.book.camp?.fate,
      this.photo.revision,
      this.god?.drainage,
      this.inspected,
      animFrame
    ].join(",");
    // A paused guide can keep the composited scene. Resizes and world
    // changes still invalidate it, and a running 3D camera draws every frame.
    if ((!this.in3D || elapsed === 0) && state === this.previous) return;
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
    if (this.in3D && this.vista && this.simulation && this.encounters) {
      ctx.clearRect(0, 0, width, height);
      try {
        this.vista.draw(
          {
            x: player.x,
            z: player.z,
            roaming: Boolean(trip.location),
            smoothing: this.smoothing,
            tidecloak: trip.book.wearing,
            camp: trip.location ? trip.book.camp : undefined,
            waypoint: trip.location ? trip.book.tracked : undefined,
            trail:
              trip.location && trip.book.tracked && !document.body.hasAttribute("data-scenic")
                ? trip.book.route(player, trip.book.tracked)
                : undefined,
            heading: this.heading,
            moving: distance > 0,
            dx,
            dz,
            reduced,
            steps: this.steps,
            time: this.weatherFrame,
            dt,
            elapsed,
            width,
            height,
            simulation: this.simulation,
            encounters: this.encounters,
            trackedShrine: this.trackedShrine,
            route: this.photo.active ? [] : this.routeHint,
            goal: this.routeGoal,
            quest: this.questVisible
          },
          ctx
        );
        return;
      } catch (error) {
        console.warn("3D unavailable", error);
        this.setPerspective(false);
        this.dispose();
        this.vista = undefined;
        this.feedback = "3D unavailable. Switched to the overhead view.";
      }
    }
    if (trip.location && !this.god) {
      this.drawFrontier(ctx, player, width, height);
      return;
    }
    ctx.fillStyle = WATER;
    ctx.fillRect(0, 0, width, height);
    const ground = this.god?.drainage && this.drainageGround ? this.drainageGround : this.ground;
    ctx.drawImage(ground, originX, originY, COLUMNS * scale, ROWS * scale);
    if (this.simulation) {
      if (this.waterBlend < 1) {
        ctx.globalAlpha = 1 - this.waterBlend;
        ctx.drawImage(this.previousWater, originX, originY, COLUMNS * scale, ROWS * scale);
      }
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
            if (variation(c, r, this.terrain.seed) > (scale < 3 ? 0.012 : 0.06)) continue;
            const depth = this.simulation.floodDepth(tile);
            if (depth <= 0.015 && !this.terrain.water[tile]) continue;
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
    const chapter = this.simulation?.state.realm,
      plan = this.simulation?.map.journey;
    if (chapter && plan) {
      const blocks = chapter.seal === "causeway" ? plan.path : chapter.paving;
      for (const tile of blocks) {
        const x = originX + (tile % COLUMNS) * scale,
          y = originY + Math.floor(tile / COLUMNS) * scale;
        ctx.fillStyle = "#465154";
        ctx.fillRect(x, y, scale, scale);
        ctx.fillStyle = "#bacbc8";
        ctx.fillRect(x, y, scale * 0.88, scale * 0.72);
      }
    }
    if (this.routeHint.length > 1) {
      ctx.beginPath();
      this.routeHint.forEach((tile, index) => {
        const x = originX + ((tile % COLUMNS) + 0.5) * scale,
          y = originY + (Math.floor(tile / COLUMNS) + 0.5) * scale;
        if (index) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.strokeStyle = "#342e1dbf";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = this.trackedShrine ? POWER_INFO[this.trackedShrine.power].color : "#ffe59b";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const figure = clamp(scale * 0.18, 2.8, 16);
    const drawHero = () => {
      const px = Math.round(originX + this.x * scale),
        py = Math.round(originY + this.z * scale);
      ctx.fillStyle = "#243723a0";
      ctx.fillRect(px - figure, py - figure * 0.2, figure * 2, figure * 0.65);
      const sway = distance > 0 ? Math.sin(this.steps) : 0;
      const strike = this.encounters?.cast ?? this.encounters?.wave ?? this.encounters?.burst;
      const lift = strike ? 0.85 * Math.sin((Math.PI * strike.time) / strike.duration) : Math.abs(sway) * 0.42;
      ctx.save();
      ctx.translate(px, py - figure * lift);
      ctx.rotate(sway * 0.13);
      ctx.drawImage(this.hero[this.facing], -figure * 1.65, -figure * 3.75, figure * 3.3, figure * 3.85);
      ctx.restore();
      ctx.strokeStyle = "#eaf8c4";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py + figure * 0.2, figure * 1.2, figure * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "#f5ffdf";
      ctx.fillText("YOU", px, py - figure * (lift + 4.1));
    };
    const sites = this.simulation?.realm;
    const showLandmarks = Boolean(sites && plan && chapter && !this.questVisible);
    let heroDrawn = Boolean(this.god) || showLandmarks;
    for (let row = Math.max(0, Math.floor(top) - 1); row < Math.min(ROWS, top + height / scale + 6); row++) {
      if (!heroDrawn && row + 0.5 >= this.z) {
        drawHero();
        heroDrawn = true;
      }
      for (let col = Math.max(0, Math.floor(left) - 3); col < Math.min(COLUMNS, left + width / scale + 3); col++) {
        const tile = cellAt(col, row),
          resident = this.terrain.residents[tile];
        if (scale >= 14 && this.terrain.buildings[tile]) {
          this.drawHouse(tile, originX + col * scale, originY + row * scale, scale);
        }
        if (
          resident &&
          scale >= 3 &&
          !this.simulation?.blocked(tile) &&
          (this.god || tile !== cellAt(this.x, this.z))
        ) {
          ctx.drawImage(
            this.villagers[resident - 1],
            originX + (col + 0.5) * scale - figure * 1.36,
            originY + (row + 0.85) * scale - figure * (3.2 + 0.15 * Math.sin(this.weatherFrame * 3 + tile)),
            figure * 2.72,
            figure * 3.2
          );
        }
        const tree = this.trees[tile];
        if (!tree) continue;
        const px = originX + (col + 0.5) * scale,
          py = originY + (row + 0.5) * scale;
        const front = row + 0.5 - this.z;
        const coversPlayer = !this.god && front >= -1 && front < 4.2 && Math.abs(col + 0.5 - this.x) < 2.4;
        if (coversPlayer) ctx.globalAlpha = 0.28;
        const sway =
          Math.sin(this.weatherFrame * (isStorm ? 4 : 1.3) + col * 0.21 + row * 0.16) *
          scale *
          (isStorm ? 0.16 : 0.035);
        const crown = scale * (1.24 + variation(tile, 8, this.terrain.seed) * 0.57);
        ctx.drawImage(this.sprites[tree - 1], px - crown * 0.5 + sway, py - crown * 1.06, crown, crown * 1.2);
        if (coversPlayer) ctx.globalAlpha = 1;
      }
    }
    if (!heroDrawn) drawHero();
    if (this.simulation) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.clouds, originX, originY, COLUMNS * scale, ROWS * scale);
      ctx.imageSmoothingEnabled = false;
      const daylight = Math.max(0, Math.sin((((this.simulation.state.hour % 24) - 6) * Math.PI) / 12));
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
          if (!i) ctx.moveTo(bx, 0);
          else ctx.lineTo(bx, (i * height) / 14);
        }
        ctx.strokeStyle = "#e9f4fc";
        ctx.lineWidth = 2;
        ctx.stroke();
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
          const tile = cellAt(x, z);
          if (!this.precipitation[tile]) {
            const weather = this.simulation.weatherAt(tile);
            this.precipitation[tile] = !weather.rain ? 1 : weather.temperature < 0 ? 2 : 3;
          }
          if (this.precipitation[tile] === 1) continue;
          const sx = px + ((py * 7) % 13) - driftX;
          const sy = py + driftY;
          if (this.precipitation[tile] === 2) {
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
    if (sites && plan && chapter && !this.questVisible) {
      for (const hall of [sites.castle, sites.vault]) {
        const x = originX + ((hall.tile % COLUMNS) + 0.5) * scale,
          y = originY + (Math.floor(hall.tile / COLUMNS) + 0.5) * scale;
        const size = clamp(scale * (hall.site === "castle" ? 4.5 : 3), 23, 200);
        ctx.drawImage(
          this.landmarks[hall.site],
          Math.round(x - size / 2),
          Math.round(y - size - scale * 0.6),
          size,
          size
        );
      }
      const tile = plan.path[chapter.cart];
      const x = originX + ((tile % COLUMNS) + 0.5) * scale,
        y = originY + (Math.floor(tile / COLUMNS) + 0.5) * scale;
      const size = clamp(scale, 4, 11);
      ctx.fillStyle = "#362617";
      ctx.fillRect(x - size, y - size, 2 * size, size * 1.5);
      ctx.fillStyle = chapter.waiting ? "#f5794e" : "#f4cf7a";
      ctx.fillRect(x - size * 0.8, y - size * 1.2, 1.6 * size, size);
      ctx.fillStyle = "#382519";
      for (const dx of [-0.7, 0.3]) ctx.fillRect(x + dx * size, y, 0.4 * size, 0.8 * size);
      if (!this.god) drawHero();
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
          ctx.drawImage(this.villagers[2], x + scale, y - figure * 3, figure * 2.6, figure * 3);
        }
      }
    }
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    const labels: { x: number; y: number; width: number }[] = [];
    if (sites && !this.questVisible) {
      for (const hall of [sites.castle, sites.vault]) {
        const x = originX + ((hall.tile % COLUMNS) + 0.5) * scale,
          y = originY + (Math.floor(hall.tile / COLUMNS) + 0.5) * scale;
        if (scale >= 3 || this.routeGoal?.tile === hall.tile) {
          ctx.strokeStyle = "#191f24";
          ctx.fillStyle = hall.site === "castle" ? "#ffdda4" : "#abfff0";
          const labelY =
            y -
            Math.max(clamp(scale * (hall.site === "castle" ? 4.5 : 3), 23, 200) + scale * 0.6 + 5, figure * 4.1 + 22);
          ctx.strokeText(hall.name, x, labelY);
          ctx.fillText(hall.name, x, labelY);
        }
        labels.push({ x, y, width: ctx.measureText(hall.name).width });
      }
    }
    if (this.routeClosure !== undefined) {
      const x = originX + ((this.routeClosure % COLUMNS) + 0.5) * scale,
        y = originY + (Math.floor(this.routeClosure / COLUMNS) + 0.5) * scale;
      ctx.strokeStyle = "#54271e";
      ctx.fillStyle = "#ffb193";
      ctx.strokeText("✕", x, y + 4);
      ctx.fillText("✕", x, y + 4);
    }
    if (this.routeGoal && !this.questVisible) {
      const { tile, name } = this.routeGoal;
      const x = originX + ((tile % COLUMNS) + 0.5) * scale,
        y = originY + (Math.floor(tile / COLUMNS) + 0.5) * scale;
      ctx.strokeStyle = "#342e1d";
      ctx.fillStyle = "#fff0af";
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.stroke();
      ctx.strokeStyle = "#342e1d";
      ctx.lineWidth = 3;
      if (tile !== sites?.castle.tile && tile !== sites?.vault.tile) {
        ctx.strokeText(name, x, y - 14);
        ctx.fillText(name, x, y - 14);
      }
      labels.push({ x, y, width: ctx.measureText(name).width });
    }
    for (const town of this.towns) {
      if (this.god && scale >= 14 && Math.abs(town.x - this.god.x) < 0.5 && Math.abs(town.z - this.god.z) < 4) continue;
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
    if (this.simulation && this.encounters)
      drawOverlays(
        ctx,
        this.simulation,
        this.encounters,
        originX,
        originY,
        scale,
        this.weatherFrame,
        this.god ? undefined : this.position(),
        this.trackedShrine
      );
  }

  private drawHouse(tile: number, x: number, y: number, size: number) {
    const ctx = this.context;
    const n = variation(tile, 1, this.terrain.seed);
    const hour = (this.simulation?.state.hour ?? 12) % 24;
    const light = hour < 6 || hour >= 18;
    const city = this.terrain.buildings[tile] === 2;
    const style = Math.floor(n * 6);
    const twoFloors = city || style === 2 || style === 4;
    const extra = twoFloors ? 9 : 0;
    const roof = ["#914633", "#506478", "#a56630", "#397368", "#6f4051", "#966a46"][style];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 16, size / 16);
    ctx.fillStyle = "#473229";
    ctx.fillRect(0, 2 - extra, 16, 14 + extra);
    ctx.fillStyle = ["#d8a877", "#eedbbc", "#ddaa7d", "#f3d0a0"][Math.floor(variation(tile, 7, this.terrain.seed) * 4)];
    ctx.fillRect(1, 3 - extra, 14, 12 + extra);
    ctx.fillStyle = "#473229";
    ctx.fillRect(6, 6, 4, 10);
    if (twoFloors) ctx.fillRect(0, 2, 16, 1);
    for (const dx of [2, 11]) {
      for (let dy = 5; dy >= 5 - extra; dy -= 9) {
        ctx.fillStyle = "#4d342e";
        ctx.fillRect(dx - 0.5, dy - 0.5, 4, 5);
        ctx.fillStyle = light ? "#ffda7f" : "#435054";
        ctx.fillRect(dx, dy, 3, 3);
      }
    }
    const pitched = style === 2 || style === 4;
    for (let row = 0; row < 8; row++) {
      const edge = pitched ? row * 0.92 : Math.floor(row * 0.29);
      ctx.fillStyle = row === 0 ? "#453032" : roof;
      ctx.fillRect(edge - 0.5, 2 - extra - row, 17 - 2 * edge, 1);
      ctx.fillStyle = row === 7 ? "#ffe9bb82" : "#351e1640";
      if (row % 2 === 1) ctx.fillRect(edge, 2 - extra - row, 16 - 2 * edge, 0.6);
    }
    if (style === 1 || style === 3) {
      for (let j = 0; j < 7; j++) {
        ctx.fillStyle = j % 2 === 0 ? roof : "#fce3af";
        ctx.fillRect(1 + j * 2, 2, 2, 4);
      }
    }
    const chimney = n > 0.5 ? 3 : 11;
    ctx.translate(0, -extra - 4);
    ctx.fillStyle = "#554239";
    ctx.fillRect(chimney, -5, 3, 6);
    ctx.fillStyle = "#beb6a3";
    ctx.fillRect(chimney - 1, -5, 5, 1);
    if (light && n > 0.35) {
      for (let i = 0; i < 4; i++) {
        const t = (this.weatherFrame * 0.4 + i / 4 + n) % 1;
        ctx.fillStyle = `rgba(231,227,211,${(1 - t) * 0.48})`;
        ctx.fillRect(chimney + Math.sin(t * 6 + n * 5) + t * 4, -7 - t * 12, 2 + t * 2, 2 + t * 2);
      }
    }
    ctx.restore();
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
