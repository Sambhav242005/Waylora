import { FOLLOW_DISTANCE } from "./scale";

export const fieldOfView = (width: number, height: number) =>
  height > width && width <= 760 ? (height < 635 ? 74 : 66) : 56;

// The live orbit stays intact while the player composes the photograph.
// A change in revision requests just one new draw of the paused scene.
export class PhotoMode {
  readonly live = { bearing: 0, pitch: 0, distance: FOLLOW_DISTANCE };
  private frame?: typeof this.live;
  private request?: BlobCallback;
  private initialFov = 56;
  fov = 56;
  revision = 0;
  knight = true;

  get active() {
    return !!this.frame;
  }

  get current() {
    return this.frame ?? this.live;
  }

  open(fov = 56) {
    this.fov = this.initialFov = fov;
    this.frame = { ...this.live };
    this.revision++;
  }

  reset() {
    if (this.active) this.open(this.initialFov);
  }

  setLens(degrees: number) {
    if (!this.active || !Number.isFinite(degrees)) return;
    this.fov = Math.max(30, Math.min(90, degrees));
    this.revision++;
  }

  look(dx: number, dy: number) {
    if (!this.frame) return;
    this.frame.bearing -= dx * 1.6 * Math.PI;
    this.frame.pitch = Math.max(-0.32, Math.min(1.05, this.frame.pitch + dy * 1.82));
    this.revision++;
  }

  zoom(step: number) {
    if (!this.frame) return;
    this.frame.distance = Math.min(23, Math.max(0.88, this.frame.distance * 1.16 ** -step));
    this.revision++;
  }

  toggleKnight() {
    if (!this.active) return;
    this.knight = !this.knight;
    this.revision++;
  }

  capture(): Promise<Blob | null> {
    if (!this.active || this.request) return Promise.resolve(null);
    this.revision++;
    return new Promise(resolve => {
      this.request = resolve;
    });
  }

  // Read during the render that produced this image, before WebGL clears
  // its drawing buffer. HTML controls and the overlay canvas are excluded.
  rendered(canvas: Pick<HTMLCanvasElement, "toBlob">) {
    const done = this.request;
    if (!done) return;
    this.request = undefined;
    try {
      canvas.toBlob(done, "image/png");
    } catch {
      done(null);
    }
  }

  close() {
    this.request?.(null);
    this.request = this.frame = undefined;
    this.knight = true;
    this.revision++;
  }
}
