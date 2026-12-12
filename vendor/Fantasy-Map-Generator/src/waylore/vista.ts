import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Fog,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer
} from "three";
import { attackEffects, warnOfStrike } from "./effects";
import { DODGE_SECONDS, type Encounters, HURT_SECONDS, type Monster, POWER_INFO, SWING_SECONDS } from "./encounters";
import { type Block, creature, type TravellerAction, traveller } from "./figures";
import { fusionEffects } from "./fusion-art";
import type { RoadStop } from "./journey";
import type { Shrine } from "./sanctuaries";
import { BEAST_SCALE, cameraRig, FOOT_DISTANCE, face, stride, TRAVELLER_SCALE } from "./scale";
import { frontage, house, monument, tree } from "./scenery";
import { shrineModel, WARDEN_SCALE, wardenCrown } from "./shrine-art";
import { shrineState } from "./shrine-hunt";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, inside, landColor, ROWS, type Terrain, variation } from "./terrain";

const turn = Math.PI / 2;
const matrix = new Matrix4();
const tone = new Color();
const point = new Vector3();
const radius = 42;

function crownHeight(monster: Monster) {
  const head = monster.head === "antlers" ? 1.65 : monster.head === "horns" ? 1.52 : 1.34;
  return head + (monster.body === "mist" ? 0.23 : 0);
}

class Blocks {
  private used = 0;
  readonly mesh: InstancedMesh<BoxGeometry, MeshLambertMaterial>;
  constructor(scene: Scene, limit: number, cast: boolean) {
    this.mesh = new InstancedMesh(new BoxGeometry(), new MeshLambertMaterial(), limit);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = cast;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(this.mesh);
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
    shade = 1,
    pitch = 0,
    roll = 0
  ) {
    if (this.used >= this.mesh.instanceMatrix.count) return;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    if (pitch || roll) {
      // Local roll and pitch, followed by the actor's heading (Three.js YXZ order).
      const a = Math.cos(pitch),
        b = Math.sin(pitch),
        e = Math.cos(roll),
        f = Math.sin(roll);
      matrix.set(
        w * (c * e + s * b * f),
        h * (s * b * e - c * f),
        d * s * a,
        x,
        w * a * f,
        h * a * e,
        -d * b,
        y,
        w * (c * b * f - s * e),
        h * (s * f + c * b * e),
        d * c * a,
        z,
        0,
        0,
        0,
        1
      );
    } else matrix.set(w * c, 0, d * s, x, 0, h, 0, y, -w * s, 0, d * c, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(this.used, matrix);
    this.mesh.setColorAt(this.used++, tone.set(color).multiplyScalar(shade));
  }

  at(x: number, y: number, z: number, angle = 0, scale = 1): Block {
    const c = Math.cos(angle) * scale,
      s = Math.sin(angle) * scale;
    return (dx, dy, dz, w, h, d, color, pitch = 0, roll = 0) =>
      this.box(
        x + dx * c + dz * s,
        y + dy * scale,
        z - dx * s + dz * c,
        w * scale,
        h * scale,
        d * scale,
        color,
        angle,
        1,
        pitch,
        roll
      );
  }

  upload() {
    this.mesh.count = this.used;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.used * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.clearUpdateRanges();
      this.mesh.instanceColor.addUpdateRange(0, this.used * 3);
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.used = 0;
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}

export interface SceneFrame {
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  steps: number;
  time: number;
  dt: number;
  width: number;
  height: number;
  route: number[];
  goal?: RoadStop;
  trackedShrine?: Shrine;
  quest: boolean;
  simulation: WorldSimulation;
  encounters: Encounters;
}

// The two cameras share cell coordinates and collision rules. Build only the surrounding patch.
export class Vista {
  readonly canvas = document.createElement("canvas");
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(54, 1, 0.09, 65);
  private readonly sky = new HemisphereLight("#ffeed9", "#b4c3e6", 2);
  private readonly sun = new DirectionalLight("#ffe0a5", 2);
  private readonly fog = new Fog("#dcdfcd", 15, 38);
  private readonly ground = new Blocks(this.scene, 10000, false);
  private readonly scenery = new Blocks(this.scene, 26000, true);
  private readonly neighbourhood = new Blocks(this.scene, 20000, true);
  private readonly actors = new Blocks(this.scene, 9000, true);
  private readonly faded = new Blocks(this.scene, 3600, false);
  private readonly backdrop = new CanvasTexture(document.createElement("canvas"));
  private lastSky = "";
  private readonly ripples: number[] = [];
  private readonly levels: Float32Array;
  private readonly closeProps: number[] = [];
  private readonly roofs = new Map<number, number>();
  private readonly cutaways = new Set<number>();
  private lastX = -200;
  private lastZ = -200;
  private lastHour = -1;
  private altitude?: number;
  private bearing = 0;
  private walk = 0;
  private facing = Math.PI;
  private lastSteps = 0;
  private readonly gaits = new WeakMap<
    Monster,
    { x: number; z: number; step: number; angle: number; moving: number; hp: number; damage: number; impact: number }
  >();
  private distance = FOOT_DISTANCE;
  private targetDistance = FOOT_DISTANCE;
  direction = 0;

  constructor(
    private readonly terrain: Terrain,
    private readonly trees: Uint8Array
  ) {
    this.canvas.className = "vista";
    this.canvas.setAttribute("aria-hidden", "true");
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 62 });
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.00036;
    this.sun.shadow.normalBias = 0.024;
    this.scene.add(this.sun, this.sun.target, this.sky);
    this.scene.fog = this.fog;
    this.backdrop.colorSpace = SRGBColorSpace;
    this.scene.background = this.backdrop;
    Object.assign(this.faded.mesh.material, { transparent: true, opacity: 0.055, depthWrite: false });
    this.levels = terrain.ground.map((h, i) =>
      terrain.water[i] === 1
        ? -0.17
        : Math.round((h - 20) * 1.55) * 0.2 - (terrain.water[i] === 2 && !terrain.roads[i] ? 0.14 : 0)
    );
  }

  dispose() {
    this.ground.dispose();
    this.scenery.dispose();
    this.neighbourhood.dispose();
    this.actors.dispose();
    this.faded.dispose();
    this.backdrop.dispose();
    this.sun.shadow.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  rotate(side: number) {
    this.direction += side;
  }
  zoom(step: number) {
    this.targetDistance = Math.min(23, Math.max(2.6, this.targetDistance * 1.21 ** -step));
  }

  private paintSky(hour: number, aspect: number, storm: boolean) {
    const key = [hour, aspect, storm].join("/");
    if (this.lastSky === key) return;
    this.lastSky = key;
    const sky = this.backdrop.image as HTMLCanvasElement;
    // Keep the GPU texture allocation fixed when the window changes shape.
    sky.height = 320;
    sky.width = 720;
    const skyWidth = Math.max(1, Math.round(aspect * sky.height));
    const ctx = sky.getContext("2d")!;
    ctx.scale(sky.width / skyWidth, 1);
    const h = hour % 24;
    const night = h < 6 || h > 18;
    const twilight = (h >= 5 && h <= 8) || (h >= 16 && h <= 19);
    const skyColor = storm ? "#405462" : night ? "#192742" : twilight ? "#725b79" : "#579cc3";
    const gradient = ctx.createLinearGradient(0, 0, 0, 68);
    gradient.addColorStop(0, skyColor);
    gradient.addColorStop(0.58, twilight && !storm ? "#f6ab77" : night ? "#566080" : "#afd9e8");
    gradient.addColorStop(1, this.fog.color.getStyle());
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, skyWidth, sky.height);
    if (!storm) {
      if (night) {
        for (let j = 0; j < 130; j++) {
          ctx.fillStyle = j % 3 === 0 ? "#ffecc2d0" : "#ffffff80";
          ctx.fillRect(Math.floor(variation(j, 8, 17) * skyWidth), Math.floor(variation(j, 9, 64) * 48), 1, 1);
        }
      }
      const cx = Math.floor(skyWidth * (0.69 + 0.09 * Math.sin((hour * Math.PI) / 12)));
      const cy = twilight ? 33 : 26;
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 44);
      glow.addColorStop(0, night ? "#b8e3ff66" : "#ffdc82bb");
      glow.addColorStop(1, "#fff5b400");
      ctx.fillStyle = glow;
      ctx.fillRect(cx - 45, cy - 45, 90, 90);
      ctx.fillStyle = night ? "#ffedca" : "#fff3be";
      for (let i = -9; i <= 9; i++) {
        const half = Math.round(Math.sqrt(91 - i * i));
        ctx.fillRect(cx - half, cy + i, 2 * half, 1);
      }
      if (night) {
        ctx.fillStyle = "#e3d8b7";
        ctx.fillRect(cx - 6, cy - 4, 4, 3);
        ctx.fillRect(cx - 4, cy + 3, 3, 2);
      }
    }
    for (let j = 0; j < 12; j++) {
      const dx = Math.floor(variation(j, 19, this.terrain.seed) * skyWidth);
      const dy = Math.floor(variation(j, 27, this.terrain.seed) * 41 + 9);
      ctx.fillStyle = storm ? "#798490aa" : night ? "#9ba3bc39" : "#fff2d47a";
      ctx.fillRect(dx - 24, dy, 49, 2);
      ctx.fillRect(dx - 16, dy - 3, 29, 3);
      ctx.fillRect(dx - 9, dy - 6, 14, 3);
    }
    this.backdrop.needsUpdate = true;
  }

  private prop(batch: Blocks, i: number, frame?: SceneFrame) {
    const time = frame?.time;
    const { buildings, seed, residents, roads } = this.terrain;
    const x = (i % COLUMNS) + 0.5,
      z = Math.floor(i / COLUMNS) + 0.5;
    const n = variation(i, 8, seed);
    const y = this.levels[i];
    if (buildings[i]) {
      house(batch.at(x, y, z, frontage(i, roads, COLUMNS, n)), n, buildings[i] === 2, time);
    } else if (this.trees[i]) tree(batch.at(x, y, z), this.trees[i], n, time);
    else if (residents[i]) {
      const faceRoad = frontage(i, roads, COLUMNS, n);
      const dx = Math.round(Math.sin(faceRoad)),
        dz = Math.round(Math.cos(faceRoad));
      let span = 0;
      if (frame) {
        for (let k = 1; k <= 3; k++) {
          const next = cellAt(x + k * dx, z + k * dz);
          if (
            !inside(x + k * dx, z + k * dz) ||
            !roads[next] ||
            this.terrain.water[next] ||
            buildings[next] ||
            this.levels[next] !== y ||
            frame.simulation.blocked(next)
          )
            break;
          span = k;
        }
      }
      const phase = (time ?? 0) * (0.75 + n * 0.34) + n * 28;
      const offset = span * (0.5 + 0.5 * Math.sin(phase));
      const lane = (n > 0.5 ? 1 : -1) * 0.21;
      const px = x + dx * offset + dz * lane,
        pz = z + dz * offset - dx * lane;
      if (frame && Math.hypot(px - frame.x, pz - frame.z) < 0.37) return;
      const moving = span ? Math.abs(Math.cos(phase)) : 0;
      const angle = faceRoad + (span ? (1 - Math.tanh(6 * Math.cos(phase))) * turn : 0.35 * Math.sin(phase));
      const coat = ["#93543c", "#365274", "#486c66", "#543b63", "#735436"][residents[i] - 1];
      const trim = ["#eed17d", "#bb5a44", "#76ba9f", "#d78f3e", "#b3a4cd"][residents[i] - 1];
      traveller(batch.at(px, y, pz, angle, TRAVELLER_SCALE * (0.85 + 0.13 * n)), stride(offset), coat, trim, {
        time: (time ?? 0) + 6 * n,
        moving,
        variant: n
      });
    }
  }

  private rebuild({ x, z, simulation }: SceneFrame) {
    const { terrain, ground, scenery } = this;
    const cx = Math.floor(x),
      cz = Math.floor(z);
    this.lastX = cx;
    this.lastZ = cz;
    this.lastHour = simulation.state.hour;
    this.closeProps.length = 0;
    this.ripples.length = 0;
    const landmarks = simulation.realm ? [simulation.realm.castle.tile, simulation.realm.vault.tile] : [];
    ground.box(cx, -0.8, cz, 110, 1.2, 110, "#397789");
    for (let r = Math.max(0, cz - radius); r < Math.min(ROWS, cz + radius); r++) {
      for (let c = Math.max(0, cx - radius); c < Math.min(COLUMNS, cx + radius); c++) {
        const i = cellAt(c, r),
          h = this.levels[i],
          n = variation(c, r, terrain.seed);
        const road = terrain.roads[i],
          water = terrain.water[i];
        const wet = simulation.floodDepth(i) > 0.02,
          snow = simulation.state.snow[i] > 0.004;
        const river = water === 2 && !road && simulation.state.surface[i] >= 0.005;
        const color = snow
          ? "#dee9e9"
          : simulation.flooded(i) && road
            ? "#b67556"
            : water === 1
              ? "#368596"
              : river || wet
                ? "#529ea6"
                : road
                  ? "#c5a478"
                  : h > 12
                    ? "#929986"
                    : landColor(terrain, i);
        const floor = Math.min(
          h - 0.12,
          this.levels[i - 1] ?? h,
          this.levels[i + 1] ?? h,
          this.levels[i - COLUMNS] ?? h,
          this.levels[i + COLUMNS] ?? h
        );
        const depth = h - floor;
        ground.box(c + 0.5, h - depth / 2, r + 0.5, 1, depth, 1, color, 0, 0.85 + 0.25 * n);
        if ((water || wet || snow) && !terrain.buildings[i] && !this.trees[i]) {
          if (water === 2 && road && !wet) {
            for (let k = 0; k < 4; k++)
              scenery.box(c + 0.5, h + 0.043, r + 0.125 + 0.25 * k, 1, 0.084, 0.231, "#92603e");
          } else if (!snow && (river || wet || water === 1) && n < 0.185) this.ripples.push(i);
          continue;
        }
        // Keep the foundations free of props and trees poking through the gate.
        if (
          landmarks.some(
            t => Math.abs(c - (t % COLUMNS)) <= 2 && r < Math.floor(t / COLUMNS) && r >= Math.floor(t / COLUMNS) - 3
          )
        )
          continue;
        if (terrain.buildings[i] || this.trees[i] || terrain.residents[i]) {
          if (Math.abs(c - cx) < 16 && Math.abs(r - cz) < 16) this.closeProps.push(i);
          else this.prop(scenery, i);
        } else if (terrain.fields[i]) {
          for (const k of [0.18, 0.5, 0.82]) {
            const row = terrain.fields[i] === 1;
            scenery.box(
              c + (row ? k : 0.5),
              h + 0.058,
              r + (row ? 0.5 : k),
              row ? 0.136 : 0.944,
              0.125,
              row ? 0.944 : 0.136,
              n > 0.5 ? "#e8c25c" : "#c7a046"
            );
          }
        } else if (road) {
          const settled =
            terrain.buildings[i - 1] ||
            terrain.buildings[i + 1] ||
            terrain.buildings[i - COLUMNS] ||
            terrain.buildings[i + COLUMNS];
          if (settled) {
            for (let p = 0; p < 3; p++) {
              const chip = variation(i, p + 122, terrain.seed);
              scenery.box(
                c + 0.19 + p * 0.31,
                h + 0.005,
                r + 0.17 + 0.65 * chip,
                0.16 + 0.1 * chip,
                0.012,
                0.1 + 0.09 * chip,
                chip > 0.5 ? "#d8ba8d" : "#ab8c69",
                (chip - 0.5) * 0.58
              );
            }
          } else if (n < 0.58) scenery.box(c + 0.25 + n, h + 0.009, r + 0.6, 0.24, 0.018, 0.13, "#997959");
        } else if (!terrain.beaches[i] && n < 0.32) {
          const rock = n < 0.052 || terrain.biomes[i] < 3 || h > 12;
          scenery.box(
            c + 0.35 + n,
            h + 0.057,
            r + 0.34,
            rock ? 0.314 : 0.09,
            0.12,
            rock ? 0.231 : 0.078,
            rock ? "#929181" : "#91a549"
          );
          if (!rock)
            scenery.box(c + 0.46 + n, h + 0.091, r + 0.375, 0.088, 0.184, 0.078, n < 0.086 ? "#ffd27c" : "#5b803c");
        }
      }
    }
    ground.upload();
    scenery.upload();
  }

  private landscape(frame: SceneFrame) {
    const { x, z, simulation: world, route, time, quest, encounters, trackedShrine } = frame;
    const { actors, levels } = this;
    const sx = Math.sin(this.bearing),
      sz = Math.cos(this.bearing);
    const obstructs = (dx: number, dz: number, width: number, height: number) => {
      const ahead = dx * sx + dz * sz;
      return (
        ahead > 0.17 && ahead < Math.min(this.distance + 1.4, height * 2.07) && Math.abs(dx * sz - dz * sx) < width
      );
    };
    for (const i of this.ripples) {
      const c = i % COLUMNS,
        r = Math.floor(i / COLUMNS);
      if (Math.abs(c - x) > 22 || Math.abs(r - z) > 22) continue;
      const phase = (time * 0.42 + variation(i, 9, 39)) % 1;
      actors.box(
        c + 0.15 + 0.68 * phase,
        levels[i] + 0.012,
        r + 0.5,
        0.033 + 0.326 * Math.sin(phase * Math.PI),
        0.018,
        0.044,
        "#9ccdc8"
      );
    }
    this.roofs.clear();
    this.cutaways.clear();
    for (const i of this.closeProps) {
      const dx = (i % COLUMNS) + 0.5 - x,
        dz = Math.floor(i / COLUMNS) + 0.5 - z;
      const wood = this.trees[i];
      const d = Math.hypot(dx, dz);
      const resident = this.terrain.residents[i] && !wood && !this.terrain.buildings[i];
      if (resident && world.blocked(i)) continue;
      const ahead = dx * sx + dz * sz,
        side = Math.abs(dx * sz - dz * sx);
      if (ahead > this.distance + 2.5 || side > (this.distance - ahead + 3) * this.camera.aspect * 0.68 + 2) continue;
      const propHeight = levels[i] - levels[cellAt(x, z)] + (wood ? 2.45 : resident ? 0.65 : 2.8);
      const fades = obstructs(dx, dz, wood ? 1.03 : resident ? 0.38 : 0.82, propHeight) || d < 0.46;
      if (!fades && !resident)
        this.roofs.set(i, levels[i] + (wood ? 1.6 : this.terrain.buildings[i] === 2 ? 2.1 : 1.55));
      this.prop(fades ? this.faded : this.neighbourhood, i, d < 11 || resident ? frame : undefined);
      if (wood && d < 8 && i % 3 === 1 && wood !== 4) {
        const fall = (time * 0.31 + variation(i, 198, 8)) % 1;
        const leaf = 0.065 * Math.sin(fall * Math.PI);
        actors.box(
          x + dx + 0.57 * Math.sin(fall * 5 + i),
          levels[i] + 1.54 * (1 - fall) + 0.04,
          z + dz + 0.75 * fall,
          leaf,
          leaf * 0.4,
          leaf * 1.3,
          wood === 3 ? "#e2a241" : "#a9c767",
          time,
          1,
          fall * 9,
          fall * 5
        );
      }
    }
    this.neighbourhood.upload();
    const plan = world.map.journey,
      chapter = world.state.realm;
    if (chapter && plan && world.realm) {
      for (const i of chapter.seal === "causeway" ? plan.path : chapter.paving) {
        if (Math.abs((i % COLUMNS) - x) > 30 || Math.abs(Math.floor(i / COLUMNS) - z) > 30) continue;
        actors.box(
          (i % COLUMNS) + 0.5,
          levels[i] + 0.055,
          Math.floor(i / COLUMNS) + 0.5,
          0.965,
          0.116,
          0.965,
          "#adbbba"
        );
      }
      for (const site of [world.realm.castle, world.realm.vault]) {
        const i = site.tile,
          c = (i % COLUMNS) + 0.5,
          r = Math.floor(i / COLUMNS) + 0.5;
        if (Math.hypot(c - x, r - z) > 37) continue;
        const keep = site.site === "castle";
        const base = r - (keep ? 1.16 : 1.66);
        const behind =
          obstructs(c - x, base - z, 2.35, keep ? 5.2 : 3) ||
          (Math.abs(c - x) < 2.05 && z < base + 0.54 && z > base - 1.88);
        if (behind) this.cutaways.add(i);
        else {
          actors.box(c, levels[i] - 0.39, base - 0.58, keep ? 4.24 : 3.83, 0.83, 2.42, "#726557");
          monument(actors.at(c, levels[i] + 0.025, base), keep, time);
        }
        // Reveal the walkable courtyard under the roof. Occupied plots stay solid in both views.
        for (let row = 1; row <= 3; row++)
          for (let side = -2; side <= 2; side++) {
            if (!inside(c + side, r - row)) continue;
            const tile = i - row * COLUMNS + side;
            if (!behind) {
              this.roofs.set(tile, levels[i] + (keep ? (side === 0 ? 4.5 : 3.1) : 1.85));
              continue;
            }
            if (this.terrain.water[tile] && !this.terrain.roads[tile]) continue;
            const stone = actors.at(c + side, levels[tile], r - row);
            const obstacle = this.terrain.buildings[tile];
            if (obstacle) {
              stone(0, 0.23, 0, 0.92, 0.46, 0.92, keep ? "#74685e" : "#476068");
              stone(0, 0.49, 0, 0.98, 0.09, 0.98, keep ? "#b2a28d" : "#708a84");
              stone(0, 0.575, 0, 0.68, 0.08, 0.68, keep ? "#ccba9e" : "#5e8082");
            } else {
              for (const s of [-1, 1]) stone(s * 0.244, 0.009, 0, 0.471, 0.018, 0.97, keep ? "#ac9d89" : "#5f7776");
              if (Math.abs(side) === 2) stone(side * 0.182, 0.037, 0, 0.1, 0.055, 0.97, keep ? "#f0bb69" : "#74e6e5");
            }
          }
        actors.box(c, levels[i] + 0.015, r, 0.86, 0.03, 0.94, keep ? "#ffbd49" : "#6ee3d4");
        if (quest) actors.box(c, levels[i] + 1.02, r, 0.152, 2, 0.152, "#ffcd4b");
      }
      const cart = plan.path[chapter.cart],
        cx = (cart % COLUMNS) + 0.5,
        cz = Math.floor(cart / COLUMNS) + 0.5;
      if (Math.hypot(cx - x, cz - z) > 0.94) {
        const box = actors.at(cx, levels[cart], cz, 0, 0.73);
        box(0, 0.334, 0, 0.81, 0.234, 0.639, "#76442f");
        box(0, 0.591, 0, 0.75, 0.341, 0.6, chapter.waiting ? "#d95239" : "#eed39a");
        for (const s of [-1, 1]) box(s * 0.285, 0.193, 0, 0.16, 0.384, 0.394, "#553535");
      }
    }
    for (const shrine of encounters.shrines) {
      const i = shrine.tile;
      const c = (i % COLUMNS) + 0.5,
        r = Math.floor(i / COLUMNS) + 0.5;
      const distance = Math.hypot(c - x, r - z);
      if (distance > 37) continue;
      const fades = distance < 0.58 || obstructs(c - x, r - z, 0.74, levels[i] - levels[cellAt(x, z)] + 2);
      if (fades) this.cutaways.add(i);
      const batch = fades ? this.faded : actors;
      shrineModel(
        batch.at(c, levels[i], r, -0.32),
        shrine.power,
        time,
        shrineState(encounters, shrine),
        trackedShrine?.tile === i
      );
    }
    const routeColor = trackedShrine ? POWER_INFO[trackedShrine.power].color : "#ffdb5f";
    for (const i of route) {
      const c = (i % COLUMNS) + 0.5,
        r = Math.floor(i / COLUMNS) + 0.5;
      if (Math.abs(c - x) < 28 && Math.abs(r - z) < 28)
        actors.box(c, levels[i] + 0.174, r, 0.274, 0.05, 0.274, routeColor, time);
    }
    this.faded.upload();
    const incident = world.state.disaster;
    if (!incident) return;
    for (const i of incident.tiles) {
      const c = (i % COLUMNS) + 0.5,
        r = Math.floor(i / COLUMNS) + 0.5;
      if (Math.abs(c - x) > 31 || Math.abs(r - z) > 31) continue;
      const box = actors.at(c, levels[i], r);
      const n = variation(i, 1, this.terrain.seed);
      if (incident.phase === "warning") {
        box(0, 0.065, 0, 0.87, 0.086, 0.87, "#df8b3f");
        box(0, 0.133, 0, 0.46, 0.066, 0.46, "#ffe48a");
      } else {
        box(0, 0.046, 0, 0.99, 0.086, 0.99, "#563b32");
        if (incident.phase === "aftermath") continue;
        if (incident.kind === "wildfire") {
          const len = 0.56 + 0.31 * Math.sin(time * 7 + n * 24);
          box(0.02, len / 2, 0.06, 0.509, len, 0.506, "#f25516");
          box(0.06, len * 0.63, 0.249, 0.27, len * 1.226, 0.27, "#ffd34d");
          box(0.13, len + ((time + n * 3) % 1.6), 0.17, 0.143, 0.137, 0.153, "#80665b");
        } else {
          box(0, 0.24, 0, 0.74, 0.431, 0.83, "#806758");
          box(0.11, 0.51, -0.04, 0.56, 0.231 + n * 0.357, 0.5, "#b08d65");
        }
      }
    }
  }

  private characters(frame: SceneFrame) {
    const { x, z, heading, moving, time, encounters, dt, steps } = frame;
    const { actors, levels } = this;
    const playerY = levels[cellAt(x, z)];
    const { familiar, cast, wave, burst, powers, hurtTime, dodgeTime, dodgeHeading } = encounters;
    const strike = cast ?? wave ?? burst;
    const dodging = dodgeTime > 0;
    const progress = dodging ? 1 - dodgeTime / DODGE_SECONDS : strike ? 1 - strike.time / strike.duration : 0;
    const action: TravellerAction | undefined = dodging
      ? "dash"
      : burst
        ? "fusion"
        : wave
          ? "slam"
          : cast?.kind === "slash"
            ? "swipe"
            : cast
              ? cast.powers.includes("Summoning")
                ? "summon"
                : "cast"
              : undefined;
    const focus = burst?.targets[0];
    const aim = cast
      ? Math.atan2(cast.toX - cast.x, cast.toZ - cast.z)
      : burst && focus && burst.art.range
        ? Math.atan2(focus.x - burst.x, focus.z - burst.z)
        : heading;
    this.facing = dodging ? dodgeHeading : face(this.facing, aim, dt * (cast || burst ? 2 : 1));
    this.walk += (Number(moving) - this.walk) * (1 - Math.exp(-19 * dt));
    const box = actors.at(x, playerY, z, this.facing, TRAVELLER_SCALE);
    traveller(box, steps, "#245469", "#cb3c2e", {
      time,
      moving: this.walk,
      action,
      progress,
      color: POWER_INFO[(burst?.art.powers ?? cast?.powers ?? wave?.powers ?? powers)[0]].color,
      secondColor: burst && POWER_INFO[burst.art.powers[1]].color,
      hit: hurtTime / HURT_SECONDS
    });
    if (moving && Math.floor(steps / Math.PI) !== Math.floor(this.lastSteps / Math.PI)) this.lastSteps = steps;
    if (dodging) {
      this.lastSteps = steps;
      const intensity = Math.sin(Math.PI * progress);
      const trail = POWER_INFO[powers[0]].color;
      for (let k = 0; k < 10; k++) {
        const side = k % 2 ? 1 : -1;
        const t = (progress * 1.6 + k * 0.17) % 1;
        const spread = side * (0.21 + t * 0.36);
        const back = 0.08 + t * 1.9;
        const size = 0.018 + 0.076 * intensity * (1 - t);
        box(
          spread,
          0.24 + (k % 4) * 0.125,
          -back,
          size * 0.48,
          size * 0.48,
          0.12 + intensity * 0.72,
          k % 3 ? trail : "#fffcdb"
        );
        box(spread, 0.08 + t * 0.26, -back, size, size, size, "#ebce97", t, t);
      }
    } else if (moving && !this.terrain.water[cellAt(x, z)]) {
      const elapsed = (steps - this.lastSteps) / Math.PI;
      const side = Math.floor(steps / Math.PI) % 2 ? 1 : -1;
      for (let j = 0; j < 3; j++) {
        const size = (0.03 + j * 0.015) * (1 - elapsed);
        box(
          side * (0.11 + j * 0.05),
          0.04 + 0.1 * Math.sin(elapsed * Math.PI),
          -0.06 - elapsed * (0.4 + j * 0.08),
          size,
          size,
          size,
          "#dbc184"
        );
      }
    } else this.lastSteps = steps;
    const aura = encounters.ward || encounters.grace;
    for (let k = 0; k < 12; k++) {
      const a = time + (k * Math.PI) / 6;
      box(
        Math.cos(a) * 0.467,
        aura ? 0.32 + 0.21 * Math.sin(a * 3) : 0.03,
        Math.sin(a) * 0.467,
        0.095,
        aura ? 0.137 : 0.035,
        0.095,
        aura ? "#ffbe3e" : "#ffedab"
      );
    }
    for (const monster of encounters.monsters) {
      if (Math.abs(monster.x - x) > 28 || Math.abs(monster.z - z) > 28) continue;
      const y = levels[cellAt(monster.x, monster.z)];
      const toward = Math.atan2(x - monster.x, z - monster.z);
      let gait = this.gaits.get(monster);
      if (!gait) {
        if (!monster.hp) continue;
        gait = { x: monster.x, z: monster.z, step: 0, angle: toward, moving: 0, hp: monster.hp, damage: 0, impact: 0 };
        this.gaits.set(monster, gait);
      }
      if (gait.hp !== monster.hp) {
        gait.damage = gait.hp - monster.hp;
        gait.impact = time;
        gait.hp = monster.hp;
      }
      if (!monster.hp) {
        const elapsed = (time - gait.impact) / 0.52;
        if (elapsed < 1)
          for (let j = 0; j < 19; j++) {
            const r = 0.08 + elapsed * (0.2 + (j % 5) * 0.094),
              a = j * 2.4;
            const size = (1 - elapsed) * 0.185;
            actors.box(
              monster.x + Math.sin(a) * r,
              y + 0.17 + (j % 7) * 0.095 + Math.sin(elapsed * Math.PI) * 0.5,
              monster.z + Math.cos(a) * r,
              size,
              size,
              size,
              j % 2 ? "#ffdc91" : POWER_INFO[monster.powers[0]].color,
              a
            );
          }
        continue;
      }
      const dx = monster.x - gait.x,
        dz = monster.z - gait.z;
      const moved = Math.hypot(dx, dz);
      gait.step += stride(moved / 1.3);
      gait.moving += (Number(moved > 0.0001) - gait.moving) * (1 - Math.exp(-16 * dt));
      gait.angle = face(
        gait.angle,
        monster.mode === "patrol" ? (moved > 0 ? Math.atan2(dx, dz) : gait.angle) : toward,
        dt * 0.45
      );
      gait.x = monster.x;
      gait.z = monster.z;
      const scale = monster.guardian ? BEAST_SCALE * WARDEN_SCALE : BEAST_SCALE;
      const body = actors.at(monster.x, y, monster.z, gait.angle, scale);
      creature(body, monster, time, gait);
      if (monster.guardian) wardenCrown(body, monster.guardian, time, crownHeight(monster));
      if (monster.swing) {
        const progress = 1 - monster.swing / SWING_SECONDS;
        const reach = Math.min(4.5, Math.hypot(x - monster.x, z - monster.z));
        for (let j = 0; j < 14; j++) {
          const a = toward + (progress - j * 0.018 - 0.42) * 1.7;
          const r = reach * (0.4 + 0.6 * Math.sin(progress * Math.PI));
          const size = (1 - j / 15) * 0.13;
          actors.box(
            monster.x + Math.sin(a) * r,
            y + 0.33,
            monster.z + Math.cos(a) * r,
            size,
            0.05,
            size,
            j < 4 ? "#fff7af" : "#ff5532"
          );
        }
      }
      if (monster.windup || monster.ward) {
        for (let j = 0; j < 12; j++) {
          const theta = time * 4 + (j * Math.PI) / 6;
          actors.box(
            monster.x + scale * 0.9 * Math.sin(theta),
            y + 0.08,
            monster.z + scale * 0.9 * Math.cos(theta),
            0.16,
            0.14,
            0.16,
            monster.windup ? "#ff4d22" : "#ffce52",
            theta
          );
        }
      }
    }
    if (familiar && inside(familiar.x, familiar.z)) {
      const spirit = actors.at(
        familiar.x,
        levels[cellAt(familiar.x, familiar.z)] + 0.62 + 0.09 * Math.sin(time * 5),
        familiar.z,
        this.bearing,
        0.68
      );
      spirit(0, 0, 0, 0.352, 0.32, 0.31, "#af69ff");
      for (const s of [-1, 1]) {
        spirit(0.088 * s, 0, 0.151, 0.055, 0.1, 0.044, "#ffffff");
        spirit(0.187 * s, 0.172, 0, 0.08, 0.16, 0.11, "#e8ccff");
        spirit(
          0.28 * s,
          0.015 + 0.064 * Math.sin(time * 14),
          0,
          0.245,
          0.04,
          0.155,
          "#f6dcff",
          0,
          s * 0.74 * Math.sin(time * 14)
        );
      }
    }
    if (burst) fusionEffects(actors.at(0, 0, 0), burst, levels);
    else attackEffects(actors.at(0, 0, 0), encounters, levels);
    actors.upload();
  }

  private hiddenFromCamera(x: number, z: number) {
    const camera = this.camera.position;
    const dx = camera.x - x,
      dz = camera.z - z;
    const start = cellAt(x, z),
      head = this.levels[start] + 0.72;
    const steps = Math.ceil(Math.hypot(dx, dz) * 3);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const cx = x + t * dx,
        cz = z + t * dz;
      if (!inside(cx, cz)) break;
      const i = cellAt(cx, cz);
      if (i === start) continue;
      const roof = this.roofs.get(i) ?? this.levels[i];
      if (roof > head + (camera.y - head) * t) return true;
    }
    return false;
  }

  private overlay(frame: SceneFrame, ctx: CanvasRenderingContext2D) {
    const { width, height, encounters, simulation, goal, quest, x, z, time, trackedShrine } = frame;
    const project = (cx: number, cz: number, lift: number, pinTop = false) => {
      point.set(cx, this.levels[cellAt(cx, cz)] + lift, cz).project(this.camera);
      if (point.z < 0 || point.z > 1 || Math.abs(point.x) > 1 || point.y < -1 || (!pinTop && point.y > 1)) return;
      return [((point.x + 1) * width) / 2, Math.max(pinTop ? 24 : 0, ((1 - point.y) * height) / 2)];
    };
    ctx.textAlign = "center";
    ctx.font = "600 12px 'Segoe UI',sans-serif";
    const label = (name: string, px: number, py: number, color: string) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#15201fdf";
      ctx.strokeText(name, px, py);
      ctx.fillStyle = color;
      ctx.fillText(name, px, py);
    };
    if (simulation.realm) {
      for (const site of [simulation.realm.castle, simulation.realm.vault]) {
        const cx = (site.tile % COLUMNS) + 0.5,
          cz = Math.floor(site.tile / COLUMNS) + 0.5;
        if (this.cutaways.has(site.tile) || Math.hypot(cx - x, cz - z) > 25) continue;
        const loc = project(cx, cz, site.site === "castle" ? 5.87 : 2.44) ?? project(cx, cz, 1.35);
        if (loc)
          label(
            quest ? (site.site === "castle" ? "Apothecary" : "Healer") : site.name,
            loc[0],
            loc[1] - 8,
            site.site === "castle" ? "#ffe298" : "#91ffff"
          );
      }
    }
    for (const shrine of encounters.shrines) {
      if (this.cutaways.has(shrine.tile)) continue;
      const cx = (shrine.tile % COLUMNS) + 0.5,
        cz = Math.floor(shrine.tile / COLUMNS) + 0.5;
      const tracked = shrine.tile === trackedShrine?.tile;
      if (Math.hypot(cx - x, cz - z) > (tracked ? 28 : 12) || (!tracked && this.hiddenFromCamera(cx, cz))) continue;
      const loc = (tracked ? project(cx, cz, 4.85) : undefined) ?? project(cx, cz, 2.26);
      if (loc) label(shrine.name, loc[0], loc[1] - 6, POWER_INFO[shrine.power].color);
    }
    if (
      goal &&
      goal.tile !== trackedShrine?.tile &&
      goal.tile !== simulation.realm?.castle.tile &&
      goal.tile !== simulation.realm?.vault.tile
    ) {
      const loc = project((goal.tile % COLUMNS) + 0.5, Math.floor(goal.tile / COLUMNS) + 0.5, 1.94);
      if (loc) label(goal.name, loc[0], loc[1], "#ffdb79");
    }
    const player = project(x, z, 1.11 * TRAVELLER_SCALE);
    if (player) {
      const [px, py] = player;
      ctx.fillStyle = "#ffd967";
      ctx.strokeStyle = "#593821";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - 5, py - 8);
      ctx.lineTo(px, py - 2);
      ctx.lineTo(px + 5, py - 8);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    const center = project(x, z, 0.55 * TRAVELLER_SCALE);
    const target = encounters.target(frame, i => simulation.blocked(i));
    for (const m of encounters.monsters) {
      if (Math.abs(x - m.x) > 17 || Math.abs(z - m.z) > 17) continue;
      const barHeight = m.guardian
        ? (crownHeight(m) + 0.59) * BEAST_SCALE * WARDEN_SCALE
        : (m.body === "mist" ? 2.16 : 1.935) * BEAST_SCALE;
      const gait = this.gaits.get(m);
      if (gait?.damage && gait.damage > 0 && time - gait.impact < 0.63) {
        const elapsed = (time - gait.impact) / 0.63;
        const hit = project(m.x, m.z, barHeight + 0.35 + elapsed * 0.56);
        if (hit) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (1 - elapsed) * 4);
          ctx.font = "bold 16px system-ui";
          label(`−${gait.damage}`, hit[0], hit[1], "#fff2a8");
          ctx.restore();
        }
      }
      if (!m.hp) continue;
      if (center && m.windup) warnOfStrike(ctx, center[0], center[1], m.x - x, m.z - z, this.bearing, m.windup);
      const loc = project(m.x, m.z, barHeight, !!m.guardian);
      if (!loc || (!m.windup && this.hiddenFromCamera(m.x, m.z))) continue;
      const [px, py] = loc;
      const focused = target === m;
      const w = m.guardian ? (focused ? 94 : 72) : focused ? 66 : 39;
      ctx.fillStyle = "#211a23";
      ctx.fillRect(px - w / 2 - 2, py - 2, w + 4, 7);
      ctx.fillStyle = m.hit ? "#ffef97" : "#ff7060";
      ctx.fillRect(px - w / 2, py, (w * m.hp) / m.maxHp, 3);
      label(m.windup ? "Dodge!" : m.name, px, py - 7, m.windup ? "#ff8c6b" : POWER_INFO[m.powers[0]].color);
    }
    const weather = simulation.weatherAt(cellAt(x, z));
    if (weather.rain) {
      const snow = weather.temperature < 0;
      ctx.strokeStyle = snow ? "#faffffd9" : "#c5eaff80";
      ctx.lineWidth = snow ? 2 : 1;
      ctx.beginPath();
      for (let j = 0; j < Math.min(680, 100 + weather.rain * 25000); j++) {
        const px = (variation(j, 0, 73) * width + time * 56) % width;
        const py = (variation(0, j, 17) * height + time * (snow ? 53 : 358)) % height;
        ctx.moveTo(px, py);
        ctx.lineTo(px + 2, py + (snow ? 2 : 12));
      }
      ctx.stroke();
    }
  }

  draw(frame: SceneFrame, ctx: CanvasRenderingContext2D) {
    const { width, height, simulation, x, z, dt } = frame;
    const { camera, renderer, sun, fog, sky } = this;
    if (renderer.getContext().isContextLost()) throw Error("3D graphics context lost.");
    if (
      this.canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
      this.canvas.height !== Math.floor(height * renderer.getPixelRatio()) ||
      camera.aspect !== width / height
    ) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    if (Math.abs(x - this.lastX) > 6 || Math.abs(z - this.lastZ) > 6 || this.lastHour !== simulation.state.hour)
      this.rebuild(frame);
    const lerp = 1 - Math.exp(-12 * dt);
    this.bearing += (this.direction * turn - this.bearing) * lerp;
    this.distance += (this.targetDistance - this.distance) * lerp;
    const level = this.levels[cellAt(x, z)];
    this.altitude =
      this.altitude === undefined || Math.abs(level - this.altitude) > 2
        ? level
        : this.altitude + (level - this.altitude) * lerp;
    const y = this.altitude;
    const rig = cameraRig(this.distance);
    camera.position.set(
      x + Math.sin(this.bearing) * this.distance,
      y + rig.elevation,
      z + Math.cos(this.bearing) * this.distance
    );
    camera.lookAt(x, y + rig.focus, z);
    const day = (1 - Math.cos(((simulation.state.hour % 24) * Math.PI) / 12)) / 2;
    const storm = simulation.weatherAt(cellAt(x, z)).rain > 0.01;
    const light = storm ? day * 0.54 : day;
    fog.color.set("#7585a1").lerp(tone.set("#f6e8be"), light);
    fog.near = this.distance + 1;
    fog.far = Math.min(41, this.distance + 25);
    sun.intensity = 1.44 + light * 1.19;
    sky.intensity = 1.78 + light * 0.31;
    sky.color.set("#becffc").lerp(tone.set("#fff4db"), light);
    sun.color.set("#ffcfac").lerp(tone.set("#fff0cc"), light);
    sun.position.set(x - 13, y + 19, z + 7);
    sun.target.position.set(x, y, z);
    this.paintSky(simulation.state.hour, width / height, storm);
    this.landscape(frame);
    this.characters(frame);
    renderer.render(this.scene, camera);
    this.overlay(frame, ctx);
  }
}
