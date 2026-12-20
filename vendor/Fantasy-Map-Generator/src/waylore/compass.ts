import { ensureEl } from "@/utils/node-utils";

// Headings on the moving strip advance clockwise in eighth-turns. The orbit
// camera turns counterclockwise in quarter-turns, without wrapping at north.
const winds = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const span = 87;

export function bearingMark(heading: number, target: number, width: number) {
  const turn = ((target - heading + 20) % 8) - 4;
  const position = Math.sign(turn) * Math.round(span * Math.abs(turn));
  // The outer 16% of the scale fades out at each end.
  const limit = Math.floor(width * 0.34);
  if (position < -limit) return { offset: -limit, edge: "left" };
  if (position > limit) return { offset: limit, edge: "right" };
  return { offset: position, edge: "" };
}

export class Compass {
  private readonly strip = ensureEl("bearings");
  private readonly marker = ensureEl("bearing-mark");
  private width = 0;
  private previous = "";
  private previousMark = "";
  private target?: number;

  constructor() {
    new ResizeObserver(([entry]) => {
      this.width = entry.contentRect.width;
    }).observe(ensureEl("compass"));
    // Extra letters on both ends allow a full rotation with no visible jump.
    for (let i = -3; i <= 11; i++) {
      const label = document.createElement(i % 2 ? "small" : "b");
      label.style.left = `${i * span}px`;
      label.textContent = winds[(i + 8) % 8];
      this.strip.append(label);
    }
  }

  point(dx = 0, dz = 0) {
    this.target = dx || dz ? (Math.atan2(dx, -dz) * 4) / Math.PI : undefined;
  }

  draw(bearing: number) {
    const heading = (((-bearing * 2) % 8) + 8) % 8;
    const shift = `translateX(${Math.round(-heading * span)}px)`;
    if (this.previous !== shift) this.strip.style.transform = this.previous = shift;
    if (this.target === undefined || !this.width) {
      if (!this.marker.hidden) this.marker.hidden = true;
      this.previousMark = "";
      return;
    }
    const { offset, edge } = bearingMark(heading, this.target, this.width);
    const mark = `${edge}${offset}`;
    if (this.previousMark === mark) return;
    this.previousMark = mark;
    this.marker.hidden = false;
    this.marker.dataset.edge = edge;
    this.marker.style.marginLeft = `${offset}px`;
  }
}
