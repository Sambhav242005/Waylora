import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  type Scene
} from "three";

const segments = 96;
const limit = 16;
const bands = [
  // Distance inwards, brightness, opacity
  [0, 2.2, 1],
  [0.15, 1.9, 0.98],
  [0.22, 1, 0.54],
  [1, 0.6, 0]
];
const vertices = (segments + 1) * bands.length;
const indices = segments * (bands.length - 1) * 6;

// Batch the combat rings into one depth-tested draw. The bright edge is
// the hit radius. Only the fading band extends back towards the caster.
export class GroundRings {
  readonly mesh;
  private readonly xyz = new BufferAttribute(new Float32Array(limit * vertices * 3), 3).setUsage(DynamicDrawUsage);
  private readonly rgba = new BufferAttribute(new Float32Array(limit * vertices * 4), 4).setUsage(DynamicDrawUsage);
  private readonly color = new Color();
  private count = 0;
  private originX = 0;
  private originZ = 0;

  constructor(scene: Scene) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", this.xyz);
    geometry.setAttribute("color", this.rgba);
    const triangles: number[] = [];
    for (let ring = 0; ring < limit; ring++) {
      for (let i = 0; i < segments; i++) {
        for (let band = 1; band < bands.length; band++) {
          const a = ring * vertices + i * bands.length + band - 1;
          const b = a + bands.length;
          triangles.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    geometry.setIndex(triangles);
    const material = new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      side: DoubleSide
    });
    material.forceSinglePass = true;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  begin(originX: number, originZ: number) {
    this.originX = originX;
    this.originZ = originZ;
    this.count = 0;
  }

  add(
    ground: (x: number, z: number) => number,
    x: number,
    z: number,
    radius: number,
    width: number,
    color: string,
    alpha: number
  ) {
    if (this.count >= limit || radius <= 0 || alpha <= 0) return;
    const { r, g, b } = this.color.set(color);
    let vertex = this.count++ * vertices;
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * 2 * Math.PI;
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      for (const [offset, light, opacity] of bands) {
        const distance = radius - offset * Math.min(width, radius);
        const cx = x + distance * sin,
          cz = z + distance * cos;
        this.xyz.setXYZ(vertex, cx - this.originX, ground(cx, cz) + 0.044, cz - this.originZ);
        this.rgba.setXYZW(vertex++, r * light, g * light, b * light, alpha * opacity);
      }
    }
  }

  upload() {
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.setDrawRange(0, this.count * indices);
    if (!this.count) return;
    for (const attribute of [this.xyz, this.rgba]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * vertices * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
