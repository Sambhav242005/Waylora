import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  type Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type Scene,
  Shape,
  SphereGeometry,
  Texture,
  TorusGeometry
} from "three";
import type { VistaAssets } from "./art";
import { pitch, type Region, regionAt, regions } from "./blueprint";
import { type Frontier, plot, scatter } from "./frontier";
import type { Landscape, Materials } from "./landscape";
import { Provisions } from "./provisions";
import { frontage } from "./scenery";
import type { WorldSimulation } from "./simulation";
import { COLUMNS, cellAt, inside } from "./terrain";
import { Instances } from "./wildlife";

const sides = [-1, 1];
const granite = "#888c91",
  ash = "#6a6962",
  rim = "#b0ac99",
  roof = "#687584",
  timber = "#594333";

// Object-space distance to the second closest face gives the actual edge,
// even on long beams and rotated trim. Vary the chipped band with stone
// grain and expose a smoother, lighter surface at worn corners.
function weatherEdges(s: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0], maps: Materials) {
  s.uniforms.wearMap = { value: maps.noise };
  const vary = "varying vec3 localCorner,objectSpan;\n";
  s.vertexShader =
    vary +
    s.vertexShader.replace(
      "#include <begin_vertex>",
      `
    #include <begin_vertex>
    localCorner=position;
    objectSpan=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
  `
    );
  s.fragmentShader = `${vary}uniform sampler2D wearMap;\n${s.fragmentShader
    .replace(
      "#include <color_fragment>",
      `
      #include <color_fragment>
      vec3 gap=max(vec3(0.),.5-abs(localCorner))*objectSpan;
      #ifdef ROUND_TOWER
        float rim=abs(length(localCorner.xz)-(.51-.02*localCorner.y))*objectSpan.x;
        float lip=max(gap.y,rim);
      #else
        float lip=min(max(gap.x,gap.y),min(max(gap.x,gap.z),max(gap.y,gap.z)));
      #endif
      vec4 grit=texture2D(wearMap,vMapUv*.76);
      #ifdef TIMBER
        float band=.0043;
        vec3 rawWood=vec3(.18,.10,.041);
      #else
        float band=.013;
        vec3 rawWood=vec3(.265,.24,.21);
      #endif
      float flake=clamp(.06+grit.a*.35+grit.b*1.17,0.,1.);
      float wear=(1.-smoothstep(.0,band*(.32+flake*1.26),lip))*flake;
      wear*=1.-smoothstep(band,band*6.,fwidth(lip));
      diffuseColor.rgb*=.87+.28*grit.r;
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.33+rawWood*.44,wear);
    `
    )
    .replace(
      "#include <roughnessmap_fragment>",
      "#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.52,wear);"
    )}`;
}
function beams(maps: Materials) {
  const material = new MeshStandardMaterial({
    map: maps.texture("weathered_planks_diff"),
    normalMap: maps.texture("weathered_planks_nor_gl"),
    color: new Color().setScalar(4.61),
    roughness: 0.78
  });
  material.defines = { TIMBER: 1 };
  material.onBeforeCompile = s => {
    weatherEdges(s, maps);
  };
  return material;
}

function masonry(maps: Materials, round = false) {
  const m = new MeshStandardMaterial({
    map: maps.texture("medieval_blocks_02_diff"),
    normalMap: maps.texture("medieval_blocks_02_nor_gl"),
    roughness: 0.86
  });
  // World-scale stone courses stay aligned between adjoining buttresses.
  if (round) m.defines = { ROUND_TOWER: 1 };
  m.onBeforeCompile = s => {
    weatherEdges(s, maps);
    s.vertexShader = s.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
      vec3 axis=abs(normalize(mat3(instanceMatrix)*normal));
      vec2 stone=axis.y>.7 ? p.xz : vec2(axis.x>axis.z?p.z:p.x,p.y);
      #ifdef ROUND_TOWER
        if(axis.y < .7) stone=vec2(uv.x*max(1.,floor(length(instanceMatrix[0].xyz)*5.718))/1.82,p.y);
      #endif
      vMapUv=stone*1.82; vNormalMapUv=vMapUv;
    `
    );
  };
  return m;
}

function roofTiles(maps: Materials, spire: boolean) {
  const m = new MeshStandardMaterial({
    map: maps.texture("roof_slates_03_diff"),
    normalMap: maps.texture("roof_slates_03_nor_gl"),
    color: new Color().setScalar(4.75),
    roughness: 0.72
  });
  if (spire) m.defines = { SPIRE: 1 };
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      #ifdef SPIRE
        vMapUv=uv*vec2(6.,4.);
      #else
        float slope=instanceMatrix[0].y<0.?-1.:1.;
        float spanX=length(instanceMatrix[0].xyz),spanZ=length(instanceMatrix[2].xyz);
        vMapUv=vec2(position.z*spanZ,slope*position.x*spanX)*1.42;
        if(abs(normal.y)<.5) vMapUv=vec2(uv.x*2.,uv.y*.043);
      #endif
      vNormalMapUv=vMapUv;
    `
    );
  };
  return m;
}
function casement() {
  const m = new MeshBasicMaterial({ side: DoubleSide });
  m.defines = { USE_UV: 1 };
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <color_fragment>",
      `
      #include <color_fragment>
      vec2 p=vUv-.5;
      vec2 grid=vec2(p.x+p.y,p.x-p.y)*vec2(4.,5.);
      vec2 lead=abs(fract(grid)-.5);
      float pane=1.-smoothstep(.421,.5,max(lead.x,lead.y));
      float edge=1.-pow(2.*max(abs(p.x),abs(p.y)),5.);
      diffuseColor.rgb*=vec3(1.63,1.15,.68)*(.29+pane*.94)*(.27+edge*.91)*(.93-p.y*.48);
    `
    );
  };
  return m;
}
function fire(clock: { value: number }) {
  const m = new MeshBasicMaterial({ color: new Color().setRGB(2.1, 1.4, 0.75) });
  m.onBeforeCompile = s => {
    s.uniforms.seconds = clock;
    s.vertexShader = `uniform float seconds;\n${s.vertexShader.replace(
      "#include <begin_vertex>",
      `
      #include <begin_vertex>
      float up=position.y+.5;
      float phase=seconds*8.+instanceMatrix[3].x*4.;
      transformed.xz*=1.-.94*up;
      transformed.y*=1.+.27*up*(sin(phase)+.26*sin(phase*2.86));
      transformed.x+=up*up*(.28*sin(phase*1.28-up*3.7)+.13*sin(phase*3.17-up*6.));
    `
    )}`;
  };
  return m;
}
function release(root: Group) {
  root.traverse(obj => {
    if (!(obj instanceof Mesh)) return;
    obj.geometry.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      for (const tex of Object.values(mat)) if (tex instanceof Texture) tex.dispose();
      mat.dispose();
    }
  });
  root.removeFromParent();
}

export class Architecture {
  readonly chimneys: { x: number; y: number; z: number }[] = [];
  private readonly wall;
  private readonly lime;
  private readonly drum;
  private readonly gable;
  private readonly spire;
  private readonly wood;
  private readonly slate;
  private readonly lamp;
  private readonly glass;
  private readonly metal;
  private readonly wheels;
  private readonly canopy;
  private readonly banners;
  private readonly batches;
  private readonly provisions: Provisions;
  private gate?: Group;
  private disposed = false;

  constructor(
    scene: Scene,
    private readonly field: Frontier,
    maps: Materials,
    clock: { value: number },
    assets: VistaAssets
  ) {
    this.provisions = new Provisions(scene, clock, assets);
    this.wall = new Instances(scene, new BoxGeometry(), masonry(maps), 6500);
    const limewash = () => {
      const material = new MeshStandardMaterial({
        map: maps.texture("plastered_wall_diff"),
        normalMap: maps.texture("plastered_wall_nor_gl"),
        roughness: 0.91
      });
      material.onBeforeCompile = shader => {
        // Fade limewash near the floor and under overhanging eaves. Measure from
        // the top since the hidden foundations extend down into sloping land.
        shader.vertexShader = `varying float belowEaves;\n${shader.vertexShader.replace(
          "#include <uv_vertex>",
          `
          #include <uv_vertex>
          vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
          vec3 axis=abs(normalize(mat3(instanceMatrix)*normal));
          belowEaves=(.5-position.y)*length(instanceMatrix[1].xyz);
          vMapUv=vec2(axis.x>axis.z?p.z:p.x,p.y)*1.17;
          vNormalMapUv=vMapUv;
        `
        )}`;
        shader.fragmentShader = `varying float belowEaves;\n${shader.fragmentShader.replace(
          "#include <map_fragment>",
          `
          #include <map_fragment>
          float ash=smoothstep(.04,.35,belowEaves);
          diffuseColor.rgb*=mix(vec3(.38,.34,.33),vec3(1.04,1.,.97),ash);
        `
        )}`;
      };
      return material;
    };
    this.lime = new Instances(scene, new BoxGeometry(), limewash(), 1300);
    const gable = new Shape();
    gable.moveTo(-0.5, 0);
    gable.lineTo(0.5, 0);
    gable.lineTo(0, 1);
    gable.closePath();
    this.gable = new Instances(
      scene,
      new ExtrudeGeometry(gable, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5),
      limewash(),
      900
    );
    this.drum = new Instances(scene, new CylinderGeometry(0.5, 0.52, 1, 28), masonry(maps, true), 1550);
    this.spire = new Instances(scene, new ConeGeometry(0.5, 1, 24), roofTiles(maps, true), 180);
    this.wood = new Instances(scene, new BoxGeometry(), beams(maps), 8300);
    this.slate = new Instances(scene, new BoxGeometry(), roofTiles(maps, false), 2300);
    this.lamp = new Instances(scene, new SphereGeometry(0.5, 10, 8), fire(clock), 1400, false);
    this.glass = new Instances(scene, new PlaneGeometry(), casement(), 1900, false);
    this.metal = new Instances(
      scene,
      new CylinderGeometry(0.5, 0.5, 1, 12),
      new MeshStandardMaterial({ metalness: 0.6, roughness: 0.33 }),
      800
    );
    this.wheels = new Instances(
      scene,
      new TorusGeometry(0.5, 0.045, 7, 26),
      new MeshStandardMaterial({ roughness: 0.68, metalness: 0.28 }),
      8
    );
    this.canopy = new Instances(
      scene,
      new CylinderGeometry(0.5, 0.5, 1, 18, 1, false, -Math.PI / 2, Math.PI),
      new MeshStandardMaterial({ roughness: 0.9, side: DoubleSide }),
      5
    );
    const cloth = new MeshStandardMaterial({ side: DoubleSide });
    cloth.defines = { USE_UV: 1 };
    cloth.onBeforeCompile = s => {
      s.uniforms.wind = clock;
      s.fragmentShader = s.fragmentShader.replace(
        "#include <color_fragment>",
        `
        #include <color_fragment>
        vec2 pos=vUv-.5;pos.y*=3.86;
        float edge=1.-smoothstep(.006,.018,abs(abs(pos.x)-.431));
        float ring=1.-smoothstep(.015,.032,abs(length(pos)-.261));
        float star=1.-smoothstep(.012,.023,abs(abs(pos.x)+abs(pos.y)*.41-.175));
        float clothGrain=.91+.07*sin(vUv.x*422.)*cos(vUv.y*621.);
        float hem=1.-smoothstep(.018,.04,abs(abs(pos.y)-1.824));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.74,.412,.086),max(max(edge,ring),max(star,hem)))*clothGrain;
      `
      );
      s.vertexShader = `uniform float wind;\n${s.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        transformed.z+=(1.-uv.y)*.1*sin(uv.y*7.+wind*1.5)+.036*sin(uv.x*19.+uv.y*3.);
        transformed.y-=.13*(1.-uv.y)*abs(uv.x-.5);
      `
      )}`;
    };
    this.banners = new Instances(scene, new PlaneGeometry(1, 1, 15, 12), cloth, 120);
    this.batches = [
      this.wall,
      this.lime,
      this.gable,
      this.drum,
      this.spire,
      this.wood,
      this.slate,
      this.lamp,
      this.glass,
      this.metal,
      this.canopy,
      this.wheels,
      this.banners
    ];
    void assets.gate.then(model => {
      if (!model) return;
      if (this.disposed) {
        release(model.scene);
        return;
      }
      this.gate = model.scene;
      this.gate.scale.setScalar(0.58);
      this.gate.visible = false;
      this.gate.traverse(child => {
        child.castShadow = true;
        child.receiveShadow = true;
      });
      scene.add(this.gate);
    });
  }

  private wagon(x: number, y: number, z: number, angle: number, waiting: boolean) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const timber = (dx: number, dy: number, dz: number, w: number, h: number, d: number, tint: string, pitch = 0) =>
      this.wood.add(x + c * dx + s * dz, y + dy, z - s * dx + c * dz, w, h, d, tint, angle, pitch);
    const dark = "#573823",
      oak = "#af7951";
    timber(0, 0.141, 0, 0.32, 0.042, 0.539, dark);
    this.canopy.add(x, y + 0.304, z, 0.333, 0.354, 0.494, waiting ? "#b65b41" : "#dfc59c", angle, -Math.PI / 2);
    for (const row of [-0.23, -0.076, 0.076, 0.23])
      this.canopy.add(x + s * row, y + 0.303, z + c * row, 0.344, 0.37, 0.014, dark, angle, -Math.PI / 2);
    for (const axle of [-0.169, 0.169]) {
      timber(0, 0.105, axle, 0.42, 0.03, 0.028, dark);
      for (const side of sides) {
        const dx = 0.188 * side;
        const u = x + c * dx + s * axle,
          v = z - s * dx + c * axle;
        this.wheels.add(u, y + 0.106, v, 0.205, 0.205, 0.36, "#35291f", angle + Math.PI / 2);
        this.metal.add(u, y + 0.106, v, 0.038, 0.053, 0.038, "#896348", angle, 0, Math.PI / 2);
        for (let j = 0; j < 5; j++) timber(dx, 0.106, axle, 0.012, 0.012, 0.2, oak, (j * Math.PI) / 5);
        timber(0.152 * side, 0.234, axle, 0.019, 0.202, 0.026, dark);
      }
    }
    for (const side of sides) {
      for (let j = 0; j < 4; j++) {
        timber(0.142 * side, 0.173 + j * 0.038, 0, 0.019, 0.036, 0.528, oak);
        timber(0, 0.173 + j * 0.038, 0.254 * side, 0.284, 0.036, 0.017, oak);
      }
      timber(0.103 * side, 0.122, 0.377, 0.022, 0.023, 0.396, dark, 0.09);
    }
  }

  private tower(x: number, y: number, z: number, size: number, height: number, capped: boolean, region?: Region) {
    const style = region && regions[region];
    const stone = style?.wall ?? granite;
    const tiles = style?.roof ?? roof;
    if (region === "dunes" || region === "haunted") capped = false;
    const top = y + height;
    this.drum.add(x, y + (height - 1) / 2, z, size, height + 1, size, stone);
    for (const [h, d, w] of [
      [0.16, 0.42, 1.15],
      [0.48, 0.096, 1.11],
      [height * 0.56, 0.081, 1.043],
      [height - 0.23, 0.084, 1.12],
      [height - 0.08, 0.17, 1.18]
    ]) {
      this.drum.add(x, y + h, z, size * w, d, size * w, h < 0.2 ? ash : rim);
    }
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6,
        s = Math.sin(a),
        c = Math.cos(a);
      this.wall.add(x + s * size * 0.5, top - 0.25, z + c * size * 0.5, 0.102, 0.21, 0.163, ash, a);
      if (!capped)
        this.wall.add(x + s * size * 0.49, top + 0.135, z + c * size * 0.49, size * 0.17, 0.29, 0.186, stone, a);
      if (k % 2) continue;
      for (const fraction of [0.36, 0.76]) {
        const px = x + s * size * 0.522,
          pz = z + c * size * 0.522;
        this.glass.add(px, y + height * fraction, pz, 0.136, 0.44, 0.1, "#120f0c", a);
        this.glass.add(px + s * 0.011, y + height * fraction, pz + c * 0.011, 0.049, 0.34, 0.1, "#ffbe65", a);
        this.wall.add(px, y + height * fraction - 0.218, pz, 0.195, 0.052, 0.14, rim, a);
      }
    }
    if (region === "winter" || region === "dunes") {
      this.drum.add(x, top, z, size * 1.22, 0.096, size * 1.22, tiles);
    }
    if (region === "crystal") {
      for (let i = -1; i <= 1; i++)
        this.spire.add(
          x + size * i * 0.28,
          top + size * 0.42,
          z,
          size * 0.39,
          size * (i === 0 ? 1.88 : 1.1),
          size * 0.39,
          "#67defa",
          0,
          0,
          -i * 0.24
        );
    }
    if (capped) {
      this.spire.add(x, top + size * 0.93, z, size * 1.37, size * 1.9, size * 1.37, tiles);
      this.spire.add(x, top + size * 0.22, z, size * 1.53, size * 0.52, size * 1.53, tiles);
      this.metal.add(x, top + size * 1.94, z, 0.024, 0.42, 0.024, "#b99449");
    }
  }
  private keep(x: number, y: number, z: number, region?: Region) {
    const style = region && regions[region];
    const stone = style?.wall ?? granite;
    const tiles = style?.roof ?? roof;
    if (region) {
      // Support the gate and outer walls on steep banks and island shores.
      const depth = Math.max(1.25, y + 0.7);
      this.wall.add(x, y - depth * 0.5 - 0.12, z - 2.49, 7.75, depth, 4.54, stone);
      this.wall.add(x, y - depth * 0.5 - 0.06, z - 0.37, 4.26, depth, 0.85, stone);
      for (const side of sides) this.drum.add(x + side * 1.63, y - depth * 0.5, z - 0.06, 1.14, depth, 1.14, stone);
    }
    // Rear hall, wall walks and flanking turrets enclose a 42 m bailey.
    this.wall.add(x, y + 1.28, z - 3.45, 4.12, 5.3, 2.09, stone);
    this.wall.add(x, y + 3.91, z - 3.45, 4.31, 0.19, 2.25, rim);
    this.wall.add(x, y + 2.92, z - 3.45, 4.24, 0.082, 2.16, ash);
    this.tower(x, y, z - 3.99, 1.41, 5.61, true, region);
    for (const side of sides) {
      this.tower(x + side * 3.52, y, z - 1.6, 1.3, 2.57, false, region);
      this.tower(x + side * 3.3, y, z - 4.18, 1.06, 3.78, true, region);
      this.wall.add(x + side * 3.35, y + 0.26, z - 2.95, 0.475, 3.18, 2.78, stone);
      this.wall.add(x + side * 2.59, y + 0.18, z - 1.56, 2.14, 3.22, 0.52, stone);
      this.wall.add(x + side * 2.59, y + 1.8, z - 1.56, 2.18, 0.14, 0.62, rim);
      this.wall.add(x + side * 2.62, y + 0.46, z - 4.27, 2.18, 3.67, 0.55, stone);
      for (let k = 0; k < 8; k++) {
        this.wall.add(x + side * (1.56 + k * 0.26), y + 1.985, z - 1.37, 0.151, 0.25, 0.21, stone);
        this.wall.add(x + side * 3.42, y + 1.95, z - 1.87 - k * 0.3, 0.216, 0.233, 0.18, stone);
      }
      for (let k = 0; k < 5; k++) {
        this.glass.add(x + side * (0.438 + 0.31 * k), y + 3.36, z - 2.394, 0.183, 0.609, 1, "#1a1411");
        this.glass.add(x + side * (0.438 + 0.31 * k), y + 3.38, z - 2.387, 0.088, 0.467, 1, "#ffc36a");
      }
    }
    // A dressed threshold carries the entrance over sloping river banks.
    for (let k = 0; k < 4; k++)
      this.wall.add(x, y - 0.196 - k * 0.035, z + 0.25 + k * 0.224, 1.59 + k * 0.105, 0.4, 0.39, rim);
    this.wall.add(x, y + 0.8, z - 0.8, 3.25, 3.72, 1.55, stone);
    this.wall.add(x, y + 1.2, z - 1.46, 2.08, 5.1, 1.26, stone);
    this.wall.add(x, y + 2.65, z - 0.76, 3.39, 0.156, 1.75, rim);
    this.wall.add(x, y + 2.53, z - 0.76, 3.52, 0.08, 1.79, ash);
    this.wall.add(x, y + 0.84, z + 0.016, 1.19, 1.7, 0.105, "#24190e");
    if (region === "winter") {
      this.wall.add(x, y + 2.74, z - 0.76, 3.44, 0.09, 1.81, "#ebf7ff");
      for (let k = -9; k <= 9; k++) {
        const h = 0.09 + 0.19 * Math.sin(k * 4.13) ** 2;
        this.spire.add(x + k * 0.166, y + 2.72 - h * 0.5, z + 0.157, 0.045, h, 0.045, "#cdeaff", 0, Math.PI);
      }
    }
    if (region === "lagoon" || region === "dunes") {
      for (let k = -5; k <= 5; k++) {
        this.wood.add(x + k * 0.233, y + 2.06, z + 0.27, 0.234, 0.043, 0.64, k % 2 ? tiles : "#ffe9b5", 0, 0.24);
      }
    }
    if (this.gate) {
      this.gate.position.set(x + 0.026, y + 0.005, z + 0.18);
      this.gate.visible = true;
    } else this.wood.add(x, y + 0.8, z + 0.106, 1.09, 1.64, 0.11, timber);
    for (let k = 0; k <= 16; k++) {
      const a = (Math.PI * k) / 16;
      this.wall.add(
        x + 0.69 * Math.cos(a),
        y + 1.02 + 0.69 * Math.sin(a),
        z + 0.118,
        0.13,
        k === 8 ? 0.315 : 0.234,
        0.263,
        k % 2 ? rim : stone,
        0,
        0,
        a - Math.PI / 2
      );
    }
    for (let k = -5; k <= 5; k++) this.wall.add(x + k * 0.302, y + 2.85, z, 0.17, 0.34, 0.25, stone);
    for (const side of sides) {
      this.tower(x + side * 1.63, y, z - 0.06, 1.08, 3.45, false, region);
      this.tower(x + side * 1.18, y, z - 1.65, 0.88, 4.33, true, region);
      this.wall.add(x + side * 0.69, y + 0.41, z + 0.095, 0.218, 1.31, 0.233, rim);
      this.drum.add(x + side * 0.69, y + 0.12, z + 0.12, 0.33, 0.27, 0.33, ash);
      this.wall.add(x + side * 0.69, y + 1.02, z + 0.12, 0.32, 0.105, 0.32, ash);
      this.metal.add(x + side * 0.7, y + 0.89, z + 0.359, 0.047, 0.47, 0.047, "#332621", -0.1, 0.22);
      this.metal.add(x + side * 0.7, y + 1.04, z + 0.39, 0.14, 0.092, 0.14, "#32291d");
      this.lamp.add(x + side * 0.7, y + 1.17, z + 0.39, 0.1, 0.23, 0.1, "#ff9b43");
      this.banners.add(
        x + side * 0.953,
        y + 1.763,
        z + 0.358,
        0.379,
        1.46,
        1,
        region === "winter"
          ? "#195a8d"
          : region === "crystal"
            ? "#611e99"
            : region === "lagoon"
              ? "#0c827a"
              : region === "dunes"
                ? "#24586d"
                : region === "haunted"
                  ? "#303427"
                  : "#73172a"
      );
      this.metal.add(x + side * 0.953, y + 2.49, z + 0.357, 0.034, 0.52, 0.034, "#d4b579", 0, 0, Math.PI / 2);
      this.slate.add(x + side * 0.66, y + 4.34, z - 1.46, 1.86, 0.09, 1.58, tiles, 0, 0, -side * 0.79);
    }
  }
  private arch(x: number, y: number, z: number, n: number, vault = false, region?: Region) {
    const angle = vault ? 0 : n * Math.PI;
    const size = vault ? 1 : 1 + n * 0.92;
    const px = (s: number) => x + Math.cos(angle) * s * size;
    const pz = (s: number) => z - Math.sin(angle) * s * size;
    for (const s of sides) {
      for (const [base, h, w] of [
        [-0.1, 0.58, 0.6],
        [0.24, 0.15, 0.51],
        [1.02, 1.51, 0.35],
        [1.8, 0.18, 0.52]
      ]) {
        this.drum.add(
          px(s),
          y + base * size,
          pz(s),
          w * size,
          h * size,
          w * size,
          region ? regions[region].wall : base === 1.02 ? granite : rim
        );
      }
      if (vault) {
        this.drum.add(px(s * 1.59), y + 0.13, z - 0.49, 0.97, 2.3, 0.97, ash);
        this.lamp.add(px(s), y + 1.44, z + 0.212, 0.11, 0.31, 0.11, "#63eeee");
      }
    }
    for (let j = 0; j <= 18; j++) {
      if (!vault && n < 0.68 && j > 5 && j < 10) continue;
      const a = (j * Math.PI) / 18;
      this.wall.add(
        px(Math.cos(a)),
        y + (1.84 + Math.sin(a)) * size,
        pz(Math.cos(a)),
        0.18 * size,
        0.339 * size,
        0.46 * size,
        j % 3 ? granite : rim,
        angle,
        0,
        a - Math.PI / 2
      );
    }
    if (vault) {
      this.wall.add(x, y + 0.58, z - 0.77, 2.42, 3.32, 1.21, ash);
      this.glass.add(x, y + 1.08, z - 0.132, 1.62, 2.29, 1, "#071119");
      this.lamp.add(x, y + 2.51, z + 0.24, 0.145, 0.28, 0.14, "#6cfaff");
    } else {
      // The timber carries the ferry bell even on arches with fallen stones.
      const beam = y + 1.76 * size;
      this.wood.add(x, beam, z, 2 * size, 0.115, 0.124, timber, angle);
      const bronze = "#b27b3e",
        gold = "#f0bc64";
      this.metal.add(x, beam - 0.14, z, 0.045, 0.28, 0.045, bronze);
      this.metal.add(x, beam - 0.29, z, 0.2, 0.08, 0.2, gold);
      this.metal.add(x, beam - 0.41, z, 0.25, 0.19, 0.25, bronze);
      this.metal.add(x, beam - 0.52, z, 0.31, 0.065, 0.31, bronze);
      this.metal.add(x, beam - 0.56, z, 0.37, 0.042, 0.37, gold);
      this.metal.add(x, beam - 0.61, z, 0.072, 0.08, 0.072, bronze);
      // A low tablet set into the foot of one column, inscribed on both faces.
      const tx = px(0.65),
        tz = pz(0.65);
      this.wall.add(tx, y - 0.21, tz, 0.48, 0.57, 0.21, granite, angle);
      this.wall.add(tx, y + 0.16, tz, 0.42, 0.51, 0.148, rim, angle);
      this.wall.add(tx, y + 0.25, tz, 0.35, 0.24, 0.156, "#3b504d", angle);
      for (let i = 0; i < 4; i++)
        this.wall.add(tx, y + 0.32 - 0.047 * i, tz, i === 3 ? 0.13 : 0.248, 0.012, 0.161, gold, angle);
    }
  }
  // Width and depth follow the occupied plot. A 2.13 m door and a 0.9 m
  // window sill are the same size on a narrow town lot and a country house.
  private house(
    x: number,
    y: number,
    z: number,
    angle: number,
    n: number,
    city: boolean,
    near: boolean,
    region?: Region,
    detached = false
  ) {
    const { width, depth } = plot(n, detached);
    const half = width / 2,
      front = depth / 2;
    const h = city ? 1.174 : 0.602 + 0.124 * n;
    const plan = this.field.terrain.blueprint;
    const style = region && regions[region];
    const rise = (plan && region ? pitch(plan, region) : 0.377) * width;
    const s = Math.sin(angle),
      c = Math.cos(angle);
    const px = (u: number, v: number) => x + u * c + v * s,
      pz = (u: number, v: number) => z - u * s + v * c;
    const piece = (
      batch: Instances,
      u: number,
      alt: number,
      v: number,
      w: number,
      dy: number,
      d: number,
      color: string,
      roll = 0
    ) => batch.add(px(u, v), y + alt, pz(u, v), w, dy, d, color, angle, 0, roll);
    const stone = style ? style.wall : n > 0.75 ? "#e2c398" : n > 0.44 ? "#d9d4bf" : n > 0.24 ? "#9a9f94" : "#ab9481";
    const trim = n > 0.54 ? "#65443a" : "#382f2c";
    const tile =
      plan?.roofs === "thatched"
        ? "#d8ac65"
        : style
          ? style.roof
          : n < 0.31
            ? "#99645c"
            : n < 0.62
              ? "#65798c"
              : "#877c70";
    piece(n < 0.28 ? this.wall : this.lime, 0, (h - 1.16) / 2, 0, width, h + 1.16, depth, stone);
    piece(this.wall, 0, -0.05, 0, width + 0.04, 0.294, depth + 0.035, ash);
    if (style && rise < width * 0.1) {
      for (const side of sides) {
        piece(this.wall, side * (half - 0.035), h + 0.13, 0, 0.078, 0.22, depth + 0.05, stone);
        piece(this.wall, 0, h + 0.13, side * (front - 0.035), width, 0.22, 0.078, stone);
      }
    }
    if (region === "crystal" || plan?.roofs === "spire")
      piece(this.spire, 0, h + rise + 0.22, 0, 0.39, 0.7, 0.39, tile);
    piece(this.gable, 0, h, 0, width, rise, depth, stone);
    piece(this.wood, 0, h, 0, width + 0.044, 0.056, depth + 0.075, trim);
    const slope = Math.atan2(rise, half);
    const length = Math.hypot(rise, half) + 0.113;
    piece(this.wood, 0, h + rise + 0.017, 0, 0.066, 0.065, depth + 0.225, trim);
    for (const sign of sides) {
      const u = sign * width * 0.265;
      piece(this.slate, u, h + rise * 0.47, 0, length, 0.046, depth + 0.195, tile, -sign * slope);
      piece(this.wood, sign * (half - 0.021), h / 2, front, 0.052, h, 0.05, trim);
      if (near) {
        for (const end of sides) {
          piece(this.wood, u, h + rise * 0.47, end * (front + 0.096), length, 0.061, 0.04, trim, -sign * slope);
          piece(this.wood, sign * (half - 0.006), h * 0.5, end * (front - 0.024), 0.055, h, 0.052, trim);
        }
        // Bargeboards finish the gable. Leave the slate courses exposed.
        piece(this.wood, sign * (half + 0.036), h - 0.067, 0, 0.029, 0.042, depth + 0.21, trim);
        piece(this.wood, sign * half, h * 0.5, 0, 0.047, h, 0.046, trim);
        // Place side windows between the posts, with deep stained lintels
        // and shutters so their edges still read in raking evening light.
        for (const bay of sides) {
          const v = bay * front * 0.48;
          const level = (alt: number) => {
            piece(this.wood, sign * (half + 0.012), alt, v, 0.042, 0.246, 0.207, trim);
            this.glass.add(
              px(sign * (half + 0.035), v),
              y + alt,
              pz(sign * (half + 0.035), v),
              0.158,
              0.202,
              0.01,
              n < 0.17 || (bay === 1 && city && alt > 0.6) ? "#523725" : "#eda45b",
              angle + (sign * Math.PI) / 2
            );
            piece(this.wood, sign * (half + 0.039), alt, v, 0.014, 0.212, 0.014, trim);
            piece(this.wood, sign * (half + 0.039), alt + 0.025, v, 0.014, 0.015, 0.164, trim);
            piece(this.wall, sign * (half + 0.03), alt - 0.126, v, 0.081, 0.027, 0.243, rim);
            if (detached)
              for (const side of sides) {
                piece(
                  this.wood,
                  sign * (half + 0.022),
                  alt,
                  v + side * 0.143,
                  0.022,
                  0.212,
                  0.073,
                  n > 0.46 ? "#685440" : "#4c5b52"
                );
              }
          };
          level(0.313);
          if (city) level(0.87);
        }
      }
      const window = (u: number, alt: number) => {
        const light = n < 0.21 ? "#352b22" : n > 0.69 && u < 0 && alt > 0.54 ? "#704b2f" : "#ffbb69";
        piece(this.wood, u, alt, front + 0.017, 0.165, 0.222, 0.044, trim);
        piece(this.glass, u, alt, front + 0.041, 0.126, 0.183, 0.02, light);
        if (!near) return;
        piece(this.wood, u, alt, front + 0.044, 0.014, 0.19, 0.018, trim);
        piece(this.wood, u, alt + 0.021, front + 0.045, 0.132, 0.017, 0.02, trim);
        piece(this.wall, u, alt - 0.115, front + 0.028, 0.206, 0.027, 0.081, rim);
        for (const e of sides) piece(this.wood, u + e * 0.117, alt, front + 0.023, 0.059, 0.192, 0.027, "#8e6550");
      };
      window(sign * width * 0.299, 0.296);
      if (city) window(u, 0.856);
      if (near) {
        piece(this.wood, u * 0.71, h + rise * 0.218, front + 0.014, half * 0.568, 0.032, 0.033, trim, sign * 0.64);
        if (city) piece(this.wood, sign * half * 0.723, 0.699, front + 0.015, 0.255, 0.031, 0.033, trim, -sign * 0.75);
      }
    }
    piece(this.wood, 0, h + rise * 0.49, front + 0.014, 0.042, rise, 0.04, trim);
    if (city) piece(this.wood, 0, 0.587, 0, width + 0.057, 0.055, depth + 0.069, trim);
    piece(this.wood, 0, 0.213, front + 0.031, 0.249, 0.447, 0.049, "#352821");
    piece(this.wood, 0, 0.206, front + 0.057, 0.203, 0.426, 0.029, "#926448");
    piece(this.wall, 0, -0.007, front + 0.071, 0.336, 0.052, 0.159, ash);
    piece(this.wood, 0, 0.465, front + 0.048, 0.344, 0.047, 0.152, trim);
    if (near && detached) {
      const side = n > 0.48 ? 1 : -1;
      this.provisions.cask.add(
        px(-side * width * 0.35, front + 0.139),
        y,
        pz(-side * width * 0.35, front + 0.139),
        angle + n * 5
      );
      if (n > 0.67)
        this.provisions.cask.add(
          px(-side * width * 0.35, front + 0.302),
          y,
          pz(-side * width * 0.35, front + 0.302),
          angle + n * 8
        );
      // A lamp bracket projects toward the street at eye level.
      const u = side * 0.209;
      piece(this.wood, u, 0.441, front + 0.383, 0.022, 0.021, 0.186, trim);
      this.provisions.hang(px(u, front + 0.447), y + 0.349, pz(u, front + 0.447), angle);
      piece(this.lamp, u, 0.382, front + 0.447, 0.024, 0.056, 0.024, "#ffb539");
      // A pitched porch, ironbound threshold and a row of sheltering rafters.
      this.slate.add(px(0, front + 0.172), y + 0.523, pz(0, front + 0.172), 0.51, 0.037, 0.412, tile, angle, 0.37);
      for (const s of sides) {
        piece(this.wood, s * 0.204, 0.218, front + 0.301, 0.034, 0.443, 0.035, trim);
        piece(this.wall, s * 0.204, 0.038, front + 0.301, 0.065, 0.091, 0.067, ash);
        piece(this.wood, s * 0.15, 0.384, front + 0.301, 0.146, 0.025, 0.029, trim, -s * 0.66);
        for (let j = 0; j < 5; j++)
          piece(this.wood, s * (half + 0.006), h - 0.077, ((j - 2) * depth) / 4, 0.122, 0.051, 0.034, trim);
      }
    }
    if (near) {
      for (const v of [0.109, 0.333]) piece(this.wood, 0, v, front + 0.074, 0.201, 0.024, 0.015, "#40332d");
      piece(this.metal, 0.064, 0.212, front + 0.094, 0.027, 0.045, 0.025, "#af873a");
      for (const v of [-0.042, 0, 0.042]) piece(this.wood, v, 0.211, front + 0.072, 0.004, 0.417, 0.006, "#4e382d");
      for (const e of sides) piece(this.wood, e * 0.169, 0.221, front + 0.025, 0.038, 0.44, 0.058, trim);
    }
    if (n > 0.19) {
      const cx = half * 0.57,
        cz = -front * 0.51;
      piece(this.wall, cx, h + rise * 0.58, cz, 0.153, rise + 0.39, 0.169, ash);
      if (near && n > 0.43) this.chimneys.push({ x: px(cx, cz), y: y + h + rise * 1.08 + 0.201, z: pz(cx, cz) });
      piece(this.wall, cx, h + rise * 1.08 + 0.175, cz, 0.192, 0.05, 0.214, rim);
    }
  }
  update(
    x: number,
    z: number,
    angle: number,
    distance: number,
    land: Landscape,
    world: WorldSimulation,
    roofs: Map<number, number>,
    cutaways: Set<number>
  ) {
    this.chimneys.length = 0;
    const { originX, originZ } = land;
    const { terrain } = this.field;
    const sx = Math.sin(angle),
      sz = Math.cos(angle);
    const blocks = (dx: number, dz: number, width: number, height: number) => {
      const ahead = dx * sx + dz * sz;
      return ahead > -0.14 && ahead < Math.min(distance + 1, height * 3.8) && Math.abs(dx * sz - dz * sx) < width;
    };
    if (this.gate) this.gate.visible = false;
    let castle: { x: number; y: number; z: number } | undefined;
    const sites = world.realm ? [world.realm.castle, world.realm.vault] : [];
    for (const site of sites) {
      const i = site.tile,
        c = (i % COLUMNS) + 0.5,
        r = Math.floor(i / COLUMNS) + 0.5;
      if (Math.hypot(c - x, r - z) > 57) continue;
      const y = this.field.at(c, r).height;
      if (
        blocks(c - x, r - 1 - z, site.site === "castle" ? 4.27 : 2.32, 5) ||
        (Math.abs(c - x) < (site.site === "castle" ? 4.08 : 2.05) &&
          z < r - 0.6 &&
          z > r - (site.site === "castle" ? 6.27 : 3.42))
      ) {
        cutaways.add(i);
        continue;
      }
      if (site.site === "castle") {
        castle = { x: c - originX, y, z: r - originZ - 1.22 };
        this.keep(castle.x, y, castle.z, terrain.blueprint && regionAt(terrain.blueprint, c, r));
      } else this.arch(c - originX, y, r - originZ - 1.22, 1, true);
      for (let j = 1; j <= 3; j++) for (let k = -2; k <= 2; k++) roofs.set(i - j * COLUMNS + k, y + 3.25);
    }
    const chapter = world.state.realm,
      path = world.map.journey?.path;
    if (chapter && path) {
      const cart = path[chapter.cart],
        next = path[chapter.cart + chapter.direction];
      const cx = (cart % COLUMNS) + 0.5,
        cz = Math.floor(cart / COLUMNS) + 0.5;
      const dx = cx - x,
        dz = cz - z;
      const distance = Math.hypot(dx, dz);
      if (distance > 0.73 && distance < 28 && !blocks(dx, dz, 0.45, 1)) {
        const heading = Math.atan2(
          (next % COLUMNS) - (cart % COLUMNS),
          Math.floor(next / COLUMNS) - Math.floor(cart / COLUMNS)
        );
        this.wagon(cx - originX, this.field.height(cx, cz), cz - originZ, heading, chapter.waiting);
      }
    }
    for (let dz = -42; dz <= 42; dz++)
      for (let dx = -42; dx <= 42; dx++) {
        const a = Math.floor(x) + dx,
          b = Math.floor(z) + dz;
        const c = a + 0.5,
          r = b + 0.5;
        if (dx * dx + dz * dz > 42 * 42) continue;
        const native = inside(a, b);
        const i = cellAt(a, b);
        if (native && !terrain.buildings[i]) continue;
        const cell = this.field.at(a, b);
        if (!native && cell.keep) {
          if (!blocks(c - x, r - 1 - z, 4.2, 6)) {
            castle = { x: c - originX, y: cell.height, z: r - originZ + 0.13 };
            this.keep(castle.x, castle.y, castle.z, terrain.blueprint && regionAt(terrain.blueprint, c, r));
          }
          continue;
        }
        if (!native && !cell.ruin && cell.dwelling === undefined) continue;
        if (blocks(c - x, r - z, native ? 1.21 : 1.82, 2.9)) continue;
        const n = scatter(a, b, terrain.seed);
        if (native) {
          if (
            sites.some(
              s =>
                Math.abs(a - (s.tile % COLUMNS)) <= (s.site === "castle" ? 4 : 2) &&
                b < Math.floor(s.tile / COLUMNS) &&
                b >= Math.floor(s.tile / COLUMNS) - (s.site === "castle" ? 6 : 3)
            )
          )
            continue;
          this.house(
            c - originX,
            cell.height,
            r - originZ,
            frontage(i, terrain.roads, COLUMNS, n),
            n,
            terrain.buildings[i] === 2,
            dx * dx + dz * dz < 144,
            terrain.blueprint && regionAt(terrain.blueprint, a, b)
          );
          roofs.set(i, cell.height + 1.55);
        } else if (cell.dwelling !== undefined) {
          this.house(
            c - originX,
            cell.height,
            r - originZ,
            cell.dwelling,
            n,
            scatter(b, a, terrain.seed + 132) > 0.51,
            dx * dx + dz * dz < 196,
            terrain.blueprint && regionAt(terrain.blueprint, a, b),
            true
          );
        } else {
          this.arch(
            c - originX,
            cell.height,
            r - originZ,
            n,
            false,
            terrain.blueprint && regionAt(terrain.blueprint, a, b)
          );
          if (n > 0.6) this.tower(c - originX + 2.7, cell.height - 0.65, r - originZ - 1.8, 1.74, 5 + n * 3, false);
        }
      }
    this.provisions.upload(x - originX, z - originZ);
    for (const batch of this.batches) batch.upload();
    return castle;
  }
  dispose() {
    this.disposed = true;
    this.provisions.dispose();
    if (this.gate) release(this.gate);
    for (const batch of this.batches) batch.dispose();
  }
}
