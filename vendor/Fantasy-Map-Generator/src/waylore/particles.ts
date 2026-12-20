import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  type PointLight,
  Points,
  type Scene,
  ShaderMaterial,
  type Texture,
  type Vector3
} from "three";
import { scatter } from "./frontier";
import type { Detail } from "./patterns";

type Source = { x: number; y: number; z: number };
type Weather = { rain: number; temperature: number };
const limit = 3100;
const wrap = (n: number, size: number) => n - size * Math.floor(n / size);
const tau = Math.PI * 2;
const EMBER = 0,
  SMOKE = 1,
  POLLEN = 2,
  RAIN = 3,
  SNOW = 4;

// One reusable transparent draw with depth testing. Analytic trajectories
// recycle particles by age, so large time steps and teleports leave no trail.
export class Particles {
  private readonly xyz = new BufferAttribute(new Float32Array(limit * 3), 3).setUsage(DynamicDrawUsage);
  private readonly data = new BufferAttribute(new Float32Array(limit * 4), 4).setUsage(DynamicDrawUsage);
  private readonly mesh;
  private readonly source = new Float32Array(limit * 4);
  private used = 0;
  constructor(scene: Scene, seed: number, noise: Texture, clock: { value: number }) {
    for (let i = 0; i < this.source.length; i++) this.source[i] = scatter(i, 77, seed + 139);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", this.xyz);
    geometry.setAttribute("particle", this.data);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { noiseTex: { value: noise }, clock, day: { value: 0 }, focal: { value: 1 } },
      vertexShader: `
        uniform float focal;
        attribute vec4 particle;
        varying vec3 state;
        void main(){
          vec4 view=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*view;
          float d=max(.001,-view.z);
          gl_PointSize=clamp(focal*particle.x/d,1.,144.);
          state=particle.yzw;
          state.x*=smoothstep(.15,.63,d)*(1.-smoothstep(11.,21.,d));
        }
      `,
      fragmentShader: `
        uniform sampler2D noiseTex;
        uniform float day,clock;
        varying vec3 state;
        void main(){
          vec2 p=gl_PointCoord*2.-1.;
          float id=state.y, age=state.z;
          float alpha=state.x;
          vec3 tint;
          if(id<.5){
            tint=mix(vec3(8.,2.84,.39),vec3(3.63,.28,.035),age);
            p*=vec2(1.63,.95);
            p.x+=p.y*.24;
          }else if(id<1.5){
            vec2 drift=p*.26+vec2(age*.37,clock*.027);
            vec3 whorl=texture2D(noiseTex,drift).rgb;
            alpha*=smoothstep(.17,.76,whorl.g+whorl.b*.27)*(.87-.57*length(p));
            tint=mix(vec3(.17,.16,.21),vec3(.47,.46,.42),day);
          }else if(id<2.5){
            tint=mix(vec3(2.83,2.04,.37),vec3(1.53,1.31,.75),day);
          }else if(id<3.5){
            p.x=(p.x-p.y*.15)*7.;
            tint=vec3(.49,.65,.84)*(.47+.58*day);
          }else {
            tint=vec3(.76,.85,.95)*(.52+.56*day);
          }
          float r=dot(p,p);
          alpha*=1.-smoothstep(.06,1.,r);
          if(alpha<.003)discard;
          gl_FragColor=vec4(tint,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.mesh = new Points(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    scene.add(this.mesh);
  }
  private spawn(x: number, y: number, z: number, size: number, alpha: number, kind: number, age: number) {
    if (this.used === limit) return;
    this.xyz.setXYZ(this.used, x, y, z);
    this.data.setXYZW(this.used++, size, alpha, kind, age);
  }
  update(
    eye: Vector3,
    seconds: number,
    light: number,
    focal: number,
    detail: Detail,
    lamps: PointLight[],
    chimneys: Source[],
    weather?: Weather
  ) {
    this.used = 0;
    const quality = detail === "high" ? 1 : detail === "balanced" ? 0.64 : 0.35;
    const seed = this.source;
    for (let j = 0; j < lamps.length; j++) {
      const lamp = lamps[j];
      if (lamp.intensity <= 0) continue;
      const p = lamp.position;
      for (let i = 0; i < 28 * quality; i++) {
        const k = i * 4 + j * 120;
        const a = wrap(seed[k] + seconds * (0.51 + seed[k + 1] * 0.57), 1);
        const curl = Math.sin(seed[k + 2] * tau + seconds * 3.6 + a * 3.4);
        this.spawn(
          p.x + (0.026 + 0.11 * a) * curl + 0.088 * a * a,
          p.y - 0.036 + a * (0.39 + seed[k + 1] * 0.52),
          p.z - 0.17 + seed[k + 3] * 0.12 + a * 0.13,
          0.006 + seed[k + 1] * 0.011,
          0.92 * Math.sin(Math.PI * a),
          EMBER,
          a
        );
      }
    }
    for (const p of chimneys) {
      if (this.used > 440 * quality) break;
      const phase = wrap(p.x * 0.42 + p.z * 0.77, 1);
      for (let i = 0; i < 22 * quality; i++) {
        const k = i * 4 + 312;
        const a = wrap(seed[k] + seconds * (0.096 + seed[k + 1] * 0.051) + phase, 1);
        const drift = a * a * (1.3 + seed[k + 2] * 0.74);
        this.spawn(
          p.x + drift + 0.084 * Math.sin(phase * tau + seconds * 1.3 + a * 11) * a,
          p.y + 1.53 * a,
          p.z + 0.38 * drift + 0.13 * a * Math.cos(seed[k + 1] * tau + seconds * 0.92),
          0.184 + 1.02 * a,
          0.21 * (1 - a) * Math.min(1, a * 7),
          SMOKE,
          a
        );
      }
    }
    const rain = weather?.rain ?? 0;
    const snow = weather !== undefined && weather.temperature < 0;
    const count = rain > 0 ? Math.min(2330, 395 + rain * 98200) : 415;
    for (let i = 0; i < count * quality; i++) {
      const k = i * 4;
      const phase = seed[k + 3];
      const drift = seconds * (rain ? (snow ? 0.12 : 0.57) : 0.043);
      const x = wrap(seed[k] * 16 + drift - eye.x, 16) - 8;
      const z = wrap(seed[k + 2] * 16 + drift * 0.33 - eye.z, 16) - 8;
      const height = seed[k + 1] * 7;
      if (rain) {
        const dy = wrap(height - seconds * (snow ? 0.32 + 0.14 * phase : 3.83 + 1.53 * phase) - eye.y, 7) - 3.5;
        this.spawn(
          eye.x + x,
          eye.y + dy,
          eye.z + z,
          snow ? 0.011 + 0.018 * phase : 0.09 + 0.053 * phase,
          snow ? 0.61 : 0.32,
          snow ? SNOW : RAIN,
          phase
        );
      } else {
        const dy = wrap(height - eye.y, 4) - 2;
        const dance = seconds * (0.71 + phase) + seed[k] * tau;
        const glitter = (0.5 + 0.5 * Math.sin(dance)) ** 4;
        this.spawn(
          eye.x + x,
          eye.y + dy + 0.18 * Math.sin(dance * 0.51),
          eye.z + z + 0.19 * Math.cos(dance),
          0.007 + 0.011 * phase,
          (0.1 + 0.68 * glitter) * (0.92 - light * 0.52),
          POLLEN,
          phase
        );
      }
    }
    this.mesh.material.uniforms.focal.value = focal;
    this.mesh.material.uniforms.day.value = light;
    this.mesh.geometry.setDrawRange(0, this.used);
    for (const attr of [this.xyz, this.data]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.used * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
