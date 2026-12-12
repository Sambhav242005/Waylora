// A tile is still one cell in the saved world, regardless of the camera.
export const FOOT_ZOOM = 3;
export const FOOT_DISTANCE = 14 / FOOT_ZOOM;
export const FOOT_PIXELS = 9 * FOOT_ZOOM;
export const TRAVELLER_SCALE = 0.64;
export const BEAST_SCALE = 0.66;
export const stride = (distance: number) => distance * ((Math.PI * 2) / 0.82);

export function worldMotion(forward: number, right: number, bearing: number) {
  const angle = (bearing * Math.PI) / 2;
  const cos = Math.round(Math.cos(angle)),
    sin = Math.round(Math.sin(angle));
  return { forwards: forward * cos + right * sin, sideways: right * cos - forward * sin };
}

export function cameraRig(distance: number) {
  return {
    elevation: distance * (0.57 + Math.max(0, distance - 14) * 0.03),
    focus: Math.min(1.915, distance * (1.915 / 14))
  };
}

// Ease the short turn across the +/- pi boundary rather than spinning a full circle.
export function face(previous: number, target: number, dt: number) {
  const diff = target - previous;
  return previous + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-23 * dt));
}
