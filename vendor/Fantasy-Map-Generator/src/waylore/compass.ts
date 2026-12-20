// Headings on the moving strip advance clockwise in eighth-turns. The orbit
// camera turns counterclockwise in quarter-turns, without wrapping at north.
const winds = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const span = 87;
export class Compass {
  private readonly strip = document.getElementById("bearings")!;
  private readonly marker = document.getElementById("bearing-mark")!;
  private previous = "";
  private previousMark = "";
  private target?: number;

  constructor() {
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
    const relative = this.target === undefined ? 4 : ((this.target - heading + 20) % 8) - 4;
    const mark = Math.abs(relative) < 2.25 ? `${Math.round(span * relative)}px` : "";
    if (this.previousMark === mark) return;
    this.previousMark = mark;
    this.marker.hidden = !mark;
    this.marker.style.marginLeft = mark;
  }
}
