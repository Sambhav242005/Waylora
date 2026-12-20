import {
  Box3,
  DataTexture,
  Frustum,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  type Scene,
  type Texture,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget
} from "three";
import type { Frontier } from "./frontier";
import type { Detail } from "./patterns";

const SIZE = 96;
const saturate = (n: number) => Math.max(0, Math.min(1, n));
const byte = (n: number) => Math.round(255 * saturate(n));

// Channel RG carries the two components of the current. The coastal
// gradient steers it along the bank. B holds signed bed elevation and A
// marks breaking water. All samples are tied to absolute tile centres.
export function currentField(field: Frontier, x0: number, z0: number, bytes: Uint8Array) {
  const stride = SIZE + 2,
    heights = new Float32Array(stride * stride);
  const visible = new Uint8Array((SIZE / 8) ** 2);
  for (let z = -1; z <= SIZE; z++)
    for (let x = -1; x <= SIZE; x++) heights[(z + 1) * stride + x + 1] = field.at(x + x0, z + z0).height;
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      const index = (z + 1) * stride + x + 1,
        h = heights[index];
      const dx = heights[index + 1] - heights[index - 1],
        dz = heights[index + stride] - heights[index - stride];
      const slope = Math.hypot(dx, dz);
      const edge = 1 / (slope + 0.22);
      const u = x + x0,
        v = z + z0;
      const tide = 0.32 * Math.sin(0.22 * u - 0.09 * v) + 0.17 * Math.sin(0.31 * v);
      const k = (z * SIZE + x) * 4;
      bytes[k] = byte(0.5 + (0.31 + tide * 0.44 - dz * edge * 0.49) * 0.5);
      bytes[k + 1] = byte(0.5 + (0.08 - tide + dx * edge * 0.53) * 0.5);
      bytes[k + 2] = byte(0.5 - h * 0.45);
      bytes[k + 3] = byte(slope * 1.6);
      if (h <= 0) visible[(z >> 3) * (SIZE / 8) + (x >> 3)] = 1;
    }
  return visible;
}

// Reflect the eye, forward and up vectors. The third row makes y=0
// the reflected camera's oblique near plane so submerged hills cannot
// occlude trees, people or the sky. Keep off-axis portrait projections.
export function mirrorView(camera: PerspectiveCamera, mirror: PerspectiveCamera, vp: Matrix4) {
  camera.updateMatrixWorld();
  const forward = camera.getWorldDirection(new Vector3());
  const eye = mirror.position.copy(camera.position);
  eye.y = -eye.y;
  forward.y = -forward.y;
  mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  mirror.up.y = -mirror.up.y;
  mirror.lookAt(forward.add(eye));
  mirror.updateMatrixWorld();
  mirror.near = camera.near;
  mirror.far = camera.far;
  const m = mirror.projectionMatrix.copy(camera.projectionMatrix);
  const plane = new Plane(new Vector3(0, 1, 0), 0.003).applyMatrix4(mirror.matrixWorldInverse);
  const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const far = new Vector4(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
  const divisor = clip.dot(far);
  if (divisor < 1e-5) return false;
  clip.multiplyScalar(2 / divisor);
  const e = m.elements;
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
  mirror.projectionMatrixInverse.copy(m).invert();
  vp.multiplyMatrices(m, mirror.matrixWorldInverse);
  return true;
}

// Two phase-shifted samples crossfade before their offsets wrap. This
// advects fine ripples without continuously stretching the noise texture.
const waveNormals = `
  vec2 uvFlow=(swell-currentOrigin)/${SIZE}.;
  vec4 flow=texture2D(flowMap,clamp(uvFlow,vec2(.0053),vec2(.9947)));
  float t=worldSeconds;
  vec2 velocity=(flow.rg*2.-1.)*vec2(.26,.43);
  vec2 phase=fract(vec2(.0,.5)+t*.137);
  float blend=abs(phase.x*2.-1.);
  // All wavelengths close on the 2048-tile floating-origin interval.
  vec2 waves=swell*vec2(.25,.5625);
  vec2 phaseCoords=swell*(6.28318530718/2048.);
  vec3 p0=texture2D(noiseTex,waves-velocity*phase.x).rgb;
  vec3 p1=texture2D(noiseTex,waves-velocity*phase.y+vec2(.26,.79)).rgb;
  vec3 wind=mix(p0,p1,blend);
  float depth=length(vViewPosition);
  float fade=1.-smoothstep(5.,28.,depth);
  float swellA=sin(dot(phaseCoords,vec2(848.,3683.))+wind.r*3.1-t*1.36);
  float swellB=sin(dot(phaseCoords,vec2(-1532.,2803.))+wind.b*4.3+t*1.88);
  vec2 ripple=(wind.rg-.5)*vec2(.13,.22)+vec2(swellA-swellB,swellA+swellB)*vec2(.018,.026);
  vec2 offset=swell-feet.xz;
  float dist=length(offset);
  float wake=0.;
  if(dist<5.){
    for(int i=0;i<8;i++){
      vec4 trail=rings[i];
      float age=t-trail.z;
      if(age>=2.1||trail.w<=0.)continue;
      vec2 rel=swell-trail.xy-velocity*age*.43;
      float waveDist=length(rel);
      float crest=waveDist-.068-age*.49+(wind.r-.5)*.086;
      float falloff=(1.-smoothstep(.04,.29,abs(crest)))*(1.-smoothstep(.03,2.1,age))*trail.w;
      float wave=cos(crest*25.+wind.g*1.7)*falloff;
      ripple+=.09*rel*wave/max(waveDist,.053);
      wake+=max(.0,wave)*smoothstep(.13,.67,wind.b);
    }
  }
  ripple*=.4+.6*fade;
  normal=normalize(mat3(viewMatrix)*vec3(ripple.x,1.,ripple.y));
  float shallow=1.-smoothstep(.49,.69,flow.b);
  float lace=sin(flow.b*118.+t*2.+wind.g*8.);
  float breaking=(1.-smoothstep(.48,.56,flow.b))*smoothstep(.48,.81,wind.b+.18*lace);
  float foam=clamp(breaking*(.17+.83*flow.a)+wake*.29,0.,1.)*fade;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.073,.163,.146),shallow);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.48,.56,.55),foam);
`;
const mirrorBlend = `
  if(reflectAmount>0.){
    vec4 projected=mirrorVP*vec4(swell.x,0.,swell.y,1.);
    vec2 uv=projected.xy/projected.w*.5+.5;
    vec2 viewWarp=(mat3(viewMatrix)*vec3(ripple.x,0.,ripple.y)).xz;
    vec2 distorted=uv+viewWarp*vec2(.092,.21)*(.47+.53*fade);
    vec2 seam=min(distorted,1.-distorted);
    float within=smoothstep(.0,.048,min(seam.x,seam.y));
    vec3 image=texture2D(reflection,clamp(distorted,vec2(.002),vec2(.998))).rgb;
    float fresnel=.04+.96*pow(1.-max(.0,dot(normal,normalize(vViewPosition))),5.);
    float reflectivity=mix(.22,.91,fresnel)*(1.-.81*foam);
    vec3 reflected=image*vec3(.91,.99,1.)+totalSpecular*.16;
    outgoingLight=mix(outgoingLight,reflected,within*reflectivity*reflectAmount);
  }
  #include <opaque_fragment>
`;
export class Water {
  private readonly mirror = new PerspectiveCamera();
  private readonly rings = Array.from({ length: 8 }, () => new Vector4(0, 0, 0, 0));
  private cursor = 0;
  private readonly vp = new Matrix4();
  private readonly frustum = new Frustum();
  private readonly bytes = new Uint8Array(SIZE * SIZE * 4);
  private readonly flow = new DataTexture(this.bytes, SIZE, SIZE);
  private readonly origin = new Vector2();
  private readonly blocks: Box3[] = [];
  private target?: WebGLRenderTarget;
  private readonly reflection = { value: null as Texture | null };
  private readonly amount = { value: 0 };
  private readonly matrix = new Matrix4();
  private x0 = NaN;
  private z0 = NaN;
  readonly mesh;
  constructor(
    private readonly field: Frontier,
    noise: Texture,
    private readonly clock: { value: number },
    private readonly feet: Vector3
  ) {
    this.flow.minFilter = this.flow.magFilter = LinearFilter;
    const material = new MeshStandardMaterial({ color: "#234650", roughness: 0.235, metalness: 0.17 });
    material.onBeforeCompile = s => {
      Object.assign(s.uniforms, {
        noiseTex: { value: noise },
        flowMap: { value: this.flow },
        worldSeconds: clock,
        feet: { value: feet },
        rings: { value: this.rings },
        currentOrigin: { value: this.origin },
        reflection: this.reflection,
        mirrorVP: { value: this.vp },
        reflectAmount: this.amount
      });
      s.vertexShader = `varying vec2 swell;\n${s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n swell=(modelMatrix*vec4(position,1.)).xz;"
      )}`;
      s.fragmentShader = `
        uniform sampler2D noiseTex,flowMap,reflection;
        uniform vec2 currentOrigin;
        uniform mat4 mirrorVP;
        uniform float worldSeconds,reflectAmount;
        uniform vec3 feet;
        uniform vec4 rings[8];
        varying vec2 swell;
        ${s.fragmentShader
          .replace("#include <normal_fragment_maps>", waveNormals)
          .replace("#include <opaque_fragment>", mirrorBlend)}`;
    };
    this.mesh = new Mesh(new PlaneGeometry(640, 640), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
  }
  update(x: number, z: number, originX: number, originZ: number) {
    const a = Math.floor(x / 16) * 16 - 40,
      b = Math.floor(z / 16) * 16 - 40;
    if (a === this.x0 && b === this.z0) return;
    this.x0 = a;
    this.z0 = b;
    this.origin.set(a - originX, b - originZ);
    this.mesh.position.set(this.origin.x + SIZE / 2, 0, this.origin.y + SIZE / 2);
    const sea = currentField(this.field, a, b, this.bytes);
    this.flow.needsUpdate = true;
    this.blocks.length = 0;
    for (let i = 0; i < sea.length; i++)
      if (sea[i]) {
        const u = this.origin.x + (i % (SIZE / 8)) * 8,
          v = this.origin.y + Math.floor(i / (SIZE / 8)) * 8;
        this.blocks.push(new Box3(new Vector3(u - 1, -0.02, v - 1), new Vector3(u + 9, 0.02, v + 9)));
      }
  }
  // Leave crests at successive stroke positions. Old waves drift downstream
  // and dissipate independently after the swimmer stops or leaves the water.
  private disturb() {
    const { x, y, z } = this.feet;
    const last = this.rings[this.cursor];
    const moved = Math.hypot(last.x - x, last.y - z);
    if (moved > 6) for (const r of this.rings) r.w = 0;
    if (y > 0) return;
    const elapsed = this.clock.value - last.z;
    if (last.w > 0 && elapsed < (moved > 0.088 ? 0.24 : 1.26)) return;
    this.cursor = (this.cursor + 1) % this.rings.length;
    this.rings[this.cursor].set(x, z, this.clock.value, last.w === 0 || moved > 0.088 ? 1 : 0.22);
  }
  reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, detail: Detail) {
    this.disturb();
    this.amount.value = 0;
    if (detail === "fast" || camera.position.y <= 0.02 || !this.blocks.length) return;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    let nearest = Infinity;
    for (const bounds of this.blocks)
      if (this.frustum.intersectsBox(bounds)) {
        nearest = Math.min(nearest, bounds.distanceToPoint(camera.position));
      }
    if (nearest > 37 || !mirrorView(camera, this.mirror, this.vp)) return;
    const { width, height } = renderer.domElement;
    const ratio =
      detail === "high" ? Math.min(0.55, 900 / Math.max(width, height)) : Math.min(0.34, 560 / Math.max(width, height));
    if (!this.target)
      this.target = new WebGLRenderTarget(1, 1, {
        type: renderer.extensions.has("EXT_color_buffer_float") ? HalfFloatType : UnsignedByteType
      });
    this.target.setSize(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
    const previous = renderer.getRenderTarget();
    const auto = renderer.shadowMap.autoUpdate;
    this.mesh.visible = false;
    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, this.mirror);
      this.reflection.value = this.target.texture;
      this.amount.value = saturate((37 - nearest) / 12);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = auto;
      this.mesh.visible = true;
    }
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
    this.flow.dispose();
    this.target?.dispose();
  }
}
