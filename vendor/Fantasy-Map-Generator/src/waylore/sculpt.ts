import {
  Bone,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3
} from "three";

export type Ring = [x: number, y: number, z: number, width: number, depth?: number];
type Joint = { pivot: Vector3; parent: number };
export type Weight = number | ((t: number, x: number, y: number, z: number) => number | [number, number, number]);
type Pigment = string | Color;
const vec = ([x, y, z]: Ring) => new Vector3(x, y, z);
const up = new Vector3(0, 1, 0),
  right = new Vector3(1, 0, 0);
const smooth = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

// Sweep elliptical cross sections along a Catmull–Rom spine. Transporting the
// frame between rings keeps horns, jaws and twisting limbs from rolling over.
export class Sculpt {
  private readonly vertices: number[] = [];
  private readonly triangles: number[] = [];
  private readonly colors: number[] = [];
  private readonly bones: number[] = [];
  private readonly weights: number[] = [];
  readonly joints: Joint[] = [];
  joint(parent: number, x: number, y: number, z: number) {
    this.joints.push({ pivot: new Vector3(x, y, z), parent });
    return this.joints.length - 1;
  }
  sweep(weight: Weight, color: Pigment, path: Ring[], sides = 10, resolution = 2, tip: Pigment = color, flutes = 0) {
    const first = this.vertices.length / 3;
    const count = (path.length - 1) * resolution;
    const sections: Ring[] = [];
    for (let j = 0; j <= count; j++) {
      const i = Math.min(path.length - 2, Math.floor(j / resolution)),
        t = j / resolution - i;
      const a = path[Math.max(0, i - 1)],
        b = path[i],
        c = path[i + 1],
        d = path[Math.min(path.length - 1, i + 2)];
      const r = (axis: 0 | 1 | 2 | 3 | 4) =>
        smooth(a[axis] ?? a[3], b[axis] ?? b[3], c[axis] ?? c[3], d[axis] ?? d[3], t);
      sections.push([r(0), r(1), r(2), Math.max(0.0001, r(3)), Math.max(0.0001, r(4))]);
    }
    const u = new Vector3(),
      v = new Vector3();
    const base = new Color(color),
      end = new Color(tip),
      dye = new Color();
    const at = new Vector3(),
      p = new Vector3();
    for (let j = 0; j <= count; j++) {
      const ring = sections[j];
      at.set(ring[0], ring[1], ring[2]);
      const tangent = vec(sections[Math.min(j + 1, count)])
        .sub(vec(sections[Math.max(0, j - 1)]))
        .normalize();
      if (!j) u.copy(Math.abs(tangent.x) > 0.88 ? up : right);
      u.addScaledVector(tangent, -tangent.dot(u)).normalize();
      v.crossVectors(tangent, u).normalize();
      const t = j / count;
      for (let k = 0; k < sides; k++) {
        const a = (k * Math.PI * 2) / sides;
        const f = 1 + flutes * (0.68 * Math.sin(5 * a + 3 * t) + 0.32 * Math.cos(7 * a - 5 * t));
        p.copy(at)
          .addScaledVector(u, ring[3] * Math.cos(a) * f)
          .addScaledVector(v, ring[4]! * Math.sin(a) * f);
        this.vertices.push(p.x, p.y, p.z);
        const influence = typeof weight === "number" ? weight : weight(t, p.x, p.y, p.z);
        if (typeof influence === "number") {
          this.bones.push(influence, 0, 0, 0);
          this.weights.push(1, 0, 0, 0);
        } else {
          const [lo, hi, factor] = influence;
          const w = Math.min(1, Math.max(0, factor));
          this.bones.push(lo, hi, 0, 0);
          this.weights.push(1 - w, w, 0, 0);
        }
        const shade = 0.83 + 0.19 * (u.y * Math.cos(a) + v.y * Math.sin(a)) + 0.044 * Math.cos(11 * a + 5 * t);
        dye
          .copy(base)
          .lerp(end, t * t)
          .multiplyScalar(shade);
        this.colors.push(dye.r, dye.g, dye.b);
        if (j === count) continue;
        const index = first + j * sides + k,
          next = first + j * sides + ((k + 1) % sides);
        this.triangles.push(index, next, index + sides, index + sides, next, next + sides);
      }
    }
    // Caps are recessed for sockets, hoof soles and the ends of tusks.
    for (let k = 1; k < sides - 1; k++) {
      const last = first + count * sides;
      this.triangles.push(first, first + k + 1, first + k, last, last + k, last + k + 1);
    }
  }
  oval(joint: Weight, color: Pigment, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
    const rings: Ring[] = [];
    for (let j = 0; j <= 8; j++) {
      const a = (j * Math.PI) / 8,
        r = Math.max(0.001, Math.sin(a));
      rings.push([x, y, z - Math.cos(a) * rz, rx * r, ry * r]);
    }
    this.sweep(joint, color, rings, 12, 1);
  }
  finish() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(this.bones, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(this.weights, 4));
    geometry.setIndex(this.triangles);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { geometry, joints: this.joints };
  }
}

function pelt() {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.71, metalness: 0.09 });
  // Fine mottling in unposed object space stays attached to the skin as it flexes.
  material.onBeforeCompile = s => {
    s.vertexShader = `varying vec3 coat;\n${s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n coat=position;")}`;
    s.fragmentShader = `varying vec3 coat;
      float speck(vec3 p){
        p=fract(p*.1031);
        p+=dot(p,p.zyx+31.32);
        return fract((p.x+p.y)*p.z);
      }
      float grain(vec3 p){
        vec3 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        vec3 i=vec3(1.,0.,0.);
        return mix(mix(mix(speck(a),speck(a+i),f.x),mix(speck(a+i.yxz),speck(a+i+i.yxz),f.x),f.y),
          mix(mix(speck(a+i.zyx),speck(a+i+i.zyx),f.x),mix(speck(a+i.yxz+i.zyx),speck(a+1.),f.x),f.y),f.z);
      }
    ${s.fragmentShader
      .replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      float grainy=grain(coat*vec3(260.,152.,29.)+grain(coat*35.)*1.73);
      float dyePattern=grain(coat*17.);
      diffuseColor.rgb*=.23+.98*grainy+.62*dyePattern;
      diffuseColor.rgb*=.49+.51*smoothstep(-.02,.29,coat.y);
    `
      )
      .replace(
        "#include <emissivemap_fragment>",
        `
      #include <emissivemap_fragment>
      totalEmissiveRadiance+=max(vec3(0.),vColor.rgb-1.);
    `
      )}`;
  };
  return material;
}

// One draw per animal. Geometry is immutable and shared between all members
// of a species. Each instance only needs its own pose and hit flash.
export function skin(model: ReturnType<Sculpt["finish"]>) {
  const mesh = new SkinnedMesh(model.geometry, pelt());
  const bones: Bone[] = [];
  for (const { pivot, parent } of model.joints) {
    const bone = new Bone();
    bone.position.copy(pivot);
    if (parent < 0) mesh.add(bone);
    else {
      bone.position.sub(model.joints[parent].pivot);
      bones[parent].add(bone);
    }
    bones.push(bone);
  }
  mesh.bind(new Skeleton(bones));
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
