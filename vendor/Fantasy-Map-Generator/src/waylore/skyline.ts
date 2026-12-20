import {
  BackSide,
  Color,
  type DirectionalLight,
  Mesh,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3
} from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { art } from "./landscape";

// Two HDR panoramas share a horizon. Use the mountain range at low elevations
// and restore the sunset clouds overhead. Fog blends into the streamed ground.
export class Skyline {
  private readonly sky;
  private mountains?: Texture;
  private disposed = false;
  constructor(scene: Scene, seed: number, noise: Texture, clock: { value: number }) {
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        panorama: { value: null },
        ranges: { value: null },
        mist: { value: new Color() },
        day: { value: 0 },
        source: { value: new Vector3() },
        clouds: { value: noise },
        clock,
        sunHue: { value: new Color() },
        storm: { value: 0 },
        phase: { value: (seed % 181) / 181 }
      },
      vertexShader: `
        varying vec3 direction;
        void main(){
          direction=position;
          vec4 point=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
          gl_Position=point.xyww;
        }
      `,
      fragmentShader: `
        varying vec3 direction;
        uniform sampler2D panorama,ranges;
        uniform vec3 mist;
        uniform float day,phase,clock,storm;
        uniform vec3 source,sunHue;
        uniform sampler2D clouds;
        void main(){
          vec3 d=normalize(direction);
          float lon=atan(d.z,d.x)*.15915494+.5;
          float lat=asin(clamp(d.y,-1.,1.))*.31830989;
          vec3 sky=texture2D(panorama,vec2(fract(lon+.207),lat+.5)).rgb;
          vec3 peaks=texture2D(ranges,vec2(fract(lon+phase),lat*1.21+.537)).rgb;
          vec3 dusk=mix(vec3(.067,.105,.236),vec3(.92,.95,1.01),day);
          sky*=dusk;
          peaks*=dusk*vec3(.68,.72,.81);
          vec3 view=mix(peaks,sky,smoothstep(.115,.27,d.y));
          view=view/(view+vec3(.79));
          // Broad moving cloud shadows, a veiled disc and forward halo all
          // share the direction of the shadow-casting sun or moon.
          vec2 cloudUv=d.xz/(max(.0,d.y)+.23)*.17;
          cloudUv-=clock*vec2(.0013,.00056);
          vec3 vapour=texture2D(clouds,cloudUv).rgb;
          float veil=smoothstep(.25,.86,.78*vapour.g+.24*vapour.b+.36*storm);
          view=mix(view,view*vec3(.69,.76,.92),veil*(.37+.48*storm));
          float arc=length(source-d);
          float glint=1.-smoothstep(.011,.014,arc);
          float halo=.51*exp(-arc*6.1)+1.67*exp(-arc*36.);
          float illumination=(.24+.76*smoothstep(.1,.43,day))*(1.-.85*veil);
          view+=sunHue*illumination*(halo+6.*glint);
          gl_FragColor=vec4(mix(mist,view,smoothstep(-.014,.108,d.y)),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.sky = new Mesh(new SphereGeometry(94, 48, 26), material);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 999;
    this.sky.visible = false;
    scene.add(this.sky);
    new HDRLoader().load(`${art}alps.hdr`, texture => {
      if (this.disposed) texture.dispose();
      else this.mountains = texture;
    });
  }
  update(position: Vector3, env: Texture | undefined, day: number, fog: Color, sun: DirectionalLight, storm: boolean) {
    if (!env) return;
    this.sky.position.copy(position);
    this.sky.visible = true;
    const u = this.sky.material.uniforms;
    u.panorama.value = env;
    u.ranges.value = this.mountains ?? env;
    u.day.value = day;
    u.source.value.subVectors(sun.position, sun.target.position).normalize();
    u.sunHue.value.copy(sun.color);
    u.storm.value = storm ? 1 : 0;
    u.mist.value.copy(fog);
  }
  dispose() {
    this.disposed = true;
    this.mountains?.dispose();
    this.sky.removeFromParent();
    this.sky.material.dispose();
    this.sky.geometry.dispose();
  }
}
