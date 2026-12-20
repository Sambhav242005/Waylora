import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Frustum,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  type PerspectiveCamera,
  RGBADepthPacking,
  type Scene,
  ShaderChunk,
  Sphere,
  type Texture,
  Vector3
} from "three";
import { foliageAtlas, frondAtlas, treeModel, understory } from "./boughs";
import { type Frontier, scatter } from "./frontier";
import type { Landscape, Materials } from "./landscape";
import { type Detail, Meadow } from "./patterns";
import type { WorldSimulation } from "./simulation";
import { cellAt, inside, COLUMNS as terrainWidth } from "./terrain";

const up = new Vector3(0, 1, 0);
const look = new Vector3();
const temp = new Object3D();
const tint = new Color();

export class Instances {
  readonly mesh;
  private used = 0;
  constructor(scene: Scene, geometry: BufferGeometry, material: Material, max: number, shadow = true) {
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: string, angle = 0, pitch = 0, roll = 0) {
    if (this.used >= this.mesh.instanceMatrix.count) return;
    temp.position.set(x, y, z);
    temp.scale.set(w, h, d);
    temp.rotation.set(pitch, angle, roll, "YXZ");
    temp.updateMatrix();
    this.mesh.setMatrixAt(this.used, temp.matrix);
    this.mesh.setColorAt(this.used++, tint.set(color));
  }
  upload() {
    this.mesh.count = this.used;
    for (const attr of [this.mesh.instanceMatrix, this.mesh.instanceColor]) {
      if (!attr || !this.used) continue;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.used * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.used = 0;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

function tuft() {
  const positions: number[] = [],
    colors: number[] = [],
    weights: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < 16; i++) {
    const angle = i * 2.399963,
      s = Math.sin(angle),
      c = Math.cos(angle);
    const n = scatter(i, 8, 72);
    const h = 0.061 + 0.143 * scatter(i, 5, 83);
    const w = 0.00162 + n * 0.00211;
    const start = positions.length / 3;
    for (const t of [0, 0.63, 1])
      for (const side of [-1, 1]) {
        const r = 0.124 * n + h * t * t * (0.18 + 0.56 * n);
        positions.push(s * r + c * side * w * (1 - t), t * h * (1 - 0.18 * n * t * t), c * r - s * side * w * (1 - t));
        const shade = 0.41 + t * (0.72 + n * 0.86);
        colors.push(shade, shade, shade);
        weights.push(t * t * 0.041);
      }
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2, start + 2, start + 3, start + 4);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setAttribute("bend", new Float32BufferAttribute(weights, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  const normals = g.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) {
    const v = new Vector3().fromBufferAttribute(normals, i).lerp(up, 0.71).normalize();
    normals.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

type Clock = { value: number };
function wind(shader: Parameters<Material["onBeforeCompile"]>[0], clock: Clock, maps: Materials) {
  shader.uniforms.windTime = clock;
  shader.uniforms.weatherNoise = { value: maps.noise };
  shader.vertexShader = `uniform float windTime; uniform sampler2D weatherNoise; attribute float bend;\n${shader.vertexShader.replace(
    "#include <begin_vertex>",
    `
    #include <begin_vertex>
    vec2 place=instanceMatrix[3].xz;
    float gust=texture2D(weatherNoise,place/32.-windTime*vec2(.037,.014)).r*1.75-.48;
    float flutter=sin(dot(place,(6.2831853/2048.)*vec2(258.,130.))+windTime*2.1+position.y*1.6);
    transformed.xz+=bend*vec2(gust+.38*flutter,.32*gust-.24*flutter);
    `
  )}`;
}

// Thin foliage transmits the shadowed incident light. Wavelength-dependent
// attenuation and a broad forward lobe keep backlit sprays translucent.
function leaves(clock: Clock, maps: Materials) {
  const m = new MeshLambertMaterial({ side: DoubleSide, vertexColors: true });
  m.onBeforeCompile = s => {
    wind(s, clock, maps);
    s.fragmentShader = s.fragmentShader.replace(
      "#include <lights_lambert_pars_fragment>",
      ShaderChunk.lights_lambert_pars_fragment.replace(
        "vec3 irradiance = dotNL * directLight.color;",
        `
          float back=saturate(-dot(geometryNormal,directLight.direction));
          float rim=pow(saturate(dot(-geometryViewDir,directLight.direction)),4.);
          float thickness=clamp(.83-material.diffuseColor.g*1.27,.21,.8);
          vec3 transmittance=exp(-thickness*vec3(.92,.48,1.72));
          vec3 irradiance=(vec3(dotNL)+transmittance*(.09+back*(.5+1.22*rim)))*directLight.color;
        `
      )
    );
  };
  return m;
}

class TreeBatch {
  private readonly bark: Instances;
  private readonly foliage: Instances;
  private readonly shadow?: MeshDepthMaterial;
  constructor(scene: Scene, maps: Materials, clock: Clock, atlas: Texture, seed: number, oak: boolean, near: boolean) {
    const model = treeModel(oak, near, seed);
    const limit = near ? 240 : 1650;
    this.bark = new Instances(
      scene,
      model.wood,
      new MeshStandardMaterial({ map: maps.texture("bark_willow_diff"), vertexColors: true }),
      limit,
      near
    );
    const material = leaves(clock, maps);
    material.map = atlas;
    material.alphaTest = near ? 0.32 : 0.18;
    material.alphaToCoverage = true;
    this.foliage = new Instances(scene, model.leaves, material, limit, near);
    if (near) {
      this.shadow = new MeshDepthMaterial({
        map: atlas,
        alphaTest: 0.32,
        side: DoubleSide,
        depthPacking: RGBADepthPacking
      });
      this.shadow.onBeforeCompile = s => wind(s, clock, maps);
      this.foliage.mesh.customDepthMaterial = this.shadow;
    }
  }
  add(x: number, y: number, z: number, w: number, h: number, color: string, angle: number) {
    this.bark.add(x, y, z, w, h, w, "#c8bca5", angle);
    this.foliage.add(x, y, z, w, h, w, color, angle);
  }
  upload() {
    this.bark.upload();
    this.foliage.upload();
  }
  dispose() {
    this.bark.dispose();
    this.foliage.dispose();
    this.shadow?.dispose();
  }
}
function crags(maps: Materials) {
  const m = new MeshStandardMaterial({
    map: maps.texture("rocky_terrain_02_diff"),
    normalMap: maps.texture("rocky_terrain_02_nor_gl"),
    roughness: 0.87
  });
  m.onBeforeCompile = s => {
    s.uniforms.frostGrain = { value: maps.noise };
    s.vertexShader = `varying vec2 frostFace;\n${s.vertexShader.replace(
      "#include <begin_vertex>",
      `
      #include <begin_vertex>
      frostFace.x=(instanceMatrix*vec4(position,1.)).y;
      frostFace.y=normalize(mat3(instanceMatrix)*normal).y;
    `
    )}`;
    s.fragmentShader = `varying vec2 frostFace; uniform sampler2D frostGrain;\n${s.fragmentShader.replace(
      "#include <color_fragment>",
      `
      #include <color_fragment>
      vec2 flurry=texture2D(frostGrain,vMapUv).gb;
      float cap=smoothstep(14.4,17.,frostFace.x+flurry.y*1.55)*smoothstep(.13,.8,frostFace.y+flurry.x*.35);
      vec3 schist=mix(diffuseColor.rgb,dot(diffuseColor.rgb,vec3(.29,.58,.13))*vec3(.94,1.,1.12),.62);
      diffuseColor.rgb=mix(schist*1.48,vec3(.51,.59,.67)*(.81+.33*flurry.x),cap);
    `
    )}`;
  };
  return m;
}

function boulder() {
  const g = new IcosahedronGeometry(0.5, 1),
    p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const r = 1 + 0.16 * Math.sin(x * 19 + y * 24 + z * 16);
    p.setXYZ(i, x * r + y * 0.18, Math.min(0.37, y * r), z * r);
  }
  g.computeVertexNormals();
  const normal = g.getAttribute("normal");
  const pt = new Vector3(),
    pointNormal = new Vector3();
  for (let i = 0; i < normal.count; i++) {
    pt.fromBufferAttribute(p, i).normalize().lerp(pointNormal.fromBufferAttribute(normal, i), 0.54).normalize();
    normal.setXYZ(i, pt.x, pt.y, pt.z);
  }
  return g;
}

export class FoliageView {
  private readonly bounds = new Sphere();
  private readonly frustum = new Frustum();
  constructor(camera: PerspectiveCamera) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
  }
  visible(x: number, y: number, z: number, radius: number, reflect: boolean) {
    const bounds = this.bounds;
    bounds.center.set(x, y, z);
    bounds.radius = radius;
    if (this.frustum.intersectsSphere(bounds)) return true;
    if (!reflect) return false;
    bounds.center.y = -y;
    return this.frustum.intersectsSphere(bounds);
  }
}

export class Woodland {
  private readonly meadow: Meadow;
  private readonly close;
  private readonly far;
  private readonly oak;
  private readonly littleOak;
  private readonly atlas = foliageAtlas();
  private readonly grass;
  private readonly groundAtlas = frondAtlas();
  private readonly ferns;
  private readonly reeds;
  private readonly gravel;
  private readonly rocks;
  private readonly all;
  private last = "";
  constructor(
    scene: Scene,
    private readonly field: Frontier,
    maps: Materials,
    clock: { value: number }
  ) {
    this.meadow = new Meadow(field.terrain.seed);
    const canopy = (oak: boolean, near: boolean) =>
      new TreeBatch(scene, maps, clock, this.atlas, field.terrain.seed, oak, near);
    this.close = canopy(false, true);
    this.far = canopy(false, false);
    this.oak = canopy(true, true);
    this.littleOak = canopy(true, false);
    this.grass = new Instances(scene, tuft(), leaves(clock, maps), 10000, false);
    // The downsized water pass keeps reeds, rocks, trees and their shadows.
    this.grass.mesh.layers.set(1);
    const plants = (fern: boolean) => {
      const mat = leaves(clock, maps);
      mat.map = this.groundAtlas;
      mat.alphaTest = 0.26;
      mat.alphaToCoverage = true;
      return new Instances(scene, understory(fern), mat, 740, false);
    };
    this.ferns = plants(true);
    this.reeds = plants(false);
    this.gravel = new Instances(
      scene,
      boulder(),
      new MeshStandardMaterial({ map: maps.texture("rocky_terrain_02_diff"), roughness: 0.85 }),
      1320,
      true
    );
    this.rocks = new Instances(scene, boulder(), crags(maps), 2300);
    this.all = [
      this.oak,
      this.littleOak,
      this.close,
      this.far,
      this.grass,
      this.rocks,
      this.ferns,
      this.reeds,
      this.gravel
    ];
  }
  update(
    x: number,
    z: number,
    bearing: number,
    landscape: Landscape,
    world: WorldSimulation,
    detail: Detail,
    distance: number,
    camera: PerspectiveCamera
  ) {
    const { originX, originZ } = landscape;
    const ix = Math.floor(x),
      iz = Math.floor(z);
    const cameraReach = Math.ceil(distance);
    const pitch = Math.round(Math.asin(camera.getWorldDirection(look).y) * 10);
    const key = [
      ix,
      iz,
      cameraReach,
      Math.round(bearing * 4),
      pitch,
      Math.round(camera.position.y),
      camera.aspect,
      camera.fov,
      world.state.hour,
      originX,
      originZ,
      detail
    ].join("/");
    if (this.last === key) return;
    this.last = key;
    const view = new FoliageView(camera);
    const radius = detail === "high" ? 13 : detail === "balanced" ? 10 : 7;
    const terrain = this.field.terrain,
      seed = terrain.seed;
    const sx = Math.sin(bearing),
      sz = Math.cos(bearing);
    for (let j = -53; j <= 53; j++)
      for (let i = -53; i <= 53; i++) {
        const dist = i * i + j * j;
        if (dist > 53 * 53) continue;
        // Leave room for off-camera shadow casters, the largest crowns,
        // sub-tile movement and the angular margin of the cached bearing.
        const ahead = i * sx + j * sz;
        if (ahead > Math.max(16, cameraReach + 5) + Math.sqrt(dist) * 0.13) continue;
        const a = ix + i,
          b = iz + j;
        const cell = this.field.at(a, b);
        if (cell.water || cell.road || cell.fortress || cell.ruin || cell.dwelling !== undefined) continue;
        const native = inside(a, b),
          tile = cellAt(a, b);
        if (native && (terrain.buildings[tile] || terrain.beaches[tile] || world.floodDepth(tile) > 0.025)) continue;
        const px = a + 0.5 - originX,
          pz = b + 0.5 - originZ;
        // Bound translation and rotation between cache updates. Near trees
        // always survive culling because they cast shadows into the view.
        const margin = 2.8 + 0.32 * Math.sqrt(dist);
        const distant = dist > 21 * 21;
        if (distant && !view.visible(px, cell.height + 2, pz, margin + 4, detail !== "fast")) continue;
        const n = scatter(a, b, seed + 22);
        const behindPlayer = ahead >= 0 && ahead < cameraReach + 2 && Math.abs(i * sz - j * sx) < 1.25;
        if (cell.tree && cell.tree !== 4 && !behindPlayer) {
          if (
            native &&
            world.realm &&
            [world.realm.castle, world.realm.vault].some(
              site =>
                Math.abs((site.tile % terrainWidth) - a) < 3 &&
                Math.abs(Math.floor(site.tile / terrainWidth) - b - 1) < 3
            )
          )
            continue;
          const height = 2.4 + n * 2.9;
          const width = height * (cell.tree === 2 ? 0.76 : 0.81);
          const color = cell.tree === 3 ? "#a9803e" : cell.tree === 2 ? "#305344" : n > 0.69 ? "#728044" : "#48653c";
          const near = dist < radius * radius;
          const batch = cell.tree === 2 ? (near ? this.close : this.far) : near ? this.oak : this.littleOak;
          if (near || distant || view.visible(px, cell.height + 2, pz, margin + 4, detail !== "fast"))
            batch.add(px, cell.height, pz, width, height, color, n * 6);
        }
        const alpine = cell.height > 10;
        if (!behindPlayer && dist > 1 && (n < (alpine ? 0.053 : 0.022) || cell.tree === 4)) {
          const spin = scatter(b, a, seed + 415);
          const r = (0.17 + scatter(b, a, seed) ** 2 * 0.62) * (alpine ? 1.49 : 1);
          this.rocks.add(
            px,
            cell.height - 0.16 * r,
            pz,
            r,
            r * (0.5 + spin * 0.46),
            r * 0.79,
            "#d4d3ce",
            spin * 6.28,
            0.27 * spin,
            1.05 * n
          );
        }
        if (
          distant ||
          cell.biome === 1 ||
          cell.biome === 11 ||
          cell.height > 16 ||
          (native && world.state.snow[tile] > 0.004)
        )
          continue;
        const farm = native && terrain.fields[tile];
        const samples = this.meadow.at(a, b);
        const amount = dist < 24 ? 42 : dist < 125 ? 11 : 2;
        const count = Math.min(
          samples.length,
          Math.ceil(amount * (detail === "high" ? 1 : detail === "balanced" ? 0.68 : 0.36))
        );
        for (let k = 0; k < count; k++) {
          const { x: u, z: v } = samples[k];
          const h = this.field.height(a + u, b + v);
          if (h < 0.007) continue;
          const r = scatter(a, b, seed + 291 + k * 13);
          const waterline = h < 0.19;
          const s = 0.48 + scatter(b, a, seed + 933 + k * 11) * 0.79;
          const localX = a + u - originX,
            localZ = b + v - originZ;
          if (!farm && !cell.village && dist < radius * radius && ahead < cameraReach + 3) {
            const woodland = cell.biome === 6 || cell.biome === 9;
            if (waterline && r < 0.056) {
              this.reeds.add(localX, h - 0.014, localZ, s, s, s, u > 0.5 ? "#9a884e" : "#7c8044", v * 6);
            } else if (woodland && r < (cell.tree ? 0.154 : 0.057) && !waterline) {
              this.ferns.add(localX, h - 0.011, localZ, s, s, s, u > 0.6 ? "#859155" : "#617549", v * 9);
            } else if (r > (waterline || alpine ? 0.88 : woodland ? 0.951 : 0.962)) {
              const w = (0.027 + 0.115 * ((r - 0.88) / 0.12) ** 3) * (0.61 + u * 0.67);
              this.gravel.add(
                localX,
                h - 0.004,
                localZ,
                w,
                w * (0.37 + v * 0.24),
                w * 0.77,
                u > 0.7 ? "#827d71" : v > 0.38 ? "#99978c" : "#56544e",
                v * 9,
                0.27 * u,
                0.2 * v
              );
            }
          }
          if (h < 0.045 || (alpine && r > 0.67) || h > 15.1 || !view.visible(localX, h, localZ, margin + 0.45, false))
            continue;

          this.grass.add(
            a + u - originX,
            h - 0.014,
            b + v - originZ,
            1,
            farm ? 1.05 : cell.village ? 0.19 + 0.24 * u : (0.43 + 0.27 * n) * (0.73 + s * 0.33),
            1,
            farm || cell.biome === 3
              ? v > 0.53
                ? "#aba369"
                : "#9d9157"
              : n < 0.13
                ? "#9c8b54"
                : v > 0.5
                  ? "#748651"
                  : "#657447",
            u * 6
          );
        }
      }
    for (const batch of this.all) batch.upload();
  }
  dispose() {
    this.atlas.dispose();
    this.groundAtlas.dispose();
    for (const batch of this.all) batch.dispose();
  }
}
