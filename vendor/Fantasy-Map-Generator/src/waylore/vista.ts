import {
  ACESFilmicToneMapping,
  BoxGeometry,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  EquirectangularReflectionMapping,
  Fog,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SphereGeometry,
  type Texture,
  Vector3,
  WebGLRenderer
} from "three";
import { Architecture } from "./architecture";
import { loadVistaAssets, type VistaAssets } from "./art";
import { Beasts, crests } from "./beasts";
import { regions, regionWeight, sea } from "./blueprint";
import { attackEffects, strikeRing, warnings, warnOfStrike, waveStyle } from "./effects";
import {
  DODGE_SECONDS,
  type Encounters,
  HURT_SECONDS,
  type Monster,
  POWER_INFO,
  SWING_SECONDS,
  strikeReach,
  windupSeconds
} from "./encounters";
import type { Block, TravellerAction } from "./figures";
import type { Frontier, Place } from "./frontier";
import { fusionEffects } from "./fusion-art";
import { GroundRings } from "./ground-rings";
import { Inhabitants } from "./inhabitants";
import type { RoadStop } from "./journey";
import { Knight } from "./knight";
import { Landscape, Materials } from "./landscape";
import { drawScene, Lighting } from "./lighting";
import { drawWaypoint } from "./overlays";
import { Particles } from "./particles";
import {
  AdaptiveDetail,
  type Detail,
  defaultDetail,
  type EdgeSmoothing,
  type GraphicsSetting,
  renderRatio
} from "./patterns";
import { fieldOfView, type PhotoMode } from "./photo";
import type { Shrine } from "./sanctuaries";
import {
  BEAST_SCALE,
  CameraLead,
  cameraRig,
  clearSlope,
  FOLLOW_DISTANCE,
  face,
  METRE,
  stride,
  TRAVELLER_SCALE
} from "./scale";
import { frontage } from "./scenery";
import { shrineModel, WARDEN_SCALE, wardenCrown } from "./shrine-art";
import { shrineState } from "./shrine-hunt";
import type { WorldSimulation } from "./simulation";
import { Skyline } from "./skyline";
import { COLUMNS, cellAt, inside, type Terrain, variation } from "./terrain";
import { distance, type QuestSite, REACH, type Site } from "./trail-book";
import { Woodland } from "./wildlife";

const turn = Math.PI / 2;
const recoil = { slash: 0.0035, bolt: 0.001, slam: 0.005, fusion: 0.004, dodge: 0, hurt: -0.003 };
const matrix = new Matrix4();
const tone = new Color();
const point = new Vector3();

const east = new Vector3(),
  north = new Vector3();

// Snap in the shadow camera's own basis. A slow walk then moves the
// filtered shadow pattern by whole texels instead of shimmering on edges.
function aimSun(sun: DirectionalLight, px: number, y: number, pz: number, cycle: number, storm: boolean) {
  const rise = Math.sin(cycle),
    high = Math.max(0, -Math.cos(cycle));
  const low = rise * rise;
  const axis = sun.position.set(-16 * rise - 6 * (1 - low), 6.9 + high * 18 + (1 - low) * 5, 8 - 18 * low).normalize();
  east.set(axis.z, 0, -axis.x).normalize();
  north.crossVectors(axis, east);
  const target = sun.target.position.set(px, y, pz);
  const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
  for (const basis of [east, north]) {
    const p = target.dot(basis);
    target.addScaledVector(basis, Math.round(p / texel) * texel - p);
  }
  axis.multiplyScalar(29).add(target);
  sun.shadow.radius = storm ? 3.8 : 1.57 + low * 1.17;
}

function crownHeight(monster: Monster) {
  return crests[monster.species ?? "hound"] + 0.065;
}

class Details {
  originX = 0;
  originZ = 0;
  private used = 0;
  readonly mesh: InstancedMesh<SphereGeometry | BoxGeometry, MeshLambertMaterial>;
  constructor(
    scene: Scene,
    limit: number,
    cast: boolean,
    geometry: SphereGeometry | BoxGeometry = new SphereGeometry(0.5, 8, 6)
  ) {
    this.mesh = new InstancedMesh(geometry, new MeshLambertMaterial(), limit);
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
    x -= this.originX;
    z -= this.originZ;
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
  smoothing: EdgeSmoothing;
  roaming: boolean;
  tidecloak: boolean;
  waypoint?: Site;
  camp?: QuestSite;
  trail?: readonly Place[];
  reduced: boolean;
  dx: number;
  dz: number;
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  steps: number;
  time: number;
  dt: number;
  elapsed: number;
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
  private readonly camera = new PerspectiveCamera(56, 1, 0.019, 300);
  private readonly lead = new CameraLead();
  private readonly sky = new HemisphereLight("#ffeed9", "#b4c3e6", 2);
  private readonly sun = new DirectionalLight("#ffe0a5", 2);
  private readonly fog = new Fog("#dcdfcd", 15, 38);
  private readonly clock = { value: 0 };
  private readonly torches = [-1, 1].map(() => new PointLight("#ff922f", 0, 2.65, 1.55));
  private readonly terrain: Terrain;
  private readonly maps: Materials;
  private detail: Detail = "high";
  private readonly regionalTint = new Color();
  private adaptive?: AdaptiveDetail;
  private readonly land: Landscape;
  private readonly knight = new Knight(this.scene);
  private readonly beasts: Beasts;
  private readonly inhabitants = new Inhabitants(this.scene);
  private readonly buildings: Architecture;
  private readonly skyline: Skyline;
  private readonly lighting?: Lighting;
  private readonly particles: Particles;
  private readonly woodland: Woodland;
  private readonly actors = new Details(this.scene, 9000, true);
  private readonly questProps = new Details(this.scene, 112, true, new BoxGeometry());
  private readonly rings = new GroundRings(this.scene);
  private readonly faded = new Details(this.scene, 3600, false);
  private env?: Texture;
  private disposed = false;
  private readonly levels: Float32Array;

  private readonly roofs = new Map<number, number>();
  private readonly cutaways = new Set<number>();
  private altitude?: number;
  private lift = 0;
  private get bearing() {
    return this.photo.current.bearing;
  }
  get cameraBearing() {
    return this.bearing / turn;
  }
  private walk = 0;
  private facing = Math.PI;
  private lastSteps = 0;
  private readonly gaits = new WeakMap<
    Monster,
    { x: number; z: number; step: number; angle: number; moving: number; hp: number; damage: number; impact: number }
  >();
  private get distance() {
    return this.photo.current.distance;
  }
  private targetDistance = FOLLOW_DISTANCE;
  direction = 0;
  private targetPitch = 0;
  look(dx: number, dy: number) {
    this.direction -= dx * 3.2;
    this.targetPitch = Math.max(-0.32, Math.min(1.05, this.targetPitch + dy * 1.82));
  }
  resetView(pitch = 0, bearing = 0) {
    this.lead.reset();
    this.targetPitch = this.photo.live.pitch = pitch;
    this.direction = bearing / turn + 4 * Math.round((this.direction - bearing / turn) / 4);
    this.photo.live.bearing = this.direction * turn;
    this.targetDistance = this.photo.live.distance = FOLLOW_DISTANCE;
    this.altitude = undefined;
    this.lift = 0;
  }

  get supportsSmoothing() {
    return !!this.lighting;
  }

  setDetail(value: GraphicsSetting) {
    if (value === "auto") {
      this.adaptive = new AdaptiveDetail();
      this.applyDetail(this.adaptive.current.detail);
    } else {
      this.adaptive = undefined;
      this.applyDetail(value);
    }
  }

  private applyDetail(value: Detail) {
    this.detail = value;
    this.canvas.dataset.quality = value;
    const size = value === "high" ? 2048 : value === "balanced" ? 1536 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.normalBias = 14 / size;
  }
  constructor(
    private readonly field: Frontier,
    private readonly photo: PhotoMode,
    assets?: VistaAssets
  ) {
    const terrain = field.terrain;
    this.terrain = terrain;
    if (terrain.blueprint) {
      this.targetDistance = this.photo.live.distance = 4.65;
      this.targetPitch = this.photo.live.pitch = 0.08;
    }
    this.maps = new Materials(terrain.seed);
    this.beasts = new Beasts(this.scene, field);
    this.camera.layers.enable(1);
    this.canvas.className = "vista";
    this.canvas.setAttribute("aria-hidden", "true");
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance"
    });
    this.setDetail(defaultDetail());
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    if (this.renderer.extensions.has("EXT_color_buffer_float"))
      this.lighting = new Lighting(this.maps.noise, this.sun, this.torches, this.renderer);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 62 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00011;
    this.sun.shadow.radius = 1.85;
    this.scene.add(this.sun, this.sun.target, this.sky, ...this.torches);
    this.scene.fog = this.fog;
    this.scene.background = this.fog.color;
    assets ??= loadVistaAssets();
    this.skyline = new Skyline(this.scene, terrain.seed, this.maps.noise, this.clock, assets.mountains);
    this.land = new Landscape(this.scene, field, this.maps, this.clock, this.fog.color);
    this.particles = new Particles(this.scene, terrain.seed, this.maps.noise, this.clock);
    this.woodland = new Woodland(this.scene, field, this.maps, this.clock);
    this.buildings = new Architecture(this.scene, field, this.maps, this.clock, assets);
    void assets.environment.then(env => {
      if (!env) return;
      if (this.disposed) return env.dispose();
      env.mapping = EquirectangularReflectionMapping;
      this.env = env;
      this.scene.environment = env;
      this.scene.environmentRotation.y = 1.3;
    });
    Object.assign(this.faded.mesh.material, { transparent: true, opacity: 0.055, depthWrite: false });
    this.levels = terrain.ground.map((h, i) =>
      terrain.water[i] === 1
        ? 0
        : Math.max(0.055, (h - 20) * 0.235) - (terrain.water[i] === 2 && !terrain.roads[i] ? 0.12 : 0)
    );
  }

  dispose() {
    this.disposed = true;
    this.lighting?.dispose();
    this.skyline.dispose();
    this.land.dispose();
    this.buildings.dispose();
    this.particles.dispose();
    this.woodland.dispose();
    this.knight.dispose();
    this.inhabitants.dispose();
    this.beasts.dispose();
    this.env?.dispose();
    this.maps.dispose();
    this.actors.dispose();
    this.questProps.dispose();
    this.rings.dispose();
    this.faded.dispose();

    this.sun.shadow.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  rotate(side: number) {
    this.direction = Math.round(this.direction) + side;
    this.targetPitch = 0;
  }
  zoom(step: number) {
    this.targetDistance = Math.min(23, Math.max(0.98, this.targetDistance * 1.21 ** -step));
  }

  private resident(i: number, frame: SceneFrame) {
    const time = frame.time;
    const { buildings, seed, residents, roads } = this.terrain;
    const x = (i % COLUMNS) + 0.5,
      z = Math.floor(i / COLUMNS) + 0.5;
    const n = variation(i, 8, seed);
    const y = this.levels[i];
    if (
      residents[i] &&
      ![frame.simulation.realm?.castle, frame.simulation.realm?.vault].some(
        site => site && Math.hypot((site.tile % COLUMNS) + 0.5 - x, Math.floor(site.tile / COLUMNS) + 0.5 - z) < 2.3
      )
    ) {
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
      this.inhabitants.villager(
        px,
        this.field.height(px, pz),
        pz,
        angle,
        TRAVELLER_SCALE * (0.87 + 0.13 * n),
        coat,
        trim,
        stride(offset),
        moving
      );
    }
  }

  private questCamp(site: QuestSite, y: number) {
    const { x, z, fate } = site;
    const ground = (dx: number, dz: number) => Math.max(0, this.field.height(x + dx, z + dz));
    const boxes = this.questProps.at(x, y, z);
    const post = (dx: number, dz: number, top: number, width: number) => {
      const bottom = ground(dx, dz) - 0.09;
      boxes(dx, (top + bottom) / 2 - y, dz, width, top - bottom, width, "#67412a");
    };

    // Rest a level timber floor on four legs, including when the camp overhangs a bank.
    const deck =
      0.065 +
      Math.max(ground(0.23, -0.57), ground(0.85, -0.57), ground(0.23, 0.29), ground(0.85, 0.29), ground(0.54, -0.14));
    const tent = this.questProps.at(x + 0.54, deck, z - 0.14);
    const cloth = site.watch ? "#a14230" : "#2b7767";
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        post(0.54 + side * 0.31, -0.14 + end * 0.43, deck, 0.062);
        tent(side * 0.164, 0.28, end * 0.45, 0.042, 0.66, 0.038, "#d6ab64", 0, side * 0.55);
      }
      tent(0, -0.058, side * 0.43, 0.73, 0.072, 0.056, "#704226");
      tent(side * 0.164, 0.28, 0, 0.03, 0.66, 0.91, cloth, 0, side * 0.55);
      tent(side * 0.29, 0.074, 0, 0.032, 0.045, 0.912, "#e9bb72", 0, side * 0.55);
    }
    for (let i = -3; i <= 3; i++) tent(i * 0.107, -0.024, 0, 0.104, 0.046, 1.04, i % 2 ? "#985e32" : "#b17946");
    tent(0, 0.562, 0, 0.038, 0.038, 1.08, "#684636");
    tent(0, 0.285, -0.42, 0.024, 0.57, 0.024, "#684636");
    tent(0, 0.029, 0.038, 0.37, 0.056, 0.73, "#d4aa6b");
    tent(0, 0.088, -0.26, 0.32, 0.068, 0.13, "#752f28");
    tent(0, 0.496, 0.5, 0.014, 0.104, 0.014, "#523723");
    tent(0, 0.416, 0.5, 0.064, 0.087, 0.064, "#ffcc65");
    for (const dy of [-0.045, 0.045]) tent(0, 0.416 + dy, 0.5, 0.08, 0.016, 0.08, "#433325");

    if (fate !== "bell") return;
    const brow = Math.max(ground(-0.74, 0), ground(-0.4, 0)) + 0.68;
    for (const dx of [-0.74, -0.4]) post(dx, 0, brow + 0.022, 0.05);
    const beam = this.questProps.at(x - 0.57, brow, z);
    const bell = this.actors.at(x - 0.57, brow, z);
    beam(0, 0, 0, 0.47, 0.057, 0.082, "#af7140");
    beam(0, -0.076, 0, 0.042, 0.126, 0.045, "#553720");
    bell(0, -0.188, 0, 0.181, 0.221, 0.181, "#e5a133");
    bell(0, -0.24, 0, 0.207, 0.099, 0.207, "#bc7820");
    bell(0, -0.263, 0, 0.255, 0.057, 0.255, "#ffde82");
    bell(0, -0.303, 0, 0.068, 0.07, 0.068, "#704219");
  }

  private questSite(site: QuestSite, frame: SceneFrame) {
    const { x, z, prop } = site;
    const range = distance(frame, site);
    if (range > 24 || range < 0.27) return;
    const base = this.field.height(x, z);
    const y = Math.max(0, base);
    const box = this.questProps.at(x, y, z);
    if (base < 0) {
      for (let i = -2; i <= 2; i++) box(i * 0.13, 0, 0, 0.2, 0.125, 0.91, "#9b6b42");
    }
    if (prop === "witness") {
      this.inhabitants.villager(
        x - this.land.originX,
        y,
        z - this.land.originZ,
        Math.atan2(frame.x - x, frame.z - z),
        TRAVELLER_SCALE,
        "#2a6965",
        "#eabd6a",
        0,
        0
      );
    } else if (prop === "chest") {
      box(0, 0.063, 0, 0.4, 0.14, 0.275, "#69351e");
      box(0, 0.157, 0, 0.419, 0.065, 0.3, "#aa6736");
      for (const side of [-1, 1]) box(side * 0.107, 0.1, 0, 0.031, 0.203, 0.31, "#ecc274");
      box(0, 0.13, 0.15, 0.072, 0.075, 0.031, "#ffe394");
      box(0, 0.135, 0.168, 0.017, 0.03, 0.008, "#362421");
    } else {
      for (let i = 0; i < 3; i++)
        this.actors.at(x, y, z)(
          0,
          0.053 + i * 0.084,
          0,
          0.45 - 0.065 * i,
          0.15,
          0.42 - 0.05 * i,
          ["#555955", "#81755e", "#bba584"][i]
        );
      if (prop === "beacon" || prop === "camp") {
        const ward = site.fate === "ward";
        const flame = frame.reduced ? 0 : 0.035 * Math.sin(frame.time * 11);
        const fire = this.actors.at(x, y, z);
        for (const side of [-1, 1]) {
          box(0, 0.275, 0, 0.29, 0.046, 0.038, "#6b3827", 0, side * 0.36);
          fire(side * 0.048, 0.335, 0, 0.11, 0.21 + side * flame, 0.115, ward ? "#1d82ff" : "#ff7528", 0, side * 0.29);
        }
        fire(0, 0.392, 0, 0.121, (ward ? 0.42 : 0.275) + flame, 0.14, ward ? "#28d8ff" : "#ff922c");
        fire(0, 0.341, 0.025, 0.145, 0.151 - flame, 0.149, ward ? "#c4ffff" : "#ffe388");
        if (ward) {
          for (let i = 0; i < 9; i++) {
            const cycle = (i / 9 + (frame.reduced ? 0 : frame.time * 0.51)) % 1;
            const theta = i * 2.4 + cycle * 2.8;
            const r = 0.105 + 0.06 * cycle;
            const size = 0.022 * (1 - cycle) + 0.009;
            fire(r * Math.cos(theta), 0.36 + 0.46 * cycle, r * Math.sin(theta), size, size * 1.7, size, "#abffff");
          }
        }
      } else {
        box(0, 0.36, 0, 0.22, 0.36, 0.19, "#cec3a3");
        box(0, 0.36, 0, 0.23, 0.05, 0.24, "#805634");
      }
      if (prop === "camp") this.questCamp(site, y);
    }
    const rise = site.watch ? 0.36 : 0;
    box(-0.226, 0.32 + rise / 2, -0.119, 0.023, 0.91 + rise, 0.023, "#75472a");
    box(-0.226, 0.771 + rise, -0.119, 0.044, 0.044, 0.044, "#ffd473", 0, Math.PI / 4);
    for (let i = 0; i < 8; i++) {
      const flutter = frame.reduced ? 0 : i * 0.003 * Math.sin(frame.time * 2.5 - i * 0.65);
      const height = 0.172 - Math.max(0, i - 4) * 0.036;
      box(
        -0.208 + i * 0.033,
        0.66 + rise,
        -0.119 + flutter,
        0.037,
        height,
        0.016,
        i === 0 || i > 5 ? "#984129" : "#efb246"
      );
    }
    box(-0.111, 0.66 + rise, -0.119, 0.054, 0.054, 0.041, "#793d22", 0, Math.PI / 4);
  }

  private landscape(frame: SceneFrame) {
    const { x, z, simulation: world, route, time, encounters, trackedShrine } = frame;
    const { actors, levels } = this;
    const sx = Math.sin(this.bearing),
      sz = Math.cos(this.bearing);
    const obstructs = (dx: number, dz: number, width: number, height: number) => {
      const ahead = dx * sx + dz * sz;
      return (
        ahead > 0.17 && ahead < Math.min(this.distance + 1.4, height * 2.07) && Math.abs(dx * sz - dz * sx) < width
      );
    };
    this.roofs.clear();
    this.cutaways.clear();
    const castle = this.buildings.update(
      x,
      z,
      this.bearing,
      this.distance,
      this.land,
      world,
      this.roofs,
      this.cutaways
    );
    for (const [j, lamp] of this.torches.entries()) {
      lamp.intensity = 0;
      if (!castle) continue;
      const dx = j ? 0.7 : -0.7;
      lamp.position.set(castle.x + dx, castle.y + 1.2, castle.z + 0.64);
      lamp.intensity = 2.4 + 0.19 * Math.sin(time * 10 + j * 3) + 0.14 * Math.sin(time * 17);
    }
    if (frame.roaming) {
      if (frame.waypoint?.kind === "quest") this.questSite(frame.waypoint, frame);
      if (frame.camp && frame.camp !== frame.waypoint) this.questSite(frame.camp, frame);
      if (frame.trail && frame.waypoint && !encounters.threat && distance(frame, frame.waypoint) > REACH) {
        for (const step of frame.trail) {
          const d = distance(frame, step);
          if (d > 16) break;
          if (d < 0.75) continue;
          const y = Math.max(0, this.field.at(step.x, step.z).height) + 0.058;
          actors.box(step.x, y, step.z, 0.112, 0.045, 0.112, "#ffcf65", Math.PI / 4);
        }
      }
      const town = this.field.signpost(x, z);
      // Keep the central lane free. Each villager walks one edge of the
      // crossroads, pausing to turn around before reaching the outer lots.
      if (town && Math.hypot(town.x - x, town.z - z) < 22) {
        for (let j = 0; j < 5; j++) {
          const across = j % 2,
            side = j < 2 ? -1 : 1;
          const t = time * (0.082 + 0.008 * j) + j * 4.83 + (town.x % 8);
          const offset = 4.34 * Math.sin(t) + 0.45;
          const u = town.x + (across ? offset : side * 0.474);
          const v = town.z + (across ? side * 0.528 : offset);
          if (Math.hypot(u - x, v - z) < 0.46 || obstructs(u - x, v - z, 0.36, 1)) continue;
          const direction = (across ? turn : 0) + Math.PI * 0.5 * (1 - Math.tanh(9 * Math.cos(t)));
          this.inhabitants.villager(
            u - this.land.originX,
            this.field.height(u, v),
            v - this.land.originZ,
            direction,
            TRAVELLER_SCALE * (0.87 + j * 0.022),
            ["#62402b", "#365274", "#486c66", "#6c4250", "#73432c"][j],
            "#dab878",
            stride(offset),
            Math.abs(Math.cos(t))
          );
        }
      }
      this.faded.upload();
      return;
    }
    for (let j = -12; j <= 12; j++)
      for (let i = -12; i <= 12; i++) {
        if (!inside(x + i, z + j)) continue;
        const tile = cellAt(x + i, z + j);
        if (this.terrain.residents[tile] && !obstructs(i, j, 1.2, 3)) this.resident(tile, frame);
      }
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
    const { actors } = this;
    const ground = (x: number, z: number) => Math.max(0, this.field.height(x, z));
    const playerY = Math.max(0, this.field.height(x, z));
    const { familiar, cast, wave, burst, powers, hurtTime, dodgeTime, dodgeHeading } = encounters;
    this.rings.begin(this.land.originX, this.land.originZ);
    if (wave) {
      const { rim, color, alpha } = waveStyle(wave);
      this.rings.add(ground, wave.x, wave.z, rim, 0.09 + rim * 0.085, color, alpha);
    }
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
    const aim = encounters.aim ?? heading;
    this.facing = dodging ? dodgeHeading : face(this.facing, aim, dt * (cast || burst ? 2 : 1));
    this.walk += (Number(moving) - this.walk) * (1 - Math.exp(-19 * dt));
    const box = actors.at(x, playerY, z, this.facing, TRAVELLER_SCALE);
    this.knight.visible = this.photo.knight;
    this.knight.setTidecloak(frame.tidecloak);
    this.knight.pose(
      x - this.land.originX,
      playerY,
      z - this.land.originZ,
      this.facing,
      time,
      steps,
      this.walk,
      action,
      progress,
      hurtTime / HURT_SECONDS,
      frame.roaming && playerY === 0
    );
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
    } else if (moving && !this.field.at(x, z).water) {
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
    if (aura)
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
      const y = Math.max(0, this.field.height(monster.x, monster.z));
      const toward = Math.atan2(x - monster.x, z - monster.z);
      const hp = encounters.displayHP(monster);
      let gait = this.gaits.get(monster);
      if (!gait) {
        if (!hp) continue;
        gait = { x: monster.x, z: monster.z, step: 0, angle: toward, moving: 0, hp, damage: 0, impact: 0 };
        this.gaits.set(monster, gait);
      }
      if (gait.hp !== hp) {
        gait.damage = gait.hp - hp;
        gait.impact = time;
        gait.hp = hp;
      }
      if (!hp) {
        const elapsed = (time - gait.impact) / 0.52;
        if (elapsed < 1)
          for (let j = 0; j < 19; j++) {
            const r = 0.15 + (1 - (1 - elapsed) ** 3) * (0.2 + (j % 5) * 0.094),
              a = j * 2.4;
            const size = (1 - elapsed) * (0.035 + (j % 3) * 0.016);
            actors.box(
              monster.x + Math.sin(a) * r,
              y + 0.17 + (j % 7) * 0.095 + Math.sin(elapsed * Math.PI) * 0.5,
              monster.z + Math.cos(a) * r,
              size * 0.7,
              size * 2.2,
              size * 0.65,
              j % 2 ? "#ffdc91" : POWER_INFO[monster.powers[0]].color,
              a,
              1.6,
              a + elapsed * 4.5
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
      this.beasts.draw(monster, y, scale, time, gait, this.land.originX, this.land.originZ);
      if (monster.guardian) wardenCrown(body, monster.guardian, time, crownHeight(monster));
      if (monster.swing) {
        const progress = 1 - monster.swing / SWING_SECONDS;
        const reach = Math.min(strikeReach(monster), Math.hypot(x - monster.x, z - monster.z));
        for (let j = 0; j < 14; j++) {
          const a = toward + (progress - j * 0.018 - 0.42) * 1.7;
          const r = reach * (0.4 + 0.6 * Math.sin(progress * Math.PI));
          const size = (1 - j / 15) * 0.08;
          const cx = monster.x + Math.sin(a) * r,
            cz = monster.z + Math.cos(a) * r;
          actors.box(
            cx,
            ground(cx, cz) + 0.23 + 0.11 * Math.sin(progress * Math.PI),
            cz,
            size + 0.05 * r,
            0.05,
            size,
            j < 4 ? "#fff7af" : "#ff5532",
            a
          );
        }
      }
      if (monster.windup || monster.ward) {
        const cue = monster.windup
          ? strikeRing(monster.windup / windupSeconds(monster), encounters.defense(monster))
          : { radius: 0.82, color: "#ffce52" };
        this.rings.add(ground, monster.x, monster.z, scale * cue.radius, 0.105, cue.color, monster.windup ? 1 : 0.65);
      }
    }
    if (familiar) {
      const spirit = actors.at(
        familiar.x,
        ground(familiar.x, familiar.z) + 0.46 + 0.09 * Math.sin(time * 5),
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
    if (burst) fusionEffects(actors.at(0, 0, 0), burst, ground);
    else attackEffects(actors.at(0, 0, 0), encounters, ground);
    this.rings.upload();
    actors.upload();
  }

  private hiddenFromCamera(x: number, z: number) {
    const camera = this.camera.position;
    const dx = camera.x + this.land.originX - x,
      dz = camera.z + this.land.originZ - z;
    const head = Math.max(0, this.field.height(x, z)) + 0.57;
    const steps = Math.ceil(Math.hypot(dx, dz) * 3);
    for (let k = 1; k < steps; k++) {
      const t = k / steps,
        cx = x + t * dx,
        cz = z + t * dz;
      const cell = this.field.at(cx, cz);
      const roof = inside(cx, cz)
        ? this.roofs.get(cellAt(cx, cz))
        : cell.fortress
          ? cell.height + 3
          : cell.dwelling !== undefined
            ? cell.height + 1.4
            : undefined;
      if ((roof ?? cell.height) > head + (camera.y - head) * t) return true;
    }
    return false;
  }

  private overlay(frame: SceneFrame, ctx: CanvasRenderingContext2D) {
    const { width, height, encounters, simulation, goal, quest, x, z, time, trackedShrine } = frame;
    const project = (cx: number, cz: number, lift: number, pinTop = false) => {
      point
        .set(cx - this.land.originX, Math.max(0, this.field.height(cx, cz)) + lift, cz - this.land.originZ)
        .project(this.camera);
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
    if (!frame.roaming) {
      if (simulation.realm) {
        for (const site of [simulation.realm.castle, simulation.realm.vault]) {
          const cx = (site.tile % COLUMNS) + 0.5,
            cz = Math.floor(site.tile / COLUMNS) + 0.5;
          const range = Math.hypot(cx - x, cz - z);
          // The touch HUD already names a site within interaction range.
          if (this.cutaways.has(site.tile) || range > 25 || (width < 600 && range < 1.8)) continue;
          const loc = project(cx, cz, site.site === "castle" ? 5.87 : 2.44) ?? project(cx, cz, 1.06);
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
    }
    const { waypoint } = frame;
    if (waypoint) {
      const range = distance(frame, waypoint);
      if (range > REACH && range < 42) {
        const { x, z, name, kind } = waypoint;
        const loc = project(x, z, kind === "arch" ? 2 : 0.9) ?? project(x, z, 0.4);
        if (loc) drawWaypoint(ctx, loc[0], loc[1], encounters.threat ? undefined : name);
      }
    }
    const center = encounters.threat && project(x, z, 0.95 * METRE);
    const crest = center && project(x, z, 2 * METRE);
    const halfHeight = center && crest ? Math.abs(center[1] - crest[1]) : 0;
    const target = encounters.target(frame, i => simulation.blocked(i));
    for (const m of encounters.monsters) {
      if (Math.abs(x - m.x) > 17 || Math.abs(z - m.z) > 17) continue;
      const barHeight = m.guardian
        ? (crownHeight(m) + 0.59) * BEAST_SCALE * WARDEN_SCALE
        : (crownHeight(m) + 0.14) * BEAST_SCALE;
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
      const hp = encounters.displayHP(m);
      if (!hp) continue;
      const defense = m.windup ? encounters.defense(m) : undefined;
      if (center && defense)
        warnOfStrike(ctx, center[0], center[1], m.x - x, m.z - z, this.bearing, m.windup, defense, halfHeight);
      const loc = project(m.x, m.z, barHeight, !!m.guardian);
      if (!loc || (!m.windup && this.hiddenFromCamera(m.x, m.z))) continue;
      const [px, py] = loc;
      const focused = target === m;
      const w = m.guardian ? (focused ? 94 : 72) : focused ? 66 : 39;
      ctx.fillStyle = "#211a23";
      ctx.fillRect(px - w / 2 - 2, py - 2, w + 4, 7);
      ctx.fillStyle = m.hit ? "#ffef97" : "#ff7060";
      ctx.fillRect(px - w / 2, py, (w * hp) / m.maxHp, 3);
      const warning = defense && warnings[defense];
      label(warning?.text ?? m.name, px, py - 7, warning?.color ?? POWER_INFO[m.powers[0]].color);
    }
  }

  draw(frame: SceneFrame, ctx: CanvasRenderingContext2D) {
    const { width, height, simulation, x, z, dt } = frame;
    const { camera, renderer, sun, fog, sky } = this;
    if (renderer.getContext().isContextLost()) throw Error("3D graphics context lost.");
    // Use actual frame intervals, independent of combat freezes or fixed-step catch-up.
    this.adaptive?.sample(frame.elapsed);
    const tier = this.adaptive?.current;
    if (tier && tier.detail !== this.detail) this.applyDetail(tier.detail);
    const ratio = renderRatio(this.detail, width, height, window.devicePixelRatio) * (tier?.scale ?? 1);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    const resized =
      this.canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
      this.canvas.height !== Math.floor(height * renderer.getPixelRatio()) ||
      camera.aspect !== width / height;
    if (resized) renderer.setSize(width, height, false);
    this.land.update(x, z, simulation, this.detail);
    const px = x - this.land.originX,
      pz = z - this.land.originZ;
    const lerp = 1 - Math.exp(-12 * dt);
    const turnEase = frame.reduced ? 1 : lerp;
    const composing = this.photo.active;
    if (!composing) {
      const { live } = this.photo;
      live.bearing += (this.direction * turn - live.bearing) * turnEase;
      live.distance += (this.targetDistance - live.distance) * turnEase;
      live.pitch += (this.targetPitch - live.pitch) * turnEase;
      this.lead.update(dt, this.bearing, frame.dx, frame.dz, frame.reduced);
    }
    const impact = frame.encounters.impact;
    const kick =
      !frame.reduced && impact ? recoil[impact.kind] * (1 - impact.age / 0.24) ** 3 * Math.cos(impact.age * 42) : 0;
    // Shift the projection together with health bars and strike cues.
    const portrait = height > width && width <= 760;
    const compact = height < 635;
    const floor = portrait ? (compact ? 0.107 : 0.066) : 0;
    const span = Math.min(width, height);
    const offsetX = composing ? 0 : this.lead.x * span;
    const offsetY = composing ? 0 : floor * height + this.lead.y * span + kick * Math.min(900, span);
    const fov = composing ? this.photo.fov : fieldOfView(width, height);
    if (resized || camera.fov !== fov || camera.view?.offsetX !== offsetX || camera.view?.offsetY !== offsetY) {
      camera.fov = fov;
      camera.setViewOffset(width, height, offsetX, offsetY, width, height);
    }
    const level = Math.max(0, this.field.height(x, z));
    this.altitude =
      this.altitude === undefined || Math.abs(level - this.altitude) > 2
        ? level
        : this.altitude + (level - this.altitude) * lerp;
    const y = this.altitude;
    const rig = cameraRig(this.distance);
    const close = Math.max(0, 1 - Math.max(0, this.distance - 5) / 9);
    rig.elevation -= close * (this.distance * 0.205);
    const { pitch } = this.photo.current;
    rig.focus += close * 0.222 - Math.min(0, pitch) * this.distance * 0.26;
    rig.elevation = Math.max(0.143, rig.elevation + pitch * this.distance);
    const sx = Math.sin(this.bearing),
      sz = Math.cos(this.bearing);
    const lift = clearSlope(this.distance, rig.focus, rig.elevation, offset => {
      const cx = x + sx * offset,
        cz = z + sz * offset;
      return Math.max(0, this.field.height(cx, cz)) - y - 0.089;
    });
    if (!composing) this.lift += (lift - this.lift) * (lift > this.lift ? lerp : 1 - Math.exp(-5 * dt));
    camera.position.set(
      px + sx * this.distance,
      y + rig.elevation + (composing ? lift : this.lift),
      pz + sz * this.distance
    );
    camera.lookAt(px, y + rig.focus, pz);
    const cycle = ((simulation.state.hour % 24) * Math.PI) / 12;
    const day = (1 - Math.cos(cycle)) / 2;
    const low = Math.sin(cycle) ** 2;
    const weather = frame.roaming ? undefined : simulation.weatherAt(cellAt(x, z));
    const storm = (weather?.rain ?? 0) > 0.01;
    const light = storm ? day * 0.54 : day;
    fog.color.set("#4d6277").lerp(tone.set("#c9c3ac"), light);
    fog.near = 4;
    fog.far = storm ? 36 : 67;
    this.scene.environmentIntensity = 0.18 + light * 0.35;
    sun.intensity = (1.14 + day * 3.02 + low * 0.83) * (storm ? 0.47 : 1);
    sky.intensity = 0.69 + light * 0.69;
    sky.color.set("#98b5e1").lerp(tone.set("#fff1de"), light);
    sky.groundColor.set("#676b86").lerp(tone.set("#b3a087"), light);
    sun.color
      .set("#b0cdfb")
      .lerp(tone.set("#fff1d0"), light)
      .lerp(tone.set("#ffbb7c"), low * 0.82);
    const plan = this.terrain.blueprint;
    if (plan) {
      const t = regionWeight(plan, x, z),
        a = regions[plan.primary],
        b = regions[plan.secondary];
      const atmosphere = plan.atmosphere;
      const tint = tone.set(b.mist).lerp(this.regionalTint.set(a.mist), t);
      if (atmosphere === "dust") tint.set("#e5ab6b");
      if (atmosphere === "twilight") tint.set("#9374ba");
      fog.color.lerp(tint.multiplyScalar(0.26 + 0.74 * light), 0.72);
      sky.color.lerp(tint, 0.34);
      sun.color.lerp(tint, 0.2);
      const reach = (r: typeof a) => (r === regions.haunted ? 31 : r === regions.crystal ? 48 : 70);
      if (!storm)
        fog.far =
          atmosphere === "clear"
            ? 85
            : atmosphere === "mist"
              ? 28
              : atmosphere === "dust"
                ? 38
                : reach(b) + (reach(a) - reach(b)) * t;
      this.land.sea.mesh.material.color
        .set(sea(plan, plan.secondary))
        .lerp(this.regionalTint.set(sea(plan, plan.primary)), t);
    }
    aimSun(sun, px, y, pz, cycle, storm);
    this.skyline.update(camera.position, this.env, light, fog.color, sun, storm);
    const haze = storm ? 0.024 : 0.0065 + low * 0.005;
    this.clock.value = frame.time;
    this.woodland.update(x, z, this.bearing, this.land, simulation, this.detail, this.distance, camera);
    this.actors.originX = this.land.originX;
    this.actors.originZ = this.land.originZ;
    this.questProps.originX = this.land.originX;
    this.questProps.originZ = this.land.originZ;
    this.landscape(frame);
    this.questProps.upload();
    this.characters(frame);
    this.inhabitants.upload();
    this.beasts.finish();
    this.particles.update(
      camera.position,
      frame.time,
      light,
      camera.projectionMatrix.elements[5] * this.canvas.height * 0.5,
      this.detail,
      this.torches,
      this.buildings.chimneys,
      weather
    );
    // Reflection shaders use the sun's comparison texture. The main
    // camera creates it on the first frame of a new renderer.
    if (sun.shadow.map?.depthTexture) this.land.sea.reflect(renderer, this.scene, camera, this.detail);
    if (this.lighting) {
      const active = this.lighting.draw(renderer, this.scene, camera, this.detail, frame.time, haze, frame.smoothing);
      const mode = active ? "fxaa" : "off";
      if (this.canvas.dataset.smoothing !== mode) this.canvas.dataset.smoothing = mode;
    } else drawScene(renderer, this.scene, camera);
    if (composing) this.photo.rendered(this.canvas);
    else this.overlay(frame, ctx);
  }
}
