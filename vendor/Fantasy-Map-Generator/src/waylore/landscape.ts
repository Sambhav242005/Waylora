import {
  BufferAttribute,
  BufferGeometry,
  type Color,
  Float32BufferAttribute,
  FrontSide,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  RGBADepthPacking,
  type Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3
} from "three";
import { art } from "./art";
import { type Region, regionAt, regionWeight } from "./blueprint";
import { CHUNK, chunkKey, type Frontier, scatter } from "./frontier";
import { type Detail, turbulence } from "./patterns";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, inside, ROWS } from "./terrain";
import { Water } from "./water";

export class Materials {
  readonly noise;
  constructor(seed: number) {
    this.noise = turbulence(seed);
  }
  private readonly maps = new Map<string, Texture>();
  texture(file: string) {
    const cached = this.maps.get(file);
    if (cached) return cached;
    const texture = new TextureLoader().load(`${art + file}.jpg`);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    if (file.endsWith("_diff")) texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    this.maps.set(file, texture);
    return texture;
  }
  dispose() {
    this.noise.dispose();
    for (const texture of this.maps.values()) texture.dispose();
  }
}

function displaced(shader: string) {
  // Patch borders always share their base heights. Relief fades out
  // before the lowest subdivision boundary or the traveller's feet.
  return `attribute vec4 cover; attribute vec4 regionTone; varying vec4 vRegion;
      varying vec4 vCover; varying vec3 toFeet; varying float relief;
      varying float altitude; varying vec3 landSlope; uniform vec3 feet;
      ${shader.replace(
        "#include <displacementmap_vertex>",
        `
        vCover=cover; vRegion=regionTone; landSlope=normal;
        toFeet=(modelMatrix*vec4(position,1.)).xyz-feet;
        float reach=length(toFeet.xz);
        float fade=smoothstep(.12,.42,reach)*(1.-smoothstep(5.,9.,reach));
        vec3 heightField=texture2D(displacementMap,vDisplacementMapUv*.25).rgb;
        float rock=clamp(cover.y,0.,1.);
        relief=(heightField.g-.5)*(.035+.097*rock)+(heightField.b-.375)*(.022+.052*rock);
        relief*=displacementScale*fade*(1.-.66*cover.x)*(1.-cover.w);
        transformed.y+=relief;
        altitude=transformed.y;
      `
      )}`;
}

function soil(maps: Materials, clock: { value: number }, feet: Vector3) {
  const material = new MeshStandardMaterial({
    map: maps.texture("grass_path_2_diff"),
    normalMap: maps.texture("grass_path_2_nor_gl"),
    displacementMap: maps.noise,
    roughness: 0.94
  });
  material.onBeforeCompile = s => {
    Object.assign(s.uniforms, {
      grassTex: { value: maps.texture("aerial_grass_rock_diff") },
      cragTex: { value: maps.texture("rocky_terrain_02_diff") },
      cragNormals: { value: maps.texture("rocky_terrain_02_nor_gl") },
      surfaceNoise: { value: maps.noise },
      feet: { value: feet },
      worldSeconds: clock
    });
    s.vertexShader = displaced(s.vertexShader);
    s.fragmentShader = `
      varying vec4 vRegion; varying vec4 vCover; varying vec3 toFeet; varying float relief,altitude; varying vec3 landSlope;
      uniform sampler2D grassTex,cragTex,cragNormals,surfaceNoise;
      uniform float worldSeconds;
    ${s.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
        vec3 mask=texture2D(surfaceNoise,vMapUv*.125).rgb;
        vec3 fleck=texture2D(surfaceNoise,vMapUv*.5).gba;
        vec2 offset=(mask.rg-.5)*.082;
        vec2 pathUv=vMapUv+offset;
        vec2 cragUv=vMapUv*.61-offset;
        vec3 path=texture2D(map,pathUv).rgb;
        vec3 crag=texture2D(cragTex,cragUv).rgb;
        // Project onto the two cliff faces as well as the ground plane.
        vec3 planeWeight=pow(abs(landSlope),vec3(4.));
        planeWeight/=max(.001,dot(planeWeight,vec3(1.)));
        vec2 cliffX=vec2(-vMapUv.y,altitude*.5)*.61-offset;
        vec2 cliffZ=vec2(vMapUv.x,altitude*.5)*.61-offset;
        if(planeWeight.y<.99){
          crag=crag*planeWeight.y+texture2D(cragTex,cliffX).rgb*planeWeight.x+texture2D(cragTex,cliffZ).rgb*planeWeight.z;
        }
        vec3 meadow=texture2D(grassTex,vMapUv*.41+offset).rgb;
        float edge=(mask.b-.38)*.64+(fleck.r-.5)*.43;
        float dirt=smoothstep(.18,.73,vCover.x+edge+(path.g-.15)*.38);
        float rock=smoothstep(.13,.88,vCover.y-edge+crag.r*.47)*(1.-dirt);
        float ridgeHeight=altitude+2.81*(mask.r-.5)+2.23*(fleck.r-.5)+edge*1.65;
        float snowLine=smoothstep(13.6,17.5,ridgeHeight);
        float crust=smoothstep(.36,.95,landSlope.y+edge*.38+(mask.b-.31)*.2);
        float frost=max(snowLine,smoothstep(.13,.93,-vCover.z+edge*.58))*crust;
        float slate=dot(crag,vec3(.31,.55,.14));
        crag=mix(crag,slate*vec3(.89,.98,1.13),smoothstep(6.,13.,altitude)*.76);
        crag*=.68+.68*mask.g+.34*fleck.g;
        float wet=smoothstep(.26,.68,vCover.w);
        float bank=1.-smoothstep(.012,.105,altitude+edge*.11);
        vec3 turf=mix(meadow*vec3(1.06,1.21,.81),path*.9,.20);
        turf=mix(turf,turf*vec3(1.48,1.11,.69),clamp(vCover.z,0.,1.));
        vec3 snow=vec3(.59,.68,.77)*(.56+path.r+.24*mask.g+fleck.g*.33);
        // Height-biased four-way splat. Normalize the weights so that
        // crossing sand, scree and melting snow doesn't brighten a ridge.
        vec4 weights=vec4(max(0.,1.-dirt-rock),dirt,rock,0.)*(1.-frost)+vec4(0.,0.,0.,frost);
        weights*=vec4(.75+turf.g,.74+path.g,.72+crag.r*1.84,.8+fleck.r*.4);
        weights/=max(.001,dot(weights,vec4(1.)));
        vec3 surface=mat4x3(turf,path*vec3(.97,.89,.78),crag,snow)*weights;
        float luminance=dot(surface,vec3(.26,.62,.12));
        surface=mix(surface,luminance*vRegion.rgb,vRegion.a);
        // Snow packs down on travelled paths.
        surface*=1.-.30*dirt*max(0.,-vCover.z)*vRegion.a;
        surface*=.79+mask.r*.37+fleck.g*.14+relief*.83;
        surface*=mix(vec3(1.),vec3(.48,.56,.58),bank);
        float contact=smoothstep(.0,.17,length(toFeet*vec3(1.,.4,.82)));
        diffuseColor.rgb*=mix(surface,vec3(.029,.101,.12),wet)*(.24+.76*contact);
      `
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        vec3 bump=mix(texture2D(normalMap,pathUv).xyz,texture2D(cragNormals,cragUv).xyz,weights.z)*2.-1.;
        bump.xy*=mix(.91,.41,weights.w);
        bump.xy=mix(bump.xy,vec2(sin(vMapUv.x*84.+worldSeconds),cos(vMapUv.y*170.+worldSeconds*2.))*.13,wet);
        vec3 litNormal=tbn*bump;
        if(planeWeight.y<.99){
          vec3 fromX=getTangentFrame(-vViewPosition,normal,cliffX)*(texture2D(cragNormals,cliffX).xyz*2.-1.);
          vec3 fromZ=getTangentFrame(-vViewPosition,normal,cliffZ)*(texture2D(cragNormals,cliffZ).xyz*2.-1.);
          vec3 cliff=litNormal*planeWeight.y+fromX*planeWeight.x+fromZ*planeWeight.z;
          litNormal=mix(litNormal,cliff,weights.z*(1.-wet));
        }
        normal=normalize(litNormal);
      `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.24,max(wet,.8*bank));"
      )}`;
  };
  return material;
}

// A single chunk can cover hundreds of metres. Stream its sixteen render
// patches independently so crossing a boundary never rebuilds all 16,384 cells.
const PATCH = CHUNK / 4;
const tones: Record<Region, number[]> = {
  winter: [0.84, 1, 1.22, 0.6],
  dunes: [2.35, 1.44, 0.58, 0.94],
  lagoon: [0.78, 1.49, 0.52, 0.63],
  basalt: [0.43, 0.34, 0.36, 0.93],
  haunted: [0.64, 0.62, 0.48, 0.89],
  crystal: [1.18, 0.88, 1.9, 0.94],
  pasture: [1.04, 1.34, 0.69, 0.36],
  woodland: [0.72, 1.2, 0.76, 0.4],
  marsh: [0.83, 1.05, 0.64, 0.55]
};
export function patchGeometry(field: Frontier, a: number, b: number, span = CHUNK) {
  const plan = field.terrain.blueprint;
  const colors = new Float32Array((span + 1) ** 2 * 4);
  const positions: number[] = [],
    uv: number[] = [],
    normals: number[] = [],
    index: number[] = [];
  const normal = new Vector3();
  for (let j = 0; j <= span; j++)
    for (let i = 0; i <= span; i++) {
      const x = a * span + i,
        z = b * span + j;
      const cell = field.at(x, z);
      if (plan) {
        const t = regionWeight(plan, x, z);
        const left = tones[plan.secondary],
          right = tones[plan.primary];
        const offset = (j * (span + 1) + i) * 4;
        for (let c = 0; c < 4; c++) colors[offset + c] = left[c] + t * (right[c] - left[c]);
      }
      positions.push(i + 0.5, cell.height, j + 0.5);
      // Wrap only at whole repeat periods, including both secondary octaves.
      uv.push(((a % 100) * span + i) / 2, -((b % 100) * span + j) / 2);
      normal
        .set(
          field.at(x - 1, z).height - field.at(x + 1, z).height,
          2,
          field.at(x, z - 1).height - field.at(x, z + 1).height
        )
        .normalize();
      normals.push(normal.x, normal.y, normal.z);
      if (i === span || j === span) continue;
      const v = j * (span + 1) + i;
      index.push(v, v + span + 1, v + 1, v + 1, v + span + 1, v + span + 2);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("regionTone", new BufferAttribute(colors, 4));
  geometry.setAttribute("cover", new Float32BufferAttribute(new Float32Array((positions.length / 3) * 4), 4));
  geometry.setIndex(index);
  return geometry;
}

// Interpolate all attributes using the same two triangles as Frontier.height.
// Fine patches use powers of two so that original vertices are exact copies.
export function refinePatch(base: BufferGeometry, span: number, steps: number) {
  if (steps === 1) return base;
  const side = span * steps,
    stride = side + 1,
    count = stride * stride;
  const result = new BufferGeometry();
  const indices = count > 65535 ? new Uint32Array(side * side * 6) : new Uint16Array(side * side * 6);
  const attrs = Object.entries(base.attributes).map(([name, attr]) => {
    const size = attr.itemSize;
    const data = new Float32Array(count * size);
    result.setAttribute(name, new BufferAttribute(data, size));
    return { data, size, src: attr.array };
  });
  let t = 0;
  for (let j = 0; j <= side; j++) {
    const b = Math.min(span - 1, Math.floor(j / steps)),
      v = j / steps - b;
    for (let i = 0; i <= side; i++) {
      const a = Math.min(span - 1, Math.floor(i / steps)),
        u = i / steps - a;
      const vertex = j * stride + i;
      const lo = b * (span + 1) + a,
        upper = u + v > 1;
      const h = upper ? lo + span + 2 : lo;
      const w0 = Math.abs(1 - u - v),
        wx = upper ? 1 - v : u,
        wz = upper ? 1 - u : v;
      for (let k = 0; k < attrs.length; k++) {
        const { data, size, src } = attrs[k];
        for (let n = 0; n < size; n++) {
          data[vertex * size + n] =
            src[h * size + n] * w0 + src[(lo + 1) * size + n] * wx + src[(lo + span + 1) * size + n] * wz;
        }
      }
      if (i === side || j === side) continue;
      indices[t++] = vertex;
      indices[t++] = vertex + stride;
      indices[t++] = vertex + 1;
      indices[t++] = vertex + 1;
      indices[t++] = vertex + stride;
      indices[t++] = vertex + stride + 1;
    }
  }
  result.setIndex(new BufferAttribute(indices, 1));
  return result;
}

// Relief ends at 9 tiles. The focus snaps in 4-tile increments, so keep
// two extra tiles and stitch each exposed edge to the original diagonal.
const RELIEF_RADIUS = 11;
export function focusRelief(patch: BufferGeometry, span: number, steps: number, x: number, z: number) {
  const index = patch.index!;
  const data = index.array;
  const row = span * steps + 1;
  let count = 0;
  const triangle = (a: number, b: number, c: number) => {
    data[count++] = a;
    data[count++] = b;
    data[count++] = c;
  };
  const fan = (start: number, delta: number, opposite: number) => {
    for (let n = 0; n < steps; n++) triangle(start + n * delta, start + (n + 1) * delta, opposite);
  };
  for (let j = 0; j < span; j++) {
    const dz = j + 1 - z;
    const fineZ = Math.abs(dz) <= RELIEF_RADIUS;
    for (let i = 0; i < span; i++) {
      const dx = i + 1 - x;
      const fineX = Math.abs(dx) <= RELIEF_RADIUS;
      const nw = (j * row + i) * steps;
      if (fineX && fineZ) {
        for (let v = 0; v < steps; v++) {
          for (let u = 0; u < steps; u++) {
            const p = nw + v * row + u;
            triangle(p, p + row, p + 1);
            triangle(p + 1, p + row, p + row + 1);
          }
        }
        continue;
      }
      const ne = nw + steps,
        sw = nw + row * steps,
        se = sw + steps;
      if (fineZ && dx === RELIEF_RADIUS + 1) fan(nw, row, ne);
      else if (fineX && dz === RELIEF_RADIUS + 1) fan(ne, -1, sw);
      else triangle(nw, sw, ne);
      if (fineZ && dx === -RELIEF_RADIUS - 1) fan(se, -row, sw);
      else if (fineX && dz === -RELIEF_RADIUS - 1) fan(sw, 1, ne);
      else triangle(ne, sw, se);
    }
  }
  patch.setDrawRange(0, count);
  index.clearUpdateRanges();
  index.addUpdateRange(0, count);
  index.needsUpdate = true;
}

function resolution(a: number, b: number, x: number, z: number, detail: Detail) {
  const distance =
    Math.max(Math.abs(a * PATCH + PATCH / 2 + 0.5 - x), Math.abs(b * PATCH + PATCH / 2 + 0.5 - z)) - PATCH / 2;
  if (distance > RELIEF_RADIUS + 1 || detail === "fast") return 1;
  return detail === "high" ? 8 : 4;
}

function climate(
  geometry: BufferGeometry,
  field: Frontier,
  a: number,
  b: number,
  world: WorldSimulation,
  span: number
) {
  let changed = false;
  const cover = geometry.getAttribute("cover"),
    normal = geometry.getAttribute("normal");
  for (let j = 0; j <= span; j++)
    for (let i = 0; i <= span; i++) {
      const x = a * span + i,
        z = b * span + j;
      const cell = field.at(x, z),
        k = j * (span + 1) + i;
      const native = inside(x, z),
        tile = cellAt(x, z);
      const region = field.terrain.blueprint && regionAt(field.terrain.blueprint, x, z);
      const snow =
        region === "winter" ||
        (cell.biome === 11 && (native || cell.height <= 16)) ||
        (native && world.state.snow[tile] > 0.004);
      const dry = cell.biome === 1 || cell.biome === 2 || cell.biome === 3;
      const stone = cell.biome === 10 || cell.height > 13 ? 0.8 : (1 - normal.getY(k)) * 2.8;
      const wet =
        native &&
        (world.floodDepth(tile) > 0.02 || (cell.water === 2 && !cell.road && world.state.surface[tile] >= 0.005));
      const road = cell.road ? 1 : cell.height < 0.35 ? 0.55 : 0;
      const tint = snow ? -1 : dry ? 1 : scatter(x, z, field.terrain.seed) * 0.43;
      const water = wet ? 1 : 0;
      if (
        cover.getX(k) === Math.fround(road) &&
        cover.getY(k) === Math.fround(stone) &&
        cover.getZ(k) === Math.fround(tint) &&
        cover.getW(k) === water
      )
        continue;
      changed = true;
      cover.setXYZW(k, road, stone, tint, water);
    }
  if (changed) cover.needsUpdate = true;
  return changed;
}

// Resample the outer, four-tile height grid with a quadratic spline. Only
// exposed strips require new terrain samples when the fine window moves.
export class RidgeGrid {
  private samples = new Float32Array(121 * 121);
  private next = new Float32Array(121 * 121);
  private x = Infinity;
  private z = Infinity;
  update(field: Frontier, ax: number, az: number, geometry: BufferGeometry) {
    const sx = (ax - this.x) / 4,
      sz = (az - this.z) / 4;
    const out = this.next;
    for (let j = 0; j <= 120; j++)
      for (let i = 0; i <= 120; i++) {
        const u = i + sx,
          v = j + sz,
          at = j * 121 + i;
        const x = (i - 60) * 4,
          z = (j - 60) * 4;
        if (Math.max(Math.abs(x), Math.abs(z)) < 76) out[at] = -18;
        else if (u >= 0 && u <= 120 && v >= 0 && v <= 120 && Math.max(Math.abs(u - 60), Math.abs(v - 60)) >= 19)
          out[at] = this.samples[v * 121 + u];
        else out[at] = field.generate(ax + x, az + z).height;
      }
    const vertices = geometry.getAttribute("position");
    const row = new Float32Array(241 * 121);
    for (let j = 0; j <= 120; j++)
      for (let i = 0; i <= 240; i++) {
        const index = j * 121 + (i >> 1),
          value = out[index];
        row[j * 241 + i] =
          i % 2
            ? (value + out[index + 1]) * 0.5
            : i === 0 || i === 240
              ? value
              : (6 * value + out[index - 1] + out[index + 1]) * 0.125;
      }
    for (let j = 0; j <= 240; j++)
      for (let i = 0; i <= 240; i++) {
        const index = (j >> 1) * 241 + i,
          value = row[index];
        const h =
          j % 2
            ? (value + row[index + 241]) * 0.5
            : j === 0 || j === 240
              ? value
              : (6 * value + row[index - 241] + row[index + 241]) * 0.125;
        vertices.setY(j * 241 + i, h);
      }
    vertices.needsUpdate = true;
    geometry.computeVertexNormals();
    this.next = this.samples;
    this.samples = out;
    this.x = ax;
    this.z = az;
  }
}

// A single coarser mesh carries actual hills past the high-detail window.
// Its near edge is buried in fog, so a fresh row can stream in behind it.
function horizon(mist: Color) {
  const geometry = new PlaneGeometry(480, 480, 240, 240);
  geometry.rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { haze: { value: mist } },
    vertexShader: `
      varying float elevation;
      varying float shade;
      varying float depth;
      void main() {
        vec4 view=modelViewMatrix*vec4(position,1.);
        depth=length(view.xyz);
        elevation=position.y;
        shade=.65+.35*dot(normal,normalize(vec3(-.74,.38,.1)));
        gl_Position=projectionMatrix*view;
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float depth;
      varying float shade;
      varying float elevation;
      void main() {
        float visibility=smoothstep(72.,103.,depth)*(1.-smoothstep(113.,212.,depth));
        vec3 ridge=mix(vec3(.12,.2,.22),vec3(1.12,1.17,1.3),smoothstep(14.,19.,elevation));
        gl_FragColor=vec4(mix(haze,haze*ridge*shade,.67),.69*visibility);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  return new Mesh(geometry, material);
}

export class Landscape {
  private readonly live = new Map<
    string,
    { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; base: BufferGeometry; steps: number }
  >();
  private readonly floor: MeshStandardMaterial;
  private readonly reliefShadow = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  readonly sea;
  private readonly distant;
  private readonly ridges = new RidgeGrid();
  private last = "";
  private hour = -1;
  private region = "";
  private readonly feet = new Vector3();
  originX = 0;
  originZ = 0;
  constructor(
    private readonly scene: Scene,
    private readonly field: Frontier,
    maps: Materials,
    clock: { value: number },
    mist: Color
  ) {
    this.floor = soil(maps, clock, this.feet);
    // The heightfield is an open sheet. Cast from its illuminated face,
    // with identical relief in the depth pass and the shaded pass.
    this.floor.shadowSide = FrontSide;
    this.reliefShadow.onBeforeCompile = s => {
      s.uniforms.feet = { value: this.feet };
      s.vertexShader = displaced(s.vertexShader);
    };
    this.sea = new Water(field, maps.noise, clock, this.feet);
    this.distant = horizon(mist);
    scene.add(this.sea.mesh, this.distant);
  }
  update(x: number, z: number, world: WorldSimulation, detail: Detail) {
    const cx = Math.floor(x / PATCH),
      cz = Math.floor(z / PATCH),
      key = chunkKey(cx, cz);
    this.feet.set(x - this.originX, this.field.height(x, z), z - this.originZ);
    const centerX = Math.floor(x / 4) * 4 + 2,
      centerZ = Math.floor(z / 4) * 4 + 2;
    const region = [centerX, centerZ, detail].join("/");
    if (this.region === region && this.hour === world.state.hour) return;
    this.region = region;
    this.floor.displacementScale = detail === "fast" ? 0 : 1;
    const moved = this.last !== key;
    this.last = key;
    this.originX = Math.trunc(cx / 64) * PATCH * 64;
    this.originZ = Math.trunc(cz / 64) * PATCH * 64;
    this.feet.set(x - this.originX, this.feet.y, z - this.originZ);
    this.sea.update(x, z, this.originX, this.originZ);
    if (moved) {
      const ax = cx * PATCH + PATCH / 2,
        az = cz * PATCH + PATCH / 2;
      this.distant.position.set(ax - this.originX + 0.5, 0, az - this.originZ + 0.5);
      this.ridges.update(this.field, ax, az, this.distant.geometry);
    }
    const keep = new Set<string>();
    for (let a = cx - 2; a <= cx + 2; a++)
      for (let b = cz - 2; b <= cz + 2; b++) {
        const id = chunkKey(a, b);
        keep.add(id);
        let patch = this.live.get(id);
        const steps = resolution(a, b, centerX, centerZ, detail);
        if (!patch) {
          const base = patchGeometry(this.field, a, b, PATCH);
          climate(base, this.field, a, b, world, PATCH);
          const mesh = new Mesh(refinePatch(base, PATCH, steps), this.floor);
          mesh.receiveShadow = true;
          mesh.castShadow = true;
          mesh.customDepthMaterial = this.reliefShadow;
          this.scene.add(mesh);
          patch = { base, mesh, steps };
          this.live.set(id, patch);
        } else {
          const simulationPatch = a >= -1 && b >= -1 && a * PATCH < COLUMNS && b * PATCH < ROWS;
          const changed =
            simulationPatch && this.hour !== world.state.hour && climate(patch.base, this.field, a, b, world, PATCH);
          if (steps !== patch.steps || (changed && steps !== 1)) {
            patch.mesh.geometry.dispose();
            patch.mesh.geometry = refinePatch(patch.base, PATCH, steps);
            patch.steps = steps;
          }
        }
        if (steps > 1) focusRelief(patch.mesh.geometry, PATCH, steps, centerX - a * PATCH, centerZ - b * PATCH);
        patch.mesh.position.set(a * PATCH - this.originX, 0, b * PATCH - this.originZ);
      }
    this.hour = world.state.hour;
    for (const [id, { mesh }] of this.live)
      if (!keep.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        this.live.delete(id);
      }
  }
  dispose() {
    for (const { mesh } of this.live.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.live.clear();
    this.floor.dispose();
    this.reliefShadow.dispose();
    this.scene.remove(this.distant);
    this.distant.geometry.dispose();
    this.distant.material.dispose();
    this.sea.dispose();
  }
}
