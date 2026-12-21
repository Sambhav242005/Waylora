import type { Place } from "./frontier";
import { Survey } from "./survey";
import { CHART_HEIGHT, CHART_WIDTH, distance, type Site, type TrailBook } from "./trail-book";

export const symbols = {
  quest: "M5 22V3h14l-4 5 4 5H5M3 22h5",
  arch: "M3 21V11a9 9 0 0 1 18 0v10h-5V11a4 4 0 1 0-8 0v10zM3 12h5m8 0h5M11 2l.5 5h1L13 2",
  keep: "M3 21V4h4v4h3V4h4v4h3V4h4v17h-6v-5a3 3 0 0 0-6 0v5z",
  village: "M2 12 12 3l10 9M5 10v11h5v-7h4v7h5V10",
  pin: "M12 22C10 19 4 13 4 9a8 8 0 1 1 16 0c0 4-6 10-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0"
};

const chartScale = 12;
const pen = "rgb(23 42 40)";
const ink = "#fff2ce";
const gilt = "#ffd580";
const mark = (c: CanvasRenderingContext2D, kind: Site["kind"], selected: boolean, read: boolean) => {
  c.fillStyle = selected ? gilt : pen;
  c.strokeStyle = selected ? pen : read ? "#8cccbc" : ink;
  c.lineWidth = selected ? 3 : 2;
  c.beginPath();
  c.arc(0, 0, 22, 0, 2 * Math.PI);
  c.fill();
  c.stroke();
  c.scale(1.25, 1.25);
  c.translate(-12, -12);
  c.lineWidth = 1.7;
  c.lineJoin = "round";
  c.stroke(new Path2D(symbols[kind]));
};

// Place names stay upright at the displayed size. Reserve room for every
// symbol, the traveller, the scale bar and the north rose before lettering.
function letter(
  c: CanvasRenderingContext2D,
  places: { x: number; y: number; name: string; selected: boolean }[],
  px: number,
  py: number
) {
  const { width: w, height: h, clientWidth } = c.canvas;
  const em = Math.min(48, Math.max(23, (w * 12) / clientWidth));
  const used = [
    ...places.map(({ x, y }) => ({ x, y, rx: 26, ry: 26 })),
    { x: px, y: py, rx: 26, ry: 26 },
    { x: w, y: 0, rx: 145, ry: 178 },
    { x: 0, y: h, rx: 204, ry: 116 }
  ];
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `600 ${em}px 'Segoe UI',sans-serif`;
  c.lineWidth = em * 0.26;
  c.strokeStyle = "#14231fe6";
  for (const site of places) {
    if (!site.name) continue;
    const rx = c.measureText(site.name).width / 2 + 9;
    const ry = em * 0.64;
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0]
    ]) {
      const x = site.x + dx * (31 + rx);
      const y = site.y + dy * (31 + ry);
      if (x - rx < 15 || y - ry < 15 || x + rx > w - 15 || y + ry > h - 15) continue;
      if (used.some(a => Math.abs(x - a.x) < rx + a.rx && Math.abs(y - a.y) < ry + a.ry)) continue;
      used.push({ x, y, rx, ry });
      c.fillStyle = site.selected ? gilt : ink;
      c.strokeText(site.name, x, y);
      c.fillText(site.name, x, y);
      break;
    }
  }
}

export class TrailChart {
  private readonly paper = new Survey();
  private readonly mini = new Survey();
  private last?: Place;
  private target?: Site;
  private rotation = 0;
  private places: Site[] = [];
  private left = 0;
  private top = 0;

  constructor(readonly book: TrailBook) {}

  locate(p: Place, near: Site[]) {
    this.left = Math.floor(p.x) - CHART_WIDTH / 2;
    this.top = Math.floor(p.z) - CHART_HEIGHT / 2;
    this.places = near;
  }

  pick(canvas: HTMLCanvasElement, e: MouseEvent): Place | Site {
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / CHART_WIDTH;
    const point = { x: this.left + (e.clientX - rect.left) / scale, z: this.top + (e.clientY - rect.top) / scale };
    const places = [...this.places, ...this.book.pins].sort((a, b) => distance(a, point) - distance(b, point));
    const hit = places.find(s => distance(s, point) * scale < Math.max(14, rect.width / 47));
    return hit ?? this.snap(point);
  }

  snap(p: Place) {
    return {
      x: Math.max(this.left, Math.min(this.left + CHART_WIDTH - 1, Math.floor(p.x))) + 0.5,
      z: Math.max(this.top, Math.min(this.top + CHART_HEIGHT - 1, Math.floor(p.z))) + 0.5
    };
  }

  draw(canvas: HTMLCanvasElement, p: Place, rotation: number, selected?: Site | Place, small = false) {
    if (small) {
      if (
        this.last &&
        distance(this.last, p) < 0.22 &&
        Math.abs(rotation - this.rotation) < 0.045 &&
        this.target === this.book.tracked
      )
        return;
      this.last = { x: p.x, z: p.z };
      this.rotation = rotation;
      this.target = this.book.tracked;
    } else this.last = undefined;
    const c = canvas.getContext("2d");
    if (!c) return;
    const { width: w, height: h } = canvas;
    const scale = small ? 8 : chartScale;
    const left = small ? p.x - w / (2 * scale) : this.left;
    const top = small ? p.z - h / (2 * scale) : this.top;
    const x = (a: Place) => (a.x - left) * scale;
    const y = (a: Place) => (a.z - top) * scale;
    const px = x(p),
      py = y(p);
    (small ? this.mini : this.paper).draw(c, this.book.field, left, top, w, h, scale);
    c.save();
    const washed = c.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.65);
    washed.addColorStop(0, "#fff1bb24");
    washed.addColorStop(1, "#161e17a8");
    c.fillStyle = washed;
    c.fillRect(0, 0, w, h);
    if (!small) {
      c.lineWidth = 1;
      c.strokeStyle = "#f7f3c329";
      c.beginPath();
      for (let i = 0; i < CHART_WIDTH; i += 8) {
        c.moveTo(i * scale, 0);
        c.lineTo(i * scale, h);
        c.moveTo(0, i * scale);
        c.lineTo(w, i * scale);
      }
      c.stroke();
    }
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    for (const foot of this.book.steps) c.lineTo(x(foot), y(foot));
    c.lineTo(px, py);
    c.strokeStyle = "#26343298";
    c.lineWidth = small ? 6 : 9;
    c.stroke();
    c.strokeStyle = "#fffbdf";
    c.lineWidth = small ? 3 : 5;
    c.stroke();
    if (small) {
      const dot = (s: Place, kind: Site["kind"], read = false) => {
        if (x(s) < 0 || x(s) > w || y(s) < 0 || y(s) > h || (selected && distance(s, selected) < 0.1)) return;
        c.save();
        c.translate(x(s), y(s));
        c.scale(0.61, 0.61);
        mark(c, kind, false, read);
        c.restore();
      };
      for (const ruin of this.mini.ruins)
        dot(
          ruin,
          "arch",
          this.book.pages.some(s => s.x === ruin.x && s.z === ruin.z)
        );
      const town = this.book.field.signpost(p.x, p.z);
      if (town) dot(town, town.keep ? "keep" : "village");
      for (const pin of this.book.pins) dot(pin, "pin");
      if (this.book.camp) dot(this.book.camp, "quest");
    }
    if (selected) {
      const dx = x(selected) - px,
        dz = y(selected) - py;
      const edge = "kind" in selected && (Math.abs(dx) > w / 2 || Math.abs(dz) > h / 2);
      let sx = x(selected),
        sy = y(selected);
      c.beginPath();
      c.moveTo(px, py);
      if ("kind" in selected) {
        for (const step of this.book.route(p, selected)) {
          if (edge && (x(step) < 22 || x(step) > w - 22 || y(step) < 22 || y(step) > h - 22)) break;
          c.lineTo(x(step), y(step));
        }
        if (edge) {
          const k = Math.min((w / 2 - 24) / Math.abs(dx), (h / 2 - 24) / Math.abs(dz));
          sx = w / 2 + dx * k;
          sy = h / 2 + dz * k;
        }
      }
      c.strokeStyle = pen;
      c.lineWidth = small ? 4 : 7;
      c.stroke();
      c.setLineDash(small ? [5, 6] : [10, 10]);
      c.strokeStyle = gilt;
      c.lineWidth = small ? 2 : 4;
      c.stroke();
      c.setLineDash([]);
      if (edge || small || !("kind" in selected)) {
        c.save();
        c.translate(sx, sy);
        if (!small) c.scale(1.6, 1.6);
        c.rotate(edge ? Math.atan2(dz, dx) : 0);
        c.beginPath();
        c.moveTo(12, 0);
        c.lineTo(-2, 10);
        c.lineTo(edge ? -1 : -12, 0);
        c.lineTo(-2, -10);
        c.closePath();
        c.fillStyle = gilt;
        c.strokeStyle = pen;
        c.lineWidth = 2;
        c.fill();
        c.stroke();
        c.restore();
      }
    }
    if (!small) {
      const id = selected && "id" in selected ? selected.id : "";
      const list = [...this.places, ...this.book.pins];
      if (selected && "id" in selected && !list.some(s => s.id === id)) list.push(selected);
      const visible = list.filter(s => x(s) >= 0 && x(s) <= w && y(s) >= 0 && y(s) <= h);
      visible.sort((a, b) => Number(a.id === id) - Number(b.id === id));
      for (const s of visible) {
        c.save();
        c.translate(x(s), y(s));
        mark(c, s.kind, s.id === id, this.book.pageOf(s) >= 0);
        c.restore();
      }
      letter(
        c,
        visible.reverse().map(s => ({
          x: x(s),
          y: y(s),
          selected: s.id === id,
          name: s.kind === "arch" && this.book.pageOf(s) < 0 && s.id !== id ? "" : this.book.title(s)
        })),
        px,
        py
      );
    }
    c.translate(px, py);
    c.rotate(rotation);
    if (small) c.scale(0.72, 0.72);
    c.beginPath();
    c.moveTo(0, -19);
    c.lineTo(13, 14);
    c.lineTo(0, 8);
    c.lineTo(-13, 14);
    c.closePath();
    c.lineWidth = 8;
    c.strokeStyle = pen;
    c.stroke();
    c.lineWidth = 4;
    c.strokeStyle = ink;
    c.stroke();
    c.fillStyle = "#a13428";
    c.fill();
    c.restore();
  }
}
