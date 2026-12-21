import {
  Color,
  DepthTexture,
  type DirectionalLight,
  HalfFloatType,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  type PerspectiveCamera,
  PlaneGeometry,
  type PointLight,
  type Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget
} from "three";
import { fxaa } from "./fxaa";
import type { Detail, EdgeSmoothing } from "./patterns";

// Submit the scene's shaders together so the driver can work on them in
// parallel. The output target must already be bound for the right colour space.
export function drawScene(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
  if (renderer.info.render.frame === 0) renderer.compile(scene, camera);
  renderer.render(scene, camera);
}

const fullscreen = `
  varying vec2 pos;
  void main() {
    pos=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

const sampling = `
  varying vec2 pos;
  uniform sampler2D colour,depthMap;
  uniform vec2 pixels,clipRange;
  float depthAt(vec2 p){
    float d=texture2D(depthMap,p).x;
    return clipRange.x*clipRange.y/mix(clipRange.y,clipRange.x,d);
  }
  vec2 snapped(vec2 p){return (floor(p/pixels)+.5)*pixels;}
`;

// Screen-space occlusion and diffuse one-bounce irradiance are gathered
// together, in linear light. Each neighbour is a visible source of light.
// Sampling rejects back faces and points across unrelated depth layers.
const gather = `
  ${sampling}
  uniform sampler2D densityMap;
  uniform highp sampler2DShadow sunDepth;
  uniform mat4 clipToView,viewToSun,viewToWorld;
  uniform float focal,clock,haze,quality;
  uniform vec3 sunDir,sunColour,airTint;
  uniform vec4 lampA,lampB;

  vec3 viewAt(vec2 p){
    vec4 ray=clipToView*vec4(p*2.-1.,1.,1.);
    return ray.xyz*(-depthAt(p)/ray.z);
  }
  vec3 face(vec3 dx,vec3 dy){
    vec3 n=cross(dx,dy);
    return n*inversesqrt(max(dot(n,n),1.e-19));
  }
  vec3 slope(vec2 uv,vec3 centre,vec2 off){
    vec3 a=centre-viewAt(uv-off), b=viewAt(uv+off)-centre;
    return abs(a.z)<abs(b.z)?a:b;
  }

  void bounce(vec2 uv,vec3 centre,float jitter,inout vec3 added,inout float transmission){
    float depth=-centre.z;
    if(depth>=26.)return;
    vec2 dx=vec2(pixels.x,0.),dy=vec2(0.,pixels.y);
    vec3 normal=face(slope(uv,centre,dx),slope(uv,centre,dy));
    vec3 radiance=vec3(0.);
    float blocked=0.;
    float angle=jitter*6.283185;
    vec2 dir=vec2(cos(angle),sin(angle));
    // Golden-angle rotation breaks up bands on sloping surfaces.
    mat2 rot=mat2(-.737369,.67549,-.67549,-.737369);
    float taps=mix(8.,15.,quality);
    float radius=clamp(.52*focal/depth,5.,64.);
    for(int i=0;i<15;i++){
      if(float(i)>=taps)break;
      float f=(float(i)+.58)/taps;
      vec2 here=snapped(uv+dir*pixels*(1.36+f*f*radius));
      dir=rot*dir;
      if(any(lessThan(here,pixels))||any(greaterThan(here,1.-pixels)))continue;
      vec3 q=viewAt(here);
      vec3 d=q-centre;
      float d2=dot(d,d);
      if(d2>=.55||d2<1.e-8)continue;
      vec3 toward=d*inversesqrt(d2);
      float receive=max(0.,dot(normal,toward)-.065);
      if(receive<=0.)continue;
      float falloff=1.-smoothstep(.008,.55,d2);
      blocked+=receive*falloff/(1.+d2*19.);
      vec3 emitter=face(viewAt(here+dx)-q,viewAt(here+dy)-q);
      float send=max(0.,dot(emitter,-toward));
      vec3 lit=min(vec3(3.),texture2D(colour,here).rgb);
      radiance+=lit*receive*send*falloff/(.56+6.*d2);
    }
    float fade=1.-smoothstep(12.,26.,depth);
    float ao=clamp(2.75*blocked/taps,0.,.54);
    vec3 receiver=min(vec3(.9),sqrt(max(texture2D(colour,uv).rgb,vec3(.0)))+.14);
    added+=radiance*(2.4*fade/taps)*receiver;
    transmission*=1.-ao*fade;
  }

  float lightAt(vec3 p) {
    // Directional shadow coordinates already include the scale and bias.
    vec3 uvz=(viewToSun*vec4(p,1.)).xyz;
    vec3 edge=min(uvz,1.-uvz);
    float border=min(min(edge.x,edge.y),edge.z);
    if(border<0.)return .62;
    float visibility=texture(sunDepth,vec3(uvz.xy,uvz.z-.00015));
    return mix(.62,visibility,smoothstep(.0,.06,border));
  }
  float lamp(vec4 source,vec3 p){
    vec3 v=source.xyz-p;
    float d2=dot(v,v);
    return source.w*(1.-smoothstep(.0,2.85,d2))/(.033+d2);
  }
  void air(vec3 hit,float jitter,inout vec3 added,inout float transmission){
    float reach=min(length(hit),23.);
    vec3 ray=normalize(hit);
    vec3 worldRay=mat3(viewToWorld)*ray;
    float alignment=max(dot(worldRay,sunDir),0.);
    float phase=.25+.69*pow(alignment,6.)+1.54*pow(alignment,24.);
    float steps=mix(10.,20.,quality);
    float stride=reach/steps;
    vec3 scatter=vec3(.0);
    float visibility=1.;
    for(int i=0;i<20;i++){
      if(float(i)>=steps)break;
      float t=(float(i)+jitter)*stride;
      vec3 samplePos=ray*t;
      vec3 place=(viewToWorld*vec4(samplePos,1.)).xyz;
      vec2 coords=place.xz/32.+place.y*vec2(.009,.015);
      float n=texture2D(densityMap,coords-vec2(.0038,.0015)*clock).g;
      float density=haze*max(.29,.21+n*1.57)*exp(-.21*max(0.,place.y-viewToWorld[3].y));
      float opacity=1.-exp(-stride*density);
      vec3 lit=airTint*.19+sunColour*phase*lightAt(samplePos);
      if(lampA.w>0.)lit+=vec3(1.,.34,.081)*(lamp(lampA,place)+lamp(lampB,place))*.46;
      scatter+=visibility*opacity*lit;
      visibility*=1.-opacity;
    }
    added=added*visibility+scatter;
    transmission*=visibility;
  }

  void main(){
    vec2 uv=snapped(pos);
    vec3 centre=viewAt(uv);
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 added=vec3(0.);
    float transmission=1.;
    bounce(uv,centre,jitter,added,transmission);
    air(centre,jitter,added,transmission);
    gl_FragColor=vec4(added,transmission);
  }
`;

// Four bilinear samples cover a 4x4 block. Extract highlights before building
// the mip chain so a bright window can light its surround without a hard rim.
const highlights = `
  varying vec2 pos;
  uniform sampler2D colour;
  uniform vec2 pixels;
  vec3 bright(vec2 uv){
    vec3 c=texture2D(colour,uv).rgb;
    float peak=max(c.r,max(c.g,c.b));
    float excess=max(0.,peak-.74);
    float energy=excess*excess/(excess+.18);
    return c*(min(2.5,energy)/max(.001,peak));
  }
  void main(){
    vec2 flip=vec2(pixels.x,-pixels.y);
    vec3 sum=bright(pos+pixels)+bright(pos-pixels)+bright(pos+flip)+bright(pos-flip);
    gl_FragColor=vec4(.25*sum,1.);
  }
`;

// Upsample light only from matching depth layers. Full-resolution colour
// never passes through a half-resolution target, preserving leaf silhouettes,
// fine armour and textural detail at high-contrast edges.
const composite = `
  ${sampling}
  #ifndef TONE_MAPPING
    #include <tonemapping_pars_fragment>
  #endif
  uniform sampler2D scatterMap,highlightsMap;
  uniform float quality;
  uniform vec2 grid;
  void tap(vec2 uv,float weight,float depth,inout vec4 light,inout float sum){
    float d=depthAt(snapped(uv));
    float error=(d-depth)/(.012+depth*.026);
    float w=weight/(1.+error*error);
    light+=texture2D(scatterMap,uv)*w;
    sum+=w;
  }
  vec3 bloom(vec2 offset){
    vec3 lit=texture2D(colour,pos+pixels*offset).rgb;
    return min(vec3(2.5),max(vec3(0.),lit-vec3(.85,.71,.68)));
  }
  void main(){
    vec3 raw=texture2D(colour,pos).rgb;
    float d=depthAt(pos);
    vec2 pixel=pos*grid-.5;
    vec2 bl=(floor(pixel)+.5)/grid;
    vec2 f=fract(pixel);
    vec4 light=vec4(.0,.0,.0,.001);
    float total=.001;
    tap(bl,(1.-f.x)*(1.-f.y),d,light,total);
    tap(bl+vec2(1.,0.)/grid,f.x*(1.-f.y),d,light,total);
    tap(bl+vec2(0.,1.)/grid,(1.-f.x)*f.y,d,light,total);
    tap(bl+1./grid,f.x*f.y,d,light,total);
    light/=total;
    raw=raw*light.a+light.rgb;
    if(quality>.5){
      raw+=.11*textureLod(highlightsMap,pos,0.).rgb
          +.10*textureLod(highlightsMap,pos,1.4).rgb
          +.08*textureLod(highlightsMap,pos,2.7).rgb;
    }else{
      vec3 glow=bloom(vec2(1.4,1.4))+bloom(vec2(-1.4,1.4))
        +bloom(vec2(1.4,-1.4))+bloom(vec2(-1.4,-1.4));
      glow+=.55*(bloom(vec2(-4.3,0.))+bloom(vec2(4.3,0.))
        +bloom(vec2(0.,-4.3))+bloom(vec2(0.,4.3)));
      raw+=glow*.042;
    }
    gl_FragColor=vec4(raw,1.);
    #ifdef TONE_MAPPING
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #else
      // Offscreen targets bypass Three's display transform. FXAA needs display luminance.
      gl_FragColor=sRGBTransferOETF(vec4(ACESFilmicToneMapping(raw),1.));
      gl_FragColor.a=dot(gl_FragColor.rgb,vec3(.299,.587,.114));
    #endif
    if(quality>.5){
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      gl_FragColor.rgb+=(grain-.5)/255.;
    }
  }
`;

export class Lighting {
  private readonly target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    samples: 2,
    depthTexture: new DepthTexture(1, 1)
  });
  private readonly scattered = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: false
  });
  private readonly screen = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shared = {
    colour: { value: this.target.texture },
    depthMap: { value: this.target.depthTexture },
    pixels: { value: new Vector2() },
    clipRange: { value: new Vector2() },
    quality: { value: 1 }
  };
  private readonly plane = new PlaneGeometry(2, 2);
  private readonly glow = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthBuffer: false
  });
  private readonly extract = new Mesh(
    this.plane,
    new ShaderMaterial({
      vertexShader: fullscreen,
      fragmentShader: highlights,
      uniforms: { colour: this.shared.colour, pixels: this.shared.pixels },
      depthTest: false,
      depthWrite: false
    })
  );
  private readonly display = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly smooth = new Mesh(
    this.plane,
    new ShaderMaterial({
      vertexShader: fullscreen,
      fragmentShader: fxaa,
      uniforms: {
        image: { value: this.display.texture },
        pixels: this.shared.pixels
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    })
  );
  private readonly copy = new Mesh(
    this.plane,
    new MeshBasicMaterial({ map: this.target.texture, depthTest: false, depthWrite: false })
  );
  private readonly first = new Mesh(
    this.plane,
    new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: fullscreen,
      fragmentShader: gather,
      uniforms: {
        ...this.shared,
        sunDepth: { value: null },
        viewToSun: { value: new Matrix4() },
        viewToWorld: { value: new Matrix4() },
        clipToView: { value: new Matrix4() },
        lampA: { value: new Vector4() },
        lampB: { value: new Vector4() },
        sunDir: { value: new Vector3() },
        sunColour: { value: new Color() },
        airTint: { value: new Color() },
        focal: { value: 1 },
        clock: { value: 0 },
        haze: { value: 0 },
        densityMap: { value: null }
      }
    })
  );
  private readonly finish = new Mesh(
    this.plane,
    new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: fullscreen,
      fragmentShader: composite,
      uniforms: {
        ...this.shared,
        scatterMap: { value: this.scattered.texture },
        highlightsMap: { value: this.glow.texture },
        grid: { value: new Vector2() }
      }
    })
  );
  constructor(
    private readonly noise: Texture,
    private readonly sun: DirectionalLight,
    private readonly lamps: PointLight[],
    renderer: WebGLRenderer
  ) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const counts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null;
    // A float colour target can still support the effects when the driver
    // offers no multisampling for it.
    this.target.samples = counts?.some(n => n >= 2) ? 2 : 0;
  }

  draw(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    detail: Detail,
    time: number,
    haze: number,
    smoothing: EdgeSmoothing = "auto"
  ) {
    const { width, height } = renderer.domElement;
    const effects = detail !== "fast" && width >= 240 && height >= 180;
    const smooth = effects && (smoothing === "auto" ? detail === "high" : smoothing === "on");
    const bloom = effects && detail === "high";
    this.glow.setSize(bloom ? Math.ceil(width / 4) : 1, bloom ? Math.ceil(height / 4) : 1);
    this.display.setSize(smooth ? width : 1, smooth ? height : 1);
    // Keep scene materials linear when changing tiers. Only the final passes change.
    this.target.setSize(width, height);
    renderer.setRenderTarget(this.target);
    drawScene(renderer, scene, camera);
    if (!effects) {
      this.scattered.setSize(1, 1);
      renderer.setRenderTarget(null);
      renderer.render(this.copy, this.screen);
      return false;
    }
    const divisor = detail === "high" ? 2 : 3;
    const w = Math.ceil(width / divisor),
      h = Math.ceil(height / divisor);
    this.scattered.setSize(w, h);
    const { sun, lamps } = this;
    const u = this.first.material.uniforms;
    u.pixels.value.set(1 / width, 1 / height);
    u.clipRange.value.set(camera.near, camera.far);
    u.focal.value = camera.projectionMatrix.elements[5] * height * 0.5;
    u.quality.value = detail === "high" ? 1 : 0;
    u.clock.value = time;
    u.haze.value = haze;
    u.densityMap.value = this.noise;
    u.sunDepth.value = sun.shadow.map?.depthTexture;
    u.viewToWorld.value.copy(camera.matrixWorld);
    u.viewToSun.value.multiplyMatrices(sun.shadow.matrix, camera.matrixWorld);
    u.clipToView.value.copy(camera.projectionMatrixInverse);
    u.sunDir.value.subVectors(sun.position, sun.target.position).normalize();
    u.sunColour.value.copy(sun.color).multiplyScalar(sun.intensity * 0.49);
    u.airTint.value.copy(scene.fog?.color ?? sun.color);
    for (let i = 0; i < 2; i++) {
      const lamp = lamps[i];
      (i ? u.lampB : u.lampA).value.set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.intensity);
    }
    this.finish.material.uniforms.grid.value.set(w, h);
    renderer.setRenderTarget(this.scattered);
    renderer.render(this.first, this.screen);
    if (bloom) {
      renderer.setRenderTarget(this.glow);
      renderer.render(this.extract, this.screen);
    }
    renderer.setRenderTarget(smooth ? this.display : null);
    renderer.render(this.finish, this.screen);
    if (smooth) {
      renderer.setRenderTarget(null);
      renderer.render(this.smooth, this.screen);
    }
    return smooth;
  }
  dispose() {
    this.glow.dispose();
    this.extract.material.dispose();
    this.display.dispose();
    this.smooth.material.dispose();
    this.target.dispose();
    this.scattered.dispose();
    this.plane.dispose();
    this.copy.material.dispose();
    this.first.material.dispose();
    this.finish.material.dispose();
  }
}
