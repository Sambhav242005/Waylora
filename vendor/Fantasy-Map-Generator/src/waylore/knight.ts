import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  type Scene,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { sweepAngle, type TravellerAction, travellerMotion } from "./figures";
import { METRE } from "./scale";

const steel = "#697079",
  silver = "#a7a393",
  brass = "#be9252",
  bronze = "#855934",
  leather = "#3c2820",
  mail = "#38383b",
  velvet = "#681e20";
type Finish = "metal" | "hide" | "fabric";
const metals = new Set([steel, silver, brass, bronze, mail]);

// Bake rigid plates into one draw per surface on each articulated bone.
class Piece {
  readonly group = new Group();
  private parts = new Map<Finish, BufferGeometry[]>();
  constructor(parent: Group | Scene, x = 0, y = 0, z = 0) {
    parent.add(this.group);
    this.group.position.set(x, y, z);
  }
  add(
    shape: BufferGeometry,
    dye: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    rz = 0,
    ry = 0
  ) {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    if (geometry !== shape) shape.dispose();
    geometry.scale(w, h, d).rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z);
    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    const tint = new Color(dye);
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const kind = metals.has(dye) ? "metal" : dye === leather ? "hide" : "fabric";
    if (!this.parts.has(kind)) this.parts.set(kind, []);
    this.parts.get(kind)!.push(geometry);
  }
  shell(dye: string, profile: number[][], depth: number, x = 0, y = 0, z = 0, roll = 0) {
    const points = profile.map(([r, h]) => new Vector2(r, h));
    this.add(new LatheGeometry(points, 24), dye, x, y, z, 1, 1, depth, 0, roll);
  }
  oval(dye: string, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, rz = 0) {
    this.add(new SphereGeometry(1, 16, 10), dye, x, y, z, w, h, d, rx, rz);
  }
  ring(dye: string, x: number, y: number, z: number, r: number, thickness: number, depth = 1, roll = 0) {
    this.add(new TorusGeometry(r, thickness, 5, 26), dye, x, y, z, 1, 1, depth, Math.PI / 2, 0, roll);
  }
  rod(dye: string, from: number[], to: number[], r: number, tip = r) {
    const a = new Vector3().fromArray(from),
      b = new Vector3().fromArray(to);
    const dir = b.clone().sub(a);
    const mesh = new CylinderGeometry(tip, r, dir.length(), 10);
    mesh.rotateX(Math.acos(dir.y / dir.length())).rotateY(Math.atan2(dir.x, dir.z));
    a.lerp(b, 0.5);
    this.add(mesh, dye, a.x, a.y, a.z, 1, 1, 1);
  }
  bake(materials: Record<Finish, MeshStandardMaterial>) {
    for (const [finish, list] of this.parts) {
      const geometry = mergeGeometries(list);
      const mesh = new Mesh(geometry, materials[finish]);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
    return this.group;
  }
}

const cols = 32,
  rows = 36;
function colourCloak(geometry: BufferGeometry, blue: boolean) {
  const dye = geometry.getAttribute("color");
  const color = new Color();
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * 2 - 1,
        v = j / rows;
      const seam = i === 1 || i === cols - 1 || j === rows - 2;
      if (blue) {
        // Five arches at the hem, a ferry bell between the shoulders.
        const rib = Math.abs(((i - 1) % 6) - 3);
        const arch = (j >= 27 && j <= 31 && rib === 2) || (j === 26 && rib <= 1);
        const d = Math.abs(i - cols / 2);
        const bell =
          (d === 0 && j >= 7 && j <= 10) ||
          (j === 10 && d <= 3) ||
          (j >= 11 && j < 19 && d === Math.round(3 + 2 * ((j - 11) / 8) ** 3)) ||
          (j === 19 && d <= 6) ||
          (j === 21 && d <= 1);
        color.set(seam || arch || bell ? "#ffcd70" : "#117f9b");
      } else {
        const heraldry =
          (Math.abs(u) < 0.03 && v > 0.24 && v < 0.66) ||
          Math.abs(Math.abs(u) * 0.65 + Math.abs(v - 0.37) - 0.12) < 0.018;
        color.set(seam ? "#926736" : heraldry ? "#ba8642" : "#801822");
      }
      color.multiplyScalar((1 - v * (blue ? 0.28 : 0.55)) * (0.84 + 0.15 * Math.sin(23 * u + v * 0.8)));
      dye.setXYZ(j * (cols + 1) + i, color.r, color.g, color.b);
    }
  dye.needsUpdate = true;
}

function cloak() {
  const indices: number[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * (cols + 1) + i;
      indices.push(k, k + 1, k + cols + 1, k + cols + 1, k + 1, k + cols + 2);
    }
  const geometry = new BufferGeometry();
  const values = (rows + 1) * (cols + 1) * 3;
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(values), 3));
  geometry.setAttribute("color", new Float32BufferAttribute(new Float32Array(values), 3));
  geometry.setIndex(indices);
  colourCloak(geometry, false);
  return geometry;
}
export class Knight {
  private readonly root = new Group();
  private readonly torso;
  private readonly cape = cloak();
  private blue = false;
  private readonly arms: Group[] = [];
  private readonly legs: Group[] = [];
  private readonly calves: Group[] = [];
  private readonly finishes = {
    metal: new MeshStandardMaterial({ vertexColors: true, metalness: 0.76, roughness: 0.32, side: DoubleSide }),
    hide: new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: DoubleSide }),
    fabric: new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: DoubleSide })
  };
  constructor(scene: Scene) {
    scene.add(this.root);
    this.root.scale.setScalar(METRE);
    const body = new Piece(this.root, 0, 0.91);
    body.shell(
      mail,
      [
        [0.265, -0.28],
        [0.215, -0.02],
        [0.166, 0.07],
        [0.228, 0.34],
        [0.27, 0.46],
        [0.112, 0.54]
      ],
      0.68
    );
    body.shell(
      steel,
      [
        [0.178, 0.047],
        [0.191, 0.194],
        [0.246, 0.31],
        [0.273, 0.429],
        [0.212, 0.497],
        [0.127, 0.536]
      ],
      0.7
    );
    for (let k = 0; k < 4; k++) {
      const h = 0.07 - k * 0.054,
        r = 0.185 + k * 0.018;
      body.shell(
        k % 2 ? mail : steel,
        [
          [r + 0.019, h - 0.062],
          [r + 0.015, h - 0.04],
          [r, h + 0.012]
        ],
        0.71
      );
      body.ring(bronze, 0, h - 0.052, 0, r + 0.019, 0.005, 0.71);
    }
    body.shell(
      leather,
      [
        [0.212, -0.012],
        [0.2, 0.071]
      ],
      0.756
    );
    body.oval(brass, 0, 0.032, 0.157, 0.049, 0.038, 0.012);
    // Gorget, sallet and raised visor ridge.
    body.oval(velvet, 0, 0.518, -0.012, 0.242, 0.083, 0.187);
    body.shell(
      mail,
      [
        [0.122, 0.518],
        [0.11, 0.638],
        [0.132, 0.7]
      ],
      0.92
    );
    body.shell(
      steel,
      [
        [0.149, 0.574],
        [0.13, 0.647],
        [0.148, 0.746],
        [0.136, 0.824],
        [0.109, 0.878],
        [0.061, 0.913],
        [0.003, 0.927]
      ],
      1.12
    );
    body.ring(brass, 0, 0.592, 0, 0.145, 0.009, 1.12);
    body.ring(bronze, 0, 0.766, 0, 0.146, 0.007, 1.11);
    body.oval(mail, 0, 0.728, 0.118, 0.141, 0.04, 0.059);
    body.oval(silver, 0, 0.673, 0.117, 0.129, 0.066, 0.064);
    body.oval(brass, 0, 0.815, 0, 0.012, 0.12, 0.175);
    for (const s of [-1, 1]) {
      body.oval(brass, s * 0.138, 0.739, 0, 0.016, 0.029, 0.032);
      for (let k = 0; k < 4; k++) body.oval(mail, s * (0.02 + k * 0.02), 0.666, 0.18 - 0.003 * k, 0.004, 0.019, 0.006);
      body.oval(brass, s * 0.16, 0.499, 0.121, 0.043, 0.042, 0.015);
      body.rod(leather, [s * 0.186, 0.476, -0.125], [-s * 0.174, 0.028, -0.123], 0.023);
    }
    this.torso = body.bake(this.finishes);
    const cloth = new Mesh(this.cape, this.finishes.fabric);
    cloth.name = "cloak";
    cloth.castShadow = cloth.receiveShadow = true;
    cloth.frustumCulled = false;
    this.torso.add(cloth);
    for (const s of [-1, 1]) {
      const thigh = new Piece(this.root, s * 0.114, 0.91);
      thigh.oval(leather, 0, -0.211, 0, 0.098, 0.246, 0.116);
      for (let k = 0; k < 3; k++) thigh.oval(steel, s * 0.053, -0.124 - 0.081 * k, 0, 0.071, 0.089, 0.136, 0, s * 0.18);
      const leg = thigh.bake(this.finishes);
      this.legs.push(leg);
      const calf = new Piece(leg, 0, -0.43);
      calf.oval(leather, 0, -0.23, 0, 0.075, 0.25, 0.085);
      calf.shell(
        steel,
        [
          [0.061, -0.383],
          [0.072, -0.252],
          [0.091, -0.139],
          [0.087, -0.05]
        ],
        1.13
      );
      calf.oval(silver, 0, -0.026, 0.062, 0.101, 0.105, 0.081);
      calf.ring(bronze, 0, -0.107, 0, 0.093, 0.008, 1.13);
      calf.oval(leather, 0, -0.42, 0.049, 0.09, 0.065, 0.157);
      calf.oval(steel, 0, -0.411, 0.122, 0.089, 0.049, 0.093);
      this.calves.push(calf.bake(this.finishes));
      const arm = new Piece(this.torso, s * 0.269, 0.437);
      arm.group.name = s === 1 ? "sword-arm" : "shield-arm";
      arm.oval(mail, s * 0.026, -0.164, 0, 0.076, 0.213, 0.091);
      arm.oval(steel, s * 0.065, -0.425, 0.037, 0.072, 0.154, 0.071, -0.24);
      arm.oval(leather, s * 0.068, -0.584, 0.086, 0.065, 0.093, 0.065);
      for (let k = 0; k < 3; k++) {
        arm.oval(
          k === 0 ? steel : mail,
          s * (0.015 + 0.019 * k),
          -0.078 * k,
          0,
          0.14 - k * 0.012,
          0.109,
          0.146 - k * 0.014,
          0,
          s * 0.18
        );
        arm.ring(
          k === 0 ? brass : bronze,
          s * (0.015 + 0.019 * k),
          -0.032 - 0.078 * k,
          0,
          0.136 - k * 0.013,
          0.008,
          1.06,
          s * 0.16
        );
      }
      if (s === 1) {
        arm.rod(leather, [0.07, -0.67, -0.109], [0.07, -0.522, 0.244], 0.023);
        arm.rod(brass, [-0.082, -0.546, 0.192], [0.222, -0.546, 0.192], 0.019);
        arm.oval(brass, 0.07, -0.67, -0.109, 0.039, 0.043, 0.038);
        arm.add(new ConeGeometry(1, 1, 4), silver, 0.07, -0.367, 0.645, 0.023, 0.995, 0.074, 1.18);
      } else {
        arm.oval(mail, -0.091, -0.344, 0.015, 0.064, 0.337, 0.263);
        arm.oval(bronze, -0.117, -0.344, 0.015, 0.064, 0.34, 0.265);
        arm.oval(steel, -0.132, -0.344, 0.015, 0.069, 0.313, 0.236);
        arm.oval(brass, -0.189, -0.344, 0.015, 0.055, 0.097, 0.09);
      }
      this.arms.push(arm.bake(this.finishes));
    }
  }

  set visible(value: boolean) {
    this.root.visible = value;
  }

  setTidecloak(wearing: boolean) {
    if (this.blue === wearing) return;
    this.blue = wearing;
    colourCloak(this.cape, wearing);
  }

  pose(
    x: number,
    y: number,
    z: number,
    angle: number,
    time: number,
    phase: number,
    walk: number,
    action: TravellerAction | undefined,
    progress: number,
    hit: number,
    swim: boolean
  ) {
    const { swipe, cast, summon, dash, gather, release, lift, slam } = travellerMotion(action, progress);
    const arc =
      action === "swipe" ? (sweepAngle(progress) - 0.28) * Math.min(1, progress / 0.16, (1 - progress) / 0.26) : 0;
    // Bend at the knees to lower the hips without pulling the planted feet underground.
    const bend = 0.5 * slam + 0.32 * dash + 0.17 * gather;
    const stride = walk * (1 - slam);
    const bob = stride * 0.032 * Math.abs(Math.cos(phase)) - 0.86 * (1 - Math.cos(bend));
    this.root.position.set(x, y + METRE * (bob - (swim ? 1.19 : 0)), z);
    this.root.rotation.y = angle;
    this.torso.rotation.set(
      0.07 * stride +
        0.57 * dash +
        0.62 * slam -
        0.14 * lift +
        0.18 * swipe +
        0.2 * gather -
        0.15 * release -
        0.18 * hit,
      -0.19 * stride * Math.sin(phase) + 0.45 * arc + 0.2 * cast,
      0.14 * hit - 0.09 * dash
    );
    this.torso.position.y = 0.91 + 0.005 * Math.sin(time * 2.6);
    this.finishes.metal.emissive.setRGB(hit * 0.57, hit * 0.065, 0);
    for (let i = 0; i < 2; i++) {
      const cycle = phase + i * Math.PI;
      this.legs[i].rotation.x = -0.52 * stride * Math.sin(cycle) - bend;
      this.calves[i].rotation.x = stride * 0.81 * Math.max(0, Math.cos(cycle)) + 2 * bend;
      const reach = i
        ? -0.45 * swipe - 0.78 * cast - 1.38 * lift + 0.45 * slam
        : -0.54 * swipe - 0.48 * cast - 1.78 * lift;
      const side = i ? 1 : -1;
      this.arms[i].rotation.set(
        0.36 * stride * Math.sin(cycle) +
          reach -
          1.25 * summon -
          0.98 * gather -
          1.44 * release -
          0.42 * dash -
          (swim ? 0.92 : 0),
        (i ? 0.55 * arc - 0.4 * cast : -0.13 * swipe) + side * (0.36 * release - 0.22 * gather),
        side * (0.09 + 0.42 * summon + 0.52 * release - 0.29 * gather + 0.11 * dash),
        "YXZ"
      );
    }
    const p = this.cape.getAttribute("position");
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * 2 - 1,
          v = j / rows;
        const breeze = Math.sin(time * 2.8 - v * 5 + u) * 0.038 + walk * Math.sin(phase - 4 * v) * 0.046;
        const folds = Math.cos(u * 22 + v * 1.6) * (0.021 + v * 0.032);
        const ragged = 0.042 * Math.sin(i * 13.4) + 0.025 * Math.cos(i * 2.71);
        p.setXYZ(
          j * (cols + 1) + i,
          u * (0.24 + v * 0.158) + v * (breeze + 0.062),
          0.526 - v * 1.02 + v * v * (ragged + u * u * 0.1 + walk * 0.09),
          -0.16 - 0.147 * v - v * v * (0.12 + walk * 0.304) + folds + breeze * v
        );
      }
    p.needsUpdate = true;
    this.cape.computeVertexNormals();
  }
  dispose() {
    this.root.traverse(child => {
      if (child instanceof Mesh) child.geometry.dispose();
    });
    this.root.removeFromParent();
    for (const material of Object.values(this.finishes)) material.dispose();
  }
}
