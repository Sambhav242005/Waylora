import { regionAt, regions, sea } from "./blueprint";
import { type Frontier, type Land, type Place, plot, scatter } from "./frontier";
import { frontage } from "./scenery";
import { COLUMNS, cellAt, inside } from "./terrain";

type Ink = CanvasRenderingContext2D;
const palette = [
  0x65919a, 0xc5a775, 0xaaa794, 0xb49a5f, 0x8f9a63, 0x829461, 0x637d55, 0x5e7956, 0x547767, 0x718269, 0x9b9983,
  0xd4d4c7, 0x658475
];

function crown(c: Ink, kind: number, seed: number) {
  const r = 0.43 + seed * 0.22;
  c.fillStyle = "#1e281e55";
  c.beginPath();
  c.ellipse(r * 0.44, r * 0.26, r * 1.18, r * 0.84, 0.6, 0, Math.PI * 2);
  c.fill();
  const ink = c.createRadialGradient(-r * 0.34, -r * 0.45, 0, 0, 0, r);
  ink.addColorStop(0, kind === 3 ? "#d6a352" : kind === 2 ? "#7b9765" : "#a0b263");
  ink.addColorStop(0.65, kind === 3 ? "#ab7133" : kind === 2 ? "#31584a" : "#56743c");
  ink.addColorStop(1, "#20392d");
  c.fillStyle = ink;
  c.beginPath();
  for (let j = 0; j < 22; j++) {
    const t = (j * Math.PI) / 11;
    const l = r * (0.89 + Math.sin(seed * 145 + j * 23) * 0.11);
    c.lineTo(Math.cos(t) * l, Math.sin(t) * l);
  }
  c.fill();
}

function cottage(c: Ink, n: number, angle: number, detached: boolean, color?: string) {
  const { width: w, depth: d } = plot(n, detached);
  c.fillStyle = "#29291f60";
  const across = Math.abs(Math.sin(angle)) > 0.5;
  const a = across ? d : w,
    b = across ? w : d;
  c.fillRect(-a / 2 + 0.15, -b / 2 + 0.21, a, b);
  c.rotate(-angle);
  const roof = c.createLinearGradient(-w / 2, 0, w / 2, 0);
  const slate = n > 0.37;
  roof.addColorStop(0, slate ? "#596670" : "#834937");
  roof.addColorStop(0.49, color ?? (slate ? "#99a3a0" : "#d28a61"));
  roof.addColorStop(0.51, slate ? "#4e555b" : "#763b2c");
  roof.addColorStop(1, slate ? "#34393c" : "#633926");
  c.fillStyle = roof;
  c.fillRect(-w / 2, -d / 2, w, d);
  c.strokeStyle = "#2e261e";
  c.lineWidth = 0.057;
  c.strokeRect(-w / 2, -d / 2, w, d);
  c.fillStyle = "#c1a079";
  c.fillRect(-0.035, -d / 2, 0.07, d);
  c.fillStyle = "#634836";
  c.fillRect(-0.2, d / 2 - 0.03, 0.4, 0.17);
  c.fillStyle = "#ffdd91";
  c.fillRect(-0.086, d / 2, 0.171, 0.07);
  if (n > 0.19) {
    c.fillStyle = "#433b34";
    c.fillRect(w * 0.24, -d * 0.31, 0.18, 0.19);
    c.fillStyle = "#aa9983";
    c.fillRect(w * 0.24, -d * 0.31, 0.18, 0.07);
  }
}

function stronghold(c: Ink) {
  c.fillStyle = "#2529217d";
  c.fillRect(-3.4, -4.74, 7.7, 5.2);
  c.fillStyle = "#4e4943";
  c.fillRect(-3.66, -4.87, 7.32, 4.7);
  c.fillStyle = "#867e69";
  c.fillRect(-3.35, -4.52, 6.7, 4.06);
  c.lineWidth = 0.38;
  c.strokeStyle = "#b7af97";
  c.strokeRect(-3.5, -4.65, 7, 3.93);
  c.fillStyle = "#635441";
  c.fillRect(-1.6, -2.57, 3.2, 2.66);
  c.fillStyle = "#2c2725";
  c.fillRect(-0.5, -0.83, 1, 0.97);
  for (const [x, y, r] of [
    [-3.52, -1.46, 0.74],
    [3.52, -1.46, 0.74],
    [-3.3, -4.2, 0.68],
    [3.3, -4.2, 0.68],
    [-1.56, -0.19, 0.63],
    [1.56, -0.19, 0.63],
    [0, -3.2, 1.22]
  ]) {
    const tower = c.createRadialGradient(x - 0.23, y - 0.28, 0.07, x, y, r);
    tower.addColorStop(0, "#99a9ae");
    tower.addColorStop(0.72, "#3b4c57");
    tower.addColorStop(0.73, "#d0b887");
    tower.addColorStop(0.92, "#938674");
    tower.addColorStop(1, "#382b24");
    c.fillStyle = tower;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "#a62b32";
  for (const sign of [-1, 1]) c.fillRect(sign * 0.9 - 0.11, -1.2, 0.22, 1.37);
}

function shade(land: Land, slope: number, n: number, surface?: string) {
  const base = surface
    ? Number.parseInt(surface.slice(1), 16)
    : land.water && !land.road
      ? 0x487a84
      : (palette[land.biome] ?? palette[4]);
  const brightness = land.water ? 14 * Math.max(-2, land.height) : Math.min(34, Math.max(-42, slope * 49)) + n * 16 - 9;
  return [(base >> 16) + brightness, ((base >> 8) & 255) + brightness, (base & 255) + brightness] as const;
}

// Keep a margin around the viewport. Moving, fighting and panning draw the
// same cached relief until the player comes within a few cells of its edge.
export class Survey {
  readonly ruins: Place[] = [];
  private readonly sheet = document.createElement("canvas");
  private x = 0;
  private z = 0;
  private scale = 0;
  draw(ctx: Ink, field: Frontier, left: number, top: number, width: number, height: number, scale: number) {
    if (
      scale !== this.scale ||
      left < this.x + 2 ||
      top < this.z + 2 ||
      (left - this.x + 2) * scale + width > this.sheet.width ||
      (top - this.z + 2) * scale + height > this.sheet.height
    ) {
      this.scale = scale;
      this.x = Math.floor(left) - 10;
      this.z = Math.floor(top) - 10;
      this.paint(field, Math.ceil(width / scale) + 21, Math.ceil(height / scale) + 21);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.sheet, (this.x - left) * scale, (this.z - top) * scale);
    ctx.restore();
  }
  private paint(field: Frontier, cols: number, rows: number) {
    const { sheet, scale } = this;
    this.ruins.length = 0;
    sheet.width = Math.ceil(cols * scale);
    sheet.height = Math.ceil(rows * scale);
    const seed = field.terrain.seed;
    const c = sheet.getContext("2d")!;
    const ground = document.createElement("canvas");
    ground.width = cols;
    ground.height = rows;
    const brush = ground.getContext("2d")!;
    const surface = brush.createImageData(cols, rows);
    const features: { a: number; b: number; land: Land; n: number; i: number }[] = [];
    const roads = new Path2D();
    for (let b = 0; b < rows; b++)
      for (let a = 0; a < cols; a++) {
        const x = this.x + a,
          z = this.z + b,
          land = field.at(x, z);
        const east = field.at(x + 1, z),
          south = field.at(x, z + 1);
        const n = scatter(x, z, seed);
        const plan = field.terrain.blueprint;
        const r = plan && regionAt(plan, x, z);
        const rgb = shade(
          land,
          east.height + south.height - land.height * 2,
          n,
          plan && r ? (land.water ? sea(plan, r) : regions[r].ground) : undefined
        );
        const p = (b * cols + a) * 4;
        surface.data[p] = rgb[0];
        surface.data[p + 1] = rgb[1];
        surface.data[p + 2] = rgb[2];
        surface.data[p + 3] = 255;
        if (land.road) {
          roads.moveTo(a + 0.5, b + 0.5);
          if (east.road) roads.lineTo(a + 1.5, b + 0.5);
          roads.moveTo(a + 0.5, b + 0.5);
          if (south.road) roads.lineTo(a + 0.5, b + 1.5);
          if (field.at(x, z - 1).keep) {
            roads.moveTo(a + 0.5, b + 0.5);
            roads.lineTo(a + 0.5, b - 0.5);
          }
        }
        const i = inside(x, z) ? cellAt(x, z) : -1;
        if (
          land.tree ||
          land.keep ||
          land.ruin ||
          land.dwelling !== undefined ||
          (i >= 0 && field.terrain.buildings[i])
        )
          features.push({ a, b, land, n, i });
      }
    brush.putImageData(surface, 0, 0);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(ground, 0, 0, sheet.width, sheet.height);
    c.scale(scale, scale);
    c.lineCap = "round";
    for (const [w, hue] of [
      [1.15, "#87704975"],
      [0.94, "#bea277"],
      [0.53, "#c8b48e"]
    ] as const) {
      c.strokeStyle = hue;
      c.lineWidth = w;
      c.stroke(roads);
    }
    // Speckles are stable in world space, including across repainted margins.
    if (scale > 14) {
      for (let k = 0; k < 3; k++) {
        c.fillStyle = ["#3928192a", "#fdedb526", "#433d2330"][k];
        for (let b = 0; b < rows; b++)
          for (let a = 0; a < cols; a++) {
            const u = scatter(a + this.x, b + this.z, seed + k + 15),
              v = scatter(a + this.x, b + this.z, seed + k + 25);
            c.fillRect(a + u, b + v, 0.041 + 0.074 * u, 0.03 + 0.04 * v);
          }
      }
    }
    for (const { a, b, land, n, i } of features) {
      c.save();
      c.translate(a + 0.5, b + 0.5);
      const blueprint = field.terrain.blueprint;
      const style = blueprint && regions[regionAt(blueprint, this.x + a, this.z + b)];
      if (land.keep) stronghold(c);
      else if (land.dwelling !== undefined) cottage(c, n, land.dwelling, true, style?.roof);
      else if (i >= 0 && field.terrain.buildings[i])
        cottage(c, n, frontage(i, field.terrain.roads, COLUMNS, n), false, style?.roof);
      else if (land.ruin) {
        this.ruins.push({ x: this.x + a + 0.5, z: this.z + b + 0.5 });
        c.beginPath();
        c.moveTo(-0.47, 0.49);
        c.arc(0, -0.03, 0.47, Math.PI, 2 * Math.PI);
        c.lineTo(0.47, 0.49);
        c.strokeStyle = "#4b4035";
        c.lineWidth = 0.28;
        c.stroke();
        c.strokeStyle = "#d2c1a0";
        c.lineWidth = 0.15;
        c.stroke();
        c.fillStyle = "#584028";
        c.fillRect(-0.19, -0.08, 0.38, 0.37);
        c.fillStyle = "#ffda82";
        c.fillRect(-0.13, -0.03, 0.26, 0.25);
      } else if (land.tree === 4) {
        c.strokeStyle = "#69635b";
        c.lineWidth = 0.39;
        c.beginPath();
        c.arc(0, 0, 0.21, 0.46, 5.9);
        c.stroke();
      } else crown(c, land.tree, n);
      c.restore();
    }
  }
}
