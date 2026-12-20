import { type BufferGeometry, Mesh, MeshStandardMaterial, PointLight, type Scene, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { art } from "./landscape";
import { METRE } from "./scale";
import { Instances } from "./wildlife";

// The source lantern has a hinged door and a handle. Bake those transforms
// once, sharing a single draw per material across the whole neighbourhood.
class Prop {
  private readonly batches: Instances[] = [];
  private readonly textures = new Set<Texture>();
  private disposed = false;
  constructor(scene: Scene, name: string) {
    new GLTFLoader().load(
      `${art}${name}.gltf`,
      ({ scene: model }) => {
        const groups = new Map<MeshStandardMaterial, BufferGeometry[]>();
        model.updateMatrixWorld(true);
        model.traverse(obj => {
          if (!(obj instanceof Mesh) || !(obj.material instanceof MeshStandardMaterial)) return;
          const mat = obj.material;
          for (const entry of Object.values(mat)) if (entry instanceof Texture) this.textures.add(entry);
          if (mat.transparent) {
            mat.emissive.setRGB(1.9, 0.56, 0.073);
            mat.depthWrite = false;
            mat.forceSinglePass = true;
          }
          const pieces = groups.get(mat) ?? [];
          pieces.push(obj.geometry.applyMatrix4(obj.matrixWorld));
          groups.set(mat, pieces);
        });
        for (const [mat, pieces] of groups) {
          const mesh = mergeGeometries(pieces);
          for (const piece of pieces) piece.dispose();
          if (mesh) this.batches.push(new Instances(scene, mesh, mat, 32, !mat.transparent));
          else mat.dispose();
        }
        if (this.disposed) this.dispose();
      },
      undefined,
      () => console.warn(`Village prop unavailable: ${name}`)
    );
  }
  add(x: number, y: number, z: number, angle: number) {
    for (const batch of this.batches) batch.add(x, y, z, METRE, METRE, METRE, "#ffffff", angle);
  }
  upload() {
    for (const batch of this.batches) batch.upload();
  }
  dispose() {
    this.disposed = true;
    for (const t of this.textures) t.dispose();
    for (const batch of this.batches) batch.dispose();
  }
}

export class Provisions {
  private readonly lantern: Prop;
  readonly cask: Prop;
  private readonly flames: { x: number; y: number; z: number; distance: number }[] = [];
  private readonly lights = [new PointLight(0xffa153, 0, 1.58, 1.58), new PointLight(0xffa153, 0, 1.58, 1.58)];
  constructor(
    scene: Scene,
    private readonly clock: { value: number }
  ) {
    this.lantern = new Prop(scene, "wooden_lantern_01");
    this.cask = new Prop(scene, "wine_barrel_01");
    scene.add(...this.lights);
  }
  hang(x: number, y: number, z: number, angle: number) {
    this.lantern.add(x, y, z, angle);
    this.flames.push({ x, y: y + 0.036, z, distance: 0 });
  }
  upload(x: number, z: number) {
    this.cask.upload();
    this.lantern.upload();
    // A constant light count keeps Three.js from recompiling materials on arrival.
    for (const p of this.flames) p.distance = Math.hypot(x - p.x, z - p.z);
    this.flames.sort((a, b) => a.distance - b.distance);
    for (const [i, light] of this.lights.entries()) {
      const p = this.flames[i];
      light.intensity = 0;
      if (!p) continue;
      light.position.set(p.x, p.y, p.z);
      const fade = Math.max(0, Math.min(1, 5.8 - p.distance));
      light.intensity = fade * (0.245 + 0.018 * Math.sin(8.7 * this.clock.value + p.x * 5));
    }
    this.flames.length = 0;
  }
  dispose() {
    this.cask.dispose();
    this.lantern.dispose();
    for (const light of this.lights) light.removeFromParent();
  }
}
