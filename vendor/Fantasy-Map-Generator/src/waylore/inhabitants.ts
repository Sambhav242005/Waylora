import {
  CylinderGeometry,
  DoubleSide,
  LatheGeometry,
  MeshStandardMaterial,
  type Scene,
  SphereGeometry,
  Vector2
} from "three";
import { Instances } from "./wildlife";

const sides = [-1, 1];
const ebony = "#201a1a";

// Cloaked villagers share instances for their cloth, boots and faces.
export class Inhabitants {
  private readonly hide;
  private readonly limb;
  private readonly cloak;
  private readonly batches;
  constructor(scene: Scene) {
    this.hide = new Instances(
      scene,
      new SphereGeometry(0.5, 12, 8),
      new MeshStandardMaterial({ roughness: 0.78 }),
      3600
    );
    this.limb = new Instances(
      scene,
      new CylinderGeometry(0.34, 0.5, 1, 9),
      new MeshStandardMaterial({ roughness: 0.79 }),
      4600
    );
    const profile = [
      [0.52, 0],
      [0.48, 0.07],
      [0.32, 0.45],
      [0.41, 0.78],
      [0.45, 0.87],
      [0.2, 1]
    ];
    const fabric = new LatheGeometry(
      profile.map(([r, h]) => new Vector2(r, h)),
      40
    );
    const pos = fabric.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const fold = 1 + (0.02 + 0.085 * (1 - y) ** 2) * Math.sin(9 * Math.atan2(z, x) + y * 1.21);
      pos.setXYZ(i, x * fold, y, z * fold);
    }
    fabric.computeVertexNormals();
    this.cloak = new Instances(scene, fabric, new MeshStandardMaterial({ side: DoubleSide, roughness: 0.96 }), 500);
    this.batches = [this.hide, this.limb, this.cloak];
  }
  private local(x: number, y: number, z: number, angle: number, scale: number) {
    const c = Math.cos(angle) * scale,
      s = Math.sin(angle) * scale;
    return (
      batch: Instances,
      dx: number,
      dy: number,
      dz: number,
      w: number,
      h: number,
      d: number,
      color: string,
      pitch = 0,
      roll = 0
    ) =>
      batch.add(
        x + c * dx + s * dz,
        y + dy * scale,
        z - s * dx + c * dz,
        w * scale,
        h * scale,
        d * scale,
        color,
        angle,
        pitch,
        roll
      );
  }
  villager(
    x: number,
    y: number,
    z: number,
    angle: number,
    size: number,
    coat: string,
    trim: string,
    step: number,
    moving: number
  ) {
    const put = this.local(x, y, z, angle, size);
    const stride = Math.sin(step) * moving;
    const h = Math.abs(stride) * 0.036;
    put(this.cloak, 0, 0.31 + h, 0, 0.43, 0.81, 0.343, coat);
    put(this.hide, 0, 0.745 + h, 0, 0.349, 0.078, 0.276, ebony);
    put(this.hide, 0, 0.745 + h, 0.141, 0.079, 0.061, 0.028, trim);
    // The same shoulder and hip pivots drive both segments of each limb.
    // This keeps the hands in the cuffs even at the end of a long stride.
    const skin = size > 0.25 ? "#a66e51" : "#c19068";
    put(this.hide, 0, 1.176 + h, 0, 0.194, 0.262, 0.211, skin);
    put(this.hide, 0, 1.21 + h, -0.038, 0.246, 0.297, 0.278, coat);
    put(this.hide, 0, 1.219 + h, 0.052, 0.201, 0.218, 0.135, "#392b22");
    put(this.hide, 0, 1.173 + h, 0.088, 0.153, 0.18, 0.106, skin);
    put(this.hide, 0, 1.166 + h, 0.14, 0.023, 0.052, 0.023, skin);
    put(this.hide, 0, 1.229 + h, 0.117, 0.18, 0.047, 0.057, coat);
    put(this.hide, 0, 1.067 + h, -0.016, 0.397, 0.135, 0.342, coat);
    put(this.hide, 0, 1.026 + h, 0.037, 0.444, 0.05, 0.298, trim);
    put(this.hide, 0.129, 0.688 + h, -0.088, 0.114, 0.185, 0.067, "#534131");
    put(this.limb, 0, 0.734 + h, 0, 0.327, 0.065, 0.285, "#503a2e");
    for (const side of sides) {
      const phase = stride * side;
      const swing = phase * 0.46;
      const lift = Math.max(0, Math.cos(step) * side) * moving;
      const bend = swing - lift * 0.57;
      const kneeZ = Math.sin(swing) * 0.246;
      const knee = 0.565 + h - 0.246 * Math.cos(swing);
      const footZ = kneeZ + 0.25 * Math.sin(bend);
      const foot = 0.064 + lift * 0.094;
      put(this.limb, 0.095 * side, (0.565 + h + knee) / 2, kneeZ * 0.5, 0.126, 0.27, 0.128, "#493535", -swing);
      put(
        this.limb,
        0.095 * side,
        (knee + foot) * 0.5,
        (kneeZ + footZ) * 0.5,
        0.109,
        Math.hypot(knee - foot, footZ - kneeZ) + 0.024,
        0.121,
        ebony,
        -Math.atan2(footZ - kneeZ, knee - foot)
      );
      put(this.hide, 0.095 * side, foot, 0.032 + footZ, 0.128, 0.129, 0.231, ebony, -bend * 0.37);
      const shoulder = 1.006 + h;
      const arm = -0.49 * phase - 0.105;
      const wrist = arm + 0.35;
      const elbowY = shoulder - 0.204 * Math.cos(arm),
        elbowZ = 0.204 * Math.sin(arm);
      const handY = elbowY - 0.204 * Math.cos(wrist),
        handZ = elbowZ + 0.204 * Math.sin(wrist);
      put(this.hide, side * 0.182, shoulder, 0, 0.139, 0.144, 0.16, coat);
      put(
        this.limb,
        side * 0.196,
        (shoulder + elbowY) * 0.5,
        elbowZ * 0.5,
        0.113,
        0.234,
        0.143,
        coat,
        -arm,
        0.113 * side
      );
      put(this.hide, side * 0.208, elbowY, elbowZ, 0.107, 0.111, 0.128, coat);
      put(this.limb, side * 0.211, (elbowY + handY) * 0.5, (elbowZ + handZ) * 0.5, 0.106, 0.222, 0.126, coat, -wrist);
      put(
        this.limb,
        side * 0.211,
        handY + 0.021 * Math.cos(wrist),
        handZ - 0.021 * Math.sin(wrist),
        0.124,
        0.033,
        0.139,
        trim,
        -wrist
      );
      put(
        this.hide,
        side * 0.211,
        handY - 0.031 * Math.cos(wrist),
        handZ + 0.031 * Math.sin(wrist),
        0.075,
        0.116,
        0.091,
        skin,
        -wrist
      );
      put(this.hide, 0.034 * side, 1.192 + h, 0.14, 0.02, 0.012, 0.009, ebony);
    }
  }
  upload() {
    for (const b of this.batches) b.upload();
  }
  dispose() {
    for (const b of this.batches) b.dispose();
  }
}
